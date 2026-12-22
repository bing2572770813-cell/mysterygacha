#!/usr/bin/env python3
"""
Art Fix Batch 1 — Museum-Grade Archival Plate & Goetic Seal Generator (24 CRITICAL cards).

Generates 21 bespoke 480x640 archival engraved/woodblock/illuminated plates and
3 crisp 450x450 Goetic circular seals (decarabia, alloces, marbas), renders at 2x
supersampling via headless Chrome, applies subtle procedural archival cotton-rag
paper finishing via Pillow, encodes optimized WebP (<= 55 KB), writes
tools/fix-manifests/batch-01.json, runs full quantitative QA, and optionally
exports a 6x4 visual inspection contact sheet.

Usage:
    python3 tools/gen-fix-batch-01.py [--qa] [--contact-sheet /tmp/batch-01-contact-sheet.png] [--only id1,id2]
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import math
import os
import random
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable, Dict, List, Tuple

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
MANIFEST_OUT = ROOT / "tools" / "fix-manifests" / "batch-01.json"
CHROME_BIN = "/usr/bin/google-chrome"

# Archival mineral pigment palette
INK = "#231a14"
INK_SOFT = "#3a2c22"
INK_FAINT = "#5c4a3a"
VERMILION = "#9e3a28"
VERMILION_DARK = "#74281b"
LAPIS = "#27415c"
LAPIS_SOFT = "#3d5a76"
OCHRE = "#b58938"
OCHRE_LIGHT = "#d4b062"
MALACHITE = "#365947"
MALACHITE_SOFT = "#4f7460"
UMBER = "#7a5338"
CLAY = "#a9825a"
CLAY_DARK = "#6f5136"
PAPER_BASE = "#efe4cc"
PAPER_LIGHT = "#f6eedb"
PAPER_WARM = "#e4d3b3"
GOETIA_BG = "#f4ead2"


# ---------------------------------------------------------------------------
# Shared SVG Defs, Patterns, Filters & Culturally Authentic Plate Borders
# ---------------------------------------------------------------------------

def common_defs(seed: int = 1) -> str:
    return f"""
  <defs>
    <!-- Archival paper base gradient -->
    <radialGradient id="paperGrad" cx="50%" cy="46%" r="68%">
      <stop offset="0%" stop-color="#f5ecd7"/>
      <stop offset="68%" stop-color="#ede0c4"/>
      <stop offset="100%" stop-color="#dcc8a3"/>
    </radialGradient>
    <linearGradient id="skyWash" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#d7c6a3" stop-opacity="0.55"/>
      <stop offset="55%" stop-color="#efe3c8" stop-opacity="0.15"/>
      <stop offset="100%" stop-color="#e3d0ad" stop-opacity="0.35"/>
    </linearGradient>
    <linearGradient id="lapisSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{LAPIS}" stop-opacity="0.58"/>
      <stop offset="55%" stop-color="{LAPIS_SOFT}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="{PAPER_BASE}" stop-opacity="0.05"/>
    </linearGradient>
    <linearGradient id="vermilionWash" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{VERMILION}" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="{VERMILION_DARK}" stop-opacity="0.52"/>
    </linearGradient>
    <linearGradient id="ochreGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d8b464" stop-opacity="0.75"/>
      <stop offset="55%" stop-color="{OCHRE}" stop-opacity="0.62"/>
      <stop offset="100%" stop-color="#876123" stop-opacity="0.68"/>
    </linearGradient>
    <linearGradient id="clayGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d8c098"/>
      <stop offset="55%" stop-color="#bfa074"/>
      <stop offset="100%" stop-color="#997950"/>
    </linearGradient>
    <linearGradient id="stoneGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d8ccb4"/>
      <stop offset="50%" stop-color="#bfb094"/>
      <stop offset="100%" stop-color="#928268"/>
    </linearGradient>

    <!-- Organic copperplate / woodblock hand-inked displacement -->
    <filter id="burin" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="3" seed="{seed}" result="noise"/>
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.25" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="woodcut" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.032" numOctaves="2" seed="{seed + 17}" result="noise"/>
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.65" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="paperGrain" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="4" seed="{seed + 31}" result="grain"/>
      <feColorMatrix type="matrix" values="
        0.18 0 0 0 0.78
        0 0.16 0 0 0.72
        0 0.13 0 0 0.58
        0 0 0 0.14 0"/>
    </filter>

    <!-- Fine Intaglio Hatching Patterns -->
    <pattern id="hatch45" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="6" stroke="{INK}" stroke-width="0.65" stroke-opacity="0.52"/>
    </pattern>
    <pattern id="hatch135" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <line x1="0" y1="0" x2="0" y2="6" stroke="{INK}" stroke-width="0.65" stroke-opacity="0.48"/>
    </pattern>
    <pattern id="crosshatch" width="6" height="6" patternUnits="userSpaceOnUse">
      <path d="M0,0 L6,6 M6,0 L0,6" stroke="{INK}" stroke-width="0.55" stroke-opacity="0.42"/>
    </pattern>
    <pattern id="crosshatchDense" width="4.5" height="4.5" patternUnits="userSpaceOnUse">
      <path d="M0,0 L4.5,4.5 M4.5,0 L0,4.5 M0,2.25 L4.5,2.25" stroke="{INK}" stroke-width="0.55" stroke-opacity="0.56"/>
    </pattern>
    <pattern id="hatchHoriz" width="8" height="4.2" patternUnits="userSpaceOnUse">
      <line x1="0" y1="2" x2="8" y2="2" stroke="{INK}" stroke-width="0.6" stroke-opacity="0.44"/>
    </pattern>
    <pattern id="hatchVert" width="4.5" height="8" patternUnits="userSpaceOnUse">
      <line x1="2" y1="0" x2="2" y2="8" stroke="{INK}" stroke-width="0.58" stroke-opacity="0.42"/>
    </pattern>
    <pattern id="woodgrain" width="28" height="12" patternUnits="userSpaceOnUse">
      <path d="M0,3 Q7,1 14,3 T28,3 M0,9 Q9,11 18,8 T28,9" fill="none" stroke="{INK_SOFT}" stroke-width="0.55" stroke-opacity="0.28"/>
    </pattern>
    <pattern id="stipple" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="1.5" cy="2" r="0.6" fill="{INK}" fill-opacity="0.42"/>
      <circle cx="5.5" cy="1.2" r="0.5" fill="{INK}" fill-opacity="0.34"/>
      <circle cx="3.8" cy="5.2" r="0.65" fill="{INK}" fill-opacity="0.40"/>
      <circle cx="7.0" cy="6.4" r="0.5" fill="{INK}" fill-opacity="0.36"/>
    </pattern>
    <pattern id="stippleDense" width="5.5" height="5.5" patternUnits="userSpaceOnUse">
      <circle cx="1.2" cy="1.4" r="0.65" fill="{INK}" fill-opacity="0.58"/>
      <circle cx="3.9" cy="1.1" r="0.55" fill="{INK}" fill-opacity="0.48"/>
      <circle cx="2.5" cy="3.8" r="0.7" fill="{INK}" fill-opacity="0.55"/>
      <circle cx="4.8" cy="4.4" r="0.55" fill="{INK}" fill-opacity="0.48"/>
    </pattern>
    <clipPath id="innerClip">
      <rect x="34" y="34" width="412" height="572" rx="2"/>
    </clipPath>
  </defs>
"""


def plate_border(style: str = "classical", caption: str = "", plate_no: str = "") -> str:
    """Draws a museum-grade double/triple engraved plate border with culturally tailored corner ornaments."""
    parts = [
        # Outer hairline plate impression mark
        f'<rect x="14" y="14" width="452" height="612" fill="none" stroke="{INK}" stroke-width="0.6" stroke-opacity="0.35"/>',
        # Primary double frame
        f'<rect x="22" y="22" width="436" height="596" fill="none" stroke="{INK}" stroke-width="1.8"/>',
        f'<rect x="27" y="27" width="426" height="586" fill="none" stroke="{INK}" stroke-width="0.75"/>',
        f'<rect x="33" y="33" width="414" height="574" fill="none" stroke="{INK}" stroke-width="1.15"/>',
    ]

    corners = [(27, 27, 1, 1), (453, 27, -1, 1), (27, 613, 1, -1), (453, 613, -1, -1)]
    if style == "edo":
        for cx, cy, sx, sy in corners:
            parts.append(
                f'<g transform="translate({cx},{cy}) scale({sx},{sy})" stroke="{INK}" fill="none">'
                f'<path d="M0,0 L26,0 L26,6 L6,6 L6,26 L0,26 Z" fill="{PAPER_WARM}" stroke-width="1.1"/>'
                f'<path d="M10,10 L22,10 L22,16 L16,16 L16,22 L10,22 Z" stroke-width="0.9"/>'
                f'<circle cx="13" cy="13" r="1.4" fill="{VERMILION}" stroke="none"/>'
                f'</g>'
            )
    elif style == "meso":
        # Stepped-fret xicalcoliuhqui corners
        for cx, cy, sx, sy in corners:
            parts.append(
                f'<g transform="translate({cx},{cy}) scale({sx},{sy})" stroke="{INK}" fill="none">'
                f'<rect x="0" y="0" width="26" height="26" fill="{PAPER_WARM}" stroke-width="1.1"/>'
                f'<path d="M4,22 L4,4 L22,4 L22,16 L10,16 L10,10 L16,10" stroke-width="1.2"/>'
                f'<rect x="14" y="18" width="8" height="4" fill="{VERMILION}" fill-opacity="0.65" stroke-width="0.6"/>'
                f'</g>'
            )
    elif style == "mesopotamia":
        # 8-petal Mesopotamian rosette corners
        for cx, cy, sx, sy in corners:
            rosette = []
            for a in range(0, 360, 45):
                rad = math.radians(a)
                px = 14 + 8 * math.cos(rad)
                py = 14 + 8 * math.sin(rad)
                rosette.append(f'<ellipse cx="{px:.1f}" cy="{py:.1f}" rx="3.2" ry="1.5" transform="rotate({a},{px:.1f},{py:.1f})" fill="{OCHRE}" fill-opacity="0.55" stroke="{INK}" stroke-width="0.65"/>')
            parts.append(
                f'<g transform="translate({cx},{cy}) scale({sx},{sy})">'
                f'<rect x="0" y="0" width="28" height="28" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.1"/>'
                + "".join(rosette)
                + f'<circle cx="14" cy="14" r="3" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="0.8"/>'
                f'</g>'
            )
    elif style == "celtic":
        # Interlaced triquetra / knotwork corner medallions
        for cx, cy, sx, sy in corners:
            parts.append(
                f'<g transform="translate({cx},{cy}) scale({sx},{sy})" stroke="{INK}" fill="none">'
                f'<rect x="0" y="0" width="28" height="28" fill="{PAPER_WARM}" stroke-width="1.1"/>'
                f'<path d="M5,23 C5,7 23,7 23,23 C23,12 5,12 5,23 Z" stroke-width="1.1" fill="{MALACHITE}" fill-opacity="0.28"/>'
                f'<circle cx="14" cy="14" r="7.5" stroke-width="0.9"/>'
                f'<circle cx="14" cy="14" r="2.2" fill="{OCHRE}" stroke-width="0.7"/>'
                f'</g>'
            )
    elif style == "india":
        # Temple lotus-petal corners
        for cx, cy, sx, sy in corners:
            parts.append(
                f'<g transform="translate({cx},{cy}) scale({sx},{sy})" stroke="{INK}" fill="none">'
                f'<path d="M0,0 L28,0 Q18,18 0,28 Z" fill="{VERMILION}" fill-opacity="0.28" stroke-width="1.0"/>'
                f'<path d="M3,3 Q16,6 22,3 Q14,14 3,22 Q6,14 3,3 Z" fill="{OCHRE}" fill-opacity="0.45" stroke-width="0.8"/>'
                f'<circle cx="8" cy="8" r="2.2" fill="{PAPER_LIGHT}" stroke-width="0.7"/>'
                f'</g>'
            )
    elif style == "slavic":
        # Bilibin foliate corner scrolls
        for cx, cy, sx, sy in corners:
            parts.append(
                f'<g transform="translate({cx},{cy}) scale({sx},{sy})" stroke="{INK}" fill="none">'
                f'<rect x="0" y="0" width="30" height="30" fill="{OCHRE}" fill-opacity="0.24" stroke-width="1.1"/>'
                f'<path d="M4,26 C4,10 10,4 26,4 M6,18 C12,18 18,12 18,6" stroke-width="1.15"/>'
                f'<circle cx="11" cy="11" r="3.4" fill="{VERMILION}" fill-opacity="0.62" stroke-width="0.8"/>'
                f'<circle cx="22" cy="22" r="2.0" fill="{LAPIS}" fill-opacity="0.65" stroke-width="0.6"/>'
                f'</g>'
            )
    else:
        # Classical Renaissance fleuron / copperplate corners
        for cx, cy, sx, sy in corners:
            parts.append(
                f'<g transform="translate({cx},{cy}) scale({sx},{sy})" stroke="{INK}" fill="none">'
                f'<path d="M0,0 L26,0 L26,5 Q12,5 5,12 L5,26 L0,26 Z" fill="{PAPER_WARM}" stroke-width="1.0"/>'
                f'<path d="M6,6 C15,6 20,11 20,20 M6,6 C6,15 11,20 20,20" stroke-width="0.85"/>'
                f'<circle cx="11" cy="11" r="2.4" fill="{OCHRE}" fill-opacity="0.6" stroke-width="0.7"/>'
                f'</g>'
            )

    # Optional museum plate number (top-right) and engraved cartouche caption (bottom)
    if plate_no:
        parts.append(
            f'<text x="444" y="19" text-anchor="end" font-family="FreeSerif, Liberation Serif, serif" '
            f'font-size="9.5" letter-spacing="1.2" fill="{INK_SOFT}" font-style="italic">{plate_no}</text>'
        )
    if caption:
        box_w = max(244, min(360, int(len(caption) * 10.2 + 34)))
        box_x = 240 - box_w // 2
        parts.append(
            f'<g>'
            f'<rect x="{box_x}" y="588" width="{box_w}" height="22" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="0.9"/>'
            f'<rect x="{box_x + 3}" y="591" width="{box_w - 6}" height="16" fill="none" stroke="{INK}" stroke-width="0.45"/>'
            f'<text x="240" y="603" text-anchor="middle" font-family="FreeSerif, Liberation Serif, Noto Serif CJK SC, serif" '
            f'font-size="11.0" letter-spacing="1.8" fill="{INK}">{caption}</text>'
            f'</g>'
        )
    return "\n".join(parts)


def wrap_svg(body: str, width: int = 480, height: int = 640, seed: int = 1, bg: str = "url(#paperGrad)") -> str:
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width*2}" height="{height*2}">
  {common_defs(seed)}
  <rect width="{width}" height="{height}" fill="{bg}"/>
  <rect width="{width}" height="{height}" filter="url(#paperGrain)" opacity="0.55"/>
  {body}
</svg>
"""


def hatch_rays(cx: float, cy: float, r1: float, r2: float, count: int, color: str = INK, sw: float = 0.7, opacity: float = 0.45) -> str:
    lines = []
    for i in range(count):
        a = 2 * math.pi * i / count
        x1, y1 = cx + r1 * math.cos(a), cy + r1 * math.sin(a)
        x2, y2 = cx + r2 * math.cos(a), cy + r2 * math.sin(a)
        lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{color}" stroke-width="{sw}" stroke-opacity="{opacity}"/>')
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# GROUP A: Wrong Subjects / Duplicates / Bare Placeholders (8 plates, 480x640)
# ---------------------------------------------------------------------------

def gen_ea_gohei() -> str:
    """1. ea-gohei — Edo-period woodblock plate of a Shinto gohei sacred staff with shide streamers on wooden stand."""
    # Zigzag shide ribbons left & right
    shide_left = "M232,148 L188,162 L202,196 L156,214 L174,254 L134,274 L156,318 L122,340 L152,386 L192,368 L176,332 L208,314 L190,276 L220,258 L204,224 L232,210 Z"
    shide_right = "M248,148 L292,162 L278,196 L324,214 L306,254 L346,274 L324,318 L358,340 L328,386 L288,368 L304,332 L272,314 L290,276 L260,258 L276,224 L248,210 Z"
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Edo woodblock misty sky & bokashi wash -->
    <rect x="34" y="34" width="412" height="572" fill="url(#skyWash)"/>
    <rect x="34" y="34" width="412" height="220" fill="{LAPIS}" fill-opacity="0.16"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#woodgrain)" opacity="0.7"/>
    <!-- Sacred Edo clouds (kasumi) -->
    <g fill="{PAPER_LIGHT}" fill-opacity="0.55" stroke="{INK_SOFT}" stroke-width="0.75" filter="url(#woodcut)">
      <path d="M34,135 Q95,120 148,136 Q180,145 150,156 Q95,164 34,158 Z"/>
      <path d="M446,105 Q380,92 325,108 Q298,118 334,128 Q390,136 446,126 Z"/>
      <path d="M34,420 Q110,404 176,418 Q205,428 168,438 Q100,446 34,440 Z"/>
      <path d="M446,392 Q368,378 310,394 Q282,404 316,414 Q382,422 446,414 Z"/>
    </g>
    <!-- Cryptomeria cedar branches framing upper corners -->
    <g stroke="{INK}" stroke-width="0.9" fill="{MALACHITE}" fill-opacity="0.38" filter="url(#woodcut)">
      <path d="M34,62 Q82,78 134,66 Q116,92 78,96 Q106,108 142,102 Q100,124 34,116 Z"/>
      <path d="M446,68 Q392,84 346,72 Q364,98 400,102 Q370,114 338,110 Q384,130 446,122 Z"/>
    </g>
    <!-- Radiating sacred aura behind the gohei -->
    <circle cx="240" cy="240" r="118" fill="{OCHRE_LIGHT}" fill-opacity="0.16" stroke="{OCHRE}" stroke-width="0.7" stroke-dasharray="3,4"/>
    {hatch_rays(240, 240, 56, 132, 36, OCHRE, 0.65, 0.32)}
    <!-- Shrine altar platform floor with woodgrain hatching -->
    <path d="M34,485 L446,485 L446,606 L34,606 Z" fill="{UMBER}" fill-opacity="0.18"/>
    <path d="M34,485 L446,485 L446,606 L34,606 Z" fill="url(#hatchHoriz)" opacity="0.65"/>
    <line x1="34" y1="485" x2="446" y2="485" stroke="{INK}" stroke-width="1.3"/>

    <!-- Wooden Gohei Stand (Dai / Sanbo) -->
    <g filter="url(#woodcut)">
      <!-- Lower base -->
      <path d="M138,538 L342,538 L330,516 L150,516 Z" fill="{OCHRE}" fill-opacity="0.45" stroke="{INK}" stroke-width="1.4"/>
      <path d="M138,538 L342,538 L330,516 L150,516 Z" fill="url(#hatch45)" opacity="0.45"/>
      <!-- Pedestal body with traditional heart/eye cutout (inome) -->
      <path d="M180,516 L192,446 L288,446 L300,516 Z" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.4"/>
      <path d="M180,516 L192,446 L288,446 L300,516 Z" fill="url(#hatchVert)" opacity="0.5"/>
      <path d="M222,494 C222,474 234,468 240,478 C246,468 258,474 258,494 C258,504 240,510 240,510 C240,510 222,504 222,494 Z" fill="{INK_SOFT}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.0"/>
      <!-- Upper tray -->
      <rect x="160" y="432" width="160" height="16" rx="2" fill="{OCHRE_LIGHT}" fill-opacity="0.55" stroke="{INK}" stroke-width="1.4"/>
      <line x1="166" y1="440" x2="314" y2="440" stroke="{INK}" stroke-width="0.65"/>
      <!-- Central wooden staff (heigushi) -->
      <rect x="233" y="114" width="14" height="320" fill="{OCHRE_LIGHT}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.4"/>
      <rect x="240" y="114" width="7" height="320" fill="url(#hatch45)" opacity="0.55"/>
      <!-- Red lacquer collar & hemp cord (asa-o) -->
      <rect x="228" y="138" width="24" height="18" rx="2" fill="{VERMILION}" fill-opacity="0.78" stroke="{INK}" stroke-width="1.2"/>
      <path d="M226,154 Q240,164 254,154" fill="none" stroke="{INK}" stroke-width="1.2"/>
      <!-- Folded white washi shide streamers with crisp crease hatching -->
      <path d="{shide_left}" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.45" stroke-linejoin="miter"/>
      <path d="{shide_right}" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.45" stroke-linejoin="miter"/>
      <!-- Paper fold shadow facets -->
      <g fill="url(#hatch45)" opacity="0.5" stroke="{INK_SOFT}" stroke-width="0.7">
        <polygon points="188,162 202,196 232,182 232,148"/>
        <polygon points="156,214 174,254 204,236 196,204"/>
        <polygon points="134,274 156,318 190,296 176,262"/>
        <polygon points="122,340 152,386 176,356 156,326"/>
        <polygon points="292,162 278,196 248,182 248,148"/>
        <polygon points="324,214 306,254 276,236 284,204"/>
        <polygon points="346,274 324,318 290,296 304,262"/>
        <polygon points="358,340 328,386 304,356 324,326"/>
      </g>
      <!-- Top brass finial cap -->
      <path d="M231,114 L240,94 L249,114 Z" fill="{OCHRE}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.3"/>
      <!-- Red woodblock cartouche seal -->
      <rect x="372" y="454" width="24" height="58" rx="2" fill="{VERMILION}" fill-opacity="0.78" stroke="{INK}" stroke-width="0.9"/>
      <text x="384" y="476" text-anchor="middle" font-family="Noto Serif CJK JP, Noto Serif CJK SC, serif" font-size="14" fill="{PAPER_LIGHT}">御</text>
      <text x="384" y="500" text-anchor="middle" font-family="Noto Serif CJK JP, Noto Serif CJK SC, serif" font-size="14" fill="{PAPER_LIGHT}">幣</text>
    </g>
  </g>
  {plate_border("edo", "GOHEI · 御幣", "FIG. I")}
