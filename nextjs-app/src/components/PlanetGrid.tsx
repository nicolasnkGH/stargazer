"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { useTranslations, useLocale, useMessages } from "next-intl";
import Icon from "./Icon";
import SourceTooltip from "./SourceTooltip";
import FovModal from "./FovModal";
import type { PlanetData } from "@/types";
import { useClientLocation } from "@/hooks/useClientLocation";
import { normalizePlanetKey } from "@/lib/constants/planet-grid";
import { localizePlanetName, localizeMinScope, localizePlanetHowToFind } from "@/lib/localize-astro";
import EyepieceSimulation from "./EyepieceSimulation";

const PLANET_CONFIGS: Record<
  string,
  {
    rotSpeed?: number;
    bumpScale?: number;
    hasRing?: boolean;
    ringTex?: string;
    tilt?: number;
    texUrl?: string;
    radialGlow?: string;
    camZ?: number;
    camY?: number;
  }
> = {
  sun: {
    rotSpeed: 0.002,
    tilt: 7.25,
    texUrl: "/textures/2k_sun.webp",
    radialGlow: "radial-gradient(circle at center, rgba(245,158,11,0.25) 0%, rgba(217,119,6,0.1) 50%, transparent 75%)",
    camZ: 3.2,
    camY: 0,
  },
  mercury: {
    rotSpeed: 0.003,
    bumpScale: 0.015,
    tilt: 0.03,
    texUrl: "/textures/mercury.webp",
    radialGlow: "radial-gradient(circle at center, rgba(148,163,184,0.22) 0%, rgba(100,116,139,0.08) 50%, transparent 75%)",
    camZ: 3.2,
    camY: 0.1,
  },
  venus: {
    rotSpeed: -0.001,
    tilt: 177.3,
    texUrl: "/textures/venus.webp",
    radialGlow: "radial-gradient(circle at center, rgba(234,179,8,0.25) 0%, rgba(161,98,7,0.1) 50%, transparent 75%)",
    camZ: 3.2,
    camY: 0.1,
  },
  mars: {
    rotSpeed: 0.005,
    tilt: 25.19,
    texUrl: "/textures/mars.webp",
    radialGlow: "radial-gradient(circle at center, rgba(239,68,68,0.25) 0%, rgba(153,27,27,0.1) 50%, transparent 75%)",
    camZ: 3.2,
    camY: 0.1,
  },
  jupiter: {
    rotSpeed: 0.012,
    tilt: 3.13,
    texUrl: "/textures/jupiter.webp",
    radialGlow: "radial-gradient(circle at center, rgba(249,115,22,0.25) 0%, rgba(194,65,12,0.1) 50%, transparent 75%)",
    camZ: 3.2,
    camY: 0.1,
  },
  saturn: {
    rotSpeed: 0.01,
    hasRing: true,
    ringTex: "/textures/saturn_ring_color.webp",
    tilt: 26.73,
    texUrl: "/textures/saturn.webp",
    radialGlow: "radial-gradient(circle at center, rgba(234,179,8,0.25) 0%, rgba(202,138,4,0.1) 50%, transparent 75%)",
    camZ: 4.8,
    camY: 0.75,
  },
  uranus: {
    rotSpeed: -0.007,
    tilt: 97.77,
    texUrl: "/textures/uranus.webp",
    radialGlow: "radial-gradient(circle at center, rgba(6,182,212,0.25) 0%, rgba(14,116,144,0.1) 50%, transparent 75%)",
    camZ: 3.2,
    camY: 0.1,
  },
  neptune: {
    rotSpeed: 0.008,
    tilt: 28.32,
    texUrl: "/textures/neptune.webp",
    radialGlow: "radial-gradient(circle at center, rgba(59,130,246,0.25) 0%, rgba(29,78,216,0.1) 50%, transparent 75%)",
    camZ: 3.2,
    camY: 0.1,
  },
};

const PLANET_SIM_DATA: Record<
  string,
  { simImg: string; expectNote: string; minScope: string; approxRaDec: { ra: number; dec: number } }
