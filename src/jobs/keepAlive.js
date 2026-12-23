export function startKeepAlivePing({ enabled, renderExternalUrl, port, intervalMs = 60_000 }) {
  if (!enabled) return null;

  const base = (renderExternalUrl || `http://127.0.0.1:${port}`).replace(/\/$/, "");
  const target = `${base}/health`;

  const timer = setInterval(async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    try {
      const res = await fetch(target, { signal: controller.signal });
      console.log(`[KEEPALIVE] ${target} -> HTTP ${res.status}`);
    } catch (err) {
      console.warn(`[KEEPALIVE] Erè ping:`, err.message);
    } finally {
      clearTimeout(timeout);
    }
  }, intervalMs);

  timer.unref();
  return timer;
}