"""
    return wrap_svg(body, seed=101)


def gen_india_chakra() -> str:
    """2. india-chakra — Tantric manuscript plate of subtle-body chakra wheel / lotus mandala with Sanskrit calligraphy."""
    cx, cy = 240, 305
    outer_petals = []
    for i in range(12):
        ang = i * 30
        outer_petals.append(
            f'<g transform="rotate({ang},{cx},{cy})">'
            f'<path d="M{cx},{cy-156} C{cx+22},{cy-128} {cx+24},{cy-100} {cx},{cy-90} C{cx-24},{cy-100} {cx-22},{cy-128} {cx},{cy-156} Z" '
            f'fill="{VERMILION}" fill-opacity="0.46" stroke="{INK}" stroke-width="1.25"/>'
            f'<path d="M{cx},{cy-150} C{cx+14},{cy-126} {cx+14},{cy-102} {cx},{cy-94} C{cx-14},{cy-102} {cx-14},{cy-126} {cx},{cy-150} Z" '
            f'fill="url(#hatch45)" opacity="0.55" stroke="{INK_SOFT}" stroke-width="0.55"/>'
            f'</g>'
        )
    inner_petals = []
    for i in range(8):
        ang = i * 45 + 22.5
        inner_petals.append(
            f'<g transform="rotate({ang},{cx},{cy})">'
            f'<path d="M{cx},{cy-94} C{cx+16},{cy-76} {cx+16},{cy-56} {cx},{cy-48} C{cx-16},{cy-56} {cx-16},{cy-76} {cx},{cy-94} Z" '
            f'fill="{OCHRE}" fill-opacity="0.58" stroke="{INK}" stroke-width="1.15"/>'
            f'<line x1="{cx}" y1="{cy-90}" x2="{cx}" y2="{cy-52}" stroke="{INK}" stroke-width="0.55"/>'
            f'</g>'
        )
    # 6 small Sanskrit bija syllables around the lotus
    bijas = ["हं", "यं", "रं", "वं", "लं", "क्षं"]
    bija_svg = []
    for i, b in enumerate(bijas):
        ang = math.radians(i * 60 - 90)
        bx = cx + 124 * math.cos(ang)
        by = cy + 124 * math.sin(ang) + 5
        bija_svg.append(
            f'<circle cx="{bx:.1f}" cy="{by-5:.1f}" r="12" fill="{PAPER_LIGHT}" fill-opacity="0.88" stroke="{INK}" stroke-width="0.75"/>'
            f'<text x="{bx:.1f}" y="{by:.1f}" text-anchor="middle" font-family="FreeSerif, DejaVu Serif, serif" font-size="13" fill="{INK}">{b}</text>'
        )
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Tantric folio ruled bands -->
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.35"/>
    <rect x="46" y="48" width="388" height="44" fill="{VERMILION}" fill-opacity="0.16" stroke="{INK}" stroke-width="0.9"/>
    <text x="240" y="76" text-anchor="middle" font-family="FreeSerif, serif" font-size="18" letter-spacing="3" fill="{INK}">॥ श्री चक्र मण्डलम् ॥</text>

    <!-- Sacred bhupura square sanctuary gate (yantra outer frame) -->
    <g filter="url(#burin)">
      <path d="M74,142 L206,142 L206,126 L274,126 L274,142 L406,142 L406,272 L422,272 L422,338 L406,338 L406,468 L274,468 L274,484 L206,484 L206,468 L74,468 L74,338 L58,338 L58,272 L74,272 Z"
            fill="{PAPER_WARM}" fill-opacity="0.58" stroke="{INK}" stroke-width="1.5"/>
      <path d="M84,152 L214,152 L214,136 L266,136 L266,152 L396,152 L396,280 L412,280 L412,330 L396,330 L396,458 L266,458 L266,474 L214,474 L214,458 L84,458 L84,330 L68,330 L68,280 L84,280 Z"
            fill="url(#crosshatch)" opacity="0.28" stroke="{INK}" stroke-width="0.85"/>
    </g>

    <!-- Concentric engraved mandala rings -->
    <g filter="url(#burin)">
      <circle cx="{cx}" cy="{cy}" r="160" fill="{LAPIS}" fill-opacity="0.18" stroke="{INK}" stroke-width="1.35"/>
      <circle cx="{cx}" cy="{cy}" r="154" fill="none" stroke="{INK}" stroke-width="0.65" stroke-dasharray="2,3"/>
      {"".join(outer_petals)}
      <circle cx="{cx}" cy="{cy}" r="96" fill="{PAPER_LIGHT}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.25"/>
      {"".join(inner_petals)}
      <!-- Interlocking Shatkona (Shiva-Shakti triangles) -->
      <polygon points="{cx},{cy-56} {cx+48},{cy+28} {cx-48},{cy+28}" fill="{LAPIS}" fill-opacity="0.24" stroke="{INK}" stroke-width="1.35"/>
      <polygon points="{cx},{cy+56} {cx+48},{cy-28} {cx-48},{cy-28}" fill="{VERMILION}" fill-opacity="0.26" stroke="{INK}" stroke-width="1.35"/>
      <circle cx="{cx}" cy="{cy}" r="26" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.15"/>
      <circle cx="{cx}" cy="{cy}" r="22" fill="none" stroke="{OCHRE}" stroke-width="0.8"/>
      <!-- Central Bindu & Om -->
      <text x="{cx}" y="{cy+10}" text-anchor="middle" font-family="FreeSerif, serif" font-size="28" fill="{VERMILION_DARK}">ॐ</text>
      {"".join(bija_svg)}
    </g>

    <!-- Lower manuscript notation lines -->
    <g stroke="{INK_SOFT}" stroke-width="0.7">
      <line x1="74" y1="510" x2="406" y2="510"/>
      <line x1="74" y1="534" x2="406" y2="534"/>
      <line x1="74" y1="558" x2="406" y2="558"/>
    </g>
    <text x="240" y="527" text-anchor="middle" font-family="FreeSerif, serif" font-size="11.5" font-style="italic" fill="{INK_SOFT}">Shat-Chakra Nirupana · Subtle Body Lotus Wheel</text>
    <text x="240" y="551" text-anchor="middle" font-family="FreeSerif, serif" font-size="10.5" fill="{INK_FAINT}">Muladhara · Svadhisthana · Manipura · Anahata · Vishuddha · Ajna</text>
  </g>
  {plate_border("india", "CHAKRA MANDALA", "TAB. II")}
"""
    return wrap_svg(body, seed=102)


def gen_alch_putrefactio() -> str:
    """3. alch-putrefactio — 16th-century Rosarium copperplate engraving of Putrefactio (nigredo vessel, raven, skull, alembic furnace)."""
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Sky intaglio horizontal line engraving -->
    <rect x="34" y="34" width="412" height="250" fill="url(#hatchHoriz)" opacity="0.58"/>
    <rect x="34" y="34" width="412" height="250" fill="{LAPIS}" fill-opacity="0.16"/>

    <!-- Top engraved banner header (authentic PUTREFACTIO, NOT Fixatio!) -->
    <g filter="url(#burin)">
      <path d="M96,52 L384,52 L374,80 L106,80 Z" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
      <text x="240" y="71" text-anchor="middle" font-family="FreeSerif, Liberation Serif, serif" font-size="16" letter-spacing="4" font-weight="bold" fill="{INK}">PUTREFACTIO</text>
    </g>

    <!-- Sol (eclipsed sun) left & Luna (crescent moon) right -->
    <g filter="url(#burin)">
      <circle cx="94" cy="134" r="24" fill="{OCHRE}" fill-opacity="0.45" stroke="{INK}" stroke-width="1.2"/>
      <circle cx="94" cy="134" r="17" fill="{INK}" fill-opacity="0.72"/>
      {hatch_rays(94, 134, 26, 40, 16, INK, 0.85, 0.75)}
      <path d="M396,112 A24,24 0 1,0 396,156 A17,17 0 1,1 396,112 Z" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
      <circle cx="386" cy="134" r="24" fill="none" stroke="{INK}" stroke-width="0.5" stroke-dasharray="2,3"/>
    </g>

    <!-- Masonry Alchemical Athanor Furnace -->
    <g filter="url(#burin)">
      <!-- Chamber floor -->
      <rect x="34" y="458" width="412" height="148" fill="url(#crosshatch)" opacity="0.42"/>
      <line x1="34" y1="458" x2="446" y2="458" stroke="{INK}" stroke-width="1.3"/>
      <!-- Furnace base -->
      <path d="M108,548 L128,412 L352,412 L372,548 Z" fill="{CLAY}" fill-opacity="0.45" stroke="{INK}" stroke-width="1.6"/>
      <path d="M108,548 L128,412 L352,412 L372,548 Z" fill="url(#crosshatch)" opacity="0.48"/>
      <!-- Brick courses -->
      <g stroke="{INK}" stroke-width="0.7" opacity="0.65">
        <line x1="124" y1="440" x2="356" y2="440"/>
        <line x1="120" y1="468" x2="360" y2="468"/>
        <line x1="116" y1="496" x2="364" y2="496"/>
        <line x1="112" y1="524" x2="368" y2="524"/>
      </g>
      <!-- Arched firebox with glowing embers -->
      <path d="M198,548 L198,484 A42,42 0 0,1 282,484 L282,548 Z" fill="{INK}" fill-opacity="0.84" stroke="{INK}" stroke-width="1.5"/>
      <path d="M214,548 C216,518 226,506 232,520 C236,496 248,494 250,516 C258,506 266,518 268,548 Z" fill="{VERMILION}" fill-opacity="0.82" stroke="{OCHRE_LIGHT}" stroke-width="0.9"/>
      <path d="M226,548 C230,528 240,518 244,530 C248,522 254,532 256,548 Z" fill="{OCHRE_LIGHT}" fill-opacity="0.85"/>

      <!-- Hermetic Glass Retort / Nigredo Vessel (Vas Hermeticum) -->
      <ellipse cx="240" cy="412" rx="92" ry="12" fill="{UMBER}" fill-opacity="0.5" stroke="{INK}" stroke-width="1.2"/>
      <!-- Glass bulb -->
      <circle cx="240" cy="306" r="108" fill="{PAPER_LIGHT}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.75"/>
      <circle cx="240" cy="306" r="102" fill="none" stroke="{INK}" stroke-width="0.6" stroke-dasharray="4,3"/>
      <!-- Vessel neck -->
      <path d="M214,202 L214,142 Q240,132 266,142 L266,202" fill="{PAPER_LIGHT}" fill-opacity="0.45" stroke="{INK}" stroke-width="1.5"/>
      <ellipse cx="240" cy="142" rx="26" ry="7" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.3"/>
      <!-- Blackening Nigredo prima materia pool inside vessel -->
      <path d="M144,344 Q192,332 240,342 T336,344 A102,102 0 0,1 144,344 Z" fill="{INK}" fill-opacity="0.82"/>
      <path d="M144,344 Q192,332 240,342 T336,344 A102,102 0 0,1 144,344 Z" fill="url(#crosshatchDense)"/>
      <!-- Rising dark putrefaction vapour curls -->
      <g fill="none" stroke="{INK_SOFT}" stroke-width="0.85" opacity="0.65">
        <path d="M212,240 C198,216 218,196 226,164"/>
        <path d="M240,234 C248,208 232,188 240,152"/>
        <path d="M268,242 C282,216 262,196 254,164"/>
      </g>

      <!-- Caput Mortuum (Skull) resting on the nigredo surface -->
      <g transform="translate(240,334)">
        <ellipse cx="0" cy="-14" rx="28" ry="24" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.35"/>
        <ellipse cx="0" cy="-14" rx="28" ry="24" fill="url(#stipple)" opacity="0.6"/>
        <path d="M-16,4 L-14,16 L14,16 L16,4" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
        <line x1="-8" y1="6" x2="-8" y2="16" stroke="{INK}" stroke-width="0.8"/>
        <line x1="0" y1="6" x2="0" y2="16" stroke="{INK}" stroke-width="0.8"/>
        <line x1="8" y1="6" x2="8" y2="16" stroke="{INK}" stroke-width="0.8"/>
        <!-- Eye sockets & nasal cavity -->
        <ellipse cx="-10" cy="-12" rx="6.5" ry="7.5" fill="{INK}"/>
        <ellipse cx="10" cy="-12" rx="6.5" ry="7.5" fill="{INK}"/>
        <polygon points="0,-5 -4,3 4,3" fill="{INK}"/>
      </g>

      <!-- Black Raven (Corvus Nigredo) perched atop the skull with spread wings -->
      <g transform="translate(240,278)">
        <!-- Wings -->
        <path d="M-4,-8 C-34,-38 -64,-34 -78,-12 C-58,-10 -44,-2 -24,6 Z" fill="{INK}" fill-opacity="0.88" stroke="{INK}" stroke-width="1.2"/>
        <path d="M4,-8 C34,-38 64,-34 78,-12 C58,-10 44,-2 24,6 Z" fill="{INK}" fill-opacity="0.88" stroke="{INK}" stroke-width="1.2"/>
        <!-- Feather quill highlights -->
        <g stroke="{PAPER_WARM}" stroke-width="0.6" opacity="0.65">
          <line x1="-18" y1="-12" x2="-66" y2="-16"/>
          <line x1="-16" y1="-6" x2="-56" y2="-6"/>
          <line x1="18" y1="-12" x2="66" y2="-16"/>
          <line x1="16" y1="-6" x2="56" y2="-6"/>
        </g>
        <!-- Raven body & head -->
        <ellipse cx="0" cy="2" rx="14" ry="20" fill="{INK}" stroke="{INK}" stroke-width="1.1"/>
        <circle cx="-4" cy="-22" r="10" fill="{INK}"/>
        <path d="M-12,-24 L-26,-19 L-12,-17 Z" fill="{INK_SOFT}" stroke="{INK}" stroke-width="0.9"/>
        <circle cx="-7" cy="-23" r="1.8" fill="{PAPER_LIGHT}"/>
      </g>

      <!-- Alchemical planetary glyph of Saturn (lead/nigredo) -->
      <text x="86" y="438" font-family="FreeSerif, serif" font-size="24" fill="{INK}">♄</text>
      <text x="382" y="438" font-family="FreeSerif, serif" font-size="24" fill="{INK}">☉</text>
    </g>
  </g>
  {plate_border("classical", "OPUS NIGREDO · PUTREFACTIO", "ROSARIUM III")}
"""
    return wrap_svg(body, seed=103)


def gen_tao_caoguojiu() -> str:
    """4. tao-caoguojiu — Distinct Ming-style woodblock/gongbi plate of Cao Guojiu in court robes holding jade castanets (yuban)."""
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Soft Ming scroll mist wash -->
    <rect x="34" y="34" width="412" height="572" fill="url(#skyWash)"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#woodgrain)" opacity="0.55"/>

    <!-- Distant misty mountain silhouette -->
    <g filter="url(#woodcut)">
      <path d="M34,356 Q115,270 194,322 Q276,248 362,306 Q412,282 446,312 L446,432 L34,432 Z" fill="{LAPIS}" fill-opacity="0.18" stroke="{INK_SOFT}" stroke-width="0.8"/>
      <path d="M34,356 Q115,270 194,322 Q276,248 362,306 Q412,282 446,312 L446,390 L34,390 Z" fill="url(#hatch45)" opacity="0.22"/>
      <!-- Rolling Taoist clouds (xiangyun) -->
      <path d="M46,162 Q78,144 114,158 Q138,146 164,164 Q142,178 106,174 Q70,182 46,162 Z" fill="{PAPER_LIGHT}" fill-opacity="0.72" stroke="{INK_SOFT}" stroke-width="0.8"/>
      <path d="M312,134 Q346,116 382,130 Q410,122 430,140 Q406,154 366,150 Q332,156 312,134 Z" fill="{PAPER_LIGHT}" fill-opacity="0.72" stroke="{INK_SOFT}" stroke-width="0.8"/>
    </g>

    <!-- Gnarled Ming Pine Branch entering from upper left -->
    <g filter="url(#woodcut)">
      <path d="M34,110 C78,118 118,92 162,102 C188,108 202,118 224,114" fill="none" stroke="{UMBER}" stroke-width="5.5" stroke-linecap="round"/>
      <path d="M34,110 C78,118 118,92 162,102 C188,108 202,118 224,114" fill="none" stroke="{INK}" stroke-width="1.3"/>
      <!-- Pine needle fans -->
      <g stroke="{MALACHITE}" stroke-width="1.0" opacity="0.85">
        <path d="M98,98 L82,78 M98,98 L94,74 M98,98 L106,75 M98,98 L116,80"/>
        <path d="M158,100 L144,80 M158,100 L156,76 M158,100 L168,78 M158,100 L178,84"/>
        <path d="M214,112 L202,94 M214,112 L214,90 M214,112 L226,94 M214,112 L234,102"/>
      </g>
    </g>

    <!-- Scholar Rock & Ground Terrace -->
    <g filter="url(#woodcut)">
      <path d="M34,474 Q146,458 242,476 Q348,460 446,480 L446,606 L34,606 Z" fill="{CLAY}" fill-opacity="0.22" stroke="{INK_SOFT}" stroke-width="0.9"/>
      <path d="M34,500 L446,500 L446,606 L34,606 Z" fill="url(#hatchHoriz)" opacity="0.35"/>
      <path d="M346,522 C338,484 358,448 386,442 C414,436 434,462 432,504 C428,530 374,544 346,522 Z" fill="{STONE if False else '#b9ab90'}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.25"/>
      <path d="M346,522 C338,484 358,448 386,442 C414,436 434,462 432,504 C428,530 374,544 346,522 Z" fill="url(#crosshatch)" opacity="0.45"/>
    </g>

    <!-- CAO GUOJIU (Ming Court Immortal in official robes + winged futou hat + jade yuban clappers) -->
    <g filter="url(#burin)">
      <!-- Flowing outer vermilion court robe -->
      <path d="M196,246 C158,286 138,376 126,524 L334,524 C324,382 308,292 276,246 Z" fill="{VERMILION}" fill-opacity="0.54" stroke="{INK}" stroke-width="1.5"/>
      <path d="M196,246 C158,286 138,376 126,524 L334,524 C324,382 308,292 276,246 Z" fill="url(#hatchVert)" opacity="0.35"/>
      <!-- Wide Ming sleeves -->
      <path d="M196,256 C152,276 124,334 128,392 C154,398 184,384 202,356" fill="{VERMILION}" fill-opacity="0.42" stroke="{INK}" stroke-width="1.35"/>
      <path d="M276,256 C318,280 340,334 332,388 C306,396 280,382 264,354" fill="{VERMILION}" fill-opacity="0.42" stroke="{INK}" stroke-width="1.35"/>
      <!-- Inner Prussian-blue silk under-robe & embroidered rank badge (buzi) -->
      <path d="M206,248 L236,312 L266,248" fill="{LAPIS}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.2"/>
      <rect x="208" y="328" width="56" height="52" rx="2" fill="{OCHRE}" fill-opacity="0.62" stroke="{INK}" stroke-width="1.1"/>
      <rect x="213" y="333" width="46" height="42" fill="url(#crosshatch)" opacity="0.35" stroke="{INK}" stroke-width="0.65"/>
      <!-- Jade court belt (yudai) -->
      <path d="M174,392 Q236,410 298,392 L296,408 Q236,426 176,408 Z" fill="{OCHRE_LIGHT}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.2"/>
      <!-- Flowing ink drapery folds -->
      <g fill="none" stroke="{INK}" stroke-width="0.95" opacity="0.75">
        <path d="M188,412 Q178,468 164,524"/>
        <path d="M222,418 Q218,472 214,524"/>
        <path d="M254,418 Q260,472 268,524"/>
        <path d="M286,412 Q298,468 310,524"/>
      </g>
      <!-- Boots peeking beneath hem -->
      <ellipse cx="198" cy="528" rx="18" ry="8" fill="{INK}" fill-opacity="0.82"/>
      <ellipse cx="268" cy="528" rx="18" ry="8" fill="{INK}" fill-opacity="0.82"/>

      <!-- Head, serene bearded face & Winged Official Gauze Cap (Futou / Wushamao) -->
      <ellipse cx="236" cy="212" rx="24" ry="29" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.35"/>
      <!-- Calm Ming facial features -->
      <path d="M222,206 Q227,203 232,206 M240,206 Q245,203 250,206" fill="none" stroke="{INK}" stroke-width="1.0"/>
      <path d="M236,208 L235,218 L239,220" fill="none" stroke="{INK}" stroke-width="0.85"/>
      <path d="M229,226 Q236,230 243,226" fill="none" stroke="{INK}" stroke-width="0.9"/>
      <!-- Long flowing Confucian beard -->
      <path d="M218,224 C216,252 224,274 236,282 C248,274 256,252 254,224" fill="{INK_SOFT}" fill-opacity="0.26" stroke="{INK}" stroke-width="1.0"/>
      <g stroke="{INK}" stroke-width="0.65" opacity="0.75">
        <path d="M226,230 L224,268 M232,232 L232,276 M238,232 L238,278 M244,232 L246,270"/>
      </g>
      <!-- Black gauze official cap with twin horizontal wings -->
      <path d="M210,196 C210,168 220,156 236,156 C252,156 262,168 262,196 Z" fill="{INK}" fill-opacity="0.88" stroke="{INK}" stroke-width="1.2"/>
      <path d="M212,184 L152,180 C146,184 148,194 156,194 L212,192 Z" fill="{INK}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.1"/>
      <path d="M260,184 L320,180 C326,184 324,194 316,194 L260,192 Z" fill="{INK}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.1"/>
      <ellipse cx="236" cy="176" rx="10" ry="6" fill="{OCHRE}" fill-opacity="0.72" stroke="{INK}" stroke-width="0.7"/>

      <!-- Raised hands holding the Iconic Jade Castanets (Yuban 玉板) -->
      <g transform="translate(278,312) rotate(-18)">
        <rect x="-10" y="-44" width="14" height="72" rx="3" fill="{MALACHITE_SOFT}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.25"/>
        <rect x="4" y="-38" width="14" height="72" rx="3" fill="{MALACHITE}" fill-opacity="0.58" stroke="{INK}" stroke-width="1.25"/>
        <line x1="-3" y1="-34" x2="-3" y2="20" stroke="{PAPER_LIGHT}" stroke-width="0.7" opacity="0.65"/>
        <line x1="11" y1="-28" x2="11" y2="26" stroke="{PAPER_LIGHT}" stroke-width="0.7" opacity="0.65"/>
        <!-- Silk tassel -->
        <path d="M2,32 Q6,52 14,68" fill="none" stroke="{VERMILION}" stroke-width="1.6"/>
      </g>
      <circle cx="272" cy="326" r="10" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.1"/>
      <circle cx="192" cy="340" r="10" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.1"/>
    </g>

    <!-- Classical vertical inscription & red artist chop -->
    <text x="82" y="226" font-family="Noto Serif CJK SC, serif" font-size="22" fill="{INK}" writing-mode="tb" glyph-orientation-vertical="0">曹國舅玉板圖</text>
    <rect x="70" y="388" width="24" height="24" rx="2" fill="{VERMILION}" fill-opacity="0.84" stroke="{INK}" stroke-width="0.8"/>
    <text x="82" y="405" text-anchor="middle" font-family="Noto Serif CJK SC, serif" font-size="13" fill="{PAPER_LIGHT}">仙</text>
  </g>
  {plate_border("edo", "CAO GUOJIU · 曹國舅", "PLATE IV")}
"""
    return wrap_svg(body, seed=104)


