"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  X,
  SquareStack,
  RotateCcw,
  PackageCheck,
  Volume2,
  VolumeX,
  FastForward,
  Clock,
  Layers,
  Zap,
  AlertCircle,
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
 * Hiệu ứng âm thanh tổng hợp bằng Web Audio API cho băng chuyền tick và mở bài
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

function buildIdleReelSlots() {
  const slots = [];
  for (let i = 0; i < 18; i++) {
    const card = SCHOLAR_CARDS[i % SCHOLAR_CARDS.length];
    slots.push({ slotIndex: i, card, isWinner: false });
  }
  return slots;
}

export function CardDrawModal({ isOpen, onClose, onDrawSuccess }) {
  const [mounted, setMounted] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);
  const [showShowcase, setShowShowcase] = useState(false);
  const [drawnCardId, setDrawnCardId] = useState(null);
  const [cardDraws, setCardDraws] = useState(0);
  const [cardInventory, setCardInventory] = useState([]);
  const [dailyStudyMinutes, setDailyStudyMinutes] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [reelSlots, setReelSlots] = useState(() => buildIdleReelSlots());

  const viewportRef = useRef(null);
  const trackRef = useRef(null);
  const animFrameRef = useRef(0);
  const pendingSuccessRef = useRef(null);
  const soundMutedRef = useRef(false);
  const isBusyRef = useRef(false);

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

  const inventoryMap = useMemo(() => {
    return (Array.isArray(cardInventory) ? cardInventory : []).reduce((acc, item) => {
      if (item && item.cardId) {
        acc[Number(item.cardId)] = Number(item.count) || 0;
      }
      return acc;
    }, {});
  }, [cardInventory]);

  const distinctCount = useMemo(() => {
    return SCHOLAR_CARDS.filter((c) => (inventoryMap[c.id] || 0) > 0).length;
  }, [inventoryMap]);

  const fetchCardStats = useCallback(async () => {
    try {
      const res = await cardsApi.getMyCards();
      const payload = res?.data || res;
      if (payload) {
        if (payload.cardDraws !== undefined) setCardDraws(payload.cardDraws || 0);
        if (Array.isArray(payload.cardInventory)) setCardInventory(payload.cardInventory);
        if (payload.dailyStudyMinutes !== undefined) {
          setDailyStudyMinutes(payload.dailyStudyMinutes || 0);
        }
      }
    } catch (_) {
      const user = getStoredUser();
      if (user) {
        setCardDraws(user.cardDraws || 0);
        if (Array.isArray(user.cardInventory)) setCardInventory(user.cardInventory);
        if (user.dailyStudyMinutes !== undefined) {
          setDailyStudyMinutes(user.dailyStudyMinutes || 0);
        }
      }
    }
  }, []);

  const resetIdleTrackPosition = useCallback(() => {
    requestAnimationFrame(() => {
      if (!viewportRef.current || !trackRef.current) return;
      const { tileWidth, step: tileStep } = getReelDimensions(
        typeof window !== "undefined" && window.innerWidth < 640
      );
      const viewportWidth = viewportRef.current.clientWidth || 640;
      const idleX = viewportWidth / 2 - tileWidth * 0.5 - 3 * tileStep;
      trackRef.current.style.transform = `translate3d(${idleX.toFixed(2)}px, 0, 0)`;
    });
  }, []);

  useEffect(() => {
    if (isOpen) {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      isBusyRef.current = false;
      setIsSpinning(false);
      setShowShowcase(false);
      setDrawnCardId(null);
      setErrorMsg("");
      setReelSlots(buildIdleReelSlots());
      fetchCardStats();
      resetIdleTrackPosition();
    } else if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
    }
  }, [isOpen, fetchCardStats, resetIdleTrackPosition]);

  const finishReveal = useCallback(
    (cardId, apiRes) => {
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = 0;
      }
      isBusyRef.current = false;
      setIsSpinning(false);
      setDrawnCardId(cardId);
      playSoundEffect("reveal", soundMutedRef.current);
      setShowShowcase(true);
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

      // Tạo dải 54 ô cho băng chuyền trượt ngang, đặt lá trúng ở targetSlot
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

      requestAnimationFrame(() => {
        if (!viewportRef.current || !trackRef.current) {
          finishReveal(newCardId, apiRes);
          return;
        }
        const { tileWidth, step: tileStep } = getReelDimensions(
          typeof window !== "undefined" && window.innerWidth < 640
        );
        const viewportWidth = viewportRef.current.clientWidth || 640;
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

  // Xử lý quay băng chuyền rút thẻ bài
  const handleStartDraw = async () => {
    if (isBusyRef.current || isSpinning) return;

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

    isBusyRef.current = true;
    setErrorMsg("");
    setShowShowcase(false);
    setDrawnCardId(null);
    setIsSpinning(true);
    playSoundEffect("flip", soundMutedRef.current);

    try {
      const res = await cardsApi.draw();
      if (res?.success) {
        const payload = res.data || res;
        const newCardId = payload.cardId;
        const remainingDraws = payload.cardDraws ?? 0;
        const updatedInventory = payload.cardInventory || [];
        setCardDraws(remainingDraws);
        setCardInventory(updatedInventory);

        const stored = getStoredUser();
        if (stored) {
          stored.cardDraws = remainingDraws;
          stored.cardInventory = updatedInventory;
          setStoredUser(stored);
        }

        startConveyorAnimation(newCardId, res);
      } else {
        setErrorMsg(res?.message || "Mở thẻ thất bại.");
        setIsSpinning(false);
        isBusyRef.current = false;
      }
    } catch (err) {
      setErrorMsg(err?.data?.message || err?.message || "Có lỗi xảy ra khi mở thẻ.");
      setIsSpinning(false);
      isBusyRef.current = false;
    }
  };

  const handleSkipAnimation = () => {
    if (pendingSuccessRef.current) {
      const { cardId, apiRes } = pendingSuccessRef.current;
      finishReveal(cardId, apiRes);
    }
  };

  const handleDrawAgain = () => {
    setShowShowcase(false);
    setDrawnCardId(null);
    setErrorMsg("");
    if (cardDraws > 0) {
      setReelSlots(buildIdleReelSlots());
      resetIdleTrackPosition();
    } else {
      onClose();
    }
  };

  if (!mounted || !isOpen) return null;

  const { tileWidth, gap } = getReelDimensions(isMobile);
  const studyPercent = Math.min(100, Math.round(((dailyStudyMinutes || 0) / 180) * 100));

  return createPortal(
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-hidden animate-in fade-in duration-200">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/80 backdrop-blur-md cursor-pointer transition-opacity"
        onClick={() => {
          if (!isSpinning) onClose();
        }}
      />

      {/* Modal Box (bố cục hòm quay băng chuyền mở thẻ) */}
      <div
        className="relative z-10 w-full max-w-4xl max-h-[92dvh] rounded-2xl overflow-hidden shadow-2xl border border-amber-600/35 dark:border-amber-500/35 bg-[#fbf8f2] dark:bg-[#14110f] text-[#2D241E] dark:text-[#f5ede3] flex flex-col my-auto select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER CỐ ĐỊNH */}
        <div className="shrink-0 flex items-center justify-between px-4 sm:px-6 py-3.5 border-b border-amber-200/80 dark:border-[#322922] bg-[#f4ede0] dark:bg-[#1b1613]">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <SquareStack className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-serif text-base sm:text-lg font-bold tracking-tight text-[#2D241E] dark:text-[#f5ede3]">
                  Hòm Thẻ Bài Học Giả
                </h2>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-600 text-white dark:bg-amber-500 dark:text-[#141210]">
                  Virtual Study Room
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-[#6e6358] dark:text-[#a89b8d] hidden sm:block truncate">
                Tích lũy 180 phút học/ngày nhận 1 lượt mở — Đủ bộ 7 lá khác nhau đổi 30 ngày VIP!
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-600/30 dark:border-amber-500/35 text-amber-800 dark:text-amber-300 font-mono text-xs font-bold whitespace-nowrap">
              {cardDraws} lượt
            </span>
            <button
              type="button"
              onClick={() => setSoundMuted((prev) => !prev)}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-300/80 dark:border-[#3a3128] bg-white/70 dark:bg-[#221c18] text-[#6e6358] dark:text-[#a89b8d] hover:text-[#2D241E] dark:hover:text-[#f5ede3] transition cursor-pointer"
              title={soundMuted ? "Bật âm thanh" : "Tắt âm thanh"}
              aria-label={soundMuted ? "Bật âm thanh" : "Tắt âm thanh"}
            >
              {soundMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isSpinning}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-300/80 dark:border-[#3a3128] bg-white/70 dark:bg-[#221c18] text-[#6e6358] dark:text-[#a89b8d] hover:text-[#2D241E] dark:hover:text-[#f5ede3] disabled:opacity-40 transition cursor-pointer"
              title="Đóng modal"
              aria-label="Đóng modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* THÔNG BÁO LỖI */}
        {errorMsg && (
          <div className="shrink-0 mx-4 sm:mx-6 mt-3 p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* THÂN MODAL CUỘN ĐỘC LẬP */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 min-h-0">
          {/* 1. KHUNG BĂNG CHUYỀN THẺ BÀI (HIỂN THỊ NGAY KHI MỞ MODAL) */}
          <div className="relative rounded-2xl overflow-hidden border border-amber-500/35 bg-[#171310] shadow-inner">
            <div className="flex items-center justify-between px-4 py-2 bg-[#1f1915] border-b border-amber-500/20 text-xs text-[#cbbba6]">
              <span className="font-semibold text-amber-200 flex items-center gap-1.5">
                <SquareStack className="w-3.5 h-3.5 text-amber-400" />
                Băng chuyền Thẻ Bài Học Giả
              </span>
              <span className="text-[11px] text-[#a89b8d] hidden sm:inline">
                Kim vàng trung tâm dừng lại ở lá bài bạn nhận được
              </span>
            </div>

            <div
              ref={viewportRef}
              className="relative w-full h-[215px] sm:h-[250px] overflow-hidden flex items-center"
              style={{
                background:
                  "linear-gradient(180deg, #110e0c 0%, #1c1612 50%, #110e0c 100%)",
              }}
            >
              {/* Kim vàng trung tâm */}
              <div
                className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[3px] bg-amber-300 z-30"
                style={{
                  boxShadow: "0 0 14px rgba(251,191,36,0.9), 0 0 3px #fde68a",
                }}
              >
                <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[8px] border-r-[8px] border-t-[12px] border-l-transparent border-r-transparent border-t-amber-300" />
                <div className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[8px] border-r-[8px] border-b-[12px] border-l-transparent border-r-transparent border-b-amber-300" />
              </div>

              {/* Phủ mờ 2 mép */}
              <div className="pointer-events-none absolute inset-y-0 left-0 w-16 sm:w-28 bg-gradient-to-r from-[#110e0c] via-[#110e0c]/75 to-transparent z-20" />
              <div className="pointer-events-none absolute inset-y-0 right-0 w-16 sm:w-28 bg-gradient-to-l from-[#110e0c] via-[#110e0c]/75 to-transparent z-20" />

              {/* Track cuộn ngang */}
              <div
                ref={trackRef}
                className="flex items-center will-change-transform"
                style={{ gap: `${gap}px` }}
              >
                {reelSlots.map((slot) => {
                  const accent =
                    RARITY_ACCENT[slot.card.rarity] || RARITY_ACCENT["Cơ bản"];
                  return (
                    <div
                      key={slot.slotIndex}
                      className={cn(
                        "shrink-0 rounded-xl overflow-hidden border bg-[#1d1713] flex flex-col justify-between shadow-lg",
                        accent.borderClass
                      )}
                      style={{
                        width: `${tileWidth}px`,
                        height: isMobile ? "180px" : "218px",
                        borderBottomWidth: "4px",
                        borderBottomColor: accent.color,
                        boxShadow: `0 6px 20px ${accent.glowColor}`,
                      }}
                    >
                      <div className="relative flex-1 overflow-hidden bg-[#120e0b]">
                        <img
                          src={slot.card.image}
                          alt={slot.card.name}
                          decoding="async"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-mono font-bold text-amber-200 border border-amber-500/30">
                          #{slot.card.id}
                        </span>
                      </div>
                      <div className="px-2 py-1.5 bg-[#120e0b] border-t border-amber-500/20 text-center">
                        <div
                          className="text-[9px] font-mono font-bold uppercase tracking-wider truncate"
                          style={{ color: accent.color }}
                        >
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
            </div>
          </div>

          {/* 2. THANH TIẾN ĐỘ & NÚT QUAY MỞ THẺ */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-[#f3ecdf] dark:bg-[#1a1512] border border-amber-300/60 dark:border-[#322922] flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            <div className="flex-1 space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-[#4a3f35] dark:text-[#d8c8b4]">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Hôm nay:{" "}
                  <strong className="text-amber-800 dark:text-amber-300">
                    {Math.min(180, dailyStudyMinutes || 0)}/180 phút
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Bộ sưu tập:{" "}
                  <strong className="text-amber-800 dark:text-amber-300">
                    {distinctCount}/7 loại
                  </strong>
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#e6dec8] dark:bg-[#110e0c] overflow-hidden border border-amber-300/60 dark:border-[#322922]">
                <div
                  className="h-full bg-gradient-to-r from-amber-600 to-amber-400 transition-all duration-500"
                  style={{ width: `${studyPercent}%` }}
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {isSpinning && reelSlots.length > 20 && (
                <button
                  type="button"
                  onClick={handleSkipAnimation}
                  className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition cursor-pointer"
                >
                  <FastForward className="w-4 h-4" />
                  <span>Bỏ qua</span>
                </button>
              )}

              <SpecularButton
                type="button"
                onClick={handleStartDraw}
                disabled={cardDraws <= 0 || isSpinning}
                loading={isSpinning}
                className="flex-1 md:flex-initial min-w-[200px] py-3 px-6 text-xs sm:text-sm font-bold"
              >
                <span className="flex items-center justify-center gap-2">
                  <Zap className="w-4 h-4" />
                  <span>
                    {isSpinning
                      ? "Đang quay băng chuyền..."
                      : cardDraws > 0
                        ? `Quay Hòm Mở Thẻ (${cardDraws})`
                        : "Hết Lượt Mở Thẻ"}
                  </span>
                </span>
              </SpecularButton>
            </div>
          </div>

          {/* 3. DANH SÁCH 7 THẺ BÀI TRONG HÒM */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between border-b border-amber-200/80 dark:border-[#2c241d] pb-2">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-wider text-[#8C7E72] dark:text-[#a89b8d] font-semibold">
                  Trong hòm có gì?
                </span>
                <h3 className="font-serif text-sm sm:text-base font-bold text-[#2D241E] dark:text-[#f5ede3]">
                  Bộ 7 Thẻ Bài Học Giả Tarot
                </h3>
              </div>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                07 lá
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
              {SCHOLAR_CARDS.map((card) => {
                const count = inventoryMap[card.id] || 0;
                const isOwned = count > 0;
                const accent = RARITY_ACCENT[card.rarity] || RARITY_ACCENT["Cơ bản"];
                return (
                  <div
                    key={card.id}
                    className={cn(
                      "rounded-xl overflow-hidden border bg-[#f7f2e8] dark:bg-[#1a1512] p-1.5 flex flex-col justify-between transition-all",
                      isOwned
                        ? "border-amber-500/50 shadow-sm"
                        : "border-amber-200/70 dark:border-[#2e2620] opacity-70"
                    )}
                    style={{
                      borderBottomWidth: "3px",
                      borderBottomColor: accent.color,
                    }}
                  >
                    <div className="relative aspect-[2/3] w-full rounded-lg overflow-hidden bg-[#14100d]">
                      <img
                        src={card.image}
                        alt={card.name}
                        decoding="async"
                        loading="lazy"
                        className={cn(
                          "w-full h-full object-cover",
                          !isOwned && "grayscale opacity-60"
                        )}
                      />
                      <span
                        className={cn(
                          "absolute top-1 right-1 px-1.5 py-0.5 rounded-full text-[9px] font-mono font-bold",
                          isOwned
                            ? "bg-amber-500 text-[#141210]"
                            : "bg-black/70 text-stone-300"
                        )}
                      >
                        x{count}
                      </span>
                    </div>
                    <div className="mt-1.5 px-0.5">
                      <div
                        className="text-[9px] font-mono font-bold uppercase truncate"
                        style={{ color: accent.color }}
                      >
                        #{card.id} • {card.rarity}
                      </div>
                      <div className="text-[10px] font-serif font-semibold text-[#2D241E] dark:text-[#f5ede3] truncate">
                        {card.name}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* OVERLAY SHOWCASE 3D KHI TRÚNG THẺ */}
        {showShowcase &&
          drawnCardId &&
          (() => {
            const currentCard = getCardById(drawnCardId);
            return (
              <div className="absolute inset-0 z-40 flex flex-col items-center justify-center p-4 sm:p-6 bg-[#fbf8f2]/95 dark:bg-[#120e0b]/95 backdrop-blur-md animate-in fade-in zoom-in-95 duration-200">
                <div className="text-center mb-3">
                  <span className="inline-block px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-[11px] font-mono font-bold uppercase tracking-wider">
                    Chúc Mừng Học Giả!
                  </span>
                </div>

                <div className="w-44 sm:w-56 aspect-[2/3] max-h-[34dvh] sm:max-h-[340px] mx-auto shrink-0">
                  <ReflectiveCard
                    cardId={drawnCardId}
                    name={currentCard.name}
                    rarity={currentCard.rarity}
                    isOwned={true}
                    className="w-full h-full shadow-2xl"
                  />
                </div>

                <div className="mt-3 text-center">
                  <div className="flex items-center justify-center gap-2 mb-1">
                    <span className="text-[11px] text-amber-700 dark:text-amber-400 font-mono uppercase tracking-widest font-semibold">
                      Lá #{drawnCardId} • {currentCard.tarotNumber} - {currentCard.tarotName}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-600/30 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                      {currentCard.rarity}
                    </span>
                  </div>
                  <h3 className="font-serif text-lg sm:text-xl font-bold text-[#2D241E] dark:text-[#f5ede3]">
                    {currentCard.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#6e6358] dark:text-[#a89b8d] italic max-w-sm mx-auto line-clamp-2">
                    {currentCard.quote}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-center gap-3 w-full max-w-sm">
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 py-3 px-4 rounded-xl border border-amber-600/35 dark:border-amber-500/30 bg-[#eee5d3] dark:bg-[#201b18] text-xs font-semibold text-[#2D241E] dark:text-[#f5ede3] hover:bg-[#e4d7bf] dark:hover:bg-[#2b231d] transition cursor-pointer flex items-center justify-center gap-2 shadow-sm"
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
                        <span>Quay tiếp ({cardDraws})</span>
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
