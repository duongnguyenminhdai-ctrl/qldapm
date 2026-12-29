const crypto = require("crypto");
const User = require("../models/User");
const Transaction = require("../models/Transaction");
const ServicePackage = require("../models/ServicePackage");
const { getIo } = require("../config/socketInstance");
const { createAndSendNotification } = require("../services/notification.service");
const { invalidateUserStatusCache } = require("../middlewares/authMiddleware");
const { ALL_TITLES } = require("../constants/titles");

/**
 * Gia hạn gói Pro nguyên tử theo giao dịch VNPay thành công (tránh lost-update & cập nhật proMonths + cache).
 */
async function grantProFromTransaction(updatedTx) {
  const proDays = Number(updatedTx.days) || parseInt(process.env.VNP_PRO_DAYS || "30", 10);
  // proMonths là số tháng quy đổi. Hạn sử dụng tính theo số ngày của đơn
  // để việc làm tròn tháng không làm thay đổi thời gian khách đã mua.
  const addedMonths = Math.max(1, Math.round(proDays / 30));
  const durationMs = proDays * 24 * 60 * 60 * 1000;

  // Dùng bản đọc trước để phân biệt mua mới với gia hạn. MongoDB tính hạn mới
  // từ giá trị lúc ghi để hai đơn thanh toán đồng thời vẫn cộng dồn đủ số ngày.
  const prevUser = await User.findById(updatedTx.userId).select("isPro proExpiresAt");
  const isRenewal = Boolean(
    prevUser?.isPro && prevUser?.proExpiresAt && new Date(prevUser.proExpiresAt) > new Date()
  );

  const updatedUser = await User.findOneAndUpdate(
    { _id: updatedTx.userId },
    [
      {
        $set: {
          isPro: true,
          title: "VIP",
          proMonths: { $add: [{ $ifNull: ["$proMonths", 0] }, addedMonths] },
          proExpiresAt: {
            $add: [
              {
                $cond: [
                  { $and: ["$isPro", { $gt: ["$proExpiresAt", "$$NOW"] }] },
                  "$proExpiresAt",
                  "$$NOW",
                ],
              },
              durationMs,
            ],
          },
        },
      },
    ],
    { new: true }
  );
  invalidateUserStatusCache(updatedTx.userId);

  const proExpiresAt = updatedUser?.proExpiresAt || new Date(Date.now() + durationMs);
  const io = getIo?.();
  // isPro và isVip cùng biểu thị một quyền. Dùng chung proExpiresAt
  // cho cả hai tên trường để các màn hình hiển thị cùng một hạn sử dụng.
  const vipPayload = {
    isPro: true,
    isVip: true,
    proExpiresAt,
    vipExpiresAt: proExpiresAt,
    title: "VIP",
  };
  if (io) {
    io.to(`user:${updatedTx.userId}`).emit("user:pro-updated", vipPayload);
    io.to(`user:${updatedTx.userId}`).emit("user:updated", vipPayload);
  }

  const dateFormatted = new Date(proExpiresAt).toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  createAndSendNotification({
    recipientId: updatedTx.userId,
    type: "PAYMENT_SUCCESS",
    title: isRenewal ? "Gia Hạn VIP Thành Công!" : "Nâng Cấp VIP Thành Công!",
    message: isRenewal
      ? `Bạn đã gia hạn thành công gói đặc quyền VIP (+${proDays} ngày). Hạn sử dụng được cộng dồn đến ${dateFormatted}.`
      : `Chúc mừng! Bạn đã nâng cấp thành công gói VIP ${proDays} ngày với đầy đủ đặc quyền học tập cao cấp.`,
    link: "/profile",
  }).catch((err) => console.error("[Payment] Notification error:", err));

  return { proDays, isRenewal, proExpiresAt };
}

/* =========================================================
 * HELPER: Tạo chữ ký HMAC-SHA512 theo chuẩn chính thức của VNPay
 * ========================================================= */
