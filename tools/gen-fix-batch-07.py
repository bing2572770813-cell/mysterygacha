#!/usr/bin/env python3
"""
Art Fix Batch 7 — Redraw 26 CRITICAL Norse Mythology Plates (set-norse).
19th-century Scandinavian woodcut engraving & Icelandic manuscript (SAM 66 /
Arthur Rackham / Gerhard Munthe) archival plates rendered at 960x1280 via
headless Chromium and finished to 480x640 WebP (<= 55 KB).
"""
from __future__ import annotations

import concurrent.futures
import json
import math
import os
import random
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
MANIFEST_OUT = ROOT / "tools" / "fix-manifests" / "batch-07.json"
CHROME_BIN = "/usr/bin/google-chrome"

ARTIST = "Nordic Woodcut & Manuscript Archive — Batch 7"

CARD_META = [
    ("norse-draupnir", "德罗普尼尔 (Draupnir) — Archival Woodcut Plate"),
    ("norse-jormungandr", "耶梦加得 (Jörmungandr) — Archival Woodcut Plate"),
    ("norse-midgard", "米德加德 (Miðgarðr) — Archival Woodcut Plate"),
    ("norse-odin-eye", "奥丁之眼 (Óðins auga) — Archival Woodcut Plate"),
    ("norse-ragnarok", "诸神黄昏 (Ragnarök) — Archival Woodcut Plate"),
    ("norse-hati", "哈提 (Hati) — Archival Woodcut Plate"),
    ("norse-skoll", "斯库尔 (Sköll) — Archival Woodcut Plate"),
    ("norse-loki", "洛基 (Loki) — Archival Woodcut Plate"),
    ("norse-odin", "奥丁 (Óðinn) — Archival Woodcut Plate"),
    ("norse-hel", "赫尔 (Hel) — Archival Woodcut Plate"),
    ("norse-fafnir", "法夫尼尔 (Fáfnir) — Archival Woodcut Plate"),
    ("norse-huginn", "胡金与穆宁 (Huginn ok Muninn) — Archival Woodcut Plate"),
    ("norse-ratatoskr", "拉塔托斯克 (Ratatoskr) — Archival Woodcut Plate"),
    ("norse-gullinbursti", "古林伯斯提 (Gullinbursti) — Archival Woodcut Plate"),
    ("norse-andvari", "安德瓦利 (Andvari) — Archival Woodcut Plate"),
    ("norse-asgard", "阿斯加德 (Ásgarðr) — Archival Woodcut Plate"),
    ("norse-vanaheim", "华纳海姆 (Vanaheimr) — Archival Woodcut Plate"),
    ("norse-freyja", "芙蕾雅 (Freyja) — Archival Woodcut Plate"),
    ("norse-jarngreipr", "雅恩格里帕 (Járngreipr) — Archival Woodcut Plate"),
    ("norse-mimisbrunnr", "米米尔之泉 (Mímisbrunnr) — Archival Woodcut Plate"),
    ("norse-brimir", "布里米尔 (Brimir) — Archival Woodcut Plate"),
    ("norse-folkvangr", "福尔克旺 (Fólkvangr) — Archival Woodcut Plate"),
    ("norse-jotunheim", "约顿海姆 (Jötunheimr) — Archival Woodcut Plate"),
    ("norse-ymir", "尤弥尔 (Ymir) — Archival Woodcut Plate"),
    ("norse-urd", "乌尔德 (Urðr) — Archival Woodcut Plate"),
    ("norse-verdandi", "薇儿丹蒂 (Verðandi) — Archival Woodcut Plate"),
]

# Archival Scandinavian woodcut palette constants
INK = "#171310"
INK2 = "#28211B"
INK3 = "#3E342B"
PARCH = "#EFE4CC"
PARCH2 = "#E2D1B0"
PARCH3 = "#CBB58D"
GOLD = "#D4A442"
GOLD_LT = "#F2D483"
GOLD_DK = "#8C6420"
EMBER = "#B24327"
EMBER_LT = "#E27846"
SLATE = "#2E4656"
SLATE_DK = "#1A2936"
ICE = "#89A9B8"
ICE_LT = "#C8DCE3"
MOSS = "#465D42"
MOSS_LT = "#768F68"
SEA = "#2A4B4E"
SEA_LT = "#587E7D"
PLUM = "#3B2D42"
SILVER = "#A8B0B2"


def svg_defs(extra_defs: str = "") -> str:
    return f"""
  <defs>
    <radialGradient id="parchment-bg" cx="50%" cy="46%" r="68%">
      <stop offset="0%" stop-color="#F2E7D0"/>
      <stop offset="68%" stop-color="#E5D5B6"/>
      <stop offset="100%" stop-color="#CCB58C"/>
    </radialGradient>
    <radialGradient id="vignette" cx="50%" cy="50%" r="66%">
      <stop offset="62%" stop-color="#171310" stop-opacity="0"/>
      <stop offset="100%" stop-color="#171310" stop-opacity="0.34"/>
    </radialGradient>
    <linearGradient id="gold-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#F5DC8E"/>
      <stop offset="45%" stop-color="#D4A33D"/>
      <stop offset="100%" stop-color="#7D5618"/>
    </linearGradient>
    <linearGradient id="iron-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#B8C0C4"/>
      <stop offset="50%" stop-color="#5E686E"/>
      <stop offset="100%" stop-color="#22262A"/>
    </linearGradient>
    <pattern id="hatch-h" width="12" height="5" patternUnits="userSpaceOnUse">
      <line x1="0" y1="2.5" x2="12" y2="2.5" stroke="{INK}" stroke-width="0.9" stroke-opacity="0.45"/>
    </pattern>
    <pattern id="hatch-h-dense" width="10" height="3.2" patternUnits="userSpaceOnUse">
      <line x1="0" y1="1.6" x2="10" y2="1.6" stroke="{INK}" stroke-width="1.05" stroke-opacity="0.62"/>
    </pattern>
    <pattern id="hatch-v" width="5" height="12" patternUnits="userSpaceOnUse">
      <line x1="2.5" y1="0" x2="2.5" y2="12" stroke="{INK}" stroke-width="0.9" stroke-opacity="0.42"/>
    </pattern>
    <pattern id="hatch-diag" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
      <line x1="0" y1="3.5" x2="7" y2="3.5" stroke="{INK}" stroke-width="0.95" stroke-opacity="0.48"/>
    </pattern>
    <pattern id="hatch-diag-r" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)">
      <line x1="0" y1="3.5" x2="7" y2="3.5" stroke="{INK}" stroke-width="0.95" stroke-opacity="0.48"/>
    </pattern>
    <pattern id="cross-hatch" width="7" height="7" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="7" y2="7" stroke="{INK}" stroke-width="0.95" stroke-opacity="0.52"/>
      <line x1="7" y1="0" x2="0" y2="7" stroke="{INK}" stroke-width="0.85" stroke-opacity="0.45"/>
    </pattern>
    <pattern id="cross-hatch-heavy" width="5" height="5" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="5" y2="5" stroke="{INK}" stroke-width="1.15" stroke-opacity="0.72"/>
      <line x1="5" y1="0" x2="0" y2="5" stroke="{INK}" stroke-width="1.05" stroke-opacity="0.65"/>
      <line x1="0" y1="2.5" x2="5" y2="2.5" stroke="{INK}" stroke-width="0.7" stroke-opacity="0.4"/>
    </pattern>
    <pattern id="stipple-dark" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="1.5" cy="2" r="0.8" fill="{INK}" fill-opacity="0.45"/>
      <circle cx="5.5" cy="5.5" r="0.7" fill="{INK}" fill-opacity="0.4"/>
      <circle cx="6.5" cy="1.5" r="0.55" fill="{INK}" fill-opacity="0.35"/>
    </pattern>
    <pattern id="stipple-gold" width="9" height="9" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="0.9" fill="{GOLD_LT}" fill-opacity="0.65"/>
      <circle cx="6.5" cy="6" r="0.7" fill="#FFF4D0" fill-opacity="0.55"/>
    </pattern>
    <pattern id="wood-bark" width="16" height="28" patternUnits="userSpaceOnUse">
      <path d="M3,0 Q5,14 2,28 M9,0 Q7,12 10,28 M14,0 Q15,16 13,28" fill="none" stroke="{INK}" stroke-width="1.05" stroke-opacity="0.55"/>
      <path d="M6,5 Q8,14 6,22" fill="none" stroke="{PARCH}" stroke-width="0.6" stroke-opacity="0.3"/>
    </pattern>
    <pattern id="scales-pat" width="14" height="12" patternUnits="userSpaceOnUse">
      <path d="M0,6 Q7,12 14,6 M-7,0 Q0,6 7,0 M7,0 Q14,6 21,0" fill="none" stroke="{INK}" stroke-width="1.15" stroke-opacity="0.7"/>
      <path d="M2,5 Q7,9 12,5" fill="none" stroke="{PARCH}" stroke-width="0.6" stroke-opacity="0.35"/>
    </pattern>
    <clipPath id="plate-clip">
      <rect x="16" y="16" width="448" height="608" rx="2"/>
    </clipPath>
    <filter id="paper-grain" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="3" seed="7" result="noise"/>
      <feColorMatrix type="matrix" values="0 0 0 0 0.35  0 0 0 0 0.28  0 0 0 0 0.18  0 0 0 0.11 0" in="noise" result="tint"/>
      <feComposite in="tint" in2="SourceGraphic" operator="over"/>
    </filter>
    {extra_defs}
  </defs>
"""


def urnes_border(variant: int = 0) -> str:
    """Subtle 19th-c. copperplate double-rule margin with varied Urnes/Jelling corner knotwork."""
    parts = [
        f'<rect x="10" y="10" width="460" height="620" fill="none" stroke="{INK}" stroke-width="2.2"/>',
        f'<rect x="16" y="16" width="448" height="608" fill="none" stroke="{INK}" stroke-width="1.1"/>',
    ]
    # Subtle corner interlace flourishes (distinct variants so borders never look stamped)
    corners = [(16, 16, 1, 1), (464, 16, -1, 1), (16, 624, 1, -1), (464, 624, -1, -1)]
    for cx, cy, sx, sy in corners:
        tr = f"translate({cx},{cy}) scale({sx},{sy})"
        if variant % 3 == 0:
            # Urnes looping serpent-scroll clasp
            parts.append(
                f'<g transform="{tr}">'
                f'<path d="M0,0 L28,0 C18,6 10,14 0,28 Z" fill="{PARCH2}" stroke="{INK}" stroke-width="1.3"/>'
                f'<path d="M3,3 C14,3 17,12 10,15 C5,17 3,11 9,8 C13,6 18,4 24,3" fill="none" stroke="{INK}" stroke-width="1.35"/>'
                f'<path d="M3,24 C4,16 8,10 14,9" fill="none" stroke="{GOLD_DK}" stroke-width="1.1"/>'
                f'<circle cx="7" cy="7" r="1.8" fill="{GOLD}"/>'
                f'</g>'
            )
        elif variant % 3 == 1:
            # Jelling braided diamond knot corner
            parts.append(
                f'<g transform="{tr}">'
                f'<rect x="-2" y="-2" width="18" height="18" fill="{PARCH}" stroke="{INK}" stroke-width="1.3"/>'
                f'<path d="M2,7 L7,2 L12,7 L7,12 Z" fill="{GOLD_DK}" fill-opacity="0.35" stroke="{INK}" stroke-width="1.2"/>'
                f'<path d="M16,3 L34,3 M3,16 L3,34" stroke="{INK}" stroke-width="1.1" stroke-dasharray="4 2"/>'
                f'<circle cx="7" cy="7" r="1.6" fill="{INK}"/>'
                f'</g>'
            )
        else:
            # SÁM 66 manuscript foliate corner clasp
            parts.append(
                f'<g transform="{tr}">'
                f'<path d="M0,0 L24,0 Q14,14 0,24 Z" fill="{PARCH2}" stroke="{INK}" stroke-width="1.2"/>'
                f'<path d="M2,12 Q10,10 12,2 M4,18 Q13,13 18,4" fill="none" stroke="{INK}" stroke-width="1.1"/>'
                f'<circle cx="5.5" cy="5.5" r="2" fill="{EMBER}" fill-opacity="0.7" stroke="{INK}" stroke-width="0.9"/>'
                f'</g>'
            )
    return "\n".join(parts)


def engraved_sky_lines(
    y_start: int,
    y_end: int,
    step: float = 4.2,
    color: str = INK,
    opacity: float = 0.35,
    seed: int = 1,
    gap_circle: tuple[float, float, float] | None = None,
) -> str:
    """Horizontal woodcut engraving sky lines with organic gaps and optional halo gap."""
    rng = random.Random(seed)
    lines = []
    y = float(y_start)
    while y < y_end:
        sw = rng.uniform(0.65, 1.35)
        op = opacity * rng.uniform(0.7, 1.15)
        if gap_circle:
            gx, gy, gr = gap_circle
            dy = abs(y - gy)
            if dy < gr:
                dx = math.sqrt(max(0.0, gr * gr - dy * dy))
                x1_end = max(16, gx - dx - rng.uniform(2, 10))
                x2_start = min(464, gx + dx + rng.uniform(2, 10))
                if x1_end > 20:
                    lines.append(
                        f'<line x1="16" y1="{y:.1f}" x2="{x1_end:.1f}" y2="{y:.1f}" '
                        f'stroke="{color}" stroke-width="{sw:.2f}" stroke-opacity="{op:.2f}"/>'
                    )
                if x2_start < 460:
                    lines.append(
                        f'<line x1="{x2_start:.1f}" y1="{y:.1f}" x2="464" y2="{y:.1f}" '
                        f'stroke="{color}" stroke-width="{sw:.2f}" stroke-opacity="{op:.2f}"/>'
                    )
                y += step
                continue
        # Occasional natural engraving break
        if rng.random() < 0.25:
            bx = rng.uniform(90, 380)
            bw = rng.uniform(14, 48)
            lines.append(
                f'<line x1="16" y1="{y:.1f}" x2="{bx:.1f}" y2="{y:.1f}" '
                f'stroke="{color}" stroke-width="{sw:.2f}" stroke-opacity="{op:.2f}"/>'
            )
            lines.append(
                f'<line x1="{bx+bw:.1f}" y1="{y:.1f}" x2="464" y2="{y:.1f}" '
                f'stroke="{color}" stroke-width="{sw:.2f}" stroke-opacity="{op:.2f}"/>'
            )
        else:
            lines.append(
                f'<line x1="16" y1="{y:.1f}" x2="464" y2="{y:.1f}" '
                f'stroke="{color}" stroke-width="{sw:.2f}" stroke-opacity="{op:.2f}"/>'
            )
        y += step
    return "\n".join(lines)


def engraved_stars(count: int, y_min: int, y_max: int, seed: int, color: str = PARCH) -> str:
    rng = random.Random(seed)
    out = []
    for _ in range(count):
        x = rng.uniform(26, 454)
        y = rng.uniform(y_min, y_max)
        r = rng.uniform(0.9, 2.3)
        if r > 1.7:
            s = r * 2.6
            out.append(
                f'<path d="M{x:.1f},{y-s:.1f} L{x+r*0.5:.1f},{y-r*0.5:.1f} '
                f'L{x+s:.1f},{y:.1f} L{x+r*0.5:.1f},{y+r*0.5:.1f} '
                f'L{x:.1f},{y+s:.1f} L{x-r*0.5:.1f},{y+r*0.5:.1f} '
                f'L{x-s:.1f},{y:.1f} L{x-r*0.5:.1f},{y-r*0.5:.1f} Z" fill="{color}" fill-opacity="0.9"/>'
            )
        else:
            out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.2f}" fill="{color}" fill-opacity="0.85"/>')
    return "\n".join(out)


def engraved_waves(y_base: int, y_bottom: int, rows: int, seed: int, fill_col: str = SEA, foam_col: str = PARCH) -> str:
    rng = random.Random(seed)
    out = [f'<rect x="16" y="{y_base}" width="448" height="{y_bottom - y_base}" fill="{fill_col}"/>']
    out.append(f'<rect x="16" y="{y_base}" width="448" height="{y_bottom - y_base}" fill="url(#hatch-h-dense)" opacity="0.55"/>')
    dy = (y_bottom - y_base) / max(1, rows)
    for i in range(rows):
        y = y_base + i * dy
        amp = rng.uniform(7, 15) + i * 0.7
        freq = rng.uniform(36, 58)
        phase = rng.uniform(0, 40)
        pts = [f"M16,{y_bottom}"]
        x = 16.0
        pts.append(f"L16,{y:.1f}")
        while x < 464:
            nx = min(464.0, x + freq)
            mx = (x + nx) / 2
            cy = y - amp * rng.uniform(0.7, 1.25)
            pts.append(f"Q{mx:.1f},{cy:.1f} {nx:.1f},{y + rng.uniform(-3, 3):.1f}")
            x = nx
        pts.append(f"L464,{y_bottom} Z")
        shade = INK2 if i % 2 == 0 else fill_col
        out.append(
            f'<path d="{" ".join(pts)}" fill="{shade}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.6"/>'
        )
        # Foam crest strokes
        fx = 22.0 + (phase % 25)
        while fx < 450:
            fw = rng.uniform(16, 36)
            out.append(
                f'<path d="M{fx:.1f},{y - amp*0.35:.1f} Q{fx+fw*0.5:.1f},{y - amp*0.85:.1f} {fx+fw:.1f},{y - amp*0.25:.1f}" '
                f'fill="none" stroke="{foam_col}" stroke-width="{rng.uniform(1.1, 2.0):.2f}" stroke-linecap="round" stroke-opacity="0.82"/>'
            )
            fx += fw + rng.uniform(14, 34)
    return "\n".join(out)


def engraved_mountain_range(
    peaks: list[tuple[float, float]],
    base_y: float,
    lit_col: str = PARCH2,
    shade_col: str = SLATE,
    hatch: str = "url(#hatch-diag)",
) -> str:
    """Draws faceted woodcut mountains with lit left slopes and hatched right slopes."""
    out = []
    # Main silhouette
    poly = [f"16,{base_y}"] + [f"{x:.1f},{y:.1f}" for x, y in peaks] + [f"464,{base_y}"]
    out.append(f'<polygon points="{" ".join(poly)}" fill="{lit_col}" stroke="{INK}" stroke-width="2.0"/>')
    # Shadowed right facets for each peak
    for i in range(len(peaks)):
        px, py = peaks[i]
        is_peak = (i == 0 or py < peaks[i - 1][1]) and (i == len(peaks) - 1 or py <= peaks[i + 1][1])
        if not is_peak:
            continue
        nx, ny = peaks[i + 1] if i + 1 < len(peaks) else (464.0, base_y)
        ridge_x = px + (nx - px) * 0.18
        out.append(
            f'<polygon points="{px:.1f},{py:.1f} {nx:.1f},{ny:.1f} {nx:.1f},{base_y:.1f} {ridge_x:.1f},{base_y:.1f}" '
            f'fill="{shade_col}" fill-opacity="0.72"/>'
        )
        out.append(
            f'<polygon points="{px:.1f},{py:.1f} {nx:.1f},{ny:.1f} {nx:.1f},{base_y:.1f} {ridge_x:.1f},{base_y:.1f}" '
            f'fill="{hatch}" opacity="0.85"/>'
        )
        out.append(
            f'<line x1="{px:.1f}" y1="{py:.1f}" x2="{ridge_x:.1f}" y2="{base_y:.1f}" stroke="{INK}" stroke-width="1.35"/>'
        )
    return "\n".join(out)


def wrap_plate(body_svg: str, border_variant: int = 0, extra_defs: str = "") -> str:
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="960" height="1280" viewBox="0 0 480 640">
  {svg_defs(extra_defs)}
  <rect width="480" height="640" fill="url(#parchment-bg)"/>
  <g clip-path="url(#plate-clip)">
    {body_svg}
    <rect x="16" y="16" width="448" height="608" fill="url(#vignette)" pointer-events="none"/>
  </g>
  <rect x="0" y="0" width="480" height="640" fill="transparent" filter="url(#paper-grain)" opacity="0.85"/>
  {urnes_border(border_variant)}
