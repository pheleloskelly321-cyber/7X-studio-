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

  const cleanWa = env.whatsappVerifyPhone.replace(/[^\d]/g, "");
  const whatsappUrl = cleanWa
    ? `https://wa.me/${cleanWa}?text=${encodeURIComponent(formatted)}`
    : null;

  return res.json({ uid, code: formatted, expires_at: expiresAt, whatsapp_url: whatsappUrl });
});

authRouter.post("/whatsapp-incoming", async (req, res) => {
  const secret = req.header("x-bot-secret");
  if (!env.botSharedSecret || secret !== env.botSharedSecret) {
    return res.status(401).json({ error: "Non autorisé." });
  }

  const { from_phone, text } = req.body || {};
  const match = String(text || "").match(/7X\s*:\s*(\d{6})/i);
  if (!match) {
    return res.status(400).json({ error: "Kòd 7X pa valid." });
  }

  const indexKey = `7X${match[1]}`;
  const snap = await db.ref(`verification_codes_index/${indexKey}`).get();
  if (!snap.exists()) {
    return res.status(404).json({ error: "Kòd pa jwenn." });
  }

  const entry = snap.val();
  const ts = nowMs();

  if (entry.used) return res.status(409).json({ error: "Kòd deja itilize." });
  if (ts > entry.expires_at) {
    await db.ref(`users/${entry.uid}/whatsapp_verification/status`).set("expired");
    return res.status(410).json({ error: "Kòd ekspire." });
  }

  const normalizedFrom = normalizePhone(from_phone);
  if (normalizedFrom && entry.phone_e164 !== normalizedFrom) {
    return res.status(403).json({ error: "Nimewo a pa koresponn." });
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

  return res.json({ ok: true, uid: entry.uid, status: "verified" });
});

authRouter.get("/status/:uid", async (req, res) => {
  const snap = await db.ref(`users/${req.params.uid}/whatsapp_verification`).get();
  if (!snap.exists()) return res.status(404).json({ error: "Introuvable." });
  return res.json(snap.val());
});
