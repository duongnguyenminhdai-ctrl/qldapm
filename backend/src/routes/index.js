const authRoutes = require("./authRoutes");
const roomRoutes = require("./room.routes");
const livekitRoutes = require("./livekit.routes");
const friendRoutes = require("./friend.routes");
const messageRoutes = require("./message.routes");
const paymentRoutes = require("./payment.routes");
const titleRoutes = require("./title.routes");
const uploadRoutes = require("./upload.routes");
const adminRoutes = require("./admin.routes");
const notificationRoutes = require("./notification.routes");
const cardRoutes = require("./card.routes");
const aiTutorRoutes = require("./aiTutor.routes");
const { equipTitle } = require("../controllers/title.controller");
const { protect } = require("../middlewares/authMiddleware");
const { authRateLimiter } = require("../middlewares/securityMiddleware");

/**
 * Gắn toàn bộ router API vào Express app qua một entry point thống nhất.
 */
function mountApiRoutes(app) {
  app.use("/api/auth", authRateLimiter, authRoutes);
  app.use("/api/users", authRateLimiter, authRoutes);
  app.use("/api/rooms", roomRoutes);
  app.use("/api/livekit", livekitRoutes);
  app.use("/api/friends", friendRoutes);
  app.use("/api/messages", messageRoutes);
  app.use("/api/payment", paymentRoutes);
  app.use("/api/titles", titleRoutes);
  // Alias routes cho việc trang bị danh hiệu (hỗ trợ POST, PUT, PATCH)
  app
    .route("/api/user/equip-title")
    .post(protect, equipTitle)
    .put(protect, equipTitle)
    .patch(protect, equipTitle);
  app
    .route("/api/badges/equip")
    .post(protect, equipTitle)
    .put(protect, equipTitle)
    .patch(protect, equipTitle);
  app.use("/api/upload", uploadRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/cards", cardRoutes);
  app.use("/api/ai", aiTutorRoutes);
}

module.exports = { mountApiRoutes, roomRoutes };
