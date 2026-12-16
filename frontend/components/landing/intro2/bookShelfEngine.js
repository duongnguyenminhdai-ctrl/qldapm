const PAPER_GRAIN_SVG = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220"><filter id="g"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 0.45 0 0 0 0 0.42 0 0 0 0 0.38 0 0 0 0.22 0"/></filter><rect width="100%" height="100%" filter="url(#g)"/></svg>`
)}")`;

const SVG_NS = "http://www.w3.org/2000/svg";

const INK_BLOBS = [
  { cx: 150, cy: 330, delay: 0 },
  { cx: 340, cy: 600, delay: 120 },
  { cx: 250, cy: 120, delay: 220 },
  { cx: 90, cy: 760, delay: 300 },
  { cx: 400, cy: 250, delay: 360 },
  { cx: 260, cy: 860, delay: 420 },
  { cx: 230, cy: 470, delay: 180 },
];

let instanceCounter = 0;

function smoothstep(x) {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

function spacingB(r) {
  if (Math.abs(r) < 1) {
    return (r + Math.sin(Math.PI * r) / Math.PI) / 2;
  }
  return r > 0 ? 0.5 : -0.5;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function splitTitleIntoLines(title, maxCharsPerLine = 17) {
  const clean = String(title || "").trim();
  if (!clean) return [""];
  if (clean.length <= maxCharsPerLine) return [clean];

  const words = clean.split(/\s+/);
  const lines = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === 1) {
        // Gom phần còn lại vào dòng thứ 2 để không tràn quá 2 dòng
        const idx = words.indexOf(word);
        const rest = words.slice(idx).join(" ");
        lines.push(rest);
        current = "";
        break;
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 2);
}

function setSvgTitleLines(textEl, titleText) {
  while (textEl.firstChild) {
    textEl.removeChild(textEl.firstChild);
  }
  const lines = splitTitleIntoLines(titleText, 17);
  lines.forEach((line, i) => {
    const tspan = document.createElementNS(SVG_NS, "tspan");
    tspan.setAttribute("x", "40");
    tspan.setAttribute("dy", i === 0 ? "0" : "44");
    tspan.textContent = line;
    textEl.appendChild(tspan);
  });
}

function applyFaceMedia(el, media, book, kind, preloadUrls) {
  if (media.type === "sprite") {
    const { url, sheetWidth: W, sheetHeight: H, x, y, w, h } = media;
    el.style.backgroundImage = `url("${url}")`;
    el.style.backgroundSize = `${(W / w) * 100}% ${(H / h) * 100}%`;
    el.style.backgroundPosition = `${(x / (W - w)) * 100}% ${(y / (H - h)) * 100}%`;
    preloadUrls.add(url);
    el.innerHTML =
      kind === "spine"
        ? `<div class="bs3d-face-fallback"><span class="bs3d-lbl">${escapeHtml(String(book.yearOrBadge ?? ""))}</span><span class="bs3d-face-fallback-title">${escapeHtml(book.title)}</span><span class="bs3d-lbl">${escapeHtml(book.category)}</span></div>`
        : `<div class="bs3d-face-fallback"><span class="bs3d-lbl">${escapeHtml(book.category)}</span><span class="bs3d-face-fallback-title">${escapeHtml(book.title)}</span><span class="bs3d-lbl">${escapeHtml(String(book.yearOrBadge ?? ""))}</span></div>`;
    return url;
  }

  if (media.type === "image") {
    el.style.backgroundImage = `url("${media.url}")`;
    el.style.backgroundSize = "cover";
    el.style.backgroundPosition = "center";
    if (media.background) {
      el.style.backgroundColor = media.background;
    }
    preloadUrls.add(media.url);
    el.innerHTML =
      kind === "spine"
        ? `<div class="bs3d-face-fallback"><span class="bs3d-lbl">${escapeHtml(String(book.yearOrBadge ?? ""))}</span><span class="bs3d-face-fallback-title">${escapeHtml(book.title)}</span><span class="bs3d-lbl">${escapeHtml(book.category)}</span></div>`
        : `<div class="bs3d-face-fallback"><span class="bs3d-lbl">${escapeHtml(book.category)}</span><span class="bs3d-face-fallback-title">${escapeHtml(book.title)}</span><span class="bs3d-lbl">${escapeHtml(String(book.yearOrBadge ?? ""))}</span></div>`;
    return media.url;
  }

  // Theme-synced HTML/CSS spine or cover
  if (kind === "spine") {
    const badge = media.badge ?? String(book.yearOrBadge ?? book.category);
    el.innerHTML = `
      <div class="bs3d-themed-spine" style="background:${escapeHtml(media.background)};color:${escapeHtml(media.textColor)};">
        <span class="bs3d-lbl" style="font-size:8px;opacity:0.82;">${escapeHtml(media.kicker ?? book.category)}</span>
        <span class="bs3d-themed-spine-title">${escapeHtml(book.title)}</span>
        <span class="bs3d-themed-spine-badge" style="${media.accentColor ? `border-color:${escapeHtml(media.accentColor)};color:${escapeHtml(media.accentColor)};` : ""}">${escapeHtml(badge)}</span>
      </div>
    `;
  } else {
    if (media.imageUrl) preloadUrls.add(media.imageUrl);
    const accentStyle = media.accentColor ? `color:${escapeHtml(media.accentColor)};` : "";
    el.innerHTML = `
      <div class="bs3d-themed-cover" style="background:${escapeHtml(media.background)};color:${escapeHtml(media.textColor)};">
        <div class="bs3d-themed-cover-top">
          <span class="bs3d-themed-cover-kicker" style="${accentStyle}">${escapeHtml(media.kicker ?? book.subtitle ?? book.category)}</span>
          <div class="bs3d-themed-cover-title">${escapeHtml(book.title)}</div>
        </div>
        ${
          media.imageUrl
            ? `<div class="bs3d-themed-cover-art"><img src="${escapeHtml(media.imageUrl)}" alt="" loading="eager" /></div>`
            : `<div class="bs3d-themed-cover-art" style="opacity:0.18;background:${escapeHtml(media.accentColor ?? media.textColor)};"></div>`
        }
        <div class="bs3d-themed-cover-foot">
          <span>${escapeHtml(String(book.yearOrBadge ?? ""))}</span>
          <span style="${accentStyle}">${escapeHtml(media.badge ?? book.category)}</span>
        </div>
      </div>
    `;
  }
  return null;
}

export function mountBookShelf3D(container, props, callbacksRef) {
  const books = props.books || [];
  if (!books.length) {
    container.innerHTML = "";
    return {
      destroy: () => {},
      goToIndex: () => {},
      closeDetail: () => {},
      setCursorInverted: () => {},
      setExternalModalOpen: () => {},
    };
  }

  const uid = ++instanceCounter;
  const clipId = `bs3d-clip-${uid}`;
  const filterId = `bs3d-ink-filter-${uid}`;
  const maskId = `bs3d-ink-mask-${uid}`;

  const copies = Math.max(3, Math.ceil(36 / books.length));
  const totalTapes = books.length * copies;
  const middleCopy = Math.floor(copies / 2);
  const initialIndex = (((props.initialIndex ?? 0) % books.length) + books.length) % books.length;

  const showChrome = props.showChrome ?? true;
  const showPaperGrain = props.showPaperGrain ?? true;
  const showCustomCursor = props.showCustomCursor ?? true;
  const tabs = props.tabs ?? [];
  const brandPrimary = props.brand?.primary ?? "Virtual Study Room";
  const brandSecondary = props.brand?.secondary ?? "";
  const topLeftLabel = props.topLeftLabel ?? "ĐĂNG NHẬP";
  const topRightLabel = props.topRightLabel ?? "";
  const footerLeft = props.footerLeft ?? "";
  const footerRightLabel = props.footerRightLabel ?? "SAO CHÉP LINK";
  const watchButtonLabel = props.watchButtonLabel ?? "VÀO HỆ THỐNG";
  const closeButtonLabel = props.closeButtonLabel ?? "ĐÓNG";
  const cursorOpenTop = props.cursorOpenTop ?? "MỞ";
  const cursorOpenBottom = props.cursorOpenBottom ?? "XEM";

  const introEnabled = props.intro?.enabled ?? true;
  const introTitle = props.intro?.title ?? "Virtual Study Room";
  const introHoldMs = props.intro?.holdMs ?? 750;
  const introLiftMs = props.intro?.liftDurationMs ?? 1000;
  const ENTRANCE_STAGGER = props.intro?.staggerMs ?? 52;
  const ENTRANCE_DURATION = props.intro?.glideDurationMs ?? 720;

  container.innerHTML = "";

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reducedMotion = reducedMotionQuery.matches;

  const createLogoMarkup = () => `
    <span class="bs3d-logo">
      <span class="bs3d-logo-primary">${escapeHtml(brandPrimary)}</span>
      ${brandSecondary ? `<span class="bs3d-logo-secondary">${escapeHtml(brandSecondary)}</span>` : ""}
    </span>
  `;

  // Off-screen height probe
  const probe = document.createElement("div");
  probe.className = "bs3d-probe";
  probe.setAttribute("aria-hidden", "true");
  container.appendChild(probe);

  // 1. Top bar
  let backLink = null;
  if (showChrome) {
    const topbar = document.createElement("header");
    topbar.className = "bs3d-topbar";
    topbar.innerHTML = `
      <a href="#enter" class="bs3d-box bs3d-lbl bs3d-topbar-left" data-cur="btn">${escapeHtml(topLeftLabel)}</a>
      ${createLogoMarkup()}
      <div class="bs3d-lbl bs3d-topbar-right">${escapeHtml(topRightLabel)}</div>
    `;
    backLink = topbar.querySelector(".bs3d-topbar-left");
    container.appendChild(topbar);
  }

  // 2. Category tabs
  let tabInd = null;
  const tabBtns = new Map();
  const highlightableTabs = new Set();
  if (tabs.length > 0) {
    const tabsNav = document.createElement("nav");
    tabsNav.className = "bs3d-tabs";
    tabsNav.setAttribute("aria-label", "Danh mục tính năng");
    tabInd = document.createElement("div");
    tabInd.className = "bs3d-tab-ind";
    tabInd.setAttribute("aria-hidden", "true");
    tabsNav.appendChild(tabInd);

    for (const tab of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bs3d-lbl bs3d-tab-btn";
      btn.textContent = tab.label;
      btn.dataset.category = tab.key;
      btn.dataset.cur = "btn";
      tabsNav.appendChild(btn);
      tabBtns.set(tab.key, btn);
      if (tab.highlightable !== false) {
        highlightableTabs.add(tab.key);
      }
    }
    container.appendChild(tabsNav);
  }

  // 3. 3D Shelf stage
  const shelf = document.createElement("section");
  shelf.className = "bs3d-shelf";
  shelf.setAttribute("aria-label", "Giá sách 3D tương tác");
  const stage = document.createElement("div");
  stage.className = "bs3d-stage";
  shelf.appendChild(stage);
  container.appendChild(shelf);

  const tapes = [];
  const lifts = new Float32Array(totalTapes);
  const preloadUrls = new Set();

  for (let copy = 0; copy < copies; copy++) {
    for (let i = 0; i < books.length; i++) {
      const v = copy * books.length + i;
      const book = books[i];

      const el = document.createElement("div");
      el.className = "bs3d-tape";
      el.dataset.v = String(v);
      el.dataset.bookId = book.id;

      const sp = document.createElement("div");
      sp.className = "bs3d-face bs3d-sp";
      const spUrl = applyFaceMedia(sp, book.spine, book, "spine", preloadUrls);

      const cv = document.createElement("div");
      cv.className = "bs3d-face bs3d-cv";
      const cvUrl = applyFaceMedia(cv, book.cover, book, "cover", preloadUrls);

      el.appendChild(sp);
      el.appendChild(cv);
      stage.appendChild(el);

      tapes.push({
        v,
        book,
        el,
        sp,
        cv,
        spUrl,
        cvUrl,
        lastVis: null,
        lastZ: -1,
        lastSpShade: "",
        lastCvShade: "",
        lastShadow: false,
        lastTransform: "",
      });
    }
  }

  // Preload & pre-decode image URLs off-main-thread
  const preloaders = [];
  preloadUrls.forEach((url) => {
    const img = new Image();
    img.decoding = "async";
    img.onerror = () => {
      for (const t of tapes) {
        if (t.spUrl === url) t.sp.classList.add("is-broken");
        if (t.cvUrl === url) t.cv.classList.add("is-broken");
      }
    };
    img.src = url;
    if (typeof img.decode === "function") {
      img.decode().catch(() => {});
    }
    preloaders.push(img);
  });

  // 4. Play / Open ring
  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "bs3d-play-ring";
  playBtn.setAttribute("aria-label", "Mở chi tiết mục đang chọn");
  playBtn.dataset.cur = "btn";
  playBtn.innerHTML = `
    <svg viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      <polygon points="2,1 11,6 2,11" />
    </svg>
  `;
  container.appendChild(playBtn);

  // 5. Caption
  const caption = document.createElement("div");
  caption.className = "bs3d-caption";
  caption.setAttribute("aria-live", "polite");
  caption.innerHTML = `
    <div class="bs3d-cap-line bs3d-cap-title"><span></span></div>
    <div class="bs3d-cap-line bs3d-lbl bs3d-cap-sub"><span></span></div>
    <div class="bs3d-cap-line bs3d-cap-year"><span></span></div>
  `;
  const capTitleLine = caption.querySelector(".bs3d-cap-title");
  const capSubLine = caption.querySelector(".bs3d-cap-sub");
  const capYearLine = caption.querySelector(".bs3d-cap-year");
  container.appendChild(caption);

  // 6. Arrows
  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "bs3d-arrow bs3d-arrow-prev";
  prevBtn.setAttribute("aria-label", "Mục trước");
  prevBtn.dataset.cur = "btn";
  prevBtn.innerHTML = `
    <svg width="18" height="10" viewBox="0 0 18 10" fill="none" aria-hidden="true">
      <path d="M5 1L1 5L5 9M1 5H17" stroke="currentColor" stroke-width="1.2" />
    </svg>
  `;

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "bs3d-arrow bs3d-arrow-next";
  nextBtn.setAttribute("aria-label", "Mục tiếp theo");
  nextBtn.dataset.cur = "btn";
  nextBtn.innerHTML = `
    <svg width="18" height="10" viewBox="0 0 18 10" fill="none" aria-hidden="true">
      <path d="M13 1L17 5L13 9M17 5H1" stroke="currentColor" stroke-width="1.2" />
    </svg>
  `;
  container.appendChild(prevBtn);
  container.appendChild(nextBtn);

  // 7. Footer + share toast
  let shareLinks = [];
  const toastMask = document.createElement("div");
  toastMask.className = "bs3d-toast-mask";
  toastMask.setAttribute("aria-live", "polite");
  const toastEl = document.createElement("div");
  toastEl.className = "bs3d-lbl bs3d-toast";
  toastMask.appendChild(toastEl);

  if (showChrome) {
    const footer = document.createElement("footer");
    footer.className = "bs3d-footer bs3d-lbl";
    footer.innerHTML = `
      <div>${escapeHtml(footerLeft)}</div>
      <div class="bs3d-footer-links">
        <a href="#copy-link" class="bs3d-footer-link" data-share="LINK" data-cur="btn">${escapeHtml(footerRightLabel)}</a>
      </div>
    `;
    shareLinks = Array.from(footer.querySelectorAll("[data-share]"));
    container.appendChild(footer);
    container.appendChild(toastMask);
  }

  // Paper grain
  if (showPaperGrain) {
    const grain = document.createElement("div");
    grain.className = "bs3d-grain";
    grain.style.backgroundImage = PAPER_GRAIN_SVG;
    grain.setAttribute("aria-hidden", "true");
    container.appendChild(grain);
  }

  // 8. Detail sheet dialog with SVG ink-blot reveal
  const detail = document.createElement("div");
  detail.className = "bs3d-detail";
  detail.setAttribute("role", "dialog");
  detail.setAttribute("aria-modal", "true");
  detail.setAttribute("aria-hidden", "true");
  detail.setAttribute("aria-labelledby", `bs3d-title-${uid}`);

  detail.innerHTML = `
    <button type="button" class="bs3d-box bs3d-lbl bs3d-detail-close" data-cur="btn">${escapeHtml(closeButtonLabel)}</button>
    <div class="bs3d-detail-band" aria-hidden="true">${createLogoMarkup()}</div>
    <div class="bs3d-detail-grid">
      <div class="bs3d-detail-copy">
        <div class="bs3d-d-mask"><div class="bs3d-d-mask-in bs3d-lbl bs3d-detail-sub"></div></div>
        <div class="bs3d-d-mask"><h1 id="bs3d-title-${uid}" class="bs3d-d-mask-in bs3d-detail-title"></h1></div>
        <div class="bs3d-d-mask"><div class="bs3d-d-mask-in bs3d-lbl bs3d-detail-meta"></div></div>
        <div class="bs3d-d-mask"><p class="bs3d-d-mask-in bs3d-detail-synopsis"></p></div>
        <div class="bs3d-d-mask"><p class="bs3d-d-mask-in bs3d-detail-credit"></p></div>
        <div class="bs3d-d-mask">
          <div class="bs3d-d-mask-in">
            <button type="button" class="bs3d-lbl bs3d-detail-watch" data-cur="btn">${escapeHtml(watchButtonLabel)}</button>
          </div>
        </div>
      </div>
      <div class="bs3d-detail-poster-col">
        <div class="bs3d-detail-poster-wrap"></div>
      </div>
    </div>
  `;

  const posterWrap = detail.querySelector(".bs3d-detail-poster-wrap");
  const posterSvg = document.createElementNS(SVG_NS, "svg");
  posterSvg.setAttribute("class", "bs3d-detail-poster-svg");
  posterSvg.setAttribute("viewBox", "0 0 474 900");
  posterSvg.setAttribute("aria-hidden", "true");

  const defs = document.createElementNS(SVG_NS, "defs");

  const clipPath = document.createElementNS(SVG_NS, "clipPath");
  clipPath.setAttribute("id", clipId);
  const clipRect = document.createElementNS(SVG_NS, "rect");
  clipRect.setAttribute("x", "0");
  clipRect.setAttribute("y", "0");
  clipRect.setAttribute("width", "474");
  clipRect.setAttribute("height", "900");
  clipRect.setAttribute("rx", "4");
  clipPath.appendChild(clipRect);
  defs.appendChild(clipPath);

  const inkFilter = document.createElementNS(SVG_NS, "filter");
  inkFilter.setAttribute("id", filterId);
  inkFilter.setAttribute("x", "-40%");
  inkFilter.setAttribute("y", "-40%");
  inkFilter.setAttribute("width", "180%");
  inkFilter.setAttribute("height", "180%");

  const turb = document.createElementNS(SVG_NS, "feTurbulence");
  turb.setAttribute("type", "fractalNoise");
  turb.setAttribute("baseFrequency", "0.011");
  turb.setAttribute("numOctaves", "3");
  turb.setAttribute("seed", "7");
  turb.setAttribute("result", "noise");

  const disp = document.createElementNS(SVG_NS, "feDisplacementMap");
  disp.setAttribute("in", "SourceGraphic");
  disp.setAttribute("in2", "noise");
  disp.setAttribute("scale", "120");
  disp.setAttribute("xChannelSelector", "R");
  disp.setAttribute("yChannelSelector", "G");

  inkFilter.appendChild(turb);
  inkFilter.appendChild(disp);
  defs.appendChild(inkFilter);

  const inkMask = document.createElementNS(SVG_NS, "mask");
  inkMask.setAttribute("id", maskId);
  inkMask.setAttribute("maskUnits", "userSpaceOnUse");
  inkMask.setAttribute("x", "-200");
  inkMask.setAttribute("y", "-200");
  inkMask.setAttribute("width", "874");
  inkMask.setAttribute("height", "1300");

  const blobGroup = document.createElementNS(SVG_NS, "g");
  blobGroup.setAttribute("filter", `url(#${filterId})`);

  const blobCircles = INK_BLOBS.map((b) => {
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", String(b.cx));
    circle.setAttribute("cy", String(b.cy));
    circle.setAttribute("r", "0");
    circle.setAttribute("fill", "#ffffff");
    blobGroup.appendChild(circle);
    return circle;
  });

  inkMask.appendChild(blobGroup);
  defs.appendChild(inkMask);
  posterSvg.appendChild(defs);

  const maskedG = document.createElementNS(SVG_NS, "g");
  maskedG.setAttribute("mask", `url(#${maskId})`);
  const clippedG = document.createElementNS(SVG_NS, "g");
  clippedG.setAttribute("clip-path", `url(#${clipId})`);

  const posterImg = document.createElementNS(SVG_NS, "image");
  posterImg.setAttribute("preserveAspectRatio", "none");

  // Themed poster vector group inside ink-blot mask
  const themedPosterG = document.createElementNS(SVG_NS, "g");
  themedPosterG.style.display = "none";
  const themedBg = document.createElementNS(SVG_NS, "rect");
  themedBg.setAttribute("width", "474");
  themedBg.setAttribute("height", "900");
  const themedKicker = document.createElementNS(SVG_NS, "text");
  themedKicker.setAttribute("x", "40");
  themedKicker.setAttribute("y", "82");
  themedKicker.setAttribute("font-size", "18");
  themedKicker.setAttribute("font-weight", "600");
  themedKicker.setAttribute("letter-spacing", "3");
  const themedTitle = document.createElementNS(SVG_NS, "text");
  themedTitle.setAttribute("x", "40");
  themedTitle.setAttribute("y", "142");
  themedTitle.setAttribute("font-size", "38");
  themedTitle.setAttribute("font-family", "var(--bs-serif), Georgia, serif");
  const themedArt = document.createElementNS(SVG_NS, "image");
  themedArt.setAttribute("x", "40");
  themedArt.setAttribute("y", "235");
  themedArt.setAttribute("width", "394");
  themedArt.setAttribute("height", "525");
  themedArt.setAttribute("preserveAspectRatio", "xMidYMid slice");
  const themedArtFrame = document.createElementNS(SVG_NS, "rect");
  themedArtFrame.setAttribute("x", "40");
  themedArtFrame.setAttribute("y", "235");
  themedArtFrame.setAttribute("width", "394");
  themedArtFrame.setAttribute("height", "525");
  themedArtFrame.setAttribute("fill", "none");
  themedArtFrame.setAttribute("stroke-opacity", "0.38");
  themedArtFrame.setAttribute("stroke-width", "1.5");
  const themedFoot = document.createElementNS(SVG_NS, "text");
  themedFoot.setAttribute("x", "40");
  themedFoot.setAttribute("y", "840");
  themedFoot.setAttribute("font-size", "18");
  themedFoot.setAttribute("font-weight", "600");
  themedFoot.setAttribute("letter-spacing", "3");

  themedPosterG.appendChild(themedBg);
  themedPosterG.appendChild(themedKicker);
  themedPosterG.appendChild(themedTitle);
  themedPosterG.appendChild(themedArt);
  themedPosterG.appendChild(themedArtFrame);
  themedPosterG.appendChild(themedFoot);

  clippedG.appendChild(posterImg);
  clippedG.appendChild(themedPosterG);
  maskedG.appendChild(clippedG);
  posterSvg.appendChild(maskedG);
  posterWrap.appendChild(posterSvg);

  const detailCloseBtn = detail.querySelector(".bs3d-detail-close");
  const detailSubEl = detail.querySelector(".bs3d-detail-sub");
  const detailTitleEl = detail.querySelector(".bs3d-detail-title");
  const detailMetaEl = detail.querySelector(".bs3d-detail-meta");
  const detailSynopsisEl = detail.querySelector(".bs3d-detail-synopsis");
  const detailCreditEl = detail.querySelector(".bs3d-detail-credit");
  const detailWatchBtn = detail.querySelector(".bs3d-detail-watch");
  const detailMaskItems = Array.from(detail.querySelectorAll(".bs3d-d-mask-in"));
  container.appendChild(detail);

  // 9. Intro blurred curtain
  const runIntro = introEnabled && !reducedMotion;
  const introCurtain = document.createElement("div");
  introCurtain.className = "bs3d-intro-curtain";
  introCurtain.innerHTML = `
    <div class="bs3d-intro-mask">
      <div class="bs3d-intro-title">${escapeHtml(introTitle)}</div>
    </div>
  `;
  const introTitleEl = introCurtain.querySelector(".bs3d-intro-title");
  if (!runIntro) {
    introCurtain.style.display = "none";
    introCurtain.setAttribute("aria-hidden", "true");
  }
  container.appendChild(introCurtain);

  // 10. Custom cursor
  const cursorEl = document.createElement("div");
  cursorEl.className = "bs3d-cursor";
  cursorEl.setAttribute("aria-hidden", "true");
  cursorEl.style.transform = "translate3d(-200px, -200px, 0)";
  cursorEl.innerHTML = `
    <div class="bs3d-cur-ring"></div>
    <div class="bs3d-cur-dot"></div>
    <div class="bs3d-cur-lbl"><span>${escapeHtml(cursorOpenTop)}</span><span>${escapeHtml(cursorOpenBottom)}</span></div>
  `;
  if (showCustomCursor) {
    container.appendChild(cursorEl);
  }

  // ── Engine State ──
  let H = 360;
  let ws = 60;
  let d = 190;
  let gap = 11;
  let W = window.innerWidth;
  let VH = window.innerHeight;
  let shelfCy = VH / 2;

  const targetStartS = initialIndex + middleCopy * books.length;
  let s = targetStartS;
  let T = s;
  let active = initialIndex;
  let hover = -1;
  let hoverBtn = false;

  let isIntro = runIntro;
  let entrancePhase = runIntro ? "waiting" : "done";
  let entranceStart = 0;
  let captionRevealed = !runIntro;
  let introHoldTimer = null;
  let introTitleAnim = null;
  let introCurtainAnim = null;

  let hasPointer = false;
  let mx = -200;
  let my = -200;
  let cx = -200;
  let cy = -200;
  let tiltX = 0;
  let tiltY = 0;
  let onCover = false;

  let isOpen = false;
  let isClosing = false;
  let externalModalOpen = false;
  let inkRunning = false;
  let inkStart = 0;
  let detailSheetAnim = null;
  let detailTextAnims = [];

  let isPointerDown = false;
  let isDragging = false;
  let dragPointerId = -1;
  let dragStartX = 0;
  let dragT0 = s;
  let suppressClickUntil = 0;
  let wheelTimer = null;
  let toastTimer = null;
  let toastAnim = null;

  const updateCategoryIndicator = (category, immediate = false) => {
    if (!tabInd || tabBtns.size === 0) return;
    const isHighlightable = highlightableTabs.has(category);
    const activeTab = isHighlightable ? tabBtns.get(category) : undefined;
    tabBtns.forEach((btn, key) => {
      btn.classList.toggle("is-active", isHighlightable && key === category);
    });
    if (!activeTab) return;
    if (immediate) {
      tabInd.style.transition = "none";
    }
    tabInd.style.width = `${activeTab.offsetWidth}px`;
    tabInd.style.transform = `translateX(${activeTab.offsetLeft}px)`;
    if (immediate) {
      void tabInd.offsetWidth;
      tabInd.style.transition = "";
    }
  };

  const measure = (immediateTabs = false) => {
    W = window.innerWidth;
    VH = window.innerHeight;
    const measuredH = probe.getBoundingClientRect().height;
    H = measuredH > 40 ? measuredH : Math.min(VH * 0.46, W * 0.31);
    ws = (H * 142) / 840;
    d = (H * 474) / 900;
    gap = H * 0.03;

    stage.style.setProperty("--ws", `${ws}px`);
    stage.style.setProperty("--d", `${d}px`);

    const shelfRect = shelf.getBoundingClientRect();
    shelfCy = shelfRect.top + shelfRect.height / 2;

    playBtn.style.left = `${W / 2 - 0.5 * d - 6}px`;
    playBtn.style.top = `${shelfCy + 0.36 * H}px`;

    updateCategoryIndicator(books[active].category, immediateTabs);
  };

  const swapLine = (lineEl, text, dir) => {
    if (reducedMotion) {
      lineEl.innerHTML = "";
      const span = document.createElement("span");
      span.textContent = text;
      lineEl.appendChild(span);
      return;
    }

    const existing = Array.from(lineEl.children);
    for (const oldSpan of existing) {
      if (oldSpan.dataset.leaving === "1") continue;
      oldSpan.dataset.leaving = "1";
      const currentTransform = getComputedStyle(oldSpan).transform;
      const fromTransform =
        currentTransform && currentTransform !== "none" ? currentTransform : "translateY(0%)";
      const outAnim = oldSpan.animate(
        [{ transform: fromTransform }, { transform: `translateY(${-dir * 105}%)` }],
        {
          duration: 650,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          fill: "both",
        }
      );
      outAnim.onfinish = () => oldSpan.remove();
    }

    const nextSpan = document.createElement("span");
    nextSpan.textContent = text;
    lineEl.appendChild(nextSpan);
    nextSpan.animate(
      [{ transform: `translateY(${dir * 105}%)` }, { transform: "translateY(0%)" }],
      {
        duration: 650,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        fill: "both",
      }
    );
  };

  const setActive = (idx, dir, immediate = false) => {
    active = idx;
    const book = books[idx];
    const subText = book.subtitle ?? "";
    const badgeText = book.yearOrBadge !== undefined ? String(book.yearOrBadge) : "";
    if (immediate) {
      capTitleLine.firstElementChild.textContent = book.title;
      capSubLine.firstElementChild.textContent = subText;
      capYearLine.firstElementChild.textContent = badgeText;
      updateCategoryIndicator(book.category, true);
    } else {
      swapLine(capTitleLine, book.title, dir);
      swapLine(capSubLine, subText, dir);
      swapLine(capYearLine, badgeText, dir);
      updateCategoryIndicator(book.category, false);
      callbacksRef.current.onBookChange?.(book, idx);
    }
  };

  setActive(active, 1, true);

  const revealCaption = () => {
    if (captionRevealed) return;
    captionRevealed = true;
    const spans = [
      capTitleLine.firstElementChild,
      capSubLine.firstElementChild,
      capYearLine.firstElementChild,
    ];
    spans.forEach((span, idx) => {
      if (!span) return;
      span.style.transform = "";
      span.animate([{ transform: "translateY(110%)" }, { transform: "translateY(0%)" }], {
        duration: 650,
        delay: idx * 70,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        fill: "both",
      });
    });
  };

  // Intro choreography: blurred curtain -> upward lift -> right-to-left cascade
  if (runIntro) {
    [capTitleLine.firstElementChild, capSubLine.firstElementChild, capYearLine.firstElementChild].forEach(
      (el) => {
        if (el instanceof HTMLElement) {
          el.style.transform = "translateY(110%)";
        }
      }
    );

    introTitleAnim = introTitleEl.animate(
      [{ transform: "translateY(110%)" }, { transform: "translateY(0%)" }],
      {
        duration: 650,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        fill: "both",
      }
    );

    introHoldTimer = window.setTimeout(() => {
      introHoldTimer = null;
      introCurtainAnim = introCurtain.animate(
        [
          { transform: "translate3d(0, 0%, 0)" },
          { transform: "translate3d(0, -100%, 0)" },
        ],
        {
          duration: introLiftMs,
          easing: "cubic-bezier(0.76, 0, 0.18, 1)",
          fill: "both",
        }
      );
      introCurtainAnim.onfinish = () => {
        introCurtain.style.display = "none";
        introCurtain.style.pointerEvents = "none";
        introCurtain.setAttribute("aria-hidden", "true");
        introCurtainAnim?.cancel();
        introCurtainAnim = null;
        isIntro = false;
        window.requestAnimationFrame(() => {
          if (entrancePhase === "waiting") {
            entrancePhase = "running";
            entranceStart = performance.now();
          }
        });
      };
    }, introHoldMs);
  }

  const finishEntranceEarly = () => {
    if (entrancePhase === "running") {
      entrancePhase = "done";
      revealCaption();
    }
  };

  const getActiveCoverRect = () => {
    let bestTape = tapes[targetStartS % totalTapes];
    let bestDist = Infinity;
    for (const t of tapes) {
      let r = (((t.v - s) % totalTapes) + totalTapes) % totalTapes;
      if (r > totalTapes / 2) r -= totalTapes;
      if (Math.abs(r) < bestDist) {
        bestDist = Math.abs(r);
        bestTape = t;
      }
    }
    return bestTape.cv.getBoundingClientRect();
  };

  const setTapeVis = (t, vis) => {
    if (t.lastVis !== vis) {
      t.lastVis = vis;
      t.el.style.visibility = vis ? "visible" : "hidden";
    }
  };

  const renderTapes = (dt, now) => {
    const liftEase = reducedMotion ? 1 : 1 - Math.exp(-12 * dt);

    const step = Math.max(1, ws + gap);
    const extraHalf = (d - ws + 1.6 * gap) * 0.5;
    const visHalf = Math.max(1, Math.ceil((W / 2 - extraHalf + ws * 0.5) / step));
    const rMin = -visHalf;
    const maxSlot = visHalf * 2;
    const travelDist = W + 1.15 * d;
    const cullLimit = W / 2 + 1.5 * d;
    const offscreenWarmX = W / 2 + 1.35 * d;

    if (entrancePhase === "running") {
      const elapsed = now - entranceStart;
      if (!captionRevealed && elapsed >= visHalf * ENTRANCE_STAGGER + ENTRANCE_DURATION * 0.45) {
        revealCaption();
      }
      if (elapsed >= maxSlot * ENTRANCE_STAGGER + ENTRANCE_DURATION) {
        entrancePhase = "done";
        revealCaption();
      }
    }

    for (let idx = 0; idx < tapes.length; idx++) {
      const t = tapes[idx];
      let r = (((t.v - s) % totalTapes) + totalTapes) % totalTapes;
      if (r > totalTapes / 2) r -= totalTapes;

      const xFinal = r * (ws + gap) + (d - ws + 1.6 * gap) * spacingB(r);

      if (Math.abs(xFinal) > cullLimit) {
        setTapeVis(t, false);
        continue;
      }

      let x = xFinal;
      if (entrancePhase === "waiting") {
        if (r < rMin || r > visHalf) {
          setTapeVis(t, false);
          continue;
        }
        x = offscreenWarmX;
      } else if (entrancePhase === "running") {
        if (r < rMin || r > visHalf) {
          setTapeVis(t, false);
          continue;
        }
        const slotIdx = Math.round(r - rMin);
        const local = now - entranceStart - slotIdx * ENTRANCE_STAGGER;
        if (local <= 0) {
          x = offscreenWarmX;
        } else {
          const p = Math.min(1, local / ENTRANCE_DURATION);
          const inv = 1 - p;
          const eased = 1 - inv * inv * inv * inv;
          x = xFinal + travelDist * (1 - eased);
          if (x > offscreenWarmX) x = offscreenWarmX;
        }
      }

      setTapeVis(t, true);

      const absR = Math.abs(r);
      const o = smoothstep(Math.max(0, 1 - absR));

      const liftTarget =
        entrancePhase === "done" && !isOpen && !isDragging && hover === t.v && absR > 0.5 ? 1 : 0;
      lifts[idx] += (liftTarget - lifts[idx]) * liftEase;
      if (Math.abs(liftTarget - lifts[idx]) < 1e-4) lifts[idx] = liftTarget;

      const ry = -90 * o + tiltY * o;
      const rx = tiltX * o;
      const rz = -4.5 * o;
      const z = o * 0.2 * H;
      const y = -o * 0.025 * H - lifts[idx] * 0.045 * H;

      const nextTransform =
        o === 0 && lifts[idx] === 0
          ? `translate3d(${x.toFixed(1)}px, 0px, 0px)`
          : `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, ${z.toFixed(1)}px) rotateZ(${rz.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;

      if (t.lastTransform !== nextTransform) {
        t.lastTransform = nextTransform;
        t.el.style.transform = nextTransform;
      }

      const nextZ = Math.round(100 - absR * 4);
      if (t.lastZ !== nextZ) {
        t.lastZ = nextZ;
        t.el.style.zIndex = String(nextZ);
      }

      const nextSpShade = (o * 0.55).toFixed(2);
      if (t.lastSpShade !== nextSpShade) {
        t.lastSpShade = nextSpShade;
        t.sp.style.setProperty("--shade", nextSpShade);
      }

      const nextCvShade = ((1 - o) * 0.5).toFixed(2);
      if (t.lastCvShade !== nextCvShade) {
        t.lastCvShade = nextCvShade;
        t.cv.style.setProperty("--shade", nextCvShade);
      }

      const nextShadow = o > 0.02;
      if (t.lastShadow !== nextShadow) {
        t.lastShadow = nextShadow;
        t.cv.classList.toggle("has-shadow", nextShadow);
      }
    }
  };

  const openDetail = () => {
    if (isOpen || isClosing) return;
    isOpen = true;
    hover = -1;
    onCover = false;

    T = Math.round(T);
    s = T;
    const idx = ((Math.round(s) % books.length) + books.length) % books.length;
    if (idx !== active) {
      setActive(idx, 1, true);
    }

    renderTapes(0, performance.now());
    const book = books[active];
    const coverRect = getActiveCoverRect();

    detailSubEl.textContent = book.subtitle ?? "";
    detailTitleEl.textContent = book.title;
    detailMetaEl.textContent = book.meta ?? String(book.yearOrBadge ?? "");
    detailSynopsisEl.textContent = book.synopsis;
    detailCreditEl.textContent = book.credit ?? "";
    detailCreditEl.style.display = book.credit ? "" : "none";

    // Populate detail SVG poster for sprite, direct image, or theme-synced book cover
    const cover = book.cover;
    if (cover.type === "sprite") {
      posterImg.style.display = "";
      themedPosterG.style.display = "none";
      posterImg.setAttribute("href", cover.url);
      posterImg.setAttribute("preserveAspectRatio", "none");
      posterImg.setAttribute("x", String((-cover.x * 474) / cover.w));
      posterImg.setAttribute("y", String((-cover.y * 900) / cover.h));
      posterImg.setAttribute("width", String((cover.sheetWidth * 474) / cover.w));
      posterImg.setAttribute("height", String((cover.sheetHeight * 900) / cover.h));
    } else if (cover.type === "image") {
      posterImg.style.display = "";
      themedPosterG.style.display = "none";
      posterImg.setAttribute("href", cover.url);
      posterImg.setAttribute("preserveAspectRatio", "xMidYMid slice");
      posterImg.setAttribute("x", "0");
      posterImg.setAttribute("y", "0");
      posterImg.setAttribute("width", "474");
      posterImg.setAttribute("height", "900");
    } else {
      posterImg.style.display = "none";
      themedPosterG.style.display = "";
      themedBg.setAttribute("fill", cover.background);
      themedKicker.setAttribute("fill", cover.accentColor ?? cover.textColor);
      themedKicker.textContent = (cover.kicker ?? book.category).toUpperCase();
      themedTitle.setAttribute("fill", cover.textColor);
      setSvgTitleLines(themedTitle, book.title);
      themedArtFrame.setAttribute("stroke", cover.accentColor ?? cover.textColor);
      themedFoot.setAttribute("fill", cover.accentColor ?? cover.textColor);
      themedFoot.textContent = `${book.yearOrBadge ?? ""}  ${cover.badge ?? ""}`.trim().toUpperCase();
      if (cover.imageUrl) {
        themedArt.style.display = "";
        themedArt.setAttribute("href", cover.imageUrl);
        themedArtFrame.style.display = "";
      } else {
        themedArt.style.display = "none";
        themedArtFrame.style.display = "none";
      }
    }

    for (const c of blobCircles) c.setAttribute("r", "0");

    detailSheetAnim?.cancel();
    for (const a of detailTextAnims) a.cancel();
    detailTextAnims = [];

    const top = Math.max(0, coverRect.top);
    const right = Math.max(0, W - coverRect.right);
    const bottom = Math.max(0, VH - coverRect.bottom);
    const left = Math.max(0, coverRect.left);
    const ox = coverRect.left + coverRect.width / 2;
    const oy = coverRect.top + coverRect.height / 2;

    detail.scrollTop = 0;
    detail.style.visibility = "visible";
    detail.setAttribute("aria-hidden", "false");
    detail.style.transformOrigin = `${ox}px ${oy}px`;

    detailSheetAnim = detail.animate(
      [
        {
          clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round 3px)`,
          transform: "rotate(-4.5deg)",
        },
        {
          clipPath: "inset(0px 0px 0px 0px round 0px)",
          transform: "rotate(0deg)",
        },
      ],
      {
        duration: reducedMotion ? 1 : 1050,
        easing: "cubic-bezier(0.76, 0, 0.18, 1)",
        fill: "both",
      }
    );

    detailTextAnims = detailMaskItems.map((el, i) =>
      el.animate([{ transform: "translateY(110%)" }, { transform: "translateY(0%)" }], {
        duration: reducedMotion ? 1 : 900,
        delay: reducedMotion ? 0 : 620 + i * 75,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        fill: "both",
      })
    );

    inkStart = performance.now() + (reducedMotion ? -5000 : 520);
    inkRunning = true;

    callbacksRef.current.onOpenBook?.(book, active);
    detailCloseBtn.focus({ preventScroll: true });
  };

  const closeDetail = () => {
    if (!isOpen || isClosing) return;
    isClosing = true;
    inkRunning = false;

    const coverRect = getActiveCoverRect();
    const top = Math.max(0, coverRect.top);
    const right = Math.max(0, W - coverRect.right);
    const bottom = Math.max(0, VH - coverRect.bottom);
    const left = Math.max(0, coverRect.left);
    const ox = coverRect.left + coverRect.width / 2;
    const oy = coverRect.top + coverRect.height / 2;

    detailSheetAnim?.cancel();
    detail.style.transformOrigin = `${ox}px ${oy}px`;

    detailSheetAnim = detail.animate(
      [
        {
          clipPath: "inset(0px 0px 0px 0px round 0px)",
          transform: "rotate(0deg)",
        },
        {
          clipPath: `inset(${top}px ${right}px ${bottom}px ${left}px round 3px)`,
          transform: "rotate(-4.5deg)",
        },
      ],
      {
        duration: reducedMotion ? 1 : 850,
        easing: "cubic-bezier(0.76, 0, 0.18, 1)",
        fill: "both",
      }
    );

    detailSheetAnim.onfinish = () => {
      detail.style.visibility = "hidden";
      detail.setAttribute("aria-hidden", "true");
      detailSheetAnim?.cancel();
      detailSheetAnim = null;
      for (const a of detailTextAnims) a.cancel();
      detailTextAnims = [];
      isOpen = false;
      isClosing = false;
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    };
  };

  const jumpToBookIndex = (targetIdx) => {
    const normalized = ((targetIdx % books.length) + books.length) % books.length;
    const curIdx = ((Math.round(T) % books.length) + books.length) % books.length;
    let delta = normalized - curIdx;
    if (delta > books.length / 2) delta -= books.length;
    if (delta < -books.length / 2) delta += books.length;
    T = Math.round(T) + delta;
  };

  const showShareToast = (message) => {
    toastEl.textContent = message;
    toastAnim?.cancel();
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastAnim = toastEl.animate(
      [{ transform: "translateY(120%)" }, { transform: "translateY(0%)" }],
      {
        duration: reducedMotion ? 1 : 380,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        fill: "both",
      }
    );
    toastTimer = window.setTimeout(() => {
      toastAnim = toastEl.animate(
        [{ transform: "translateY(0%)" }, { transform: "translateY(120%)" }],
        {
          duration: reducedMotion ? 1 : 380,
          easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
          fill: "both",
        }
      );
      toastTimer = null;
    }, 2200);
  };

  // ── Listeners ──
  const tapeCleanups = [];
  for (const t of tapes) {
    const enter = () => {
      hover = t.v;
    };
    const leave = () => {
      if (hover === t.v) hover = -1;
    };
    const click = () => {
      if (isIntro || isOpen || externalModalOpen || performance.now() < suppressClickUntil) return;
      finishEntranceEarly();
      let r = (((t.v - s) % totalTapes) + totalTapes) % totalTapes;
      if (r > totalTapes / 2) r -= totalTapes;
      if (Math.abs(r) < 0.5) {
        openDetail();
      } else {
        T = Math.round(T + r);
      }
    };
    t.el.addEventListener("pointerenter", enter);
    t.el.addEventListener("pointerleave", leave);
    t.el.addEventListener("click", click);
    tapeCleanups.push(() => {
      t.el.removeEventListener("pointerenter", enter);
      t.el.removeEventListener("pointerleave", leave);
      t.el.removeEventListener("click", click);
    });
  }

  const tabCleanups = [];
  for (const tab of tabs) {
    const btn = tabBtns.get(tab.key);
    if (!btn) continue;
    const handler = () => {
      if (isIntro || isOpen || externalModalOpen) return;
      finishEntranceEarly();
      jumpToBookIndex(tab.targetIndex);
    };
    btn.addEventListener("click", handler);
    tabCleanups.push(() => btn.removeEventListener("click", handler));
  }

  const onPrevClick = () => {
    if (!isIntro && !isOpen && !externalModalOpen) {
      finishEntranceEarly();
      T = Math.round(T) - 1;
    }
  };
  const onNextClick = () => {
    if (!isIntro && !isOpen && !externalModalOpen) {
      finishEntranceEarly();
      T = Math.round(T) + 1;
    }
  };
  const onPlayRingClick = () => {
    if (!isIntro && !isOpen && !externalModalOpen) {
      finishEntranceEarly();
      openDetail();
    }
  };
  const onBackClick = (e) => {
    e.preventDefault();
    if (callbacksRef.current.onBackClick) {
      callbacksRef.current.onBackClick();
      return;
    }
    if (isOpen) {
      closeDetail();
      return;
    }
    jumpToBookIndex(initialIndex);
  };
  const onDetailCloseClick = () => closeDetail();
  const onWatchClick = () => {
    if (!isOpen) return;
    callbacksRef.current.onWatchBook?.(books[active], active);
  };

  prevBtn.addEventListener("click", onPrevClick);
  nextBtn.addEventListener("click", onNextClick);
  playBtn.addEventListener("click", onPlayRingClick);
  backLink?.addEventListener("click", onBackClick);
  detailCloseBtn.addEventListener("click", onDetailCloseClick);
  detailWatchBtn.addEventListener("click", onWatchClick);

  const shareCleanups = [];
  for (const link of shareLinks) {
    const handler = (e) => {
      e.preventDefault();
      const book = books[active];
      const shareUrl = typeof window !== "undefined" ? window.location.href : "";
      const citation = `${book.title} — Virtual Study Room${shareUrl ? ` (${shareUrl})` : ""}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(citation).catch(() => {});
      }
      showShareToast("ĐÃ SAO CHÉP LIÊN KẾT GIỚI THIỆU");
    };
    link.addEventListener("click", handler);
    shareCleanups.push(() => link.removeEventListener("click", handler));
  }

  const onShelfPointerDown = (e) => {
    if (isIntro || isOpen || externalModalOpen || e.button !== 0) return;
    finishEntranceEarly();
    isPointerDown = true;
    isDragging = false;
    dragPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragT0 = T;
  };

  const onWindowPointerMove = (e) => {
    mx = e.clientX;
    my = e.clientY;
    if (!hasPointer) {
      hasPointer = true;
      cx = mx;
      cy = my;
    }
    const target = e.target;
    hoverBtn = Boolean(target?.closest && target.closest('button, a, input, [data-cur="btn"]'));

    if (isPointerDown && e.pointerId === dragPointerId) {
      const dx = e.clientX - dragStartX;
      if (!isDragging && Math.abs(dx) > 5) {
        isDragging = true;
        try {
          shelf.setPointerCapture(dragPointerId);
        } catch {
          // Ignore synthetic pointer errors
        }
      }
      if (isDragging) {
        T = dragT0 - dx / (ws + gap);
      }
    }
  };

  const onWindowPointerUp = (e) => {
    if (!isPointerDown || e.pointerId !== dragPointerId) return;
    if (isDragging) {
      T = Math.round(T);
      suppressClickUntil = performance.now() + 80;
      try {
        shelf.releasePointerCapture(dragPointerId);
      } catch {
        // Ignore
      }
    }
    isPointerDown = false;
    isDragging = false;
    dragPointerId = -1;
  };

  const onWindowPointerLeave = () => {
    hover = -1;
    hoverBtn = false;
    onCover = false;
  };

  const onWheel = (e) => {
    if (isIntro || isOpen || externalModalOpen) return;
    finishEntranceEarly();
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta === 0) return;
    e.preventDefault();
    T += (delta / (ws + gap)) * 0.5;
    if (wheelTimer !== null) window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => {
      T = Math.round(T);
      wheelTimer = null;
    }, 160);
  };

  const onKeyDown = (e) => {
    if (isIntro || externalModalOpen) return;

    if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      closeDetail();
      return;
    }

    if (isOpen) return;

    if (e.key === "ArrowLeft") {
      e.preventDefault();
      finishEntranceEarly();
      T = Math.round(T) - 1;
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      finishEntranceEarly();
      T = Math.round(T) + 1;
    } else if (
      e.key === "Enter" &&
      (document.activeElement === document.body || document.activeElement === null)
    ) {
      e.preventDefault();
      finishEntranceEarly();
      openDetail();
    }
  };

  const onResize = () => measure(true);
  const onReducedMotionChange = (e) => {
    reducedMotion = e.matches;
  };

  shelf.addEventListener("pointerdown", onShelfPointerDown);
  window.addEventListener("pointermove", onWindowPointerMove, { passive: true });
  window.addEventListener("pointerup", onWindowPointerUp);
  window.addEventListener("pointercancel", onWindowPointerUp);
  document.addEventListener("mouseleave", onWindowPointerLeave);
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("resize", onResize);
  reducedMotionQuery.addEventListener("change", onReducedMotionChange);

  measure(true);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => measure(true));
  }

  // ── Single requestAnimationFrame Loop ──
  let rafId = 0;
  let lastTime = performance.now();

  const frame = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (reducedMotion) {
      s = T;
    } else {
      const k = isDragging ? 18 : 5.2;
      s += (T - s) * (1 - Math.exp(-k * dt));
      if (Math.abs(T - s) < 1e-4) s = T;
    }

    const driftLimit = books.length * 4;
    if (Math.abs(s - targetStartS) > driftLimit) {
      const shift = Math.round((s - targetStartS) / books.length) * books.length;
      s -= shift;
      T -= shift;
      dragT0 -= shift;
    }

    const currentBookIdx = ((Math.round(s) % books.length) + books.length) % books.length;
    if (currentBookIdx !== active) {
      let dir = 1;
      if (Math.abs(T - s) > 1e-4) {
        dir = T - s > 0 ? 1 : -1;
      } else {
        let diff = currentBookIdx - active;
        if (diff > books.length / 2) diff -= books.length;
        if (diff < -books.length / 2) diff += books.length;
        dir = diff >= 0 ? 1 : -1;
      }
      setActive(currentBookIdx, dir, false);
    }

    onCover =
      hasPointer &&
      entrancePhase === "done" &&
      !isIntro &&
      !isOpen &&
      !externalModalOpen &&
      !hoverBtn &&
      Math.abs(T - s) < 0.3 &&
      Math.abs(mx - W / 2) <= 0.55 * d &&
      Math.abs(my - shelfCy) <= 0.55 * H;

    const targetTiltY = onCover
      ? ((mx - W / 2) / (0.55 * d)) * 9
      : hasPointer
      ? ((mx - W / 2) / W) * 5
      : 0;
    const targetTiltX = onCover ? -((my - shelfCy) / (H / 2)) * 6 : 0;

    const tiltEase = reducedMotion ? 1 : 1 - Math.exp(-7 * dt);
    tiltY += (targetTiltY - tiltY) * tiltEase;
    tiltX += (targetTiltX - tiltX) * tiltEase;

    renderTapes(dt, now);

    const playScale =
      entrancePhase !== "done" || isIntro || isOpen || externalModalOpen
        ? 0
        : smoothstep(Math.max(0, 1 - Math.abs(T - s) * 3));
    playBtn.style.transform = `scale(${playScale.toFixed(4)})`;
    playBtn.style.pointerEvents = playScale > 0.15 ? "auto" : "none";

    if (showCustomCursor && hasPointer) {
      const curEase = reducedMotion ? 1 : 1 - Math.exp(-16 * dt);
      cx += (mx - cx) * curEase;
      cy += (my - cy) * curEase;
      cursorEl.style.transform = `translate3d(${cx.toFixed(2)}px, ${cy.toFixed(2)}px, 0)`;

      let hoverIsNonActiveSpine = false;
      if (
        entrancePhase === "done" &&
        !isIntro &&
        !isOpen &&
        !externalModalOpen &&
        !onCover &&
        !hoverBtn &&
        hover !== -1
      ) {
        let hr = (((hover - s) % totalTapes) + totalTapes) % totalTapes;
        if (hr > totalTapes / 2) hr -= totalTapes;
        hoverIsNonActiveSpine = Math.abs(hr) > 0.5;
      }
      cursorEl.classList.toggle("open", onCover);
      cursorEl.classList.toggle("btn", !onCover && hoverBtn);
      cursorEl.classList.toggle("spine", hoverIsNonActiveSpine);
    }

    if (inkRunning) {
      const elapsed = now - inkStart;
      for (let i = 0; i < INK_BLOBS.length; i++) {
        const local = elapsed - INK_BLOBS[i].delay;
        const p = Math.max(0, Math.min(1, local / 1250));
        const eased = 1 - Math.pow(1 - p, 3);
        blobCircles[i].setAttribute("r", (eased * 720).toFixed(1));
      }
      if (elapsed >= 2400) inkRunning = false;
    }

    rafId = window.requestAnimationFrame(frame);
  };

  rafId = window.requestAnimationFrame(frame);

  return {
    goToIndex(index) {
      finishEntranceEarly();
      jumpToBookIndex(index);
    },
    closeDetail() {
      closeDetail();
    },
    setCursorInverted(inverted) {
      cursorEl.classList.toggle("inv", inverted);
    },
    setExternalModalOpen(open) {
      externalModalOpen = open;
    },
    destroy() {
      window.cancelAnimationFrame(rafId);
      if (introHoldTimer !== null) window.clearTimeout(introHoldTimer);
      if (wheelTimer !== null) window.clearTimeout(wheelTimer);
      if (toastTimer !== null) window.clearTimeout(toastTimer);
      introTitleAnim?.cancel();
      introCurtainAnim?.cancel();
      detailSheetAnim?.cancel();
      for (const a of detailTextAnims) a.cancel();
      toastAnim?.cancel();

      for (const fn of tapeCleanups) fn();
      for (const fn of tabCleanups) fn();
      for (const fn of shareCleanups) fn();

      prevBtn.removeEventListener("click", onPrevClick);
      nextBtn.removeEventListener("click", onNextClick);
      playBtn.removeEventListener("click", onPlayRingClick);
      backLink?.removeEventListener("click", onBackClick);
      detailCloseBtn.removeEventListener("click", onDetailCloseClick);
      detailWatchBtn.removeEventListener("click", onWatchClick);

      shelf.removeEventListener("pointerdown", onShelfPointerDown);
      window.removeEventListener("pointermove", onWindowPointerMove);
      window.removeEventListener("pointerup", onWindowPointerUp);
      window.removeEventListener("pointercancel", onWindowPointerUp);
      document.removeEventListener("mouseleave", onWindowPointerLeave);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      reducedMotionQuery.removeEventListener("change", onReducedMotionChange);
      preloaders.length = 0;
    },
  };
}

