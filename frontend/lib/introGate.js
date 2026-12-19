const INTRO_GATE_STORAGE_KEY = "vsr_intro_passed";
const INTRO_INTERNAL_NAV_KEY = "vsr_intro_internal_nav";
const INTERNAL_NAV_TTL_MS = 15000;

// Trạng thái trong bộ nhớ RAM của phiên JS runtime (dùng cho SPA navigation tức thì, tránh SSR hydration mismatch).
let introPassedInSession = false;

export function hasPassedIntroGate() {
  return introPassedInSession;
}

/**
 * Đọc loại điều hướng thực tế của trình duyệt (W3C Navigation Timing API):
 * - "reload": Người dùng bấm F5 / Ctrl+R / nút tải lại trang.
 * - "back_forward": Người dùng bấm nút Back / Forward của trình duyệt.
 * - "navigate": Người dùng nhập/dán URL vào thanh địa chỉ rồi bấm Enter (hoặc mở tab mới / full-page redirect).
 */
export function getBrowserNavigationType() {
  if (typeof window === "undefined") return "navigate";
  try {
    const entries = window.performance?.getEntriesByType?.("navigation");
    if (entries && entries.length > 0 && entries[0]?.type) {
      return entries[0].type;
    }
    // Fallback cho trình duyệt cũ (0=navigate, 1=reload, 2=back_forward)
    const legacyType = window.performance?.navigation?.type;
    if (legacyType === 1) return "reload";
    if (legacyType === 2) return "back_forward";
  } catch {
    // Bỏ qua nếu môi trường không hỗ trợ performance API
  }
  return "navigate";
}

/**
 * Kiểm tra tab hiện tại đã từng vượt qua màn hình Intro trong phiên tab hay chưa.
 * Chỉ dùng kết hợp với "back_forward" (không mở khóa khi người dùng gõ URL mới + Enter).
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

/**
 * Đánh dấu 1 lần chuyển trang toàn phần nội bộ hợp lệ (VD: api.js chuyển về /login?revoked=... khi thu hồi phiên),
 * giúp IntroGate không đá nhầm sang Intro làm mất thông báo lý do thu hồi phiên.
 */
export function allowNextInternalNavigation() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(INTRO_INTERNAL_NAV_KEY, String(Date.now()));
  } catch {
    // Bỏ qua nếu trình duyệt chặn sessionStorage
  }
}

export function consumeInternalNavigationAllowed() {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.sessionStorage.getItem(INTRO_INTERNAL_NAV_KEY);
    if (!raw) return false;
    window.sessionStorage.removeItem(INTRO_INTERNAL_NAV_KEY);
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts >= 0 && Date.now() - ts <= INTERNAL_NAV_TTL_MS;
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
      window.sessionStorage.removeItem(INTRO_INTERNAL_NAV_KEY);
    } catch {
      // Bỏ qua nếu trình duyệt chặn sessionStorage
    }
  }
}

