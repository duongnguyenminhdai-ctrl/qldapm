"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  Sparkles,
  Send,
  RotateCcw,
  Crown,
  ChevronLeft,
  Bot,
  Lightbulb,
  Code2,
  FileText,
  Languages,
  Loader2,
  AlertCircle,
  Copy,
  Check,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { aiApi } from "@/lib/api";
import { MarkdownContent } from "@/components/room/MarkdownContent";

// Các gợi ý câu hỏi nhanh ban đầu (Quick Prompts)
const QUICK_PROMPTS = [
  {
    icon: Lightbulb,
    title: "Giải thích khái niệm",
    prompt: "Giải thích ngắn gọn và dễ hiểu cho mình về nguyên lý hoạt động của thuật toán tìm kiếm nhị phân (Binary Search).",
  },
  {
    icon: Code2,
    title: "Tìm & sửa lỗi Code",
    prompt: "Hãy giúp mình phân tích và tối ưu đoạn mã sau, chỉ ra lỗi và viết lại bản hoàn chỉnh giúp mình nhé.",
  },
  {
    icon: FileText,
    title: "Tóm tắt bài học",
    prompt: "Hãy tóm tắt cho mình các luận điểm cốt lõi và công thức quan trọng của bài học này thành các bullet points súc tích.",
  },
  {
    icon: Languages,
    title: "Dịch thuật học thuật",
    prompt: "Dịch đoạn văn này sang tiếng Việt chuyên ngành chuẩn xác và giải thích các thuật ngữ khó giúp mình.",
  },
];

