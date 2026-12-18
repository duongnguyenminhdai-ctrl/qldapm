const express = require("express");
const {
  createRoom,
  joinRoom,
  leaveRoom,
  getRoomByCode,
  getRooms,
  updateRoomSettings,
} = require("../controllers/room.controller");
const { protect, optionalProtect } = require("../middlewares/authMiddleware");

const router = express.Router();

// Lấy danh sách phòng công khai (xác thực tùy chọn đầy đủ tokenVersion/lock/deleted qua optionalProtect)
router.get("/", optionalProtect, getRooms);

// Tạo phòng mới (yêu cầu đăng nhập)
router.post("/create", protect, createRoom);

// Cập nhật cấu hình phòng (sức chứa maxMembers lên đến 60 người cho VIP, quyền truy cập)
router.patch("/:roomCode/settings", protect, updateRoomSettings);

// Tham gia phòng bằng mã (yêu cầu đăng nhập)
router.post("/join", protect, joinRoom);

// Chuẩn hóa token từ body cho navigator.sendBeacon (không hỗ trợ Authorization header) trước khi qua protect
const attachBeaconToken = (req, _res, next) => {
  if (!req.headers.authorization && typeof req.body?.token === "string" && req.body.token.trim()) {
    req.headers.authorization = `Bearer ${req.body.token.trim()}`;
  }
  next();
};

// Rời phòng (yêu cầu đăng nhập xác thực token để ngăn giả mạo Host hủy phòng)
router.post("/leave", attachBeaconToken, protect, leaveRoom);
router.post("/:roomCode/leave", attachBeaconToken, protect, leaveRoom);

// Hỗ trợ POST / tương thích cũ nếu có client gọi POST /
router.post("/", protect, createRoom);

// Lấy thông tin phòng bằng mã phòng hoặc ID (yêu cầu đăng nhập)
router.get("/:roomCode", protect, getRoomByCode);

module.exports = router;
