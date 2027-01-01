"""FITS header inspection, GPS privacy scrubbing, and linear preview generation."""

from __future__ import annotations

import base64
import io
import os
import secrets
import numpy as np
from typing import Any

DB_DIR = os.environ.get("DB_DIR", os.path.join(os.path.dirname(__file__), ".."))
FITS_DIR = os.path.join(DB_DIR, "fits")
os.makedirs(FITS_DIR, exist_ok=True)

# Exact GPS / home-location FITS header keys to strip for privacy
GPS_PRIVACY_KEYS = (
    "SITELAT",
    "SITELONG",
    "SITEELEV",
    "OBSGEO-B",
    "OBSGEO-L",
    "OBSGEO-H",
    "OBSGEO-X",
    "OBSGEO-Y",
    "OBSGEO-Z",
    "LAT-OBS",
    "LONG-OBS",
    "ALT-OBS",
    "LATITUDE",
    "LONGITUD",
    "GEO_LAT",
    "GEO_LON",
    "GPSLAT",
    "GPSLON",
)


def _format_integration(exp_sec: float | None, stack_cnt: int | None) -> str:
    if not exp_sec:
        return ""
    total_sec = exp_sec * (stack_cnt if stack_cnt and stack_cnt > 1 else 1)
    if total_sec >= 3600:
        return f"{total_sec / 3600:.1f}h"
    if total_sec >= 60:
        return f"{round(total_sec / 60)}m"
    return f"{round(total_sec)}s"


def _make_stretched_preview(data: np.ndarray, max_dim: int = 1200) -> str:
    """Auto-stretch linear FITS data (2D mono or 3D RGB) into a base64 JPEG preview."""
    from PIL import Image

    arr = np.asarray(data, dtype=np.float32)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)

    # Normalize 3D shape to (H, W, 3)
    if arr.ndim == 3:
        if arr.shape[0] in (3, 4) and arr.shape[2] not in (3, 4):
            arr = np.transpose(arr[:3], (1, 2, 0))
        elif arr.shape[2] >= 3:
            arr = arr[:, :, :3]
        else:
            arr = arr[0]

    def _stretch_channel(ch: np.ndarray) -> np.ndarray:
        lo, hi = np.percentile(ch, (1.0, 99.6))
        if hi <= lo:
            return np.zeros_like(ch, dtype=np.uint8)
        norm = np.clip((ch - lo) / (hi - lo), 0.0, 1.0)
        # Gentle asinh stretch reveals faint nebulosity without blowing out stars
        stretched = np.arcsinh(norm * 10.0) / np.arcsinh(10.0)
        return np.clip(stretched * 255.0, 0, 255).astype(np.uint8)

    if arr.ndim == 3:
        rgb = np.stack([_stretch_channel(arr[:, :, c]) for c in range(3)], axis=-1)
        img = Image.fromarray(rgb, mode="RGB")
    else:
        gray = _stretch_channel(arr)
        img = Image.fromarray(gray, mode="L").convert("RGB")

    # Resize cleanly for fast web preview
    img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=88, optimize=True)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def inspect_and_scrub_fits(raw_bytes: bytes, filename: str = "capture.fits") -> dict[str, Any]:
    """
    Parse FITS headers, strip GPS privacy coordinates, stamp observer credit,
    save the scrubbed .fits to FITS_DIR, and return metadata + stretched preview.
    """
    from astropy.io import fits

    with fits.open(io.BytesIO(raw_bytes), memmap=False) as hdul:
        # Find primary or first image HDU
        img_hdu = None
        for hdu in hdul:
            if hdu.data is not None and getattr(hdu.data, "ndim", 0) >= 2:
                img_hdu = hdu
                break
        if img_hdu is None:
            raise ValueError("No 2D/3D image data found in FITS file.")

        hdr = img_hdu.header
        scrubbed_keys: list[str] = []

        # Strip GPS / home coordinates from all HDUs
        for hdu in hdul:
            for key in GPS_PRIVACY_KEYS:
                if key in hdu.header:
                    del hdu.header[key]
                    if key not in scrubbed_keys:
                        scrubbed_keys.append(key)

        # Stamp attribution
        hdr["OBSERVER"] = ("Nicolas Teixeira", "Observatory owner")
        hdr["ORIGIN"] = ("stargazer.nick-t.net", "Published via StarGazer")
        hdr["LICENSE"] = ("CC BY-NC 4.0", "Attribution-NonCommercial")

        # Extract telemetry
        obj = str(hdr.get("OBJECT", "") or "").strip()
        telescope = str(hdr.get("TELESCOP", "") or hdr.get("INSTRUME", "") or "").strip()
        filt = str(hdr.get("FILTER", "") or "").strip()
        exp_val = hdr.get("EXPTIME") or hdr.get("EXPOSURE")
        exp_sec = float(exp_val) if exp_val is not None else None
        stack_val = hdr.get("STACKCNT") or hdr.get("NCOMBINE")
        stack_cnt = int(stack_val) if stack_val is not None else None
        gain_val = hdr.get("GAIN") or hdr.get("ISO")
        gain_str = f"Gain {int(float(gain_val))}" if gain_val is not None else ""
        date_obs = str(hdr.get("DATE-OBS", "") or "").strip()
        capture_date = date_obs.split("T")[0] if "T" in date_obs else date_obs[:10]

        exposure_details = ""
        if exp_sec and stack_cnt and stack_cnt > 1:
            exposure_details = f"{stack_cnt} × {exp_sec:g}s"
        elif exp_sec:
            exposure_details = f"{exp_sec:g}s"

        total_integration = _format_integration(exp_sec, stack_cnt)
        raw_preview_b64 = _make_stretched_preview(img_hdu.data)

        # Save scrubbed FITS safely
        fits_token = secrets.token_hex(8)
        os.makedirs(FITS_DIR, exist_ok=True)
        out_path = os.path.join(FITS_DIR, f"{fits_token}.fits")
        hdul.writeto(out_path, overwrite=True)

    return {
        "fits_file_id": fits_token,
        "fits_filename": os.path.basename(filename),
        "scrubbed_keys": scrubbed_keys,
        "gps_scrubbed": True,
        "object_name": obj,
        "equipment": telescope,
        "filter": filt,
        "exposure_details": exposure_details,
        "total_integration": total_integration,
        "gain_iso": gain_str,
        "capture_date": capture_date,
        "raw_preview_base64": raw_preview_b64,
    }


def get_scrubbed_fits_path(fits_file_id: str) -> str | None:
    if not fits_file_id or not all(c in "0123456789abcdef" for c in fits_file_id):
        return None
    base_dir = os.path.realpath(FITS_DIR)
    candidate = os.path.realpath(os.path.join(base_dir, f"{fits_file_id}.fits"))
    if os.path.commonpath([base_dir, candidate]) != base_dir:
        return None
    return candidate if os.path.exists(candidate) else None
