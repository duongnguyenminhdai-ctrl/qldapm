const { getIo } = require("../config/socketInstance");
const { invalidateUserStatusCache } = require("../middlewares/authMiddleware");

function collectUserSockets(io, uidStr) {
  const matched = new Set();
  if (!io || !uidStr) return matched;

  try {
    const userRoom = io.sockets.adapter.rooms.get(`user:${uidStr}`);
    if (userRoom) {
      for (const socketId of userRoom) {
        const s = io.sockets.sockets.get(socketId);
        if (s) matched.add(s);
      }
    }
  } catch (_) {}

  try {
    for (const s of io.sockets.sockets.values()) {
      const sid = String(
        s.authUserId || s.userId || s.userData?.id || s.userData?._id || ""
      );
      if (sid === uidStr) {
        matched.add(s);
      }
    }
  } catch (_) {}

  return matched;
}

function shouldDisconnectSocket(socket, newTokenVersion) {
  if (newTokenVersion === null || newTokenVersion === undefined) return true;
  const targetTv = Number(newTokenVersion);
  if (!Number.isFinite(targetTv)) return true;
  const socketTv = socket.authTokenVersion ?? socket.authUser?.tv;
  if (socketTv === null || socketTv === undefined) return true;
  return Number(socketTv) < targetTv;
}

/**
 * Phát sự kiện thu hồi phiên realtime qua Socket.io (room `user:${userId}` và mọi socket khớp authUserId/userId)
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

  const parsedTv =
    newTokenVersion !== null && newTokenVersion !== undefined
      ? Number(newTokenVersion)
      : null;

  const payload = {
    userId: uidStr,
    code,
    reason,
    newTokenVersion: parsedTv,
    banExpiresAt: banExpiresAt ? new Date(banExpiresAt).toISOString() : null,
    revokedAt: new Date().toISOString(),
  };

  const legacyBanPayload =
    code === "ACCOUNT_LOCKED" || code === "ACCOUNT_BANNED" || code === "ACCOUNT_DELETED"
      ? {
          userId: uidStr,
          reason,
          banExpiresAt: payload.banExpiresAt,
          bannedAt: payload.revokedAt,
        }
      : null;

  // Phát trực tiếp tới từng socket khớp userId (kể cả socket chưa emit user:authenticate)
  const matchedSockets = collectUserSockets(io, uidStr);
  for (const s of matchedSockets) {
    s.emit("session:revoked", payload);
    if (legacyBanPayload) {
      s.emit("account_banned", legacyBanPayload);
      s.emit("account:banned", legacyBanPayload);
    }
    if (disconnectSockets && shouldDisconnectSocket(s, parsedTv)) {
      // Đánh dấu thu hồi đồng bộ ngay lập tức trước khi đóng kết nối
      s.authRevoked = true;
    }
  }

  // Fallback emit tới room user:${uidStr} cho trường hợp socket chưa nằm trong map tại thời điểm duyệt
  if (matchedSockets.size === 0) {
    io.to(`user:${uidStr}`).emit("session:revoked", payload);
    if (legacyBanPayload) {
      io.to(`user:${uidStr}`).emit("account_banned", legacyBanPayload);
      io.to(`user:${uidStr}`).emit("account:banned", legacyBanPayload);
    }
  }

  if (disconnectSockets) {
    setTimeout(() => {
      try {
        const socketsToClose = collectUserSockets(io, uidStr);
        for (const s of socketsToClose) {
          if (shouldDisconnectSocket(s, parsedTv)) {
            s.authRevoked = true;
            s.disconnect(true);
          }
        }
        if (parsedTv === null && typeof io.in === "function") {
          io.in(`user:${uidStr}`).disconnectSockets(true);
        }
      } catch (err) {
        console.warn("[SessionRevocation] Lỗi ngắt kết nối socket:", err.message);
      }
    }, 250);
  }
}

module.exports = {
  emitSessionRevoked,
};

