"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Hourglass, ArrowLeft, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { connectSocket } from "@/lib/socket";
import { getAuthToken } from "@/lib/api";

/**
 * WaitingLobby - Màn hình phòng chờ xét duyệt (Google Meet style)
 * Thiết kế chuẩn Taste-skill: Minimalist Dark-Tech, Glassmorphic card, Micro-animations
 */
export function WaitingLobby({ room, roomCode, user, onApproved }) {
  const router = useRouter();
  const socketRef = useRef(null);
  const [waitingSeconds, setWaitingSeconds] = useState(0);
  const [isRejected, setIsRejected] = useState(false);
  const [rejectionMessage, setRejectionMessage] = useState("");

  const displayTitle = room?.title || room?.name || `Phòng ${roomCode}`;
  const userId = user?.id || user?._id;
  const hasRequestedRef = useRef(false);

  // Đếm thời gian đã chờ
  useEffect(() => {
    const timer = setInterval(() => {
      setWaitingSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatWaitingTimer = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  useEffect(() => {
    const socket = connectSocket();
    socketRef.current = socket;

    if (!socket || !userId || !roomCode) return;

    // Đọc lại JWT khi kết nối vì phiên có thể đã được gia hạn trong lúc chờ.
    // Gửi lại yêu cầu để máy chủ gắn socket mới với hàng chờ của phòng.
    const syncAuthAndRequest = () => {
      const token = getAuthToken();
      socket.emit("user:authenticate", { userId, token });
      socket.emit("room:request-join", {
        roomCode,
        roomId: roomCode,
        token,
        user: {
          id: userId,
          _id: userId,
          name: user?.name || "Người dùng",
          email: user?.email || "",
          avatar: user?.avatar || "",
        },
      });
    };

    // Gửi yêu cầu ngay khi đang kết nối và tự đăng ký lại khi socket reconnect (mobile 4G)
    if (!hasRequestedRef.current || socket.connected) {
      hasRequestedRef.current = true;
      if (socket.connected) {
        syncAuthAndRequest();
      }
    }
    socket.on("connect", syncAuthAndRequest);

    // Máy chủ gửi room:join-approved cho một tài khoản hoặc cho cả hàng chờ
    // khi chủ phòng duyệt tất cả. Cả hai trường hợp đều cần kiểm tra mã phòng.
    const handleApproved = ({ roomCode: approvedCode } = {}) => {
      if (
        !approvedCode ||
        String(approvedCode).trim().toUpperCase() === String(roomCode).trim().toUpperCase()
      ) {
        if (onApproved) {
          onApproved();
        }
      }
    };

    // Cả phòng chờ nhận room:check-approval, nên chỉ chuyển màn hình cho đúng người được duyệt.
    const handleCheckApproval = ({ approvedUserId, roomCode: approvedCode }) => {
      if (
        String(approvedUserId) === String(userId) &&
        (!approvedCode || String(approvedCode).trim().toUpperCase() === String(roomCode).trim().toUpperCase())
      ) {
        if (onApproved) {
          onApproved();
        }
      }
    };

    // Lắng nghe khi bị chủ phòng từ chối
    const handleRejected = ({ message } = {}) => {
      setIsRejected(true);
      setRejectionMessage(message || "Yêu cầu tham gia phòng của bạn đã bị từ chối.");
      setTimeout(() => {
        router.push("/dashboard?book=rooms");
      }, 3000);
    };

    const handleCheckRejection = ({ rejectedUserId, message }) => {
      if (String(rejectedUserId) === String(userId)) {
        setIsRejected(true);
        setRejectionMessage(message || "Yêu cầu tham gia phòng của bạn đã bị từ chối.");
        setTimeout(() => {
          router.push("/dashboard?book=rooms");
        }, 3000);
      }
    };

    socket.on("room:join-approved", handleApproved);
    socket.on("room:check-approval", handleCheckApproval);
    socket.on("room:join-rejected", handleRejected);
    socket.on("room:check-rejection", handleCheckRejection);

    // Các màn hình dùng chung socket từ lib/socket. Chỉ gỡ các hàm xử lý
    // của phòng chờ để màn hình tiếp theo vẫn dùng được kết nối hiện tại.
    return () => {
      socket.off("connect", syncAuthAndRequest);
      socket.off("room:join-approved", handleApproved);
      socket.off("room:check-approval", handleCheckApproval);
      socket.off("room:join-rejected", handleRejected);
      socket.off("room:check-rejection", handleCheckRejection);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, userId, onApproved, router]);

  // Chỉ nút Hủy mới chủ động rút yêu cầu. Gỡ giao diện cũng xảy ra khi
  // người dùng được duyệt, nên không gửi lệnh hủy trong phần dọn dẹp của effect.
  const handleCancel = () => {
    const socket = socketRef.current;
    if (socket && socket.connected && roomCode && userId) {
      socket.emit("room:cancel-join-request", { roomCode, userId });
    }
    router.push("/dashboard?book=rooms");
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden bg-[#EAE4D7] dark:bg-[#141210] px-6 py-12 text-[#5D5147] dark:text-[#a89b8d]">
      {/* Background Ambient Glows */}
      <div className="pointer-events-none absolute -top-40 -left-40 h-96 w-96 rounded-full bg-[#c3a47b]/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-[#c3a47b]/5 blur-3xl" />

      {/* Main Glassmorphic Card */}
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[#D4C9B6] bg-[#F2EDE2] dark:border-[#3a3128] dark:bg-[#201b18] p-8 shadow-2xl backdrop-blur-sm">
        {/* Animated Icon Header */}
        <div className="mx-auto mb-6 flex flex-col items-center">
          <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl border border-[#9C7440]/30 bg-[#9C7440]/15 dark:border-[#c3a47b]/30 dark:bg-[#c3a47b]/10 shadow-lg shadow-[#9C7440]/5 dark:shadow-[#c3a47b]/5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-3xl bg-[#9C7440]/10 dark:bg-[#c3a47b]/10 opacity-75" />
            {isRejected ? (
              <ShieldCheck className="h-10 w-10 text-rose-600 dark:text-rose-400" strokeWidth={1.75} />
            ) : (
              <Hourglass className="h-10 w-10 text-[#8B622D] dark:text-[#c3a47b] animate-[spin_10s_linear_infinite]" strokeWidth={1.75} />
            )}
          </div>

          <div className="mt-4 flex items-center gap-1.5 rounded-full border border-[#9C7440]/35 bg-[#9C7440]/15 px-3 py-1 text-xs font-medium text-[#8B622D] dark:border-[#c3a47b]/30 dark:bg-[#c3a47b]/10 dark:text-[#e8cca4]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#8B622D] dark:bg-[#c3a47b] animate-pulse" />
            <span>Phòng chờ xét duyệt</span>
          </div>
        </div>

        {/* Content Body */}
        <div className="space-y-3 text-center">
          <h1 className="text-xl font-serif font-bold tracking-tight text-[#2E2620] dark:text-[#f5ede3] sm:text-2xl">
            {displayTitle}
          </h1>

          <p className="font-mono text-xs text-[#8B622D] dark:text-[#c3a47b]/80">Mã phòng: {roomCode}</p>

          {isRejected ? (
            <div className="rounded-xl border border-rose-300 bg-rose-50/90 p-4 text-sm text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/20 dark:text-rose-300 animate-in fade-in">
              <p className="font-medium">{rejectionMessage}</p>
              <p className="mt-1 text-xs text-rose-700 dark:text-rose-400/80">
                Đang chuyển hướng về sảnh chính...
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm leading-relaxed text-[#5D5147] dark:text-[#a89b8d]">
                Đang chờ chủ phòng phê duyệt... Bạn sẽ tự động được đưa vào phòng ngay khi chủ phòng đồng ý.
              </p>

              {/* Waiting Timer indicator */}
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4C9B6] bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-[#141210] px-3 py-1.5 font-mono text-xs text-[#5D5147] dark:text-[#a89b8d]">
                <Clock className="h-3.5 w-3.5 text-[#6B5E53] dark:text-[#75695e]" />
                <span>Thời gian chờ: {formatWaitingTimer(waitingSeconds)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Action Button */}
        <div className="mt-8 pt-4 border-t border-[#D4C9B6] dark:border-[#3a3128]">
          <Button
            type="button"
            variant="outline"
            onClick={handleCancel}
            id="btn-cancel-waiting-room"
            className="w-full gap-2 border-[#CFC3AE] bg-[#E3DCCD] text-[#2E2620] hover:bg-[#DAD1BE] hover:text-[#1c1815] dark:border-[#3a3128] dark:bg-[#181513] dark:text-[#d8c8b4] dark:hover:bg-[#26201c] dark:hover:text-[#f5ede3]"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            <span>Hủy và quay lại Dashboard</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
