"use client";

import { useState, useEffect, useId } from "react";
import {
  Phone,
  ShieldCheck,
  Send,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Info,
} from "lucide-react";
import { authApi } from "@/lib/api";
import {
  isFirebasePhoneConfigured,
  normalizeVNPhone,
  isValidVNPhone,
  sendFirebasePhoneOTP,
  confirmFirebasePhoneOTP,
  resetRecaptchaVerifier,
} from "@/lib/firebase";

/**
 * Khung xác minh số điện thoại qua Firebase Phone Auth SMS OTP (Virtual Study Room).
 * Tự động phát hiện nếu người dùng nhập sang SĐT khác chưa xác minh.
 */
export function PhoneVerificationBox({
  phone = "",
  onPhoneChange,
  isVerified = false,
  verifiedPhone = "",
  onVerified,
  disabled = false,
  autoFocus = false,
  highlighted = false,
}) {
  const reactId = useId().replace(/:/g, "_");
  const recaptchaId = `vsr_recaptcha_profile_${reactId}`;

  const [confirmationResult, setConfirmationResult] = useState(null);
  const [otpCode, setOtpCode] = useState("");
  const [sendingOtp, setSendingOtp] = useState(false);
  const [confirmingOtp, setConfirmingOtp] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [localError, setLocalError] = useState("");
  const [localSuccess, setLocalSuccess] = useState("");

  const normalizedInput = normalizeVNPhone(phone);
  const normalizedVerified = normalizeVNPhone(verifiedPhone);
  const effectiveVerified = Boolean(
    isVerified && normalizedInput && normalizedInput === normalizedVerified
  );

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  useEffect(() => {
    return () => {
      resetRecaptchaVerifier(recaptchaId);
    };
  }, [recaptchaId]);

  const handlePhoneInput = (val) => {
    setLocalError("");
    setLocalSuccess("");
    if (confirmationResult) {
      setConfirmationResult(null);
      setOtpCode("");
    }
    onPhoneChange?.(val);
  };

  const handleSendSmsOtp = async () => {
    setLocalError("");
    setLocalSuccess("");

    const cleanLocal = normalizeVNPhone(phone);
    if (!isValidVNPhone(cleanLocal)) {
      setLocalError(
        "Số điện thoại phải là số di động Việt Nam hợp lệ (10 số, đầu 03, 05, 07, 08 hoặc 09)."
      );
      return;
    }

    if (!isFirebasePhoneConfigured) {
      setLocalError(
        "Chưa cấu hình Firebase Web (NEXT_PUBLIC_FIREBASE_*) nên chưa thể gửi SMS OTP."
      );
      return;
    }

    setSendingOtp(true);
    try {
      const checkRes = await authApi.checkPhoneAvailable({ phone: cleanLocal });
      if (checkRes?.available === false || checkRes?.data?.available === false) {
        setLocalError(
          checkRes?.message ||
            checkRes?.data?.message ||
            "Số điện thoại này đã được xác minh trên một tài khoản khác."
        );
        setSendingOtp(false);
        return;
      }

      const conf = await sendFirebasePhoneOTP(cleanLocal, recaptchaId);
      setConfirmationResult(conf);
      setCountdown(60);
      setLocalSuccess(
        `Đã gửi mã OTP SMS tới số ${cleanLocal}. Vui lòng nhập 6 chữ số bên dưới.`
      );
    } catch (err) {
      setLocalError(
        err?.data?.message || err?.message || "Không thể gửi mã OTP SMS lúc này."
      );
    } finally {
      setSendingOtp(false);
    }
  };

  const handleConfirmSmsOtp = async () => {
    setLocalError("");
    setLocalSuccess("");
    setConfirmingOtp(true);

    try {
      const fbResult = await confirmFirebasePhoneOTP(confirmationResult, otpCode);
      const res = await authApi.verifyPhone({ idToken: fbResult.idToken });
      const updatedUser = res?.data?.user || null;
      const verifiedNum = res?.data?.phone || fbResult.phoneNumber || normalizeVNPhone(phone);

      setConfirmationResult(null);
      setOtpCode("");
      setCountdown(0);
      setLocalSuccess(`Đã xác minh số điện thoại ${verifiedNum} qua SMS thành công!`);
      onVerified?.(updatedUser, verifiedNum);
    } catch (err) {
      setLocalError(
        err?.data?.message || err?.message || "Mã OTP SMS không đúng hoặc đã hết hạn."
      );
    } finally {
      setConfirmingOtp(false);
    }
  };

  return (
    <div
      className={`space-y-2 rounded-xl border p-3 transition-all ${
        highlighted
          ? "border-amber-500 ring-2 ring-amber-500/30 bg-[#EAE4D7] dark:bg-[#1a1512]"
          : "border-[#D4C9B6] dark:border-[#3a3128] bg-[#EAE4D7]/70 dark:bg-[#161311]"
      }`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className="text-xs font-medium text-[#4a3f35] dark:text-[#d8c8b4] flex items-center gap-1.5">
          <Phone className="h-3.5 w-3.5 text-[#8C7E72] dark:text-[#75695e]" />
          <span>Số điện thoại (Xác minh SMS)</span>
        </label>

        {effectiveVerified ? (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30">
            <ShieldCheck className="w-3 h-3" /> Đã xác minh SMS
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
            Chưa xác minh SMS
          </span>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="tel"
          inputMode="numeric"
          disabled={disabled || confirmingOtp}
          value={phone}
          autoFocus={autoFocus}
          onChange={(e) => handlePhoneInput(e.target.value)}
          placeholder="Ví dụ: 0912345678"
          className="flex-1 min-w-0 rounded-xl border border-[#D4C9B6] dark:border-[#3a3128] bg-[#F2EDE2] dark:bg-[#141210] px-3.5 py-2 text-xs sm:text-sm text-[#2D241E] dark:text-[#f5ede3] placeholder:text-[#8C7E72] dark:placeholder:text-[#75695e] focus:border-amber-500/60 dark:focus:border-[#5c4e40] focus:outline-none focus:ring-1 focus:ring-amber-500/30 dark:focus:ring-[#c3a47b] transition font-mono"
        />

        <button
          type="button"
          onClick={handleSendSmsOtp}
          disabled={
            disabled || sendingOtp || countdown > 0 || !phone || !isFirebasePhoneConfigured
          }
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white dark:bg-[#c3a47b] dark:hover:bg-[#d6b88f] dark:text-[#161311] transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
        >
          {sendingOtp ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Đang gửi...</span>
            </>
          ) : countdown > 0 ? (
            <span>Gửi lại ({countdown}s)</span>
          ) : effectiveVerified ? (
            <>
              <Send className="w-3.5 h-3.5" />
              <span>Xác minh lại</span>
            </>
          ) : (
            <>
              <Send className="w-3.5 h-3.5" />
              <span>Xác minh SĐT</span>
            </>
          )}
        </button>
      </div>

      {/* Ô nhập mã OTP 6 số từ tin nhắn SMS Firebase */}
      {confirmationResult && (
        <div className="p-2.5 rounded-xl bg-[#F2EDE2] dark:bg-[#201b18] border border-amber-500/35 space-y-2 animate-in fade-in">
          <p className="text-[11px] font-medium text-[#4a3f35] dark:text-[#d8c8b4]">
            Nhập mã OTP 6 chữ số từ tin nhắn SMS:
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <KeyRound className="w-3.5 h-3.5 text-amber-700 dark:text-[#c3a47b] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                placeholder="123456"
                className="w-full pl-8 pr-3 py-2 text-sm tracking-[0.25em] font-mono font-bold rounded-xl border border-[#D4C9B6] dark:border-[#3a3128] bg-[#EAE4D7] dark:bg-[#141210] text-[#2D241E] dark:text-[#f5ede3] focus:outline-none focus:ring-1 focus:ring-amber-500/40"
              />
            </div>
            <button
              type="button"
              onClick={handleConfirmSmsOtp}
              disabled={confirmingOtp || otpCode.length !== 6}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition disabled:opacity-50 cursor-pointer shrink-0"
            >
              {confirmingOtp ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>Xác nhận OTP</span>
            </button>
          </div>
        </div>
      )}

      {!isFirebasePhoneConfigured && (
        <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-900 dark:text-amber-300 text-[11px] flex items-start gap-1.5">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            Chưa cấu hình biến môi trường <code className="font-mono font-bold">NEXT_PUBLIC_FIREBASE_*</code> nên tính năng gửi SMS tạm chưa khả dụng.
          </span>
        </div>
      )}

      {localError && (
        <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[11px] flex items-start gap-1.5 leading-relaxed">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{localError}</span>
        </div>
      )}

      {localSuccess && (
        <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-800 dark:text-emerald-300 text-[11px] flex items-start gap-1.5 leading-relaxed">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{localSuccess}</span>
        </div>
      )}

      {/* Vùng neo reCAPTCHA vô hình cho Firebase SDK */}
      <div id={recaptchaId} />
    </div>
  );
}

export default PhoneVerificationBox;