def gen_slav_firebird() -> str:
    """5. slav-firebird — Bilibin-inspired Russian woodblock/illuminated plate of the Firebird (Zhar-ptitsa) on a golden apple bough."""
    # Radiant tail feathers fanning down-left
    feathers = []
    tail_angles = [
        (246, 260, 112, 468, 178, 392),
        (252, 266, 152, 512, 206, 412),
        (260, 272, 208, 534, 240, 424),
        (268, 276, 274, 528, 274, 422),
        (274, 272, 336, 496, 308, 404),
        (278, 264, 378, 448, 336, 376),
    ]
    for x0, y0, x2, y2, cx1, cy1 in tail_angles:
        feathers.append(
            f'<path d="M{x0},{y0} Q{cx1},{cy1} {x2},{y2}" fill="none" stroke="{OCHRE}" stroke-width="4.2" stroke-opacity="0.72" stroke-linecap="round"/>'
            f'<path d="M{x0},{y0} Q{cx1},{cy1} {x2},{y2}" fill="none" stroke="{INK}" stroke-width="1.15"/>'
            f'<ellipse cx="{x2}" cy="{y2}" rx="12" ry="16" transform="rotate({(x2-240)*0.18:.1f},{x2},{y2})" fill="{VERMILION}" fill-opacity="0.78" stroke="{INK}" stroke-width="1.1"/>'
            f'<ellipse cx="{x2}" cy="{y2}" rx="6.5" ry="9" transform="rotate({(x2-240)*0.18:.1f},{x2},{y2})" fill="{OCHRE_LIGHT}" stroke="{INK}" stroke-width="0.75"/>'
            f'<circle cx="{x2}" cy="{y2}" r="2.8" fill="{LAPIS}"/>'
        )
    # Stars in midnight Prussian sky
    stars = []
    rng = random.Random(505)
    for _ in range(28):
        sx = rng.randint(52, 428)
        sy = rng.randint(52, 300)
        sr = rng.uniform(1.1, 2.4)
        stars.append(f'<circle cx="{sx}" cy="{sy}" r="{sr:.1f}" fill="{PAPER_LIGHT}" fill-opacity="0.78"/>')

    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Deep Bilibin Prussian-indigo nocturnal fairy-tale sky -->
    <rect x="34" y="34" width="412" height="572" fill="{LAPIS}" fill-opacity="0.78"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#hatchHoriz)" opacity="0.35"/>
    {"".join(stars)}
    <!-- Golden glowing aura behind the Firebird -->
    <circle cx="242" cy="242" r="142" fill="{OCHRE_LIGHT}" fill-opacity="0.28"/>
    <circle cx="242" cy="242" r="98" fill="{PAPER_LIGHT}" fill-opacity="0.22"/>
    {hatch_rays(242, 242, 48, 154, 42, OCHRE_LIGHT, 0.75, 0.45)}

    <!-- Ornamental crescent moon top-left -->
    <path d="M104,88 A26,26 0 1,0 104,138 A19,19 0 1,1 104,88 Z" fill="{OCHRE_LIGHT}" stroke="{INK}" stroke-width="1.1"/>

    <!-- Gnarled Golden Apple Tree Bough & Leaves -->
    <g filter="url(#woodcut)">
      <path d="M34,344 C112,318 192,312 274,324 C340,334 396,316 446,294 L446,314 C394,336 336,352 270,342 C188,330 112,336 34,364 Z"
            fill="{UMBER}" fill-opacity="0.86" stroke="{INK}" stroke-width="1.4"/>
      <!-- Bilibin stylized foliate leaves -->
      <g fill="{MALACHITE}" fill-opacity="0.78" stroke="{INK}" stroke-width="1.05">
        <path d="M84,332 Q74,296 104,284 Q118,314 84,332 Z"/>
        <path d="M132,324 Q124,292 152,286 Q162,314 132,324 Z"/>
        <path d="M368,322 Q378,284 410,282 Q408,314 368,322 Z"/>
        <path d="M326,336 Q348,358 378,344 Q362,322 326,336 Z"/>
      </g>
      <!-- Three Golden Apples -->
      <g stroke="{INK}" stroke-width="1.15">
        <circle cx="96" cy="358" r="15" fill="url(#ochreGold)"/>
        <circle cx="152" cy="350" r="14" fill="url(#ochreGold)"/>
        <circle cx="388" cy="336" r="15" fill="url(#ochreGold)"/>
      </g>
    </g>

    <!-- THE FIREBIRD (Zhar-Ptitsa) -->
    <g filter="url(#burin)">
      <!-- Sweeping luminous tail plumes -->
      {"".join(feathers)}
      <!-- Raised Left & Right Ornamental Wings -->
      <path d="M226,232 C164,196 112,138 96,174 C118,196 128,224 156,238 C178,248 202,248 222,244 Z"
            fill="{VERMILION}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.4"/>
      <path d="M226,232 C164,196 112,138 96,174 C118,196 128,224 156,238 C178,248 202,248 222,244 Z"
            fill="url(#hatch45)" opacity="0.4"/>
      <path d="M262,226 C318,180 374,126 392,162 C368,188 358,218 330,234 C308,246 286,248 266,244 Z"
            fill="{OCHRE}" fill-opacity="0.88" stroke="{INK}" stroke-width="1.4"/>
      <path d="M262,226 C318,180 374,126 392,162 C368,188 358,218 330,234 C308,246 286,248 266,244 Z"
            fill="url(#hatch135)" opacity="0.38"/>
      <!-- Wing feather scallops -->
      <g fill="none" stroke="{PAPER_LIGHT}" stroke-width="0.9" opacity="0.72">
        <path d="M126,182 Q154,202 194,218"/>
        <path d="M142,208 Q168,222 204,230"/>
        <path d="M362,172 Q334,196 292,216"/>
        <path d="M344,200 Q316,218 282,228"/>
      </g>
      <!-- Firebird breast, arched neck & crowned head -->
      <path d="M214,256 C214,224 234,206 254,212 C276,218 286,248 274,276 C262,300 226,302 214,256 Z"
            fill="url(#ochreGold)" stroke="{INK}" stroke-width="1.45"/>
      <path d="M242,214 C236,188 238,164 252,154 C264,146 276,154 274,168 C272,182 260,196 258,216 Z"
            fill="{VERMILION}" fill-opacity="0.86" stroke="{INK}" stroke-width="1.35"/>
      <!-- Beak & eye -->
      <path d="M273,160 L294,164 L272,170 Z" fill="{OCHRE_LIGHT}" stroke="{INK}" stroke-width="1.05"/>
      <circle cx="262" cy="161" r="2.6" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="0.8"/>
      <circle cx="262.5" cy="161" r="1.2" fill="{INK}"/>
      <!-- Iconic 3-plume glowing royal crest -->
      <g stroke="{INK}" stroke-width="1.0">
        <path d="M254,152 Q242,126 226,120" fill="none" stroke="{OCHRE_LIGHT}" stroke-width="1.8"/>
        <path d="M260,150 Q258,120 250,108" fill="none" stroke="{OCHRE_LIGHT}" stroke-width="1.8"/>
        <path d="M266,152 Q276,126 286,118" fill="none" stroke="{OCHRE_LIGHT}" stroke-width="1.8"/>
        <circle cx="226" cy="120" r="4" fill="{VERMILION}"/>
        <circle cx="250" cy="108" r="4.5" fill="{OCHRE_LIGHT}"/>
        <circle cx="286" cy="118" r="4" fill="{VERMILION}"/>
      </g>
      <!-- Talons gripping the bough -->
      <path d="M236,294 L232,324 M254,294 L258,324" stroke="{OCHRE_LIGHT}" stroke-width="2.2"/>
      <path d="M224,324 L240,324 M250,324 L266,324" stroke="{INK}" stroke-width="1.5"/>
    </g>
  </g>
  {plate_border("slavic", "ZHAR-PTITSA · FIREBIRD", "FOLIO V")}
"""
    return wrap_svg(body, seed=105)


def gen_folk_pentagram() -> str:
    """6. folk-pentagram — Finely engraved Renaissance grimoire copperplate pentacle with interlaced strapwork, celestial corners & micro-hatching."""
    cx, cy = 240, 312
    r_outer = 148
    pts = []
    for i in range(5):
        ang = math.radians(-90 + i * 72)
        pts.append((cx + r_outer * math.cos(ang), cy + r_outer * math.sin(ang)))
    # Order of star chords: 0->2->4->1->3->0
    order = [0, 2, 4, 1, 3]
    chords = []
    for idx in range(5):
        a = pts[order[idx]]
        b = pts[order[(idx + 1) % 5]]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy)
        nx, ny = -dy / L * 7.5, dx / L * 7.5
        poly = (
            f"{a[0]+nx:.1f},{a[1]+ny:.1f} {b[0]+nx:.1f},{b[1]+ny:.1f} "
            f"{b[0]-nx:.1f},{b[1]-ny:.1f} {a[0]-nx:.1f},{a[1]-ny:.1f}"
        )
        # Double-fillet engraved strapwork band
        chords.append(
            f'<polygon points="{poly}" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.35"/>'
            f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}" stroke="{OCHRE}" stroke-width="1.0" stroke-opacity="0.75"/>'
        )
    # 5 planetary glyphs around the ring
    glyphs = ["☉", "☽", "☿", "♀", "♂"]
    glyph_svg = []
    for i, g in enumerate(glyphs):
        ang = math.radians(-90 + i * 72 + 36)
        gx = cx + 165 * math.cos(ang)
        gy = cy + 165 * math.sin(ang) + 5
        glyph_svg.append(
            f'<circle cx="{gx:.1f}" cy="{gy-5:.1f}" r="12" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="0.9"/>'
            f'<text x="{gx:.1f}" y="{gy:.1f}" text-anchor="middle" font-family="FreeSerif, serif" font-size="14" fill="{INK}">{g}</text>'
        )

    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Aged grimoire copperplate hatched background field -->
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.45"/>
    <rect x="48" y="48" width="384" height="526" fill="none" stroke="{INK}" stroke-width="0.7" stroke-dasharray="3,3"/>

    <!-- Celestial Four Corners (Sun, Crescent, Star, Astrolabe) -->
    <g filter="url(#burin)" stroke="{INK}" fill="none">
      <!-- Top-left Sol -->
      <circle cx="88" cy="96" r="16" fill="{OCHRE}" fill-opacity="0.52" stroke-width="1.1"/>
      {hatch_rays(88, 96, 18, 28, 12, INK, 0.75, 0.7)}
      <!-- Top-right Luna -->
      <path d="M398,80 A16,16 0 1,0 398,112 A11,11 0 1,1 398,80 Z" fill="{LAPIS}" fill-opacity="0.45" stroke-width="1.1"/>
      <!-- Bottom-left Octagram -->
      <polygon points="88,512 94,526 108,532 94,538 88,552 82,538 68,532 82,526" fill="{VERMILION}" fill-opacity="0.45" stroke-width="0.95"/>
      <!-- Bottom-right Octagram -->
      <polygon points="392,512 398,526 412,532 398,538 392,552 386,538 372,532 386,526" fill="{MALACHITE}" fill-opacity="0.45" stroke-width="0.95"/>
    </g>

    <!-- Main Engraved Grimoire Pentacle Disc -->
    <g filter="url(#burin)">
      <circle cx="{cx}" cy="{cy}" r="184" fill="{PAPER_WARM}" fill-opacity="0.55" stroke="{INK}" stroke-width="1.75"/>
      <circle cx="{cx}" cy="{cy}" r="179" fill="none" stroke="{INK}" stroke-width="0.7"/>
      <circle cx="{cx}" cy="{cy}" r="150" fill="{PAPER_LIGHT}" fill-opacity="0.62" stroke="{INK}" stroke-width="1.4"/>
      <circle cx="{cx}" cy="{cy}" r="144" fill="url(#crosshatch)" opacity="0.28" stroke="{INK}" stroke-width="0.65"/>
      <!-- Subtle radiating engraved lines inside circle -->
      {hatch_rays(cx, cy, 42, 144, 60, INK_SOFT, 0.45, 0.35)}
      <!-- Interlaced geometric strapwork pentagram -->
      {"".join(chords)}
      <!-- Central pentagon rose & all-seeing geometric rosette -->
      <circle cx="{cx}" cy="{cy}" r="34" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.25"/>
      <circle cx="{cx}" cy="{cy}" r="28" fill="{VERMILION}" fill-opacity="0.24" stroke="{INK}" stroke-width="0.75"/>
      <circle cx="{cx}" cy="{cy}" r="10" fill="{OCHRE}" fill-opacity="0.72" stroke="{INK}" stroke-width="0.9"/>
      <circle cx="{cx}" cy="{cy}" r="3" fill="{INK}"/>
      {"".join(glyph_svg)}
    </g>

    <!-- Grimoire Latin motto arc -->
    <text x="240" y="96" text-anchor="middle" font-family="FreeSerif, serif" font-size="11.5" letter-spacing="3" fill="{INK_SOFT}">TETRAGRAMMATON</text>
    <text x="240" y="544" text-anchor="middle" font-family="FreeSerif, serif" font-size="10.5" font-style="italic" letter-spacing="1.6" fill="{INK_SOFT}">Sigillum Pentaculi · Clavis Salomonis</text>
  </g>
  {plate_border("classical", "PENTACULUM · SIGILLUM", "TAB. VI")}
"""
    return wrap_svg(body, seed=106)


def gen_india_om() -> str:
    """7. india-om — Ornate palm-leaf / stone-carved archival plate of Pranava Om framed by carved temple lotus arches."""
    # Lotus petals along arch
    arch_petals = []
    for i in range(13):
        ang = math.radians(180 + i * 15)
        px = 240 + 136 * math.cos(ang)
        py = 258 + 136 * math.sin(ang)
        deg = 180 + i * 15 + 90
        arch_petals.append(
            f'<ellipse cx="{px:.1f}" cy="{py:.1f}" rx="8" ry="18" transform="rotate({deg:.1f},{px:.1f},{py:.1f})" '
            f'fill="{OCHRE}" fill-opacity="0.52" stroke="{INK}" stroke-width="0.95"/>'
        )
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Carved sandstone relief background -->
    <rect x="34" y="34" width="412" height="572" fill="url(#stoneGrad)" fill-opacity="0.45"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.65"/>

    <!-- Temple Torana Pillars (left & right) -->
    <g filter="url(#burin)">
      <rect x="64" y="252" width="38" height="278" fill="{CLAY}" fill-opacity="0.48" stroke="{INK}" stroke-width="1.35"/>
      <rect x="64" y="252" width="38" height="278" fill="url(#hatchVert)" opacity="0.4"/>
      <rect x="378" y="252" width="38" height="278" fill="{CLAY}" fill-opacity="0.48" stroke="{INK}" stroke-width="1.35"/>
      <rect x="378" y="252" width="38" height="278" fill="url(#hatchVert)" opacity="0.4"/>
      <!-- Pillar capitals & bases -->
      <rect x="56" y="236" width="54" height="18" fill="{OCHRE}" fill-opacity="0.55" stroke="{INK}" stroke-width="1.2"/>
      <rect x="370" y="236" width="54" height="18" fill="{OCHRE}" fill-opacity="0.55" stroke="{INK}" stroke-width="1.2"/>
      <rect x="54" y="528" width="58" height="22" fill="{UMBER}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.2"/>
      <rect x="368" y="528" width="58" height="22" fill="{UMBER}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.2"/>

      <!-- Carved Lotus Arch (Torana) -->
      {"".join(arch_petals)}
      <path d="M84,258 A156,156 0 0,1 396,258 L374,258 A134,134 0 0,0 106,258 Z"
            fill="{VERMILION}" fill-opacity="0.34" stroke="{INK}" stroke-width="1.4"/>
      <!-- Temple Kalasha finial crown at apex -->
      <path d="M226,102 Q240,68 254,102 Z" fill="{OCHRE}" fill-opacity="0.78" stroke="{INK}" stroke-width="1.2"/>
      <circle cx="240" cy="76" r="6" fill="{OCHRE_LIGHT}" stroke="{INK}" stroke-width="1.0"/>

      <!-- Sanctum recessed niche with stippled relief halo -->
      <path d="M114,528 L114,262 A126,126 0 0,1 366,262 L366,528 Z"
            fill="{PAPER_LIGHT}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.4"/>
      <circle cx="240" cy="316" r="102" fill="{OCHRE_LIGHT}" fill-opacity="0.22" stroke="{INK}" stroke-width="0.9" stroke-dasharray="3,3"/>
      {hatch_rays(240, 316, 62, 100, 32, VERMILION, 0.7, 0.35)}

      <!-- Sacred Carved Pranava OM (ॐ) with antique vermilion wash & stone relief shadow -->
      <text x="243" y="366" text-anchor="middle" font-family="FreeSerif, DejaVu Serif, serif" font-size="146" fill="{INK}" fill-opacity="0.26">ॐ</text>
      <text x="240" y="363" text-anchor="middle" font-family="FreeSerif, DejaVu Serif, serif" font-size="146" fill="{VERMILION}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.5">ॐ</text>

      <!-- Carved Lotus Pedestal beneath Om -->
      <path d="M138,494 Q166,462 194,494 Q218,458 240,494 Q262,458 286,494 Q314,462 342,494 L334,528 L146,528 Z"
            fill="{VERMILION}" fill-opacity="0.38" stroke="{INK}" stroke-width="1.25"/>
      <path d="M146,528 L334,528 L352,550 L128,550 Z" fill="{UMBER}" fill-opacity="0.38" stroke="{INK}" stroke-width="1.2"/>
      <path d="M146,528 L334,528 L352,550 L128,550 Z" fill="url(#crosshatch)" opacity="0.4"/>
    </g>
  </g>
  {plate_border("india", "PRANAVA · OM", "PLATE VII")}
