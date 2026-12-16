"use client";

import { useEffect } from "react";
import { showPageCurtain, hidePageCurtain } from "@/components/ui/PageTransitionCurtain";

export default function RootLoading() {
  useEffect(() => {
    showPageCurtain("", { hold: true });
    return () => {
      hidePageCurtain();
    };
  }, []);

  return <div className="fixed inset-0 bg-[#EAE4D7] dark:bg-[#141210]" />;
}
