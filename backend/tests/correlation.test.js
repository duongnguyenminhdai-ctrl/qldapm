const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const {
  CORRELATION_HEADER,
  sanitizeCorrelationId,
  generateCorrelationId,
  resolveCorrelationId,
  getCorrelationId,
  runWithCorrelationId,
  getCorrelationHeaders,
  getActiveRequestsSnapshot,
  correlationMiddleware,
} = require("../src/utils/correlation");

describe("correlation utility", () => {
  it("validates and sanitizes incoming correlation IDs", () => {
    assert.equal(sanitizeCorrelationId("  req-123456_ok  "), "req-123456_ok");
    assert.equal(sanitizeCorrelationId("short"), null);
    assert.equal(sanitizeCorrelationId("bad id with spaces"), null);
    assert.equal(sanitizeCorrelationId("invalid\r\nheader"), null);
    assert.equal(sanitizeCorrelationId(null), null);
  });

  it("generates and resolves valid correlation IDs with vsr- prefix", () => {
    const generated = generateCorrelationId();
    assert.ok(generated.startsWith("vsr-"));
    assert.equal(sanitizeCorrelationId(generated), generated);

    assert.equal(resolveCorrelationId("client-trace-001"), "client-trace-001");
    assert.ok(resolveCorrelationId("bad!").startsWith("vsr-"));
  });

  it("propagates correlation ID through AsyncLocalStorage context", () => {
    assert.equal(getCorrelationId(), null);

    const headers = runWithCorrelationId("trace-study-room-42", () => {
      assert.equal(getCorrelationId(), "trace-study-room-42");
      return getCorrelationHeaders({ Accept: "application/json" });
    });

    assert.equal(headers.Accept, "application/json");
    assert.equal(headers[CORRELATION_HEADER], "trace-study-room-42");
    assert.equal(getCorrelationId(), null);
  });

  it("attaches response header, tracks active requests, and cleans up on finish", () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "test";
    try {
      const middleware = correlationMiddleware("vsr-test");
      const req = {
        method: "GET",
        originalUrl: "/api/rooms",
        headers: { [CORRELATION_HEADER]: "trace-room-list-99" },
      };
      const headersSent = {};
      const res = Object.assign(new EventEmitter(), {
        statusCode: 200,
        writableEnded: false,
        setHeader(k, v) {
          headersSent[k] = v;
        },
      });

      let insideCid = null;
      let activeDuringReq = [];
      middleware(req, res, () => {
        insideCid = getCorrelationId();
        activeDuringReq = getActiveRequestsSnapshot();
      });

      assert.equal(req.correlationId, "trace-room-list-99");
      assert.equal(headersSent["X-Correlation-Id"], "trace-room-list-99");
      assert.equal(insideCid, "trace-room-list-99");
      assert.ok(activeDuringReq.some((r) => r.path === "/api/rooms"));

      res.writableEnded = true;
      res.emit("finish");

      const activeAfterFinish = getActiveRequestsSnapshot();
      assert.equal(
        activeAfterFinish.some((r) => r.path === "/api/rooms"),
        false
      );
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