"""
    return wrap_svg(body, seed=107)


def gen_ea_kagura() -> str:
    """8. ea-kagura — Archival Edo woodblock plate of Kagura sacred bell-tree (suzu) and ritual fan before a shrine curtain (maku)."""
    # Tiered brass bells (3 + 5 + 7 = 15 bells)
    bells = []
    tiers = [(192, 206, 3, 24), (192, 244, 5, 22), (192, 282, 5, 26)]
    for cx, cy, n, sp in tiers:
        for i in range(n):
            bx = cx + (i - (n - 1) / 2) * sp
            by = cy + abs(i - (n - 1) / 2) * 3
            bells.append(
                f'<circle cx="{bx:.1f}" cy="{by:.1f}" r="11.5" fill="url(#ochreGold)" stroke="{INK}" stroke-width="1.2"/>'
                f'<path d="M{bx-7:.1f},{by+3:.1f} Q{bx:.1f},{by+8:.1f} {bx+7:.1f},{by+3:.1f}" fill="none" stroke="{INK}" stroke-width="1.1"/>'
                f'<circle cx="{bx-3:.1f}" cy="{by-3:.1f}" r="2.2" fill="{PAPER_LIGHT}" fill-opacity="0.65"/>'
            )
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Pleated Shrine Curtain (Maku) in upper background -->
    <rect x="34" y="34" width="412" height="572" fill="url(#skyWash)"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#woodgrain)" opacity="0.6"/>
    <g filter="url(#woodcut)">
      <path d="M34,34 L446,34 L446,162 Q394,186 342,162 Q290,186 240,162 Q190,186 138,162 Q86,186 34,162 Z"
            fill="{LAPIS}" fill-opacity="0.46" stroke="{INK}" stroke-width="1.35"/>
      <path d="M34,34 L446,34 L446,162 Q394,186 342,162 Q290,186 240,162 Q190,186 138,162 Q86,186 34,162 Z"
            fill="url(#hatchVert)" opacity="0.35"/>
      <!-- Curtain cord & tassels -->
      <path d="M34,76 L446,76" stroke="{VERMILION}" stroke-width="3.2" stroke-opacity="0.75"/>
      <path d="M34,76 L446,76" stroke="{INK}" stroke-width="0.9"/>
      <!-- Sacred Mitsudomoe shrine crests on curtain -->
      <g stroke="{INK}" stroke-width="0.9">
        <circle cx="138" cy="122" r="20" fill="{PAPER_LIGHT}" fill-opacity="0.86"/>
        <circle cx="240" cy="122" r="20" fill="{PAPER_LIGHT}" fill-opacity="0.86"/>
        <circle cx="342" cy="122" r="20" fill="{PAPER_LIGHT}" fill-opacity="0.86"/>
        <circle cx="138" cy="122" r="6" fill="{VERMILION}" fill-opacity="0.7"/>
        <circle cx="240" cy="122" r="6" fill="{VERMILION}" fill-opacity="0.7"/>
        <circle cx="342" cy="122" r="6" fill="{VERMILION}" fill-opacity="0.7"/>
      </g>
    </g>

    <!-- Wooden Kagura Stage Floor -->
    <rect x="34" y="486" width="412" height="120" fill="{UMBER}" fill-opacity="0.22"/>
    <rect x="34" y="486" width="412" height="120" fill="url(#hatchHoriz)" opacity="0.5"/>
    <line x1="34" y1="486" x2="446" y2="486" stroke="{INK}" stroke-width="1.3"/>

    <!-- Ritual Folding Fan (Hiogi) on right -->
    <g transform="translate(292,390) rotate(14)" filter="url(#burin)">
      <path d="M0,48 L-88,-96 A148,148 0 0,1 88,-96 Z" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.45"/>
      <!-- Fan ribs -->
      <g stroke="{INK_SOFT}" stroke-width="0.7" opacity="0.7">
        <line x1="0" y1="48" x2="-66" y2="-104"/>
        <line x1="0" y1="48" x2="-40" y2="-112"/>
        <line x1="0" y1="48" x2="-14" y2="-116"/>
        <line x1="0" y1="48" x2="14" y2="-116"/>
        <line x1="0" y1="48" x2="40" y2="-112"/>
        <line x1="0" y1="48" x2="66" y2="-104"/>
      </g>
      <!-- Rising sun & pine motif painted on fan -->
      <circle cx="0" cy="-64" r="22" fill="{VERMILION}" fill-opacity="0.68" stroke="{INK}" stroke-width="0.9"/>
      <path d="M-54,-36 Q-22,-54 0,-36 Q24,-54 54,-36" fill="none" stroke="{OCHRE}" stroke-width="2.2"/>
      <!-- Wooden pivot -->
      <circle cx="0" cy="48" r="5" fill="{OCHRE}" stroke="{INK}" stroke-width="1.0"/>
    </g>

    <!-- Kagura-suzu Sacred Bell Tree on left -->
    <g filter="url(#burin)">
      <!-- Five-colored silk streamers (goshiki-no-nuno) flowing downward cleanly above cartouche -->
      <path d="M182,420 C158,462 138,502 122,544" fill="none" stroke="{MALACHITE}" stroke-width="6.5" stroke-opacity="0.72"/>
      <path d="M188,422 C172,466 156,508 148,548" fill="none" stroke="{VERMILION}" stroke-width="6.5" stroke-opacity="0.72"/>
      <path d="M194,422 C188,468 182,510 178,550" fill="none" stroke="{OCHRE}" stroke-width="6.5" stroke-opacity="0.75"/>
      <path d="M200,422 C206,466 212,506 216,546" fill="none" stroke="{PAPER_LIGHT}" stroke-width="6.0" stroke-opacity="0.88"/>
      <path d="M206,420 C222,462 240,502 252,542" fill="none" stroke="{LAPIS}" stroke-width="6.5" stroke-opacity="0.72"/>
      <!-- Ink outlines on streamers -->
      <g fill="none" stroke="{INK}" stroke-width="0.75" opacity="0.7">
        <path d="M182,420 C158,462 138,502 122,544"/>
        <path d="M188,422 C172,466 156,508 148,548"/>
        <path d="M194,422 C188,468 182,510 178,550"/>
        <path d="M206,420 C222,462 240,502 252,542"/>
      </g>
      <!-- Handle & tiered brass frame -->
      <rect x="184" y="302" width="16" height="126" rx="3" fill="{VERMILION_DARK}" fill-opacity="0.84" stroke="{INK}" stroke-width="1.35"/>
      <rect x="180" y="302" width="24" height="10" fill="{OCHRE}" stroke="{INK}" stroke-width="1.1"/>
      <rect x="180" y="418" width="24" height="10" fill="{OCHRE}" stroke="{INK}" stroke-width="1.1"/>
      <!-- Central stem & horizontal rings -->
      <line x1="192" y1="184" x2="192" y2="304" stroke="{INK}" stroke-width="2.0"/>
      <line x1="158" y1="208" x2="226" y2="208" stroke="{INK}" stroke-width="1.4"/>
      <line x1="142" y1="246" x2="242" y2="246" stroke="{INK}" stroke-width="1.4"/>
      <line x1="136" y1="284" x2="248" y2="284" stroke="{INK}" stroke-width="1.4"/>
      {"".join(bells)}
    </g>
  </g>
  {plate_border("edo", "KAGURA SUZU · 神楽鈴", "FIG. VIII")}
"""
    return wrap_svg(body, seed=108)


# ---------------------------------------------------------------------------
# GROUP B: Goetia Set Consistency (3 crisp 450x450 archival circular seals)
# Matches aim.webp / amdusias.webp proportions, cream #f4ead2, NO dark vignette
# ---------------------------------------------------------------------------

def goetia_shell(name: str, sigil_svg: str, seed: int, start_deg: float = -90.0) -> str:
    """Renders a 450x450 Goetic circular seal matching the 69 archival set-goetia seals."""
    cx, cy = 225, 225
    letters = list(name.upper())
    n = len(letters)
    letter_nodes = []
    # Arrange letters clockwise starting from start_deg, radially oriented like aim/amdusias
    r_text = 183
    for i, ch in enumerate(letters):
        ang_deg = start_deg + (360.0 * i / n)
        rad = math.radians(ang_deg)
        lx = cx + r_text * math.cos(rad)
        ly = cy + r_text * math.sin(rad)
        rot = ang_deg + 90
        letter_nodes.append(
            f'<text x="{lx:.1f}" y="{ly:.1f}" text-anchor="middle" dominant-baseline="central" '
            f'transform="rotate({rot:.1f},{lx:.1f},{ly:.1f})" '
            f'font-family="FreeSerif, Liberation Serif, DejaVu Serif, serif" font-weight="bold" '
            f'font-size="40" fill="#0b0907">{ch}</text>'
        )

    return f"""<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 450 450" width="900" height="900">
  <defs>
    <filter id="sealInk" x="-4%" y="-4%" width="108%" height="108%">
      <feTurbulence type="fractalNoise" baseFrequency="0.055" numOctaves="2" seed="{seed}" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="0.95" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
  </defs>
  <!-- Uniform warm cream archival ground matching aim/amdusias (NO dark corner vignette) -->
  <rect width="450" height="450" fill="{GOETIA_BG}"/>
  <g filter="url(#sealInk)">
    <!-- Outer thick ring & thin companion ring (matches aim/amdusias margin ~6px) -->
    <circle cx="{cx}" cy="{cy}" r="216" fill="none" stroke="#0b0907" stroke-width="7.2"/>
    <circle cx="{cx}" cy="{cy}" r="205" fill="none" stroke="#0b0907" stroke-width="2.4"/>
    <!-- Inner sigil boundary ring -->
    <circle cx="{cx}" cy="{cy}" r="161" fill="none" stroke="#0b0907" stroke-width="3.6"/>
    <!-- Serif spirit name around ring -->
    {"".join(letter_nodes)}
    <!-- Authentic Goetic Sigil -->
    <g stroke="#0b0907" stroke-linecap="square" stroke-linejoin="miter" fill="none">
      {sigil_svg}
    </g>
  </g>
</svg>
"""


def gen_decarabia() -> str:
    """9. decarabia — 450x450 Goetic circular seal of Decarabia (69th Spirit, Lemegeton)."""
    sigil = f"""
      <!-- Bold Lemegeton #69 pentacular star-staff structure -->
      <line x1="225" y1="98" x2="225" y2="342" stroke-width="9.5"/>
      <path d="M225,104 L126,282 L332,168 L118,168 L324,282 Z" stroke-width="8.5" fill="none"/>
      <line x1="98" y1="225" x2="352" y2="225" stroke-width="8.8"/>
      <!-- Bold serifed horizontal terminals -->
      <polygon points="94,202 106,202 102,248 94,248" fill="#0b0907" stroke="none"/>
      <polygon points="344,202 356,202 356,248 348,248" fill="#0b0907" stroke="none"/>
      <!-- Asymmetric planetary crescent & lower cross-bar characteristic of #69 -->
      <path d="M192,138 Q225,164 258,138" stroke-width="7.5"/>
      <line x1="180" y1="306" x2="270" y2="306" stroke-width="8.0"/>
      <line x1="180" y1="292" x2="180" y2="320" stroke-width="6.5"/>
      <line x1="270" y1="292" x2="270" y2="320" stroke-width="6.5"/>
      <!-- Bold terminal rings -->
      <circle cx="225" cy="88" r="14" fill="{GOETIA_BG}" stroke-width="7.2"/>
      <circle cx="225" cy="354" r="14" fill="{GOETIA_BG}" stroke-width="7.2"/>
      <circle cx="116" cy="168" r="13" fill="{GOETIA_BG}" stroke-width="6.8"/>
      <circle cx="334" cy="168" r="13" fill="{GOETIA_BG}" stroke-width="6.8"/>
      <circle cx="126" cy="284" r="13" fill="{GOETIA_BG}" stroke-width="6.8"/>
      <circle cx="324" cy="284" r="13" fill="{GOETIA_BG}" stroke-width="6.8"/>
      <circle cx="225" cy="225" r="20" fill="{GOETIA_BG}" stroke-width="7.5"/>
      <circle cx="225" cy="225" r="7" fill="#0b0907" stroke="none"/>
    """
    return goetia_shell("DECARABIA", sigil, seed=209)


def gen_alloces() -> str:
    """10. alloces — 450x450 Goetic circular seal of Alloces (52nd Spirit, Lemegeton)."""
    sigil = f"""
      <!-- Bold rectangular architectural frame with 4 corner rings -->
      <rect x="122" y="128" width="206" height="184" stroke-width="9.5" fill="none"/>
      <circle cx="122" cy="128" r="16" fill="{GOETIA_BG}" stroke-width="7.5"/>
      <circle cx="328" cy="128" r="16" fill="{GOETIA_BG}" stroke-width="7.5"/>
      <circle cx="122" cy="312" r="16" fill="{GOETIA_BG}" stroke-width="7.5"/>
      <circle cx="328" cy="312" r="16" fill="{GOETIA_BG}" stroke-width="7.5"/>
      <!-- Bold side protruding crosses with flared woodcut serifs -->
      <line x1="84" y1="224" x2="162" y2="224" stroke-width="9.0"/>
      <polygon points="78,198 94,204 94,244 78,250" fill="#0b0907" stroke="none"/>
      <line x1="288" y1="224" x2="366" y2="224" stroke-width="9.0"/>
      <polygon points="372,198 356,204 356,244 372,250" fill="#0b0907" stroke="none"/>
      <!-- Upper central I-bar & flanking hanging crosses -->
      <line x1="225" y1="92" x2="225" y2="164" stroke-width="9.5"/>
      <line x1="194" y1="92" x2="256" y2="92" stroke-width="9.0"/>
      <line x1="194" y1="164" x2="256" y2="164" stroke-width="9.0"/>
      <line x1="152" y1="128" x2="152" y2="192" stroke-width="7.2"/>
      <line x1="136" y1="170" x2="168" y2="170" stroke-width="7.2"/>
      <line x1="298" y1="128" x2="298" y2="192" stroke-width="7.2"/>
      <line x1="282" y1="170" x2="314" y2="170" stroke-width="7.2"/>
      <!-- Inner vertical pillars & lower arched figures -->
      <line x1="176" y1="128" x2="176" y2="252" stroke-width="8.5"/>
      <line x1="274" y1="128" x2="274" y2="252" stroke-width="8.5"/>
      <circle cx="176" cy="256" r="14" fill="{GOETIA_BG}" stroke-width="7.2"/>
      <circle cx="274" cy="256" r="14" fill="{GOETIA_BG}" stroke-width="7.2"/>
      <path d="M158,312 L158,282 A18,18 0 0,1 194,282 L194,312" stroke-width="8.2"/>
      <path d="M256,312 L256,282 A18,18 0 0,1 292,282 L292,312" stroke-width="8.2"/>
      <!-- Central lower cross & bottom terminal ring -->
      <line x1="225" y1="192" x2="225" y2="346" stroke-width="9.5"/>
      <line x1="198" y1="192" x2="252" y2="192" stroke-width="8.5"/>
      <line x1="188" y1="224" x2="262" y2="224" stroke-width="9.0"/>
      <circle cx="225" cy="356" r="15" fill="{GOETIA_BG}" stroke-width="7.5"/>
    """
    return goetia_shell("ALLOCES", sigil, seed=210, start_deg=-108.0)


def gen_marbas() -> str:
    """11. marbas — 450x450 Goetic circular seal of Marbas (5th Spirit, Lemegeton)."""
    sigil = f"""
      <!-- Bold central tripod structure with heavy Maltese cross-stars & horizontal base tie -->
      <line x1="225" y1="146" x2="225" y2="334" stroke-width="11.0"/>
      <line x1="225" y1="146" x2="124" y2="314" stroke-width="11.0"/>
      <line x1="225" y1="146" x2="326" y2="314" stroke-width="11.0"/>
      <!-- Upward angled branches with bold Maltese cross-stars -->
      <line x1="190" y1="210" x2="124" y2="156" stroke-width="9.5"/>
      <line x1="260" y1="210" x2="326" y2="156" stroke-width="9.5"/>
      <!-- Left Maltese star-cross (bold archival woodcut proportion) -->
      <g transform="translate(122,154)" fill="#0b0907" stroke="none">
        <polygon points="0,0 -22,-46 14,-34"/>
        <polygon points="0,0 24,-44 46,-14"/>
        <polygon points="0,0 -46,-12 -28,24"/>
        <polygon points="0,0 -14,44 24,28"/>
      </g>
      <!-- Right Maltese star-cross -->
      <g transform="translate(328,154)" fill="#0b0907" stroke="none">
        <polygon points="0,0 22,-46 -14,-34"/>
        <polygon points="0,0 -24,-44 -46,-14"/>
        <polygon points="0,0 46,-12 28,24"/>
        <polygon points="0,0 14,44 -24,28"/>
      </g>
      <!-- Four bold terminal rings -->
      <circle cx="225" cy="134" r="21" fill="{GOETIA_BG}" stroke-width="9.0"/>
      <circle cx="124" cy="322" r="21" fill="{GOETIA_BG}" stroke-width="9.0"/>
      <circle cx="225" cy="342" r="21" fill="{GOETIA_BG}" stroke-width="9.0"/>
      <circle cx="326" cy="322" r="21" fill="{GOETIA_BG}" stroke-width="9.0"/>
    """
    return goetia_shell("MARBAS", sigil, seed=211, start_deg=-72.0)


# ---------------------------------------------------------------------------
# GROUP C: Jarring Modern Photos & Neon Collage Rescue (13 plates, 480x640)
# ---------------------------------------------------------------------------

def gen_mes_shamash() -> str:
    """12. mes-shamash — Archival archaeological line-engraving of Shamash enthroned (Sippar Tablet relief)."""
    # Sun disc rays
    sun_rays = []
    for i in range(4):
        a = math.radians(i * 90)
        x2, y2 = 162 + 34 * math.cos(a), 278 + 34 * math.sin(a)
        sun_rays.append(f'<line x1="162" y1="278" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{INK}" stroke-width="2.0"/>')
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Archival buff archaeological plate ground -->
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.45"/>

    <!-- Upper relief register (Sippar Tablet composition) -->
    <g filter="url(#burin)">
      <rect x="52" y="58" width="376" height="332" fill="{CLAY}" fill-opacity="0.22" stroke="{INK}" stroke-width="1.4"/>
      <rect x="52" y="58" width="376" height="332" fill="url(#hatchHoriz)" opacity="0.28"/>

      <!-- Shrine Canopy (Ebabbar of Sippar) on right -->
      <path d="M236,368 L236,118 Q242,88 308,84 L412,84 L412,368" fill="none" stroke="{INK}" stroke-width="1.8"/>
      <path d="M244,368 L244,124 Q250,96 312,92 L404,92 L404,368" fill="{PAPER_LIGHT}" fill-opacity="0.42" stroke="{INK}" stroke-width="0.9"/>
      <!-- Palm-trunk column -->
      <rect x="234" y="128" width="12" height="240" fill="{OCHRE}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.15"/>

      <!-- Enthroned Shamash (horned tiara, tiered robe, holding Rod & Ring) -->
      <!-- Throne -->
      <rect x="314" y="274" width="76" height="86" fill="{UMBER}" fill-opacity="0.42" stroke="{INK}" stroke-width="1.35"/>
      <rect x="314" y="274" width="76" height="86" fill="url(#crosshatch)" opacity="0.48"/>
      <!-- Tiered flounced Babylonian robe -->
      <path d="M294,202 L364,202 L374,358 L286,358 Z" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.4"/>
      <g stroke="{INK}" stroke-width="0.75" opacity="0.7">
        <line x1="292" y1="232" x2="366" y2="232"/>
        <line x1="290" y1="262" x2="368" y2="262"/>
        <line x1="288" y1="292" x2="370" y2="292"/>
        <line x1="287" y1="322" x2="372" y2="322"/>
      </g>
      <!-- Head, squared Assyrian beard & multi-horned divine tiara -->
      <ellipse cx="328" cy="176" rx="16" ry="20" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.3"/>
      <path d="M312,182 L310,224 L334,224 L336,184" fill="{INK_SOFT}" fill-opacity="0.55" stroke="{INK}" stroke-width="1.1"/>
      <path d="M308,166 Q328,142 348,166 Z" fill="{OCHRE}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.25"/>
      <path d="M310,162 Q328,150 346,162" fill="none" stroke="{INK}" stroke-width="1.0"/>
      <!-- Extended arm holding the Rod and Ring of Justice -->
      <path d="M300,224 L254,224 L254,234 L300,234 Z" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
      <line x1="256" y1="196" x2="256" y2="254" stroke="{INK}" stroke-width="2.2"/>
      <circle cx="256" cy="214" r="14" fill="none" stroke="{OCHRE}" stroke-width="2.6"/>
      <circle cx="256" cy="214" r="14" fill="none" stroke="{INK}" stroke-width="1.0"/>

      <!-- Solar Disc Emblem of Shamash upon Altar Table (left) -->
      <rect x="122" y="318" width="80" height="48" fill="{CLAY}" fill-opacity="0.45" stroke="{INK}" stroke-width="1.25"/>
      <rect x="122" y="318" width="80" height="48" fill="url(#hatch45)" opacity="0.45"/>
      <circle cx="162" cy="278" r="38" fill="{OCHRE}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.45"/>
      <circle cx="162" cy="278" r="32" fill="none" stroke="{INK}" stroke-width="0.7"/>
      {"".join(sun_rays)}
      {hatch_rays(162, 278, 12, 32, 16, VERMILION, 0.85, 0.65)}
      <circle cx="162" cy="278" r="9" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.1"/>

      <!-- Celestial Triad (Sin crescent, Shamash star, Ishtar star) top-left -->
      <path d="M98,98 A12,12 0 1,0 98,122 A8,8 0 1,1 98,98 Z" fill="{OCHRE}" stroke="{INK}" stroke-width="0.9"/>
      <circle cx="142" cy="110" r="10" fill="{OCHRE}" fill-opacity="0.6" stroke="{INK}" stroke-width="0.9"/>
      <circle cx="184" cy="110" r="9" fill="{VERMILION}" fill-opacity="0.55" stroke="{INK}" stroke-width="0.9"/>

      <!-- Cosmic Waters (Apsu) undulating frieze beneath throne -->
      <rect x="52" y="366" width="376" height="24" fill="{LAPIS}" fill-opacity="0.28" stroke="{INK}" stroke-width="1.1"/>
      <path d="M54,378 Q72,368 90,378 T126,378 T162,378 T198,378 T234,378 T270,378 T306,378 T342,378 T378,378 T414,378" fill="none" stroke="{INK}" stroke-width="1.1"/>

      <!-- Lower Cuneiform Inscription Register -->
      <rect x="52" y="406" width="376" height="162" fill="{PAPER_WARM}" fill-opacity="0.5" stroke="{INK}" stroke-width="1.15"/>
      <line x1="240" y1="406" x2="240" y2="568" stroke="{INK}" stroke-width="0.9"/>
      {_cuneiform_lines(64, 424, 166, 7, seed=12)}
      {_cuneiform_lines(252, 424, 166, 7, seed=13)}
    </g>
  </g>
  {plate_border("mesopotamia", "SHAMASH · SIPPAR STELE", "PLATE XII")}
