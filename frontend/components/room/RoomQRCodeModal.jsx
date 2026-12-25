"use client";

import { useState, useRef } from "react";
import dynamic from "next/dynamic";
import { QRCodeCanvas } from "qrcode.react";
import { Copy, Check, Download, Share2, QrCode, ShieldCheck, Users } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SAKURA_PALETTES } from "@/lib/sakuraPalettes";

const SakuraQRScene = dynamic(
  () => import("@/components/qr/SakuraQRScene").then((m) => m.SakuraQRScene),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[385px] sm:h-[435px] w-full flex-col items-center justify-center gap-2 rounded-2xl border border-[#D4C9B6]/80 bg-[#efe2dc] text-xs font-medium text-[#984f5c] dark:border-[#3a3128] dark:bg-[#211a19] dark:text-[#f2b8c4]">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#c8707c] border-t-transparent" />
        <span>Đang chuẩn bị Sakura QR 3D…</span>
      </div>
    ),
  }
);

export function RoomQRCodeModal({
  open,
  onOpenChange,
  roomCode,
  roomTitle,
  accessType = "OPEN",
}) {
  const [copied, setCopied] = useState(false);
  const [activePalette, setActivePalette] = useState(SAKURA_PALETTES[0]);
  const qrExportRef = useRef(null);

  const roomUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/room/${roomCode}?invite=1`
      : `/room/${roomCode}?invite=1`;

  const isApprovalRequired = accessType === "APPROVAL_REQUIRED";

  const handleCopyLink = async () => {
    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(roomUrl);
        ok = true;
      }
    } catch (_) {}
    if (!ok && typeof document !== "undefined") {
      try {
        const ta = document.createElement("textarea");
        ta.value = roomUrl;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (_) {}
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: roomTitle ? `${roomTitle} — Virtual Study Room` : `Phòng học ${roomCode}`,
          text: `Tham gia phòng học ${roomTitle || roomCode} cùng mình nhé!`,
          url: roomUrl,
        });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    await handleCopyLink();
  };

  const handleDownloadQR = () => {
    try {
      const canvas = qrExportRef.current?.querySelector("canvas");
      if (!canvas) return;
      const imageUrl = canvas.toDataURL("image/png");
      const downloadLink = document.createElement("a");
      downloadLink.href = imageUrl;
      downloadLink.download = `VSR-SakuraQR-${roomCode}.png`;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);
    } catch (err) {
      console.warn("Lỗi tải ảnh QR:", err);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        style={{
          "--sakura-deep": activePalette?.deep || "#b23e5e",
          "--sakura-tint": activePalette?.tint || "#f6a6bc",
        }}
        className="max-w-lg max-h-[92dvh] overflow-y-auto overflow-x-hidden border-[#D4C9B6] bg-[#F2EDE2] p-4 sm:p-5 text-[#2E2620] shadow-2xl backdrop-blur-md dark:border-[#3a3128] dark:bg-[#1c1815] dark:text-[#f5ede3]"
      >
        <DialogHeader className="text-center sm:text-center space-y-1">
          <div className="mx-auto mb-1 flex h-10 w-10 items-center justify-center rounded-2xl border border-[#d4a9af]/60 bg-[#f6e8e5] text-[var(--sakura-deep)] dark:border-[#3a3128] dark:bg-[#241e1b] dark:text-[var(--sakura-tint)] transition-colors">
            <QrCode className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <DialogTitle className="font-serif text-lg font-bold text-[#2E2620] dark:text-[#f5ede3]">
            Sakura QR — {roomTitle || `Phòng ${roomCode}`}
          </DialogTitle>
          <DialogDescription className="text-xs text-[#5D5147] dark:text-[#a89b8d]">
            Xoay cây anh đào 3D hoặc chạm vào tán hoa để mở mã QR quét vào phòng học ngay.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-3 pt-1">
          {/* Sân khấu 3D Sakura QR */}
          {open && (
            <SakuraQRScene
              url={roomUrl}
              onPaletteChange={setActivePalette}
            />
          )}

          {/* Canvas 2D ẩn độ phân giải cao đồng bộ màu Sakura để tải ảnh PNG sắc nét */}
          <div ref={qrExportRef} className="sr-only" aria-hidden="true">
            <QRCodeCanvas
              value={roomUrl}
              size={512}
              level="H"
              marginSize={3}
              fgColor={activePalette?.deep || "#b23e5e"}
              bgColor="#faf6f4"
            />
          </div>

          {/* Mã phòng & Trạng thái phòng */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-center">
            <div className="inline-flex items-center gap-2 rounded-xl border border-[#D4C9B6] bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-[#201b18] px-3 py-1">
              <span className="text-[11px] text-[#5D5147] dark:text-[#a89b8d]">Mã phòng:</span>
              <span className="font-mono text-xs font-bold tracking-wider text-[#9C7440] dark:text-[#c3a47b]">
                {roomCode}
              </span>
            </div>

            {isApprovalRequired ? (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-600/35 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-900 dark:text-[#e8cca4]">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Có xét duyệt</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#D4C9B6] bg-[#E3DCCD] text-[#2E2620] dark:border-[#3a3128] dark:bg-[#201b18] dark:text-[#d8c8b4] px-2.5 py-1 text-[11px] font-medium">
                <Users className="h-3.5 w-3.5" />
                <span>Mở tự do</span>
              </div>
            )}
          </div>

          {/* Cụm nút hành động */}
          <div className="grid w-full grid-cols-3 gap-2 pt-0.5">
            <Button
              type="button"
              variant="outline"
              onClick={handleCopyLink}
              id="btn-qr-copy-link"
              className="gap-1.5 border-[#CFC3AE] bg-[#E7E0D2] text-xs font-medium text-[#2E2620] hover:bg-[#DFD7C6] dark:border-[#3a3128] dark:bg-[#201b18] dark:text-[#d8c8b4] dark:hover:bg-[#26201c] dark:hover:text-[#f5ede3]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Đã chép!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Chép link</span>
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={handleShare}
              className="gap-1.5 border-[#d4a9af]/70 bg-[#f5e6e3] text-xs font-medium text-[var(--sakura-deep)] hover:bg-[#edd7d3] dark:border-[#3a3128] dark:bg-[#241e1b] dark:text-[var(--sakura-tint)] dark:hover:bg-[#2e2622] transition-colors"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Chia sẻ</span>
            </Button>

            <Button
              type="button"
              onClick={handleDownloadQR}
              id="btn-qr-download"
              style={{
                background: `linear-gradient(135deg, ${activePalette?.deep || "#b23e5e"}d9, ${activePalette?.deep || "#b23e5e"})`,
              }}
              className="gap-1.5 text-xs font-semibold text-white hover:brightness-105 shadow-sm transition-all"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Tải PNG</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
