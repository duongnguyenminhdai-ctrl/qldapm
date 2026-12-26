"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Users, Clock, ArrowRight, Copy, Check, QrCode, PowerOff, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { RoomQRCodeModal } from "@/components/room/RoomQRCodeModal";
import { roomsApi } from "@/lib/api";
import { useConfirm } from "@/context/ConfirmContext";

const ICON_STROKE = 1.75;

function formatParticipantCount(room) {
  const count =
    room.participantCount ??
    room.participants?.length ??
    room.memberCount ??
    room.members?.length ??
    0;
  const max = room.category === "chess" ? 2 : (room.maxMembers ?? 20);
  return `${count}/${max}`;
}

function formatRemainingTime(seconds) {
  if (seconds === null || seconds === undefined || seconds < 0) return "10:00";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function getCategoryLabel(category) {
  switch (category) {
    case "chess":
      return "Cờ vua (1v1)";
    case "tech":
      return "Lập trình";
    case "languages":
      return "Ngoại ngữ";
    case "math":
      return "Toán & KH";
    case "exam":
      return "Luyện thi";
    case "chill":
      return "Yên tĩnh";
    default:
      return "Tổng hợp";
  }
}

export function RoomCard({ room, onRoomClosed }) {
  const { confirm } = useConfirm();
  const roomCode = room.roomCode || room.inviteCode || room._id || room.id;
  const displayName = room.title || room.name || "Phòng học";
  const description = room.description || "";
  const isPending = Boolean(room.isMyPendingRoom);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [closing, setClosing] = useState(false);

  // Bộ đếm đếm ngược realtime MM:SS cho phòng của chính Host đang tạm rời
  const [remainingSec, setRemainingSec] = useState(() => {
    if (room.hostLeftRemainingSeconds !== undefined && room.hostLeftRemainingSeconds !== null) {
      return Number(room.hostLeftRemainingSeconds);
    }
    return 600;
  });

  useEffect(() => {
    if (!isPending) return;
    if (remainingSec <= 0) return;

    const timer = setInterval(() => {
      setRemainingSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [isPending, remainingSec]);

  const handleCopyCode = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!roomCode) return;
    navigator.clipboard.writeText(roomCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpenQr = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!roomCode) return;
    setQrOpen(true);
  };

  const handleClosePendingRoom = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!roomCode || closing) return;

    const accepted = await confirm({
      title: `Đóng phòng ${roomCode}?`,
      message: `Phòng "${displayName}" sẽ kết thúc ngay lập tức cho tất cả thành viên đang bên trong.`,
      confirmText: "Đóng phòng",
      cancelText: "Hủy",
      variant: "danger",
    });
    if (!accepted) return;

    setClosing(true);
    try {
      await roomsApi.leave({ roomCode, terminate: true });
      onRoomClosed?.(roomCode);
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("vsr:trigger-toast", {
            detail: {
              type: "INFO",
              title: "Đã đóng phòng học",
              message: `Phòng ${roomCode} đã được kết thúc.`,
            },
          })
        );
      }
    } catch (err) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("vsr:trigger-toast", {
            detail: {
              type: "ROOM_TERMINATED",
              title: "Không thể đóng phòng",
              message: err?.message || "Vui lòng thử lại sau giây lát.",
            },
          })
        );
      }
    } finally {
      setClosing(false);
    }
  };

  // Card phong cách Warm Linen / Dark Academia cho phòng Host đang tạm rời
  if (isPending) {
    return (
      <>
        <Link
        href={`/room/${roomCode}`}
        className="group relative block p-5 rounded-xl border border-[#9C7440]/45 bg-[#F2EDE2]/95 shadow-lg hover:border-[#8B622D]/70 hover:shadow-[#9C7440]/15 dark:border-amber-500/30 dark:bg-[#1E1915]/80 backdrop-blur-sm dark:shadow-xl transition-all duration-300 dark:hover:border-amber-500/60 dark:hover:shadow-amber-500/10 my-2"
        id={`room-card-${roomCode}`}
      >
        {/* Glow effect nhẹ ánh kim */}
        <div className="absolute inset-0 -z-10 rounded-xl bg-gradient-to-r from-[#9C7440]/10 via-transparent to-[#9C7440]/15 dark:from-amber-500/5 dark:via-transparent dark:to-amber-500/10 opacity-70 transition-opacity group-hover:opacity-100" />

        {/* HÀNG TRÊN (HEADER) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D4C9B6] dark:border-amber-500/20 pb-3.5 mb-3.5">
          {/* Bên trái: Badge cảnh báo nhỏ gọn */}
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-[#9C7440]/15 text-[#8B622D] border border-[#9C7440]/35 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30 shadow-inner">
            <Clock className="h-3.5 w-3.5 text-[#8B622D] dark:text-amber-400 animate-pulse" />
            <span>
              Phòng của bạn - Còn lại{" "}
              <strong className="font-mono text-[#2E2620] dark:text-amber-200">
                {formatRemainingTime(remainingSec)}
              </strong>
            </span>
          </div>

          {/* Bên phải: Nút Đóng phòng nhanh & Quay lại phòng */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClosePendingRoom}
              disabled={closing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 bg-rose-500/10 border border-rose-500/35 hover:bg-rose-600 hover:text-white dark:text-rose-300 dark:bg-rose-500/15 dark:border-rose-500/35 dark:hover:bg-rose-600 dark:hover:text-white transition-all duration-200 disabled:opacity-50 cursor-pointer"
              title="Kết thúc và đóng phòng học này ngay lập tức"
            >
              {closing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PowerOff className="h-3.5 w-3.5" />
              )}
              <span>{closing ? "Đang đóng..." : "Đóng phòng"}</span>
            </button>
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold text-[#F7F4EC] bg-[#9C7440] group-hover:bg-[#8B622D] dark:text-stone-950 dark:bg-gradient-to-r dark:from-amber-400 dark:via-amber-500 dark:to-amber-600 shadow-md transition-all duration-200 dark:group-hover:from-amber-300 dark:group-hover:to-amber-500 group-hover:scale-105 active:scale-95">
              Quay lại phòng{" "}
              <ArrowRight className="h-3.5 w-3.5 stroke-[2.5] transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
        </div>

        {/* HÀNG DƯỚI (NỘI DUNG CHÍNH) */}
        <div className="space-y-2.5">
          <div>
            <h3 className="font-serif text-lg sm:text-xl font-medium tracking-wide text-[#2E2620] dark:text-[#F5E6D3] drop-shadow-sm truncate">
              {displayName}
            </h3>
            {description ? (
              <p className="mt-1 line-clamp-1 text-xs text-[#5D5147] dark:text-[#a89b8d]">
                {description}
              </p>
            ) : null}
          </div>

          {/* Hàng tag thông tin bên dưới tên phòng */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2 flex-wrap">
              {/* Badge Chủ đề */}
              <span className="rounded-md border border-[#9C7440]/35 bg-[#9C7440]/15 px-2.5 py-0.5 text-xs font-medium text-[#8B622D] dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-300">
                {getCategoryLabel(room.category)}
              </span>

              {/* Badge Chế độ */}
              <span className="rounded-md border border-[#CFC3AE] bg-[#E3DCCD] px-2 py-0.5 text-xs text-[#4A3F35] dark:border-stone-700/80 dark:bg-stone-900/60 dark:text-stone-300">
                {room.isPrivate ? "Riêng tư" : "Công khai"}
              </span>

              {/* Sĩ số người */}
              <div className="flex items-center gap-1.5 text-xs text-[#5D5147] dark:text-stone-400">
                <Users className="h-3.5 w-3.5 text-[#8B622D] dark:text-amber-400/80" strokeWidth={ICON_STROKE} />
                <span>{formatParticipantCount(room)} học viên</span>
              </div>
            </div>

            {/* Mã phòng kèm nút copy & Sakura QR ở góc phải */}
            {roomCode && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleOpenQr}
                  className="inline-flex items-center justify-center p-1.5 rounded-md border border-rose-600/35 bg-rose-500/15 hover:bg-rose-500/25 text-rose-800 dark:border-rose-400/30 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 dark:text-rose-200 transition-colors cursor-pointer"
                  title="Mở Sakura QR 3D mời vào phòng"
                >
                  <QrCode className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#9C7440]/35 bg-[#E3DCCD] hover:bg-[#DAD1BE] text-xs font-mono text-[#2E2620] dark:border-amber-500/25 dark:bg-amber-950/30 dark:hover:bg-amber-900/50 dark:text-amber-200/90 dark:hover:text-amber-100 transition-colors cursor-pointer"
                  title="Sao chép mã phòng"
                >
                  <span>{roomCode}</span>
                  {copied ? (
                    <Check className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3 text-[#8B622D] dark:text-amber-400/70" />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </Link>
      <RoomQRCodeModal
        open={qrOpen}
        onOpenChange={setQrOpen}
        roomCode={roomCode}
        roomTitle={displayName}
        accessType={room.accessType || "OPEN"}
      />
      </>
    );
  }

  // Thẻ phòng bình thường (Không phải pending)
  return (
    <>
    <Link
      href={`/room/${roomCode}`}
      className="group block border-b border-stone-200/80 dark:border-[#3a3128] py-4 px-3.5 -mx-3.5 rounded-xl transition-all hover:bg-stone-200/50 dark:hover:bg-[#201b18] first:pt-3 last:border-b-0"
      id={`room-card-${roomCode}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium text-[#2D241E] dark:text-[#f5ede3] group-hover:text-amber-600 dark:group-hover:text-amber-300 transition-colors">
            {displayName}
          </h3>
          {description ? (
            <p className="mt-1 line-clamp-2 text-xs text-[#615247] dark:text-[#a89b8d]">
              {description}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="rounded border border-stone-200 bg-[#ECE5DA]/80 px-2 py-0.5 text-[10px] font-medium text-[#966f38] dark:border-[#3a3128] dark:bg-[#26201c] dark:text-[#c3a47b]">
            {getCategoryLabel(room.category)}
          </span>
          <Badge variant="outline" className="shrink-0 text-xs border-stone-200 text-[#615247] dark:border-[#3a3128] dark:text-[#d8c8b4]">
            {room.isPrivate ? "Riêng tư" : "Công khai"}
          </Badge>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs text-[#8C7E72] dark:text-[#75695e]">
          <Users className="h-3.5 w-3.5 text-[#966f38] dark:text-[#c3a47b]" strokeWidth={ICON_STROKE} />
          <span>{formatParticipantCount(room)} học viên</span>
        </div>
        {roomCode && typeof roomCode === "string" && (
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-xs tracking-widest text-[#966f38]/90 dark:text-[#c3a47b]/80">
              {roomCode}
            </span>
            <button
              type="button"
              onClick={handleOpenQr}
              className="p-1 text-[#984f5c]/80 hover:text-[#b95f6c] dark:text-[#f2a7bb]/75 dark:hover:text-[#f2a7bb] transition-colors cursor-pointer"
              title="Mở Sakura QR 3D mời vào phòng"
            >
              <QrCode className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCopyCode}
              className="p-1 text-[#6B5E53] hover:text-[#8B622D] dark:text-stone-400 dark:hover:text-amber-400 transition-colors cursor-pointer"
              title="Sao chép mã phòng"
            >
              {copied ? (
                <Check className="h-3 w-3 text-emerald-700 dark:text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          </div>
        )}
      </div>
    </Link>
    <RoomQRCodeModal
      open={qrOpen}
      onOpenChange={setQrOpen}
      roomCode={roomCode}
      roomTitle={displayName}
      accessType={room.accessType || "OPEN"}
    />
    </>
  );
}
