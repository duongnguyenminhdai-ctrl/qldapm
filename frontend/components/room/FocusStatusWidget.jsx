"use client";

import { useState } from "react";
import { Check, X, ChevronDown, PencilLine } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const FOCUS_STATUS_PRESETS = [
  { id: "code", icon: "💻", label: "Đang code" },
  { id: "read", icon: "📖", label: "Đang đọc tài liệu" },
  { id: "lecture", icon: "🎧", label: "Đang nghe giảng" },
  { id: "afk", icon: "☕", label: "Tạm vắng (AFK)" },
];

export const FOCUS_STATUS_CUSTOM_ICONS = ["🎯", "✍️", "📚", "🧠", "⚡", "🎵"];
const MAX_CUSTOM_STATUS_LENGTH = 30;

/**
 * Capsule badge nhỏ xinh hiển thị trạng thái tập trung
 */
export function FocusStatusBadge({ status, className, overVideo = false }) {
  if (!status || !status.label) return null;

  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium shadow-md backdrop-blur-md transition-all select-none animate-in fade-in zoom-in-95 duration-200",
        overVideo
          ? "border-[#3a3128] bg-[#1e1916]/90 text-[#f5ede3]"
          : "border-[#CFC3AE] bg-[#E3DCCD]/95 text-[#2E2620] dark:border-[#3a3128] dark:bg-[#1e1916]/90 dark:text-[#d8c8b4]",
        className
      )}
    >
      <span className="text-xs leading-none">{status.icon || "🎯"}</span>
      <span className="truncate max-w-[120px]">{status.label}</span>
    </div>
  );
}

/**
 * Popover chọn trạng thái tập trung cá nhân (hỗ trợ preset & nhập tùy chỉnh)
 */
