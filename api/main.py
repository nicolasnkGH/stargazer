"""
StarGazer FastAPI — REST API for astronomy data
Serves tonight, weekly, monthly, and event reports.
"""

import os
from dotenv import load_dotenv

# Load .env file automatically — works for bare Python AND Docker
# (Docker's env_file: takes precedence, so this is safe in both cases)
env_path = os.path.join(os.path.dirname(__file__), "..", ".env")
if os.path.exists(env_path):
    load_dotenv(env_path)
else:
    load_dotenv()

from fastapi import FastAPI, Query, Depends, HTTPException, Header, Request
from typing import Optional, Annotated, List, Union
from pydantic import AfterValidator, BaseModel
from fastapi.responses import JSONResponse, PlainTextResponse
from contextlib import asynccontextmanager
import uvicorn
import os
from datetime import datetime
from zoneinfo import ZoneInfo
from urllib.parse import urlparse

from engine import (
    get_tonight_report,
    get_weekly_report,
    get_monthly_report,
    get_moon_info,
    get_planet_positions,
    get_visible_targets,
    get_iss_passes,
    get_meteor_showers,
    get_seeing_forecast,
    get_aurora_forecast,
    get_bortle_info,

    get_constellations,
    get_constellation_window,
    now_local,
    SCORPIUS_TARGETS,
    NEARBY_TARGETS,
)
from engine.cache import get_cache, set_cache
from engine.ai_translate import (
    translate_seeing, translate_moon, translate_planets,
    translate_targets, translate_apod, translate_bortle
)
from engine.push import save_subscription, broadcast_notification, PUSH_AVAILABLE, VAPID_PUBLIC_KEY
from engine.scheduler import start_scheduler, stop_scheduler
import secrets
from config import LATITUDE, LONGITUDE, BORTLE_CLASS, TELESCOPE_APERTURE_MM, ELEVATION_M, NASA_APOD_KEY, STARGAZER_ADMIN_KEY
from fastapi import Request

def _is_allowed_origin(origin: str) -> bool:
    """Check if an origin is allowed to access the API."""
    if not origin or origin == "null":
        return True
    try:
        parsed = urlparse(origin)
        host = parsed.hostname or ""
    except Exception:
        return False

    # Production domain and subdomains
    if host == "stargazer.nick-t.net":
        return True
    if host.endswith(".nick-t.net"):
        return True

    # Localhost variants
    if host in ("localhost", "127.0.0.1"):
        return True
    if host.endswith(".local"):
        return True

    # Private IP ranges
    if host.startswith("10."):
        return True
    if host.startswith("192.168."):
        return True
    if host.startswith("172."):
        parts = host.split(".")
        if len(parts) >= 2:
            try:
                second_octet = int(parts[1])
                if 16 <= second_octet <= 31:
                    return True
            except ValueError:
                pass

    return False


def validate_latitude(value: Optional[float]) -> Optional[float]:
    if value is None:
        return None
    if not (-90 <= value <= 90):
        raise HTTPException(status_code=400, detail="Latitude must be between -90 and 90")
    return value


def validate_longitude(value: Optional[float]) -> Optional[float]:
    if value is None:
        return None
    if not (-180 <= value <= 180):
        raise HTTPException(status_code=400, detail="Longitude must be between -180 and 180")
    return value