function sortObject(obj) {
  const sorted = {};
  const str = [];
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      str.push(encodeURIComponent(key));
    }
  }
  str.sort();
  for (let key = 0; key < str.length; key++) {
    sorted[str[key]] = encodeURIComponent(obj[str[key]] ?? "").replace(/%20/g, "+");
  }
  return sorted;
}

// sortObject đã mã hóa các giá trị và đổi khoảng trắng thành dấu cộng.
// Ghép trực tiếp để chuỗi gửi trên URL giống hệt chuỗi dùng để ký.
function buildSignData(sortedObj) {
  return Object.entries(sortedObj)
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

function createHmacSha512(secret, data) {
  return crypto.createHmac("sha512", secret).update(data, "utf-8").digest("hex");
}

function timingSafeEqualHex(expectedHex, providedHex) {
  if (typeof expectedHex !== "string" || typeof providedHex !== "string") return false;
  const a = Buffer.from(expectedHex.toLowerCase(), "utf8");
  const b = Buffer.from(providedHex.toLowerCase(), "utf8");
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Định dạng ngày giờ GMT+7 theo chuẩn VNPay: yyyyMMddHHmmss
 */
function getVnpayDateFormat(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const tzOffset = 7 * 60; // Vietnam GMT+7 in minutes
  const vnTime = new Date(date.getTime() + (tzOffset + date.getTimezoneOffset()) * 60000);
  return (
    vnTime.getFullYear() +
    pad(vnTime.getMonth() + 1) +
    pad(vnTime.getDate()) +
    pad(vnTime.getHours()) +
    pad(vnTime.getMinutes()) +
    pad(vnTime.getSeconds())
  );
}

/* =========================================================
 * POST /api/payment/create-payment-url
 * Tạo URL thanh toán VNPay Sandbox
 * Yêu cầu: protect middleware (req.user.id)
 * ========================================================= */
const createPaymentUrl = async (req, res) => {
  try {
    const userId = req.user.id;
    let ipAddr =
      req.headers["x-forwarded-for"] ||
      req.connection?.remoteAddress ||
      req.socket?.remoteAddress ||
      "127.0.0.1";

    if (typeof ipAddr === "string") {
      if (ipAddr.includes(",")) {
        ipAddr = ipAddr.split(",")[0].trim();
      }
      if (ipAddr === "::1" || ipAddr === "::ffff:127.0.0.1") {
        ipAddr = "127.0.0.1";
      }
    }

    const tmnCode = process.env.VNP_TMN_CODE;
    const secretKey = process.env.VNP_HASH_SECRET;
    const vnpUrl = process.env.VNP_URL;
    const returnUrl = process.env.VNP_RETURN_URL;
    let amount = parseInt(process.env.VNP_PRO_AMOUNT || "99000", 10);
    let orderInfoText = `Nang_cap_Pro_30_ngay_${userId}`;

    let pkgCode = "PRO_1M";
    let pkgDays = 30;

    // Máy khách chỉ chọn mã gói. Nếu mã không khớp gói đang mở bán,
    // đơn vẫn sử dụng giá và thời hạn của gói mặc định ở trên.
    const { packageCode } = req.body;
    if (packageCode) {
      const selectedPkg = await ServicePackage.findOne({
        code: String(packageCode).trim().toUpperCase(),
        isActive: true,
      });
      if (selectedPkg) {
        amount = selectedPkg.amount;
        pkgCode = selectedPkg.code;
        pkgDays = selectedPkg.days || 30;
        orderInfoText = `Nang_cap_${selectedPkg.code}_${selectedPkg.days}d_${userId}`;
      }
    }

    // Tạo orderId duy nhất: userId_timestamp
    const orderId = `${userId.toString().slice(-6)}_${Date.now()}`;

    // Lưu giá và số ngày tại thời điểm tạo đơn. Nếu quản trị viên sửa gói
    // trong lúc khách thanh toán, việc đối soát và cộng hạn vẫn dựa trên đơn này.
    await Transaction.create({
      userId,
      orderId,
      amount,
      packageCode: pkgCode,
      days: pkgDays,
      status: "PENDING",
    });

    // Build VNPay params (thời gian chuẩn GMT+7)
    const createDate = getVnpayDateFormat();

    const vnpParams = {
      vnp_Version: "2.1.0",
      vnp_Command: "pay",
      vnp_TmnCode: tmnCode,
      vnp_Locale: "vn",
      vnp_CurrCode: "VND",
      vnp_TxnRef: orderId,
      vnp_OrderInfo: orderInfoText,
      vnp_OrderType: "other",
      vnp_Amount: amount * 100, // VNPay nhận đơn vị x100
      vnp_ReturnUrl: returnUrl,
      vnp_IpAddr: ipAddr,
      vnp_CreateDate: createDate,
    };

    const sortedParams = sortObject(vnpParams);
    const signData = buildSignData(sortedParams);
    const secureHash = createHmacSha512(secretKey, signData);

    const paymentUrl = `${vnpUrl}?${signData}&vnp_SecureHash=${secureHash}`;

    return res.status(200).json({
      success: true,
      data: { paymentUrl, orderId },
    });
  } catch (error) {
    console.error("[Payment] createPaymentUrl error:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tạo URL thanh toán. Vui lòng thử lại.",
    });
  }
};

/* =========================================================
 * GET /api/payment/vnpay-return
 * VNPay redirect về sau khi thanh toán (người dùng thấy)
 * ========================================================= */
const vnpayReturn = async (req, res) => {
  try {
    const vnpParams = { ...req.query };
    const secureHash = vnpParams["vnp_SecureHash"];
    delete vnpParams["vnp_SecureHash"];
    delete vnpParams["vnp_SecureHashType"];

    const secretKey = process.env.VNP_HASH_SECRET;
    if (!secretKey) {
      return res.status(503).json({
        success: false,
        message: "Cổng thanh toán chưa được cấu hình chữ ký.",
        code: "PAYMENT_CONFIG_MISSING",
      });
    }
    const sortedParams = sortObject(vnpParams);
    const signData = buildSignData(sortedParams);
    const calcHash = createHmacSha512(secretKey, signData);

    if (
      typeof secureHash !== "string" ||
      !secureHash ||
      !timingSafeEqualHex(calcHash, secureHash) ||
      (process.env.VNP_TMN_CODE && vnpParams["vnp_TmnCode"] !== process.env.VNP_TMN_CODE)
    ) {
      return res.status(400).json({
        success: false,
        message: "Chữ ký không hợp lệ.",
        code: "INVALID_SIGNATURE",
      });
    }

    const responseCode = vnpParams["vnp_ResponseCode"];
    const txStatusParam = vnpParams["vnp_TransactionStatus"];
    const isPaymentSuccess = responseCode === "00" && (!txStatusParam || txStatusParam === "00");
    const orderId = vnpParams["vnp_TxnRef"];
    const vnpayTransactionNo = vnpParams["vnp_TransactionNo"] || "";
    const bankCode = vnpParams["vnp_BankCode"] || "";
    const paidAmount = Number(vnpParams["vnp_Amount"]);

    const transaction = await Transaction.findOne({ orderId });
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy giao dịch.",
        code: "NOT_FOUND",
      });
    }

    // BẢO MẬT: Đối soát số tiền thanh toán từ cổng VNPay so với giá trị đơn hàng
    if (!paidAmount || paidAmount !== transaction.amount * 100) {
      return res.status(400).json({
        success: false,
        message: "Số tiền thanh toán không khớp với đơn hàng.",
        code: "AMOUNT_MISMATCH",
      });
    }

    if (transaction.status !== "PENDING" && transaction.status !== "EXPIRED") {
      // Đã xử lý trước đó (idempotent)
      return res.status(200).json({
        success: transaction.status === "SUCCESS",
        message:
          transaction.status === "SUCCESS"
            ? "Giao dịch đã được xử lý thành công trước đó."
            : "Giao dịch thất bại.",
        code: transaction.status,
        data: { orderId, status: transaction.status },
      });
    }

    if (isPaymentSuccess) {
      // Thanh toán thành công: Cập nhật nguyên tử để chống Race Condition khi có request callback đồng thời
      const updatedTx = await Transaction.findOneAndUpdate(
        { orderId, status: { $in: ["PENDING", "EXPIRED"] } },
        {
          $set: {
            status: "SUCCESS",
            vnpayTransactionNo,
            vnpayResponseCode: responseCode,
            bankCode,
          },
        },
        { new: true }
      );

      // Một callback khác có thể đã cập nhật đơn sau lần đọc đầu tiên.
      // Đọc lại kết quả đã lưu thay vì cấp quyền Pro lần thứ hai.
      if (!updatedTx) {
        const currentTx = await Transaction.findOne({ orderId });
        return res.status(200).json({
          success: currentTx?.status === "SUCCESS",
          message: "Giao dịch đã được xử lý thành công trước đó.",
          code: currentTx?.status || "SUCCESS",
          data: { orderId, status: currentTx?.status },
        });
      }

      const { proDays, isRenewal, proExpiresAt } = await grantProFromTransaction(updatedTx);

      return res.status(200).json({
        success: true,
        message: isRenewal
          ? `Gia hạn VIP thành công! Thời hạn đã được cộng dồn thêm ${proDays} ngày.`
          : "Thanh toán thành công! Tài khoản đã được nâng cấp lên Pro.",
        code: "SUCCESS",
        data: {
          orderId,
          status: "SUCCESS",
          isRenewal,
          daysAdded: proDays,
          proExpiresAt,
          vipExpiresAt: proExpiresAt,
          isPro: true,
          isVip: true,
        },
      });
    } else {
      // Thanh toán thất bại
      await Transaction.findOneAndUpdate(
        { orderId, status: "PENDING" },
        {
          $set: {
            status: "FAILED",
            vnpayResponseCode: responseCode,
          },
        }
      );

      return res.status(200).json({
        success: false,
        message: "Thanh toán không thành công.",
        code: "FAILED",
        data: { orderId, status: "FAILED", responseCode },
      });
    }
  } catch (error) {
    console.error("[Payment] vnpayReturn error:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi xử lý callback thanh toán.",
    });
  }
};

