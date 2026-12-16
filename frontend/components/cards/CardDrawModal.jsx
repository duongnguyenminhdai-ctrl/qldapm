"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  X,
  SquareStack,
  RotateCcw,
  PackageCheck,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  FastForward,
} from "lucide-react";
import { cardsApi, getStoredUser, setStoredUser, getAuthToken } from "@/lib/api";
import { cn } from "@/lib/utils";
import { SpecularButton } from "@/components/ui/SpecularButton";
import { ReflectiveCard } from "./ReflectiveCard";
import { SCHOLAR_CARDS, getCardById } from "@/constants/cardsData";
import {
  RARITY_ACCENT,
  getReelDimensions,
  spinProgress,
  calcStopPosition,
  createSpinProfile,
} from "@/lib/cardRouletteMechanics";

/**
 * Hiệu ứng âm thanh tổng hợp bằng Web Audio API cho chọn thẻ, băng chuyền tick và mở bài
 */
function playSoundEffect(type = "flip", muted = false) {
  if (muted || typeof window === "undefined") return;
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    if (!window.__vsrCardAudioCtx) {
      window.__vsrCardAudioCtx = new AudioContext();
    }
    const ctx = window.__vsrCardAudioCtx;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    if (type === "tick") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(760, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(320, ctx.currentTime + 0.032);
      gain.gain.setValueAtTime(0.035, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.035);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.038);
    } else if (type === "click") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.08);
    } else if (type === "flip") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(260, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(520, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    } else if (type === "reveal") {
      const freqs = [392, 523.25, 659.25, 783.99];
      freqs.forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, ctx.currentTime + i * 0.08);
        gain.gain.setValueAtTime(0.05, ctx.currentTime + i * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.08 + 0.6);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.08);
        osc.stop(ctx.currentTime + i * 0.08 + 0.65);
      });
    }
  } catch (_) {}
}