</svg>"""


# === SCENES REGISTRY (populated below) ===
SCENES: dict[str, callable] = {}


def scene(cid: str):
    def _dec(fn):
        SCENES[cid] = fn
        return fn
    return _dec


# 1. norse-draupnir — Braided gold arm-ring dripping eight smaller golden rings onto dark velvet/stone
@scene("norse-draupnir")
def draw_draupnir() -> str:
    extra = """
    <radialGradient id="draup-glow" cx="50%" cy="32%" r="45%">
      <stop offset="0%" stop-color="#F7DF95" stop-opacity="0.72"/>
      <stop offset="52%" stop-color="#C89332" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#171310" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="velvet-bg" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#221C19"/>
      <stop offset="55%" stop-color="#2E2326"/>
      <stop offset="100%" stop-color="#171211"/>
    </linearGradient>
    """
    p = []
    # Rich dark archival backdrop with fine horizontal/cross woodcut engraving
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#velvet-bg)"/>')
    p.append('<rect x="16" y="16" width="448" height="360" fill="url(#cross-hatch)" opacity="0.55"/>')
    p.append('<rect x="16" y="16" width="448" height="420" fill="url(#draup-glow)"/>')

    # Radiating engraved stipple gleam rays behind Draupnir
    cx, cy = 240, 205
    for deg in range(0, 360, 10):
        rad = math.radians(deg)
        r1 = 104
        r2 = 165 if deg % 20 == 0 else 135
        x1, y1 = cx + r1 * math.cos(rad), cy + r1 * math.sin(rad)
        x2, y2 = cx + r2 * math.cos(rad), cy + r2 * math.sin(rad)
        p.append(
            f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{GOLD_LT}" stroke-width="0.9" stroke-opacity="0.48" stroke-dasharray="3 3"/>'
        )

    # Dark velvet drapery folds & carved stone ledge at bottom
    p.append(
        f'<path d="M16,420 Q110,390 220,415 T464,398 L464,624 L16,624 Z" fill="#1F191C" stroke="{INK}" stroke-width="2"/>'
    )
    p.append(
        f'<path d="M16,470 Q140,435 260,468 T464,455 L464,624 L16,624 Z" fill="#2A2024" stroke="{INK}" stroke-width="1.6"/>'
    )
    p.append('<path d="M16,420 Q110,390 220,415 T464,398 L464,624 L16,624 Z" fill="url(#cross-hatch-heavy)" opacity="0.55"/>')
    # Carved Nordic stone altar slab in lower foreground
    p.append(
        f'<path d="M38,530 L442,522 L464,624 L16,624 Z" fill="{PARCH3}" fill-opacity="0.28" stroke="{INK}" stroke-width="2"/>'
    )
    p.append(f'<line x1="46" y1="546" x2="436" y2="540" stroke="{GOLD_LT}" stroke-width="0.9" stroke-opacity="0.35"/>')
    p.append('<rect x="20" y="525" width="440" height="98" fill="url(#hatch-diag)" opacity="0.45"/>')

    # Main braided gold arm-ring (Draupnir) — tilted open Viking torc with braided wire strands
    # Shadow underneath
    p.append(f'<ellipse cx="244" cy="212" rx="108" ry="86" fill="none" stroke="{INK}" stroke-width="26" opacity="0.55"/>')
    # Outer & inner gold bands
    p.append(
        f'<path d="M150,255 A104,84 0 1,1 330,255" fill="none" stroke="{INK}" stroke-width="28" stroke-linecap="round"/>'
    )
    p.append(
        f'<path d="M150,255 A104,84 0 1,1 330,255" fill="none" stroke="url(#gold-grad)" stroke-width="22" stroke-linecap="round"/>'
    )
    # Intricate braided gold wire twists along the arc
    for i in range(34):
        ang = math.radians(150 + i * (240 / 33))
        x = cx + 104 * math.cos(ang)
        y = cy + 84 * math.sin(ang)
        nx = cx + 104 * math.cos(ang + 0.14)
        ny = cy + 84 * math.sin(ang + 0.14)
        tx, ty = -math.sin(ang), math.cos(ang)
        p.append(
            f'<path d="M{x - tx*7:.1f},{y - ty*7:.1f} Q{(x+nx)/2:.1f},{(y+ny)/2:.1f} {nx + tx*7:.1f},{ny + ty*7:.1f}" '
            f'fill="none" stroke="{INK}" stroke-width="1.5"/>'
        )
        p.append(
            f'<path d="M{x + tx*4:.1f},{y + ty*4:.1f} Q{(x+nx)/2:.1f},{(y+ny)/2:.1f} {nx - tx*4:.1f},{ny - ty*4:.1f}" '
            f'fill="none" stroke="{GOLD_LT}" stroke-width="1.2" stroke-opacity="0.85"/>'
        )
    # Sculpted dragon-head / knobbed terminals at the open gap
    for tx, ty, flip in [(150, 255, 1), (330, 255, -1)]:
        p.append(
            f'<circle cx="{tx}" cy="{ty}" r="14" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.2"/>'
            f'<circle cx="{tx - 3*flip}" cy="{ty - 3}" r="5" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1"/>'
        )

    # Eight dripping smaller golden rings falling in an organic cascade onto the velvet & stone
    # Fine golden drip threads from the main ring
    drips = [
        (178, 315, 22, 17, -12),
        (242, 338, 23, 18, 6),
        (304, 318, 21, 16, 15),
        (206, 405, 24, 17, -8),
        (282, 418, 24, 17, 10),
        (132, 492, 26, 15, -6),
        (244, 514, 28, 16, 2),
        (352, 496, 26, 15, 8),
    ]
    for rx, ry, a, b, rot in drips[:5]:
        p.append(
            f'<path d="M{rx},{ry-52} Q{rx+3},{ry-26} {rx},{ry-b-2}" fill="none" stroke="{GOLD_LT}" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.7"/>'
        )
    for rx, ry, a, b, rot in drips:
        g = f'transform="translate({rx},{ry}) rotate({rot})"'
        p.append(
            f'<g {g}>'
            f'<ellipse cx="2" cy="5" rx="{a}" ry="{b}" fill="none" stroke="{INK}" stroke-width="9" opacity="0.5"/>'
            f'<ellipse cx="0" cy="0" rx="{a}" ry="{b}" fill="none" stroke="{INK}" stroke-width="8.5"/>'
            f'<ellipse cx="0" cy="0" rx="{a}" ry="{b}" fill="none" stroke="url(#gold-grad)" stroke-width="5.5"/>'
            f'<ellipse cx="0" cy="-1" rx="{a-1}" ry="{b-1}" fill="none" stroke="{GOLD_LT}" stroke-width="1.2" stroke-dasharray="9 6"/>'
            f'</g>'
        )
    # Stippled gleam highlights
    p.append('<circle cx="240" cy="205" r="130" fill="url(#stipple-gold)" opacity="0.32"/>')
    p.append('<rect x="80" y="450" width="320" height="130" fill="url(#stipple-gold)" opacity="0.22"/>')
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 2. norse-jormungandr — Midgard Serpent coiling around storm-tossed ocean waves biting its scaled tail
@scene("norse-jormungandr")
def draw_jormungandr() -> str:
    extra = """
    <linearGradient id="storm-sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#22323D"/>
      <stop offset="55%" stop-color="#4A626B"/>
      <stop offset="100%" stop-color="#A8B4AE"/>
    </linearGradient>
    <linearGradient id="serpent-body" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#1E3534"/>
      <stop offset="45%" stop-color="#4B736C"/>
      <stop offset="80%" stop-color="#9EB09F"/>
      <stop offset="100%" stop-color="#1D2E2E"/>
    </linearGradient>
    """
    p = []
    # Stormy Nordic sky + engraved horizontal lines + diagonal squall rain
    p.append('<rect x="16" y="16" width="448" height="295" fill="url(#storm-sky)"/>')
    p.append(engraved_sky_lines(20, 290, step=4.0, color=INK, opacity=0.38, seed=21))
    # Swirling storm clouds
    p.append(
        f'<path d="M16,120 Q95,70 185,105 T365,88 Q420,82 464,115 L464,16 L16,16 Z" fill="{SLATE_DK}" fill-opacity="0.75" stroke="{INK}" stroke-width="1.5"/>'
    )
    p.append(
        f'<path d="M16,120 Q95,70 185,105 T365,88 Q420,82 464,115 L464,16 L16,16 Z" fill="url(#cross-hatch)" opacity="0.5"/>'
    )
    # Jagged storm lightning bolt in distant sky
    p.append(
        f'<path d="M360,24 L338,95 L356,98 L322,188 L345,126 L326,122 Z" fill="{PARCH}" fill-opacity="0.88" stroke="{INK}" stroke-width="1"/>'
    )

    # Background ocean waves
    p.append(engraved_waves(265, 624, rows=6, seed=22, fill_col=SEA, foam_col=PARCH))

    # Colossal coiling serpent body weaving above and through the waves in a grand vertical loop
    # Back coil arching high against the storm sky
    back_coil = "M68,360 C40,180 140,78 258,92 C378,106 438,225 408,350 C384,450 280,535 168,512"
    p.append(f'<path d="{back_coil}" fill="none" stroke="{INK}" stroke-width="58" stroke-linecap="round"/>')
    p.append(f'<path d="{back_coil}" fill="none" stroke="url(#serpent-body)" stroke-width="50" stroke-linecap="round"/>')
    p.append(f'<path d="{back_coil}" fill="none" stroke="url(#scales-pat)" stroke-width="48" stroke-linecap="round"/>')
    # Dorsal ridge spines along upper arch
    for i in range(18):
        t = i / 17.0
        ang = math.radians(195 - t * 185)
        sx = 236 + 178 * math.cos(ang)
        sy = 265 - 178 * math.sin(ang) * 0.96
        ox = sx + 22 * math.cos(ang)
        oy = sy - 22 * math.sin(ang)
        p.append(
            f'<polygon points="{sx-6:.1f},{sy:.1f} {ox:.1f},{oy:.1f} {sx+6:.1f},{sy:.1f}" '
            f'fill="{PARCH2}" stroke="{INK}" stroke-width="1.3"/>'
        )

    # Mid-foreground breaking wave overlapping the lower-right coil
    p.append(
        f'<path d="M240,390 Q315,325 395,365 Q435,385 464,355 L464,495 L230,495 Z" '
        f'fill="{SLATE}" stroke="{INK}" stroke-width="2"/>'
    )
    p.append(
        f'<path d="M240,390 Q315,325 395,365 Q435,385 464,355 L464,495 L230,495 Z" fill="url(#hatch-diag)" opacity="0.6"/>'
    )
    p.append(
        f'<path d="M255,382 Q318,334 385,366" fill="none" stroke="{PARCH}" stroke-width="2.6" stroke-linecap="round"/>'
    )

    # Serpent neck plunging from left-center to bite its own tapering tail at lower-center-left
    neck = "M76,348 C96,260 198,242 238,312 C268,364 252,445 196,466"
    p.append(f'<path d="{neck}" fill="none" stroke="{INK}" stroke-width="50" stroke-linecap="round"/>')
    p.append(f'<path d="{neck}" fill="none" stroke="url(#serpent-body)" stroke-width="42" stroke-linecap="round"/>')
    p.append(f'<path d="{neck}" fill="none" stroke="url(#scales-pat)" stroke-width="40" stroke-linecap="round"/>')

    # Tapering scaled tail curving up into the jaws
    tail = "M366,536 C295,585 182,576 136,515 C115,488 124,452 152,448"
    p.append(f'<path d="{tail}" fill="none" stroke="{INK}" stroke-width="26" stroke-linecap="round"/>')
    p.append(f'<path d="{tail}" fill="none" stroke="url(#serpent-body)" stroke-width="20" stroke-linecap="round"/>')
    p.append(f'<path d="{tail}" fill="none" stroke="url(#scales-pat)" stroke-width="18" stroke-linecap="round"/>')

    # Fierce engraved serpent head biting its tail (center-lower-left)
    p.append(
        f'<g transform="translate(185,456) rotate(165)">'
        f'<path d="M-12,-24 C14,-30 52,-18 76,-6 L54,2 L74,14 C46,28 8,28 -16,18 Z" fill="{SEA}" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M-12,-24 C14,-30 52,-18 76,-6 L54,2 L74,14 C46,28 8,28 -16,18 Z" fill="url(#scales-pat)" opacity="0.7"/>'
        f'<path d="M-6,-22 L-24,-38 L-4,-12 M-10,16 L-26,30 L-4,10" fill="{PARCH2}" stroke="{INK}" stroke-width="1.6"/>'
        f'<polygon points="34,-11 42,-2 48,-9" fill="{PARCH}" stroke="{INK}" stroke-width="1.1"/>'
        f'<polygon points="48,-8 56,1 62,-6" fill="{PARCH}" stroke="{INK}" stroke-width="1.1"/>'
        f'<polygon points="36,12 44,4 50,12" fill="{PARCH}" stroke="{INK}" stroke-width="1.1"/>'
        f'<ellipse cx="20" cy="-9" rx="6" ry="4" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.4"/>'
        f'<line x1="20" y1="-13" x2="20" y2="-5" stroke="{INK}" stroke-width="1.8"/>'
        f'</g>'
    )

    # Foreground foaming wave crests
    p.append(engraved_waves(548, 624, rows=2, seed=25, fill_col=SLATE_DK, foam_col=PARCH))
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


# 3. norse-midgard — Bird's-eye antique cosmographical map of Midgard encircled by ocean waves, fjords, and mountain palisade
@scene("norse-midgard")
def draw_midgard() -> str:
    extra = """
    <radialGradient id="map-sea" cx="50%" cy="50%" r="60%">
      <stop offset="0%" stop-color="#DCE4DC"/>
      <stop offset="55%" stop-color="#8FA6A2"/>
      <stop offset="100%" stop-color="#3C585C"/>
    </radialGradient>
    <radialGradient id="map-land" cx="48%" cy="46%" r="50%">
      <stop offset="0%" stop-color="#EFE1BE"/>
      <stop offset="70%" stop-color="#C9BA8F"/>
      <stop offset="100%" stop-color="#8A8B64"/>
    </radialGradient>
    """
    p = []
    # Antique cartographic sea background
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#map-sea)"/>')
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#hatch-h)" opacity="0.45"/>')

    # Rhumb lines radiating from two cartographic compass roses (authentic Carta Marina look)
    for rx, ry in [(78, 92), (402, 548)]:
        for deg in range(0, 360, 15):
            rad = math.radians(deg)
            p.append(
                f'<line x1="{rx}" y1="{ry}" x2="{rx + 520*math.cos(rad):.1f}" y2="{ry + 520*math.sin(rad):.1f}" '
                f'stroke="{INK}" stroke-width="0.6" stroke-opacity="0.24"/>'
            )

    # Engraved ocean wave ripples encircling the landmass
    rng = random.Random(31)
    for _ in range(95):
        wx = rng.uniform(28, 436)
        wy = rng.uniform(32, 608)
        dist = math.hypot((wx - 240) / 160, (wy - 320) / 210)
        if dist > 0.92:
            p.append(
                f'<path d="M{wx:.1f},{wy:.1f} q6,-4 12,0 t12,0" fill="none" stroke="{INK}" stroke-width="1.15" stroke-opacity="0.62"/>'
            )

    # Outer concentric shoreline ripples
    island_path = (
        "M240,126 C295,124 338,154 364,198 C382,228 362,250 388,284 "
        "C408,312 394,378 368,424 C346,464 318,452 296,492 C272,530 218,528 184,504 "
        "C152,482 146,448 112,422 C84,400 84,344 102,306 C116,276 86,252 104,212 "
        "C124,166 178,128 240,126 Z"
    )
    # Waterline echo rings
    for sc, op in [(1.10, 0.32), (1.05, 0.52)]:
        p.append(
            f'<g transform="translate(240,320) scale({sc}) translate(-240,-320)">'
            f'<path d="{island_path}" fill="none" stroke="{INK}" stroke-width="1.1" stroke-dasharray="6 3" opacity="{op}"/>'
            f'</g>'
        )
    # Main Midgard continent with deep carved fjords
    p.append(f'<path d="{island_path}" fill="url(#map-land)" stroke="{INK}" stroke-width="2.4"/>')
    p.append(f'<path d="{island_path}" fill="url(#stipple-dark)" opacity="0.28"/>')

    # Deep engraved fjords cutting into the coast
    fjords = [
        "M104,212 Q144,232 162,258 Q142,262 102,248 Z",
        "M388,284 Q342,292 318,312 Q342,324 384,326 Z",
        "M184,504 Q202,462 214,438 Q226,460 222,516 Z",
        "M332,162 Q302,196 292,216 Q314,208 348,180 Z",
    ]
    for fj in fjords:
        p.append(f'<path d="{fj}" fill="#6E8E8B" stroke="{INK}" stroke-width="1.4"/>')

    # Encircling mountain palisade (Ymir's eyebrows) rendered as antique molehill/crag peaks
    palisade_pts = []
    for i in range(28):
        ang = math.radians(i * (360 / 28))
        px = 240 + 108 * math.cos(ang) + rng.uniform(-6, 6)
        py = 320 + 142 * math.sin(ang) + rng.uniform(-6, 6)
        palisade_pts.append((px, py))
    for px, py in sorted(palisade_pts, key=lambda pt: pt[1]):
        h = rng.uniform(14, 22)
        w = rng.uniform(13, 20)
        p.append(
            f'<path d="M{px-w:.1f},{py:.1f} L{px:.1f},{py-h:.1f} L{px+w:.1f},{py:.1f} Z" fill="{PARCH2}" stroke="{INK}" stroke-width="1.4"/>'
            f'<path d="M{px:.1f},{py-h:.1f} L{px+w:.1f},{py:.1f} L{px+w*0.15:.1f},{py:.1f} Z" fill="{INK2}" fill-opacity="0.45"/>'
        )

    # Winding inland rivers & central settlement with tiny engraved timber halls & pine clusters
    p.append(
        f'<path d="M238,240 Q255,285 232,325 T245,408" fill="none" stroke="{SEA}" stroke-width="3.2"/>'
        f'<path d="M185,295 Q214,312 234,322" fill="none" stroke="{SEA}" stroke-width="2.2"/>'
    )
    # Miniature engraved pine groves
    for tx, ty in [(188, 265), (196, 272), (178, 276), (284, 274), (294, 282), (276, 368), (288, 376), (194, 372), (204, 380)]:
        p.append(
            f'<path d="M{tx},{ty-11} L{tx-5},{ty} L{tx+5},{ty} Z" fill="{MOSS}" stroke="{INK}" stroke-width="1.0"/>'
            f'<line x1="{tx}" y1="{ty}" x2="{tx}" y2="{ty+4}" stroke="{INK}" stroke-width="1.1"/>'
        )
    # Central Midgard citadel / longhouse cluster
    p.append(
        f'<g transform="translate(238,318)">'
        f'<polygon points="-24,6 0,-12 24,6 24,18 -24,18" fill="{EMBER}" fill-opacity="0.85" stroke="{INK}" stroke-width="1.6"/>'
        f'<rect x="-18" y="6" width="36" height="12" fill="{PARCH}" stroke="{INK}" stroke-width="1.3"/>'
        f'<path d="M-28,18 L28,18 M-12,18 L-12,10 L-6,10 L-6,18" stroke="{INK}" stroke-width="1.3" fill="none"/>'
        f'</g>'
    )

    # Ornate 8-point engraved compass rose in upper-left corner
    p.append(
        f'<g transform="translate(78,92)">'
        f'<circle cx="0" cy="0" r="32" fill="{PARCH}" fill-opacity="0.85" stroke="{INK}" stroke-width="1.6"/>'
        f'<circle cx="0" cy="0" r="27" fill="none" stroke="{INK}" stroke-width="0.9" stroke-dasharray="3 2"/>'
        f'<polygon points="0,-29 6,-6 29,0 6,6 0,29 -6,6 -29,0 -6,-6" fill="{GOLD}" stroke="{INK}" stroke-width="1.2"/>'
        f'<polygon points="0,-29 0,0 6,-6" fill="{INK}"/>'
        f'<polygon points="29,0 0,0 6,6" fill="{INK}"/>'
        f'<polygon points="0,29 0,0 -6,6" fill="{INK}"/>'
        f'<polygon points="-29,0 0,0 -6,-6" fill="{INK}"/>'
        f'<circle cx="0" cy="0" r="4" fill="{PARCH}" stroke="{INK}" stroke-width="1.2"/>'
        f'</g>'
    )
    # Cartographic sea-serpent & Viking knarr ship vignettes in outer ocean
    p.append(
        f'<g transform="translate(384,120)">'
        f'<path d="M-26,6 Q0,18 26,6 L20,-2 L-20,-2 Z" fill="{INK2}" stroke="{INK}" stroke-width="1.4"/>'
        f'<line x1="0" y1="-2" x2="0" y2="-28" stroke="{INK}" stroke-width="1.6"/>'
        f'<path d="M0,-26 Q18,-18 16,-4 Q0,-8 -14,-4 Q-16,-18 0,-26 Z" fill="{PARCH}" stroke="{INK}" stroke-width="1.3"/>'
        f'<path d="M-6,-22 L-6,-6 M6,-22 L6,-6" stroke="{EMBER}" stroke-width="1.5"/>'
        f'</g>'
    )
    # Antique scroll cartouche at lower right
    p.append(
        f'<g transform="translate(375,556)">'
        f'<path d="M-54,-18 Q0,-26 54,-18 Q62,0 54,18 Q0,26 -54,18 Q-62,0 -54,-18 Z" fill="{PARCH}" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M-46,-12 Q0,-18 46,-12 M-46,12 Q0,18 46,12" fill="none" stroke="{INK}" stroke-width="0.9"/>'
        f'<text x="0" y="5" text-anchor="middle" font-family="Georgia,serif" font-size="13" font-weight="bold" letter-spacing="2" fill="{INK}">MIÐGARÐR</text>'
        f'</g>'
    )
    return wrap_plate("\n".join(p), border_variant=2, extra_defs=extra)


# 4. norse-odin-eye — Close-up of a luminous single eye resting on dark rippled spring-water surrounded by gnarled Yggdrasil roots
@scene("norse-odin-eye")
def draw_odin_eye() -> str:
    extra = """
    <radialGradient id="pool-bg" cx="50%" cy="50%" r="58%">
      <stop offset="0%" stop-color="#33515E"/>
      <stop offset="38%" stop-color="#192A33"/>
      <stop offset="85%" stop-color="#0E171D"/>
      <stop offset="100%" stop-color="#090D10"/>
    </radialGradient>
    <radialGradient id="eye-glow" cx="50%" cy="50%" r="36%">
      <stop offset="0%" stop-color="#F8ECC4" stop-opacity="0.95"/>
      <stop offset="45%" stop-color="#A8CED8" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#1A2C36" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="iris-grad" cx="46%" cy="44%" r="55%">
      <stop offset="0%" stop-color="#F7E5A8"/>
      <stop offset="38%" stop-color="#7BA7B8"/>
      <stop offset="80%" stop-color="#274657"/>
      <stop offset="100%" stop-color="#111D24"/>
    </radialGradient>
    """
    p = []
    # Deep dark spring-water filling full 480x640 plate
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#pool-bg)"/>')
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#cross-hatch-heavy)" opacity="0.42"/>')
    p.append('<ellipse cx="240" cy="322" rx="190" ry="220" fill="url(#eye-glow)"/>')

    # Concentric rippled spring-water rings radiating from the eye
    for i, (rx, ry, op) in enumerate([
        (106, 76, 0.85), (138, 102, 0.72), (172, 134, 0.58),
        (208, 170, 0.45), (246, 212, 0.35), (288, 258, 0.25),
    ]):
        dash = f"{18 + i*5} {8 + i*2} {34 + i*3} {10}"
        p.append(
            f'<ellipse cx="240" cy="322" rx="{rx}" ry="{ry}" fill="none" stroke="{ICE_LT}" '
            f'stroke-width="{1.8 - i*0.18:.2f}" stroke-opacity="{op}" stroke-dasharray="{dash}"/>'
        )
        p.append(
            f'<ellipse cx="240" cy="325" rx="{rx}" ry="{ry}" fill="none" stroke="{INK}" '
            f'stroke-width="1.3" stroke-opacity="0.55" stroke-dasharray="{dash}"/>'
        )

    # Luminous single eye resting on the dark spring-water (angled organically, finely engraved)
    p.append('<g transform="translate(240,322) rotate(-5)">')
    # Soft watery halo shadow
    p.append(f'<path d="M-108,0 Q-50,-64 0,-64 Q50,-64 108,0 Q50,64 0,64 Q-50,64 -108,0 Z" fill="{INK}" opacity="0.55" transform="translate(0,5)"/>')
    # Sclera in warm parchment-ivory with subtle engraved shadow veins
    p.append(f'<path d="M-102,0 Q-46,-56 0,-56 Q46,-56 102,0 Q46,56 0,56 Q-46,56 -102,0 Z" fill="{PARCH}" stroke="{INK}" stroke-width="3.2"/>')
    p.append(f'<path d="M-92,0 Q-42,-46 0,-46 Q42,-46 92,0" fill="none" stroke="{INK}" stroke-width="1.3" opacity="0.55"/>')
    p.append(f'<path d="M-92,0 Q-42,46 0,46 Q42,46 92,0" fill="none" stroke="{INK}" stroke-width="1.1" opacity="0.45"/>')
    # Intricate engraved iris with radial fiber lines
    p.append(f'<circle cx="0" cy="0" r="42" fill="url(#iris-grad)" stroke="{INK}" stroke-width="2.6"/>')
    for deg in range(0, 360, 8):
        rad = math.radians(deg)
        r1 = 16 if deg % 16 == 0 else 20
        r2 = 40
        p.append(
            f'<line x1="{r1*math.cos(rad):.1f}" y1="{r1*math.sin(rad):.1f}" '
            f'x2="{r2*math.cos(rad):.1f}" y2="{r2*math.sin(rad):.1f}" '
            f'stroke="{INK}" stroke-width="0.95" stroke-opacity="0.65"/>'
        )
    # Deep pupil + luminous star-reflection glints
    p.append(f'<circle cx="0" cy="0" r="17" fill="{INK}"/>')
    p.append(f'<circle cx="-11" cy="-12" r="7.5" fill="#FFFDF4"/>')
    p.append(f'<circle cx="14" cy="11" r="3.2" fill="{GOLD_LT}" opacity="0.85"/>')
    # Subtle water meniscus ripple crossing the lower rim of the eye
    p.append(f'<path d="M-118,22 Q-40,34 0,28 T118,24" fill="none" stroke="{ICE_LT}" stroke-width="1.6" stroke-opacity="0.72"/>')
    p.append('</g>')

    # Massive gnarled Yggdrasil roots encroaching organically from all four edges
    roots = [
        "M16,16 C85,48 118,124 88,205 C72,248 44,275 16,305 L16,16 Z",
        "M464,16 C392,42 356,112 396,196 C418,242 444,264 464,292 L464,16 Z",
        "M16,624 C74,562 112,504 92,438 C76,385 48,378 16,356 L16,624 Z",
        "M464,624 C398,572 364,518 390,446 C410,390 436,382 464,358 L464,624 Z",
    ]
    for rpath in roots:
        p.append(f'<path d="{rpath}" fill="#4A3A2C" stroke="{INK}" stroke-width="2.4"/>')
        p.append(f'<path d="{rpath}" fill="url(#wood-bark)" opacity="0.9"/>')
    # Reaching sinuous root tendrils curving around the pool
    tendrils = [
        ("M64,16 C92,88 158,136 226,112 C258,100 286,72 308,16", 16),
        ("M420,16 C388,96 346,158 294,178", 12),
        ("M16,422 C76,438 118,488 164,544 C190,576 205,602 214,624", 15),
        ("M464,458 C402,482 356,522 316,568 C295,592 280,610 272,624", 14),
        ("M16,248 C68,236 108,214 134,186", 9),
        ("M464,254 C412,242 374,218 346,188", 9),
    ]
    for td, sw in tendrils:
        p.append(f'<path d="{td}" fill="none" stroke="{INK}" stroke-width="{sw+4}" stroke-linecap="round"/>')
        p.append(f'<path d="{td}" fill="none" stroke="#6E5742" stroke-width="{sw}" stroke-linecap="round"/>')
        p.append(f'<path d="{td}" fill="none" stroke="{PARCH2}" stroke-width="1.6" stroke-opacity="0.55" stroke-dasharray="14 8"/>')

    # Floating engraved ash leaves on the water surface
    for lx, ly, rot in [(124, 242, 28), (358, 256, -34), (138, 434, -22), (344, 422, 42)]:
        p.append(
            f'<g transform="translate({lx},{ly}) rotate({rot})">'
            f'<path d="M-12,0 Q0,-6 12,0 Q0,6 -12,0 Z" fill="{MOSS_LT}" stroke="{INK}" stroke-width="1.2"/>'
            f'<line x1="-10" y1="0" x2="10" y2="0" stroke="{INK}" stroke-width="0.8"/>'
            f'</g>'
        )
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 5. norse-ragnarok — Twilight sky split by Surtr's flame and rising dark tide engulfing shattered cliff pillars
@scene("norse-ragnarok")
def draw_ragnarok() -> str:
    extra = """
    <linearGradient id="rag-twilight" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#1E1826"/>
      <stop offset="48%" stop-color="#4A2930"/>
      <stop offset="100%" stop-color="#B84B28"/>
    </linearGradient>
    <linearGradient id="surtr-flame" x1="100%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#FFF2B8"/>
      <stop offset="35%" stop-color="#E88438"/>
      <stop offset="72%" stop-color="#A82F1E"/>
      <stop offset="100%" stop-color="#2B1418"/>
    </linearGradient>
    """
    p = []
    # Shattered twilight sky
    p.append('<rect x="16" y="16" width="448" height="420" fill="url(#rag-twilight)"/>')
    p.append(engraved_sky_lines(20, 380, step=4.2, color=INK, opacity=0.42, seed=51))

    # Dramatic diagonal rift of Surtr's flame tearing open the upper-right sky
    p.append(
        f'<path d="M188,16 L464,16 L464,340 Q385,270 330,295 Q285,220 228,238 Q210,135 152,126 Z" '
        f'fill="url(#surtr-flame)" stroke="{INK}" stroke-width="2.2"/>'
    )
    # Tongues of woodcut engraved fire & white-hot core lines
    for i in range(9):
        x0 = 215 + i * 28
        y0 = 16 + (i % 3) * 14
        p.append(
            f'<path d="M{x0},{y0} Q{x0-25},{y0+95} {x0-58},{y0+185} Q{x0-10},{y0+125} {x0+14},{y0+165}" '
            f'fill="none" stroke="{GOLD_LT}" stroke-width="2.2" stroke-opacity="0.72"/>'
        )
    # Falling stars & ash embers
    p.append(engraved_stars(28, 24, 240, seed=52, color=GOLD_LT))

    # Shattered basalt cliff pillars cracking & toppling in midground
    pillars = [
        ("M38,440 L52,215 L96,205 L112,440 Z", "M76,209 L96,205 L112,440 L82,440 Z"),
        ("M124,450 L146,272 L182,286 L176,450 Z", "M162,278 L182,286 L176,450 L158,450 Z"),
        ("M356,435 L382,192 L434,210 L446,435 Z", "M408,201 L434,210 L446,435 L412,435 Z"),
        ("M282,448 L302,308 L342,324 L338,448 Z", "M320,315 L342,324 L338,448 L318,448 Z"),
    ]
    for main_p, shade_p in pillars:
        p.append(f'<path d="{main_p}" fill="#4A3F3A" stroke="{INK}" stroke-width="2.2"/>')
        p.append(f'<path d="{shade_p}" fill="{INK2}" fill-opacity="0.78"/>')
        p.append(f'<path d="{main_p}" fill="url(#cross-hatch)" opacity="0.65"/>')
    # Falling fractured boulder blocks in mid-air
    for bx, by, rot in [(132, 232, -24), (218, 294, 38), (336, 256, -18), (264, 242, 16)]:
        p.append(
            f'<polygon points="-14,-10 12,-14 18,6 -4,14 -16,4" transform="translate({bx},{by}) rotate({rot})" '
            f'fill="#3D322E" stroke="{INK}" stroke-width="1.8"/>'
        )
    # Glowing lava cracks splitting the cliff base
    p.append(
        f'<path d="M72,265 L86,315 L76,368 M404,230 L392,295 L412,355" fill="none" stroke="{EMBER_LT}" stroke-width="2.0"/>'
    )

    # Monstrous rising dark tide sweeping up from lower-left to engulf the cliffs
    p.append(
        f'<path d="M16,320 Q92,275 168,332 Q212,366 196,422 Q280,378 368,412 Q420,432 464,395 L464,624 L16,624 Z" '
        f'fill="{SLATE_DK}" stroke="{INK}" stroke-width="2.6"/>'
    )
    p.append(
        f'<path d="M16,320 Q92,275 168,332 Q212,366 196,422 Q280,378 368,412 Q420,432 464,395 L464,624 L16,624 Z" '
        f'fill="url(#cross-hatch-heavy)" opacity="0.58"/>'
    )
    # Curling white woodcut foam talons on the towering tidal crest
    p.append(
        f'<path d="M24,322 Q94,280 166,334 Q194,356 184,388" fill="none" stroke="{PARCH}" stroke-width="3.2" stroke-linecap="round"/>'
        f'<path d="M48,342 Q108,308 160,352" fill="none" stroke="{PARCH2}" stroke-width="1.8" stroke-linecap="round"/>'
        f'<path d="M214,412 Q292,380 374,414" fill="none" stroke="{PARCH}" stroke-width="2.6" stroke-linecap="round"/>'
    )
    p.append(engraved_waves(456, 624, rows=4, seed=55, fill_col="#121B22", foam_col=PARCH2))
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


# 6. norse-hati — Fierce silver-furred wolf leaping upward through night clouds toward a cratered crescent moon
@scene("norse-hati")
def draw_hati() -> str:
    extra = """
    <linearGradient id="night-sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#111926"/>
      <stop offset="55%" stop-color="#223346"/>
      <stop offset="100%" stop-color="#3C5264"/>
    </linearGradient>
    <radialGradient id="moon-halo" cx="30%" cy="22%" r="36%">
      <stop offset="0%" stop-color="#F6F0DC" stop-opacity="0.72"/>
      <stop offset="50%" stop-color="#9BB4C4" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#152130" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Deep night sky + horizontal engraving lines with halo around the moon
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#night-sky)"/>')
    p.append('<rect x="16" y="16" width="448" height="460" fill="url(#moon-halo)"/>')
    p.append(engraved_sky_lines(20, 480, step=4.0, color=INK, opacity=0.45, seed=61, gap_circle=(142, 138, 76)))
    p.append(engraved_stars(42, 24, 340, seed=62, color=PARCH))

    # Cratered crescent moon in upper-left
    p.append(
        f'<g transform="translate(142,138)">'
        f'<circle cx="0" cy="0" r="62" fill="#2A3C4C" fill-opacity="0.45" stroke="{PARCH2}" stroke-width="0.9" stroke-dasharray="3 3"/>'
        f'<path d="M22,-58 A62,62 0 1,0 22,58 A48,54 0 1,1 22,-58 Z" fill="{PARCH}" stroke="{INK}" stroke-width="2.2"/>'
        f'<circle cx="-26" cy="-16" r="8" fill="{PARCH3}" fill-opacity="0.55" stroke="{INK}" stroke-width="1"/>'
        f'<circle cx="-38" cy="14" r="11" fill="{PARCH3}" fill-opacity="0.5" stroke="{INK}" stroke-width="1"/>'
        f'<circle cx="-14" cy="30" r="6" fill="{PARCH3}" fill-opacity="0.55" stroke="{INK}" stroke-width="0.9"/>'
        f'<circle cx="-18" cy="-36" r="5" fill="{PARCH3}" fill-opacity="0.5" stroke="{INK}" stroke-width="0.9"/>'
        f'</g>'
    )

    # Billowing pale night clouds sweeping diagonally across the middle
    clouds = [
        "M16,320 Q72,272 146,296 Q192,256 268,284 Q346,248 418,286 L464,274 L464,410 L16,410 Z",
        "M16,418 Q98,374 188,402 Q278,360 368,392 Q422,376 464,398 L464,510 L16,510 Z",
    ]
    for idx, cl in enumerate(clouds):
        col = "#C8D3D8" if idx == 0 else "#9AAEB8"
        p.append(f'<path d="{cl}" fill="{col}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.8"/>')
        p.append(f'<path d="{cl}" fill="url(#hatch-h)" opacity="0.42"/>')

    # Fierce silver-furred wolf (Hati) leaping diagonally UP-LEFT toward the crescent moon
    p.append('<g transform="translate(274,344) rotate(-30)">')
    # Flowing plumed silver tail
    p.append(
        f'<path d="M88,6 C132,2 168,-12 198,-36 C188,-2 158,28 112,32 C98,32 88,22 88,6 Z" fill="#D4DCE0" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M104,16 C140,14 166,2 186,-16 M108,24 C140,22 162,12 178,-4" fill="none" stroke="{INK}" stroke-width="1.2" stroke-opacity="0.6"/>'
    )
    # Muscular thrusting hind legs with curved haunches & paws
    p.append(
        f'<path d="M46,12 C62,38 78,66 108,82 C116,86 122,82 118,74 C98,58 88,36 78,12 Z" fill="#AEBAC2" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M64,6 C86,32 108,52 144,58 C152,60 156,52 148,46 C122,36 104,20 88,2 Z" fill="#E2E8EC" stroke="{INK}" stroke-width="2.2"/>'
    )
    # Lithe arched leaping wolf torso with ribcage & fur hatching
    p.append(
        f'<path d="M-78,-14 C-46,-46 18,-44 86,-14 C102,-6 100,16 84,22 C44,18 4,14 -34,26 C-62,34 -86,12 -78,-14 Z" '
        f'fill="#E8EDF0" stroke="{INK}" stroke-width="2.5"/>'
        f'<path d="M-66,12 C-22,2 34,4 88,12 L84,22 C44,18 4,14 -34,26 C-54,30 -68,22 -66,12 Z" fill="#95A4AE" fill-opacity="0.72"/>'
        f'<path d="M-78,-14 C-46,-46 18,-44 86,-14 C102,-6 100,16 84,22 C44,18 4,14 -34,26 C-62,34 -86,12 -78,-14 Z" fill="url(#hatch-diag)" opacity="0.45"/>'
    )
    # Graceful extended forelegs reaching toward the moon
    p.append(
        f'<path d="M-48,14 C-74,36 -104,48 -134,42 C-142,40 -142,50 -132,54 C-98,62 -66,46 -38,24 Z" fill="#C4CED4" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M-60,4 C-92,16 -122,12 -148,-6 C-156,-10 -158,0 -148,8 C-118,28 -84,28 -52,16 Z" fill="#EFF3F5" stroke="{INK}" stroke-width="2.2"/>'
    )
    # Sculpted wolf head, pointed ears, shaggy ruff & open howling jaws
    p.append(
        f'<path d="M-76,-16 C-88,-32 -98,-46 -108,-48 C-102,-32 -102,-20 -114,-16 L-148,-10 C-152,-4 -146,2 -136,2 L-112,2 '
        f'L-136,16 C-138,22 -130,24 -120,20 L-88,12 C-74,16 -60,12 -52,-4 C-56,-16 -66,-22 -76,-16 Z" '
        f'fill="#E8EDF0" stroke="{INK}" stroke-width="2.3"/>'
        f'<path d="M-86,-22 L-92,-52 L-72,-28" fill="#D5DEE3" stroke="{INK}" stroke-width="1.9"/>'
        f'<polygon points="-138,2 -132,9 -128,2" fill="#FFFFFF" stroke="{INK}" stroke-width="0.8"/>'
        f'<polygon points="-126,12 -121,6 -117,12" fill="#FFFFFF" stroke="{INK}" stroke-width="0.8"/>'
        f'<circle cx="-104" cy="-12" r="3.4" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.2"/>'
    )
    p.append('</g>')

    # Dark silhouetted northern spruce forest & crags along bottom edge
    p.append(f'<path d="M16,538 Q120,496 238,524 T464,506 L464,624 L16,624 Z" fill="{INK}" />')
    rng = random.Random(66)
    for tx in range(24, 460, 18):
        th = rng.uniform(34, 72)
        by = 532 + rng.uniform(-16, 18)
        p.append(
            f'<path d="M{tx},{by-th:.1f} L{tx-11},{by:.1f} L{tx+11},{by:.1f} Z" fill="{INK}" stroke="{ICE_LT}" stroke-width="0.5" stroke-opacity="0.35"/>'
        )
    return wrap_plate("\n".join(p), border_variant=2, extra_defs=extra)


