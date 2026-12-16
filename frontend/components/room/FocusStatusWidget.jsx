"use client";

import { useState } from "react";
import { Check, X, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";

export const FOCUS_STATUS_PRESETS = [
  { id: "code", icon: "💻", label: "Đang code" },
  { id: "read", icon: "📖", label: "Đang đọc tài liệu" },
  { id: "lecture", icon: "🎧", label: "Đang nghe giảng" },
  { id: "afk", icon: "☕", label: "Tạm vắng (AFK)" },
];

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
 * Popover chọn trạng thái tập trung cá nhân
 */
export function FocusStatusSelector({
  currentStatus,
  onSelectStatus,
  className,
}) {
  const [open, setOpen] = useState(false);

  const handleSelect = (preset) => {
    onSelectStatus(preset);
    setOpen(false);
  };

  const handleClear = () => {
    onSelectStatus(null);
    setOpen(false);
  };

  const isPresetActive = (preset) =>
    currentStatus && currentStatus.label === preset.label;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          id="btn-focus-status-trigger"
          className={cn(
            "group inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all focus:outline-none focus-visible:ring-1 focus-visible:ring-[#9C7440] dark:focus-visible:ring-[#c3a47b] select-none",
            currentStatus
              ? "border-[#9C7440]/50 bg-[#9C7440]/15 text-[#8B622D] hover:bg-[#9C7440]/25 dark:border-[#c3a47b]/50 dark:bg-[#c3a47b]/15 dark:text-[#e8cca4] dark:hover:bg-[#c3a47b]/25 shadow-xs"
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
        className="w-52 p-1.5 border-[#D4C9B6] bg-[#F2EDE2] dark:bg-[#1c1815] dark:border-[#3a3128] backdrop-blur-md shadow-xl"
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

        {currentStatus && (
          <>
            <DropdownMenuSeparator className="bg-[#D4C9B6] dark:bg-[#2d2620]" />
            <DropdownMenuItem
              onClick={handleClear}
              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-rose-700 cursor-pointer hover:bg-rose-500/12 hover:text-rose-900 dark:text-rose-400 dark:hover:bg-[#8b2626]/20 dark:hover:text-rose-300 transition"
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
