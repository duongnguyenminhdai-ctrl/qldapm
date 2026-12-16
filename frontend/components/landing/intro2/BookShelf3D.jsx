"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import "./BookShelf3D.css";
import { mountBookShelf3D } from "./bookShelfEngine";

/**
 * BookShelf3D — React wrapper cho kệ sách 3D tương tác tại /intro2
 * Chỉ khởi tạo lại engine khi cấu trúc dữ liệu thay đổi; chuyển Dark/Light qua theme CSS vars tức thì.
 */
export const BookShelf3D = forwardRef(function BookShelf3D(props, ref) {
  const hostRef = useRef(null);
  const handleRef = useRef(null);
  const callbacksRef = useRef({
    onBookChange: props.onBookChange,
    onOpenBook: props.onOpenBook,
    onWatchBook: props.onWatchBook,
    onBackClick: props.onBackClick,
  });

  callbacksRef.current = {
    onBookChange: props.onBookChange,
    onOpenBook: props.onOpenBook,
    onWatchBook: props.onWatchBook,
    onBackClick: props.onBackClick,
  };

  useImperativeHandle(
    ref,
    () => ({
      destroy: () => handleRef.current?.destroy(),
      goToIndex: (index) => handleRef.current?.goToIndex(index),
      closeDetail: () => handleRef.current?.closeDetail(),
      setCursorInverted: (inverted) => handleRef.current?.setCursorInverted(inverted),
      setExternalModalOpen: (open) => handleRef.current?.setExternalModalOpen(open),
    }),
    []
  );

  const themeStyle = useMemo(() => {
    const t = props.theme;
    if (!t) return {};
    const vars = {};
    if (t.paper) vars["--bs-paper"] = t.paper;
    if (t.sheet) vars["--bs-sheet"] = t.sheet;
    if (t.ink) vars["--bs-ink"] = t.ink;
    if (t.muted) vars["--bs-muted"] = t.muted;
    if (t.accent) vars["--bs-accent"] = t.accent;
    if (t.accentFg) vars["--bs-accent-fg"] = t.accentFg;
    if (t.rule) vars["--bs-rule"] = t.rule;
    if (t.introBackdrop) vars["--bs-intro-bg"] = t.introBackdrop;
    if (t.playRingBg) vars["--bs-play-bg"] = t.playRingBg;
    if (t.grainBlend) vars["--bs-grain-blend"] = t.grainBlend;
    if (t.grainOpacity !== undefined) vars["--bs-grain-opacity"] = String(t.grainOpacity);
    if (t.fontSans) vars["--bs-sans"] = t.fontSans;
    if (t.fontSerif) vars["--bs-serif"] = t.fontSerif;
    if (t.fontDisplay) vars["--bs-display"] = t.fontDisplay;
    return vars;
  }, [props.theme]);

  const showCustomCursor = props.showCustomCursor ?? true;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const handle = mountBookShelf3D(el, props, callbacksRef);
    handleRef.current = handle;
    return () => {
      handle.destroy();
      handleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    props.books,
    props.initialIndex,
    props.showChrome,
    props.showPaperGrain,
    props.showCustomCursor,
    props.brand?.primary,
    props.brand?.secondary,
    props.topLeftLabel,
    props.centerActionLabel,
    props.topRightLabel,
    props.footerLeft,
    props.footerRightLabel,
    props.watchButtonLabel,
    props.closeButtonLabel,
    props.cursorOpenTop,
    props.cursorOpenBottom,
    props.intro?.enabled,
    props.intro?.title,
    props.intro?.holdMs,
    props.intro?.liftDurationMs,
    props.intro?.staggerMs,
    props.intro?.glideDurationMs,
  ]);

  const rootClassName = [
    "bs3d-root",
    showCustomCursor ? "bs3d-custom-cursor" : "",
    props.className || "",
  ]
    .filter(Boolean)
    .join(" ");

  return <div ref={hostRef} className={rootClassName} style={themeStyle} />;
});

export default BookShelf3D;

