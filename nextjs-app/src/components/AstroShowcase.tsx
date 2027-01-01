"use client";

import { useState, useMemo, useEffect } from "react";
import { useTranslations, useLocale } from "next-intl";
import useSWR from "swr";
import Icon from "./Icon";
import AstroLightbox from "./AstroLightbox";
import GalleryModal from "./GalleryModal";
import { API_BASE } from "@/lib/constants";
import { localizeTargetName } from "@/lib/localize-astro";
import type { GalleryEntry } from "@/types";

const fetcher = (url: string) => fetch(url).then((res) => {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
});

const TYPE_PILLS = [
  { id: "all", key: "portfolio_filter_all" },
  { id: "nebula", key: "portfolio_filter_nebula" },
  { id: "galaxy", key: "portfolio_filter_galaxy" },
  { id: "solar", key: "portfolio_filter_solar" },
  { id: "mosaic", key: "portfolio_filter_mosaic" },
] as const;

export default function AstroShowcase() {
  const t = useTranslations();
  const locale = useLocale();
  const { data: entries, error, isLoading, mutate } = useSWR<GalleryEntry[]>(
    `${API_BASE}/gallery`,
    fetcher,
    { revalidateOnFocus: false, dedupingInterval: 30000 }
  );

  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [equipFilter, setEquipFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  // Lightbox selection
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Upload modal trigger & owner auth state
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [isOwner, setIsOwner] = useState(false);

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
    const handleShowcaseNav = (e: Event) => {
      const customEv = e as CustomEvent<{ targetId?: string; targetName?: string }>;
      const name = customEv.detail?.targetName || customEv.detail?.targetId;
      if (name) {
        setSearchQuery(name);
        setTypeFilter("all");
        setEquipFilter("all");
      }
    };
    window.addEventListener("sg-navigate-showcase", handleShowcaseNav);
    return () => window.removeEventListener("sg-navigate-showcase", handleShowcaseNav);
  }, []);

  // Filter entries
  const filteredEntries = useMemo(() => {
    if (!entries) return [];
    return entries.filter((e) => {
      // Type filter
      if (typeFilter !== "all") {
        const name = (e.target_name || "").toLowerCase();
        const comment = (e.comment || "").toLowerCase();
        const details = (e.exposure_details || "").toLowerCase();
        if (typeFilter === "nebula") {
          const isNeb = name.includes("nebula") || name.includes("ngc 7000") || name.includes("ic 1396") || name.includes("m42") || name.includes("veil") || comment.includes("nebula");
          if (!isNeb) return false;
        } else if (typeFilter === "galaxy") {
          const isGal = name.includes("galaxy") || name.includes("m31") || name.includes("m81") || name.includes("m82") || name.includes("m51") || comment.includes("galaxy");
          if (!isGal) return false;
        } else if (typeFilter === "solar") {
          const isSol = name.includes("moon") || name.includes("jupiter") || name.includes("saturn") || name.includes("mars") || name.includes("sun") || name.includes("venus");
          if (!isSol) return false;
        } else if (typeFilter === "mosaic") {
          const isMos = details.includes("mosaic") || comment.includes("mosaic") || (e.notes || "").toLowerCase().includes("mosaic");
          if (!isMos) return false;
        }
      }

      // Equipment filter
      if (equipFilter !== "all") {
        const gear = (e.equipment || e.gear || "").toLowerCase();
        if (!gear.includes(equipFilter.toLowerCase())) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const match =
          (e.target_name || "").toLowerCase().includes(q) ||
          (e.author || "").toLowerCase().includes(q) ||
          (e.equipment || e.gear || "").toLowerCase().includes(q) ||
          (e.comment || "").toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [entries, typeFilter, equipFilter, searchQuery]);

  const activeEntry = lightboxIndex !== null && filteredEntries[lightboxIndex] ? filteredEntries[lightboxIndex] : null;

  return (
    <section id="card-showcase" className="w-full space-y-6">
      {/* Header & Controls — Clean Liquid Glass */}
      <div className="liquid-glass rounded-[24px] p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-white/[0.08]">
          <div>
            <h2 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
              {t("portfolio_title")}
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1">
              {t("portfolio_subtitle")}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Compact Grid / List View Switcher */}
            <div className="inline-flex items-center rounded-full bg-white/[0.05] border border-white/[0.1] p-0.5 text-[0.7rem]">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-sky-400/20 text-sky-100 border border-sky-300/40"
                    : "text-zinc-400 hover:text-white border border-transparent"
                }`}
              >
                {t("portfolio_view_grid")}
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`rounded-full px-3 py-1 font-medium transition-all cursor-pointer ${
                  viewMode === "list"
                    ? "bg-sky-400/20 text-sky-100 border border-sky-300/40"
                    : "text-zinc-400 hover:text-white border border-transparent"
                }`}
              >
                {t("portfolio_view_list")}
              </button>
            </div>

            {isOwner && (
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className="flex items-center gap-2 rounded-full bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/45 px-4 py-2 text-xs font-semibold text-sky-100 transition-all cursor-pointer active:scale-95"
              >
                <Icon name="lock" className="h-3.5 w-3.5 text-sky-300" />
                <span>{t("btn_add_capture_owner")}</span>
              </button>
            )}
          </div>
        </div>

        {/* Filter Bar: Segmented Glass Pills + Optics + Search */}
        <div className="mt-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] border border-white/[0.08] p-1 overflow-x-auto scrollbar-none">
            {TYPE_PILLS.map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setTypeFilter(pill.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                  typeFilter === pill.id
                    ? "bg-white/[0.16] text-white border border-white/[0.22] shadow-sm"
                    : "text-zinc-400 hover:text-zinc-100 border border-transparent"
                }`}
              >
                {t(pill.key)}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <select
              value={equipFilter}
              onChange={(e) => setEquipFilter(e.target.value)}
              className="rounded-full border border-white/[0.12] bg-white/[0.05] px-3.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-white/30 cursor-pointer"
            >
              <option value="all" className="bg-slate-950">{t("portfolio_all_optics")}</option>
              <option value="dwarf" className="bg-slate-950">DWARF 3</option>
              <option value="sct" className="bg-slate-950">5&quot; SCT (1250mm)</option>
              <option value="130eq" className="bg-slate-950">130EQ Newton</option>
              <option value="seestar" className="bg-slate-950">Seestar S50</option>
              <option value="dslr" className="bg-slate-950">DSLR Camera</option>
            </select>

            <div className="relative flex-1 sm:w-52">
              <input
                type="text"
                placeholder={t("portfolio_search_placeholder")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-full border border-white/[0.12] bg-white/[0.04] pl-8 pr-3.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
              />
              <Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
            </div>
          </div>
        </div>
      </div>

      {/* Loading / Error / Empty */}
      {isLoading && (
        <div className="py-20 text-center flex flex-col items-center gap-3">
          <div className="w-7 h-7 rounded-full border-2 border-white/40 border-t-transparent animate-spin" />
          <p className="text-xs text-zinc-400 font-mono">Loading portfolio captures…</p>
        </div>
      )}

      {error && (
        <div className="liquid-glass rounded-2xl p-6 text-center text-sm text-rose-300">
          Failed to load gallery exposures. Please refresh or check connection.
        </div>
      )}

      {!isLoading && !error && filteredEntries.length === 0 && (
        <div className="liquid-glass rounded-[24px] p-12 text-center flex flex-col items-center gap-3">
          <Icon name="camera" className="h-8 w-8 text-zinc-400" />
          <h3 className="text-base font-semibold text-white">{t("showcase_empty_title")}</h3>
          <p className="text-xs text-zinc-400 max-w-md">{t("showcase_empty_desc")}</p>
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all");
                setEquipFilter("all");
                setSearchQuery("");
                setUploadModalOpen(true);
              }}
              className="mt-2 flex items-center gap-2 rounded-full bg-white text-slate-950 hover:bg-zinc-200 px-5 py-2 text-xs font-semibold transition-all cursor-pointer"
            >
              <Icon name="lock" className="h-3.5 w-3.5 text-slate-700" />
              <span>{t("btn_add_capture_owner")}</span>
            </button>
          )}
        </div>
      )}

      {/* Compact Thumbnail Grid or List View — Scales Cleanly to 100+ Captures */}
      {!isLoading && !error && filteredEntries.length > 0 && viewMode === "grid" && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-3">
          {filteredEntries.map((entry, idx) => (
            <article
              key={entry.id}
              onClick={() => setLightboxIndex(idx)}
              className="group liquid-glass rounded-2xl overflow-hidden flex flex-col transition-all duration-200 cursor-pointer hover:border-sky-300/40 hover:-translate-y-0.5"
            >
              {/* Compact Square Thumbnail */}
              <div className="relative aspect-square w-full bg-black overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${API_BASE}/gallery/image/${entry.id}?w=480`}
                  alt={entry.target_name}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />

                {entry.filter && (
                  <span className="absolute top-1.5 left-1.5 bg-slate-950/80 border border-white/15 backdrop-blur-md rounded-full px-2 py-0.5 text-[0.58rem] font-mono text-zinc-100 max-w-[85%] truncate">
                    {entry.filter}
                  </span>
                )}

                {entry.total_integration && (
                  <span className="absolute bottom-1.5 right-1.5 bg-slate-950/85 border border-white/15 backdrop-blur-md rounded-full px-1.5 py-0.5 text-[0.58rem] font-mono text-sky-200">
                    {entry.total_integration}
                  </span>
                )}
              </div>

              {/* Compact Caption */}
              <div className="p-2.5 flex flex-col gap-0.5">
                <h3 className="font-semibold text-white text-xs truncate">
                  {localizeTargetName(entry.target_name, locale)}
                </h3>
                <div className="flex items-center justify-between gap-1 text-[0.62rem] text-zinc-400 font-mono">
                  <span className="truncate">{entry.equipment || entry.gear || "Observatory"}</span>
                  <span className="flex-shrink-0 text-zinc-500">
                    {(entry.capture_date || entry.created_at.split(" ")[0]).slice(5)}
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {!isLoading && !error && filteredEntries.length > 0 && viewMode === "list" && (
        <div className="liquid-glass rounded-[22px] divide-y divide-white/[0.07] overflow-hidden">
          {filteredEntries.map((entry, idx) => (
            <div
              key={entry.id}
              onClick={() => setLightboxIndex(idx)}
              className="flex items-center gap-3.5 px-4 py-2.5 hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              {/* 56x56 Thumbnail */}
              <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-xl overflow-hidden bg-black flex-shrink-0 border border-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`${API_BASE}/gallery/image/${entry.id}?w=320`}
                  alt={entry.target_name}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-white text-sm truncate">{localizeTargetName(entry.target_name, locale)}</h3>
                  {entry.filter && (
                    <span className="hidden sm:inline-block rounded-full bg-white/[0.06] border border-white/[0.12] px-2 py-0.5 text-[0.62rem] font-mono text-zinc-200">
                      {entry.filter}
                    </span>
                  )}
                </div>
                <div className="text-xs text-zinc-400 font-mono truncate mt-0.5">
                  {entry.equipment || entry.gear || "Observatory"}
                  {entry.gain_iso ? ` · ${entry.gain_iso}` : ""}
                  {entry.total_integration ? ` · ${entry.total_integration}` : ""}
                </div>
              </div>

              <div className="text-right flex-shrink-0">
                <div className="text-[0.68rem] font-mono text-zinc-400">
                  {entry.capture_date || entry.created_at.split(" ")[0]}
                </div>
                <div className="text-[0.65rem] text-sky-300 font-medium mt-0.5">{t("portfolio_open")}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* AstroLightbox Full-Screen Viewer */}
      {activeEntry && (
        <AstroLightbox
          entry={activeEntry}
          onClose={() => setLightboxIndex(null)}
          onPrev={lightboxIndex !== null && lightboxIndex > 0 ? () => setLightboxIndex(lightboxIndex - 1) : undefined}
          onNext={
            lightboxIndex !== null && lightboxIndex < filteredEntries.length - 1
              ? () => setLightboxIndex(lightboxIndex + 1)
              : undefined
          }
          onReport={() => mutate()}
          onDelete={() => {
            mutate();
            setLightboxIndex(null);
          }}
        />
      )}

      {/* Upload Modal (Global invocation) */}
      <GalleryModal
        targetId=""
        targetName=""
        initialTab="upload"
        open={uploadModalOpen}
        onClose={() => {
          setUploadModalOpen(false);
          mutate();
        }}
        availableTargets={[
          { id: "m42", name: "Orion Nebula (M42)" },
          { id: "m31", name: "Andromeda Galaxy (M31)" },
          { id: "m33", name: "Triangulum Galaxy (M33)" },
          { id: "m45", name: "Pleiades Star Cluster (M45)" },
          { id: "m81", name: "Bode's Galaxy (M81)" },
          { id: "m82", name: "Cigar Galaxy (M82)" },
          { id: "m51", name: "Whirlpool Galaxy (M51)" },
          { id: "m101", name: "Pinwheel Galaxy (M101)" },
          { id: "ngc2244", name: "Rosette Nebula (NGC 2244)" },
          { id: "ic1396", name: "Elephant's Trunk (IC 1396)" },
          { id: "ngc7000", name: "North America Nebula (NGC 7000)" },
          { id: "ic434", name: "Horsehead & Flame Nebula (IC 434)" },
          { id: "ic1805", name: "Heart Nebula (IC 1805)" },
          { id: "ic1848", name: "Soul Nebula (IC 1848)" },
          { id: "veil", name: "Veil Nebula (NGC 6960 / NGC 6992)" },
          { id: "m57", name: "Ring Nebula (M57)" },
          { id: "m27", name: "Dumbbell Nebula (M27)" },
          { id: "m1", name: "Crab Nebula (M1)" },
          { id: "m13", name: "Great Hercules Cluster (M13)" },
          { id: "moon", name: "The Moon" },
          { id: "jupiter", name: "Jupiter" },
          { id: "saturn", name: "Saturn" },
          { id: "mars", name: "Mars" },
          { id: "venus", name: "Venus" },
        ]}
      />
    </section>
  );
}