> = {
  jupiter: {
    simImg: "/textures/planets_sim/jupiter_sim.jpg",
    expectNote: "Cloud belts & 4 Galilean Moons (Io, Europa, Ganymede, Callisto) clearly visible in 70mm+ scope.",
    minScope: "70mm Scope / DWARF 3",
    approxRaDec: { ra: 105.0, dec: 22.0 },
  },
  saturn: {
    simImg: "/textures/planets_sim/saturn_sim.jpg",
    expectNote: "Crisp golden rings, Cassini division gap & bright moon Titan visible in small 60mm+ scope.",
    minScope: "60mm Scope / Binoculars",
    approxRaDec: { ra: 350.0, dec: -5.0 },
  },
  mars: {
    simImg: "/textures/planets_sim/mars_sim.jpg",
    expectNote: "Reddish disc with white polar ice caps & Syrtis Major dark markings visible at 150x+ magnification.",
    minScope: "90mm+ Scope",
    approxRaDec: { ra: 100.0, dec: 24.0 },
  },
  venus: {
    simImg: "/textures/planets_sim/venus_sim.jpg",
    expectNote: "Dazzling yellowish crescent or gibbous phase visible clearly through small scope or 10x50 binos.",
    minScope: "Binoculars / Any Scope",
    approxRaDec: { ra: 180.0, dec: -2.0 },
  },
  mercury: {
    simImg: "/textures/planets_sim/mercury_sim.jpg",
    expectNote: "Small cratered crescent disc visible near horizon during evening/morning twilight window.",
    minScope: "Small Telescope",
    approxRaDec: { ra: 140.0, dec: 12.0 },
  },
  uranus: {
    simImg: "/textures/planets_sim/uranus_sim.jpg",
    expectNote: "Distinct pale cyan/turquoise disk visible through 4\"+ telescopes in dark sky.",
    minScope: "100mm (4\") Scope",
    approxRaDec: { ra: 52.0, dec: 18.0 },
  },
  neptune: {
    simImg: "/textures/planets_sim/neptune_sim.jpg",
    expectNote: "Tiny deep azure-blue star-like disc visible through 6\"+ astronomical telescope.",
    minScope: "150mm (6\") Scope",
    approxRaDec: { ra: 358.0, dec: -2.0 },
  },
};

function makePlanetBump(name: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 512, 256);
  const numCraters = name === "moon" ? 180 : 80;
  for (let i = 0; i < numCraters; i++) {
    const cx = Math.random() * 512;
    const cy = Math.random() * 256;
    const r = Math.random() * 12 + 2;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, "#ffffff");
    g.addColorStop(0.7, "#404040");
    g.addColorStop(1, "#808080");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}

