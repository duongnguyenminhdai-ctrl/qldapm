const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    type: {
      type: String,
      enum: [
        "FILE_SHARED",
        "ROOM_INVITE",
        "STREAK_ALERT",
        "MESSAGE",
        "SYSTEM",
        "TRANSCRIPT",
        "CARD_REWARD",
        "FRIEND_REQUEST",
        "FRIEND_ACCEPTED",
        "PAYMENT_SUCCESS",
      ],
      default: "SYSTEM",
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    link: {
      type: String,
      default: "",
      trim: true,
    },
    unreadMessageCount: {
      type: Number,
      default: 1,
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    // Cho phép cập nhật createdAt khi gộp tin nhắn mới từ cùng người gửi để luôn nhảy lên đầu stack
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: false,
    },
  },
  {
    timestamps: true,
  }
);

// Compound index for querying user notifications sorted by recency
notificationSchema.index({ recipient: 1, createdAt: -1 });

const Notification = mongoose.model("Notification", notificationSchema);

module.exports = Notification;
