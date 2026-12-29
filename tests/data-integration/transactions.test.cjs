const test = require("node:test");
const assert = require("node:assert/strict");
const { loadBackend, invoke } = require("./fixture.cjs");

const now = Date.UTC(2025, 0, 1, 0, 5);
const minutesAgo = n => new Date(now - n * 60_000);
class Clock extends Date {
  static now() { return now; }
}

// Capture the two MongoDB operations rather than reimplementing query matching.
async function inspect(query) {
  const seen = {};
  const Transaction = {
    async updateMany(filter, change) {
      seen.expiry = { filter, change };
      return { modifiedCount: 0 };
    },
    async countDocuments(filter) { seen.countFilter = filter; return 105; },
    find(filter) {
      seen.filter = filter;
      return {
        sort(order) { seen.order = order; return this; },
        skip(n) { seen.skip = n; return this; },
        limit(n) { seen.limit = n; return this; },
        populate() { return []; },
      };
    },
  };
  const { getTransactions } = loadBackend("controllers/admin.controller.js", {
    "../models/Transaction": Transaction,
    "../models/User": {}, "../models/Room": {}, "../models/ServicePackage": {},
    bcryptjs: {}, "livekit-server-sdk": {}, "../config/socketInstance": {},
    "../middlewares/authMiddleware": {}, "../utils/sessionRevocation": {},
    "../utils/firebaseAdmin": {}, "../utils/roomCleanup": {},
  }, { Date: Clock });
  const res = await invoke(getTransactions, { query });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(seen.filter, seen.countFilter);
  assert.deepEqual(res.body.data.pagination, res.body.pagination);
  return { ...seen, pagination: res.body.pagination };
}

test("M-02: chỉ chuyển đơn chờ quá 30 phút sang EXPIRED", async () => {
  const { expiry } = await inspect({});
  assert.deepEqual(expiry.filter.status.$in, ["PENDING", "pending"]);
  assert.deepEqual(Object.keys(expiry.filter.createdAt), ["$lt"]);
  assert.equal(+expiry.filter.createdAt.$lt, +minutesAgo(30));
  assert.deepEqual(expiry.change, { $set: { status: "EXPIRED" } });
});

test("M-03: cửa sổ hiển thị 15 phút bao gồm đúng mốc đầu", async () => {
  const { filter } = await inspect({ status: "PENDING" });
  assert.equal(filter.status, "PENDING");
  assert.deepEqual(Object.keys(filter.createdAt), ["$gte"]);
  assert.equal(+filter.createdAt.$gte, +minutesAgo(15));
});

test("Bộ lọc ALL vẫn áp dụng mốc 15 phút cho đơn PENDING", async () => {
  const { filter } = await inspect({ status: "ALL" });
  assert.deepEqual(filter.status.$nin, ["EXPIRED", "expired"]);
  const alternatives = filter.$and[0].$or;
  assert.ok(alternatives.some(x => x.status.$ne === "PENDING"));
  const pending = alternatives.find(x => x.status === "PENDING");
  assert.equal(+pending.createdAt.$gte, +minutesAgo(15));
});

test("Đơn thành công không bị giới hạn trong cửa sổ chờ thanh toán", async () => {
  const result = await inspect({ status: "success", sort: "amount_desc", page: "2", limit: "200" });
  assert.deepEqual(result.filter, { status: "SUCCESS" });
  assert.deepEqual(result.order, { amount: -1, createdAt: -1 });
  assert.equal(result.skip, 100);
  assert.equal(result.limit, 100);
  assert.deepEqual(result.pagination, {
    currentPage: 2, totalPages: 2, totalItems: 105, limit: 100,
    hasNextPage: false, hasPrevPage: true,
  });
});

test("Trang âm và kích thước âm được đưa về giới hạn dưới", async () => {
  const result = await inspect({ page: "-3", limit: "-4" });
  assert.equal(result.skip, 0);
  assert.equal(result.limit, 1);
  assert.equal(result.pagination.currentPage, 1);
  assert.equal(result.pagination.hasPrevPage, false);
  assert.equal(result.pagination.hasNextPage, true);
});
