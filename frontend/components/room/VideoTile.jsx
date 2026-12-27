"use client";

import { Mic, MicOff, VideoOff, Hand } from "lucide-react";
import { cn } from "@/lib/utils";
import { ICON_STROKE } from "@/lib/constants";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import UserTitleBadge from "@/components/titles/UserTitleBadge";

import { VideoTrack } from "@livekit/components-react";
import { FocusStatusBadge } from "@/components/room/FocusStatusWidget";

function initialsFrom(name = "") {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/**
 * Video tile - calm frame, thin speaking indicator.
 * Supports LiveKit real-time video track or quiet avatar fallback.
 * Hỗ trợ hiển thị danh hiệu, trạng thái giơ tay phát biểu (Raise Hand) và Trạng thái tập trung (Focus Status).
 */
export function VideoTile({
  member,
  isSpeaking = false,
  compact = false,
  className,
}) {
  const hasLiveTrack = Boolean(
    member?.trackRef &&
      member?.trackRef?.publication &&
      !member?.trackRef?.publication?.isMuted &&
      (member?.trackRef?.publication?.track || member?.trackRef?.publication?.isSubscribed !== false)
  );

  const isHandRaised = Boolean(member?.isHandRaised);
  const focusStatus = member?.focusStatus;
  const isVideoActive = Boolean(
    hasLiveTrack && (member?.cameraOn || member?.trackRef?.publication?.track)
  );
  const shouldMirror =
    member?.isLocalCamera !== undefined
      ? Boolean(member.isLocalCamera)
      : Boolean(member?.isYou);

  return (
    <div
      className={cn(
        "video-frame group relative overflow-hidden rounded-xl border border-[#D4C9B6] bg-[#E3DCCD] dark:border-[#2d2620] dark:bg-[#1c1815] transition duration-200",
        isSpeaking && "border-[#9C7440] ring-1 ring-[#9C7440]/45 dark:border-[#c3a47b] dark:ring-[#c3a47b]/40",
        isHandRaised && "border-[#9C7440] ring-2 ring-[#9C7440]/50 dark:border-[#c3a47b] dark:ring-[#c3a47b]/50 hand-raised-glow",
        className
      )}
    >
      {/* Badge Giơ tay phát biểu nổi bật góc trên bên phải */}
      {isHandRaised && (
        <div
          className={cn(
            "absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold shadow-lg backdrop-blur-md animate-in fade-in zoom-in-95 duration-200",
            isVideoActive
              ? "border-[#c3a47b]/70 bg-[#181513]/85 text-[#e8cca4] shadow-[#c3a47b]/20"
              : "border-[#9C7440]/60 bg-[#F2EDE2]/95 text-[#8B622D] dark:border-[#c3a47b]/60 dark:bg-[#1c1815]/90 dark:text-[#e8cca4]"
          )}
        >
          <Hand
            className={cn(
              "h-3.5 w-3.5 animate-pulse",
              isVideoActive ? "text-[#c3a47b]" : "text-[#8B622D] dark:text-[#c3a47b]"
            )}
            strokeWidth={2.2}
          />
          <span className="text-[11px] font-medium tracking-tight">Giơ tay</span>
        </div>
      )}

      {/* Badge Trạng thái tập trung khi camera bật (góc trên bên trái) */}
      {isVideoActive && focusStatus && (
        <div className="absolute top-2.5 left-2.5 z-20">
          <FocusStatusBadge status={focusStatus} overVideo />
        </div>
      )}

      <div
        className={cn(
          "absolute inset-x-0 top-0 z-10 h-0.5 bg-[#9C7440] dark:bg-[#c3a47b] transition-opacity duration-taste ease-taste",
          isSpeaking ? "opacity-100" : "opacity-0"
        )}
        aria-hidden
      />

      <div
        className={cn(
          "absolute inset-0 flex items-center justify-center bg-[#E3DCCD] dark:bg-[#1c1815]",
          compact && !isVideoActive && "pb-16"
        )}
      >
        {isVideoActive ? (
          <VideoTrack
            trackRef={member.trackRef}
            className={cn(
              "h-full w-full object-cover",
              shouldMirror && "-scale-x-100"
            )}
            style={shouldMirror ? { transform: "scaleX(-1)" } : undefined}
          />
        ) : (
          <div className={cn("flex flex-col items-center text-[#6B5E53] dark:text-[#a89b8d]", compact ? "gap-1" : "gap-2")}>
            <div className="relative">
              <Avatar
                className={cn(
                  "border border-[#CFC3AE] dark:border-[#3a3128]",
                  compact ? "h-10 w-10" : "h-14 w-14 sm:h-16 sm:w-16"
                )}
              >
                <AvatarImage src={member.avatar} alt="" />
                <AvatarFallback
                  className={cn(
                    "bg-[#D4C9B6] dark:bg-[#201b18] font-medium text-[#2E2620] dark:text-[#f5ede3]",
                    compact ? "text-xs" : "text-sm"
                  )}
                >
                  {initialsFrom(member.name)}
                </AvatarFallback>
              </Avatar>
              {focusStatus && (
                <div className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap">
                  <FocusStatusBadge status={focusStatus} />
                </div>
              )}
            </div>
            {!member.cameraOn && (
              <span
                className={cn(
                  "text-[#6B5E53] dark:text-[#a89b8d]",
                  compact ? "text-[10px] leading-tight" : "text-[11px]",
                  focusStatus && "mt-1.5"
                )}
              >
                Camera tắt
              </span>
            )}
          </div>
        )}
      </div>

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 bg-gradient-to-t to-transparent",
          compact ? "px-2.5 pb-2 pt-5" : "px-3 pb-3 pt-8",
          isVideoActive
            ? "from-[#141210]/85 via-[#141210]/45"
            : "from-[#E3DCCD]/95 dark:from-[#141210]/90"
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            {/* Hiển thị danh hiệu nếu chính thành viên đó đang bật */}
            {member.isTitleVisible !== false && (
              <div className={cn("flex items-center animate-in fade-in slide-in-from-bottom-1 duration-200", compact ? "mb-0.5" : "mb-1")}>
                <UserTitleBadge
                  title={member.equippedTitle || "Nhập môn học giả"}
                  size="xs"
                  showIcon={true}
                  className={cn("shadow-sm truncate", compact ? "max-w-[165px]" : "max-w-[200px]")}
                />
              </div>
            )}
            <p
              className={cn(
                "truncate font-medium",
                compact ? "text-xs leading-tight" : "text-sm",
                isVideoActive
                  ? "text-[#f5ede3] drop-shadow-sm"
                  : "text-[#2E2620] dark:text-[#f5ede3]"
              )}
            >
              {member.name}
              {member.isYou ? " (Bạn)" : ""}
              {member.deviceLabel ? ` • ${member.deviceLabel}` : ""}
            </p>
            {member.isHost ? (
              <p
                className={cn(
                  compact ? "text-[10px] leading-tight" : "text-xs",
                  isVideoActive ? "text-[#d8c8b4]" : "text-[#6B5E53] dark:text-[#a89b8d]"
                )}
              >
                Host
              </p>
            ) : null}
          </div>
          <span
            className={cn(
              "flex shrink-0 items-center justify-center rounded-lg border transition-colors",
              compact ? "h-6 w-6" : "h-7 w-7",
              isVideoActive
                ? member.micOn
                  ? "border-white/15 bg-black/55 text-[#f5ede3] backdrop-blur-sm"
                  : "border-white/15 bg-black/55 text-rose-300 backdrop-blur-sm"
                : member.micOn
                  ? "border-[#CFC3AE] bg-[#F2EDE2]/90 text-[#5D5147] dark:border-[#3a3128] dark:bg-[#141210]/70 dark:text-[#a89b8d]"
                  : "border-[#CFC3AE] bg-[#F2EDE2]/90 text-[#786A5E] dark:border-[#3a3128] dark:bg-[#141210]/70 dark:text-[#75695e]"
            )}
            aria-label={member.micOn ? "Mic bật" : "Mic tắt"}
          >
            {member.micOn ? (
              <Mic className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} />
            ) : (
              <MicOff className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} />
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