# 7. norse-skoll — Ferocious dark wolf lunging across a fiery horizon toward a radiant engraved sun-chariot wheel
@scene("norse-skoll")
def draw_skoll() -> str:
    extra = """
    <linearGradient id="fiery-sky" x1="0%" y1="100%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#8A2B1A"/>
      <stop offset="42%" stop-color="#D46B34"/>
      <stop offset="78%" stop-color="#F2C872"/>
      <stop offset="100%" stop-color="#F9E9B8"/>
    </linearGradient>
    <radialGradient id="sun-blaze" cx="76%" cy="26%" r="44%">
      <stop offset="0%" stop-color="#FFF9DC" stop-opacity="1"/>
      <stop offset="40%" stop-color="#F2C25E" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#B24327" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Blazing fiery amber/parchment sky (warm horizontal engraving)
    p.append('<rect x="16" y="16" width="448" height="465" fill="url(#fiery-sky)"/>')
    p.append('<rect x="16" y="16" width="448" height="465" fill="url(#sun-blaze)"/>')
    p.append(engraved_sky_lines(20, 440, step=4.5, color=EMBER, opacity=0.35, seed=71, gap_circle=(352, 168, 86)))

    # Radiant engraved sun-chariot wheel (Sól's chariot) at upper-right
    sx, sy = 352, 168
    for deg in range(0, 360, 12):
        rad = math.radians(deg)
        r1 = 76
        r2 = 162 if deg % 24 == 0 else 124
        p.append(
            f'<line x1="{sx + r1*math.cos(rad):.1f}" y1="{sy + r1*math.sin(rad):.1f}" '
            f'x2="{sx + r2*math.cos(rad):.1f}" y2="{sy + r2*math.sin(rad):.1f}" '
            f'stroke="{INK}" stroke-width="1.35" stroke-opacity="0.62"/>'
        )
    p.append(f'<circle cx="{sx}" cy="{sy}" r="70" fill="#FFF4CC" stroke="{INK}" stroke-width="2.6"/>')
    p.append(f'<circle cx="{sx}" cy="{sy}" r="58" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.2"/>')
    p.append(f'<circle cx="{sx}" cy="{sy}" r="48" fill="#FBE8AE" stroke="{INK}" stroke-width="1.6"/>')
    # 8 carved chariot wheel spokes
    for deg in range(0, 360, 45):
        rad = math.radians(deg)
        p.append(
            f'<line x1="{sx}" y1="{sy}" x2="{sx + 48*math.cos(rad):.1f}" y2="{sy + 48*math.sin(rad):.1f}" '
            f'stroke="{INK}" stroke-width="4.2"/>'
            f'<line x1="{sx}" y1="{sy}" x2="{sx + 48*math.cos(rad):.1f}" y2="{sy + 48*math.sin(rad):.1f}" '
            f'stroke="{GOLD_LT}" stroke-width="1.4"/>'
        )
    p.append(f'<circle cx="{sx}" cy="{sy}" r="14" fill="{EMBER}" stroke="{INK}" stroke-width="2.2"/>')
    p.append(f'<circle cx="{sx}" cy="{sy}" r="5" fill="{GOLD_LT}"/>')

    # Distant burning mountain ridge across the horizon
    p.append(
        engraved_mountain_range(
            [(16, 468), (88, 398), (154, 434), (242, 372), (324, 426), (404, 384), (464, 444)],
            base_y=624,
            lit_col="#C67B48",
            shade_col="#4E261E",
            hatch="url(#cross-hatch)",
        )
    )

    # Craggy foreground rock promontory rising from lower-left
    p.append(
        f'<path d="M16,442 L138,468 L224,524 L318,548 L464,536 L464,624 L16,624 Z" fill="#2A1D19" stroke="{INK}" stroke-width="2.4"/>'
    )
    p.append(
        f'<path d="M16,442 L138,468 L224,524 L318,548 L464,536 L464,624 L16,624 Z" fill="url(#cross-hatch-heavy)" opacity="0.65"/>'
    )

    # Ferocious dark charcoal wolf (Sköll) lunging horizontally RIGHT across the fiery horizon
    p.append('<g transform="translate(208,376) rotate(-14)">')
    # Whipping dark bushy tail with ember rim-light
    p.append(
        f'<path d="M-92,4 C-136,8 -174,-4 -198,-26 C-182,8 -150,32 -102,28 C-90,26 -86,14 -92,4 Z" fill="{INK}" stroke="{EMBER_LT}" stroke-width="1.4"/>'
    )
    # Powerful curved hind legs thrusting off the dark crag
    p.append(
        f'<path d="M-54,14 C-78,42 -96,74 -128,96 C-136,102 -128,110 -118,104 C-86,84 -62,52 -42,24 Z" fill="{INK2}" stroke="{EMBER_LT}" stroke-width="1.2"/>'
        f'<path d="M-38,16 C-52,52 -66,86 -88,112 C-94,118 -84,124 -76,116 C-52,90 -36,54 -22,22 Z" fill="{INK}" stroke="{GOLD_LT}" stroke-width="1.1"/>'
    )
    # Muscular arched charcoal wolf torso with golden-amber fiery rim highlights
    p.append(
        f'<path d="M-92,-4 C-44,-42 32,-44 86,-16 C102,-6 98,18 78,26 C32,20 -18,22 -64,30 C-88,28 -102,10 -92,-4 Z" '
        f'fill="{INK}" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M-84,-10 C-42,-38 22,-42 82,-18" fill="none" stroke="{GOLD_LT}" stroke-width="2.4" stroke-linecap="round"/>'
        f'<path d="M-64,4 Q0,0 64,6 M-48,14 Q6,10 52,16" fill="none" stroke="{EMBER}" stroke-width="1.5" stroke-opacity="0.72"/>'
    )
    # Sinewy lunging forelegs reaching right toward the sun-chariot wheel
    p.append(
        f'<path d="M56,12 C88,26 122,28 156,12 C164,8 168,18 158,26 C122,44 84,38 48,22 Z" fill="{INK}" stroke="{EMBER_LT}" stroke-width="1.2"/>'
        f'<path d="M64,2 C98,6 132,-6 164,-28 C172,-32 174,-22 164,-14 C132,12 96,18 58,14 Z" fill="{INK2}" stroke="{GOLD_LT}" stroke-width="1.2"/>'
    )
    # Fierce sculpted wolf head lunging right with pointed ears, fiery eye & white fangs
    p.append(
        f'<path d="M74,-18 C88,-34 98,-46 108,-48 C104,-32 106,-20 118,-16 L154,-8 C156,-2 150,4 140,4 L116,4 '
        f'L142,18 C144,24 134,28 124,22 L90,14 C76,18 62,12 56,-4 C60,-16 66,-22 74,-18 Z" '
        f'fill="{INK}" stroke="{GOLD_LT}" stroke-width="1.5"/>'
        f'<path d="M84,-24 L92,-52 L72,-28" fill="{INK2}" stroke="{GOLD_LT}" stroke-width="1.2"/>'
        f'<polygon points="142,4 136,11 132,4" fill="{PARCH}" stroke="{INK}" stroke-width="0.7"/>'
        f'<polygon points="130,14 125,8 121,14" fill="{PARCH}" stroke="{INK}" stroke-width="0.7"/>'
        f'<circle cx="106" cy="-12" r="4.0" fill="{EMBER_LT}" stroke="{GOLD_LT}" stroke-width="1.1"/>'
    )
    p.append('</g>')
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 8. norse-loki — Cloaked trickster profile framed by flickering hearth-flames, intertwined salmon/fly/serpent motifs
@scene("norse-loki")
def draw_loki() -> str:
    extra = """
    <radialGradient id="hearth-glow" cx="56%" cy="54%" r="54%">
      <stop offset="0%" stop-color="#F7DA88" stop-opacity="0.92"/>
      <stop offset="42%" stop-color="#C9582B" stop-opacity="0.72"/>
      <stop offset="78%" stop-color="#4A1E1B" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#1A1214" stop-opacity="1"/>
    </radialGradient>
    """
    p = []
    # Warm chiaroscuro hearth backdrop
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#hearth-glow)"/>')
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#cross-hatch)" opacity="0.45"/>')

    # Flickering woodcut hearth-flames rising around the edges and behind the profile
    flames = [
        ("M32,624 C20,480 82,400 58,280 C96,340 124,265 112,178 C156,265 144,375 186,445 L186,624 Z", EMBER),
        ("M448,624 C458,470 398,370 426,245 C378,318 352,228 372,140 C320,235 332,355 296,435 L296,624 Z", EMBER),
        ("M72,624 C84,505 138,448 122,352 C164,412 192,380 202,485 L202,624 Z", EMBER_LT),
        ("M408,624 C394,495 344,432 362,334 C318,396 292,374 282,480 L282,624 Z", EMBER_LT),
    ]
    for fpath, col in flames:
        p.append(f'<path d="{fpath}" fill="{col}" fill-opacity="0.76" stroke="{INK}" stroke-width="1.8"/>')
        p.append(f'<path d="{fpath}" fill="url(#hatch-v)" opacity="0.38"/>')

    # Intertwined coiled serpent motif in the upper smoke (left-to-right arch)
    serp = "M68,142 C108,58 218,38 286,78 C346,112 396,86 426,48"
    p.append(f'<path d="{serp}" fill="none" stroke="{INK}" stroke-width="20" stroke-linecap="round"/>')
    p.append(f'<path d="{serp}" fill="none" stroke="{MOSS_LT}" stroke-width="14" stroke-linecap="round"/>')
    p.append(f'<path d="{serp}" fill="none" stroke="url(#scales-pat)" stroke-width="13" stroke-linecap="round"/>')
    # Serpent head poised upper-left
    p.append(
        f'<path d="M68,142 L44,158 L62,162 L48,176 L76,154 Z" fill="{MOSS_LT}" stroke="{INK}" stroke-width="1.6"/>'
    )

    # Sculpted 19th-c. woodcut hooded/cloaked trickster in sharp side profile (facing right)
    # Billowing dark engraved cloak & high collar
    p.append(
        f'<path d="M92,624 C104,495 132,398 178,348 L272,348 C326,396 356,498 372,624 Z" '
        f'fill="#22191A" stroke="{INK}" stroke-width="2.6"/>'
    )
    p.append(
        f'<path d="M92,624 C104,495 132,398 178,348 L272,348 C326,396 356,498 372,624 Z" fill="url(#cross-hatch-heavy)" opacity="0.58"/>'
    )
    # Cloak drapery highlight folds
    p.append(
        f'<path d="M168,364 C156,445 144,530 132,620 M214,370 C216,458 220,542 224,620 M278,366 C296,448 318,532 332,620" '
        f'fill="none" stroke="{GOLD_LT}" stroke-width="1.4" stroke-opacity="0.48"/>'
    )
    # Ornate bronze Norse cloak brooch at collarbone
    p.append(
        f'<ellipse cx="234" cy="396" rx="22" ry="15" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2"/>'
        f'<circle cx="234" cy="396" r="6" fill="{EMBER}" stroke="{INK}" stroke-width="1.2"/>'
    )
    # Deep pointed traveler's hood sweeping back
    p.append(
        f'<path d="M118,356 C96,268 124,158 206,134 C258,120 302,148 308,188 '
        f'C266,174 228,176 206,204 C182,236 184,302 204,358 Z" fill="#1C1517" stroke="{INK}" stroke-width="2.6"/>'
    )
    p.append(
        f'<path d="M134,254 C146,192 184,152 246,146" fill="none" stroke="{EMBER_LT}" stroke-width="1.6" stroke-opacity="0.6"/>'
    )
    # Classical sharp side-profile face in chiaroscuro parchment & amber rim-light (NO cartoon front face!)
    p.append(
        f'<path d="M214,198 C242,188 274,192 292,208 L296,230 L314,264 L298,272 L302,286 L290,294 L294,308 '
        f'C286,326 266,336 244,334 L234,362 L196,356 C198,314 196,246 214,198 Z" '
        f'fill="{PARCH2}" stroke="{INK}" stroke-width="2.4"/>'
    )
    # Chiaroscuro shading on back of cheek & jaw
    p.append(
        f'<path d="M214,198 C232,196 248,208 252,238 C254,268 248,308 264,332 L244,334 L234,362 L196,356 Z" '
        f'fill="{INK2}" fill-opacity="0.52"/>'
    )
    p.append(
        f'<path d="M214,198 C232,196 248,208 252,238 C254,268 248,308 264,332 L244,334 L234,362 L196,356 Z" '
        f'fill="url(#hatch-diag)" opacity="0.65"/>'
    )
    # Sharp brow, sly narrowed eye, subtle wry smile in profile
    p.append(
        f'<path d="M266,236 Q282,228 294,235" fill="none" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M270,245 Q282,240 291,246 Q282,251 270,245 Z" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.3"/>'
        f'<circle cx="283" cy="245" r="2.6" fill="{INK}"/>'
        f'<path d="M274,296 Q286,294 294,289" fill="none" stroke="{INK}" stroke-width="1.7"/>'
        f'<path d="M294,208 L314,264 L298,272" fill="none" stroke="{GOLD_LT}" stroke-width="1.6" stroke-opacity="0.8"/>'
    )

    # Engraved gadfly hovering in the hearth-light to the right of Loki's profile
    p.append(
        f'<g transform="translate(368,218) rotate(-22)">'
        f'<ellipse cx="0" cy="0" rx="14" ry="7" fill="{INK}" stroke="{GOLD_LT}" stroke-width="1"/>'
        f'<path d="M-2,-6 Q-18,-34 10,-26 Q14,-12 2,-6 Z" fill="{PARCH}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.2"/>'
        f'<path d="M-2,6 Q-18,34 10,26 Q14,12 2,6 Z" fill="{PARCH}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.2"/>'
        f'<line x1="-14" y1="0" x2="-24" y2="0" stroke="{GOLD_LT}" stroke-width="1.4"/>'
        f'</g>'
    )

    # Engraved leaping silver salmon arching across the lower foreground hearth-water
    p.append(
        f'<g transform="translate(236,536) rotate(-10)">'
        f'<path d="M-112,8 C-68,-34 42,-36 96,-4 L128,-24 L118,4 L132,26 L94,10 C36,36 -66,34 -112,8 Z" '
        f'fill="#B5C0C2" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M-112,8 C-68,-34 42,-36 96,-4 L94,10 C36,36 -66,34 -112,8 Z" fill="url(#scales-pat)" opacity="0.75"/>'
        f'<path d="M-74,-6 Q-62,6 -74,18" fill="none" stroke="{INK}" stroke-width="1.8"/>'
        f'<circle cx="-88" cy="4" r="3.5" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.2"/>'
        f'</g>'
    )
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


# 9. norse-odin — Majestic woodcut of the hooded Allfather in wide-brimmed cloak holding Gungnir, twin ravens on shoulders
@scene("norse-odin")
def draw_odin() -> str:
    extra = """
    <linearGradient id="odin-sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#1B2836"/>
      <stop offset="52%" stop-color="#3A4F5E"/>
      <stop offset="100%" stop-color="#8A989E"/>
    </linearGradient>
    <radialGradient id="odin-halo" cx="50%" cy="28%" r="36%">
      <stop offset="0%" stop-color="#F2E4C2" stop-opacity="0.65"/>
      <stop offset="100%" stop-color="#2A3C4C" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Stormy Nordic sky behind the Allfather
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#odin-sky)"/>')
    p.append('<rect x="16" y="16" width="448" height="440" fill="url(#odin-halo)"/>')
    p.append(engraved_sky_lines(20, 420, step=4.0, color=INK, opacity=0.38, seed=91, gap_circle=(240, 170, 92)))
    p.append(engraved_stars(24, 24, 210, seed=92, color=PARCH))

    # Distant craggy fjord mountains behind Odin's waist
    p.append(
        engraved_mountain_range(
            [(16, 445), (86, 372), (146, 412), (240, 355), (344, 405), (416, 366), (464, 430)],
            base_y=624,
            lit_col="#98A5AA",
            shade_col="#273642",
            hatch="url(#hatch-diag)",
        )
    )

    # Diagonal ash spear Gungnir held firmly across the composition (from lower-left to upper-right)
    p.append(f'<line x1="94" y1="620" x2="366" y2="86" stroke="{INK}" stroke-width="11" stroke-linecap="round"/>')
    p.append(f'<line x1="94" y1="620" x2="366" y2="86" stroke="#8C6E4A" stroke-width="6.5" stroke-linecap="round"/>')
    # Engraved spearhead of Gungnir with golden rune inlay
    p.append(
        f'<g transform="translate(368,82) rotate(26.5)">'
        f'<path d="M0,-58 L16,6 L6,18 L0,8 L-6,18 L-16,6 Z" fill="url(#iron-grad)" stroke="{INK}" stroke-width="2.2"/>'
        f'<line x1="0" y1="-50" x2="0" y2="8" stroke="{GOLD_LT}" stroke-width="1.6"/>'
        f'<path d="M-5,-22 L5,-14 M5,-22 L-5,-14 M-4,-8 L4,-2" stroke="{GOLD_LT}" stroke-width="1.2"/>'
        f'</g>'
    )

    # Majestic towering hooded & cloaked silhouette of Odin (NO snowman! Broad architectural shoulders & heavy wool drapery)
    p.append(
        f'<path d="M62,624 C74,470 96,356 144,302 C188,266 292,266 336,302 C384,356 406,470 418,624 Z" '
        f'fill="#1E2730" stroke="{INK}" stroke-width="2.8"/>'
    )
    p.append(
        f'<path d="M62,624 C74,470 96,356 144,302 C188,266 292,266 336,302 C384,356 406,470 418,624 Z" '
        f'fill="url(#cross-hatch-heavy)" opacity="0.52"/>'
    )
    # Flowing cloak folds & leather baldric
    p.append(
        f'<path d="M142,312 C122,418 106,522 98,620 M190,320 C184,424 176,524 170,620 '
        f'M292,320 C304,424 316,524 326,620 M342,312 C362,418 378,522 386,620" '
        f'fill="none" stroke="{ICE_LT}" stroke-width="1.5" stroke-opacity="0.45"/>'
    )
    # Fur-trimmed traveler's mantle over shoulders
    p.append(
        f'<path d="M126,314 Q240,356 354,314 Q346,274 240,264 Q134,274 126,314 Z" '
        f'fill="#3D3631" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M126,314 Q240,356 354,314 Q346,274 240,264 Q134,274 126,314 Z" fill="url(#hatch-v)" opacity="0.65"/>'
    )

    # Gauntleted hand gripping Gungnir at chest height
    p.append(
        f'<g transform="translate(216,382) rotate(-25)">'
        f'<rect x="-18" y="-14" width="36" height="28" rx="6" fill="#4A413A" stroke="{INK}" stroke-width="2.2"/>'
        f'<line x1="-8" y1="-14" x2="-8" y2="14" stroke="{INK}" stroke-width="1.5"/>'
        f'<line x1="2" y1="-14" x2="2" y2="14" stroke="{INK}" stroke-width="1.5"/>'
        f'<line x1="12" y1="-14" x2="12" y2="14" stroke="{INK}" stroke-width="1.5"/>'
        f'</g>'
    )

    # Shadowed face under wide-brimmed wanderer's hat + flowing engraved silver-grey beard
    # Long flowing beard cascades over chest
    p.append(
        f'<path d="M196,216 C188,266 196,336 226,388 C236,402 246,402 256,386 C284,336 292,268 284,216 Z" '
        f'fill="#D4CEC2" stroke="{INK}" stroke-width="2.2"/>'
    )
    for bx in range(204, 280, 9):
        p.append(
            f'<path d="M{bx},224 Q{bx + (240-bx)*0.22:.1f},304 {240 + (bx-240)*0.45:.1f},382" '
            f'fill="none" stroke="{INK}" stroke-width="1.15" stroke-opacity="0.62"/>'
        )
    # Shadowed upper face: angled shadow cast by wide-brimmed hat obscuring left eye, luminous right eye gleaming
    p.append(
        f'<path d="M196,174 L284,174 L280,224 Q240,240 200,224 Z" fill="{PARCH2}" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M196,174 L284,174 L282,190 C254,188 232,208 214,230 L200,224 Z" fill="#1E242B" fill-opacity="0.88"/>'
        f'<path d="M196,174 L284,174 L282,190 C254,188 232,208 214,230 L200,224 Z" fill="url(#cross-hatch)" opacity="0.6"/>'
        f'<path d="M248,198 Q262,193 274,199 Q262,205 248,198 Z" fill="#FFF8DC" stroke="{INK}" stroke-width="1.3"/>'
        f'<circle cx="261" cy="198" r="2.8" fill="{SLATE_DK}"/>'
        f'<path d="M238,186 L240,214 L247,214" fill="none" stroke="{INK}" stroke-width="1.6"/>'
    )
    # Iconic wide-brimmed tilted traveler's hat (Grímnir / Vegtamr)
    p.append(
        f'<path d="M126,182 Q240,148 354,174 Q298,194 240,192 Q182,190 126,182 Z" fill="#181F26" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M180,164 C186,104 218,86 244,92 C276,98 296,124 302,162 Z" fill="#242E38" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M182,158 Q240,146 300,158" fill="none" stroke="{GOLD}" stroke-width="3.2"/>'
        f'<path d="M140,178 Q240,154 342,172" fill="none" stroke="{ICE_LT}" stroke-width="1.2" stroke-opacity="0.55"/>'
    )

    # Twin engraved ravens (Huginn & Muninn) perched cleanly on Odin's left and right shoulders
    # Left raven (facing inward right)
    p.append(
        f'<g transform="translate(132,276)">'
        f'<path d="M-34,12 C-24,-18 4,-26 24,-14 C30,-4 24,20 8,32 L-28,44 L-18,24 Z" fill="{INK}" stroke="{ICE_LT}" stroke-width="1.1"/>'
        f'<path d="M16,-14 L42,-16 L24,-4 Z" fill="{INK2}" stroke="{PARCH2}" stroke-width="0.9"/>'
        f'<circle cx="14" cy="-12" r="2.4" fill="{GOLD_LT}"/>'
        f'<path d="M-18,4 L6,14 M-22,12 L2,22" stroke="{ICE_LT}" stroke-width="0.9" stroke-opacity="0.55"/>'
        f'</g>'
    )
    # Right raven (facing inward left, wings slightly raised)
    p.append(
        f'<g transform="translate(348,274) scale(-1,1)">'
        f'<path d="M-34,12 C-24,-18 4,-26 24,-14 C30,-4 24,20 8,32 L-28,44 L-18,24 Z" fill="{INK}" stroke="{ICE_LT}" stroke-width="1.1"/>'
        f'<path d="M16,-14 L42,-16 L24,-4 Z" fill="{INK2}" stroke="{PARCH2}" stroke-width="0.9"/>'
        f'<circle cx="14" cy="-12" r="2.4" fill="{GOLD_LT}"/>'
        f'<path d="M-18,4 L6,14 M-22,12 L2,22" stroke="{ICE_LT}" stroke-width="0.9" stroke-opacity="0.55"/>'
        f'</g>'
    )
    return wrap_plate("\n".join(p), border_variant=2, extra_defs=extra)


