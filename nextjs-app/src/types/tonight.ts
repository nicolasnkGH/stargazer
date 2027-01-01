export interface ScoreFactor {
  score: number;
  status: string;
}

export interface ScoreBreakdown {
  sky_clarity: ScoreFactor;
  atmosphere: ScoreFactor;
  dew_moisture: ScoreFactor;
  darkness: ScoreFactor;
}

export interface HourlyCondition {
  hour: number;
  cloud_pct: number;
  wind_kmh: number;
  dew_spread: number | null;
  precip_prob: number;
  status: "good" | "marginal" | "poor";
}

export interface ViewingPick {
  id: string;
  name: string;
  constellation?: string;
  type?: string;
  magnitude?: number | null;
  altitude_deg: number;
  direction: string;
  size_arcmin?: number | null;
  how_to_find: string;
  tip?: string;
  bortle_ok?: boolean;
  dwarf3_framing?: string;
  dwarf3_filter?: string;
  dwarf3_settings?: string;
  capture_score?: number;
  reason?: string;
}

export interface ViewingPicksByMode {
  bare_eye: ViewingPick[];
  telescope: ViewingPick[];
  astrophotography: ViewingPick[];
}

export interface SeeingData {
  seeing_score: number;
  seeing_score_raw: number;
  score_breakdown?: ScoreBreakdown;
  seeing_label: string;
  seeing_explanation: string;
  best_window: string;
  warnings: string[];
  go_nogo: string;
  tonight_cloud_pct?: number;
  tonight_wind_kmh?: number;
  tonight_precip_prob?: number;
  tonight_humidity?: number;
  tonight_dew_spread?: number;
  tonight_visibility_km?: number;
  tonight_temp_c?: number;
  ai_powered: boolean;
  moon_fact?: string;
  hourly_clouds?: number[];
  hourly_breakdown?: HourlyCondition[];
  viewing_picks?: ViewingPicksByMode;
}

export interface TwilightTimeline {
  sunset: string | null;
  astro_start: string | null;
  astro_end: string | null;
  sunrise: string | null;
}

export type AiSeeingResponse = SeeingData | { status: "processing" };

export interface MoonData {
  phase_name: string;
  illumination_pct: number;
  lunar_age_days?: number;
  angular_diameter_arcmin?: number;
  orbit_status?: string;
  next_full_moon?: string;
  next_new_moon?: string;
  terminator_feature?: string;
  imaging_tip?: string;
  best_filter?: string;
  distance_km?: number;
  emoji?: string;
  altitude_deg?: number;
  azimuth_deg?: number;
  direction?: string;
  moonrise?: string;
  moonset?: string;
  dso_impact?: string;
}

export interface MustSeeTarget {
  title: string;
  subtitle: string;
  icon: string;
  metadata: string;
}

export interface TonightReport {
  seeing: SeeingData;
  moon: MoonData;
  best_targets_tonight: MustSeeTarget[];
  must_see: MustSeeTarget[];
  twilight_timeline?: TwilightTimeline;
}
