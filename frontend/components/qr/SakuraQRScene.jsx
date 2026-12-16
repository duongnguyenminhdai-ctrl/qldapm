"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { QRCodeSVG } from "qrcode.react";
import { cn } from "@/lib/utils";
import { SAKURA_PALETTES } from "@/lib/sakuraPalettes";

const TREE_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261018_171945_1dc5b1e5-4084-4243-91fa-7685bc18c495.glb";

const PLINTH = 7;
const TILE_H = 0.34;
const QUIET = 2;
const TREE_H = 7.2;
const ISO_POLAR = THREE.MathUtils.degToRad(57);
const ISO_YAW = Math.PI * 0.75;

function rand(a = 0, b = 1) {
  return a + Math.random() * (b - a);
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutBack = (x) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

function extractQrMatrixFromSvg(svgEl) {
  if (!svgEl) return null;
  const vb = (svgEl.getAttribute("viewBox") || "").trim().split(/\s+/);
  const N = Number(vb[2]);
  if (!Number.isFinite(N) || N < 17) return null;
  const paths = svgEl.querySelectorAll("path");
  const fgPath = paths.length >= 2 ? paths[1].getAttribute("d") || "" : "";
  const grid = Array.from({ length: N }, () => new Uint8Array(N));
  const re = /M(\d+)[,\s]+(\d+)\s*h(\d+)/g;
  let match;
  while ((match = re.exec(fgPath)) !== null) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    const w = Number(match[3]);
    if (y >= 0 && y < N) {
      for (let c = x; c < x + w && c < N; c++) {
        grid[y][c] = 1;
      }
    }
  }
  return {
    size: N,
    isDark: (r, c) => r >= 0 && r < N && c >= 0 && c < N && grid[r][c] === 1,
  };
}

function makePetalGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(0.05, 0.02, 0.06, 0.07, 0.025, 0.1);
  s.lineTo(0, 0.088);
  s.lineTo(-0.025, 0.1);
  s.bezierCurveTo(-0.06, 0.07, -0.05, 0.02, 0, 0);
  const g = new THREE.ShapeGeometry(s, 6);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    p.setZ(i, x * x * 9 + (y - 0.05) * (y - 0.05) * 3);
  }
  g.translate(0, -0.05, 0);
  g.scale(1.25, 1.25, 1.25);
  g.computeVertexNormals();
  return g;
}

function createSoundEngine() {
  let ctx = null;
  let master = null;
  let windGain = null;
  let windFilter = null;
  let delay = null;
  let on = false;
  let timer = null;
  let disposed = false;
  const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

  function init() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    delay = ctx.createDelay(1.5);
    delay.delayTime.value = 0.34;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2600;
    delay.connect(lp);
    lp.connect(fb);
    fb.connect(delay);
    lp.connect(master);

    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.2;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 520;
    windGain = ctx.createGain();
    windGain.gain.value = 0.3;
    src.connect(windFilter).connect(windGain).connect(master);
    src.start();
    return true;
  }

  function chime(freq, when = 0, vol = 0.08) {
    if (!ctx || disposed) return;
    const t = ctx.currentTime + when;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    [
      [1, 1],
      [2.76, 0.22],
      [5.4, 0.06],
    ].forEach(([mult, amp]) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = freq * mult;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 3.3);
    });
    g.connect(master);
    g.connect(delay);
  }

  function loop() {
    if (!on || disposed) return;
    chime(notes[Math.floor(Math.random() * notes.length)], 0, rand(0.03, 0.07));
    if (Math.random() < 0.35) {
      chime(notes[Math.floor(Math.random() * notes.length)], rand(0.15, 0.4), rand(0.02, 0.05));
    }
    timer = setTimeout(loop, rand(1600, 4200));
  }

  return {
    toggle() {
      if (!ctx && !init()) return false;
      on = !on;
      if (on) {
        ctx.resume?.();
        master.gain.setTargetAtTime(0.85, ctx.currentTime, 0.5);
        loop();
      } else {
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
        clearTimeout(timer);
      }
      return on;
    },
    arp(up = true) {
      if (!on || !ctx || disposed) return;
      const seq = up ? [0, 2, 4, 5, 7] : [7, 5, 4, 2, 0];
      seq.forEach((k, i) => chime(notes[k], i * 0.085, 0.06));
    },
    wind(level) {
      if (!ctx || disposed) return;
      windGain.gain.setTargetAtTime(0.22 + level * 0.55, ctx.currentTime, 0.8);
      windFilter.frequency.setTargetAtTime(420 + level * 900, ctx.currentTime, 0.8);
    },
    dispose() {
      disposed = true;
      on = false;
      clearTimeout(timer);
      try {
        ctx?.close?.();
      } catch (_) {}
      ctx = null;
    },
  };
}

