const mongoose = require("mongoose");

const otpVerificationSchema = new mongoose.Schema(
  {
    // Với FIREBASE_PHONE_USED, email chứa địa chỉ nội bộ tạo từ số điện thoại.
    // Địa chỉ này chỉ dùng để lưu bản ghi xác minh, không dùng để gửi thư.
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
    // REGISTER giữ tên và mật khẩu đã băm cho tới khi xác minh thành công.
    // FIREBASE_PHONE_USED lưu thông tin phiên và tokenHash để phát hiện dùng lại.
    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    // Mỗi lần xác minh OTP chiếm một lượt trước khi so khớp mã.
    // Gửi lại mã thành công sẽ đặt số lượt đã dùng về 0.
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

// Lọc theo email và type để tách mã đăng ký khỏi mã quên mật khẩu.
// Trong mỗi nhóm, createdAt giảm dần đưa bản ghi mới nhất lên đầu khi gửi lại mã.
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
