"use client";

import { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { X, Package, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ServiceModal({ isOpen, onClose, pkg, onSave }) {
  const [mounted, setMounted] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    code: "",
    description: "",
    amount: 99000,
    days: 30,
    featuresText: "",
    isActive: true,
    isPopular: false,
    order: 0,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const isEdit = Boolean(pkg);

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

  useEffect(() => {
    if (pkg) {
      setFormData({
        name: pkg.name || "",
        code: pkg.code || "",
        description: pkg.description || "",
        amount: pkg.amount || 99000,
        days: pkg.days || 30,
        featuresText: Array.isArray(pkg.features)
          ? pkg.features.join("\n")
          : "",
        isActive: pkg.isActive !== undefined ? pkg.isActive : true,
        isPopular: Boolean(pkg.isPopular),
        order: pkg.order || 0,
      });
      setError("");
    } else {
      setFormData({
        name: "",
        code: "",
        description: "",
        amount: 99000,
        days: 30,
        featuresText:
          "Chép lời cuộc họp (Live Transcription)\nHuy hiệu VIP trong phòng học\nMở khóa danh hiệu VIP",
        isActive: true,
        isPopular: false,
        order: 0,
      });
      setError("");
    }
  }, [pkg, isOpen]);

  if (!isOpen || !mounted) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.code.trim()) {
      setError("Vui lòng điền tên gói và mã gói dịch vụ.");
      return;
    }

    if (Number(formData.amount) < 0 || Number(formData.days) <= 0) {
      setError("Giá tiền không được âm và thời hạn phải lớn hơn 0 ngày.");
      return;
    }

    const features = formData.featuresText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    setIsSubmitting(true);
    setError("");

    try {
      await onSave({
        ...formData,
        amount: Number(formData.amount),
        days: Number(formData.days),
        order: Number(formData.order),
        features,
      });
      onClose();
    } catch (err) {
      setError(err?.message || "Không thể lưu gói dịch vụ.");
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
      aria-label={isEdit ? "Chỉnh sửa gói dịch vụ" : "Thêm mới gói dịch vụ"}
    >
      <div className="relative w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#D4C9B6] dark:border-[#c3a47b]/30 bg-[#F2EDE2] dark:bg-[#161311] p-6 shadow-2xl shadow-black/30 dark:shadow-black/60 text-[#2E2620] dark:text-[#f5eedb]">
        <div className="flex items-center justify-between pb-4 border-b border-[#D4C9B6] dark:border-[#c3a47b]/15">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#9C7440]/15 dark:bg-[#c3a47b]/10 border border-[#9C7440]/30 dark:border-[#c3a47b]/25 text-[#855D2B] dark:text-[#c3a47b]">
              <Package className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#2E2620] dark:text-[#f5eedb]">
                {isEdit ? "Chỉnh sửa gói dịch vụ" : "Thêm mới gói dịch vụ"}
              </h3>
              <p className="text-xs text-[#5D5147] dark:text-stone-400">
                {isEdit
                  ? `Mã gói: ${pkg.code}`
                  : "Cấu hình gói VIP/Pro cho nền tảng"}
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
                Tên gói dịch vụ
              </label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
                placeholder="Gói Pro 1 Tháng..."
                className="mt-1 h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 px-2.5 text-xs text-[#2E2620] placeholder:text-[#7A6E63] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40"
                required
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
                Mã gói (Code)
              </label>
              <input
                type="text"
                value={formData.code}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    code: e.target.value.toUpperCase(),
                  })
                }
                placeholder="PRO_1M"
                disabled={isEdit}
                className="mt-1 h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 px-2.5 text-xs text-[#2E2620] placeholder:text-[#7A6E63] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40 disabled:opacity-50"
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
                Giá tiền (VNĐ)
              </label>
              <input
                type="number"
                min="0"
                step="1000"
                value={formData.amount}
                onChange={(e) =>
                  setFormData({ ...formData, amount: e.target.value })
                }
                className="mt-1 h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 px-2.5 text-xs text-[#2E2620] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40 font-mono"
                required
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
                Thời hạn (Ngày)
              </label>
              <input
                type="number"
                min="1"
                value={formData.days}
                onChange={(e) =>
                  setFormData({ ...formData, days: e.target.value })
                }
                className="mt-1 h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 px-2.5 text-xs text-[#2E2620] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40 font-mono"
                required
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
                Thứ tự sắp xếp
              </label>
              <input
                type="number"
                value={formData.order}
                onChange={(e) =>
                  setFormData({ ...formData, order: e.target.value })
                }
                className="mt-1 h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 px-2.5 text-xs text-[#2E2620] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
              Mô tả ngắn
            </label>
            <input
              type="text"
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
              placeholder="Gói tiết kiệm phù hợp cho ôn thi..."
              className="mt-1 h-8 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 px-2.5 text-xs text-[#2E2620] placeholder:text-[#7A6E63] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40"
            />
          </div>

          <div>
            <label className="text-xs font-medium text-[#4A3F35] dark:text-stone-300">
              Danh sách tính năng (Mỗi dòng 1 tính năng)
            </label>
            <textarea
              rows={3}
              value={formData.featuresText}
              onChange={(e) =>
                setFormData({ ...formData, featuresText: e.target.value })
              }
              placeholder="Chép lời cuộc họp realtime&#10;Huy hiệu VIP phòng học&#10;Hỗ trợ 24/7"
              className="mt-1 w-full rounded-lg border border-[#CFC3AE] bg-[#EAE4D7]/70 p-2 text-xs text-[#2E2620] placeholder:text-[#7A6E63] focus:outline-none focus:border-[#9C7440] focus:ring-1 focus:ring-[#9C7440]/30 dark:border-[#c3a47b]/25 dark:bg-[#1c1815] dark:text-[#f5eedb] dark:focus:border-[#c3a47b]/60 dark:focus:ring-[#c3a47b]/40 resize-none font-mono"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 sm:gap-6 pt-1">
            <label className="flex items-center gap-2 cursor-pointer text-xs text-[#4A3F35] dark:text-stone-300">
              <input
                type="checkbox"
                checked={formData.isActive}
                onChange={(e) =>
                  setFormData({ ...formData, isActive: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-[#9C7440]/50 dark:border-[#c3a47b]/40 bg-[#EAE4D7] dark:bg-[#1c1815] accent-[#9C7440] dark:accent-[#c3a47b]"
              />
              <span>Đang mở bán (Hiển thị)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer text-xs text-[#4A3F35] dark:text-stone-300">
              <input
                type="checkbox"
                checked={formData.isPopular}
                onChange={(e) =>
                  setFormData({ ...formData, isPopular: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-[#9C7440]/50 dark:border-[#c3a47b]/40 bg-[#EAE4D7] dark:bg-[#1c1815] accent-[#9C7440] dark:accent-[#c3a47b]"
              />
              <span>Gắn huy hiệu Phổ biến nhất (Popular)</span>
            </label>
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
              {isSubmitting
                ? "Đang lưu..."
                : isEdit
                ? "Lưu thay đổi"
                : "Tạo gói mới"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
