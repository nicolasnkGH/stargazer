"""Moon phase, rise/set, and altitude calculations."""

from __future__ import annotations

import math
import time as _time
from datetime import datetime, timedelta
from typing import Optional

import numpy as np
from skyfield import almanac
from zoneinfo import ZoneInfo

from .skyfield import _get_observer, _get_skyfield, _get_tz, _sf_time, now_local
from .planets import _az_to_direction

_moon_cache: dict = {}
_MOON_TTL = 300  # 5 minutes
_SYNODIC_MONTH = 29.530588853
_MEAN_MOON_DIST_KM = 384400.0
_MOON_RADIUS_KM = 1737.4


def _moon_cache_key(lat, lon, dt: Optional[datetime] = None):
    dt_key = dt.strftime("%Y-%m-%d-%H") if dt else "now"
    return (round(lat or 0, 2), round(lon or 0, 2), dt_key)


def get_moon_info(dt: Optional[datetime] = None, lat=None, lon=None) -> dict:
    key = _moon_cache_key(lat, lon, dt)
    now_mono = _time.monotonic()
    cached = _moon_cache.get(key)
    if cached and now_mono - cached["ts"] < _MOON_TTL:
        return cached["data"]
    ts, eph = _get_skyfield()
    observer, observer_location = _get_observer(lat=lat, lon=lon)
    tz = _get_tz(lat, lon)
    now = dt or now_local(lat=lat, lon=lon)
    t = _sf_time(now)
    d = now.date()

    moon = eph["moon"]
    earth = eph["earth"]
    sun = eph["sun"]

    # Earth-Moon distance (km) & apparent angular diameter (arcmin)
    moon_pos = moon.at(t).position
    earth_pos = earth.at(t).position
    dist_km = round(float(np.linalg.norm(np.array(moon_pos.km) - np.array(earth_pos.km))))
    angular_diameter_arcmin = round(2.0 * math.degrees(math.atan(_MOON_RADIUS_KM / dist_km)) * 60.0, 1)

    if dist_km <= 363000:
        orbit_status = "Near Perigee (Supermoon size)"
    elif dist_km >= 402000:
        orbit_status = "Near Apogee (Micromoon size)"
    else:
        orbit_status = "Average Orbital Distance"

    # Ecliptic longitude-based phase angle (0°=New, 90°=First Quarter, 180°=Full, 270°=Last Quarter)
    phase_deg = float(almanac.moon_phase(eph, t).degrees) % 360.0
    lunar_age_days = round((phase_deg / 360.0) * _SYNODIC_MONTH, 1)
    illumination = round((1.0 - math.cos(math.radians(phase_deg))) / 2.0 * 100.0, 1)

    # Accurate waxing/waning phase name from 0-360° phase_deg
    if phase_deg < 11.25 or phase_deg >= 348.75:
        phase_name = "🌑 New Moon"
    elif phase_deg < 78.75:
        phase_name = "🌒 Waxing Crescent"
    elif phase_deg < 101.25:
        phase_name = "🌓 First Quarter"
    elif phase_deg < 168.75:
        phase_name = "🌔 Waxing Gibbous"
    elif phase_deg < 191.25:
        phase_name = "🌕 Full Moon"
    elif phase_deg < 258.75:
        phase_name = "🌖 Waning Gibbous"
    elif phase_deg < 281.25:
        phase_name = "🌗 Last Quarter"
    else:
        phase_name = "🌘 Waning Crescent"

    # Next New Moon & Next Full Moon dates
    next_full_moon = "N/A"
    next_new_moon = "N/A"
    try:
        t_start = ts.from_datetime(now)
        t_end = ts.from_datetime(now + timedelta(days=32))
        p_times, p_vals = almanac.find_discrete(t_start, t_end, almanac.moon_phases(eph))
        for pt, pv in zip(p_times, p_vals):
            p_dt = pt.utc_datetime().replace(tzinfo=ZoneInfo("UTC")).astimezone(tz)
            days_away = max(0, (p_dt.date() - d).days)
            label_str = f"{p_dt.strftime('%b %d')} ({'today' if days_away == 0 else f'in {days_away}d'})"
            if pv == 2 and next_full_moon == "N/A":
                next_full_moon = label_str
            elif pv == 0 and next_new_moon == "N/A":
                next_new_moon = label_str
    except Exception:
        pass

    # Phase-accurate Terminator Landmarks & Dwarf 3 / Telescope Imaging Tip
    if illumination < 5:
        terminator_feature = "Moon near Sun — dark skies all night for deep-sky targets"
        imaging_tip = "Skip lunar imaging tonight — ideal New Moon window for faint nebulae & galaxies."
        best_filter = "None (DSO Night)"
    elif phase_deg < 75:
        terminator_feature = "Mare Crisium, Petavius Crater & Langrenus along the evening terminator"
        imaging_tip = "Crisp low-angle shadows! On Dwarf 3 use Astro/VIS filter, 1/125s–1/250s, Gain 0–20, and stack 200+ frames."
        best_filter = "Astro / VIS Filter"
    elif phase_deg < 115:
        terminator_feature = "Sea of Tranquility, Theophilus, Rupes Recta & Alpine Valley"
        imaging_tip = "Prime First Quarter crater relief along the central terminator. 1/250s–1/500s, Gain 0–10 for razor-sharp detail."
        best_filter = "ND / VIS Filter"
    elif phase_deg < 170:
        terminator_feature = "Copernicus Crater, Tycho, Plato & Lunar Apennines"
        imaging_tip = "Bright disk — lower exposure (1/500s, Gain 0) to avoid blowing out highlights; great for mosaic or mineral color."
        best_filter = "ND Moon Filter"
    elif phase_deg < 195:
        terminator_feature = "Tycho Ray System, Copernicus Rays & Oceanus Procellarum"
        imaging_tip = "Flat lighting hides shadows, making this the #1 phase for Mineral Moon titanium/iron oxide color processing in Siril!"
        best_filter = "ND / Mineral Color"
    elif phase_deg < 265:
        terminator_feature = "Grimaldi, Aristarchus Plateau & Mare Imbrium receding shadows"
        imaging_tip = "Best seen late night / pre-dawn; use 1/250s–1/500s, Gain 0–10 along the western terminator."
        best_filter = "ND Moon Filter"
    else:
        terminator_feature = "Kepler, Aristarchus & Oceanus Procellarum in pre-dawn skies"
        imaging_tip = "Delicate waning crescent before sunrise — watch for Earthshine on the unlit limb at 1/15s–1/30s!"
        best_filter = "Astro / VIS Filter"

    # Moonrise/set
    midnight = datetime(d.year, d.month, d.day, 0, 0, tzinfo=tz)
    t0 = ts.from_datetime(midnight)
    t1 = ts.from_datetime(midnight + timedelta(hours=36))
    f = almanac.risings_and_settings(eph, moon, observer_location)
    times, events = almanac.find_discrete(t0, t1, f)

    moonrise = moonset = None
    for t_ev, ev in zip(times, events):
        dt_local = t_ev.utc_datetime().replace(tzinfo=ZoneInfo("UTC")).astimezone(tz)
        if ev == 1 and moonrise is None and dt_local.date() == d:
            moonrise = dt_local.strftime("%I:%M %p")
        if ev == 0 and moonset is None:
            moonset = dt_local.strftime("%I:%M %p")

    # Current altitude & azimuth
    alt, az, _ = observer.at(t).observe(moon).apparent().altaz()
    az_deg = round(float(az.degrees), 1)
    direction = _az_to_direction(az_deg)

    # DSO impact
    if alt.degrees <= 0:
        dso_impact = "🟢 Below Horizon — zero moonlight interference right now"
    elif illumination < 20:
        dso_impact = "🟢 Excellent — dark skies for DSOs"
    elif illumination < 50:
        dso_impact = "🟡 Good — mild sky glow (Duo-Band unaffected)"
    elif illumination < 80:
        dso_impact = "🟠 Fair — use Duo-Band filter or bright targets"
    else:
        dso_impact = "🔴 Poor — planets, Moon & narrowband only"

    result = {
        "phase_name": phase_name,
        "illumination_pct": illumination,
        "lunar_age_days": lunar_age_days,
        "angular_diameter_arcmin": angular_diameter_arcmin,
        "orbit_status": orbit_status,
        "next_full_moon": next_full_moon,
        "next_new_moon": next_new_moon,
        "terminator_feature": terminator_feature,
        "imaging_tip": imaging_tip,
        "best_filter": best_filter,
        "altitude_deg": round(float(alt.degrees), 1),
        "azimuth_deg": az_deg,
        "direction": direction,
        "moonrise": moonrise or "N/A",
        "moonset": moonset or "N/A",
        "dso_impact": dso_impact,
        "distance_km": dist_km,
    }
    _moon_cache[key] = {"data": result, "ts": now_mono}
    return result