"""
    return wrap_svg(body, seed=112)


def _cuneiform_lines(x0: float, y0: float, width: float, rows: int, seed: int = 1, row_h: float = 20.0) -> str:
    """Generates authentic engraved cuneiform wedge strokes (horizontal, vertical, winkelhaken)."""
    rng = random.Random(seed)
    out = []
    for r in range(rows):
        y = y0 + r * row_h
        out.append(f'<line x1="{x0}" y1="{y+row_h*0.45:.1f}" x2="{x0+width}" y2="{y+row_h*0.45:.1f}" stroke="{INK_FAINT}" stroke-width="0.45" opacity="0.55"/>')
        x = x0 + 4
        while x < x0 + width - 16:
            kind = rng.choice(["h", "v", "w", "hv", "vv"])
            if kind == "h":
                out.append(f'<polygon points="{x:.1f},{y-3:.1f} {x+3.5:.1f},{y:.1f} {x:.1f},{y+3:.1f} {x+12:.1f},{y:.1f}" fill="{INK}" fill-opacity="0.82"/>')
                x += rng.uniform(13, 18)
            elif kind == "v":
                out.append(f'<polygon points="{x-2.5:.1f},{y-5:.1f} {x+2.5:.1f},{y-5:.1f} {x:.1f},{y+6:.1f}" fill="{INK}" fill-opacity="0.82"/>')
                x += rng.uniform(7, 11)
            elif kind == "w":
                out.append(f'<polygon points="{x:.1f},{y:.1f} {x+7:.1f},{y-4.5:.1f} {x+4.5:.1f},{y:.1f} {x+7:.1f},{y+4.5:.1f}" fill="{INK}" fill-opacity="0.85"/>')
                x += rng.uniform(10, 14)
            elif kind == "hv":
                out.append(f'<polygon points="{x:.1f},{y-2.5:.1f} {x+3:.1f},{y:.1f} {x:.1f},{y+2.5:.1f} {x+10:.1f},{y:.1f}" fill="{INK}" fill-opacity="0.8"/>')
                out.append(f'<polygon points="{x+8:.1f},{y-5:.1f} {x+12.5:.1f},{y-5:.1f} {x+10.2:.1f},{y+6:.1f}" fill="{INK}" fill-opacity="0.82"/>')
                x += rng.uniform(15, 20)
            else:
                out.append(f'<polygon points="{x-2:.1f},{y-5:.1f} {x+2:.1f},{y-5:.1f} {x:.1f},{y+5:.1f}" fill="{INK}" fill-opacity="0.82"/>')
                out.append(f'<polygon points="{x+3:.1f},{y-5:.1f} {x+7:.1f},{y-5:.1f} {x+5:.1f},{y+5:.1f}" fill="{INK}" fill-opacity="0.82"/>')
                x += rng.uniform(12, 16)
    return "\n".join(out)


def gen_mes_tablet() -> str:
    """13. mes-tablet — Archival archaeological copperplate of an inscribed cuneiform clay tablet with wedge impressions & fractures."""
    body = f"""
  <g clip-path="url(#innerClip)">
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.38"/>
    <!-- Subtle museum catalog grid & scale bar -->
    <line x1="76" y1="538" x2="216" y2="538" stroke="{INK}" stroke-width="1.1"/>
    <g stroke="{INK}" stroke-width="0.9">
      <line x1="76" y1="533" x2="76" y2="543"/>
      <line x1="111" y1="535" x2="111" y2="541"/>
      <line x1="146" y1="533" x2="146" y2="543"/>
      <line x1="181" y1="535" x2="181" y2="541"/>
      <line x1="216" y1="533" x2="216" y2="543"/>
    </g>
    <text x="146" y="556" text-anchor="middle" font-family="FreeSerif, serif" font-size="9.5" fill="{INK_SOFT}">SCALE 1 : 1 · NIPPUR ARCHIVE</text>

    <!-- Pillow-shaped Sumerian Clay Tablet with chipped corner & cast shadow -->
    <g filter="url(#burin)">
      <!-- Engraved drop shadow -->
      <path d="M98,96 Q248,80 398,96 Q412,286 394,484 Q248,500 100,484 Q86,286 98,96 Z"
            fill="url(#crosshatchDense)" opacity="0.55" transform="translate(9,11)"/>
      <!-- Main clay body -->
      <path d="M94,92 Q240,76 386,92 L392,144 L374,160 L394,182 Q402,320 388,478 Q240,494 94,478 Q80,286 94,92 Z"
            fill="url(#clayGrad)" stroke="{INK}" stroke-width="1.75"/>
      <path d="M94,92 Q240,76 386,92 L392,144 L374,160 L394,182 Q402,320 388,478 Q240,494 94,478 Q80,286 94,92 Z"
            fill="url(#stipple)" opacity="0.65"/>
      <!-- Beveled clay edge highlight -->
      <path d="M104,102 Q240,88 374,102" fill="none" stroke="{PAPER_LIGHT}" stroke-width="2.0" opacity="0.65"/>

      <!-- Ruled columns & wedge-script cuneiform registers -->
      <line x1="240" y1="110" x2="240" y2="462" stroke="{INK}" stroke-width="1.15"/>
      <line x1="108" y1="112" x2="372" y2="112" stroke="{INK}" stroke-width="0.95"/>
      <line x1="108" y1="462" x2="372" y2="462" stroke="{INK}" stroke-width="0.95"/>
      {_cuneiform_lines(112, 134, 120, 15, seed=131, row_h=22)}
      {_cuneiform_lines(248, 134, 120, 15, seed=132, row_h=22)}

      <!-- Realistic archaeological clay fracture fissures -->
      <path d="M94,258 L138,274 L164,264 L212,292 L240,286" fill="none" stroke="{INK}" stroke-width="1.35"/>
      <path d="M388,366 L342,382 L316,374 L288,396" fill="none" stroke="{INK}" stroke-width="1.2"/>
      <!-- Side profile cross-section inset (bottom right) -->
      <path d="M274,536 Q334,518 394,536 Q334,554 274,536 Z" fill="{CLAY}" fill-opacity="0.55" stroke="{INK}" stroke-width="1.1"/>
      <path d="M274,536 Q334,518 394,536 Q334,554 274,536 Z" fill="url(#hatch45)" opacity="0.45"/>
      <text x="334" y="564" text-anchor="middle" font-family="FreeSerif, serif" font-size="9" font-style="italic" fill="{INK_SOFT}">Sectio Transversa</text>
    </g>
  </g>
  {plate_border("mesopotamia", "TABULA CUNEIFORMIS", "PLATE XIII")}
"""
    return wrap_svg(body, seed=113)


def gen_mes_marduk() -> str:
    """14. mes-marduk — Archival Mesopotamian relief engraving of Marduk with his spade (marru) and mushhushshu dragon."""
    body = f"""
  <g clip-path="url(#innerClip)">
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.42"/>
    <!-- Babylonian glazed-brick arch background -->
    <g filter="url(#burin)">
      <path d="M58,546 L58,158 A182,110 0 0,1 422,158 L422,546 Z" fill="{LAPIS}" fill-opacity="0.24" stroke="{INK}" stroke-width="1.4"/>
      <path d="M58,546 L58,158 A182,110 0 0,1 422,158 L422,546 Z" fill="url(#hatchHoriz)" opacity="0.3"/>

      <!-- Radiant solar-star aura behind Marduk -->
      <circle cx="210" cy="186" r="64" fill="{OCHRE}" fill-opacity="0.28" stroke="{INK}" stroke-width="0.8" stroke-dasharray="3,3"/>
      {hatch_rays(210, 186, 36, 78, 24, OCHRE, 0.8, 0.55)}

      <!-- MARDUK standing in profile (Babylonian seal / relief style) -->
      <!-- Tiered starry ceremonial robe -->
      <path d="M168,208 L244,208 L266,442 L148,442 Z" fill="{VERMILION}" fill-opacity="0.44" stroke="{INK}" stroke-width="1.5"/>
      <path d="M168,208 L244,208 L266,442 L148,442 Z" fill="url(#crosshatch)" opacity="0.36"/>
      <!-- Embroidered geometric fringe bands -->
      <g stroke="{OCHRE_LIGHT}" stroke-width="1.1" opacity="0.8">
        <line x1="162" y1="264" x2="250" y2="264"/>
        <line x1="158" y1="322" x2="256" y2="322"/>
        <line x1="154" y1="382" x2="260" y2="382"/>
      </g>
      <!-- Head, square Babylonian beard & feather-topped horned tiara -->
      <ellipse cx="206" cy="176" rx="19" ry="23" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.35"/>
      <path d="M210,186 L228,186 L226,232 L202,232 Z" fill="{INK_SOFT}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.15"/>
      <path d="M184,162 L188,122 L224,122 L228,162 Z" fill="{OCHRE}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.3"/>
      <path d="M182,158 Q206,144 230,158" fill="none" stroke="{INK}" stroke-width="1.1"/>
      <path d="M184,146 Q206,134 228,146" fill="none" stroke="{INK}" stroke-width="1.0"/>

      <!-- Outstretched hand holding the Triangular Spade (Marru) of Marduk -->
      <path d="M234,234 L286,234 L286,246 L234,246 Z" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
      <line x1="286" y1="146" x2="286" y2="442" stroke="{INK}" stroke-width="3.2"/>
      <!-- Iconic triangular Marru blade -->
      <polygon points="286,104 262,156 310,156" fill="{OCHRE}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.5"/>
      <line x1="286" y1="112" x2="286" y2="152" stroke="{INK}" stroke-width="0.9"/>
      <!-- Ring of kingship in left hand -->
      <circle cx="152" cy="248" r="15" fill="none" stroke="{OCHRE}" stroke-width="2.6"/>
      <circle cx="152" cy="248" r="15" fill="none" stroke="{INK}" stroke-width="1.0"/>

      <!-- MUSHHUSHSHU (Sacred Horned Serpent-Dragon of Babylon) crouching at Marduk's side -->
      <g transform="translate(292,386)">
        <!-- Scaled dragon body -->
        <path d="M-26,34 C-6,6 44,4 74,18 C96,28 106,14 114,-4 C102,38 78,52 44,54 L-26,54 Z"
              fill="{MALACHITE}" fill-opacity="0.58" stroke="{INK}" stroke-width="1.45"/>
        <path d="M-26,34 C-6,6 44,4 74,18 C96,28 106,14 114,-4 C102,38 78,52 44,54 L-26,54 Z"
              fill="url(#crosshatch)" opacity="0.45"/>
        <!-- Serpentine neck & horned head -->
        <path d="M-16,28 C-14,-8 4,-30 22,-32 C34,-34 40,-24 30,-16 C18,-14 10,0 10,22"
              fill="{MALACHITE}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.35"/>
        <!-- Dragon horn & forked tongue -->
        <path d="M16,-32 L12,-50 M22,-32 L26,-48" stroke="{INK}" stroke-width="1.4"/>
        <path d="M34,-24 L48,-26 M42,-25 L48,-21" stroke="{VERMILION}" stroke-width="1.2"/>
        <!-- Lion forelegs & eagle hind talons -->
        <path d="M-8,50 L-16,74 L-2,74 M14,52 L10,74 L24,74 M54,52 L50,74 L66,74 M72,48 L78,74 L92,74"
              stroke="{INK}" stroke-width="2.0" fill="none"/>
      </g>

      <!-- Stepped Temple Plinth Base -->
      <rect x="76" y="458" width="328" height="24" fill="{CLAY}" fill-opacity="0.55" stroke="{INK}" stroke-width="1.35"/>
      <rect x="64" y="482" width="352" height="32" fill="{UMBER}" fill-opacity="0.38" stroke="{INK}" stroke-width="1.35"/>
      <rect x="64" y="482" width="352" height="32" fill="url(#hatchHoriz)" opacity="0.5"/>
    </g>
  </g>
  {plate_border("mesopotamia", "MARDUK · MARRU & MUSHHUSHSHU", "PLATE XIV")}
"""
    return wrap_svg(body, seed=114)


def gen_mes_enkidu() -> str:
    """15. mes-enkidu — Archival cylinder-seal unrolled frieze engraving of Enkidu wrestling the Celestial Bull."""
    body = f"""
  <g clip-path="url(#innerClip)">
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.4"/>
    <!-- Archaeological frieze plate header -->
    <text x="240" y="76" text-anchor="middle" font-family="FreeSerif, serif" font-size="12" letter-spacing="2.8" fill="{INK_SOFT}">CYLINDER SEAL FRIEZE · URUK III</text>

    <!-- Upper Frieze Band: Enkidu wrestling the rearing Bull of Heaven -->
    <g filter="url(#burin)">
      <rect x="48" y="96" width="384" height="326" fill="{CLAY}" fill-opacity="0.28" stroke="{INK}" stroke-width="1.5"/>
      <rect x="48" y="96" width="384" height="326" fill="url(#hatchHoriz)" opacity="0.32"/>

      <!-- Celestial crescent & sacred date-palm in background -->
      <path d="M242,118 A16,16 0 1,0 242,148 A11,11 0 1,1 242,118 Z" fill="{OCHRE}" stroke="{INK}" stroke-width="1.0"/>
      <g stroke="{INK}" stroke-width="1.1" fill="{MALACHITE}" fill-opacity="0.32">
        <line x1="86" y1="228" x2="86" y2="394" stroke-width="4.2"/>
        <path d="M86,228 Q58,202 52,226 M86,228 Q68,184 86,190 M86,228 Q114,198 120,222"/>
      </g>

      <!-- ENKIDU (left — muscular bearded wild-man hero with six-curled hair & horned cap) -->
      <g transform="translate(166,268)">
        <!-- Muscular torso & belted kilt -->
        <path d="M-24,-46 L26,-46 L18,22 L-18,22 Z" fill="{CLAY}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.5"/>
        <path d="M-24,-46 L26,-46 L18,22 L-18,22 Z" fill="url(#hatch45)" opacity="0.45"/>
        <path d="M-20,22 L20,22 L26,64 L-26,64 Z" fill="{VERMILION}" fill-opacity="0.42" stroke="{INK}" stroke-width="1.35"/>
        <!-- Striding legs -->
        <path d="M-14,64 L-34,126 L-18,126 L-2,64" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.4"/>
        <path d="M12,64 L32,126 L46,126 L22,64" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.4"/>
        <!-- Head, curled locks & full beard -->
        <circle cx="0" cy="-68" r="18" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.35"/>
        <path d="M-12,-60 L-10,-32 L12,-32 L14,-60 Z" fill="{INK_SOFT}" fill-opacity="0.68" stroke="{INK}" stroke-width="1.05"/>
        <circle cx="-18" cy="-68" r="6" fill="{INK_SOFT}" fill-opacity="0.55" stroke="{INK}" stroke-width="0.9"/>
        <circle cx="18" cy="-68" r="6" fill="{INK_SOFT}" fill-opacity="0.55" stroke="{INK}" stroke-width="0.9"/>
        <!-- Arms locked around the Bull's horn and throat -->
        <path d="M20,-36 L78,-52 L82,-40 L24,-22 Z" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.35"/>
        <path d="M22,-18 L72,-6 L68,6 L18,-6 Z" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.35"/>
      </g>

      <!-- REARING BULL OF HEAVEN (right — heraldic Akkadian contest pose) -->
      <g transform="translate(306,274)">
        <!-- Powerful rearing bull body -->
        <path d="M-46,-26 C-24,-62 24,-54 44,-14 C56,12 46,54 22,74 L-18,74 C-38,48 -54,10 -46,-26 Z"
              fill="{UMBER}" fill-opacity="0.54" stroke="{INK}" stroke-width="1.55"/>
        <path d="M-46,-26 C-24,-62 24,-54 44,-14 C56,12 46,54 22,74 L-18,74 C-38,48 -54,10 -46,-26 Z"
              fill="url(#crosshatch)" opacity="0.45"/>
        <!-- Bull head & sweeping crescent horns -->
        <path d="M-38,-38 L-74,-54 L-66,-22 L-34,-18 Z" fill="{UMBER}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.35"/>
        <path d="M-54,-46 C-76,-78 -56,-98 -32,-84" fill="none" stroke="{INK}" stroke-width="3.0" stroke-linecap="round"/>
        <path d="M-44,-48 C-56,-76 -34,-94 -16,-78" fill="none" stroke="{INK}" stroke-width="2.4" stroke-linecap="round"/>
        <!-- Forelegs & hind hooves -->
        <path d="M-36,-6 L-72,16 L-64,26 L-28,6" fill="{CLAY}" stroke="{INK}" stroke-width="1.3"/>
        <path d="M-8,72 L-22,120 L-8,120 L4,72" fill="{UMBER}" fill-opacity="0.6" stroke="{INK}" stroke-width="1.35"/>
        <path d="M20,72 L40,120 L54,120 L32,72" fill="{UMBER}" fill-opacity="0.6" stroke="{INK}" stroke-width="1.35"/>
        <!-- Lashed tail -->
        <path d="M44,18 C68,26 78,60 66,94" fill="none" stroke="{INK}" stroke-width="2.2"/>
      </g>

      <!-- Ground register line -->
      <line x1="48" y1="396" x2="432" y2="396" stroke="{INK}" stroke-width="1.4"/>
    </g>

    <!-- Lower Archival Provenance & Cuneiform Cartouche -->
    <g filter="url(#burin)">
      <rect x="64" y="446" width="352" height="114" fill="{PAPER_WARM}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.15"/>
      {_cuneiform_lines(78, 468, 324, 4, seed=151, row_h=22)}
    </g>
  </g>
  {plate_border("mesopotamia", "ENKIDU & BULL OF HEAVEN", "PLATE XV")}