function Planet3DCanvas({ name }: { name: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const key = normalizePlanetKey(name);
  const cfg = PLANET_CONFIGS[key] || {};
  const [hasBeenInView, setHasBeenInView] = useState(false);
  const isVisibleRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const inView = entry.isIntersecting;
        isVisibleRef.current = inView;
        if (inView) {
          setHasBeenInView(true);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !hasBeenInView) return;

    let isDisposed = false;
    let isPageVisible = document.visibilityState === "visible";

    const onVisibilityChange = () => {
      isPageVisible = document.visibilityState === "visible";
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const w = container.clientWidth || 220;
    const h = container.clientHeight || 176;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    const camZ = cfg.camZ ?? 3.2;
    const camY = cfg.camY ?? 0.1;
    camera.position.set(0, camY, camZ);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.32;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.setAttribute("data-transparent", "true");
    renderer.domElement.style.backgroundColor = "transparent";

    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    container.appendChild(renderer.domElement);

    // Rich sculptural lighting so planets look vivid instead of flat/faint
    scene.add(new THREE.AmbientLight(0xffffff, key === "sun" ? 2.8 : 0.45));

    // Strong crisp solar key light
    const dirLight = new THREE.DirectionalLight(0xfffaf0, key === "sun" ? 0 : 2.9);
    dirLight.position.set(3.2, 1.6, 3.0);
    scene.add(dirLight);

    // Subtle cool rim light to sculpt the dark limb
    const fillLight = new THREE.DirectionalLight(0x93c5fd, 1.05);
    fillLight.position.set(-3.5, -1.0, -1.5);
    scene.add(fillLight);

    const planetGroup = new THREE.Group();
    if (cfg.tilt) {
      planetGroup.rotation.z = THREE.MathUtils.degToRad(cfg.tilt);
    }
    scene.add(planetGroup);

    const geo = new THREE.SphereGeometry(1, 48, 48);
    const texLoader = new THREE.TextureLoader();
    const texUrl = cfg.texUrl || `/textures/${key}.webp`;
    const planetTex = texLoader.load(texUrl);
    planetTex.colorSpace = THREE.SRGBColorSpace;

    let mat: THREE.Material;
    if (key === "sun") {
      mat = new THREE.MeshBasicMaterial({
        map: planetTex,
      });
    } else {
      const isRocky = key === "mercury" || key === "moon";
      mat = new THREE.MeshStandardMaterial({
        map: planetTex,
        ...(isRocky && cfg.bumpScale ? {
          bumpMap: new THREE.CanvasTexture(makePlanetBump(key)),
          bumpScale: cfg.bumpScale,
        } : {}),
        roughness: key === "venus" ? 0.72 : key === "uranus" || key === "neptune" ? 0.38 : 0.52,
        metalness: 0.04,
      });
    }

    const mesh = new THREE.Mesh(geo, mat);
    planetGroup.add(mesh);

    let ringMesh: THREE.Mesh | null = null;
    let ringGeo: THREE.RingGeometry | null = null;
    let ringMat: THREE.MeshStandardMaterial | null = null;

    if (cfg.hasRing) {
      const innerR = 1.25;
      const outerR = 2.15;
      ringGeo = new THREE.RingGeometry(innerR, outerR, 128, 32);
      const pos = ringGeo.attributes.position;
      const uv = ringGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const len = Math.sqrt(vx * vx + vy * vy);
        const norm = (len - innerR) / (outerR - innerR);
        const angle = Math.atan2(vy, vx);
        const v = (angle + Math.PI) / (Math.PI * 2);
        uv.setXY(i, norm, v);
      }
      uv.needsUpdate = true;

      const ringTex = texLoader.load(cfg.ringTex || "/textures/saturn_ring_color.webp");
      ringMat = new THREE.MeshStandardMaterial({
        map: ringTex,
        alphaMap: ringTex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.95,
        roughness: 0.35,
        metalness: 0.05,
      });
      ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = Math.PI / 2;
      planetGroup.add(ringMesh);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.autoRotate = false;

    // Throttle rendering loop to 30 FPS maximum to prevent CPU/GPU overload
    const TARGET_FPS = 30;
    const FRAME_INTERVAL_MS = 1000 / TARGET_FPS;
    let lastFrameTime = 0;
    let rafId = 0;

    const animate = (now: number) => {
      if (isDisposed) return;
      rafId = requestAnimationFrame(animate);

      // Only perform work and render if card is visible in viewport and tab is active
      if (!isVisibleRef.current || !isPageVisible) return;

      if (now - lastFrameTime < FRAME_INTERVAL_MS) return;
      lastFrameTime = now;

      mesh.rotation.y += cfg.rotSpeed ? cfg.rotSpeed * 0.8 : 0.003;
      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    const handleResize = () => {
      if (!container || isDisposed) return;
      const nw = container.clientWidth || 220;
      const nh = container.clientHeight || 176;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener("resize", handleResize);

    return () => {
      isDisposed = true;
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", handleResize);
      renderer.dispose();
      geo.dispose();
      mat.dispose();
      if (ringGeo) ringGeo.dispose();
      if (ringMat) ringMat.dispose();
      if (renderer.domElement && renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hasBeenInView]);

  const bgStyle = cfg.radialGlow
    ? { background: cfg.radialGlow }
    : { background: "radial-gradient(circle at center, rgba(56,189,248,0.2) 0%, transparent 70%)" };

  return (
    <div className="w-full h-44 flex items-center justify-center relative touch-pan-y rounded-xl overflow-hidden" style={bgStyle}>
      <div
        ref={containerRef}
        className="w-full h-44 flex items-center justify-center cursor-grab active:cursor-grabbing relative"
      />
    </div>
  );
}

function PlanetCard({
  planet,
  globalViewMode,
  onSimulate,
}: {
  planet: PlanetData;
  globalViewMode: "3d" | "sim";
  onSimulate: (planet: PlanetData) => void;
}) {
  const locale = useLocale();
  const messages = (useMessages() as Record<string, string>) || {};
  const t = useTranslations();

  const getTxt = (key: string, fallback: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const val = messages[key] || t(key as any);
    return val && val.trim() !== "" ? val : fallback;
  };

  const key = normalizePlanetKey(planet.name);
  const simData = PLANET_SIM_DATA[key];
  const [localViewMode, setLocalViewMode] = useState<"3d" | "sim">(globalViewMode);
  const [eyepiece, setEyepiece] = useState<"25mm" | "10mm" | "6mm">("10mm");

  // Keep local mode in sync when user toggles global header view switch
  useEffect(() => {
    setTimeout(() => setLocalViewMode(globalViewMode), 0);
  }, [globalViewMode]);

  const eyepieceHudDefault =
    eyepiece === "25mm"
      ? locale === "pt"
        ? "25mm Plössl (48x Campo Largo)"
        : locale === "es"
        ? "25mm Plössl (48x Campo Ancho)"
        : "25mm Plössl (48x Wide)"
      : eyepiece === "6mm"
      ? locale === "pt"
        ? "6mm Planetária (200x Alta)"
        : locale === "es"
        ? "6mm Planetaria (200x Alta)"
        : "6mm Planetary (200x High)"
      : locale === "pt"
      ? "Ocular 10mm (120x Médio)"
      : locale === "es"
      ? "Ocular 10mm (120x Medio)"
      : "10mm Eyepiece (120x Mid)";

  const eyepieceHudKey =
    eyepiece === "25mm"
      ? "eyepiece_hud_25mm"
      : eyepiece === "6mm"
      ? "eyepiece_hud_6mm"
      : "eyepiece_hud_10mm";

  const SCOPE_EXPECT_DICT: Record<string, { pt: string; es: string; en: string }> = {
    jupiter: {
      pt: "Faixas de nuvens e 4 luas galileanas (Io, Europa, Ganímedes, Calisto) claramente visíveis em telescópios de 70mm+.",
      es: "Franjas nubladas y 4 lunas galileanas (Ío, Europa, Ganimedes, Calisto) claramente visibles en telescopios de 70mm+.",
      en: "Cloud belts & 4 Galilean Moons (Io, Europa, Ganymede, Callisto) clearly visible in 70mm+ scope.",
    },
    saturn: {
      pt: "Nítidos anéis dourados, divisão de Cassini e a brilhante lua Titã visíveis em pequenos telescópios de 60mm+.",
      es: "Nítidos anillos dorados, división de Cassini y la brillante luna Titán visibles en pequeños telescopios de 60mm+.",
      en: "Crisp golden rings, Cassini division gap & bright moon Titan visible in small 60mm+ scope.",
    },
    mars: {
      pt: "Disco avermelhado com calotas polares de gelo e marcas escuras de Syrtis Major visíveis a 150x+ de ampliação.",
      es: "Disco rojizo con casquetes polares de hielo y marcas oscuras de Syrtis Major visibles a 150x+ de aumento.",
      en: "Reddish disc with white polar ice caps & Syrtis Major dark markings visible at 150x+ magnification.",
    },
    venus: {
      pt: "Fase crescente ou gibosa amarelada deslumbrante claramente visível através de pequeno telescópio ou binóculos 10x50.",
      es: "Deslumbrante fase creciente o gibosa amarillenta claramente visible a través de un pequeño telescopio o binoculares 10x50.",
      en: "Dazzling yellowish crescent or gibbous phase visible clearly through small scope or 10x50 binos.",
    },
    mercury: {
      pt: "Pequeno disco crescente craterado visível perto do horizonte durante o crepúsculo vespertino/matutino.",
      es: "Pequeño disco creciente craterizado visible cerca del horizonte durante el crepúsculo vespertino/matutino.",
      en: "Small cratered crescent disc visible near horizon during evening/morning twilight window.",
    },
    uranus: {
      pt: "Disco pálido ciano/turquesa distinto visível através de telescópios de 4\"+ em céu escuro.",
      es: "Disco pálido cian/turquesa distinto visible a través de telescopios de 4\"+ en cielo oscuro.",
      en: "Distinct pale cyan/turquoise disk visible through 4\"+ telescopes in dark sky.",
    },
    neptune: {
      pt: "Pequeno disco azul-celeste estrelado visível através de telescópio astronômico de 6\"+.",
      es: "Pequeño disco azul celeste estelar visible a través de un telescopio astronómico de 6\"+.",
      en: "Tiny deep azure-blue star-like disc visible through 6\"+ astronomical telescope.",
    },
  };

  const expObj = SCOPE_EXPECT_DICT[key];
  const expDefault = expObj
    ? locale === "pt"
      ? expObj.pt
      : locale === "es"
      ? expObj.es
      : expObj.en
    : simData?.expectNote || "";

  const expectText = getTxt(`scope_expect_${key}`, expDefault);

  const PLANET_AMBIENT_GLOW: Record<string, string> = {
    mercury: "radial-gradient(circle at 50% 42%, rgba(226,232,240,0.22) 0%, transparent 62%)",
    venus: "radial-gradient(circle at 50% 42%, rgba(253,230,138,0.26) 0%, transparent 62%)",
    mars: "radial-gradient(circle at 50% 42%, rgba(249,115,22,0.28) 0%, transparent 62%)",
    jupiter: "radial-gradient(circle at 50% 42%, rgba(245,158,11,0.26) 0%, transparent 62%)",
    saturn: "radial-gradient(circle at 50% 42%, rgba(251,191,36,0.26) 0%, transparent 62%)",
    uranus: "radial-gradient(circle at 50% 42%, rgba(34,211,238,0.24) 0%, transparent 62%)",
    neptune: "radial-gradient(circle at 50% 42%, rgba(59,130,246,0.30) 0%, transparent 62%)",
  };
  const ambientGlow = PLANET_AMBIENT_GLOW[key] || "radial-gradient(circle at 50% 42%, rgba(255,255,255,0.08) 0%, transparent 65%)";

  return (
    <div
      className="liquid-glass relative rounded-[22px] p-4 flex flex-col justify-between transition-all duration-300 hover:border-white/[0.22] hover:-translate-y-0.5 overflow-hidden group"
      style={{ backgroundImage: ambientGlow }}
    >
      <div className="relative z-20">
        {/* Card Header: Clean Name + Constellation + Direction Pill */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <span className="text-lg opacity-80">{planet.emoji}</span>
            <div>
              <h3 className="text-base font-semibold text-white tracking-tight leading-tight">
                {localizePlanetName(planet.name, locale)}
              </h3>
              <span className="text-[0.65rem] font-mono text-zinc-400">
                {planet.constellation}
              </span>
            </div>
          </div>
          <span className="liquid-pill rounded-full px-2.5 py-0.5 font-mono text-[0.65rem] font-medium text-zinc-200">
            {planet.direction || "E"}
          </span>
        </div>

        {/* Sleek Liquid Glass Segmented Toggle (3D Globe vs Scope View) */}
        {simData && (
          <div className="grid grid-cols-2 gap-1 mb-3 bg-white/[0.04] border border-white/[0.08] p-1 rounded-full">
            <button
              type="button"
              onClick={() => setLocalViewMode("3d")}
              className={`py-1 text-[0.68rem] font-medium rounded-full transition-all cursor-pointer ${
                localViewMode === "3d"
                  ? "bg-white/[0.16] text-white border border-white/[0.22] shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              {getTxt("planet_btn_3d_globe", "3D Globe").replace(/^🌐\s*/, "")}
            </button>
            <button
              type="button"
              onClick={() => setLocalViewMode("sim")}
              className={`py-1 text-[0.68rem] font-medium rounded-full transition-all cursor-pointer ${
                localViewMode === "sim"
                  ? "bg-white/[0.16] text-white border border-white/[0.22] shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              {getTxt("planet_btn_scope_view", "Scope View").replace(/^🔭\s*/, "")}
            </button>
          </div>
        )}

        {/* Viewport Display: 3D Globe OR Optical Telescope Eyepiece */}
        {localViewMode === "sim" && simData ? (
          <div className="w-full h-44 rounded-2xl overflow-hidden relative border border-white/[0.1] bg-black/80 group/sim flex items-center justify-center">
            <div className="relative w-36 h-36 rounded-full border-[5px] border-zinc-800 bg-black shadow-[inset_0_0_25px_#000,0_0_20px_rgba(0,0,0,0.95)] flex items-center justify-center overflow-hidden z-10">
              <EyepieceSimulation
                targetName={planet.name}
                magnification={eyepiece === "25mm" ? 48 : eyepiece === "6mm" ? 200 : 120}
                seeingSim={true}
                eyepieceFov={68}
              />
              <div className="absolute inset-0 rounded-full shadow-[inset_0_0_15px_rgba(0,0,0,0.95)] pointer-events-none z-20" />
            </div>

            <div className="absolute top-2.5 left-2.5 liquid-pill px-2.5 py-0.5 rounded-full text-[0.6rem] font-mono text-zinc-200 z-30">
              {getTxt(eyepieceHudKey, eyepieceHudDefault)}
            </div>

            <div className="absolute bottom-2 left-2 right-2 flex items-center justify-center gap-1 bg-slate-950/85 border border-white/[0.12] p-1 rounded-full backdrop-blur-md z-30">
              {(["25mm", "10mm", "6mm"] as const).map((ep) => (
                <button
                  key={ep}
                  type="button"
                  onClick={() => setEyepiece(ep)}
                  className={`px-2.5 py-0.5 text-[0.6rem] font-mono font-medium rounded-full transition-all cursor-pointer ${
                    eyepiece === ep
                      ? "bg-white/[0.18] text-white border border-white/[0.24]"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {ep === "25mm" ? "25mm (48×)" : ep === "10mm" ? "10mm (120×)" : "6mm (200×)"}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <Planet3DCanvas name={planet.name} />
        )}
      </div>

      <div className="relative z-20 mt-3 space-y-2.5">
        {/* Sleek Neutral Glass Optics Note (Replaces Purple AI Box) */}
        {simData && (
          <div className="rounded-xl bg-white/[0.035] border border-white/[0.08] p-2.5 text-[0.7rem] text-zinc-300 leading-relaxed">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-medium text-zinc-200 text-[0.68rem]">
                {localizeMinScope(simData.minScope, locale)}
              </span>
              <button
                type="button"
                onClick={() => onSimulate(planet)}
                className="liquid-pill hover:bg-white/[0.14] rounded-full px-2.5 py-0.5 text-[0.65rem] font-medium text-white transition-all cursor-pointer"
              >
                {getTxt("planet_fov_preview", "FOV Preview")}
              </button>
            </div>
            <p className="text-zinc-400 line-clamp-2">{expectText}</p>
          </div>
        )}

        <div className="border-t border-white/[0.08] pt-2.5 text-xs flex flex-col gap-1">
          <span className={`font-medium flex items-center gap-1.5 ${planet.visible_tonight ? "text-emerald-300" : "text-zinc-500"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${planet.visible_tonight ? "bg-emerald-400" : "bg-zinc-600"}`} />
            {planet.visible_tonight ? t("visible_tonight") : t("not_visible_tonight")}
          </span>
          <p className="text-[0.75rem] text-slate-300 leading-snug line-clamp-2 mt-0.5">
            {localizePlanetHowToFind(planet.how_to_find, locale)}
          </p>
          <span className="text-[0.7rem] text-slate-400 font-mono mt-0.5">
            {t("lbl_rise").replace(/:+$/, "")}: {(planet.rise_time || "N/A").replace(/^:\s*/, "")} · {t("lbl_set").replace(/:+$/, "")}: {(planet.set_time || "N/A").replace(/^:\s*/, "")}
          </span>
        </div>
      </div>
    </div>
  );
}

const swrFetcher = (url: string) => fetch(url).then((r) => r.json());

export default function PlanetGrid({ planets: initialPlanets = [] }: { planets?: PlanetData[] }) {
  const locale = useLocale();
  const messages = (useMessages() as Record<string, string>) || {};
  const t = useTranslations();
  const coords = useClientLocation();
  const locQuery = coords ? `&lat=${coords.lat}&lon=${coords.lon}` : "";

  const { data: swrData } = useSWR<{ planets: PlanetData[] }>(`/api/planets?lang=${locale}${locQuery}`, swrFetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 60000,
  });

  const displayPlanets = swrData?.planets && swrData.planets.length > 0 ? swrData.planets : initialPlanets;

  const getTxt = (key: string, fallback: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const val = messages[key] || t(key as any);
    return val && val.trim() !== "" ? val : fallback;
  };

  const [globalViewMode, setGlobalViewMode] = useState<"3d" | "sim">("3d");
  const [fovPlanet, setFovPlanet] = useState<PlanetData | null>(null);

  const handleSimulate = (p: PlanetData) => {
    setFovPlanet(p);
  };

  const getRaDec = (p: PlanetData) => {
    if (p.ra_hours != null && p.dec_degrees != null) {
      return { raDeg: p.ra_hours * 15, decDeg: p.dec_degrees };
    }
    const key = p.name.toLowerCase();
    const fallback = PLANET_SIM_DATA[key]?.approxRaDec || { ra: 100, dec: 20 };
    return { raDeg: fallback.ra, decDeg: fallback.dec };
  };

  return (
    <section id="card-planets" className="liquid-glass rounded-[24px] w-full mb-8 overflow-hidden">
      <div className="flex items-center justify-between flex-wrap gap-3 border-b border-white/[0.08] px-6 py-4 bg-white/[0.02]">
        <div className="flex items-center gap-2.5">
          <Icon name="orbit" className="h-4 w-4 text-zinc-300" />
          <h2 className="text-base font-semibold text-white tracking-tight">
            {t("planets_tonight")}
          </h2>
        </div>

        {/* Global View Mode Toggle — Liquid Glass Pill */}
        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center bg-white/[0.04] border border-white/[0.09] p-1 rounded-full text-xs">
            <button
              type="button"
              onClick={() => setGlobalViewMode("3d")}
              className={`px-3.5 py-1 font-medium rounded-full transition-all cursor-pointer ${
                globalViewMode === "3d"
                  ? "bg-white/[0.16] text-white border border-white/[0.22] shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              {getTxt("planets_view_3d_globes", locale === "pt" || locale === "es" ? "Globos 3D" : "3D Globes")}
            </button>
            <button
              type="button"
              onClick={() => setGlobalViewMode("sim")}
              className={`px-3.5 py-1 font-medium rounded-full transition-all cursor-pointer ${
                globalViewMode === "sim"
                  ? "bg-white/[0.16] text-white border border-white/[0.22] shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200 border border-transparent"
              }`}
            >
              {getTxt("planets_view_scope_views", locale === "pt" ? "Vistas de Telescópio" : locale === "es" ? "Vistas de Telescopio" : "Scope Views")}
            </button>
          </div>

          <SourceTooltip
            source="NASA JPL & Skyfield"
            description={t("source_planets_desc")}
            attribution={t("source_planets_attr")}
          />
        </div>
      </div>

      <div className="p-6">
        {displayPlanets.length === 0 ? (
          <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-400">
            {t("planet_data_unavailable")}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {displayPlanets.map((p) => (
              <PlanetCard
                key={p.name}
                planet={p}
                globalViewMode={globalViewMode}
                onSimulate={handleSimulate}
              />
            ))}
          </div>
        )}
      </div>

      {fovPlanet && (
        <FovModal
          open
          onClose={() => setFovPlanet(null)}
          raDeg={getRaDec(fovPlanet).raDeg}
          decDeg={getRaDec(fovPlanet).decDeg}
          targetName={fovPlanet.name}
        />
      )}
    </section>
  );
}