export function VAIChatSection({
  user,
  onOpenPricing,
  onBack,
  backButtonClassName = "",
  onClose,
  headerActions,
  className = "",
}) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  const userId = user?._id || user?.id || "anonymous";
  const storageKey = `vsr_v_ai_chat_${userId}`;

  const isVip = Boolean(
    user?.role === "ADMIN" ||
    ((user?.isVip || user?.isPro) &&
      (!user?.proExpiresAt || new Date() <= new Date(user.proExpiresAt)))
  );

  // Tải lịch sử hội thoại từ localStorage
  useEffect(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem(storageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setMessages(parsed);
          }
        }
      }
    } catch (e) {
      console.warn("[V_AI] Không thể đọc lịch sử chat từ localStorage:", e);
    }
  }, [storageKey]);

  // Cuộn xuống tin nhắn mới nhất
  const scrollToBottom = useCallback((smooth = true) => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: smooth ? "smooth" : "auto",
      });
    }
  }, []);

  useEffect(() => {
    scrollToBottom(true);
  }, [messages, loading, scrollToBottom]);

  // Lưu tin nhắn vào localStorage mỗi khi thay đổi
  const saveMessages = useCallback(
    (newMsgs) => {
      setMessages(newMsgs);
      try {
        if (typeof window !== "undefined") {
          localStorage.setItem(storageKey, JSON.stringify(newMsgs));
        }
      } catch (e) {
        console.warn("[V_AI] Không thể lưu lịch sử chat vào localStorage:", e);
      }
    },
    [storageKey]
  );

  // Bắt đầu cuộc trò chuyện mới (Làm mới lịch sử)
  const handleResetChat = () => {
    if (loading) return;
    saveMessages([]);
    setError(null);
    setInput("");
    if (inputRef.current) inputRef.current.focus();
  };

  const handleTriggerOpenPricing = () => {
    if (onOpenPricing) {
      onOpenPricing();
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("vsr:open-pricing-modal"));
    }
  };

  // Gửi tin nhắn cho V AI
  const handleSendMessage = async (customPrompt) => {
    const textToSend = (typeof customPrompt === "string" ? customPrompt : input).trim();
    if (!textToSend || loading) return;

    if (!isVip) {
      handleTriggerOpenPricing();
      return;
    }

    setError(null);
    setInput("");

    const userMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: textToSend,
      timestamp: new Date().toISOString(),
    };

    const nextMessages = [...messages, userMessage];
    saveMessages(nextMessages);
    setLoading(true);

    // Chuẩn bị 8 tin nhắn gần nhất làm context history
    const historyPayload = nextMessages.slice(-8).map((m) => ({
      role: m.role === "user" ? "user" : "model",
      content: m.content,
    }));

    try {
      const res = await aiApi.askTutor({
        message: textToSend,
        history: historyPayload,
        contextType: "GENERAL_QA",
        roomSubject: "Tự học cá nhân & Giải đáp thắc mắc 24/7 ngoài phòng học",
      });

      const replyText = res?.data?.reply || res?.reply;
      if (!replyText) {
        throw new Error("Không nhận được phản hồi từ V AI. Vui lòng thử lại.");
      }

      const aiMessage = {
        id: `ai_${Date.now()}`,
        role: "assistant",
        content: replyText,
        model: res?.data?.modelUsed,
        timestamp: new Date().toISOString(),
      };

      saveMessages([...nextMessages, aiMessage]);
    } catch (err) {
      console.error("[V_AI] Lỗi nhận phản hồi AI:", err);
      const errMsg =
        err?.message || "Đã xảy ra lỗi khi trao đổi với V AI. Vui lòng thử lại sau.";
      setError(errMsg);
    } finally {
      setLoading(false);
      setTimeout(() => scrollToBottom(true), 60);
    }
  };

  return (
    <div
      className={cn(
        "flex flex-col h-full w-full bg-[#F2EDE2] text-[#2E2620] dark:bg-[#16120f] dark:text-[#f5ede3] select-text relative overflow-hidden transition-colors duration-200",
        className
      )}
    >
      {/* ── HEADER V AI — Đồng bộ Sáng (Warm Linen) & Tối (Hoàng Kim) ─────────── */}
      <div className="flex items-center justify-between px-3.5 sm:px-4 py-2.5 bg-[#E9E2D4]/95 dark:bg-[#1e1814]/90 border-b border-[#CFC3AE]/55 dark:border-amber-900/30 backdrop-blur-md shrink-0 z-10">
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Nút quay lại (chỉ hiển thị trên mobile khi có backButtonClassName) */}
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className={cn(
                "p-1 -ml-1 text-stone-500 hover:text-amber-900 dark:text-stone-400 dark:hover:text-amber-200 transition-colors cursor-pointer",
                backButtonClassName
              )}
              title="Quay lại danh sách"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}

          {/* Avatar V AI Hologram */}
          <div className="relative shrink-0">
            <div className="relative flex items-center justify-center w-9 h-9 rounded-full p-[2px] bg-gradient-to-tr from-amber-500 via-rose-500 to-cyan-500 shadow-[0_0_12px_rgba(217,119,6,0.3)] dark:shadow-[0_0_14px_rgba(245,158,11,0.4)]">
              <div className="w-full h-full rounded-full bg-[#F2EDE2] dark:bg-[#181310] flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-[#9C7440] dark:text-amber-300" />
              </div>
            </div>
            {/* Chấm trực tuyến AI luôn sáng */}
            <span
              className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400 border-2 border-[#E9E2D4] dark:border-[#181310] shadow-[0_0_5px_rgba(16,185,129,0.55)]"
              title="V AI luôn sẵn sàng 24/7"
            />
          </div>

          {/* Tên & Trạng thái */}
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="font-serif font-bold text-sm sm:text-base text-[#2D241E] dark:text-amber-200 tracking-wide truncate">
                V AI
              </h3>
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold uppercase tracking-wider bg-amber-600/15 text-amber-800 border border-amber-600/30 dark:bg-gradient-to-r dark:from-amber-500/20 dark:to-yellow-500/20 dark:text-amber-300 dark:border-amber-400/40 shrink-0">
                AI Agent
              </span>
            </div>
            <span className="text-[11px] text-emerald-700 dark:text-emerald-400/90 font-sans truncate">
              Trợ lý học tập thông minh 24/7
            </span>
          </div>
        </div>

        {/* Cụm Action Buttons góc phải */}
        <div className="flex items-center gap-1.5 shrink-0">
          {messages.length > 0 && isVip && (
            <button
              type="button"
              onClick={handleResetChat}
              disabled={loading}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs text-stone-700 hover:text-amber-900 hover:bg-amber-500/15 border border-amber-600/25 dark:text-stone-300 dark:hover:text-amber-200 dark:hover:bg-amber-500/10 dark:border-amber-500/20 transition-all cursor-pointer disabled:opacity-50"
              title="Bắt đầu cuộc trò chuyện mới với V AI"
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400" />
              <span className="hidden sm:inline">Hội thoại mới</span>
            </button>
          )}
          {headerActions}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-200/80 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800/80 transition-colors cursor-pointer"
              title="Đóng cửa sổ"
              aria-label="Đóng cửa sổ"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* ── NỘI DUNG CUỘC TRÒ CHUYỆN ─────────────────────────────────────────── */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 sm:px-5 sm:py-4 flex flex-col gap-3 overscroll-contain"
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        {/* Trường hợp: Người dùng CHƯA là VIP */}
        {!isVip ? (
          <div className="flex flex-col items-center text-center p-5 rounded-2xl bg-gradient-to-b from-[#E5DEC9]/80 via-[#ECE6DA] to-[#F2EDE2] dark:from-amber-500/10 dark:via-[#1f1915] dark:to-[#16120f] border border-[#CFC3AE]/70 dark:border-amber-500/30 shadow-md m-auto max-w-md w-full">
            <div className="relative flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-500/25 via-amber-500/15 to-amber-600/10 dark:from-amber-500/30 dark:via-amber-600/25 dark:to-amber-950/70 border border-amber-500/50 dark:border-amber-400/60 shadow-[0_0_24px_rgba(217,119,6,0.25)] mb-3.5">
              <Crown className="w-7 h-7 text-amber-700 dark:text-amber-300" />
            </div>
            <h4 className="font-serif text-lg sm:text-xl font-bold text-[#2D241E] dark:text-amber-200 mb-2">
              Mở Khóa Người Bạn Trợ Lý V AI
            </h4>
            <p className="text-xs sm:text-sm text-[#615247] dark:text-stone-300 leading-relaxed mb-4">
              <strong>V AI</strong> là đặc quyền AI thông minh dành riêng cho <strong>Học Giả VIP</strong>. Đồng hành giải đáp bài tập, gỡ lỗi code, tóm tắt bài giảng và dịch thuật 24/7 bất cứ lúc nào ngoài phòng học!
            </p>
            <button
              type="button"
              onClick={handleTriggerOpenPricing}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#966f38]/50 dark:border-amber-400/80 bg-gradient-to-r from-[#b3894e] to-[#966f38] dark:from-amber-500 dark:via-amber-400 dark:to-amber-600 text-[#FAF8F5] dark:text-stone-950 font-serif font-bold text-xs sm:text-sm tracking-wide shadow-md hover:brightness-110 active:scale-95 transition-all cursor-pointer"
            >
              <Crown className="w-4 h-4" />
              <span>Nâng Cấp VIP Để Trò Chuyện</span>
              <Sparkles className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : messages.length === 0 ? (
          /* Trường hợp: Đã là VIP nhưng chưa có tin nhắn nào -> Welcome Screen gọn, không bị cắt đầu */
          <div className="flex flex-col items-center max-w-lg w-full m-auto text-center py-2">
            {/* Hologram vừa vặn */}
            <div className="relative mb-2.5 shrink-0">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full p-[2.5px] bg-gradient-to-tr from-[#9C7440] via-rose-500/80 to-cyan-600/80 dark:from-amber-500 dark:via-rose-500 dark:to-cyan-500 shadow-[0_6px_20px_rgba(156,116,64,0.2)] dark:shadow-[0_0_26px_rgba(245,158,11,0.32)] flex items-center justify-center">
                <div className="w-full h-full rounded-full bg-[#F2EDE2] dark:bg-[#1a1410] flex items-center justify-center">
                  <Sparkles className="w-6 h-6 sm:w-7 sm:h-7 text-[#9C7440] dark:text-amber-300" />
                </div>
              </div>
            </div>

            <h3 className="font-serif text-lg sm:text-xl font-bold text-[#2E2620] dark:text-amber-200 mb-1.5">
              Xin chào, {user?.name || "Học Giả"}! Mình là V AI
            </h3>
            <p className="text-xs text-[#5D5147] dark:text-stone-300 max-w-md mx-auto leading-relaxed mb-4">
              Người bạn đồng hành AI thông minh của riêng bạn tại{" "}
              <strong className="text-[#2E2620] dark:text-[#f5ede3]">Virtual Study Room</strong>. Hãy gửi câu hỏi, đoạn mã hoặc bài tập bạn cần trợ giúp nhé!
            </p>

            {/* 4 Quick Prompts */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full text-left">
              {QUICK_PROMPTS.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendMessage(item.prompt)}
                    className="p-2.5 sm:p-3 rounded-xl bg-[#E9E2D4]/90 hover:bg-[#DFD7C6] dark:bg-[#1f1915]/85 dark:hover:bg-[#28211b] border border-[#CFC3AE]/70 hover:border-[#9C7440]/60 dark:border-amber-500/20 dark:hover:border-amber-400/50 transition-all text-left group cursor-pointer shadow-xs"
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <div className="flex items-center justify-center w-6 h-6 rounded-lg bg-[#9C7440]/14 text-[#856132] dark:bg-amber-500/15 dark:text-amber-400 group-hover:scale-105 transition-transform shrink-0">
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <span className="text-xs font-serif font-bold text-[#2E2620] group-hover:text-[#856132] dark:text-amber-200 dark:group-hover:text-amber-100">
                        {item.title}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5D5147] dark:text-stone-400 line-clamp-2 leading-snug">
                      {item.prompt}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* Trường hợp: Hiển thị các tin nhắn đã trao đổi */
          <>
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <div
                  key={msg.id}
                  className={cn(
                    "flex gap-2.5 max-w-[88%] sm:max-w-[82%]",
                    isUser ? "ml-auto flex-row-reverse" : "mr-auto"
                  )}
                >
                  {/* Avatar cạnh tin nhắn */}
                  {!isUser && (
                    <div className="w-7 h-7 rounded-full p-[1.5px] bg-gradient-to-tr from-amber-500 via-rose-500 to-cyan-500 shrink-0 self-start mt-1">
                      <div className="w-full h-full rounded-full bg-[#F2EDE2] dark:bg-[#181310] flex items-center justify-center">
                        <Sparkles className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300" />
                      </div>
                    </div>
                  )}

                  {/* Bubble Tin nhắn */}
                  <div
                    className={cn(
                      "rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed shadow-sm transition-all",
                      isUser
                        ? "bg-gradient-to-r from-[#9C7440] to-[#856132] text-[#F7F4EC] dark:from-amber-500 dark:to-amber-600 dark:text-stone-950 font-medium rounded-br-xs shadow-amber-900/10 dark:shadow-amber-500/20"
                        : "bg-[#EAE3D5] text-[#2E2620] border border-[#CFC3AE]/85 dark:bg-[#211a15] dark:text-[#f5ede3] dark:border-amber-500/20 rounded-bl-xs"
                    )}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                    ) : (
                      <div className="dark:prose-invert text-xs sm:text-sm">
                        <MarkdownContent content={msg.content} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Trạng thái V AI đang suy nghĩ */}
            {loading && (
              <div className="flex items-center gap-2.5 mr-auto max-w-[80%] animate-in fade-in">
                <div className="w-7 h-7 rounded-full p-[1.5px] bg-gradient-to-tr from-amber-500 via-rose-500 to-cyan-500 shrink-0">
                  <div className="w-full h-full rounded-full bg-[#FAF8F5] dark:bg-[#181310] flex items-center justify-center">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 animate-spin" />
                  </div>
                </div>
                <div className="px-3.5 py-2 rounded-2xl bg-[#F2ECE1] border border-[#d2c3af]/60 text-amber-900 dark:bg-[#211a15] dark:border-amber-500/20 text-xs dark:text-amber-300 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700 dark:text-amber-400" />
                  <span className="font-serif">V AI đang suy nghĩ câu trả lời...</span>
                </div>
              </div>
            )}

            {/* Thông báo lỗi nếu có */}
            {error && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 text-xs flex items-center gap-2 mx-auto max-w-md">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span className="flex-1">{error}</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── THANH NHẬP LIỆU GỬI CÂU HỎI ────────────────────────────────────────── */}
      {isVip && (
        <div className="p-2.5 sm:p-3 bg-[#E9E2D4]/95 dark:bg-[#1a1410]/95 border-t border-[#CFC3AE]/55 dark:border-amber-900/30 backdrop-blur-md shrink-0">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="flex items-center gap-2 relative"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              placeholder="Nhắn tin với V AI (Hỏi bài, giải thích code, tóm tắt...)..."
              className="flex-1 bg-[#F2EDE2] dark:bg-[#231b16] border border-[#CFC3AE]/80 dark:border-amber-500/30 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-[#2E2620] dark:text-[#f5ede3] placeholder:text-[#7A6E63] dark:placeholder:text-stone-400/80 focus:outline-none focus:border-[#9C7440] dark:focus:border-amber-400/70 focus:ring-1 focus:ring-[#9C7440]/35 dark:focus:ring-amber-400/40 transition-all disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-[#856132]/50 dark:border-amber-400/70 bg-gradient-to-r from-[#9C7440] to-[#856132] dark:from-amber-500 dark:via-amber-400 dark:to-amber-600 text-[#F7F4EC] dark:text-stone-950 font-bold hover:brightness-110 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm dark:shadow-md dark:shadow-amber-500/20 cursor-pointer shrink-0"
              title="Gửi câu hỏi cho V AI"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default VAIChatSection;