"""
    return wrap_svg(body, seed=115)


def gen_mes_inanna() -> str:
    """16. mes-inanna — Archival engraved plate of Inanna/Ishtar with eight-pointed star, lion, and horned tiara."""
    # Radiant 8-pointed Star of Ishtar
    star_pts = []
    for i in range(16):
        ang = math.radians(-90 + i * 22.5)
        r = 52 if i % 2 == 0 else 20
        star_pts.append(f"{240 + r * math.cos(ang):.1f},{124 + r * math.sin(ang):.1f}")
    body = f"""
  <g clip-path="url(#innerClip)">
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.42"/>
    <rect x="48" y="48" width="384" height="516" fill="{LAPIS}" fill-opacity="0.16" stroke="{INK}" stroke-width="1.2"/>

    <g filter="url(#burin)">
      <!-- Eight-Pointed Star of Ishtar (top) -->
      <circle cx="240" cy="124" r="58" fill="{OCHRE_LIGHT}" fill-opacity="0.22" stroke="{INK}" stroke-width="0.8" stroke-dasharray="2,3"/>
      <polygon points="{' '.join(star_pts)}" fill="{OCHRE}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.35"/>
      <circle cx="240" cy="124" r="10" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.0"/>

      <!-- INANNA / ISHTAR — Winged Goddess of Heaven & War -->
      <!-- Sweeping engraved wings -->
      <path d="M214,264 C146,232 94,254 84,334 C118,354 162,348 206,318 Z" fill="{OCHRE}" fill-opacity="0.42" stroke="{INK}" stroke-width="1.35"/>
      <path d="M214,264 C146,232 94,254 84,334 C118,354 162,348 206,318 Z" fill="url(#hatch45)" opacity="0.5"/>
      <path d="M266,264 C334,232 386,254 396,334 C362,354 318,348 274,318 Z" fill="{OCHRE}" fill-opacity="0.42" stroke="{INK}" stroke-width="1.35"/>
      <path d="M266,264 C334,232 386,254 396,334 C362,354 318,348 274,318 Z" fill="url(#hatch135)" opacity="0.5"/>

      <!-- Flounced pleated goddess gown -->
      <path d="M206,258 L274,258 L294,432 L186,432 Z" fill="{VERMILION}" fill-opacity="0.46" stroke="{INK}" stroke-width="1.45"/>
      <path d="M206,258 L274,258 L294,432 L186,432 Z" fill="url(#hatchVert)" opacity="0.42"/>
      <!-- Crossed war-quivers & arrows behind shoulders -->
      <line x1="184" y1="212" x2="212" y2="262" stroke="{INK}" stroke-width="2.6"/>
      <line x1="296" y1="212" x2="268" y2="262" stroke="{INK}" stroke-width="2.6"/>
      <polygon points="184,206 178,220 192,216" fill="{OCHRE}" stroke="{INK}" stroke-width="0.9"/>
      <polygon points="296,206 288,216 302,220" fill="{OCHRE}" stroke="{INK}" stroke-width="0.9"/>

      <!-- Head & multi-tiered Horned Tiara -->
      <ellipse cx="240" cy="230" rx="18" ry="22" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.35"/>
      <path d="M214,218 C218,192 230,182 240,182 C250,182 262,192 266,218 Z" fill="{OCHRE}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.3"/>
      <path d="M216,212 Q240,198 264,212 M220,202 Q240,190 260,202" fill="none" stroke="{INK}" stroke-width="1.05"/>
      <!-- Raised arms holding twin Rods & Rings -->
      <path d="M206,268 L156,246 L160,258 L206,280" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
      <path d="M274,268 L324,246 L320,258 L274,280" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
      <circle cx="154" cy="242" r="12" fill="none" stroke="{OCHRE}" stroke-width="2.4"/>
      <circle cx="326" cy="242" r="12" fill="none" stroke="{OCHRE}" stroke-width="2.4"/>

      <!-- Couchant Lion of Ishtar beneath her feet -->
      <g transform="translate(240,486)">
        <path d="M-118,38 C-112,4 -76,-16 -24,-12 L68,-12 C102,-12 120,6 118,38 Z"
              fill="{CLAY}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.5"/>
        <path d="M-118,38 C-112,4 -76,-16 -24,-12 L68,-12 C102,-12 120,6 118,38 Z"
              fill="url(#crosshatch)" opacity="0.42"/>
        <!-- Lion mane & fierce head (left) -->
        <circle cx="-86" cy="2" r="28" fill="{UMBER}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.35"/>
        <circle cx="-94" cy="2" r="16" fill="{PAPER_WARM}" stroke="{INK}" stroke-width="1.15"/>
        <circle cx="-98" cy="-2" r="2.2" fill="{INK}"/>
        <path d="M-106,8 L-92,10" stroke="{INK}" stroke-width="1.2"/>
        <!-- Curled tail -->
        <path d="M114,16 C132,4 134,-18 116,-24" fill="none" stroke="{INK}" stroke-width="2.2"/>
      </g>
      <rect x="78" y="524" width="324" height="22" fill="{UMBER}" fill-opacity="0.38" stroke="{INK}" stroke-width="1.2"/>
    </g>
  </g>
  {plate_border("mesopotamia", "INANNA · QUEEN OF HEAVEN", "PLATE XVI")}
"""
    return wrap_svg(body, seed=116)


def gen_mes_cylinder_seal() -> str:
    """17. mes-cylinder-seal — Archival archaeological plate showing carved lapis cylinder seal AND its unrolled frieze impression."""
    body = f"""
  <g clip-path="url(#innerClip)">
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.4"/>
    <text x="240" y="72" text-anchor="middle" font-family="FreeSerif, serif" font-size="11.5" letter-spacing="2.4" fill="{INK_SOFT}">SIGILLUM CYLINDRICUM · LAPIS LAZULI</text>

    <!-- TOP SECTION: Standing Carved Lapis Lazuli Cylinder Seal + Axial Section -->
    <g filter="url(#burin)">
      <!-- Cast shadow -->
      <ellipse cx="176" cy="290" rx="54" ry="12" fill="url(#crosshatchDense)" opacity="0.5"/>
      <!-- Cylinder body -->
      <path d="M122,116 L122,282 A50,15 0 0,0 222,282 L222,116 Z" fill="{LAPIS}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.65"/>
      <path d="M122,116 L122,282 A50,15 0 0,0 222,282 L222,116 Z" fill="url(#hatchVert)" opacity="0.45"/>
      <!-- Highlight vertical sheen on stone -->
      <rect x="138" y="126" width="16" height="154" fill="{PAPER_LIGHT}" fill-opacity="0.22"/>
      <!-- Top oval face with drilled axial bore hole -->
      <ellipse cx="172" cy="116" rx="50" ry="15" fill="{LAPIS_SOFT}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.5"/>
      <ellipse cx="172" cy="116" rx="14" ry="4.8" fill="{INK}" fill-opacity="0.88" stroke="{PAPER_LIGHT}" stroke-width="0.7"/>
      <!-- Intaglio carved miniature deity & tree on the cylinder surface -->
      <g stroke="{OCHRE_LIGHT}" stroke-width="1.15" fill="none" opacity="0.88">
        <circle cx="156" cy="176" r="7"/>
        <path d="M148,186 L164,186 L168,242 L144,242 Z"/>
        <path d="M188,168 L188,242 M176,184 Q188,166 200,184 M178,202 Q188,188 198,202"/>
      </g>

      <!-- Right Diagram: Cross-section showing axial perforation & brass mount -->
      <g transform="translate(328,200)">
        <rect x="-34" y="-82" width="68" height="164" fill="{PAPER_WARM}" fill-opacity="0.55" stroke="{INK}" stroke-width="1.3"/>
        <rect x="-34" y="-82" width="24" height="164" fill="url(#hatch45)" opacity="0.55"/>
        <rect x="10" y="-82" width="24" height="164" fill="url(#hatch135)" opacity="0.55"/>
        <rect x="-10" y="-82" width="20" height="164" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.0" stroke-dasharray="3,2"/>
        <text x="0" y="102" text-anchor="middle" font-family="FreeSerif, serif" font-size="9.5" font-style="italic" fill="{INK_SOFT}">Sectio Axialis (1:1)</text>
      </g>
    </g>

    <!-- BOTTOM SECTION: Unrolled Clay Frieze Impression -->
    <g filter="url(#burin)">
      <text x="240" y="346" text-anchor="middle" font-family="FreeSerif, serif" font-size="11" letter-spacing="2" fill="{INK_SOFT}">IMPRESSIO IN ARGILLA (UNROLLED FRIEZE)</text>
      <rect x="52" y="362" width="376" height="156" rx="4" fill="url(#clayGrad)" stroke="{INK}" stroke-width="1.6"/>
      <rect x="52" y="362" width="376" height="156" rx="4" fill="url(#stipple)" opacity="0.55"/>
      <rect x="62" y="372" width="356" height="136" fill="none" stroke="{INK}" stroke-width="0.8"/>

      <!-- Carved impression: Sacred Tree flanked by two rampant Ibexes & Priest -->
      <!-- Sacred Tree center -->
      <line x1="240" y1="398" x2="240" y2="496" stroke="{INK}" stroke-width="3.2"/>
      <g fill="{OCHRE}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.1">
        <path d="M240,404 Q212,382 204,404 Q222,412 240,404 Z"/>
        <path d="M240,404 Q268,382 276,404 Q258,412 240,404 Z"/>
        <path d="M240,428 Q210,414 202,434 Q222,440 240,428 Z"/>
        <path d="M240,428 Q270,414 278,434 Q258,440 240,428 Z"/>
      </g>
      <!-- Left & Right Heraldic Ibexes -->
      <g stroke="{INK}" stroke-width="1.3" fill="{PAPER_WARM}">
        <path d="M168,494 L182,452 L212,436 L196,466 L192,494 Z"/>
        <path d="M188,438 C176,412 152,408 144,424" fill="none" stroke-width="1.8"/>
        <path d="M312,494 L298,452 L268,436 L284,466 L288,494 Z"/>
        <path d="M292,438 C304,412 328,408 336,424" fill="none" stroke-width="1.8"/>
      </g>
      <!-- Left Priestess & Right Cuneiform Cartouche -->
      <path d="M92,416 L116,416 L124,494 L84,494 Z" fill="{VERMILION}" fill-opacity="0.35" stroke="{INK}" stroke-width="1.2"/>
      <circle cx="104" cy="404" r="9" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.1"/>
      <rect x="348" y="388" width="56" height="106" fill="{PAPER_WARM}" fill-opacity="0.55" stroke="{INK}" stroke-width="0.9"/>
      {_cuneiform_lines(352, 404, 48, 4, seed=171, row_h=22)}
    </g>

    <!-- Archaeological scale bar -->
    <line x1="150" y1="546" x2="330" y2="546" stroke="{INK}" stroke-width="1.1"/>
    <line x1="150" y1="541" x2="150" y2="551" stroke="{INK}" stroke-width="1.0"/>
    <line x1="240" y1="541" x2="240" y2="551" stroke="{INK}" stroke-width="1.0"/>
    <line x1="330" y1="541" x2="330" y2="551" stroke="{INK}" stroke-width="1.0"/>
    <text x="240" y="564" text-anchor="middle" font-family="FreeSerif, serif" font-size="9.5" fill="{INK_SOFT}">0 cm ─── 2 cm ─── 4 cm</text>
  </g>
  {plate_border("mesopotamia", "CYLINDER SEAL · FRIEZE", "PLATE XVII")}
"""
    return wrap_svg(body, seed=117)


def gen_mes_cuneiform() -> str:
    """18. mes-cuneiform — Archival antiquarian plate of archaic cuneiform wedge-script columns with stippled clay depth."""
    # Draw 3 vertical columns of archaic Sumerian boxed cases with deep beveled wedges
    rng = random.Random(188)
    cases = []
    col_xs = [64, 184, 304]
    col_w = 112
    for ci, cx0 in enumerate(col_xs):
        y = 104
        for row in range(6):
            ch = 72
            cases.append(
                f'<rect x="{cx0}" y="{y}" width="{col_w}" height="{ch}" fill="{CLAY}" fill-opacity="{0.22 + (row%2)*0.07:.2f}" stroke="{INK}" stroke-width="1.15"/>'
                f'<rect x="{cx0}" y="{y}" width="{col_w}" height="{ch}" fill="url(#stipple)" opacity="0.45"/>'
            )
            # Draw varied archaic Sumerian cuneiform signs (DINGIR star, parallel wedges, winkelhaken clusters)
            sign_type = (ci * 6 + row) % 5
            cx_mid = cx0 + col_w * 0.5
            cy_mid = y + ch * 0.5
            if sign_type == 0:
                # DINGIR (Star / Deity sign) + 2 vertical wedges
                for a_deg in (0, 45, 90, 135):
                    cases.append(
                        f'<g transform="translate({cx0+34},{cy_mid}) rotate({a_deg})">'
                        f'<polygon points="-18,-3 -11,0 -18,3 18,0" fill="{INK}" fill-opacity="0.86"/></g>'
                    )
                cases.append(f'<polygon points="{cx0+72},{y+16} {cx0+82},{y+16} {cx0+77},{y+54}" fill="{INK}" fill-opacity="0.86"/>')
                cases.append(f'<polygon points="{cx0+88},{y+16} {cx0+98},{y+16} {cx0+93},{y+54}" fill="{INK}" fill-opacity="0.86"/>')
            elif sign_type == 1:
                # Three tiered horizontal wedges + closing vertical
                for r_off in (-16, 0, 16):
                    cases.append(f'<polygon points="{cx0+14},{cy_mid+r_off-4} {cx0+22},{cy_mid+r_off} {cx0+14},{cy_mid+r_off+4} {cx0+68},{cy_mid+r_off}" fill="{INK}" fill-opacity="0.86"/>')
                cases.append(f'<polygon points="{cx0+78},{y+14} {cx0+90},{y+14} {cx0+84},{y+58}" fill="{INK}" fill-opacity="0.88"/>')
            elif sign_type == 2:
                # Diagonal Winkelhaken cluster + horizontal bar
                for dx, dy in ((20, 26), (40, 20), (38, 42), (62, 32)):
                    cases.append(f'<polygon points="{cx0+dx},{y+dy} {cx0+dx+16},{y+dy-10} {cx0+dx+10},{y+dy} {cx0+dx+16},{y+dy+10}" fill="{INK}" fill-opacity="0.86"/>')
                cases.append(f'<polygon points="{cx0+80},{y+18} {cx0+92},{y+18} {cx0+86},{y+56}" fill="{INK}" fill-opacity="0.84"/>')
            elif sign_type == 3:
                # Boxed Sumerian E (house/temple) compound wedge
                cases.append(f'<polygon points="{cx0+16},{y+18} {cx0+24},{y+22} {cx0+16},{y+26} {cx0+92},{y+22}" fill="{INK}" fill-opacity="0.86"/>')
                cases.append(f'<polygon points="{cx0+16},{y+46} {cx0+24},{y+50} {cx0+16},{y+54} {cx0+92},{y+50}" fill="{INK}" fill-opacity="0.86"/>')
                for vx in (28, 48, 68, 86):
                    cases.append(f'<polygon points="{cx0+vx-4},{y+22} {cx0+vx+4},{y+22} {cx0+vx},{y+52}" fill="{INK_SOFT}" fill-opacity="0.84"/>')
            else:
                # Twin angled wedges + double horizontal base
                cases.append(f'<polygon points="{cx0+20},{y+16} {cx0+32},{y+16} {cx0+46},{y+48}" fill="{INK}" fill-opacity="0.86"/>')
                cases.append(f'<polygon points="{cx0+76},{y+16} {cx0+88},{y+16} {cx0+62},{y+48}" fill="{INK}" fill-opacity="0.86"/>')
                cases.append(f'<polygon points="{cx0+18},{y+50} {cx0+26},{y+54} {cx0+18},{y+58} {cx0+94},{y+54}" fill="{INK}" fill-opacity="0.86"/>')
            # Case number label
            cases.append(f'<text x="{cx0+col_w-6}" y="{y+ch-6}" text-anchor="end" font-family="FreeSerif, serif" font-size="8.5" fill="{INK_FAINT}">{ci*6+row+1}</text>')
            y += ch
    body = f"""
  <g clip-path="url(#innerClip)">
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.38"/>
    <text x="240" y="72" text-anchor="middle" font-family="FreeSerif, serif" font-size="13" letter-spacing="2.8" fill="{INK}">SCRIPTIO CUNEIFORMIS ARCHAICA</text>
    <line x1="64" y1="84" x2="416" y2="84" stroke="{INK}" stroke-width="1.0"/>
    <g filter="url(#burin)">
      {"".join(cases)}
    </g>
    <text x="240" y="564" text-anchor="middle" font-family="FreeSerif, serif" font-size="10" font-style="italic" fill="{INK_SOFT}">Columnae I–III · Archaic Sumerian Lexical Cases (c. 2600 BCE)</text>
  </g>
  {plate_border("mesopotamia", "CUNEIFORMIS · WEDGE SCRIPT", "PLATE XVIII")}
"""
    return wrap_svg(body, seed=118)


def gen_meso_tzompantli() -> str:
    """19. meso-tzompantli — Archival colonial-era codex/engraved plate of a ceremonial Mesoamerican tzompantli rack."""
    skulls = []
    rows_y = [194, 266, 338]
    cols_x = [118, 179, 240, 301, 362]
    for ry in rows_y:
        # Horizontal wooden pole
        skulls.append(f'<rect x="66" y="{ry-4}" width="348" height="8" fill="{UMBER}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.1"/>')
        for cx in cols_x:
            skulls.append(
                f'<g transform="translate({cx},{ry})">'
                f'<ellipse cx="0" cy="-6" rx="21" ry="20" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.35"/>'
                f'<ellipse cx="0" cy="-6" rx="21" ry="20" fill="url(#stipple)" opacity="0.5"/>'
                f'<path d="M-12,10 L-10,22 L10,22 L12,10 Z" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>'
                f'<line x1="-5" y1="12" x2="-5" y2="22" stroke="{INK}" stroke-width="0.8"/>'
                f'<line x1="0" y1="12" x2="0" y2="22" stroke="{INK}" stroke-width="0.8"/>'
                f'<line x1="5" y1="12" x2="5" y2="22" stroke="{INK}" stroke-width="0.8"/>'
                # Codex-style ringed eyes & nasal bridge
                f'<circle cx="-8" cy="-6" r="5.5" fill="{INK}" stroke="{VERMILION}" stroke-width="1.0"/>'
                f'<circle cx="8" cy="-6" r="5.5" fill="{INK}" stroke="{VERMILION}" stroke-width="1.0"/>'
                f'<polygon points="0,0 -3,7 3,7" fill="{INK}"/>'
                f'</g>'
            )
    body = f"""
  <g clip-path="url(#innerClip)">
    <rect x="34" y="34" width="412" height="572" fill="url(#skyWash)"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.45"/>

    <!-- Mesoamerican Solar Codex Emblem at top -->
    <g filter="url(#woodcut)">
      <circle cx="240" cy="94" r="28" fill="{OCHRE}" fill-opacity="0.58" stroke="{INK}" stroke-width="1.3"/>
      <circle cx="240" cy="94" r="18" fill="{VERMILION}" fill-opacity="0.48" stroke="{INK}" stroke-width="0.9"/>
      {hatch_rays(240, 94, 30, 44, 16, INK, 1.0, 0.75)}
    </g>

    <!-- Ceremonial Tzompantli Rack & Carved Masonry Altar Base -->
    <g filter="url(#woodcut)">
      <!-- Tall vertical timber posts (left & right) -->
      <rect x="70" y="138" width="22" height="278" fill="{UMBER}" fill-opacity="0.68" stroke="{INK}" stroke-width="1.45"/>
      <rect x="70" y="138" width="22" height="278" fill="url(#hatchVert)" opacity="0.48"/>
      <rect x="388" y="138" width="22" height="278" fill="{UMBER}" fill-opacity="0.68" stroke="{INK}" stroke-width="1.45"/>
      <rect x="388" y="138" width="22" height="278" fill="url(#hatchVert)" opacity="0.48"/>
      <!-- Carved stone beam lintel -->
      <rect x="58" y="134" width="364" height="18" fill="{VERMILION}" fill-opacity="0.45" stroke="{INK}" stroke-width="1.35"/>

      <!-- Three tiers of codex-style skulls on poles -->
      {"".join(skulls)}

      <!-- Stepped Masonry Altar Base (Talud-Tablero) -->
      <path d="M56,416 L424,416 L434,474 L46,474 Z" fill="url(#stoneGrad)" stroke="{INK}" stroke-width="1.5"/>
      <path d="M56,416 L424,416 L434,474 L46,474 Z" fill="url(#crosshatch)" opacity="0.35"/>
      <!-- Carved stepped-fret frieze on altar -->
      <rect x="76" y="428" width="328" height="32" fill="{MALACHITE}" fill-opacity="0.28" stroke="{INK}" stroke-width="1.0"/>
      <path d="M88,452 L88,436 L112,436 L112,448 L128,448 L128,436 L152,436 L152,452 M176,452 L176,436 L200,436 L200,448 L216,448 L216,436 L240,436 L240,452 M264,452 L264,436 L288,436 L288,448 L304,448 L304,436 L328,436 L328,452 M352,452 L352,436 L376,436 L376,448 L392,448"
            fill="none" stroke="{INK}" stroke-width="1.2"/>
      <!-- Central temple stair -->
      <path d="M188,474 L292,474 L306,554 L174,554 Z" fill="{CLAY}" fill-opacity="0.48" stroke="{INK}" stroke-width="1.35"/>
      <g stroke="{INK}" stroke-width="1.0">
        <line x1="186" y1="490" x2="294" y2="490"/>
        <line x1="183" y1="506" x2="297" y2="506"/>
        <line x1="180" y1="522" x2="300" y2="522"/>
        <line x1="177" y1="538" x2="303" y2="538"/>
      </g>
    </g>
  </g>
  {plate_border("meso", "TZOMPANTLI · CODEX PLATE", "CODEX XIX")}
