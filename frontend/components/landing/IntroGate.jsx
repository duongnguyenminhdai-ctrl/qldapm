"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  clearInternalNavigationAllowed,
  consumeInternalNavigationAllowed,
  getBrowserNavigationType,
  hasPassedIntroGate,
  hasPersistedIntroGate,
  hasSameOriginInternalReferrer,
  markIntroGatePassed,
  resetIntroGate,
} from "@/lib/introGate";
import { getAuthToken, getStoredUser } from "@/lib/api";
import { BrandCurtainView } from "@/components/ui/PageTransitionCurtain";

function isVnpayReturnLocation() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.has("vnp_TxnRef") && params.has("vnp_SecureHash");
}

function isLoggedInNonAdminAtAdminRoute(pathname) {
  if (pathname !== "/admin" || typeof window === "undefined") return false;
  const token = getAuthToken();
  const user = getStoredUser();
  return Boolean(token && user && user.role !== "ADMIN");
}

function isRoomInviteLocation(pathname) {
  if (!pathname?.startsWith("/room/") || typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("invite") === "1";
}

/**
 * Quy tắc IntroGate:
 * - CHỈ khi người dùng nhập/dán URL bất kỳ vào thanh địa chỉ rồi bấm Enter (navType === "navigate")
 *   mới chuyển về màn hình Intro tại "/".
 * - MỌI luồng còn lại KHÔNG bị đá ra Intro:
 *   + Điều hướng SPA trong ứng dụng (hasPassedIntroGate() === true)
 *   + Tải lại trang F5 / Ctrl+R / nút Reload (navType === "reload") trên bất kỳ trang nào
 *   + Nút Back / Forward trình duyệt trong phiên đã qua Intro (navType === "back_forward")
 *   + Chuyển hướng nội bộ thu hồi phiên / xóa tài khoản (consumeInternalNavigationAllowed())
 *   + Callback trả về từ cổng thanh toán VNPay (/payment/result?vnp_TxnRef=...&vnp_SecureHash=...)
 */
export function IntroGate({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const [, setGateTick] = useState(0);
  const [redirectingToIntro, setRedirectingToIntro] = useState(false);

  const isIntroPath = pathname === "/" || pathname === "/intro2";
  const isPaymentReturnPath = pathname === "/payment/result";
  const isAllowed = isIntroPath || hasPassedIntroGate();

  useEffect(() => {
    if (isAllowed) {
      setRedirectingToIntro(false);
      if (!isIntroPath) {
        clearInternalNavigationAllowed();
      }
      return;
    }

    const navType = getBrowserNavigationType();

    // 1. Bấm Reload (F5 / Ctrl+R / nút Refresh) ở bất kỳ trang nào -> giữ nguyên trang, KHÔNG đá ra Intro
    if (navType === "reload") {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 1b. Tab bị trình duyệt (Brave/Chrome Memory Saver) xả khỏi RAM rồi khôi phục lại -> giữ nguyên trang
    if (typeof document !== "undefined" && document.wasDiscarded && hasPersistedIntroGate()) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 2. Bấm nút Back / Forward trình duyệt trong tab đã vượt qua Intro -> giữ nguyên luồng
    if (navType === "back_forward" && hasPersistedIntroGate()) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 3. Chuyển hướng nội bộ đã được đánh dấu trước đó (thu hồi phiên, router.push / <Link> khi hard-nav fallback)
    if (consumeInternalNavigationAllowed(pathname)) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 3b. Next.js App Router fallback từ SPA sang Hard Navigation sau khi treo máy lâu / deploy bản build mới
    if (hasPersistedIntroGate() && hasSameOriginInternalReferrer()) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 4. Giữ nguyên callback trả về từ cổng thanh toán VNPay để xác minh giao dịch
    if (isPaymentReturnPath && isVnpayReturnLocation()) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 5. Link mời / Sakura QR vào phòng (?invite=1) -> vào thẳng phòng học (hoặc /login?callbackUrl=/room/...)
    if (isRoomInviteLocation(pathname)) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 6. Người dùng thường đã đăng nhập vào thẳng /admin -> hiện rõ màn hình Từ chối quyền truy cập (403) thay vì đá về Intro
    if (isLoggedInNonAdminAtAdminRoute(pathname)) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 7. Nhập trực tiếp URL + Enter (kể cả tab mới hay tab hiện tại) -> đá thẳng về Intro "/"
    resetIntroGate();
    setRedirectingToIntro(true);
    router.replace("/");
  }, [isAllowed, isPaymentReturnPath, pathname, router]);

  if (!isAllowed) {
    return (
      <BrandCurtainView
        subtitle={
          redirectingToIntro
            ? "Đang chuyển tới trang giới thiệu..."
            : "Đang khôi phục không gian học tập..."
        }
      />
    );
  }

  return children;
}

export default IntroGate;

