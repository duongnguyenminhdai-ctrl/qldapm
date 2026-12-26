const crypto = require("crypto");
const { AsyncLocalStorage } = require("async_hooks");

const CORRELATION_HEADER = "x-correlation-id";
const SAFE_CORRELATION_ID_RE = /^[a-zA-Z0-9._:-]{6,64}$/;

const correlationStore = new AsyncLocalStorage();
const activeRequests = new Map();

function getActiveRequestsSnapshot() {
  const now = Date.now();
  const list = [];
  for (const entry of activeRequests.values()) {
    list.push({
      method: entry.method,
      path: entry.path,
      elapsedMs: now - entry.startedAt,
    });
    if (list.length >= 20) break;
  }
  return list;
}

function sanitizeCorrelationId(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return SAFE_CORRELATION_ID_RE.test(trimmed) ? trimmed : null;
}

function generateCorrelationId() {
  if (typeof crypto.randomUUID === "function") {
    return `vsr-${crypto.randomUUID()}`;
  }
  return `vsr-${Date.now().toString(36)}-${crypto.randomBytes(6).toString("hex")}`;
}

function resolveCorrelationId(raw) {
  return sanitizeCorrelationId(raw) || generateCorrelationId();
}

function getCorrelationId() {
  return correlationStore.getStore()?.correlationId || null;
}

function runWithCorrelationId(rawId, fn) {
  const correlationId = resolveCorrelationId(rawId);
  return correlationStore.run({ correlationId }, fn);
}

function getCorrelationHeaders(baseHeaders = {}) {
  const cid = getCorrelationId();
  if (!cid) return { ...baseHeaders };
  return {
    ...baseHeaders,
    [CORRELATION_HEADER]: cid,
  };
}

function correlationMiddleware(serviceName = "vsr-backend") {
  return (req, res, next) => {
    const incoming = req.headers[CORRELATION_HEADER] || req.headers["x-request-id"];
    const correlationId = resolveCorrelationId(incoming);
    const startTime = Date.now();
    const reqPath = req.originalUrl || req.url || "/";
    const isHealth = reqPath === "/api/health" || reqPath === "/health";

    req.correlationId = correlationId;
    res.setHeader("X-Correlation-Id", correlationId);
    if (!isHealth) {
      activeRequests.set(correlationId, {
        method: req.method,
        path: reqPath,
        startedAt: startTime,
      });
    }

    res.on("finish", () => {
      activeRequests.delete(correlationId);
      if (isHealth) return;
      if (process.env.NODE_ENV === "test" && process.env.LOG_HTTP_TRACES !== "true") return;
      const durationMs = Date.now() - startTime;
      console.log(
        `[trace] service=${serviceName} cid=${correlationId} method=${req.method} path=${reqPath} status=${res.statusCode} durationMs=${durationMs}`
      );
    });

    res.on("close", () => {
      activeRequests.delete(correlationId);
      if (res.writableEnded || isHealth) return;
      if (process.env.NODE_ENV === "test" && process.env.LOG_HTTP_TRACES !== "true") return;
      const durationMs = Date.now() - startTime;
      if (durationMs >= 2000) {
        console.warn(
          `[trace-abort] service=${serviceName} cid=${correlationId} method=${req.method} path=${reqPath} durationMs=${durationMs}`
        );
      }
    });

    return correlationStore.run({ correlationId }, () => next());
  };
}

module.exports = {
  CORRELATION_HEADER,
  SAFE_CORRELATION_ID_RE,
  sanitizeCorrelationId,
  generateCorrelationId,
  resolveCorrelationId,
  getCorrelationId,
  runWithCorrelationId,
  getCorrelationHeaders,
  getActiveRequestsSnapshot,
  correlationMiddleware,
};

