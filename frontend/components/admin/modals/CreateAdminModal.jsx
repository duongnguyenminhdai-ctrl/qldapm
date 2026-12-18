"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { X, ShieldPlus, AlertCircle, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export function CreateAdminModal({ isOpen, onClose, onSave }) {
  const [mounted, setMounted] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !mounted) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.email.trim()) {
      setError("Vui lòng nhập họ tên và email.");
      return;
    }

    if (!formData.password || formData.password.length < 6) {
      setError("Mật khẩu khởi tạo phải có ít nhất 6 ký tự.");
      return;
    }

    setIsSubmitting(true);
    setError("");

    try {
      await onSave(formData);
      setFormData({ name: "", email: "", password: "" });
      onClose();
    } catch (err) {
      setError(err?.message || "Không thể tạo tài khoản quản trị viên.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm select-none"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Thêm Quản trị viên mới"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-[#D4C9B6] dark:border-[#c3a47b]/30 bg-[#F2EDE2] dark:bg-[#161311] p-6 shadow-2xl shadow-black/30 dark:shadow-black/60 text-[#2E2620] dark:text-[#f5eedb]">
        <div className="flex items-center justify-between pb-4 border-b border-[#D4C9B6] dark:border-[#c3a47b]/15">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#9C7440]/15 dark:bg-[#c3a47b]/10 border border-[#9C7440]/30 dark:border-[#c3a47b]/25 text-[#855D2B] dark:text-[#c3a47b]">
              <ShieldPlus className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#2E2620] dark:text-[#f5eedb]">
                Thêm Quản trị viên mới
              </h3>
              <p className="text-xs text-[#5D5147] dark:text-stone-400">
                Cấp quyền Quản trị (ADMIN) cho thành viên
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-lg p-1.5 text-[#5D5147] hover:bg-[#E5DEC9] hover:text-[#2E2620] dark:text-stone-400 dark:hover:bg-[#201b17] dark:hover:text-[#f5eedb] transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-rose-600/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div>
            <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
              Họ và tên
            </label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) =>
                setFormData({ ...formData, name: e.target.value })
              }
              placeholder="Nguyễn Văn A"
              className="mt-1 h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 px-2.5 text-xs text-[#2E2620] placeholder:text-[#7A6E63] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40"
              required
            />
          </div>

          <div>
            <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">Email</label>
            <input
              type="email"
              value={formData.email}
              onChange={(e) =>
                setFormData({ ...formData, email: e.target.value })
              }
              placeholder="admin@studyroom.vn"
              className="mt-1 h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 px-2.5 text-xs text-[#2E2620] placeholder:text-[#7A6E63] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40"
              required
            />
          </div>

          <div>
            <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
              Mật khẩu khởi tạo
            </label>
            <div className="relative mt-1">
              <input
                type={showPassword ? "text" : "password"}
                value={formData.password}
                onChange={(e) =>
                  setFormData({ ...formData, password: e.target.value })
                }
                placeholder="Tối thiểu 6 ký tự"
                className="h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 pl-2.5 pr-8 text-xs text-[#2E2620] placeholder:text-[#7A6E63] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40 font-mono"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5D5147] hover:text-[#2E2620] dark:text-stone-400 dark:hover:text-[#f5eedb] cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#D4C9B6] dark:border-[#c3a47b]/15">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={isSubmitting}
              className="text-xs text-[#5D5147] hover:text-[#2E2620] hover:bg-[#E5DEC9] dark:text-stone-400 dark:hover:text-stone-200 dark:hover:bg-[#201b17]"
            >
              Hủy
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting}
              className="text-xs font-semibold bg-gradient-to-r from-[#9C7440] to-[#855D2B] hover:from-[#855D2B] hover:to-[#6F4C22] text-[#F7F4EC] dark:from-[#c3a47b] dark:to-[#a0825b] dark:hover:from-[#d6b78e] dark:hover:to-[#b3936a] dark:text-black shadow-md shadow-[#9C7440]/15 dark:shadow-[#c3a47b]/10"
            >
              {isSubmitting ? "Đang tạo..." : "Khởi tạo Admin"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