async def verify_origin(request: Request):
    if request.url.path in ["/", "/health"]:
        return

    origin = request.headers.get("origin") or request.headers.get("referer", "")
    if origin and not _is_allowed_origin(origin):
        raise HTTPException(status_code=403, detail="Unauthorized Origin.")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Start and stop the push notification scheduler."""
    start_scheduler(lat=float(LATITUDE), lon=float(LONGITUDE))
    yield
    stop_scheduler()


app = FastAPI(
    title="StarGazer API",
    description="Personal astronomy assistant and dashboard API",
    version="2.0.0",
    dependencies=[Depends(verify_origin)],
    lifespan=lifespan,
)


@app.middleware("http")
async def cors_middleware(request: Request, call_next):
    """Add CORS headers for allowed origins."""
    response = await call_next(request)

    origin = request.headers.get("origin", "")
    # Only emit CORS headers when an Origin header exists and is allowed.
    if origin == "null":
        response.headers["Access-Control-Allow-Origin"] = "null"
    elif origin and _is_allowed_origin(origin):
        response.headers["Access-Control-Allow-Origin"] = origin

    if "Access-Control-Allow-Origin" in response.headers:
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        response.headers["Access-Control-Allow-Headers"] = (
            "Content-Type, Authorization, X-Requested-With, "
            "CF-Access-Client-Id, CF-Access-Client-Secret, X-API-KEY"
        )

    # Cache-Control for API responses (5 min, matches server-side TTLs)
    if not request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "public, max-age=300"

    return response


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    import traceback
    print(f"Unhandled Exception: {exc}")
    traceback.print_exc()
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal Server Error"},
    )


# ── Health ────────────────────────────────────────────────────────────────────

@app.get("/")
def root():
    return {
        "service": "StarGazer API",
        "status": "online",
        "location": f"{LATITUDE}°N, {abs(LONGITUDE)}°W",
        "telescope": f"Telescope ({TELESCOPE_APERTURE_MM}mm)",
        "bortle": BORTLE_CLASS,
        "time": now_local().isoformat(),
        "endpoints": ["/tonight", "/weekly", "/monthly", "/scorpius",
                      "/moon", "/planets", "/iss", "/seeing",
                      "/targets", "/api/meteors"],
    }

@app.options("/{full_path:path}")
async def options_handler(full_path: str):
    """Handle CORS preflight requests."""
    return JSONResponse(content={})


@app.get("/health")
def health():
    version = "v?.?.?"
    try:
        # First check parent dir (local dev), then same dir (Docker volume mount)
        pkg_path = os.path.join(os.path.dirname(__file__), "..", "package.json")
        if not os.path.exists(pkg_path):
            pkg_path = os.path.join(os.path.dirname(__file__), "package.json")
            
        with open(pkg_path, "r", encoding="utf-8") as f:
            pkg_data = json.load(f)
            if "version" in pkg_data:
                version = f"v{pkg_data['version']}"
    except Exception:
        pass
    return {"status": "ok", "version": version}

# ── Dynamic API Proxies (NASA & SIMBAD) ──────────────────────────────────────

import urllib.request
import urllib.parse
import json

@app.get("/api/moon")
def get_moon():
    moon = get_moon_info()
    response = {
        "illumination_pct" : moon["illumination_pct"],
        "phase_name" : moon["phase_name"],
        "distance_km" : moon["distance_km"]
    }
    return response


@app.get("/nasa/apod")
def get_apod(lang: str = Query("en")):
    cache_key = f"nasa_apod_{lang}"
    cached = get_cache(cache_key)
    if cached and isinstance(cached, dict) and cached.get("url"):
        return JSONResponse(content=cached)
    
    fallback = {
        "title": "Eclipse Pair",
        "date": datetime.now().strftime("%Y-%m-%d"),
        "explanation": "Eclipses tend to come in pairs. Twice a year, during an eclipse season that lasts about 34 days, Sun, Moon, and Earth can nearly align. Then the new and full phases of the Moon, separated by just over 14 days, create a solar and a lunar eclipse.",
        "url": "https://apod.nasa.gov/apod/image/2404/EclipsePair_Blanck_1080.jpg",
        "hdurl": "https://apod.nasa.gov/apod/image/2404/EclipsePair_Blanck_1080.jpg",
        "media_type": "image",
        "copyright": "© Gwenaël Blanck",
    }

    result = fallback
    api_key = NASA_APOD_KEY or os.getenv("NASA_APOD_KEY", "DEMO_KEY")
    url = f"https://api.nasa.gov/planetary/apod?api_key={api_key}"
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=10) as response:  # nosec B310
            data = json.loads(response.read().decode())
            if data.get("url"):
                result = {
                    "title": data.get("title", fallback["title"]),
                    "date": data.get("date", fallback["date"]),
                    "explanation": data.get("explanation", fallback["explanation"]),
                    "url": data.get("url", fallback["url"]),
                    "hdurl": data.get("hdurl", data.get("url", fallback["url"])),
                    "media_type": data.get("media_type", "image"),
                    "copyright": data.get("copyright", fallback["copyright"]),
                }
    except Exception as e:
        print(f"APOD fetch error: {e}")
    
    if lang and lang.lower() != "en":
        result = translate_apod(result, lang)

    set_cache(cache_key, result, ttl_seconds=86400)
    return JSONResponse(content=result)
@app.get("/nasa/space-weather")
def get_space_weather():
    """NASA DONKI space weather events (CME + geomagnetic storms) — last 3 days, cached 3h."""
    cache_key = "nasa_space_weather"
    cached = get_cache(cache_key)
    if cached:
        return JSONResponse(content=cached)
    api_key = os.getenv("NASA_API_KEY", "DEMO_KEY")
    from datetime import timedelta
    end_dt = datetime.now(ZoneInfo("UTC"))
    start_dt = end_dt - timedelta(days=3)
    start = start_dt.strftime("%Y-%m-%d")
    end = end_dt.strftime("%Y-%m-%d")

    events = []
    for donki_type, url_path, label in [
        ("CME", "CME", "CME"),
        ("GST", "GST", "Geomagnetic Storm"),
        ("FLR", "FLR", "Solar Flare"),
    ]:
        try:
            url = f"https://api.nasa.gov/DONKI/{donki_type}?startDate={start}&endDate={end}&api_key={api_key}"
            req = urllib.request.Request(url)
            with urllib.request.urlopen(req, timeout=10) as r:  # nosec B310
                items = json.loads(r.read().decode())
                for item in items[-5:]:
                    if donki_type == "CME":
                        note = item.get("note", "Coronal Mass Ejection detected")
                        t = item.get("startTime", "")
                    elif donki_type == "GST":
                        all_obs = item.get("allKpIndex", [])
                        kp = f" (Kp {all_obs[-1].get('kpIndex', '')})" if all_obs else ""
                        note = f"Geomagnetic storm{kp}"
                        t = item.get("startTime", "")
                    else:
                        note = f"Solar flare class {item.get('classType', '?')}"
                        t = item.get("beginTime", "")
                    events.append({"type": label, "time": t, "note": note})
        except Exception as e:
            print(f"DONKI {donki_type} error: {e}")

    result = {"events": sorted(events, key=lambda x: x["time"], reverse=True), "period_days": 3}
    set_cache(cache_key, result, ttl_seconds=10800)  # 3h
    return JSONResponse(content=result)


@app.get("/api/asteroids")
def get_asteroids():
    cache_key = "nasa_asteroids"
    cached = get_cache(cache_key)
    if cached:
        return JSONResponse(content=cached)
    today = datetime.now(ZoneInfo("UTC")).strftime("%Y-%m-%d")
    api_key = os.getenv("NASA_APOD_KEY", os.getenv("NASA_API_KEY", "DEMO_KEY"))
    url = f"https://api.nasa.gov/neo/rest/v1/feed?start_date={today}&end_date={today}&api_key={api_key}"
    
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req) as response:  # nosec B310
            data = json.loads(response.read().decode())
            
            neos = data.get("near_earth_objects", {}).get(today, [])
            
            # Sort by miss_distance ascending
            neos.sort(key=lambda x: float(x["close_approach_data"][0]["miss_distance"]["kilometers"]))
            
            results = []
            for neo in neos[:4]:
                results.append({
                    "name": neo["name"],
                    "diameter_m": round(neo["estimated_diameter"]["meters"]["estimated_diameter_max"], 1),
                    "miss_distance_km": round(float(neo["close_approach_data"][0]["miss_distance"]["kilometers"])),
                    "velocity_kmh": round(float(neo["close_approach_data"][0]["relative_velocity"]["kilometers_per_hour"])),
                    "is_hazardous": neo["is_potentially_hazardous_asteroid"]
                })
                
            set_cache(cache_key, results, ttl_seconds=43200) # 12 hours
            return JSONResponse(content=results)
    except Exception as e:
        print(f"Error fetching asteroids: {e}")
        return JSONResponse(content=[])

@app.get("/api/meteors")
def get_meteors(count: int = Query(5, ge=1, le=10)):
    """Upcoming major meteor showers with peak dates and Zenithal Hourly Rate."""
    try:
        return {"showers": get_meteor_showers(count=count)}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@app.get("/api/aurora")
def get_aurora(lat: Optional[float] = None):
    """Live aurora forecast based on NOAA Kp index."""
    try:
        use_lat = lat if lat is not None else float(LATITUDE)
        return get_aurora_forecast(lat=use_lat)
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


@app.get("/api/bortle")
def get_bortle(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
    lang: str = Query("en"),
):
    """Estimate Bortle light pollution class from coordinates."""
    try:
        use_lat = lat if lat is not None else float(LATITUDE)
        use_lon = lon if lon is not None else float(LONGITUDE)
        info = get_bortle_info(lat=use_lat, lon=use_lon)
        if lang and lang.lower() != "en":
            info = translate_bortle(info, lang)
        return info
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


# ── Web Push Notifications ────────────────────────────────────────────────────

class PushSubscriptionRequest(BaseModel):
    endpoint: str
    expirationTime: Optional[float] = None
    keys: dict  # {"p256dh": "...", "auth": "..."}


@app.get("/api/push/vapid-key")
def get_vapid_key():
    """Return the VAPID public key for the frontend to use with pushManager.subscribe()."""
    if not VAPID_PUBLIC_KEY:
        return JSONResponse(status_code=503, content={"error": "VAPID not configured"})
    return {"publicKey": VAPID_PUBLIC_KEY}


@app.post("/api/push/subscribe")
async def push_subscribe(sub: PushSubscriptionRequest):
    """Store a browser PushSubscription for future notifications."""
    ok = save_subscription(sub.model_dump())
    if not ok:
        return JSONResponse(status_code=400, content={"error": "Invalid subscription"})
    return {"status": "subscribed"}


@app.post("/api/push/test")
async def push_test():
    """Send a test push to all subscriptions (useful for local verification)."""
    if not PUSH_AVAILABLE:
        return JSONResponse(status_code=503, content={"error": "VAPID not configured on server"})
    result = broadcast_notification(
        title="🌌 StarGazer Test Alert",
        body="Push notifications are working! You'll be notified about ISS passes, auroras, and clear skies.",
        url="/"
    )
    return result


@app.get("/api/star")
def get_star(name: Optional[str] = None, ra: Optional[float] = None, dec: Optional[float] = None):
    cache_key = f"star_{name}" if name else f"star_{ra}_{dec}"
    cached = get_cache(cache_key)
    if cached:
        return JSONResponse(content=cached)
        
    # Use modern SIMBAD TAP API via ADQL
    if name:
        query = f"SELECT main_id, sp_type, plx_value FROM basic WHERE ident = '{name}'"  # nosec B608
    elif ra is not None and dec is not None:
        # Search within 2 arcmin (2/60 = 0.033 degrees)
        query = f"SELECT main_id, sp_type, plx_value FROM basic WHERE 1=CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', {ra}, {dec}, 0.033))"  # nosec B608
    else:
        return JSONResponse(content={"error": "Must provide name or ra/dec"}, status_code=400)
        
    url = f"http://simbad.u-strasbg.fr/simbad/sim-tap/sync?request=doQuery&lang=adql&query={urllib.parse.quote(query)}&format=json"
    
    try:
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req) as response:  # nosec B310
            data = json.loads(response.read().decode())
            
            if "data" in data and len(data["data"]) > 0:
                # Get the first closest match
                best_match = data["data"][0]
                main_id = best_match[0]
                sp_type = best_match[1] if best_match[1] else "Unknown"
                plx = best_match[2]
                
                # Calculate distance in lightyears from parallax (mas)
                distance_ly = "Unknown"
                if plx and float(plx) > 0:
                    try:
                        d_pc = 1000.0 / float(plx)
                        distance_ly = f"{round(d_pc * 3.262, 1)} ly"
                    except:
                        pass
                        
                result = {
                    "name": main_id,
                    "spectral_type": sp_type,
                    "distance_ly": distance_ly
                }
                set_cache(cache_key, result, ttl_seconds=604800) # 1 week
                return JSONResponse(content=result)
            else:
                return JSONResponse(content={"error": "Not found"}, status_code=404)
    except Exception as e:
        print(f"Simbad API error: {e}")
        return JSONResponse(content={"error": "API error"}, status_code=500)

# ── Tonight ───────────────────────────────────────────────────────────────────

@app.get("/constellations")
def get_constellations_endpoint(
    filter_famous: bool = Query(False),
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
):
    try:
        data = get_constellations(filter_famous=filter_famous, lat=lat, lon=lon)
        return {"constellations": data}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

@app.get("/tonight")
def tonight(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
    lang: str = Query("en"),
    bortle: Optional[int] = Query(None, ge=1, le=9),
):
    """Full tonight's observing report."""
    try:
        use_lat = lat if lat is not None else float(LATITUDE)
        use_lon = lon if lon is not None else float(LONGITUDE)
        return get_tonight_report(lat=use_lat, lon=use_lon, lang=lang, bortle=bortle)
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


