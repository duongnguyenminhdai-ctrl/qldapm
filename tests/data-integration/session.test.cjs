const test = require("node:test");
const assert = require("node:assert/strict");
const { loadBackend } = require("./fixture.cjs");

function socket(authUserId, authTokenVersion) {
  return {
    authUserId, authTokenVersion,
    received: [], closed: false,
    emit(name, payload) { this.received.push({ name, payload }); },
    disconnect(force) { this.closed = force; },
  };
}

function fixture(online = true) {
  const invalidations = [], timers = [], fallback = [];
  const sockets = new Map(), rooms = new Map();
  const io = {
    sockets: { sockets, adapter: { rooms } },
    to: room => ({ emit: (name, payload) => fallback.push({ room, name, payload }) }),
  };
  const { emitSessionRevoked } = loadBackend("utils/sessionRevocation.js", {
    "../config/socketInstance": { getIo: () => online ? io : null },
    "../middlewares/authMiddleware": { invalidateUserStatusCache: id => invalidations.push(id) },
  }, {
    setTimeout(fn, delay) { timers.push({ fn, delay }); },
  });
  return { revoke: emitSessionRevoked, invalidations, timers, sockets, rooms, fallback };
}

test("M-07: mỗi socket nhận một lần dù xuất hiện trong cả phòng và bảng kết nối", () => {
  const f = fixture();
  const a = socket("a", 1), b = socket("b", 1);
  f.sockets.set("tab", a);
  f.sockets.set("other", b);
  f.rooms.set("user:a", new Set(["tab", "stale"]));
  f.revoke({ userId: "a", code: "ACCOUNT_LOCKED", newTokenVersion: 2 });
  assert.deepEqual(a.received.map(e => e.name), ["session:revoked", "account_banned", "account:banned"]);
  assert.equal(a.received[0].payload.code, "ACCOUNT_LOCKED");
  assert.equal(b.received.length, 0);
  assert.equal(f.fallback.length, 0);
  assert.equal(f.timers.length, 0);
  assert.deepEqual(f.invalidations, ["a"]);
});

test("Phiên cũ bị ngắt, phiên vừa kết nối lại với phiên bản mới được giữ", () => {
  const f = fixture();
  const old = socket("a", 1), current = socket("a", 2), legacy = socket("a");
  f.sockets.set("old", old);
  f.sockets.set("current", current);
  f.sockets.set("legacy", legacy);
  f.revoke({ userId: "a", newTokenVersion: 2, disconnectSockets: true });
  assert.equal(old.authRevoked, true);
  assert.equal(old.closed, false);
  assert.equal(current.received[0].name, "session:revoked");
  assert.equal(current.authRevoked, undefined);
  assert.equal(f.timers.length, 1);
  assert.equal(f.timers[0].delay, 250);
  const fresh = socket("a", 3);
  f.sockets.set("fresh", fresh);
  f.timers[0].fn();
  assert.equal(old.closed, true);
  assert.equal(legacy.closed, true);
  assert.equal(current.closed, false);
  assert.equal(fresh.closed, false);
});

test("Khi chưa có socket trong bảng, dùng kênh riêng của tài khoản", () => {
  const f = fixture();
  f.revoke({ userId: "a", newTokenVersion: 3 });
  assert.deepEqual(f.fallback.map(e => [e.room, e.name]), [["user:a", "session:revoked"]]);
  assert.equal(f.fallback[0].payload.newTokenVersion, 3);
});

test("Không có Socket.IO vẫn xóa cache của đúng tài khoản", () => {
  const f = fixture(false);
  f.revoke({ userId: "a" });
  f.revoke({});
  assert.deepEqual(f.invalidations, ["a"]);
  assert.equal(f.timers.length, 0);
});