/* =========================================================
 * GET /api/payment/vnpay-ipn
 * Webhook Server-to-Server từ VNPay (chuẩn chính thức VNPay IPN)
 * ========================================================= */
const vnpayIpn = async (req, res) => {
  // IPN trả HTTP 200 cho cả lỗi đối soát. VNPay đọc RspCode để biết kết quả
  // xử lý thông báo. RspCode 00 vẫn có thể đi kèm một đơn thanh toán thất bại.
  try {
    const vnpParams = { ...req.query };
    const secureHash = vnpParams["vnp_SecureHash"];
    delete vnpParams["vnp_SecureHash"];
    delete vnpParams["vnp_SecureHashType"];

    const secretKey = process.env.VNP_HASH_SECRET;
    if (!secretKey) {
      return res.status(200).json({ RspCode: "99", Message: "Payment secret not configured" });
    }
    const sortedParams = sortObject(vnpParams);
    const signData = buildSignData(sortedParams);
    const calcHash = createHmacSha512(secretKey, signData);

    if (
      typeof secureHash !== "string" ||
      !secureHash ||
      !timingSafeEqualHex(calcHash, secureHash) ||
      (process.env.VNP_TMN_CODE && vnpParams["vnp_TmnCode"] !== process.env.VNP_TMN_CODE)
    ) {
      return res.status(200).json({ RspCode: "97", Message: "Checksum failed" });
    }

    const orderId = vnpParams["vnp_TxnRef"];
    const responseCode = vnpParams["vnp_ResponseCode"];
    const txStatusParam = vnpParams["vnp_TransactionStatus"];
    const isPaymentSuccess = responseCode === "00" && (!txStatusParam || txStatusParam === "00");
    const vnpayTransactionNo = vnpParams["vnp_TransactionNo"] || "";
    const bankCode = vnpParams["vnp_BankCode"] || "";
    const paidAmount = Number(vnpParams["vnp_Amount"]);

    const transaction = await Transaction.findOne({ orderId });
    if (!transaction) {
      return res.status(200).json({ RspCode: "01", Message: "Order not found" });
    }

    if (paidAmount !== transaction.amount * 100) {
      return res.status(200).json({ RspCode: "04", Message: "Amount invalid" });
    }

    if (transaction.status !== "PENDING" && transaction.status !== "EXPIRED") {
      return res.status(200).json({ RspCode: "02", Message: "Order already confirmed" });
    }

    if (isPaymentSuccess) {
      const updatedTx = await Transaction.findOneAndUpdate(
        { orderId, status: { $in: ["PENDING", "EXPIRED"] } },
        {
          $set: {
            status: "SUCCESS",
            vnpayTransactionNo,
            vnpayResponseCode: responseCode,
            bankCode,
          },
        },
        { new: true }
      );

      // IPN có thể đến sau vnpay-return. Chỉ luồng chuyển được đơn sang SUCCESS mới cộng hạn Pro.
      if (updatedTx) {
        await grantProFromTransaction(updatedTx);
      }

      return res.status(200).json({ RspCode: "00", Message: "Confirm Success" });
    } else {
      await Transaction.findOneAndUpdate(
        { orderId, status: "PENDING" },
        { $set: { status: "FAILED", vnpayResponseCode: responseCode } }
      );
      return res.status(200).json({ RspCode: "00", Message: "Confirm Success" });
    }
  } catch (error) {
    console.error("[Payment] vnpayIpn error:", error);
    return res.status(200).json({ RspCode: "99", Message: "Unknown error" });
  }
};

