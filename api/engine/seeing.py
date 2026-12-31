"""Seeing forecast: AI analysis, rule-based scoring, and weather fetching."""

from __future__ import annotations

import json
import logging
import math
import requests
import threading
import time
from datetime import date, timedelta
from typing import Optional
from urllib.parse import urlparse

from config import AI_API_KEY, AI_API_URL, AI_MODEL, FALLBACK_AI_API_URL, FALLBACK_AI_MODEL, FALLBACK_AI_API_KEY, LOCAL_AI_URL, LOCAL_AI_MODEL, LATITUDE, LONGITUDE, AI_TIMEOUT, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET

from .cache import _load_ai_cache, _save_ai_cache, get_cache, set_cache
from .moon import get_moon_info
from .moon_facts import get_moon_fact
from .targets import get_visible_targets
from .skyfield import now_local
from .ai_translate import translate_seeing


def _call_ai_api(api_url, api_model, payload, auth_header, timeout_sec):
    """Call an AI API and return the parsed response dict, or None on failure.
    Handles both standard JSON responses (Gemini) and SSE streaming (OpenWebUI).
    """
    headers = {"Content-Type": "application/json"}
    if auth_header:
        headers["Authorization"] = f"Bearer {auth_header}"
    # Inject Cloudflare Access headers only for the protected domain
    if CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET:
        parsed = urlparse(api_url)
        if parsed.hostname and parsed.hostname.endswith("nick-t.net"):
            headers["CF-Access-Client-Id"] = CF_ACCESS_CLIENT_ID
            headers["CF-Access-Client-Secret"] = CF_ACCESS_CLIENT_SECRET
    payload = payload.copy()
    payload["model"] = api_model
    # Force stream=false; OpenWebUI may ignore it but we handle both cases
    payload["stream"] = False
    resp = requests.post(api_url, json=payload, headers=headers, timeout=timeout_sec)
    resp.raise_for_status()

    content_type = resp.headers.get("content-type", "")
    # Standard JSON response (Gemini, most APIs)
    if "application/json" in content_type:
        return resp.json()

    # SSE streaming response (OpenWebUI ignores stream=false) — assemble chunks
    full_content = ""
    last_chunk = None
    for line in resp.text.splitlines():
        line = line.strip()
        if not line.startswith("data:"):
            continue
        data_str = line[5:].strip()
        if data_str == "[DONE]":
            break
        try:
            chunk = json.loads(data_str)
            delta = chunk.get("choices", [{}])[0].get("delta", {})
            full_content += delta.get("content") or ""
            last_chunk = chunk
        except (json.JSONDecodeError, IndexError):
            continue

    if last_chunk is None:
        return None

    # Re-assemble into a standard non-streaming response shape
    last_chunk["choices"] = [{
        "index": 0,
        "message": {"role": "assistant", "content": full_content},
        "finish_reason": "stop"
    }]
    return last_chunk



def _parse_ai_response(data, fallback_best_window: str = "Check conditions"):
    """Extract JSON from AI response. Returns dict with score or None."""
    try:
        msg = data["choices"][0]["message"]
    except (KeyError, IndexError):
        return None
    content_txt = msg.get("content", "").strip()
    reasoning = msg.get("reasoning_content", "").strip()
    raw = content_txt if content_txt else reasoning
    if not raw:
        return None

    result = None
    if "```json" in raw:
        block = raw.split("```json")[-1].split("```")[0]
        try:
            result = __import__("json").loads(block.strip())
        except Exception:
            pass
    if result is None:
        first_brace = raw.find("{")
        if first_brace != -1:
            candidate = raw[first_brace:].strip()
            for suffix in ["", "}", "]}", '"]}', '"}']:
                try:
                    result = __import__("json").loads(candidate + suffix)
                    break
                except Exception:
                    pass
                try:
                    result = __import__("json").loads(candidate + '"' + suffix)
                    break
                except Exception:
                    pass
    if result and "score" in result:
        score = int(result.get("score", 0))
        if 1 <= score <= 10:
            raw_bw = str(result.get("best_window", "")).strip()
            is_empty_bw = raw_bw.lower() in ("", "none", "null", "n/a", "none.", "no clear window tonight")
            return {
                "score": score,
                "label": str(result.get("label", ""))[:60],
                "explanation": str(result.get("explanation", ""))[:420],
                "best_window": fallback_best_window if is_empty_bw else raw_bw[:80],
                "warnings": [str(w)[:100] for w in result.get("warnings", [])[:4]],
                "recommended_targets": result.get("recommended_targets", []),
                "ai_powered": True,
            }
    return None


def _save_result(current_hash, result, fallback_args):
    """Save a result to cache, or fall back to rule-based on failure."""
    db = _load_ai_cache()
    if result:
        if fallback_args:
            weather, moon_illum, moon_alt, moon_dist = fallback_args[:4]
            hourly_breakdown = fallback_args[4] if len(fallback_args) > 4 else None
            det = _rule_based_seeing_score(weather, moon_illum, moon_alt, moon_dist, hourly_breakdown=hourly_breakdown)
            # Anchor AI score within ±1 of deterministic score to prevent wild swings
            det_score = det["score"]
            result["score"] = max(1, min(10, max(det_score - 1, min(det_score + 1, int(result["score"])))))
            result["score_breakdown"] = det["score_breakdown"]
            # If skies are actually clear, never let AI say "No clear window tonight"
            if (weather.get("cloud_total") or 0) < 25 and "no clear" in result.get("best_window", "").lower():
                result["best_window"] = det["best_window"]
            # Filter out hallucinated moon glare warnings when moon is below horizon
            if moon_alt <= 0 and result.get("warnings"):
                result["warnings"] = [w for w in result["warnings"] if "moon" not in w.lower()]

            if moon_illum < 3: phase_name = "🌑 New Moon"
            elif moon_illum < 45: phase_name = "🌒 Waxing Crescent"
            elif moon_illum < 55: phase_name = "🌓 First Quarter"
            elif moon_illum < 95: phase_name = "🌔 Waxing Gibbous"
            elif moon_illum > 97: phase_name = "🌕 Full Moon"
            elif moon_illum > 55: phase_name = "🌖 Waning Gibbous"
            elif moon_illum > 45: phase_name = "🌗 Last Quarter"
            else: phase_name = "🌘 Waning Crescent"
            result["moon_fact"] = get_moon_fact(phase_name, moon_illum, moon_dist, today=date.today())
            
        db[current_hash] = {"timestamp": int(time.time()), "data": result}
        _save_ai_cache(db)
    elif fallback_args:
        weather, moon_illum, moon_alt, moon_dist = fallback_args[:4]
        hourly_breakdown = fallback_args[4] if len(fallback_args) > 4 else None
        fb = _rule_based_seeing_score(weather, moon_illum, moon_alt, moon_dist, hourly_breakdown=hourly_breakdown)
        fb["ai_powered"] = False
        db[current_hash] = {"timestamp": int(time.time()), "data": fb}
        _save_ai_cache(db)
    elif current_hash in db:
        del db[current_hash]
        _save_ai_cache(db)


