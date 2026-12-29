const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { OAuth2Client } = require("google-auth-library");
const User = require("../models/User");
const OtpVerification = require("../models/OtpVerification");
const Notification = require("../models/Notification");
const { sendOtpEmail } = require("../utils/mailer");
const {
  normalizeVietnamPhone,
  verifyFirebasePhoneToken,
  revokeFirebaseUserTokens,
} = require("../utils/firebaseAdmin");
const {
  calculateStreakUpdate,
  getVietnamDateString,
  resolveEffectiveMaxStreak,
} = require("../utils/streakHelper");
const {
  generateToken,
  getJwtSecret,
  invalidateUserStatusCache,
  resolveActiveLockStatus,
} = require("../middlewares/authMiddleware");
const { emitSessionRevoked } = require("../utils/sessionRevocation");
const { createAndSendNotification } = require("../services/notification.service");

/**
 * Sinh mã OTP 6 chữ số ngẫu nhiên an toàn và bản băm bcrypt tương ứng.
 */
const createOtpPair = async () => {
  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = await bcrypt.hash(otp, 10);
  return { otp, otpHash };
};

/**
 * Gửi email OTP thực; trả HTTP 503 nếu nhà cung cấp email lỗi để tránh phát hành OTP chưa gửi được.
 */
const sendOtpOrFail = async ({ res, email, otp, type, name = "", errorMessage }) => {
  try {
    await sendOtpEmail({ email, otp, type, name });
    return true;
  } catch (mailError) {
    console.error(`[Auth] Lỗi gửi email OTP (${type}):`, mailError?.message || mailError);
    res.status(503).json({
      success: false,
      message:
        errorMessage ||
        "Không thể gửi mã xác thực OTP tới email lúc này. Vui lòng thử lại sau ít phút.",
    });
    return false;
  }
};

const syncUserStreak = async (user, { persist = true } = {}) => {
  const streakUpdate = calculateStreakUpdate(user);
  if (!streakUpdate.shouldUpdate) return false;
  user.streak = streakUpdate.streak;
  user.maxStreak = streakUpdate.maxStreak;
  user.lastActiveDate = streakUpdate.lastActiveDate;
  if (persist) {
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          streak: streakUpdate.streak,
          maxStreak: streakUpdate.maxStreak,
          lastActiveDate: streakUpdate.lastActiveDate,
        },
      }
    );
  }
  return true;
};

const PHONE_VERIFY_REMINDER_TITLE = "Xác minh số điện thoại để bảo mật tài khoản";

/**
 * Tạo thông báo nhắc xác minh số điện thoại (khóa nguyên tử 1 lần / user chưa xác minh SĐT)
 */
const ensurePhoneVerificationReminder = async (user) => {
  if (!user || user.phoneVerified || user.deletedAt || user.phoneVerifyReminderSentAt) return;

  // Khóa nguyên tử trên User để tránh bắn trùng khi nhiều request /me chạy đồng thời
  const claimed = await User.findOneAndUpdate(
    {
      _id: user._id,
      phoneVerified: { $ne: true },
      deletedAt: null,
      phoneVerifyReminderSentAt: null,
    },
    { $set: { phoneVerifyReminderSentAt: new Date() } },
    { new: true }
  );
  if (!claimed) return;

  const existingList = await Notification.find({
    recipient: user._id,
    $or: [
      { "metadata.kind": "PHONE_VERIFY_REMINDER" },
      { title: PHONE_VERIFY_REMINDER_TITLE },
    ],
  })
    .sort({ createdAt: -1 })
    .select("_id metadata");

  if (existingList.length > 0) {
    const [latest, ...duplicates] = existingList;
    if (latest && latest.metadata?.kind !== "PHONE_VERIFY_REMINDER") {
      await Notification.updateOne(
        { _id: latest._id },
        { $set: { "metadata.kind": "PHONE_VERIFY_REMINDER" } }
      ).catch(() => {});
    }
    if (duplicates.length > 0) {
      await Notification.deleteMany({
        _id: { $in: duplicates.map((d) => d._id) },
      }).catch(() => {});
    }
    return;
  }

  await createAndSendNotification({
    recipientId: user._id,
    type: "SYSTEM",
    title: PHONE_VERIFY_REMINDER_TITLE,
    message:
      "Tài khoản của bạn chưa xác minh số điện thoại. Hãy xác minh SĐT qua SMS trong Hồ sơ để tăng bảo mật và hỗ trợ khôi phục mật khẩu khi quên.",
    link: "/profile?tab=info&verifyPhone=1",
    metadata: { kind: "PHONE_VERIFY_REMINDER" },
    dedupKey: "PHONE_VERIFY_REMINDER",
  });
};

const OTP_EMAIL_COOLDOWN_MS = 45 * 1000;
const FIREBASE_CONSUMED_TTL_MS = 15 * 60 * 1000;

/**
 * Kiểm tra cooldown gửi OTP theo từng email để chống spam quota email.
 */
const checkOtpEmailCooldown = async (cleanEmail, type, cooldownMs = OTP_EMAIL_COOLDOWN_MS) => {
  const lastRecord = await OtpVerification.findOne({
    email: cleanEmail,
    type,
  }).sort({ createdAt: -1 });
  if (!lastRecord) return null;
  const elapsed = Date.now() - new Date(lastRecord.updatedAt || lastRecord.createdAt).getTime();
  if (elapsed < cooldownMs) {
    return Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
  }
  return null;
};

/**
 * Tiêu thụ nguyên tử một lần duy nhất Firebase Phone ID Token / phiên SMS (chặn replay & cross-flow reuse).
 */