/* =========================================================
 * GET /api/payment/pro-status
 * Lấy trạng thái Pro của user hiện tại
 * ========================================================= */
const getProStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select(
      "isPro proExpiresAt title equippedTitle activeTitle name"
    );

    if (!user) {
      return res.status(404).json({ success: false, message: "Không tìm thấy người dùng." });
    }

    // Tự động thu hồi Pro (và hạ danh hiệu PRO-only nếu đang trang bị) khi gói hết hạn
    if (user.isPro && user.proExpiresAt && new Date() > user.proExpiresAt) {
      user.isPro = false;
      user.title = "Học viên";
      const equippedProTitle = Object.values(ALL_TITLES).some(
        (t) => t.category === "PRO" && (t.name === user.equippedTitle || t.name === user.activeTitle)
      );
      if (equippedProTitle) {
        user.equippedTitle = "Nhập môn học giả";
        user.activeTitle = "Nhập môn học giả";
      }
      await user.save();
      invalidateUserStatusCache(req.user.id);
    }

    return res.status(200).json({
      success: true,
      data: {
        isPro: user.isPro,
        proExpiresAt: user.proExpiresAt,
        title: user.title,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Lỗi server." });
  }
};

/**
 * GET /api/payment/packages
 * Lấy danh sách gói dịch vụ Pro/VIP đang hoạt động cho người dùng
 */
const getActivePackages = async (req, res) => {
  try {
    const packages = await ServicePackage.find({ isActive: true }).sort({
      order: 1,
      createdAt: -1,
    });
    return res.status(200).json({
      success: true,
      data: { packages },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: "Lỗi server." });
  }
};

module.exports = { createPaymentUrl, vnpayReturn, vnpayIpn, getProStatus, getActivePackages };