# ── Weekly ────────────────────────────────────────────────────────────────────

@app.get("/weekly")
def weekly(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
):
    """7-day celestial event calendar."""
    try:
        return get_weekly_report(lat=lat, lon=lon)
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


# ── Monthly ───────────────────────────────────────────────────────────────────

@app.get("/monthly")
def monthly(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
):
    """Monthly preview of celestial events."""
    try:
        return get_monthly_report(lat=lat, lon=lon)
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})


# ── Individual Endpoints ──────────────────────────────────────────────────────



@app.get("/moon")
def moon(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
    lang: str = Query("en"),
):
    """Current moon phase and rise/set times."""
    try:
        info = get_moon_info(lat=lat, lon=lon)
        if lang and lang.lower() != "en":
            info = translate_moon(info, lang)
        return info
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

@app.get("/planets")
def planets(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
    lang: str = Query("en"),
):
    """All planets with current altitude/azimuth."""
    try:
        p_list = get_planet_positions(lat=lat, lon=lon)
        if lang and lang.lower() != "en":
            p_list = translate_planets(p_list, lang)
        return {"planets": p_list}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

@app.get("/iss")
def iss(
    count: int = Query(3),
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
):
    """Next ISS passes."""
    try:
        passes = get_iss_passes(count, lat=lat, lon=lon)
        loc_str = f"{lat}°N, {abs(lon)}°W" if lat and lon else f"{LATITUDE}°N, {abs(LONGITUDE)}°W"
        return {
            "location": loc_str,
            "passes": passes,
            "heavens_above": f"https://heavens-above.com/PassSummary.aspx?satid=25544&lat={lat or LATITUDE}&lng={lon or LONGITUDE}"
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

@app.get("/seeing")
def seeing(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
    lang: str = Query("en"),
):
    """Astronomical seeing forecast (cloud cover, wind, visibility) - Rule Based Only."""
    try:
        return get_seeing_forecast(lat=lat, lon=lon, ai_enabled=False, lang=lang)
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

@app.get("/seeing/ai")
def seeing_ai(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
    lang: str = Query("en"),
):
    """Astronomical seeing forecast - AI Analysis."""
    try:
        return get_seeing_forecast(lat=lat, lon=lon, ai_enabled=True, lang=lang)
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

@app.get("/targets")
def targets(
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
    constellation: str = Query(default="Sco", description="Filter by constellation abbreviation"),
    visible_only: bool = Query(default=False, description="Only return currently visible targets"),
    type_filter: str = Query(default="all", description="Filter by type: all, globular, open, star, double, nebula"),
    bortle: Optional[int] = Query(None, ge=1, le=9, description="Bortle Class (1-9) for light pollution filtering"),
    lang: str = Query("en"),
):
    """Full Target database filtered by constellation."""
    try:
        use_bortle = bortle if bortle is not None else BORTLE_CLASS
        all_targets = get_visible_targets(lat=lat, lon=lon, constellation=constellation, bortle=use_bortle)
        if visible_only:
            all_targets = [t for t in all_targets if t.get("visible")]
        if type_filter != "all":
            all_targets = [t for t in all_targets
                           if type_filter.lower() in t.get("type", "").lower()]
        if lang and lang.lower() != "en":
            all_targets = translate_targets(all_targets, lang)
        return {
            "total": len(all_targets),
            "bortle": BORTLE_CLASS,
            "limiting_mag": 12.5,
            "targets": all_targets,
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

# ── Run ───────────────────────────────────────────────────────────────────────

@app.get("/constellation_window")
def constellation_window(
    abbr: str,
    lat: Annotated[Optional[float], AfterValidator(validate_latitude)] = Query(None),
    lon: Annotated[Optional[float], AfterValidator(validate_longitude)] = Query(None),
):
    try:
        return get_constellation_window(abbr=abbr, lat=lat, lon=lon)
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": "Internal server error"})

from engine.gallery import (
    add_gallery_entry,
    get_gallery_entries,
    get_gallery_image,
    get_gallery_raw_image,
    report_image,
    get_gallery_counts,
    delete_gallery_entry,
    generate_challenge,
    verify_challenge,
    add_gallery_comment,
    delete_gallery_comment
)
from engine.fits_vault import inspect_and_scrub_fits, get_scrubbed_fits_path
import base64
from fastapi import Response, UploadFile, File
from fastapi.responses import FileResponse, RedirectResponse

class GalleryUploadRequest(BaseModel):
    target_id: str
    target_name: str
    author: str
    location: str
    gear: Optional[str] = ""
    comment: Optional[str] = ""
    note: Optional[str] = None
    notes: Optional[str] = None
    image_data: str
    raw_image_data: Optional[str] = None
    equipment: Optional[str] = None
    exposure_details: Optional[str] = None
    total_integration: Optional[str] = None
    gain_iso: Optional[str] = None
    filter: Optional[str] = None
    processing_software: Optional[Union[List[str], str]] = None
    capture_date: Optional[str] = None
    fits_access: Optional[str] = "none"
    fits_url: Optional[str] = ""
    fits_file_id: Optional[str] = ""
    fits_filename: Optional[str] = ""
    fits_gps_scrubbed: Optional[bool] = False
    admin_key: Optional[str] = None

@app.post("/api/gallery/fits/inspect")
async def inspect_fits_upload(
    file: UploadFile = File(...),
    x_admin_key: Optional[str] = Header(None, alias="X-Admin-Key")
):
    provided_key = (x_admin_key or "").strip()
    if not secrets.compare_digest(provided_key, STARGAZER_ADMIN_KEY):
        raise HTTPException(status_code=403, detail="Owner passkey required for FITS uploads.")
    fname = (file.filename or "capture.fits").lower()
    if not (fname.endswith(".fits") or fname.endswith(".fit") or fname.endswith(".fts")):
        raise HTTPException(status_code=400, detail="Only .fits / .fit / .fts files are supported.")
    raw = await file.read()
    if len(raw) > 120 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="FITS file exceeds 120 MB limit.")
    try:
        return inspect_and_scrub_fits(raw, filename=file.filename or "capture.fits")
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"FITS inspection failed: {e}")

