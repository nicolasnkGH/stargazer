"use client";

import React, { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import Icon from "./Icon";

type TabKey = "tonight" | "showcase" | "ai" | "sky" | "plan" | "planets" | "tools";

interface DashboardTabsProps {
  tabTonight: React.ReactNode;
  tabSkyMap: React.ReactNode;
  tabAiPicks: React.ReactNode;
  tabPlanets: React.ReactNode;
  tabShowcase?: React.ReactNode;
  tabPlanMyNight: React.ReactNode;
  tabTools: React.ReactNode;
}

interface TabDef {
  key: TabKey;
  labelKey: string;
  icon: string;
  defaultLabel: string;
}

const TABS: TabDef[] = [
  { key: "tonight", labelKey: "tab_tonight_short", icon: "cloud-sun", defaultLabel: "Tonight" },
  { key: "showcase", labelKey: "tab_showcase_short", icon: "camera", defaultLabel: "Portfolio" },
  { key: "ai", labelKey: "tab_skyfinder_short", icon: "sparkles", defaultLabel: "SkyFinder" },
  { key: "sky", labelKey: "tab_skymap_short", icon: "compass", defaultLabel: "Sky Map" },
  { key: "plan", labelKey: "tab_plan_short", icon: "calendar-days", defaultLabel: "Plan" },
  { key: "planets", labelKey: "tab_planets_short", icon: "orbit", defaultLabel: "Solar System" },
  { key: "tools", labelKey: "tab_forecast_short", icon: "calendar-days", defaultLabel: "7-Day Forecast" },
];

const SECTION_TAB_MAP: Record<string, TabKey> = {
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
  "card-weekly": "tools",
  "card-light-pollution": "tools",
  "card-space-weather": "tools",
  "card-optics": "tools",
  "card-log": "plan",
  "card-resources": "tools",
};

export default function DashboardTabs({
  tabTonight,
  tabSkyMap,
  tabAiPicks,
  tabPlanets,
  tabShowcase,
  tabPlanMyNight,
  tabTools,
}: DashboardTabsProps) {
  const t = useTranslations();
  const [activeTab, setActiveTab] = useState<TabKey>("tonight");

  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (hash && SECTION_TAB_MAP[hash]) {
        setActiveTab(SECTION_TAB_MAP[hash]);
      }
    };

    handleHash();
    const handleTabNav = (e: Event) => {
      const tab = (e as CustomEvent).detail?.tab as TabKey;
      if (tab) setActiveTab(tab);
    };

    window.addEventListener("hashchange", handleHash);
    window.addEventListener("sg-navigate-tab", handleTabNav);
    return () => {
      window.removeEventListener("hashchange", handleHash);
      window.removeEventListener("sg-navigate-tab", handleTabNav);
    };
  }, []);

  const getLabel = (tab: TabDef) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (t.has(tab.labelKey as any)) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const val = t(tab.labelKey as any);
        if (val && val !== tab.labelKey) return val;
      }
    } catch {
      // fallback
    }
    return tab.defaultLabel;
  };

  return (
    <div className="w-full flex flex-col space-y-6">
      {/* Primary Liquid Glass Navigation Hub — Lifted Surface, High-Contrast Labels, Generous Breathing Room */}
      <div className="relative z-20 w-full flex justify-center py-3">
        <div
          id="capsule-nav-dock"
          className="max-w-full inline-flex flex-nowrap items-center gap-1.5 overflow-x-auto scrollbar-none rounded-full p-2 bg-slate-900/90 backdrop-blur-xl border border-slate-700/80 ring-1 ring-white/10 shadow-[0_14px_40px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.18)]"
        >
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            const label = getLabel(tab);
            return (
              <button
                key={tab.key}
                id={`tab-btn-${tab.key}`}
                data-tab={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center justify-center gap-2 rounded-full px-3.5 sm:px-4.5 py-2 sm:py-2.5 text-xs sm:text-[0.84rem] font-medium transition-all duration-200 whitespace-nowrap cursor-pointer select-none flex-shrink-0 ${
                  isActive
                    ? "bg-sky-400/20 text-sky-100 border border-sky-300/50 shadow-[0_0_20px_rgba(56,189,248,0.2),inset_0_1px_0_rgba(255,255,255,0.3)] font-semibold"
                    : "text-slate-300 hover:text-white hover:bg-white/[0.08] border border-transparent"
                }`}
              >
                <Icon
                  name={tab.icon}
                  className={`h-4 w-4 flex-shrink-0 ${isActive ? "text-sky-300" : "text-slate-300"}`}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Panels */}
      <div className={activeTab === "tonight" ? "block space-y-6 animate-fadeIn" : "hidden"}>
        {tabTonight}
      </div>

      <div className={activeTab === "showcase" ? "block space-y-8 animate-fadeIn" : "hidden"}>
        {tabShowcase}
      </div>

      <div className={activeTab === "ai" ? "block space-y-8 animate-fadeIn" : "hidden"}>
        {tabAiPicks}
      </div>

      <div className={activeTab === "sky" ? "block space-y-8 animate-fadeIn" : "hidden"}>
        {tabSkyMap}
      </div>

      <div className={activeTab === "plan" ? "block space-y-8 animate-fadeIn" : "hidden"}>
        {tabPlanMyNight}
      </div>

      <div className={activeTab === "planets" ? "block space-y-8 animate-fadeIn" : "hidden"}>
        {tabPlanets}
      </div>

      <div className={activeTab === "tools" ? "block space-y-8 animate-fadeIn" : "hidden"}>
        {tabTools}
      </div>
    </div>
  );
}