export function CardDrawModal({ isOpen, onClose, onDrawSuccess }) {
  const [mounted, setMounted] = useState(false);
  const [step, setStep] = useState("SELECT"); // 'SELECT' | 'SPINNING' | 'SHOWCASE'
  const [selectedCardIdx, setSelectedCardIdx] = useState(3);
  const [drawnCardId, setDrawnCardId] = useState(null);
  const [cardDraws, setCardDraws] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [reelSlots, setReelSlots] = useState([]);

  const touchStartXRef = useRef(0);
  const viewportRef = useRef(null);
  const trackRef = useRef(null);
  const animFrameRef = useRef(0);
  const pendingSuccessRef = useRef(null);
  const soundMutedRef = useRef(false);

  useEffect(() => {
    soundMutedRef.current = soundMuted;
  }, [soundMuted]);

  useEffect(() => {
    setMounted(true);
    const checkMobile = () => {
      setIsMobile(typeof window !== "undefined" && window.innerWidth < 640);
    };
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => {
      window.removeEventListener("resize", checkMobile);
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  const fetchCardStats = useCallback(async () => {
    try {
      const res = await cardsApi.getMyCards();
      const payload = res?.data || res;
      if (payload && payload.cardDraws !== undefined) {
        setCardDraws(payload.cardDraws || 0);
      }
    } catch (_) {
      const user = getStoredUser();
      if (user) {
        setCardDraws(user.cardDraws || 0);
      }
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      setStep("SELECT");
      setDrawnCardId(null);
      setErrorMsg("");
      setReelSlots([]);
      fetchCardStats();
    } else if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }
  }, [isOpen, fetchCardStats]);

  const finishReveal = useCallback(
    (cardId, apiRes) => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = 0;
      }
      setDrawnCardId(cardId);
      playSoundEffect("reveal", soundMutedRef.current);
      setStep("SHOWCASE");
      setLoading(false);
      if (onDrawSuccess && apiRes) {
        onDrawSuccess(apiRes);
      }
    },
    [onDrawSuccess]
  );

  const startConveyorAnimation = useCallback(
    (newCardId, apiRes) => {
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const profile = createSpinProfile(Math.random, reducedMotion);
      const winnerCard = getCardById(newCardId);

      // Tạo dải thẻ 54 ô cho băng chuyền trượt ngang, đặt lá trúng ở targetSlot
      const slots = [];
      for (let i = 0; i < profile.totalSlots; i++) {
        if (i === profile.targetSlot) {
          slots.push({ slotIndex: i, card: winnerCard, isWinner: true });
        } else {
          const randomCard =
            SCHOLAR_CARDS[Math.floor(Math.random() * SCHOLAR_CARDS.length)] || winnerCard;
          slots.push({ slotIndex: i, card: randomCard, isWinner: false });
        }
      }
      setReelSlots(slots);
      pendingSuccessRef.current = { cardId: newCardId, apiRes };

      // Chờ 1 frame để DOM đo viewportWidth chính xác
      requestAnimationFrame(() => {
        if (!viewportRef.current || !trackRef.current) {
          finishReveal(newCardId, apiRes);
          return;
        }
        const { tileWidth, step: tileStep } = getReelDimensions(
          typeof window !== "undefined" && window.innerWidth < 640
        );
        const viewportWidth = viewportRef.current.clientWidth || 480;
        const startX = viewportWidth / 2 - tileWidth * 0.5 - 2 * tileStep;
        const endX = calcStopPosition(
          viewportWidth,
          profile.targetSlot,
          profile.stopFrac,
          tileWidth,
          tileStep
        );

        let startTs = 0;
        let lastCell = -1;

        const tickFrame = (ts) => {
          if (!startTs) startTs = ts;
          const elapsed = ts - startTs;
          const rawProgress = Math.min(1, elapsed / profile.durationMs);
          const eased = spinProgress(rawProgress, profile.friction);
          const currentX = startX + (endX - startX) * eased;

          if (trackRef.current) {
            trackRef.current.style.transform = `translate3d(${currentX.toFixed(2)}px, 0, 0)`;
          }

          const currentCell = Math.floor((viewportWidth / 2 - currentX) / tileStep);
          if (currentCell !== lastCell) {
            lastCell = currentCell;
            if (rawProgress < 0.98) {
              playSoundEffect("tick", soundMutedRef.current);
            }
          }

          if (rawProgress < 1) {
            animFrameRef.current = requestAnimationFrame(tickFrame);
          } else {
            finishReveal(newCardId, apiRes);
          }
        };

        animFrameRef.current = requestAnimationFrame(tickFrame);
      });
    },
    [finishReveal]
  );

  // Xử lý rút bài
  const handleStartDraw = async () => {
    if (cardDraws <= 0) {
      setErrorMsg(
        "Bạn đã hết lượt mở thẻ. Tích lũy đủ 180 phút học trong ngày để nhận thêm lượt!"
      );
      return;
    }

    const token = getAuthToken();
    if (!token) {
      setErrorMsg(
        "Phiên làm việc hết hạn hoặc chưa đăng nhập. Vui lòng đăng nhập lại."
      );
      return;
    }

    setErrorMsg("");
    setLoading(true);
    playSoundEffect("flip", soundMutedRef.current);
    setStep("SPINNING");

    try {
      const res = await cardsApi.draw();
      if (res?.success) {
        const payload = res.data || res;
        const newCardId = payload.cardId;
        const remainingDraws = payload.cardDraws ?? 0;
        const updatedInventory = payload.cardInventory || [];
        setCardDraws(remainingDraws);

        const stored = getStoredUser();
        if (stored) {
          stored.cardDraws = remainingDraws;
          stored.cardInventory = updatedInventory;
          setStoredUser(stored);
        }

        startConveyorAnimation(newCardId, res);
      } else {
        setErrorMsg(res?.message || "Mở thẻ thất bại.");
        setStep("SELECT");
        setLoading(false);
      }
    } catch (err) {
      setErrorMsg(err?.data?.message || err?.message || "Có lỗi xảy ra khi mở thẻ.");
      setStep("SELECT");
      setLoading(false);
    }
  };

  const handleSkipAnimation = () => {
    if (pendingSuccessRef.current) {
      const { cardId, apiRes } = pendingSuccessRef.current;
      finishReveal(cardId, apiRes);
    }
  };

  const handleDrawAgain = () => {
    if (cardDraws > 0) {
      setStep("SELECT");
      setDrawnCardId(null);
      setErrorMsg("");
      setReelSlots([]);
    } else {
      onClose();
    }
  };

  if (!mounted || !isOpen) return null;

  const { tileWidth, gap } = getReelDimensions(isMobile);

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-3 sm:p-6 overflow-hidden animate-in fade-in duration-200">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/85 backdrop-blur-md cursor-pointer transition-opacity"
        onClick={onClose}
      />

      {/* Modal Box */}
      <div
        className="relative z-10 w-[94vw] max-w-2xl mx-auto bg-gradient-to-b from-[#fbf8f2] via-[#f7f2e8] to-[#eee5d3] dark:from-[#241c16] dark:via-[#1a1410] dark:to-[#120d0a] border border-amber-600/35 dark:border-amber-500/35 rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-2xl shadow-amber-950/20 dark:shadow-black/80 max-h-[90dvh] flex flex-col justify-between overflow-y-auto select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Nút Bật/Tắt âm thanh + Nút Đóng */}
        <div className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 z-20 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundMuted((prev) => !prev)}
            className="flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-amber-600/30 dark:border-amber-500/25 bg-[#eee5d3]/90 dark:bg-[#201b18]/80 text-[#6e6358] dark:text-[#a89b8d] hover:text-[#2D241E] dark:hover:text-[#f5ede3] transition-all cursor-pointer"
            title={soundMuted ? "Bật âm thanh" : "Tắt âm thanh"}
            aria-label={soundMuted ? "Bật âm thanh" : "Tắt âm thanh"}
          >
            {soundMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-amber-600/30 dark:border-amber-500/25 bg-[#eee5d3]/90 dark:bg-[#201b18]/80 text-[#6e6358] dark:text-[#a89b8d] hover:text-[#2D241E] dark:hover:text-[#f5ede3] hover:bg-[#e4d8c0] dark:hover:bg-[#2e2621] active:scale-95 transition-all cursor-pointer"
            title="Đóng modal"
            aria-label="Đóng modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Header Modal */}
        <div className="text-center space-y-1 mb-2 sm:mb-4 shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-600/30 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-medium uppercase tracking-wider mb-0.5">
            <SquareStack className="h-3.5 w-3.5 stroke-current" />
            <span>Thẻ Bài Học Giả</span>
          </div>
          <h2 className="font-serif text-xl sm:text-2xl md:text-3xl font-semibold text-[#2D241E] dark:text-[#f5ede3] tracking-tight">
            {step === "SELECT" && "Khai Mở Hòm Tri Thức"}
            {step === "SPINNING" && "Đang Quay Băng Chuyền Thẻ..."}
            {step === "SHOWCASE" && "Chúc Mừng Học Giả!"}
          </h2>
          <p className="text-xs sm:text-sm text-[#6e6358] dark:text-[#a89b8d]">
            {step === "SELECT" &&
              "Chọn lá bài tâm linh của bạn hoặc bấm Mở Thẻ Ngay để quay băng chuyền"}
            {step === "SPINNING" &&
              "Kim vàng trung tâm sẽ dừng lại ở lá bài học giả dành cho bạn"}
            {step === "SHOWCASE" && (
              <span className="text-amber-800 dark:text-amber-200 font-medium">
                {getCardById(drawnCardId)?.name} — {getCardById(drawnCardId)?.tarotName}
              </span>
            )}
          </p>
        </div>

        {errorMsg && (
          <div className="w-full mb-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-xs text-center animate-in fade-in">
            {errorMsg}
          </div>
        )}

        {/* BƯỚC 1: CIRCULAR GALLERY CHỌN THẺ */}
        {step === "SELECT" && (
          <div className="w-full flex flex-col items-center my-auto py-1 sm:py-2">
            <div
              onTouchStart={(e) => {
                if (e.touches && e.touches[0]) {
                  touchStartXRef.current = e.touches[0].clientX;
                }
              }}
              onTouchEnd={(e) => {
                if (e.changedTouches && e.changedTouches[0]) {
                  const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
                  if (deltaX < -35) {
                    playSoundEffect("click", soundMutedRef.current);
                    setSelectedCardIdx((prev) => Math.min(6, prev + 1));
                  } else if (deltaX > 35) {
                    playSoundEffect("click", soundMutedRef.current);
                    setSelectedCardIdx((prev) => Math.max(0, prev - 1));
                  }
                }
              }}
              className="relative w-full h-56 sm:h-72 flex items-center justify-center overflow-visible perspective-[1000px] touch-pan-y"
            >
              <div className="relative w-full h-full flex items-center justify-center">
                {[0, 1, 2, 3, 4, 5, 6].map((idx) => {
                  const offset = idx - selectedCardIdx;
                  const stepSpacing = isMobile ? 38 : 70;
                  const rotateY = offset * (isMobile ? 18 : 22);
                  const translateX = offset * stepSpacing;
                  const translateZ = -Math.abs(offset) * (isMobile ? 35 : 45);
                  const scale = isMobile
                    ? (1 - Math.abs(offset) * 0.1) * 0.85
                    : 1 - Math.abs(offset) * 0.08;
                  const opacity = 1 - Math.abs(offset) * 0.18;
                  const isSelected = idx === selectedCardIdx;

                  return (
                    <div
                      key={idx}
                      onClick={() => {
                        playSoundEffect("click", soundMutedRef.current);
                        setSelectedCardIdx(idx);
                      }}
                      className={cn(
                        "absolute w-28 sm:w-36 h-42 sm:h-54 rounded-2xl cursor-pointer transition-all duration-300 ease-out select-none",
                        isSelected
                          ? "ring-3 ring-amber-400 shadow-2xl shadow-amber-500/50 z-20 scale-105"
                          : "hover:scale-98 opacity-80 hover:opacity-100 z-10"
                      )}
                      style={{
                        transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                        opacity: Math.max(0.2, opacity),
                        transformStyle: "preserve-3d",
                      }}
                    >
                      <div className="w-full h-full rounded-2xl overflow-hidden border border-amber-500/40 bg-[#16120f] shadow-lg">
                        <img
                          src="/image/card/8.webp"
                          alt="Lưng thẻ bài học giả"
                          decoding="async"
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      </div>

                      {isSelected && (
                        <div className="absolute -inset-1 rounded-2xl border-2 border-amber-300 pointer-events-none animate-pulse" />
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  playSoundEffect("click", soundMutedRef.current);
                  setSelectedCardIdx((prev) => Math.max(0, prev - 1));
                }}
                disabled={selectedCardIdx === 0}
                className="absolute left-1 sm:left-2 top-1/2 -translate-y-1/2 z-30 flex h-10 w-10 items-center justify-center rounded-full bg-[#eee5d3]/95 dark:bg-[#1e1713]/90 border border-amber-600/35 dark:border-amber-500/30 text-amber-900 dark:text-amber-200 hover:bg-[#e4d7bf] dark:hover:bg-[#2b211a] disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer shadow-md"
                aria-label="Thẻ trước"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  playSoundEffect("click", soundMutedRef.current);
                  setSelectedCardIdx((prev) => Math.min(6, prev + 1));
                }}
                disabled={selectedCardIdx === 6}
                className="absolute right-1 sm:right-2 top-1/2 -translate-y-1/2 z-30 flex h-10 w-10 items-center justify-center rounded-full bg-[#eee5d3]/95 dark:bg-[#1e1713]/90 border border-amber-600/35 dark:border-amber-500/30 text-amber-900 dark:text-amber-200 hover:bg-[#e4d7bf] dark:hover:bg-[#2b211a] disabled:opacity-30 disabled:pointer-events-none transition cursor-pointer shadow-md"
                aria-label="Thẻ kế tiếp"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 sm:mt-5 flex flex-col items-center gap-3 w-full max-w-sm">
              <div className="flex items-center gap-2 text-xs text-[#6e6358] dark:text-[#a89b8d]">
                <span>Lượt mở hiện có:</span>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-600/30 dark:border-amber-500/40 text-amber-800 dark:text-amber-300 font-bold font-mono text-sm">
                  {cardDraws}
                </span>
              </div>

              <SpecularButton
                type="button"
                onClick={handleStartDraw}
                disabled={cardDraws <= 0 || loading}
                loading={loading}
                className="w-full py-3.5 sm:py-4 text-sm sm:text-base font-semibold"
              >
                {cardDraws > 0 ? "Quay Hòm Mở Thẻ" : "Hết Lượt Mở Thẻ"}
              </SpecularButton>
            </div>
          </div>
        )}

        {/* BƯỚC 2: BĂNG CHUYỀN ROULETTE TRƯỢT NGANG */}
        {step === "SPINNING" && (
          <div className="w-full py-4 sm:py-6 flex flex-col items-center gap-4">
            <div
              ref={viewportRef}
              className="relative w-full h-56 sm:h-68 rounded-2xl border-2 border-amber-500/40 bg-[#14100d] overflow-hidden shadow-inner flex items-center"
            >
              {/* Kim vàng trung tâm */}
              <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[3px] bg-gradient-to-b from-amber-300 via-yellow-400 to-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.95)] z-30" />
              <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[7px] border-r-[7px] border-t-[9px] border-l-transparent border-r-transparent border-t-amber-300 z-30" />
              <div className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[7px] border-r-[7px] border-b-[9px] border-l-transparent border-r-transparent border-b-amber-300 z-30" />

              {/* Phủ mờ 2 mép băng chuyền */}
              <div className="pointer-events-none absolute inset-y-0 left-0 w-16 sm:w-24 bg-gradient-to-r from-[#14100d] to-transparent z-20" />
              <div className="pointer-events-none absolute inset-y-0 right-0 w-16 sm:w-24 bg-gradient-to-l from-[#14100d] to-transparent z-20" />

              {reelSlots.length === 0 ? (
                <div className="w-full text-center text-xs font-serif text-amber-200 animate-pulse">
                  Đang rút lá bài từ máy chủ...
                </div>
              ) : (
                <div
                  ref={trackRef}
                  className="flex items-center will-change-transform"
                  style={{ gap: `${gap}px` }}
                >
                  {reelSlots.map((slot) => {
                    const accent = RARITY_ACCENT[slot.card.rarity] || RARITY_ACCENT["Cơ bản"];
                    return (
                      <div
                        key={slot.slotIndex}
                        className={cn(
                          "shrink-0 rounded-xl overflow-hidden border-2 bg-[#1c1612] flex flex-col justify-between shadow-lg",
                          accent.borderClass
                        )}
                        style={{
                          width: `${tileWidth}px`,
                          height: isMobile ? "178px" : "228px",
                          boxShadow: `0 6px 22px ${accent.glowColor}`,
                        }}
                      >
                        <div className="relative flex-1 overflow-hidden">
                          <img
                            src={slot.card.image}
                            alt={slot.card.name}
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="px-2 py-1.5 bg-[#120e0b] border-t border-amber-500/20 text-center">
                          <div className="text-[9px] font-mono uppercase tracking-wider text-amber-300/90 truncate">
                            {slot.card.rarity}
                          </div>
                          <div className="text-[10px] font-serif font-semibold text-[#f5ede3] truncate">
                            {slot.card.name}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {reelSlots.length > 0 && (
              <button
                type="button"
                onClick={handleSkipAnimation}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
              >
                <FastForward className="h-3.5 w-3.5" />
                <span>Bỏ qua hiệu ứng</span>
              </button>
            )}
          </div>
        )}

        {/* BƯỚC 3: REFLECTIVE CARD SHOWCASE */}
        {step === "SHOWCASE" &&
          drawnCardId &&
          (() => {
            const currentCard = getCardById(drawnCardId);
            return (
              <div className="w-full flex flex-col items-center justify-between flex-1 min-h-0 py-1">
                <div className="w-48 sm:w-64 aspect-[2/3] max-h-[32dvh] sm:max-h-[360px] mx-auto shrink-0">
                  <ReflectiveCard
                    cardId={drawnCardId}
                    name={currentCard.name}
                    rarity={currentCard.rarity}
                    isOwned={true}
                    className="w-full h-full shadow-2xl"
                  />
                </div>

                <div className="mt-2 text-center shrink-0">
                  <div className="flex items-center justify-center gap-2 mb-1">
                    <span className="text-[11px] text-amber-700 dark:text-amber-400 font-mono uppercase tracking-widest font-semibold">
                      Lá #{drawnCardId} • {currentCard.tarotNumber} - {currentCard.tarotName}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-600/30 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                      {currentCard.rarity}
                    </span>
                  </div>
                  <h3 className="font-serif text-lg sm:text-xl font-bold text-[#2D241E] dark:text-[#f5ede3] leading-tight">
                    {currentCard.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#6e6358] dark:text-[#a89b8d] italic max-w-sm mx-auto line-clamp-2">
                    {currentCard.quote}
                  </p>
                </div>

                <div className="mt-4 pt-2 pb-2 flex items-center justify-center gap-3 relative z-20 shrink-0 w-full max-w-sm mx-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 py-3 px-4 rounded-xl border border-amber-600/35 dark:border-amber-500/30 bg-[#eee5d3] dark:bg-[#201b18] text-xs font-semibold text-[#2D241E] dark:text-[#f5ede3] hover:bg-[#e4d7bf] dark:hover:bg-[#2b231d] hover:border-amber-600 dark:hover:border-amber-400 transition cursor-pointer flex items-center justify-center gap-2 shadow-sm"
                  >
                    <PackageCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Cất vào bộ sưu tập</span>
                  </button>

                  {cardDraws > 0 ? (
                    <SpecularButton
                      type="button"
                      onClick={handleDrawAgain}
                      radius={12}
                      className="flex-1 py-3 text-xs"
                    >
                      <span className="flex items-center gap-1.5 justify-center">
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Rút tiếp ({cardDraws})</span>
                      </span>
                    </SpecularButton>
                  ) : (
                    <button
                      type="button"
                      onClick={onClose}
                      className="flex-1 py-3 px-4 rounded-xl border border-amber-300/80 dark:border-stone-700 bg-[#ece5da] dark:bg-stone-900/60 text-xs font-medium text-[#6e6358] dark:text-stone-400 hover:text-[#2D241E] dark:hover:text-stone-300 transition cursor-pointer"
                    >
                      Hoàn tất
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
      </div>
    </div>,
    document.body
  );
}

export default CardDrawModal;
