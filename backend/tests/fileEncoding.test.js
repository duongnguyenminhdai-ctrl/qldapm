const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { fixUtf8FileName } = require("../src/utils/fileEncoding");

describe("fileEncoding.fixUtf8FileName", () => {
  it("returns empty string for falsy or non-string inputs", () => {
    assert.equal(fixUtf8FileName(""), "");
    assert.equal(fixUtf8FileName(null), "");
    assert.equal(fixUtf8FileName(undefined), "");
    assert.equal(fixUtf8FileName(12345), "");
  });

  it("keeps plain ASCII filenames unchanged", () => {
    assert.equal(fixUtf8FileName("chapter-01_notes.pdf"), "chapter-01_notes.pdf");
  });

  it("recovers Vietnamese UTF-8 filenames mangled as Latin-1 by Multer", () => {
    const original = "Báo cáo đồ án Quản lý dự án.pdf";
    const latin1Mangled = Buffer.from(original, "utf8").toString("latin1");
    assert.notEqual(latin1Mangled, original);
    assert.equal(fixUtf8FileName(latin1Mangled), original);
  });

  it("preserves already valid Vietnamese UTF-8 filenames without corruption", () => {
    const validUtf8 = "Tài liệu ôn thi giữa kỳ.docx";
    assert.equal(fixUtf8FileName(validUtf8), validUtf8);
  });
});
