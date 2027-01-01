"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import Icon from "./Icon";
import GalleryButton from "./GalleryButton";
import type { MoonData } from "@/types";
import { addToPlan } from "@/hooks/useNightPlan";
import { useTranslations, useLocale } from "next-intl";
import SourceTooltip from "./SourceTooltip";
import { MOON_FACT_STORAGE_KEY_PREFIX } from "@/lib/constants";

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

function Moon3DWidget({ illumination_pct, phase_name }: { illumination_pct: number; phase_name: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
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

    const w = container.clientWidth || 200;
    const h = container.clientHeight || 180;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 100);
    camera.position.z = 3.2;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    renderer.domElement.setAttribute("data-transparent", "true");
    renderer.domElement.style.backgroundColor = "transparent";

    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    container.appendChild(renderer.domElement);

    // Deep ambient starlight
    scene.add(new THREE.AmbientLight(0x1a2238, 0.45));

    // Directional sunlight mapped precisely to lunar phase angle
    const pName = (phase_name ?? "").toLowerCase();
    const isWaxing = !(pName.includes("waning") || pName.includes("last") || pName.includes("third") || pName.includes("3q"));
    const fraction = Math.max(0, Math.min(100, illumination_pct)) / 100;
    let angle = Math.PI * (1 - fraction);
    if (!isWaxing) angle = -Math.PI * (1 - fraction);

    const dirLight = new THREE.DirectionalLight(0xfff8ee, 2.2);
    dirLight.position.set(Math.sin(angle) * 4, 0.4, Math.cos(angle) * 4);
    scene.add(dirLight);

    // Soft earthshine bounce light on the unlit limb
    const earthshine = new THREE.DirectionalLight(0x38bdf8, 0.25);
    earthshine.position.set(-Math.sin(angle) * 3, -0.2, -Math.cos(angle) * 3);
    scene.add(earthshine);

    const geo = new THREE.SphereGeometry(1, 48, 48);
    const texLoader = new THREE.TextureLoader();
    const moonTex = texLoader.load("/textures/moon_texture.webp");
    moonTex.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshStandardMaterial({
      map: moonTex,
      bumpMap: new THREE.CanvasTexture(makePlanetBump("moon")),
      bumpScale: 0.02,
      roughness: 0.9,
      metalness: 0.02,
    });

    const mesh = new THREE.Mesh(geo, mat);
    scene.add(mesh);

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

      mesh.rotation.y += 0.0012;
      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    const handleResize = () => {
      if (!container || isDisposed) return;
      const nw = container.clientWidth || 200;
      const nh = container.clientHeight || 180;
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
      if (renderer.domElement && renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
  }, [illumination_pct, phase_name, hasBeenInView]);

  return (
    <div
      className="w-full h-44 flex items-center justify-center relative touch-pan-y rounded-xl overflow-hidden"
      style={{ background: "radial-gradient(circle at center, rgba(30,40,60,0.35) 0%, transparent 70%)" }}
    >
      <div
        ref={containerRef}
        className="w-full h-44 flex items-center justify-center cursor-grab active:cursor-grabbing relative"
      />
    </div>
  );
}

function useMoonFact(fresh: string | undefined) {
  const locale = useLocale();
  const [cached, setCached] = useState<string | null>(null);

  useEffect(() => {
    const key = `${MOON_FACT_STORAGE_KEY_PREFIX}${locale}`;
    if (fresh) {
      localStorage.setItem(key, fresh);
      setTimeout(() => setCached(fresh), 0);
    } else {
      setTimeout(() => setCached(localStorage.getItem(key)), 0);
    }
  }, [fresh, locale]);

  return fresh ?? cached;
}

