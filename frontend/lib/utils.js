import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Ghép className Tailwind an toàn (shadcn/ui).
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/**
 * Định dạng thời gian rút gọn kiểu Messenger (Vừa xong, 5 phút, 2 giờ, 3 ngày, 1 tuần).
 */
export function formatMessengerTime(dateStr) {
  if (!dateStr) return "";
  const date = new Date(dateStr);
  const ts = date.getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return "Vừa xong";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)} ngày`;
  if (diffSec < 2592000) return `${Math.floor(diffSec / 604800)} tuần`;
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

/**
 * Trích xuất nội dung xem trước & thời gian của cuộc trò chuyện theo phong cách Messenger.
 */
export function getConversationPreview(conv, currentUserId, cleanNameFn) {
  const lastMsg = conv?.lastMessage;
  if (!lastMsg) {
    return { text: "Bắt đầu trò chuyện", isRecalled: false, timeText: "", isFromMe: false };
  }

  const senderId = String(lastMsg.sender?._id || lastMsg.sender?.id || lastMsg.sender || "");
  const isFromMe = Boolean(currentUserId && senderId && senderId === String(currentUserId));
  const timeText = formatMessengerTime(lastMsg.createdAt || conv.updatedAt);

  const isRecalled = Boolean(
    lastMsg.isRecalled ||
    lastMsg.isRevoked ||
    lastMsg.text === "Tin nhắn đã bị thu hồi"
  );
  if (isRecalled) {
    return {
      text: isFromMe ? "Bạn đã thu hồi một tin nhắn" : "Tin nhắn đã bị thu hồi",
      isRecalled: true,
      timeText,
      isFromMe,
    };
  }

  let rawText = (lastMsg.text || lastMsg.content || "").trim();
  if (rawText === "🎤 [Tin nhắn thoại]") {
    rawText = "🎤 Tin nhắn thoại";
  } else if (!rawText) {
    if (lastMsg.audioUrl || lastMsg.type === "audio") {
      rawText = "🎤 Tin nhắn thoại";
    } else if (lastMsg.image || lastMsg.type === "image") {
      rawText = "📷 Đã gửi một ảnh";
    } else if (lastMsg.fileUrl) {
      const fName = cleanNameFn ? cleanNameFn(lastMsg.fileName || "Tệp đính kèm") : (lastMsg.fileName || "Tệp đính kèm");
      rawText = `📎 ${fName}`;
    }
  }

  if (!rawText) {
    return { text: "Bắt đầu trò chuyện", isRecalled: false, timeText: "", isFromMe: false };
  }

  const shouldPrefixSelf =
    isFromMe &&
    !rawText.startsWith("Bạn:") &&
    !rawText.startsWith("Đã tạo nhóm");

  return {
    text: shouldPrefixSelf ? `Bạn: ${rawText}` : rawText,
    isRecalled: false,
    timeText,
    isFromMe,
  };
}
