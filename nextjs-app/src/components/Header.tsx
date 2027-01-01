"use client";

import React, { useState, useEffect, useRef } from "react";
import useSWR from "swr";
import { useLocale, useTranslations } from "next-intl";

function TelemetryBadge({
  text,
  tooltip,
}: {
  text: React.ReactNode;
  tooltip: string;
}) {
  const [showTooltip, setShowTooltip] = useState(false);
  return (
    <div
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
      className="relative flex items-center cursor-help rounded px-1.5 py-0.5 hover:bg-white/10 transition-colors flex-shrink-0"
    >
      <span className="whitespace-nowrap font-mono text-[0.75rem] text-slate-300 hover:text-sky-300 transition-colors flex items-center">
        {text}
      </span>
      {showTooltip && (
        <div className="absolute left-1/2 top-full mt-2 -translate-x-1/2 z-[300] w-max max-w-[260px] sm:max-w-xs rounded-xl border border-sky-400/40 bg-slate-950/95 px-3 py-2 text-[0.72rem] font-medium leading-snug text-slate-100 shadow-2xl backdrop-blur-md text-center whitespace-normal pointer-events-none">
          {tooltip}
          <div className="absolute bottom-full left-1/2 -ml-1.5 border-4 border-transparent border-b-slate-950" />
        </div>
      )}
    </div>
  );
}
import Icon from "./Icon";
import {
  HEALTH_POLL_INTERVAL_MS,
  HUD_POLL_INTERVAL_MS,
  NAV_LINKS,
  LANG_OPTIONS,
  LOCALE_COOKIE,
  UNITS_STORAGE_KEY,
} from "@/lib/constants";
import type { Locale, TonightReport, BortleInfo } from "@/types";
import Modal from "./Modal";
import LocationControl from "./LocationControl";
import { useClientLocation } from "@/hooks/useClientLocation";
import DataSettingsModal from "./DataSettingsModal";
import { startOnboardingTour } from "./OnboardingTour";

const TOUR_PROMPT_KEY = "stargazer_tour_prompt_dismissed";

const healthFetcher = (url: string) => fetch(url).then((r) => {
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
});

function parseTimeToMinutes(tStr: string | null | undefined): number | null {
  if (!tStr) return null;
  const str = tStr.trim();

  // Try 12-hour format with AM/PM
  const match12 = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (match12) {
    let hours = parseInt(match12[1], 10);
    const minutes = parseInt(match12[2], 10);
    const ampm = match12[3].toUpperCase();
    if (ampm === "PM" && hours < 12) hours += 12;
    if (ampm === "AM" && hours === 12) hours = 0;
    return hours * 60 + minutes;
  }

  // Try 24-hour format HH:MM
  const match24 = str.match(/^(\d{1,2}):(\d{2})$/);
  if (match24) {
    const hours = parseInt(match24[1], 10);
    const minutes = parseInt(match24[2], 10);
    return hours * 60 + minutes;
  }

  return null;
}

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

function useDarkInCountdown(
  astroStart: string | null | undefined,
  astroEnd: string | null | undefined,
  locale: string
): string | null {
  const [display, setDisplay] = useState<string | null>(null);

  useEffect(() => {
    const update = () => {
      const now = new Date();
      const currentMin = now.getHours() * 60 + now.getMinutes();
      const startMin = parseTimeToMinutes(astroStart);
      const endMin = parseTimeToMinutes(astroEnd);

      if (startMin === null) {
        setDisplay(null);
        return;
      }

      if (currentMin < startMin && (endMin === null || currentMin >= endMin)) {
        const remaining = startMin - currentMin;
        const inPrefix = locale === "pt" ? "em" : locale === "es" ? "en" : "in";
        setDisplay(`${inPrefix} ${formatDuration(remaining)}`);
      } else if (
        currentMin >= startMin ||
        (endMin !== null && currentMin < endMin)
      ) {
        const activeLabel = locale === "pt" ? "Ativo" : locale === "es" ? "Activo" : "Active";
        setDisplay(activeLabel);
      } else {
        setDisplay(null);
      }
    };

    update();
    const timer = setInterval(update, 30000);
    return () => clearInterval(timer);
  }, [astroStart, astroEnd, locale]);

  return display;
}