"""
    return wrap_svg(body, seed=119)


def gen_celt_morrigan() -> str:
    """20. celt-morrigan — Insular woodcut/copperplate engraving of the Morrigan as hooded war-goddess flanked by three ravens."""
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Stormy hatched Celtic sky -->
    <rect x="34" y="34" width="412" height="400" fill="{LAPIS}" fill-opacity="0.34"/>
    <rect x="34" y="34" width="412" height="400" fill="url(#hatch45)" opacity="0.45"/>

    <!-- Pale Full Moon behind the Morrigan's hood -->
    <g filter="url(#burin)">
      <circle cx="240" cy="186" r="88" fill="{PAPER_LIGHT}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.2"/>
      <circle cx="240" cy="186" r="82" fill="none" stroke="{INK}" stroke-width="0.6" stroke-dasharray="3,4"/>
      {hatch_rays(240, 186, 88, 128, 36, INK_SOFT, 0.55, 0.32)}
    </g>

    <!-- Rolling Moorland Hills & Standing Stones -->
    <g filter="url(#woodcut)">
      <path d="M34,424 Q142,382 240,408 Q346,378 446,418 L446,606 L34,606 Z" fill="{MALACHITE}" fill-opacity="0.32" stroke="{INK}" stroke-width="1.25"/>
      <path d="M34,424 Q142,382 240,408 Q346,378 446,418 L446,606 L34,606 Z" fill="url(#crosshatch)" opacity="0.42"/>
      <!-- Standing Menhirs -->
      <path d="M72,418 L78,354 L94,358 L98,422 Z" fill="url(#stoneGrad)" stroke="{INK}" stroke-width="1.2"/>
      <path d="M382,418 L386,356 L402,352 L408,420 Z" fill="url(#stoneGrad)" stroke="{INK}" stroke-width="1.2"/>
    </g>

    <!-- THE MORRIGAN (Hooded War-Goddess with Celtic Torc & Spear) -->
    <g filter="url(#burin)">
      <!-- Sweeping hooded cloak -->
      <path d="M240,126 C206,126 184,162 178,208 C144,274 128,386 122,538 L358,538 C352,386 336,274 302,208 C296,162 274,126 240,126 Z"
            fill="{INK}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.6"/>
      <path d="M240,126 C206,126 184,162 178,208 C144,274 128,386 122,538 L358,538 C352,386 336,274 302,208 C296,162 274,126 240,126 Z"
            fill="url(#hatchVert)" opacity="0.45"/>
      <!-- Inner vermilion war-mantle lining -->
      <path d="M206,232 L240,342 L274,232 L288,538 L192,538 Z" fill="{VERMILION}" fill-opacity="0.52" stroke="{INK}" stroke-width="1.15"/>
      <path d="M206,232 L240,342 L274,232 L288,538 L192,538 Z" fill="url(#hatch45)" opacity="0.38"/>
      <!-- Shadowed face beneath cowl -->
      <ellipse cx="240" cy="186" rx="22" ry="28" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
      <path d="M218,176 C224,158 256,158 262,176" fill="{INK}" fill-opacity="0.5"/>
      <path d="M228,184 Q233,181 237,184 M243,184 Q247,181 252,184" fill="none" stroke="{INK}" stroke-width="1.15"/>
      <path d="M234,200 Q240,198 246,200" fill="none" stroke="{INK}" stroke-width="0.9"/>
      <!-- Celtic Penannular Brooch & Torc -->
      <circle cx="240" cy="238" r="13" fill="{OCHRE}" fill-opacity="0.78" stroke="{INK}" stroke-width="1.15"/>
      <circle cx="240" cy="238" r="6" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="0.8"/>
      <!-- Diagonal Iron War Spear -->
      <line x1="158" y1="538" x2="328" y2="122" stroke="{INK}" stroke-width="3.2"/>
      <path d="M328,122 L346,84 L322,102 L314,124 Z" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.35"/>

      <!-- THREE RAVENS OF THE MORRIGAN (Badb, Macha, Nemain) -->
      <!-- Raven 1: Wheeling upper left -->
      <g transform="translate(114,142) rotate(-14)">
        <path d="M0,0 C-26,-22 -52,-14 -64,4 C-42,2 -24,6 -8,12 C8,6 28,2 50,8 C38,-12 16,-22 0,0 Z" fill="{INK}" stroke="{INK}" stroke-width="1.0"/>
        <circle cx="-4" cy="-2" r="5" fill="{INK}"/>
      </g>
      <!-- Raven 2: Wheeling upper right -->
      <g transform="translate(366,162) rotate(12)">
        <path d="M0,0 C-24,-18 -46,-10 -56,6 C-36,4 -18,8 -4,12 C12,8 30,4 50,8 C38,-10 18,-18 0,0 Z" fill="{INK}" stroke="{INK}" stroke-width="1.0"/>
        <circle cx="4" cy="-2" r="5" fill="{INK}"/>
      </g>
      <!-- Raven 3: Perched on her left shoulder -->
      <g transform="translate(178,226)">
        <ellipse cx="0" cy="0" rx="14" ry="20" transform="rotate(-18)" fill="{INK}"/>
        <circle cx="8" cy="-20" r="9" fill="{INK}"/>
        <path d="M16,-22 L28,-18 L16,-15 Z" fill="{INK_SOFT}" stroke="{INK}" stroke-width="0.8"/>
        <circle cx="10" cy="-21" r="1.6" fill="{PAPER_LIGHT}"/>
      </g>
    </g>
  </g>
  {plate_border("celtic", "THE MORRIGAN · TRIPLE RAVEN", "PLATE XX")}
"""
    return wrap_svg(body, seed=120)