# 10. norse-hel — Solemn crowned figure half-veiled in shadow before the frosted iron gates of Helheim
@scene("norse-hel")
def draw_hel() -> str:
    extra = """
    <linearGradient id="hel-mist" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#19222B"/>
      <stop offset="50%" stop-color="#354854"/>
      <stop offset="100%" stop-color="#7F97A2"/>
    </linearGradient>
    <radialGradient id="hel-backglow" cx="50%" cy="34%" r="44%">
      <stop offset="0%" stop-color="#D6E6EB" stop-opacity="0.62"/>
      <stop offset="100%" stop-color="#1A252E" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Cold frosted underworld mist backdrop
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#hel-mist)"/>')
    p.append('<rect x="16" y="16" width="448" height="520" fill="url(#hel-backglow)"/>')
    p.append(engraved_sky_lines(20, 560, step=4.2, color=INK, opacity=0.35, seed=101))

    # Towering frosted iron gates of Helheim spanning the full background (tall vertical wrought-iron bars + icy spears)
    for gx in range(36, 452, 26):
        p.append(f'<line x1="{gx}" y1="42" x2="{gx}" y2="624" stroke="{INK}" stroke-width="4.2"/>')
        p.append(f'<line x1="{gx-1}" y1="42" x2="{gx-1}" y2="624" stroke="{ICE_LT}" stroke-width="1.0" stroke-opacity="0.55"/>')
        # Forged spear finial
        p.append(f'<polygon points="{gx},22 {gx-6},44 {gx+6},44" fill="{INK2}" stroke="{ICE_LT}" stroke-width="0.8"/>')
    # Cross-bars & wrought-iron frost scrollwork on the gates
    for gy in (94, 240, 448):
        p.append(f'<rect x="16" y="{gy}" width="448" height="12" fill="{INK2}" stroke="{INK}" stroke-width="1.8"/>')
        p.append(f'<line x1="16" y1="{gy+2}" x2="464" y2="{gy+2}" stroke="{ICE_LT}" stroke-width="1.1" stroke-opacity="0.6"/>')
    # Massive stone gate piers framing left & right edges
    p.append(f'<rect x="16" y="16" width="38" height="608" fill="#2A333B" stroke="{INK}" stroke-width="2.2"/>')
    p.append(f'<rect x="426" y="16" width="38" height="608" fill="#2A333B" stroke="{INK}" stroke-width="2.2"/>')
    p.append('<rect x="16" y="16" width="38" height="608" fill="url(#cross-hatch)" opacity="0.65"/>')
    p.append('<rect x="426" y="16" width="38" height="608" fill="url(#cross-hatch)" opacity="0.65"/>')

    # Icicles hanging from the upper iron lintel
    rng = random.Random(102)
    for ix in range(56, 424, 18):
        ih = rng.uniform(18, 46)
        p.append(
            f'<polygon points="{ix-4},106 {ix},{106+ih:.1f} {ix+4},106" fill="{ICE_LT}" fill-opacity="0.82" stroke="{INK}" stroke-width="0.9"/>'
        )

    # Swirling low-lying underworld fog bank at feet
    p.append(
        f'<path d="M16,522 Q124,484 240,512 T464,496 L464,624 L16,624 Z" fill="{ICE_LT}" fill-opacity="0.38" stroke="{INK}" stroke-width="1.4"/>'
    )

    # Tall solemn crowned figure of Hel standing majestically in center-foreground, half-veiled in dramatic shadow
    # Long sweeping funeral gown & cloak
    p.append(
        f'<path d="M138,624 C148,476 164,344 196,262 L284,262 C316,344 332,476 342,624 Z" '
        f'fill="#1A2028" stroke="{INK}" stroke-width="2.6"/>'
    )
    # Lit silver-parchment left drapery vs deep cross-hatched shadow right side
    p.append(
        f'<path d="M148,624 C156,478 172,348 202,266 L240,266 L236,624 Z" fill="{PARCH2}" fill-opacity="0.34"/>'
    )
    p.append(
        f'<path d="M240,266 L284,266 C316,344 332,476 342,624 L236,624 Z" fill="url(#cross-hatch-heavy)" opacity="0.72"/>'
    )
    # Vertical engraved robe pleats
    for rx in (176, 198, 220, 260, 286, 308):
        p.append(f'<line x1="{rx}" y1="278" x2="{rx + (rx-240)*0.22:.1f}" y2="620" stroke="{ICE_LT}" stroke-width="1.0" stroke-opacity="0.42"/>')

    # Folded solemn hands at waist holding an engraved frost-key / withered branch
    p.append(
        f'<path d="M206,368 Q240,382 274,368 Q268,396 240,400 Q212,396 206,368 Z" fill="{PARCH2}" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M240,368 L274,368 Q268,396 240,400 Z" fill="{SLATE_DK}" fill-opacity="0.72"/>'
    )

    # Flowing sheer dark mourning veil sweeping from the iron crown down over her right half
    p.append(
        f'<path d="M188,162 C164,218 156,312 162,438 L194,352 L198,224 Z" fill="#232D36" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M292,162 C318,222 328,318 322,448 L286,352 L282,224 Z" fill="#141A20" stroke="{INK}" stroke-width="1.8"/>'
    )

    # Solemn classical face — lit pale ivory on the left, gracefully draped by an angled sheer mourning shadow veil on the right
    p.append(
        f'<path d="M204,186 C204,154 276,154 276,186 C276,222 260,252 240,256 C220,252 204,222 204,186 Z" '
        f'fill="{PARCH}" stroke="{INK}" stroke-width="2.2"/>'
    )
    # Sweeping diagonal sheer veil shadow across her right cheek & brow (classical chiaroscuro, zero split-emoji look!)
    p.append(
        f'<path d="M226,158 C256,154 276,170 276,186 C276,222 260,252 240,256 C248,228 242,188 226,158 Z" '
        f'fill="#1B242E" fill-opacity="0.72"/>'
        f'<path d="M226,158 C256,154 276,170 276,186 C276,222 260,252 240,256 C248,228 242,188 226,158 Z" '
        f'fill="url(#hatch-diag)" opacity="0.75"/>'
    )
    # Refined classical features: downcast eyes, straight nose, solemn lips
    p.append(
        f'<path d="M214,198 Q224,193 233,198" fill="none" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M248,198 Q258,193 267,198" fill="none" stroke="{ICE_LT}" stroke-width="1.2" stroke-opacity="0.5"/>'
        f'<path d="M240,192 L238,218 L244,220" fill="none" stroke="{INK}" stroke-width="1.4"/>'
        f'<path d="M228,234 Q240,231 252,234" fill="none" stroke="{INK}" stroke-width="1.5"/>'
    )
    # Tall gothic forged-iron & frost spire crown
    p.append(
        f'<path d="M198,170 L192,126 L214,148 L226,104 L240,140 L254,104 L266,148 L288,126 L282,170 Z" '
        f'fill="url(#iron-grad)" stroke="{INK}" stroke-width="2.2"/>'
        f'<circle cx="240" cy="154" r="5" fill="{ICE_LT}" stroke="{INK}" stroke-width="1.2"/>'
    )
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 11. norse-fafnir — Fierce winged/coiled dragon guarding a mound of engraved golden rings and chalices in a rocky cavern
@scene("norse-fafnir")
def draw_fafnir() -> str:
    extra = """
    <radialGradient id="hoard-glow" cx="50%" cy="76%" r="48%">
      <stop offset="0%" stop-color="#F7DF8E" stop-opacity="0.9"/>
      <stop offset="48%" stop-color="#C2842C" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#171210" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Dark rocky cavern interior
    p.append('<rect x="16" y="16" width="448" height="608" fill="#1E1916"/>')
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#cross-hatch-heavy)" opacity="0.62"/>')
    p.append('<rect x="16" y="200" width="448" height="424" fill="url(#hoard-glow)"/>')

    # Cavern stalactites & jagged rock ceiling/walls framing the dragon
    p.append(
        f'<path d="M16,16 L464,16 L464,178 L428,118 L398,156 L364,84 L322,128 L272,62 L226,112 L176,58 L128,124 L84,82 L52,162 L16,130 Z" '
        f'fill="#2F2824" stroke="{INK}" stroke-width="2.2"/>'
    )
    p.append(
        f'<path d="M16,16 L464,16 L464,178 L428,118 L398,156 L364,84 L322,128 L272,62 L226,112 L176,58 L128,124 L84,82 L52,162 L16,130 Z" '
        f'fill="url(#hatch-diag)" opacity="0.65"/>'
    )

    # Mound of engraved golden treasure (rings, chalices, torcs, coins) filling the lower third
    p.append(
        f'<path d="M16,510 Q112,428 242,442 Q358,454 464,518 L464,624 L16,624 Z" '
        f'fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.6"/>'
    )
    p.append(
        f'<path d="M16,510 Q112,428 242,442 Q358,454 464,518 L464,624 L16,624 Z" fill="url(#stipple-dark)" opacity="0.35"/>'
    )
    # Engraved golden chalices, arm-rings, and coin piles across the hoard
    rng = random.Random(111)
    for _ in range(42):
        cx = rng.uniform(36, 444)
        cy = rng.uniform(478, 610)
        r = rng.uniform(7, 15)
        p.append(
            f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="{r:.1f}" ry="{r*0.65:.1f}" '
            f'fill="{GOLD_LT}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.3"/>'
        )
    # Two prominent engraved golden chalices & Viking crowns protruding from the hoard
    for gx, gy, rot in [(112, 526, -18), (344, 534, 22)]:
        p.append(
            f'<g transform="translate({gx},{gy}) rotate({rot})">'
            f'<path d="M-18,-26 L18,-26 Q14,-2 4,4 L4,22 L16,26 L-16,26 L-4,22 L-4,4 Q-14,-2 -18,-26 Z" '
            f'fill="url(#gold-grad)" stroke="{INK}" stroke-width="2"/>'
            f'<line x1="-14" y1="-18" x2="14" y2="-18" stroke="{INK}" stroke-width="1.2"/>'
            f'</g>'
        )

    # Fierce winged & coiled dragon (Fafnir) towering over and encircling the hoard
    # Sweeping bat-like engraved dragon wings unfurled behind
    p.append(
        f'<path d="M232,272 C178,192 98,136 32,168 C66,222 82,276 58,342 C112,318 164,316 218,334 Z" '
        f'fill="#3D3128" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M232,272 C178,192 98,136 32,168 C66,222 82,276 58,342 C112,318 164,316 218,334 Z" fill="url(#hatch-diag)" opacity="0.65"/>'
        f'<path d="M254,268 C312,188 388,132 452,162 C416,218 402,274 426,338 C372,316 320,316 266,332 Z" '
        f'fill="#3D3128" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M254,268 C312,188 388,132 452,162 C416,218 402,274 426,338 C372,316 320,316 266,332 Z" fill="url(#hatch-diag-r)" opacity="0.65"/>'
    )
    # Wing bone ribs
    for wx, wy in [(52, 184), (72, 246), (76, 314)]:
        p.append(f'<line x1="224" y1="278" x2="{wx}" y2="{wy}" stroke="{INK}" stroke-width="2.2"/>')
    for wx, wy in [(432, 178), (412, 244), (408, 312)]:
        p.append(f'<line x1="262" y1="276" x2="{wx}" y2="{wy}" stroke="{INK}" stroke-width="2.2"/>')

    # Heavy scaled dragon coils wrapping around the treasure mound
    coil = "M86,478 C64,412 132,356 238,358 C346,360 404,414 374,474 C342,534 198,538 148,492"
    p.append(f'<path d="{coil}" fill="none" stroke="{INK}" stroke-width="46" stroke-linecap="round"/>')
    p.append(f'<path d="{coil}" fill="none" stroke="#574632" stroke-width="38" stroke-linecap="round"/>')
    p.append(f'<path d="{coil}" fill="none" stroke="url(#scales-pat)" stroke-width="36" stroke-linecap="round"/>')

    # Arched dragon neck & horned snarling head lunging down-left with ember breath
    neck = "M256,356 C272,276 244,202 186,214 C156,220 144,254 162,286"
    p.append(f'<path d="{neck}" fill="none" stroke="{INK}" stroke-width="38" stroke-linecap="round"/>')
    p.append(f'<path d="{neck}" fill="none" stroke="#645038" stroke-width="31" stroke-linecap="round"/>')
    p.append(f'<path d="{neck}" fill="none" stroke="url(#scales-pat)" stroke-width="29" stroke-linecap="round"/>')
    # Horned dragon head
    p.append(
        f'<g transform="translate(158,284) rotate(142)">'
        f'<path d="M-16,-20 C12,-28 48,-18 76,-4 L52,4 L70,18 C42,28 8,24 -18,16 Z" fill="#5C4832" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M-10,-16 L-44,-34 L-12,-4 M-14,12 L-42,28 L-10,4" fill="{PARCH2}" stroke="{INK}" stroke-width="1.8"/>'
        f'<polygon points="36,-9 44,0 50,-7" fill="{PARCH}" stroke="{INK}" stroke-width="1"/>'
        f'<polygon points="50,-6 58,3 64,-4" fill="{PARCH}" stroke="{INK}" stroke-width="1"/>'
        f'<circle cx="18" cy="-8" r="5" fill="{EMBER_LT}" stroke="{INK}" stroke-width="1.3"/>'
        f'</g>'
    )
    # Clawed forelimb clutching the golden hoard
    p.append(
        f'<path d="M294,402 L322,458 L302,484 M322,458 L326,488 M322,458 L346,478" '
        f'fill="none" stroke="{INK}" stroke-width="5" stroke-linecap="round"/>'
        f'<path d="M294,402 L322,458 L302,484 M322,458 L326,488 M322,458 L346,478" '
        f'fill="none" stroke="{PARCH2}" stroke-width="2" stroke-linecap="round"/>'
    )
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