function setLocale(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; SameSite=Lax`;
  document.cookie = `NEXT_LOCALE=${locale}; path=/; max-age=31536000; SameSite=Lax`;
  window.location.reload();
}

function DraggableTelemetryStrip({ children }: { children: React.ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isInteractingRef = useRef(false);
  const resumeTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const dragStartRef = useRef<{ startX: number; scrollLeft: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let animId: number | null = null;
    let lastTime = performance.now();
    let isVisible = true;
    let isPageVisible = typeof document !== "undefined" ? document.visibilityState === "visible" : true;
    let isMobileView = typeof window !== "undefined" ? window.innerWidth < 1280 : false;
    const speedPxPerSec = 28;

    const onVisibilityChange = () => {
      isPageVisible = document.visibilityState === "visible";
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    const observer = new IntersectionObserver(
      ([entry]) => {
        isVisible = entry.isIntersecting;
      },
      { threshold: 0.05 }
    );
    observer.observe(el);

    const handleResize = () => {
      isMobileView = window.innerWidth < 1280;
      if (!isMobileView && animId !== null) {
        cancelAnimationFrame(animId);
        animId = null;
      } else if (isMobileView && animId === null) {
        lastTime = performance.now();
        animId = requestAnimationFrame(step);
      }
    };
    window.addEventListener("resize", handleResize);

    const step = (time: number) => {
      const dt = Math.min((time - lastTime) / 1000, 0.1);
      lastTime = time;

      if (!isInteractingRef.current && isVisible && isPageVisible && isMobileView && el) {
        el.scrollLeft += speedPxPerSec * dt;
        const half = el.scrollWidth / 2;
        if (half > 0 && el.scrollLeft >= half) {
          el.scrollLeft -= half;
        }
      }
      if (isMobileView) {
        animId = requestAnimationFrame(step);
      } else {
        animId = null;
      }
    };

    if (isMobileView) {
      animId = requestAnimationFrame(step);
    }

    const scheduleResume = () => {
      if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
      resumeTimeoutRef.current = setTimeout(() => {
        isInteractingRef.current = false;
      }, 1500);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      isInteractingRef.current = true;
      if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
      dragStartRef.current = { startX: e.clientX, scrollLeft: el.scrollLeft };
      try {
        el.setPointerCapture?.(e.pointerId);
      } catch {}
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.startX;
      let nextScroll = dragStartRef.current.scrollLeft - dx;
      const half = el.scrollWidth / 2;
      if (half > 0) {
        while (nextScroll >= half) {
          nextScroll -= half;
          dragStartRef.current.scrollLeft -= half;
        }
        while (nextScroll < 0) {
          nextScroll += half;
          dragStartRef.current.scrollLeft += half;
        }
      }
      el.scrollLeft = nextScroll;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (dragStartRef.current) {
        dragStartRef.current = null;
        try {
          el.releasePointerCapture?.(e.pointerId);
        } catch {}
      }
      scheduleResume();
    };

    const onWheel = () => {
      isInteractingRef.current = true;
      scheduleResume();
    };

    const onScroll = () => {
      const half = el.scrollWidth / 2;
      if (half > 0) {
        if (el.scrollLeft >= half) {
          el.scrollLeft -= half;
        } else if (el.scrollLeft < 0) {
          el.scrollLeft += half;
        }
      }
    };

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      if (animId !== null) cancelAnimationFrame(animId);
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", handleResize);
      if (resumeTimeoutRef.current) clearTimeout(resumeTimeoutRef.current);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      id="mobile-telemetry-strip"
      className="relative xl:hidden w-full overflow-x-auto select-none border-t border-cyan-500/15 pt-1.5 mt-1 cursor-grab active:cursor-grabbing [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden touch-pan-x"
      style={{
        maskImage: "linear-gradient(to right, transparent, black 16px, black calc(100% - 16px), transparent)",
        WebkitMaskImage: "linear-gradient(to right, transparent, black 16px, black calc(100% - 16px), transparent)",
        WebkitOverflowScrolling: "touch",
      }}
    >
      <div className="flex items-center gap-2 py-0.5 font-mono text-[0.72rem] w-max">
        {children}
        <div aria-hidden="true" className="flex items-center gap-2">
          {children}
        </div>
      </div>
    </div>
  );
}

export default function Header() {
  const t = useTranslations();
  const locale = useLocale();
  const [menuOpen, setMenuOpen] = useState(false);
  const [showTourPrompt, setShowTourPrompt] = useState(false);
  const coords = useClientLocation();
  const locSearch = coords ? `?lat=${coords.lat}&lon=${coords.lon}` : "";

  const { data: health, error: healthError } = useSWR<{ status: string; version?: string }>("/api/health", healthFetcher, {
    refreshInterval: HEALTH_POLL_INTERVAL_MS,
    revalidateOnFocus: false,
  });
  const isChecking = !health && !healthError;
  const isLive = !healthError && health?.status === "ok";
  const { data: tonight } = useSWR<TonightReport>(locSearch ? `/api/tonight${locSearch}` : "/api/tonight", healthFetcher, {
    refreshInterval: HUD_POLL_INTERVAL_MS,
    revalidateOnFocus: false,
  });
  const [currentTime, setCurrentTime] = useState("--:-- --");
  const [currentDate, setCurrentDate] = useState("Loading...");
  const [isMetric, setIsMetric] = useState(true);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [dataSettingsOpen, setDataSettingsOpen] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [ownerModalOpen, setOwnerModalOpen] = useState(false);
  const [ownerKeyInput, setOwnerKeyInput] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const syncOwner = () => {
      try {
        setIsOwner(Boolean(localStorage.getItem("stargazer_admin_key")?.trim()));
      } catch {
        setIsOwner(false);
      }
    };
    syncOwner();
    window.addEventListener("sg-owner-changed", syncOwner);
    window.addEventListener("storage", syncOwner);
    return () => {
      window.removeEventListener("sg-owner-changed", syncOwner);
      window.removeEventListener("storage", syncOwner);
    };
  }, []);

  useEffect(() => {
    try {
      const dismissed = localStorage.getItem(TOUR_PROMPT_KEY);
      if (!dismissed) {
        const timer = setTimeout(() => setShowTourPrompt(true), 1500);
        return () => clearTimeout(timer);
      }
    } catch {
      // ignore
    }
  }, []);

  const dismissTourPrompt = () => {
    setShowTourPrompt(false);
    try {
      localStorage.setItem(TOUR_PROMPT_KEY, "1");
    } catch {
      // ignore
    }
  };

  const moon = tonight?.moon;
  const hudMoon = moon
    ? (() => {
        const pct = moon.illumination_pct != null ? `${moon.illumination_pct}%` : "";
        const rawName = (moon.phase_name || "Moon").trim();
        // Check if rawName already starts with an emoji (e.g. 🌔 Waxing Gibbous)
        const hasEmoji = /\p{Extended_Pictographic}/u.test(rawName.slice(0, 2));
        const icon = hasEmoji ? "" : `${moon.emoji || "🌙"} `;
        return `${icon}${rawName} ${pct}`.trim();
      })()
    : locale === "pt" ? "🌙 Lua --%" : locale === "es" ? "🌙 Luna --%" : "🌙 Moon --%";

  const seeingLabel = locale === "pt" ? "Seeing" : locale === "es" ? "Seeing" : "Seeing";
  const dewLabel = locale === "pt" ? "Orvalho Δ" : locale === "es" ? "Rocío Δ" : "Dew Δ";

  const { data: bortleData } = useSWR<BortleInfo>(
    `/api/bortle${locSearch}`,
    healthFetcher,
    {
      refreshInterval: 3600000,
      revalidateOnFocus: false,
    }
  );

  const darkInStr = useDarkInCountdown(
    tonight?.twilight_timeline?.astro_start,
    tonight?.twilight_timeline?.astro_end,
    locale
  );

  const [liveSeeing, setLiveSeeing] = useState<typeof tonight extends { seeing?: infer S } | undefined ? S | null : null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail && detail.seeing_score != null) {
        setLiveSeeing(detail);
      }
    };
    window.addEventListener("sg-seeing-updated", handler);
    return () => window.removeEventListener("sg-seeing-updated", handler);
  }, []);

  const seeing = liveSeeing ?? tonight?.seeing;
  const weatherItems: { text: string; tooltip: string }[] = [];

  if (seeing) {
    const tVal = seeing.tonight_temp_c;
    const tempStr = tVal != null ? (isMetric ? `${tVal}°C` : `${Math.round((tVal * 9) / 5 + 32)}°F`) : "--";
    weatherItems.push({
      text: `🌡️ ${tempStr}`,
      tooltip:
        locale === "pt"
          ? "Temperatura ambiente externa prevista para esta noite"
          : locale === "es"
          ? "Temperatura ambiente exterior prevista para esta noche"
          : "Outdoor ambient temperature forecast for tonight",
    });

    const wVal = seeing.tonight_wind_kmh;
    const windStr = wVal != null ? (isMetric ? `${wVal} km/h` : `${Math.round(wVal * 0.621371)} mph`) : "--";
    weatherItems.push({
      text: `💨 ${windStr}`,
      tooltip:
        locale === "pt"
          ? "Velocidade do vento (ventos fortes provocam trepidação no telescópio)"
          : locale === "es"
          ? "Velocidad del viento (vientos fuertes causan vibración en el telescopio)"
          : "Wind speed (high winds cause telescope tube vibration)",
    });

    if (seeing.tonight_cloud_pct != null) {
      weatherItems.push({
        text: `☁️ ${Math.round(seeing.tonight_cloud_pct)}%`,
        tooltip:
          locale === "pt"
            ? "Porcentagem total de cobertura de nuvens no céu"
            : locale === "es"
            ? "Porcentaje total de cobertura de nubes en el cielo"
            : "Total sky cloud cover percentage",
      });
    }

    if (seeing.seeing_score != null) {
      weatherItems.push({
        text: `👁️ ${seeingLabel} ${seeing.seeing_score}/5`,
        tooltip:
          locale === "pt"
            ? "Índice de estabilidade atmosférica / Seeing (5/5 = visão perfeita e estável)"
            : locale === "es"
            ? "Índice de estabilidad atmosférica / Seeing (5/5 = visión cristalina)"
            : "Atmospheric turbulence & astronomical seeing score (5/5 = sharp steady views)",
      });
    }

    if (seeing.tonight_dew_spread != null) {
      weatherItems.push({
        text: `💧 ${dewLabel} ${seeing.tonight_dew_spread}°C`,
        tooltip:
          locale === "pt"
            ? "Margem de orvalho (diferença temp/orvalho). Valores < 2°C indicam risco de embaçamento"
            : locale === "es"
            ? "Margen de rocío (diferencia temp/rocío). Valores < 2°C indican riesgo de empañamiento"
            : "Dew point spread (temp vs dew point). Values under 2°C risk optics fogging",
      });
    }
  }

  if (darkInStr) {
    const isActive = darkInStr === "Active" || darkInStr === "Ativo" || darkInStr === "Activo";
    weatherItems.push({
      text: `🌑 Dark ${darkInStr}`,
      tooltip: isActive
        ? locale === "pt"
          ? "Céu astronômico totalmente escuro no momento (Sol < -18°)"
          : locale === "es"
          ? "Cielo astronómico totalmente oscuro actualmente (Sol < -18°)"
          : "Complete astronomical darkness is currently active (Sun below -18°)"
        : locale === "pt"
        ? "Tempo até o início do céu totalmente escuro (noite astronômica, Sol < -18°)"
        : locale === "es"
        ? "Tiempo hasta el inicio del cielo totalmente oscuro (noche astronómica, Sol < -18°)"
        : "Countdown until complete astronomical darkness begins (Sun below -18°)",
    });
  }

  const bVal = bortleData?.bortle ?? 6;
  weatherItems.push({
    text: `🌌 B${bVal}`,
    tooltip:
      locale === "pt"
        ? `Escala Bortle de céu escuro (Classe ${bVal} - ${bortleData?.name || "Poluição Luminosa"}). Classe 1 = intocado, 9 = urbano`
        : locale === "es"
        ? `Escala Bortle de cielo oscuro (Clase ${bVal} - ${bortleData?.name || "Contaminación Luminosa"}). Clase 1 = prístino, 9 = urbano`
        : `Bortle Dark Sky Scale (Class ${bVal} - ${bortleData?.name || "Light Pollution"}). Class 1 = Pristine, 9 = Inner-city`,
  });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsMetric(localStorage.getItem(UNITS_STORAGE_KEY) !== "imperial");
  }, []);

  function toggleUnits() {
    const next = !isMetric;
    localStorage.setItem(UNITS_STORAGE_KEY, next ? "metric" : "imperial");
    window.location.reload();
  }

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  useEffect(() => {
    const dateLocale = locale === "pt" ? "pt-BR" : locale === "es" ? "es-ES" : "en-US";
    const tick = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString(dateLocale, {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
      setCurrentDate(
        now.toLocaleDateString(dateLocale, {
          weekday: "short",
          month: "short",
          day: "numeric",
        })
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [locale]);

  return (
    <header className="fixed top-0 left-0 right-0 z-[100] border-b border-cyan-500/15 bg-slate-950/95 py-2 px-2 sm:px-6 backdrop-blur-2xl shadow-[0_4px_30px_rgba(0,0,0,0.6)] w-full">
      <div className="mx-auto flex max-w-full flex-nowrap items-center justify-between gap-1.5 sm:gap-4">
        {/* Logo */}
        <a href="#hero-section" aria-label="StarGazer Home" className="flex flex-shrink-0 items-center gap-1.5 sm:gap-2.5 no-underline">
          <Icon name="telescope" className="h-5 w-5 sm:h-6 sm:w-6 animate-float text-sky-400 drop-shadow-[0_0_12px_rgba(74,158,255,0.5)]" />
          <span
            className="hidden xs:inline whitespace-nowrap bg-gradient-to-br from-white to-zinc-400 bg-clip-text text-base sm:text-[1.4rem] font-bold leading-tight tracking-tight text-transparent"
            style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
          >
            StarGazer
          </span>
        </a>

        {/* Location Pill */}
        <div className="flex flex-shrink min-w-0 max-w-[170px] xs:max-w-[220px] sm:max-w-[260px] md:max-w-[300px] items-center rounded-full border border-sky-500/30 bg-sky-950/40 px-2 py-0.5 sm:px-3 sm:py-1 text-xs text-sky-200 shadow-[0_0_15px_rgba(56,189,248,0.15)] hover:border-sky-400 transition-all truncate">
          <LocationControl />
        </div>

        {/* Telemetry pill (Visible on xl screens >= 1280px) */}
        <div id="desktop-telemetry-strip" className="hidden xl:flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-200">
          <TelemetryBadge
            text={
              isChecking ? (
                <span className="flex items-center gap-1.5 text-sky-400">
                  <span className="h-2 w-2 rounded-full bg-sky-400 animate-ping" />
                  ... LIVE
                </span>
              ) : isLive ? (
                <span className="flex items-center gap-1.5 text-emerald-400 font-semibold drop-shadow-[0_0_8px_rgba(52,211,153,0.6)]">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  LIVE
                </span>
              ) : (
                <span className="flex items-center gap-1.5 text-rose-400">
                  <span className="h-2 w-2 rounded-full bg-rose-500" />
                  OFFLINE
                </span>
              )
            }
            tooltip={
              locale === "pt"
                ? "Status de conexão em tempo real com a API de telemetria"
                : locale === "es"
                ? "Estado de conexión en tiempo real con la API de telemetría"
                : "Real-time API & astronomical telemetry connection status"
            }
          />

          <span className="h-3.5 w-px flex-shrink-0 bg-white/15" />

          <TelemetryBadge
            text={hudMoon}
            tooltip={
              locale === "pt"
                ? "Fase lunar atual e porcentagem de iluminação visível"
                : locale === "es"
                ? "Fase lunar actual y porcentaje de iluminación visible"
                : "Current lunar phase & visible illumination percentage"
            }
          />

          {weatherItems.map((item, idx) => (
            <React.Fragment key={idx}>
              <span className="h-3.5 w-px flex-shrink-0 bg-white/15" />
              <TelemetryBadge text={item.text} tooltip={item.tooltip} />
            </React.Fragment>
          ))}
        </div>

        {/* Right side controls */}
        <div className="flex flex-shrink-0 items-center gap-1 sm:gap-2">
          {/* Clock (Visible on 2xl screens >= 1536px) */}
          <div className="hidden items-center gap-2 whitespace-nowrap font-mono 2xl:flex">
            <span id="clock" suppressHydrationWarning className="text-[0.85rem]">{currentTime}</span>
            <span id="date-display" suppressHydrationWarning className="text-[0.75rem] text-zinc-400">{currentDate}</span>
          </div>

          <button
            onClick={toggleUnits}
            suppressHydrationWarning
            className="flex h-8 sm:h-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 px-1.5 sm:px-2.5 text-[0.7rem] sm:text-xs text-zinc-200 transition hover:bg-purple-600/20 hover:border-purple-500/50"
            title={t("title_toggle_units")}
          >
            {isMetric ? "°C/km" : "°F/mi"}
          </button>

          <select
            className="hidden sm:inline-block rounded-lg border border-white/10 bg-slate-900/60 py-1 px-1 sm:px-2 text-xs text-zinc-200 outline-none hover:border-white/30 cursor-pointer"
            style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
            value={locale}
            onChange={(e) => setLocale(e.target.value as Locale)}
            title={t("title_select_language")}
          >
            {LANG_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          <div className="relative">
            <button
              id="btn-about"
              onClick={() => {
                dismissTourPrompt();
                startOnboardingTour(t);
              }}
              className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-200 transition hover:bg-purple-600/20 hover:border-purple-500/50 relative"
              title={t("title_dashboard_tour")}
            >
              <Icon name="info" className="h-4 w-4" />
              {showTourPrompt && (
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-sky-500"></span>
                </span>
              )}
            </button>

            {showTourPrompt && (
              <div
                className="absolute right-0 top-full mt-2 w-64 sm:w-72 rounded-2xl border border-sky-500/30 bg-slate-950/95 p-3.5 shadow-2xl backdrop-blur-2xl z-[160] ring-1 ring-white/10"
                style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-1.5 text-sky-400 font-semibold text-xs">
                    <Icon name="sparkles" className="h-3.5 w-3.5 text-amber-400" />
                    <span>{t("tour_prompt_title")}</span>
                  </div>
                  <button
                    onClick={dismissTourPrompt}
                    className="text-zinc-500 hover:text-zinc-300 transition-colors p-0.5"
                    title={t("title_dismiss_tour_suggestion")}
                  >
                    <Icon name="x" className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="text-[0.72rem] text-zinc-300 leading-relaxed mb-3">
                  {t("tour_prompt_desc")}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      dismissTourPrompt();
                      startOnboardingTour(t);
                    }}
                    className="flex-1 rounded-lg bg-gradient-to-r from-sky-500/20 to-blue-600/20 border border-sky-500/40 px-2.5 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/30 transition-all text-center shadow-lg"
                  >
                    {t("tour_prompt_start")}
                  </button>
                  <button
                    onClick={dismissTourPrompt}
                    className="rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors"
                  >
                    {t("tour_prompt_close")}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Menu button + dropdown */}
          <div className="relative" ref={menuRef}>
            <button
              id="btn-menu"
              className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-200 transition hover:bg-purple-600/20 hover:border-purple-500/50"
              onClick={() => setMenuOpen(!menuOpen)}
              title={t("title_navigation")}
            >
              <Icon name="menu" className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div
                className="absolute right-0 top-full mt-2 w-64 rounded-2xl bg-slate-950/95 backdrop-blur-2xl border border-white/[0.18] p-2 shadow-[0_24px_64px_rgba(0,0,0,0.92),inset_0_1px_0_rgba(255,255,255,0.14)] z-[150]"
                style={{ fontFamily: "'Space Grotesk', system-ui, sans-serif" }}
              >
                <div className="border-b border-white/[0.08] pb-1.5 mb-1.5">
                  {NAV_LINKS.map((link) => (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={() => {
                        setMenuOpen(false);
                        const id = link.href.replace("#", "");
                        const TAB_MAP: Record<string, string> = {
                          "card-tonight": "tonight",
                          "card-weather": "tonight",
                          "card-active-const": "sky",
                          "card-constellations": "sky",
                          "card-targets": "sky",
                          "card-ai-targets": "ai",
                          "card-planets": "planets",
                          "card-solar-system-scope": "planets",
                          "card-showcase": "showcase",
                          "card-plan-my-night": "plan",
                          "card-preflight": "plan",
                          "card-log": "plan",
                          "card-weekly": "tools",
                          "card-light-pollution": "tools",
                          "card-space-weather": "tools",
                          "card-optics": "tools",
                          "card-resources": "tools",
                        };
                        if (TAB_MAP[id]) {
                          window.dispatchEvent(new CustomEvent("sg-navigate-tab", { detail: { tab: TAB_MAP[id] } }));
                        }
                        setTimeout(() => {
                          const target = document.getElementById(id);
                          if (target) target.scrollIntoView({ behavior: "smooth" });
                        }, 60);
                      }}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/[0.08] hover:text-white"
                    >
                      <Icon name={link.icon} className="h-3.5 w-3.5 text-zinc-400" />
                      <span>{t(link.key, { defaultValue: link.key })}</span>
                    </a>
                  ))}
                </div>

                <div>
                  <button
                    onClick={() => { setMenuOpen(false); setAboutOpen(true); }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
                  >
                    <Icon name="info" className="h-3.5 w-3.5 text-zinc-400" />
                    <span>{t("about_stargazer")}</span>
                  </button>
                  <button
                    onClick={() => { setMenuOpen(false); setDataSettingsOpen(true); }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
                  >
                    <Icon name="database" className="h-3.5 w-3.5 text-zinc-400" />
                    <span>{t("data_offline_settings")}</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      if (isOwner) {
                        try {
                          localStorage.removeItem("stargazer_admin_key");
                        } catch {}
                        setIsOwner(false);
                        window.dispatchEvent(new CustomEvent("sg-owner-changed"));
                      } else {
                        setOwnerKeyInput("");
                        setOwnerModalOpen(true);
                      }
                    }}
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/[0.08] hover:text-white cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon name="lock" className={`h-3.5 w-3.5 ${isOwner ? "text-emerald-400" : "text-zinc-400"}`} />
                      <span>{isOwner ? t("owner_mode_lock") : t("owner_mode_unlock")}</span>
                    </span>
                    {isOwner && (
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    )}
                  </button>
                </div>

                <div className="border-t border-white/[0.08] pt-2 my-1 px-3">
                  <div className="text-[0.65rem] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">{t("label_language_idioma")}</div>
                  <div className="flex items-center gap-1.5">
                    {LANG_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => setLocale(opt.value)}
                        className={`flex-1 py-1 rounded-full text-xs font-medium transition-all cursor-pointer ${
                          locale === opt.value
                            ? "bg-white/[0.16] text-white border border-white/[0.22]"
                            : "bg-white/[0.04] text-zinc-400 hover:text-white hover:bg-white/[0.08]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Telemetry Sub-strip / Draggable Continuous Marquee Banner on Mobile & Tablet (< 1280px) */}
      <DraggableTelemetryStrip>
        {/* Live / Offline Chip */}
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[0.68rem] font-semibold whitespace-nowrap shadow-sm ${
          isChecking
            ? "bg-sky-950/60 border-sky-500/30 text-sky-400"
            : isLive
            ? "bg-emerald-950/60 border-emerald-500/40 text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.4)]"
            : "bg-rose-950/60 border-rose-500/40 text-rose-400"
        }`}>
          <span className={`h-1.5 w-1.5 rounded-full ${
            isChecking ? "bg-sky-400 animate-ping" : isLive ? "bg-emerald-400 animate-pulse" : "bg-rose-500"
          }`} />
          <span>{isChecking ? "..." : isLive ? t("telemetry_live") : t("telemetry_offline")}</span>
        </span>

        {/* Moon Phase Chip */}
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-900/90 border border-white/10 text-slate-200 whitespace-nowrap shadow-sm">
          <span>{hudMoon}</span>
        </span>

        {/* Weather / Telemetry Chips */}
        {weatherItems.map((item, idx) => (
          <span
            key={idx}
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-900/90 border border-white/10 text-sky-200 whitespace-nowrap shadow-sm"
          >
            {item.text}
          </span>
        ))}
      </DraggableTelemetryStrip>

      {aboutOpen && (
        <Modal
          open={aboutOpen}
          title={`${t("about_stargazer")} ${health?.version || "v3.2.0"}`}
          onClose={() => setAboutOpen(false)}
        >
          <div className="space-y-4 text-xs sm:text-sm text-zinc-300 leading-relaxed">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-sky-400/20 border border-sky-300/40 px-2.5 py-0.5 text-[0.68rem] font-mono font-semibold text-sky-200">
                {t("about_release")} {health?.version || "v3.2.0"}
              </span>
              <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-0.5 text-[0.68rem] font-mono text-emerald-300">
                {isLive ? t("about_api_online") : t("about_offline_cache")}
              </span>
              <span className="rounded-full bg-white/[0.06] border border-white/[0.12] px-2.5 py-0.5 text-[0.68rem] font-mono text-zinc-300">
                {t("about_open_source")}
              </span>
            </div>

            <p className="text-zinc-200">
              {t("about_summary")}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3">
                <div className="text-xs font-semibold text-white mb-1">{t("about_feat1_title")}</div>
                <p className="text-[0.72rem] text-zinc-400">
                  {t("about_feat1_desc")}
                </p>
              </div>
              <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] p-3">
                <div className="text-xs font-semibold text-white mb-1">{t("about_feat2_title")}</div>
                <p className="text-[0.72rem] text-zinc-400">
                  {t("about_feat2_desc")}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-zinc-500 font-mono">{t("about_built_by")}</span>
              <a
                href="https://github.com/nicolasnkGH/stargazer/releases"
                target="_blank"
                rel="noopener noreferrer"
                className="text-sky-300 hover:text-sky-200 font-medium underline underline-offset-4"
              >
                {t("about_view_releases")}
              </a>
            </div>
          </div>
        </Modal>
      )}
      {dataSettingsOpen && <DataSettingsModal open={dataSettingsOpen} onClose={() => setDataSettingsOpen(false)} />}
      {ownerModalOpen && (
        <Modal
          open={ownerModalOpen}
          title={t("owner_mode_title")}
          onClose={() => setOwnerModalOpen(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = ownerKeyInput.trim();
              if (!trimmed) return;
              try {
                localStorage.setItem("stargazer_admin_key", trimmed);
              } catch {}
              setIsOwner(true);
              window.dispatchEvent(new CustomEvent("sg-owner-changed"));
              setOwnerModalOpen(false);
            }}
            className="space-y-3 text-xs"
          >
            <p className="text-zinc-400 leading-relaxed">
              {t("owner_mode_desc")}
            </p>
            <input
              type="password"
              autoFocus
              required
              autoComplete="off"
              placeholder={t("ph_enter_passkey")}
              value={ownerKeyInput}
              onChange={(e) => setOwnerKeyInput(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-slate-950 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-sky-400/60 font-mono"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOwnerModalOpen(false)}
                className="rounded-full border border-white/10 bg-white/[0.05] px-4 py-1.5 text-xs text-zinc-300 hover:bg-white/10 cursor-pointer"
              >
                {t("tour_prompt_close")}
              </button>
              <button
                type="submit"
                className="rounded-full bg-sky-400/25 border border-sky-300/50 px-4 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-400/35 cursor-pointer"
              >
                {t("owner_mode_unlock")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </header>
  );
}
