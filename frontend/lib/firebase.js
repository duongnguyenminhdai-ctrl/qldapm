"use client";

import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
} from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "",
};

export const isFirebasePhoneConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId &&
    firebaseConfig.appId
);

let cachedApp = null;
let cachedAuth = null;

function getFirebaseAuthInstance() {
  if (typeof window === "undefined" || !isFirebasePhoneConfigured) return null;
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
    cachedAuth.languageCode = "vi";
  }
  return cachedAuth;
}

/**
 * Chuẩn hóa số điện thoại di động Việt Nam (03/05/07/08/09 + 8 số)
 */
export function normalizeVNPhone(rawPhone) {
  if (!rawPhone || typeof rawPhone !== "string") return "";
  let cleaned = rawPhone.replace(/[\s().-]/g, "").trim();
  if (cleaned.startsWith("+84")) {
    cleaned = "0" + cleaned.slice(3);
  } else if (cleaned.startsWith("84") && cleaned.length === 11) {
    cleaned = "0" + cleaned.slice(2);
  }
  return cleaned;
}

export function isValidVNPhone(rawPhone) {
  const local = normalizeVNPhone(rawPhone);
  return /^0(3|5|7|8|9)\d{8}$/.test(local) && !/^0+$/.test(local);
}

export function toE164VNPhone(rawPhone) {
  const local = normalizeVNPhone(rawPhone);
  if (!isValidVNPhone(local)) return "";
  return "+84" + local.slice(1);
}

const verifierRegistry = new Map();
let recaptchaSlotSeq = 0;

export function resetRecaptchaVerifier(containerId) {
  if (!containerId) return;
  const existing = verifierRegistry.get(containerId);
  if (existing) {
    try {
      existing.clear();
    } catch (_) {}
    verifierRegistry.delete(containerId);
  }
  if (typeof document !== "undefined") {
    const host = document.getElementById(containerId);
    if (host) {
      host.replaceChildren();
    }
  }
}

export function translateFirebasePhoneError(error, e164Phone = "") {
  const code = error?.code || "";
  const msg = error?.message || "";
  const phoneHint = e164Phone ? ` (${e164Phone})` : "";
  if (msg.includes("already been rendered")) {
    return "Phiên reCAPTCHA cũ đang được làm mới. Vui lòng bấm Gửi OTP SMS lại lần nữa.";
  }
  if (code === "auth/invalid-phone-number") {
    return `Số điện thoại${phoneHint} không đúng định dạng Việt Nam (+84 / 0xxx).`;
  }
  if (code === "auth/operation-not-allowed") {
    return "Phương thức Phone Auth chưa được bật trong Firebase Console (Authentication -> Sign-in method -> Phone).";
  }
  if (code === "auth/too-many-requests") {
    return "Bạn yêu cầu gửi mã OTP quá nhiều lần. Vui lòng thử lại sau ít phút.";
  }
  if (code === "auth/billing-not-enabled") {
    return `Firebase yêu cầu gói Blaze để gửi SMS thật tới số${phoneHint} [${code}]. Nếu đang dùng số Test, hãy thêm đúng định dạng "${
      e164Phone || "+84xxxxxxxxx"
    }" trong Firebase Console -> Phone numbers for testing.`;
  }
  if (code === "auth/quota-exceeded") {
    return `Đã hết hạn mức SMS của dự án Firebase [${code}]. Vui lòng thử lại sau.`;
  }
  if (code === "auth/unauthorized-domain") {
    return "Tên miền hiện tại chưa được thêm vào Authorized Domains trong Firebase Authentication Settings.";
  }
  if (code === "auth/captcha-check-failed" || code === "auth/invalid-app-credential") {
    return "Xác minh reCAPTCHA thất bại hoặc tên miền chưa được cấp phép trên Firebase Console. Vui lòng thử lại.";
  }
  if (code === "auth/network-request-failed") {
    return "Lỗi kết nối tới Firebase (có thể bị AdBlock/Brave Shield chặn). Vui lòng kiểm tra mạng và thử lại.";
  }
  if (code === "auth/invalid-verification-code") {
    return "Mã OTP SMS không chính xác. Vui lòng kiểm tra lại 6 chữ số.";
  }
  if (code === "auth/code-expired") {
    return "Mã OTP SMS đã hết hạn. Vui lòng bấm Gửi lại mã mới.";
  }
  return msg || "Lỗi gửi hoặc xác thực mã OTP qua Firebase.";
}

/**
 * Gửi SMS OTP thông qua Firebase Phone Authentication + Invisible reCAPTCHA
 */
export async function sendFirebasePhoneOTP(rawPhone, recaptchaContainerId) {
  const auth = getFirebaseAuthInstance();
  if (!auth) {
    throw new Error("Frontend chưa cấu hình Firebase Phone Auth (NEXT_PUBLIC_FIREBASE_*).");
  }

  const e164Phone = toE164VNPhone(rawPhone);
  if (!e164Phone) {
    throw new Error(
      "Số điện thoại phải là số di động Việt Nam hợp lệ (10 số, đầu 03/05/07/08/09)."
    );
  }

  resetRecaptchaVerifier(recaptchaContainerId);

  const host =
    typeof document !== "undefined" ? document.getElementById(recaptchaContainerId) : null;
  if (!host) {
    throw new Error("Không tìm thấy vùng neo reCAPTCHA trên trang. Vui lòng tải lại trang.");
  }

  const slot = document.createElement("div");
  slot.dataset.recaptchaSlot = String(++recaptchaSlotSeq);
  host.appendChild(slot);

  const verifier = new RecaptchaVerifier(auth, slot, {
    size: "invisible",
  });
  verifierRegistry.set(recaptchaContainerId, verifier);

  try {
    const confirmationResult = await signInWithPhoneNumber(auth, e164Phone, verifier);
    return confirmationResult;
  } catch (err) {
    resetRecaptchaVerifier(recaptchaContainerId);
    throw new Error(translateFirebasePhoneError(err, e164Phone));
  }
}

/**
 * Xác nhận mã OTP 6 số và lấy Firebase ID Token gửi về Backend kiểm chứng
 */
export async function confirmFirebasePhoneOTP(confirmationResult, otpCode) {
  if (!confirmationResult) {
    throw new Error("Phiên OTP chưa được khởi tạo. Vui lòng bấm Gửi OTP SMS.");
  }
  const cleanCode = String(otpCode || "").trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error("Vui lòng nhập đủ 6 chữ số OTP từ tin nhắn SMS.");
  }

  try {
    const credential = await confirmationResult.confirm(cleanCode);
    const idToken = await credential.user.getIdToken(true);
    const phoneNumber = normalizeVNPhone(credential.user.phoneNumber || "");
    const uid = credential.user.uid;

    const auth = getFirebaseAuthInstance();
    if (auth) {
      await signOut(auth).catch(() => {});
    }

    return { idToken, phoneNumber, uid };
  } catch (err) {
    throw new Error(translateFirebasePhoneError(err));
  }
}