# 12. norse-huginn — Detailed ornithological woodcut engraving of two sharp-eyed ravens on a weathered oak bough against northern stars
@scene("norse-huginn")
def draw_huginn() -> str:
    extra = """
    <linearGradient id="star-twilight" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#19232E"/>
      <stop offset="48%" stop-color="#384954"/>
      <stop offset="100%" stop-color="#D8CCB0"/>
    </linearGradient>
    """
    p = []
    # Northern twilight sky fading to archival parchment glow behind the oak bough
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#star-twilight)"/>')
    p.append(engraved_sky_lines(20, 420, step=4.0, color=INK, opacity=0.35, seed=121))
    p.append(engraved_stars(46, 24, 280, seed=122, color=PARCH))

    # Subtle northern constellation lines connecting key stars
    p.append(
        f'<polyline points="72,78 134,56 202,94 274,64 348,88 410,58" '
        f'fill="none" stroke="{GOLD_LT}" stroke-width="0.9" stroke-dasharray="4 4" stroke-opacity="0.65"/>'
    )

    # Weathered gnarled oak bough sweeping diagonally from lower-left to mid-right with engraved oak leaves & acorns
    bough = "M16,498 C108,452 214,424 316,416 C378,412 424,386 464,352"
    p.append(f'<path d="{bough}" fill="none" stroke="{INK}" stroke-width="32" stroke-linecap="round"/>')
    p.append(f'<path d="{bough}" fill="none" stroke="#6E5740" stroke-width="24" stroke-linecap="round"/>')
    p.append(f'<path d="{bough}" fill="none" stroke="url(#wood-bark)" stroke-width="22" stroke-linecap="round"/>')
    # Secondary twisted twigs
    twigs = [
        "M126,454 C146,502 186,544 236,568",
        "M292,418 C326,464 366,498 418,522",
        "M368,402 C388,354 416,322 448,302",
        "M74,474 C64,422 48,386 24,356",
    ]
    for tw in twigs:
        p.append(f'<path d="{tw}" fill="none" stroke="{INK}" stroke-width="9" stroke-linecap="round"/>')
        p.append(f'<path d="{tw}" fill="none" stroke="#7A6248" stroke-width="5.5" stroke-linecap="round"/>')
    # Engraved oak leaves & acorns
    for lx, ly, rot in [(56, 384, -40), (192, 548, 32), (392, 504, 24), (424, 314, -30), (264, 444, 52)]:
        p.append(
            f'<g transform="translate({lx},{ly}) rotate({rot})">'
            f'<path d="M0,0 C-14,-8 -18,-24 -8,-30 C-14,-38 -4,-50 0,-56 C4,-50 14,-38 8,-30 C18,-24 14,-8 0,0 Z" '
            f'fill="{MOSS}" stroke="{INK}" stroke-width="1.5"/>'
            f'<line x1="0" y1="0" x2="0" y2="-50" stroke="{PARCH2}" stroke-width="0.9"/>'
            f'</g>'
        )

    def draw_raven(cx: float, cy: float, scale_x: float = 1.0, rot: float = 0.0) -> str:
        """Detailed ornithological woodcut raven with individual wing covert & primary feather barbs."""
        g = [f'<g transform="translate({cx},{cy}) rotate({rot}) scale({scale_x},1)">']
        # Talons gripping the branch
        g.append(
            f'<path d="M-8,68 L-14,96 M-14,96 L-24,102 M-14,96 L-8,104 M10,66 L14,94 M14,94 L4,102 M14,94 L24,100" '
            f'fill="none" stroke="{INK}" stroke-width="3.6" stroke-linecap="round"/>'
        )
        # Wedge-shaped tail feathers extending downward-left
        g.append(
            f'<path d="M-24,44 L-96,136 L-72,146 L-56,144 L-12,68 Z" fill="#181C22" stroke="{INK}" stroke-width="2.2"/>'
            f'<line x1="-26" y1="54" x2="-82" y2="138" stroke="{ICE_LT}" stroke-width="1.0" stroke-opacity="0.5"/>'
            f'<line x1="-20" y1="60" x2="-66" y2="142" stroke="{ICE_LT}" stroke-width="1.0" stroke-opacity="0.5"/>'
        )
        # Sculpted chest & back torso
        g.append(
            f'<path d="M-28,48 C-46,4 -32,-56 4,-74 C28,-86 52,-68 48,-36 C44,12 24,58 -8,68 Z" '
            f'fill="#1B2028" stroke="{INK}" stroke-width="2.5"/>'
        )
        # Folded layered wing with finely engraved feather rows (ornithological plate detail)
        g.append(
            f'<path d="M-26,38 C-38,-8 -18,-48 14,-44 C30,-40 24,22 -14,68 Z" '
            f'fill="#262E38" stroke="{INK}" stroke-width="2.0"/>'
        )
        for fi in range(7):
            fy = -32 + fi * 13
            g.append(
                f'<path d="M-24,{fy+12} Q-4,{fy} 16,{fy+8}" fill="none" stroke="{ICE_LT}" stroke-width="1.2" stroke-opacity="0.62"/>'
            )
        # Shaggy throat hackles
        g.append(
            f'<path d="M36,-38 L48,-32 L38,-22 L50,-16 L36,-6" fill="none" stroke="{ICE_LT}" stroke-width="1.2" stroke-opacity="0.58"/>'
        )
        # Proud raven head & heavy curved culmen beak
        g.append(
            f'<path d="M10,-72 C24,-94 52,-92 60,-72 L96,-64 C84,-52 68,-48 54,-50 C48,-38 26,-38 14,-48 Z" '
            f'fill="#181C22" stroke="{INK}" stroke-width="2.4"/>'
            f'<path d="M58,-68 L94,-64 M56,-60 L82,-56" stroke="{PARCH2}" stroke-width="1.1" stroke-opacity="0.7"/>'
            f'<circle cx="42" cy="-70" r="4.6" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.4"/>'
            f'<circle cx="43" cy="-70" r="2.2" fill="{INK}"/>'
            f'<circle cx="41" cy="-71.5" r="1.0" fill="#FFFFFF"/>'
        )
        g.append("</g>")
        return "\n".join(g)

    # Huginn (Thought) perched left-upper, looking right; Muninn (Memory) perched right-lower, looking left
    p.append(draw_raven(162, 344, scale_x=1.0, rot=-4))
    p.append(draw_raven(324, 318, scale_x=-1.0, rot=6))
    return wrap_plate("\n".join(p), border_variant=2, extra_defs=extra)


# 13. norse-ratatoskr — Nimble squirrel spiraling up deeply furrowed Yggdrasil bark between eagle feathers above and dragon scales below
@scene("norse-ratatoskr")
def draw_ratatoskr() -> str:
    extra = """
    <linearGradient id="bark-col" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#2E2218"/>
      <stop offset="35%" stop-color="#6B533B"/>
      <stop offset="68%" stop-color="#8A6E50"/>
      <stop offset="100%" stop-color="#261C14"/>
    </linearGradient>
    """
    p = []
    # Sky & foliage canopy glimpsed behind the massive world-ash trunk
    p.append('<rect x="16" y="16" width="448" height="608" fill="#D5C8AC"/>')
    p.append(engraved_sky_lines(20, 620, step=4.8, color=SLATE, opacity=0.25, seed=131))

    # Colossal vertical furrowed trunk of Yggdrasil running the full height (slightly off-center right/left curve)
    trunk = "M128,16 C148,178 136,422 92,624 L378,624 C346,432 342,192 362,16 Z"
    p.append(f'<path d="{trunk}" fill="url(#bark-col)" stroke="{INK}" stroke-width="2.8"/>')
    p.append(f'<path d="{trunk}" fill="url(#wood-bark)" opacity="0.95"/>')
    # Deeply carved vertical bark furrows
    for bx in range(148, 345, 22):
        p.append(
            f'<path d="M{bx},18 Q{bx+12},160 {bx-8},320 T{bx-14},622" '
            f'fill="none" stroke="{INK}" stroke-width="2.0" stroke-opacity="0.72"/>'
            f'<path d="M{bx+3},18 Q{bx+15},160 {bx-5},320 T{bx-11},622" '
            f'fill="none" stroke="{PARCH2}" stroke-width="0.9" stroke-opacity="0.4"/>'
        )

    # Upper canopy: grand engraved eagle tail-feathers & sharp talons (Veðrfölnir / Eagle of Yggdrasil)
    for fi, (fx, ang) in enumerate([(132, -26), (186, -12), (242, 0), (298, 12), (348, 26)]):
        p.append(
            f'<g transform="translate({fx},36) rotate({ang})">'
            f'<path d="M-16,-24 C-22,28 -14,88 0,118 C14,88 22,28 16,-24 Z" fill="{PARCH2}" stroke="{INK}" stroke-width="2"/>'
            f'<path d="M-16,-24 C-22,28 -14,88 0,118 C14,88 22,28 16,-24 Z" fill="url(#hatch-diag)" opacity="0.5"/>'
            f'<line x1="0" y1="-22" x2="0" y2="112" stroke="{INK}" stroke-width="1.6"/>'
            f'</g>'
        )
    # Eagle talons gripping upper-left bark
    p.append(
        f'<path d="M88,108 L138,136 L154,162 M138,136 L124,168 M138,136 L168,148" '
        f'fill="none" stroke="{INK}" stroke-width="6" stroke-linecap="round"/>'
        f'<path d="M88,108 L138,136 L154,162 M138,136 L124,168 M138,136 L168,148" '
        f'fill="none" stroke="{GOLD}" stroke-width="2.6" stroke-linecap="round"/>'
    )

    # Lower roots: coiled dark dragon scales & claws of Níðhöggr lurking at the base of the trunk
    p.append(
        f'<path d="M16,534 C96,496 196,516 296,548 C368,572 422,554 464,522 L464,624 L16,624 Z" '
        f'fill="#22322F" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M16,534 C96,496 196,516 296,548 C368,572 422,554 464,522 L464,624 L16,624 Z" '
        f'fill="url(#scales-pat)" opacity="0.88"/>'
    )
    # Dragon claws & glowing eye peeking at bottom-right
    p.append(
        f'<circle cx="384" cy="574" r="6" fill="{EMBER_LT}" stroke="{INK}" stroke-width="1.5"/>'
        f'<line x1="384" y1="568" x2="384" y2="580" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M126,522 L152,482 M152,526 L176,488 M178,532 L198,498" stroke="{PARCH2}" stroke-width="4" stroke-linecap="round"/>'
    )

    # Detailed natural-history woodcut squirrel (Ratatoskr) spiraling dynamically UP the bark in center
    p.append('<g transform="translate(238,328) rotate(-24)">')
    # Plumed bushy tail curling in a graceful S-curve with fine hair-engraving strokes
    p.append(
        f'<path d="M18,52 C88,76 138,24 128,-46 C120,-96 76,-116 42,-88 C68,-72 78,-36 66,4 C56,34 32,42 12,38 Z" '
        f'fill="#A64E2E" stroke="{INK}" stroke-width="2.5"/>'
        f'<path d="M18,52 C88,76 138,24 128,-46 C120,-96 76,-116 42,-88 C68,-72 78,-36 66,4 C56,34 32,42 12,38 Z" '
        f'fill="url(#hatch-diag)" opacity="0.58"/>'
    )
    # Tail highlight fur lines
    p.append(
        f'<path d="M48,46 C96,52 120,8 112,-48 M64,28 C98,22 108,-18 96,-64" '
        f'fill="none" stroke="{PARCH}" stroke-width="1.4" stroke-opacity="0.65"/>'
    )
    # Hind & fore paws clinging agilely to the bark
    p.append(
        f'<path d="M-24,42 L-56,64 L-66,54 M-36,-18 L-66,-36 L-60,-52" fill="none" stroke="{INK}" stroke-width="6" stroke-linecap="round"/>'
        f'<path d="M-24,42 L-56,64 L-66,54 M-36,-18 L-66,-36 L-60,-52" fill="none" stroke="#8C3E24" stroke-width="3" stroke-linecap="round"/>'
    )
    # Agile arched squirrel body with cream belly & chestnut-hatched back
    p.append(
        f'<path d="M-36,44 C-46,4 -42,-42 -12,-66 C14,-74 34,-44 30,8 C28,44 6,62 -24,52 Z" '
        f'fill="#B55634" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M-36,44 C-44,8 -40,-34 -18,-56 C-12,-28 -14,16 -24,52 Z" fill="{PARCH}" fill-opacity="0.82"/>'
        f'<path d="M-36,44 C-46,4 -42,-42 -12,-66 C14,-74 34,-44 30,8 C28,44 6,62 -24,52 Z" fill="url(#hatch-v)" opacity="0.42"/>'
    )
    # Alert head with tufted Nordic red-squirrel ears, whiskers & bright eye
    p.append(
        f'<path d="M-28,-58 C-42,-82 -26,-108 0,-104 C20,-100 26,-78 16,-58 Z" fill="#B55634" stroke="{INK}" stroke-width="2.3"/>'
        f'<path d="M-12,-102 L-16,-126 L-2,-104 M8,-98 L18,-122 L18,-92" fill="#8C3E24" stroke="{INK}" stroke-width="1.8"/>'
        f'<circle cx="-12" cy="-84" r="4.5" fill="{INK}"/>'
        f'<circle cx="-13.5" cy="-85.5" r="1.5" fill="#FFFFFF"/>'
        f'<circle cx="-30" cy="-76" r="3" fill="{INK}"/>'
        f'<path d="M-32,-74 L-52,-82 M-32,-72 L-54,-72 M-32,-70 L-50,-62" stroke="{INK}" stroke-width="1.0"/>'
    )
    p.append('</g>')
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 14. norse-gullinbursti — Fierce bristling golden boar with curved tusks charging through star-strewn mist
@scene("norse-gullinbursti")
def draw_gullinbursti() -> str:
    extra = """
    <linearGradient id="boar-night" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#141C28"/>
      <stop offset="55%" stop-color="#283546"/>
      <stop offset="100%" stop-color="#4A5662"/>
    </linearGradient>
    <radialGradient id="boar-aura" cx="50%" cy="54%" r="48%">
      <stop offset="0%" stop-color="#FCE49C" stop-opacity="0.88"/>
      <stop offset="48%" stop-color="#D49B38" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#182230" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Star-strewn night mist backdrop
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#boar-night)"/>')
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#boar-aura)"/>')
    p.append(engraved_sky_lines(20, 440, step=4.4, color=INK, opacity=0.35, seed=141))
    p.append(engraved_stars(52, 24, 340, seed=142, color=GOLD_LT))

    # Swirling horizontal mist ribbons parting around the charging boar
    p.append(
        f'<path d="M16,456 Q116,422 232,448 T464,432 L464,624 L16,624 Z" fill="#C4CED4" fill-opacity="0.28" stroke="{INK}" stroke-width="1.5"/>'
        f'<path d="M16,522 Q142,488 268,518 T464,498 L464,624 L16,624 Z" fill="#1C242E" fill-opacity="0.72" stroke="{INK}" stroke-width="1.8"/>'
    )

    # Radiating golden bristle-beams streaming behind Gullinbursti
    for deg in range(-150, -15, 9):
        rad = math.radians(deg)
        x1, y1 = 240 + 70 * math.cos(rad), 336 + 55 * math.sin(rad)
        x2, y2 = 240 + 210 * math.cos(rad), 336 + 175 * math.sin(rad)
        p.append(
            f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{GOLD_LT}" stroke-width="1.5" stroke-opacity="0.58" stroke-dasharray="10 4"/>'
        )

    # Fierce bristling golden boar (Gullinbursti) charging dynamically RIGHT & slightly forward
    p.append('<g transform="translate(238,372) rotate(-5)">')
    # Muscular charging legs & cloven hooves kicking up sparks
    p.append(
        f'<path d="M-112,32 C-128,64 -144,96 -148,118 L-128,122 C-118,96 -104,68 -86,44 Z" fill="{GOLD_DK}" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M-86,40 C-94,74 -98,104 -94,126 L-74,126 C-72,102 -64,72 -54,48 Z" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M54,40 C74,72 94,98 112,112 L128,100 C112,82 96,58 84,32 Z" fill="{GOLD_DK}" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M74,32 C102,56 128,74 148,80 L156,64 C136,52 114,34 98,14 Z" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.4"/>'
    )
    # Curled tufted tail
    p.append(f'<path d="M-136,8 C-166,-10 -174,18 -150,26" fill="none" stroke="{GOLD_LT}" stroke-width="4" stroke-linecap="round"/>')

    # Heavy wild-boar muscular silhouette: high sloped shoulders, tapering flanks, lowered neck
    p.append(
        f'<path d="M-138,24 C-140,-24 -102,-64 -44,-74 C12,-86 68,-94 114,-64 C146,-42 158,-8 148,24 '
        f'C126,56 76,66 16,58 C-48,50 -122,64 -138,24 Z" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.8"/>'
        f'<path d="M-128,28 C-66,34 28,44 138,24 C120,56 72,64 16,58 C-48,50 -116,60 -128,28 Z" fill="{GOLD_DK}" fill-opacity="0.62"/>'
        f'<path d="M-138,24 C-140,-24 -102,-64 -44,-74 C12,-86 68,-94 114,-64 C146,-42 158,-8 148,24 C126,56 76,66 16,58 C-48,50 -122,64 -138,24 Z" '
        f'fill="url(#hatch-diag)" opacity="0.4"/>'
    )
    # Bristling golden dorsal ridge spikes gleaming like forged sun-needles along the sloped shoulder hump
    for i in range(18):
        t = i / 17.0
        bx = -112 + t * 212
        by = -44 - 44 * math.sin(t * math.pi * 0.85)
        p.append(
            f'<path d="M{bx:.1f},{by+8:.1f} L{bx-10:.1f},{by-34:.1f} L{bx+7:.1f},{by+6:.1f} Z" '
            f'fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.35"/>'
        )
    # Fierce lowered wedge-shaped boar head, swept ears, flat snout & sweeping curved ivory tusks
    p.append(
        f'<path d="M98,-58 C126,-56 158,-34 192,-6 L186,18 C158,34 126,42 94,38 C86,12 88,-28 98,-58 Z" '
        f'fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M104,-54 L90,-92 L124,-62 Z" fill="{GOLD_DK}" stroke="{INK}" stroke-width="2.0"/>'
        f'<ellipse cx="190" cy="6" rx="6" ry="12" fill="{GOLD_DK}" stroke="{INK}" stroke-width="2.0"/>'
        f'<path d="M126,-26 L146,-22" stroke="{INK}" stroke-width="2.2"/>'
        f'<circle cx="136" cy="-18" r="4.2" fill="{EMBER_LT}" stroke="{INK}" stroke-width="1.3"/>'
        # Twin sweeping curved tusks
        f'<path d="M148,24 C174,38 202,16 202,-24 C190,4 172,16 150,12 Z" fill="#FFF8E2" stroke="{INK}" stroke-width="2.0"/>'
        f'<path d="M136,30 C158,46 184,28 188,-4 C176,16 158,26 138,20 Z" fill="{PARCH}" stroke="{INK}" stroke-width="1.6"/>'
    )
    p.append('</g>')
    # Stippled golden stardust trail
    p.append('<rect x="24" y="420" width="430" height="150" fill="url(#stipple-gold)" opacity="0.4"/>')
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


# 15. norse-andvari — Dark waterfall cavern with an engraved pike swimming beneath a gleaming cursed gold ring on mossy rock
@scene("norse-andvari")
def draw_andvari() -> str:
    extra = """
    <linearGradient id="fall-water" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#DCE7E6"/>
      <stop offset="50%" stop-color="#8FAFB0"/>
      <stop offset="100%" stop-color="#28464A"/>
    </linearGradient>
    <radialGradient id="ring-gleam" cx="62%" cy="46%" r="28%">
      <stop offset="0%" stop-color="#FFF0B0" stop-opacity="0.92"/>
      <stop offset="55%" stop-color="#D4A03A" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#1E2B2A" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Dark cavern rock backdrop
    p.append('<rect x="16" y="16" width="448" height="608" fill="#1D2322"/>')
    p.append('<rect x="16" y="16" width="448" height="420" fill="url(#cross-hatch-heavy)" opacity="0.58"/>')

    # Cascading silver waterfall plunging down the left-center cavern cleft
    p.append(
        f'<path d="M96,16 L244,16 C252,140 264,292 276,418 L72,418 C82,294 90,148 96,16 Z" '
        f'fill="url(#fall-water)" stroke="{INK}" stroke-width="2"/>'
    )
    # Fine vertical waterfall engraving streaks
    rng = random.Random(151)
    for wx in range(106, 242, 8):
        p.append(
            f'<path d="M{wx},18 Q{wx+rng.uniform(-4,4):.1f},210 {wx+rng.uniform(-8,8):.1f},412" '
            f'fill="none" stroke="{PARCH}" stroke-width="{rng.uniform(0.9,2.1):.2f}" stroke-opacity="0.68" stroke-dasharray="28 8 14 6"/>'
        )
    # Dark cavern rock overhang on left & massive mossy boulder shelf on right
    p.append(
        f'<path d="M16,16 L108,16 C92,118 118,220 84,328 L16,386 Z" fill="#2A302E" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M16,16 L108,16 C92,118 118,220 84,328 L16,386 Z" fill="url(#hatch-diag)" opacity="0.65"/>'
        f'<path d="M464,16 L248,16 C268,94 294,174 348,224 L464,256 Z" fill="#272D2B" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M236,348 C272,294 358,282 464,306 L464,458 L208,458 Z" fill="#3B473C" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M236,348 C272,294 358,282 464,306 L464,458 L208,458 Z" fill="url(#cross-hatch)" opacity="0.5"/>'
    )
    # Lush mossy velvet tufts crowning the stone ledge
    p.append(
        f'<path d="M238,346 Q272,304 316,310 Q364,294 416,308 Q444,302 464,316 L464,344 Q356,332 238,358 Z" '
        f'fill="{MOSS}" stroke="{INK}" stroke-width="1.6"/>'
    )

    # Gleaming cursed gold ring (Andvaranaut) resting upright on the mossy rock with radiant halo
    p.append('<rect x="140" y="160" width="320" height="260" fill="url(#ring-gleam)"/>')
    rx, ry = 326, 286
    for deg in range(0, 360, 18):
        rad = math.radians(deg)
        p.append(
            f'<line x1="{rx+38*math.cos(rad):.1f}" y1="{ry+38*math.sin(rad):.1f}" '
            f'x2="{rx+74*math.cos(rad):.1f}" y2="{ry+74*math.sin(rad):.1f}" '
            f'stroke="{GOLD_LT}" stroke-width="1.1" stroke-opacity="0.65" stroke-dasharray="4 3"/>'
        )
    p.append(f'<ellipse cx="{rx}" cy="{ry}" rx="34" ry="30" fill="none" stroke="{INK}" stroke-width="15"/>')
    p.append(f'<ellipse cx="{rx}" cy="{ry}" rx="34" ry="30" fill="none" stroke="url(#gold-grad)" stroke-width="10"/>')
    p.append(f'<circle cx="{rx}" cy="{ry-30}" r="7" fill="{EMBER}" stroke="{INK}" stroke-width="1.6"/>')
    p.append(f'<circle cx="{rx-2}" cy="{ry-32}" r="2.2" fill="#FFF8DC"/>')

    # Deep emerald-slate cavern pool filling lower third with churning waterfall foam
    p.append(engraved_waves(404, 624, rows=5, seed=155, fill_col="#1D383C", foam_col=ICE_LT))
    # Swirling waterfall splash foam at left pool entry
    p.append(
        f'<ellipse cx="168" cy="414" rx="92" ry="18" fill="{PARCH}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.4"/>'
        f'<ellipse cx="168" cy="414" rx="58" ry="10" fill="#FFFFFF" fill-opacity="0.65"/>'
    )

    # Finely engraved northern pike (Andvari's shape-shifted form) swimming gracefully beneath the ring
    p.append('<g transform="translate(242,526) rotate(-5)">')
    # Long predatory pike body with forked tail, dorsal & pelvic fins, fine woodcut scales
    p.append(
        f'<path d="M-148,-4 C-112,-30 -24,-36 74,-14 L126,-38 L112,-2 L130,30 L74,10 C-22,36 -108,32 -148,-4 Z" '
        f'fill="#6E867B" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M-144,-2 C-98,12 -18,16 74,4 L74,10 C-22,36 -108,32 -144,-2 Z" fill="{PARCH2}" fill-opacity="0.72"/>'
        f'<path d="M-148,-4 C-112,-30 -24,-36 74,-14 L74,10 C-22,36 -108,32 -148,-4 Z" fill="url(#scales-pat)" opacity="0.82"/>'
        # Characteristic rear-set dorsal & anal fins of a northern pike
        f'<path d="M36,-22 L68,-44 L72,-14 Z" fill="#465D56" stroke="{INK}" stroke-width="1.6"/>'
        f'<path d="M34,18 L66,40 L70,12 Z" fill="#465D56" stroke="{INK}" stroke-width="1.6"/>'
        f'<path d="M-64,20 L-36,42 L-28,22 Z" fill="#465D56" stroke="{INK}" stroke-width="1.6"/>'
        # Long duck-bill pike jaw with sharp teeth & keen golden eye
        f'<path d="M-146,-4 L-112,4 M-104,-14 Q-92,0 -102,16" fill="none" stroke="{INK}" stroke-width="1.8"/>'
        f'<circle cx="-118" cy="-8" r="4.5" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.4"/>'
        f'<circle cx="-119" cy="-8" r="2.0" fill="{INK}"/>'
    )
    p.append('</g>')
    return wrap_plate("\n".join(p), border_variant=2, extra_defs=extra)


