"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Intro2Experience } from "@/components/landing/intro2/Intro2Experience";
import AuthSceneLayout from "@/components/auth/AuthSceneLayout";
import { getStoredUser, getAuthToken } from "@/lib/api";
import { markIntroGatePassed, resetIntroGate } from "@/lib/introGate";
import { showPageCurtain } from "@/components/ui/PageTransitionCurtain";

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const bookParam = searchParams.get("book");
  const [showIntro, setShowIntro] = useState(true);

  useEffect(() => {
    resetIntroGate();
  }, []);

  const handleComplete = () => {
    markIntroGatePassed();
    const user = getStoredUser();
    const token = getAuthToken();
    if (user && token) {
      showPageCurtain("Đang vào không gian học tập...", { hold: false });
      router.push(bookParam ? `/dashboard?book=${bookParam}` : "/dashboard");
    } else {
      if (typeof window !== "undefined") {
        window.history.replaceState(null, "", "/login");
      }
      setShowIntro(false);
    }
  };

  const handleBackToIntro = () => {
    resetIntroGate();
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", "/");
    }
    setShowIntro(true);
  };

  return (
    <div className="min-h-screen bg-[#EAE4D7] text-[#2E2620] dark:bg-[#141210] dark:text-[#f5ede3]">
      {showIntro ? (
        <Intro2Experience onComplete={handleComplete} />
      ) : (
        <AuthSceneLayout
          defaultView="login"
          onBackToIntro={handleBackToIntro}
        />
      )}
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#EAE4D7] dark:bg-[#141210]" />}>
      <HomeContent />
    </Suspense>
  );
}
