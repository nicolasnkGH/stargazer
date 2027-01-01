"use client";

import React, { useState, useEffect } from "react";
import useSWR from "swr";
import { useTranslations, useLocale, useMessages } from "next-intl";
import Icon from "./Icon";
import type { MustSeeTarget, ViewingPick, ViewingPicksByMode } from "@/types";
import { API_BASE } from "@/lib/constants";
import { addToPlan } from "@/hooks/useNightPlan";
import { showToast } from "@/lib/toast";

import { useClientLocation } from "@/hooks/useClientLocation";

interface AiTargetsProps {
  bestTargets?: MustSeeTarget[];
  mustSee?: MustSeeTarget[];
}

type ViewingMode = "astrophotography" | "telescope" | "bare_eye";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export default function AiTargets({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  bestTargets = [],
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  mustSee = [],
}: AiTargetsProps) {
  const locale = useLocale();
  const messages = (useMessages() as Record<string, string>) || {};
  const t = useTranslations();
  const coords = useClientLocation();
  const [activeMode, setActiveMode] = useState<ViewingMode>("astrophotography");

  useEffect(() => {
    const handler = (e: Event) => {
      const mode = (e as CustomEvent<{ mode?: ViewingMode }>).detail?.mode;
      if (mode) setActiveMode(mode);
    };
    window.addEventListener("sg-set-skyfinder-mode", handler);
    return () => window.removeEventListener("sg-set-skyfinder-mode", handler);
  }, []);

  const lang = locale || "en";
  const locQuery = coords ? `&lat=${coords.lat}&lon=${coords.lon}` : "";
  const { data: seeingData } = useSWR(`${API_BASE}/seeing/ai?lang=${lang}${locQuery}`, fetcher, {
    revalidateOnFocus: false,
    dedupingInterval: 60000,
  });

  const getTxt = (key: string, fallback: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const val = messages[key] || (t.has(key as any) ? t(key as any) : "");
    return val && val.trim() !== "" ? val : fallback;
  };

  const briefing =
    seeingData?.explanation ||
    seeingData?.seeing_explanation ||
    (locale === "pt"
      ? "Análise de visibilidade AI para hoje à noite com base no seu clima local e poluição luminosa."
      : locale === "es"
      ? "Análisis de visibilidad AI para esta noche basado en su clima local y contaminación lumínica."
      : "AI seeing forecast based on your local weather and light pollution.");

  const rawWindow = seeingData?.best_window;
  const isNoWindow = !rawWindow || ["none", "null", "n/a"].includes(rawWindow.toLowerCase().trim());
  const bestWindow = isNoWindow
    ? !seeingData
      ? (locale === "pt" ? "Calculando janela…" : locale === "es" ? "Calculando ventana…" : "Calculating window…")
      : (seeingData.score ?? 0) >= 6
      ? (locale === "pt" ? "Céu limpo esta noite" : locale === "es" ? "Cielo despejado esta noche" : "Clear skies tonight")
      : (locale === "pt" ? "Sem janela clara hoje" : locale === "es" ? "Sin ventana clara hoy" : "No clear window tonight")
    : rawWindow;

  const viewingPicks: ViewingPicksByMode | undefined = seeingData?.viewing_picks;
  const activePicks: ViewingPick[] = viewingPicks?.[activeMode] || [];
  const recTargets = seeingData?.recommended_targets || [];

  const modeTabs: { id: ViewingMode; icon: string; label: string; shortLabel: string; sub: string; count: number }[] = [
    {
      id: "astrophotography",
      icon: "📸",
      label: getTxt("mode_astro_dwarf3", "Astrophotography"),
      shortLabel: "DWARF 3",
      sub: "DWARF 3 · 2.1°×1.2°",
      count: viewingPicks?.astrophotography?.length || 0,
    },
    {
      id: "telescope",
      icon: "🔭",
      label: getTxt("mode_telescope", "Telescope"),
      shortLabel: getTxt("mode_telescope", "Telescope"),
      sub: getTxt("mode_telescope_sub", "Visual DSOs"),
      count: viewingPicks?.telescope?.length || 0,
    },
    {
      id: "bare_eye",
      icon: "👀",
      label: getTxt("mode_bare_eye", "Bare Eye"),
      shortLabel: getTxt("mode_bare_eye", "Bare Eye"),
      sub: getTxt("mode_bare_eye_sub", "No gear / Binoculars"),
      count: viewingPicks?.bare_eye?.length || 0,
    },
  ];

  const getFramingBadgeClass = (framing?: string) => {
    if (framing === "Ideal Fit") return "border-emerald-400/40 bg-emerald-500/15 text-emerald-300";
    if (framing === "Mosaic") return "border-purple-400/40 bg-purple-500/15 text-purple-300";
    if (framing === "Compact") return "border-sky-400/40 bg-sky-500/15 text-sky-300";
    return "border-zinc-500/40 bg-zinc-500/15 text-zinc-300";
  };

  const didYouKnowText =
    seeingData?.moon_fact ||
    seeingData?.event_of_the_night?.description ||
    messages["motion_iss_0"] ||
    (locale === "pt"
      ? "Os anéis de Saturno são compostos principalmente por pedaços de gelo e rocha."
      : locale === "es"
      ? "Los anillos de Saturno están hechos principalmente de trozos de hielo y roca."
      : "Saturn's rings are mostly made of chunks of ice and rock.");

  return (
    <section id="card-ai-targets" className="liquid-glass rounded-[24px] w-full mb-8 overflow-hidden relative">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4 bg-white/[0.02]">
        <div className="flex items-center gap-2.5">
          <Icon name="compass" className="h-4 w-4 text-zinc-300" />
          <h2 className="text-base font-semibold text-white tracking-tight">
            {getTxt("skyfinder_title", "Live SkyFinder")}
          </h2>
        </div>
        <span className="liquid-pill rounded-full px-3 py-1 text-[0.68rem] font-mono text-zinc-300">
          {getTxt("curated_for_tonight", "Curated for tonight")}
        </span>
      </div>

      {/* Content */}
      <div className="p-6 space-y-6">
        {/* Top Row: Observer Briefing + Celestial Event (No scanlines, pure Liquid Glass) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2 rounded-2xl bg-white/[0.035] border border-white/[0.09] p-5 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                {getTxt("ai_observer_briefing", "Observer's Briefing")}
              </div>
              <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                {briefing}
              </p>
            </div>
            <div className="pt-3.5 border-t border-white/[0.07] mt-4 flex items-center gap-2 text-xs text-zinc-400">
              <Icon name="telescope" className="h-3.5 w-3.5 text-zinc-400 flex-shrink-0" />
              <span>
                {locale === "pt" ? "Melhor janela:" : locale === "es" ? "Mejor ventana:" : "Best window:"}{" "}
                <span className="text-zinc-100 font-mono">{bestWindow}</span>
              </span>
            </div>
          </div>

          <div className="rounded-2xl bg-white/[0.035] border border-white/[0.09] p-5 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                {seeingData?.event_of_the_night?.name || getTxt("celestial_events_title", "Celestial Event")}
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                {seeingData?.event_of_the_night?.description || didYouKnowText}
              </p>
            </div>
            <div className="mt-3 pt-3 border-t border-white/[0.07] flex items-center justify-between">
              <span className="text-[0.65rem] text-zinc-500 font-mono">
                {locale === "pt" ? "Esta semana" : locale === "es" ? "Esta semana" : "This week"}
              </span>
              <button
                type="button"
                onClick={() => {
                  const evtName = seeingData?.event_of_the_night?.name || "Featured Celestial Event";
                  const err = addToPlan("celestial_event", evtName);
                  if (err) showToast(err);
                }}
                className="liquid-pill hover:bg-white/[0.12] rounded-full px-3 py-1 text-[0.7rem] font-medium text-zinc-200 transition-all cursor-pointer"
              >
                + {getTxt("btn_add_to_plan", "Add to Plan")}
              </button>
            </div>
          </div>
        </div>

        {/* Viewing Mode Segmented Selector */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
          <div>
            <h3 className="text-sm font-semibold text-white">
              {getTxt("skyfinder_above_horizon", "Above Your Horizon Right Now")}
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              {activeMode === "astrophotography"
                ? getTxt("skyfinder_desc_astro", "Ranked for Dwarf 3 (2.1° × 1.2° telephoto FOV) with filter & exposure picks for tonight's sky.")
                : activeMode === "telescope"
                ? getTxt("skyfinder_desc_scope", "Deep-sky targets & double stars above 20° altitude matched to your local Bortle class.")
                : getTxt("skyfinder_desc_bare", "Brightest landmarks, clusters, and nebulae visible right now with naked eye or binoculars.")}
            </p>
          </div>

          <div className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-center gap-1 rounded-full bg-slate-950/85 border border-white/[0.15] p-1">
            {modeTabs.map((tab) => {
              const isActive = activeMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveMode(tab.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-full px-2.5 sm:px-4 py-1.5 text-[0.72rem] sm:text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                    isActive
                      ? "bg-white text-slate-950 shadow-sm"
                      : "text-zinc-300 hover:text-white border border-transparent"
                  }`}
                >
                  <span className="sm:hidden">{tab.shortLabel}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                  {tab.count > 0 && (
                    <span className={`font-mono text-[0.62rem] ${isActive ? "text-slate-700" : "text-zinc-400"}`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Target Cards Grid — High-Contrast Smoked Liquid Glass */}
        {activePicks.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {activePicks.map((item) => (
              <div
                key={`${activeMode}-${item.id}`}
                className="rounded-2xl bg-slate-950/80 hover:bg-slate-900/90 border border-white/[0.15] hover:border-white/[0.26] p-4 flex flex-col justify-between transition-all shadow-lg"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-white text-[0.95rem] leading-snug">{item.name}</h4>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs text-zinc-300">
                        {item.type && <span>{item.type}</span>}
                        {item.constellation && <span className="text-zinc-400">· {item.constellation}</span>}
                        {item.magnitude != null && (
                          <span className="font-mono text-sky-300">· mag {item.magnitude}</span>
                        )}
                      </div>
                    </div>
                    {activeMode === "astrophotography" && item.capture_score != null && (
                      <span className="flex-shrink-0 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-xs font-bold font-mono text-emerald-300">
                        {item.capture_score}%
                      </span>
                    )}
                  </div>

                  {/* Live Altitude Progress Bar + Angular Size */}
                  <div className="relative overflow-hidden flex items-center justify-between gap-2 text-xs font-mono text-sky-100 bg-white/[0.04] border border-white/[0.12] rounded-xl px-3 py-1.5">
                    <div
                      className="absolute inset-y-0 left-0 bg-sky-400/20 pointer-events-none transition-all duration-500"
                      style={{ width: `${Math.max(8, Math.min(100, Math.round((item.altitude_deg / 90) * 100)))}%` }}
                    />
                    <span className="relative z-10 font-semibold">{item.altitude_deg}° {item.direction}</span>
                    {item.size_arcmin != null && item.size_arcmin >= 1 && (
                      <span className="relative z-10 text-zinc-300">{item.size_arcmin}&apos;</span>
                    )}
                  </div>

                  {/* Dwarf 3 Specs */}
                  {activeMode === "astrophotography" && (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {item.dwarf3_framing && (
                          <span className={`rounded-full border px-2.5 py-0.5 text-[0.68rem] font-semibold ${getFramingBadgeClass(item.dwarf3_framing)}`}>
                            {item.dwarf3_framing}
                          </span>
                        )}
                        {item.dwarf3_filter && (
                          <span className="rounded-full border border-white/[0.18] bg-white/[0.1] px-2.5 py-0.5 text-[0.68rem] font-mono text-white">
                            {item.dwarf3_filter}
                          </span>
                        )}
                      </div>
                      {item.dwarf3_settings && (
                        <p className="text-xs font-mono text-zinc-300">
                          {item.dwarf3_settings}
                        </p>
                      )}
                    </div>
                  )}

                  {activeMode !== "astrophotography" && item.tip && (
                    <p className="text-xs text-zinc-100 font-medium">{item.tip}</p>
                  )}

                  {item.reason && (
                    <p className="text-xs text-zinc-300 leading-relaxed line-clamp-2 text-ellipsis overflow-hidden">{item.reason}</p>
                  )}
                </div>

                <div className="flex items-center justify-end pt-3 mt-3 border-t border-white/[0.1]">
                  <button
                    type="button"
                    onClick={() => {
                      const err = addToPlan(item.id, item.name);
                      if (err) showToast(err);
                    }}
                    className="rounded-full bg-white text-slate-950 hover:bg-zinc-200 px-3.5 py-1 text-xs font-semibold transition-all cursor-pointer"
                  >
                    {getTxt("btn_add_to_plan", "Add to Plan +")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : recTargets.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {recTargets.map((item: any, idx: number) => (
              <div
                key={idx}
                className="rounded-2xl bg-white/[0.035] border border-white/[0.09] p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white text-sm">{item.name}</span>
                    {item.magnitude && (
                      <span className="font-mono text-xs text-zinc-400">{item.magnitude}</span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">{item.reason || item.how_to_find}</p>
                </div>
                <div className="flex justify-end pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      const err = addToPlan(item.name.toLowerCase().replace(/\s+/g, "_"), item.name);
                      if (err) showToast(err);
                    }}
                    className="liquid-pill hover:bg-white/[0.14] rounded-full px-3.5 py-1.5 text-xs font-medium text-white transition-all cursor-pointer"
                  >
                    {getTxt("btn_add_to_plan", "Add to Plan +")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6 text-center text-xs text-zinc-400">
            {locale === "pt"
              ? "Nenhum alvo acima do horizonte para este modo no momento."
              : locale === "es"
              ? "No hay objetivos sobre el horizonte para este modo en este momento."
              : "No targets currently above the horizon for this viewing mode."}
          </div>
        )}
      </div>
    </section>
  );
}