@app.get("/api/gallery/image/{entry_id}/fits")
def download_gallery_fits(entry_id: int):
    entries = get_gallery_entries()
    entry = next((e for e in entries if e["id"] == entry_id), None)
    if not entry:
        raise HTTPException(status_code=404, detail="Capture not found")
    if entry.get("fits_access") != "public":
        raise HTTPException(status_code=403, detail="FITS file is not public for this capture")
    if entry.get("fits_url"):
        return RedirectResponse(url=entry["fits_url"])
    path = get_scrubbed_fits_path(entry.get("fits_file_id", ""))
    if not path:
        raise HTTPException(status_code=404, detail="FITS file not found")
    dl_name = entry.get("fits_filename") or f"{entry.get('target_id', 'capture')}.fits"
    return FileResponse(path, media_type="application/fits", filename=dl_name)

@app.post("/api/gallery")
def upload_to_gallery(
    req: GalleryUploadRequest,
    x_admin_key: Optional[str] = Header(None, alias="X-Admin-Key")
):
    provided_key = (x_admin_key or req.admin_key or "").strip()
    if not secrets.compare_digest(provided_key, STARGAZER_ADMIN_KEY):
        raise HTTPException(
            status_code=403,
            detail="Invalid observatory passkey. Uploads are restricted to the observatory owner."
        )
    try:
        entry = add_gallery_entry(
            target_id=req.target_id,
            target_name=req.target_name,
            author=req.author,
            location=req.location,
            gear=req.gear or req.equipment or "",
            comment=req.comment or "",
            note=req.note or req.notes or "",
            notes=req.notes or req.note or "",
            image_base64=req.image_data,
            raw_image_base64=req.raw_image_data or "",
            equipment=req.equipment or req.gear or "",
            exposure_details=req.exposure_details or "",
            total_integration=req.total_integration or "",
            gain_iso=req.gain_iso or "",
            filter_used=req.filter or "",
            processing_software=req.processing_software or [],
            capture_date=req.capture_date or "",
            fits_access=req.fits_access or "none",
            fits_url=req.fits_url or "",
            fits_file_id=req.fits_file_id or "",
            fits_filename=req.fits_filename or "",
            fits_gps_scrubbed=bool(req.fits_gps_scrubbed),
        )
        return {"status": "ok", "entry": entry}
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=500, detail="Internal server error")