def _background_ai_task(payload, headers, current_hash, fallback_args=None):
    """Run in a background thread: try primary API → fallback remote → local llama.cpp → rule-based."""
    auth_header = AI_API_KEY if AI_API_KEY else None
    fallback_auth_header = FALLBACK_AI_API_KEY if FALLBACK_AI_API_KEY else auth_header
    timeout_sec = max(AI_TIMEOUT, 15)  # at least 15s per API
    fallback_bw = "Check conditions"
    if fallback_args:
        weather, moon_illum, moon_alt, moon_dist = fallback_args[:4]
        hourly_breakdown = fallback_args[4] if len(fallback_args) > 4 else None
        fallback_bw = _rule_based_seeing_score(weather, moon_illum, moon_alt, moon_dist, hourly_breakdown=hourly_breakdown)["best_window"]

    # 1. Primary remote API
    if AI_API_URL and AI_MODEL:
        try:
            logging.info("AI Seeing: Trying primary API %s", AI_API_URL)
            data = _call_ai_api(AI_API_URL, AI_MODEL, payload, auth_header, timeout_sec)
            result = _parse_ai_response(data, fallback_best_window=fallback_bw)
            if result:
                logging.info("AI Seeing: Primary API succeeded")
                _save_result(current_hash, result, fallback_args)
                return
            logging.warning("AI Seeing: Primary API returned unparseable response")
        except Exception as e:
            logging.warning("AI Seeing: Primary API failed: %s", e)

    # 2. Fallback remote API
    if FALLBACK_AI_API_URL and FALLBACK_AI_MODEL:
        try:
            logging.info("AI Seeing: Trying fallback remote API %s", FALLBACK_AI_API_URL)
            data = _call_ai_api(FALLBACK_AI_API_URL, FALLBACK_AI_MODEL, payload, fallback_auth_header, timeout_sec)
            result = _parse_ai_response(data, fallback_best_window=fallback_bw)
            if result:
                logging.info("AI Seeing: Fallback remote API succeeded")
                _save_result(current_hash, result, fallback_args)
                return
            logging.warning("AI Seeing: Fallback remote API returned unparseable response")
        except Exception as e:
            logging.warning("AI Seeing: Fallback remote API failed: %s", e)

    # 3. Local llama.cpp
    if LOCAL_AI_URL and LOCAL_AI_MODEL:
        try:
            logging.info("AI Seeing: Trying local model %s", LOCAL_AI_URL)
            data = _call_ai_api(LOCAL_AI_URL, LOCAL_AI_MODEL, payload, auth_header, timeout_sec)
            result = _parse_ai_response(data, fallback_best_window=fallback_bw)
            if result:
                logging.info("AI Seeing: Local model succeeded")
                _save_result(current_hash, result, fallback_args)
                return
            logging.warning("AI Seeing: Local model returned unparseable response")
        except Exception as e:
            logging.warning("AI Seeing: Local model failed: %s", e)

    # 4. All APIs failed — fall back to rule-based
    logging.warning("AI Seeing: All APIs failed, using rule-based fallback")
    _save_result(current_hash, None, fallback_args)


def _ai_seeing_analysis(weather: dict, moon_illum: float, moon_alt: float, visible_targets: list = None, window_label: str = "averaged 8 PM – 4 AM local time", lat: float = 0.0, lon: float = 0.0, lang: str = "en", moon_dist: int = 384400, hourly_breakdown: list = None) -> Optional[dict]:
    """
    Call Qwen3.5-9B with a structured astronomy seeing prompt.
    Returns dict with score (1-10), label, explanation, best_window, warnings[].
    Returns None on timeout or any failure — caller falls back to rule-based scorer.
    """
    if not AI_API_URL or not AI_MODEL:
        raise ValueError("AI_API_URL or AI_MODEL is not configured in .env")

    # Cache key: lat, lon, and a 3-hour time block (10800 seconds)
    # This ensures stability across minor weather float changes and page refreshes.
    import time
    time_block = int(time.time()) // 10800
    current_hash = f"{round(float(lat), 2)}_{round(float(lon), 2)}_{time_block}_{lang}_v3"
    
    # Cache Hit
    cache_db = _load_ai_cache()
    if current_hash in cache_db:
        entry = cache_db[current_hash]
        # Evict stale processing locks (e.g. if the thread died)
        if entry.get("data", {}).get("status") == "processing" and int(time.time()) - entry.get("timestamp", 0) > 20:
            import logging
            logging.getLogger("stargazer").warning("AI Seeing: Found stale processing cache. Evicting.")
            del cache_db[current_hash]
            _save_ai_cache(cache_db)
        else:
            import logging
            logging.getLogger("stargazer").info("AI Seeing: Returning fresh cached response from disk")
            return entry["data"]
            
    import datetime
    current_date = datetime.datetime.now().strftime("%B %d, %Y")

    det = _rule_based_seeing_score(weather, moon_illum, moon_alt, moon_dist, hourly_breakdown=hourly_breakdown)
    bd = det["score_breakdown"]
    det_score = det["score"]
    det_window = det["best_window"]

    if visible_targets:
        # Filter to targets actually above the horizon (alt >= 15°) and sort by altitude + brightness
        above_targets = [t for t in visible_targets if (t.get("altitude_deg") or -99) >= 15]
        above_targets.sort(key=lambda x: (
            0 if any(k in str(x.get("type", "")).lower() for k in ("nebula", "galaxy", "cluster")) else 1,
            -(x.get("altitude_deg") or 0),
            x.get("magnitude") if x.get("magnitude") is not None else 99,
        ))
        targets_str = ", ".join([
            f"{t['name']} (Mag {t.get('magnitude', '?')}, {round(t.get('altitude_deg', 0))}° {t.get('direction', '')})"
            for t in above_targets[:15]
        ])
        target_prompt = f"\n- Top visible targets above the horizon right now at this location: {targets_str}\nSelect up to 3 of these as 'recommended_targets' considering the moon and weather."
    else:
        target_prompt = ""

    moon_status = f"{moon_illum:.0f}% illuminated, currently {moon_alt:.1f}° {'above' if moon_alt > 0 else 'BELOW'} horizon"
    if moon_alt <= 0:
        moon_status += " (NOT interfering with observing right now — do NOT warn about moon glare)"

    lang_instruction = f"\nCRITICAL: All string values in your JSON response (label, explanation, warnings, fallback_message, recommended_targets names and reasons) MUST be written in the ISO language code '{lang}'. Do not use English unless '{lang}' is 'en'." if lang != "en" else ""

    prompt = f"""You are an expert astronomical seeing forecaster helping amateur astronomers decide whether to observe tonight.
Today's date is {current_date}.

Tonight's atmospheric data ({window_label}):
- Cloud cover: {weather.get('cloud_total', '?')}% (low: {weather.get('cloud_low', '?')}%, mid: {weather.get('cloud_mid', '?')}%, high/cirrus: {weather.get('cloud_high', '?')}%)
- Surface wind: {weather.get('wind_surface', '?')} km/h
- Upper-atmosphere wind (500hPa jet stream proxy): {weather.get('wind_upper', '?')} km/h
- Precipitation probability: {weather.get('precip', '?')}%
- Relative humidity: {weather.get('humidity', '?')}%
- Dew point spread (temp − dewpoint): {weather.get('dew_spread', '?')}°C  [<2.5°C = high lens fogging risk]
- Surface pressure: {weather.get('pressure', '?')} hPa
- Visibility: {weather.get('visibility_km', '?')} km
- High cirrus clouds present: {'Yes' if (weather.get('cloud_high') or 0) > 20 else 'No'}
- Moon: {moon_status}{target_prompt}

Baseline deterministic assessment (use this as your scoring anchor — stay within ±1 of baseline_score):
- baseline_score: {det_score}/10
- sky_clarity: {bd['sky_clarity']['score']}/10 ({bd['sky_clarity']['status']})
- atmosphere_stability: {bd['atmosphere']['score']}/10 ({bd['atmosphere']['status']})
- dew_moisture: {bd['dew_moisture']['score']}/10 ({bd['dew_moisture']['status']})
- darkness: {bd['darkness']['score']}/10 ({bd['darkness']['status']})
- suggested_best_window: "{det_window}"

Scoring rubric (1–10):
- 8–10 (GO): Clear skies, calm air, low dew risk. Great for telescopes & astrophotography.
- 6–7 (GO): Good skies with minor limitations (e.g., light breeze, mild dew risk, or bright moon).
- 4–5 (MARGINAL): Skies are clear or partly clear, OR significant atmospheric limits (strong wind 25–40 km/h, high dew risk <2.5°C, or jet stream turbulence) degrade telescope views — still usable for naked-eye, binoculars, or sheltered/dew-heated rigs.
- 1–3 (NO GO): Heavy cloud cover (>75%), rain, dense fog, or unsafe winds (>45 km/h).

Writing rules:
1. Always clearly distinguish SKY CLARITY (clouds) from ATMOSPHERIC CONDITIONS (wind, turbulence, dew/humidity). If clouds are <25% but score is <7, explicitly state that the sky is clear of clouds while explaining how wind, turbulence, or dew affect telescopes/imaging and what observing (e.g., naked-eye, binoculars, dew heater) is still viable.
2. Never say "No clear window tonight" if cloud cover is <25% — use "{det_window}" or describe when wind/dew are mildest.
3. Do NOT warn about Moon illumination if the Moon is below the horizon (altitude <= 0°).
4. If the score is < 4, leave `recommended_targets` empty and generate a fun `fallback_message`.
5. Based on {current_date}, if there is a notable astronomical event today, provide `event_of_the_night`; otherwise return null.

Respond ONLY with valid JSON — no markdown, no explanation outside the JSON:
{{"score": <int 1-10>, "label": "<short label>", "explanation": "<2-3 clear sentences>", "best_window": "<e.g. {det_window}>", "warnings": [<list of strings>], "recommended_targets": [{{"name": "<Target Name>", "constellation": "<Constellation>", "magnitude": "<e.g., 1.5>", "distance_ly": "<e.g., 400 Light Years>", "equipment": "<Naked Eye / Binoculars / Telescope>", "how_to_find": "<1 sentence guide>", "reason": "<Why it's good tonight>"}}], "fallback_message": "<fun message or empty>", "event_of_the_night": {{"name": "<Event Name>", "description": "<Description>"}} or null}}{lang_instruction}"""

    headers = {"Content-Type": "application/json"}
    if AI_API_KEY:
        headers["Authorization"] = f"Bearer {AI_API_KEY}"

    payload = {
        "model": AI_MODEL,
        "messages": [
            {"role": "system", "content": f"You are a precise astronomical seeing forecaster. Always respond with valid JSON only. CRITICAL: All string values in your JSON response must be written in the ISO language code: '{lang}'."},
            {"role": "user", "content": prompt},
        ],
        "temperature": 0.1,
        "max_tokens": 4000,
        "stream": False,
    }

    try:
        import threading, time, os
        fallback_tuple = (weather, moon_illum, moon_alt, moon_dist, hourly_breakdown)
        # If in a serverless environment (like Cloud Run), CPU is throttled after HTTP response returns.
        # Run synchronously and DO NOT write "processing" lock to cache to prevent polling deadlocks.
        if os.getenv("K_SERVICE"):
            _background_ai_task(payload, headers, current_hash, fallback_tuple)
            cache_db = _load_ai_cache()
            return cache_db.get(current_hash, {}).get("data", det)
        
        # On standard servers, mark as processing in cache and start thread
        cache_db = _load_ai_cache()
        cache_db[current_hash] = {"timestamp": int(time.time()), "data": {"status": "processing"}}
        _save_ai_cache(cache_db)
        
        t = threading.Thread(target=_background_ai_task, args=(payload, headers, current_hash, fallback_tuple))
        t.start()
        
        return {"status": "processing"}
        
    except Exception as e:
        import logging
        logging.getLogger("stargazer").error(f"AI Seeing error: {e}")
        return None


