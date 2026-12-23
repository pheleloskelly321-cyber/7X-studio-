import { Router } from "express";
import crypto from "crypto";
import { db, nowMs } from "../services/rtdb.js";
import { env } from "../config/env.js";

export const authRouter = Router();

function normalizePhone(phone = "") {
  return String(phone).replace(/[^\d+]/g, "");
}

function makeCode() {
  const digits = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  return { formatted: `7X : ${digits}`, indexKey: `7X${digits}` };
}

function buildMenuText(user = {}, projectsObj = {}) {
  const credits = user.credits_summary || {};
  const sub = user.subscription || {};
  const projectCount = Object.values(projectsObj || {}).filter((p) => !p?.meta?.archived).length;

  return [
    `7X Studio · Kont ou ✅`,
    `Plan: ${sub.plan_code || "FREE"} (${sub.status || "active"})`,
    `Kredi mwa: ${credits.monthly_used ?? 0}/${credits.monthly_limit ?? 250} | Pwojè: ${projectCount}`,
    ``,
    `Ekri yon nimewo:`,
    `1 Balans & kredi`,
    `2 Pwojè mwen yo`,
    `3 Dènye deplwaman`,
    `4 Abònman & plan`,
    `5 Verifikasyon WhatsApp`,
    `6 Estati sèvè`,
    `7 Limit 5è`,
    `8 Istorik kredi`,
    `9 API patnè`,
    `Pou pale ak yon moun, ekri: MOUN`,
  ].join("\n");
}

async function findUidByPhone(phoneE164) {
  if (!phoneE164) return null;
  const snap = await db.ref("users").orderByChild("profile/phone_e164").equalTo(phoneE164).get();
  if (!snap.exists()) return null;
  const entries = Object.entries(snap.val() || {});
  return entries.length ? entries[0][0] : null;
}

// Kreye kòd 7X sou web app la (pa voye mesaj otomatik sou WhatsApp)
authRouter.post("/start", async (req, res) => {
  const { uid, full_name, handle, email, phone_e164 } = req.body || {};
  const phone = normalizePhone(phone_e164);

  if (!uid || !email || !phone) {
    return res.status(400).json({ error: "uid, email ak phone_e164 obligatwa." });
  }

  const ts = nowMs();
  const expiresAt = ts + env.codeTtlMs;
  const { formatted, indexKey } = makeCode();

  const userSnap = await db.ref(`users/${uid}`).get();
  const updates = {};

  if (!userSnap.exists()) {
    updates[`users/${uid}/profile`] = {
      full_name: full_name || "Kelly",
      handle: handle || "starzz",
      email,
      phone_e164: phone,
      role: "user",
      created_at: ts,
      updated_at: ts,
    };
    updates[`users/${uid}/subscription`] = {
      plan_code: "FREE",
      status: "active",
      price_htg: 0,
      started_at: ts,
      current_period_end: ts + 30 * 24 * 60 * 60 * 1000,
      grace_ends_at: null,
    };
    updates[`users/${uid}/credits_summary`] = {
      monthly_limit: 250,
      monthly_used: 0,
      window_5h_limit: 50,
      resets_at: ts + 30 * 24 * 60 * 60 * 1000,
    };
  } else {
    updates[`users/${uid}/profile/full_name`] =
      full_name || userSnap.val()?.profile?.full_name || "Kelly";
    updates[`users/${uid}/profile/phone_e164`] = phone;
    updates[`users/${uid}/profile/updated_at`] = ts;
  }

  updates[`users/${uid}/whatsapp_verification`] = {
    code: formatted,
    status: "pending",
    expires_at: expiresAt,
    verified_at: null,
    attempts: 0,
    last_sent_at: ts,
  };

  updates[`verification_codes_index/${indexKey}`] = {
    uid,
    phone_e164: phone,
    expires_at: expiresAt,
    used: false,
  };

  await db.ref().update(updates);

  const cleanWa = env.whatsappVerifyPhone;
  const whatsappUrl = cleanWa
    ? `https://wa.me/${cleanWa}?text=${encodeURIComponent(`Verifye nimewo 7X Studio mwen: ${formatted}`)}`
    : null;

  return res.json({
    uid,
    code: formatted,
    expires_at: expiresAt,
    whatsapp_phone: cleanWa || null,
    whatsapp_url: whatsappUrl,
  });
});

