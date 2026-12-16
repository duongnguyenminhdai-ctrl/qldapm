"use client";

import React from "react";
import { Mail } from "lucide-react";
import { cn } from "@/lib/utils";
import { normalizeEmailWithGmail } from "@/lib/authErrors";
import { useAuthScene } from "./AuthSceneContext";
import { OwlMascot } from "./OwlMascot";

/**
 * AuthEmailField — Trường nhập Email tối ưu đồng bộ ngày/đêm cho các biểu mẫu Auth:
 * - Tự bám theo `useAuthScene().isNight` để không bị nền trắng/nhãn chìm ở chế độ Đêm
 * - Linh vật cú đậu gọn phía trên mép phải ô nhập, không tạo khoảng trống thừa trên nhãn
 * - Nút gợi ý `+ @gmail.com` tinh gọn khi người dùng mới gõ tên tài khoản chưa có `@`
 */
export function AuthEmailField({
  id = "email",
  name = "email",
  label = "Email",
  value = "",
  onChange,
  onNormalize,
  placeholder = "Tên tài khoản hoặc email",
  autoComplete = "email",
  error,
  required = false,
  autoFocus = false,
  showOwl = true,
  className,
  ...props
}) {
  const { isNight } = useAuthScene();

  const trimmed = String(value || "").trim();
  const showGmailQuickFill =
    trimmed.length > 0 && !trimmed.includes("@") && !/\s/.test(trimmed);

  const applyGmailNormalization = () => {
    const normalized = normalizeEmailWithGmail(value);
    if (normalized && normalized !== value) {
      onNormalize?.(normalized);
    }
  };

  return (
    <div className="flex w-full flex-col">
      <div className="relative flex items-end justify-between mb-1.5 min-h-[20px]">
        <label
          htmlFor={id}
          className={cn(
            "text-xs font-medium transition-colors duration-300",
            isNight ? "text-[#d8c8b4]" : "text-[#3E3228]"
          )}
        >
          {label}
        </label>
        {showOwl ? (
          <div
            className="owl-wrapper pointer-events-none absolute right-1 -bottom-[6px] z-20 scale-[0.72] origin-bottom-right"
            aria-hidden="true"
          >
            <OwlMascot />
          </div>
        ) : null}
      </div>

      <div className="relative w-full group">
        <Mail
          className={cn(
            "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 z-10 transition-colors duration-200",
            isNight
              ? "text-[#75695e] group-focus-within:text-[#c3a47b]"
              : "text-[#8A7968] group-focus-within:text-[#9C7440]"
          )}
          aria-hidden="true"
        />

        <input
          id={id}
          name={name}
          type="email"
          placeholder={placeholder}
          autoComplete={autoComplete}
          required={required}
          autoFocus={autoFocus}
          value={value}
          onChange={onChange}
          onBlur={applyGmailNormalization}
          className={cn(
            "flex h-10 w-full rounded-lg border pl-10 py-2 text-sm shadow-sm transition-all duration-200",
            showGmailQuickFill ? "pr-[104px]" : "pr-3.5",
            "focus-visible:outline-none focus-visible:ring-1",
            "disabled:cursor-not-allowed disabled:opacity-50",
            isNight
              ? "border-[#3a3128] bg-[#141210] text-[#f5ede3] placeholder:text-[#75695e] focus-visible:ring-[#c3a47b] focus-visible:border-[#c3a47b]"
              : "border-[#CFC3AE] bg-[#EFEAE0] text-[#2E2620] placeholder:text-[#7D7063] focus-visible:ring-[#9C7440] focus-visible:border-[#9C7440]",
            error && "border-rose-500/80 focus-visible:ring-rose-500/50",
            className
          )}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          {...props}
        />

        {showGmailQuickFill ? (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()}
            onClick={applyGmailNormalization}
            title="Thêm nhanh đuôi @gmail.com"
            className={cn(
              "absolute right-2 top-1/2 -translate-y-1/2 z-10 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer border",
              isNight
                ? "border-[#3a3128] bg-[#201b18] text-[#c3a47b] hover:bg-[#2a231e] hover:text-[#e8cca4]"
                : "border-[#D2C6B2] bg-[#FAF6EE] text-[#8E6534] hover:bg-[#E7DEC8] hover:text-[#5C3F1D]"
            )}
          >
            + @gmail.com
          </button>
        ) : null}
      </div>

      {error ? (
        <p
          id={`${id}-error`}
          className="mt-1.5 text-xs text-rose-500 dark:text-rose-400"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

