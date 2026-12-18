let firebaseApp = null;
let initAttempted = false;

const FIREBASE_PLACEHOLDERS = new Set(["", "not-configured", "none", "false", "null", "undefined"]);

function resetFirebaseAdminStateForTests() {
  firebaseApp = null;
  initAttempted = false;
}

/**
 * Khởi tạo Firebase Admin SDK (singleton, hỗ trợ firebase-admin modular) từ biến môi trường:
 *  - FIREBASE_SERVICE_ACCOUNT_JSON: Chuỗi JSON Service Account từ Firebase Console
 *  - Hoặc cặp biến riêng: FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY
 */
function ensureFirebaseAdminInitialized() {
  if (firebaseApp) return firebaseApp;

  let appMod;
  try {
    appMod = require("firebase-admin/app");
  } catch (err) {
    console.error("[Firebase Admin] Không thể nạp firebase-admin/app:", err.message);
    return null;
  }

  const { initializeApp, getApps, getApp, cert } = appMod;
  const existingApps = getApps();
  if (existingApps && existingApps.length > 0) {
    firebaseApp = existingApps[0] || getApp();
    return firebaseApp;
  }
  if (initAttempted) return null;
  initAttempted = true;

  try {
    let serviceAccount = null;

    const rawJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
    if (rawJson && !FIREBASE_PLACEHOLDERS.has(rawJson.toLowerCase())) {
      serviceAccount = JSON.parse(rawJson);
      if (serviceAccount && typeof serviceAccount.private_key === "string") {
        serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, "\n");
      }
    } else if (
      process.env.FIREBASE_PROJECT_ID &&
      process.env.FIREBASE_CLIENT_EMAIL &&
      process.env.FIREBASE_PRIVATE_KEY
    ) {
      serviceAccount = {
        project_id: process.env.FIREBASE_PROJECT_ID.trim(),
        client_email: process.env.FIREBASE_CLIENT_EMAIL.trim(),
        private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/^["']|["']$/g, "").replace(/\\n/g, "\n"),
      };
    }

    if (!serviceAccount) {
      return null;
    }

    firebaseApp = initializeApp({
      credential: cert(serviceAccount),
    });
    console.log("[Firebase Admin] Đã khởi tạo Firebase Admin SDK thành công.");
    return firebaseApp;
  } catch (error) {
    console.error("[Firebase Admin] Lỗi khởi tạo Firebase Admin SDK:", error.message);
    return null;
  }
}

function isFirebaseAdminConfigured() {
  return Boolean(ensureFirebaseAdminInitialized());
}

/**
 * Chuẩn hóa và kiểm tra định dạng SĐT di động Việt Nam (03/05/07/08/09 + 8 chữ số)
 */
function normalizeVietnamPhone(rawPhone) {
  if (!rawPhone || typeof rawPhone !== "string") {
    return { valid: false, local: "", e164: "", reason: "Số điện thoại không được để trống." };
  }

  let cleaned = rawPhone.replace(/[\s().-]/g, "").trim();
  if (cleaned.startsWith("+84")) {
    cleaned = "0" + cleaned.slice(3);
  } else if (cleaned.startsWith("84") && cleaned.length === 11) {
    cleaned = "0" + cleaned.slice(2);
  }

  if (!/^0(3|5|7|8|9)\d{8}$/.test(cleaned)) {
    return {
      valid: false,
      local: cleaned,
      e164: "",
      reason: "Số điện thoại phải là số di động Việt Nam hợp lệ gồm 10 chữ số (đầu 03, 05, 07, 08 hoặc 09).",
    };
  }

  if (/^0+$/.test(cleaned)) {
    return { valid: false, local: cleaned, e164: "", reason: "Số điện thoại không hợp lệ." };
  }

  return {
    valid: true,
    local: cleaned,
    e164: "+84" + cleaned.slice(1),
    reason: "",
  };
}

/**
 * Xác thực Firebase ID Token được gửi từ client sau khi nhập mã SMS OTP.
 * Mặc định kiểm tra độ tươi auth_time <= maxAgeSeconds (600s) để chống replay token cũ.
 */
