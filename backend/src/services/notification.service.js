const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const User = require("../models/User");
const { getIo } = require("../config/socketInstance");

/**
 * Hàm helper cốt lõi: Tạo thông báo, lưu MongoDB và bắn socket realtime
 * @param {Object} params
 * @param {string|mongoose.Types.ObjectId} params.recipientId - ID người nhận
 * @param {string|mongoose.Types.ObjectId|null} [params.senderId=null] - ID người gửi (null nếu là hệ thống)
 * @param {'FILE_SHARED'|'ROOM_INVITE'|'STREAK_ALERT'|'SYSTEM'|'MESSAGE'|'TRANSCRIPT'|'CARD_REWARD'|'FRIEND_REQUEST'|'FRIEND_ACCEPTED'|'PAYMENT_SUCCESS'} [params.type='SYSTEM']
 * @param {string} params.title - Tiêu đề thông báo
 * @param {string} params.message - Nội dung thông báo
 * @param {string} [params.link=''] - URL chuyển hướng
 * @param {Object} [params.metadata={}] - Metadata mở rộng (vd: { kind: "PHONE_VERIFY_REMINDER" })
 * @param {string} [params.dedupKey=''] - Khóa khử trùng realtime gửi xuống client
 */
async function createAndSendNotification({
  recipientId,
  senderId = null,
  type = "SYSTEM",
  title,
  message,
  link = "",
  metadata = {},
  dedupKey = "",
}) {
  try {
    if (!recipientId || !mongoose.Types.ObjectId.isValid(recipientId)) {
      console.warn("[NotificationService] recipientId không hợp lệ:", recipientId);
      return null;
    }

    let validSenderId = null;
    if (senderId && mongoose.Types.ObjectId.isValid(senderId)) {
      validSenderId = senderId;
    }

    const safeMetadata =
      metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {};

    let doc;
    if (type === "MESSAGE" && validSenderId) {
      // Gộp thông báo tin nhắn từ cùng 1 người gửi để chống spam
      const existing = await Notification.findOne({
        recipient: recipientId,
        sender: validSenderId,
        type: "MESSAGE",
      }).sort({ createdAt: -1 });

      if (existing) {
        const nextCount = existing.isRead ? 1 : (existing.unreadMessageCount || 1) + 1;
        const now = new Date();
        const nextMetadata =
          Object.keys(safeMetadata).length > 0
            ? { ...(existing.metadata || {}), ...safeMetadata }
            : existing.metadata || {};

        // Cập nhật trực tiếp createdAt = now (timestamps: false) để MongoDB thực sự đẩy thông báo lên đầu stack
        doc = await Notification.findByIdAndUpdate(
          existing._id,
          {
            $set: {
              title: title || "Tin nhắn mới",
              message: message || "",
              link: link || "",
              isRead: false,
              unreadMessageCount: nextCount,
              metadata: nextMetadata,
              createdAt: now,
              updatedAt: now,
            },
          },
          { new: true, timestamps: false }
        );

        // Xóa mọi bản ghi MESSAGE trùng lặp khác từ sender này nếu có
        await Notification.deleteMany({
          _id: { $ne: existing._id },
          recipient: recipientId,
          sender: validSenderId,
          type: "MESSAGE",
        });
      } else {
        doc = await Notification.create({
          recipient: recipientId,
          sender: validSenderId,
          type: "MESSAGE",
          title: title || "Tin nhắn mới",
          message: message || "",
          link: link || "",
          metadata: safeMetadata,
          isRead: false,
          unreadMessageCount: 1,
        });
      }
    } else {
      doc = await Notification.create({
        recipient: recipientId,
        sender: validSenderId,
        type: type || "SYSTEM",
        title: title || "Thông báo mới",
        message: message || "",
        link: link || "",
        metadata: safeMetadata,
        isRead: false,
        unreadMessageCount: 1,
      });
    }

    const populated = await Notification.findById(doc._id).populate(
      "sender",
      "name email avatar"
    );

    const payload = populated?.toObject ? populated.toObject() : { ...populated };
    const resolvedDedupKey = dedupKey || safeMetadata.kind || "";
    if (resolvedDedupKey) {
      payload.dedupKey = resolvedDedupKey;
    }

    const io = getIo();
    if (io) {
      io.to(`user:${recipientId}`).emit("notification:new", payload);
    }

    return populated;
  } catch (err) {
    console.error("[NotificationService] Lỗi tạo và gửi thông báo:", err.message);
    return null;
  }
}

