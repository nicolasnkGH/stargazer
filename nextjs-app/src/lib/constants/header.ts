import type { Locale } from "@/types";

// All NAV_LINKS use `key` for i18n via next-intl.
// Matches the exact top-to-bottom order of the redesigned Stargazer 2.0 page.
export const NAV_LINKS = [
  { href: "#card-tonight", key: "nav_tonight", icon: "cloud-sun" },
  { href: "#card-weather", key: "nav_weather", icon: "cloud-sun" },
  { href: "#card-showcase", key: "nav_showcase", icon: "camera" },
  { href: "#card-ai-targets", key: "nav_ai_targets", icon: "sparkles" },
  { href: "#card-targets", key: "nav_target_db", icon: "compass" },
  { href: "#card-plan-my-night", key: "nav_plan_my_night", icon: "calendar-days" },
  { href: "#card-log", key: "nav_log", icon: "check-square" },
  { href: "#card-planets", key: "nav_planets", icon: "orbit" },
  { href: "#card-weekly", key: "nav_weekly", icon: "calendar-days" },
  { href: "#card-light-pollution", key: "nav_light_pollution", icon: "compass" },
  { href: "#card-optics", key: "nav_optics", icon: "telescope" },
  { href: "#apod-card", key: "nav_apod", icon: "sparkles" },
] as const;

export const LANG_OPTIONS: Array<{ value: Locale; label: string }> = [
  { value: "en", label: "🌐 EN" },
  { value: "es", label: "🌐 ES" },
  { value: "pt", label: "🌐 PT" },
];

export const NIGHT_MODE_STORAGE_KEY = "stargazer_night_mode";
