/**
 * Vật lý băng chuyền mở hòm thẻ bài học giả (Virtual Study Room)
 */

export const RARITY_ACCENT = {
  "Cơ bản": {
    color: "#d97706",
    borderClass: "border-amber-500/70",
    glowColor: "rgba(245, 158, 11, 0.4)",
  },
  "Hiếm": {
    color: "#3b82f6",
    borderClass: "border-blue-500/80",
    glowColor: "rgba(59, 130, 246, 0.45)",
  },
  "Sử thi": {
    color: "#a855f7",
    borderClass: "border-purple-500/80",
    glowColor: "rgba(168, 85, 247, 0.5)",
  },
  "Huyền thoại": {
    color: "#eab308",
    borderClass: "border-yellow-400/90",
    glowColor: "rgba(234, 179, 8, 0.6)",
  },
  "Thần thoại": {
    color: "#f43f5e",
    borderClass: "border-rose-400/90",
    glowColor: "rgba(244, 63, 94, 0.65)",
  },
};

export function getReelDimensions(isMobile) {
  if (isMobile) {
    return { tileWidth: 112, gap: 10, step: 122 };
  }
  return { tileWidth: 148, gap: 12, step: 160 };
}

export function stopFraction(random = Math.random) {
  return (Math.floor(random() * 61) + 20) / 100;
}

export function spinProgress(progress, friction = 3.2) {
  const p = Math.max(0, Math.min(1, progress));
  return 1 - Math.pow(1 - p, friction);
}

export function calcStopPosition(viewportWidth, targetSlot, sf, tileWidth, step) {
  return viewportWidth / 2 - tileWidth * sf - targetSlot * step;
}

export function createSpinProfile(random = Math.random, reducedMotion = false) {
  if (reducedMotion) {
    return {
      durationMs: 450,
      friction: 2.0,
      stopFrac: 0.5,
      targetSlot: 18,
      totalSlots: 26,
    };
  }
  return {
    durationMs: 3900 + Math.floor(random() * 450),
    friction: 3.15 + random() * 0.35,
    stopFrac: stopFraction(random),
    targetSlot: 42,
    totalSlots: 54,
  };
}