const consumeFirebasePhoneTokenOnce = async ({ idToken, fb, purpose }) => {
  // Firebase có thể cấp lại ID token cho cùng một lần xác thực SMS.
  // Dùng uid và authTime để nhận ra phiên đó ngay cả khi chuỗi token thay đổi.
  const sessionKeyHash = crypto
    .createHash("sha256")
    .update(`fb_phone:${fb.uid}:${fb.authTime}`)
    .digest("hex");
  const tokenHash = crypto
    .createHash("sha256")
    .update(String(idToken || ""))
    .digest("hex");

  const alreadyUsed = await OtpVerification.findOne({
    type: "FIREBASE_PHONE_USED",
    $or: [{ otpHash: sessionKeyHash }, { "data.tokenHash": tokenHash }],
  })
    .select("_id")
    .lean();

  if (alreadyUsed) {
    return { consumed: false };
  }

  try {
    await OtpVerification.create({
      email: `fb_phone_${fb.localPhone}@consumed.local`,
      otpHash: sessionKeyHash,
      type: "FIREBASE_PHONE_USED",
      data: {
        uid: fb.uid,
        authTime: fb.authTime,
        iat: fb.iat,
        purpose,
        tokenHash,
      },
      expiresAt: new Date(Date.now() + FIREBASE_CONSUMED_TTL_MS),
    });
  } catch (err) {
    // Hai yêu cầu có thể cùng vượt qua bước tìm kiếm. Nếu chỉ mục duy nhất
    // từ chối lần ghi thứ hai, xử lý như một phiên đã được sử dụng.
    if (err?.code === 11000) {
      return { consumed: false };
    }
    throw err;
  }

  revokeFirebaseUserTokens(fb.uid).catch(() => {});
  return { consumed: true };
};

const formatUser = (user) => {
  const maxStreak = resolveEffectiveMaxStreak(user);
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    avatar: user.avatar,
    role: user.role || "USER",
    status: user.status || "ACTIVE",
    birthYear: user.birthYear || null,
    phone: user.phone || "",
    phoneVerified: Boolean(user.phoneVerified),
    phoneVerifiedAt: user.phoneVerifiedAt || null,
    school: user.school || "",
    bio: user.bio || "",
    createdAt: user.createdAt,
    isPro: user.isPro || false,
    isVip: user.isPro || false,
    proExpiresAt: user.proExpiresAt || null,
    vipExpiresAt: user.proExpiresAt || null,
    title: user.equippedTitle || user.activeTitle || user.title || "Nhập môn học giả",
    equippedTitle: user.equippedTitle || user.activeTitle || user.title || "Nhập môn học giả",
    activeTitle: user.activeTitle || user.equippedTitle || user.title || "Nhập môn học giả",
    unlockedTitleIds: user.unlockedTitleIds || ["nhap-mon-hoc-gia", "thieu-uy"],
    streak: user.streak || 1,
    maxStreak,
    longestStreak: maxStreak,
    lastActiveDate: user.lastActiveDate || null,
    totalStudySeconds: user.totalStudySeconds || 0,
    proMonths: user.proMonths || (user.isPro ? 1 : 0),
    dailyStudyMinutes: user.dailyStudyMinutes || 0,
    lastCardRewardDate: user.lastCardRewardDate || null,
    cardDraws: user.cardDraws || 0,
    cardInventory: user.cardInventory || [],
    isVerified: user.isVerified ?? true,
    authProvider: user.authProvider || "LOCAL",
    hasPassword:
      typeof user.hasPassword === "boolean"
        ? user.hasPassword
        : (user.authProvider || "LOCAL") !== "GOOGLE",
    banExpiresAt: user.banExpiresAt || null,
    deletedAt: user.deletedAt || null,
  };
};

/**
 * POST /api/auth/register (đã vô hiệu hóa để bắt buộc xác thực OTP qua email)
 */
const register = async (_req, res) => {
  return res.status(410).json({
    success: false,
    code: "OTP_REGISTRATION_REQUIRED",
    message: "Luồng đăng ký trực tiếp đã ngưng hỗ trợ. Vui lòng đăng ký bằng xác thực OTP qua email.",
  });
};

/**
 * POST /api/auth/register-request-otp
 * Body: { name, email, password, confirmPassword }
 */
