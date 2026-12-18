"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AuthEmailField } from "@/components/auth/AuthEmailField";
import { FlashlightPasswordField } from "@/components/auth/FlashlightPasswordField";
import { OtpInput } from "@/components/auth/OtpInput";
import { GoogleAuthButton } from "@/components/auth/GoogleAuthButton";
import { useAuthScene } from "@/components/auth/AuthSceneContext";
import { authApi, setAuthSession } from "@/lib/api";
import { cn } from "@/lib/utils";
import { showPageCurtain } from "@/components/ui/PageTransitionCurtain";
import {
  normalizeEmailWithGmail,
  parseAuthErrors,
  validateRegisterFields,
} from "@/lib/authErrors";
import {
  ShieldCheck,
  AlertCircle,
  ArrowLeft,
  Mail,
  Loader2,
} from "lucide-react";

export function RegisterForm({ onSwitchToLogin, onSwitchToForgot } = {}) {
  const router = useRouter();
  const { isNight } = useAuthScene();

  // steps: 'FORM' | 'OTP'
  const [step, setStep] = useState("FORM");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [otp, setOtp] = useState("");

  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [infoMessage, setInfoMessage] = useState("");

  const verifyingRef = useRef(false);

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // BƯỚC 1: Gửi thông tin & Nhận mã OTP qua Email
  const handleSubmitForm = async (event) => {
    event.preventDefault();
    setFormError("");
    setInfoMessage("");
    verifyingRef.current = false;

    const normalizedEmail = normalizeEmailWithGmail(email);
    if (normalizedEmail && normalizedEmail !== email) {
      setEmail(normalizedEmail);
    }

    const clientErrors = validateRegisterFields({
      name,
      email: normalizedEmail,
      password,
      confirmPassword,
    });

    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }

    setFieldErrors({});
    setLoading(true);

    try {
      const res = await authApi.registerRequestOtp({
        name: name.trim(),
        email: normalizedEmail,
        password,
        confirmPassword,
      });

      setInfoMessage(
        res?.message || "Mã xác thực OTP đã được gửi tới email của bạn."
      );
      setOtp("");
      setStep("OTP");
    } catch (error) {
      const { formError: message, fieldErrors: nextFields } =
        parseAuthErrors(error);
      setFieldErrors(nextFields);
      if (Object.keys(nextFields).length === 0) {
        setFormError(message);
      } else {
        setFormError("");
      }
    } finally {
      setLoading(false);
    }
  };

  // BƯỚC 2: Xác minh OTP & Kích hoạt tài khoản
  const handleVerifyOtp = async (codeToVerify) => {
    if (verifyingRef.current) return;
    const finalOtp = codeToVerify || otp;

    if (!finalOtp || finalOtp.length !== 6) {
      setFormError("Vui lòng nhập đủ 6 chữ số mã OTP.");
      return;
    }

    verifyingRef.current = true;
    setFormError("");
    setLoading(true);

    try {
      const result = await authApi.registerVerifyOtp({
        email: email.trim().toLowerCase(),
        otp: finalOtp,
      });

      if (result?.data?.token) {
        setAuthSession({
          token: result.data.token,
          user: result.data.user,
        });

        showPageCurtain("Đang vào không gian học tập...", { hold: true });
        router.push("/dashboard");
        router.refresh();
        return;
      }
    } catch (error) {
      verifyingRef.current = false;
      setFormError(
        error?.data?.message ||
          error?.message ||
          "Mã OTP không chính xác hoặc đã hết hạn."
      );
    } finally {
      setLoading(false);
    }
  };

  // Gửi lại mã OTP
  const handleResendOtp = async () => {
    verifyingRef.current = false;
    setFormError("");
    setResending(true);
    try {
      const res = await authApi.resendOtp({
        email: email.trim().toLowerCase(),
        type: "REGISTER",
      });
      setInfoMessage(res?.message || "Đã gửi lại mã OTP mới tới email của bạn.");
      setOtp("");
      return true;
    } catch (err) {
      setFormError(
        err?.data?.message ||
          err?.message ||
          "Không thể gửi lại mã OTP. Vui lòng thử lại sau giây lát."
      );
      return false;
    } finally {
      setResending(false);
    }
  };

  return (
    <>
      {/* Thông báo thông tin / Toast */}
      {infoMessage && (
        <div
          className={cn(
            "mb-4 flex items-center gap-2 p-3 rounded-xl border text-xs transition-colors",
            isNight
              ? "bg-purple-500/10 border-purple-500/20 text-purple-300"
              : "bg-purple-500/15 border-purple-600/30 text-purple-900"
          )}
        >
          <Mail
            className={cn(
              "h-4 w-4 shrink-0",
              isNight ? "text-purple-400" : "text-purple-700"
            )}
          />
          <span>{infoMessage}</span>
        </div>
      )}

      {/* Thông báo lỗi tổng thể */}
      {formError && (
        <div
          className={cn(
            "mb-4 flex items-start gap-2 p-3 rounded-xl border text-xs transition-colors",
            isNight
              ? "bg-rose-500/10 border-rose-500/20 text-rose-400"
              : "bg-rose-500/15 border-rose-600/30 text-rose-800"
          )}
        >
          <AlertCircle
            className={cn(
              "h-4 w-4 shrink-0 mt-0.5",
              isNight ? "text-rose-400" : "text-rose-600"
            )}
          />
          <span>{formError}</span>
        </div>
      )}

      {/* ==================== BƯỚC 1: FORM ĐĂNG KÝ ==================== */}
      {step === "FORM" && (
        <form className="space-y-4" onSubmit={handleSubmitForm} noValidate>
          <Input
            id="register-name"
            name="name"
            type="text"
            label="Họ và tên"
            placeholder="Nguyễn Văn A"
            autoComplete="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              clearFieldError("name");
            }}
            error={fieldErrors.name}
          />

          {/* Ô Email: Đồng bộ ngày/đêm, con cú đậu gọn sát mép trên bên phải */}
          <AuthEmailField
            id="register-email"
            name="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clearFieldError("email");
            }}
            onNormalize={(normalized) => {
              setEmail(normalized);
              clearFieldError("email");
            }}
            error={fieldErrors.email}
          />

          {/* Ô Mật khẩu: Chứa chiếc đèn pin DUY NHẤT */}
          <FlashlightPasswordField
            id="register-password"
            name="password"
            label="Mật khẩu"
            placeholder="Tối thiểu 6 ký tự"
            autoComplete="new-password"
            value={password}
            revealed={showPasswords}
            onToggleReveal={() => setShowPasswords((prev) => !prev)}
            onChange={(e) => {
              setPassword(e.target.value);
              clearFieldError("password");
            }}
            error={fieldErrors.password}
          />

          {/* Ô Xác nhận mật khẩu: Không gắn đèn pin thứ 2, đồng bộ rọi sáng theo đèn ở ô Mật khẩu */}
          <FlashlightPasswordField
            id="register-confirm-password"
            name="confirmPassword"
            label="Xác nhận mật khẩu"
            placeholder="Nhập lại mật khẩu"
            autoComplete="new-password"
            value={confirmPassword}
            revealed={showPasswords}
            showTorch={false}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              clearFieldError("confirmPassword");
            }}
            error={fieldErrors.confirmPassword}
          />

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-11 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-600 hover:via-amber-500 hover:to-amber-600 text-stone-950 font-serif font-bold text-sm tracking-wide rounded-xl shadow-md hover:shadow-amber-500/20 active:scale-[0.99] transition-all cursor-pointer mt-2"
          >
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-stone-950" />
                <span>Đang gửi mã xác thực...</span>
              </span>
            ) : (
              "Đăng ký với Email & OTP"
            )}
          </Button>

          <div className="my-4 flex items-center gap-3">
            <span
              className={cn(
                "h-px flex-1 border-t transition-colors",
                isNight ? "border-[#3a3128]" : "border-[#D2C6B2]"
              )}
            />
            <span
              className={cn(
                "text-[11px] uppercase tracking-wider shrink-0 transition-colors",
                isNight ? "text-[#75695e]" : "text-[#6B5E53]"
              )}
            >
              Hoặc tiếp tục với
            </span>
            <span
              className={cn(
                "h-px flex-1 border-t transition-colors",
                isNight ? "border-[#3a3128]" : "border-[#D2C6B2]"
              )}
            />
          </div>

          <GoogleAuthButton
            callbackUrl="/dashboard"
            onError={(err) => setFormError(err)}
          />
        </form>
      )}

      {/* ==================== BƯỚC 2: XÁC THỰC OTP EMAIL ==================== */}
      {step === "OTP" && (
        <div className="space-y-5">
          <div className="text-left space-y-1">
            <h2
              className={cn(
                "text-lg font-semibold flex items-center gap-2 transition-colors",
                isNight ? "text-[#f5ede3]" : "text-[#2E2620]"
              )}
            >
              <ShieldCheck
                className={cn(
                  "h-5 w-5",
                  isNight ? "text-[#c3a47b]" : "text-[#855D2B]"
                )}
              />
              <span>Xác thực mã OTP</span>
            </h2>
            <p
              className={cn(
                "text-xs leading-relaxed transition-colors",
                isNight ? "text-[#a89b8d]" : "text-[#5D5147]"
              )}
            >
              Mã xác thực gồm 6 số đã được gửi tới email{" "}
              <strong
                className={cn(
                  "font-mono",
                  isNight ? "text-[#f5ede3]" : "text-[#2E2620]"
                )}
              >
                {email}
              </strong>
              .
            </p>
          </div>

          <OtpInput
            length={6}
            value={otp}
            onChange={(val) => {
              setOtp(val);
              setFormError("");
            }}
            onComplete={handleVerifyOtp}
            disabled={loading}
            countdownSeconds={60}
            onResend={handleResendOtp}
            isResending={resending}
          />

          <Button
            type="button"
            onClick={() => handleVerifyOtp()}
            disabled={loading || otp.length < 6}
            className="w-full h-11 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-600 hover:via-amber-500 hover:to-amber-600 text-stone-950 font-serif font-bold text-sm tracking-wide rounded-xl shadow-md hover:shadow-amber-500/20 active:scale-[0.99] transition-all cursor-pointer"
          >
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-stone-950" />
                <span>Đang kích hoạt tài khoản...</span>
              </span>
            ) : (
              "Xác nhận & Tạo tài khoản"
            )}
          </Button>

          <div className="flex items-center justify-between pt-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setStep("FORM");
                setOtp("");
                setInfoMessage("");
                setFormError("");
              }}
              className={cn(
                "inline-flex items-center gap-1 transition cursor-pointer",
                isNight
                  ? "text-[#a89b8d] hover:text-[#f5ede3]"
                  : "text-[#5D5147] hover:text-[#2E2620]"
              )}
            >
              <ArrowLeft className="h-3 w-3" />
              <span>Đổi thông tin đăng ký</span>
            </button>
            {onSwitchToForgot ? (
              <button
                type="button"
                onClick={onSwitchToForgot}
                className={cn(
                  "transition cursor-pointer",
                  isNight
                    ? "text-[#a89b8d] hover:text-[#f5ede3]"
                    : "text-[#5D5147] hover:text-[#2E2620]"
                )}
              >
                Quên mật khẩu?
              </button>
            ) : (
              <Link
                href="/forgot-password"
                className={cn(
                  "transition",
                  isNight
                    ? "text-[#a89b8d] hover:text-[#f5ede3]"
                    : "text-[#5D5147] hover:text-[#2E2620]"
                )}
              >
                Quên mật khẩu?
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Chân trang điều hướng */}
      <div
        className={cn(
          "mt-6 flex flex-col items-center gap-2 text-xs transition-colors",
          isNight ? "text-[#75695e]" : "text-[#5D5147]"
        )}
      >
        <p>
          Đã có tài khoản?{" "}
          {onSwitchToLogin ? (
            <button
              type="button"
              onClick={onSwitchToLogin}
              className={cn(
                "font-medium transition cursor-pointer",
                isNight
                  ? "text-[#c3a47b] hover:text-[#d6b88f]"
                  : "text-[#855D2B] hover:text-[#5F3F1A]"
              )}
            >
              Đăng nhập ngay
            </button>
          ) : (
            <Link
              href="/login"
              className={cn(
                "font-medium transition",
                isNight
                  ? "text-[#c3a47b] hover:text-[#d6b88f]"
                  : "text-[#855D2B] hover:text-[#5F3F1A]"
              )}
            >
              Đăng nhập ngay
            </Link>
          )}
        </p>
        {onSwitchToForgot ? (
          <button
            type="button"
            onClick={onSwitchToForgot}
            className={cn(
              "transition cursor-pointer",
              isNight
                ? "text-[#75695e] hover:text-[#f5ede3]"
                : "text-[#5D5147] hover:text-[#2E2620]"
            )}
          >
            Quên mật khẩu?
          </button>
        ) : (
          <Link
            href="/forgot-password"
            className={cn(
              "transition",
              isNight
                ? "text-[#75695e] hover:text-[#f5ede3]"
                : "text-[#5D5147] hover:text-[#2E2620]"
            )}
          >
            Quên mật khẩu?
          </Link>
        )}
      </div>
    </>
  );
}

export default RegisterForm;