/**
 * Gửi thông báo đến nhiều người cùng lúc (ví dụ: các thành viên trong phòng học)
 */
async function sendNotificationToMultiple({
  recipientIds = [],
  senderId = null,
  type = "SYSTEM",
  title,
  message,
  link = "",
  metadata = {},
  dedupKey = "",
}) {
  const promises = recipientIds
    .filter((id) => id && String(id) !== String(senderId))
    .map((recipientId) =>
      createAndSendNotification({
        recipientId,
        senderId,
        type,
        title,
        message,
        link,
        metadata,
        dedupKey,
      })
    );

  return Promise.allSettled(promises);
}

const streakCheckingLocks = new Set();

/**
 * Tính thời điểm bắt đầu của chu kỳ 24h hiện tại (lấy mốc 6:00 sáng)
 * Chu kỳ từ 06:00:00 hôm nay đến 05:59:59 sáng mai.
 * Nếu hiện tại trước 06:00:00 sáng thì chu kỳ bắt đầu từ 06:00:00 sáng hôm qua.
 */
function getCurrentStreakCycleStart() {
  const now = new Date();
  const cycleStart = new Date(now);
  if (now.getHours() < 6) {
    cycleStart.setDate(cycleStart.getDate() - 1);
  }
  cycleStart.setHours(6, 0, 0, 0);
  return cycleStart;
}

/**
 * Kiểm tra và tạo cảnh báo Streak (STREAK_ALERT) nếu người dùng chưa học hôm nay.
 * Quy định nghiêm ngặt: 24h chỉ gửi tối đa 1 lần, chu kỳ tính từ mốc 6:00 sáng.
 */
async function checkAndSendStreakAlert(userId) {
  const uidStr = String(userId || "");
  if (!uidStr) return null;

  if (streakCheckingLocks.has(uidStr)) {
    return null;
  }
  streakCheckingLocks.add(uidStr);

  try {
    const cycleStart = getCurrentStreakCycleStart();

    // Khóa nguyên tử theo chu kỳ 24h trên User (chặn race condition khi client gọi song song)
    const claimedUser = await User.findOneAndUpdate(
      {
        _id: userId,
        $and: [
          {
            $or: [
              { lastStreakAlertSentAt: null },
              { lastStreakAlertSentAt: { $exists: false } },
              { lastStreakAlertSentAt: { $lt: cycleStart } },
            ],
          },
          {
            $or: [
              { lastStudyDate: null },
              { lastStudyDate: { $exists: false } },
              { lastStudyDate: { $lt: cycleStart } },
            ],
          },
        ],
      },
      { $set: { lastStreakAlertSentAt: new Date() } },
      { new: true }
    );

    if (!claimedUser) {
      return null;
    }

    // Kiểm tra xem trong DB đã có thông báo STREAK_ALERT được tạo trong chu kỳ này chưa
    const recentAlert = await Notification.findOne({
      recipient: userId,
      type: "STREAK_ALERT",
      createdAt: { $gte: cycleStart },
    });

    if (recentAlert) {
      await User.updateOne(
        { _id: userId },
        { $set: { lastStreakAlertSentAt: recentAlert.createdAt } }
      );
      return null;
    }

    const currentStreak = claimedUser.streak || 1;
    const notif = await createAndSendNotification({
      recipientId: userId,
      senderId: null,
      type: "STREAK_ALERT",
      title: `🔥 Giữ vững chuỗi streak ${currentStreak} ngày!`,
      message: `Hôm nay bạn chưa có phiên học nào. Hãy vào ngay một phòng học để tiếp tục duy trì ngọn lửa học tập nhé!`,
      link: "/dashboard",
      dedupKey: `STREAK_ALERT_${cycleStart.toISOString().slice(0, 10)}`,
    });

    return notif;
  } catch (err) {
    console.error("[NotificationService] Lỗi kiểm tra streak alert:", err.message);
    return null;
  } finally {
    setTimeout(() => {
      streakCheckingLocks.delete(uidStr);
    }, 5000);
  }
}

module.exports = {
  createAndSendNotification,
  sendNotificationToMultiple,
  checkAndSendStreakAlert,
};