export function SakuraQRScene({
  url,
  initialQrOpen = false,
  initialPaletteIndex = 0,
  onPaletteChange,
  className = "",
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const uiRef = useRef(null);
  const qrSvgRef = useRef(null);
  const apiRef = useRef(null);

  const [loadPct, setLoadPct] = useState(12);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isQrMode, setIsQrMode] = useState(initialQrOpen);
  const [swatchesOpen, setSwatchesOpen] = useState(false);
  const [paletteIdx, setPaletteIdx] = useState(initialPaletteIndex);
  const [autoBloom, setAutoBloom] = useState(false);
  const [breeze, setBreeze] = useState(false);
  const [soundOn, setSoundOn] = useState(false);

  const safeUrl = (url && String(url).trim()) || "https://virtual-study-room.app";

  const rebuildFromSvg = useCallback((intro = false) => {
    const matrix = extractQrMatrixFromSvg(qrSvgRef.current);
    if (matrix && apiRef.current) {
      apiRef.current.buildGarden(matrix, intro);
    }
  }, []);

  // Re-build garden whenever URL changes (after scene is mounted)
  useEffect(() => {
    const id = requestAnimationFrame(() => rebuildFromSvg(false));
    return () => cancelAnimationFrame(id);
  }, [safeUrl, rebuildFromSvg]);

  // Main Three.js WebGL lifecycle
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    let disposed = false;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const LIGHT_TILE = new THREE.Color("#ece5e0");
    const LIGHT_TILE_QR = new THREE.Color("#faf6f4");
    const DARK_TILE = new THREE.Color("#bdb2ae");

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch (err) {
      console.warn("[SakuraQR] Không thể khởi tạo WebGL:", err);
      setIsLoaded(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.35;

    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
    camera.up.set(0, 0, -1);

    const hemi = new THREE.HemisphereLight(0xfff6f2, 0xe8cdc7, 1.25);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff0e9, 2.3);
    const SUN_ISO = new THREE.Vector3(5.5, 11, 6.5);
    const SUN_TOP = new THREE.Vector3(0.4, 14, 0.6);
    sun.position.copy(SUN_ISO);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, {
      left: -7.5,
      right: 7.5,
      top: 7.5,
      bottom: -7.5,
      near: 1,
      far: 40,
    });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    scene.add(sun);

    const fill = new THREE.DirectionalLight(0xffe2e8, 0.55);
    fill.position.set(-7, 4, -3);
    scene.add(fill);

    const world = new THREE.Group();
    scene.add(world);

    // Contact shadow under plinth
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = shadowCanvas.height = 256;
    const sg = shadowCanvas.getContext("2d");
    const grd = sg.createRadialGradient(128, 128, 10, 128, 128, 128);
    grd.addColorStop(0, "rgba(140,80,85,0.4)");
    grd.addColorStop(0.45, "rgba(140,80,85,0.14)");
    grd.addColorStop(1, "rgba(140,80,85,0)");
    sg.fillStyle = grd;
    sg.fillRect(0, 0, 256, 256);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    shadowTex.colorSpace = THREE.SRGBColorSpace;
    const groundBlobGeo = new THREE.PlaneGeometry(PLINTH * 1.9, PLINTH * 1.9);
    const groundBlobMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    const groundBlob = new THREE.Mesh(groundBlobGeo, groundBlobMat);
    groundBlob.rotation.x = -Math.PI / 2;
    groundBlob.position.y = -TILE_H - 0.02;
    world.add(groundBlob);

    const catcherGeo = new THREE.PlaneGeometry(60, 60);
    const catcherMat = new THREE.ShadowMaterial({ color: 0x8a4f55, opacity: 0.12 });
    const catcher = new THREE.Mesh(catcherGeo, catcherMat);
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = -TILE_H - 0.015;
    catcher.receiveShadow = true;
    world.add(catcher);

    const initPal = SAKURA_PALETTES[initialPaletteIndex] || SAKURA_PALETTES[0];
    const colorState = {
      index: initialPaletteIndex,
      tint: new THREE.Color(initPal.tint),
      deep: new THREE.Color(initPal.deep),
      tintTarget: new THREE.Color(initPal.tint),
      deepTarget: new THREE.Color(initPal.deep),
      amt: initialPaletteIndex === 0 ? 0 : 1,
      amtTarget: initialPaletteIndex === 0 ? 0 : 1,
      dirty: true,
    };

    const treeUniforms = {
      uTint: { value: colorState.tint },
      uAmt: { value: colorState.amt },
      uTime: { value: 0 },
      uWind: { value: 0.35 },
      uH: { value: TREE_H },
    };

    const clay = (opts) =>
      new THREE.MeshPhysicalMaterial(
        Object.assign(
          {
            roughness: 0.82,
            metalness: 0,
            sheen: 0.4,
            sheenRoughness: 0.8,
            sheenColor: new THREE.Color("#ffffff"),
          },
          opts
        )
      );

    const tileMat = clay({ color: 0xffffff, roughness: 0.9, sheen: 0.2 });
    const blockMat = clay({ color: 0xffffff, roughness: 0.85, sheen: 0.15 });
    const bladeMat = clay({ color: 0xffffff, roughness: 0.75 });
    const flowerMat = clay({ color: 0xffffff, roughness: 0.7 });
    const decalMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      transparent: true,
      side: THREE.DoubleSide,
    });
    const qrBackingGeo = new THREE.PlaneGeometry(PLINTH, PLINTH);
    const qrBackingMat = new THREE.MeshStandardMaterial({
      color: 0xf7f2f0,
      roughness: 0.95,
      transparent: true,
      opacity: 0,
    });
    const qrBacking = new THREE.Mesh(qrBackingGeo, qrBackingMat);
    qrBacking.rotation.x = -Math.PI / 2;
    qrBacking.position.y = 0.004;
    qrBacking.receiveShadow = true;
    const petalMat = clay({
      color: 0xffffff,
      roughness: 0.7,
      side: THREE.DoubleSide,
      transparent: true,
      sheen: 0.6,
    });

    const garden = {
      group: null,
      tiles: null,
      tileInfo: [],
      blocks: null,
      blockInfo: [],
      decals: null,
      tufts: null,
      tuftInfo: [],
      flowers: null,
      flowerInfo: [],
      G: 0,
      tile: 0,
      builtAt: 0,
      intro: true,
      settled: false,
    };

    const tmpM = new THREE.Matrix4();
    const tmpQ = new THREE.Quaternion();
    const tmpE = new THREE.Euler();
    const tmpP = new THREE.Vector3();
    const tmpS = new THREE.Vector3();
    const tmpC = new THREE.Color();
    const tmpC2 = new THREE.Color();

    const startTime = performance.now() / 1000;
    let lastTime = startTime;
    let elapsed = 0;

    let qrP = initialQrOpen ? 1 : 0;
    let qrTarget = initialQrOpen ? 1 : 0;
    let qrEase = initialQrOpen ? 1 : 0;
    let qrChanged = true;
    let yaw = initialQrOpen ? 0 : ISO_YAW;
    let yawVel = 0;
    let yawFrom = yaw;
    let yawTo = 0;
    let hover = 0;
    let hoverTarget = 0;
    let pulse = 0;
    let autoBloomState = false;
    let autoBloomTimer = 0;
    let breezeState = false;
    let treeShownAt = -1;

    const sound = createSoundEngine();

    function disposeGarden() {
      if (!garden.group) return;
      world.remove(garden.group);
      garden.group.traverse((o) => {
        if (o === qrBacking) return;
        if (o.geometry) o.geometry.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
      garden.group = null;
    }

    function updateGarden(force = false) {
      if (!garden.group) return;
      const now = performance.now() / 1000;
      const since = now - garden.builtAt;
      const rippling = since < 2.2 || !garden.settled;
      garden.settled = since >= 2.2;

      const e = qrEase;
      const { tiles, tileInfo, blocks, blockInfo, tufts, tuftInfo, flowers, flowerInfo } = garden;

      if (force || rippling || qrChanged) {
        for (let i = 0; i < tileInfo.length; i++) {
          const t = tileInfo[i];
          const k = clamp01((since - t.delay * 0.9) / 0.6);
          let y = t.y;
          let s = 1;
          if (garden.intro) {
            y -= (1 - easeOutBack(k)) * 0.9;
            s = Math.max(0.001, Math.min(1, k * 1.6));
          } else {
            y += Math.sin(k * Math.PI) * 0.12;
          }
          s *= 1 + 0.075 * e;
          tmpM.compose(tmpP.set(t.x, y, t.z), tmpQ.identity(), tmpS.set(s, 1, s));
          tiles.setMatrixAt(i, tmpM);
          tmpC.copy(t.dark ? DARK_TILE : LIGHT_TILE).lerp(t.dark ? DARK_TILE : LIGHT_TILE_QR, e);
          tmpC.offsetHSL(0, 0, t.shade * (1 - e));
          tiles.setColorAt(i, tmpC);
        }
        tiles.instanceMatrix.needsUpdate = true;
        if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
      }

      if (force || rippling || qrChanged || colorState.dirty) {
        for (let i = 0; i < blockInfo.length; i++) {
          const b = blockInfo[i];
          const local = clamp01((qrP - 0.28 - b.delay * 0.32) / 0.34);
          let s = local > 0 ? easeOutBack(local) : 0;
          if (!garden.intro && rippling && qrP > 0.99) {
            const k = clamp01((since - b.delay * 0.6) / 0.45);
            s *= 1 + Math.sin(k * Math.PI) * 0.35;
          }
          const hy = Math.max(0.0001, b.h * s);
          const xz = Math.max(0.0001, Math.min(1, 0.35 + 0.65 * s)) * (1 + 0.07 * qrEase);
          tmpM.compose(
            tmpP.set(b.x, hy / 2 - 0.01, b.z),
            tmpQ.identity(),
            tmpS.set(xz, hy / garden.tile, xz)
          );
          blocks.setMatrixAt(i, tmpM);
          if (colorState.dirty || force) {
            tmpC.copy(colorState.deep).offsetHSL(0, 0, b.shade * 0.6);
            blocks.setColorAt(i, tmpC);
          }
        }
        blocks.instanceMatrix.needsUpdate = true;
        if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
        blocks.visible = qrP > 0.2;
      }

      const tuftScale = 1 - smooth(qrP / 0.35);
      const introK = garden.intro ? easeOutBack(clamp01((since - 0.7) / 0.8)) : 1;
      const ts = Math.max(0.0001, tuftScale * introK);
      tufts.visible = flowers.visible = ts > 0.002;
      if (tufts.visible) {
        const t = elapsed;
        const w = treeUniforms.uWind.value;
        for (let i = 0; i < tuftInfo.length; i++) {
          const b = tuftInfo[i];
          const sway = Math.sin(t * 2.2 + b.phase) * 0.1 * w;
          tmpE.set(Math.sin(b.a) * b.lean + sway, 0, -Math.cos(b.a) * b.lean + sway * 0.6, "XYZ");
          tmpQ.setFromEuler(tmpE);
          tmpM.compose(
            tmpP.set(b.cx + (b.x - b.cx) * ts, 0, b.cz + (b.z - b.cz) * ts),
            tmpQ,
            tmpS.set(ts, b.h * ts, ts)
          );
          tufts.setMatrixAt(i, tmpM);
          if (colorState.dirty || force) {
            tmpC.copy(colorState.deep).lerp(tmpC2.copy(colorState.tint), 0.25 + b.mix * 0.75);
            tufts.setColorAt(i, tmpC);
          }
        }
        for (let i = 0; i < flowerInfo.length; i++) {
          const f = flowerInfo[i];
          const bob = Math.sin(t * 2 + f.phase) * 0.012 * (0.5 + w);
          tmpM.compose(
            tmpP.set(f.cx + (f.x - f.cx) * ts, (f.y + bob) * ts, f.cz + (f.z - f.cz) * ts),
            tmpQ.identity(),
            tmpS.setScalar(f.s * ts)
          );
          flowers.setMatrixAt(i, tmpM);
          if (colorState.dirty || force) {
            tmpC.copy(colorState.tint).lerp(tmpC2.set("#ffffff"), 1 - f.mix * 0.6);
            flowers.setColorAt(i, tmpC);
          }
        }
        tufts.instanceMatrix.needsUpdate = true;
        flowers.instanceMatrix.needsUpdate = true;
        if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
        if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
      }

      qrBackingMat.opacity = smooth((qrP - 0.25) / 0.4);
      qrBacking.visible = qrBackingMat.opacity > 0.01;
      decalMat.opacity =
        (1 - smooth(qrP / 0.35)) * (garden.intro ? clamp01((since - 0.9) / 0.8) : 1);
      garden.decals.visible = decalMat.opacity > 0.01;
    }

    function buildGarden(matrix, intro = false) {
      if (!matrix || disposed) return;
      const N = matrix.size;
      const G = N + QUIET * 2;
      const tile = PLINTH / G;

      disposeGarden();
      const grp = new THREE.Group();
      world.add(grp);
      const pos = (r, c) => [(c - G / 2 + 0.5) * tile, (r - G / 2 + 0.5) * tile];
      const half = PLINTH / 2;

      const tileGeo = new RoundedBoxGeometry(
        tile * 0.93,
        TILE_H,
        tile * 0.93,
        2,
        Math.min(tile * 0.16, 0.045)
      );
      const tiles = new THREE.InstancedMesh(tileGeo, tileMat, G * G);
      tiles.castShadow = true;
      tiles.receiveShadow = true;
      const tileInfo = [];
      let idx = 0;
      for (let r = 0; r < G; r++) {
        for (let c = 0; c < G; c++) {
          const qr = r - QUIET;
          const qc = c - QUIET;
          const dark = qr >= 0 && qr < N && qc >= 0 && qc < N && matrix.isDark(qr, qc);
          const [x, z] = pos(r, c);
          const d = Math.hypot(x, z) / (half * 1.42);
          const y = -TILE_H / 2 + rand(-0.006, 0.006) - (dark ? 0.008 : 0);
          const shade = rand(-0.025, 0.025);
          tileInfo.push({ x, y, z, dark, d, shade, delay: d * 0.75 + rand(0, 0.12) });
          tiles.setColorAt(idx++, dark ? DARK_TILE : LIGHT_TILE);
        }
      }

      const blockGeo = new RoundedBoxGeometry(tile * 0.97, tile, tile * 0.97, 2, tile * 0.15);
      const blockInfo = [];
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          if (!matrix.isDark(r, c)) continue;
          const [x, z] = pos(r + QUIET, c + QUIET);
          const d = Math.hypot(x, z) / (half * 1.1);
          const h = tile * (0.55 + 1.6 * Math.pow(clamp01(1 - d), 1.5) + rand(0, 0.45));
          blockInfo.push({
            x,
            z,
            h,
            d,
            delay: clamp01(d) * 0.75 + rand(0, 0.2),
            shade: rand(-0.06, 0.05),
          });
        }
      }
      const blocks = new THREE.InstancedMesh(blockGeo, blockMat, Math.max(1, blockInfo.length));
      blocks.castShadow = true;
      blocks.receiveShadow = true;

      const finders = [
        [3, 3],
        [3, N - 4],
        [N - 4, 3],
      ];
      const bladeGeo = new THREE.ConeGeometry(0.042, 1, 5, 1, false);
      bladeGeo.translate(0, 0.5, 0);
      const flowerGeo = new THREE.IcosahedronGeometry(0.045, 1);
      const BLADES = 90;
      const FLOWERS = 14;
      const tufts = new THREE.InstancedMesh(bladeGeo, bladeMat, finders.length * BLADES);
      const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, finders.length * FLOWERS);
      tufts.castShadow = true;
      flowers.castShadow = true;
      const tuftInfo = [];
      const flowerInfo = [];
      const tuftR = tile * 3.1;
      finders.forEach(([fr, fc]) => {
        const [cx, cz] = pos(fr + QUIET, fc + QUIET);
        for (let b = 0; b < BLADES; b++) {
          const a = rand(0, Math.PI * 2);
          const rr = Math.sqrt(Math.random()) * tuftR;
          const x = cx + Math.cos(a) * rr;
          const z = cz + Math.sin(a) * rr;
          const lean = 0.15 + (rr / tuftR) * 0.55;
          const h = rand(0.18, 0.4) * (1 - (rr / tuftR) * 0.4);
          tuftInfo.push({ x, z, h, a, lean, mix: Math.random(), phase: rand(0, 6.28), cx, cz });
        }
        for (let f = 0; f < FLOWERS; f++) {
          const a = rand(0, Math.PI * 2);
          const rr = Math.sqrt(Math.random()) * tuftR * 0.8;
          flowerInfo.push({
            x: cx + Math.cos(a) * rr,
            z: cz + Math.sin(a) * rr,
            y: rand(0.18, 0.34),
            s: rand(0.7, 1.25),
            mix: rand(0.55, 1),
            cx,
            cz,
            phase: rand(0, 6.28),
          });
        }
      });

      const decalGeo = new THREE.CircleGeometry(1, 9);
      decalGeo.rotateX(-Math.PI / 2);
      const DECALS = Math.min(240, Math.round(G * G * 0.24));
      const decals = new THREE.InstancedMesh(decalGeo, decalMat, DECALS);
      decals.receiveShadow = true;
      for (let k = 0; k < DECALS; k++) {
        let x;
        let z;
        do {
          x = rand(-half * 0.96, half * 0.96);
          z = rand(-half * 0.96, half * 0.96);
        } while (Math.hypot(x, z) < 0.55);
        tmpQ.setFromEuler(tmpE.set(rand(-0.15, 0.15), rand(0, Math.PI * 2), rand(-0.15, 0.15)));
        const s = rand(0.035, 0.065);
        tmpM.compose(tmpP.set(x, 0.006, z), tmpQ, tmpS.set(s, 1, s * 0.62));
        decals.setMatrixAt(k, tmpM);
        decals.setColorAt(k, tmpC.setHSL(0, 0, rand(0.86, 1)));
      }
      decals.instanceMatrix.needsUpdate = true;

      grp.add(tiles, blocks, tufts, flowers, decals, qrBacking);
      Object.assign(garden, {
        group: grp,
        tiles,
        tileInfo,
        blocks,
        blockInfo,
        tufts,
        tuftInfo,
        flowers,
        flowerInfo,
        decals,
        G,
        tile,
        builtAt: performance.now() / 1000,
        intro,
        settled: false,
      });
      colorState.dirty = true;
      updateGarden(true);
    }

    // Tree group
    const treeGroup = new THREE.Group();
    world.add(treeGroup);
    const treeProxy = new THREE.Group();
    treeGroup.add(treeProxy);
    const canopy = { y: TREE_H * 0.66, rx: 3, ry: 1.3, rz: 3 };

    function patchTreeMaterial(mat) {
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, treeUniforms);
        sh.vertexShader = sh.vertexShader
          .replace(
            "#include <common>",
            `#include <common>
            uniform float uTime; uniform float uWind; uniform float uH;`
          )
          .replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            float hN = clamp(transformed.y / uH, 0.0, 1.0);
            float bend = hN * hN;
            float sw = sin(uTime*1.25 + transformed.x*0.3) * 0.6 + sin(uTime*2.05 + transformed.z*0.45) * 0.4;
            transformed.x += sw * bend * uWind * 0.13;
            transformed.z += cos(uTime*1.05 + transformed.x*0.35) * bend * uWind * 0.08;
            float flutter = smoothstep(0.42, 0.8, hN);
            transformed += normal * sin(uTime*4.2 + position.x*7.0 + position.z*6.0) * 0.018 * flutter * uWind;`
          );
        sh.fragmentShader = sh.fragmentShader
          .replace(
            "#include <common>",
            `#include <common>
            uniform vec3 uTint; uniform float uAmt;
            vec3 sakuraHSV(vec3 c){
              vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
              vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
              vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
              float d = q.x - min(q.w, q.y);
              return vec3(abs(q.z + (q.w - q.y) / (6.0*d + 1e-10)), d / (q.x + 1e-10), q.x);
            }`
          )
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
            {
              vec3 lin = diffuseColor.rgb;
              vec3 s = pow(max(lin, vec3(0.0)), vec3(1.0/2.2));
              vec3 hsv = sakuraHSV(s);
              float pinkHue = clamp(smoothstep(0.80, 0.90, hsv.x) + (1.0 - smoothstep(0.0, 0.03, hsv.x)), 0.0, 1.0);
              float pinkM  = pinkHue * smoothstep(0.42, 0.6, hsv.z);
              float whiteM = (1.0 - smoothstep(0.10, 0.22, hsv.y)) * smoothstep(0.55, 0.75, hsv.z);
              float m = max(pinkM, whiteM);
              float lum = dot(s, vec3(0.299, 0.587, 0.114));
              float whiteness = 1.0 - smoothstep(0.06, 0.32, hsv.y);
              vec3 tintS = pow(uTint, vec3(1.0/2.2));
              vec3 rec = mix(tintS, vec3(1.0), whiteness * 0.7) * (lum / 0.8);
              rec = pow(clamp(rec, 0.0, 1.0), vec3(2.2));
              diffuseColor.rgb = mix(lin, rec, m * uAmt);
            }`
          );
      };
      mat.customProgramCacheKey = () => "sakura-tree-vsr";
    }

    const invMat = new THREE.MeshBasicMaterial({ visible: false });
    function addTreeProxy(w, d) {
      const crown = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), invMat);
      crown.scale.set(w * 0.47, TREE_H * 0.3, d * 0.47);
      crown.position.y = canopy.y;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, TREE_H * 0.6, 10), invMat);
      trunk.position.y = TREE_H * 0.3;
      treeProxy.add(crown, trunk);
    }

    function finishTreeReady() {
      if (disposed) return;
      setLoadPct(100);
      setTimeout(() => {
        if (!disposed) setIsLoaded(true);
      }, 180);
      treeShownAt = elapsed;
      const matrix = extractQrMatrixFromSvg(qrSvgRef.current);
      if (matrix) buildGarden(matrix, true);
    }

    function buildFallbackTree() {
      if (disposed) return;
      const bark = clay({ color: "#7a5248" });
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.25, 1.2, 0.1),
        new THREE.Vector3(-0.15, 2.4, 0),
        new THREE.Vector3(0.1, 3.4, -0.1),
      ]);
      const trunk = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.42, 12), bark);
      trunk.castShadow = true;
      treeGroup.add(trunk);
      const blossom = clay({ color: "#ffffff" });
      patchTreeMaterial(blossom);
      const geo = new THREE.IcosahedronGeometry(1, 2);
      for (let i = 0; i < 65; i++) {
        const a = rand(0, Math.PI * 2);
        const r = Math.sqrt(Math.random()) * 2.8;
        const m = new THREE.Mesh(geo, blossom);
        m.scale.setScalar(rand(0.45, 0.85));
        m.position.set(Math.cos(a) * r, rand(3.3, 5.4) - r * 0.25, Math.sin(a) * r);
        m.castShadow = true;
        treeGroup.add(m);
      }
      colorState.amtTarget = 1;
      addTreeProxy(6, 6);
      finishTreeReady();
    }

    const gltfLoader = new GLTFLoader();
    gltfLoader.load(
      TREE_URL,
      (gltf) => {
        if (disposed) return;
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        const s = TREE_H / size.y;

        let hasMap = false;
        root.traverse((o) => {
          if (!o.isMesh) return;
          const g = o.geometry.clone();
          g.applyMatrix4(o.matrixWorld);
          g.translate(-center.x, -box.min.y, -center.z);
          g.scale(s, s, s);
          if (!g.attributes.normal) g.computeVertexNormals();
          const src = o.material;
          const mat = clay({
            map: src?.map || null,
            normalMap: src?.normalMap || null,
            color: src?.color ? src.color.clone() : new THREE.Color(0xffffff),
            roughness: 0.8,
            sheen: 0.45,
            side: THREE.FrontSide,
          });
          if (mat.map) {
            hasMap = true;
            mat.map.colorSpace = THREE.SRGBColorSpace;
            mat.map.anisotropy = 4;
          }
          patchTreeMaterial(mat);
          const mesh = new THREE.Mesh(g, mat);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          treeGroup.add(mesh);
        });

        if (!hasMap) {
          colorState.amtTarget = 1;
        }

        const w = size.x * s;
        const d = size.z * s;
        canopy.y = TREE_H * 0.68;
        canopy.rx = w * 0.4;
        canopy.rz = d * 0.4;
        canopy.ry = TREE_H * 0.22;
        addTreeProxy(w, d);
        finishTreeReady();
      },
      (ev) => {
        if (!disposed && ev.total) {
          setLoadPct(Math.max(15, Math.round((ev.loaded / ev.total) * 92)));
        }
      },
      () => {
        buildFallbackTree();
      }
    );

    // Falling petals
    const PETALS = reduced ? 50 : 140;
    const petalGeo = makePetalGeometry();
    const petals = new THREE.InstancedMesh(petalGeo, petalMat, PETALS);
    petals.castShadow = true;
    petals.frustumCulled = false;
    world.add(petals);
    const P = Array.from({ length: PETALS }, () => ({
      state: 0,
      p: new THREE.Vector3(),
      v: new THREE.Vector3(),
      r: new THREE.Euler(),
      spin: new THREE.Vector3(),
      t: 0,
      s: 1,
      phase: 0,
    }));
    for (let i = 0; i < PETALS; i++) {
      petals.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
      petals.setColorAt(i, tmpC.setHSL(0, 0, rand(0.82, 1)));
    }
    let petalCursor = 0;
    let spawnAcc = 0;

    function spawnPetal(burst = false) {
      for (let n = 0; n < PETALS; n++) {
        const i = (petalCursor + n) % PETALS;
        if (P[i].state !== 0) continue;
        petalCursor = i + 1;
        const pt = P[i];
        const a = rand(0, Math.PI * 2);
        const r = Math.sqrt(Math.random());
        pt.p.set(
          Math.cos(a) * r * canopy.rx,
          canopy.y + rand(-1, 0.6) * canopy.ry,
          Math.sin(a) * r * canopy.rz
        );
        if (burst) {
          const dir = new THREE.Vector3(pt.p.x, rand(0.2, 1.2), pt.p.z).normalize();
          pt.v.copy(dir).multiplyScalar(rand(1.2, 2.8));
        } else {
          pt.v.set(rand(-0.1, 0.1), rand(-0.2, 0), rand(-0.1, 0.1));
        }
        pt.r.set(rand(0, 6.28), rand(0, 6.28), rand(0, 6.28));
        pt.spin.set(rand(-3, 3), rand(-2, 2), rand(-3, 3));
        pt.s = rand(0.75, 1.25);
        pt.phase = rand(0, 6.28);
        pt.state = 1;
        pt.t = 0;
        return;
      }
    }

    function updatePetals(dt, t) {
      const wind = treeUniforms.uWind.value;
      const treeVisible = treeGroup.scale.y > 0.5 && treeShownAt >= 0;
      if (treeVisible && qrTarget === 0) {
        spawnAcc += dt * (reduced ? 1 : 2.2 + wind * 9);
        while (spawnAcc > 1) {
          spawnAcc -= 1;
          spawnPetal(false);
        }
      }
      const half = PLINTH / 2;
      for (let i = 0; i < PETALS; i++) {
        const pt = P[i];
        if (pt.state === 0) continue;
        let scale = pt.s;
        if (pt.state === 1) {
          pt.v.y += (-0.5 - pt.v.y) * dt * 1.6;
          pt.v.x += (wind * 1.1 - 0.15 - pt.v.x) * dt * 0.9;
          pt.v.z += (wind * 0.35 - pt.v.z) * dt * 0.9;
          pt.p.addScaledVector(pt.v, dt);
          pt.p.x += Math.sin(t * 2.3 + pt.phase) * dt * 0.35;
          pt.p.z += Math.cos(t * 1.9 + pt.phase) * dt * 0.25;
          pt.r.x += pt.spin.x * dt;
          pt.r.y += pt.spin.y * dt;
          pt.r.z += pt.spin.z * dt;
          if (pt.p.y <= 0.012 && Math.abs(pt.p.x) < half && Math.abs(pt.p.z) < half) {
            pt.p.y = 0.012;
            pt.state = 2;
            pt.t = rand(3, 7);
            pt.r.set(-Math.PI / 2 + rand(-0.2, 0.2), 0, rand(0, 6.28));
          } else if (pt.p.y < -4) {
            pt.state = 0;
          }
        } else if (pt.state === 2) {
          pt.t -= dt;
          if (qrTarget === 1) pt.t -= dt * 6;
          scale *= clamp01(pt.t);
          if (pt.t <= 0) pt.state = 0;
        }
        tmpQ.setFromEuler(pt.r);
        tmpM.compose(pt.p, tmpQ, tmpS.setScalar(pt.state ? Math.max(scale, 0.0001) : 0));
        petals.setMatrixAt(i, tmpM);
        if (pt.state === 0) petals.setMatrixAt(i, tmpM.makeScale(0, 0, 0));
      }
      petals.instanceMatrix.needsUpdate = true;
      petalMat.opacity = 1 - smooth((qrP - 0.4) / 0.4);
      petals.visible = petalMat.opacity > 0.01;
    }

    // Framing
    const frame = { isoR: 28, topR: 24, isoTargetY: 2.75 };
    function layout() {
      if (disposed) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const uiRect = uiRef.current?.getBoundingClientRect();
      const boxRect = container.getBoundingClientRect();
      const uiH = uiRect ? Math.max(60, boxRect.bottom - uiRect.top + 14) : 96;
      const topPad = Math.min(28, h * 0.04);
      const avail = Math.max(120, h - uiH - topPad);
      camera.setViewOffset(w, h, 0, (uiH - topPad) / 2, w, h);
      camera.updateProjectionMatrix();

      const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const k = h / avail;
      const aspect = w / h;
      frame.isoR = Math.max((4.85 * k) / t, 5.0 / (t * aspect));
      frame.topR = Math.max((PLINTH * 0.56 * k) / t, (PLINTH * 0.58) / (t * aspect));
    }

    const ro = new ResizeObserver(layout);
    ro.observe(container);
    if (uiRef.current) ro.observe(uiRef.current);

    function setQR(on) {
      if ((qrTarget === 1) === on) return;
      qrTarget = on ? 1 : 0;
      setIsQrMode(on);
      if (on) {
        yawFrom = yaw;
        yawTo = Math.round(yaw / (Math.PI * 2)) * Math.PI * 2;
        yawVel = 0;
        for (let i = 0; i < 60; i++) spawnPetal(true);
      }
      sound.arp(on);
    }

    function applyPalette(idx, burst = true) {
      const pal = SAKURA_PALETTES[idx] || SAKURA_PALETTES[0];
      colorState.index = idx;
      colorState.tintTarget.set(pal.tint);
      colorState.deepTarget.set(pal.deep);
      colorState.amtTarget =
        idx === 0 && treeGroup.children.some((c) => c.isMesh && c.material?.map) ? 0 : 1;
      setPaletteIdx(idx);
      onPaletteChange?.(pal);
      if (burst && qrTarget === 0) {
        pulse = 1;
        for (let n = 0; n < 20; n++) spawnPetal(true);
      }
    }

    // Raycasting & pointer interaction
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const plinthProxyGeo = new THREE.BoxGeometry(PLINTH, 1.4, PLINTH);
    const plinthProxy = new THREE.Mesh(plinthProxyGeo, invMat);
    plinthProxy.position.y = 0.2;
    world.add(plinthProxy);

    function hitTest(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      if (qrTarget === 1) {
        return raycaster.intersectObject(plinthProxy, false).length > 0 ? "plinth" : null;
      }
      return raycaster.intersectObject(treeProxy, true).length > 0 ? "tree" : null;
    }

    let down = null;
    const onPointerDown = (e) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now(), lastX: e.clientX, drag: false };
      canvas.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e) => {
      if (down) {
        const dx = e.clientX - down.lastX;
        down.lastX = e.clientX;
        if (!down.drag && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) {
          down.drag = true;
        }
        if (down.drag && qrTarget === 0 && qrP < 0.01) {
          yaw += dx * 0.0075;
          yawVel = (dx * 0.0075) / 0.016;
          canvas.style.cursor = "grabbing";
        }
        return;
      }
      if (e.pointerType === "mouse") {
        const hit = hitTest(e.clientX, e.clientY);
        hoverTarget = hit === "tree" ? 1 : 0;
        canvas.style.cursor = hit ? "pointer" : "grab";
      }
    };
    const onPointerUp = (e) => {
      if (!down) return;
      const wasTap = !down.drag && performance.now() - down.t < 550;
      canvas.style.cursor = "grab";
      if (wasTap) {
        const hit = hitTest(e.clientX, e.clientY);
        if (qrTarget === 1) setQR(false);
        else if (hit === "tree") setQR(true);
      }
      down = null;
    };
    const onPointerCancel = () => {
      down = null;
      canvas.style.cursor = "grab";
    };
    const onPointerLeave = () => {
      hoverTarget = 0;
    };
    const onKeyDown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setQR(qrTarget === 0);
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("keydown", onKeyDown);

    apiRef.current = {
      buildGarden,
      setQR,
      toggleQR: () => setQR(qrTarget === 0),
      applyPalette,
      toggleAutoBloom: () => {
        autoBloomState = !autoBloomState;
        setAutoBloom(autoBloomState);
        if (autoBloomState) {
          autoBloomTimer = 0;
          applyPalette((colorState.index + 1) % SAKURA_PALETTES.length, true);
          sound.arp(true);
        }
      },
      toggleBreeze: () => {
        breezeState = !breezeState;
        setBreeze(breezeState);
        sound.wind(breezeState ? 1 : 0);
      },
      toggleSound: () => {
        const on = sound.toggle();
        sound.wind(breezeState ? 1 : 0);
        setSoundOn(on);
      },
    };

    const camTarget = new THREE.Vector3();
    let rafId = 0;

    function tick() {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);

      const now = performance.now() / 1000;
      const dt = Math.min(now - lastTime, 0.05);
      lastTime = now;
      elapsed = now - startTime;
      treeUniforms.uTime.value = elapsed;

      const prevP = qrP;
      const speed = 1 / 1.55;
      qrP =
        qrTarget > qrP
          ? Math.min(qrTarget, qrP + dt * speed)
          : Math.max(qrTarget, qrP - dt * speed);
      qrChanged = qrP !== prevP;
      qrEase = easeInOut(qrP);

      if (qrTarget === 0 && qrP === 0) {
        if (!down) {
          yaw += yawVel * dt;
          yawVel *= Math.pow(0.04, dt);
        }
      } else {
        yaw = THREE.MathUtils.lerp(yawFrom, yawTo, qrEase);
        if (qrP === 0) yawVel = 0;
      }
      world.rotation.y = yaw;

      const polar = THREE.MathUtils.lerp(ISO_POLAR, 0.0001, qrEase);
      const radius = THREE.MathUtils.lerp(frame.isoR, frame.topR, qrEase);
      camTarget.set(0, THREE.MathUtils.lerp(frame.isoTargetY, 0, qrEase), 0);
      camera.position.set(0, camTarget.y + Math.cos(polar) * radius, Math.sin(polar) * radius);
      camera.lookAt(camTarget);
      sun.position.lerpVectors(SUN_ISO, SUN_TOP, qrEase);
      groundBlob.material.opacity =
        (treeShownAt >= 0 ? smooth((elapsed - treeShownAt) / 1.2) : 0) * (1 - qrEase * 0.85);

      const windTarget = breezeState ? 1 : 0.32;
      treeUniforms.uWind.value +=
        (windTarget - treeUniforms.uWind.value) * (1 - Math.exp(-dt * 1.5));

      const ck = 1 - Math.exp(-dt * 3.5);
      const before =
        colorState.tint.r +
        colorState.tint.g +
        colorState.tint.b +
        colorState.deep.r +
        colorState.amt;
      colorState.tint.lerp(colorState.tintTarget, ck);
      colorState.deep.lerp(colorState.deepTarget, ck);
      colorState.amt += (colorState.amtTarget - colorState.amt) * ck;
      const after =
        colorState.tint.r +
        colorState.tint.g +
        colorState.tint.b +
        colorState.deep.r +
        colorState.amt;
      if (Math.abs(after - before) > 1e-4) colorState.dirty = true;
      treeUniforms.uAmt.value = colorState.amt;
      petalMat.color.copy(colorState.tint).lerp(tmpC2.set("#ffffff"), 0.12);
      decalMat.color.copy(colorState.tint);

      if (autoBloomState) {
        autoBloomTimer += dt;
        if (autoBloomTimer > 3.6) {
          autoBloomTimer = 0;
          applyPalette((colorState.index + 1) % SAKURA_PALETTES.length, true);
        }
      }

      hover += (hoverTarget - hover) * (1 - Math.exp(-dt * 8));
      pulse *= Math.pow(0.02, dt);
      if (treeShownAt >= 0) {
        const grow = easeOutBack(clamp01((elapsed - treeShownAt - 0.25) / 1.0));
        const fold = 1 - smooth(qrP / 0.5);
        const s = Math.max(
          0.0001,
          grow * fold * (1 + hover * 0.015 + Math.sin(pulse * Math.PI) * 0.035 * pulse)
        );
        treeGroup.scale.set(s, s, s);
        treeGroup.rotation.y = (1 - fold) * 1.4;
        treeGroup.visible = s > 0.001;
      } else {
        treeGroup.scale.setScalar(0.0001);
      }

      if (garden.group) updateGarden(false);
      colorState.dirty = false;
      updatePetals(dt, elapsed);

      renderer.render(scene, camera);
    }

    layout();
    tick();

    return () => {
      disposed = true;
      apiRef.current = null;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      sound.dispose();

      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("keydown", onKeyDown);

      disposeGarden();
      treeGroup.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          if (o.material.normalMap) o.material.normalMap.dispose();
          o.material.dispose?.();
        }
      });

      petalGeo.dispose();
      petals.dispose();
      groundBlobGeo.dispose();
      groundBlobMat.dispose();
      shadowTex.dispose();
      catcherGeo.dispose();
      catcherMat.dispose();
      plinthProxyGeo.dispose();
      invMat.dispose();
      qrBackingGeo.dispose();
      qrBackingMat.dispose();
      tileMat.dispose();
      blockMat.dispose();
      bladeMat.dispose();
      flowerMat.dispose();
      decalMat.dispose();
      petalMat.dispose();

      envTarget.dispose();
      roomEnv.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activePalette = SAKURA_PALETTES[paletteIdx] || SAKURA_PALETTES[0];

  return (
    <div
      ref={containerRef}
      style={{
        "--sakura-deep": activePalette.deep,
        "--sakura-tint": activePalette.tint,
        "--sakura-swatch": activePalette.swatch,
      }}
      className={cn(
        "relative w-full h-[385px] sm:h-[435px] overflow-hidden rounded-2xl border border-[#D4C9B6]/80 dark:border-[#3a3128] select-none",
        "bg-[radial-gradient(125%_95%_at_50%_35%,#f7ece7_0%,#efe2dc_52%,#e4d3cc_100%)]",
        "dark:bg-[radial-gradient(125%_95%_at_50%_35%,#2c2322_0%,#211a19_52%,#171212_100%)]",
        className
      )}
    >
      {/* Hidden QRCodeSVG source for zero-dependency QR matrix extraction */}
      <div className="sr-only" aria-hidden="true">
        <QRCodeSVG ref={qrSvgRef} value={safeUrl} level="M" marginSize={0} size={64} />
      </div>

      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label="Cây hoa anh đào 3D Sakura QR. Chạm vào cây để chuyển sang mã QR."
        className="absolute inset-0 block h-full w-full cursor-grab outline-none touch-none"
      />

      {/* Loader */}
      <div
        className={cn(
          "pointer-events-none absolute left-1/2 top-[40%] z-10 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2.5 text-xs font-semibold text-[#9a5763] dark:text-[#e6a4b0] transition-all duration-500",
          isLoaded ? "opacity-0 -translate-y-[46%]" : "opacity-100"
        )}
        role="status"
      >
        <svg className="h-9 w-9 animate-spin" style={{ animationDuration: "3.2s" }} viewBox="0 0 48 48" aria-hidden="true">
          <g fill="#f2a7bb">
            <ellipse cx="24" cy="12" rx="7" ry="10" />
            <ellipse cx="24" cy="12" rx="7" ry="10" transform="rotate(72 24 24)" />
            <ellipse cx="24" cy="12" rx="7" ry="10" transform="rotate(144 24 24)" />
            <ellipse cx="24" cy="12" rx="7" ry="10" transform="rotate(216 24 24)" />
            <ellipse cx="24" cy="12" rx="7" ry="10" transform="rotate(288 24 24)" />
          </g>
          <circle cx="24" cy="24" r="4.5" fill="#c8707c" />
        </svg>
        <span>Đang ươm cây Sakura QR…</span>
        <div className="h-1 w-28 overflow-hidden rounded-full bg-[#c8707c]/20">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#f2a7bb] to-[#c8707c] transition-all duration-200"
            style={{ width: `${loadPct}%` }}
          />
        </div>
      </div>

      {/* Bottom Interactive Controls */}
      <div
        ref={uiRef}
        className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-3"
      >
        {/* Interactive Hint Pill (clickable to toggle 3D <-> QR) */}
        <button
          type="button"
          onClick={() => apiRef.current?.toggleQR()}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-[#d4a9af]/65 bg-[#faf2ef]/90 px-3.5 py-1.5 text-xs font-semibold text-[var(--sakura-deep)] shadow-sm backdrop-blur-md transition hover:brightness-95 active:scale-95 dark:border-white/15 dark:bg-[#1a1513]/90 dark:text-[var(--sakura-tint)] dark:shadow-md dark:shadow-black/30 cursor-pointer"
        >
          <svg
            className="h-3.5 w-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 11.5V5.25a1.75 1.75 0 0 1 3.5 0V11" />
            <path d="M12.5 10.25a1.75 1.75 0 0 1 3.5 0V11.5" />
            <path d="M16 11a1.75 1.75 0 0 1 3.5 0v3.5a6.5 6.5 0 0 1-6.5 6.5h-1.2a6 6 0 0 1-4.6-2.15L4.6 15.7a1.6 1.6 0 0 1 2.35-2.17L9 15.25" />
          </svg>
          <span>{isQrMode ? "Chạm để xem cây Sakura 3D" : "Chạm cây để hiện mã QR quét"}</span>
        </button>

        {/* Segmented Control Toolbar */}
        <div
          role="toolbar"
          aria-label="Điều khiển Sakura QR"
          className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-[#d6bbb7]/70 bg-[#f0e0dc]/85 p-1 shadow-sm backdrop-blur-md dark:border-[#3a3128] dark:bg-[#1a1513]/90 dark:shadow-lg dark:shadow-black/40"
        >
          <button
            type="button"
            onClick={() => setSwatchesOpen((v) => !v)}
            aria-pressed={swatchesOpen}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
              swatchesOpen
                ? "bg-[#faf5f3] text-[var(--sakura-deep)] shadow-sm ring-1 ring-[#d4a9af]/45 dark:bg-[#2c2420] dark:text-[var(--sakura-tint)] dark:ring-1 dark:ring-white/15 dark:shadow-sm"
                : "text-[#5D5147] hover:bg-white/55 hover:text-[#2E2620] dark:text-[#d8c8b4] dark:hover:bg-white/10 dark:hover:text-[#f5ede3]"
            )}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" aria-hidden="true">
              <g fill="currentColor">
                <path d="M12 2.6c1.9 0 3.2 1.6 3 3.6l-.4 3.1-2.6-.8-2.6.8-.4-3.1c-.2-2 1.1-3.6 3-3.6Z" />
                <path d="M21 9.2c.6 1.8-.4 3.6-2.3 4.2l-3 .9-.1-2.7-1.6-2.2 2.8-1.4c1.8-.9 3.7-.6 4.2 1.2Z" />
                <path d="M17.5 19.8c-1.5 1.1-3.6.8-4.7-.8l-1.7-2.6 2.5-1 1.6-2.2 2.2 2.2c1.4 1.4 1.6 3.4.1 4.4Z" />
                <path d="M6.5 19.8c-1.5-1.1-1.4-3.1 0-4.4l2.2-2.2 1.6 2.2 2.5 1-1.7 2.6c-1.1 1.6-3.2 1.9-4.6.8Z" />
                <path d="M3 9.2c.6-1.8 2.5-2.1 4.2-1.2L10 9.4l-1.6 2.2-.1 2.7-3-.9C3.4 12.8 2.4 11 3 9.2Z" />
              </g>
            </svg>
            <span>Màu hoa</span>
          </button>

          <button
            type="button"
            onClick={() => apiRef.current?.toggleAutoBloom()}
            aria-pressed={autoBloom}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
              autoBloom
                ? "bg-[#faf5f3] text-[var(--sakura-deep)] shadow-sm ring-1 ring-[#d4a9af]/45 dark:bg-[#2c2420] dark:text-[var(--sakura-tint)] dark:ring-1 dark:ring-white/15 dark:shadow-sm"
                : "text-[#5D5147] hover:bg-white/55 hover:text-[#2E2620] dark:text-[#d8c8b4] dark:hover:bg-white/10 dark:hover:text-[#f5ede3]"
            )}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" aria-hidden="true">
              <g fill="currentColor">
                <path d="M12 2.6c1.9 0 3.2 1.6 3 3.6l-.4 3.1-2.6-.8-2.6.8-.4-3.1c-.2-2 1.1-3.6 3-3.6Z" />
                <path d="M21 9.2c.6 1.8-.4 3.6-2.3 4.2l-3 .9-.1-2.7-1.6-2.2 2.8-1.4c1.8-.9 3.7-.6 4.2 1.2Z" />
                <path d="M17.5 19.8c-1.5 1.1-3.6.8-4.7-.8l-1.7-2.6 2.5-1 1.6-2.2 2.2 2.2c1.4 1.4 1.6 3.4.1 4.4Z" />
                <path d="M6.5 19.8c-1.5-1.1-1.4-3.1 0-4.4l2.2-2.2 1.6 2.2 2.5 1-1.7 2.6c-1.1 1.6-3.2 1.9-4.6.8Z" />
                <path d="M3 9.2c.6-1.8 2.5-2.1 4.2-1.2L10 9.4l-1.6 2.2-.1 2.7-3-.9C3.4 12.8 2.4 11 3 9.2Z" />
              </g>
              <circle cx="12" cy="12" r="2.2" className="fill-[#f0e0dc] dark:fill-[#1a1513]" />
            </svg>
            <span>Tự nở</span>
          </button>

          <button
            type="button"
            onClick={() => apiRef.current?.toggleBreeze()}
            aria-pressed={breeze}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
              breeze
                ? "bg-[#faf5f3] text-[var(--sakura-deep)] shadow-sm ring-1 ring-[#d4a9af]/45 dark:bg-[#2c2420] dark:text-[var(--sakura-tint)] dark:ring-1 dark:ring-white/15 dark:shadow-sm"
                : "text-[#5D5147] hover:bg-white/55 hover:text-[#2E2620] dark:text-[#d8c8b4] dark:hover:bg-white/10 dark:hover:text-[#f5ede3]"
            )}
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M3 8h10.5a2.5 2.5 0 1 0-2.5-2.5" />
              <path d="M3 12h15.5a2.5 2.5 0 1 1-2.5 2.5" />
              <path d="M3 16h7.5a2.5 2.5 0 1 1-2.5 2.5" />
            </svg>
            <span>Gió nhẹ</span>
          </button>

          <button
            type="button"
            onClick={() => apiRef.current?.toggleSound()}
            aria-pressed={soundOn}
            aria-label={soundOn ? "Tắt chuông gió" : "Bật chuông gió"}
            title={soundOn ? "Tắt tiếng gió & chuông gió" : "Bật tiếng gió & chuông gió"}
            className={cn(
              "inline-flex items-center justify-center rounded-full px-2.5 py-1.5 transition cursor-pointer",
              soundOn
                ? "bg-[#faf5f3] text-[var(--sakura-deep)] shadow-sm ring-1 ring-[#d4a9af]/45 dark:bg-[#2c2420] dark:text-[var(--sakura-tint)] dark:ring-1 dark:ring-white/15 dark:shadow-sm"
                : "text-[#5D5147] hover:bg-white/55 hover:text-[#2E2620] dark:text-[#d8c8b4] dark:hover:bg-white/10 dark:hover:text-[#f5ede3]"
            )}
          >
            {soundOn ? (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M11 5 6.5 9H3.5v6h3L11 19z" fill="currentColor" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9.5 9.5 0 0 1 0 13" />
              </svg>
            ) : (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M11 5 6.5 9H3.5v6h3L11 19z" fill="currentColor" />
                <path d="m3 3 18 18" />
                <path d="M15.5 8.5a5 5 0 0 1 1.3 5.2" />
              </svg>
            )}
          </button>
        </div>

        {/* Colour Swatches */}
        <div
          role="radiogroup"
          aria-label="Chọn sắc hoa Sakura"
          className={cn(
            "flex items-center justify-center gap-2.5 rounded-full border px-3 backdrop-blur-md transition-all duration-300",
            swatchesOpen
              ? "pointer-events-auto max-h-16 overflow-visible border-[#d6bbb7]/75 bg-[#faf2ef]/90 py-2 opacity-100 shadow-sm dark:border-[#3a3128] dark:bg-[#1a1513]/95 dark:shadow-lg dark:shadow-black/40"
              : "pointer-events-none max-h-0 overflow-hidden border-transparent bg-transparent py-0 opacity-0"
          )}
        >
          {SAKURA_PALETTES.map((pal, i) => (
            <button
              key={pal.name}
              type="button"
              role="radio"
              aria-checked={paletteIdx === i}
              aria-label={pal.name}
              title={pal.name}
              onClick={() => apiRef.current?.applyPalette(i, true)}
              style={{
                backgroundColor: pal.swatch,
                "--sw-ring": pal.deep,
                "--sw-ring-dark": pal.tint,
              }}
              className={cn(
                "h-6 w-6 shrink-0 rounded-full border border-[#2E2620]/25 dark:border-white/35 shadow-inner transition-transform cursor-pointer",
                paletteIdx === i
                  ? "scale-110 outline outline-2 outline-offset-2 outline-[var(--sw-ring)] dark:outline-[var(--sw-ring-dark)]"
                  : "hover:scale-110"
              )}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export default SakuraQRScene;

