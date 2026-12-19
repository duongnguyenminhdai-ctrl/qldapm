"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  hasPassedIntroGate,
  hasPersistedIntroGate,
  markIntroGatePassed,
} from "@/lib/introGate";
import { BrandCurtainView } from "@/components/ui/PageTransitionCurtain";

function isVnpayReturnLocation() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.has("vnp_TxnRef") && params.has("vnp_SecureHash");
}

/**
 * Đảm bảo mọi truy cập URL trực tiếp ở tab mới (kể cả /login, /dashboard, ...)
 * đều phải đi qua màn hình Intro tại "/" và chỉ chuyển tiếp khi người dùng bấm nút/cuộn.
 * Khi tab hiện tại đã qua Intro và bấm F5/Reload ở /dashboard, /profile, /admin hoặc /room/...,
 * giữ nguyên trang hiện tại thay vì đá ngược về "/".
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
      return;
    }

    // 1. Giữ nguyên trang khi F5/Reload trong cùng tab đã đi qua Intro
    if (hasPersistedIntroGate()) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    // 2. Giữ nguyên callback trả về từ cổng thanh toán VNPay để xác minh giao dịch
    if (isPaymentReturnPath && isVnpayReturnLocation()) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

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

