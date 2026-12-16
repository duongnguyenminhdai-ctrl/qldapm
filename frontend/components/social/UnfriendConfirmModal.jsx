"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { UserMinus, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * UnfriendConfirmModal: Modal xác nhận hủy kết bạn
 * Render qua React Portal vào document.body với z-[99999] để đảm bảo không bị đè pointer-events khi gọi lồng trong Panel phòng học hay Chat.
 */
export function UnfriendConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  friendName = "người dùng này",
  isLoading = false,
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  // Bắt phím Escape để đóng modal khi không đang xử lý
  useEffect(() => {
    if (!isOpen || isLoading) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isLoading, onClose]);

  if (!mounted || !isOpen) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[99999] flex items-center justify-center p-4 select-none"
    >
      {/* Lớp nền tối (Backdrop): nằm dưới, click vào để đóng */}
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-sm transition-opacity cursor-pointer animate-in fade-in duration-200"
        onClick={() => {
          if (!isLoading) onClose?.();
        }}
        aria-hidden="true"
      />

      {/* Khung nội dung Modal: BẮT BUỘC có relative, z-10, pointer-events-auto */}
      <div
        className={cn(
          "relative z-10 w-full max-w-md rounded-2xl border border-[#D4C9B6] bg-[#F2EDE2] text-[#2E2620] dark:border-amber-500/30 dark:bg-[#161311] p-6 shadow-2xl dark:text-[#f5ede3] pointer-events-auto",
          "animate-in zoom-in-95 duration-200"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Nút X đóng góc trên */}
        <button
          type="button"
          disabled={isLoading}
          onClick={onClose}
          aria-label="Đóng"
          className="absolute top-4 right-4 rounded-lg p-1 text-[#6B5E53] hover:text-[#2E2620] hover:bg-[#E3DCCD] dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800/60 transition cursor-pointer disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Nội dung xác nhận */}
        <div className="flex flex-col items-center text-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 border border-rose-300 text-rose-700 dark:bg-rose-950/50 dark:border-rose-800/60 dark:text-rose-400 shadow-inner">
            <UserMinus className="h-6 w-6" />
          </div>

          <h3 className="font-serif text-lg font-bold text-[#2E2620] dark:text-amber-100">
            Xác nhận hủy kết bạn
          </h3>

          <p className="text-xs text-[#5D5147] dark:text-stone-400 max-w-sm text-center leading-relaxed">
            Bạn có chắc chắn muốn hủy kết bạn với{" "}
            <span className="font-semibold text-[#8B622D] dark:text-amber-200">[{friendName}]</span> không? Sau khi
            hủy, cả hai sẽ không còn trong danh sách bạn bè của nhau.
          </p>
        </div>

        {/* Cụm nút bấm căn phải */}
        <div className="mt-6 flex sm:flex-row flex-col-reverse gap-2 sm:justify-end border-t border-[#D4C9B6] dark:border-stone-800/80 pt-4">
          <button
            type="button"
            disabled={isLoading}
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-[#2E2620] rounded-xl border border-[#CFC3AE] bg-[#E3DCCD] hover:bg-[#DAD1BE] dark:text-stone-300 dark:hover:text-white dark:border-stone-700/60 dark:bg-stone-900/80 dark:hover:bg-stone-800 transition active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            disabled={isLoading}
            onClick={onConfirm}
            className="px-4 py-2 text-xs font-semibold text-white dark:text-rose-100 rounded-xl border border-rose-700 bg-rose-700 hover:bg-rose-800 dark:border-rose-700/60 dark:bg-gradient-to-r dark:from-rose-900/90 dark:via-rose-800/90 dark:to-amber-950/90 dark:hover:from-rose-800 dark:hover:to-amber-900 shadow-md transition active:scale-95 disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {isLoading ? "Đang xử lý..." : "Xác nhận hủy"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default UnfriendConfirmModal;
