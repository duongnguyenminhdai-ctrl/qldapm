const { getIo } = require("../config/socketInstance");
const { invalidateUserStatusCache } = require("../middlewares/authMiddleware");

/**
 * Phát sự kiện thu hồi phiên realtime qua Socket.io (room `user:${userId}`)
 * khi đổi/đặt lại mật khẩu, đổi vai trò, khóa tài khoản hoặc xóa tài khoản.
 */
function emitSessionRevoked({
  userId,
  code = "SESSION_REVOKED",
  reason = "",
  newTokenVersion = null,
  banExpiresAt = null,
  disconnectSockets = false,
} = {}) {
  if (!userId) return;
  const uidStr = String(userId);
  invalidateUserStatusCache(uidStr);

  const io = getIo();
  if (!io) return;

  const payload = {
    userId: uidStr,
    code,
    reason,
    newTokenVersion: newTokenVersion !== null && newTokenVersion !== undefined ? Number(newTokenVersion) : null,
    banExpiresAt: banExpiresAt ? new Date(banExpiresAt).toISOString() : null,
    revokedAt: new Date().toISOString(),
  };

  io.to(`user:${uidStr}`).emit("session:revoked", payload);

  if (code === "ACCOUNT_LOCKED" || code === "ACCOUNT_BANNED") {
    const legacyBanPayload = {
      userId: uidStr,
      reason,
      banExpiresAt: payload.banExpiresAt,
      bannedAt: payload.revokedAt,
    };
    io.to(`user:${uidStr}`).emit("account_banned", legacyBanPayload);
    io.to(`user:${uidStr}`).emit("account:banned", legacyBanPayload);
  }

  if (disconnectSockets) {
    setTimeout(() => {
      try {
        const userRoom = io.sockets.adapter.rooms.get(`user:${uidStr}`);
        if (userRoom) {
          for (const socketId of userRoom) {
            const s = io.sockets.sockets.get(socketId);
            if (s) s.disconnect(true);
          }
        }
      } catch (err) {
        console.warn("[SessionRevocation] Lỗi ngắt kết nối socket:", err.message);
      }
    }, 1200);
  }
}

module.exports = {
  emitSessionRevoked,
};

