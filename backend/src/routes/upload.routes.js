const express = require("express");
const { uploadFile, getRoomFiles, saveRoomFile, deleteRoomFile } = require("../controllers/upload.controller");
const { upload } = require("../middlewares/uploadMiddleware");
const { protect } = require("../middlewares/authMiddleware");

const router = express.Router();

// Rate limiter & giới hạn số lượt upload đồng thời theo user (tránh nghẽn RAM & cạn quota Cloudinary)
const uploadRateMap = new Map();
const activeUploadsByUser = new Map();
const UPLOAD_WINDOW_MS = 60 * 1000;
const UPLOAD_MAX_PER_MIN = 20;
const MAX_CONCURRENT_UPLOADS_PER_USER = 3;

setInterval(() => {
  const now = Date.now();
  for (const [key, data] of uploadRateMap.entries()) {
    if (now > data.resetTime) uploadRateMap.delete(key);
  }
}, UPLOAD_WINDOW_MS).unref?.();

const uploadRateLimiter = (req, res, next) => {
  const key = String(req.user?.id || req.user?._id || req.ip || "unknown");
  const now = Date.now();
  const rec = uploadRateMap.get(key) || { count: 0, resetTime: now + UPLOAD_WINDOW_MS };
  if (now > rec.resetTime) {
    rec.count = 1;
    rec.resetTime = now + UPLOAD_WINDOW_MS;
  } else {
    rec.count += 1;
  }
  uploadRateMap.set(key, rec);

  if (rec.count > UPLOAD_MAX_PER_MIN) {
    return res.status(429).json({
      success: false,
      message: "Bạn tải tệp quá nhanh. Vui lòng thử lại sau 1 phút.",
    });
  }

  const inFlight = activeUploadsByUser.get(key) || 0;
  if (inFlight >= MAX_CONCURRENT_UPLOADS_PER_USER) {
    return res.status(429).json({
      success: false,
      message: "Có quá nhiều tệp đang tải lên cùng lúc. Vui lòng chờ hoàn tất.",
    });
  }

  activeUploadsByUser.set(key, inFlight + 1);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    const cur = activeUploadsByUser.get(key) || 1;
    if (cur <= 1) activeUploadsByUser.delete(key);
    else activeUploadsByUser.set(key, cur - 1);
  };
  res.on("finish", release);
  res.on("close", release);

  next();
};

// POST /api/upload - Upload file lên Cloudinary (Yêu cầu đăng nhập + rate limit)
router.post("/", protect, uploadRateLimiter, upload.single("file"), uploadFile);

// GET /api/upload/rooms/:roomCode/files - Lấy danh sách tài liệu phòng (Yêu cầu đăng nhập & là thành viên phòng)
router.get("/rooms/:roomCode/files", protect, getRoomFiles);

// POST /api/upload/rooms/:roomCode/files - Lưu tài liệu chia sẻ trong phòng (Yêu cầu đăng nhập)
router.post("/rooms/:roomCode/files", protect, saveRoomFile);

// DELETE /api/upload/rooms/:roomCode/files/:fileId - Xóa trực tiếp tài liệu/ảnh trong phòng (người gửi, Host hoặc Admin)
router.delete("/rooms/:roomCode/files/:fileId", protect, deleteRoomFile);

module.exports = router;
