"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { allowNextInternalNavigation, hasPassedIntroGate } from "@/lib/introGate";
import { cn } from "@/lib/utils";

const CURTAIN_SHOW_EVENT = "vsr:curtain-show";
const CURTAIN_HIDE_EVENT = "vsr:curtain-hide";
const DISPLAY_FONT_FAMILY =
  '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Baskerville, Georgia, serif';

export function showPageCurtain(subtitle = "", options = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(CURTAIN_SHOW_EVENT, {
      detail: {
        subtitle: typeof subtitle === "string" ? subtitle : "",
        hold: Boolean(options?.hold),
      },
    })
  );
}

export function hidePageCurtain(options = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(CURTAIN_HIDE_EVENT, {
      detail: {
        fast: Boolean(options?.fast),
      },
    })
  );
}

/**
 * Rèm kính mờ toàn màn hình đồng bộ với màn mở đầu Intro 2 của Virtual Study Room.
 */
export function BrandCurtainView({
  subtitle = "",
  lifting = false,
  fastLift = false,
  animKey = 0,
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={subtitle || "Virtual Study Room"}
      className={cn(
        "fixed inset-0 z-[110] flex flex-col items-center justify-center p-6 select-none",
        "bg-[#EAE4D7]/85 dark:bg-[#141210]/85 backdrop-blur-[20px]",
        lifting
          ? fastLift
            ? "pointer-events-none vsr-curtain-lift-fast"
            : "pointer-events-none vsr-curtain-lift-anim"
          : "pointer-events-auto"
      )}
    >
      <div key={animKey} className="overflow-hidden px-[18px] py-2">
        <div
          style={{
            fontFamily: DISPLAY_FONT_FAMILY,
            fontStyle: "italic",
            fontWeight: 600,
            fontSize: "clamp(38px, 7vw, 108px)",
            lineHeight: 1.1,
            letterSpacing: "-0.03em",
          }}
          className="vsr-curtain-title-anim text-center text-[#9C7440] dark:text-[#c3a47b] [text-wrap:balance]"
        >
          Virtual Study Room
        </div>
      </div>

      {subtitle ? (
        <p className="mt-2 text-center font-sans text-[11px] font-semibold uppercase tracking-[0.26em] text-[#6B5E53] dark:text-[#a89b8d] transition-opacity duration-300">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Rèm chuyển trang toàn cục: tự bật khi chuyển route qua Link nội bộ và nhận lệnh qua showPageCurtain/hidePageCurtain.
 */
export function GlobalPageTransitionCurtain() {
  const pathname = usePathname();
  const [phase, setPhase] = useState("idle"); // "idle" | "showing" | "lifting"
  const [subtitle, setSubtitle] = useState("");
  const [fastLift, setFastLift] = useState(false);
  const [animKey, setAnimKey] = useState(0);

  const phaseRef = useRef("idle");
  const heldRef = useRef(false);
  const shownAtRef = useRef(0);
  const prevPathnameRef = useRef(pathname);
  const pathnameRef = useRef(pathname);
  const minWaitTimerRef = useRef(null);
  const liftDoneTimerRef = useRef(null);
  const safetyTimerRef = useRef(null);

  phaseRef.current = phase;
  pathnameRef.current = pathname;

  const clearTimers = useCallback(() => {
    if (minWaitTimerRef.current !== null) {
      window.clearTimeout(minWaitTimerRef.current);
      minWaitTimerRef.current = null;
    }
    if (liftDoneTimerRef.current !== null) {
      window.clearTimeout(liftDoneTimerRef.current);
      liftDoneTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const beginLiftNow = useCallback(
    (fast = false) => {
      if (phaseRef.current !== "showing") return;
      clearTimers();
      setFastLift(Boolean(fast));
      setPhase("lifting");
      phaseRef.current = "lifting";

      liftDoneTimerRef.current = window.setTimeout(
        () => {
          liftDoneTimerRef.current = null;
          setPhase("idle");
          setSubtitle("");
          setFastLift(false);
          phaseRef.current = "idle";
          heldRef.current = false;
        },
        fast ? 360 : 680
      );
    },
    [clearTimers]
  );

  const scheduleLift = useCallback(
    (fast = false, respectHold = true) => {
      if (phaseRef.current !== "showing") return;
      if (minWaitTimerRef.current !== null) {
        window.clearTimeout(minWaitTimerRef.current);
        minWaitTimerRef.current = null;
      }

      const elapsed = performance.now() - shownAtRef.current;
      const minHoldMs = fast ? 120 : 380;
      const delay = Math.max(fast ? 0 : 40, minHoldMs - elapsed);

      minWaitTimerRef.current = window.setTimeout(() => {
        minWaitTimerRef.current = null;
        if (respectHold && heldRef.current) return;
        beginLiftNow(fast);
      }, delay);
    },
    [beginLiftNow]
  );

  const triggerShow = useCallback(
    (nextSubtitle = "", { hold = false } = {}) => {
      clearTimers();
      const wasHidden = phaseRef.current === "idle" || phaseRef.current === "lifting";

      heldRef.current = Boolean(hold);
      setFastLift(false);

      if (wasHidden) {
        shownAtRef.current = performance.now();
        setAnimKey((k) => k + 1);
        setSubtitle(nextSubtitle || "");
      } else if (nextSubtitle) {
        setSubtitle(nextSubtitle);
      }

      setPhase("showing");
      phaseRef.current = "showing";

      // Timeout an toàn để không bao giờ kẹt rèm dù điều hướng hoặc API gặp sự cố ngoài dự kiến
      safetyTimerRef.current = window.setTimeout(
        () => {
          safetyTimerRef.current = null;
          heldRef.current = false;
          beginLiftNow(true);
        },
        hold ? 10000 : 4500
      );
    },
    [beginLiftNow, clearTimers]
  );

  useEffect(() => {
    const onShow = (e) => {
      const detail = e?.detail || {};
      triggerShow(detail.subtitle || "", { hold: Boolean(detail.hold) });
    };

    const onHide = (e) => {
      const fast = Boolean(e?.detail?.fast);
      heldRef.current = false;
      scheduleLift(fast, false);
    };

    const onDocumentClick = (e) => {
      if (
        e.defaultPrevented ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.altKey
      ) {
        return;
      }

      const target = e.target;
      const anchor = target?.closest ? target.closest("a[href]") : null;
      if (!anchor) return;
      if (anchor.hasAttribute("download")) return;
      const anchorTarget = anchor.getAttribute("target");
      if (anchorTarget && anchorTarget !== "_self") return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#")) return;

      try {
        const url = new URL(anchor.href, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (url.pathname === pathnameRef.current) return;
        // Intro tại "/" và "/intro2" đã có rèm mở đầu riêng của BookShelf3D
        if (url.pathname === "/" || url.pathname === "/intro2") return;

        if (hasPassedIntroGate()) {
          allowNextInternalNavigation(url.pathname);
        }

        const isManagedRoute =
          url.pathname === "/dashboard" || url.pathname.startsWith("/room/");
        triggerShow("", { hold: isManagedRoute });
      } catch (_) {}
    };

    window.addEventListener(CURTAIN_SHOW_EVENT, onShow);
    window.addEventListener(CURTAIN_HIDE_EVENT, onHide);
    document.addEventListener("click", onDocumentClick, false);

    return () => {
      window.removeEventListener(CURTAIN_SHOW_EVENT, onShow);
      window.removeEventListener(CURTAIN_HIDE_EVENT, onHide);
      document.removeEventListener("click", onDocumentClick, false);
      clearTimers();
    };
  }, [clearTimers, scheduleLift, triggerShow]);

  useEffect(() => {
    if (prevPathnameRef.current === pathname) return;
    prevPathnameRef.current = pathname;

    if (pathname === "/" || pathname === "/intro2") {
      clearTimers();
      heldRef.current = false;
      setPhase("idle");
      setSubtitle("");
      phaseRef.current = "idle";
      return;
    }

    if (phaseRef.current === "showing" && !heldRef.current) {
      const raf = window.requestAnimationFrame(() => {
        scheduleLift(false, true);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [clearTimers, pathname, scheduleLift]);

  if (phase === "idle") return null;

  return (
    <BrandCurtainView
      subtitle={subtitle}
      lifting={phase === "lifting"}
      fastLift={fastLift}
      animKey={animKey}
    />
  );
}

export default GlobalPageTransitionCurtain;

