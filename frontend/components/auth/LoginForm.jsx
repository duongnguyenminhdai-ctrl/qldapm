"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { AuthEmailField } from "./AuthEmailField";
import { FlashlightPasswordField } from "./FlashlightPasswordField";
import { authApi, setAuthSession, REVOKE_NOTICE_KEY } from "@/lib/api";
import {
  normalizeEmailWithGmail,
  parseAuthErrors,
  validateLoginFields,
} from "@/lib/authErrors";
import { GoogleAuthButton } from "./GoogleAuthButton";
import { useAuthScene } from "./AuthSceneContext";
import { showPageCurtain, hidePageCurtain } from "@/components/ui/PageTransitionCurtain";
import { cn } from "@/lib/utils";
import { Loader2 } from "lucide-react";

function sanitizeCallbackUrl(raw) {
  if (typeof raw !== "string") return "/dashboard";
  const trimmed = raw.trim();
  if (!/^\/(?!\/)/.test(trimmed) || trimmed === "/") return "/dashboard";
  return trimmed;
}

export function LoginForm({ onSwitchToRegister, onSwitchToForgot } = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isNight } = useAuthScene();
  const rawCallback = searchParams.get("callbackUrl") || searchParams.get("redirect") || "/dashboard";
  const callbackUrl = sanitizeCallbackUrl(rawCallback);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [revokeNotice, setRevokeNotice] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const revokedCode =
      searchParams.get("revoked") ||
      (searchParams.get("session_expired") ? "SESSION_EXPIRED" : "");
    let message = "";

    try {
      const raw = window.sessionStorage.getItem(REVOKE_NOTICE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.reason) message = parsed.reason;
        window.sessionStorage.removeItem(REVOKE_NOTICE_KEY);
      }
    } catch (_) {}

    if (!message && revokedCode) {
      if (revokedCode === "ACCOUNT_DELETED") {
        message = "Tài khoản của bạn đã bị xóa hoặc tạm ngưng bởi Quản trị viên.";
      } else if (revokedCode === "ACCOUNT_LOCKED" || revokedCode === "ACCOUNT_BANNED") {
        message = "Tài khoản của bạn hiện đang bị khóa.";
      } else {
        message = "Phiên đăng nhập đã hết hạn hoặc vừa bị thu hồi. Vui lòng đăng nhập lại.";
      }
    }

    if (message) {
      setRevokeNotice(message);
    }
  }, [searchParams]);

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");

    const normalizedEmail = normalizeEmailWithGmail(email);
    if (normalizedEmail && normalizedEmail !== email) {
      setEmail(normalizedEmail);
    }

    const clientErrors = validateLoginFields({ email: normalizedEmail, password });
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }

    setFieldErrors({});
    setLoading(true);
    showPageCurtain("Đang đăng nhập...", { hold: true });

    try {
      const result = await authApi.login({
        email: normalizedEmail,
        password,
      });

      setAuthSession({
        token: result.data?.token,
        user: result.data?.user,
      });

      const isManagedTarget =
        callbackUrl.startsWith("/dashboard") || callbackUrl.startsWith("/room/");
      showPageCurtain("Đang vào không gian học tập...", { hold: isManagedTarget });
      router.push(callbackUrl);
      router.refresh();
    } catch (error) {
      hidePageCurtain({ fast: true });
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

  return (
    <>
      {revokeNotice ? (
        <div
          role="status"
          className={cn(
            "mb-4 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed transition-colors",
            isNight
              ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
              : "border-amber-600/35 bg-amber-500/15 text-amber-800"
          )}
        >
          {revokeNotice}
        </div>
      ) : null}
      <form className="space-y-4" onSubmit={handleSubmit} noValidate>
        {/* Ô Email: Đồng bộ ngày/đêm, con cú đậu gọn sát mép trên bên phải */}
        <AuthEmailField
          id="login-email"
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

        {/* Ô Mật khẩu: Đèn pin cố định DUY NHẤT ở mép phải, hiển thị trọn vẹn khi click/hover */}
        <FlashlightPasswordField
          id="login-password"
          name="password"
          label="Mật khẩu"
          rightLabel={
            onSwitchToForgot ? (
              <button
                type="button"
                onClick={onSwitchToForgot}
                className={cn(
                  "text-xs font-medium transition cursor-pointer",
                  isNight
                    ? "text-[#c3a47b] hover:text-[#d6b88f]"
                    : "text-[#855D2B] hover:text-[#5F3F1A]"
                )}
              >
                Quên mật khẩu?
              </button>
            ) : (
              <Link
                href="/forgot-password"
                className={cn(
                  "text-xs font-medium transition",
                  isNight
                    ? "text-[#c3a47b] hover:text-[#d6b88f]"
                    : "text-[#855D2B] hover:text-[#5F3F1A]"
                )}
              >
                Quên mật khẩu?
              </Link>
            )
          }
          placeholder="••••••••"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            clearFieldError("password");
          }}
          error={fieldErrors.password}
        />

        {formError ? (
          <p
            className={cn(
              "text-sm",
              isNight ? "text-rose-400" : "text-rose-700 font-medium"
            )}
            role="alert"
          >
            {formError}
          </p>
        ) : null}

        {/* Nút Đăng nhập nguyên bản: Nút submit màu vàng kim sang trọng, không chứa đèn pin hay vệt sáng trôi dạt */}
        <Button
          type="submit"
          disabled={loading}
          className="w-full h-11 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 hover:from-amber-600 hover:via-amber-500 hover:to-amber-600 text-stone-950 font-serif font-bold text-sm tracking-wide rounded-xl shadow-md hover:shadow-amber-500/20 active:scale-[0.99] transition-all cursor-pointer mt-2"
          id="btn-login-submit"
        >
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-stone-950" />
              <span>Đang đăng nhập...</span>
            </span>
          ) : (
            "Đăng nhập"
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
          callbackUrl={callbackUrl}
          onError={(err) => setFormError(err)}
        />
      </form>

      <p
        className={cn(
          "mt-6 text-center text-sm transition-colors",
          isNight ? "text-[#75695e]" : "text-[#5D5147]"
        )}
      >
        Chưa có tài khoản?{" "}
        {onSwitchToRegister ? (
          <button
            type="button"
            onClick={onSwitchToRegister}
            className={cn(
              "font-medium transition cursor-pointer",
              isNight
                ? "text-[#c3a47b] hover:text-[#d6b88f]"
                : "text-[#855D2B] hover:text-[#5F3F1A]"
            )}
          >
            Đăng ký
          </button>
        ) : (
          <Link
            href="/register"
            className={cn(
              "font-medium transition",
              isNight
                ? "text-[#c3a47b] hover:text-[#d6b88f]"
                : "text-[#855D2B] hover:text-[#5F3F1A]"
            )}
          >
            Đăng ký
          </Link>
        )}
      </p>
    </>
  );
}

export default LoginForm;