def _format_hour_12(h: int) -> str:
    h = h % 24
    return f"{h % 12 or 12} {'AM' if h < 12 else 'PM'}"


def _compute_hourly_breakdown(hourly: dict, start_idx: int, count: int = 8) -> list:
    """Compute per-hour observing conditions (clouds, wind, dew spread, precip, status)."""
    clouds = hourly.get("cloudcover") or []
    winds = hourly.get("windspeed_10m") or []
    temps = hourly.get("temperature_2m") or []
    dews = hourly.get("dewpoint_2m") or []
    precips = hourly.get("precipitation_probability") or []

    rows = []
    for offset in range(count):
        idx = start_idx + offset
        hour_of_day = idx % 24
        c = clouds[idx] if idx < len(clouds) and clouds[idx] is not None else 50
        w = winds[idx] if idx < len(winds) and winds[idx] is not None else 10
        p = precips[idx] if idx < len(precips) and precips[idx] is not None else 0
        t_val = temps[idx] if idx < len(temps) else None
        d_val = dews[idx] if idx < len(dews) else None
        spread = round(t_val - d_val, 1) if (t_val is not None and d_val is not None) else None

        if c > 65 or p > 45 or w > 45:
            status = "poor"
        elif c > 25 or p > 20 or w > 25 or (spread is not None and spread < 2.5):
            status = "marginal"
        else:
            status = "good"

        rows.append({
            "hour": hour_of_day,
            "cloud_pct": round(c),
            "wind_kmh": round(w, 1),
            "dew_spread": spread,
            "precip_prob": round(p),
            "status": status,
        })
    return rows


def _derive_best_window(hourly_breakdown: Optional[list], cloud_total: float, precip: float, wind_s: float, spread: Optional[float]) -> str:
    """Derive an accurate, human-friendly observing window from hourly telemetry."""
    if hourly_breakdown:
        # 1. Look for longest contiguous run of "good" hours
        def longest_run(target_statuses):
            best_s, best_len = -1, 0
            cur_s, cur_len = -1, 0
            for i, row in enumerate(hourly_breakdown):
                if row["status"] in target_statuses:
                    if cur_len == 0:
                        cur_s = i
                    cur_len += 1
                    if cur_len > best_len:
                        best_s, best_len = cur_s, cur_len
                else:
                    cur_len = 0
            return best_s, best_len

        gs, glen = longest_run({"good"})
        if glen >= 2:
            if glen == len(hourly_breakdown):
                return "All night (ideal conditions)"
            h1 = _format_hour_12(hourly_breakdown[gs]["hour"])
            h2 = _format_hour_12((hourly_breakdown[gs + glen - 1]["hour"] + 1) % 24)
            return f"{h1} – {h2}"

        # 2. If no fully "good" run, check for clear skies limited by wind/dew
        clear_runs = [i for i, r in enumerate(hourly_breakdown) if r["cloud_pct"] < 25 and r["precip_prob"] < 20]
        if len(clear_runs) >= 2:
            reasons = []
            if wind_s > 25:
                reasons.append("wind")
            if spread is not None and spread < 2.5:
                reasons.append("dew")
            suffix = f" ({' & '.join(reasons)} limit telescopes)" if reasons else " (marginal seeing)"
            if len(clear_runs) == len(hourly_breakdown):
                return f"Clear skies all night{suffix}"
            h1 = _format_hour_12(hourly_breakdown[clear_runs[0]]["hour"])
            h2 = _format_hour_12((hourly_breakdown[clear_runs[-1]]["hour"] + 1) % 24)
            return f"Clear {h1} – {h2}{suffix}"

        # 3. Check partly clear / marginal run
        ms, mlen = longest_run({"good", "marginal"})
        if mlen >= 2:
            h1 = _format_hour_12(hourly_breakdown[ms]["hour"])
            h2 = _format_hour_12((hourly_breakdown[ms + mlen - 1]["hour"] + 1) % 24)
            return f"Partly clear {h1} – {h2}"

        return "No clear window tonight (clouds/rain)"

    # Fallback when hourly breakdown isn't provided
    if cloud_total < 25 and precip < 20:
        reasons = []
        if wind_s > 25:
            reasons.append("wind")
        if spread is not None and spread < 2.5:
            reasons.append("dew")
        if reasons:
            return f"Clear skies all night ({' & '.join(reasons)} limit telescopes)"
        return "All night"
    if cloud_total < 60:
        return "Partly clear — check hourly gaps"
    return "No clear window tonight (overcast)"


