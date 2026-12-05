/**
 * Middleware bảo mật Header (thay thế/bổ trợ Helmet) & Rate Limiting (chống Brute-Force).
 */

const securityHeaders = (req, res, next) => {
  res.removeHeader("X-Powered-By");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(self), display-capture=(self), geolocation=()"
  );
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https: http:; script-src 'self' 'unsafe-eval' 'unsafe-inline' https: http:; style-src 'self' 'unsafe-inline' https: http:; img-src 'self' data: blob: https: http:; media-src 'self' data: blob: https: http:; connect-src 'self' https: http: ws: wss:; font-src 'self' data: https: http:; frame-src 'self' https: http:;"
  );

  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  next();
};

// Lưu trữ số lần request theo IP trong bộ nhớ RAM
const ipRequests = new Map();

// Dọn dẹp IP hết hạn định kỳ mỗi 5 phút
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of ipRequests.entries()) {
    if (now > data.resetTime) {
      ipRequests.delete(ip);
    }
  }
}, 5 * 60 * 1000);

/**
 * Rate Limiter cho các endpoint xác thực nhạy cảm (Login, Register, OTP).
 * Tối đa 30 request trong 5 phút trên một địa chỉ IP.
 */
const authRateLimiter = (req, res, next) => {
  // Không tính các endpoint GET đọc phiên hiện tại (/me, /profile) vào giới hạn brute-force Login/OTP
  if (req.method === "GET" && (req.path === "/me" || req.path === "/profile")) {
    return next();
  }

  // Lấy IP từ req.ip (đã bật trust proxy ở Express) để chống bypass qua header X-Forwarded-For giả
  const ip = req.ip || req.socket?.remoteAddress || "127.0.0.1";

  const now = Date.now();
  const windowMs = 5 * 60 * 1000; // 5 phút
  const maxRequests = 30; // 30 requests

  const record = ipRequests.get(ip) || { count: 0, resetTime: now + windowMs };

  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count += 1;
  }

  ipRequests.set(ip, record);

  if (record.count > maxRequests) {
    const retrySec = Math.ceil((record.resetTime - now) / 1000);
    return res.status(429).json({
      success: false,
      message: `Quá nhiều yêu cầu đăng nhập/xác thực từ địa chỉ IP này. Vui lòng thử lại sau ${retrySec} giây.`,
    });
  }

  next();
};

// Rate Limiter cho AI Tutor (Google Gemini API Quota Protection)
const aiRequests = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [key, data] of aiRequests.entries()) {
    if (now > data.resetTime) {
      aiRequests.delete(key);
    }
  }
}, 60 * 1000);

const aiRateLimiter = (req, res, next) => {
  const identifier = String(req.user?.id || req.ip || "unknown");
  const now = Date.now();
  const windowMs = 60 * 1000; // 1 phút
  const maxRequests = 20; // 20 requests/phút

  const record = aiRequests.get(identifier) || { count: 0, resetTime: now + windowMs };
  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count += 1;
  }
  aiRequests.set(identifier, record);

  if (record.count > maxRequests) {
    return res.status(429).json({
      success: false,
      message: "Bạn đã gửi quá nhiều yêu cầu tới AI Tutor trong thời gian ngắn. Vui lòng chờ 1 phút trước khi tiếp tục.",
    });
  }

  next();
};

module.exports = {
  securityHeaders,
  authRateLimiter,
  aiRateLimiter,
};
