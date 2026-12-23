import "dotenv/config";

export const env = {
  nodeEnv: process.env.NODE_ENV || "production",
  port: Number(process.env.PORT || 10000),
  renderExternalUrl: (
    process.env.RENDER_EXTERNAL_URL ||
    process.env.SELF_PING_URL ||
    ""
  ).trim(),
  enableKeepAlive: process.env.ENABLE_KEEPALIVE_PING !== "false",
  keepAliveIntervalMs: Number(process.env.KEEPALIVE_INTERVAL_MS || 60_000),

  allowedOrigins: (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),

  firebaseProjectId: (process.env.FIREBASE_PROJECT_ID || "").trim(),
  firebaseDatabaseUrl: (process.env.FIREBASE_DATABASE_URL || "").trim(),
  firebaseClientEmail: (process.env.FIREBASE_CLIENT_EMAIL || "").trim(),
  firebasePrivateKey: (process.env.FIREBASE_PRIVATE_KEY || "")
    .replace(/^"|"$/g, "")
    .replace(/\\n/g, "\n"),

  whatsappVerifyPhone: (process.env.WHATSAPP_VERIFY_PHONE || "").replace(/[^\d]/g, ""),
  botSharedSecret: (process.env.BOT_SHARED_SECRET || "").trim(),
  codeTtlMs: Number(process.env.CODE_TTL_MINUTES || 10) * 60 * 1000,
};