def _compute_score_breakdown(weather: dict, moon_illum: float, moon_alt: float) -> tuple[int, dict]:
    """
    Compute 4 transparent astronomical sub-scores (1–10) and a weakest-link-aware composite score (1–10).
    """
    cloud  = weather.get("cloud_total") if weather.get("cloud_total") is not None else 50
    wind_s = weather.get("wind_surface") or 0
    wind_u = weather.get("wind_upper") or 0
    precip = weather.get("precip") or 0
    humid  = weather.get("humidity") or 50
    spread = weather.get("dew_spread")   # may be None
    cirrus = weather.get("cloud_high") or 0
    vis_km = weather.get("visibility_km")

    # 1. Sky Clarity (Clouds, Cirrus, Rain, Visibility) — Weight 40%
    sky = 10.0
    if cloud > 85:   sky -= 8.5
    elif cloud > 65: sky -= 6.5
    elif cloud > 45: sky -= 4.5
    elif cloud > 25: sky -= 2.5
    elif cloud > 10: sky -= 0.5

    if cirrus > 60 and cloud < 50: sky -= 1.5
    elif cirrus > 30 and cloud < 50: sky -= 0.7

    if precip > 60:   sky -= 3.0
    elif precip > 30: sky -= 1.5
    elif precip > 15: sky -= 0.5

    if vis_km is not None:
        if vis_km < 5:    sky -= 2.0
        elif vis_km < 10: sky -= 1.0
    sky = max(1, min(10, round(sky)))
    sky_status = "Clear" if sky >= 8 else ("Partly Clear" if sky >= 5 else "Obscured")

    # 2. Atmospheric Stability (Surface Wind + Upper Jet Stream) — Weight 25%
    atm = 10.0
    if wind_s > 45:   atm -= 7.0
    elif wind_s > 30: atm -= 5.0
    elif wind_s > 20: atm -= 2.5
    elif wind_s > 12: atm -= 1.0

    if wind_u > 110:  atm -= 3.0
    elif wind_u > 80: atm -= 2.0
    elif wind_u > 55: atm -= 1.0
    atm = max(1, min(10, round(atm)))
    atm_status = "Calm" if atm >= 8 else ("Turbulent" if atm >= 5 else "Rough")

    # 3. Dew & Moisture Risk (Dew Spread + Humidity) — Weight 20%
    dew = 10.0
    if spread is not None:
        if spread < 1.5:   dew -= 6.5
        elif spread < 2.5: dew -= 5.0
        elif spread < 4.0: dew -= 2.5
        elif spread < 6.0: dew -= 1.0

    if humid > 92:   dew -= 2.5
    elif humid > 85: dew -= 2.0
    elif humid > 75: dew -= 0.5
    dew = max(1, min(10, round(dew)))
    dew_status = "Dry" if dew >= 8 else ("Moderate" if dew >= 5 else "High Risk")

    # 4. Darkness / Moon Interference (ONLY when Moon is above horizon!) — Weight 15%
    dark = 10.0
    if moon_alt > 0:
        if moon_illum > 85 and moon_alt > 15:   dark -= 5.5
        elif moon_illum > 65 and moon_alt > 10: dark -= 3.5
        elif moon_illum > 40 and moon_alt > 10: dark -= 1.5
        elif moon_illum > 20 and moon_alt > 5:  dark -= 0.5
    dark = max(1, min(10, round(dark)))
    dark_status = "Dark" if dark >= 8 else ("Moonlit" if dark >= 5 else "Bright Moon")

    # Weighted composite score
    raw = 0.40 * sky + 0.25 * atm + 0.20 * dew + 0.15 * dark
    score = round(raw)

    # Weakest-link ceilings so severe blockers are never masked by other high sub-scores
    if cloud > 80 or precip > 60:
        score = min(score, 2 if (cloud > 90 or precip > 70) else 3)
    elif cloud > 60 or precip > 40:
        score = min(score, 4)

    if wind_s > 45:
        score = min(score, 3)
    elif wind_s > 30 and (spread is not None and spread < 2.5):
        # Clear sky with both strong wind & high dew risk → MARGINAL (usable naked-eye/sheltered, rough for scopes)
        score = min(score, 5)
    elif wind_s > 30 or (spread is not None and spread < 2.0):
        score = min(score, 6)

    if moon_illum > 80 and moon_alt > 20:
        score = min(score, 7)

    score = max(1, min(10, score))

    breakdown = {
        "sky_clarity":  {"score": sky,  "status": sky_status},
        "atmosphere":   {"score": atm,  "status": atm_status},
        "dew_moisture": {"score": dew,  "status": dew_status},
        "darkness":     {"score": dark, "status": dark_status},
    }
    return score, breakdown