const registerRequestOtp = async (req, res, next) => {
  try {
    const { name, email, password, confirmPassword } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Họ và tên là bắt buộc.",
        errors: { name: "Họ và tên là bắt buộc." },
      });
    }

    if (!email || !/^\S+@\S+\.\S+$/.test(email.trim())) {
      return res.status(400).json({
        success: false,
        message: "Email không hợp lệ.",
        errors: { email: "Email không hợp lệ." },
      });
    }

    if (!password || password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu phải có ít nhất 6 ký tự.",
        errors: { password: "Mật khẩu phải có ít nhất 6 ký tự." },
      });
    }

    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu xác nhận không khớp.",
        errors: { confirmPassword: "Mật khẩu xác nhận không khớp." },
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email này đã được sử dụng.",
        errors: { email: "Email này đã được sử dụng." },
      });
    }

    // Cooldown 45 giây theo từng email để chống spam gửi mã OTP
    const waitSec = await checkOtpEmailCooldown(cleanEmail, "REGISTER");
    if (waitSec) {
      return res.status(429).json({
        success: false,
        message: `Vui lòng chờ ${waitSec} giây trước khi yêu cầu gửi lại mã OTP.`,
      });
    }

    // Sinh mã OTP 6 số thực & băm mật khẩu trước khi lưu tạm
    const { otp, otpHash } = await createOtpPair();
    const passwordHash = await bcrypt.hash(password, 10);

    // Chỉ lưu bản ghi OTP sau khi gửi email thực thành công
    const sent = await sendOtpOrFail({
      res,
      email: cleanEmail,
      otp,
      type: "REGISTER",
      name: name.trim(),
    });
    if (!sent) return;

    await OtpVerification.deleteMany({ email: cleanEmail, type: "REGISTER" });
    await OtpVerification.create({
      email: cleanEmail,
      otpHash,
      type: "REGISTER",
      data: {
        name: name.trim(),
        passwordHash,
      },
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    return res.status(200).json({
      success: true,
      message: "Mã xác thực OTP 6 số đã được gửi tới email của bạn. Vui lòng kiểm tra hòm thư (kể cả mục Spam).",
      data: {
        email: cleanEmail,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/register-verify-otp
 * Body: { email, otp }
 */
const registerVerifyOtp = async (req, res, next) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({
        success: false,
        message: "Email và mã OTP là bắt buộc.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.toString().trim();

    // Giữ chỗ nguyên tử cho 1 lần thử trước khi chạy bcrypt.compare (chặn race bypass 5 lần thử)
    const record = await OtpVerification.findOneAndUpdate(
      {
        email: cleanEmail,
        type: "REGISTER",
        expiresAt: { $gt: new Date() },
        attempts: { $lt: 5 },
      },
      { $inc: { attempts: 1 } },
      { sort: { createdAt: -1 }, new: true }
    );

    if (!record) {
      const exhausted = await OtpVerification.deleteMany({
        email: cleanEmail,
        type: "REGISTER",
        attempts: { $gte: 5 },
      });
      if (exhausted.deletedCount > 0) {
        return res.status(400).json({
          success: false,
          message: "Bạn đã nhập sai mã OTP quá 5 lần. Mã đã bị hủy vì lý do bảo mật. Vui lòng yêu cầu mã mới.",
        });
      }

      return res.status(400).json({
        success: false,
        message: "Mã OTP đã hết hạn hoặc không tồn tại. Vui lòng yêu cầu gửi lại mã.",
      });
    }

    const isMatch = await bcrypt.compare(cleanOtp, record.otpHash);
    if (!isMatch) {
      const attempts = Number(record.attempts) || 1;
      if (attempts >= 5) {
        await OtpVerification.deleteOne({ _id: record._id });
        return res.status(400).json({
          success: false,
          message: "Bạn đã nhập sai mã OTP quá 5 lần. Mã đã bị hủy vì lý do bảo mật. Vui lòng yêu cầu mã mới.",
        });
      }
      return res.status(400).json({
        success: false,
        message: `Mã OTP không chính xác. Bạn còn ${5 - attempts} lần thử.`,
      });
    }

    // Tiêu thụ nguyên tử bản ghi OTP ngay lập tức để chống dùng lại hoặc double-submit đồng thời
    const consumedRecord = await OtpVerification.findOneAndDelete({
      _id: record._id,
      type: "REGISTER",
    });
    if (!consumedRecord) {
      return res.status(400).json({
        success: false,
        message: "Mã OTP đã được sử dụng hoặc hết hạn. Vui lòng yêu cầu mã mới.",
      });
    }

    // Kiểm tra xem email đã được tạo chưa
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      await OtpVerification.deleteMany({ email: cleanEmail, type: "REGISTER" });
      return res.status(409).json({
        success: false,
        message: "Email này đã được đăng ký trước đó.",
      });
    }

    // Tạo User chính thức (hỗ trợ cả passwordHash mới và fallback password cũ)
    const userPassword = consumedRecord.data?.passwordHash || consumedRecord.data?.password;
    const user = await User.create({
      name: consumedRecord.data.name,
      email: cleanEmail,
      password: userPassword,
      isVerified: true,
      authProvider: "LOCAL",
      streak: 1,
      lastActiveDate: getVietnamDateString(),
    });

    // Dọn dẹp các OTP REGISTER cũ còn lại (nếu có)
    await OtpVerification.deleteMany({ email: cleanEmail, type: "REGISTER" });

    ensurePhoneVerificationReminder(user).catch(() => {});

    const token = generateToken(user._id, user.tokenVersion || 0);

    return res.status(201).json({
      success: true,
      message: "Đăng ký tài khoản thành công!",
      data: {
        user: formatUser(user),
        token,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/forgot-password-request-otp
 * Body: { email }
 */
const forgotPasswordRequestOtp = async (req, res, next) => {
  try {
    const { email } = req.body;

    if (!email || !/^\S+@\S+\.\S+$/.test(email.trim())) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập địa chỉ email hợp lệ.",
        errors: { email: "Email không hợp lệ." },
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Email này chưa được đăng ký trong hệ thống Virtual Study Room.",
        errors: { email: "Email chưa được đăng ký." },
      });
    }

    const loginLockState = await resolveActiveLockStatus(user._id, user);
    if (loginLockState.isDeleted || loginLockState.isBlocked) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Tài khoản này hiện không khả dụng để đặt lại mật khẩu. Vui lòng liên hệ quản trị viên để được hỗ trợ.",
      });
    }

    // Cooldown 45 giây theo từng email để chống spam gửi mã OTP
    const waitSec = await checkOtpEmailCooldown(cleanEmail, "RESET_PASSWORD");
    if (waitSec) {
      return res.status(429).json({
        success: false,
        message: `Vui lòng chờ ${waitSec} giây trước khi yêu cầu gửi lại mã OTP.`,
      });
    }

    const { otp, otpHash } = await createOtpPair();

    const sent = await sendOtpOrFail({
      res,
      email: cleanEmail,
      otp,
      type: "RESET_PASSWORD",
      name: user.name,
      errorMessage: "Không thể gửi mã OTP đặt lại mật khẩu tới email lúc này. Vui lòng thử lại sau ít phút.",
    });
    if (!sent) return;

    await OtpVerification.deleteMany({ email: cleanEmail, type: "RESET_PASSWORD" });

    await OtpVerification.create({
      email: cleanEmail,
      otpHash,
      type: "RESET_PASSWORD",
      data: { userId: user._id },
      expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    });

    return res.status(200).json({
      success: true,
      message: "Mã xác nhận 6 số đã được gửi tới email của bạn. Vui lòng kiểm tra hòm thư (kể cả mục Spam).",
      data: { email: cleanEmail },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/forgot-password-verify-otp
 * Body: { email, otp }
 */
const forgotPasswordVerifyOtp = async (req, res, next) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({
        success: false,
        message: "Email và mã OTP là bắt buộc.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.toString().trim();

    const record = await OtpVerification.findOneAndUpdate(
      {
        email: cleanEmail,
        type: "RESET_PASSWORD",
        expiresAt: { $gt: new Date() },
        attempts: { $lt: 5 },
      },
      { $inc: { attempts: 1 } },
      { sort: { createdAt: -1 }, new: true }
    );

    if (!record) {
      const exhausted = await OtpVerification.deleteMany({
        email: cleanEmail,
        type: "RESET_PASSWORD",
        attempts: { $gte: 5 },
      });
      if (exhausted.deletedCount > 0) {
        return res.status(400).json({
          success: false,
          message: "Bạn đã nhập sai mã OTP quá 5 lần. Mã đã bị hủy vì lý do bảo mật. Vui lòng yêu cầu mã mới.",
        });
      }
      return res.status(400).json({
        success: false,
        message: "Mã OTP đã hết hạn hoặc không tồn tại. Vui lòng yêu cầu gửi lại mã.",
      });
    }

    const isMatch = await bcrypt.compare(cleanOtp, record.otpHash);
    if (!isMatch) {
      const attempts = Number(record.attempts) || 1;
      if (attempts >= 5) {
        await OtpVerification.deleteOne({ _id: record._id });
        return res.status(400).json({
          success: false,
          message: "Bạn đã nhập sai mã OTP quá 5 lần. Mã đã bị hủy vì lý do bảo mật. Vui lòng yêu cầu mã mới.",
        });
      }
      return res.status(400).json({
        success: false,
        message: `Mã OTP không chính xác. Bạn còn ${5 - attempts} lần thử.`,
      });
    }

    // Tiêu thụ nguyên tử mã OTP đặt lại mật khẩu ngay khi xác thực thành công
    const consumedOtp = await OtpVerification.findOneAndDelete({
      _id: record._id,
      type: "RESET_PASSWORD",
    });
    if (!consumedOtp) {
      return res.status(400).json({
        success: false,
        message: "Mã OTP đã được sử dụng hoặc hết hạn. Vui lòng yêu cầu gửi lại mã.",
      });
    }
    await OtpVerification.deleteMany({ email: cleanEmail, type: "RESET_PASSWORD" });

    // Cấp reset token có thời hạn 15 phút với mã định danh jti một lần dùng
    const resetTokenId = crypto.randomUUID();
    await OtpVerification.deleteMany({ email: cleanEmail, type: "RESET_TOKEN" });
    await OtpVerification.create({
      email: cleanEmail,
      otpHash: resetTokenId,
      type: "RESET_TOKEN",
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });

    const resetToken = jwt.sign(
      { email: cleanEmail, purpose: "RESET_PASSWORD", jti: resetTokenId },
      getJwtSecret(),
      { algorithm: "HS256", expiresIn: "15m" }
    );

    return res.status(200).json({
      success: true,
      message: "Xác thực OTP thành công. Vui lòng nhập mật khẩu mới.",
      data: {
        resetToken,
        email: cleanEmail,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/reset-password
 * Body: { email, resetToken, newPassword, confirmPassword }
 */
const resetPassword = async (req, res, next) => {
  try {
    const { email, resetToken, newPassword, confirmPassword } = req.body;

    if (!email || !resetToken || !newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập đầy đủ thông tin đặt lại mật khẩu.",
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu mới phải có ít nhất 6 ký tự.",
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu xác nhận không khớp.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    // Xác thực resetToken
    let decoded;
    try {
      decoded = jwt.verify(resetToken, getJwtSecret(), { algorithms: ["HS256"] });
      if (
        decoded.purpose !== "RESET_PASSWORD" ||
        decoded.email !== cleanEmail
      ) {
        return res.status(400).json({
          success: false,
          message: "Token đặt lại mật khẩu không hợp lệ.",
        });
      }
    } catch {
      return res.status(400).json({
        success: false,
        message: "Phiên đặt lại mật khẩu đã hết hạn. Vui lòng thao tác lại từ đầu.",
      });
    }

    // Bắt buộc có jti và tiêu thụ nguyên tử resetToken một lần dùng (Single-Use Revocation)
    if (!decoded.jti || typeof decoded.jti !== "string") {
      return res.status(400).json({
        success: false,
        message: "Token đặt lại mật khẩu không hợp lệ.",
      });
    }

    // MongoDB dọn bản ghi hết hạn theo đợt, nên phải kiểm tra expiresAt ngay khi dùng token.
    const validResetRecord = await OtpVerification.findOneAndDelete({
      email: cleanEmail,
      type: "RESET_TOKEN",
      otpHash: decoded.jti,
      expiresAt: { $gt: new Date() },
    });
    if (!validResetRecord) {
      return res.status(400).json({
        success: false,
        message: "Token đặt lại mật khẩu đã được sử dụng hoặc không hợp lệ. Vui lòng thao tác lại từ đầu.",
      });
    }
    await OtpVerification.deleteMany({ email: cleanEmail, type: "RESET_TOKEN" });

    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    const lockState = await resolveActiveLockStatus(user._id, user);
    if (lockState.isDeleted) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DELETED",
        message: "Tài khoản của bạn đã bị xóa bởi Quản trị viên.",
      });
    }
    if (lockState.isBlocked) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_BANNED",
        banExpiresAt: user.banExpiresAt || null,
        message:
          user.banReason ||
          "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
      });
    }

    user.password = newPassword;
    user.hasPassword = true;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    await user.save();
    // JWT cũ bị thu hồi qua tokenVersion khi gọi API. Các kết nối đang mở
    // cần nhận thêm sự kiện thu hồi vì chúng có thể chưa gửi yêu cầu HTTP mới.
    invalidateUserStatusCache(user._id);
    emitSessionRevoked({
      userId: user._id,
      code: "SESSION_REVOKED",
      reason: "Mật khẩu tài khoản vừa được đặt lại. Vui lòng đăng nhập lại.",
      newTokenVersion: user.tokenVersion,
      disconnectSockets: true,
    });

    await OtpVerification.deleteMany({ email: cleanEmail, type: "RESET_PASSWORD" });

    return res.status(200).json({
      success: true,
      message: "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/resend-otp
 * Body: { email, type: 'REGISTER' | 'RESET_PASSWORD' }
 */
const resendOtp = async (req, res, next) => {
  try {
    const { email, type } = req.body;

    if (!email || !type || !["REGISTER", "RESET_PASSWORD"].includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Thông tin yêu cầu gửi lại mã không hợp lệ.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const lastRecord = await OtpVerification.findOne({
      email: cleanEmail,
      type,
    }).sort({ createdAt: -1 });

    if (!lastRecord) {
      return res.status(400).json({
        success: false,
        message: "Không tìm thấy phiên xác thực trước đó. Vui lòng thao tác lại.",
      });
    }

    // Cooldown 45s
    const elapsed = Date.now() - new Date(lastRecord.updatedAt || lastRecord.createdAt).getTime();
    if (elapsed < 45 * 1000) {
      const waitSec = Math.ceil((45 * 1000 - elapsed) / 1000);
      return res.status(429).json({
        success: false,
        message: `Vui lòng chờ ${waitSec} giây trước khi yêu cầu gửi lại mã.`,
      });
    }

    const { otp, otpHash } = await createOtpPair();

    const sent = await sendOtpOrFail({
      res,
      email: cleanEmail,
      otp,
      type,
      name: lastRecord.data?.name || "",
      errorMessage: "Không thể gửi lại mã OTP tới email lúc này. Vui lòng thử lại sau ít phút.",
    });
    if (!sent) return;

    // Chỉ thay mã và đặt lại số lần thử sau khi gửi thư thành công.
    // Cập nhật cùng bản ghi để giữ dữ liệu đăng ký đã nhập ở bước đầu.
    lastRecord.otpHash = otpHash;
    lastRecord.attempts = 0;
    lastRecord.expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    await lastRecord.save();

    return res.status(200).json({
      success: true,
      message: "Mã OTP mới đã được gửi tới email của bạn. Vui lòng kiểm tra hòm thư (kể cả mục Spam).",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/google
 * Body: { credential }
 */
const googleLogin = async (req, res, next) => {
  try {
    const { credential, accessToken } = req.body;

    if (!credential && !accessToken) {
      return res.status(400).json({
        success: false,
        message: "Thiếu token xác thực Google (credential hoặc accessToken).",
      });
    }

    let googleId, email, name, picture, emailVerified;
    const googleClientId = process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_ID.trim();
    if (!googleClientId) {
      return res.status(500).json({
        success: false,
        message: "Chưa cấu hình GOOGLE_CLIENT_ID trên server.",
      });
    }

    if (credential) {
      const googleClient = new OAuth2Client(googleClientId);
      try {
        const ticket = await googleClient.verifyIdToken({
          idToken: credential,
          audience: googleClientId,
        });
        const payload = ticket.getPayload();
        googleId = payload.sub;
        email = payload.email;
        emailVerified = payload.email_verified === true;
        name = payload.name;
        picture = payload.picture;
      } catch (verifyErr) {
        console.error("[Google Auth] Lỗi verifyIdToken:", verifyErr.message);
        return res.status(401).json({
          success: false,
          message: "Xác thực tài khoản Google thất bại hoặc token không hợp lệ.",
        });
      }
    } else if (accessToken) {
      try {
        const [tokeninfoRes, userinfoRes] = await Promise.all([
          fetch(`https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`, {
            signal: AbortSignal.timeout(8000),
          }),
          fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
            signal: AbortSignal.timeout(8000),
          }),
        ]);

        if (!tokeninfoRes.ok || !userinfoRes.ok) {
          return res.status(401).json({
            success: false,
            message: "Token Google truy cập không hợp lệ hoặc đã hết hạn.",
          });
        }

        const tokenInfo = await tokeninfoRes.json();
        const tokenAudience = tokenInfo.aud || tokenInfo.azp || "";
        if (tokenAudience !== googleClientId) {
          return res.status(401).json({
            success: false,
            message: "Token Google không thuộc ứng dụng này.",
          });
        }

        const payload = await userinfoRes.json();
        googleId = payload.sub || tokenInfo.sub;
        email = payload.email || tokenInfo.email;
        emailVerified =
          payload.email_verified === true ||
          payload.email_verified === "true" ||
          tokenInfo.email_verified === true ||
          tokenInfo.email_verified === "true";
        name = payload.name;
        picture = payload.picture;
      } catch (tokenErr) {
        console.error("[Google Auth] Lỗi verify accessToken:", tokenErr.message);
        return res.status(401).json({
          success: false,
          message: "Không thể lấy thông tin người dùng từ Google.",
        });
      }
    }

    if (!email || !emailVerified) {
      return res.status(401).json({
        success: false,
        message: "Email Google chưa được xác minh hoặc không khả dụng.",
      });
    }

    const cleanEmail = email.toLowerCase().trim();
    let user = await User.findOne({ email: cleanEmail });

    if (!user) {
      // Khởi tạo tài khoản mới từ Google
      const randomPassword = crypto.randomBytes(32).toString("hex");
      user = await User.create({
        name: name || "Học viên Google",
        email: cleanEmail,
        password: randomPassword,
        hasPassword: false,
        avatar: picture || "",
        googleId,
        authProvider: "GOOGLE",
        isVerified: true,
        role: "USER",
        status: "ACTIVE",
        streak: 1,
        lastActiveDate: getVietnamDateString(),
      });
    } else {
      const lockState = await resolveActiveLockStatus(user._id, user);
      if (lockState.isDeleted) {
        return res.status(403).json({
          success: false,
          code: "ACCOUNT_DELETED",
          message: "Tài khoản của bạn đã bị xóa bởi Quản trị viên.",
        });
      }
      if (lockState.isBlocked) {
        return res.status(403).json({
          success: false,
          code: "ACCOUNT_BANNED",
          banExpiresAt: user.banExpiresAt || null,
          message:
            user.banReason ||
            "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
        });
      }

      if (user.googleId && googleId && user.googleId !== googleId) {
        return res.status(403).json({
          success: false,
          message: "Tài khoản này đã liên kết với một Google ID khác.",
        });
      }

      let changed = false;
      if (!user.googleId) {
        user.googleId = googleId;
        changed = true;
      }
      if (!user.avatar && picture) {
        user.avatar = picture;
        changed = true;
      }
      if (!user.isVerified) {
        user.isVerified = true;
        changed = true;
      }

      // Cập nhật streak & maxStreak theo giờ Việt Nam
      if (await syncUserStreak(user, { persist: false })) {
        changed = true;
      }

      if (changed) {
        await user.save();
      }
    }

    const token = generateToken(user._id, user.tokenVersion || 0);

    if (
      (user.authProvider || "LOCAL") === "GOOGLE" &&
      (typeof user.hasPassword === "boolean" ? !user.hasPassword : true)
    ) {
      createAndSendNotification({
        recipientId: user._id,
        type: "SYSTEM",
        title: "Thiết lập mật khẩu đăng nhập",
        message:
          "Bạn đang đăng nhập bằng Google và chưa có mật khẩu riêng. Vào Hồ sơ -> Đổi mật khẩu & Bảo mật, nhập mật khẩu bất kỳ ở ô mật khẩu hiện tại (hoặc để trống) rồi đặt mật khẩu mới.",
        link: "/profile?tab=security",
        metadata: { kind: "PASSWORD_SETUP_REMINDER" },
        dedupKey: "PASSWORD_SETUP_REMINDER",
      }).catch(() => {});
    }

    ensurePhoneVerificationReminder(user).catch(() => {});

    return res.status(200).json({
      success: true,
      message: "Đăng nhập Google thành công.",
      data: {
        user: formatUser(user),
        token,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/login
 * Body: { email, password }
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (!email || typeof email !== "string" || !password) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập đầy đủ email và mật khẩu.",
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail }).select(
      "+password"
    );

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Email hoặc mật khẩu không đúng.",
        errors: {
          email: "Email hoặc mật khẩu không đúng.",
        },
      });
    }

    const now = new Date();

    // Nếu khóa tạm thời đã hết hạn, đặt lại bộ đếm nguyên tử
    if (user.lockUntil && new Date(user.lockUntil) <= now) {
      await User.updateOne(
        { _id: user._id, lockUntil: { $lte: now } },
        { $set: { failedLoginAttempts: 0, lockUntil: null } }
      );
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
    }

    // Kiểm tra xem tài khoản có đang bị tạm khóa do nhập sai mật khẩu quá 5 lần không
    if (user.lockUntil && new Date(user.lockUntil) > now) {
      const remainingMin = Math.max(
        1,
        Math.ceil((new Date(user.lockUntil).getTime() - now.getTime()) / (60 * 1000))
      );
      return res.status(423).json({
        success: false,
        code: "ACCOUNT_LOCKED",
        message: `Tài khoản tạm thời bị khóa do nhập sai mật khẩu quá 5 lần. Vui lòng thử lại sau ${remainingMin} phút hoặc dùng chức năng Quên mật khẩu.`,
      });
    }

    // Giữ chỗ nguyên tử trước khi chạy bcrypt.compare (chặn race bypass khóa 5 lần)
    const reserved = await User.findOneAndUpdate(
      {
        _id: user._id,
        $or: [{ lockUntil: null }, { lockUntil: { $lte: now } }],
        failedLoginAttempts: { $lt: 5 },
      },
      { $inc: { failedLoginAttempts: 1 } },
      { new: true, projection: { failedLoginAttempts: 1, lockUntil: 1 } }
    );

    if (!reserved) {
      const freshLock = await User.findById(user._id).select("lockUntil").lean();
      const remainingMin =
        freshLock?.lockUntil && new Date(freshLock.lockUntil) > now
          ? Math.max(
              1,
              Math.ceil((new Date(freshLock.lockUntil).getTime() - now.getTime()) / (60 * 1000))
            )
          : 15;
      return res.status(423).json({
        success: false,
        code: "ACCOUNT_LOCKED",
        message: `Tài khoản tạm thời bị khóa do nhập sai mật khẩu quá 5 lần. Vui lòng thử lại sau ${remainingMin} phút hoặc dùng chức năng Quên mật khẩu.`,
      });
    }

    // Xác thực mật khẩu TRƯỚC khi tiết lộ lý do khóa/xóa tài khoản (chống lộ thông tin pre-auth)
    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      const attempts = Number(reserved.failedLoginAttempts) || 1;
      let warningMsg = "Email hoặc mật khẩu không đúng.";

      if (attempts >= 5) {
        await User.updateOne(
          { _id: user._id },
          {
            $set: {
              lockUntil: new Date(Date.now() + 15 * 60 * 1000),
              failedLoginAttempts: 0,
            },
          }
        );
        warningMsg = "Bạn đã nhập sai mật khẩu 5 lần liên tiếp. Tài khoản đã bị tạm khóa trong 15 phút.";
      } else {
        warningMsg = `Email hoặc mật khẩu không đúng. Còn ${5 - attempts} lần thử trước khi tài khoản bị tạm khóa 15 phút.`;
      }

      return res.status(401).json({
        success: false,
        message: warningMsg,
        errors: {
          password: warningMsg,
        },
      });
    }

    // Mật khẩu đã khớp -> Xóa trạng thái đếm sai mật khẩu
    await User.updateOne(
      { _id: user._id },
      { $set: { failedLoginAttempts: 0, lockUntil: null } }
    );

    // Sau khi xác thực đúng mật khẩu mới trả về trạng thái khóa/xóa chi tiết cho chính chủ
    const loginLockState = await resolveActiveLockStatus(user._id, user);
    if (loginLockState.isDeleted) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DELETED",
        message: "Tài khoản của bạn đã bị xóa bởi Quản trị viên.",
      });
    }
    if (loginLockState.isBlocked) {
      const expiryNotice = user.banExpiresAt
        ? ` Thời hạn mở khóa: ${new Date(user.banExpiresAt).toLocaleString("vi-VN")}.`
        : "";
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_BANNED",
        banExpiresAt: user.banExpiresAt || null,
        message:
          (user.banReason || "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.") +
          expiryNotice,
      });
    }

    // Cập nhật streak & maxStreak theo giờ Việt Nam
    await syncUserStreak(user);

    ensurePhoneVerificationReminder(user).catch(() => {});

    const token = generateToken(user._id, user.tokenVersion || 0);

    return res.status(200).json({
      success: true,
      message: "Đăng nhập thành công.",
      data: {
        user: formatUser(user),
        token,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/auth/me
 */
const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select("-password");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    // Cập nhật streak & maxStreak theo giờ Việt Nam nếu sang ngày mới
    await syncUserStreak(user);

    ensurePhoneVerificationReminder(user).catch(() => {});

    return res.status(200).json({
      success: true,
      data: {
        user: formatUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/auth/profile
 */
const updateProfile = async (req, res, next) => {
  try {
    const { name, avatar, birthYear, phone, school, bio } = req.body;

    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    if (name !== undefined) {
      if (!name || !name.trim()) {
        return res.status(400).json({
          success: false,
          message: "Họ và tên không được để trống.",
          errors: { name: "Họ và tên không được để trống." },
        });
      }
      user.name = name.trim();
    }

    if (avatar !== undefined) {
      user.avatar = typeof avatar === "string" ? avatar.trim() : "";
    }

    if (birthYear !== undefined) {
      if (birthYear === null || birthYear === "") {
        user.birthYear = null;
      } else {
        const year = Number(birthYear);
        const currentYear = new Date().getFullYear();
        if (isNaN(year) || year < 1920 || year > currentYear) {
          return res.status(400).json({
            success: false,
            message: `Năm sinh không hợp lệ (từ 1920 đến ${currentYear}).`,
            errors: { birthYear: `Năm sinh không hợp lệ (từ 1920 đến ${currentYear}).` },
          });
        }
        user.birthYear = year;
      }
    }

    if (phone !== undefined) {
      const cleanPhone = typeof phone === "string" ? phone.trim() : "";
      if (cleanPhone && !/^[0-9+() -]{8,15}$/.test(cleanPhone)) {
        return res.status(400).json({
          success: false,
          message: "Số điện thoại không hợp lệ.",
          errors: { phone: "Số điện thoại không hợp lệ." },
        });
      }
      const norm = cleanPhone ? normalizeVietnamPhone(cleanPhone) : null;
      const nextPhone = norm?.valid ? norm.local : cleanPhone;
      if (nextPhone !== (user.phone || "")) {
        user.phoneVerified = false;
        user.phoneVerifiedAt = null;
      }
      user.phone = nextPhone;
    }

    if (school !== undefined) {
      user.school = typeof school === "string" ? school.trim().slice(0, 100) : "";
    }

    if (bio !== undefined) {
      user.bio = typeof bio === "string" ? bio.trim().slice(0, 300) : "";
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Cập nhật hồ sơ thành công.",
      data: {
        user: formatUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/auth/change-password
 */
const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!newPassword || !confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập mật khẩu mới và xác nhận mật khẩu.",
      });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu mới phải có ít nhất 6 ký tự.",
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Xác nhận mật khẩu mới không khớp.",
      });
    }

    const user = await User.findById(req.user.id).select("+password");
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    const requiresCurrentPassword =
      typeof user.hasPassword === "boolean"
        ? user.hasPassword
        : (user.authProvider || "LOCAL") !== "GOOGLE";
    if (requiresCurrentPassword) {
      if (!currentPassword) {
        return res.status(400).json({
          success: false,
          message: "Vui lòng nhập đầy đủ mật khẩu hiện tại, mật khẩu mới và xác nhận mật khẩu.",
        });
      }
      if (newPassword === currentPassword) {
        return res.status(400).json({
          success: false,
          message: "Mật khẩu mới không được trùng với mật khẩu hiện tại.",
        });
      }
      const isMatch = await user.matchPassword(currentPassword);
      if (!isMatch) {
        return res.status(400).json({
          success: false,
          message: "Mật khẩu hiện tại không chính xác.",
        });
      }
    }

    user.password = newPassword;
    user.hasPassword = true;
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    await user.save();
    invalidateUserStatusCache(user._id);
    emitSessionRevoked({
      userId: user._id,
      code: "SESSION_REVOKED",
      reason: "Mật khẩu tài khoản vừa được thay đổi từ một thiết bị khác. Vui lòng đăng nhập lại.",
      newTokenVersion: user.tokenVersion,
      disconnectSockets: true,
    });

    // Người đổi mật khẩu đã xác thực nên thiết bị này nhận JWT theo phiên bản mới.
    // Luồng đặt lại mật khẩu qua OTP yêu cầu người dùng đăng nhập lại.
    const freshToken = generateToken(user._id, user.tokenVersion);

    return res.status(200).json({
      success: true,
      message: requiresCurrentPassword
        ? "Đổi mật khẩu thành công. Vui lòng ghi nhớ mật khẩu mới của bạn."
        : "Đã thiết lập mật khẩu đăng nhập thành công! Từ giờ bạn có thể đăng nhập bằng Email và mật khẩu.",
      data: {
        token: freshToken,
        hasPassword: true,
        user: formatUser(user),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/phone/check-available
 * Body: { phone }
 */
const checkPhoneAvailable = async (req, res, next) => {
  try {
    const { phone } = req.body || {};
    const norm = normalizeVietnamPhone(phone);
    if (!norm.valid) {
      return res.status(400).json({
        success: false,
        available: false,
        message: norm.reason,
      });
    }

    const existingOwner = await User.findOne({
      _id: { $ne: req.user.id },
      phone: norm.local,
      phoneVerified: true,
    }).select("_id");

    if (existingOwner) {
      return res.status(200).json({
        success: true,
        available: false,
        message: "Số điện thoại này đã được xác minh trên một tài khoản khác.",
      });
    }

    return res.status(200).json({
      success: true,
      available: true,
      phone: norm.local,
      message: "Số điện thoại hợp lệ và sẵn sàng xác minh.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/phone/verify
 * Body: { idToken }
 */
const verifyPhoneFirebase = async (req, res, next) => {
  try {
    const { idToken } = req.body || {};
    let fb;
    try {
      fb = await verifyFirebasePhoneToken(idToken, { maxAgeSeconds: 600 });
    } catch (fbErr) {
      const status = fbErr?.code === "FIREBASE_NOT_CONFIGURED" ? 503 : 400;
      return res.status(status).json({
        success: false,
        code: fbErr?.code || "FIREBASE_PHONE_ERROR",
        message: fbErr?.message || "Xác thực Firebase SMS thất bại.",
      });
    }

    const tokenConsume = await consumeFirebasePhoneTokenOnce({
      idToken,
      fb,
      purpose: "PHONE_VERIFY",
    });
    if (!tokenConsume.consumed) {
      return res.status(400).json({
        success: false,
        code: "FIREBASE_TOKEN_REPLAYED",
        message: "Phiên xác thực SMS OTP này đã được sử dụng. Vui lòng yêu cầu mã SMS mới.",
      });
    }

    const user = await User.findById(req.user.id);
    if (!user || user.deletedAt) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    const existingOwner = await User.findOne({
      _id: { $ne: user._id },
      phone: fb.localPhone,
      phoneVerified: true,
    }).select("_id");

    if (existingOwner) {
      return res.status(409).json({
        success: false,
        message: "Số điện thoại này đã được xác minh bởi tài khoản khác.",
      });
    }

    user.phone = fb.localPhone;
    user.phoneVerified = true;
    user.phoneVerifiedAt = new Date();
    await user.save();

    await Notification.updateMany(
      {
        recipient: user._id,
        isRead: false,
        $or: [
          { "metadata.kind": "PHONE_VERIFY_REMINDER" },
          { title: PHONE_VERIFY_REMINDER_TITLE },
        ],
      },
      { $set: { isRead: true } }
    ).catch(() => {});

    return res.status(200).json({
      success: true,
      message: `Xác minh số điện thoại ${fb.localPhone} qua SMS thành công!`,
      data: {
        phone: fb.localPhone,
        user: formatUser(user),
      },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Số điện thoại này đã được xác minh bởi tài khoản khác.",
      });
    }
    next(error);
  }
};

/**
 * POST /api/auth/forgot-password-phone/check
 * Body: { phone }
 */
const forgotPasswordPhoneCheck = async (req, res, next) => {
  try {
    const { phone } = req.body || {};
    const norm = normalizeVietnamPhone(phone);
    if (!norm.valid) {
      return res.status(400).json({
        success: false,
        message: norm.reason,
      });
    }

    const user = await User.findOne({
      phone: norm.local,
      phoneVerified: true,
      deletedAt: null,
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message:
          "Số điện thoại này chưa được xác minh trên tài khoản nào. Vui lòng dùng phương thức Email.",
      });
    }

    const lockState = await resolveActiveLockStatus(user._id, user);
    if (lockState.isDeleted || lockState.isBlocked) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_UNAVAILABLE",
        message: "Tài khoản liên kết với số điện thoại này hiện không khả dụng. Vui lòng liên hệ quản trị viên để được hỗ trợ.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Tìm thấy tài khoản đã xác minh SĐT.",
      data: {
        phone: norm.local,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/forgot-password-phone/verify
 * Body: { idToken }
 */
const forgotPasswordPhoneVerify = async (req, res, next) => {
  try {
    const { idToken } = req.body || {};
    let fb;
    try {
      fb = await verifyFirebasePhoneToken(idToken, { maxAgeSeconds: 600 });
    } catch (fbErr) {
      const status = fbErr?.code === "FIREBASE_NOT_CONFIGURED" ? 503 : 400;
      return res.status(status).json({
        success: false,
        code: fbErr?.code || "FIREBASE_PHONE_ERROR",
        message: fbErr?.message || "Xác thực SMS OTP Firebase thất bại.",
      });
    }

    const tokenConsume = await consumeFirebasePhoneTokenOnce({
      idToken,
      fb,
      purpose: "FORGOT_PASSWORD_PHONE",
    });
    if (!tokenConsume.consumed) {
      return res.status(400).json({
        success: false,
        code: "FIREBASE_TOKEN_REPLAYED",
        message: "Phiên xác thực SMS OTP này đã được sử dụng. Vui lòng yêu cầu mã SMS mới.",
      });
    }

    const user = await User.findOne({
      phone: fb.localPhone,
      phoneVerified: true,
      deletedAt: null,
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài khoản nào đã xác minh số điện thoại này.",
      });
    }

    const lockState = await resolveActiveLockStatus(user._id, user);
    if (lockState.isDeleted) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DELETED",
        message: "Tài khoản của bạn đã bị xóa bởi Quản trị viên.",
      });
    }
    if (lockState.isBlocked) {
      const expiryNotice = user.banExpiresAt
        ? ` Thời hạn mở khóa: ${new Date(user.banExpiresAt).toLocaleString("vi-VN")}.`
        : "";
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_BANNED",
        banExpiresAt: user.banExpiresAt || null,
        message:
          (user.banReason || "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.") +
          expiryNotice,
      });
    }

    const resetJti = crypto.randomUUID();
    const resetToken = jwt.sign(
      {
        email: user.email,
        phone: fb.localPhone,
        purpose: "RESET_PASSWORD",
        jti: resetJti,
      },
      getJwtSecret(),
      { algorithm: "HS256", expiresIn: "10m" }
    );

    await OtpVerification.deleteMany({ email: user.email, type: "RESET_TOKEN" });
    await OtpVerification.create({
      email: user.email,
      otpHash: resetJti,
      type: "RESET_TOKEN",
      data: { userId: user._id, via: "PHONE_SMS" },
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    });

    return res.status(200).json({
      success: true,
      message: "Xác thực SMS OTP thành công! Vui lòng đặt mật khẩu mới.",
      data: {
        resetToken,
        email: user.email,
        phone: fb.localPhone,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
  registerRequestOtp,
  registerVerifyOtp,
  forgotPasswordRequestOtp,
  forgotPasswordVerifyOtp,
  resetPassword,
  resendOtp,
  googleLogin,
  checkPhoneAvailable,
  verifyPhoneFirebase,
  forgotPasswordPhoneCheck,
  forgotPasswordPhoneVerify,
};

