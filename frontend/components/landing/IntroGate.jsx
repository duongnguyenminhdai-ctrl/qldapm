"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { hasPassedIntroGate, markIntroGatePassed } from "@/lib/introGate";
import { BrandCurtainView } from "@/components/ui/PageTransitionCurtain";

function isVnpayReturnLocation() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.has("vnp_TxnRef") && params.has("vnp_SecureHash");
}

/**
 * Đảm bảo mọi truy cập URL trực tiếp (kể cả /login, /dashboard, ...)
 * đều phải đi qua màn hình Intro tại "/" và chỉ chuyển tiếp khi người dùng bấm nút.
 */
export function IntroGate({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const [, setGateTick] = useState(0);

  const isIntroPath = pathname === "/" || pathname === "/intro2";
  const isPaymentReturnPath = pathname === "/payment/result";
  const isAllowed = isIntroPath || hasPassedIntroGate();

  useEffect(() => {
    if (isAllowed) return;

    // Giữ nguyên callback trả về từ cổng thanh toán VNPay để xác minh giao dịch
    if (isPaymentReturnPath && isVnpayReturnLocation()) {
      markIntroGatePassed();
      setGateTick((t) => t + 1);
      return;
    }

    router.replace("/");
  }, [isAllowed, isPaymentReturnPath, pathname, router]);

  if (!isAllowed) {
    return <BrandCurtainView subtitle="Đang chuyển tới trang giới thiệu..." />;
  }

  return children;
}

export default IntroGate;