# 16. norse-asgard — Grand Romantic woodcut of soaring timber-and-stone halls atop mountain crags reached by a luminous arching bridge
@scene("norse-asgard")
def draw_asgard() -> str:
    extra = """
    <linearGradient id="asgard-sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#293C52"/>
      <stop offset="48%" stop-color="#6B7E8C"/>
      <stop offset="100%" stop-color="#F2DFB4"/>
    </linearGradient>
    <radialGradient id="asgard-sun" cx="50%" cy="32%" r="42%">
      <stop offset="0%" stop-color="#FFF7D4" stop-opacity="0.92"/>
      <stop offset="55%" stop-color="#E8BC66" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#3B4F62" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bifrost-arch" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#D96846"/>
      <stop offset="28%" stop-color="#F2C864"/>
      <stop offset="56%" stop-color="#88B89C"/>
      <stop offset="82%" stop-color="#6E9CC4"/>
      <stop offset="100%" stop-color="#B08AC4"/>
    </linearGradient>
    """
    p = []
    # Grand Romantic sky with radiant glory behind Asgard's spires
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#asgard-sky)"/>')
    p.append('<rect x="16" y="16" width="448" height="420" fill="url(#asgard-sun)"/>')
    p.append(engraved_sky_lines(20, 360, step=4.0, color=INK, opacity=0.28, seed=161, gap_circle=(240, 195, 118)))

    # Radiating sunlit woodcut beams behind the golden citadel
    for deg in range(-165, -15, 10):
        rad = math.radians(deg)
        p.append(
            f'<line x1="240" y1="210" x2="{240+260*math.cos(rad):.1f}" y2="{210+260*math.sin(rad):.1f}" '
            f'stroke="{GOLD_LT}" stroke-width="1.2" stroke-opacity="0.45" stroke-dasharray="14 6"/>'
        )

    # Soaring Romantic Nordic citadel of Asgard: stave-church gables, dragon-head finials, stone bastions
    # Curtain wall & crenellated stone fortress terraces
    p.append(
        f'<path d="M108,292 L372,292 L392,354 L88,354 Z" fill="#C4B69C" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M108,292 L372,292 L392,354 L88,354 Z" fill="url(#hatch-v)" opacity="0.4"/>'
    )
    # Side towers & stepped timber-and-stone halls
    halls = [
        (134, 292, 42, 74, 42),
        (304, 292, 42, 74, 42),
        (178, 292, 54, 108, 56),
        (248, 292, 54, 108, 56),
    ]
    for hx, hy, hw, hh, roof_h in halls:
        p.append(f'<rect x="{hx}" y="{hy-hh}" width="{hw}" height="{hh}" fill="{PARCH}" stroke="{INK}" stroke-width="2"/>')
        p.append(f'<rect x="{hx+hw*0.55:.1f}" y="{hy-hh}" width="{hw*0.45:.1f}" height="{hh}" fill="{INK2}" fill-opacity="0.32"/>')
        p.append(
            f'<polygon points="{hx-6},{hy-hh} {hx+hw/2:.1f},{hy-hh-roof_h} {hx+hw+6},{hy-hh}" '
            f'fill="{SLATE}" stroke="{INK}" stroke-width="2"/>'
        )
        # Tall narrow arched windows
        p.append(f'<rect x="{hx+hw*0.36:.1f}" y="{hy-hh*0.65:.1f}" width="{hw*0.28:.1f}" height="{hh*0.38:.1f}" rx="4" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.2"/>')

    # Central towering Great Hall (Valhöll / Hliðskjálf spire) with multi-tiered Borgund-stave dragon gables
    p.append(f'<rect x="206" y="168" width="68" height="124" fill="{PARCH}" stroke="{INK}" stroke-width="2.4"/>')
    p.append(f'<rect x="242" y="168" width="32" height="124" fill="{INK2}" fill-opacity="0.28"/>')
    p.append(f'<polygon points="196,172 240,104 284,172" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.2"/>')
    p.append(f'<polygon points="214,116 240,58 266,116" fill="{SLATE}" stroke="{INK}" stroke-width="2.2"/>')
    # Crossed dragon-head gable finials
    p.append(
        f'<path d="M236,64 L224,44 M244,64 L256,44 M240,58 L240,36" stroke="{INK}" stroke-width="2.4" stroke-linecap="round"/>'
        f'<rect x="228" y="218" width="24" height="44" rx="12" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.8"/>'
    )

    # Sheer alpine mountain crags supporting Asgard above the sea of clouds
    p.append(
        engraved_mountain_range(
            [(16, 468), (82, 344), (156, 358), (240, 348), (330, 356), (402, 340), (464, 460)],
            base_y=624,
            lit_col="#9EA5A2",
            shade_col="#2D3A44",
            hatch="url(#cross-hatch)",
        )
    )
    # Billowing cloud sea filling the chasm below the crags
    p.append(
        f'<path d="M16,492 Q92,452 174,478 Q256,444 338,476 Q410,454 464,484 L464,624 L16,624 Z" '
        f'fill="{PARCH2}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M16,492 Q92,452 174,478 Q256,444 338,476 Q410,454 464,484 L464,624 L16,624 Z" fill="url(#hatch-h)" opacity="0.35"/>'
    )

    # Luminous arching rainbow bridge (Bifröst) sweeping gracefully from lower-left foreground up to Asgard's gate
    bridge_outer = "M18,624 C86,478 164,374 240,342 C258,342 268,350 264,358 C196,408 142,504 106,624 Z"
    p.append(f'<path d="{bridge_outer}" fill="url(#bifrost-arch)" stroke="{INK}" stroke-width="2.4"/>')
    # Fine engraved stone-arch ribs along the luminous bridge
    for i in range(10):
        t = i / 9.0
        bx = 44 + t * 198
        by = 608 - t * 260
        p.append(f'<line x1="{bx-14:.1f}" y1="{by+6:.1f}" x2="{bx+28:.1f}" y2="{by+14:.1f}" stroke="{INK}" stroke-width="1.1" stroke-opacity="0.52"/>')
    # Subtle stippled shimmer along the bridge
    p.append(f'<path d="{bridge_outer}" fill="url(#stipple-gold)" opacity="0.45"/>')
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 17. norse-vanaheim — Lush engraved northern valley of golden grain sheaves, winding fjord river, and blossoming elder trees
@scene("norse-vanaheim")
def draw_vanaheim() -> str:
    extra = """
    <linearGradient id="vana-sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#8FAEC0"/>
      <stop offset="55%" stop-color="#D7E0D4"/>
      <stop offset="100%" stop-color="#F5E8C4"/>
    </linearGradient>
    <linearGradient id="fjord-river" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#DDEAE6"/>
      <stop offset="50%" stop-color="#6B98A4"/>
      <stop offset="100%" stop-color="#2E5866"/>
    </linearGradient>
    """
    p = []
    # Warm sunlit northern sky with engraved cumulus clouds
    p.append('<rect x="16" y="16" width="448" height="270" fill="url(#vana-sky)"/>')
    p.append(engraved_sky_lines(20, 240, step=4.6, color=SLATE, opacity=0.25, seed=171))
    # Engraved cumulus cloud banks
    p.append(
        f'<path d="M56,118 Q84,84 128,96 Q162,64 214,88 Q254,72 288,108 Q322,92 356,118 Z" '
        f'fill="{PARCH}" fill-opacity="0.88" stroke="{INK}" stroke-width="1.3"/>'
    )

    # Distant soft blue-green northern fjord ridges
    p.append(
        engraved_mountain_range(
            [(16, 265), (94, 198), (168, 232), (256, 184), (344, 224), (426, 192), (464, 248)],
            base_y=340,
            lit_col="#A8BCAC",
            shade_col="#536E64",
            hatch="url(#hatch-diag)",
        )
    )

    # Layered terraced pastoral hills of Vanaheim with engraved plough furrows
    p.append(
        f'<path d="M16,288 Q128,252 246,296 T464,274 L464,624 L16,624 Z" fill="#7D9668" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M16,374 Q146,334 274,386 T464,358 L464,624 L16,624 Z" fill="#637E52" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M16,472 Q158,434 294,486 T464,458 L464,624 L16,624 Z" fill="#4F6942" stroke="{INK}" stroke-width="2"/>'
    )
    p.append('<rect x="16" y="290" width="448" height="330" fill="url(#hatch-h)" opacity="0.28"/>')

    # Winding silver-blue fjord river snaking in a graceful S-curve from the distant valley into the foreground
    river = (
        "M232,278 C218,306 286,326 276,356 C264,390 162,402 174,448 "
        "C186,492 316,512 294,578 L272,624 L168,624 C198,554 114,504 128,444 "
        "C140,392 232,380 242,350 C250,324 206,304 222,278 Z"
    )
    p.append(f'<path d="{river}" fill="url(#fjord-river)" stroke="{INK}" stroke-width="2"/>')
    p.append(f'<path d="{river}" fill="url(#hatch-h)" opacity="0.38"/>')

    # Blossoming elder trees arching organically from left and right margins
    for side, tx, flip in [("L", 18, 1), ("R", 462, -1)]:
        p.append(
            f'<g transform="translate({tx},0) scale({flip},1)">'
            f'<path d="M0,454 C38,412 46,326 32,216 C56,162 96,128 148,108" fill="none" stroke="{INK}" stroke-width="18" stroke-linecap="round"/>'
            f'<path d="M0,454 C38,412 46,326 32,216 C56,162 96,128 148,108" fill="none" stroke="#5A4532" stroke-width="12" stroke-linecap="round"/>'
            f'<path d="M36,246 C76,224 108,204 134,174" fill="none" stroke="#5A4532" stroke-width="7" stroke-linecap="round"/>'
            # Leafy canopy clusters + white elderflower umbels
            f'<ellipse cx="52" cy="146" rx="64" ry="44" fill="{MOSS}" stroke="{INK}" stroke-width="1.8"/>'
            f'<ellipse cx="116" cy="128" rx="48" ry="34" fill="{MOSS_LT}" stroke="{INK}" stroke-width="1.6"/>'
            f'<ellipse cx="96" cy="186" rx="42" ry="26" fill="{MOSS}" stroke="{INK}" stroke-width="1.6"/>'
        )
        for fx, fy in [(44, 134), (82, 118), (124, 126), (92, 178), (64, 162)]:
            p.append(
                f'<circle cx="{fx}" cy="{fy}" r="9" fill="#FAF4DF" stroke="{INK}" stroke-width="1.1"/>'
                f'<circle cx="{fx-3}" cy="{fy-2}" r="2" fill="{GOLD}"/>'
                f'<circle cx="{fx+3}" cy="{fy+2}" r="2" fill="{GOLD}"/>'
            )
        p.append("</g>")

    # Tied golden grain sheaves standing proudly in the lower-left and lower-right foreground
    def grain_sheaf(cx: float, cy: float, sc: float = 1.0) -> str:
        g = [f'<g transform="translate({cx},{cy}) scale({sc})">']
        # Splayed base & golden heads fanning out from tied waist
        g.append(
            f'<path d="M-38,68 L-16,4 L-44,-62 Q0,-76 44,-62 L16,4 L38,68 Z" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.2"/>'
        )
        for i in range(-4, 5):
            g.append(
                f'<path d="M{i*7},66 Q{i*3},4 {i*9},-62" fill="none" stroke="{INK}" stroke-width="1.1" stroke-opacity="0.65"/>'
                f'<ellipse cx="{i*9.5:.1f}" cy="-66" rx="4.5" ry="11" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.1"/>'
            )
        # Braided binding cord at waist
        g.append(f'<rect x="-20" y="-2" width="40" height="11" rx="3" fill="{EMBER}" stroke="{INK}" stroke-width="1.6"/>')
        g.append("</g>")
        return "\n".join(g)

    p.append(grain_sheaf(88, 542, 1.05))
    p.append(grain_sheaf(386, 536, 1.12))
    p.append(grain_sheaf(324, 558, 0.78))
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


# 18. norse-freyja — Finely engraved falcon-feather cloak unfurling around the jeweled Brisingamen collar and twin forest cats
@scene("norse-freyja")
def draw_freyja() -> str:
    extra = """
    <radialGradient id="freyja-aura" cx="50%" cy="38%" r="52%">
      <stop offset="0%" stop-color="#FAF0CE" stop-opacity="0.95"/>
      <stop offset="52%" stop-color="#D4B788" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#4A3832" stop-opacity="0.95"/>
    </radialGradient>
    """
    p = []
    # Warm golden-rose archival parchment backdrop with delicate woodcut rays
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#freyja-aura)"/>')
    p.append(engraved_sky_lines(20, 440, step=4.4, color=INK, opacity=0.22, seed=181, gap_circle=(240, 236, 132)))

    # Grand unfurling falcon-feather cloak (Valshamr) sweeping like arched wings across the upper two-thirds
    # Outer layered flight feathers fanning out left & right from the neck collar
    for side in (-1, 1):
        for i in range(9):
            ang = side * (16 + i * 11)
            length = 235 - i * 12
            p.append(
                f'<g transform="translate(240,148) rotate({ang})">'
                f'<path d="M-12,0 C-22,{length*0.45:.1f} -14,{length*0.85:.1f} 0,{length:.1f} '
                f'C14,{length*0.85:.1f} 22,{length*0.45:.1f} 12,0 Z" '
                f'fill="{PARCH if i % 2 == 0 else PARCH2}" stroke="{INK}" stroke-width="1.8"/>'
                f'<path d="M-10,{length*0.2:.1f} Q0,{length*0.35:.1f} 10,{length*0.2:.1f} '
                f'M-12,{length*0.5:.1f} Q0,{length*0.65:.1f} 12,{length*0.5:.1f} '
                f'M-8,{length*0.78:.1f} Q0,{length*0.88:.1f} 8,{length*0.78:.1f}" '
                f'fill="none" stroke="{INK3}" stroke-width="1.3" stroke-opacity="0.65"/>'
                f'<line x1="0" y1="4" x2="0" y2="{length-6:.1f}" stroke="{INK}" stroke-width="1.1"/>'
                f'</g>'
            )

    # Inner flowing draped falcon-cloak cascading gracefully all the way down behind the twin cats
    p.append(
        f'<path d="M136,158 Q240,124 344,158 C374,284 396,432 414,574 L66,574 C84,432 106,284 136,158 Z" '
        f'fill="#32282B" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M136,158 Q240,124 344,158 C374,284 396,432 414,574 L66,574 C84,432 106,284 136,158 Z" '
        f'fill="url(#cross-hatch)" opacity="0.52"/>'
        f'<path d="M188,284 C178,386 168,482 156,572 M240,308 L240,572 M292,284 C302,386 312,482 324,572" '
        f'fill="none" stroke="{GOLD_LT}" stroke-width="1.2" stroke-opacity="0.38"/>'
    )

    # Jeweled golden Brísingamen collar suspended majestically in upper-center
    # Heavy braided gold torc crescent + filigree + amber/garnet cabochons
    p.append(
        f'<path d="M142,158 C156,256 202,296 240,296 C278,296 324,256 338,158" '
        f'fill="none" stroke="{INK}" stroke-width="34" stroke-linecap="round"/>'
        f'<path d="M142,158 C156,256 202,296 240,296 C278,296 324,256 338,158" '
        f'fill="none" stroke="url(#gold-grad)" stroke-width="26" stroke-linecap="round"/>'
    )
    # Cabochon jewels & golden pendants along Brísingamen
    jewels = [
        (162, 208, 7), (186, 250, 8), (212, 278, 9), (240, 290, 12),
        (268, 278, 9), (294, 250, 8), (318, 208, 7),
    ]
    for jx, jy, jr in jewels:
        p.append(
            f'<circle cx="{jx}" cy="{jy}" r="{jr+3}" fill="url(#gold-grad)" stroke="{INK}" stroke-width="1.5"/>'
            f'<circle cx="{jx}" cy="{jy}" r="{jr}" fill="{EMBER if jr >= 9 else GOLD_LT}" stroke="{INK}" stroke-width="1.3"/>'
            f'<circle cx="{jx-jr*0.3:.1f}" cy="{jy-jr*0.3:.1f}" r="{jr*0.28:.1f}" fill="#FFF8DC"/>'
        )
    # Central teardrop amber pendant hanging below the collar
    p.append(
        f'<path d="M240,304 C252,324 256,346 240,360 C224,346 228,324 240,304 Z" fill="{EMBER_LT}" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M236,322 Q240,336 236,348" fill="none" stroke="#FFF4D0" stroke-width="1.6"/>'
    )

    # Twin seated Nordic forest cats (Bygul & Trjegul) flanking the lower foreground symmetrically
    def forest_cat(cx: float, cy: float, sx: float) -> str:
        g = [f'<g transform="translate({cx},{cy}) scale({sx},1)">']
        # Plumed curled lynx-like tail
        g.append(
            f'<path d="M-38,108 C-86,102 -96,42 -68,14 C-56,38 -56,74 -26,86 Z" fill="#8C8D8E" stroke="{INK}" stroke-width="2.2"/>'
        )
        # Seated fluffy forest cat body with tabby woodcut stripes
        g.append(
            f'<path d="M-42,112 C-52,58 -44,-4 -14,-28 C12,-34 32,-8 32,42 C34,78 28,106 38,112 Z" '
            f'fill="#B4B5B0" stroke="{INK}" stroke-width="2.4"/>'
            f'<path d="M-42,112 C-52,58 -44,-4 -14,-28 C12,-34 32,-8 32,42 C34,78 28,106 38,112 Z" fill="url(#hatch-diag)" opacity="0.45"/>'
            # Fluffy white chest ruff
            f'<path d="M-4,-12 C18,-8 28,24 14,56 C-4,44 -14,16 -4,-12 Z" fill="{PARCH}" stroke="{INK}" stroke-width="1.4"/>'
            # Front paws neatly tucked
            f'<ellipse cx="14" cy="110" rx="14" ry="8" fill="{PARCH}" stroke="{INK}" stroke-width="1.8"/>'
            f'<ellipse cx="32" cy="112" rx="13" ry="7" fill="{PARCH}" stroke="{INK}" stroke-width="1.8"/>'
            # Noble tufted-ear Norwegian forest cat head
            f'<circle cx="4" cy="-42" r="26" fill="#B4B5B0" stroke="{INK}" stroke-width="2.3"/>'
            f'<polygon points="-18,-58 -24,-92 -2,-66" fill="#8C8D8E" stroke="{INK}" stroke-width="2"/>'
            f'<polygon points="10,-66 28,-92 26,-56" fill="#8C8D8E" stroke="{INK}" stroke-width="2"/>'
            f'<ellipse cx="-6" cy="-44" rx="5" ry="3.5" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.2"/>'
            f'<ellipse cx="14" cy="-44" rx="5" ry="3.5" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.2"/>'
            f'<polygon points="1,-34 7,-34 4,-30" fill="{INK}"/>'
            f'<path d="M-12,-32 L-38,-36 M-12,-28 L-36,-24 M20,-32 L44,-36 M20,-28 L42,-24" stroke="{INK}" stroke-width="1.0"/>'
        )
        g.append("</g>")
        return "\n".join(g)

    # Mossy meadow stones beneath the twin cats
    p.append(f'<path d="M16,568 Q240,544 464,568 L464,624 L16,624 Z" fill="{MOSS}" stroke="{INK}" stroke-width="2"/>')
    p.append(forest_cat(130, 472, 1.0))
    p.append(forest_cat(350, 472, -1.0))
    return wrap_plate("\n".join(p), border_variant=2, extra_defs=extra)