@app.get("/api/gallery")
def list_gallery(target_id: Optional[str] = None):
    try:
        return get_gallery_entries(target_id=target_id)
    except Exception as e:
        raise HTTPException(status_code=500, detail="Internal server error")

@app.get("/api/gallery/image/{entry_id}")
def get_image(entry_id: int, w: Optional[int] = None):
    cache_headers = {"Cache-Control": "public, max-age=31536000, immutable"}
    try:
        # Snap requested width to a small set of cached presets to prevent cache-busting DoS
        target_w = None
        if w is not None and w > 0:
            for preset in (320, 480, 900, 1200):
                if w <= preset:
                    target_w = preset
                    break

        if target_w is not None:
            from engine.gallery import db_dir
            thumb_dir = os.path.join(db_dir, "thumbs")
            thumb_path = os.path.join(thumb_dir, f"{entry_id}_{target_w}.webp")
            if os.path.exists(thumb_path):
                with open(thumb_path, "rb") as f:
                    return Response(content=f.read(), media_type="image/webp", headers=cache_headers)

        data = get_gallery_image(entry_id)
        if not data:
            raise HTTPException(status_code=404, detail="Image not found")
        if "," in data:
            data = data.split(",")[1]
        data = data.strip()
        data += "=" * ((4 - len(data) % 4) % 4)
        image_bytes = base64.b64decode(data)

        if target_w is not None:
            try:
                import io
                from PIL import Image
                img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
                img.thumbnail((target_w, target_w), Image.Resampling.LANCZOS)
                out = io.BytesIO()
                img.save(out, format="WEBP", quality=82, method=4)
                webp_bytes = out.getvalue()
                os.makedirs(thumb_dir, exist_ok=True)
                with open(thumb_path, "wb") as f:
                    f.write(webp_bytes)
                return Response(content=webp_bytes, media_type="image/webp", headers=cache_headers)
            except Exception as resize_err:
                print(f"Thumbnail resize failed for {entry_id}: {resize_err}")

        return Response(content=image_bytes, media_type="image/jpeg", headers=cache_headers)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail="Internal server error")

