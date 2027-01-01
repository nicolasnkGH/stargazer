"use client";

import React, { useState, useEffect } from "react";
import useSWR from "swr";
import { useTranslations, useLocale } from "next-intl";
import { API_BASE } from "@/lib/constants";
import { localizeTargetName } from "@/lib/localize-astro";
import type { GalleryEntry } from "@/types";

const fetcher = (url: string) =>
  fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

export default function LiquidGlassHero() {
  const t = useTranslations();
  const locale = useLocale();
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [sliderPos, setSliderPos] = useState(42);

  const { data: galleryEntries } = useSWR<GalleryEntry[] | null>(
    `${API_BASE}/gallery`,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 60000 }
  );

  const slides = galleryEntries && galleryEntries.length > 0 ? galleryEntries.slice(0, 8) : [];
  const safeIndex = slides.length > 0 ? activeIndex % slides.length : 0;
  const featured = slides.length > 0 ? slides[safeIndex] : null;

  useEffect(() => {
    if (slides.length <= 1 || isPaused) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [slides.length, isPaused]);

  const navigateTab = (tab: string) => {
    window.dispatchEvent(new CustomEvent("sg-navigate-tab", { detail: { tab } }));
    const el = document.getElementById("dashboard-tabs-anchor");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const goPrev = () => {
    if (slides.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length);
  };

  const goNext = () => {
    if (slides.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % slides.length);
  };

  return (
    <section className="w-full max-w-[1600px] mx-auto px-2 sm:px-8 pt-3 pb-0 relative z-10">
      {/* Sleek Full-Width Widescreen Best Shots Carousel (Single Hero Focal Point) */}
      <div
        className="w-full liquid-glass rounded-[22px] overflow-hidden flex flex-col justify-between group"
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
      >
        <div className="relative h-60 sm:h-[310px] lg:h-[360px] w-full select-none overflow-hidden bg-black">
          {featured ? (
            <>
              {/* Soft ambient color backdrop (tiny 320px WebP, blurred) so widescreen frame glows naturally */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={`bg-${featured.id}`}
                src={`${API_BASE}/gallery/image/${featured.id}?w=320`}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 w-full h-full object-cover object-center blur-3xl scale-125 opacity-35 pointer-events-none transition-opacity duration-700"
              />
              {/* Crisp foreground capture with soft radial edge feathering (eliminates vertical letterboxing seams) */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                key={`main-${featured.id}`}
                src={`${API_BASE}/gallery/image/${featured.id}?w=1200`}
                alt={featured.target_name}
                style={{
                  maskImage: "radial-gradient(circle, black 48%, transparent 90%)",
                  WebkitMaskImage: "radial-gradient(circle, black 48%, transparent 90%)",
                }}
                className="absolute inset-0 w-full h-full object-contain object-center transition-opacity duration-500"
              />

              {featured.has_raw_preview && (
                <>
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      key={`raw-${featured.id}`}
                      src={`${API_BASE}/gallery/image/${featured.id}/raw`}
                      alt={`${featured.target_name} raw linear`}
                      className="w-full h-full object-contain object-center"
                    />
                  </div>
                  <span className="absolute top-3.5 left-4 z-20 bg-slate-950/80 border border-white/15 backdrop-blur-md rounded-full px-3 py-1 text-[0.65rem] font-mono tracking-wide text-zinc-200">
                    {t("hero_raw_label")}
                  </span>
                  <span className="absolute top-3.5 right-4 z-20 bg-slate-950/80 border border-white/15 backdrop-blur-md rounded-full px-3 py-1 text-[0.65rem] font-mono tracking-wide text-white">
                    {t("hero_processed_label")}
                  </span>
                  <div
                    className="absolute top-0 bottom-0 w-px bg-white/75 z-20 pointer-events-none"
                    style={{ left: `${sliderPos}%` }}
                  >
                    <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-8 w-8 rounded-full bg-slate-950/80 border border-white/25 backdrop-blur-md flex items-center justify-center text-xs text-white shadow-lg">
                      ⇄
                    </div>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={95}
                    value={sliderPos}
                    onChange={(e) => setSliderPos(Number(e.target.value))}
                    aria-label="Compare raw linear stack and final processed capture"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-30"
                  />
                </>
              )}

              {slides.length > 1 && (
                <div className="absolute top-3 right-3 z-40 inline-flex items-center gap-1 rounded-full bg-slate-950/80 border border-white/20 backdrop-blur-md p-1 shadow-lg">
                  <button
                    type="button"
                    onClick={goPrev}
                    aria-label="Previous capture"
                    className="h-7 w-7 rounded-full flex items-center justify-center text-white/90 hover:bg-white/20 transition-all cursor-pointer"
                  >
                    ‹
                  </button>
                  <span className="text-[0.62rem] font-mono text-zinc-300 px-1">
                    {safeIndex + 1}/{slides.length}
                  </span>
                  <button
                    type="button"
                    onClick={goNext}
                    aria-label="Next capture"
                    className="h-7 w-7 rounded-full flex items-center justify-center text-white/90 hover:bg-white/20 transition-all cursor-pointer"
                  >
                    ›
                  </button>
                </div>
              )}
            </>
          ) : (
            <div
              className="absolute inset-0"
              style={{
                background:
                  "radial-gradient(circle at 38% 48%, rgba(244,63,94,0.22) 0%, rgba(56,189,248,0.14) 36%, rgba(6,10,23,0.96) 76%)",
              }}
            />
          )}

          {/* Editorial Bottom Scrim Overlay */}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-transparent px-5 sm:px-7 pb-4 pt-16 z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="pointer-events-none">
              <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                {featured?.filter && (
                  <span className="bg-slate-950/80 border border-white/15 backdrop-blur-md rounded-full px-2.5 py-0.5 text-[0.65rem] font-mono text-zinc-100">
                    {featured.filter}
                  </span>
                )}
                {(featured?.equipment || featured?.gear) && (
                  <span className="bg-slate-950/80 border border-white/15 backdrop-blur-md rounded-full px-2.5 py-0.5 text-[0.65rem] font-mono text-zinc-200">
                    {featured.equipment || featured.gear}
                  </span>
                )}
                {featured?.total_integration && (
                  <span className="bg-slate-950/80 border border-white/15 backdrop-blur-md rounded-full px-2.5 py-0.5 text-[0.65rem] font-mono text-zinc-100">
                    {featured.total_integration}
                  </span>
                )}
                {featured?.gain_iso && (
                  <span className="bg-slate-950/80 border border-white/15 backdrop-blur-md rounded-full px-2.5 py-0.5 text-[0.65rem] font-mono text-zinc-200">
                    {featured.gain_iso}
                  </span>
                )}
              </div>
              <h1 className="text-xl sm:text-3xl font-semibold tracking-tight text-white">
                {featured ? localizeTargetName(featured.target_name, locale) : t("hero_fallback_title")}
              </h1>
              <div className="text-xs text-zinc-300 font-mono mt-0.5">
                {featured
                  ? `${featured.author || "Observatory"} · ${featured.capture_date || ""}`
                  : t("hero_fallback_sub")}
              </div>
            </div>

            <div className="flex items-center gap-3 z-20">
              {slides.length > 1 && (
                <div className="flex items-center gap-1.5 mr-1">
                  {slides.map((s, i) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setActiveIndex(i)}
                      aria-label={`View slide ${i + 1}: ${s.target_name}`}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        i === safeIndex ? "w-5 bg-white/95" : "w-1.5 bg-white/20 hover:bg-white/55"
                      }`}
                    />
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => navigateTab("showcase")}
                className="bg-slate-950/80 hover:bg-white/20 border border-white/20 backdrop-blur-md rounded-full px-3.5 py-1.5 text-xs font-medium text-white transition-all cursor-pointer"
              >
                {t("hero_all_captures")}{slides.length > 0 ? ` (${galleryEntries?.length || slides.length})` : ""}
              </button>
              <button
                type="button"
                onClick={() => navigateTab("ai")}
                className="rounded-full bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/45 text-sky-100 backdrop-blur-md px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer"
              >
                {t("hero_skyfinder_btn")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