export function FocusStatusSelector({
  currentStatus,
  onSelectStatus,
  className,
}) {
  const [open, setOpen] = useState(false);
  const [customIcon, setCustomIcon] = useState(FOCUS_STATUS_CUSTOM_ICONS[0]);
  const [customLabel, setCustomLabel] = useState("");

  const handleOpenChange = (nextOpen) => {
    setOpen(nextOpen);
    if (nextOpen) {
      const isExistingPreset =
        currentStatus &&
        FOCUS_STATUS_PRESETS.some((p) => p.label === currentStatus.label);
      if (currentStatus && !isExistingPreset) {
        setCustomIcon(currentStatus.icon || FOCUS_STATUS_CUSTOM_ICONS[0]);
        setCustomLabel(currentStatus.label || "");
      } else {
        setCustomLabel("");
      }
    }
  };

  const handleSelect = (preset) => {
    onSelectStatus(preset);
    setOpen(false);
  };

  const handleSubmitCustom = (e) => {
    e.preventDefault();
    const trimmed = customLabel.trim().slice(0, MAX_CUSTOM_STATUS_LENGTH);
    if (!trimmed) return;
    onSelectStatus({
      id: "custom",
      icon: customIcon || FOCUS_STATUS_CUSTOM_ICONS[0],
      label: trimmed,
    });
    setOpen(false);
  };

  const handleClear = () => {
    onSelectStatus(null);
    setCustomLabel("");
    setOpen(false);
  };

  const isPresetActive = (preset) =>
    currentStatus && currentStatus.label === preset.label;

  const trimmedCustomLength = customLabel.trim().length;

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          id="btn-focus-status-trigger"
          className={cn(
            "group inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all focus:outline-none focus-visible:ring-1 focus-visible:ring-[#9C7440] dark:focus-visible:ring-[#c3a47b] select-none",
            currentStatus
              ? "border-[#9C7440]/50 bg-[#9C7440]/15 text-[#8B622D] hover:bg-[#9C7440]/25 dark:border-[#c3a47b]/50 dark:bg-[#c3a47b]/15 dark:text-[#e8cca4] dark:hover:bg-[#c3a47b]/25 shadow-sm"
              : "border-[#CFC3AE] bg-[#F2EDE2]/80 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-[#201b18] dark:text-[#a89b8d] dark:hover:bg-[#26201c] dark:hover:text-[#f5ede3]",
            className
          )}
          title="Đặt trạng thái tập trung"
        >
          <span className="text-xs">
            {currentStatus ? currentStatus.icon : "🎯"}
          </span>
          <span className="max-w-[110px] truncate text-[11px]">
            {currentStatus ? currentStatus.label : "Trạng thái"}
          </span>
          <ChevronDown
            className={cn(
              "h-3 w-3 text-[#6B5E53] transition-transform duration-200 group-hover:text-[#2E2620] dark:text-[#75695e] dark:group-hover:text-[#d8c8b4]",
              open && "rotate-180"
            )}
          />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        sideOffset={6}
        className="w-60 p-1.5 border-[#D4C9B6] bg-[#F2EDE2] dark:bg-[#1c1815] dark:border-[#3a3128] backdrop-blur-md shadow-xl"
      >
        <DropdownMenuLabel className="px-2 py-1 text-[11px] font-semibold text-[#6B5E53] dark:text-[#75695e] uppercase tracking-wider">
          Trạng thái tập trung
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="bg-[#D4C9B6] dark:bg-[#2d2620]" />

        <div className="space-y-0.5 py-1">
          {FOCUS_STATUS_PRESETS.map((preset) => {
            const active = isPresetActive(preset);
            return (
              <DropdownMenuItem
                key={preset.id}
                onClick={() => handleSelect(preset)}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs cursor-pointer transition",
                  active
                    ? "bg-[#E3DCCD] text-[#2E2620] border border-[#9C7440]/45 font-medium dark:bg-[#29231f] dark:text-[#f5ede3] dark:border-[#c3a47b]/40"
                    : "text-[#4A3F35] hover:bg-[#E7E0D2] hover:text-[#2E2620] dark:text-[#d8c8b4] dark:hover:bg-[#201b18] dark:hover:text-[#f5ede3]"
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm">{preset.icon}</span>
                  <span className="truncate">{preset.label}</span>
                </div>
                {active && (
                  <Check className="h-3.5 w-3.5 text-[#8B622D] dark:text-[#c3a47b] shrink-0" strokeWidth={2.2} />
                )}
              </DropdownMenuItem>
            );
          })}
        </div>

        <DropdownMenuSeparator className="bg-[#D4C9B6] dark:bg-[#2d2620]" />

        <form
          onSubmit={handleSubmitCustom}
          onKeyDown={(e) => {
            if (e.key !== "Escape") e.stopPropagation();
          }}
          className="px-1.5 py-1.5 space-y-2"
        >
          <div className="flex items-center justify-between text-[10px] font-medium text-[#6B5E53] dark:text-[#8c7f72]">
            <span className="inline-flex items-center gap-1">
              <PencilLine className="h-3 w-3" />
              Trạng thái tùy chỉnh
            </span>
            <span className="font-mono tabular-nums">
              {trimmedCustomLength}/{MAX_CUSTOM_STATUS_LENGTH}
            </span>
          </div>

          <div className="flex items-center gap-1">
            {FOCUS_STATUS_CUSTOM_ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                onClick={() => setCustomIcon(icon)}
                aria-label={`Chọn biểu tượng ${icon}`}
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-md text-xs transition",
                  customIcon === icon
                    ? "bg-[#E3DCCD] ring-1 ring-[#9C7440]/60 dark:bg-[#2d2620] dark:ring-[#c3a47b]/60"
                    : "hover:bg-[#E7E0D2] dark:hover:bg-[#26201c]"
                )}
              >
                {icon}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              maxLength={MAX_CUSTOM_STATUS_LENGTH}
              placeholder="VD: Ôn thi giữa kỳ..."
              aria-label="Nhập trạng thái tập trung tùy chỉnh"
              className="min-w-0 flex-1 rounded-lg border border-[#CFC3AE] bg-[#FAF7F1] px-2 py-1 text-xs text-[#2E2620] placeholder:text-[#8A7D70] focus:border-[#9C7440] focus:outline-none dark:border-[#3a3128] dark:bg-[#14110f] dark:text-[#f5ede3] dark:placeholder:text-[#6f6358] dark:focus:border-[#c3a47b]"
            />
            <button
              type="submit"
              disabled={trimmedCustomLength === 0}
              title="Lưu trạng thái tùy chỉnh"
              className="inline-flex h-7 shrink-0 items-center justify-center rounded-lg bg-[#9C7440] px-2 text-xs font-medium text-[#FAF7F1] transition hover:bg-[#866235] disabled:cursor-not-allowed disabled:opacity-40 dark:bg-[#c3a47b] dark:text-[#1c1815] dark:hover:bg-[#d4b68d]"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.3} />
            </button>
          </div>
        </form>

        {currentStatus && (
          <>
            <DropdownMenuSeparator className="bg-[#D4C9B6] dark:bg-[#2d2620]" />
            <DropdownMenuItem
              onClick={handleClear}
              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-rose-700 cursor-pointer hover:bg-rose-500/15 hover:text-rose-900 dark:text-rose-400 dark:hover:bg-[#8b2626]/20 dark:hover:text-rose-300 transition"
            >
              <X className="h-3.5 w-3.5 shrink-0" />
              <span>Xóa trạng thái</span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