// Relè / webhook resevwa mesaj itilizatè a voye sou WhatsApp (kòd 7X oswa MENU / 1-9 / MOUN)
authRouter.post("/whatsapp-incoming", async (req, res) => {
  const secret = req.header("x-bot-secret");
  if (!env.botSharedSecret || secret !== env.botSharedSecret) {
    return res.status(401).json({ error: "Non autorisé." });
  }

  const { from_phone, text } = req.body || {};
  const rawText = String(text || "").trim();
  const normalizedFrom = normalizePhone(from_phone);
  const ts = nowMs();

  // 1. Verifikasyon kòd (eg. "7X : 123456" oswa "7X-123456")
  const codeMatch = rawText.match(/7X\s*[:\-]\s*(\d{6})/i);
  if (codeMatch) {
    const indexKey = `7X${codeMatch[1]}`;
    const snap = await db.ref(`verification_codes_index/${indexKey}`).get();
    if (!snap.exists()) {
      return res.status(404).json({
        error: "Kòd pa jwenn.",
        reply_message: "Kòd 7X sa a pa egziste. Jenere yon nouvo kòd sou web app la.",
      });
    }

    const entry = snap.val();
    if (entry.used) {
      return res.status(409).json({
        error: "Kòd deja itilize.",
        reply_message: "Kòd sa a deja verifye. Ekri MENU pou opsyon kont ou.",
      });
    }
    if (ts > entry.expires_at) {
      await db.ref(`users/${entry.uid}/whatsapp_verification/status`).set("expired");
      return res.status(410).json({
        error: "Kòd ekspire.",
        reply_message: "Kòd la ekspire. Mande yon nouvo kòd sou 7X Studio.",
      });
    }
    if (normalizedFrom && entry.phone_e164 !== normalizedFrom) {
      return res.status(403).json({
        error: "Nimewo a pa koresponn.",
        reply_message: "Nimewo WhatsApp sa a pa koresponn ak nimewo ki sou kont lan.",
      });
    }

    const logId = `log_${ts}`;
    await db.ref().update({
      [`verification_codes_index/${indexKey}/used`]: true,
      [`users/${entry.uid}/whatsapp_verification/status`]: "verified",
      [`users/${entry.uid}/whatsapp_verification/verified_at`]: ts,
      [`users/${entry.uid}/profile/updated_at`]: ts,
      [`audit_logs/${logId}`]: {
        uid: entry.uid,
        action: "whatsapp_verified",
        request_id: req.header("x-request-id") || logId,
        created_at: ts,
      },
    });

    const [userSnap, projSnap] = await Promise.all([
      db.ref(`users/${entry.uid}`).get(),
      db.ref(`projects/${entry.uid}`).get(),
    ]);

    const menuText = buildMenuText(userSnap.val() || {}, projSnap.val() || {});
    return res.json({
      ok: true,
      uid: entry.uid,
      status: "verified",
      reply_message: [
        `Mèsi! Nimewo WhatsApp ou verifye sou kont 7X Studio ou. Ou ka retounen sou web app la.`,
        ``,
        menuText,
      ].join("\n"),
    });
  }

  // 2. Kòmand MENU / 1-9 / MOUN pou itilizatè ki deja verifye
  const uid = await findUidByPhone(normalizedFrom);
  if (!uid) {
    return res.status(404).json({
      error: "Kont pa jwenn.",
      reply_message: "Voye kòd 7X ou a dabò (eg. 7X : 123456) pou verifye kont lan.",
    });
  }

  const [userSnap, projSnap] = await Promise.all([
    db.ref(`users/${uid}`).get(),
    db.ref(`projects/${uid}`).get(),
  ]);
  const user = userSnap.val() || {};
  const projects = projSnap.val() || {};
  const upper = rawText.toUpperCase();

  let replyMessage;
  if (upper === "MENU" || upper === "0") {
    replyMessage = buildMenuText(user, projects);
  } else if (upper === "1") {
    const c = user.credits_summary || {};
    replyMessage = `Balans kredi: ${c.monthly_used ?? 0}/${c.monthly_limit ?? 250} itilize (limit 5è: ${c.window_5h_limit ?? 50}).`;
  } else if (upper === "2") {
    const active = Object.values(projects).filter((p) => !p?.meta?.archived);
    replyMessage = active.length
      ? `Pwojè aktif (${active.length}):\n` + active.map((p) => `• ${p.meta?.title || "San tit"} (${p.meta?.status || "draft"})`).join("\n")
      : "Ou poko gen pwojè aktif sou 7X Studio.";
  } else if (upper === "3") {
    const latest = Object.values(projects)[0];
    replyMessage = latest?.deployment?.url
      ? `Dènye deplwaman: ${latest.deployment.url} (${latest.deployment.last_status || "idle"})`
      : "Poko gen deplwaman anrejistre.";
  } else if (upper === "4") {
    const s = user.subscription || {};
    replyMessage = `Abònman: ${s.plan_code || "FREE"} | Estati: ${s.status || "active"} | Pri: ${s.price_htg ?? 0} HTG.`;
  } else if (upper === "5") {
    const v = user.whatsapp_verification || {};
    replyMessage = `Verifikasyon: ${v.status || "pending"} | Kòd: ${v.code || "N/A"}.`;
  } else if (upper === "6") {
    replyMessage = "Sèvè 7X Studio sou Render: OK ✅";
  } else if (upper === "7") {
    replyMessage = `Limit fenèt 5è: ${user.credits_summary?.window_5h_limit ?? 50} kredi.`;
  } else if (upper === "8") {
    const ledgerSnap = await db.ref(`credit_ledger/${uid}`).limitToLast(5).get();
    const items = ledgerSnap.exists() ? Object.values(ledgerSnap.val()) : [];
    replyMessage = items.length
      ? "Dènye mouvman kredi:\n" + items.map((i) => `• ${i.event_type}: ${i.amount}`).join("\n")
      : "Pa gen mouvman kredi ankò.";
  } else if (upper === "9") {
    replyMessage = "API patnè: disponib nan tablodbò 7X Studio ou.";
  } else if (upper === "MOUN") {
    replyMessage = "Demann ou anrejistre. Yon ajan 7X Studio ap reponn ou pi vit posib.";
  } else {
    replyMessage = buildMenuText(user, projects);
  }

  return res.json({ ok: true, uid, reply_message: replyMessage });
});

authRouter.get("/status/:uid", async (req, res) => {
  const snap = await db.ref(`users/${req.params.uid}/whatsapp_verification`).get();
  if (!snap.exists()) return res.status(404).json({ error: "Introuvable." });
  return res.json(snap.val());
});