export default function MoonCard({ moon, moonFact }: { moon: MoonData | null; moonFact?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const fact = useMoonFact(moonFact);

  const fmtCountdown = (val?: string) => {
    if (!val) return "—";
    if (locale === "pt") return val.replace("(in ", "(em ").replace("(today)", "(hoje)");
    if (locale === "es") return val.replace("(in ", "(en ").replace("(today)", "(hoy)");
    return val;
  };
  
  // Keep the placeholder through hydration, then swap in the WebGL widget on the next frame.
  // This avoids the SSR/client markup mismatch and satisfies react-hooks/set-state-in-effect.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  function addMoonToPlan() {
    const err = addToPlan("moon", "🌙 The Moon");
    if (err) alert(err);
  }

  if (!moon) {
    return (
      <div className="card p-5 h-full">
        <p className="text-sm text-red-400">Moon data unavailable.</p>
      </div>
    );
  }

  return (
    <div className="card card-body flex flex-col h-full select-none touch-pan-y">
      <div className="flex items-center gap-2 mb-3">
        <Icon name="moon" className="h-5 w-5 text-amber-400" />
        <h3 className="text-[0.92rem] font-semibold text-zinc-100 tracking-wide">{t("moon_card_title")}</h3>
        <div className="ml-auto flex items-center gap-2">
          <SourceTooltip
            source="NASA JPL DE421"
            description={t("source_moon_desc")}
            attribution={t("source_moon_attr")}
          />
          <span className="text-xs text-zinc-400 font-mono font-bold">{moon.illumination_pct}%</span>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <GalleryButton targetId="moon" targetName="Moon" />
        <button
          onClick={addMoonToPlan}
          className="flex items-center gap-1 rounded-lg bg-white/5 border border-white/10 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10 transition-colors cursor-pointer"
        >
          {t("btn_add_moon_to_plan")}
        </button>
      </div>

      <div className="flex items-center gap-3 mb-3">
        <p className="text-base font-semibold text-zinc-100">{moon.phase_name}</p>
      </div>

      <div className="w-full rounded-full bg-white/10 h-2 overflow-hidden mb-3">
        <div
          className="h-full rounded-full bg-gradient-to-r from-amber-600 to-amber-300 transition-all"
          style={{ width: `${moon.illumination_pct}%` }}
        />
      </div>

      {/* 3D Moon Widget with pointer-events-none so scrolling glides down page */}
      {mounted ? (
        <Moon3DWidget illumination_pct={moon.illumination_pct} phase_name={moon.phase_name} />
      ) : (
        <div className="w-full h-44 flex items-center justify-center rounded-lg bg-white/5 animate-pulse" />
      )}

      {(moon.moonrise || moon.moonset || moon.altitude_deg != null) && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-300 font-mono">
          {moon.moonrise && (
            <span>{t("lbl_rise")} <span className="text-sky-300 font-semibold">{moon.moonrise}</span></span>
          )}
          {moon.moonset && (
            <span>{t("lbl_set")} <span className="text-sky-300 font-semibold">{moon.moonset}</span></span>
          )}
          {moon.altitude_deg != null && (
            <span>
              {t("lbl_alt")}{" "}
              <span className="text-amber-300 font-semibold">
                {moon.altitude_deg}° {moon.direction ?? ""}
              </span>
              {moon.azimuth_deg != null && (
                <span className="text-zinc-500 ml-1">(Az {Math.round(moon.azimuth_deg)}°)</span>
              )}
            </span>
          )}
        </div>
      )}

      {/* Live Lunar Telemetry Grid (JPL DE421) */}
      <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-white/[0.09] text-xs">
        <div className="bg-slate-950/70 p-2.5 rounded-xl border border-white/[0.08]">
          <span className="text-[0.62rem] uppercase tracking-wider text-zinc-400 font-semibold block mb-0.5">{t("moon_lbl_distance")}</span>
          <span className="font-mono text-zinc-100 font-semibold">
            {moon.distance_km ? `${moon.distance_km.toLocaleString()} km` : "~384,400 km"}
          </span>
          {moon.orbit_status && (
            <span className="block text-[0.62rem] text-zinc-400 mt-0.5 truncate">{moon.orbit_status}</span>
          )}
        </div>

        <div className="bg-slate-950/70 p-2.5 rounded-xl border border-white/[0.08]">
          <span className="text-[0.62rem] uppercase tracking-wider text-zinc-400 font-semibold block mb-0.5">{t("moon_lbl_age_size")}</span>
          <span className="font-mono text-zinc-100 font-semibold">
            {moon.lunar_age_days != null ? `${moon.lunar_age_days}d / 29.5d` : `${moon.illumination_pct}%`}
          </span>
          {moon.angular_diameter_arcmin != null && (
            <span className="block text-[0.62rem] font-mono text-sky-300 mt-0.5">
              Ø {moon.angular_diameter_arcmin}&apos; {t("moon_lbl_apparent")}
            </span>
          )}
        </div>

        <div className="bg-slate-950/70 p-2.5 rounded-xl border border-white/[0.08]">
          <span className="text-[0.62rem] uppercase tracking-wider text-zinc-400 font-semibold block mb-0.5">{t("moon_lbl_next_full")}</span>
          <span className="font-mono text-amber-200 font-semibold">{fmtCountdown(moon.next_full_moon)}</span>
        </div>

        <div className="bg-slate-950/70 p-2.5 rounded-xl border border-white/[0.08]">
          <span className="text-[0.62rem] uppercase tracking-wider text-zinc-400 font-semibold block mb-0.5">{t("moon_lbl_next_new")}</span>
          <span className="font-mono text-sky-200 font-semibold">{fmtCountdown(moon.next_new_moon)}</span>
        </div>

        <div className="col-span-2 bg-slate-950/70 p-2.5 rounded-xl border border-white/[0.08]">
          <div className="flex items-center justify-between gap-2 mb-0.5">
            <span className="text-[0.62rem] uppercase tracking-wider text-sky-300 font-semibold">{t("moon_lbl_terminator")}</span>
            <span className="text-[0.62rem] font-mono text-amber-300">{moon.best_filter || "ND Moon Filter"}</span>
          </div>
          <span className="text-zinc-200 font-medium leading-snug block">
            {moon.terminator_feature || "Sea of Tranquility & Tycho Crater rim relief"}
          </span>
        </div>

        {moon.imaging_tip && (
          <div className="col-span-2 bg-white/[0.04] p-2.5 rounded-xl border border-white/[0.09]">
            <span className="text-[0.62rem] uppercase tracking-wider text-zinc-400 font-semibold block mb-0.5">
              {t("moon_lbl_imaging_guide")}
            </span>
            <span className="text-zinc-200 leading-relaxed block">{moon.imaging_tip}</span>
          </div>
        )}
      </div>

      {moon.dso_impact && (
        <p className="mt-3 text-xs text-zinc-200 font-medium leading-relaxed bg-white/[0.04] border border-white/[0.1] p-2.5 rounded-xl">{moon.dso_impact}</p>
      )}

      {fact && (
        <div className="mt-3 pt-2.5 border-t border-white/[0.08]">
          <p className="text-xs text-zinc-400 leading-relaxed italic">{fact}</p>
        </div>
      )}
    </div>
  );
}