async function verifyFirebasePhoneToken(idToken, { maxAgeSeconds = 600 } = {}) {
  const app = ensureFirebaseAdminInitialized();
  if (!app) {
    const err = new Error(
      "Máy chủ chưa cấu hình Firebase Admin SDK (FIREBASE_SERVICE_ACCOUNT_JSON hoặc FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY)."
    );
    err.code = "FIREBASE_NOT_CONFIGURED";
    throw err;
  }

  if (!idToken || typeof idToken !== "string") {
    const err = new Error("Thiếu mã Firebase ID Token xác thực SMS.");
    err.code = "MISSING_TOKEN";
    throw err;
  }

  const { getAuth } = require("firebase-admin/auth");
  const decoded = await getAuth(app).verifyIdToken(idToken, true);
  if (!decoded || !decoded.uid || !decoded.phone_number) {
    const err = new Error("Token Firebase không chứa số điện thoại đã xác thực SMS.");
    err.code = "PHONE_CLAIM_MISSING";
    throw err;
  }

  // Bắt buộc nhà cung cấp đăng nhập phải là 'phone' (chặn token email/anonymous/google giả danh)
  const provider = decoded.firebase?.sign_in_provider;
  if (provider !== "phone") {
    const err = new Error("Token Firebase không được cấp từ luồng xác thực SMS (phone).");
    err.code = "INVALID_FIREBASE_PROVIDER";
    throw err;
  }

  // Bắt buộc có auth_time hợp lệ và trong cửa sổ độ tươi (mặc định <= 10 phút)
  const nowSec = Math.floor(Date.now() / 1000);
  const authTime = Number(decoded.auth_time);
  const issuedAt = decoded.iat !== undefined ? Number(decoded.iat) : null;
  if (!Number.isFinite(authTime) || authTime <= 0) {
    const err = new Error("Token Firebase thiếu dấu thời gian xác thực (auth_time).");
    err.code = "INVALID_AUTH_TIME";
    throw err;
  }
  if (maxAgeSeconds) {
    const authAgeSec = nowSec - authTime;
    if (authAgeSec > maxAgeSeconds || authAgeSec < -300) {
      const err = new Error("Phiên xác thực SMS OTP đã hết hạn. Vui lòng gửi lại mã SMS mới.");
      err.code = "TOKEN_TOO_OLD";
      throw err;
    }
    if (issuedAt !== null && Number.isFinite(issuedAt)) {
      const iatAgeSec = nowSec - issuedAt;
      if (iatAgeSec > maxAgeSeconds || iatAgeSec < -300) {
        const err = new Error("Token xác thực SMS đã quá hạn. Vui lòng xác thực lại.");
        err.code = "TOKEN_TOO_OLD";
        throw err;
      }
    }
  }

  const norm = normalizeVietnamPhone(decoded.phone_number);
  if (!norm.valid) {
    const err = new Error(norm.reason || "Số điện thoại xác thực từ Firebase không hợp lệ.");
    err.code = "INVALID_VN_PHONE";
    throw err;
  }

  return {
    uid: decoded.uid,
    localPhone: norm.local,
    e164Phone: norm.e164,
    authTime,
    iat: issuedAt,
    provider,
  };
}

/**
 * Thu hồi refresh tokens của uid phía Firebase sau khi đã tiêu thụ xong phiên SMS (non-blocking)
 */
async function revokeFirebaseUserTokens(uid) {
  if (!uid) return;
  try {
    const app = ensureFirebaseAdminInitialized();
    if (!app) return;
    const { getAuth } = require("firebase-admin/auth");
    await getAuth(app).revokeRefreshTokens(String(uid));
  } catch (err) {
    console.warn("[Firebase Admin] Không thể thu hồi refresh token sau SMS:", err?.message || err);
  }
}

module.exports = {
  ensureFirebaseAdminInitialized,
  isFirebaseAdminConfigured,
  normalizeVietnamPhone,
  verifyFirebasePhoneToken,
  revokeFirebaseUserTokens,
  resetFirebaseAdminStateForTests,
};

