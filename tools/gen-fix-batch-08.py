#!/usr/bin/env python3
"""
Art Fix Batch 8 Generator — 20 Archaeological Copperplate & Lithograph Plates
(12 Egypt — Description de l'Égypte aesthetic; 8 Mesopotamia — Layard's Monuments of Nineveh aesthetic)

Pipeline:
  1. Generate bespoke 960x1280 (2x supersampled) archaeological engraving SVGs.
  2. Render via headless Chromium (/usr/bin/google-chrome) in parallel.
  3. Composite with procedural fibrous papyrus / laid-rag folio paper, copperplate
     plate-mark bevel, archival foxing, and subtle ink grain in Pillow.
  4. Downsample (LANCZOS) to 480x640 and encode adaptive WebP <= 55 KB.
  5. Write tools/fix-manifests/batch-08.json, render contact sheet PNG, and run QA gate.
"""

import concurrent.futures
import json
import math
import os
import random
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "img" / "cards"
FIX_MANIFEST_PATH = ROOT / "tools" / "fix-manifests" / "batch-08.json"
WORK_DIR = Path("/tmp/batch08_render")
CONTACT_SHEET = Path("/tmp/batch-08-contact-sheet.png")
CHROME = "/usr/bin/google-chrome"

W2, H2 = 960, 1280
W1, H1 = 480, 640

ARTIST_EGYPT = "Description de l'Égypte Copperplate Workshop"
ARTIST_MES = "Monuments of Nineveh Archaeological Print Workshop"

# ─────────────────────────────────────────────────────────────────────────────
# Shared SVG Defs: Burin Hatching, Stippling, Lithograph Washes & Filters
# ─────────────────────────────────────────────────────────────────────────────

def shared_defs(seed: int) -> str:
    return f"""<defs>
  <filter id="etch" x="-3%" y="-3%" width="106%" height="106%">
    <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="{seed}" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="1.4" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <filter id="softShadow" x="-10%" y="-10%" width="120%" height="120%">
    <feDropShadow dx="3" dy="5" stdDeviation="4" flood-color="#2b1e12" flood-opacity="0.28"/>
  </filter>

  <!-- Copperplate Engraving Hatching Patterns -->
  <pattern id="hatch45" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <line x1="0" y1="0" x2="0" y2="8" stroke="#2c2117" stroke-width="1.05" stroke-opacity="0.52"/>
  </pattern>
  <pattern id="hatch135" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(135)">
    <line x1="0" y1="0" x2="0" y2="8" stroke="#2c2117" stroke-width="1.0" stroke-opacity="0.48"/>
  </pattern>
  <pattern id="hatchFine45" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
    <line x1="0" y1="0" x2="0" y2="5" stroke="#231910" stroke-width="0.9" stroke-opacity="0.58"/>
  </pattern>
  <pattern id="crossHatch" width="7" height="7" patternUnits="userSpaceOnUse">
    <path d="M0,0 L7,7 M7,0 L0,7" stroke="#221810" stroke-width="0.95" stroke-opacity="0.46"/>
  </pattern>
  <pattern id="denseCross" width="5" height="5" patternUnits="userSpaceOnUse">
    <path d="M0,0 L5,5 M5,0 L0,5 M0,2.5 L5,2.5" stroke="#1b130c" stroke-width="0.9" stroke-opacity="0.62"/>
  </pattern>
  <pattern id="hatchH" width="12" height="5" patternUnits="userSpaceOnUse">
    <line x1="0" y1="2.5" x2="12" y2="2.5" stroke="#302418" stroke-width="0.9" stroke-opacity="0.42"/>
  </pattern>
  <pattern id="hatchHLight" width="16" height="7" patternUnits="userSpaceOnUse">
    <line x1="0" y1="3.5" x2="16" y2="3.5" stroke="#4a3928" stroke-width="0.85" stroke-opacity="0.28"/>
  </pattern>
  <pattern id="hatchV" width="6" height="12" patternUnits="userSpaceOnUse">
    <line x1="3" y1="0" x2="3" y2="12" stroke="#2b2016" stroke-width="0.9" stroke-opacity="0.44"/>
  </pattern>
  <pattern id="stippleLight" width="14" height="14" patternUnits="userSpaceOnUse">
    <circle cx="2" cy="3" r="0.85" fill="#3b2c1e" opacity="0.38"/>
    <circle cx="9" cy="2" r="0.7" fill="#3b2c1e" opacity="0.32"/>
    <circle cx="6" cy="8" r="0.9" fill="#3b2c1e" opacity="0.35"/>
    <circle cx="12" cy="11" r="0.8" fill="#3b2c1e" opacity="0.36"/>
    <circle cx="3" cy="12" r="0.65" fill="#3b2c1e" opacity="0.30"/>
  </pattern>
  <pattern id="stippleDense" width="10" height="10" patternUnits="userSpaceOnUse">
    <circle cx="2" cy="2" r="0.95" fill="#2a1f15" opacity="0.52"/>
    <circle cx="7" cy="3" r="0.85" fill="#2a1f15" opacity="0.48"/>
    <circle cx="4" cy="7" r="1.0" fill="#2a1f15" opacity="0.55"/>
    <circle cx="8" cy="8" r="0.8" fill="#2a1f15" opacity="0.45"/>
  </pattern>
  <pattern id="wavePat" width="36" height="14" patternUnits="userSpaceOnUse">
    <path d="M0,7 Q9,1 18,7 T36,7" fill="none" stroke="#283d4c" stroke-width="1.35" stroke-opacity="0.58"/>
    <path d="M0,12 Q9,6 18,12 T36,12" fill="none" stroke="#241c14" stroke-width="0.9" stroke-opacity="0.38"/>
  </pattern>
  <pattern id="masonryPat" width="60" height="32" patternUnits="userSpaceOnUse">
    <path d="M0,0 H60 M0,16 H60 M30,0 V16 M0,16 V32 M60,16 V32" fill="none" stroke="#5c4732" stroke-width="0.9" stroke-opacity="0.30"/>
  </pattern>

  <!-- Muted 19th-Century Hand-Tinted Lithograph Washes -->
  <linearGradient id="goldWash" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#e4c578"/>
    <stop offset="48%" stop-color="#c49542"/>
    <stop offset="100%" stop-color="#875d21"/>
  </linearGradient>
  <linearGradient id="ochreWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#dfbf86"/>
    <stop offset="55%" stop-color="#c39857"/>
    <stop offset="100%" stop-color="#8f6632"/>
  </linearGradient>
  <linearGradient id="stoneWash" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#e5d7bd"/>
    <stop offset="50%" stop-color="#cbb796"/>
    <stop offset="100%" stop-color="#9c8664"/>
  </linearGradient>
  <linearGradient id="graniteWash" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="#d7b497"/>
    <stop offset="52%" stop-color="#b48365"/>
    <stop offset="100%" stop-color="#7c523c"/>
  </linearGradient>
  <linearGradient id="lapisWash" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#4d6e8f"/>
    <stop offset="50%" stop-color="#2c4868"/>
    <stop offset="100%" stop-color="#192c42"/>
  </linearGradient>
  <linearGradient id="malachiteWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#6b8e78"/>
    <stop offset="55%" stop-color="#436652"/>
    <stop offset="100%" stop-color="#263f32"/>
  </linearGradient>
  <linearGradient id="terracottaWash" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#cf8762"/>
    <stop offset="52%" stop-color="#a65a3c"/>
    <stop offset="100%" stop-color="#6e3521"/>
  </linearGradient>
  <linearGradient id="crimsonWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#b8543d"/>
    <stop offset="55%" stop-color="#8c3222"/>
    <stop offset="100%" stop-color="#571d14"/>
  </linearGradient>
  <linearGradient id="sepiaWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#6e5740"/>
    <stop offset="55%" stop-color="#493726"/>
    <stop offset="100%" stop-color="#281d13"/>
  </linearGradient>
  <linearGradient id="skyEgypt" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#d6c29d" stop-opacity="0.72"/>
    <stop offset="55%" stop-color="#eadbc0" stop-opacity="0.45"/>
    <stop offset="100%" stop-color="#f2e7d0" stop-opacity="0.2"/>
  </linearGradient>
  <linearGradient id="nightSky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#1e2b3b"/>
    <stop offset="55%" stop-color="#2f4154"/>
    <stop offset="100%" stop-color="#6b6355"/>
  </linearGradient>
  <linearGradient id="waterDeep" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#4a697c"/>
    <stop offset="50%" stop-color="#2b4559"/>
    <stop offset="100%" stop-color="#172736"/>
  </linearGradient>
  <radialGradient id="sunGlow" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#f5df9c" stop-opacity="0.95"/>
    <stop offset="55%" stop-color="#d8a24a" stop-opacity="0.55"/>
    <stop offset="100%" stop-color="#c48a3a" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="abyssShadow" cx="50%" cy="55%" r="55%">
    <stop offset="0%" stop-color="#17110c" stop-opacity="0.92"/>
    <stop offset="60%" stop-color="#35271c" stop-opacity="0.55"/>
    <stop offset="100%" stop-color="#69533e" stop-opacity="0.05"/>
  </radialGradient>
</defs>"""


def folio_frame(style: str, plate_num: str, header_left: str, caption: str, subtitle: str) -> str:
    """Authentic 19th-century archaeological folio plate frame (Egypt or Nineveh)."""
    ink = "#241b13"
    muted = "#4e3d2c"
    if style == "egypt":
        # Corner lotus-rosette ornaments
        corners = []
        for cx, cy, sx, sy in [(62, 72, 1, 1), (898, 72, -1, 1), (62, 1188, 1, -1), (898, 1188, -1, -1)]:
            corners.append(f"""
            <g transform="translate({cx},{cy}) scale({sx},{sy})" stroke="{ink}" fill="none" stroke-width="1.3">
              <path d="M0,0 L28,0 M0,0 L0,28"/>
              <path d="M5,5 L22,5 L22,22 L5,22 Z" fill="#d9c49e" fill-opacity="0.55"/>
              <path d="M7,20 Q13,8 20,7 Q16,15 20,20 Q12,16 7,20 Z" fill="#b48a46" fill-opacity="0.65"/>
              <circle cx="13.5" cy="13.5" r="2.2" fill="{ink}"/>
            </g>""")
        ornaments = "".join(corners)
    else:
        # Assyrian stepped-crenellation & 8-petal rosette corners
        corners = []
        for cx, cy, sx, sy in [(62, 72, 1, 1), (898, 72, -1, 1), (62, 1188, 1, -1), (898, 1188, -1, -1)]:
            corners.append(f"""
            <g transform="translate({cx},{cy}) scale({sx},{sy})" stroke="{ink}" fill="none" stroke-width="1.3">
              <path d="M0,0 H28 V8 H20 V16 H12 V24 H0 Z" fill="#cbb694" fill-opacity="0.6"/>
              <circle cx="9" cy="9" r="5" fill="#9e623d" fill-opacity="0.55"/>
              <circle cx="9" cy="9" r="1.8" fill="{ink}"/>
            </g>""")
        ornaments = "".join(corners)

    return f"""
  <!-- Outer Plate-Mark & Double Copperplate Frame -->
  <rect x="34" y="34" width="892" height="1212" fill="none" stroke="#8a755a" stroke-width="1.0" stroke-opacity="0.55"/>
  <rect x="52" y="62" width="856" height="1136" fill="none" stroke="{ink}" stroke-width="2.2"/>
  <rect x="62" y="72" width="836" height="1116" fill="none" stroke="{ink}" stroke-width="1.15"/>
  <rect x="70" y="80" width="820" height="1044" fill="none" stroke="{muted}" stroke-width="0.9" stroke-opacity="0.7"/>
  {ornaments}
  <!-- Header Typography -->
  <text x="58" y="54" font-family="FreeSerif, Liberation Serif, DejaVu Serif, serif" font-size="17" letter-spacing="3.5" fill="{muted}">{header_left}</text>
  <text x="902" y="54" text-anchor="end" font-family="FreeSerif, Liberation Serif, DejaVu Serif, serif" font-size="18" font-weight="bold" letter-spacing="2.5" fill="{ink}">{plate_num}</text>
  <!-- Bottom Caption Band -->
  <line x1="70" y1="1124" x2="890" y2="1124" stroke="{ink}" stroke-width="1.2"/>
  <text x="480" y="1156" text-anchor="middle" font-family="FreeSerif, Liberation Serif, DejaVu Serif, serif" font-size="22" font-weight="bold" letter-spacing="3.5" fill="{ink}">{caption}</text>
  <text x="480" y="1179" text-anchor="middle" font-family="FreeSerif, Liberation Serif, DejaVu Serif, serif" font-size="14" font-style="italic" letter-spacing="1.6" fill="{muted}">{subtitle}</text>
  <!-- Engraved Archaeological Scale Bar -->
  <g transform="translate(380,1212)" stroke="{muted}" fill="none" stroke-width="1.1">
    <line x1="0" y1="0" x2="200" y2="0"/>
    <line x1="0" y1="-5" x2="0" y2="5"/><line x1="50" y1="-4" x2="50" y2="4"/>
    <line x1="100" y1="-5" x2="100" y2="5"/><line x1="150" y1="-4" x2="150" y2="4"/>
    <line x1="200" y1="-5" x2="200" y2="5"/>
    <rect x="0" y="-3" width="50" height="3" fill="{muted}" stroke="none"/>
    <rect x="100" y="-3" width="50" height="3" fill="{muted}" stroke="none"/>
  </g>
"""


def hieroglyph_column(x: float, y: float, count: int = 8, seed: int = 1) -> str:
    """Delicate engraved Egyptian hieroglyphic column for temple relief registers."""
    rng = random.Random(seed)
    ink = "#3b2c1e"
    out = [f'<g stroke="{ink}" fill="none" stroke-width="1.35" opacity="0.72">']
    out.append(f'<line x1="{x-22}" y1="{y-14}" x2="{x-22}" y2="{y+count*54}"/>')
    out.append(f'<line x1="{x+22}" y1="{y-14}" x2="{x+22}" y2="{y+count*54}"/>')
    for i in range(count):
        cy = y + i * 54 + 14
        kind = (i + rng.randint(0, 6)) % 7
        if kind == 0:  # ankh
            out.append(f'<ellipse cx="{x}" cy="{cy-10}" rx="5" ry="7"/><line x1="{x}" y1="{cy-3}" x2="{x}" y2="{cy+14}"/><line x1="{x-9}" y1="{cy+1}" x2="{x+9}" y2="{cy+1}"/>')
        elif kind == 1:  # water ripples (n)
            out.append(f'<path d="M{x-14},{cy-6} l4,-5 l4,5 l4,-5 l4,5 l4,-5 l4,5"/>')
            out.append(f'<path d="M{x-14},{cy+5} l4,-5 l4,5 l4,-5 l4,5 l4,-5 l4,5"/>')
        elif kind == 2:  # sun disc & mouth (r)
            out.append(f'<circle cx="{x}" cy="{cy-8}" r="6"/><circle cx="{x}" cy="{cy-8}" r="1.5" fill="{ink}"/>')
            out.append(f'<path d="M{x-13},{cy+7} Q{x},{cy-1} {x+13},{cy+7} Q{x},{cy+14} {x-13},{cy+7} Z"/>')
        elif kind == 3:  # reed leaf
            out.append(f'<path d="M{x-6},{cy+14} V{cy-12} Q{x+4},{cy-12} {x+4},{cy-2} L{x-6},{cy+2}" fill="{ink}" fill-opacity="0.18"/>')
            out.append(f'<path d="M{x+6},{cy+14} V{cy-12} Q{x+14},{cy-12} {x+14},{cy-2} L{x+6},{cy+2}" fill="{ink}" fill-opacity="0.18"/>')
        elif kind == 4:  # neb basket + loaf (t)
            out.append(f'<path d="M{x-11},{cy-4} A11,9 0 0,1 {x+11},{cy-4} Z"/>')
            out.append(f'<path d="M{x-13},{cy+3} H{x+13} A13,9 0 0,1 {x-13},{cy+3} Z" fill="{ink}" fill-opacity="0.2"/>')
        elif kind == 5:  # owl / falcon outline
            out.append(f'<path d="M{x-8},{cy+12} L{x-5},{cy-4} Q{x-5},{cy-13} {x+2},{cy-13} Q{x+9},{cy-12} {x+7},{cy-4} L{x+11},{cy+10} L{x-2},{cy+10} M{x-2},{cy+10} V{cy+15} M{x+4},{cy+10} V{cy+15}"/>')
        else:  # djed mini
            out.append(f'<path d="M{x-7},{cy+13} L{x-3},{cy-10} H{x+3} L{x+7},{cy+13} Z M{x-10},{cy-10} H{x+10} M{x-9},{cy-6} H{x+9} M{x-8},{cy-2} H{x+8}"/>')
    out.append('</g>')
    return "\n".join(out)


def cuneiform_band(x: float, y: float, w: float, rows: int = 2, seed: int = 10) -> str:
    """Delicate incised cuneiform wedge register for Mesopotamian plates."""
    rng = random.Random(seed)
    ink = "#2d2116"
    out = [f'<g stroke="{ink}" fill="{ink}" opacity="0.72">']
    row_h = 20
    for r in range(rows + 1):
        out.append(f'<line x1="{x}" y1="{y + r*row_h}" x2="{x+w}" y2="{y + r*row_h}" stroke-width="0.95" opacity="0.55"/>')
    for r in range(rows):
        ry = y + r * row_h + 10
        cx = x + 12
        while cx < x + w - 18:
            t = rng.randint(0, 4)
            if t == 0:  # horizontal wedge
                out.append(f'<polygon points="{cx},{ry-2.6} {cx+4},{ry} {cx},{ry+2.6}" stroke="none"/><line x1="{cx+3}" y1="{ry}" x2="{cx+14}" y2="{ry}" stroke-width="1.2"/>')
            elif t == 1:  # vertical wedge
                out.append(f'<polygon points="{cx+2},{ry-6} {cx+7},{ry-6} {cx+4.5},{ry-2}" stroke="none"/><line x1="{cx+4.5}" y1="{ry-3}" x2="{cx+4.5}" y2="{ry+7}" stroke-width="1.2"/>')
            elif t == 2:  # double diagonal Winkelhaken
                out.append(f'<polygon points="{cx},{ry-3} {cx+6},{ry} {cx},{ry+3} {cx+2},{ry}" stroke="none"/>')
                out.append(f'<polygon points="{cx+7},{ry-3} {cx+13},{ry} {cx+7},{ry+3} {cx+9},{ry}" stroke="none"/>')
            elif t == 3:  # dingir star-wedge
                out.append(f'<line x1="{cx+1}" y1="{ry}" x2="{cx+13}" y2="{ry}" stroke-width="1.1"/><line x1="{cx+7}" y1="{ry-6}" x2="{cx+7}" y2="{ry+6}" stroke-width="1.1"/><line x1="{cx+3}" y1="{ry-4}" x2="{cx+11}" y2="{ry+4}" stroke-width="1.0"/><line x1="{cx+11}" y1="{ry-4}" x2="{cx+3}" y2="{ry+4}" stroke-width="1.0"/>')
            else:  # triple vertical + horizontal
                out.append(f'<line x1="{cx}" y1="{ry-5}" x2="{cx+13}" y2="{ry-5}" stroke-width="1.1"/><line x1="{cx+3}" y1="{ry-5}" x2="{cx+3}" y2="{ry+6}" stroke-width="1.1"/><line x1="{cx+8}" y1="{ry-5}" x2="{cx+8}" y2="{ry+6}" stroke-width="1.1"/>')
            cx += rng.randint(17, 23)
    out.append('</g>')
    return "\n".join(out)


