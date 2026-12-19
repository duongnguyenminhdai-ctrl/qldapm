const INTRO_GATE_STORAGE_KEY = "vsr_intro_passed";

// Trạng thái trong bộ nhớ RAM của phiên JS runtime (dùng cho SPA navigation tức thì, tránh SSR hydration mismatch).
let introPassedInSession = false;

export function hasPassedIntroGate() {
  return introPassedInSession;
}

/**
 * Kiểm tra tab hiện tại đã vượt qua màn hình Intro hay chưa (lưu theo vòng đời tab trong sessionStorage):
 * - Mở tab mới / gõ thẳng URL khi chưa qua Intro: false -> chặn về "/".
 * - Đã qua Intro trong tab và bấm F5 / Reload tại /dashboard, /profile, /admin, /room/...: true -> giữ nguyên trang.
 */
export function hasPersistedIntroGate() {
  if (introPassedInSession) return true;
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(INTRO_GATE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markIntroGatePassed() {
  introPassedInSession = true;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(INTRO_GATE_STORAGE_KEY, "1");
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage
    }
  }
}

export function resetIntroGate() {
  introPassedInSession = false;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(INTRO_GATE_STORAGE_KEY);
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage
    }
  }
}