def gen_india_durga() -> str:
    """21. india-durga — Classical Pahari / woodblock archival plate of Durga Mahishasuramardini riding her lion."""
    # Multi-armed attributes radiating gracefully around Durga (8 arms)
    arms_left = [
        (212, 244, 128, 178, "trident"),
        (210, 256, 114, 232, "sword"),
        (210, 268, 122, 286, "bow"),
        (214, 278, 146, 332, "lotus"),
    ]
    arms_right = [
        (268, 244, 352, 178, "chakra"),
        (270, 256, 366, 232, "conch"),
        (270, 268, 358, 286, "mace"),
        (266, 278, 334, 332, "abhaya"),
    ]
    arms_svg = []
    for x0, y0, x1, y1, attr in arms_left + arms_right:
        arms_svg.append(
            f'<path d="M{x0},{y0} Q{(x0+x1)/2:.1f},{(y0+y1)/2+10:.1f} {x1},{y1}" fill="none" stroke="{OCHRE}" stroke-width="5.2" stroke-linecap="round"/>'
            f'<path d="M{x0},{y0} Q{(x0+x1)/2:.1f},{(y0+y1)/2+10:.1f} {x1},{y1}" fill="none" stroke="{INK}" stroke-width="1.2"/>'
            f'<circle cx="{x1}" cy="{y1}" r="5.5" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.0"/>'
        )
        if attr == "trident":
            arms_svg.append(
                f'<line x1="{x1+14}" y1="{y1+42}" x2="{x1-14}" y2="{y1-42}" stroke="{INK}" stroke-width="1.8"/>'
                f'<path d="M{x1-24},{y1-34} Q{x1-14},{y1-48} {x1-4},{y1-34} M{x1-14},{y1-54} L{x1-14},{y1-34}" fill="none" stroke="{INK}" stroke-width="1.5"/>'
            )
        elif attr == "chakra":
            arms_svg.append(
                f'<circle cx="{x1+12}" cy="{y1-14}" r="14" fill="{OCHRE}" fill-opacity="0.65" stroke="{INK}" stroke-width="1.2"/>'
                f'<circle cx="{x1+12}" cy="{y1-14}" r="5" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="0.9"/>'
            )
        elif attr == "sword":
            arms_svg.append(f'<path d="M{x1},{y1} L{x1-34},{y1-28} L{x1-26},{y1-34} L{x1+4},{y1-4} Z" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.15"/>')
        elif attr == "conch":
            arms_svg.append(f'<ellipse cx="{x1+12}" cy="{y1-6}" rx="10" ry="7" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.1"/>')
        elif attr == "bow":
            arms_svg.append(f'<path d="M{x1-8},{y1-24} Q{x1-24},{y1} {x1-8},{y1+24}" fill="none" stroke="{INK}" stroke-width="1.4"/>')
        elif attr == "mace":
            arms_svg.append(f'<line x1="{x1}" y1="{y1}" x2="{x1+20}" y2="{y1-18}" stroke="{INK}" stroke-width="2.0"/><circle cx="{x1+22}" cy="{y1-20}" r="7" fill="{OCHRE}" stroke="{INK}" stroke-width="1.1"/>')
        elif attr == "lotus":
            arms_svg.append(f'<circle cx="{x1-8}" cy="{y1}" r="8" fill="{VERMILION}" fill-opacity="0.65" stroke="{INK}" stroke-width="0.9"/>')

    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Pahari miniature mineral-wash ground & scalloped Mughal/Pahari arch -->
    <rect x="34" y="34" width="412" height="572" fill="{OCHRE_LIGHT}" fill-opacity="0.22"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#stipple)" opacity="0.38"/>

    <g filter="url(#burin)">
      <!-- Cusped Pahari Arch -->
      <path d="M46,568 L46,162 Q64,122 108,118 Q154,84 240,62 Q326,84 372,118 Q416,122 434,162 L434,568 Z"
            fill="{LAPIS}" fill-opacity="0.22" stroke="{INK}" stroke-width="1.45"/>
      <path d="M56,560 L56,168 Q72,132 114,128 Q158,96 240,74 Q322,96 366,128 Q408,132 424,168 L424,560 Z"
            fill="none" stroke="{OCHRE}" stroke-width="1.1"/>

      <!-- Radiating Prabhamandala Halo behind Durga -->
      <circle cx="240" cy="212" r="88" fill="{OCHRE_LIGHT}" fill-opacity="0.34" stroke="{INK}" stroke-width="1.05"/>
      {hatch_rays(240, 212, 42, 86, 32, VERMILION, 0.7, 0.42)}

      <!-- Multi-armed attributes -->
      {"".join(arms_svg)}

      <!-- DURGA (seated gracefully upon her lion) -->
      <!-- Crimson-vermilion sari & gold border -->
      <path d="M210,248 L270,248 L294,386 L186,386 Z" fill="{VERMILION}" fill-opacity="0.68" stroke="{INK}" stroke-width="1.4"/>
      <path d="M210,248 L270,248 L294,386 L186,386 Z" fill="url(#hatch45)" opacity="0.3"/>
      <path d="M196,368 L284,368" stroke="{OCHRE_LIGHT}" stroke-width="2.6"/>
      <!-- Serene Pahari face & tall Kiritamukuta Crown -->
      <ellipse cx="240" cy="212" rx="20" ry="24" fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.3"/>
      <path d="M224,196 L232,148 L240,136 L248,148 L256,196 Z" fill="{OCHRE}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.25"/>
      <circle cx="240" cy="206" r="2.2" fill="{VERMILION}"/>
      <path d="M229,212 Q233,209 237,212 M243,212 Q247,209 251,212" fill="none" stroke="{INK}" stroke-width="0.95"/>
      <path d="M235,224 Q240,227 245,224" fill="none" stroke="{INK}" stroke-width="0.85"/>

      <!-- SIMHA (Durga's Mount — Striding Lion below) -->
      <g transform="translate(240,458)">
        <path d="M-112,26 C-102,-24 -48,-46 18,-38 L88,-28 C118,-22 132,12 118,52 L82,52 L74,20 L-54,20 L-68,54 L-104,54 Z"
              fill="{OCHRE}" fill-opacity="0.62" stroke="{INK}" stroke-width="1.5"/>
        <path d="M-112,26 C-102,-24 -48,-46 18,-38 L88,-28 C118,-22 132,12 118,52 L82,52 L74,20 L-54,20 L-68,54 L-104,54 Z"
              fill="url(#crosshatch)" opacity="0.35"/>
        <!-- Lion mane & roaring head -->
        <circle cx="-86" cy="-16" r="32" fill="{UMBER}" fill-opacity="0.62" stroke="{INK}" stroke-width="1.35"/>
        <circle cx="-96" cy="-14" r="18" fill="{OCHRE_LIGHT}" stroke="{INK}" stroke-width="1.2"/>
        <circle cx="-102" cy="-18" r="2.4" fill="{INK}"/>
        <path d="M-110,-6 L-94,-4" stroke="{VERMILION_DARK}" stroke-width="1.5"/>
        <!-- Sweeping lion tail -->
        <path d="M114,4 C138,-14 136,-44 114,-52" fill="none" stroke="{INK}" stroke-width="2.2"/>
      </g>

      <!-- Lotus meadow base -->
      <path d="M46,520 Q144,504 240,520 Q336,504 434,520 L434,568 L46,568 Z" fill="{MALACHITE}" fill-opacity="0.38" stroke="{INK}" stroke-width="1.15"/>
    </g>
  </g>
  {plate_border("india", "DURGA · MAHISHASURAMARDINI", "PLATE XXI")}
"""
    return wrap_svg(body, seed=121)


def gen_ea_shimenawa() -> str:
    """22. ea-shimenawa — Archival Edo woodblock plate of braided shimenawa sacred rope with shide across twin wedded rocks (Meoto Iwa)."""
    # Hanging white shide paper streamers along the braided rope
    shides = []
    for sx, sy in [(148, 248), (194, 266), (240, 274), (286, 266), (332, 248)]:
        shides.append(
            f'<path d="M{sx},{sy} L{sx-10},{sy+16} L{sx+8},{sy+24} L{sx-8},{sy+42} L{sx+8},{sy+54} L{sx-4},{sy+72} L{sx+10},{sy+68} L{sx+14},{sy+48} L{sx},{sy+38} L{sx+14},{sy+20} Z" '
            f'fill="{PAPER_LIGHT}" stroke="{INK}" stroke-width="1.15"/>'
        )
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Edo Dawn Sky with Ukiyo-e Bokashi Gradient -->
    <rect x="34" y="34" width="412" height="360" fill="url(#lapisSky)"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#woodgrain)" opacity="0.65"/>

    <!-- Rising Sun between the Twin Wedded Rocks -->
    <g filter="url(#woodcut)">
      <circle cx="240" cy="216" r="54" fill="{VERMILION}" fill-opacity="0.68" stroke="{INK}" stroke-width="1.1"/>
      <circle cx="240" cy="216" r="68" fill="{OCHRE_LIGHT}" fill-opacity="0.22"/>
      <!-- Edo horizon mist bands -->
      <path d="M34,264 Q142,250 240,262 Q342,250 446,264 L446,282 Q342,272 240,282 Q142,272 34,282 Z"
            fill="{PAPER_LIGHT}" fill-opacity="0.65"/>
    </g>

    <!-- Rolling Edo Sea Waves (Seigaiha-inspired woodcut lines) -->
    <g filter="url(#woodcut)">
      <rect x="34" y="392" width="412" height="214" fill="{LAPIS}" fill-opacity="0.34"/>
      <rect x="34" y="392" width="412" height="214" fill="url(#hatchHoriz)" opacity="0.45"/>
      <g fill="none" stroke="{INK}" stroke-width="1.2" opacity="0.72">
        <path d="M34,424 Q84,404 134,424 T234,424 T334,424 T446,424"/>
        <path d="M34,462 Q94,440 154,462 T274,462 T394,462 T446,462"/>
        <path d="M34,506 Q104,484 174,506 T314,506 T446,506"/>
        <path d="M34,548 Q84,528 134,548 T234,548 T334,548 T446,548"/>
      </g>
    </g>

    <!-- TWIN WEDDED ROCKS (Meoto Iwa) -->
    <g filter="url(#woodcut)">
      <!-- Left larger Husband Rock with miniature Torii on summit -->
      <path d="M52,446 C58,342 74,234 114,178 C142,162 164,218 176,304 L186,446 Z"
            fill="url(#stoneGrad)" stroke="{INK}" stroke-width="1.6"/>
      <path d="M52,446 C58,342 74,234 114,178 C142,162 164,218 176,304 L186,446 Z"
            fill="url(#crosshatch)" opacity="0.48"/>
      <!-- Tiny Torii atop Left Rock -->
      <g stroke="{INK}" stroke-width="1.15" fill="{VERMILION}" fill-opacity="0.78">
        <rect x="96" y="138" width="42" height="5"/>
        <rect x="102" y="148" width="30" height="4"/>
        <rect x="104" y="143" width="4" height="36"/>
        <rect x="126" y="143" width="4" height="36"/>
      </g>

      <!-- Right smaller Wife Rock -->
      <path d="M312,446 C322,366 336,274 366,226 C394,216 416,272 426,356 L432,446 Z"
            fill="url(#stoneGrad)" stroke="{INK}" stroke-width="1.6"/>
      <path d="M312,446 C322,366 336,274 366,226 C394,216 416,272 426,356 L432,446 Z"
            fill="url(#crosshatch)" opacity="0.48"/>
    </g>

    <!-- BRAIDED SACRED SHIMENAWA ROPE spanning the rocks -->
    <g filter="url(#burin)">
      <path d="M108,228 Q240,298 372,248" fill="none" stroke="{OCHRE}" stroke-width="14" stroke-linecap="round"/>
      <path d="M108,228 Q240,298 372,248" fill="none" stroke="{INK}" stroke-width="1.6" stroke-linecap="round"/>
      <!-- Twisted rope braid diagonal striations -->
      <path d="M108,228 Q240,298 372,248" fill="none" stroke="{INK}" stroke-width="9" stroke-dasharray="3,7" stroke-opacity="0.58"/>
      <!-- Hanging white shide paper streamers -->
      {"".join(shides)}
    </g>
  </g>
  {plate_border("edo", "SHIMENAWA · 注連縄", "FIG. XXII")}
"""
    return wrap_svg(body, seed=122)


def gen_ea_torii() -> str:
    """23. ea-torii — Archival Ukiyo-e / woodblock plate of a vermilion torii gate framed by pines and mountain mist."""
    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Ukiyo-e Bokashi Sky & Woodgrain -->
    <rect x="34" y="34" width="412" height="340" fill="url(#lapisSky)"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#woodgrain)" opacity="0.72"/>

    <!-- Distant Layered Mountains & Mist -->
    <g filter="url(#woodcut)">
      <path d="M34,344 Q134,244 240,282 Q346,232 446,318 L446,422 L34,422 Z" fill="{LAPIS}" fill-opacity="0.34" stroke="{INK_SOFT}" stroke-width="0.9"/>
      <path d="M34,344 Q134,244 240,282 Q346,232 446,318 L446,392 L34,392 Z" fill="url(#hatch45)" opacity="0.28"/>
      <path d="M34,386 Q152,324 268,358 Q364,332 446,374 L446,464 L34,464 Z" fill="{MALACHITE}" fill-opacity="0.32" stroke="{INK}" stroke-width="1.0"/>
      <!-- Drifting horizontal Edo mist bands -->
      <rect x="34" y="318" width="412" height="24" fill="{PAPER_LIGHT}" fill-opacity="0.52"/>
      <rect x="34" y="368" width="412" height="18" fill="{PAPER_LIGHT}" fill-opacity="0.45"/>
    </g>

    <!-- Stone Shrine Steps & Approach Path -->
    <g filter="url(#woodcut)">
      <path d="M34,458 L446,458 L446,606 L34,606 Z" fill="{CLAY}" fill-opacity="0.28"/>
      <path d="M188,458 L292,458 L354,606 L126,606 Z" fill="url(#stoneGrad)" stroke="{INK}" stroke-width="1.25"/>
      <g stroke="{INK}" stroke-width="0.95" opacity="0.72">
        <line x1="176" y1="484" x2="304" y2="484"/>
        <line x1="164" y1="512" x2="316" y2="512"/>
        <line x1="150" y1="544" x2="330" y2="544"/>
        <line x1="138" y1="576" x2="342" y2="576"/>
      </g>
    </g>

    <!-- VERMILION TORII GATE (Myojin style with sweeping curved Kasagi lintel) -->
    <g filter="url(#burin)">
      <!-- Two main pillars (hashira) with black stone plinths (nemaki) -->
      <rect x="136" y="212" width="24" height="278" fill="url(#vermilionWash)" stroke="{INK}" stroke-width="1.5"/>
      <rect x="136" y="212" width="9" height="278" fill="url(#hatchVert)" opacity="0.38"/>
      <rect x="320" y="212" width="24" height="278" fill="url(#vermilionWash)" stroke="{INK}" stroke-width="1.5"/>
      <rect x="320" y="212" width="9" height="278" fill="url(#hatchVert)" opacity="0.38"/>
      <rect x="130" y="458" width="36" height="36" fill="{INK}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.2"/>
      <rect x="314" y="458" width="36" height="36" fill="{INK}" fill-opacity="0.82" stroke="{INK}" stroke-width="1.2"/>

      <!-- Lower tie beam (nuki) with wedges -->
      <rect x="104" y="246" width="272" height="18" fill="url(#vermilionWash)" stroke="{INK}" stroke-width="1.45"/>
      <!-- Central name tablet (gakuzuka) -->
      <rect x="226" y="206" width="28" height="44" fill="{INK}" fill-opacity="0.86" stroke="{OCHRE}" stroke-width="1.4"/>
      <text x="240" y="236" text-anchor="middle" font-family="Noto Serif CJK JP, serif" font-size="16" fill="{OCHRE_LIGHT}">神</text>

      <!-- Sweeping upper curved Kasagi lintel + black cap (shimaki) -->
      <path d="M74,186 Q240,212 406,186 L396,210 Q240,232 84,210 Z" fill="url(#vermilionWash)" stroke="{INK}" stroke-width="1.55"/>
      <path d="M68,176 Q240,204 412,176 L406,188 Q240,214 74,188 Z" fill="{INK}" fill-opacity="0.88" stroke="{INK}" stroke-width="1.3"/>
    </g>

    <!-- Framing Edo Pine Boughs (upper left & right) + Stone Lantern (Toro) -->
    <g filter="url(#woodcut)">
      <path d="M34,88 Q96,112 162,92 Q132,126 88,128 Q128,144 166,138 Q106,162 34,152 Z" fill="{MALACHITE}" fill-opacity="0.62" stroke="{INK}" stroke-width="1.2"/>
      <path d="M446,96 Q384,118 324,98 Q352,132 396,134 Q358,148 320,144 Q378,168 446,158 Z" fill="{MALACHITE}" fill-opacity="0.62" stroke="{INK}" stroke-width="1.2"/>
      <!-- Stone Lantern (Ishidoro) lower left -->
      <g transform="translate(88,488)">
        <rect x="-12" y="10" width="24" height="46" fill="url(#stoneGrad)" stroke="{INK}" stroke-width="1.15"/>
        <rect x="-16" y="-12" width="32" height="22" fill="{OCHRE_LIGHT}" fill-opacity="0.68" stroke="{INK}" stroke-width="1.15"/>
        <path d="M-26,-12 L0,-28 L26,-12 Z" fill="url(#stoneGrad)" stroke="{INK}" stroke-width="1.25"/>
      </g>
    </g>
  </g>
  {plate_border("edo", "TORII · 鳥居", "FIG. XXIII")}
"""
    return wrap_svg(body, seed=123)


def gen_celt_triskele() -> str:
    """24. celt-triskele — Archival stone-rubbing / illuminated Insular manuscript plate of the triple spiral triskele carved in weathered megalithic relief."""
    cx, cy = 240, 308

    def spiral_path(scx: float, scy: float, start_ang: float, turns: float = 2.6, r_max: float = 54.0) -> str:
        pts = []
        steps = 84
        for i in range(steps + 1):
            t = i / steps
            ang = start_ang + t * turns * 2 * math.pi
            r = 4.0 + t * (r_max - 4.0)
            px = scx + r * math.cos(ang)
            py = scy + r * math.sin(ang)
            pts.append(("M" if i == 0 else "L") + f"{px:.1f},{py:.1f}")
        return " ".join(pts)

    # Three interlocking Newgrange-style spirals arranged in equilateral triangle
    spirals = []
    for k in range(3):
        ang = math.radians(-90 + k * 120)
        scx = cx + 62 * math.cos(ang)
        scy = cy + 62 * math.sin(ang)
        d = spiral_path(scx, scy, ang + math.pi, turns=2.55, r_max=56.0)
        # Carved megalithic relief shadow + highlight + dark incised groove
        spirals.append(
            f'<circle cx="{scx:.1f}" cy="{scy:.1f}" r="58" fill="{MALACHITE}" fill-opacity="0.16" stroke="{INK_SOFT}" stroke-width="0.7" stroke-dasharray="2,3"/>'
            f'<path d="{d}" fill="none" stroke="{PAPER_LIGHT}" stroke-width="6.4" stroke-linecap="round" stroke-opacity="0.62" transform="translate(-1.5,-1.5)"/>'
            f'<path d="{d}" fill="none" stroke="{INK}" stroke-width="4.2" stroke-linecap="round"/>'
            f'<path d="{d}" fill="none" stroke="{OCHRE_LIGHT}" stroke-width="1.3" stroke-linecap="round" stroke-opacity="0.72"/>'
        )

    # Interlaced Insular knotwork medallions around the outer ring
    ring_dots = []
    for i in range(24):
        a = math.radians(i * 15)
        dx = cx + 164 * math.cos(a)
        dy = cy + 164 * math.sin(a)
        ring_dots.append(f'<circle cx="{dx:.1f}" cy="{dy:.1f}" r="3.4" fill="{OCHRE}" fill-opacity="0.65" stroke="{INK}" stroke-width="0.75"/>')

    body = f"""
  <g clip-path="url(#innerClip)">
    <!-- Weathered Megalithic Stone-Rubbing Substrate -->
    <rect x="34" y="34" width="412" height="572" fill="url(#stoneGrad)" fill-opacity="0.58"/>
    <rect x="34" y="34" width="412" height="572" fill="url(#stippleDense)" opacity="0.48"/>

    <!-- Standing Megalithic Kerbstone Slab -->
    <g filter="url(#woodcut)">
      <path d="M56,112 C62,72 138,56 240,56 C342,56 418,72 424,112 L428,512 C424,548 354,562 240,562 C126,562 56,548 52,512 Z"
            fill="{PAPER_WARM}" fill-opacity="0.62" stroke="{INK}" stroke-width="1.65"/>
      <path d="M56,112 C62,72 138,56 240,56 C342,56 418,72 424,112 L428,512 C424,548 354,562 240,562 C126,562 56,548 52,512 Z"
            fill="url(#crosshatch)" opacity="0.28"/>
      <!-- Mossy malachite weathering washes -->
      <ellipse cx="114" cy="144" rx="46" ry="26" fill="{MALACHITE}" fill-opacity="0.22"/>
      <ellipse cx="366" cy="472" rx="52" ry="30" fill="{MALACHITE}" fill-opacity="0.24"/>
    </g>

    <!-- Carved Triple-Spiral Triskele Medallion -->
    <g filter="url(#burin)">
      <circle cx="{cx}" cy="{cy}" r="174" fill="none" stroke="{INK}" stroke-width="1.65"/>
      <circle cx="{cx}" cy="{cy}" r="154" fill="{PAPER_LIGHT}" fill-opacity="0.48" stroke="{INK}" stroke-width="1.35"/>
      {"".join(ring_dots)}
      <!-- Subtle geometric connecting arcs -->
      <circle cx="{cx}" cy="{cy}" r="134" fill="url(#stipple)" opacity="0.45" stroke="{INK}" stroke-width="0.7"/>
      {"".join(spirals)}
      <!-- Central triquetra keystone -->
      <circle cx="{cx}" cy="{cy}" r="11" fill="{OCHRE}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.1"/>
      <circle cx="{cx}" cy="{cy}" r="3.5" fill="{INK}"/>
    </g>

    <text x="240" y="544" text-anchor="middle" font-family="FreeSerif, serif" font-size="10.5" font-style="italic" letter-spacing="1.4" fill="{INK_SOFT}">Brú na Bóinne · Megalithic Triple Spiral Relief</text>
  </g>
  {plate_border("celtic", "TRISKELE · TRIPLE SPIRAL", "PLATE XXIV")}
"""
    return wrap_svg(body, seed=124)


# ---------------------------------------------------------------------------
# Registry of All 24 Batch-01 Cards + Clean Metadata
# ---------------------------------------------------------------------------

CARDS: List[Tuple[str, Tuple[int, int], Callable[[], str], str, str]] = [
    # Group A (8 cards, 480x640)
    ("ea-gohei", (480, 640), gen_ea_gohei, "Gohei — Edo Woodblock Sacred Shinto Staff Plate", "Archival Engraving Studio — Batch 01"),
    ("india-chakra", (480, 640), gen_india_chakra, "Chakra Mandala — Tantric Subtle-Body Lotus Manuscript Plate", "Archival Engraving Studio — Batch 01"),
    ("alch-putrefactio", (480, 640), gen_alch_putrefactio, "Putrefactio — Rosarium Nigredo Copperplate Engraving", "Archival Engraving Studio — Batch 01"),
    ("tao-caoguojiu", (480, 640), gen_tao_caoguojiu, "Cao Guojiu — Ming Woodblock Immortal with Jade Castanets", "Archival Engraving Studio — Batch 01"),
    ("slav-firebird", (480, 640), gen_slav_firebird, "Zhar-Ptitsa — Bilibin-Style Illuminated Firebird Plate", "Archival Engraving Studio — Batch 01"),
    ("folk-pentagram", (480, 640), gen_folk_pentagram, "Pentaculum — Renaissance Grimoire Interlaced Pentacle Plate", "Archival Engraving Studio — Batch 01"),
    ("india-om", (480, 640), gen_india_om, "Pranava Om — Carved Temple Lotus Arch Relief Plate", "Archival Engraving Studio — Batch 01"),
    ("ea-kagura", (480, 640), gen_ea_kagura, "Kagura Suzu — Edo Woodblock Bell-Tree & Ritual Fan Plate", "Archival Engraving Studio — Batch 01"),
    # Group B (3 Goetia seals, 450x450)
    ("decarabia", (450, 450), gen_decarabia, "69-Decarabia — Archival Goetic Circular Seal Plate", "Archival Engraving Studio — Batch 01"),
    ("alloces", (450, 450), gen_alloces, "52-Alloces — Archival Goetic Circular Seal Plate", "Archival Engraving Studio — Batch 01"),
    ("marbas", (450, 450), gen_marbas, "05-Marbas — Archival Goetic Circular Seal Plate", "Archival Engraving Studio — Batch 01"),
    # Group C (13 cards, 480x640)
    ("mes-shamash", (480, 640), gen_mes_shamash, "Shamash Enthroned — Sippar Tablet Archaeological Engraving", "Archival Engraving Studio — Batch 01"),
    ("mes-tablet", (480, 640), gen_mes_tablet, "Tabula Cuneiformis — Archaeological Clay Tablet Copperplate", "Archival Engraving Studio — Batch 01"),
    ("mes-marduk", (480, 640), gen_mes_marduk, "Marduk — Babylonian Relief Engraving with Marru & Mushhushshu", "Archival Engraving Studio — Batch 01"),
    ("mes-enkidu", (480, 640), gen_mes_enkidu, "Enkidu — Unrolled Cylinder-Seal Frieze Engraving", "Archival Engraving Studio — Batch 01"),
    ("mes-inanna", (480, 640), gen_mes_inanna, "Inanna / Ishtar — Winged Goddess & Lion Engraved Plate", "Archival Engraving Studio — Batch 01"),
    ("mes-cylinder-seal", (480, 640), gen_mes_cylinder_seal, "Cylinder Seal — Lapis Lazuli Seal & Unrolled Frieze Plate", "Archival Engraving Studio — Batch 01"),
    ("mes-cuneiform", (480, 640), gen_mes_cuneiform, "Scriptio Cuneiformis — Antiquarian Archaic Wedge-Script Plate", "Archival Engraving Studio — Batch 01"),
    ("meso-tzompantli", (480, 640), gen_meso_tzompantli, "Tzompantli — Colonial Codex Ceremonial Rack Engraved Plate", "Archival Engraving Studio — Batch 01"),
    ("celt-morrigan", (480, 640), gen_celt_morrigan, "The Morrigan — Insular Woodcut War-Goddess & Three Ravens", "Archival Engraving Studio — Batch 01"),
    ("india-durga", (480, 640), gen_india_durga, "Durga Mahishasuramardini — Classical Pahari Archival Plate", "Archival Engraving Studio — Batch 01"),
    ("ea-shimenawa", (480, 640), gen_ea_shimenawa, "Shimenawa — Edo Woodblock Sacred Rope & Wedded Rocks Plate", "Archival Engraving Studio — Batch 01"),
    ("ea-torii", (480, 640), gen_ea_torii, "Torii — Ukiyo-e Vermilion Shrine Gate & Mountain Mist Plate", "Archival Engraving Studio — Batch 01"),
    ("celt-triskele", (480, 640), gen_celt_triskele, "Triskele — Megalithic Triple-Spiral Stone-Rubbing Plate", "Archival Engraving Studio — Batch 01"),
]


# ---------------------------------------------------------------------------
# Rendering, Archival Paper Finishing, WebP Encoding, QA & Contact Sheet
# ---------------------------------------------------------------------------

def apply_archival_paper_finish(im: Image.Image, is_goetia: bool, seed: int) -> Image.Image:
    """Adds procedural cotton-rag fiber grain, gentle foxing, and subtle warm vignette (for 480x640 plates)."""
    w, h = im.size
    rng = random.Random(seed)
    px = im.load()

    if is_goetia:
        # Subtle archival cream paper micro-grain ONLY (no dark corner vignette, matches aim/amdusias)
        for y in range(h):
            for x in range(w):
                r, g, b = px[x, y]
                if r > 200 and g > 190 and b > 165:
                    n = rng.randint(-5, 5)
                    # Gentle horizontal laid-paper watermark cadence
                    laid = 2 if (y % 7 == 0) else 0
                    nr = max(0, min(255, r + n + laid))
                    ng = max(0, min(255, g + n + laid))
                    nb = max(0, min(255, b + int(n * 1.1) + laid))
                    px[x, y] = (nr, ng, nb)
        return im

    # Full archival cotton-rag finish for 480x640 plates
    cx, cy = w * 0.5, h * 0.48
    max_d = math.hypot(cx, cy)
    for y in range(h):
        dy = (y - cy) / max_d
        laid = 2 if (y % 6 == 0) else (-1 if y % 6 == 3 else 0)
        for x in range(w):
            dx = (x - cx) / max_d
            dist = math.hypot(dx, dy)
            # Subtle warm edge vignette
            vig = int(-18.0 * max(0.0, dist - 0.52) ** 1.7)
            grain = rng.randint(-6, 6) + laid
            r, g, b = px[x, y]
            px[x, y] = (
                max(0, min(255, r + grain + vig)),
                max(0, min(255, g + grain + int(vig * 1.1))),
                max(0, min(255, b + int(grain * 1.05) + int(vig * 1.35))),
            )

    # Gentle organic foxing specks (muted sepia/ochre micro-spots)
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    for _ in range(42):
        fx = rng.randint(18, w - 18)
        fy = rng.randint(18, h - 18)
        fr = rng.uniform(0.8, 2.6)
        alpha = rng.randint(12, 30)
        draw.ellipse((fx - fr, fy - fr, fx + fr, fy + fr), fill=(122, 86, 48, alpha))
    return Image.alpha_composite(im.convert("RGBA"), overlay).convert("RGB")


def save_webp_under_budget(im: Image.Image, out_path: Path, max_bytes: int = 55 * 1024) -> int:
    for q in (88, 84, 80, 76, 72, 68, 62):
        im.save(out_path, format="WEBP", quality=q, method=6)
        sz = out_path.stat().st_size
        if sz <= max_bytes:
            return sz
    return out_path.stat().st_size


def render_one(card_entry: Tuple[str, Tuple[int, int], Callable[[], str], str, str], tmp_root: Path, idx: int) -> Tuple[str, int]:
    card_id, (w, h), gen_fn, _, _ = card_entry
    is_goetia = (w, h) == (450, 450)
    svg_text = gen_fn()
    work_dir = tmp_root / card_id
    work_dir.mkdir(parents=True, exist_ok=True)
    html_path = work_dir / "plate.html"
    png_path = work_dir / "raw.png"
    profile_dir = work_dir / "chrome_profile"

    html_path.write_text(
        f"<!doctype html><html><head><meta charset='utf-8'>"
        f"<style>html,body{{margin:0;padding:0;width:{w*2}px;height:{h*2}px;overflow:hidden;background:transparent;}}"
        f"svg{{display:block;width:{w*2}px;height:{h*2}px;}}</style></head>"
        f"<body>{svg_text}</body></html>",
        encoding="utf-8",
    )

    cmd = [
        CHROME_BIN,
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--hide-scrollbars",
        f"--user-data-dir={profile_dir}",
        f"--window-size={w*2},{h*2}",
        f"--screenshot={png_path}",
        html_path.as_uri(),
    ]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0 or not png_path.exists():
        raise RuntimeError(f"Chrome failed for {card_id}: {res.stderr.decode(errors='ignore')[:400]}")

    raw = Image.open(png_path).convert("RGB")
    if raw.size != (w * 2, h * 2):
        raw = raw.crop((0, 0, w * 2, h * 2))
    im = raw.resize((w, h), Image.Resampling.LANCZOS)
    im = apply_archival_paper_finish(im, is_goetia=is_goetia, seed=900 + idx)

    out_path = CARDS_DIR / f"{card_id}.webp"
    sz = save_webp_under_budget(im, out_path)
    return card_id, sz


def compute_dhash(im: Image.Image) -> int:
    small = im.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    bits = 0
    for y in range(8):
        for x in range(8):
            bits = (bits << 1) | (1 if small.getpixel((x, y)) > small.getpixel((x + 1, y)) else 0)
    return bits


def hamming(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def run_qa(target_ids: List[str]) -> bool:
    print("\n=== Quantitative QA (Batch 01 — 24 cards) ===")
    all_hashes: Dict[str, int] = {}
    for p in sorted(CARDS_DIR.glob("*.webp")):
        try:
            with Image.open(p) as im:
                all_hashes[p.stem] = compute_dhash(im)
        except Exception:
            pass

    expected_dims = {cid: dims for cid, dims, _, _, _ in CARDS}
    ok = True
    for cid in target_ids:
        p = CARDS_DIR / f"{cid}.webp"
        sz = p.stat().st_size
        im = Image.open(p)
        dims = im.size
        gray = im.convert("L")
        hist = gray.histogram()
        total = sum(hist)
        ent = -sum((c / total) * math.log2(c / total) for c in hist if c > 0)
        std = ImageStat.Stat(gray).stddev[0]
        vals = sorted(gray.tobytes())
        p05 = vals[int(0.05 * len(vals))]
        p95 = vals[int(0.95 * len(vals))]
        span = p95 - p05

        h_self = all_hashes[cid]
        min_dist = 64
        nearest = ""
        for other_id, h_other in all_hashes.items():
            if other_id == cid:
                continue
            d = hamming(h_self, h_other)
            if d < min_dist:
                min_dist = d
                nearest = other_id

        checks = [
            sz <= 55 * 1024,
            dims == expected_dims[cid],
            ent >= 4.0,
            std >= 35.0,
            span >= 100,
            min_dist > 8,
        ]
        status = "PASS" if all(checks) else "FAIL"
        if status == "FAIL":
            ok = False
        print(
            f"  [{status}] {cid:18s} {dims[0]}x{dims[1]}  {sz/1024:5.1f}KB  "
            f"ent={ent:4.2f}  std={std:5.1f}  p95-p05={span:3d}  min_dHash={min_dist:2d} (vs {nearest})"
        )
    print(f"\nQA Result: {'ALL 24 PASSED' if ok else 'FAILURES DETECTED'}")
    return ok


def build_contact_sheet(out_path: Path) -> None:
    cols, rows = 6, 4
    cell_w, cell_h = 240, 344
    pad = 12
    sheet = Image.new("RGB", (cols * (cell_w + pad) + pad, rows * (cell_h + pad) + pad), (32, 26, 22))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 13)
    except Exception:
        font = ImageFont.load_default()

    for idx, (cid, _, _, _, _) in enumerate(CARDS):
        r, c = divmod(idx, cols)
        x0 = pad + c * (cell_w + pad)
        y0 = pad + r * (cell_h + pad)
        im = Image.open(CARDS_DIR / f"{cid}.webp").convert("RGB")
        im.thumbnail((cell_w, 320), Image.Resampling.LANCZOS)
        ox = x0 + (cell_w - im.width) // 2
        oy = y0 + (320 - im.height) // 2
        sheet.paste(im, (ox, oy))
        draw.text((x0 + 4, y0 + 324), f"{idx+1:02d}. {cid}", fill=(240, 230, 206), font=font)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="PNG")
    print(f"Contact sheet written to {out_path} ({sheet.size[0]}x{sheet.size[1]})")


def write_manifest() -> None:
    MANIFEST_OUT.parent.mkdir(parents=True, exist_ok=True)
    data = {}
    for cid, _, _, title, artist in sorted(CARDS, key=lambda x: x[0]):
        data[cid] = {
            "file": f"img/cards/{cid}.webp",
            "thumb": f"img/thumbs/{cid}.webp",
            "title": title,
            "artist": artist,
            "license": "CC0 / Original Archival Plate",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "v": 3,
        }
    MANIFEST_OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Manifest written to {MANIFEST_OUT} ({len(data)} entries)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Art Fix Batch 01 (24 critical cards)")
    parser.add_argument("--qa", action="store_true", help="Run full quantitative QA after rendering")
    parser.add_argument("--contact-sheet", type=str, default="", help="Export 6x4 contact sheet PNG")
    parser.add_argument("--only", type=str, default="", help="Comma-separated subset of card IDs to render")
    args = parser.parse_args()

    selected = CARDS
    if args.only:
        want = {s.strip() for s in args.only.split(",") if s.strip()}
        selected = [c for c in CARDS if c[0] in want]

    tmp_root = Path(tempfile.mkdtemp(prefix="batch01_render_"))
    try:
        print(f"Rendering {len(selected)} archival plates via headless Chrome (2x supersampling)...")
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
            futs = [ex.submit(render_one, card, tmp_root, i) for i, card in enumerate(selected)]
            for fut in concurrent.futures.as_completed(futs):
                cid, sz = fut.result()
                print(f"  rendered {cid:18s} -> {sz/1024:5.1f} KB")
    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)

    write_manifest()

    if args.contact_sheet:
        build_contact_sheet(Path(args.contact_sheet))

    if args.qa:
        if not run_qa([c[0] for c in CARDS]):
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
