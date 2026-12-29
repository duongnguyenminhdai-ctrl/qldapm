const mongoose = require("mongoose");

const otpVerificationSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    // REGISTER và RESET_PASSWORD lưu mã OTP đã băm. RESET_TOKEN lưu jti của JWT,
    // còn FIREBASE_PHONE_USED lưu giá trị băm của phiên xác minh điện thoại.
    otpHash: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: ["REGISTER", "RESET_PASSWORD", "RESET_TOKEN", "FIREBASE_PHONE_USED"],
      required: true,
      index: true,
    },
    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    attempts: {
      type: Number,
      default: 0,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 }, // Tự động xóa khỏi MongoDB sau khi expiresAt hết hạn (TTL index)
    },
  },
  {
    timestamps: true,
  }
);

// Hỗ trợ truy vấn nhanh theo email + type
otpVerificationSchema.index({ email: 1, type: 1, createdAt: -1 });
// Đảm bảo mỗi Firebase Phone ID Token / phiên SMS chỉ được tiêu thụ duy nhất 1 lần
otpVerificationSchema.index(
  { type: 1, otpHash: 1 },
  {
    unique: true,
    partialFilterExpression: { type: "FIREBASE_PHONE_USED" },
  }
);

const OtpVerification = mongoose.model(
  "OtpVerification",
  otpVerificationSchema
);

module.exports = OtpVerification;
