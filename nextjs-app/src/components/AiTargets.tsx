"use client";

import React, { useState } from "react";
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
    ? (locale === "pt" ? "Sem janela clara hoje" : locale === "es" ? "Sin ventana clara hoy" : "No clear window tonight")
    : rawWindow;

  const viewingPicks: ViewingPicksByMode | undefined = seeingData?.viewing_picks;
  const activePicks: ViewingPick[] = viewingPicks?.[activeMode] || [];
  const recTargets = seeingData?.recommended_targets || [];

  const modeTabs: { id: ViewingMode; icon: string; label: string; sub: string; count: number }[] = [
    {
      id: "astrophotography",
      icon: "📸",
      label: getTxt("mode_astro_dwarf3", "Astrophotography"),
      sub: "Dwarf 3 · 2.1°×1.2°",
      count: viewingPicks?.astrophotography?.length || 0,
    },
    {
      id: "telescope",
      icon: "🔭",
      label: getTxt("mode_telescope", "Telescope"),
      sub: getTxt("mode_telescope_sub", "Visual DSOs"),
      count: viewingPicks?.telescope?.length || 0,
    },
    {
      id: "bare_eye",
      icon: "👀",
      label: getTxt("mode_bare_eye", "Bare Eye"),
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
    <section id="card-ai-targets" className="card w-full mb-8 border border-cyan-500/30 bg-slate-950/95 shadow-2xl overflow-hidden relative">
      {/* Header */}
      <div className="card-header justify-between border-b border-cyan-500/20 px-6 py-4 bg-slate-900/80 relative z-20">
        <div className="flex items-center gap-2">
          <Icon name="compass" className="h-5 w-5 text-cyan-400" />
          <h2 className="text-base font-bold text-slate-100 tracking-wide">
            {getTxt("must_see_title", locale === "pt" ? "Recomendações e Escolhas da IA" : locale === "es" ? "Objetivos Recomendados por IA" : "Must-See & AI Picks")}
          </h2>
        </div>
        <span className="rounded-full border border-cyan-400/40 bg-cyan-950/60 px-3.5 py-1 text-xs font-semibold text-cyan-300 shadow-[0_0_10px_rgba(45,212,191,0.2)]">
          {getTxt("curated_for_tonight", locale === "pt" ? "Selecionado para hoje" : locale === "es" ? "Seleccionado para hoy" : "Curated for tonight")}
        </span>
      </div>

      {/* Content */}
      <div className="card-body p-6 relative z-10 space-y-5">
        {/* Top Row: AI Briefing + Featured Celestial Event */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Card 1: AI Observer Briefing */}
          <div className="md:col-span-2 hud-card relative rounded-2xl border border-cyan-400/40 bg-gradient-to-br from-cyan-950/40 via-slate-900/90 to-slate-950/95 p-5 flex flex-col justify-between shadow-[0_0_20px_rgba(45,212,191,0.15)] overflow-hidden group">
            <div className="absolute inset-0 bg-[linear-gradient(rgba(45,212,191,0.04)_50%,transparent_50%)] bg-[size:100%_4px] pointer-events-none z-10" />
            <div className="absolute top-0 left-0 bottom-0 w-1 bg-cyan-400 shadow-[0_0_12px_rgba(45,212,191,0.9)] z-20" />

            <div className="space-y-2.5 pl-2 relative z-20">
              <div className="flex items-center gap-2 text-cyan-300 font-bold text-xs uppercase tracking-wider">
                <span>✨</span>
                <span>{getTxt("ai_observer_briefing", locale === "pt" ? "RESUMO DO OBSERVADOR IA" : locale === "es" ? "INFORME DEL OBSERVADOR IA" : "AI OBSERVER'S BRIEFING")}</span>
              </div>
              <p className="text-xs sm:text-sm text-cyan-100/90 italic leading-relaxed font-serif">
                &quot;{briefing}&quot;
              </p>
            </div>
            <div className="pl-2 pt-3 border-t border-cyan-500/20 mt-3 flex items-center gap-2 text-xs font-semibold text-slate-300 relative z-20">
              <Icon name="telescope" className="h-4 w-4 text-cyan-400 flex-shrink-0" />
              <span>
                {locale === "pt" ? "Melhor janela:" : locale === "es" ? "Mejor ventana:" : "Best window:"}{" "}
                <span className="text-cyan-300 font-bold font-mono">{bestWindow}</span>
              </span>
            </div>
          </div>

          {/* Card 2: Celestial Events */}
          <div className="hud-card relative rounded-2xl border border-purple-500/40 bg-gradient-to-br from-purple-950/50 via-slate-900/90 to-slate-950/95 p-5 flex flex-col justify-between shadow-[0_0_20px_rgba(168,85,247,0.15)] overflow-hidden group">
            <div className="absolute inset-0 bg-[linear-gradient(rgba(168,85,247,0.04)_50%,transparent_50%)] bg-[size:100%_4px] pointer-events-none z-10" />
            <div className="relative z-20 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-amber-300 text-sm">📅</span>
                <span className="font-bold text-purple-300 text-xs uppercase tracking-wider block">
                  {seeingData?.event_of_the_night?.name || getTxt("celestial_events_title", locale === "pt" ? "EVENTO CELESTIAL EM DESTAQUE" : locale === "es" ? "EVENTO CELESTIAL DESTACADO" : "FEATURED CELESTIAL EVENT")}
                </span>
              </div>
              <p className="text-xs text-purple-100/90 leading-relaxed font-medium">
                {seeingData?.event_of_the_night?.description || didYouKnowText}
              </p>
            </div>
            <div className="mt-3 pt-2.5 border-t border-purple-500/20 flex items-center justify-between relative z-20">
              <span className="text-[0.65rem] text-purple-300/80 font-mono">
                {locale === "pt" ? "Atualizado para esta semana" : locale === "es" ? "Actualizado para esta semana" : "Updated for this week"}
              </span>
              <button
                type="button"
                onClick={() => {
                  const evtName = seeingData?.event_of_the_night?.name || "Featured Celestial Event";
                  const err = addToPlan("celestial_event", `📅 ${evtName}`);
                  if (err) showToast(err);
                }}
                className="rounded-lg border border-purple-400/30 bg-purple-950/60 hover:bg-purple-500/20 px-2.5 py-1 text-[0.7rem] font-semibold text-purple-200 transition-all cursor-pointer"
              >
                + {getTxt("btn_add_to_plan", locale === "pt" ? "Adicionar ao Plano" : locale === "es" ? "Añadir al Plan" : "Add to Plan")}
              </button>
            </div>
          </div>
        </div>

        {/* SkyFinder Viewing Mode Selector */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/10">
          <div>
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <span>🎯</span>
              <span>{getTxt("skyfinder_title", "Live SkyFinder — Above Your Horizon Right Now")}</span>
            </h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              {activeMode === "astrophotography"
                ? getTxt("skyfinder_desc_astro", "Ranked for Dwarf 3 (2.1° × 1.2° telephoto FOV) with filter & exposure picks for tonight's sky.")
                : activeMode === "telescope"
                ? getTxt("skyfinder_desc_scope", "Deep-sky targets & double stars above 20° altitude matched to your local Bortle class.")
                : getTxt("skyfinder_desc_bare", "Brightest landmarks, clusters, and nebulae visible right now with naked eye or binoculars.")}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {modeTabs.map((tab) => {
              const isActive = activeMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveMode(tab.id)}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                    isActive
                      ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.25)]"
                      : "border-white/10 bg-slate-900/70 text-zinc-400 hover:border-white/25 hover:text-zinc-200"
                  }`}
                >
                  <span>{tab.icon}</span>
                  <div className="text-left leading-tight">
                    <div className="flex items-center gap-1.5">
                      <span>{tab.label}</span>
                      {tab.count > 0 && (
                        <span className={`rounded-full px-1.5 py-0.2 text-[0.6rem] font-mono ${isActive ? "bg-cyan-400/25 text-cyan-200" : "bg-white/10 text-zinc-400"}`}>
                          {tab.count}
                        </span>
                      )}
                    </div>
                    <div className="text-[0.6rem] font-normal opacity-75">{tab.sub}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Target Cards Grid */}
        {activePicks.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {activePicks.map((item) => (
              <div
                key={`${activeMode}-${item.id}`}
                className="hud-card relative rounded-2xl border border-cyan-500/25 bg-gradient-to-b from-slate-900/90 to-slate-950/95 p-4 flex flex-col justify-between shadow-md hover:border-cyan-400/50 transition-all overflow-hidden"
              >
                <div className="space-y-2.5">
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-bold text-cyan-300 text-sm leading-snug">{item.name}</h4>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[0.68rem] text-zinc-400">
                        {item.type && <span>{item.type}</span>}
                        {item.constellation && <span>· {item.constellation}</span>}
                        {item.magnitude != null && (
                          <span className="font-mono text-cyan-300/90 bg-cyan-950/60 px-1.5 py-0.2 rounded border border-cyan-400/25">
                            mag {item.magnitude}
                          </span>
                        )}
                      </div>
                    </div>
                    {activeMode === "astrophotography" && item.capture_score != null && (
                      <span className="flex-shrink-0 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[0.68rem] font-bold font-mono text-emerald-300">
                        {item.capture_score}%
                      </span>
                    )}
                  </div>

                  {/* Live Sky Position Row */}
                  <div className="flex flex-wrap items-center gap-2 text-[0.7rem] font-mono text-sky-300 bg-sky-950/40 border border-sky-500/20 rounded-lg px-2.5 py-1.5">
                    <span>📍 {item.altitude_deg}° {item.direction}</span>
                    {item.size_arcmin != null && item.size_arcmin >= 1 && (
                      <span className="text-zinc-400">· {item.size_arcmin}&apos;</span>
                    )}
                  </div>

                  {/* Dwarf 3 Specific Badges */}
                  {activeMode === "astrophotography" && (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {item.dwarf3_framing && (
                          <span className={`rounded-md border px-2 py-0.5 text-[0.65rem] font-semibold ${getFramingBadgeClass(item.dwarf3_framing)}`}>
                            FOV: {item.dwarf3_framing}
                          </span>
                        )}
                        {item.dwarf3_filter && (
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[0.65rem] font-semibold ${
                              item.dwarf3_filter === "Duo-Band"
                                ? "border-rose-400/40 bg-rose-500/15 text-rose-300"
                                : "border-indigo-400/40 bg-indigo-500/15 text-indigo-300"
                            }`}
                          >
                            Filter: {item.dwarf3_filter}
                          </span>
                        )}
                      </div>
                      {item.dwarf3_settings && (
                        <p className="text-[0.7rem] font-mono text-amber-200/90">
                          ⚙️ {item.dwarf3_settings}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Telescope / Bare Eye Tip */}
                  {activeMode !== "astrophotography" && item.tip && (
                    <p className="text-[0.72rem] text-emerald-300/90 font-medium">
                      {activeMode === "telescope" ? "🔭 " : "👀 "}
                      {item.tip}
                    </p>
                  )}

                  {item.reason && (
                    <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">{item.reason}</p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-3 mt-3 border-t border-white/5">
                  <span className="text-[0.65rem] text-zinc-500">{item.how_to_find}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const err = addToPlan(item.id, `${activeMode === "astrophotography" ? "📸" : activeMode === "telescope" ? "🔭" : "👀"} ${item.name}`);
                      if (err) showToast(err);
                    }}
                    className="rounded-lg border border-sky-500/40 bg-sky-950/50 hover:bg-sky-500/20 px-3 py-1 text-xs font-semibold text-sky-300 transition-all shadow-sm active:scale-95 cursor-pointer"
                  >
                    {getTxt("btn_add_to_plan", locale === "pt" ? "Adicionar ao Plano +" : locale === "es" ? "Añadir al Plan +" : "Add to Plan +")}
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
                className="hud-card relative rounded-2xl border border-cyan-500/30 bg-gradient-to-b from-slate-900/90 to-slate-950/95 p-5 flex flex-col justify-between shadow-md"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-cyan-300 text-sm">{item.name}</span>
                    {item.magnitude && (
                      <span className="font-mono text-xs text-cyan-300 font-bold bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-400/30">
                        {item.magnitude}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 mt-1.5 leading-normal">{item.reason || item.how_to_find}</p>
                </div>
                <div className="flex justify-end pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      const err = addToPlan(item.name.toLowerCase().replace(/\s+/g, "_"), `✨ ${item.name}`);
                      if (err) showToast(err);
                    }}
                    className="rounded-lg border border-sky-500/40 bg-sky-950/50 hover:bg-sky-500/20 px-3.5 py-1.5 text-xs font-semibold text-sky-300 transition-all cursor-pointer"
                  >
                    {getTxt("btn_add_to_plan", locale === "pt" ? "Adicionar ao Plano +" : locale === "es" ? "Añadir al Plan +" : "Add to Plan +")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-slate-900/50 p-6 text-center text-xs text-zinc-400">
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