def _build_viewing_picks(
    visible_targets: list,
    weather: dict,
    moon_illum: float,
    moon_alt: float,
    lang: str = "en",
) -> dict:
    """
    Build real, location-aware viewing picks across 3 modes:
      - bare_eye: Bright stars, iconic naked-eye clusters/nebulae above 15°
      - telescope: Visual DSOs & double stars above 20° with eyepiece guidance
      - astrophotography: Dwarf 3 SkyFinder-style DSO ranking (126'x71' FOV fit,
        Duo-Band vs Astro filter, exposure/gain tuned to tonight's wind, capture score)
    """
    if not visible_targets:
        return {"bare_eye": [], "telescope": [], "astrophotography": []}

    wind_s = weather.get("wind_surface") or 0
    cloud = weather.get("cloud_total") if weather.get("cloud_total") is not None else 50
    moon_up = moon_alt > 5 and moon_illum > 45

    def _is_dso(t_type: str) -> bool:
        tl = t_type.lower()
        return any(k in tl for k in ("nebula", "galaxy", "cluster", "remnant", "asterism"))

    def _is_emission(t_type: str, name: str = "") -> bool:
        tl = t_type.lower()
        nl = name.lower()
        if "reflection" in tl:
            return False
        return any(k in tl for k in ("emission", "planetary nebula", "supernova remnant", "nebula")) or any(
            k in nl for k in ("rosette", "horsehead", "ic 434", "lagoon", "trifid", "carina", "orion nebula", "eagle", "omega", "veil")
        )

    def _is_generic_bayer(name: str) -> bool:
        # Deprioritize plain catalog abbreviations like "Alp For", "Bet Cae" when iconic targets are up
        parts = name.split()
        return len(parts) == 2 and parts[0] in ("Alp", "Bet", "Gam", "Del", "Eps", "Zet", "Eta", "The", "Kap", "Lam", "Sig", "Tau", "Ups", "Phi", "Chi", "Psi", "Ome")

    def _how_to_find(alt: float, direction: str) -> str:
        alt_r = round(alt)
        if lang == "pt":
            return f"Olhe para {direction} a {alt_r}° de altitude"
        if lang == "es":
            return f"Mire hacia {direction} a {alt_r}° de altitud"
        return f"Look {direction} at {alt_r}° altitude"

    # ── 1. Bare Eye Picks ─────────────────────────────────────────────────────
    bare_candidates = []
    for t in visible_targets:
        alt = t.get("altitude_deg") or -99
        mag = t.get("magnitude")
        if mag is None:
            mag = 99
        if alt < 15:
            continue
        is_naked = t.get("difficulty") == "naked_eye" or mag <= 4.2
        if not is_naked:
            continue
        t_type = str(t.get("type", "Star"))
        name = t.get("name", "Target")
        # Rank iconic DSOs & famous bright stars ahead of plain Bayer abbreviations
        rank = 0.0
        if _is_dso(t_type):
            rank += 30
        if not _is_generic_bayer(name):
            rank += 25
        rank += max(0, (5.0 - mag) * 8)
        rank += min(alt, 75) * 0.4
        bare_candidates.append((rank, t))

    bare_candidates.sort(key=lambda x: -x[0])
    bare_eye = []
    for _, t in bare_candidates[:6]:
        alt = round(t.get("altitude_deg") or 0)
        direction = t.get("direction") or "sky"
        t_type = str(t.get("type", "Star"))
        mag = t.get("magnitude")
        tip = (
            "Binoculars reveal extra structure & faint stars"
            if _is_dso(t_type)
            else "Bright naked-eye landmark — no gear needed"
        )
        bare_eye.append({
            "id": t.get("id", t.get("name", "").lower().replace(" ", "_")),
            "name": t.get("name", "Target"),
            "constellation": t.get("constellation", ""),
            "type": t_type,
            "magnitude": round(mag, 1) if isinstance(mag, (int, float)) else None,
            "altitude_deg": alt,
            "direction": direction,
            "size_arcmin": t.get("size_arcmin"),
            "how_to_find": _how_to_find(alt, direction),
            "tip": tip,
            "reason": t.get("description", tip)[:140],
        })

    # ── 2. Telescope Picks ────────────────────────────────────────────────────
    scope_candidates = []
    for t in visible_targets:
        alt = t.get("altitude_deg") or -99
        if alt < 20:
            continue
        t_type = str(t.get("type", ""))
        tl = t_type.lower()
        is_visual_target = _is_dso(t_type) or any(k in tl for k in ("double", "triple", "multiple", "variable"))
        if not is_visual_target:
            continue
        mag = t.get("magnitude") if t.get("magnitude") is not None else 12.0
        bortle_ok = bool(t.get("bortle_ok", True))
        rank = 0.0
        if bortle_ok:
            rank += 25
        if any(k in tl for k in ("globular", "open cluster", "planetary", "nebula", "galaxy")):
            rank += 15
        rank += max(0, (11.0 - mag) * 4)
        rank += min(alt, 80) * 0.5
        scope_candidates.append((rank, t))

    scope_candidates.sort(key=lambda x: -x[0])
    telescope = []
    for _, t in scope_candidates[:6]:
        alt = round(t.get("altitude_deg") or 0)
        direction = t.get("direction") or "sky"
        size = t.get("size_arcmin") or 0
        t_type = str(t.get("type", "DSO"))
        mag = t.get("magnitude")
        if size >= 25:
            eyepiece = "Wide-field low power (30–50×)"
        elif size >= 5:
            eyepiece = "Medium power (80–120×)"
        else:
            eyepiece = "High power (150×+)"
        telescope.append({
            "id": t.get("id", t.get("name", "").lower().replace(" ", "_")),
            "name": t.get("name", "Target"),
            "constellation": t.get("constellation", ""),
            "type": t_type,
            "magnitude": round(mag, 1) if isinstance(mag, (int, float)) else None,
            "altitude_deg": alt,
            "direction": direction,
            "size_arcmin": size if size else None,
            "how_to_find": _how_to_find(alt, direction),
            "tip": eyepiece,
            "bortle_ok": bool(t.get("bortle_ok", True)),
            "reason": t.get("description", eyepiece)[:140],
        })

    # ── 3. Astrophotography / Dwarf 3 SkyFinder Picks ─────────────────────────
    # Dwarf 3 Telephoto FOV ≈ 2.1° × 1.2° (126' × 71'), Sony IMX678, VIS / Astro / Duo-Band
    astro_candidates = []
    for t in visible_targets:
        alt = t.get("altitude_deg") or -99
        if alt < 25:
            continue
        t_type = str(t.get("type", ""))
        if not _is_dso(t_type):
            continue
        size = float(t.get("size_arcmin") or 0)
        if size < 1.5:
            continue
        mag = float(t.get("magnitude") if t.get("magnitude") is not None else 11.0)
        is_em = _is_emission(t_type, t.get("name", ""))
        tl = t_type.lower()
        # Exclude star-centric entries like "Open Cluster / Star" from top astrophotography spots
        if "/ star" in tl:
            continue

        # Framing fit for Dwarf 3 126' x 71' sensor
        if 12.0 <= size <= 105.0:
            framing = "Ideal Fit"
            fit_pts = 35
        elif size > 105.0:
            framing = "Mosaic"
            fit_pts = 26
        elif 4.5 <= size < 12.0:
            framing = "Compact"
            fit_pts = 22
        else:
            framing = "Small (Crop)"
            fit_pts = 10

        # Filter recommendation
        d3_filter = "Duo-Band" if is_em else "Astro"

        # Exposure & Gain suggestion tuned to wind & filter
        if wind_s > 25:
            d3_settings = "15s · Gain 60 (short subs for wind)"
        elif is_em:
            d3_settings = "30s EQ / 15s Alt-Az · Gain 60"
        else:
            d3_settings = "15s–30s EQ · Gain 60"

        # Capture score (0–100)
        alt_pts = 30 if 35 <= alt <= 80 else (24 if alt > 80 else 18)
        bright_pts = max(4, min(22, round((12.5 - mag) * 2.5)))
        showpiece_pts = 8 if any(k in tl for k in ("nebula", "galaxy", "remnant")) else 2
        filter_pts = 10 if (is_em or not moon_up) else 4
        bortle_pts = 5 if (t.get("bortle_ok", True) or is_em) else 0
        weather_penalty = 0
        if wind_s > 30:
            weather_penalty += 12
        elif wind_s > 20:
            weather_penalty += 5
        if cloud > 40:
            weather_penalty += 15

        capture_score = max(15, min(99, fit_pts + alt_pts + bright_pts + showpiece_pts + filter_pts + bortle_pts - weather_penalty))
        astro_candidates.append((capture_score, t, framing, d3_filter, d3_settings))

    astro_candidates.sort(key=lambda x: -x[0])
    astrophotography = []
    for cap_score, t, framing, d3_filter, d3_settings in astro_candidates[:6]:
        alt = round(t.get("altitude_deg") or 0)
        direction = t.get("direction") or "sky"
        size = t.get("size_arcmin")
        mag = t.get("magnitude")
        t_type = str(t.get("type", "DSO"))
        astrophotography.append({
            "id": t.get("id", t.get("name", "").lower().replace(" ", "_")),
            "name": t.get("name", "Target"),
            "constellation": t.get("constellation", ""),
            "type": t_type,
            "magnitude": round(mag, 1) if isinstance(mag, (int, float)) else None,
            "altitude_deg": alt,
            "direction": direction,
            "size_arcmin": round(size, 1) if isinstance(size, (int, float)) else None,
            "how_to_find": _how_to_find(alt, direction),
            "dwarf3_framing": framing,
            "dwarf3_filter": d3_filter,
            "dwarf3_settings": d3_settings,
            "capture_score": cap_score,
            "reason": t.get("description", "")[:140],
        })

    return {
        "bare_eye": bare_eye,
        "telescope": telescope,
        "astrophotography": astrophotography,
    }


