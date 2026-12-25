"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter } from "next/navigation";
import BookShowcaseHome from "@/components/landing/BookShowcaseHome";
import { showPageCurtain, hidePageCurtain } from "@/components/ui/PageTransitionCurtain";
import { getStoredUser, getAuthToken, authApi, clearAuthSession, setStoredUser } from "@/lib/api";

export default function DashboardPage() {
  const router = useRouter();
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    const user = getStoredUser();
    const token = getAuthToken();

    if (!user || !token) {
      clearAuthSession();
      setIsLoading(false);
      router.replace("/login");
      return;
    }

    // Mở ngay thư phòng nếu đã có phiên local để không kẹt rèm khi Render Free phản hồi chậm,
    // đồng thời vẫn xác thực JWT ngầm với server (nếu 401/403 sẽ tự đá về /login).
    setIsAuthenticated(true);
    setIsLoading(false);

    authApi
      .me()
      .then((res) => {
        if (!isMounted) return;
        const validUser = res?.data?.user || res?.data;
        if (validUser) {
          setStoredUser(validUser);
        } else {
          clearAuthSession();
          router.replace("/login");
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        console.warn("[Dashboard] Xác thực phiên không thành công:", err?.message);
        if (err?.status === 401 || err?.status === 403) {
          clearAuthSession();
          router.replace("/login");
        }
      });

    return () => {
      isMounted = false;
    };
  }, [router]);

  useEffect(() => {
    if (isLoading) {
      showPageCurtain("Đang chuẩn bị thư phòng...", { hold: true });
    } else {
      hidePageCurtain();
    }
  }, [isLoading]);

  useEffect(() => {
    return () => {
      hidePageCurtain();
    };
  }, []);

  if (isLoading || !isAuthenticated) {
    return <div className="fixed inset-0 bg-[#EAE4D7] dark:bg-[#141210]" />;
  }

  return (
    <main className="fixed inset-0 h-[100dvh] max-h-[100dvh] w-screen max-w-[100vw] overflow-hidden select-none">
      <Suspense fallback={<div className="h-full w-full bg-[#EAE4D7] dark:bg-[#141210]" />}>
        <BookShowcaseHome />
      </Suspense>
    </main>
  );
}
