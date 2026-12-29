const test = require("node:test");
const assert = require("node:assert/strict");
const { loadBackend, invoke } = require("./fixture.cjs");

function fixture(active = true) {
  const queries = [], writes = [];
  const Room = {
    findOne(filter) {
      queries.push(filter);
      return { select: () => active ? { hostId: "host", participants: [{ userId: "member" }] } : null };
    },
  };
  const RoomFile = {
    countDocuments: () => 0,
    find(filter) {
      queries.push(filter);
      return {
        sort() { return this; }, skip() { return this; }, limit() { return this; },
        populate() { return []; },
      };
    },
    async create(doc) { writes.push(doc); return { _id: "file" }; },
    findById() { return { populate: () => writes[0] }; },
  };
  const deps = {
    mongoose: {},
    "../config/cloudinary": {},
    "../models/Room": Room,
    "../models/RoomFile": RoomFile,
    "../models/User": { findById: () => ({ select: () => ({ name: "Tester" }) }) },
  };
  const controller = loadBackend("controllers/upload.controller.js", {
    ...deps,
    "../middlewares/uploadMiddleware": {},
    "../config/socketInstance": { getIo: () => null },
    "../utils/fileEncoding": { fixUtf8FileName: s => s },
    "../utils/roomCleanup": loadBackend("utils/roomCleanup.js", deps),
  });
  function call(method, id, body = {}, role = "USER") {
    return invoke(controller[method], { user: { id, role }, body, query: {}, params: { roomCode: " abc123 " } });
  }
  return { call, queries, writes };
}

test("R-03: chặn người ngoài trước khi truy vấn danh sách tệp", async () => {
  const f = fixture();
  const res = await f.call("getRoomFiles", "outside");
  assert.equal(res.statusCode, 403);
  assert.deepEqual(f.queries, [{ roomCode: "ABC123", isActive: true }]);
  assert.equal(res.body.data, undefined);
});

test("R-03: chủ phòng, thành viên và ADMIN xem được danh sách rỗng", async () => {
  for (const [id, role] of [["host", "USER"], ["member", "USER"], ["admin", "ADMIN"]]) {
    const f = fixture();
    const res = await f.call("getRoomFiles", id, {}, role);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.data.files, []);
    assert.equal(res.body.data.pagination.totalPages, 1);
    assert.equal(res.body.data.pagination.limit, 6);
    assert.deepEqual(f.queries[1], { roomCode: "ABC123" });
  }
});

test("Phòng không còn hoạt động trả 404 ngay cả với quản trị viên", async () => {
  const f = fixture(false);
  const res = await f.call("getRoomFiles", "admin", {}, "ADMIN");
  assert.equal(res.statusCode, 404);
  assert.equal(f.queries.length, 1);
});

test("R-04: từ chối thiếu tên hoặc sai giao thức trước khi đọc phòng", async () => {
  const f = fixture();
  for (const body of [{ fileUrl: "https://files.example.invalid/a" }, { fileName: "a", fileUrl: "invalid" }]) {
    assert.equal((await f.call("saveRoomFile", "member", body)).statusCode, 400);
  }
  assert.equal(f.queries.length, 0);
  assert.equal(f.writes.length, 0);
});

// The URL is only parsed locally by the real roomCleanup helper.
const asset = owner => ({
  fileName: "sample.pdf",
  fileUrl: "https://res.cloudinary.com/example/raw/upload/v1/virtual_study_room/u_" + owner + "/sample.pdf",
});

test("R-05: thành viên không thể gắn tài sản nhận diện được của người khác", async () => {
  const f = fixture();
  const res = await f.call("saveRoomFile", "member", asset("other"));
  assert.equal(res.statusCode, 403);
  assert.equal(f.writes.length, 0);
});

test("Tài sản của chính thành viên được gắn với danh tính trong phiên", async () => {
  const f = fixture();
  const body = { ...asset("member"), senderId: "other", senderName: "Other" };
  const res = await f.call("saveRoomFile", "member", body);
  assert.equal(res.statusCode, 201);
  assert.equal(f.writes.length, 1);
  assert.equal(f.writes[0].senderId, "member");
  assert.equal(f.writes[0].senderName, "Tester");
  assert.equal(f.writes[0].roomCode, "ABC123");
  assert.equal(f.writes[0].publicId, "virtual_study_room/u_member/sample.pdf");
});