def _rule_based_seeing_score(weather: dict, moon_illum: float, moon_alt: float, moon_distance_km: int = 384400, visible_targets: list = None, lang: str = "en", hourly_breakdown: list = None) -> dict:
    """
    Weighted sub-score deterministic scorer on 1–10 scale.
    Used both as the baseline anchor for AI and as the fallback when AI is unavailable.
    """
    cloud  = weather.get("cloud_total") if weather.get("cloud_total") is not None else 50
    wind_s = weather.get("wind_surface") or 0
    wind_u = weather.get("wind_upper") or 0
    precip = weather.get("precip") or 0
    humid  = weather.get("humidity") or 50
    spread = weather.get("dew_spread")   # may be None
    cirrus = weather.get("cloud_high") or 0

    score, breakdown = _compute_score_breakdown(weather, moon_illum, moon_alt)

    labels = {
        10: "Perfect — rare, exceptional night",
        9:  "Excellent transparency & stability",
        8:  "Very good conditions",
        7:  "Good — solid observing night",
        6:  "Decent — minor atmospheric limits",
        5:  "Marginal — clear sky, rough atmosphere" if cloud < 25 else "Average — bright objects only",
        4:  "Marginal — limiting conditions",
        3:  "Poor — consider waiting",
        2:  "Very poor conditions",
        1:  "Bad — stay in",
    }

    warnings = []
    if wind_s > 25:
        warnings.append(f"Strong surface wind ({wind_s:.1f} km/h) — causes telescope vibration & seeing blur")
    if spread is not None and spread < 4:
        warnings.append(f"Dew risk — spread only {spread:.1f}°C ({humid:.0f}% humidity), bring a dew heater")
    if wind_u > 55:
        warnings.append(f"Jet stream turbulence likely ({wind_u:.0f} km/h at altitude)")
    if cirrus > 30:
        warnings.append(f"High cirrus clouds ({cirrus:.0f}%) — reduces deep-sky transparency")
    if moon_illum > 60 and moon_alt > 10:
        warnings.append(f"Moon {moon_illum:.0f}% lit at {moon_alt:.0f}° altitude — DSO contrast reduced")
    if precip > 30:
        warnings.append(f"Rain chance {precip:.0f}% — keep optics covered")

    best_window = _derive_best_window(hourly_breakdown, cloud, precip, wind_s, spread)

    # Get phase name from illumination for fact lookup
    if moon_illum < 3:
        phase_name = "🌑 New Moon"
    elif moon_illum < 45:
        phase_name = "🌒 Waxing Crescent"
    elif moon_illum < 55:
        phase_name = "🌓 First Quarter"
    elif moon_illum < 95:
        phase_name = "🌔 Waxing Gibbous"
    elif moon_illum > 97:
        phase_name = "🌕 Full Moon"
    elif moon_illum > 55:
        phase_name = "🌖 Waning Gibbous"
    elif moon_illum > 45:
        phase_name = "🌗 Last Quarter"
    else:
        phase_name = "🌘 Waning Crescent"

    moon_fact = get_moon_fact(phase_name, moon_illum, moon_distance_km, today=date.today())

    explanation_parts = []
    # Explicitly separate sky clarity from atmospheric/ground limits
    if cloud < 20:
        if wind_s > 25 or (spread is not None and spread < 2.5) or wind_u > 80:
            explanation_parts.append(f"The sky is clear of clouds ({cloud:.0f}%), so stars are visible to the naked eye and binoculars.")
        else:
            explanation_parts.append(f"Tonight's skies are clear of clouds ({cloud:.0f}%), offering strong transparency.")
    elif cloud < 50:
        explanation_parts.append(f"Expect partly cloudy skies ({cloud:.0f}% clouds) with breaks between clouds.")
    else:
        explanation_parts.append(f"Heavy cloud cover ({cloud:.0f}%) will block most astronomical targets tonight.")

    atmo_issues = []
    if wind_s > 25:
        atmo_issues.append(f"strong surface winds ({wind_s:.1f} km/h) can shake telescopes and blur fine detail")
    if wind_u > 80:
        atmo_issues.append(f"fast upper-air jet stream ({wind_u:.0f} km/h) adds atmospheric turbulence")
    if spread is not None and spread < 2.5:
        atmo_issues.append(f"a narrow {spread:.1f}°C dew spread ({humid:.0f}% humidity) creates high lens-fogging risk")
    elif spread is not None and spread < 4.0:
        atmo_issues.append(f"a {spread:.1f}°C dew spread means optics may fog up later without a dew shield")

    if atmo_issues:
        explanation_parts.append("However, " + " and ".join(atmo_issues) + ".")

    if precip > 30:
        explanation_parts.append("High risk of precipitation — keep equipment protected.")

    if moon_illum > 60 and moon_alt > 15:
        explanation_parts.append(f"The bright {moon_illum:.0f}% moon above the horizon will wash out faint deep-sky targets.")

    if score >= 7:
        explanation_parts.append("Great conditions for both visual observing and astrophotography.")
    elif score >= 5:
        if cloud < 25 and (wind_s > 25 or (spread is not None and spread < 2.5)):
            explanation_parts.append("Best suited for naked-eye stargazing, binoculars, or a sheltered setup with a dew heater.")
        else:
            explanation_parts.append("Decent night for bright stars, clusters, the Moon, and planets.")
    elif score == 4:
        explanation_parts.append("Marginal conditions — stick to quick wide-field or bright-target sessions.")
    else:
        explanation_parts.append("Poor conditions tonight. Great opportunity to plan future targets or review your gear.")

    explanation = " ".join(explanation_parts)

    fallback_message = ""
    if score < 4:
        fallback_message = "Alternative Idea: Grab a warm drink, watch a space documentary, or catch up on astronomy news!"

    # Dynamic location-based target recommendations
    recommended_targets = []
    if visible_targets and score >= 4:
        good_targets = [t for t in visible_targets if (t.get("altitude_deg") or 0) > 15 and t.get("visible", True)]
        good_targets.sort(key=lambda x: (-(x.get("altitude_deg") or 0), x.get("magnitude") or 99))
        for t_item in good_targets[:3]:
            alt = round(t_item.get("altitude_deg") or 0)
            direction = t_item.get("direction") or "sky"
            if lang == "pt":
                how = f"Olhe para o {direction} a {alt}° de altitude."
                reason = f"Excelente visibilidade no seu céu local esta noite ({alt}° de altitude)."
            elif lang == "es":
                how = f"Mire hacia el {direction} a {alt}° de altitud."
                reason = f"Excelente visibilidad en su cielo local esta noche ({alt}° de altitud)."
            else:
                how = f"Look towards {direction} at {alt}° altitude."
                reason = f"Prime viewing location in your local sky tonight ({alt}° altitude)."

            recommended_targets.append({
                "name": t_item.get("name", "Target"),
                "constellation": t_item.get("constellation", ""),
                "magnitude": f"mag {t_item.get('magnitude', '?')}" if t_item.get("magnitude") is not None else "N/A",
                "equipment": t_item.get("equipment", "Telescope"),
                "how_to_find": how,
                "reason": reason,
            })

    # Fun rule-based astronomical event of the night / week based on current month
    event_of_the_night = None
    import datetime
    today = datetime.date.today()
    month = today.month

    events_by_month = {
        1: {
            "name": "Quadrantids Meteor Shower & Winter Hexagon",
            "description": "Peak season for the bright Winter Hexagon stars (Sirius, Betelgeuse, Rigel, Capella, Aldebaran, Procyon) and early January Quadrantids."
        },
        2: {
            "name": "Orion Nebula Zenith & Sirius Peak",
            "description": "Orion (M42) and Sirius reach their highest culmination in the southern evening sky — optimal for nebulae astrophotography."
        },
        3: {
            "name": "Spring Equinox & Messier Marathon Season",
            "description": "Zodiacal light visible after dusk in dark skies. Peak window to observe dozens of Virgo Galaxy Cluster Messier targets in one night."
        },
        4: {
            "name": "Lyrids Meteor Shower & Galaxy Season",
            "description": "The Lyrids peak in late April. Leo and Virgo galaxies (M87, M104 Sombrero) are in prime zenith viewing position."
        },
        5: {
            "name": "Eta Aquariids & Spring Deep Sky",
            "description": "Eta Aquariid meteors (debris from Comet Halley) stream across pre-dawn skies. Hercules Cluster M13 in prime position."
        },
        6: {
            "name": "June Solstice & Noctilucent Clouds",
            "description": "High-latitude night sky displays rare electric-blue Noctilucent clouds. Scorpius and Antares dominate southern evening sky."
        },
        7: {
            "name": "Summer Milky Way Core & Delta Aquariids",
            "description": "Peak season to observe the rich galactic core stretching through Sagittarius and Scorpius. Best visible around midnight away from city lights."
        },
        8: {
            "name": "Perseids Meteor Shower Peak",
            "description": "The famous Perseid meteor shower peaks with up to 100 meteors/hour! Scan the northeastern sky after midnight for bright fireballs."
        },
        9: {
            "name": "Autumnal Equinox & Andromeda Galaxy Zenith",
            "description": "M31 Andromeda Galaxy and M33 Triangulum reach ideal zenith elevation early in the evening."
        },
        10: {
            "name": "Orionids Meteor Shower & Pleiades Rising",
            "description": "Orionids peak in mid-October. M45 Pleiades star cluster rises early in the evening, heralding the autumn stargazing season."
        },
        11: {
            "name": "Leonids Meteor Shower & Taurus Double Cluster",
            "description": "Leonid meteors produce fast green-trailing fireballs in mid-November. Double Cluster in Perseus is at supreme clarity."
        },
        12: {
            "name": "Geminids Meteor Shower Peak",
            "description": "The king of meteor showers! Over 120 multi-colored meteors per hour peak mid-December, visible all night long."
        }
    }
    event_of_the_night = events_by_month.get(month, events_by_month[8])

    return {
        "score": score,
        "score_breakdown": breakdown,
        "label": labels[score],
        "explanation": explanation,
        "moon_fact": moon_fact,
        "best_window": best_window,
        "warnings": warnings,
        "recommended_targets": recommended_targets,
        "fallback_message": fallback_message,
        "event_of_the_night": event_of_the_night,
        "ai_powered": False,
    }


