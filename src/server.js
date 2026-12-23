import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { startKeepAlivePing } from "./jobs/keepAlive.js";
import { authRouter } from "./routes/auth.js";
import { projectsRouter } from "./routes/projects.js";

const app = express();

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || env.allowedOrigins.length === 0 || env.allowedOrigins.includes(origin)) {
        return cb(null, true);
      }
      return cb(new Error("Origin pa otorize"));
    },
  })
);
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "7x-studio-backend", ts: Date.now() });
});

app.use("/api/auth", authRouter);
app.use("/api/projects", projectsRouter);

app.use((err, _req, res, _next) => {
  console.error("[7X ERROR]", err?.message || err);
  res.status(err?.status || 500).json({ error: err?.message || "Erè entèn sèvè a." });
});

app.listen(env.port, () => {
  console.log(`[7X STUDIO] Kouri sou pò ${env.port}`);
  startKeepAlivePing({
    enabled: env.enableKeepAlive,
    renderExternalUrl: env.renderExternalUrl,
    port: env.port,
    intervalMs: env.keepAliveIntervalMs,
  });
});