def lotus_frieze(x: float, y: float, w: float, h: float = 48) -> str:
    """Egyptian lotus-blossom & bud temple frieze."""
    ink = "#2a1f15"
    out = [f'<g stroke="{ink}" stroke-width="1.25">']
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#d8c39b" fill-opacity="0.45"/>')
    step = 48
    n = int(w // step)
    sx = x + (w - n * step) / 2
    for i in range(n):
        cx = sx + i * step + step / 2
        if i % 2 == 0:  # open lotus
            out.append(f'<path d="M{cx},{y+h-5} Q{cx-14},{y+h*0.4} {cx-16},{y+8} Q{cx-6},{y+16} {cx},{y+6} Q{cx+6},{y+16} {cx+16},{y+8} Q{cx+14},{y+h*0.4} {cx},{y+h-5} Z" fill="url(#lapisWash)" fill-opacity="0.58"/>')
            out.append(f'<path d="M{cx},{y+h-6} Q{cx-6},{y+h*0.45} {cx},{y+9} Q{cx+6},{y+h*0.45} {cx},{y+h-6} Z" fill="url(#ochreWash)" fill-opacity="0.7"/>')
        else:  # lotus bud
            out.append(f'<path d="M{cx},{y+h-5} Q{cx-9},{y+h*0.55} {cx},{y+10} Q{cx+9},{y+h*0.55} {cx},{y+h-5} Z" fill="url(#malachiteWash)" fill-opacity="0.55"/>')
    out.append('</g>')
    return "\n".join(out)


def assyrian_rosette_band(x: float, y: float, w: float, h: float = 42) -> str:
    """Neo-Assyrian carved alabaster rosette border."""
    ink = "#261c13"
    out = [f'<g stroke="{ink}" stroke-width="1.15">']
    out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#cbb896" fill-opacity="0.45"/>')
    step = 46
    n = int(w // step)
    sx = x + (w - n * step) / 2
    cy = y + h / 2
    for i in range(n):
        cx = sx + i * step + step / 2
        petals = []
        for k in range(12):
            ang = k * 30
            petals.append(f'<ellipse cx="0" cy="-10" rx="2.6" ry="6.2" transform="rotate({ang})" fill="#e0cda6" fill-opacity="0.85"/>')
        out.append(f'<g transform="translate({cx},{cy})">{"".join(petals)}<circle r="4.2" fill="url(#goldWash)"/></g>')
    out.append('</g>')
    return "\n".join(out)


def sun_rays(cx: float, cy: float, r_in: float, r_out: float, count: int = 36, color: str = "#5e4324", opacity: float = 0.45) -> str:
    lines = []
    for i in range(count):
        ang = math.radians(i * 360.0 / count)
        r2 = r_out if i % 2 == 0 else r_out * 0.78
        x1, y1 = cx + r_in * math.cos(ang), cy + r_in * math.sin(ang)
        x2, y2 = cx + r2 * math.cos(ang), cy + r2 * math.sin(ang)
        sw = 1.4 if i % 2 == 0 else 0.9
        lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{color}" stroke-width="{sw}" stroke-opacity="{opacity}"/>')
    return "\n".join(lines)


# ─────────────────────────────────────────────────────────────────────────────
# 12 EGYPT PLATES (Description de l'Égypte / Book of the Dead)
# ─────────────────────────────────────────────────────────────────────────────

def draw_egypt_sekhem() -> str:
    ink = "#231a12"
    return f"""
  <!-- Carved Limestone Temple Relief Backdrop -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#masonryPat)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Top & Bottom Lotus Temple Cornices -->
  {lotus_frieze(84, 94, 792, 54)}
  {lotus_frieze(84, 1054, 792, 54)}
  <!-- Recessed Temple Sanctuary Niche -->
  <rect x="195" y="166" width="570" height="870" fill="#dccaa6" fill-opacity="0.42" stroke="{ink}" stroke-width="1.6"/>
  <rect x="208" y="179" width="544" height="844" fill="url(#hatchHLight)" stroke="{ink}" stroke-width="1.0"/>
  <!-- Flanking Engraved Hieroglyphic Columns -->
  {hieroglyph_column(138, 196, 15, seed=101)}
  {hieroglyph_column(822, 196, 15, seed=102)}
  <!-- Subtle Winged Solar Arch Above Scepter -->
  <g transform="translate(480,224)" stroke="{ink}" stroke-width="1.3">
    <path d="M-230,12 Q-120,-28 -24,-8 L-18,22 Q-110,8 -210,36 Z" fill="url(#ochreWash)" fill-opacity="0.75"/>
    <path d="M230,12 Q120,-28 24,-8 L18,22 Q110,8 210,36 Z" fill="url(#ochreWash)" fill-opacity="0.75"/>
    <path d="M-230,12 Q-120,-28 -24,-8 L-18,22 Q-110,8 -210,36 Z" fill="url(#hatch45)"/>
    <path d="M230,12 Q120,-28 24,-8 L18,22 Q110,8 210,36 Z" fill="url(#hatch135)"/>
    <circle cx="0" cy="4" r="24" fill="url(#crimsonWash)"/>
    <circle cx="0" cy="4" r="19" fill="none" stroke="#f0d9a3" stroke-width="1.2"/>
  </g>
  <!-- Royal Sekhem Scepter (Held Vertically, Finely Engraved) -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.8">
    <!-- Stepped Limestone Pedestal Base -->
    <path d="M350,1004 L374,970 H586 L610,1004 Z" fill="url(#stoneWash)"/>
    <path d="M350,1004 L374,970 H586 L610,1004 Z" fill="url(#hatch45)"/>
    <rect x="394" y="942" width="172" height="28" fill="url(#ochreWash)"/>
    <!-- Tall Fluted Scepter Shaft -->
    <rect x="462" y="540" width="36" height="402" fill="url(#goldWash)"/>
    <rect x="462" y="540" width="16" height="402" fill="url(#hatchV)"/>
    <line x1="474" y1="540" x2="474" y2="942" stroke="{ink}" stroke-width="0.9"/>
    <line x1="486" y1="540" x2="486" y2="942" stroke="{ink}" stroke-width="0.9"/>
    <!-- Decorative Lapis & Gold Collars on Shaft -->
    <rect x="455" y="610" width="50" height="16" rx="2" fill="url(#lapisWash)"/>
    <rect x="455" y="755" width="50" height="16" rx="2" fill="url(#lapisWash)"/>
    <rect x="455" y="902" width="50" height="22" rx="2" fill="url(#terracottaWash)"/>
    <!-- Papyrus-Umbel Collar (w3d) Directly Beneath Blade -->
    <path d="M446,568 Q458,526 426,506 Q480,520 534,506 Q502,526 514,568 Z" fill="url(#malachiteWash)"/>
    <path d="M446,568 Q458,526 426,506 Q480,520 534,506 Q502,526 514,568 Z" fill="url(#hatchFine45)"/>
    <path d="M438,512 L462,562 M456,515 L470,564 M480,516 V566 M504,515 L490,564 M522,512 L498,562" stroke="#f2e2b8" stroke-width="1.0" opacity="0.65"/>
    <!-- Broad Rectangular Gilded & Engraved Sekhem Scepter Blade -->
    <path d="M402,286 Q480,272 558,286 L548,504 Q480,514 412,504 Z" fill="url(#goldWash)"/>
    <path d="M480,280 L558,286 L548,504 L480,509 Z" fill="url(#hatch45)"/>
    <path d="M416,298 Q480,287 544,298 L536,492 Q480,500 424,492 Z" fill="none" stroke="{ink}" stroke-width="1.3"/>
    <!-- Engraved Twin Wedjat Eyes & Royal Cartouche on the Blade -->
    <g transform="translate(480,350)" stroke="{ink}" stroke-width="1.35">
      <path d="M-46,0 Q-26,-16 -6,0 Q-26,12 -46,0 Z" fill="#f0e3c6"/>
      <circle cx="-26" cy="0" r="6" fill="url(#lapisWash)"/>
      <path d="M6,0 Q26,-16 46,0 Q26,12 6,0 Z" fill="#f0e3c6"/>
      <circle cx="26" cy="0" r="6" fill="url(#lapisWash)"/>
      <path d="M-48,-10 Q-26,-23 -4,-10 M4,-10 Q26,-23 48,-10" fill="none" stroke-width="2.0"/>
    </g>
    <rect x="444" y="388" width="72" height="86" rx="34" fill="#ead8b2" fill-opacity="0.72" stroke="{ink}" stroke-width="1.6"/>
    <line x1="436" y1="474" x2="524" y2="474" stroke="{ink}" stroke-width="2.4"/>
    <!-- Miniature glyphs inside cartouche -->
    <circle cx="480" cy="410" r="10" fill="url(#crimsonWash)"/>
    <path d="M462,434 H498 M466,442 H494 M470,450 H490 M480,432 V462" stroke="{ink}" stroke-width="1.4"/>
  </g>
"""


def draw_egypt_ka() -> str:
    ink = "#241a12"
    return f"""
  <!-- Aged Papyrus & Limestone Relief Ground -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#masonryPat)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Temple Relief Archway Framing -->
  <path d="M112,1104 V252 Q112,120 480,120 Q848,120 848,252 V1104 Z" fill="#e2d1b0" fill-opacity="0.38" stroke="{ink}" stroke-width="1.7"/>
  <path d="M128,1090 V260 Q128,140 480,140 Q832,140 832,260 V1090 Z" fill="url(#hatchHLight)" stroke="{ink}" stroke-width="1.0"/>
  <!-- Solar Disc & Engraved Hieroglyphic Crown -->
  <circle cx="480" cy="240" r="78" fill="url(#sunGlow)"/>
  {sun_rays(480, 240, 38, 130, 32, "#6e4e26", 0.36)}
  <circle cx="480" cy="240" r="32" fill="url(#goldWash)" stroke="{ink}" stroke-width="1.6"/>
  <circle cx="480" cy="240" r="24" fill="url(#hatchFine45)"/>
  <!-- Flanking Curved Nile Lotus Stalks & Blossoms -->
  <g stroke="{ink}" stroke-width="1.5" fill="none">
    <!-- Left Lotus Stalk -->
    <path d="M254,976 Q146,760 166,520 Q176,434 206,368" stroke="#364f3e" stroke-width="6"/>
    <path d="M254,976 Q146,760 166,520 Q176,434 206,368" stroke="{ink}" stroke-width="1.4"/>
    <g transform="translate(206,362) rotate(14)">
      <path d="M0,12 Q-34,-26 -38,-68 Q-12,-46 0,-74 Q12,-46 38,-68 Q34,-26 0,12 Z" fill="url(#lapisWash)" fill-opacity="0.82"/>
      <path d="M0,12 Q-16,-22 0,-70 Q16,-22 0,12 Z" fill="url(#ochreWash)"/>
      <path d="M0,12 Q-34,-26 -38,-68 Q-12,-46 0,-74 Q12,-46 38,-68 Q34,-26 0,12 Z" fill="url(#hatch45)"/>
    </g>
    <!-- Right Lotus Stalk -->
    <path d="M706,976 Q814,760 794,520 Q784,434 754,368" stroke="#364f3e" stroke-width="6"/>
    <path d="M706,976 Q814,760 794,520 Q784,434 754,368" stroke="{ink}" stroke-width="1.4"/>
    <g transform="translate(754,362) rotate(-14)">
      <path d="M0,12 Q-34,-26 -38,-68 Q-12,-46 0,-74 Q12,-46 38,-68 Q34,-26 0,12 Z" fill="url(#lapisWash)" fill-opacity="0.82"/>
      <path d="M0,12 Q-16,-22 0,-70 Q16,-22 0,12 Z" fill="url(#ochreWash)"/>
      <path d="M0,12 Q-34,-26 -38,-68 Q-12,-46 0,-74 Q12,-46 38,-68 Q34,-26 0,12 Z" fill="url(#hatch135)"/>
    </g>
  </g>
  <!-- Carved Temple Standard Pedestal + Woven Neb Basket -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.75">
    <!-- Standard Pole & Stepped Temple Base -->
    <rect x="466" y="756" width="28" height="226" fill="url(#stoneWash)"/>
    <rect x="466" y="756" width="13" height="226" fill="url(#hatchV)"/>
    <path d="M318,1040 L348,982 H612 L642,1040 Z" fill="url(#stoneWash)"/>
    <path d="M318,1040 L348,982 H612 L642,1040 Z" fill="url(#crossHatch)"/>
    <rect x="370" y="956" width="220" height="26" fill="url(#ochreWash)"/>
    <!-- Crossbar of the Sacred Standard (Iat) -->
    <path d="M294,740 H666 L646,766 H314 Z" fill="url(#goldWash)"/>
    <path d="M324,766 L300,828 L330,820 L342,766 Z" fill="url(#terracottaWash)"/>
    <path d="M636,766 L660,828 L630,820 L618,766 Z" fill="url(#terracottaWash)"/>
    <!-- Carved Woven Neb-Basket -->
    <path d="M276,654 H684 Q664,740 480,740 Q296,740 276,654 Z" fill="url(#ochreWash)"/>
    <path d="M276,654 H684 Q664,740 480,740 Q296,740 276,654 Z" fill="url(#crossHatch)"/>
    <line x1="276" y1="670" x2="684" y2="670" stroke="{ink}" stroke-width="1.5"/>
    <!-- Sculpted Uplifted Ka Arms (Anatomical Forearms, Wrist Bracelets, Open Palms — NOT a goalpost!) -->
    <!-- Shoulder/Torso Bar Resting on Basket -->
    <path d="M326,654 Q324,622 360,618 H600 Q636,622 634,654 Z" fill="url(#terracottaWash)"/>
    <path d="M326,654 Q324,622 360,618 H600 Q636,622 634,654 Z" fill="url(#hatch45)"/>
    <!-- Left Uplifted Arm & Sculpted Hand -->
    <path d="M332,638 Q298,632 296,592 L298,426 Q298,402 284,370 Q276,348 286,334 Q295,326 304,344 L310,364 L314,312 Q318,298 328,302 Q336,306 334,324 L334,358 L342,318 Q348,306 356,312 Q362,318 358,338 L354,376 Q352,402 342,424 L344,586 Q344,606 368,616 Z" fill="url(#terracottaWash)"/>
    <path d="M312,592 L314,424 L334,424 L336,594 Z" fill="url(#hatchFine45)"/>
    <!-- Gold & Lapis Wrist Bracelet (Left) -->
    <rect x="296" y="424" width="47" height="22" rx="3" fill="url(#goldWash)"/>
    <rect x="296" y="431" width="47" height="8" fill="url(#lapisWash)"/>
    <!-- Right Uplifted Arm & Sculpted Hand (Mirrored) -->
    <path d="M628,638 Q662,632 664,592 L662,426 Q662,402 676,370 Q684,348 674,334 Q665,326 656,344 L650,364 L646,312 Q642,298 632,302 Q624,306 626,324 L626,358 L618,318 Q612,306 604,312 Q598,318 602,338 L606,376 Q608,402 618,424 L616,586 Q616,606 592,616 Z" fill="url(#terracottaWash)"/>
    <path d="M648,592 L646,424 L626,424 L624,594 Z" fill="url(#hatch135)"/>
    <!-- Gold & Lapis Wrist Bracelet (Right) -->
    <rect x="617" y="424" width="47" height="22" rx="3" fill="url(#goldWash)"/>
    <rect x="617" y="431" width="47" height="8" fill="url(#lapisWash)"/>
    <!-- Floating Ankh of Vital Spirit Centered Between the Ka Arms -->
    <g transform="translate(480,478)" stroke="{ink}" stroke-width="1.6">
      <path d="M0,-82 C-28,-82 -34,-34 0,-8 C34,-34 28,-82 0,-82 Z M0,-66 C14,-66 16,-38 0,-22 C-16,-38 -14,-66 0,-66 Z" fill="url(#goldWash)"/>
      <rect x="-36" y="-8" width="72" height="14" rx="4" fill="url(#goldWash)"/>
      <path d="M-8,6 H8 L12,86 H-12 Z" fill="url(#goldWash)"/>
      <path d="M0,6 H8 L12,86 H0 Z" fill="url(#hatch45)"/>
    </g>
  </g>
  <!-- Subtle Carved Hieroglyphs Below -->
  {hieroglyph_column(162, 720, 6, seed=111)}
  {hieroglyph_column(798, 720, 6, seed=112)}
"""


def draw_egypt_was() -> str:
    ink = "#231a12"
    return f"""
  <!-- Carved Sandstone Temple Wall Ground -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#masonryPat)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Temple Cavetto Cornice Header -->
  <path d="M90,100 H870 L852,158 H108 Z" fill="url(#stoneWash)" stroke="{ink}" stroke-width="1.6"/>
  <path d="M90,100 H870 L852,158 H108 Z" fill="url(#hatchV)"/>
  <rect x="108" y="158" width="744" height="16" fill="url(#ochreWash)" stroke="{ink}" stroke-width="1.4"/>
  <!-- Left Recessed Temple Pillar with Djed Relief -->
  <g stroke="{ink}" stroke-width="1.6">
    <rect x="122" y="198" width="166" height="848" fill="url(#stoneWash)"/>
    <rect x="122" y="198" width="166" height="848" fill="url(#stippleDense)" opacity="0.45"/>
    <rect x="138" y="218" width="134" height="808" fill="#e6d6b5" fill-opacity="0.55"/>
    <!-- Carved Djed Pillar Relief on Left Pillar -->
    <g transform="translate(205,620)">
      <path d="M-38,240 L-22,-110 H22 L38,240 Z" fill="url(#ochreWash)"/>
      <path d="M0,-110 H22 L38,240 H0 Z" fill="url(#hatch45)"/>
      <rect x="-46" y="-134" width="92" height="22" rx="4" fill="url(#lapisWash)"/>
      <rect x="-44" y="-102" width="88" height="20" rx="4" fill="url(#goldWash)"/>
      <rect x="-42" y="-72" width="84" height="20" rx="4" fill="url(#terracottaWash)"/>
      <rect x="-40" y="-42" width="80" height="20" rx="4" fill="url(#lapisWash)"/>
      <rect x="-48" y="240" width="96" height="24" fill="url(#stoneWash)"/>
    </g>
  </g>
  <!-- Right Recessed Temple Pillar with Ankh Relief -->
  <g stroke="{ink}" stroke-width="1.6">
    <rect x="672" y="198" width="166" height="848" fill="url(#stoneWash)"/>
    <rect x="672" y="198" width="166" height="848" fill="url(#stippleDense)" opacity="0.45"/>
    <rect x="688" y="218" width="134" height="808" fill="#e6d6b5" fill-opacity="0.55"/>
    <!-- Carved Ankh Relief on Right Pillar -->
    <g transform="translate(755,580)">
      <path d="M0,-168 C-50,-168 -60,-70 0,-18 C60,-70 50,-168 0,-168 Z M0,-138 C24,-138 28,-78 0,-46 C-28,-78 -24,-138 0,-138 Z" fill="url(#goldWash)"/>
      <rect x="-56" y="-18" width="112" height="26" rx="6" fill="url(#goldWash)"/>
      <path d="M-16,8 H16 L24,250 H-24 Z" fill="url(#goldWash)"/>
      <path d="M0,8 H16 L24,250 H0 Z" fill="url(#hatch135)"/>
    </g>
  </g>
  <!-- Central Sanctuary Backdrop -->
  <rect x="310" y="198" width="340" height="848" fill="#d9c6a2" fill-opacity="0.4" stroke="{ink}" stroke-width="1.4"/>
  <rect x="310" y="198" width="340" height="848" fill="url(#hatchHLight)"/>
  <!-- Central Engraved Was Scepter (Canine-Headed Staff with Forked Base) -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.9">
    <!-- Long Tapered Fluted Staff -->
    <path d="M468,360 L492,360 L488,926 L472,926 Z" fill="url(#goldWash)"/>
    <path d="M480,360 L492,360 L488,926 L480,926 Z" fill="url(#hatch45)"/>
    <!-- Forked Base of the Was Scepter -->
    <path d="M472,922 L428,1012 L444,1016 L480,950 L516,1016 L532,1012 L488,922 Z" fill="url(#goldWash)"/>
    <path d="M480,922 L488,922 L532,1012 L516,1016 L480,950 Z" fill="url(#hatchFine45)"/>
    <!-- Lapis Collar Rings -->
    <rect x="462" y="388" width="36" height="16" rx="2" fill="url(#lapisWash)"/>
    <rect x="463" y="410" width="34" height="10" rx="2" fill="url(#terracottaWash)"/>
    <!-- Sculpted Canine / Set-Creature Head at Apex -->
    <path d="M466,362 C464,328 456,306 430,308 L362,324 C346,328 342,316 352,306 L418,274 C438,264 464,256 488,258 L516,204 C524,190 538,194 532,212 L508,266 L546,222 C556,210 568,218 558,234 L516,294 C508,312 500,336 494,362 Z" fill="url(#goldWash)"/>
    <path d="M482,258 L516,204 L532,212 L508,266 L546,222 L558,234 L516,294 L494,362 L480,362 Z" fill="url(#hatch45)"/>
    <!-- Engraved Eye & Snout Detail -->
    <ellipse cx="456" cy="282" rx="9" ry="5.5" fill="#f5ead0"/>
    <circle cx="454" cy="282" r="3.2" fill="{ink}"/>
    <path d="M366,314 Q404,296 440,292" fill="none" stroke="{ink}" stroke-width="1.2"/>
  </g>
  <!-- Bottom Temple Floor Slab -->
  <rect x="108" y="1046" width="744" height="44" fill="url(#stoneWash)" stroke="{ink}" stroke-width="1.6"/>
  <rect x="108" y="1046" width="744" height="44" fill="url(#crossHatch)" opacity="0.45"/>
"""


def draw_egypt_heka() -> str:
    ink = "#241b13"
    return f"""
  <!-- Carved Limestone Relief Ground -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#masonryPat)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Upper Temple Hieroglyphic Frieze -->
  <rect x="92" y="100" width="776" height="92" fill="#dcc8a2" fill-opacity="0.65" stroke="{ink}" stroke-width="1.6"/>
  <rect x="102" y="110" width="756" height="72" fill="url(#hatchHLight)" stroke="{ink}" stroke-width="1.0"/>
  <!-- Engraved Frieze Motifs (Alternating Ankh, Djed, Was) -->
  <g stroke="{ink}" stroke-width="1.4" fill="none">
    {"".join([f'<g transform="translate({140 + i*84},146)"><ellipse cx="0" cy="-14" rx="7" ry="10" fill="url(#goldWash)"/><line x1="-11" y1="-2" x2="11" y2="-2"/><line x1="0" y1="-4" x2="0" y2="22"/></g>' if i%2==0 else f'<g transform="translate({140 + i*84},146)"><path d="M-10,22 L-5,-18 H5 L10,22 Z" fill="url(#lapisWash)" fill-opacity="0.7"/><line x1="-14" y1="-16" x2="14" y2="-16"/><line x1="-12" y1="-10" x2="12" y2="-10"/><line x1="-11" y1="-4" x2="11" y2="-4"/></g>' for i in range(9)])}
  </g>
  <!-- Radiant Engraving Halo Behind Crook -->
  <circle cx="480" cy="480" r="240" fill="url(#sunGlow)" opacity="0.55"/>
  {sun_rays(480, 480, 120, 290, 40, "#6b4e2b", 0.25)}
  <!-- Carved Stepped Temple Offering Altar with Cavetto Cornice -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.7">
    <!-- Altar Base Plinth -->
    <rect x="150" y="996" width="660" height="58" fill="url(#stoneWash)"/>
    <rect x="150" y="996" width="660" height="58" fill="url(#crossHatch)" opacity="0.45"/>
    <!-- Altar Body with Recessed False-Door Paneling -->
    <rect x="206" y="742" width="548" height="254" fill="url(#stoneWash)"/>
    <rect x="206" y="742" width="548" height="254" fill="url(#stippleDense)" opacity="0.35"/>
    <rect x="242" y="772" width="136" height="196" fill="#dfd0b2" stroke="{ink}" stroke-width="1.3"/>
    <rect x="258" y="788" width="104" height="164" fill="url(#hatchV)"/>
    <rect x="412" y="772" width="136" height="196" fill="#dfd0b2" stroke="{ink}" stroke-width="1.3"/>
    <rect x="428" y="788" width="104" height="164" fill="url(#hatchV)"/>
    <rect x="582" y="772" width="136" height="196" fill="#dfd0b2" stroke="{ink}" stroke-width="1.3"/>
    <rect x="598" y="788" width="104" height="164" fill="url(#hatchV)"/>
    <!-- Altar Cavetto Cornice Top -->
    <path d="M168,676 H792 L764,742 H196 Z" fill="url(#ochreWash)"/>
    <path d="M168,676 H792 L764,742 H196 Z" fill="url(#hatchV)"/>
    <rect x="158" y="660" width="644" height="18" fill="url(#stoneWash)"/>
    <!-- Carved Lotus Offering Bowls on Altar Flanks -->
    <path d="M210,660 L236,612 H286 L312,660 Z" fill="url(#terracottaWash)"/>
    <path d="M648,660 L674,612 H724 L750,660 Z" fill="url(#terracottaWash)"/>
  </g>
  <!-- Gilded & Lapis-Banded Royal Heka Shepherd's Crook Resting Diagonally Across Altar -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.9">
    <!-- Main Crook Silhouette (Graceful Spiraling Egyptian Heka, NOT a candy cane!) -->
    <clipPath id="hekaClip">
      <path d="M286,766 L562,386 C606,326 574,242 504,234 C432,226 376,280 374,348 C372,396 404,432 444,432 C470,432 486,412 480,390 C474,370 452,364 438,376 C426,386 414,378 416,356 C418,312 454,274 500,278 C544,282 558,332 528,372 L252,744 C244,756 276,778 286,766 Z"/>
    </clipPath>
    <path d="M286,766 L562,386 C606,326 574,242 504,234 C432,226 376,280 374,348 C372,396 404,432 444,432 C470,432 486,412 480,390 C474,370 452,364 438,376 C426,386 414,378 416,356 C418,312 454,274 500,278 C544,282 558,332 528,372 L252,744 C244,756 276,778 286,766 Z" fill="url(#goldWash)"/>
    <!-- Alternating Lapis-Blue & Gold Cylindrical Bands Clipped to Crook -->
    <g clip-path="url(#hekaClip)">
      {"".join([f'<polygon points="{210+i*28},{790-i*38} {265+i*28},{830-i*38} {280+i*28},{808-i*38} {225+i*28},{768-i*38}" fill="url(#lapisWash)" stroke="{ink}" stroke-width="1.2"/>' for i in range(16)])}
      <rect x="200" y="200" width="500" height="620" fill="url(#hatch45)" opacity="0.48"/>
    </g>
    <!-- Crisp Outer Engraved Contour -->
    <path d="M286,766 L562,386 C606,326 574,242 504,234 C432,226 376,280 374,348 C372,396 404,432 444,432 C470,432 486,412 480,390 C474,370 452,364 438,376 C426,386 414,378 416,356 C418,312 454,274 500,278 C544,282 558,332 528,372 L252,744 C244,756 276,778 286,766 Z" fill="none" stroke="{ink}" stroke-width="2.0"/>
    <!-- Gold Finial Cap at Handle Base -->
    <ellipse cx="268" cy="756" rx="22" ry="12" transform="rotate(36,268,756)" fill="url(#goldWash)"/>
  </g>
"""


def draw_egypt_crook() -> str:
    ink = "#231a12"
    return f"""
  <!-- Fibrous Papyrus & Carved Relief Backdrop -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Sweeping Winged Solar Disc (Behdety) Crowning the Plate -->
  <g transform="translate(480,210)" stroke="{ink}" stroke-width="1.4">
    <!-- Left & Right Layered Falcon Wings -->
    <path d="M-34,-6 C-130,-48 -260,-46 -368,-12 C-330,12 -274,28 -206,32 C-132,36 -74,26 -30,16 Z" fill="url(#ochreWash)"/>
    <path d="M-34,14 C-126,26 -246,34 -338,16 C-296,42 -224,56 -146,54 C-86,52 -46,36 -28,26 Z" fill="url(#lapisWash)" fill-opacity="0.72"/>
    <path d="M34,-6 C130,-48 260,-46 368,-12 C330,12 274,28 206,32 C132,36 74,26 30,16 Z" fill="url(#ochreWash)"/>
    <path d="M34,14 C126,26 246,34 338,16 C296,42 224,56 146,54 C86,52 46,36 28,26 Z" fill="url(#lapisWash)" fill-opacity="0.72"/>
    <!-- Feather Engraving Lines -->
    {"".join([f'<line x1="{-46-i*26}" y1="{-2-i*2}" x2="{-62-i*28}" y2="{44-i*1.5}" stroke="{ink}" stroke-width="1.0" opacity="0.65"/><line x1="{46+i*26}" y1="{-2-i*2}" x2="{62+i*28}" y2="{44-i*1.5}" stroke="{ink}" stroke-width="1.0" opacity="0.65"/>' for i in range(11)])}
    <!-- Twin Uraei Cobras Flanking Solar Disc -->
    <path d="M-36,16 C-62,16 -66,-18 -46,-32 C-36,-38 -34,-26 -42,-16 C-48,-8 -40,4 -30,6" fill="url(#goldWash)"/>
    <path d="M36,16 C62,16 66,-18 46,-32 C36,-38 34,-26 42,-16 C48,-8 40,4 30,6" fill="url(#goldWash)"/>
    <!-- Central Solar Disc -->
    <circle cx="0" cy="4" r="34" fill="url(#crimsonWash)"/>
    <circle cx="0" cy="4" r="28" fill="none" stroke="#f2dca4" stroke-width="1.4"/>
  </g>
  <!-- Royal Cartouche Oval Frame Enclosing the Crossed Insignia -->
  <g stroke="{ink}" stroke-width="2.0">
    <rect x="218" y="302" width="524" height="718" rx="250" fill="#e5d5b3" fill-opacity="0.58"/>
    <rect x="234" y="318" width="492" height="686" rx="236" fill="url(#hatchHLight)" stroke="{ink}" stroke-width="1.3"/>
    <!-- Cartouche Rope-Knot Base Bar -->
    <rect x="256" y="1020" width="448" height="26" rx="8" fill="url(#goldWash)"/>
    <rect x="256" y="1020" width="448" height="26" rx="8" fill="url(#hatch45)"/>
  </g>
  <!-- Crossed Royal Crook (Heka) & Flail (Nekhakha) of Osiris -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.85">
    <!-- 1. Royal Flail (Top-Right to Bottom-Left) -->
    <g>
      <path d="M324,912 L616,472 L642,490 L350,930 Z" fill="url(#goldWash)"/>
      <path d="M324,912 L616,472 L642,490 L350,930 Z" fill="url(#hatch135)" opacity="0.5"/>
      <!-- Lapis bands on Flail handle -->
      {"".join([f'<polygon points="{350+i*42},{872-i*64} {376+i*42},{890-i*64} {386+i*42},{875-i*64} {360+i*42},{857-i*64}" fill="url(#lapisWash)"/>' for i in range(6)])}
      <!-- Hinge & Three Beaded Pendulums -->
      <path d="M614,474 Q648,434 676,464 L640,492 Z" fill="url(#goldWash)"/>
      <!-- 3 Beaded Strands Hanging from Hinge -->
      {"".join([
        f'<g transform="translate({624+k*26},{490+k*8})">' +
        "".join([f'<polygon points="0,{j*42} -11,{j*42+22} 0,{j*42+38} 11,{j*42+22}" fill="{"url(#goldWash)" if j%2==0 else "url(#lapisWash)"}" stroke="{ink}" stroke-width="1.3"/>' for j in range(5)]) +
        '</g>'
        for k in range(3)
      ])}
    </g>
    <!-- 2. Royal Crook (Top-Left to Bottom-Right, Overlapping at Center) -->
    <g>
      <path d="M642,914 L388,524 C346,458 378,376 446,368 C510,360 554,412 552,468 C550,504 522,526 496,518 C478,512 474,492 486,482 C502,470 510,452 504,432 C494,404 456,396 428,416 C398,438 398,478 422,516 L672,896 Z" fill="url(#goldWash)"/>
      <path d="M642,914 L388,524 L422,516 L672,896 Z" fill="url(#hatch45)" opacity="0.45"/>
      <!-- Lapis Bands on Crook -->
      {"".join([f'<polygon points="{422+i*36},{572+i*54} {448+i*36},{555+i*54} {458+i*36},{570+i*54} {432+i*36},{587+i*54}" fill="url(#lapisWash)"/>' for i in range(6)])}
    </g>
    <!-- Central Binding Knot (Shen Eternity Ring at Intersection) -->
    <circle cx="482" cy="696" r="30" fill="url(#crimsonWash)"/>
    <circle cx="482" cy="696" r="20" fill="#eddcb7" stroke="{ink}" stroke-width="1.6"/>
    <circle cx="482" cy="696" r="9" fill="url(#goldWash)"/>
  </g>
  <!-- Flanking Small Hieroglyphs Outside Cartouche -->
  {hieroglyph_column(134, 380, 10, seed=121)}
  {hieroglyph_column(826, 380, 10, seed=122)}
"""


def draw_egypt_nefer() -> str:
    ink = "#241b13"
    # Radiating collar of veined blue lotus petals & buds
    petals = []
    for i in range(18):
        ang = i * 20
        if i % 2 == 0:
            petals.append(f'<g transform="translate(480,600) rotate({ang})"><path d="M0,-140 Q-34,-240 0,-340 Q34,-240 0,-140 Z" fill="url(#lapisWash)" fill-opacity="0.62" stroke="{ink}" stroke-width="1.4"/><path d="M0,-145 Q-14,-235 0,-328 Q14,-235 0,-145 Z" fill="url(#ochreWash)" fill-opacity="0.65" stroke="{ink}" stroke-width="0.9"/><line x1="0" y1="-145" x2="0" y2="-332" stroke="{ink}" stroke-width="1.0"/></g>')
        else:
            petals.append(f'<g transform="translate(480,600) rotate({ang})"><path d="M0,-140 Q-20,-225 0,-298 Q20,-225 0,-140 Z" fill="url(#malachiteWash)" fill-opacity="0.55" stroke="{ink}" stroke-width="1.2"/><path d="M0,-140 Q-20,-225 0,-298 Q20,-225 0,-140 Z" fill="url(#hatch45)"/></g>')
    return f"""
  <!-- Carved Sandstone Grain & Ashlar Stone Courses -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#masonryPat)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleDense)" opacity="0.38"/>
  <!-- Outer Circular Sandstone Medallion Relief -->
  <circle cx="480" cy="600" r="365" fill="#e1cfa9" fill-opacity="0.52" stroke="{ink}" stroke-width="2.0"/>
  <circle cx="480" cy="600" r="350" fill="none" stroke="{ink}" stroke-width="1.1"/>
  <!-- Radiating Nile Lotus Petal Collar -->
  {"".join(petals)}
  <!-- Inner Stippled Relief Disc -->
  <circle cx="480" cy="600" r="185" fill="url(#stoneWash)" stroke="{ink}" stroke-width="1.9"/>
  <circle cx="480" cy="600" r="172" fill="url(#stippleLight)" stroke="{ink}" stroke-width="1.0"/>
  <!-- Archival Stone-Relief Engraving of the Nefer (Heart & Windpipe / Lute) Glyph -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="2.0">
    <!-- Vertical Windpipe / Lute Neck -->
    <rect x="466" y="218" width="28" height="442" rx="8" fill="url(#goldWash)"/>
    <rect x="480" y="218" width="14" height="442" fill="url(#hatch45)"/>
    <!-- Triple Engraved Crossbars -->
    <rect x="378" y="276" width="204" height="22" rx="6" fill="url(#goldWash)"/>
    <rect x="394" y="330" width="172" height="20" rx="5" fill="url(#lapisWash)"/>
    <rect x="410" y="382" width="140" height="18" rx="5" fill="url(#goldWash)"/>
    <rect x="378" y="276" width="204" height="22" rx="6" fill="url(#hatchH)"/>
    <!-- Sculpted Heart / Lute Soundbox -->
    <path d="M480,618 C394,618 352,704 374,804 C394,892 448,954 480,978 C512,954 566,892 586,804 C608,704 566,618 480,618 Z" fill="url(#terracottaWash)"/>
    <path d="M480,618 C566,618 608,704 586,804 C566,892 512,954 480,978 Z" fill="url(#crossHatch)" opacity="0.55"/>
    <!-- Inner Carved Soundbox Rings & Decorative Engraving -->
    <path d="M480,644 C414,644 382,714 398,796 C414,872 456,924 480,944 C504,924 546,872 562,796 C578,714 546,644 480,644 Z" fill="none" stroke="#f0dfb8" stroke-width="1.5"/>
    <circle cx="480" cy="766" r="40" fill="url(#ochreWash)"/>
    <circle cx="480" cy="766" r="24" fill="url(#lapisWash)"/>
    <circle cx="480" cy="766" r="10" fill="url(#goldWash)"/>
  </g>
  <!-- Top & Bottom Engraved Lotus Corner Vignettes -->
  {lotus_frieze(94, 96, 772, 46)}
  {lotus_frieze(94, 1062, 772, 46)}
"""


def draw_egypt_scales() -> str:
    ink = "#231a11"
    return f"""
  <!-- Papyrus of Ani Illuminated Folio Ground -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Traditional Book of the Dead Khekher & Color-Block Top Border -->
  <g stroke="{ink}" stroke-width="1.2">
    <rect x="86" y="96" width="788" height="28" fill="#d9c39a"/>
    {"".join([f'<rect x="{86+i*32.8}" y="96" width="32.8" height="28" fill="{["#8c3222","#2c4868","#c49542","#436652"][i%4]}" fill-opacity="0.72"/>' for i in range(24)])}
  </g>
  <!-- Top Hieroglyphic Register (Hall of Two Truths Judges) -->
  <rect x="86" y="134" width="788" height="118" fill="#e6d7b6" fill-opacity="0.65" stroke="{ink}" stroke-width="1.4"/>
  <rect x="86" y="134" width="788" height="118" fill="url(#hatchHLight)"/>
  {"".join([f'<line x1="{142+i*56}" y1="134" x2="{142+i*56}" y2="252" stroke="{ink}" stroke-width="0.9" opacity="0.5"/>' for i in range(13)])}
  <!-- Miniature Seated Feather-Crowned Judges in Upper Register -->
  {"".join([f'<g transform="translate({114+i*56},212)" stroke="{ink}" stroke-width="1.2"><path d="M-12,24 H12 L10,-8 Q0,-16 -10,-6 Z" fill="url(#ochreWash)"/><circle cx="0" cy="-22" r="7" fill="url(#terracottaWash)"/><path d="M2,-28 Q8,-44 4,-54 Q-2,-46 -1,-28" fill="url(#goldWash)"/></g>' for i in range(14)])}

  <!-- Central Weighing of the Heart Balance Scale -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.75">
    <!-- Stepped Temple Plinth -->
    <rect x="332" y="998" width="296" height="40" fill="url(#stoneWash)"/>
    <rect x="368" y="966" width="224" height="32" fill="url(#ochreWash)"/>
    <rect x="332" y="998" width="296" height="40" fill="url(#crossHatch)" opacity="0.45"/>
    <!-- Vertical Lotus-Capital Balance Post -->
    <rect x="464" y="424" width="32" height="542" fill="url(#goldWash)"/>
    <rect x="480" y="424" width="16" height="542" fill="url(#hatch45)"/>
    <!-- Lotus Capital at Top of Post -->
    <path d="M446,456 Q454,412 426,396 H534 Q506,412 514,456 Z" fill="url(#malachiteWash)"/>
    <path d="M446,456 Q454,412 426,396 H534 Q506,412 514,456 Z" fill="url(#hatchFine45)"/>
    <!-- Seated Baboon of Thoth Atop the Balance Post -->
    <g transform="translate(480,350)" stroke="{ink}" stroke-width="1.5">
      <path d="M-24,46 C-34,26 -30,-10 -12,-24 C2,-34 20,-24 24,-4 C28,16 26,36 18,46 Z" fill="url(#stoneWash)"/>
      <path d="M-10,-22 C-28,-18 -26,4 -8,8 C-14,16 -16,32 -4,46" fill="url(#hatch45)"/>
      <!-- Baboon Muzzle & Lunar Disc -->
      <path d="M-14,-24 L-30,-16 L-26,-8 L-10,-12" fill="url(#stoneWash)"/>
      <circle cx="0" cy="-46" r="14" fill="url(#goldWash)"/>
      <path d="M-18,-36 A18,12 0 0,0 18,-36" fill="none" stroke="{ink}" stroke-width="2.0"/>
    </g>
    <!-- Horizontal Balance Beam with Lotus Terminals -->
    <path d="M168,426 L480,414 L792,426 L792,442 L480,434 L168,442 Z" fill="url(#goldWash)"/>
    <circle cx="168" cy="434" r="12" fill="url(#lapisWash)"/>
    <circle cx="792" cy="434" r="12" fill="url(#lapisWash)"/>
    <!-- Plumb-Bob & Indicator Pointer -->
    <line x1="480" y1="434" x2="480" y2="660" stroke="{ink}" stroke-width="1.5"/>
    <path d="M480,660 L468,694 L480,716 L492,694 Z" fill="url(#terracottaWash)"/>
    <path d="M480,434 L466,530 L480,548 L494,530 Z" fill="url(#lapisWash)"/>

    <!-- Left Pan Chains & Pan (Holding the Ib Heart-Jar) -->
    <line x1="168" y1="446" x2="122" y2="740" stroke="{ink}" stroke-width="1.35"/>
    <line x1="168" y1="446" x2="214" y2="740" stroke="{ink}" stroke-width="1.35"/>
    <line x1="168" y1="446" x2="262" y2="740" stroke="{ink}" stroke-width="1.35"/>
    <path d="M108,740 H282 Q264,774 195,774 Q126,774 108,740 Z" fill="url(#goldWash)"/>
    <path d="M108,740 H282 Q264,774 195,774 Q126,774 108,740 Z" fill="url(#hatch45)"/>
    <!-- Ib Heart-Jar on Left Pan -->
    <g transform="translate(195,676)">
      <path d="M-24,-54 H24 L16,-36 C42,-20 44,34 18,62 H-18 C-44,34 -42,-20 -16,-36 Z" fill="url(#crimsonWash)"/>
      <path d="M0,-36 C28,-20 34,34 18,62 H0 Z" fill="url(#crossHatch)" opacity="0.5"/>
      <path d="M-32,-12 C-48,-12 -48,14 -32,14 M32,-12 C48,-12 48,14 32,14" fill="none" stroke="{ink}" stroke-width="2.0"/>
    </g>

    <!-- Right Pan Chains & Pan (Holding the Feather of Ma'at) -->
    <line x1="792" y1="446" x2="698" y2="740" stroke="{ink}" stroke-width="1.35"/>
    <line x1="792" y1="446" x2="746" y2="740" stroke="{ink}" stroke-width="1.35"/>
    <line x1="792" y1="446" x2="838" y2="740" stroke="{ink}" stroke-width="1.35"/>
    <path d="M678,740 H852 Q834,774 765,774 Q696,774 678,740 Z" fill="url(#goldWash)"/>
    <path d="M678,740 H852 Q834,774 765,774 Q696,774 678,740 Z" fill="url(#hatch135)"/>
    <!-- Ostrich Feather of Ma'at on Right Pan -->
    <g transform="translate(765,672)">
      <path d="M0,66 V-118 C24,-118 42,-92 38,-48 C34,6 16,44 0,66 Z" fill="url(#ochreWash)"/>
      <path d="M0,66 C-12,42 -22,6 -20,-42 C-18,-86 -8,-112 0,-118 Z" fill="url(#lapisWash)" fill-opacity="0.55"/>
      {"".join([f'<line x1="0" y1="{-104+k*14}" x2="{26-abs(k-5)*1.8}" y2="{-112+k*14}" stroke="{ink}" stroke-width="1.0"/><line x1="0" y1="{-104+k*14}" x2="{-15+abs(k-5)*0.8}" y2="{-110+k*14}" stroke="{ink}" stroke-width="0.9"/>' for k in range(12)])}
    </g>
  </g>
  <!-- Kneeling Jackal-Headed Anubis Silhouette Tending the Plumb Line -->
  <g transform="translate(340,860)" stroke="{ink}" stroke-width="1.5" opacity="0.88">
    <path d="M-26,104 L18,104 L38,54 L66,64 L78,44 L36,24 L18,-20 L-10,-20 L-22,42 Z" fill="url(#sepiaWash)"/>
    <!-- Jackal Head & Upright Ears -->
    <path d="M-6,-20 L-10,-62 L2,-34 L12,-66 L14,-24 L38,-22 L38,-12 L12,-10 Z" fill="#1e1712"/>
    <path d="M-12,18 L24,18 L28,68 L-16,68 Z" fill="url(#goldWash)" fill-opacity="0.8"/>
  </g>
  <!-- Lower Papyrus Reed & Hieroglyphic Footer -->
  <rect x="86" y="1054" width="788" height="46" fill="url(#lapisWash)" fill-opacity="0.22" stroke="{ink}" stroke-width="1.2"/>
  <rect x="86" y="1054" width="788" height="46" fill="url(#wavePat)"/>
"""


def draw_egypt_nekhakha() -> str:
    ink = "#231a12"
    # Three finely articulated multi-tiered beaded pendulums
    strands = []
    for k, (dx, rot) in enumerate([(-68, 12), (0, 2), (68, -9)]):
        beads = []
        for j in range(11):
            by = j * 42
            w = 15 + j * 1.1
            fill = ["url(#goldWash)", "url(#lapisWash)", "url(#terracottaWash)"][j % 3]
            beads.append(f'<polygon points="0,{by} {-w:.1f},{by+18} 0,{by+38} {w:.1f},{by+18}" fill="{fill}" stroke="{ink}" stroke-width="1.35"/>')
            beads.append(f'<line x1="{-w*0.6:.1f}" y1="{by+18}" x2="{w*0.6:.1f}" y2="{by+18}" stroke="{ink}" stroke-width="0.9"/>')
            beads.append(f'<line x1="0" y1="{by+4}" x2="0" y2="{by+34}" stroke="#f2e2b8" stroke-width="0.8" opacity="0.5"/>')
        strands.append(f'<g transform="translate({544+dx},{380}) rotate({rot})">{"".join(beads)}</g>')

    return f"""
  <!-- Carved Temple Relief Wall with Reed-Mat Border -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#masonryPat)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Woven Reed-Mat Inner Border -->
  <rect x="96" y="106" width="768" height="992" fill="none" stroke="{ink}" stroke-width="2.0"/>
  <rect x="114" y="124" width="732" height="956" fill="#e4d4b2" fill-opacity="0.4" stroke="{ink}" stroke-width="1.2"/>
  <rect x="114" y="124" width="732" height="956" fill="url(#hatchHLight)"/>
  <!-- Flanking Hieroglyphic Cartouche Columns -->
  {hieroglyph_column(164, 170, 16, seed=141)}
  {hieroglyph_column(796, 170, 16, seed=142)}
  <!-- Ceremonial Royal Flail (Nekhakha) Displayed Prominently -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.85">
    <!-- Gold-and-Lapis Banded Handle (Diagonal from Bottom-Left up-right into Hinge) -->
    <g transform="translate(268,948) rotate(25)">
      <rect x="-22" y="-670" width="44" height="670" rx="8" fill="url(#goldWash)"/>
      <rect x="0" y="-670" width="22" height="670" fill="url(#hatch45)"/>
      <!-- Alternating Lapis & Carnelian Bands -->
      {"".join([f'<rect x="-23" y="{-615+i*62}" width="46" height="24" fill="{"url(#lapisWash)" if i%2==0 else "url(#terracottaWash)"}" stroke="{ink}" stroke-width="1.2"/>' for i in range(9)])}
      <!-- Lotus Pommel Finial at Base -->
      <path d="M-32,0 Q-26,38 0,52 Q26,38 32,0 Z" fill="url(#goldWash)"/>
    </g>
    <!-- Curved Ceremonial Hinge & Shoulder Mount -->
    <path d="M518,342 C536,284 584,264 628,288 C660,306 668,354 636,382 L476,382 C464,364 494,344 518,342 Z" fill="url(#goldWash)"/>
    <path d="M518,342 C536,284 584,264 628,288 C660,306 668,354 636,382 L476,382 Z" fill="url(#hatchFine45)" opacity="0.45"/>
    <circle cx="564" cy="332" r="18" fill="url(#lapisWash)"/>
    <circle cx="564" cy="332" r="8" fill="url(#goldWash)"/>
    <!-- Three Finely Articulated Beaded Pendulums -->
    {"".join(strands)}
  </g>
  <!-- Bottom Carved Offering Plinth -->
  <rect x="134" y="1018" width="692" height="44" fill="url(#stoneWash)" stroke="{ink}" stroke-width="1.5"/>
  <rect x="134" y="1018" width="692" height="44" fill="url(#crossHatch)" opacity="0.4"/>
"""


def draw_egypt_obelisk() -> str:
    ink = "#221911"
    return f"""
  <!-- Description de l'Égypte Architectural Copperplate Sky -->
  <rect x="70" y="80" width="820" height="720" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="580" fill="url(#hatchHLight)"/>
  <!-- Engraved Horizon Clouds & Radiant Sun -->
  <circle cx="718" cy="248" r="136" fill="url(#sunGlow)"/>
  {sun_rays(718, 248, 36, 178, 32, "#73542d", 0.35)}
  <circle cx="718" cy="248" r="34" fill="url(#goldWash)" stroke="{ink}" stroke-width="1.3"/>
  <!-- Distant Karnak Temple Pylon Ruins & Hypostyle Columns -->
  <g stroke="{ink}" stroke-width="1.35">
    <path d="M70,792 L118,596 L284,596 L316,792 Z" fill="url(#stoneWash)"/>
    <path d="M70,792 L118,596 L284,596 L316,792 Z" fill="url(#hatch45)"/>
    <path d="M642,792 L674,624 L848,624 L890,792 Z" fill="url(#stoneWash)"/>
    <path d="M642,792 L674,624 L848,624 L890,792 Z" fill="url(#hatch135)"/>
    <!-- Hypostyle Broken Columns -->
    <rect x="328" y="662" width="32" height="130" fill="url(#stoneWash)"/>
    <rect x="372" y="684" width="28" height="108" fill="url(#stoneWash)"/>
    <rect x="598" y="674" width="30" height="118" fill="url(#stoneWash)"/>
  </g>
  <!-- Nile Date-Palm Silhouettes Along the Horizon -->
  <g stroke="{ink}" stroke-width="1.4" fill="#3a3224">
    <!-- Left Palm -->
    <path d="M168,856 Q184,740 202,650" fill="none" stroke="#3b2c1d" stroke-width="11"/>
    <path d="M202,650 Q148,626 112,664 Q158,644 202,650 Z M202,650 Q154,592 126,604 Q166,614 202,650 Z M202,650 Q218,582 260,594 Q224,614 202,650 Z M202,650 Q254,618 286,658 Q242,642 202,650 Z"/>
    <!-- Right Palm -->
    <path d="M804,860 Q784,760 762,672" fill="none" stroke="#3b2c1d" stroke-width="10"/>
    <path d="M762,672 Q710,646 678,684 Q722,664 762,672 Z M762,672 Q722,614 696,626 Q732,636 762,672 Z M762,672 Q782,608 824,622 Q788,638 762,672 Z M762,672 Q816,644 850,680 Q804,664 762,672 Z"/>
  </g>
  <!-- Desert Foreground & Stippled Sand Dunes -->
  <path d="M70,792 Q290,762 480,784 Q690,806 890,776 V1124 H70 Z" fill="url(#ochreWash)" stroke="{ink}" stroke-width="1.4"/>
  <path d="M70,792 Q290,762 480,784 Q690,806 890,776 V1124 H70 Z" fill="url(#stippleDense)" opacity="0.5"/>
  <path d="M70,928 Q320,884 540,942 Q740,986 890,930 V1124 H70 Z" fill="url(#stoneWash)" fill-opacity="0.65"/>
  <path d="M70,928 Q320,884 540,942 Q740,986 890,930 V1124 H70 Z" fill="url(#hatch45)" opacity="0.4"/>
  <!-- Towering Karnak Pink-Granite Obelisk (3/4 Architectural Perspective) -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.75">
    <!-- Stepped Granite Pedestal -->
    <polygon points="346,1044 614,1044 592,964 368,964" fill="url(#stoneWash)"/>
    <polygon points="480,964 592,964 614,1044 480,1044" fill="url(#crossHatch)" opacity="0.55"/>
    <polygon points="384,964 576,964 562,894 398,894" fill="url(#graniteWash)"/>
    <polygon points="492,894 562,894 576,964 492,964" fill="url(#hatchFine45)"/>
    <!-- Sunlit Front-Left Shaft Face -->
    <polygon points="416,894 496,894 488,248 446,248" fill="url(#graniteWash)"/>
    <!-- Deeply Shadowed Right Shaft Face -->
    <polygon points="496,894 548,880 518,256 488,248" fill="#7d563f"/>
    <polygon points="496,894 548,880 518,256 488,248" fill="url(#denseCross)" opacity="0.68"/>
    <!-- Gilded / Hatched Pyramidion Apex -->
    <polygon points="446,248 488,248 480,136" fill="url(#goldWash)"/>
    <polygon points="488,248 518,256 480,136" fill="#8c632b"/>
    <polygon points="488,248 518,256 480,136" fill="url(#crossHatch)"/>
  </g>
  <!-- Vertical Column of Finely Engraved Hieroglyphs Down the Obelisk Shaft -->
  {hieroglyph_column(462, 286, 11, seed=151)}
  <!-- Tiny 19th-Century Archaeological Scale Figures at Base -->
  <g transform="translate(290,992)" stroke="{ink}" stroke-width="1.3" fill="#2c2016">
    <circle cx="0" cy="-34" r="5"/>
    <path d="M-7,-26 H7 L10,8 H-10 Z"/>
    <line x1="-4" y1="8" x2="-5" y2="28"/><line x1="4" y1="8" x2="5" y2="28"/>
    <line x1="8" y1="-16" x2="26" y2="28"/>
  </g>
"""


def draw_egypt_pyramid() -> str:
    ink = "#221810"
    # Fine horizontal limestone masonry lines on the sunlit face of the Great Pyramid
    courses = []
    for i in range(1, 22):
        t = i / 22.0
        y = 358 + t * (826 - 358)
        x_left = 472 - t * (472 - 140)
        x_mid = 472 + t * (566 - 472)
        courses.append(f'<line x1="{x_left:.1f}" y1="{y:.1f}" x2="{x_mid:.1f}" y2="{y:.1f}" stroke="{ink}" stroke-width="0.85" stroke-opacity="0.45"/>')
    return f"""
  <!-- Classical 19th-Century Copperplate Sky with Parallel Engraving Lines -->
  <rect x="70" y="80" width="820" height="720" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="560" fill="url(#hatchH)"/>
  <!-- Radiant Engraved Solar Disc Above the Giza Plateau -->
  <circle cx="480" cy="236" r="190" fill="url(#sunGlow)"/>
  {sun_rays(480, 236, 48, 280, 48, "#6e4d25", 0.38)}
  <circle cx="480" cy="236" r="46" fill="url(#goldWash)" stroke="{ink}" stroke-width="1.6"/>
  <circle cx="480" cy="236" r="37" fill="none" stroke="#f5e7c2" stroke-width="1.1"/>
  <!-- Distant Pyramid of Menkaure (Left) & Khafre with Casing Cap (Right) -->
  <g stroke="{ink}" stroke-width="1.45">
    <!-- Menkaure (Left Background) -->
    <polygon points="82,786 218,596 270,786" fill="url(#stoneWash)"/>
    <polygon points="218,596 270,786 312,776" fill="#8b7458"/>
    <polygon points="218,596 270,786 312,776" fill="url(#crossHatch)"/>
    <!-- Khafre (Right Background with Smooth Limestone Cap) -->
    <polygon points="562,796 742,456 806,796" fill="url(#stoneWash)"/>
    <polygon points="742,456 806,796 890,776" fill="#846d52"/>
    <polygon points="742,456 806,796 890,776" fill="url(#denseCross)" opacity="0.65"/>
    <polygon points="702,532 742,456 762,534" fill="#efe2c4" stroke="{ink}" stroke-width="1.1"/>
  </g>
  <!-- Monumental Great Pyramid of Khufu (Center-Left Foreground, 3/4 Perspective) -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.8">
    <!-- Sunlit Face -->
    <polygon points="140,826 472,358 566,842" fill="url(#ochreWash)"/>
    {"".join(courses)}
    <!-- Deeply Shadowed Side Face -->
    <polygon points="472,358 566,842 752,794" fill="#7c5f41"/>
    <polygon points="472,358 566,842 752,794" fill="url(#denseCross)" opacity="0.72"/>
    <!-- Subtle Entrance Chevron on Sunlit Face -->
    <path d="M360,740 L376,722 L392,740" fill="none" stroke="{ink}" stroke-width="2.0"/>
  </g>
  <!-- Wind-Rippled Stippled Desert Dunes & Caravan Silhouette -->
  <g stroke="{ink}" stroke-width="1.4">
    <path d="M70,818 Q260,776 472,824 Q684,866 890,796 V1124 H70 Z" fill="url(#ochreWash)"/>
    <path d="M70,818 Q260,776 472,824 Q684,866 890,796 V1124 H70 Z" fill="url(#stippleDense)" opacity="0.48"/>
    <path d="M70,936 Q290,872 520,948 Q730,1012 890,944 V1124 H70 Z" fill="url(#stoneWash)"/>
    <path d="M70,936 Q290,872 520,948 Q730,1012 890,944 V1124 H70 Z" fill="url(#hatch45)" opacity="0.45"/>
    <path d="M70,1026 Q340,978 620,1046 Q780,1084 890,1034 V1124 H70 Z" fill="#9c7e5a" fill-opacity="0.65"/>
    <path d="M70,1026 Q340,978 620,1046 Q780,1084 890,1034 V1124 H70 Z" fill="url(#crossHatch)" opacity="0.5"/>
  </g>
  <!-- Small Desert Palm & Camel Caravan Along Dune Ridge -->
  <g transform="translate(210,946)" fill="#2a1f15" stroke="{ink}" stroke-width="1.0">
    <path d="M0,18 L4,4 L18,0 L26,-10 L36,-6 L42,2 L52,-8 L58,-6 L50,8 L44,18 L40,18 L40,8 L24,8 L20,18 L14,18 L16,8 L6,18 Z"/>
    <path d="M74,20 L78,8 L90,4 L98,-6 L108,-2 L114,6 L122,-4 L128,-2 L120,10 L114,20 L110,20 L110,10 L96,10 L92,20 L86,20 L88,10 L78,20 Z"/>
  </g>
"""


def draw_egypt_set() -> str:
    ink = "#221810"
    return f"""
  <!-- Carved New Kingdom Limestone Relief Backdrop -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#masonryPat)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Upper Engraved Temple Register & Solar-Storm Disc -->
  {lotus_frieze(90, 96, 780, 48)}
  <circle cx="676" cy="262" r="78" fill="url(#sunGlow)"/>
  <circle cx="676" cy="262" r="34" fill="url(#terracottaWash)" stroke="{ink}" stroke-width="1.6"/>
  <circle cx="676" cy="262" r="24" fill="url(#hatch45)"/>
  <!-- Flanking Hieroglyphic Columns -->
  {hieroglyph_column(138, 184, 15, seed=171)}
  {hieroglyph_column(822, 184, 15, seed=172)}
  <!-- Carved Desert-Hills (Khaset) Temple Standard Pedestal -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.8">
    <!-- Standard Pole & Stepped Stone Plinth -->
    <rect x="466" y="794" width="28" height="226" fill="url(#stoneWash)"/>
    <rect x="466" y="794" width="14" height="226" fill="url(#hatchV)"/>
    <path d="M296,1068 L334,1018 H626 L664,1068 Z" fill="url(#stoneWash)"/>
    <path d="M296,1068 L334,1018 H626 L664,1068 Z" fill="url(#crossHatch)" opacity="0.5"/>
    <!-- Sacred Standard Horizontal Bar with Hanging Ribbons -->
    <rect x="220" y="766" width="520" height="28" fill="url(#ochreWash)"/>
    <rect x="220" y="766" width="520" height="28" fill="url(#hatch45)" opacity="0.45"/>
    <path d="M256,794 L232,874 L262,864 L276,794 Z" fill="url(#terracottaWash)"/>
    <path d="M704,794 L728,874 L698,864 L684,794 Z" fill="url(#terracottaWash)"/>
    <!-- Three Desert Hills (Khaset) Glyph Atop the Standard -->
    <path d="M236,766 Q300,680 364,742 Q480,646 596,742 Q660,680 724,766 Z" fill="url(#ochreWash)"/>
    <path d="M236,766 Q300,680 364,742 Q480,646 596,742 Q660,680 724,766 Z" fill="url(#stippleDense)" opacity="0.55"/>
    <path d="M236,766 Q300,680 364,742 Q480,646 596,742 Q660,680 724,766 Z" fill="url(#hatch135)" opacity="0.35"/>

    <!-- Dignified Temple-Relief Seth-Animal (Sha) in Regal Profile -->
    <!-- Slender Hound Body, Tall Squared Ears, Long Curved Snout, Erect Forked Tail -->
    <path d="
      M340,730
      L366,730 L374,622
      C380,584 402,554 434,548
      L536,542
      C566,540 594,562 604,598
      L628,728 L652,728 L652,742 L614,742 L584,628
      C568,618 548,616 534,626
      L548,732 L570,732 L570,744 L532,744 L512,620
      C484,616 446,616 416,626
      L404,734 L426,734 L426,746 L388,746 L382,638
      L354,744 L322,744 L322,732 Z" fill="url(#stoneWash)"/>
    <!-- Sculpted Neck, Curved Snout & Tall Squared Ears (Facing Left in Classical Egyptian Relief) -->
    <path d="
      M374,618
      C366,568 358,512 368,456
      C376,418 394,394 416,388
      L424,274 L448,274 L446,380
      L468,266 L492,268 L472,388
      C486,406 490,446 474,484
      C462,512 456,536 462,560
      L374,618 Z" fill="url(#stoneWash)"/>
    <!-- Long Gently Curved Tapering Snout -->
    <path d="M380,414 C338,412 294,424 252,456 C244,462 248,474 260,470 C298,452 336,444 378,448 Z" fill="url(#stoneWash)"/>
    <!-- Erect Arrow-Forked Tail Rising Behind -->
    <path d="M582,566 L688,376 L674,344 L698,358 L718,334 L708,374 L732,372 L698,392 L598,582 Z" fill="url(#stoneWash)"/>
    <!-- Engraved Relief Shadow Hatching on the Sha Body -->
    <path d="M394,562 C446,544 522,542 574,564 L596,622 C540,602 444,602 384,622 Z" fill="url(#hatch45)" opacity="0.65"/>
    <path d="M424,274 L448,274 L446,380 L424,380 Z M468,266 L492,268 L472,388 L458,384 Z" fill="url(#hatchV)" opacity="0.6"/>
    <!-- Engraved Eye, Broad Collar (Usekh) & Rib Detailing -->
    <ellipse cx="404" cy="416" rx="10" ry="6" fill="#f3e6c8"/>
    <circle cx="401" cy="416" r="3.5" fill="{ink}"/>
    <path d="M368,514 Q422,540 464,510 L468,538 Q422,568 366,540 Z" fill="url(#goldWash)"/>
    <path d="M368,526 Q422,552 466,524" fill="none" stroke="url(#lapisWash)" stroke-width="5"/>
  </g>
  <!-- Engraved Was Scepter Motif Standing Before the Seth-Animal -->
  <g transform="translate(262,506)" stroke="{ink}" stroke-width="1.5">
    <line x1="0" y1="0" x2="0" y2="240" stroke="{ink}" stroke-width="5"/>
    <line x1="0" y1="0" x2="0" y2="240" stroke="#c89a47" stroke-width="2.2"/>
    <path d="M0,236 L-18,262 M0,236 L18,262" stroke-width="3.2"/>
    <path d="M0,0 L-22,12 L-24,4 L4,-14 L14,-34 L18,-28 L8,-8 L22,-22 L24,-16 L6,4 Z" fill="url(#goldWash)"/>
  </g>
"""


def draw_egypt_eye_ra() -> str:
    ink = "#231910"
    return f"""
  <!-- Ornate Illuminated Papyrus Plate (480x640 Portrait, Distinct from egypt-horus-eye!) -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Blazing Solar Rays Filling the Upper Sanctuary -->
  <circle cx="480" cy="300" r="310" fill="url(#sunGlow)"/>
  {sun_rays(480, 300, 74, 380, 48, "#8c4422", 0.42)}
  <!-- Temple Sanctuary Arch Frame -->
  <path d="M108,1074 V330 Q108,120 480,120 Q852,120 852,330 V1074 Z" fill="none" stroke="{ink}" stroke-width="2.0"/>
  <path d="M124,1058 V336 Q124,138 480,138 Q836,138 836,336 V1058 Z" fill="none" stroke="{ink}" stroke-width="1.0"/>

  <!-- Radiant Hatched Sun-Disc & Rearing Uraeus Cobra Crowning the Eye -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.8">
    <!-- Radiant Sun Disc -->
    <circle cx="480" cy="272" r="88" fill="url(#crimsonWash)"/>
    <circle cx="480" cy="272" r="76" fill="url(#goldWash)" fill-opacity="0.45"/>
    <circle cx="480" cy="272" r="88" fill="url(#hatch45)" opacity="0.35"/>
    <circle cx="480" cy="272" r="64" fill="none" stroke="#f5e3b6" stroke-width="1.5"/>
    <!-- Sweeping Protective Falcon Wings Embracing the Solar Disc -->
    <path d="M394,276 C296,238 194,248 128,296 C178,334 268,354 388,338 Z" fill="url(#ochreWash)"/>
    <path d="M566,276 C664,238 766,248 832,296 C782,334 692,354 572,338 Z" fill="url(#ochreWash)"/>
    <path d="M394,276 C296,238 194,248 128,296 C178,334 268,354 388,338 Z" fill="url(#hatch45)"/>
    <path d="M566,276 C664,238 766,248 832,296 C782,334 692,354 572,338 Z" fill="url(#hatch135)"/>
    <!-- Coiled Rearing Uraeus Cobra Rising in Front of the Sun Disc -->
    <path d="M446,422 C414,412 406,374 434,352 C406,322 418,260 458,242 C480,232 508,244 514,272 C520,298 498,326 486,348 C516,368 518,410 476,426 Z" fill="url(#goldWash)"/>
    <path d="M466,246 C498,250 510,276 498,308 C488,332 472,346 472,366 C496,380 494,408 468,422" fill="url(#crimsonWash)" fill-opacity="0.72"/>
    <!-- Hood Scale Ribbing -->
    {"".join([f'<path d="M436,{272+i*12} Q468,{280+i*12} 498,{272+i*12}" fill="none" stroke="{ink}" stroke-width="1.2"/>' for i in range(6)])}
    <circle cx="454" cy="258" r="4" fill="#1a120b"/>
  </g>

  <!-- Right-Facing Solar Eye of Ra (Ornate Sculpted Papyrus Plate) -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="2.0" transform="translate(0,46)">
    <!-- Curved Cosmetic Brow -->
    <path d="M188,504 C296,428 532,418 758,506 L748,530 C530,450 304,460 202,528 Z" fill="url(#lapisWash)"/>
    <path d="M188,504 C296,428 532,418 758,506 L748,530 C530,450 304,460 202,528 Z" fill="url(#hatchFine45)" opacity="0.5"/>
    <!-- Sculpted Eye Almond & Cosmetic Tail Extending Right -->
    <path d="M214,606 C306,506 534,496 672,586 L772,576 L768,596 L670,610 C534,698 312,692 214,606 Z" fill="#f3e8cc"/>
    <!-- Inner Fiery Solar Iris -->
    <circle cx="446" cy="596" r="68" fill="url(#crimsonWash)"/>
    <circle cx="446" cy="596" r="52" fill="url(#goldWash)"/>
    <circle cx="446" cy="596" r="30" fill="#1e150e"/>
    <circle cx="432" cy="582" r="8" fill="#f5e9cc" stroke="none"/>
    <!-- Teardrop Vertical Cheek-Mark (Under Right-Facing Eye) -->
    <path d="M432,676 L466,676 L486,842 L416,842 Z" fill="url(#goldWash)"/>
    <path d="M450,676 L466,676 L486,842 L450,842 Z" fill="url(#hatch45)"/>
    <!-- Sweeping Falcon-Cheek Spiral Extending Left -->
    <path d="M412,674 C360,726 324,782 328,832 C332,876 374,894 402,866 C422,846 410,816 388,822 C372,826 374,846 386,846" fill="none" stroke="{ink}" stroke-width="11" stroke-linecap="round"/>
    <path d="M412,674 C360,726 324,782 328,832 C332,876 374,894 402,866 C422,846 410,816 388,822 C372,826 374,846 386,846" fill="none" stroke="url(#goldWash)" stroke-width="5.5" stroke-linecap="round"/>
  </g>
  <!-- Lower Papyrus & Lotus Sanctuary Frieze -->
  {lotus_frieze(110, 996, 740, 62)}
  <!-- Engraved Solar Barque Water Band Below -->
  <rect x="110" y="1062" width="740" height="36" fill="url(#lapisWash)" fill-opacity="0.25" stroke="{ink}" stroke-width="1.2"/>
  <rect x="110" y="1062" width="740" height="36" fill="url(#wavePat)"/>
"""


# ─────────────────────────────────────────────────────────────────────────────
# 8 MESOPOTAMIA PLATES (Layard's Monuments of Nineveh)
# ─────────────────────────────────────────────────────────────────────────────

def draw_mes_ereshkigal() -> str:
    ink = "#1f1710"
    # Seven Nested Receding Mesopotamian Underworld Gates (Irkalla)
    gates = []
    for i in range(7):
        t = i / 6.0
        gx = 134 + i * 38
        gw = 692 - i * 76
        gy = 178 + i * 54
        gh = 790 - i * 86
        shade = int(208 - i * 24)
        fill_col = f"rgb({shade},{int(shade*0.88)},{int(shade*0.72)})"
        # Stepped crenellations across gate lintel
        crens = []
        n_c = max(5, 11 - i)
        cw = gw / n_c
        for c in range(n_c):
            cx = gx + c * cw
            crens.append(f'L{cx:.1f},{gy-18:.1f} L{cx+cw*0.55:.1f},{gy-18:.1f} L{cx+cw*0.55:.1f},{gy:.1f}')
        arch_r = gw * 0.36
        inner_x1 = gx + gw * 0.14
        inner_x2 = gx + gw * 0.86
        inner_y = gy + gh
        gates.append(f"""
        <g stroke="{ink}" stroke-width="{1.8 - i*0.12:.2f}">
          <path d="M{gx},{gy+gh} V{gy} {" ".join(crens)} L{gx+gw},{gy} V{gy+gh} H{inner_x2:.1f} V{gy+gh*0.38:.1f} A{arch_r:.1f},{arch_r*0.95:.1f} 0 0,0 {inner_x1:.1f},{gy+gh*0.38:.1f} V{inner_y:.1f} Z" fill="{fill_col}"/>
          <path d="M{gx},{gy+gh} V{gy} H{gx+gw} V{gy+gh} H{inner_x2:.1f} V{gy+gh*0.38:.1f} A{arch_r:.1f},{arch_r*0.95:.1f} 0 0,0 {inner_x1:.1f},{gy+gh*0.38:.1f} V{inner_y:.1f} Z" fill="{"url(#denseCross)" if i>=4 else "url(#hatch45)"}" opacity="{0.22+i*0.09:.2f}"/>
        </g>""")
    return f"""
  <!-- Atmospheric Neo-Assyrian Relief Backdrop -->
  <rect x="70" y="80" width="820" height="1044" fill="#d9cbb0"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleDense)" opacity="0.4"/>
  <!-- Deep Underworld Abyss Void at Center of the 7th Gate -->
  <rect x="134" y="178" width="692" height="790" fill="url(#abyssShadow)"/>
  <rect x="340" y="480" width="280" height="440" fill="#18110b"/>
  <rect x="340" y="480" width="280" height="440" fill="url(#denseCross)"/>
  <!-- Descending Stone Steps Into Shadow -->
  <g stroke="{ink}" stroke-width="1.3">
    {"".join([f'<polygon points="{370-i*26},{890+i*24} {590+i*26},{890+i*24} {612+i*28},{914+i*24} {348-i*28},{914+i*24}" fill="rgb({92+i*18},{74+i*15},{56+i*12})"/>' for i in range(7)])}
  </g>
  <!-- Seven Receding Monumental Gates of Irkalla -->
  {"".join(gates)}
  <!-- Flanking Winged Underworld Guardian Relief Motifs -->
  <g stroke="{ink}" stroke-width="1.4" opacity="0.88">
    <!-- Left Winged Guardian Relief -->
    <g transform="translate(110,630)">
      <path d="M-24,140 L-10,-80 C-10,-120 18,-132 30,-96 L36,140 Z" fill="url(#stoneWash)"/>
      <path d="M-18,-56 C-42,-130 -36,-210 18,-236 C6,-172 16,-106 28,-56 Z" fill="url(#ochreWash)"/>
      <path d="M-18,-56 C-42,-130 -36,-210 18,-236 C6,-172 16,-106 28,-56 Z" fill="url(#hatch45)"/>
    </g>
    <!-- Right Winged Guardian Relief -->
    <g transform="translate(850,630) scale(-1,1)">
      <path d="M-24,140 L-10,-80 C-10,-120 18,-132 30,-96 L36,140 Z" fill="url(#stoneWash)"/>
      <path d="M-18,-56 C-42,-130 -36,-210 18,-236 C6,-172 16,-106 28,-56 Z" fill="url(#ochreWash)"/>
      <path d="M-18,-56 C-42,-130 -36,-210 18,-236 C6,-172 16,-106 28,-56 Z" fill="url(#hatch135)"/>
    </g>
  </g>
  <!-- Cuneiform Lintel Inscription Register Above Gates -->
  <rect x="116" y="96" width="728" height="58" fill="#dfd0b2" stroke="{ink}" stroke-width="1.5"/>
  {cuneiform_band(126, 104, 708, rows=2, seed=201)}
  <!-- Assyrian Rosette Footer Band -->
  {assyrian_rosette_band(96, 1068, 768, 42)}
"""


def draw_mes_ninurta() -> str:
    ink = "#21170f"
    return f"""
  <!-- Carved Neo-Assyrian Alabaster Relief Slab -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#stoneWash)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Top & Bottom Assyrian Rosette Borders -->
  {assyrian_rosette_band(86, 94, 788, 44)}
  {assyrian_rosette_band(86, 1066, 788, 44)}
  <!-- Turbulent Storm-Clouds & Anzu Tempest Sky (Right Side) -->
  <g stroke="{ink}" stroke-width="1.3">
    <path d="M460,156 Q580,140 690,196 Q800,174 868,250 V580 Q760,554 640,590 Q520,540 460,480 Z" fill="#8b7d6a" fill-opacity="0.48"/>
    <path d="M460,156 Q580,140 690,196 Q800,174 868,250 V580 Q760,554 640,590 Q520,540 460,480 Z" fill="url(#crossHatch)" opacity="0.55"/>
    <!-- Swooping Anzu Lion-Headed Storm-Bird Silhouette in Upper Right -->
    <g transform="translate(724,336)" filter="url(#softShadow)">
      <!-- Great Outspread Eagle Wings -->
      <path d="M-16,10 C-94,-58 -156,-116 -182,-162 C-116,-142 -42,-96 6,-34 Z" fill="url(#sepiaWash)"/>
      <path d="M12,10 C74,-52 122,-104 146,-146 C128,-74 88,-16 26,28 Z" fill="url(#sepiaWash)"/>
      <path d="M-16,10 C-94,-58 -156,-116 -182,-162 C-116,-142 -42,-96 6,-34 Z" fill="url(#hatch45)"/>
      <!-- Roaring Lion-Eagle Body & Talons -->
      <path d="M-34,12 C-42,-16 -18,-36 8,-26 C32,-16 42,24 22,58 L46,96 L18,86 L0,110 L-14,82 L-40,94 L-20,54 Z" fill="url(#terracottaWash)"/>
      <path d="M-34,12 L-56,0 L-52,-16 L-28,-18 Z" fill="url(#ochreWash)"/>
      <circle cx="-36" cy="-10" r="3.5" fill="{ink}"/>
    </g>
  </g>
  <!-- Warrior God Ninurta in Bearded Horned-Tiara Profile Drawing Recurved Bow -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.85">
    <!-- Pair of Great Carved Assyrian Wings Sweeping Behind Ninurta -->
    <path d="M294,458 C184,394 114,310 100,214 C166,246 246,312 318,412 Z" fill="url(#ochreWash)"/>
    <path d="M294,458 C184,394 114,310 100,214 C166,246 246,312 318,412 Z" fill="url(#hatch45)"/>
    <path d="M294,506 C174,532 106,618 96,734 C164,698 242,630 310,548 Z" fill="url(#ochreWash)"/>
    <path d="M294,506 C174,532 106,618 96,734 C164,698 242,630 310,548 Z" fill="url(#hatch135)"/>
    <!-- Striding Fringed Assyrian Tunic & Muscular Legs -->
    <path d="M270,564 L394,564 L440,776 L376,784 L344,672 L310,784 L236,772 Z" fill="url(#lapisWash)"/>
    <path d="M270,564 L394,564 L440,776 L376,784 L344,672 L310,784 L236,772 Z" fill="url(#hatchFine45)" opacity="0.45"/>
    <!-- Fringed Shawl Sash -->
    <path d="M272,448 L402,576 L384,616 L256,488 Z" fill="url(#goldWash)"/>
    <!-- Legs & Sandals -->
    <path d="M266,776 L216,942 L254,948 L302,782 Z M384,782 L444,942 L482,934 L424,774 Z" fill="url(#terracottaWash)"/>
    <path d="M204,942 H262 V962 H204 Z M436,936 H496 V958 H436 Z" fill="url(#sepiaWash)"/>
    <!-- Torso & Bearded Profile Head with Horned Divine Tiara -->
    <path d="M276,442 C276,412 384,412 396,448 L394,566 L270,566 Z" fill="url(#terracottaWash)"/>
    <circle cx="342" cy="368" r="36" fill="url(#ochreWash)"/>
    <!-- Square-Curled Assyrian Beard -->
    <path d="M352,380 L386,386 L376,456 L336,454 L334,394 Z" fill="url(#sepiaWash)"/>
    <path d="M352,380 L386,386 L376,456 L336,454 L334,394 Z" fill="url(#hatchH)"/>
    <!-- Horned Divine Tiara -->
    <path d="M304,352 L318,284 Q342,272 366,284 L378,352 Z" fill="url(#goldWash)"/>
    <path d="M300,342 Q342,320 384,342 M306,322 Q342,302 378,322" fill="none" stroke="{ink}" stroke-width="2.4"/>
    <!-- Drawn Recurved Composite Bow & Triple-Forked Thunderbolt-Arrows -->
    <path d="M366,466 L508,452 L508,476 L366,486 Z" fill="url(#terracottaWash)"/>
    <path d="M472,274 C554,328 558,412 528,464 C558,516 554,600 472,654" fill="none" stroke="url(#goldWash)" stroke-width="11"/>
    <path d="M472,274 C554,328 558,412 528,464 C558,516 554,600 472,654" fill="none" stroke="{ink}" stroke-width="2.0"/>
    <line x1="472" y1="274" x2="352" y2="464" stroke="{ink}" stroke-width="1.6"/>
    <line x1="472" y1="654" x2="352" y2="464" stroke="{ink}" stroke-width="1.6"/>
    <!-- Triple-Forked Thunderbolt Arrow Pointing at Anzu -->
    <g stroke="{ink}" stroke-width="2.0">
      <line x1="352" y1="464" x2="640" y2="394" stroke="{ink}" stroke-width="3.2"/>
      <path d="M582,408 L636,368 L618,398 L674,386 L622,420 L656,422 L592,424 Z" fill="url(#goldWash)"/>
    </g>
  </g>
  <!-- Cuneiform Victory Inscription Band Below Feet -->
  <rect x="96" y="974" width="768" height="74" fill="#dfd0b2" stroke="{ink}" stroke-width="1.4"/>
  {cuneiform_band(108, 984, 744, rows=2, seed=211)}
"""


def draw_mes_nerigal() -> str:
    ink = "#221710"
    return f"""
  <!-- Carved Mesopotamian Stela Ground -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#stoneWash)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleDense)" opacity="0.42"/>
  <!-- Round-Topped Babylonian Kudurru / Stela Arch -->
  <path d="M126,1084 V360 Q126,112 480,112 Q834,112 834,360 V1084 Z" fill="#dfd0b3" fill-opacity="0.65" stroke="{ink}" stroke-width="2.2"/>
  <path d="M144,1068 V366 Q144,132 480,132 Q816,132 816,366 V1068 Z" fill="url(#hatchHLight)" stroke="{ink}" stroke-width="1.1"/>
  <!-- Scorching Multi-Rayed Solar / Mars Star-Disc at Apex of Stela -->
  <g transform="translate(480,278)">
    <circle r="142" fill="url(#sunGlow)"/>
    {sun_rays(0, 0, 52, 162, 32, "#8a361d", 0.5)}
    <!-- 8-Pointed Scorching Solar/Mars Star -->
    <polygon points="0,-78 16,-24 64,-52 26,-8 78,0 26,8 64,52 16,24 0,78 -16,24 -64,52 -26,8 -78,0 -26,-8 -64,-52 -16,-24" fill="url(#crimsonWash)" stroke="{ink}" stroke-width="1.7"/>
    <circle r="28" fill="url(#goldWash)" stroke="{ink}" stroke-width="1.6"/>
    <circle r="14" fill="url(#crimsonWash)"/>
  </g>
  <!-- Crossed Ceremonial Weapons of Nergal (Twin-Lion-Headed Mace & Assyrian Scimitar) -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.9">
    <!-- 1. Curved Assyrian Sappara Scimitar (Bold Diagonal Crossed Behind Mace) -->
    <g transform="translate(480,654) rotate(-42)">
      <!-- Fluted Bronze Handle -->
      <rect x="-18" y="110" width="36" height="196" rx="5" fill="url(#sepiaWash)"/>
      <rect x="-26" y="96" width="52" height="20" rx="4" fill="url(#goldWash)"/>
      <circle cx="0" cy="312" r="24" fill="url(#goldWash)"/>
      <!-- Sickle-Curved Engraved Bronze Blade -->
      <path d="M-16,96 L-16,-62 C-16,-168 44,-248 136,-290 C92,-216 58,-132 50,-42 L22,96 Z" fill="url(#terracottaWash)"/>
      <path d="M4,96 L14,-42 C24,-132 60,-212 114,-270 C68,-212 30,-134 22,-42 L16,96 Z" fill="url(#denseCross)" opacity="0.55"/>
    </g>
    <!-- 2. Nergal's Twin-Lion-Headed Ceremonial Mace (Shukur, Upright Center) -->
    <g transform="translate(480,664)">
      <!-- Engraved Shaft -->
      <rect x="-18" y="-110" width="36" height="404" fill="url(#goldWash)"/>
      <rect x="0" y="-110" width="18" height="404" fill="url(#hatch45)"/>
      <rect x="-24" y="-84" width="48" height="18" fill="url(#crimsonWash)"/>
      <rect x="-24" y="120" width="48" height="18" fill="url(#crimsonWash)"/>
      <rect x="-28" y="286" width="56" height="24" rx="4" fill="url(#sepiaWash)"/>
      <!-- Central Rosette Mace Boss -->
      <circle cx="0" cy="-148" r="46" fill="url(#goldWash)"/>
      <circle cx="0" cy="-148" r="34" fill="url(#terracottaWash)"/>
      <circle cx="0" cy="-148" r="14" fill="url(#goldWash)"/>
      <!-- Left Snarling Lion Head Emerging from Mace -->
      <path d="M-38,-178 C-78,-212 -136,-202 -156,-162 L-126,-148 L-152,-130 C-132,-102 -82,-98 -42,-124 Z" fill="url(#ochreWash)"/>
      <path d="M-42,-172 C-74,-196 -112,-188 -124,-162 C-102,-142 -74,-128 -44,-130 Z" fill="url(#hatch45)"/>
      <circle cx="-94" cy="-164" r="6" fill="#1e150e"/>
      <path d="M-126,-152 L-114,-144 L-126,-136" fill="#f2e4c4"/>
      <!-- Right Snarling Lion Head Emerging from Mace -->
      <path d="M38,-178 C78,-212 136,-202 156,-162 L126,-148 L152,-130 C132,-102 82,-98 42,-124 Z" fill="url(#ochreWash)"/>
      <path d="M42,-172 C74,-196 112,-188 124,-162 C102,-142 74,-128 44,-130 Z" fill="url(#hatch135)"/>
      <circle cx="94" cy="-164" r="6" fill="#1e150e"/>
      <path d="M126,-152 L114,-144 L126,-136" fill="#f2e4c4"/>
      <!-- Crown Spike Above Twin-Lion Mace -->
      <polygon points="0,-244 -20,-192 20,-192" fill="url(#goldWash)"/>
    </g>
  </g>
  <!-- Lower Cuneiform Stela Inscription Register -->
  <rect x="164" y="968" width="632" height="84" fill="#d8c6a3" stroke="{ink}" stroke-width="1.5"/>
  {cuneiform_band(176, 978, 608, rows=3, seed=221)}
"""


def draw_mes_dumuzi() -> str:
    ink = "#221810"
    # Wheat & barley ears sheaf
    wheat = []
    for dx, ang, h in [(-38, -18, 280), (-18, -8, 310), (0, 0, 326), (18, 8, 308), (38, 18, 276)]:
        grains = "".join([f'<ellipse cx="-7" cy="{-h+32+k*18}" rx="5" ry="9" transform="rotate(-24,-7,{-h+32+k*18})" fill="url(#goldWash)"/><ellipse cx="7" cy="{-h+32+k*18}" rx="5" ry="9" transform="rotate(24,7,{-h+32+k*18})" fill="url(#ochreWash)"/>' for k in range(7)])
        wheat.append(f'<g transform="translate({274+dx},826) rotate({ang})" stroke="{ink}" stroke-width="1.2"><line x1="0" y1="0" x2="0" y2="{-h}" stroke-width="2.6"/>{grains}<line x1="-10" y1="{-h+24}" x2="-18" y2="{-h-22}" stroke-width="0.9"/><line x1="0" y1="{-h+14}" x2="0" y2="{-h-34}" stroke-width="0.9"/><line x1="10" y1="{-h+24}" x2="18" y2="{-h-22}" stroke-width="0.9"/></g>')

    return f"""
  <!-- Sumerian Pastoral Alabaster Relief Ground -->
  <rect x="70" y="80" width="820" height="1044" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Sumerian Rosette Top Frieze -->
  {assyrian_rosette_band(88, 94, 784, 44)}
  <!-- Engraved Sky & Pastoral Sun -->
  <rect x="88" y="148" width="784" height="360" fill="url(#hatchHLight)"/>
  <circle cx="242" cy="242" r="78" fill="url(#sunGlow)"/>
  <circle cx="242" cy="242" r="28" fill="url(#goldWash)" stroke="{ink}" stroke-width="1.4"/>
  <!-- Stately Fruiting Sumerian Date-Palm (Right-Center) -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.6">
    <!-- Cross-Hatched Palm Trunk -->
    <path d="M584,840 Q602,640 592,412 H634 Q646,640 662,840 Z" fill="url(#ochreWash)"/>
    <path d="M584,840 Q602,640 592,412 H634 Q646,640 662,840 Z" fill="url(#crossHatch)" opacity="0.62"/>
    <!-- Hanging Clusters of Dates -->
    <ellipse cx="566" cy="456" rx="22" ry="38" fill="url(#terracottaWash)"/>
    <ellipse cx="660" cy="456" rx="22" ry="38" fill="url(#terracottaWash)"/>
    <ellipse cx="566" cy="456" rx="22" ry="38" fill="url(#stippleDense)"/>
    <ellipse cx="660" cy="456" rx="22" ry="38" fill="url(#stippleDense)"/>
    <!-- Graceful Arching Date-Palm Fronds -->
    {"".join([f'<path d="M612,412 Q{612+dx*0.55},{412+dy*0.4} {612+dx},{412+dy} Q{612+dx*0.6},{412+dy*0.72} 612,428 Z" fill="url(#malachiteWash)"/>' for dx, dy in [(-220,-90),(-170,-166),(-86,-218),(0,-234),(86,-218),(170,-166),(220,-90),(-210,16),(210,16)]])}
  </g>
  <!-- Blossoming Bound Wheat & Barley Sheaf (Left) -->
  <g filter="url(#softShadow)">
    {"".join(wheat)}
    <rect x="228" y="726" width="92" height="24" rx="5" fill="url(#terracottaWash)" stroke="{ink}" stroke-width="1.5"/>
  </g>
  <!-- Sculpted Woolly Horned Sumerian Ram (Center Foreground) -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.75" transform="translate(468,726)">
    <!-- Muscular Legs -->
    <rect x="-86" y="48" width="22" height="96" fill="url(#ochreWash)"/>
    <rect x="-52" y="54" width="20" height="90" fill="url(#stoneWash)"/>
    <rect x="44" y="54" width="20" height="90" fill="url(#stoneWash)"/>
    <rect x="74" y="48" width="22" height="96" fill="url(#ochreWash)"/>
    <!-- Sculpted Kaunakes-Style Tiered Woolly Fleece Body -->
    <path d="M-108,24 C-112,-34 -68,-64 0,-64 C72,-64 114,-34 110,24 C106,66 64,78 0,78 C-66,78 -104,64 -108,24 Z" fill="url(#stoneWash)"/>
    <!-- Engraved Tiered Fleece Tufts -->
    {"".join([f'<path d="M{-92+j*24},{-32+r*28} Q{-80+j*24},{-14+r*28} {-68+j*24},{-32+r*28}" fill="none" stroke="{ink}" stroke-width="1.35"/>' for r in range(3) for j in range(8)])}
    <!-- Head & Spiraling Horn (Facing Left) -->
    <path d="M-98,-26 C-128,-38 -156,-14 -162,18 C-148,30 -122,30 -98,16 Z" fill="url(#ochreWash)"/>
    <circle cx="-126" cy="-4" r="4.5" fill="{ink}"/>
    <path d="M-102,-24 C-118,-62 -76,-84 -54,-56 C-38,-36 -56,-6 -76,-14 C-88,-18 -84,-34 -72,-32" fill="none" stroke="{ink}" stroke-width="10" stroke-linecap="round"/>
    <path d="M-102,-24 C-118,-62 -76,-84 -54,-56 C-38,-36 -56,-6 -76,-14 C-88,-18 -84,-34 -72,-32" fill="none" stroke="url(#goldWash)" stroke-width="5" stroke-linecap="round"/>
  </g>
  <!-- Undulating Engraved Tigris-Euphrates Irrigation Canal Waters Below -->
  <g stroke="{ink}" stroke-width="1.5">
    <rect x="88" y="868" width="784" height="162" fill="url(#waterDeep)" fill-opacity="0.72"/>
    <rect x="88" y="868" width="784" height="162" fill="url(#wavePat)"/>
    {"".join([f'<path d="M88,{892+k*26} Q186,{874+k*26} 284,{892+k*26} T480,{892+k*26} T676,{892+k*26} T872,{892+k*26}" fill="none" stroke="#e6d9bc" stroke-width="1.6" opacity="0.65"/>' for k in range(5)])}
  </g>
  <!-- Cuneiform Pastoral Dedication Band -->
  <rect x="88" y="1036" width="784" height="68" fill="#dfd0b2" stroke="{ink}" stroke-width="1.4"/>
  {cuneiform_band(102, 1046, 756, rows=2, seed=231)}
"""


def draw_mes_apsu() -> str:
    ink = "#1f1810"
    # Swirling subterranean freshwater currents & spiral eddies
    swirls = []
    for cx, cy, r, flip in [(240, 740, 82, 1), (480, 780, 108, -1), (720, 740, 82, 1), (320, 946, 76, -1), (640, 946, 76, 1)]:
        pts = []
        for k in range(42):
            ang = k * 0.34 * flip
            rad = r * (1.0 - k / 48.0)
            pts.append(f"{cx + rad*math.cos(ang):.1f},{cy + rad*math.sin(ang)*0.78:.1f}")
        swirls.append(f'<polyline points="{" ".join(pts)}" fill="none" stroke="#e6dcc3" stroke-width="2.1" stroke-opacity="0.76"/>')
        swirls.append(f'<polyline points="{" ".join(pts)}" fill="none" stroke="{ink}" stroke-width="0.9" stroke-opacity="0.65"/>')

    return f"""
  <!-- Babylonian Cosmological Cross-Section Plate (480x640 Portrait!) -->
  <rect x="70" y="80" width="820" height="440" fill="url(#skyEgypt)"/>
  <rect x="70" y="80" width="820" height="340" fill="url(#hatchHLight)"/>
  <!-- Upper Celestial Band with Cuneiform Header -->
  <rect x="92" y="96" width="776" height="58" fill="#dfd0b2" stroke="{ink}" stroke-width="1.4"/>
  {cuneiform_band(104, 104, 752, rows=2, seed=241)}
  <!-- Monumental Stepped E-Abzu Temple Foundations Rising Above the Earth Crust -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.65">
    <!-- Stepped Temple Tiers -->
    <rect x="176" y="424" width="608" height="74" fill="url(#stoneWash)"/>
    <rect x="176" y="424" width="608" height="74" fill="url(#masonryPat)"/>
    <rect x="242" y="346" width="476" height="78" fill="url(#ochreWash)"/>
    <rect x="242" y="346" width="476" height="78" fill="url(#hatchV)" opacity="0.4"/>
    <rect x="318" y="274" width="324" height="72" fill="url(#terracottaWash)"/>
    <rect x="384" y="206" width="192" height="68" fill="url(#stoneWash)"/>
    <!-- Central Sanctuary Portal & Twin Sacred Reeds -->
    <path d="M446,498 V388 Q480,356 514,388 V498 Z" fill="#261c13"/>
    <path d="M132,498 Q122,412 104,352 M152,498 Q148,424 140,368 M828,498 Q838,412 856,352 M808,498 Q812,424 820,368" fill="none" stroke="#3c5443" stroke-width="3.6"/>
  </g>
  <!-- Carved Earth-Crust Stratum Dividing Temple Above from Subterranean Apsu Below -->
  <rect x="70" y="498" width="820" height="52" fill="url(#terracottaWash)" stroke="{ink}" stroke-width="1.8"/>
  <rect x="70" y="498" width="820" height="52" fill="url(#crossHatch)" opacity="0.58"/>
  <!-- Deep Primordial Subterranean Freshwater Abyss (Apsu) -->
  <rect x="70" y="550" width="820" height="574" fill="url(#waterDeep)"/>
  <rect x="70" y="550" width="820" height="574" fill="url(#wavePat)"/>
  <!-- Twin Overflowing Sacred Vessels of Enki/Abzu Pouring Subterranean Rivers -->
  <g stroke="{ink}" stroke-width="1.65">
    <path d="M430,576 C410,602 414,650 444,668 H516 C546,650 550,602 530,576 L512,554 H448 Z" fill="url(#goldWash)"/>
    <path d="M430,576 C410,602 414,650 444,668 H516 C546,650 550,602 530,576 Z" fill="url(#hatch45)"/>
    <!-- Cascading Twin Streams Arching Outward -->
    <path d="M452,554 C356,544 260,576 154,654 C252,610 344,588 446,592 Z" fill="#a8c3cf" fill-opacity="0.72"/>
    <path d="M508,554 C604,544 700,576 806,654 C708,610 616,588 514,592 Z" fill="#a8c3cf" fill-opacity="0.72"/>
  </g>
  <!-- Engraved Wave-Hatching & Primordial Swirling Eddies -->
  {"".join([f'<path d="M70,{620+k*46} Q172,{594+k*46} 274,{620+k*46} T480,{620+k*46} T686,{620+k*46} T890,{620+k*46}" fill="none" stroke="#d8ceb4" stroke-width="1.45" opacity="0.55"/>' for k in range(11)])}
  {"".join(swirls)}
  <!-- Subtle Engraved Subterranean Fish Motifs (Sacred to Enki/Apsu) -->
  <g fill="#d5c7a3" fill-opacity="0.72" stroke="{ink}" stroke-width="1.3">
    <path d="M168,850 Q206,826 244,850 Q206,874 168,850 L146,834 L146,866 Z"/>
    <path d="M792,850 Q754,826 716,850 Q754,874 792,850 L814,834 L814,866 Z"/>
  </g>
"""


def draw_mes_sin() -> str:
    ink = "#1d150e"
    # 8-pointed Mesopotamian celestial stars
    stars = []
    for sx, sy, sr in [(180,210,18),(310,168,14),(654,174,16),(774,228,20),(162,380,15),(798,370,15),(260,510,13),(708,496,14),(480,154,22)]:
        pts = []
        for k in range(16):
            ang = math.radians(k * 22.5)
            r = sr if k % 2 == 0 else sr * 0.34
            pts.append(f"{sx + r*math.cos(ang):.1f},{sy + r*math.sin(ang):.1f}")
        stars.append(f'<polygon points="{" ".join(pts)}" fill="#f2dfa8" stroke="{ink}" stroke-width="1.0"/>')

    return f"""
  <!-- Ur-Style Moon-God Stela (480x640 Portrait!) -->
  <!-- Finely Hatched Starry Mesopotamian Night Sky -->
  <rect x="70" y="80" width="820" height="650" fill="url(#nightSky)"/>
  <rect x="70" y="80" width="820" height="650" fill="url(#hatchH)" opacity="0.45"/>
  <!-- Engraved Celestial Starfield -->
  {"".join(stars)}
  <!-- Radiant Lunar Halo Behind Crescent Barque -->
  <circle cx="480" cy="374" r="218" fill="url(#sunGlow)" opacity="0.42"/>
  <!-- Sculpted Luminous Crescent-Moon Barque of Sin/Nanna -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.9">
    <!-- High-Prowed Crescent Reed-Boat Hull -->
    <path d="M214,312 C232,482 356,564 480,564 C604,564 728,482 746,312 C698,426 594,484 480,484 C366,484 262,426 214,312 Z" fill="url(#goldWash)"/>
    <path d="M214,312 C232,482 356,564 480,564 C604,564 728,482 746,312 C698,426 594,484 480,484 C366,484 262,426 214,312 Z" fill="url(#hatch45)" opacity="0.35"/>
    <!-- Reed-Bundle Lashings Along Crescent Barque -->
    {"".join([f'<line x1="{290+i*48}" y1="{440+abs(i-4)*6}" x2="{296+i*48}" y2="{520+abs(i-4)*4}" stroke="{ink}" stroke-width="1.2" opacity="0.55"/>' for i in range(9)])}
    <!-- Central Lunar Sanctuary Pavilion & Horned Standard Aboard Barque -->
    <path d="M430,482 V372 Q480,340 530,372 V482 Z" fill="url(#stoneWash)"/>
    <path d="M430,482 V372 Q480,340 530,372 V482 Z" fill="url(#hatchV)" opacity="0.45"/>
    <circle cx="480" cy="316" r="26" fill="#f5e7be"/>
    <path d="M454,310 A28,24 0 0,0 506,310" fill="none" stroke="{ink}" stroke-width="2.4"/>
    <!-- Twin Lunar Standards on Prow & Stern -->
    <line x1="364" y1="472" x2="364" y2="370" stroke="#f0dba2" stroke-width="3.2"/>
    <path d="M350,370 A14,12 0 0,0 378,370" fill="none" stroke="#f0dba2" stroke-width="3.0"/>
    <line x1="596" y1="472" x2="596" y2="370" stroke="#f0dba2" stroke-width="3.2"/>
    <path d="M582,370 A14,12 0 0,0 610,370" fill="none" stroke="#f0dba2" stroke-width="3.0"/>
  </g>

  <!-- Monumental Stepped Ziggurat of Ur Rising Below the Lunar Barque -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.75">
    <!-- Desert Plain Ground -->
    <rect x="70" y="726" width="820" height="398" fill="url(#ochreWash)"/>
    <rect x="70" y="726" width="820" height="398" fill="url(#stippleDense)" opacity="0.45"/>
    <!-- Lower Tier of Ziggurat -->
    <polygon points="104,986 856,986 816,834 144,834" fill="url(#stoneWash)"/>
    <polygon points="104,986 856,986 816,834 144,834" fill="url(#masonryPat)"/>
    <polygon points="560,834 816,834 856,986 560,986" fill="url(#hatch45)" opacity="0.5"/>
    <!-- Middle Tier -->
    <polygon points="204,834 756,834 724,724 236,724" fill="url(#terracottaWash)"/>
    <polygon points="540,724 724,724 756,834 540,834" fill="url(#crossHatch)" opacity="0.48"/>
    <!-- Upper Moon-Temple Shrine -->
    <polygon points="334,724 626,724 606,634 354,634" fill="url(#stoneWash)"/>
    <rect x="448" y="662" width="64" height="62" fill="#231a12"/>
    <!-- Grand Central Processional Stairway & Flanking Ramparts -->
    <polygon points="434,986 526,986 504,724 456,724" fill="#e8d9b8"/>
    {"".join([f'<line x1="{456-i*1.1:.1f}" y1="{736+i*12}" x2="{504+i*1.1:.1f}" y2="{736+i*12}" stroke="{ink}" stroke-width="1.1"/>' for i in range(20)])}
    <polygon points="210,986 254,986 384,834 348,834" fill="#dfcea8"/>
    <polygon points="750,986 706,986 576,834 612,834" fill="#dfcea8"/>
  </g>
  <!-- Cuneiform Dedication of Ur-Nammu to Nanna -->
  <rect x="96" y="1014" width="768" height="74" fill="#dfd0b2" stroke="{ink}" stroke-width="1.4"/>
  {cuneiform_band(108, 1024, 744, rows=2, seed=251)}
"""


def draw_mes_extispicy() -> str:
    ink = "#231910"
    # Organic incised divination grid cells & peg-holes on the clay sheep-liver model
    # (Authentic British Museum BM 92668 Babylonian terracotta sheep-liver model — NO potato grid!)
    cells = []
    # Anatomical lobe division curves following the organic contour
    cells.append(f'<path d="M210,490 Q460,468 742,504 M192,584 Q470,564 762,598 M208,682 Q480,664 740,694 M256,776 Q480,762 692,782" fill="none" stroke="{ink}" stroke-width="1.5" opacity="0.78"/>')
    cells.append(f'<path d="M312,354 Q298,590 326,834 M420,316 Q410,590 428,856 M536,318 Q528,590 538,852 M648,368 Q656,590 634,824" fill="none" stroke="{ink}" stroke-width="1.45" opacity="0.76"/>')
    # Tiny divination omen peg-holes & micro-cuneiform annotations inside cells
    rng = random.Random(261)
    pegs = []
    for rx, ry in [(266,440),(366,422),(476,410),(592,424),(694,452),
                   (256,536),(362,526),(474,520),(590,528),(698,546),
                   (264,634),(368,626),(476,622),(588,628),(688,644),
                   (304,732),(376,726),(480,724),(586,728),(658,736),
                   (384,812),(482,812),(576,810)]:
        pegs.append(f'<circle cx="{rx}" cy="{ry}" r="5.5" fill="#2c1d13" stroke="{ink}" stroke-width="1.1"/>')
        pegs.append(f'<circle cx="{rx-1.5}" cy="{ry-1.5}" r="2.0" fill="#b38862" stroke="none"/>')
        # Tiny cuneiform omen marks beside each peg
        pegs.append(f'<path d="M{rx+12},{ry-6} h14 M{rx+16},{ry-10} v10 M{rx+22},{ry-6} l6,4 l-6,4" fill="none" stroke="{ink}" stroke-width="1.15" opacity="0.72"/>')

    return f"""
  <!-- Museum Archaeological Study Plate Background -->
  <rect x="70" y="80" width="820" height="1044" fill="#e2d5bc"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleLight)"/>
  <!-- Subtle Museum Plate Coordinate Lines & Specimen Index -->
  <rect x="104" y="106" width="752" height="900" fill="none" stroke="#6b5842" stroke-width="0.9" stroke-dasharray="6,6" opacity="0.55"/>
  <text x="118" y="132" font-family="FreeSerif, Liberation Serif, serif" font-size="16" font-style="italic" fill="#4f3e2c">Fig. 1. — Hepatoscopy Clay Model (Sippar, Old Babylonian Period)</text>
  <!-- Anatomical Asymmetrical Terracotta Clay Sheep-Liver Model -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="2.1">
    <!-- Cast Shadow Beneath Clay Artifact -->
    <path d="M168,618 C144,484 208,342 344,296 C418,272 478,284 534,316 C596,352 678,358 742,418 C796,470 812,562 778,648 C738,748 644,856 504,884 C346,914 196,778 168,618 Z" fill="#3a2a1c" fill-opacity="0.24" transform="translate(14,18)"/>
    <!-- Main Sculpted Organic Asymmetrical Clay Liver Body -->
    <path d="M164,612 C140,478 204,336 340,290 C414,266 474,278 530,310 C592,346 674,352 738,412 C792,464 808,556 774,642 C734,742 640,850 500,878 C342,908 192,772 164,612 Z" fill="url(#terracottaWash)"/>
    <!-- Stippled Clay Grain & Sculptural Shading -->
    <path d="M164,612 C140,478 204,336 340,290 C414,266 474,278 530,310 C592,346 674,352 738,412 C792,464 808,556 774,642 C734,742 640,850 500,878 C342,908 192,772 164,612 Z" fill="url(#stippleDense)" opacity="0.58"/>
    <!-- Lower-Right Shadowed Curvature -->
    <path d="M500,878 C640,850 734,742 774,642 C798,582 796,512 764,454 C762,542 720,644 636,734 C562,812 454,856 340,848 C396,876 448,886 500,878 Z" fill="url(#crossHatch)" opacity="0.54"/>
    <!-- Raised Anatomical Lobes: Processus Pyramidalis & Gall-Bladder Duct (Martu) -->
    <path d="M442,276 C468,216 532,202 558,244 C578,276 558,334 516,356 C474,376 426,336 442,276 Z" fill="url(#ochreWash)"/>
    <path d="M442,276 C468,216 532,202 558,244 C578,276 558,334 516,356" fill="url(#hatch45)" opacity="0.55"/>
    <!-- Raised Manzazu Groove & Gall-Bladder Ridge -->
    <path d="M352,296 C382,356 416,396 472,402 C526,408 576,374 606,322" fill="none" stroke="{ink}" stroke-width="3.2"/>
    <path d="M358,302 C386,358 418,392 472,398 C524,404 570,372 600,324" fill="none" stroke="#f0d5b0" stroke-width="1.6" opacity="0.65"/>
    <!-- Incised Divination Cells & Omen Peg-Holes -->
    {"".join(cells)}
    {"".join(pegs)}
  </g>
  <!-- Bottom Archaeological Cuneiform Transcription Band -->
  <rect x="104" y="1020" width="752" height="72" fill="#dfd0b2" stroke="{ink}" stroke-width="1.4"/>
  {cuneiform_band(116, 1030, 728, rows=2, seed=262)}
"""


def draw_mes_qingu() -> str:
    ink = "#1e150e"
    return f"""
  <!-- Swirling Mesopotamian Storm-Clouds Backdrop (Distinct from mes-enlil!) -->
  <rect x="70" y="80" width="820" height="1044" fill="#cbb998"/>
  <rect x="70" y="80" width="820" height="1044" fill="url(#stippleDense)" opacity="0.38"/>
  <!-- Dramatic Cross-Hatched Tempest Clouds & Lightning Bolts -->
  <g stroke="{ink}" stroke-width="1.4">
    <path d="M70,80 H890 V580 Q760,540 650,590 Q520,520 400,586 Q250,536 70,588 Z" fill="#6f6253" fill-opacity="0.52"/>
    <path d="M70,80 H890 V580 Q760,540 650,590 Q520,520 400,586 Q250,536 70,588 Z" fill="url(#crossHatch)" opacity="0.58"/>
    <!-- Swirling Storm Volutes -->
    <path d="M126,210 C176,146 262,158 274,224 C284,274 236,306 202,276 C182,258 196,226 222,232" fill="none" stroke="{ink}" stroke-width="3.2"/>
    <path d="M834,210 C784,146 698,158 686,224 C676,274 724,306 758,276 C778,258 764,226 738,232" fill="none" stroke="{ink}" stroke-width="3.2"/>
    <!-- Forked Lightning Bolts Striking Through Storm -->
    <polygon points="184,116 232,262 204,262 248,412 184,284 210,284 156,142" fill="url(#goldWash)"/>
    <polygon points="776,116 728,262 756,262 712,412 776,284 750,284 804,142" fill="url(#goldWash)"/>
  </g>
  <!-- Chaos-Commander Qingu: Armored Bearded Warrior Torso Clutching the Tablet of Destinies -->
  <g filter="url(#softShadow)" stroke="{ink}" stroke-width="1.9">
    <!-- Flanking Chaos-Serpent / Dragon Shoulder Crests -->
    <path d="M276,472 C194,454 146,386 168,318 C184,268 238,270 244,312 C248,342 214,358 214,386 C214,418 254,436 296,442 Z" fill="url(#sepiaWash)"/>
    <path d="M684,472 C766,454 814,386 792,318 C776,268 722,270 716,312 C712,342 746,358 746,386 C746,418 706,436 664,442 Z" fill="url(#sepiaWash)"/>
    <!-- Broad Scale-Armored Shoulders & Chest -->
    <path d="M214,1040 L244,548 C252,474 334,436 480,436 C626,436 708,474 716,548 L746,1040 Z" fill="url(#sepiaWash)"/>
    <path d="M214,1040 L244,548 C252,474 334,436 480,436 C626,436 708,474 716,548 L746,1040 Z" fill="url(#denseCross)" opacity="0.52"/>
    <!-- Engraved Bronze Scale-Armor Rows on Shoulders -->
    {"".join([f'<path d="M{264+c*36},{504+r*26} A18,16 0 0,0 {300+c*36},{504+r*26}" fill="url(#ochreWash)" stroke="{ink}" stroke-width="1.2"/>' for r in range(3) for c in range(12)])}
    <!-- Fierce Bearded Face & Multi-Horned Chaos-Commander Helm -->
    <path d="M406,274 L424,186 Q480,164 536,186 L554,274 Z" fill="url(#goldWash)"/>
    <path d="M396,262 Q480,232 564,262 M406,232 Q480,204 554,232" fill="none" stroke="{ink}" stroke-width="2.6"/>
    <!-- Curving Side Horns of Authority -->
    <path d="M406,262 C354,242 334,196 356,158 C362,196 382,226 416,236 Z" fill="url(#ochreWash)"/>
    <path d="M554,262 C606,242 626,196 604,158 C598,196 578,226 544,236 Z" fill="url(#ochreWash)"/>
    <!-- Face & Heavy Curled Mesopotamian Beard -->
    <ellipse cx="480" cy="316" rx="64" ry="58" fill="url(#ochreWash)"/>
    <path d="M436,304 L464,312 L436,318 Z M524,304 L496,312 L524,318 Z" fill="#1b120b"/>
    <path d="M418,342 L542,342 L532,454 L480,474 L428,454 Z" fill="url(#sepiaWash)"/>
    <path d="M418,342 L542,342 L532,454 L480,474 L428,454 Z" fill="url(#hatchV)"/>

    <!-- The Inscribed Clay Tablet of Destinies (Dup Shimati) Clutched Against Qingu's Chest -->
    <g transform="translate(480,746)">
      <!-- Glowing Aura Behind Tablet -->
      <rect x="-172" y="-194" width="344" height="388" rx="28" fill="url(#sunGlow)" stroke="none"/>
      <!-- Sculpted Rounded-Corner Babylonian Clay Tablet -->
      <rect x="-152" y="-176" width="304" height="352" rx="22" fill="url(#terracottaWash)"/>
      <rect x="-152" y="-176" width="304" height="352" rx="22" fill="url(#stippleDense)" opacity="0.5"/>
      <rect x="-134" y="-158" width="268" height="316" rx="14" fill="#dfcca6" fill-opacity="0.72" stroke="{ink}" stroke-width="1.5"/>
      <!-- Sacred Seal Impression & 10 Rows of Incised Cuneiform Destinies -->
      <circle cx="0" cy="-112" r="30" fill="url(#goldWash)"/>
      <polygon points="0,-136 7,-118 24,-112 7,-106 0,-88 -7,-106 -24,-112 -7,-118" fill="url(#crimsonWash)"/>
      {cuneiform_band(-122, -68, 244, rows=10, seed=271)}
    </g>

    <!-- Armored Forearms & Hands Clutching Both Sides of the Tablet -->
    <path d="M244,620 L316,690 L338,676 L354,716 L338,798 L294,798 L224,724 Z" fill="url(#terracottaWash)"/>
    <path d="M716,620 L644,690 L622,676 L606,716 L622,798 L666,798 L736,724 Z" fill="url(#terracottaWash)"/>
    <rect x="284" y="676" width="44" height="118" rx="8" fill="url(#goldWash)"/>
    <rect x="632" y="676" width="44" height="118" rx="8" fill="url(#goldWash)"/>
  </g>
  <!-- Bottom Assyrian Rosette Band -->
  {assyrian_rosette_band(88, 1054, 784, 44)}
"""


# ─────────────────────────────────────────────────────────────────────────────
# Plate Registry (All 20 Cards)
# ─────────────────────────────────────────────────────────────────────────────

PLATES = [
    # 12 Egypt Plates
    ("egypt-sekhem", "egypt", "PL. I", "ANTIQUITÉS · ÉGYPTE", "SCEPTRE ROYAL SEKHEM",
     "Temple Relief Engraving — Karnak Sanctuary", "Sekhem Royal Scepter Temple Relief Plate", ARTIST_EGYPT, draw_egypt_sekhem),
    ("egypt-ka", "egypt", "PL. II", "ANTIQUITÉS · ÉGYPTE", "EMBLÈME DU KA ROYAL",
     "Uplifted Ka Arms on Neb-Basket Standard", "Ka Uplifted Arms & Neb-Basket Relief Plate", ARTIST_EGYPT, draw_egypt_ka),
    ("egypt-was", "egypt", "PL. III", "ANTIQUITÉS · ÉGYPTE", "SCEPTRE OUAS DE DOMINION",
     "Canine-Headed Staff with Djed & Ankh Pillars", "Was Scepter with Ankh & Djed Pillars Plate", ARTIST_EGYPT, draw_egypt_was),
    ("egypt-heka", "egypt", "PL. IV", "ANTIQUITÉS · ÉGYPTE", "CROSSE ROYALE HÉQA",
     "Gilded & Lapis Shepherd's Crook on Temple Altar", "Heka Gilded & Lapis Crook on Temple Altar", ARTIST_EGYPT, draw_egypt_heka),
    ("egypt-crook", "egypt", "PL. V", "ANTIQUITÉS · ÉGYPTE", "INSIGNES D'OSIRIS",
     "Crossed Heka Crook & Nekhakha Flail in Cartouche", "Osiris Crossed Crook & Flail Cartouche Plate", ARTIST_EGYPT, draw_egypt_crook),
    ("egypt-nefer", "egypt", "PL. VI", "ANTIQUITÉS · ÉGYPTE", "HIÉROGLYPHE NÉFER",
     "Carved Sandstone Relief & Nile Lotus Collar", "Nefer Carved Sandstone & Lotus Relief Plate", ARTIST_EGYPT, draw_egypt_nefer),
    ("egypt-scales", "egypt", "PL. VII", "ANTIQUITÉS · ÉGYPTE", "PESÉE DU CŒUR · MAÂT",
     "Papyrus of Ani — Hall of Two Truths Balance", "Weighing of the Heart Papyrus of Ani Plate", ARTIST_EGYPT, draw_egypt_scales),
    ("egypt-nekhakha", "egypt", "PL. VIII", "ANTIQUITÉS · ÉGYPTE", "FLÉAU ROYAL NÉKHAKHA",
     "Ceremonial Beaded Flail in Archaeological Relief", "Nekhakha Ceremonial Beaded Royal Flail Plate", ARTIST_EGYPT, draw_egypt_nekhakha),
    ("egypt-obelisk", "egypt", "PL. IX", "ANTIQUITÉS · ÉGYPTE", "OBÉLISQUE DE KARNAK",
     "Granite Monolith & Temple Pylon Elevation", "Karnak Granite Obelisk Copperplate Elevation", ARTIST_EGYPT, draw_egypt_obelisk),
    ("egypt-pyramid", "egypt", "PL. X", "ANTIQUITÉS · ÉGYPTE", "PYRAMIDES DE GIZEH",
     "Vue Perspective du Plateau de Gizeh", "Great Pyramids of Giza Copperplate Engraving", ARTIST_EGYPT, draw_egypt_pyramid),
    ("egypt-set", "egypt", "PL. XI", "ANTIQUITÉS · ÉGYPTE", "ANIMAL DE SETH · CHA",
     "New Kingdom Temple Relief on Desert Standard", "Seth-Animal Sha Temple Relief on Desert Standard", ARTIST_EGYPT, draw_egypt_set),
    ("egypt-eye-ra", "egypt", "PL. XII", "ANTIQUITÉS · ÉGYPTE", "ŒIL SOLAIRE DE RÂ",
     "Illuminated Papyrus with Uraeus & Solar Disc", "Solar Eye of Ra with Uraeus & Sun-Disc Plate", ARTIST_EGYPT, draw_egypt_eye_ra),

    # 8 Mesopotamia Plates
    ("mes-ereshkigal", "mes", "PL. XIII", "MONUMENTS OF NINEVEH", "SEVEN GATES OF IRKALLA",
     "Underworld Portal Relief of Ereshkigal", "Ereshkigal Seven Gates of Irkalla Relief Plate", ARTIST_MES, draw_mes_ereshkigal),
    ("mes-ninurta", "mes", "PL. XIV", "MONUMENTS OF NINEVEH", "NINURTA & THE ANZU STORM",
     "Neo-Assyrian Alabaster Relief — Nimrud", "Ninurta Drawing Thunderbolt Bow Against Anzu", ARTIST_MES, draw_mes_ninurta),
    ("mes-nerigal", "mes", "PL. XV", "MONUMENTS OF NINEVEH", "STELA OF NERGAL · SHUKUR",
     "Twin-Lion Mace & Scimitar Beneath Solar Rays", "Nergal Twin-Lion Mace & Scimitar Stela Plate", ARTIST_MES, draw_mes_nerigal),
    ("mes-dumuzi", "mes", "PL. XVI", "MONUMENTS OF NINEVEH", "DUMUZI THE SHEPHERD",
     "Sumerian Relief — Wheat, Date-Palm & Ram", "Dumuzi Sumerian Wheat, Date-Palm & Ram Relief", ARTIST_MES, draw_mes_dumuzi),
    ("mes-apsu", "mes", "PL. XVII", "MONUMENTS OF NINEVEH", "COSMOLOGY OF THE APSU",
     "Subterranean Freshwater Abyss & Temple Base", "Apsu Primordial Subterranean Abyss Plate", ARTIST_MES, draw_mes_apsu),
    ("mes-sin", "mes", "PL. XVIII", "MONUMENTS OF NINEVEH", "SIN · NANNA OF UR",
     "Lunar Crescent Barque Over the Great Ziggurat", "Sin Lunar Crescent Barque Over Ziggurat of Ur", ARTIST_MES, draw_mes_sin),
    ("mes-extispicy", "mes", "PL. XIX", "MONUMENTS OF NINEVEH", "BABYLONIAN LIVER MODEL",
     "Inscribed Terracotta Extispicy Omen Artifact", "Babylonian Clay Sheep-Liver Extispicy Plate", ARTIST_MES, draw_mes_extispicy),
    ("mes-qingu", "mes", "PL. XX", "MONUMENTS OF NINEVEH", "QINGU · DUP SHIMATI",
     "Chaos-Commander Clutching Tablet of Destinies", "Qingu Clutching Tablet of Destinies Relief Plate", ARTIST_MES, draw_mes_qingu),
]


# ─────────────────────────────────────────────────────────────────────────────
# Procedural Fibrous Papyrus & Aged Laid-Rag Paper Texture (Pure Pillow)
# ─────────────────────────────────────────────────────────────────────────────

def make_paper_texture(style: str, seed: int) -> Image.Image:
    """Create a rich 960x1280 fibrous papyrus (Egypt) or aged laid-rag paper (Mesopotamia)."""
    rng = random.Random(seed)
    # 1. Multi-octave organic paper mottling via upscaled random grids
    base_rgb = (232, 217, 187) if style == "egypt" else (228, 216, 194)
    img = Image.new("RGB", (W2, H2), base_rgb)

    for gw, gh, amp in [(24, 32, 16), (64, 86, 10), (160, 214, 7)]:
        noise = Image.new("L", (gw, gh))
        noise.putdata([128 + rng.randint(-amp, amp) for _ in range(gw * gh)])
        noise_up = noise.resize((W2, H2), Image.Resampling.BICUBIC)
        tint = Image.merge("RGB", (
            noise_up.point(lambda v: max(0, min(255, base_rgb[0] + (v - 128)))),
            noise_up.point(lambda v: max(0, min(255, base_rgb[1] + int((v - 128) * 0.92)))),
            noise_up.point(lambda v: max(0, min(255, base_rgb[2] + int((v - 128) * 0.78)))),
        ))
        img = Image.blend(img, tint, 0.45)

    draw = ImageDraw.Draw(img, "RGBA")

    if style == "egypt":
        # Fibrous horizontal & vertical woven papyrus reed strands
        for _ in range(520):
            y = rng.randint(0, H2 - 1)
            x1 = rng.randint(0, W2 - 120)
            x2 = min(W2, x1 + rng.randint(80, 420))
            col = (145, 114, 72, rng.randint(14, 34)) if rng.random() < 0.7 else (246, 236, 212, rng.randint(16, 30))
            draw.line([(x1, y), (x2, y + rng.randint(-1, 1))], fill=col, width=rng.choice([1, 1, 2]))
        for _ in range(280):
            x = rng.randint(0, W2 - 1)
            y1 = rng.randint(0, H2 - 150)
            y2 = min(H2, y1 + rng.randint(90, 480))
            col = (138, 108, 68, rng.randint(12, 28))
            draw.line([(x, y1), (x + rng.randint(-1, 1), y2)], fill=col, width=1)
    else:
        # 19th-century laid-rag paper wire lines & chain lines + fine stone mineral grain
        for y in range(0, H2, 5):
            draw.line([(0, y), (W2, y)], fill=(140, 122, 96, 16), width=1)
        for x in range(28, W2, 58):
            draw.line([(x, 0), (x, H2)], fill=(126, 108, 84, 22), width=1)
        for _ in range(420):
            x1 = rng.randint(0, W2 - 40)
            y1 = rng.randint(0, H2 - 40)
            draw.line([(x1, y1), (x1 + rng.randint(10, 70), y1 + rng.randint(-6, 6))],
                      fill=(132, 110, 82, rng.randint(14, 28)), width=1)

    # Subtle archival foxing specks
    for _ in range(240):
        fx, fy = rng.randint(12, W2 - 12), rng.randint(12, H2 - 12)
        r = rng.randint(1, 5)
        draw.ellipse([fx - r, fy - r, fx + r, fy + r],
                     fill=(136, 94, 48, rng.randint(12, 34)))

    # Soft aged folio margin vignette & copperplate plate-mark bevel
    for i in range(36):
        a = int((36 - i) * 1.4)
        draw.rectangle([i, i, W2 - 1 - i, H2 - 1 - i], outline=(108, 82, 50, a))
    # Subtle embossed plate-mark at (34, 34, 926, 1246)
    draw.rectangle([33, 33, W2 - 33, H2 - 33], outline=(248, 240, 222, 110), width=2)
    draw.rectangle([35, 35, W2 - 35, H2 - 35], outline=(112, 88, 60, 95), width=2)

    return img


def composite_plate(svg_png_path: Path, style: str, seed: int, out_webp: Path) -> dict:
    """Composite rendered SVG engraving onto procedural paper, downsample to 480x640, encode WebP <= 55 KB."""
    paper = make_paper_texture(style, seed)
    fg = Image.open(svg_png_path).convert("RGBA")

    # Multiply-blend ink/washes subtly into paper while preserving opaque washes cleanly
    # Using alpha composite over paper + subtle multiply paper grain over the whole plate
    comp = Image.alpha_composite(paper.convert("RGBA"), fg).convert("RGB")

    # Re-apply subtle paper fiber modulation on top (22% multiply) so ink looks pressed into paper
    paper_grain = ImageEnhance.Contrast(paper).enhance(1.28)
    multiplied = ImageChops.multiply(comp, paper_grain)
    comp = Image.blend(comp, multiplied, 0.22)
    # Enhance copperplate tonal depth so engraving ink & highlights have archival folio richness
    comp = ImageEnhance.Contrast(comp).enhance(1.18)

    # Downsample 2x -> 480x640 with LANCZOS and crisp burin unsharp mask
    final = comp.resize((W1, H1), Image.Resampling.LANCZOS)
    final = final.filter(ImageFilter.UnsharpMask(radius=0.85, percent=60, threshold=2))

    # Adaptive WebP encoding <= 53 KB (strictly under 55 KB gate)
    best_q = 86
    for q in range(88, 62, -2):
        final.save(out_webp, "WEBP", quality=q, method=6)
        if out_webp.stat().st_size <= 53 * 1024:
            best_q = q
            break

    # Compute QA metrics
    g = final.convert("L")
    ent = g.entropy()
    std = ImageStat.Stat(g).stddev[0]
    hist = g.histogram()
    total = sum(hist) or 1

    def pct(p):
        acc, tgt = 0, total * p
        for idx, cnt in enumerate(hist):
            acc += cnt
            if acc >= tgt:
                return idx
        return 255

    spread = pct(0.95) - pct(0.05)
    edges = g.filter(ImageFilter.FIND_EDGES)
    epx = list(edges.get_flattened_data() if hasattr(edges, "get_flattened_data") else edges.getdata())
    edge_density = sum(1 for v in epx if v > 30) * 100.0 / len(epx)
    dhash = compute_dhash(g)

    return {
        "w": final.size[0],
        "h": final.size[1],
        "bytes": out_webp.stat().st_size,
        "quality": best_q,
        "entropy": round(ent, 2),
        "stddev": round(std, 2),
        "spread": spread,
        "edge_density": round(edge_density, 2),
        "dhash": dhash,
    }


def compute_dhash(gray_img: Image.Image) -> int:
    small = gray_img.resize((9, 8), Image.Resampling.LANCZOS)
    px = list(small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata())
    bits = 0
    for row in range(8):
        base = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
    return bits


def hamming(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def render_svg_via_chrome(cid: str, html_path: Path, png_path: Path) -> None:
    cmd = [
        CHROME,
        "--headless",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--default-background-color=00000000",
        f"--window-size={W2},{H2}",
        "--force-device-scale-factor=1",
        f"--screenshot={png_path}",
        f"file://{html_path}",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
    if res.returncode != 0 or not png_path.exists():
        raise RuntimeError(f"Chrome failed for {cid}: {res.stderr}")


def build_contact_sheet(ids: list[str], out_path: Path) -> None:
    cols, rows = 5, 4
    tw, th = 240, 320
    pad, label_h = 14, 24
    cw = cols * (tw + pad) + pad
    ch = rows * (th + label_h + pad) + pad + 40
    sheet = Image.new("RGB", (cw, ch), (28, 24, 20))
    draw = ImageDraw.Draw(sheet)
    draw.text((pad, 12), "Art Fix Batch 8 — 20 Egypt & Mesopotamia Archaeological Plates (480x640)", fill=(238, 224, 196))

    for idx, cid in enumerate(ids):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = 40 + pad + r * (th + label_h + pad)
        im = Image.open(IMG_DIR / f"{cid}.webp").convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(im, (x, y))
        draw.rectangle([x - 1, y - 1, x + tw, y + th], outline=(180, 154, 114), width=1)
        sz_kb = (IMG_DIR / f"{cid}.webp").stat().st_size / 1024.0
        draw.text((x + 4, y + th + 4), f"{cid} ({sz_kb:.1f}KB)", fill=(232, 220, 196))

    sheet.save(out_path, "PNG")


def main() -> int:
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    FIX_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)

    # 1. Write 20 HTML/SVG wrappers
    jobs = []
    for idx, (cid, style, pnum, hleft, cap, sub, title, artist, fn) in enumerate(PLATES, start=1):
        svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="{W2}" height="{H2}" viewBox="0 0 {W2} {H2}">
{shared_defs(seed=800 + idx)}
{fn()}
{folio_frame(style, pnum, hleft, cap, sub)}
</svg>"""
        html = f"""<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;padding:0;width:{W2}px;height:{H2}px;overflow:hidden;background:transparent;}}
svg{{display:block;width:{W2}px;height:{H2}px;}}
</style></head><body>{svg}</body></html>"""
        html_path = WORK_DIR / f"{cid}.html"
        png_path = WORK_DIR / f"{cid}.png"
        html_path.write_text(html, encoding="utf-8")
        jobs.append((cid, style, 8000 + idx * 37, html_path, png_path, title, artist))

    # 2. Render all 20 SVGs via headless Chrome in parallel
    print(f"Rendering {len(jobs)} plates via headless Chrome...")
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = [ex.submit(render_svg_via_chrome, cid, hp, pp) for cid, _, _, hp, pp, _, _ in jobs]
        for f in concurrent.futures.as_completed(futs):
            f.result()

    # 3. Composite onto fibrous papyrus / laid-rag paper & encode WebP
    print("Compositing archaeological textures & encoding 480x640 WebPs...")
    metrics = {}
    fix_manifest = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        futs = {}
        for cid, style, seed, _, pp, title, artist in jobs:
            out_webp = IMG_DIR / f"{cid}.webp"
            futs[ex.submit(composite_plate, pp, style, seed, out_webp)] = (cid, title, artist)
        for f in concurrent.futures.as_completed(futs):
            cid, title, artist = futs[f]
            metrics[cid] = f.result()
            fix_manifest[cid] = {
                "v": 3,
                "file": f"img/cards/{cid}.webp",
                "title": title,
                "artist": artist,
                "license": "CC0",
            }

    # Sort manifest keys deterministically
    sorted_manifest = {k: fix_manifest[k] for k in sorted(fix_manifest)}
    FIX_MANIFEST_PATH.write_text(json.dumps(sorted_manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    # 4. Build Contact Sheet
    ordered_ids = [p[0] for p in PLATES]
    build_contact_sheet(ordered_ids, CONTACT_SHEET)

    # 5. Full Self-QA Gate (including dHash against ALL egypt-* and mes-* peers)
    peer_dhashes = {}
    for p in sorted(IMG_DIR.glob("*.webp")):
        pid = p.stem
        if pid.startswith("egypt-") or pid.startswith("mes-"):
            with Image.open(p) as im:
                peer_dhashes[pid] = compute_dhash(im.convert("L"))

    failures = []
    print("\n=== Batch 8 Self-QA Report ===")
    print(f"{'ID':16s} {'Dim':8s} {'KB':6s} {'Q':3s} {'Ent':5s} {'Std':5s} {'Sprd':4s} {'Edge%':6s} {'MinDH':5s} {'NearestPeer'}")
    for cid in ordered_ids:
        m = metrics[cid]
        min_d, nearest = 64, ""
        for pid, dh in peer_dhashes.items():
            if pid == cid:
                continue
            d = hamming(m["dhash"], dh)
            if d < min_d:
                min_d, nearest = d, pid
        kb = m["bytes"] / 1024.0
        print(f"{cid:16s} {m['w']}x{m['h']} {kb:5.1f}  {m['quality']:2d}  {m['entropy']:4.2f}  {m['stddev']:4.1f}  {m['spread']:3d}   {m['edge_density']:5.1f}  {min_d:3d}   {nearest}")
        if (m["w"], m["h"]) != (480, 640):
            failures.append(f"{cid}: dim {m['w']}x{m['h']} != 480x640")
        if m["bytes"] > 55 * 1024:
            failures.append(f"{cid}: {kb:.1f} KB > 55 KB")
        if m["entropy"] < 4.4:
            failures.append(f"{cid}: entropy {m['entropy']} < 4.4")
        if m["edge_density"] < 11.0:
            failures.append(f"{cid}: edge_density {m['edge_density']} < 11")
        if m["stddev"] < 38.0:
            failures.append(f"{cid}: stddev {m['stddev']} < 38")
        if m["spread"] < 90:
            failures.append(f"{cid}: spread {m['spread']} < 90")
        if min_d <= 8:
            failures.append(f"{cid}: dHash {min_d} <= 8 vs {nearest}")

    print(f"\nContact sheet saved to: {CONTACT_SHEET}")
    print(f"Fix manifest written to: {FIX_MANIFEST_PATH}")
    if failures:
        print("\nFAILURES:")
        for f in failures:
            print("  -", f)
        return 1
    print("\nALL 20 PLATES PASSED SELF-QA GATE!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