def get_seeing_forecast(lat=None, lon=None, ai_enabled: bool = False, lang: str = "en") -> dict:
    """
    Fetch astronomical seeing forecast from Open-Meteo (expanded parameters)
    and conditionally analyse with Qwen3.5-9B AI.
    """
    import json as _json

    use_lat = lat if lat is not None else LATITUDE
    use_lon = lon if lon is not None else LONGITUDE

    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={use_lat}&longitude={use_lon}"
        f"&hourly=cloudcover,cloudcover_low,cloudcover_mid,cloudcover_high,"
        f"visibility,windspeed_10m,winddirection_10m,"
        f"precipitation_probability,temperature_2m,dewpoint_2m,"
        f"relativehumidity_2m,surface_pressure,windspeed_500hPa"
        f"&daily=sunrise,sunset,precipitation_sum"
        f"&timezone=auto&forecast_days=7"
    )

    cache_key_om = f"openmeteo_{use_lat}_{use_lon}"
    data = get_cache(cache_key_om)
    weather_estimated = False
    if not data:
        for attempt in range(2):
            try:
                resp = requests.get(url, timeout=(4, 12))
                resp.raise_for_status()
                data = resp.json()
                set_cache(cache_key_om, data, ttl_seconds=3600)
                break
            except Exception as e:
                coord_source = "custom" if (lat is not None or lon is not None) else "default"
                logging.warning("Open-Meteo fetch attempt %d failed (coord_source=%s): %s", attempt + 1, coord_source, e)

        if not data:
            weather_estimated = True
            hours_count = 168
            data = {
                "hourly": {
                    "cloudcover": [30] * hours_count,
                    "cloudcover_low": [20] * hours_count,
                    "cloudcover_mid": [10] * hours_count,
                    "cloudcover_high": [10] * hours_count,
                    "visibility": [15000] * hours_count,
                    "windspeed_10m": [12.0] * hours_count,
                    "winddirection_10m": [180] * hours_count,
                    "precipitation_probability": [0] * hours_count,
                    "temperature_2m": [16.0] * hours_count,
                    "dewpoint_2m": [10.0] * hours_count,
                    "relativehumidity_2m": [65] * hours_count,
                    "surface_pressure": [1013.25] * hours_count,
                    "windspeed_500hPa": [40.0] * hours_count,
                },
                "daily": {
                    "sunrise": ["06:30"] * 7,
                    "sunset": ["19:30"] * 7,
                    "precipitation_sum": [0.0] * 7,
                },
            }
        
    # ── Fetch 7Timer! Seeing Data ──
    seeing_arcsec = "N/A"
    try:
        url_7t = f"http://www.7timer.info/bin/astro.php?lon={use_lon}&lat={use_lat}&ac=0&unit=metric&output=json"
        cache_key_7t = f"7timer_{use_lat}_{use_lon}"
        data_7t = get_cache(cache_key_7t)
        if not data_7t:
            resp_7t = requests.get(url_7t, timeout=5)
            resp_7t.raise_for_status()
            data_7t = resp_7t.json()
            set_cache(cache_key_7t, data_7t, ttl_seconds=3600)
        s_val = data_7t["dataseries"][0]["seeing"]
        seeing_map = {1: "<0.5\"", 2: "0.5\"-0.75\"", 3: "0.75\"-1\"", 4: "1\"-1.5\"", 5: "1.5\"-2\"", 6: "2\"-2.5\"", 7: "2.5\"-3\"", 8: ">3\""}
        seeing_arcsec = seeing_map.get(s_val, "N/A")
    except Exception:
        pass

    hourly = data.get("hourly", {})
    daily  = data.get("daily",  {})

    # ── Average the overnight observing window (dynamic 8-hour block) ──
    current_hour = now_local(lat=lat, lon=lon).hour
    if current_hour < 12:
        # After midnight: observing right now
        tonight_start = current_hour
    elif current_hour < 20:
        # Daytime/afternoon: planning for tonight
        tonight_start = 20
    else:
        # Evening: observing right now
        tonight_start = current_hour
        
    tonight_end = tonight_start + 8
    
    start_h = tonight_start % 24
    end_h = tonight_end % 24
    start_str = f"{start_h % 12 or 12} {'AM' if start_h < 12 else 'PM'}"
    end_str = f"{end_h % 12 or 12} {'AM' if end_h < 12 else 'PM'}"
    window_label = f"averaged {start_str} – {end_str} local time"

    def avg(field, start=tonight_start, end=tonight_end):
        vals = [v for v in (hourly.get(field, []) or [])[start:end] if v is not None]
        return round(sum(vals) / len(vals), 1) if vals else None

    cloud_total = avg("cloudcover")
    cloud_low   = avg("cloudcover_low")
    cloud_mid   = avg("cloudcover_mid")
    cloud_high  = avg("cloudcover_high")
    wind_s      = avg("windspeed_10m")
    wind_u      = avg("windspeed_500hPa")
    precip      = avg("precipitation_probability")
    temp        = avg("temperature_2m")
    dewpoint    = avg("dewpoint_2m")
    humidity    = avg("relativehumidity_2m")
    pressure    = avg("surface_pressure")
    visibility  = avg("visibility")

    dew_spread = round(temp - dewpoint, 1) if (temp is not None and dewpoint is not None) else None
    visibility_km = round(visibility / 1000, 1) if visibility is not None else None

    weather_snapshot = {
        "cloud_total": cloud_total,
        "cloud_low":   cloud_low,
        "cloud_mid":   cloud_mid,
        "cloud_high":  cloud_high,
        "wind_surface": wind_s,
        "wind_upper":  wind_u,
        "precip":      precip,
        "humidity":    humidity,
        "dew_spread":  dew_spread,
        "pressure":    pressure,
        "visibility_km": visibility_km,
        "tonight_temp_c": temp,
    }

    # Moon context for AI/fallback scoring
    try:
        moon_now = get_moon_info(lat=lat, lon=lon)
        moon_illum = moon_now.get("illumination_pct", 50)
        moon_alt   = moon_now.get("altitude_deg", 0)
        moon_dist  = moon_now.get("distance_km", 384400)
    except Exception:
        moon_illum, moon_alt, moon_dist = 50, 0, 384400
        
    try:
        targets = get_visible_targets(constellation="All", lat=lat, lon=lon)
    except Exception:
        targets = []

    hourly_breakdown = _compute_hourly_breakdown(hourly, current_hour, count=8)

    # ── AI analysis (Qwen3.5-9B) → fallback to rule-based ────────────────────
    if ai_enabled:
        try:
            analysis = _ai_seeing_analysis(weather_snapshot, moon_illum, moon_alt, targets, window_label, lat=use_lat, lon=use_lon, lang=lang, moon_dist=moon_dist, hourly_breakdown=hourly_breakdown)
            if analysis and analysis.get("status") == "processing":
                return {"status": "processing"}
        except Exception:
            analysis = None
    else:
        analysis = None

    if analysis is None:
        analysis = _rule_based_seeing_score(weather_snapshot, moon_illum, moon_alt, moon_dist, visible_targets=targets, lang=lang, hourly_breakdown=hourly_breakdown)

    score = analysis["score"]
    score_breakdown = analysis.get("score_breakdown") or _compute_score_breakdown(weather_snapshot, moon_illum, moon_alt)[1]

    # Map 1-10 AI score → 1-5 stars (half-up rounding so 5/10 → 3/5 Average instead of 2/5 Poor)
    stars = max(1, min(5, (score + 1) // 2))

    seeing_labels_5 = {
        5: "⭐⭐⭐⭐⭐ Exceptional",
        4: "⭐⭐⭐⭐ Good",
        3: "⭐⭐⭐ Average",
        2: "⭐⭐ Poor",
        1: "⭐ Bad — stay in",
    }

    go_nogo = "✅ GO" if score >= 6 else ("⚠️ MARGINAL" if score >= 4 else "❌ NO GO")

    # ── 7-day summary (unchanged logic, extended field) ───────────────────────
    week_summary = []
    for i in range(7):
        idx_s = i * 24 + tonight_start
        idx_e = idx_s + 8
        day_cloud  = avg("cloudcover", idx_s, idx_e)
        day_precip = avg("precipitation_probability", idx_s, idx_e)
        day_temp = avg("temperature_2m", idx_s, idx_e)
        _c = day_cloud if day_cloud is not None else 100
        label = "🟢 Clear" if _c < 30 else ("🟡 Partly Cloudy" if _c < 70 else "🔴 Cloudy")
        from datetime import date as _date
        day_date = (_date.today() + timedelta(days=i)).strftime("%a %b %d")
        week_summary.append({
            "date":        day_date,
            "cloud_pct":   day_cloud,
            "precip_prob": day_precip,
            "temp":        day_temp,
            "status":      label,
        })

    viewing_picks = _build_viewing_picks(targets, weather_snapshot, moon_illum, moon_alt, lang=lang)

    res = {
        # Core score (1-10) and 5-star display
        "seeing_score":       stars,          # 1-5 for badge/stars UI
        "seeing_score_raw":   score,          # 1-10 for display/tooltip
        "score_breakdown":    score_breakdown,
        "seeing_label":       seeing_labels_5[stars],
        "seeing_label_ai":    analysis["label"],       # AI's own short label
        "seeing_explanation": analysis["explanation"], # prose for beginners
        "moon_fact":          analysis.get("moon_fact", ""), # fun fact
        "best_window":        analysis["best_window"],
        "warnings":           analysis["warnings"],
        "recommended_targets": analysis.get("recommended_targets", []),
        "viewing_picks":      viewing_picks,
        "fallback_message":   analysis.get("fallback_message", ""),
        "event_of_the_night": analysis.get("event_of_the_night", None),
        "ai_powered":         analysis["ai_powered"],
        # Weather snapshot (kept for frontend metrics)
        "tonight_cloud_pct":     cloud_total,
        "tonight_cloud_low_pct": cloud_low,
        "tonight_wind_kmh":      wind_s,
        "tonight_precip_prob":   precip,
        "tonight_humidity":      humidity,
        "tonight_dew_spread":    dew_spread,
        "tonight_visibility_km": visibility_km,
        "tonight_temp_c":        temp,
        # Go/No-Go
        "go_nogo":  go_nogo,
        "source":   "Blended (7Timer! + Open-Meteo)" if not weather_estimated else "Estimated (Weather service offline)",
        "clearoutside_embed": f"https://clearoutside.com/forecast_embed/{use_lat}/{use_lon}",
        "week_forecast": week_summary,
        "seeing_arcsec": seeing_arcsec,
        "hourly_clouds": (hourly.get("cloudcover", []) or [])[current_hour:current_hour+24],
        "hourly_breakdown": hourly_breakdown,
    }

    if lang and lang.lower() != "en":
        res = translate_seeing(res, lang)

    return res