@app.get("/api/gallery/image/{entry_id}/raw")
def get_raw_image(entry_id: int):
    try:
        data = get_gallery_raw_image(entry_id)
        if not data:
            raise HTTPException(status_code=404, detail="Raw preview not found")
        if "," in data:
            data = data.split(",")[1]
        data = data.strip()
        data += "=" * ((4 - len(data) % 4) % 4)
        image_bytes = base64.b64decode(data)
        return Response(
            content=image_bytes,
            media_type="image/jpeg",
            headers={"Cache-Control": "public, max-age=31536000, immutable"},
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail="Internal server error")


class CommentCreateRequest(BaseModel):
    author: str
    comment: str
    challenge_id: str
    challenge_answer: str
    website: Optional[str] = ""

@app.get("/api/gallery/challenge")
def get_comment_challenge():
    try:
        return generate_challenge()
    except Exception as e:
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/gallery/image/{entry_id}/comment")
@app.post("/api/gallery/{entry_id}/comment")
def create_comment(entry_id: int, req: CommentCreateRequest):
    # 1. Honeypot check: If bot filled the hidden website field, reject immediately
    if req.website and req.website.strip():
        raise HTTPException(status_code=400, detail="Spam detected.")
    
    # 2. Challenge verification
    if not verify_challenge(req.challenge_id, req.challenge_answer):
        raise HTTPException(status_code=400, detail="Security check failed. Please answer the challenge question correctly.")
    
    # 3. Content validations
    clean_author = req.author.strip()
    clean_comment = req.comment.strip()
    if not clean_author:
        raise HTTPException(status_code=400, detail="Name / Author is required.")
    if len(clean_author) > 60:
        raise HTTPException(status_code=400, detail="Name cannot exceed 60 characters.")
    if not clean_comment:
        raise HTTPException(status_code=400, detail="Comment cannot be empty.")
    if len(clean_comment) > 600:
        raise HTTPException(status_code=400, detail="Comment cannot exceed 600 characters.")
    
    comment = add_gallery_comment(entry_id=entry_id, author=clean_author, comment_text=clean_comment)
    if not comment:
        raise HTTPException(status_code=404, detail="Image entry not found")
    return {"status": "ok", "comment": comment}

