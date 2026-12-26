"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { X, MessageSquare, LogOut, AlertTriangle, Hand, CheckCircle2, AlertCircle, ShieldCheck, Check } from "lucide-react";

const TOAST_DURATION = 5000; // ms

const ICONS = {
  message: MessageSquare,
  leave: LogOut,
  host_closed: AlertTriangle,
  hand: Hand,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
  join_request: ShieldCheck,
  info: MessageSquare,
  focus: CheckCircle2,
  join: CheckCircle2,
};

const COLORS = {
  message: "border-[#D4C9B6] bg-[#F2EDE2]/95 text-[#2E2620] dark:border-[#3a3128] dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
  leave: "border-[#D4C9B6] bg-[#F2EDE2]/95 text-[#2E2620] dark:border-[#3a3128] dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
  host_closed: "border-[#9C7440]/45 bg-[#EFE6D5]/95 text-[#2E2620] dark:border-[#c3a47b]/40 dark:bg-[#292019]/95 dark:text-[#f5ede3]",
  hand: "border-[#9C7440]/45 bg-[#F2EDE2]/95 text-[#2E2620] shadow-lg shadow-[#9C7440]/10 dark:border-[#c3a47b]/40 dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
  success: "border-emerald-600/35 bg-[#EDF4EC]/95 text-emerald-950 dark:border-[#c3a47b]/40 dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
  warning: "border-amber-600/40 bg-[#F5EDD9]/95 text-amber-950 dark:border-[#c3a47b]/40 dark:bg-[#292019]/95 dark:text-[#f5ede3]",
  error: "border-rose-600/35 bg-[#F8EAE8]/95 text-rose-950 dark:border-[#8b2626]/40 dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
  join_request: "border-[#9C7440]/50 bg-[#F2EDE2]/95 text-[#2E2620] shadow-xl shadow-[#9C7440]/10 dark:border-[#c3a47b]/50 dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
  info: "border-[#D4C9B6] bg-[#F2EDE2]/95 text-[#2E2620] dark:border-[#3a3128] dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
  focus: "border-[#9C7440]/40 bg-[#F2EDE2]/95 text-[#2E2620] dark:border-[#c3a47b]/40 dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
  join: "border-emerald-600/35 bg-[#EDF4EC]/95 text-emerald-950 dark:border-[#c3a47b]/40 dark:bg-[#1c1815]/95 dark:text-[#f5ede3]",
};

const ICON_COLORS = {
  message: "text-[#8B622D] dark:text-[#c3a47b]",
  leave: "text-[#6B5E53] dark:text-[#a89b8d]",
  host_closed: "text-[#8B622D] dark:text-[#c3a47b]",
  hand: "text-[#8B622D] dark:text-[#e8cca4]",
  success: "text-emerald-700 dark:text-[#c3a47b]",
  warning: "text-amber-700 dark:text-[#e8cca4]",
  error: "text-rose-600 dark:text-rose-400",
  join_request: "text-[#8B622D] dark:text-[#c3a47b]",
  info: "text-[#8B622D] dark:text-[#c3a47b]",
  focus: "text-[#8B622D] dark:text-[#c3a47b]",
  join: "text-emerald-700 dark:text-[#c3a47b]",
};

/**
 * Một toast item duy nhất - tự dismiss sau TOAST_DURATION
 */
function ToastItem({ id, type = "message", title, body, actionLabel, onAction, onDismiss }) {
  const [visible, setVisible] = useState(false);
  const [exiting, setExiting] = useState(false);
  const timerRef = useRef(null);

  // Slide-in ngay khi mount
  useEffect(() => {
    requestAnimationFrame(() => setVisible(true));

    timerRef.current = setTimeout(() => {
      handleDismiss();
    }, TOAST_DURATION);

    return () => clearTimeout(timerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDismiss = () => {
    clearTimeout(timerRef.current);
    setExiting(true);
    setTimeout(() => onDismiss(id), 300);
  };

  const Icon = ICONS[type] || MessageSquare;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "relative flex w-72 items-start gap-3 rounded-2xl border px-4 py-3 shadow-xl backdrop-blur-md transition-all duration-300",
        COLORS[type] || COLORS.message,
        visible && !exiting
          ? "translate-x-0 opacity-100"
          : "-translate-x-4 opacity-0"
      )}
    >
      {/* Progress bar ở đáy */}
      <div
        className="absolute bottom-0 left-0 h-[2px] rounded-b-2xl bg-[#D4C9B6]/80 dark:bg-[#3a3128]/60"
        style={{ width: "100%" }}
      >
        <div
          className={cn(
            "h-full rounded-b-2xl transition-none",
            "bg-[#8B622D]/80 dark:bg-[#c3a47b]/70"
          )}
          style={{
            animation: `toast-shrink ${TOAST_DURATION}ms linear forwards`,
          }}
        />
      </div>

      {/* Icon */}
      <div className="mt-0.5 shrink-0">
        <Icon className={cn("h-4 w-4", ICON_COLORS[type] || ICON_COLORS.message)} strokeWidth={1.75} />
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        {title && (
          <p className="truncate text-xs font-serif font-semibold text-[#2E2620] dark:text-[#f5ede3]">{title}</p>
        )}
        {body && (
          <p className="mt-0.5 line-clamp-2 text-xs text-[#5D5147] dark:text-[#a89b8d] leading-relaxed">
            {body}
          </p>
        )}
        {actionLabel && typeof onAction === "function" && (
          <div className="mt-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAction();
                handleDismiss();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#9C7440] px-2.5 py-1 text-xs font-semibold text-[#F7F4EC] shadow-sm hover:bg-[#8B622D] dark:bg-[#c3a47b] dark:text-[#161311] dark:hover:bg-[#d6b88f] transition active:scale-95"
            >
              <Check className="h-3 w-3" strokeWidth={2} />
              <span>{actionLabel}</span>
            </button>
          </div>
        )}
      </div>

      {/* Close */}
      <button
        type="button"
        onClick={handleDismiss}
        className="mt-0.5 shrink-0 rounded p-0.5 text-[#786A5E] hover:text-[#2E2620] dark:text-[#75695e] dark:hover:text-[#f5ede3]"
        aria-label="Đóng thông báo"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

/**
 * RoomToastContainer - render stack toast ở góc dưới trái
 * Dùng: const { addToast } = useRoomToast(); (hoặc truyền ref)
 */
export function RoomToastContainer({ toasts, onDismiss }) {
  return (
    <div
      aria-label="Thông báo phòng"
      className="pointer-events-none fixed bottom-24 left-4 z-[85] flex flex-col gap-2 sm:left-6"
    >
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto">
          <ToastItem
            id={t.id}
            type={t.type}
            title={t.title}
            body={t.body}
            actionLabel={t.actionLabel}
            onAction={t.onAction}
            onDismiss={onDismiss}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Hook tạo và quản lý danh sách toast
 */
export function useRoomToast() {
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback(({
    type = "message",
    title,
    body,
    actionLabel,
    onAction,
    key,
  }) => {
    const id = key || `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => {
      // 1. Chống lặp thông báo nếu đã có toast cùng key hoặc cùng title & body đang hiển thị
      if (key && prev.some((t) => t.id === key)) {
        return prev;
      }
      if (prev.some((t) => t.title === title && t.body === body)) {
        return prev;
      }

      let filtered = prev;
      if (type === "join_request") {
        filtered = filtered.filter((t) => t.type !== "join_request");
      }
      return [
        ...filtered.slice(-3),
        { id, type, title, body, actionLabel, onAction },
      ];
    });
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return { toasts, addToast, dismissToast };
}