# 19. norse-jarngreipr — Medieval armor engraving of articulated riveted iron gauntlets gripping forged lightning/sparks
@scene("norse-jarngreipr")
def draw_jarngreipr() -> str:
    extra = """
    <radialGradient id="spark-core" cx="50%" cy="46%" r="48%">
      <stop offset="0%" stop-color="#FFFBE0" stop-opacity="0.95"/>
      <stop offset="35%" stop-color="#7CC2E2" stop-opacity="0.58"/>
      <stop offset="75%" stop-color="#223446" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#12171D" stop-opacity="1"/>
    </radialGradient>
    """
    p = []
    # Dark forge-storm background with heavy copperplate cross-hatching
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#spark-core)"/>')
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#cross-hatch-heavy)" opacity="0.52"/>')

    # Crackling forged lightning bolts arcing vertically through the center between the iron gauntlets
    bolts = [
        "M240,22 L218,128 L252,144 L224,264 L262,286 L232,420 L258,448 L226,618",
        "M238,140 L152,196 L176,222 L112,268",
        "M246,272 L338,214 L318,248 L398,278",
        "M234,392 L136,442 L158,464 L92,512",
        "M248,434 L344,484 L322,508 L394,548",
    ]
    for b in bolts:
        p.append(f'<path d="{b}" fill="none" stroke="{ICE_LT}" stroke-width="7.5" stroke-linejoin="miter" opacity="0.45"/>')
        p.append(f'<path d="{b}" fill="none" stroke="#FFFDF0" stroke-width="2.8" stroke-linejoin="miter"/>')

    def armor_gauntlet(cx: float, cy: float, sx: float, rot: float) -> str:
        """Detailed 15th/19th-c. Viollet-le-Duc articulated steel plate gauntlet (NO Lego mitten!)."""
        g = [f'<g transform="translate({cx},{cy}) rotate({rot}) scale({sx},1)">']
        # Flared hourglass steel vambrace cuff with brass border trim & rivets
        g.append(
            f'<path d="M-56,142 L-42,24 L42,24 L56,142 Q0,162 -56,142 Z" fill="url(#iron-grad)" stroke="{INK}" stroke-width="2.6"/>'
            f'<path d="M-56,142 L-42,24 L42,24 L56,142 Q0,162 -56,142 Z" fill="url(#hatch-v)" opacity="0.4"/>'
            f'<path d="M-52,132 Q0,150 52,132" fill="none" stroke="{GOLD}" stroke-width="3.2"/>'
        )
        # Rivet studs along cuff & wrist
        for rx in (-36, -18, 0, 18, 36):
            g.append(f'<circle cx="{rx}" cy="122" r="2.6" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1"/>')
        # Overlapping metacarpal steel lames across the back of the hand
        for ly in (16, -2, -20, -38):
            g.append(
                f'<path d="M-44,{ly+12} Q0,{ly} 44,{ly+12} L46,{ly-4} Q0,{ly-16} -46,{ly-4} Z" '
                f'fill="url(#iron-grad)" stroke="{INK}" stroke-width="2.2"/>'
                f'<circle cx="-38" cy="{ly+2}" r="2.2" fill="{GOLD_LT}" stroke="{INK}" stroke-width="0.8"/>'
                f'<circle cx="38" cy="{ly+2}" r="2.2" fill="{GOLD_LT}" stroke="{INK}" stroke-width="0.8"/>'
            )
        # Faceted pointed gadling knuckle-ridge
        g.append(
            f'<path d="M-46,-46 L-28,-60 L-10,-48 L8,-62 L26,-48 L46,-58 L46,-38 L-46,-38 Z" '
            f'fill="{SILVER}" stroke="{INK}" stroke-width="2.2"/>'
        )
        # Four individually articulated curled steel fingers gripping inward
        for fi, fx in enumerate([-34, -12, 10, 32]):
            fh = 56 if fi in (1, 2) else 46
            g.append(
                f'<rect x="{fx-9}" y="{-56-fh}" width="18" height="{fh}" rx="5" fill="url(#iron-grad)" stroke="{INK}" stroke-width="2.0"/>'
            )
            for fy in range(-66, -56 - fh, -14):
                g.append(f'<line x1="{fx-9}" y1="{fy}" x2="{fx+9}" y2="{fy}" stroke="{INK}" stroke-width="1.6"/>')
        # Articulated hinged armored thumb clasping from the inner side
        g.append(
            f'<path d="M40,-14 L78,-36 L86,-66 L64,-74 L48,-48 L36,-32 Z" fill="url(#iron-grad)" stroke="{INK}" stroke-width="2.2"/>'
            f'<line x1="56" y1="-44" x2="76" y2="-38" stroke="{INK}" stroke-width="1.6"/>'
        )
        g.append("</g>")
        return "\n".join(g)

    # Left armored gauntlet rising from lower-left, right armored gauntlet descending/gripping from upper-right
    p.append(armor_gauntlet(148, 438, 1.0, 26))
    p.append(armor_gauntlet(334, 248, -1.0, -154))

    # Flying engraved forge-sparks & stippled electric radiance
    p.append('<rect x="40" y="60" width="400" height="520" fill="url(#stipple-gold)" opacity="0.38"/>')
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 20. norse-mimisbrunnr — Ancient stone well-head nestled among massive gnarled ash roots with mist and runes carved in stonework
@scene("norse-mimisbrunnr")
def draw_mimisbrunnr() -> str:
    extra = """
    <linearGradient id="well-mist" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#2B3D3B"/>
      <stop offset="48%" stop-color="#6B837D"/>
      <stop offset="100%" stop-color="#D8D2BC"/>
    </linearGradient>
    <radialGradient id="well-glow" cx="50%" cy="62%" r="34%">
      <stop offset="0%" stop-color="#EAF5F2" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#4A6462" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Misty ancient woodland backdrop (distinct full architectural scene — NOT a macro eye!)
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#well-mist)"/>')
    p.append(engraved_sky_lines(20, 360, step=4.4, color=INK, opacity=0.3, seed=201))

    # Colossal towering Yggdrasil ash trunk & spreading canopy rising behind the well-head
    p.append(
        f'<path d="M124,16 L356,16 C334,158 342,276 426,386 L464,424 L464,536 L16,536 L16,424 L54,386 C138,276 146,158 124,16 Z" '
        f'fill="#4F4032" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M124,16 L356,16 C334,158 342,276 426,386 L464,424 L464,536 L16,536 L16,424 L54,386 C138,276 146,158 124,16 Z" '
        f'fill="url(#wood-bark)" opacity="0.9"/>'
    )
    # Spreading ash boughs & leafy foliage framing the upper corners
    for cx, cy, rx, ry in [(72, 68, 78, 52), (408, 68, 78, 52), (168, 42, 68, 38), (312, 42, 68, 38)]:
        p.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{MOSS}" stroke="{INK}" stroke-width="1.8"/>')

    # Soft rising silver-white wisdom mist wreathing the well-head
    p.append('<ellipse cx="240" cy="396" rx="185" ry="118" fill="url(#well-glow)"/>')
    p.append(
        f'<path d="M16,496 Q128,452 240,482 T464,468 L464,624 L16,624 Z" fill="#3B493C" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M16,496 Q128,452 240,482 T464,468 L464,624 L16,624 Z" fill="url(#hatch-diag)" opacity="0.5"/>'
    )

    # Carved wooden well-house roof & timber windlass beam arching over the stone well
    p.append(
        f'<rect x="132" y="256" width="16" height="148" fill="#5A432E" stroke="{INK}" stroke-width="2.2"/>'
        f'<rect x="332" y="256" width="16" height="148" fill="#5A432E" stroke="{INK}" stroke-width="2.2"/>'
        f'<polygon points="94,274 240,178 386,274 366,284 240,204 114,284" fill="#3D3127" stroke="{INK}" stroke-width="2.4"/>'
        f'<line x1="144" y1="312" x2="336" y2="312" stroke="#7A5D42" stroke-width="8"/>'
        f'<line x1="240" y1="312" x2="240" y2="394" stroke="{PARCH2}" stroke-width="2.2" stroke-dasharray="5 3"/>'
    )

    # Ancient mossy carved stone well-head (circular masonry courses with Elder Futhark runes chiseled into the blocks!)
    # Dark water rim visible inside the top of the well
    p.append(
        f'<ellipse cx="240" cy="396" rx="112" ry="30" fill="#B8B09E" stroke="{INK}" stroke-width="2.4"/>'
        f'<ellipse cx="240" cy="396" rx="90" ry="20" fill="#1E3840" stroke="{INK}" stroke-width="2.0"/>'
        f'<ellipse cx="240" cy="396" rx="64" ry="12" fill="none" stroke="{ICE_LT}" stroke-width="1.2" stroke-dasharray="10 6"/>'
    )
    # Cylindrical stone masonry wall of the well
    p.append(
        f'<path d="M128,396 L128,546 C128,582 352,582 352,546 L352,396 C352,428 128,428 128,396 Z" '
        f'fill="#9A9689" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M254,424 L352,396 L352,546 C352,572 296,580 254,578 Z" fill="{INK2}" fill-opacity="0.35"/>'
    )
    # Ashlar masonry stone course lines
    for cy_off in (448, 498, 544):
        p.append(f'<path d="M128,{cy_off} C128,{cy_off+30} 352,{cy_off+30} 352,{cy_off}" fill="none" stroke="{INK}" stroke-width="1.8"/>')
    for vx, vy1, vy2 in [(184, 418, 466), (240, 424, 472), (296, 418, 466), (158, 462, 512), (214, 472, 522), (272, 472, 522), (324, 462, 512)]:
        p.append(f'<line x1="{vx}" y1="{vy1}" x2="{vx}" y2="{vy2}" stroke="{INK}" stroke-width="1.6"/>')

    # Chiseled Elder Futhark runes glowing faintly on the stone blocks (Ansuz, Mannaz, Raidho, Kenaz, Algiz)
    runes = [
        "M158,434 L158,456 M158,438 L170,444 M158,446 L170,452",  # Ansuz
        "M204,442 L204,464 M222,442 L222,464 M204,442 L222,456 M222,442 L204,456",  # Mannaz
        "M258,442 L258,464 M258,442 L270,448 L258,454 L272,464",  # Raidho
        "M308,436 L308,458 M308,446 L298,436 M308,446 L318,436",  # Algiz
        "M234,488 L234,514 M224,496 L244,506 M244,496 L224,506",  # Gebo/Hagalaz
    ]
    for rpath in runes:
        p.append(f'<path d="{rpath}" fill="none" stroke="{INK}" stroke-width="2.6" stroke-linecap="round"/>')
        p.append(f'<path d="{rpath}" fill="none" stroke="{ICE_LT}" stroke-width="1.0" stroke-linecap="round" opacity="0.8"/>')

    # Massive gnarled foreground ash roots clasping the base of the stone well
    for rpath in [
        "M16,482 C62,486 108,524 148,572 C172,598 184,614 192,624",
        "M464,476 C412,486 368,528 328,576 C306,600 296,614 288,624",
    ]:
        p.append(f'<path d="{rpath}" fill="none" stroke="{INK}" stroke-width="26" stroke-linecap="round"/>')
        p.append(f'<path d="{rpath}" fill="none" stroke="#624E3B" stroke-width="19" stroke-linecap="round"/>')
        p.append(f'<path d="{rpath}" fill="none" stroke="url(#wood-bark)" stroke-width="18" stroke-linecap="round"/>')
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


# 21. norse-brimir — Engraved great mead-hall interior with carved dragon-beam rafters and overflowing drinking horn on a trestle table
@scene("norse-brimir")
def draw_brimir() -> str:
    extra = """
    <radialGradient id="hall-hearth" cx="50%" cy="56%" r="54%">
      <stop offset="0%" stop-color="#F7DA8C" stop-opacity="0.92"/>
      <stop offset="48%" stop-color="#B86B2E" stop-opacity="0.62"/>
      <stop offset="100%" stop-color="#1C1410" stop-opacity="1"/>
    </radialGradient>
    """
    p = []
    # Warm timber-and-firelight interior perspective of the great mead-hall Brimir
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#hall-hearth)"/>')
    p.append('<rect x="16" y="16" width="448" height="440" fill="url(#cross-hatch)" opacity="0.45"/>')

    # Perspective timber rafters & carved dragon-beam trusses receding into the hall
    p.append(f'<polygon points="16,16 240,16 142,390 16,440" fill="#2A1F18" stroke="{INK}" stroke-width="2"/>')
    p.append(f'<polygon points="464,16 240,16 338,390 464,440" fill="#231913" stroke="{INK}" stroke-width="2"/>')
    for i in range(4):
        scale = 1.0 - i * 0.19
        w = 224 * scale
        y_top = 26 + i * 54
        y_side = 158 + i * 52
        p.append(
            f'<path d="M{240-w:.1f},{y_side:.1f} L240,{y_top:.1f} L{240+w:.1f},{y_side:.1f}" '
            f'fill="none" stroke="{INK}" stroke-width="{18*scale:.1f}"/>'
            f'<path d="M{240-w:.1f},{y_side:.1f} L240,{y_top:.1f} L{240+w:.1f},{y_side:.1f}" '
            f'fill="none" stroke="#5A422D" stroke-width="{12*scale:.1f}"/>'
        )
        # Carved horizontal tie-beam with dragon-head bosses
        ty = y_top + 64 * scale
        p.append(
            f'<line x1="{240-w*0.66:.1f}" y1="{ty:.1f}" x2="{240+w*0.66:.1f}" y2="{ty:.1f}" '
            f'stroke="{INK}" stroke-width="{11*scale:.1f}"/>'
            f'<line x1="{240-w*0.66:.1f}" y1="{ty:.1f}" x2="{240+w*0.66:.1f}" y2="{ty:.1f}" '
            f'stroke="#735539" stroke-width="{6.5*scale:.1f}"/>'
        )
    # Carved dragon-head prows jutting from the foreground roof beam
    for sx, flip in [(106, 1), (374, -1)]:
        p.append(
            f'<g transform="translate({sx},118) scale({flip},1)">'
            f'<path d="M-24,-10 C4,-18 32,-6 44,12 L26,14 L38,24 C14,26 -10,18 -24,10 Z" fill="#6E5136" stroke="{INK}" stroke-width="2"/>'
            f'<circle cx="18" cy="2" r="2.8" fill="{GOLD_LT}"/>'
            f'</g>'
        )

    # Hanging wrought-iron candle chandelier suspended from the central ridge beam
    p.append(
        f'<line x1="240" y1="20" x2="240" y2="218" stroke="{INK}" stroke-width="3.2"/>'
        f'<ellipse cx="240" cy="224" rx="58" ry="12" fill="none" stroke="{INK}" stroke-width="5"/>'
    )
    for cx in (194, 218, 240, 262, 286):
        p.append(
            f'<rect x="{cx-3}" y="206" width="6" height="16" fill="{PARCH}" stroke="{INK}" stroke-width="1"/>'
            f'<path d="M{cx},194 Q{cx+4},201 {cx},206 Q{cx-4},201 {cx},194 Z" fill="{GOLD_LT}"/>'
        )

    # Heavy foreground oak trestle table spanning the lower third
    p.append(
        f'<polygon points="16,456 84,386 396,386 464,456 464,518 16,518" fill="#634830" stroke="{INK}" stroke-width="2.6"/>'
        f'<polygon points="16,456 84,386 396,386 464,456" fill="#826142" stroke="{INK}" stroke-width="2.2"/>'
        f'<polygon points="16,456 84,386 396,386 464,456" fill="url(#wood-bark)" opacity="0.45"/>'
        f'<rect x="16" y="518" width="448" height="106" fill="#2A1D15" stroke="{INK}" stroke-width="2"/>'
        f'<rect x="16" y="518" width="448" height="106" fill="url(#cross-hatch-heavy)" opacity="0.65"/>'
        # Carved trestle legs
        f'<polygon points="74,518 118,518 102,624 52,624" fill="#4A3423" stroke="{INK}" stroke-width="2.2"/>'
        f'<polygon points="362,518 406,518 428,624 378,624" fill="#4A3423" stroke="{INK}" stroke-width="2.2"/>'
    )

    # Ornate silver-mounted overflowing drinking horn resting on a carved bronze stand on the trestle table
    # Bronze cradle stand
    p.append(
        f'<path d="M168,452 L192,418 M296,452 L274,414 M156,454 L314,454" stroke="{INK}" stroke-width="6" stroke-linecap="round"/>'
        f'<path d="M168,452 L192,418 M296,452 L274,414 M156,454 L314,454" stroke="{GOLD}" stroke-width="2.6" stroke-linecap="round"/>'
    )
    # Grand curving engraved aurochs drinking horn
    p.append(
        f'<path d="M126,334 C132,424 224,452 316,406 C356,386 376,348 386,312 '
        f'C362,344 328,364 286,374 C224,388 188,362 184,322 Z" fill="{PARCH}" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M126,334 C132,424 224,452 316,406 C356,386 376,348 386,312 C348,376 238,412 152,374 Z" fill="{INK2}" fill-opacity="0.32"/>'
        f'<path d="M126,334 C132,424 224,452 316,406 C356,386 376,348 386,312 C362,344 328,364 286,374 C224,388 188,362 184,322 Z" fill="url(#hatch-diag)" opacity="0.35"/>'
        # Engraved silver-gold rim mounts & terminal cap
        f'<path d="M122,334 Q155,346 188,322 L185,342 Q155,364 126,352 Z" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M236,382 L254,378 L258,422 L238,426 Z" fill="url(#gold-grad)" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M362,336 L388,308 L378,348 Z" fill="url(#gold-grad)" stroke="{INK}" stroke-width="1.8"/>'
    )
    # Overflowing golden-cream mead foam spilling over the rim of the horn onto the oak table!
    p.append(
        f'<path d="M118,330 Q130,304 156,310 Q176,298 192,318 Q196,334 176,334 Q158,348 152,374 Q142,350 132,358 Q116,354 118,330 Z" '
        f'fill="#FFF5D4" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M144,368 Q142,404 134,434 Q126,448 148,448 Q166,448 156,432 Q150,404 150,368 Z" '
        f'fill="{GOLD_LT}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.3"/>'
    )
    return wrap_plate("\n".join(p), border_variant=2, extra_defs=extra)


# 22. norse-folkvangr — Sunlit meadow of wildflowers and standing stones leading to Sessrumnir hall beneath a falcon-filled sky
@scene("norse-folkvangr")
def draw_folkvangr() -> str:
    extra = """
    <linearGradient id="folk-sky" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#6A8EA6"/>
      <stop offset="52%" stop-color="#C8D6CE"/>
      <stop offset="100%" stop-color="#FAF0CE"/>
    </linearGradient>
    <radialGradient id="folk-sun" cx="72%" cy="18%" r="36%">
      <stop offset="0%" stop-color="#FFFBE0" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#C8D6CE" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Bright open sunlit sky filled with soaring falcons (completely opposite mood & layout from brimir!)
    p.append('<rect x="16" y="16" width="448" height="330" fill="url(#folk-sky)"/>')
    p.append('<rect x="16" y="16" width="448" height="330" fill="url(#folk-sun)"/>')
    p.append(engraved_sky_lines(20, 300, step=4.8, color=SLATE, opacity=0.22, seed=221, gap_circle=(344, 112, 62)))

    # Engraved warm sun disc at upper right
    p.append(f'<circle cx="344" cy="112" r="32" fill="#FFF7D4" stroke="{GOLD_DK}" stroke-width="1.4"/>')

    # Soaring engraved falcons wheeling high in the sunlit sky
    falcons = [(108, 92, 1.0, -8), (186, 68, 0.85, 6), (262, 114, 0.72, -12), (382, 168, 0.78, 10), (144, 166, 0.65, -4)]
    for fx, fy, fsc, frot in falcons:
        p.append(
            f'<g transform="translate({fx},{fy}) rotate({frot}) scale({fsc})">'
            f'<path d="M-36,4 Q-16,-18 0,-4 Q16,-18 36,4 Q18,-4 6,6 L0,16 L-6,6 Q-18,-4 -36,4 Z" '
            f'fill="{INK2}" stroke="{INK}" stroke-width="1.2"/>'
            f'</g>'
        )

    # Gentle sunlit green hill rising in midground crowned by Sessrúmnir's long timber hall
    p.append(
        f'<path d="M16,336 Q134,274 246,296 T464,312 L464,624 L16,624 Z" fill="#8BA16E" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M16,422 Q156,374 294,412 T464,386 L464,624 L16,624 Z" fill="#6F8A56" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M16,512 Q188,476 342,508 T464,492 L464,624 L16,624 Z" fill="#526E42" stroke="{INK}" stroke-width="2"/>'
    )
    p.append('<rect x="16" y="320" width="448" height="304" fill="url(#hatch-h)" opacity="0.22"/>')

    # Sessrúmnir Hall nestled atop the sunlit hill in the distance
    p.append(
        f'<g transform="translate(242,276)">'
        f'<rect x="-64" y="0" width="128" height="30" fill="{PARCH}" stroke="{INK}" stroke-width="1.8"/>'
        f'<polygon points="-74,2 0,-36 74,2" fill="#8C5436" stroke="{INK}" stroke-width="2"/>'
        f'<path d="M-6,-34 L-16,-48 M6,-34 L16,-48" stroke="{INK}" stroke-width="2"/>'
        f'<rect x="-10" y="10" width="20" height="20" rx="8" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.4"/>'
        f'<line x1="-42" y1="0" x2="-42" y2="30" stroke="{INK}" stroke-width="1.2"/>'
        f'<line x1="42" y1="0" x2="42" y2="30" stroke="{INK}" stroke-width="1.2"/>'
        f'</g>'
    )

    # Winding pale sunlit meadow footpath leading from foreground up to Sessrúmnir
    p.append(
        f'<path d="M236,306 C228,354 274,386 254,438 C232,494 148,538 158,624 L298,624 '
        f'C278,544 302,488 286,436 C272,390 250,352 248,306 Z" fill="{PARCH2}" stroke="{INK}" stroke-width="1.6"/>'
        f'<path d="M236,306 C228,354 274,386 254,438 C232,494 148,538 158,624 L298,624 '
        f'C278,544 302,488 286,436 C272,390 250,352 248,306 Z" fill="url(#stipple-dark)" opacity="0.22"/>'
    )

    # Weathered engraved standing stones (bautasteinar) flanking the meadow path
    stones = [
        ("M74,474 L86,348 L114,334 L132,356 L124,478 Z", "M112,336 L132,356 L124,478 L108,476 Z"),
        ("M346,456 L354,364 L378,348 L398,372 L392,458 Z", "M376,350 L398,372 L392,458 L374,458 Z"),
        ("M148,396 L154,334 L172,326 L180,398 Z", "M168,328 L180,398 L166,398 Z"),
    ]
    for st_main, st_sh in stones:
        p.append(f'<path d="{st_main}" fill="#B8B2A2" stroke="{INK}" stroke-width="2.2"/>')
        p.append(f'<path d="{st_sh}" fill="{INK2}" fill-opacity="0.38"/>')
        p.append(f'<path d="{st_main}" fill="url(#hatch-v)" opacity="0.45"/>')

    # Lush foreground wildflower meadow (engraved red poppies, white oxeye daisies, golden buttercups, tall grass)
    rng = random.Random(225)
    for _ in range(58):
        gx = rng.uniform(22, 458)
        gy = rng.uniform(504, 620)
        gh = rng.uniform(22, 52)
        bend = rng.uniform(-10, 10)
        p.append(f'<path d="M{gx:.1f},{gy:.1f} Q{gx+bend*0.5:.1f},{gy-gh*0.5:.1f} {gx+bend:.1f},{gy-gh:.1f}" fill="none" stroke="{INK}" stroke-width="1.3"/>')
        col = rng.choice([PARCH, GOLD_LT, EMBER_LT, "#F5E2A6"])
        r = rng.uniform(3.5, 6.2)
        p.append(f'<circle cx="{gx+bend:.1f}" cy="{gy-gh:.1f}" r="{r:.1f}" fill="{col}" stroke="{INK}" stroke-width="1.0"/>')
        p.append(f'<circle cx="{gx+bend:.1f}" cy="{gy-gh:.1f}" r="{r*0.35:.1f}" fill="{INK}"/>')
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 23. norse-jotunheim — Towering jagged glacier peaks and ice-bound stone fortress under swirling snow-squalls
@scene("norse-jotunheim")
def draw_jotunheim() -> str:
    extra = """
    <linearGradient id="glacier-sky" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#192A38"/>
      <stop offset="52%" stop-color="#456578"/>
      <stop offset="100%" stop-color="#A8C2CC"/>
    </linearGradient>
    """
    p = []
    # Frigid glacial sky
    p.append('<rect x="16" y="16" width="448" height="420" fill="url(#glacier-sky)"/>')
    p.append(engraved_sky_lines(20, 360, step=4.0, color=INK, opacity=0.35, seed=231))

    # Distant razor-sharp glacier spires
    p.append(
        engraved_mountain_range(
            [(16, 360), (74, 152), (128, 268), (192, 92), (248, 224), (324, 114), (392, 232), (446, 138), (464, 240)],
            base_y=490,
            lit_col=ICE_LT,
            shade_col=SLATE_DK,
            hatch="url(#cross-hatch)",
        )
    )

    # Sheer central ice-bound precipice crowned by the cyclopean stone fortress of Útgarðr
    p.append(
        f'<path d="M112,624 L156,318 L242,296 L332,322 L386,624 Z" fill="#6E8794" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M242,296 L332,322 L386,624 L246,624 Z" fill="{SLATE_DK}" fill-opacity="0.72"/>'
        f'<path d="M112,624 L156,318 L242,296 L332,322 L386,624 Z" fill="url(#hatch-diag)" opacity="0.55"/>'
    )
    # Cyclopean stone citadel walls, angular monolith towers & narrow glowing ice-blue slits
    p.append(
        f'<path d="M158,318 L158,218 L184,218 L184,244 L204,244 L204,174 L242,148 L278,174 L278,244 L298,244 L298,210 L328,210 L328,322 Z" '
        f'fill="#8E9FA8" stroke="{INK}" stroke-width="2.6"/>'
        f'<path d="M242,148 L278,174 L278,244 L298,244 L298,210 L328,210 L328,322 L242,322 Z" fill="#2B3D4A" fill-opacity="0.75"/>'
        f'<path d="M158,318 L158,218 L328,210 L328,322 Z" fill="url(#cross-hatch)" opacity="0.45"/>'
        # Frozen fortress gate & glowing icy windows
        f'<path d="M222,318 L222,262 Q242,244 262,262 L262,318 Z" fill="{INK}" stroke="{ICE_LT}" stroke-width="1.4"/>'
        f'<rect x="234" y="188" width="14" height="30" fill="{ICE_LT}" stroke="{INK}" stroke-width="1.3"/>'
        f'<rect x="168" y="246" width="8" height="22" fill="{ICE_LT}" stroke="{INK}" stroke-width="1.1"/>'
        f'<rect x="308" y="238" width="8" height="22" fill="{ICE_LT}" stroke="{INK}" stroke-width="1.1"/>'
    )

    # Foreground jagged glacial crevasse & frozen ridges framing left & right bottom
    p.append(
        f'<path d="M16,386 L138,476 L194,624 L16,624 Z" fill="#B8CFD6" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M16,386 L138,476 L194,624 L16,624 Z" fill="url(#hatch-diag-r)" opacity="0.48"/>'
        f'<path d="M464,398 L342,482 L292,624 L464,624 Z" fill="#324957" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M464,398 L342,482 L292,624 L464,624 Z" fill="url(#cross-hatch-heavy)" opacity="0.55"/>'
    )

    # Swirling diagonal snow-squall streaks & engraved snowflakes whipping across the entire plate
    rng = random.Random(236)
    for _ in range(44):
        sx = rng.uniform(16, 464)
        sy = rng.uniform(24, 590)
        sl = rng.uniform(32, 92)
        p.append(
            f'<line x1="{sx:.1f}" y1="{sy:.1f}" x2="{sx+sl:.1f}" y2="{sy+sl*0.34:.1f}" '
            f'stroke="#F5F8FA" stroke-width="{rng.uniform(0.9,2.0):.2f}" stroke-opacity="{rng.uniform(0.42,0.82):.2f}" stroke-linecap="round"/>'
        )
    for _ in range(38):
        p.append(f'<circle cx="{rng.uniform(22,458):.1f}" cy="{rng.uniform(24,610):.1f}" r="{rng.uniform(1.0,2.6):.1f}" fill="#FFFFFF" fill-opacity="0.82"/>')
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