@app.delete("/api/gallery/image/{entry_id}/comment/{comment_id}")
@app.delete("/api/gallery/{entry_id}/comment/{comment_id}")
def delete_comment(
    entry_id: int,
    comment_id: int,
    x_admin_key: Optional[str] = Header(None, alias="X-Admin-Key")
):
    provided_key = (x_admin_key or "").strip()
    if not secrets.compare_digest(provided_key, STARGAZER_ADMIN_KEY):
        raise HTTPException(
            status_code=403,
            detail="Invalid observatory passkey. Deleting comments is restricted to the observatory owner."
        )
    success = delete_gallery_comment(entry_id=entry_id, comment_id=comment_id)
    if not success:
        raise HTTPException(status_code=404, detail="Comment or image entry not found")
    return {"status": "deleted", "comment_id": comment_id}

@app.get("/api/gallery/counts")
def get_counts():
    try:
        return get_gallery_counts()
    except Exception as e:
        raise HTTPException(status_code=500, detail="Internal server error")

@app.post("/api/gallery/image/{image_id}/report")
def report_gallery_image(image_id: int):
    try:
        report_image(image_id)
        return {"status": "reported"}
    except Exception as e:
        raise HTTPException(status_code=500, detail="Internal server error")

@app.delete("/api/gallery/image/{entry_id}")
@app.delete("/api/gallery/{entry_id}")
def delete_entry(
    entry_id: int,
    x_admin_key: Optional[str] = Header(None, alias="X-Admin-Key")
):
    provided_key = (x_admin_key or "").strip()
    if not secrets.compare_digest(provided_key, STARGAZER_ADMIN_KEY):
        raise HTTPException(
            status_code=403,
            detail="Invalid observatory passkey. Deletion is restricted to the observatory owner."
        )
    try:
        delete_gallery_entry(entry_id)
        return {"status": "deleted", "id": entry_id}
    except Exception as e:
        raise HTTPException(status_code=500, detail="Internal server error")


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8181, reload=False)