# 24. norse-ymir — Primordial woodcut of a colossal frost-giant silhouette dissolving into rivers, clouds, and mountain ridges in Ginnungagap
@scene("norse-ymir")
def draw_ymir() -> str:
    extra = """
    <linearGradient id="ginnunga-bg" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#223646"/>
      <stop offset="48%" stop-color="#4A4D50"/>
      <stop offset="100%" stop-color="#8A3E24"/>
    </linearGradient>
    <linearGradient id="ymir-body" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#DCE6E8"/>
      <stop offset="48%" stop-color="#8A9CA2"/>
      <stop offset="100%" stop-color="#3C4C54"/>
    </linearGradient>
    """
    p = []
    # Primordial Ginnungagap void: Niflheim frost-blue on left meeting Muspellheim ember-ochre on right
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#ginnunga-bg)"/>')
    p.append(engraved_sky_lines(20, 620, step=4.5, color=INK, opacity=0.35, seed=241))

    # Swirling primordial clouds (Ymir's brains) billowing from the giant's upper brow into the upper sky
    p.append(
        f'<path d="M16,136 Q84,54 186,86 Q266,28 364,78 Q424,62 464,122 L464,220 Q356,178 242,196 Q128,168 16,214 Z" '
        f'fill="{PARCH}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M16,136 Q84,54 186,86 Q266,28 364,78 Q424,62 464,122 L464,220 Q356,178 242,196 Q128,168 16,214 Z" '
        f'fill="url(#hatch-h)" opacity="0.38"/>'
    )

    # Colossal primordial frost-giant silhouette (Ymir) emerging from Ginnungagap — sculpted craggy stone profile dissolving into mountains & rivers
    giant = (
        "M36,482 C44,378 64,286 98,218 L128,152 L172,126 L218,134 L236,162 L224,186 L252,216 "
        "L232,232 L238,252 L224,264 C272,248 332,268 386,322 C424,364 446,422 456,482 L36,482 Z"
    )
    p.append(f'<path d="{giant}" fill="url(#ymir-body)" stroke="{INK}" stroke-width="2.8"/>')
    p.append(f'<path d="{giant}" fill="url(#cross-hatch)" opacity="0.48"/>')
    # Shadowed crag facets across brow, cheek, and shoulder
    p.append(
        f'<path d="M172,126 L218,134 L236,162 L224,186 L252,216 L232,232 L188,212 L176,172 Z" fill="{PARCH}" fill-opacity="0.42"/>'
        f'<path d="M188,184 L222,188 M194,198 Q210,204 222,196" fill="none" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M128,152 L152,244 L108,368 M168,184 L182,272 L152,392" fill="none" stroke="{INK}" stroke-width="1.5" stroke-opacity="0.55"/>'
        # Mountain-crag shoulder ridges & pine-clad collarbones sprouting from Ymir's torso
        f'<polygon points="244,320 296,248 346,328" fill="{PARCH2}" stroke="{INK}" stroke-width="2.0"/>'
        f'<polygon points="296,248 346,328 308,328" fill="{SLATE_DK}" fill-opacity="0.65"/>'
        f'<polygon points="322,348 378,286 432,374" fill="{PARCH2}" stroke="{INK}" stroke-width="2.0"/>'
        f'<polygon points="378,286 432,374 388,374" fill="{SLATE_DK}" fill-opacity="0.65"/>'
    )

    # Flowing primordial rivers (Élivágar / Ymir's blood-sea) pouring out from his beard & chest into the lower abyss
    rivers = [
        "M212,262 C202,334 152,386 118,452 C92,504 134,564 106,624",
        "M238,274 C248,348 278,396 244,468 C218,522 256,574 236,624",
        "M286,336 C324,394 366,438 342,516 C326,568 358,598 372,624",
    ]
    for rv in rivers:
        p.append(f'<path d="{rv}" fill="none" stroke="{INK}" stroke-width="24" stroke-linecap="round"/>')
        p.append(f'<path d="{rv}" fill="none" stroke="{ICE_LT}" stroke-width="18" stroke-linecap="round"/>')
        p.append(f'<path d="{rv}" fill="none" stroke="{SEA}" stroke-width="12" stroke-dasharray="18 8" stroke-linecap="round"/>')

    # Primordial surging sea waves at the base of Ginnungagap
    p.append(engraved_waves(476, 624, rows=4, seed=246, fill_col=SLATE_DK, foam_col=ICE_LT))
    # Subtle sparks drifting from Muspellheim on the right
    p.append(engraved_stars(26, 40, 440, seed=248, color=GOLD_LT))
    return wrap_plate("\n".join(p), border_variant=2, extra_defs=extra)


# 25. norse-urd — Ancient Norse woman's hands drawing white wool from a carved distaff beside the misty well of past fate
@scene("norse-urd")
def draw_urd() -> str:
    extra = """
    <linearGradient id="urd-bg" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#222C34"/>
      <stop offset="56%" stop-color="#4B5B62"/>
      <stop offset="100%" stop-color="#1A2930"/>
    </linearGradient>
    <radialGradient id="thread-glow" cx="52%" cy="44%" r="36%">
      <stop offset="0%" stop-color="#FFFDF2" stop-opacity="0.88"/>
      <stop offset="55%" stop-color="#D6DEC8" stop-opacity="0.25"/>
      <stop offset="100%" stop-color="#222C34" stop-opacity="0"/>
    </radialGradient>
    """
    p = []
    # Atmospheric dusky twilight backdrop over the misty well of Urðarbrunnr
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#urd-bg)"/>')
    p.append('<rect x="16" y="16" width="448" height="480" fill="url(#thread-glow)"/>')
    p.append(engraved_sky_lines(20, 460, step=4.4, color=INK, opacity=0.35, seed=251))

    # Misty dark waters of Urðarbrunnr rippling in the lower quarter with pale mist tendrils
    p.append(engraved_waves(468, 624, rows=4, seed=252, fill_col="#182B32", foam_col=ICE_LT))
    p.append(
        f'<path d="M16,472 Q128,434 240,462 T464,448 L464,518 L16,518 Z" fill="{PARCH}" fill-opacity="0.28"/>'
    )

    # Tall carved Nordic wooden distaff (rokkur) rising diagonally on the left with a cloud of carded white fleece
    p.append(f'<line x1="88" y1="620" x2="178" y2="92" stroke="{INK}" stroke-width="16" stroke-linecap="round"/>')
    p.append(f'<line x1="88" y1="620" x2="178" y2="92" stroke="#7A5A3A" stroke-width="10" stroke-linecap="round"/>')
    # Carved knotwork finial at top of distaff
    p.append(
        f'<circle cx="180" cy="84" r="14" fill="url(#gold-grad)" stroke="{INK}" stroke-width="2.2"/>'
        f'<circle cx="180" cy="84" r="6" fill="{PARCH}" stroke="{INK}" stroke-width="1.2"/>'
    )
    # Cloud of unspun white wool fleece tied around the upper distaff with a woven crimson ribbon
    p.append(
        f'<path d="M132,126 C104,148 96,214 114,264 C138,292 186,284 206,248 C222,204 214,144 182,118 Z" '
        f'fill="#F6F0DF" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M132,126 C104,148 96,214 114,264 C138,292 186,284 206,248 C222,204 214,144 182,118 Z" '
        f'fill="url(#hatch-diag)" opacity="0.28"/>'
        # Soft engraved wool wisps
        f'<path d="M124,158 Q154,174 192,162 M116,196 Q156,214 202,198 M122,238 Q158,252 194,236" '
        f'fill="none" stroke="{INK3}" stroke-width="1.2" stroke-opacity="0.55"/>'
        f'<path d="M112,244 Q158,260 202,240" fill="none" stroke="{EMBER}" stroke-width="5"/>'
    )

    # Luminous spun thread of past fate drawn diagonally from the fleece through both hands down to a spinning drop-spindle
    p.append(
        f'<path d="M196,232 C238,252 268,266 312,296 C348,322 362,366 356,432" '
        f'fill="none" stroke="#FFFDF4" stroke-width="3.6" stroke-linecap="round"/>'
        f'<path d="M196,232 C238,252 268,266 312,296 C348,322 362,366 356,432" '
        f'fill="none" stroke="{GOLD_LT}" stroke-width="6.5" stroke-opacity="0.35"/>'
    )
    # Carved soapstone & wood drop-spindle hanging over the misty well at lower right
    p.append(
        f'<g transform="translate(356,444) rotate(8)">'
        f'<line x1="0" y1="-44" x2="0" y2="56" stroke="{INK}" stroke-width="6" stroke-linecap="round"/>'
        f'<line x1="0" y1="-44" x2="0" y2="56" stroke="#8C6842" stroke-width="3" stroke-linecap="round"/>'
        f'<ellipse cx="0" cy="18" rx="28" ry="12" fill="#A6A298" stroke="{INK}" stroke-width="2.2"/>'
        f'<ellipse cx="0" cy="-6" rx="14" ry="20" fill="#F6F0DF" stroke="{INK}" stroke-width="1.6"/>'
        f'</g>'
    )

    # Ancient Norse woman's hands emerging from embroidered dark wool sleeves on the right & left-bottom, delicately pinching & drawing the thread
    # Upper-right hand pinching wool from the distaff
    p.append(
        f'<g transform="translate(278,248) rotate(-14)">'
        # Embroidered linen/wool sleeve entering from right margin
        f'<path d="M62,-26 L210,-52 L218,32 L64,34 Z" fill="#2A262A" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M62,-26 L84,-28 L86,34 L64,34 Z" fill="{EMBER}" stroke="{INK}" stroke-width="1.8"/>'
        f'<line x1="74" y1="-26" x2="76" y2="34" stroke="{GOLD_LT}" stroke-width="1.6" stroke-dasharray="4 3"/>'
        # Sculpted weathered hand & delicate fingers drawing the white wool
        f'<path d="M64,-20 C36,-24 12,-14 -14,-8 L-48,-4 C-56,-2 -56,8 -46,10 L-12,8 '
        f'L-42,18 C-48,22 -44,30 -34,28 L-4,20 L-22,34 C-26,38 -20,44 -12,42 L18,30 C38,34 52,32 64,28 Z" '
        f'fill="{PARCH2}" stroke="{INK}" stroke-width="2.2"/>'
        f'<path d="M12,-4 Q28,-2 44,-6 M14,8 Q30,10 46,6" fill="none" stroke="{INK3}" stroke-width="1.1"/>'
        f'</g>'
    )
    # Lower-right hand twisting the thread gracefully above the spindle
    p.append(
        f'<g transform="translate(332,342) rotate(12)">'
        f'<path d="M48,-18 L168,-8 L160,64 L44,40 Z" fill="#232024" stroke="{INK}" stroke-width="2.4"/>'
        f'<path d="M48,-18 L68,-16 L64,44 L44,40 Z" fill="{EMBER}" stroke="{INK}" stroke-width="1.8"/>'
        f'<path d="M46,-14 C22,-22 -4,-20 -28,-8 L-44,2 C-48,10 -40,16 -30,12 L-8,4 '
        f'L-26,20 C-30,26 -22,34 -12,28 L12,18 C24,28 36,34 46,34 Z" fill="{PARCH2}" stroke="{INK}" stroke-width="2.2"/>'
        f'</g>'
    )
    return wrap_plate("\n".join(p), border_variant=0, extra_defs=extra)


# 26. norse-verdandi — Vertical Nordic warp-weighted loom with hanging clay loom-weights weaving an intricate tapestry of present destiny
@scene("norse-verdandi")
def draw_verdandi() -> str:
    extra = """
    <linearGradient id="loom-wall" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#EFE4CA"/>
      <stop offset="100%" stop-color="#CBB68E"/>
    </linearGradient>
    """
    p = []
    # Warm sunlit archival manuscript parchment backdrop (completely distinct from urd's dark night well!)
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#loom-wall)"/>')
    p.append('<rect x="16" y="16" width="448" height="608" fill="url(#hatch-h)" opacity="0.22"/>')

    # Heavy timber floor planks at bottom
    p.append(f'<rect x="16" y="556" width="448" height="68" fill="#6E543B" stroke="{INK}" stroke-width="2.2"/>')
    p.append('<rect x="16" y="556" width="448" height="68" fill="url(#wood-bark)" opacity="0.5"/>')

    # Upright Nordic warp-weighted loom (kljásteinavefstaður) heavy oak A-frame uprights & top cloth-beam
    # Left & right sturdy timber uprights
    p.append(f'<rect x="64" y="48" width="28" height="534" fill="#5A422C" stroke="{INK}" stroke-width="2.6"/>')
    p.append(f'<rect x="388" y="48" width="28" height="534" fill="#5A422C" stroke="{INK}" stroke-width="2.6"/>')
    p.append('<rect x="64" y="48" width="28" height="534" fill="url(#wood-bark)" opacity="0.7"/>')
    p.append('<rect x="388" y="48" width="28" height="534" fill="url(#wood-bark)" opacity="0.7"/>')
    # Top revolving cloth-beam with notched wooden brackets & rolled woven cloth
    p.append(f'<rect x="42" y="72" width="396" height="32" rx="6" fill="#735539" stroke="{INK}" stroke-width="2.6"/>')
    p.append(f'<rect x="92" y="68" width="296" height="40" rx="8" fill="{EMBER}" stroke="{INK}" stroke-width="2.2"/>')
    p.append('<rect x="92" y="68" width="296" height="40" rx="8" fill="url(#cross-hatch)" opacity="0.38"/>')

    # Horizontal heddle rod & shed bar across the lower-middle
    p.append(f'<rect x="52" y="388" width="376" height="14" rx="3" fill="#6B4F35" stroke="{INK}" stroke-width="2.2"/>')

    # Taut vertical warp threads descending from the tapestry all the way down to the hanging clay loom-weights
    for wx in range(106, 378, 12):
        p.append(f'<line x1="{wx}" y1="108" x2="{wx}" y2="514" stroke="{INK}" stroke-width="1.35" stroke-opacity="0.78"/>')
        p.append(f'<line x1="{wx+1.5}" y1="108" x2="{wx+1.5}" y2="514" stroke="{PARCH}" stroke-width="0.6" stroke-opacity="0.55"/>')

    # Richly patterned half-woven Nordic tapestry of present destiny (upper half of loom, geometric diamonds, Yggdrasil & sun motifs)
    p.append(f'<rect x="94" y="108" width="292" height="234" fill="#2A3C4A" stroke="{INK}" stroke-width="2.6"/>')
    # Woven horizontal tapestry frieze bands (crimson, ochre-gold, slate-blue, cream wool)
    bands = [
        (108, 34, EMBER),
        (142, 42, GOLD),
        (184, 72, "#243642"),
        (256, 42, MOSS),
        (298, 44, EMBER),
    ]
    for by, bh, bcol in bands:
        p.append(f'<rect x="94" y="{by}" width="292" height="{bh}" fill="{bcol}" stroke="{INK}" stroke-width="1.6"/>')
    # Geometric Nordic diamond & step-fret tapestry patterns woven into each band
    for dx in range(114, 370, 32):
        p.append(f'<polygon points="{dx},114 {dx+12},125 {dx},136 {dx-12},125" fill="{PARCH}" stroke="{INK}" stroke-width="1.2"/>')
        p.append(f'<polygon points="{dx},306 {dx+12},320 {dx},334 {dx-12},320" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.2"/>')
        p.append(f'<path d="M{dx-14},174 L{dx},150 L{dx+14},174" fill="none" stroke="{INK}" stroke-width="2.2"/>')
        p.append(f'<path d="M{dx-14},266 L{dx},290 L{dx+14},266" fill="none" stroke="{PARCH}" stroke-width="2.0"/>')
    # Central woven Tree-of-Destiny & sun-wheel emblem in the middle navy band
    p.append(
        f'<g transform="translate(240,220)">'
        f'<polygon points="0,-30 28,0 0,30 -28,0" fill="{GOLD_LT}" stroke="{INK}" stroke-width="1.8"/>'
        f'<circle cx="0" cy="0" r="12" fill="{EMBER}" stroke="{INK}" stroke-width="1.4"/>'
        f'<path d="M-92,0 L-44,0 M44,0 L92,0 M-68,-16 L-68,16 M68,-16 L68,16" stroke="{PARCH}" stroke-width="2.4"/>'
        f'</g>'
    )
    p.append('<rect x="94" y="108" width="292" height="234" fill="url(#cross-hatch)" opacity="0.28"/>')

    # Carved wooden/bone weaving shuttle & batten sword resting diagonally across the active weaving edge
    p.append(
        f'<g transform="translate(244,344) rotate(-6)">'
        f'<path d="M-118,0 Q-64,-18 0,-18 Q64,-18 118,0 Q64,18 0,18 Q-64,18 -118,0 Z" fill="{PARCH}" stroke="{INK}" stroke-width="2.2"/>'
        f'<rect x="-46" y="-8" width="92" height="16" rx="6" fill="{GOLD}" stroke="{INK}" stroke-width="1.5"/>'
        f'<path d="M-38,-8 L-38,8 M-24,-8 L-24,8 M-10,-8 L-10,8 M4,-8 L4,8 M18,-8 L18,8 M32,-8 L32,8" stroke="{INK}" stroke-width="1.2"/>'
        f'</g>'
    )

    # Row of authentic perforated clay/soapstone Nordic loom-weights hanging along the bottom warp bundles
    for i, lx in enumerate(range(112, 376, 29)):
        ly = 514 + (i % 2) * 14
        p.append(
            f'<g transform="translate({lx},{ly})">'
            f'<path d="M-10,-10 C-14,4 -12,24 0,28 C12,24 14,4 10,-10 Z" fill="#9E7E62" stroke="{INK}" stroke-width="2.0"/>'
            f'<path d="M0,-10 C10,-10 14,4 12,24 L0,28 Z" fill="{INK2}" fill-opacity="0.32"/>'
            f'<circle cx="0" cy="-2" r="3.4" fill="{PARCH}" stroke="{INK}" stroke-width="1.2"/>'
            f'</g>'
        )
    return wrap_plate("\n".join(p), border_variant=1, extra_defs=extra)


def render_svg_to_webp(cid: str, svg_text: str, tmpdir: Path) -> Path:
    html_path = tmpdir / f"{cid}.html"
    png_path = tmpdir / f"{cid}.png"
    html_path.write_text(
        f'<!DOCTYPE html><html><head><meta charset="utf-8">'
        f'<style>html,body{{margin:0;padding:0;width:960px;height:1280px;overflow:hidden;background:#e8dcc4;}}</style>'
        f'</head><body>{svg_text}</body></html>',
        encoding="utf-8",
    )
    cmd = [
        CHROME_BIN,
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--window-size=960,1280",
        f"--screenshot={png_path}",
        f"file://{html_path}",
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    # Downsample 960x1280 -> 480x640 with LANCZOS + subtle archival ink sharpening
    im = Image.open(png_path).convert("RGB")
    if im.size != (960, 1280):
        im = im.crop((0, 0, min(im.width, 960), min(im.height, 1280)))
    im = im.resize((480, 640), Image.Resampling.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=0.8, percent=45, threshold=2))

    # Encode WebP with adaptive quality strictly <= 55 KB (target <= 53 KB for safety margin)
    out_path = CARDS_DIR / f"{cid}.webp"
    for q in (88, 84, 80, 76, 72, 68, 64, 58, 52):
        im.save(out_path, "WEBP", quality=q, method=6)
        if out_path.stat().st_size <= 54 * 1024:
            break
    return out_path


def compute_metrics(path: Path) -> dict:
    size = path.stat().st_size
    with Image.open(path) as im:
        w, h = im.size
        gray = im.convert("L")
        std = round(ImageStat.Stat(gray).stddev[0], 2)
        hist = gray.histogram()
        total = sum(hist) or 1
        entropy = 0.0
        for c in hist:
            if c > 0:
                p = c / total
                entropy -= p * math.log2(p)
        edges = gray.filter(ImageFilter.FIND_EDGES)
        edge_mean = round(ImageStat.Stat(edges).mean[0], 2)

        def pct(q):
            acc = 0
            target = total * q
            for i, c in enumerate(hist):
                acc += c
                if acc >= target:
                    return i
            return 255

        p05, p95 = pct(0.05), pct(0.95)
        small = gray.resize((9, 8), Image.Resampling.LANCZOS)
        px = list(small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata())
        bits = 0
        for row in range(8):
            base = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
        return {
            "w": w,
            "h": h,
            "kb": round(size / 1024, 2),
            "entropy": round(entropy, 2),
            "edge": edge_mean,
            "std": std,
            "spread": p95 - p05,
            "dhash": bits,
        }


def hamming(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def write_manifest() -> None:
    MANIFEST_OUT.parent.mkdir(parents=True, exist_ok=True)
    data = {}
    for cid, title in CARD_META:
        data[cid] = {
            "file": f"img/cards/{cid}.webp",
            "title": title,
            "license": "CC0",
            "artist": ARTIST,
            "page": "",
            "v": 3,
            "thumb": f"img/thumbs/{cid}.webp",
        }
    MANIFEST_OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def build_contact_sheets() -> None:
    # Full 26-card contact sheet (6x5 grid at 240x320 per card)
    cols, rows = 6, 5
    cw, ch = 240, 320
    pad = 10
    lbl_h = 26
    sheet = Image.new("RGB", (cols * (cw + pad) + pad, rows * (ch + lbl_h + pad) + pad), (22, 20, 18))
    draw = ImageDraw.Draw(sheet)
    for idx, (cid, _) in enumerate(CARD_META):
        im = Image.open(CARDS_DIR / f"{cid}.webp").convert("RGB").resize((cw, ch), Image.Resampling.LANCZOS)
        r, c = divmod(idx, cols)
        x = pad + c * (cw + pad)
        y = pad + r * (ch + lbl_h + pad)
        sheet.paste(im, (x, y))
        draw.text((x + 4, y + ch + 5), f"{idx+1:02d}. {cid}", fill=(238, 224, 194))
    sheet.save("/tmp/batch07_contact_sheet.png")

    # Also save 2 high-res detail sheets (13 cards each at 300x400) for close visual QA
    for part, chunk in [(1, CARD_META[:13]), (2, CARD_META[13:])]:
        dc, dr = 5, 3
        dw, dh = 300, 400
        sh = Image.new("RGB", (dc * (dw + pad) + pad, dr * (dh + lbl_h + pad) + pad), (22, 20, 18))
        drw = ImageDraw.Draw(sh)
        for i, (cid, _) in enumerate(chunk):
            im = Image.open(CARDS_DIR / f"{cid}.webp").convert("RGB").resize((dw, dh), Image.Resampling.LANCZOS)
            r, c = divmod(i, dc)
            x = pad + c * (dw + pad)
            y = pad + r * (dh + lbl_h + pad)
            sh.paste(im, (x, y))
            drw.text((x + 4, y + dh + 5), cid, fill=(238, 224, 194))
        sh.save(f"/tmp/batch07_detail_{part}.png")


def main() -> int:
    only = set(sys.argv[1:])
    targets = [cid for cid, _ in CARD_META if not only or cid in only]
    missing_scenes = [cid for cid in targets if cid not in SCENES]
    if missing_scenes:
        print(f"ERROR: Missing scene functions for: {missing_scenes}")
        return 1

    with tempfile.TemporaryDirectory(prefix="batch07_") as td:
        tmpdir = Path(td)
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
            futs = {ex.submit(render_svg_to_webp, cid, SCENES[cid](), tmpdir): cid for cid in targets}
            for fut in concurrent.futures.as_completed(futs):
                cid = futs[fut]
                fut.result()
                print(f"  rendered {cid}.webp")

    write_manifest()
    build_contact_sheets()

    # Self-QA Gate
    print("\n=== Batch 7 Self-QA Metrics ===")
    metrics = {}
    failures = []
    for cid, _ in CARD_META:
        m = compute_metrics(CARDS_DIR / f"{cid}.webp")
        metrics[cid] = m
        ok = (
            m["w"] == 480
            and m["h"] == 640
            and m["kb"] <= 55.0
            and m["entropy"] >= 4.5
            and m["edge"] >= 12.0
            and m["std"] >= 38.0
            and m["spread"] >= 90
        )
        flag = "OK" if ok else "FAIL"
        print(
            f"  [{flag}] {cid:20s} {m['w']}x{m['h']} {m['kb']:5.1f}KB "
            f"ent={m['entropy']:.2f} edge={m['edge']:5.2f} std={m['std']:5.2f} spr={m['spread']:3d}"
        )
        if not ok:
            failures.append(f"{cid}: {m}")

    # Pairwise dHash against Batch 7 + all other norse-* cards
    all_norse = sorted(p.stem for p in CARDS_DIR.glob("norse-*.webp"))
    all_hashes = {}
    for cid in all_norse:
        all_hashes[cid] = metrics[cid]["dhash"] if cid in metrics else compute_metrics(CARDS_DIR / f"{cid}.webp")["dhash"]

    min_d = 64
    min_pair = None
    b7_set = {cid for cid, _ in CARD_META}
    for i, a in enumerate(all_norse):
        for b in all_norse[i + 1 :]:
            if a not in b7_set and b not in b7_set:
                continue
            d = hamming(all_hashes[a], all_hashes[b])
            if d < min_d:
                min_d = d
                min_pair = (a, b)
            if d <= 8:
                failures.append(f"dHash collision <= 8: {a} <-> {b} (dist={d})")
    print(f"\nMin dHash distance involving Batch 7 across all {len(all_norse)} norse-* cards: {min_d} ({min_pair})")

    if failures:
        print("\nFAILURES:")
        for f in failures:
            print("  -", f)
        return 1
    print("\nALL 26 PLATES PASSED SELF-QA GATE!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
