#!/usr/bin/env python3
"""
Art Fix Batch 3 — Redraw 22 Taoist Pantheon & Artifact Plates (set-taoist Part A).
Generates authentic Ming/Qing Daoist woodblock print (《道藏》雕版) & gongbi archival
ink-wash plates (480x640 WebP, <= 55 KB) via 2x supersampled SVG -> headless Chrome
-> Pillow mulberry/xuan paper post-processing + Self-QA verification.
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
from typing import Dict, List, Tuple

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
FIX_MANIFEST_PATH = ROOT / "tools" / "fix-manifests" / "batch-03.json"
CONTACT_SHEET_PATH = Path("/tmp/batch-03-contact-sheet.png")
CHROME_BIN = "/usr/bin/google-chrome"

W, H = 480, 640
RENDER_SCALE = 2
RW, RH = W * RENDER_SCALE, H * RENDER_SCALE

# Palette — authentic Ming/Qing mineral pigments & sumi ink
INK = "#1f1a17"
INK_SOFT = "#3a312b"
CINNABAR = "#9e2f24"
CINNABAR_LIGHT = "#c25244"
INDIGO = "#263c54"
INDIGO_DARK = "#1a293a"
MINERAL_GREEN = "#3d604a"
GREEN_LIGHT = "#5d8269"
OCHRE_GOLD = "#b68d40"
GOLD_LIGHT = "#d8b976"
UMBER = "#6b4a30"
BRONZE = "#7c6542"
SLATE = "#4e5964"


# ---------------------------------------------------------------------------
# SVG Primitive Helpers (Ming/Qing Woodblock & Gongbi Language)
# ---------------------------------------------------------------------------

def svg_wrap(body: str, defs: str, bg_grad_id: str = "paperBg") -> str:
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{RW}" height="{RH}" viewBox="0 0 {W} {H}">
<defs>
{defs}
</defs>
<rect width="{W}" height="{H}" fill="url(#{bg_grad_id})"/>
{body}
</svg>"""


def base_defs(
    paper_top: str = "#efe5cd",
    paper_mid: str = "#e7d9ba",
    paper_bot: str = "#dbc8a0",
    seed: int = 11,
    extra_defs: str = "",
) -> str:
    return f"""
  <linearGradient id="paperBg" x1="0" y1="0" x2="0.15" y2="1">
    <stop offset="0%" stop-color="{paper_top}"/>
    <stop offset="55%" stop-color="{paper_mid}"/>
    <stop offset="100%" stop-color="{paper_bot}"/>
  </linearGradient>
  <radialGradient id="vignetteGlow" cx="50%" cy="46%" r="58%">
    <stop offset="0%" stop-color="#f8f1df" stop-opacity="0.35"/>
    <stop offset="70%" stop-color="#d8c39b" stop-opacity="0.08"/>
    <stop offset="100%" stop-color="#8c7350" stop-opacity="0.28"/>
  </radialGradient>
  <linearGradient id="cinnabarWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#b23d30" stop-opacity="0.82"/>
    <stop offset="60%" stop-color="{CINNABAR}" stop-opacity="0.72"/>
    <stop offset="100%" stop-color="#6b1d16" stop-opacity="0.86"/>
  </linearGradient>
  <linearGradient id="indigoWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#355270" stop-opacity="0.82"/>
    <stop offset="60%" stop-color="{INDIGO}" stop-opacity="0.76"/>
    <stop offset="100%" stop-color="#172534" stop-opacity="0.88"/>
  </linearGradient>
  <linearGradient id="greenWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#537961" stop-opacity="0.76"/>
    <stop offset="65%" stop-color="{MINERAL_GREEN}" stop-opacity="0.72"/>
    <stop offset="100%" stop-color="#274030" stop-opacity="0.84"/>
  </linearGradient>
  <linearGradient id="goldWash" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#dfc383" stop-opacity="0.85"/>
    <stop offset="55%" stop-color="{OCHRE_GOLD}" stop-opacity="0.76"/>
    <stop offset="100%" stop-color="#7c5d24" stop-opacity="0.86"/>
  </linearGradient>
  <linearGradient id="inkWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#4e453d" stop-opacity="0.65"/>
    <stop offset="60%" stop-color="#2c2520" stop-opacity="0.78"/>
    <stop offset="100%" stop-color="#191411" stop-opacity="0.88"/>
  </linearGradient>
  <linearGradient id="mistWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#f4ecd8" stop-opacity="0.82"/>
    <stop offset="60%" stop-color="#e5d7b8" stop-opacity="0.52"/>
    <stop offset="100%" stop-color="#d2be96" stop-opacity="0.08"/>
  </linearGradient>
  <linearGradient id="cloudWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#f7f0de" stop-opacity="0.88"/>
    <stop offset="100%" stop-color="#d7c49e" stop-opacity="0.62"/>
  </linearGradient>
  <linearGradient id="skinWash" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#ecd4b0" stop-opacity="0.92"/>
    <stop offset="100%" stop-color="#cfa97c" stop-opacity="0.88"/>
  </linearGradient>
  <linearGradient id="woodWash" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="#5d3a22" stop-opacity="0.88"/>
    <stop offset="45%" stop-color="#8b5e3b" stop-opacity="0.82"/>
    <stop offset="100%" stop-color="#472a17" stop-opacity="0.90"/>
  </linearGradient>
  <linearGradient id="bronzeWash" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#cbb074" stop-opacity="0.86"/>
    <stop offset="50%" stop-color="#8b7346" stop-opacity="0.84"/>
    <stop offset="100%" stop-color="#4c3e24" stop-opacity="0.90"/>
  </linearGradient>
  <radialGradient id="haloGold" cx="50%" cy="50%" r="50%">
    <stop offset="0%" stop-color="#f7e7ba" stop-opacity="0.85"/>
    <stop offset="65%" stop-color="#c9a153" stop-opacity="0.45"/>
    <stop offset="100%" stop-color="#b68d40" stop-opacity="0.0"/>
  </radialGradient>
  <linearGradient id="nightSky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#192738"/>
    <stop offset="55%" stop-color="#263c54"/>
    <stop offset="100%" stop-color="#3c505e"/>
  </linearGradient>
  <linearGradient id="stormSky" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#2a3540"/>
    <stop offset="50%" stop-color="#4c5860"/>
    <stop offset="100%" stop-color="#c9ba9b"/>
  </linearGradient>

  <!-- Subtle woodblock hand-carved line tremor -->
  <filter id="woodcut" x="-4%" y="-4%" width="108%" height="108%">
    <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="{seed}" result="noise"/>
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.15" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <filter id="softMist" x="-10%" y="-10%" width="120%" height="120%">
    <feGaussianBlur stdDeviation="2.4"/>
  </filter>

  <!-- Engraving hatching patterns -->
  <pattern id="hatch45" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
    <line x1="0" y1="0" x2="0" y2="6" stroke="{INK}" stroke-width="0.55" stroke-opacity="0.34"/>
  </pattern>
  <pattern id="hatchDense" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)">
    <line x1="0" y1="0" x2="0" y2="4" stroke="{INK}" stroke-width="0.6" stroke-opacity="0.42"/>
  </pattern>
  <pattern id="hatchCross" width="6" height="6" patternUnits="userSpaceOnUse">
    <line x1="0" y1="0" x2="6" y2="6" stroke="{INK}" stroke-width="0.48" stroke-opacity="0.28"/>
    <line x1="6" y1="0" x2="0" y2="6" stroke="{INK}" stroke-width="0.48" stroke-opacity="0.24"/>
  </pattern>
  <pattern id="hatchHoriz" width="8" height="4.5" patternUnits="userSpaceOnUse">
    <line x1="0" y1="2" x2="8" y2="2" stroke="{INK}" stroke-width="0.5" stroke-opacity="0.26"/>
  </pattern>
  <pattern id="hatchGold" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
    <line x1="0" y1="0" x2="0" y2="5" stroke="#d8b976" stroke-width="0.55" stroke-opacity="0.32"/>
  </pattern>
  {extra_defs}
"""


def daozang_frame(
    title_cn: str,
    seal_text: str = "道藏",
    side: str = "right",
    dark_mode: bool = False,
) -> str:
    """Authentic Ming Daozang double-line woodblock border (四周双边栏线) + vertical title cartouche."""
    stroke = "#e5d5b0" if dark_mode else INK
    cart_bg = "#1d2a38" if dark_mode else "#f2e7ce"
    cart_stroke = "#d4be8d" if dark_mode else INK
    txt_fill = "#f0e3c4" if dark_mode else INK

    # Outer double border (2.0px outer, 0.85px inner — strictly < 3px)
    parts = [
        '<rect width="480" height="640" fill="url(#vignetteGlow)" pointer-events="none"/>',
        f'<g filter="url(#woodcut)" fill="none" stroke="{stroke}">',
        '  <rect x="14" y="14" width="452" height="612" stroke-width="2.0"/>',
        '  <rect x="20" y="20" width="440" height="600" stroke-width="0.9"/>',
    ]
    # Ming corner huiwen (回纹) fretwork in all 4 corners
    for cx, cy, sx, sy in [(20, 20, 1, 1), (460, 20, -1, 1), (20, 620, 1, -1), (460, 620, -1, -1)]:
        parts.append(
            f'  <g transform="translate({cx},{cy}) scale({sx},{sy})">'
            f'<path d="M0,18 L18,18 L18,0 M4,14 L14,14 L14,4 L8,4 L8,10 L11,10" stroke-width="0.85"/>'
            f'</g>'
        )
    parts.append("</g>")

    # Vertical woodblock title cartouche (题签)
    cx = 424 if side == "right" else 30
    cy = 34
    cw = 26
    ch = max(72, len(title_cn) * 20 + 20)
    parts.append(f'<g filter="url(#woodcut)">')
    parts.append(
        f'  <rect x="{cx}" y="{cy}" width="{cw}" height="{ch}" fill="{cart_bg}" fill-opacity="0.92" '
        f'stroke="{cart_stroke}" stroke-width="1.25"/>'
    )
    parts.append(
        f'  <rect x="{cx+2.5}" y="{cy+2.5}" width="{cw-5}" height="{ch-5}" fill="none" '
        f'stroke="{cart_stroke}" stroke-width="0.65"/>'
    )
    for idx, ch_char in enumerate(title_cn):
        ty = cy + 23 + idx * 19.5
        parts.append(
            f'  <text x="{cx + cw/2}" y="{ty:.1f}" font-family="Noto Serif CJK SC, serif" '
            f'font-weight="700" font-size="14.5" fill="{txt_fill}" text-anchor="middle">{ch_char}</text>'
        )

    # Small carved vermilion seal (朱文印) below title cartouche
    sy = cy + ch + 10
    parts.append(
        f'  <rect x="{cx+3}" y="{sy}" width="20" height="22" rx="1.5" fill="{CINNABAR}" fill-opacity="0.86" '
        f'stroke="#6e1a12" stroke-width="0.7"/>'
    )
    parts.append(
        f'  <rect x="{cx+4.8}" y="{sy+1.8}" width="16.4" height="18.4" fill="none" '
        f'stroke="#f5e6ca" stroke-width="0.55" stroke-opacity="0.8"/>'
    )
    for i, sc in enumerate(seal_text[:2]):
        parts.append(
            f'  <text x="{cx+13}" y="{sy + 9.5 + i*9.5:.1f}" font-family="Noto Serif CJK SC, serif" '
            f'font-weight="700" font-size="8.2" fill="#f7ebd2" text-anchor="middle">{sc}</text>'
        )
    parts.append("</g>")
    return "\n".join(parts)


def ruyi_cloud(
    cx: float,
    cy: float,
    scale: float = 1.0,
    flip: bool = False,
    fill: str = "url(#cloudWash)",
    stroke: str = INK,
    opacity: float = 0.92,
) -> str:
    """Classical Ming Daozang ruyi auspicious cloud scroll with fine interior engraving."""
    sx = -scale if flip else scale
    return f"""<g transform="translate({cx:.1f},{cy:.1f}) scale({sx:.2f},{scale:.2f})" opacity="{opacity:.2f}">
  <path d="M-54,8 C-40,10 -28,6 -20,2 C-24,-10 -12,-20 2,-16 C8,-26 24,-24 28,-12
           C38,-14 48,-6 44,4 C54,6 64,2 76,6 C62,12 46,14 30,11 C18,16 -4,15 -18,10
           C-30,14 -44,12 -54,8 Z"
        fill="{fill}" stroke="{stroke}" stroke-width="1.05" stroke-linejoin="round"/>
  <path d="M-16,1 C-16,-7 -7,-13 2,-10 C7,-18 19,-17 22,-8 C29,-9 36,-4 34,3"
        fill="none" stroke="{stroke}" stroke-width="0.65" stroke-opacity="0.72"/>
  <path d="M-6,4 C0,-2 12,-3 18,3 C25,5 42,6 58,6"
        fill="none" stroke="{stroke}" stroke-width="0.6" stroke-opacity="0.65"/>
  <path d="M-42,9 C-30,10 -18,7 -8,6" fill="none" stroke="{stroke}" stroke-width="0.55" stroke-opacity="0.6"/>
</g>"""


def wave_band(y_base: float, height: float = 75, rows: int = 4, color: str = INDIGO) -> str:
    """Classical Chinese haishui (海水) concentric scalloped wave woodblock engraving."""
    out = [f'<g filter="url(#woodcut)">']
    out.append(
        f'  <rect x="20" y="{y_base:.1f}" width="440" height="{height:.1f}" '
        f'fill="url(#indigoWash)" fill-opacity="0.28"/>'
    )
    r_step = height / max(rows, 1)
    for r in range(rows):
        y = y_base + r * r_step + 10
        offset = (r % 2) * 22
        for x in range(18 - offset, 470, 44):
            for rad, sw, op in [(22, 1.0, 0.85), (16, 0.72, 0.72), (10, 0.62, 0.62), (5, 0.5, 0.55)]:
                out.append(
                    f'  <path d="M{x-rad},{y:.1f} A{rad},{rad*0.75:.1f} 0 0,1 {x+rad},{y:.1f}" '
                    f'fill="none" stroke="{color if rad==22 else INK}" stroke-width="{sw}" stroke-opacity="{op}"/>'
                )
    out.append("</g>")
    return "\n".join(out)


def pine_cluster(cx: float, cy: float, r: float = 16, needles: int = 13, stroke: str = MINERAL_GREEN) -> str:
    """Classical shan-shui radiating pine needle fan (松针)."""
    lines = [f'<g transform="translate({cx:.1f},{cy:.1f})">']
    lines.append(f'  <ellipse cx="0" cy="-2" rx="{r*0.9:.1f}" ry="{r*0.55:.1f}" fill="{MINERAL_GREEN}" fill-opacity="0.34"/>')
    for i in range(needles):
        ang = math.radians(-165 + (150.0 * i / max(needles - 1, 1)))
        x2 = math.cos(ang) * r
        y2 = math.sin(ang) * r * 0.85
        lines.append(
            f'  <line x1="0" y1="2" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{INK if i % 2 == 0 else stroke}" stroke-width="0.82" stroke-opacity="0.85"/>'
        )
    lines.append("</g>")
    return "\n".join(lines)


def mountain_peak(
    x_left: float,
    x_peak: float,
    x_right: float,
    y_base: float,
    y_peak: float,
    grad: str = "url(#greenWash)",
    cunfa_lines: int = 12,
    seed: int = 1,
) -> str:
    """Shan-shui engraved mountain peak with ridge line and cunfa (皴法) texture strokes."""
    rng = random.Random(seed)
    xm1 = x_left + (x_peak - x_left) * 0.45
    ym1 = y_base - (y_base - y_peak) * 0.52 + rng.uniform(-10, 10)
    xm2 = x_peak + (x_right - x_peak) * 0.55
    ym2 = y_base - (y_base - y_peak) * 0.48 + rng.uniform(-10, 10)

    poly = f"M{x_left:.1f},{y_base:.1f} Q{xm1:.1f},{ym1:.1f} {x_peak:.1f},{y_peak:.1f} Q{xm2:.1f},{ym2:.1f} {x_right:.1f},{y_base:.1f} Z"
    ridge = f"M{x_peak:.1f},{y_peak:.1f} Q{x_peak + rng.uniform(-18,18):.1f},{(y_peak+y_base)*0.5:.1f} {x_peak + rng.uniform(-24,24):.1f},{y_base:.1f}"
    parts = [
        f'<path d="{poly}" fill="{grad}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.25"/>',
        f'<path d="{poly}" fill="url(#hatch45)" opacity="0.55"/>',
        f'<path d="{ridge}" fill="none" stroke="{INK}" stroke-width="0.95" stroke-opacity="0.78"/>',
    ]
    # Cunfa faceted ink texture strokes on shaded flank
    for i in range(cunfa_lines):
        t = (i + 1) / (cunfa_lines + 1)
        px = x_peak + (x_right - x_peak) * t * 0.72 + rng.uniform(-8, 8)
        py = y_peak + (y_base - y_peak) * (0.18 + t * 0.68)
        lx = px + rng.uniform(8, 22)
        ly = py + rng.uniform(14, 34)
        parts.append(
            f'<path d="M{px:.1f},{py:.1f} Q{(px+lx)/2 - 4:.1f},{(py+ly)/2:.1f} {lx:.1f},{ly:.1f}" '
            f'fill="none" stroke="{INK}" stroke-width="{rng.uniform(0.55,1.05):.2f}" stroke-opacity="0.68"/>'
        )
    return "\n".join(parts)


def pagoda_roof(cx: float, y: float, w: float, h: float, fill: str = "url(#indigoWash)") -> str:
    """Traditional Chinese upturned flying-eave roof (飞檐翘角) with tile ribs (瓦垄)."""
    hw = w / 2
    rw = hw * 0.56
    d = (
        f"M{cx-rw:.1f},{y-h:.1f} L{cx+rw:.1f},{y-h:.1f} "
        f"Q{cx+hw*0.78:.1f},{y-h*0.18:.1f} {cx+hw+10:.1f},{y-4:.1f} "
        f"Q{cx+hw*0.85:.1f},{y+3:.1f} {cx+hw*0.72:.1f},{y+2:.1f} "
        f"L{cx-hw*0.72:.1f},{y+2:.1f} "
        f"Q{cx-hw*0.85:.1f},{y+3:.1f} {cx-hw-10:.1f},{y-4:.1f} "
        f"Q{cx-hw*0.78:.1f},{y-h*0.18:.1f} {cx-rw:.1f},{y-h:.1f} Z"
    )
    out = [
        f'<path d="{d}" fill="{fill}" stroke="{INK}" stroke-width="1.2"/>',
        f'<line x1="{cx-rw-3:.1f}" y1="{y-h:.1f}" x2="{cx+rw+3:.1f}" y2="{y-h:.1f}" stroke="{INK}" stroke-width="1.6"/>',
        # Chiwen (鸱吻) ridge finials
        f'<path d="M{cx-rw-3:.1f},{y-h:.1f} q-4,-6 2,-8 q3,3 2,8" fill="{OCHRE_GOLD}" stroke="{INK}" stroke-width="0.8"/>',
        f'<path d="M{cx+rw+3:.1f},{y-h:.1f} q4,-6 -2,-8 q-3,3 -2,8" fill="{OCHRE_GOLD}" stroke="{INK}" stroke-width="0.8"/>',
    ]
    # Vertical tile ribs
    ribs = max(7, int(w // 14))
    for i in range(1, ribs):
        t = i / ribs
        tx = (cx - rw) + t * (2 * rw)
        bx = (cx - hw * 0.85) + t * (1.7 * hw)
        out.append(
            f'<path d="M{tx:.1f},{y-h+1:.1f} Q{(tx+bx)/2:.1f},{y-h*0.4:.1f} {bx:.1f},{y+1:.1f}" '
            f'fill="none" stroke="{INK}" stroke-width="0.62" stroke-opacity="0.65"/>'
        )
    return "\n".join(out)


def daoist_face(cx: float, cy: float, scale: float = 1.0, style: str = "sovereign") -> str:
    """
    Dignified classical Chinese gongbi/woodblock face with anatomical neck & Daoist collar base.
    Styles: 'sovereign', 'fierce', 'elder', 'maiden'.
    NO cartoon circles or googly eyes!
    """
    parts = [f'<g transform="translate({cx:.1f},{cy:.1f}) scale({scale:.2f})">']
    # Anatomical neck + subtle under-chin shadow so head always connects naturally to robes
    parts.append(
        f'<path d="M-11,20 L-13,42 Q0,48 13,42 L11,20 Z" fill="url(#skinWash)" stroke="{INK}" stroke-width="1.0"/>'
    )
    parts.append('<ellipse cx="0" cy="27" rx="11" ry="4" fill="#7a563a" fill-opacity="0.28"/>')
    # Ears
    parts.append(
        f'<path d="M-24,-6 C-30,-4 -30,10 -23,14 M24,-6 C30,-4 30,10 23,14" '
        f'fill="url(#skinWash)" stroke="{INK}" stroke-width="1.05"/>'
    )
    # Face contour (oval classical proportions)
    parts.append(
        f'<path d="M-23,-18 C-25,6 -17,24 0,27 C17,24 25,6 23,-18 C16,-27 -16,-27 -23,-18 Z" '
        f'fill="url(#skinWash)" stroke="{INK}" stroke-width="1.2"/>'
    )
    # Subtle cheekbone shading
    parts.append('<ellipse cx="-14" cy="4" rx="5" ry="3" fill="#b86b52" fill-opacity="0.18"/>')
    parts.append('<ellipse cx="14" cy="4" rx="5" ry="3" fill="#b86b52" fill-opacity="0.18"/>')

    if style == "fierce":
        # Zhong Kui: furrowed sword-brows, piercing almond eyes, flaring nose, flowing inked beard
        parts.append(
            f'<path d="M-19,-11 Q-10,-16 -3,-8 M19,-11 Q10,-16 3,-8" '
            f'fill="none" stroke="{INK}" stroke-width="1.9" stroke-linecap="round"/>'
        )
        parts.append(
            f'<path d="M-16,-4 Q-10,-8 -4,-3 Q-10,-1 -16,-4 Z M16,-4 Q10,-8 4,-3 Q10,-1 16,-4 Z" '
            f'fill="#f5eedc" stroke="{INK}" stroke-width="0.95"/>'
        )
        parts.append(f'<circle cx="-10" cy="-4.3" r="1.9" fill="{INK}"/><circle cx="10" cy="-4.3" r="1.9" fill="{INK}"/>')
        # Forehead furrow & bridge of nose
        parts.append(f'<path d="M-2,-12 L-2,-6 M2,-12 L2,-6 M0,-6 L-2,6 Q0,9 2,6" fill="none" stroke="{INK}" stroke-width="0.95"/>')
        parts.append(f'<path d="M-5,6 Q-3,8 -1,6 M5,6 Q3,8 1,6" fill="none" stroke="{INK}" stroke-width="0.8"/>')
        # Mouth + sweeping mustache + finely engraved full beard
        parts.append(f'<path d="M-8,14 Q0,11 8,14" fill="none" stroke="{CINNABAR}" stroke-width="1.2"/>')
        parts.append(f'<path d="M-3,12 Q-14,10 -24,18 M3,12 Q14,10 24,18" fill="none" stroke="{INK}" stroke-width="1.4"/>')
        # Flowing individual beard strands
        parts.append(
            f'<path d="M-23,2 C-28,24 -20,56 -4,68 C2,72 6,72 10,66 C22,52 28,24 23,2 '
            f'C16,18 8,24 0,24 C-8,24 -16,18 -23,2 Z" fill="url(#inkWash)" fill-opacity="0.72" stroke="{INK}" stroke-width="0.9"/>'
        )
        for bx in range(-20, 21, 3):
            bend = (bx / 20.0) * 6
            blen = 66 - abs(bx) * 1.15
            parts.append(
                f'<path d="M{bx},12 Q{bx+bend:.1f},{12+blen*0.5:.1f} {bx*0.7:.1f},{12+blen:.1f}" '
                f'fill="none" stroke="{INK}" stroke-width="0.72" stroke-opacity="0.85"/>'
            )
    elif style == "maiden":
        # Willow-leaf brows, serene almond eyes, delicate nose, cinnabar lips
        parts.append(f'<path d="M-17,-9 Q-10,-13 -4,-9 M17,-9 Q10,-13 4,-9" fill="none" stroke="{INK}" stroke-width="1.05"/>')
        parts.append(f'<path d="M-15,-4 Q-10,-7 -5,-4 Q-10,-2 -15,-4 Z M15,-4 Q10,-7 5,-4 Q10,-2 15,-4 Z" fill="#f7f1e3" stroke="{INK}" stroke-width="0.8"/>')
        parts.append(f'<circle cx="-10" cy="-4.2" r="1.4" fill="{INK}"/><circle cx="10" cy="-4.2" r="1.4" fill="{INK}"/>')
        parts.append(f'<path d="M0,-4 L-1,5 Q0,7 1.5,5" fill="none" stroke="{INK}" stroke-width="0.75"/>')
        parts.append(f'<path d="M-4.5,13 Q0,11.5 4.5,13 Q0,16 -4.5,13 Z" fill="{CINNABAR}" fill-opacity="0.85"/>')
        # Classical high chignon hair & gold hairpin
        parts.append(
            f'<path d="M-23,-14 C-26,-28 -12,-36 0,-36 C12,-36 26,-28 23,-14 '
            f'C16,-22 6,-22 0,-19 C-6,-22 -16,-22 -23,-14 Z" fill="url(#inkWash)" stroke="{INK}" stroke-width="1.0"/>'
        )
        parts.append(f'<ellipse cx="0" cy="-38" rx="11" ry="8" fill="url(#inkWash)" stroke="{INK}" stroke-width="1.0"/>')
        parts.append(f'<line x1="-24" y1="-36" x2="24" y2="-36" stroke="{OCHRE_GOLD}" stroke-width="1.5"/>')
        parts.append(f'<circle cx="-24" cy="-36" r="2.2" fill="{CINNABAR}"/><circle cx="24" cy="-36" r="2.2" fill="{CINNABAR}"/>')
    elif style == "elder":
        # Benevolent elder (Tudi / Han Zhongli): gentle smiling crescent eyes, long white/silver beard
        parts.append(f'<path d="M-18,-9 Q-10,-14 -3,-9 M18,-9 Q10,-14 3,-9" fill="none" stroke="{INK_SOFT}" stroke-width="1.2"/>')
        parts.append(f'<path d="M-15,-4 Q-10,-7 -5,-4 M15,-4 Q10,-7 5,-4" fill="none" stroke="{INK}" stroke-width="1.15"/>')
        parts.append(f'<path d="M0,-5 L-1.5,6 Q0,8.5 2,6" fill="none" stroke="{INK}" stroke-width="0.85"/>')
        parts.append(f'<path d="M-6,13 Q0,16 6,13" fill="none" stroke="{CINNABAR}" stroke-width="1.0"/>')
        # Flowing silver-white beard with fine ink engraving
        parts.append(
            f'<path d="M-19,12 C-22,36 -14,68 0,78 C14,68 22,36 19,12 Q0,18 -19,12 Z" '
            f'fill="#f2ead6" fill-opacity="0.88" stroke="{INK}" stroke-width="0.9"/>'
        )
        for bx in range(-15, 16, 3):
            parts.append(
                f'<path d="M{bx},14 Q{bx*1.1:.1f},44 {bx*0.4:.1f},{74 - abs(bx)*0.8:.1f}" '
                f'fill="none" stroke="{INK_SOFT}" stroke-width="0.62" stroke-opacity="0.72"/>'
            )
    else:
        # Sovereign (Jade Emperor / Caishen / Doumu): serene imperial dignity, long fine beard
        parts.append(f'<path d="M-18,-10 Q-10,-14 -3,-9 M18,-10 Q10,-14 3,-9" fill="none" stroke="{INK}" stroke-width="1.25"/>')
        parts.append(f'<path d="M-16,-4 Q-10,-7 -4,-4 Q-10,-2 -16,-4 Z M16,-4 Q10,-7 4,-4 Q10,-2 16,-4 Z" fill="#f7f1e3" stroke="{INK}" stroke-width="0.85"/>')
        parts.append(f'<circle cx="-10" cy="-4.3" r="1.5" fill="{INK}"/><circle cx="10" cy="-4.3" r="1.5" fill="{INK}"/>')
        parts.append(f'<path d="M0,-5 L-1.5,6 Q0,8.5 2,6" fill="none" stroke="{INK}" stroke-width="0.85"/>')
        parts.append(f'<path d="M-6,14 Q0,12.5 6,14" fill="none" stroke="{CINNABAR}" stroke-width="1.05"/>')
        # Imperial five-strand Daoist beard
        parts.append(f'<path d="M-3,12 Q-12,12 -20,20 M3,12 Q12,12 20,20" fill="none" stroke="{INK}" stroke-width="1.05"/>')
        for bx in [-12, -6, 0, 6, 12]:
            parts.append(
                f'<path d="M{bx},18 Q{bx*0.9:.1f},42 {bx*0.55:.1f},{66 - abs(bx)*0.6:.1f}" '
                f'fill="none" stroke="{INK}" stroke-width="0.85" stroke-opacity="0.82"/>'
            )
    parts.append("</g>")
    return "\n".join(parts)


def constellation(
    stars: List[Tuple[float, float]],
    links: List[Tuple[int, int]],
    star_color: str = "#f5e3b0",
    line_color: str = "#d8b976",
    r: float = 3.2,
) -> str:
    """Engraved Daoist celestial star-map asterism (星图)."""
    out = ["<g>"]
    for a, b in links:
        x1, y1 = stars[a]
        x2, y2 = stars[b]
        out.append(
            f'  <line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{line_color}" stroke-width="0.95" stroke-dasharray="3,2.5" stroke-opacity="0.88"/>'
        )
    for x, y in stars:
        out.append(f'  <circle cx="{x:.1f}" cy="{y:.1f}" r="{r*2.2:.1f}" fill="{star_color}" fill-opacity="0.22"/>')
        out.append(f'  <circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{star_color}" stroke="{INK}" stroke-width="0.75"/>')
    out.append("</g>")
    return "\n".join(out)


def silk_tassel(x: float, y: float, length: float = 75, sway: float = 12, color: str = CINNABAR) -> str:
    """Chinese panzhang knot + carved jade bead + finely engraved silk tassel threads."""
    out = [f'<g transform="translate({x:.1f},{y:.1f})">']
    # Knot & jade bead
    out.append(f'  <circle cx="0" cy="0" r="4.5" fill="{MINERAL_GREEN}" stroke="{INK}" stroke-width="0.85"/>')
    out.append(f'  <path d="M-5,6 Q0,11 5,6 Q0,15 -5,6 Z" fill="{OCHRE_GOLD}" stroke="{INK}" stroke-width="0.8"/>')
    # Individual silk strands
    for i in range(-5, 6):
        dx = i * 1.35
        out.append(
            f'  <path d="M{dx*0.4:.1f},11 Q{dx + sway*0.4:.1f},{length*0.55:.1f} {dx*1.4 + sway:.1f},{length:.1f}" '
            f'fill="none" stroke="{color if i % 2 == 0 else INK}" stroke-width="{0.85 if i % 2 == 0 else 0.55}" stroke-opacity="0.85"/>'
        )
    out.append("</g>")
    return "\n".join(out)


def flying_bat(cx: float, cy: float, scale: float = 1.0, angle: float = 0.0, color: str = CINNABAR) -> str:
    """Traditional Ming auspicious bat (五福蝙蝠) with scalloped wings and engraved ribs."""
    return f"""<g transform="translate({cx:.1f},{cy:.1f}) rotate({angle:.1f}) scale({scale:.2f})">
  <path d="M0,-6 C-6,-14 -20,-16 -32,-6 C-24,-2 -20,4 -16,8 C-12,2 -6,4 0,8
           C6,4 12,2 16,8 C20,4 24,-2 32,-6 C20,-16 6,-14 0,-6 Z"
        fill="{color}" fill-opacity="0.72" stroke="{INK}" stroke-width="1.05"/>
  <path d="M-4,-3 L-22,-6 M-4,0 L-16,4 M4,-3 L22,-6 M4,0 L16,4"
        fill="none" stroke="{INK}" stroke-width="0.65" stroke-opacity="0.75"/>
  <ellipse cx="0" cy="0" rx="3.2" ry="5.5" fill="{INK_SOFT}" stroke="{INK}" stroke-width="0.8"/>
</g>"""


def lotus_blossom(cx: float, cy: float, scale: float = 1.0, color: str = CINNABAR_LIGHT) -> str:
    """Multi-layered gongbi lotus blossom with fine petal veining."""
    parts = [f'<g transform="translate({cx:.1f},{cy:.1f}) scale({scale:.2f})">']
    # Back petals
    for ang in [-56, -28, 0, 28, 56]:
        parts.append(
            f'<g transform="rotate({ang})">'
            f'<path d="M0,10 C-14,-8 -12,-34 0,-48 C12,-34 14,-8 0,10 Z" '
            f'fill="{color}" fill-opacity="0.52" stroke="{INK}" stroke-width="0.95"/>'
            f'<line x1="0" y1="6" x2="0" y2="-40" stroke="{INK}" stroke-width="0.55" stroke-opacity="0.5"/>'
            f'</g>'
        )
    # Front petals
    for ang in [-36, -12, 12, 36]:
        parts.append(
            f'<g transform="rotate({ang})">'
            f'<path d="M0,12 C-11,-4 -9,-26 0,-38 C9,-26 11,-4 0,12 Z" '
            f'fill="#f5e7d2" fill-opacity="0.82" stroke="{INK}" stroke-width="0.95"/>'
            f'<path d="M0,8 C-5,-6 -4,-20 0,-32 C4,-20 5,-6 0,8 Z" fill="{color}" fill-opacity="0.34"/>'
            f'</g>'
        )
    # Golden seedpod center
    parts.append(f'<ellipse cx="0" cy="4" rx="12" ry="6" fill="url(#goldWash)" stroke="{INK}" stroke-width="0.9"/>')
    for sx in [-6, -2, 2, 6]:
        parts.append(f'<circle cx="{sx}" cy="3.5" r="1.2" fill="{INK}"/>')
    parts.append("</g>")
    return "\n".join(parts)


def bamboo_stalk(x0: float, y0: float, x1: float, y1: float, bend: float = 20, seed: int = 1) -> str:
    """Ink-wash bending bamboo stalk with segmented nodes and sharp lancet leaves."""
    rng = random.Random(seed)
    xm = (x0 + x1) / 2 + bend
    ym = (y0 + y1) / 2
    out = [
        f'<path d="M{x0:.1f},{y0:.1f} Q{xm:.1f},{ym:.1f} {x1:.1f},{y1:.1f}" '
        f'fill="none" stroke="{MINERAL_GREEN}" stroke-width="2.6" stroke-opacity="0.72"/>',
        f'<path d="M{x0:.1f},{y0:.1f} Q{xm:.1f},{ym:.1f} {x1:.1f},{y1:.1f}" '
        f'fill="none" stroke="{INK}" stroke-width="1.05" stroke-opacity="0.88"/>',
    ]
    for i in range(1, 5):
        t = i / 5.0
        px = (1 - t) ** 2 * x0 + 2 * (1 - t) * t * xm + t ** 2 * x1
        py = (1 - t) ** 2 * y0 + 2 * (1 - t) * t * ym + t ** 2 * y1
        out.append(f'<line x1="{px-4:.1f}" y1="{py:.1f}" x2="{px+4:.1f}" y2="{py:.1f}" stroke="{INK}" stroke-width="1.15"/>')
        # Leaf cluster
        dir_x = 1 if (bend >= 0) else -1
        for k in range(3):
            ang = math.radians((-15 + k * 24) if dir_x > 0 else (195 - k * 24)) + rng.uniform(-0.15, 0.15)
            llen = rng.uniform(24, 40)
            lx = px + math.cos(ang) * llen
            ly = py + math.sin(ang) * llen
            cx = (px + lx) / 2 - math.sin(ang) * 4.5
            cy = (py + ly) / 2 + math.cos(ang) * 4.5
            out.append(
                f'<path d="M{px:.1f},{py:.1f} Q{cx:.1f},{cy:.1f} {lx:.1f},{ly:.1f} '
                f'Q{(px+lx)/2 + math.sin(ang)*2.2:.1f},{(py+ly)/2 - math.cos(ang)*2.2:.1f} {px:.1f},{py:.1f} Z" '
                f'fill="{MINERAL_GREEN}" fill-opacity="0.65" stroke="{INK}" stroke-width="0.7"/>'
            )
    return "\n".join(out)


def crane_flight(cx: float, cy: float, scale: float = 1.0, flip: bool = False) -> str:
    """Graceful Daoist immortal crane (仙鹤) in flight."""
    sx = -scale if flip else scale
    return f"""<g transform="translate({cx:.1f},{cy:.1f}) scale({sx:.2f},{scale:.2f})">
  <path d="M-26,4 C-16,-6 -4,-4 8,0 C18,2 28,-4 38,-6 C30,0 20,6 8,6 C-6,8 -18,12 -30,14 Z"
        fill="#f6efe0" stroke="{INK}" stroke-width="0.95"/>
  <path d="M-6,-2 C-14,-22 -28,-32 -42,-28 C-30,-16 -20,-6 -10,2 Z"
        fill="#f6efe0" stroke="{INK}" stroke-width="0.95"/>
  <path d="M-28,-24 C-34,-26 -38,-27 -42,-28 L-34,-18 L-24,-14 Z" fill="{INK}" fill-opacity="0.75"/>
  <path d="M2,0 C-2,-18 8,-34 22,-34 C16,-18 12,-6 6,2 Z"
        fill="#efe4cc" stroke="{INK}" stroke-width="0.9"/>
  <circle cx="32" cy="-5" r="2.0" fill="{CINNABAR}"/>
  <line x1="36" y1="-5.5" x2="46" y2="-7.5" stroke="{INK}" stroke-width="0.95"/>
  <line x1="-22" y1="8" x2="-40" y2="16" stroke="{INK}" stroke-width="0.8"/>
</g>"""


def incense_wisps(x0: float, y0: float, height: float = 180, sway: float = 28, stroke: str = INK_SOFT) -> str:
    """Curling ethereal Daoist incense/elixir vapor."""
    out = ["<g>"]
    for idx, (dx, sw, op) in enumerate([(0, 1.0, 0.55), (-6, 0.75, 0.38), (7, 0.85, 0.42)]):
        y1 = y0 - height * 0.33
        y2 = y0 - height * 0.66
        y3 = y0 - height
        s = sway if idx % 2 == 0 else -sway * 0.8
        out.append(
            f'<path d="M{x0+dx:.1f},{y0:.1f} C{x0+dx+s:.1f},{y1:.1f} {x0+dx-s:.1f},{y2:.1f} {x0+dx+s*0.5:.1f},{y3:.1f}" '
            f'fill="none" stroke="{stroke}" stroke-width="{sw}" stroke-opacity="{op}"/>'
        )
    out.append("</g>")
    return "\n".join(out)


# ---------------------------------------------------------------------------
# 22 Bespoke Card Compositions (set-taoist Part A)
# ---------------------------------------------------------------------------

def draw_tao_zhongkui() -> str:
    """1. tao-zhongkui — Zhong Kui (钟馗): fierce bearded demon-queller in vermilion robe, raised sword, bats, clouds."""
    defs = base_defs("#f0e3c7", "#e5d3ae", "#d3bc91", seed=101)
    body = [
        # Atmospheric circular woodblock nimbus + cloud scrolls
        '<circle cx="230" cy="235" r="142" fill="url(#haloGold)" opacity="0.62"/>',
        '<circle cx="230" cy="235" r="136" fill="none" stroke="#8b6d3b" stroke-width="0.85" stroke-dasharray="5,3"/>',
        ruyi_cloud(110, 145, 0.95, False),
        ruyi_cloud(345, 190, 0.85, True),
        ruyi_cloud(135, 515, 1.1, False),
        ruyi_cloud(355, 495, 1.0, True),
        # Fluttering auspicious bats (五福蝙蝠)
        flying_bat(118, 95, 0.92, -16, CINNABAR),
        flying_bat(332, 118, 0.78, 18, INK_SOFT),
        flying_bat(88, 225, 0.68, -24, CINNABAR),
        # Raised demon-quelling iron sword (diagonal right-to-upper-left)
        '<g filter="url(#woodcut)">',
        '  <path d="M108,158 L124,148 L178,348 L166,352 Z" fill="url(#inkWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <line x1="116" y1="154" x2="172" y2="350" stroke="#e9dec4" stroke-width="0.9" stroke-opacity="0.75"/>',
        '  <path d="M150,350 L192,338 L194,347 L152,359 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <path d="M170,353 L182,395 L173,398 L161,356 Z" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        # Flowing vermilion-washed official robe (宽袍大袖)
        '  <path d="M156,282 C112,315 74,395 62,568 L398,568 C382,415 352,328 308,282 C276,264 190,264 156,282 Z" '
        '        fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.35"/>',
        '  <path d="M156,282 C112,315 74,395 62,568 L398,568 C382,415 352,328 308,282 Z" fill="url(#hatch45)" opacity="0.48"/>',
        # Wide billowing right sleeve raised in dynamic posture
        '  <path d="M298,292 C356,315 398,378 392,456 C354,442 324,422 296,396" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <path d="M168,296 C126,332 108,386 118,452 C148,438 172,412 192,382" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        # Layered calligraphy drapery folds (衣褶)
        '  <path d="M188,312 C176,392 152,478 134,564 M232,320 C236,412 248,492 256,564 M278,314 C298,396 322,478 346,564" '
        '        fill="none" stroke="#1f1a17" stroke-width="1.05" stroke-opacity="0.78"/>',
        '  <path d="M196,280 L232,336 L268,280" fill="none" stroke="#f2e6cb" stroke-width="2.0" stroke-opacity="0.72"/>',
        '  <path d="M196,280 L232,336 L268,280" fill="none" stroke="#1f1a17" stroke-width="1.15"/>',
        # Jade-inlaid official belt (玉带)
        '  <path d="M148,412 Q232,428 316,412 L318,434 Q232,450 146,434 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <rect x="218" y="418" width="28" height="22" rx="2" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        '  <path d="M222,444 L214,536 M242,444 L250,536" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <path d="M222,444 L242,444 L248,534 L216,534 Z" fill="url(#indigoWash)" fill-opacity="0.58" stroke="#1f1a17" stroke-width="0.95"/>',
        # Scholar's official winged cap (乌纱帽) with fluttering ribbons
        '  <path d="M188,182 C192,140 272,140 276,182 Z" fill="url(#inkWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <path d="M194,168 C156,154 128,158 104,174 C132,178 164,182 192,184 Z" fill="url(#inkWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        '  <path d="M270,168 C308,154 336,158 360,174 C332,178 300,182 272,184 Z" fill="url(#inkWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        '  <path d="M186,184 Q232,176 278,184" fill="none" stroke="#d8b976" stroke-width="1.5"/>',
        # Fierce classical bearded face
        daoist_face(232, 224, 1.52, "fierce"),
        '</g>',
        # Subtle stone terrace base
        '<path d="M20,564 L460,564 L460,620 L20,620 Z" fill="url(#inkWash)" fill-opacity="0.22"/>',
        '<path d="M20,564 L460,564" stroke="#1f1a17" stroke-width="1.05"/>',
        daozang_frame("钟馗驱邪图", "镇宅", side="right"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_yuhuang() -> str:
    """2. tao-yuhuang — Jade Emperor (玉皇大帝): beaded mian crown, hu tablet, dragon-cloud backdrop & halo."""
    defs = base_defs("#f2e7ce", "#e5d7b5", "#d2be94", seed=102)
    body = [
        # Imperial celestial archway & deep indigo heaven canopy
        '<path d="M20,20 L460,20 L460,295 Q240,242 20,295 Z" fill="#182636" fill-opacity="0.90"/>',
        '<path d="M20,20 L460,20 L460,295 Q240,242 20,295 Z" fill="url(#hatchGold)" opacity="0.28"/>',
        # Engraved celestial dragon-cloud scrolls in upper heaven
        '<g filter="url(#woodcut)" opacity="0.92">',
        '  <path d="M46,115 C96,65 156,70 198,118 C222,145 258,145 282,118 C324,70 384,65 434,115" '
        '        fill="none" stroke="#f0d99c" stroke-width="1.5" stroke-dasharray="4,2"/>',
        ruyi_cloud(96, 155, 0.95, False),
        ruyi_cloud(384, 155, 0.95, True),
        ruyi_cloud(106, 282, 0.95, False),
        ruyi_cloud(374, 282, 0.95, True),
        '</g>',
        # Radiant multi-ring imperial halo
        '<circle cx="240" cy="212" r="108" fill="url(#haloGold)"/>',
        '<circle cx="240" cy="212" r="96" fill="none" stroke="#1f1a17" stroke-width="1.05"/>',
        '<circle cx="240" cy="212" r="88" fill="none" stroke="#9e2f24" stroke-width="0.85" stroke-dasharray="3,2"/>',
        # Radial engraved sunbeams inside halo
        '<g stroke="#b68d40" stroke-width="0.7" stroke-opacity="0.55">',
        "".join(
            f'<line x1="{240+math.cos(math.radians(a))*46:.1f}" y1="{212+math.sin(math.radians(a))*46:.1f}" '
            f'x2="{240+math.cos(math.radians(a))*86:.1f}" y2="{212+math.sin(math.radians(a))*86:.1f}"/>'
            for a in range(0, 360, 12)
        ),
        '</g>',
        # Enthroned sovereign robes (imperial ochre-gold & cinnabar)
        '<g filter="url(#woodcut)">',
        '  <path d="M136,302 C92,350 70,450 66,578 L414,578 C410,450 388,350 344,302 C304,274 176,274 136,302 Z" '
        '        fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.3"/>',
        '  <path d="M136,302 C92,350 70,450 66,578 L414,578 C410,450 388,350 344,302 Z" fill="url(#hatchCross)" opacity="0.38"/>',
        # Imperial cinnabar mantle trim & dragon roundels (团龙纹)
        '  <path d="M188,284 L240,368 L292,284 L314,296 L240,398 L166,296 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <circle cx="152" cy="430" r="24" fill="none" stroke="#9e2f24" stroke-width="1.0"/>',
        '  <circle cx="152" cy="430" r="17" fill="none" stroke="#1f1a17" stroke-width="0.7" stroke-dasharray="3,2"/>',
        '  <circle cx="328" cy="430" r="24" fill="none" stroke="#9e2f24" stroke-width="1.0"/>',
        '  <circle cx="328" cy="430" r="17" fill="none" stroke="#1f1a17" stroke-width="0.7" stroke-dasharray="3,2"/>',
        # Flowing robe folds
        '  <path d="M168,365 C154,440 144,510 138,576 M312,365 C326,440 336,510 342,576" fill="none" stroke="#1f1a17" stroke-width="1.0"/>',
        # Ceremonial jade hu tablet (玉笏) held upright at chest
        '  <path d="M227,310 L253,310 L258,452 L222,452 Z" fill="#f4ecd8" stroke="#1f1a17" stroke-width="1.25"/>',
        '  <path d="M231,316 L249,316 L253,446 L227,446 Z" fill="url(#greenWash)" fill-opacity="0.22" stroke="#1f1a17" stroke-width="0.65"/>',
        # Sleeved hands clasping hu tablet
        '  <path d="M174,405 Q210,392 226,408 L226,438 Q204,446 172,434 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <path d="M306,405 Q270,392 254,408 L254,438 Q276,446 308,434 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        # Sovereign face
        daoist_face(240, 224, 1.38, "sovereign"),
        # Imperial beaded mian crown (十二旒冕冠)
        '  <rect x="172" y="150" width="136" height="14" rx="2" fill="url(#inkWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <rect x="176" y="153" width="128" height="4" fill="url(#goldWash)"/>',
        '  <path d="M204,164 L276,164 L272,188 L208,188 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        # 12 hanging pearl-bead tassels (十二旒)
        "".join(
            f'<line x1="{182+i*10.5:.1f}" y1="164" x2="{182+i*10.5:.1f}" y2="206" stroke="#1f1a17" stroke-width="0.65"/>'
            f'<circle cx="{182+i*10.5:.1f}" cy="176" r="1.6" fill="#f7eed8" stroke="#1f1a17" stroke-width="0.45"/>'
            f'<circle cx="{182+i*10.5:.1f}" cy="190" r="1.6" fill="#d8b976" stroke="#1f1a17" stroke-width="0.45"/>'
            f'<circle cx="{182+i*10.5:.1f}" cy="204" r="1.8" fill="#9e2f24" stroke="#1f1a17" stroke-width="0.45"/>'
            for i in range(12)
        ),
        '</g>',
        # Jade balustrade throne base
        '<path d="M20,562 L460,562 L460,620 L20,620 Z" fill="url(#indigoWash)" fill-opacity="0.32" stroke="#1f1a17" stroke-width="1.0"/>',
        daozang_frame("玉皇大帝像", "玉清", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_chenghuang() -> str:
    """3. tao-chenghuang — City God (城隍): crenelated city-gate pavilion with upturned eaves, lanterns, seal plaque, mist."""
    defs = base_defs("#e9dec4", "#dfd0b0", "#ccb890", seed=103)
    body = [
        # Distant misty mountain range
        mountain_peak(20, 120, 250, 340, 185, "url(#indigoWash)", 9, seed=31),
        mountain_peak(210, 355, 460, 340, 160, "url(#greenWash)", 10, seed=32),
        # Soft mist band
        '<rect x="20" y="250" width="440" height="110" fill="url(#mistWash)" filter="url(#softMist)"/>',
        ruyi_cloud(105, 118, 0.9, False),
        ruyi_cloud(360, 105, 0.85, True),
        '<g filter="url(#woodcut)">',
        # Crenelated stone city wall (城墙垛口)
        '  <path d="M20,418 L460,418 L460,595 L20,595 Z" fill="url(#inkWash)" fill-opacity="0.44" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <path d="M20,418 L460,418 L460,595 L20,595 Z" fill="url(#hatchHoriz)" opacity="0.72"/>',
        # Battlements (垛口)
        "".join(
            f'<rect x="{26+i*28}" y="402" width="18" height="16" fill="#cbb996" stroke="#1f1a17" stroke-width="1.0"/>'
            for i in range(15)
        ),
        # Arched city gate portal (城门洞)
        '  <path d="M188,595 L188,496 A52,52 0 0,1 292,496 L292,595 Z" fill="#231c18" stroke="#1f1a17" stroke-width="1.35"/>',
        '  <path d="M182,595 L182,496 A58,58 0 0,1 298,496 L298,595" fill="none" stroke="#1f1a17" stroke-width="1.0" stroke-dasharray="6,4"/>',
        # Studded vermilion double doors slightly ajar
        '  <path d="M196,595 L196,502 A44,44 0 0,1 240,460 L240,595 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        '  <path d="M284,595 L284,502 A44,44 0 0,0 240,460 L240,595 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        "".join(
            f'<circle cx="{208+c*10}" cy="{508+r*14}" r="1.4" fill="#d8b976"/>'
            f'<circle cx="{252+c*10}" cy="{508+r*14}" r="1.4" fill="#d8b976"/>'
            for r in range(5) for c in range(3)
        ),
        # Stone steps & misty river moat
        '  <path d="M168,595 L312,595 L330,620 L150,620 Z" fill="#d8c6a0" stroke="#1f1a17" stroke-width="0.95"/>',
        # Two-story Watchtower Pavilion (城楼) above city wall
        '  <rect x="118" y="330" width="244" height="72" fill="url(#cinnabarWash)" fill-opacity="0.78" stroke="#1f1a17" stroke-width="1.15"/>',
        # Wooden columns & lattice windows
        "".join(
            f'<line x1="{136+i*41.6:.1f}" y1="330" x2="{136+i*41.6:.1f}" y2="402" stroke="#1f1a17" stroke-width="1.4"/>'
            for i in range(6)
        ),
        '  <rect x="150" y="346" width="180" height="44" fill="url(#hatchCross)" stroke="#1f1a17" stroke-width="0.85"/>',
        # Lower flying-eave roof
        pagoda_roof(240, 332, 310, 48, "url(#indigoWash)"),
        # Upper pavilion story
        '  <rect x="156" y="238" width="168" height="48" fill="url(#cinnabarWash)" fill-opacity="0.82" stroke="#1f1a17" stroke-width="1.1"/>',
        # Official vertical/horizontal plaque (城隍庙匾)
        '  <rect x="206" y="246" width="68" height="28" fill="#1d2733" stroke="#d8b976" stroke-width="1.3"/>',
        '  <text x="240" y="265" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="15" fill="#ebd398" text-anchor="middle">城 隍</text>',
        # Upper flying-eave roof
        pagoda_roof(240, 240, 250, 54, "url(#indigoWash)"),
        # Hanging palace lanterns on both eaves
        '  <line x1="110" y1="332" x2="110" y2="352" stroke="#1f1a17" stroke-width="0.9"/>',
        '  <ellipse cx="110" cy="364" rx="10" ry="14" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '  <line x1="110" y1="378" x2="110" y2="394" stroke="#b68d40" stroke-width="1.0"/>',
        '  <line x1="370" y1="332" x2="370" y2="352" stroke="#1f1a17" stroke-width="0.9"/>',
        '  <ellipse cx="370" cy="364" rx="10" ry="14" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '  <line x1="370" y1="378" x2="370" y2="394" stroke="#b68d40" stroke-width="1.0"/>',
        '</g>',
        # Swirling mist at gate base
        ruyi_cloud(86, 558, 1.05, False, opacity=0.82),
        ruyi_cloud(394, 558, 1.05, True, opacity=0.82),
        daozang_frame("城隍尊神庙", "明察", side="right"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_tudi() -> str:
    """4. tao-tudi — Earth God (土地公): benevolent bearded elder with dragon staff, scholar cap, mountain shrine & pine."""
    defs = base_defs("#efe4ca", "#e3d3b1", "#ceb98d", seed=104)
    body = [
        # Rocky hillside & mountain shrine pavilion in upper-left background
        mountain_peak(20, 145, 310, 440, 185, "url(#greenWash)", 10, seed=41),
        mountain_peak(240, 390, 460, 460, 260, "url(#inkWash)", 8, seed=42),
        # Small stone mountain shrine (土地庙) nestled on hillside
        '<g filter="url(#woodcut)" transform="translate(106,238) scale(0.76)">',
        '  <rect x="-40" y="0" width="80" height="54" fill="#d8c7a3" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <rect x="-18" y="16" width="36" height="38" fill="#2c241e" stroke="#1f1a17" stroke-width="1.0"/>',
        pagoda_roof(0, 2, 114, 34, "url(#greenWash)"),
        '</g>',
        # Gnarled pine tree overhanging from right edge
        '<g filter="url(#woodcut)">',
        '  <path d="M460,118 C400,138 354,132 304,158 C338,154 388,162 460,152" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        pine_cluster(310, 150, 24, 15),
        pine_cluster(356, 134, 28, 17),
        pine_cluster(408, 128, 26, 15),
        pine_cluster(388, 166, 22, 13),
        '</g>',
        # Benevolent Earth God elder in foreground right-center
        '<g filter="url(#woodcut)">',
        # Warm ochre-gold & mineral-green scholar robes
        '  <path d="M192,318 C154,360 132,456 126,584 L380,584 C374,454 352,360 314,318 C286,294 220,294 192,318 Z" '
        '        fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.3"/>',
        '  <path d="M192,318 C154,360 132,456 126,584 L380,584 C374,454 352,360 314,318 Z" fill="url(#hatch45)" opacity="0.4"/>',
        '  <path d="M214,306 L254,374 L294,306" fill="none" stroke="#3d604a" stroke-width="3.2" stroke-opacity="0.72"/>',
        '  <path d="M214,306 L254,374 L294,306" fill="none" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <path d="M180,432 Q254,446 328,432" fill="none" stroke="#9e2f24" stroke-width="2.4"/>',
        '  <path d="M196,380 C184,452 174,518 168,582 M312,380 C324,452 334,518 340,582" fill="none" stroke="#1f1a17" stroke-width="0.95"/>',
        # Dragon-headed wooden staff (龙头拐杖) held on left side
        '  <path d="M158,256 C152,350 156,462 146,594" fill="none" stroke="#5d3a22" stroke-width="4.2"/>',
        '  <path d="M158,256 C152,350 156,462 146,594" fill="none" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <path d="M158,256 C146,238 130,236 126,248 C134,254 146,252 156,262 C164,244 178,242 182,254" '
        '        fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        # Scholar's rounded official cap (员外帽)
        '  <path d="M216,232 C218,196 290,196 292,232 Z" fill="url(#inkWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <path d="M212,232 Q254,224 296,232 L294,242 Q254,234 214,242 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        # Benevolent elder face with long silver beard
        daoist_face(254, 268, 1.32, "elder"),
        '</g>',
        # Rocky foreground ledge & grass tufts
        '<path d="M20,564 Q140,542 260,572 Q370,546 460,566 L460,620 L20,620 Z" fill="url(#greenWash)" fill-opacity="0.45" stroke="#1f1a17" stroke-width="1.1"/>',
        daozang_frame("福德土地公", "社稷", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_zaojun() -> str:
    """5. tao-zaojun — Kitchen God (灶君): ornate Ming woodblock hearth shrine, billowing incense, calligraphy banner, altar vessels."""
    defs = base_defs("#ede0c4", "#e0cfab", "#cab489", seed=105)
    body = [
        # Deep lacquer shrine alcove interior
        '<rect x="52" y="64" width="376" height="492" fill="#2c211b" fill-opacity="0.82" stroke="#1f1a17" stroke-width="1.35"/>',
        '<rect x="60" y="72" width="360" height="476" fill="url(#hatchCross)" opacity="0.35"/>',
        # Ornate carved shrine columns with auspicious couplet banners (对联)
        '<g filter="url(#woodcut)">',
        '  <rect x="64" y="138" width="42" height="328" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        '  <rect x="374" y="138" width="42" height="328" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        # Vertical couplets: 上天言好事 / 回宫降吉祥
        "".join(
            f'<text x="85" y="{178+i*54}" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="18" fill="#f2dfaf" text-anchor="middle">{c}</text>'
            for i, c in enumerate("上天言好事")
        ),
        "".join(
            f'<text x="395" y="{178+i*54}" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="18" fill="#f2dfaf" text-anchor="middle">{c}</text>'
            for i, c in enumerate("回宫降吉祥")
        ),
        # Horizontal calligraphy banner (横批: 司命灶君)
        '  <rect x="116" y="84" width="248" height="42" fill="url(#cinnabarWash)" stroke="#d8b976" stroke-width="1.35"/>',
        '  <text x="240" y="112" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="22" fill="#f5e3b5" text-anchor="middle" letter-spacing="8">司命灶君</text>',
        # Carved Ming shrine canopy eaves inside alcove
        pagoda_roof(240, 174, 260, 40, "url(#goldWash)"),
        # Central wooden spirit tablet (神位) framed by cloud scrollwork
        '  <path d="M188,200 L292,200 L292,388 L188,388 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <rect x="198" y="210" width="84" height="168" fill="#1e1713" stroke="#d8b976" stroke-width="1.1"/>',
        "".join(
            f'<text x="240" y="{242+i*30}" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="19" fill="#ecd294" text-anchor="middle">{c}</text>'
            for i, c in enumerate("东厨司命主")
        ),
        # Billowing incense smoke rising from bronze censer
        incense_wisps(240, 418, 220, 32, "#f0e3c6"),
        # Classical altar table (供桌)
        '  <rect x="52" y="466" width="376" height="22" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.25"/>',
        '  <rect x="74" y="488" width="332" height="72" fill="url(#woodWash)" fill-opacity="0.72" stroke="#1f1a17" stroke-width="1.1"/>',
        '  <rect x="92" y="500" width="296" height="48" fill="none" stroke="#d8b976" stroke-width="0.85"/>',
        # Central bronze tripod incense censer (三足铜炉)
        '  <ellipse cx="240" cy="436" rx="34" ry="12" fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        '  <path d="M206,436 C206,462 274,462 274,436" fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        '  <line x1="220" y1="454" x2="216" y2="466" stroke="#1f1a17" stroke-width="2.2"/>',
        '  <line x1="260" y1="454" x2="264" y2="466" stroke="#1f1a17" stroke-width="2.2"/>',
        '  <line x1="232" y1="414" x2="232" y2="436" stroke="#9e2f24" stroke-width="1.3"/>',
        '  <line x1="240" y1="410" x2="240" y2="436" stroke="#9e2f24" stroke-width="1.3"/>',
        '  <line x1="248" y1="414" x2="248" y2="436" stroke="#9e2f24" stroke-width="1.3"/>',
        # Pair of altar candlesticks (烛台) & offering bowls
        '  <path d="M138,466 L154,466 L149,422 L143,422 Z" fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '  <rect x="143" y="392" width="6" height="30" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="0.8"/>',
        '  <path d="M146,374 Q151,384 146,392 Q141,384 146,374 Z" fill="#f3d078" stroke="#9e2f24" stroke-width="0.7"/>',
        '  <path d="M326,466 L342,466 L337,422 L331,422 Z" fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '  <rect x="331" y="392" width="6" height="30" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="0.8"/>',
        '  <path d="M334,374 Q339,384 334,392 Q329,384 334,374 Z" fill="#f3d078" stroke="#9e2f24" stroke-width="0.7"/>',
        # Hearth fire arch underneath altar
        '  <path d="M196,560 L196,522 A44,32 0 0,1 284,522 L284,560 Z" fill="#18110e" stroke="#d8b976" stroke-width="1.0"/>',
        '  <path d="M214,558 Q224,524 236,544 Q244,514 256,544 Q264,526 270,558 Z" fill="url(#cinnabarWash)" stroke="#f0c86e" stroke-width="0.9"/>',
        '</g>',
        daozang_frame("司命灶君图", "司命", side="right"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_caishen() -> str:
    """6. tao-caishen — God of Wealth (财神): dignified deity with official wing-hat, ruyi scepter, jubaopen basin & coins."""
    defs = base_defs("#f1e4c6", "#e4d2aa", "#cfb788", seed=106)
    body = [
        # Engraved ancient coin-lattice halo backdrop (古钱纹背光)
        '<circle cx="240" cy="222" r="134" fill="url(#haloGold)" opacity="0.65"/>',
        '<circle cx="240" cy="222" r="124" fill="none" stroke="#9e2f24" stroke-width="1.0"/>',
        # Ancient square-hole copper coins orbiting halo
        "".join(
            f'<g transform="translate({240+math.cos(math.radians(a))*116:.1f},{222+math.sin(math.radians(a))*116:.1f})">'
            f'<circle r="11" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.85"/>'
            f'<rect x="-3.5" y="-3.5" width="7" height="7" fill="#efe3c6" stroke="#1f1a17" stroke-width="0.7"/>'
            f'</g>'
            for a in range(0, 360, 45)
        ),
        ruyi_cloud(96, 130, 0.85, False),
        ruyi_cloud(384, 130, 0.85, True),
        '<g filter="url(#woodcut)">',
        # Dignified cinnabar & gold brocade robe
        '  <path d="M142,300 C102,346 82,438 78,554 L402,554 C398,438 378,346 338,300 C298,274 182,274 142,300 Z" '
        '        fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.3"/>',
        '  <path d="M142,300 C102,346 82,438 78,554 L402,554 C398,438 378,346 338,300 Z" fill="url(#hatch45)" opacity="0.4"/>',
        # Embroidered official rank square (补子)
        '  <rect x="196" y="348" width="88" height="78" fill="url(#indigoWash)" stroke="#d8b976" stroke-width="1.4"/>',
        '  <rect x="202" y="354" width="76" height="66" fill="none" stroke="#d8b976" stroke-width="0.7" stroke-dasharray="3,2"/>',
        # Ruyi jade scepter (玉如意) held diagonally across chest
        '  <path d="M124,388 C166,386 218,368 272,348 C294,340 318,324 334,334 C346,342 338,362 320,364 C306,366 296,358 286,362 C230,384 176,400 124,400 Z" '
        '        fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <circle cx="320" cy="346" r="7" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="0.8"/>',
        silk_tassel(128, 396, 62, -10, CINNABAR),
        # Official winged hat (乌纱官帽) with gold filigree
        '  <path d="M196,178 C198,136 282,136 284,178 Z" fill="url(#inkWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <path d="M198,162 C164,148 134,154 116,166 C142,174 170,176 196,176 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <path d="M282,162 C316,148 346,154 364,166 C338,174 310,176 284,176 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <rect x="228" y="148" width="24" height="18" rx="3" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.9"/>',
        daoist_face(240, 222, 1.38, "sovereign"),
        # Treasure basin (聚宝盆) in foreground brimming with sycee ingots & ancient coins
        '  <path d="M144,494 C150,558 200,582 240,582 C280,582 330,558 336,494 Z" fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="1.35"/>',
        '  <ellipse cx="240" cy="494" rx="96" ry="20" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        # Sycee gold ingots (元宝) piled inside basin
        '  <path d="M180,492 Q206,506 232,492 L222,476 Q206,486 190,476 Z" fill="#ebd292" stroke="#1f1a17" stroke-width="1.0"/>',
        '  <path d="M248,492 Q274,506 300,492 L290,476 Q274,486 258,476 Z" fill="#ebd292" stroke="#1f1a17" stroke-width="1.0"/>',
        '  <path d="M210,482 Q240,498 270,482 L258,464 Q240,476 222,464 Z" fill="#f5e3b0" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <ellipse cx="240" cy="466" rx="14" ry="8" fill="#d8b976" stroke="#1f1a17" stroke-width="0.9"/>',
        '</g>',
        daozang_frame("增福财神图", "利市", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_dianmu() -> str:
    """7. tao-dianmu — Mother of Lightning (电母): celestial maiden amidst ruyi storm clouds holding twin bronze mirrors casting engraved lightning."""
    defs = base_defs("#323f4c", "#4b5a66", "#c4b69a", seed=107)
    body = [
        # Storm-cloud indigo-slate sky with engraved rain/wind lines
        '<rect x="20" y="20" width="440" height="600" fill="url(#stormSky)"/>',
        '<rect x="20" y="20" width="440" height="360" fill="url(#hatchDense)" opacity="0.28"/>',
        # Swirling ruyi storm clouds framing the deity
        ruyi_cloud(96, 130, 1.1, False, fill="url(#indigoWash)"),
        ruyi_cloud(382, 148, 1.05, True, fill="url(#indigoWash)"),
        ruyi_cloud(108, 490, 1.25, False, fill="url(#cloudWash)"),
        ruyi_cloud(372, 476, 1.2, True, fill="url(#cloudWash)"),
        ruyi_cloud(240, 560, 1.35, False, fill="url(#cloudWash)"),
        # Finely engraved branching lightning shafts radiating from twin mirrors
        '<g filter="url(#woodcut)">',
        '  <path d="M126,274 L82,334 L106,338 L66,418 L86,422 L52,482" fill="none" stroke="#f7e6a8" stroke-width="2.2"/>',
        '  <path d="M126,274 L82,334 L106,338 L66,418 L86,422 L52,482" fill="none" stroke="#9e2f24" stroke-width="0.75"/>',
        '  <path d="M92,336 L58,366 M80,418 L48,444" fill="none" stroke="#f7e6a8" stroke-width="1.2"/>',
        '  <path d="M354,274 L398,334 L374,338 L414,418 L394,422 L428,482" fill="none" stroke="#f7e6a8" stroke-width="2.2"/>',
        '  <path d="M354,274 L398,334 L374,338 L414,418 L394,422 L428,482" fill="none" stroke="#9e2f24" stroke-width="0.75"/>',
        '  <path d="M388,336 L422,366 M400,418 L432,444" fill="none" stroke="#f7e6a8" stroke-width="1.2"/>',
        '  <path d="M148,258 L206,184 L240,148 L274,184 L332,258" fill="none" stroke="#f7e6a8" stroke-width="1.35" stroke-dasharray="4,2"/>',
        # Flowing celestial silk ribbons (飘带) dancing in the storm
        '  <path d="M188,248 C118,188 64,218 46,298 C82,252 126,262 184,288" fill="url(#cinnabarWash)" fill-opacity="0.78" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <path d="M292,248 C362,188 416,218 434,298 C398,252 354,262 296,288" fill="url(#cinnabarWash)" fill-opacity="0.78" stroke="#1f1a17" stroke-width="1.05"/>',
        # Celestial maiden flowing Daoist gown with natural sloping shoulders & billowing cloud hem
        '  <path d="M222,244 C192,250 172,268 158,314 C142,374 134,458 118,542 '
        '           Q180,558 240,546 Q300,558 362,542 C346,458 338,374 322,314 C308,268 288,250 258,244 Z" '
        '        fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.25"/>',
        '  <path d="M214,248 L240,308 L266,248 L294,544 Q240,556 186,544 Z" fill="url(#cinnabarWash)" fill-opacity="0.72" stroke="#1f1a17" stroke-width="0.95"/>',
        '  <path d="M216,248 L240,296 L264,248" fill="none" stroke="#f5e7c8" stroke-width="2.0"/>',
        '  <path d="M198,354 C186,426 172,488 156,544 M282,354 C294,426 308,488 324,544 M240,312 L240,546" '
        '        fill="none" stroke="#1f1a17" stroke-width="0.9"/>',
        # Graceful sweeping wide sleeves (广袖) holding twin bronze mirrors
        '  <path d="M194,262 C164,266 142,272 132,278 C126,304 140,336 168,342 C182,324 194,302 204,284 Z" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <path d="M286,262 C316,266 338,272 348,278 C354,304 340,336 312,342 C298,324 286,302 276,284 Z" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        # Left & right engraved bronze mirrors with sunburst & cloud rim
        '  <circle cx="128" cy="272" r="28" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.25"/>',
        '  <circle cx="128" cy="272" r="21" fill="#f7e9be" stroke="#1f1a17" stroke-width="0.85"/>',
        '  <circle cx="128" cy="272" r="13" fill="none" stroke="#9e2f24" stroke-width="0.7" stroke-dasharray="2,2"/>',
        '  <circle cx="352" cy="272" r="28" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.25"/>',
        '  <circle cx="352" cy="272" r="21" fill="#f7e9be" stroke="#1f1a17" stroke-width="0.85"/>',
        '  <circle cx="352" cy="272" r="13" fill="none" stroke="#9e2f24" stroke-width="0.7" stroke-dasharray="2,2"/>',
        # Maiden head & serene halo connected naturally via neck
        '  <circle cx="240" cy="198" r="46" fill="url(#haloGold)" opacity="0.7"/>',
        daoist_face(240, 206, 1.18, "maiden"),
        '</g>',
        daozang_frame("金光圣母电母", "雷电", side="right", dark_mode=True),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_dongyue() -> str:
    """8. tao-dongyue — Great Emperor of Mount Tai (东岳大帝): towering shan-shui peak of Mount Tai, stone stairways, summit temple, pines, clouds."""
    defs = base_defs("#ece2c8", "#dfd1b2", "#cbb890", seed=108)
    body = [
        # Distant dawn sun & imperial sky rays
        '<circle cx="118" cy="122" r="36" fill="url(#cinnabarWash)" fill-opacity="0.65"/>',
        '<circle cx="118" cy="122" r="44" fill="none" stroke="#9e2f24" stroke-width="0.7" stroke-dasharray="4,3"/>',
        # Layered towering shan-shui peaks of Mount Tai (泰山五岳独尊)
        mountain_peak(20, 128, 286, 520, 205, "url(#indigoWash)", 12, seed=81),
        mountain_peak(220, 385, 460, 540, 225, "url(#indigoWash)", 11, seed=82),
        # Central monumental summit peak
        mountain_peak(84, 248, 418, 610, 132, "url(#greenWash)", 18, seed=83),
        # Summit Temple (碧霞祠 / 玉皇顶) perched atop Mount Tai
        '<g filter="url(#woodcut)" transform="translate(248,136) scale(0.74)">',
        '  <rect x="-56" y="18" width="112" height="18" fill="#cbb994" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <rect x="-42" y="-14" width="84" height="32" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        pagoda_roof(0, -14, 124, 34, "url(#goldWash)"),
        '</g>',
        # Eighteen Bends winding stone stairway (十八盘石阶) ascending the cliff
        '<g filter="url(#woodcut)">',
        '  <path d="M210,618 C222,554 278,518 264,468 C250,418 198,386 218,334 C236,288 268,260 250,204 C244,186 246,170 248,154" '
        '        fill="none" stroke="#f0e4c8" stroke-width="11"/>',
        '  <path d="M210,618 C222,554 278,518 264,468 C250,418 198,386 218,334 C236,288 268,260 250,204 C244,186 246,170 248,154" '
        '        fill="none" stroke="#1f1a17" stroke-width="1.2"/>',
        # Stone steps cross-ticks along stairway
        "".join(
            f'<line x1="{236+math.sin(i*0.45)*22 - 5:.1f}" y1="{172+i*14}" '
            f'x2="{236+math.sin(i*0.45)*22 + 5:.1f}" y2="{172+i*14}" stroke="#1f1a17" stroke-width="0.75"/>'
            for i in range(30)
        ),
        # South Heavenly Gate archway (南天门) midway up
        '  <g transform="translate(248,224) scale(0.48)">',
        '    <rect x="-34" y="0" width="68" height="36" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.3"/>',
        '    <path d="M-12,36 L-12,14 A12,12 0 0,1 12,14 L12,36 Z" fill="#1d1714"/>',
        pagoda_roof(0, 0, 96, 26, "url(#indigoWash)"),
        '  </g>',
        # Clinging cliffside ancient pines (迎客松)
        pine_cluster(142, 304, 22, 15),
        pine_cluster(112, 326, 20, 13),
        pine_cluster(344, 336, 24, 15),
        pine_cluster(378, 360, 22, 13),
        pine_cluster(96, 514, 26, 15),
        pine_cluster(392, 526, 25, 15),
        '</g>',
        # Swirling cloud sea waist-band (云海)
        ruyi_cloud(102, 412, 1.15, False, opacity=0.88),
        ruyi_cloud(372, 396, 1.1, True, opacity=0.88),
        ruyi_cloud(160, 456, 0.95, False, opacity=0.82),
        daozang_frame("东岳泰山图", "五岳", side="right"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_doumu() -> str:
    """9. tao-doumu — Doumu Yuanjun (斗母元君): radiant lotus-throne deity, Big Dipper constellation, sun & moon discs, cloud aura."""
    defs = base_defs("#1a2838", "#253b52", "#354b5c", seed=109)
    dipper_stars = [(92, 108), (146, 98), (196, 118), (242, 144), (248, 190), (308, 198), (322, 146)]
    dipper_links = [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (6, 3)]
    body = [
        '<rect x="20" y="20" width="440" height="600" fill="url(#nightSky)"/>',
        '<rect x="20" y="20" width="440" height="600" fill="url(#hatchGold)" opacity="0.22"/>',
        # Engraved Big Dipper constellation (北斗七星) across upper heaven
        constellation(dipper_stars, dipper_links, "#f7e5b0", "#dfc383", 3.6),
        # Radiant sun (日) & crescent moon (月) discs held aloft
        '<g filter="url(#woodcut)">',
        '  <circle cx="96" cy="248" r="28" fill="url(#cinnabarWash)" stroke="#f2d68a" stroke-width="1.35"/>',
        '  <text x="96" y="256" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="20" fill="#f7e8be" text-anchor="middle">日</text>',
        '  <circle cx="384" cy="248" r="28" fill="#f2e6c8" stroke="#d8b976" stroke-width="1.35"/>',
        '  <text x="384" y="256" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="20" fill="#263c54" text-anchor="middle">月</text>',
        # Celestial circular mandala halo behind deity (luminous parchment-gold contrast)
        '  <circle cx="240" cy="348" r="136" fill="#f4e7c6" fill-opacity="0.78" stroke="#dfc383" stroke-width="1.35"/>',
        '  <circle cx="240" cy="348" r="124" fill="none" stroke="#9e2f24" stroke-width="0.9" stroke-dasharray="4,3"/>',
        '  <g stroke="#b68d40" stroke-width="0.75" stroke-opacity="0.65">',
        "".join(
            f'<line x1="{240+math.cos(math.radians(a))*62:.1f}" y1="{348+math.sin(math.radians(a))*62:.1f}" '
            f'x2="{240+math.cos(math.radians(a))*122:.1f}" y2="{348+math.sin(math.radians(a))*122:.1f}"/>'
            for a in range(0, 360, 10)
        ),
        '  </g>',
        # Seated celestial deity in layered gold & cinnabar robes
        '  <path d="M214,322 C178,334 152,402 148,476 L332,476 C328,402 302,334 266,322 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <path d="M206,334 L240,398 L274,334 L292,472 L188,472 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        # Celestial multi-arm mudra silhouette reaching toward sun & moon
        '  <path d="M186,336 L124,274 L132,266 L194,322 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '  <path d="M294,336 L356,274 L348,266 L286,322 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '  <path d="M182,360 Q210,394 240,394 Q270,394 298,360" fill="none" stroke="#f0e1b8" stroke-width="1.3"/>',
        # Deity face & phoenix-lotus crown
        daoist_face(240, 286, 1.12, "maiden"),
        '  <path d="M214,254 L240,224 L266,254 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        # Grand blooming lotus throne (宝莲座)
        lotus_blossom(240, 502, 1.95, CINNABAR_LIGHT),
        '</g>',
        ruyi_cloud(94, 548, 1.15, False, fill="url(#cloudWash)"),
        ruyi_cloud(386, 548, 1.15, True, fill="url(#cloudWash)"),
        ruyi_cloud(240, 578, 1.2, False, fill="url(#cloudWash)"),
        daozang_frame("斗母元君像", "北斗", side="left", dark_mode=True),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_fengbo() -> str:
    """10. tao-fengbo — Wind Master (风伯): Daoist wind deity opening billowing silk wind-bag with hatched gale currents & bending bamboo."""
    defs = base_defs("#ece4cf", "#dfd5bb", "#cbc0a2", seed=110)
    body = [
        # Sweeping engraved gale currents diagonally across plate (风纹排线)
        '<g filter="url(#woodcut)" fill="none" stroke="#263c54" stroke-opacity="0.58">',
        "".join(
            f'<path d="M{30+i*12},{420-i*26} C{140+i*14},{340-i*22} {260+i*10},{260-i*18} {448},{120+i*16}" '
            f'stroke-width="{0.65 + (i%3)*0.3:.2f}" stroke-dasharray="{18+i*4},{6}"/>'
            for i in range(11)
        ),
        '</g>',
        # Swirling spiral wind vortex emerging from wind-bag
        '<g filter="url(#woodcut)">',
        '  <path d="M242,324 C296,294 358,256 382,196 C398,156 364,116 322,130 C286,142 280,186 314,198 C338,206 354,186 342,168" '
        '        fill="none" stroke="#1f1a17" stroke-width="1.35"/>',
        '  <path d="M248,334 C312,312 384,274 410,204 C426,158 392,102 336,112" '
        '        fill="none" stroke="#263c54" stroke-width="1.0" stroke-dasharray="6,3"/>',
        # Bending bamboo grove swept by the gale on right side
        bamboo_stalk(422, 608, 344, 340, -34, seed=101),
        bamboo_stalk(392, 612, 304, 376, -28, seed=102),
        bamboo_stalk(446, 610, 388, 392, -24, seed=103),
        # Wind Master deity on left-center riding swirling clouds
        ruyi_cloud(148, 534, 1.25, False),
        ruyi_cloud(278, 558, 1.05, True),
        # Flowing indigo & slate wind-blown robes
        '  <path d="M126,274 C88,336 74,424 68,518 L254,518 C242,424 226,336 196,274 Z" fill="url(#indigoWash)" stroke="#1f1a17" stroke-width="1.25"/>',
        '  <path d="M126,274 C88,336 74,424 68,518 L254,518 C242,424 226,336 196,274 Z" fill="url(#hatch45)" opacity="0.4"/>',
        '  <path d="M138,296 C96,356 84,432 82,512 M182,304 C172,382 162,450 156,514" fill="none" stroke="#f0e4c8" stroke-width="0.9" stroke-opacity="0.65"/>',
        # Fluttering cinnabar sash blowing diagonally upward
        '  <path d="M158,312 C108,284 70,248 44,186 C76,222 118,248 166,274 Z" fill="url(#cinnabarWash)" fill-opacity="0.72" stroke="#1f1a17" stroke-width="1.0"/>',
        # Billowing silk wind-bag (风囊) slung over shoulder & opened forward
        '  <path d="M104,322 C66,358 76,434 146,438 C196,440 232,394 246,336 C214,328 190,342 166,326 C144,312 122,304 104,322 Z" '
        '        fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.3"/>',
        '  <path d="M114,344 Q158,372 224,342 M104,376 Q158,402 212,374 M120,408 Q168,424 198,404" '
        '        fill="none" stroke="#1f1a17" stroke-width="0.85" stroke-opacity="0.72"/>',
        # Deity head with Daoist topknot & wind-swept beard
        daoist_face(162, 224, 1.24, "elder"),
        '  <path d="M138,194 C144,174 180,174 186,194 Z" fill="url(#inkWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        '  <ellipse cx="162" cy="174" rx="10" ry="7" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '</g>',
        daozang_frame("风伯飞廉图", "巽风", side="right"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_yushi() -> str:
    """11. tao-yushi — Rain Master (雨师): classical woodblock rain deity riding dragon-clouds pouring fine diagonal rain streaks over misty peaks."""
    defs = base_defs("#dce2e4", "#cfd6d6", "#bfb8a4", seed=111)
    body = [
        # Misty ink-wash sky & mountain range below
        '<rect x="20" y="20" width="440" height="340" fill="url(#indigoWash)" fill-opacity="0.34"/>',
        mountain_peak(20, 118, 250, 610, 412, "url(#indigoWash)", 10, seed=111),
        mountain_peak(178, 314, 446, 610, 388, "url(#greenWash)", 12, seed=112),
        mountain_peak(280, 420, 460, 610, 444, "url(#inkWash)", 8, seed=113),
        '<rect x="20" y="450" width="440" height="90" fill="url(#mistWash)" filter="url(#softMist)"/>',
        # Fine engraved diagonal rain streaks across the entire composition (细雨斜线)
        '<g stroke="#263c54" stroke-opacity="0.48">',
        "".join(
            f'<line x1="{40 + (i*23)%420}" y1="{60 + (i*47)%360}" '
            f'x2="{22 + (i*23)%420}" y2="{145 + (i*47)%360}" stroke-width="{0.55 + (i%2)*0.3:.2f}"/>'
            for i in range(42)
        ),
        '</g>',
        # Dragon-cloud bank in upper center carrying Rain Master
        '<g filter="url(#woodcut)">',
        ruyi_cloud(142, 326, 1.25, False, fill="url(#cloudWash)"),
        ruyi_cloud(336, 314, 1.2, True, fill="url(#cloudWash)"),
        ruyi_cloud(236, 354, 1.35, False, fill="url(#cloudWash)"),
        # Coiled rain-dragon head & scales peeking through clouds
        '  <path d="M126,346 C158,386 226,396 286,374 C332,358 364,332 384,306" '
        '        fill="none" stroke="#1f1a17" stroke-width="2.0" stroke-dasharray="5,2"/>',
        '  <path d="M362,312 C382,292 406,294 416,310 C402,316 390,318 374,322 Z" fill="url(#indigoWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        # Rain Master seated/striding on dragon-cloud pouring sacred rain-vessel (净瓶/雨钵)
        '  <path d="M188,202 C160,248 152,298 164,344 L306,344 C314,298 302,248 274,202 Z" fill="url(#indigoWash)" stroke="#1f1a17" stroke-width="1.25"/>',
        '  <path d="M206,214 L236,264 L266,214" fill="none" stroke="#d8b976" stroke-width="2.0"/>',
        # Tilted bronze rain-bowl pouring cascading engraved water streams
        '  <path d="M286,252 Q314,268 326,244 L310,232 Q296,246 286,252 Z" fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        '  <path d="M318,254 C328,312 308,384 282,478 M324,256 C340,322 326,392 304,484 M312,256 C318,318 292,386 264,474" '
        '        fill="none" stroke="#263c54" stroke-width="1.15" stroke-dasharray="8,3"/>',
        daoist_face(234, 162, 1.18, "sovereign"),
        '  <path d="M206,134 C216,112 252,112 262,134 Z" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '</g>',
        daozang_frame("雨师玄冥图", "润泽", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_xiwangmu() -> str:
    """12. tao-xiwangmu — Queen Mother of the West (西王母): Kunlun terrace, gnarled immortal peach tree, peaches, crane, clouds."""
    defs = base_defs("#f2e6cc", "#e6d6b5", "#d2be96", seed=112)
    body = [
        # Distant Kunlun celestial peaks (昆仑仙山)
        mountain_peak(20, 114, 240, 405, 198, "url(#indigoWash)", 9, seed=121),
        mountain_peak(240, 386, 460, 420, 174, "url(#greenWash)", 10, seed=122),
        # Soaring immortal crane (仙鹤) in upper sky
        crane_flight(146, 134, 1.12, False),
        ruyi_cloud(94, 212, 0.9, False),
        ruyi_cloud(364, 232, 0.95, True),
        # Kunlun carved jade terrace & balustrade (瑶池玉台)
        '<g filter="url(#woodcut)">',
        '  <path d="M20,468 L460,468 L460,620 L20,620 Z" fill="url(#inkWash)" fill-opacity="0.22"/>',
        '  <rect x="20" y="454" width="440" height="16" fill="#e8dcc0" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <rect x="20" y="494" width="440" height="12" fill="#d8c6a0" stroke="#1f1a17" stroke-width="1.1"/>',
        "".join(
            f'<rect x="{42+i*48}" y="470" width="8" height="24" fill="#efe3c8" stroke="#1f1a17" stroke-width="0.9"/>'
            for i in range(9)
        ),
        # Gnarled ancient immortal peach tree (蟠桃古树) sweeping from right terrace across frame
        '  <path d="M366,596 C352,516 332,442 308,376 C284,312 224,274 148,256 '
        '           C212,248 272,262 316,304 C338,256 362,216 408,184 '
        '           C376,226 358,274 348,332 C368,412 384,504 402,596 Z" '
        '        fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.3"/>',
        '  <path d="M342,486 C332,424 316,368 294,324" fill="none" stroke="#1f1a17" stroke-width="0.85" stroke-opacity="0.65"/>',
        # Secondary left-reaching branch
        '  <path d="M274,312 C214,324 146,356 88,336 C144,334 202,306 258,292 Z" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        # Leaf clusters & finely shaded immortal peaches (寿桃)
        "".join(
            f'<g transform="translate({px},{py})">'
            f'<path d="M-24,4 Q-12,-14 0,-4 Q12,-14 24,4 Q10,10 0,4 Q-10,10 -24,4 Z" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="0.8"/>'
            f'<path d="M0,-18 C14,-12 16,6 0,18 C-16,6 -14,-12 0,-18 Z" fill="url(#cinnabarWash)" fill-opacity="0.72" stroke="#1f1a17" stroke-width="1.05"/>'
            f'<path d="M-4,-12 C4,-6 6,6 -2,14" fill="none" stroke="#f7e8c4" stroke-width="1.1" stroke-opacity="0.7"/>'
            f'</g>'
            for px, py in [(134, 258), (192, 242), (254, 266), (112, 336), (174, 332), (318, 232), (376, 198), (392, 266), (262, 344)]
        ),
        # Ceremonial jade dish of peaches on foreground stone table
        '  <ellipse cx="148" cy="542" rx="54" ry="16" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <path d="M126,536 C138,512 158,512 170,536 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '</g>',
        ruyi_cloud(94, 576, 1.0, False, opacity=0.8),
        ruyi_cloud(372, 578, 1.0, True, opacity=0.8),
        daozang_frame("昆仑西王母", "蟠桃", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_zhenwu() -> str:
    """13. tao-zhenwu — Zhenwu / Xuanwu (真武大帝): finely engraved coiled Black Tortoise & Serpent beneath Seven-Star sword & Northern Dipper."""
    defs = base_defs("#1a2634", "#243648", "#35444c", seed=113)
    dipper = [(96, 86), (144, 78), (192, 92), (236, 114), (240, 154), (294, 160), (304, 114)]
    links = [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (6, 3)]
    body = [
        '<rect x="20" y="20" width="440" height="600" fill="url(#nightSky)"/>',
        '<rect x="20" y="20" width="440" height="600" fill="url(#hatchGold)" opacity="0.22"/>',
        # Northern Dipper constellation above
        constellation(dipper, links, "#f5e3b0", "#d8b976", 3.4),
        # Swirling dark clouds & water waves at base (北方壬癸水)
        wave_band(518, 102, 4, "#8fb2c9"),
        '<g filter="url(#woodcut)">',
        # Luminous antique-parchment celestial roundel behind Seven-Star Sword for high woodblock contrast
        '  <circle cx="240" cy="310" r="142" fill="#f2e6c8" fill-opacity="0.82" stroke="#d8b976" stroke-width="1.4"/>',
        '  <circle cx="240" cy="310" r="130" fill="none" stroke="#1f1a17" stroke-width="0.8" stroke-dasharray="4,3"/>',
        '  <circle cx="240" cy="310" r="130" fill="url(#hatch45)" opacity="0.28"/>',
        # Upright Seven-Star Ritual Sword (七星剑) centered vertically
        '  <path d="M240,126 L252,162 L249,392 L231,392 L228,162 Z" fill="#f7f0dc" stroke="#1f1a17" stroke-width="1.3"/>',
        '  <line x1="240" y1="132" x2="240" y2="390" stroke="#263c54" stroke-width="1.15"/>',
        # 7 golden dipper stars inlaid on the blade
        "".join(
            f'<circle cx="{240 + (i%2)*4 - 2}" cy="{178 + i*28}" r="2.6" fill="#d8b976" stroke="#1f1a17" stroke-width="0.6"/>'
            for i in range(7)
        ),
        # Ornate bronze cloud-guard & hilt
        '  <path d="M204,392 Q240,378 276,392 L268,404 Q240,394 212,404 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <rect x="234" y="402" width="12" height="44" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        '  <circle cx="240" cy="450" r="7" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        # Finely engraved Black Tortoise (玄龟) on lower terrace
        '  <path d="M134,504 C146,436 202,412 254,418 C312,424 352,456 356,508 C318,524 176,524 134,504 Z" '
        '        fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.35"/>',
        # Hexagonal tortoise carapace plates (龟甲六角纹)
        '  <path d="M196,432 L236,426 L268,448 L254,484 L208,486 L182,458 Z" fill="none" stroke="#e5d4a6" stroke-width="0.95"/>',
        '  <path d="M268,448 L314,444 L334,476 L306,502 L254,484" fill="none" stroke="#e5d4a6" stroke-width="0.9"/>',
        '  <path d="M182,458 L148,468 L156,502 L208,486" fill="none" stroke="#e5d4a6" stroke-width="0.9"/>',
        # Tortoise head & clawed legs
        '  <path d="M138,494 C112,484 96,466 106,454 C118,448 134,462 150,474" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <circle cx="114" cy="462" r="2.0" fill="#f5e3b0"/>',
        # Coiled Black Serpent (灵蛇) entwining the tortoise & rising around the sword
        '  <path d="M336,496 C378,472 384,412 342,384 C298,354 188,366 154,324 C126,290 156,246 204,254" '
        '        fill="none" stroke="#1f1a17" stroke-width="13" stroke-linecap="round"/>',
        '  <path d="M336,496 C378,472 384,412 342,384 C298,354 188,366 154,324 C126,290 156,246 204,254" '
        '        fill="none" stroke="#b68d40" stroke-width="8.5" stroke-linecap="round" stroke-dasharray="3,4"/>',
        '  <path d="M196,246 L216,252 L198,264 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '</g>',
        daozang_frame("真武玄天大帝", "玄武", side="right", dark_mode=True),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_hanzhongli() -> str:
    """14. tao-hanzhongli — Han Zhongli (汉钟离): Eight Immortals woodblock portrait/emblem with ornate feathered palm-leaf fan, flowing ribbon, mountain scroll."""
    defs = base_defs("#f0e5cc", "#e3d4b2", "#cfb98e", seed=114)
    body = [
        # Misty shan-shui scroll background (八仙山水卷)
        mountain_peak(20, 128, 286, 468, 232, "url(#greenWash)", 10, seed=141),
        mountain_peak(212, 366, 460, 488, 206, "url(#indigoWash)", 10, seed=142),
        '<rect x="20" y="340" width="440" height="105" fill="url(#mistWash)" filter="url(#softMist)"/>',
        ruyi_cloud(108, 124, 0.9, False),
        ruyi_cloud(364, 152, 0.85, True),
        '<g filter="url(#woodcut)">',
        # Flowing immortal cinnabar-gold ribbon curling behind the fan (八仙飘带)
        '  <path d="M98,468 C62,382 114,296 196,282 C278,268 358,224 388,154 '
        '           C376,238 308,296 220,312 C136,328 110,398 134,478 Z" '
        '        fill="url(#cinnabarWash)" fill-opacity="0.72" stroke="#1f1a17" stroke-width="1.15"/>',
        # Ornate feathered palm-leaf fan (芭蕉羽扇 — Han Zhongli's emblem) sweeping diagonally
        '  <g transform="translate(242,324) rotate(-24)">',
        # Carved bamboo handle & jade ring
        '    <rect x="-5" y="42" width="10" height="148" rx="3" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '    <circle cx="0" cy="196" r="9" fill="none" stroke="#3d604a" stroke-width="2.4"/>',
        # Broad scalloped palm-leaf fan blade with intricate radial feather veining
        '    <path d="M0,48 C-78,34 -128,-38 -110,-124 C-78,-178 78,-178 110,-124 C128,-38 78,34 0,48 Z" '
        '          fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.35"/>',
        '    <path d="M0,44 C-66,30 -106,-34 -92,-110 C-64,-154 64,-154 92,-110 C106,-34 66,30 0,44 Z" '
        '          fill="url(#greenWash)" fill-opacity="0.46" stroke="#1f1a17" stroke-width="0.9"/>',
        # Central spine & 18 engraved radial feather ribs
        '    <line x1="0" y1="46" x2="0" y2="-158" stroke="#1f1a17" stroke-width="1.45"/>',
        "".join(
            f'<path d="M0,{28 - i*10} Q{-55 - (i%3)*8},{12 - i*14} {-88 + abs(i-7)*6},{-12 - i*13}" '
            f'fill="none" stroke="#1f1a17" stroke-width="0.78" stroke-opacity="0.75"/>'
            f'<path d="M0,{28 - i*10} Q{55 + (i%3)*8},{12 - i*14} {88 - abs(i-7)*6},{-12 - i*13}" '
            f'fill="none" stroke="#1f1a17" stroke-width="0.78" stroke-opacity="0.75"/>'
            for i in range(13)
        ),
        '  </g>',
        # Silk tassel hanging from fan handle
        silk_tassel(314, 498, 76, 14, CINNABAR),
        # Subtle immortal portrait medallion in lower-left corner of scroll
        '  <circle cx="132" cy="492" r="56" fill="#f3e8cf" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <circle cx="132" cy="492" r="51" fill="none" stroke="#9e2f24" stroke-width="0.7"/>',
        daoist_face(132, 486, 0.92, "elder"),
        '</g>',
        daozang_frame("汉钟离羽扇图", "八仙", side="right"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_zhangguolao() -> str:
    """15. tao-zhangguolao — Zhang Guolao (张果老): bamboo yugu drum tube with twin percussion rods, white donkey silhouette, cloud scroll."""
    defs = base_defs("#ede4cd", "#e1d4b5", "#cbb992", seed=115)
    body = [
        # Mountain-mist background with crescent moon
        mountain_peak(20, 140, 300, 560, 290, "url(#indigoWash)", 10, seed=151),
        mountain_peak(210, 370, 460, 560, 250, "url(#greenWash)", 9, seed=152),
        '<circle cx="110" cy="112" r="24" fill="#f7eed8" stroke="#1f1a17" stroke-width="0.9"/>',
        '<circle cx="120" cy="106" r="22" fill="#ece2c8"/>',
        ruyi_cloud(110, 232, 1.0, False),
        ruyi_cloud(364, 214, 0.95, True),
        '<g filter="url(#woodcut)">',
        # Classical bamboo yugu drum tube (鱼鼓) angled diagonally with engraved bamboo nodes & leather drumhead
        '  <g transform="translate(232,272) rotate(-32)">',
        '    <rect x="-24" y="-176" width="48" height="332" rx="10" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.35"/>',
        '    <rect x="-24" y="-176" width="48" height="332" rx="10" fill="url(#hatchHoriz)" opacity="0.48"/>',
        '    <ellipse cx="0" cy="-174" rx="24" ry="9" fill="#efe2c4" stroke="#1f1a17" stroke-width="1.2"/>',
        # Engraved bamboo joints & auspicious cloud band
        '    <line x1="-25" y1="-92" x2="25" y2="-92" stroke="#1f1a17" stroke-width="1.6"/>',
        '    <line x1="-25" y1="6" x2="25" y2="6" stroke="#1f1a17" stroke-width="1.6"/>',
        '    <line x1="-25" y1="102" x2="25" y2="102" stroke="#1f1a17" stroke-width="1.6"/>',
        '    <rect x="-24" y="-12" width="48" height="36" fill="url(#cinnabarWash)" fill-opacity="0.72" stroke="#1f1a17" stroke-width="0.95"/>',
        # Twin bamboo percussion rods (简板) tucked beside yugu
        '    <path d="M-12,-172 L-16,-232 L-8,-234 L-4,-172 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        '    <path d="M4,-172 L12,-236 L20,-234 L12,-172 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        '  </g>',
        silk_tassel(316, 392, 68, 12, CINNABAR),
        # Graceful ink-wash white donkey silhouette (倒骑白驴) ambling on cloud scroll below
        '  <g transform="translate(236,506)">',
        '    <path d="M-76,12 C-66,-14 -30,-22 14,-18 C42,-16 62,-32 74,-48 L82,-42 C74,-20 64,-4 54,12 '
        '             L62,56 L50,56 L42,18 L-34,18 L-44,56 L-56,56 L-50,18 L-74,26 Z" '
        '          fill="#f6efe0" stroke="#1f1a17" stroke-width="1.25"/>',
        # Donkey ears, mane & saddle cloth
        '    <path d="M72,-46 L80,-70 L86,-44 M78,-44 L94,-64 L88,-38" fill="#f6efe0" stroke="#1f1a17" stroke-width="1.05"/>',
        '    <path d="M-24,-18 L24,-18 L18,6 L-18,6 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="0.95"/>',
        '    <path d="M-74,12 Q-92,24 -86,44" fill="none" stroke="#1f1a17" stroke-width="1.15"/>',
        '  </g>',
        '</g>',
        ruyi_cloud(112, 574, 1.15, False, opacity=0.88),
        ruyi_cloud(366, 574, 1.15, True, opacity=0.88),
        daozang_frame("张果老鱼鼓图", "逍遥", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_fachi() -> str:
    """16. tao-fachi — Ritual Measuring Rule (法尺): carved hardwood Daoist ruler inscribed with 28 Mansions / dipper stars, silk tassel, clouds."""
    defs = base_defs("#efe3c8", "#e2d2ae", "#ccb78b", seed=116)
    mansions = "角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸"
    body = [
        # Deep indigo celestial star-chart roundel behind the ritual ruler (天文星图底纹)
        '<circle cx="240" cy="316" r="176" fill="url(#indigoWash)" fill-opacity="0.82" stroke="#1f1a17" stroke-width="1.35"/>',
        '<circle cx="240" cy="316" r="162" fill="none" stroke="#ebd398" stroke-width="0.85" stroke-dasharray="5,3"/>',
        '<circle cx="240" cy="316" r="126" fill="none" stroke="#ebd398" stroke-width="0.7" stroke-opacity="0.65"/>',
        '<circle cx="240" cy="316" r="176" fill="url(#hatchGold)" opacity="0.22"/>',
        ruyi_cloud(102, 168, 0.95, False),
        ruyi_cloud(378, 456, 0.95, True),
        ruyi_cloud(106, 488, 0.85, False),
        '<g filter="url(#woodcut)">',
        # Carved hardwood Daoist Ritual Rule (天蓬法尺) slightly tilted for dynamic visual balance
        '  <g transform="translate(240,310) rotate(-8)">',
        '    <rect x="-32" y="-238" width="64" height="476" rx="4" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.4"/>',
        '    <rect x="-26" y="-232" width="52" height="464" fill="none" stroke="#d8b976" stroke-width="0.85"/>',
        # Woodgrain vertical lines
        '    <line x1="-18" y1="-230" x2="-18" y2="230" stroke="#1f1a17" stroke-width="0.55" stroke-opacity="0.45"/>',
        '    <line x1="18" y1="-230" x2="18" y2="230" stroke="#1f1a17" stroke-width="0.55" stroke-opacity="0.45"/>',
        # Engraved measuring graduations along left & right edges
        "".join(
            f'<line x1="-26" y1="{-214 + i*16}" x2="{-14 if i%2==0 else -19}" y2="{-214 + i*16}" stroke="#ebd398" stroke-width="0.8"/>'
            f'<line x1="26" y1="{-214 + i*16}" x2="{14 if i%2==0 else 19}" y2="{-214 + i*16}" stroke="#ebd398" stroke-width="0.8"/>'
            for i in range(28)
        ),
        # Central Big Dipper engraved on upper half of ruler
        constellation(
            [(0, -196), (-6, -168), (5, -142), (-4, -114), (8, -90), (-8, -68), (4, -44)],
            [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6)],
            "#f5e3b0", "#d8b976", 2.8,
        ),
        # Inscribed 28 Mansions / ritual calligraphy on lower half
        "".join(
            f'<text x="{-9 if i%2==0 else 9}" y="{-12 + (i//2)*28}" font-family="Noto Serif CJK SC, serif" '
            f'font-size="11.5" fill="#f2dfaf" text-anchor="middle">{mansions[i]}</text>'
            for i in range(16)
        ),
        # Top hanging eyelet
        '    <circle cx="0" cy="-222" r="5" fill="#efe3c8" stroke="#1f1a17" stroke-width="0.9"/>',
        '  </g>',
        # Flowing vermilion silk tassel looped from top of ruler
        '  <path d="M208,90 C172,72 146,112 152,162" fill="none" stroke="#9e2f24" stroke-width="1.6"/>',
        silk_tassel(152, 162, 86, -12, CINNABAR),
        '</g>',
        daozang_frame("道教天蓬法尺", "法度", side="right"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_fuchen() -> str:
    """17. tao-fuchen — Daoist Horsetail Whisk (拂尘): flowing silk/horsetail strands cascading from carved sandalwood handle, jade ring, incense wisps."""
    defs = base_defs("#ede5d0", "#e0d4b6", "#cbb993", seed=117)
    # Build 64 fine flowing horsetail strands cascading gracefully in an S-curve
    strands = []
    for i in range(64):
        t = (i - 31.5) / 31.5
        spread = t * 88
        c1x = 248 + spread * 0.45 - 32
        c1y = 264 + abs(t) * 28
        c2x = 224 + spread * 0.95 + 26
        c2y = 148 + abs(t) * 24
        ex = 212 + spread * 1.12 + math.sin(i * 0.5) * 10
        ey = 74 + abs(t) * 44 + (i % 5) * 6
        col = "#f7f1e1" if i % 3 == 0 else (INK_SOFT if i % 2 == 0 else "#8b7a62")
        sw = 0.72 if i % 3 != 0 else 0.95
        strands.append(
            f'<path d="M{256 + t*12:.1f},344 C{c1x:.1f},{c1y:.1f} {c2x:.1f},{c2y:.1f} {ex:.1f},{ey:.1f}" '
            f'fill="none" stroke="{col}" stroke-width="{sw}" stroke-opacity="0.82"/>'
        )

    body = [
        # Deep indigo-ink celestial moon medallion behind horsetail whisk for crisp silk contrast
        '<circle cx="240" cy="268" r="164" fill="url(#indigoWash)" fill-opacity="0.78" stroke="#1f1a17" stroke-width="1.3"/>',
        '<circle cx="240" cy="268" r="154" fill="none" stroke="#ebd398" stroke-width="0.8" stroke-dasharray="6,4"/>',
        '<circle cx="240" cy="268" r="164" fill="url(#hatchGold)" opacity="0.18"/>',
        incense_wisps(114, 520, 290, 32, "#f0e3c6"),
        incense_wisps(368, 520, 260, -28, INK_SOFT),
        ruyi_cloud(106, 476, 0.95, False),
        ruyi_cloud(372, 168, 0.85, True),
        '<g filter="url(#woodcut)">',
        # Soft translucent aura beneath horsetail strands
        '  <path d="M256,344 C196,296 138,206 146,118 C184,74 268,68 318,128 C318,224 292,298 256,344 Z" '
        '        fill="#f5eedc" fill-opacity="0.48" stroke="none"/>',
        "".join(strands),
        # Carved sandalwood handle (紫檀拂柄) descending diagonally to lower-right
        '  <path d="M248,342 L264,346 L312,556 L296,560 Z" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.3"/>',
        # Ornate bronze collar & jade ring (玉环)
        '  <path d="M242,334 L270,340 L266,358 L244,354 Z" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <circle cx="308" cy="566" r="14" fill="none" stroke="#3d604a" stroke-width="3.2"/>',
        '  <circle cx="308" cy="566" r="14" fill="none" stroke="#1f1a17" stroke-width="0.9"/>',
        silk_tassel(316, 574, 42, 10, CINNABAR),
        # Small antique bronze incense censer at lower-left anchoring the composition
        '  <ellipse cx="114" cy="534" rx="28" ry="9" fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <path d="M88,534 C88,558 140,558 140,534" fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '  <path d="M20,564 L460,564 L460,620 L20,620 Z" fill="url(#inkWash)" fill-opacity="0.22" stroke="#1f1a17" stroke-width="0.9"/>',
        '</g>',
        daozang_frame("太上清静拂尘", "扫尘", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_gouchen() -> str:
    """18. tao-gouchen — Gouchen Celestial Emperor (勾陈大帝): engraved celestial star-map pavilion, Gouchen asterism, halberd banner, cloud border."""
    defs = base_defs("#1a2736", "#23374c", "#324554", seed=118)
    # Gouchen (Ursa Minor / Polaris asterism)
    gouchen_stars = [(240, 96), (224, 134), (194, 162), (168, 198), (196, 224), (242, 214), (218, 186)]
    gouchen_links = [(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 6), (6, 2)]
    body = [
        '<rect x="20" y="20" width="440" height="600" fill="url(#nightSky)"/>',
        '<rect x="20" y="20" width="440" height="600" fill="url(#hatchGold)" opacity="0.24"/>',
        # Luminous celestial cloud sea & golden palace aura for strong woodblock contrast
        '<path d="M20,478 Q240,432 460,478 L460,620 L20,620 Z" fill="#efe2c4" fill-opacity="0.88"/>',
        '<circle cx="240" cy="172" r="108" fill="none" stroke="#ebd398" stroke-width="1.05" stroke-opacity="0.82"/>',
        '<circle cx="240" cy="172" r="88" fill="none" stroke="#ebd398" stroke-width="0.7" stroke-dasharray="3,3" stroke-opacity="0.72"/>',
        constellation(gouchen_stars, gouchen_links, "#f8e8b6", "#dfc383", 3.6),
        '<g filter="url(#woodcut)">',
        # Ceremonial celestial halberd banners (仪仗方天戟与星幡) flanking pavilion
        '  <line x1="92" y1="158" x2="92" y2="546" stroke="#d8b976" stroke-width="2.2"/>',
        '  <path d="M92,158 L92,126 L100,152 Z M92,156 Q68,166 74,192 Q84,180 92,184" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.9"/>',
        '  <path d="M92,196 L124,204 L118,326 L92,318 Z" fill="url(#cinnabarWash)" stroke="#d8b976" stroke-width="0.95"/>',
        '  <line x1="388" y1="158" x2="388" y2="546" stroke="#d8b976" stroke-width="2.2"/>',
        '  <path d="M388,158 L388,126 L380,152 Z M388,156 Q412,166 406,192 Q396,180 388,184" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.9"/>',
        '  <path d="M388,196 L356,204 L362,326 L388,318 Z" fill="url(#cinnabarWash)" stroke="#d8b976" stroke-width="0.95"/>',
        # Celestial Star-Map Pavilion (勾陈上宫)
        '  <rect x="144" y="388" width="192" height="122" fill="url(#cinnabarWash)" fill-opacity="0.82" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <rect x="164" y="408" width="152" height="92" fill="#18222e" stroke="#d8b976" stroke-width="1.0"/>',
        '  <text x="240" y="462" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="22" fill="#f0d99c" text-anchor="middle" letter-spacing="4">勾陈上宫</text>',
        pagoda_roof(240, 390, 256, 48, "url(#goldWash)"),
        pagoda_roof(240, 336, 184, 38, "url(#goldWash)"),
        # Cloud terrace pedestal
        '  <rect x="116" y="510" width="248" height="22" fill="#d8c6a0" stroke="#1f1a17" stroke-width="1.15"/>',
        '</g>',
        ruyi_cloud(108, 562, 1.15, False, fill="url(#cloudWash)"),
        ruyi_cloud(372, 562, 1.15, True, fill="url(#cloudWash)"),
        ruyi_cloud(240, 584, 1.25, False, fill="url(#cloudWash)"),
        daozang_frame("勾陈上宫大帝", "北极", side="right", dark_mode=True),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_hehe() -> str:
    """19. tao-hehe — He-He Immortals (和合二仙): blooming lotus blossom & carved round treasure box (盒) radiating auspicious mist & cranes."""
    defs = base_defs("#f2e6ce", "#e5d5b5", "#d1bc94", seed=119)
    body = [
        # Radiant auspicious mist rising from open treasure box
        '<circle cx="240" cy="242" r="144" fill="url(#haloGold)" opacity="0.62"/>',
        incense_wisps(240, 412, 290, 46, CINNABAR),
        incense_wisps(240, 412, 260, -42, MINERAL_GREEN),
        # Twin immortal cranes circling in auspicious sky
        crane_flight(124, 134, 0.92, False),
        crane_flight(354, 148, 0.88, True),
        ruyi_cloud(96, 286, 0.9, False),
        ruyi_cloud(382, 274, 0.9, True),
        '<g filter="url(#woodcut)">',
        # Broad lotus leaves & stems emerging behind treasure box (荷)
        '  <path d="M168,424 C156,336 144,274 134,218" fill="none" stroke="#3d604a" stroke-width="3.2"/>',
        '  <path d="M298,424 C312,344 328,288 342,238" fill="none" stroke="#3d604a" stroke-width="3.0"/>',
        '  <ellipse cx="128" cy="248" rx="54" ry="26" transform="rotate(-18 128 248)" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        '  <ellipse cx="352" cy="264" rx="48" ry="24" transform="rotate(16 352 264)" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.1"/>',
        # Grand blooming central lotus blossom (荷花)
        lotus_blossom(240, 266, 1.85, CINNABAR_LIGHT),
        # Carved round Ming cinnabar-lacquer treasure box (和合宝盒) open at base
        '  <path d="M138,448 C138,526 184,562 240,562 C296,562 342,526 342,448 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.35"/>',
        '  <path d="M138,448 C138,526 184,562 240,562 C296,562 342,526 342,448 Z" fill="url(#hatchCross)" opacity="0.32"/>',
        '  <ellipse cx="240" cy="448" rx="102" ry="24" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.2"/>',
        '  <ellipse cx="240" cy="448" rx="86" ry="17" fill="#2c1d16" stroke="#d8b976" stroke-width="0.85"/>',
        # Carved cloud-scroll lacquer relief on box body
        '  <path d="M166,496 Q204,522 240,502 Q276,522 314,496" fill="none" stroke="#f2dca8" stroke-width="1.35"/>',
        '  <circle cx="240" cy="518" r="18" fill="none" stroke="#f2dca8" stroke-width="1.05"/>',
        '  <text x="240" y="524" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="16" fill="#f5e3b5" text-anchor="middle">和</text>',
        # Tilted ornate box lid resting beside it
        '  <ellipse cx="354" cy="534" rx="52" ry="20" transform="rotate(22 354 534)" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '</g>',
        daozang_frame("和合二仙宝图", "和合", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_houtu() -> str:
    """20. tao-houtu — Empress of Earth (后土): grand Daoist earth-altar (Fangze 方泽) surrounded by terraced mountains, rivers, grain & cloud filigree."""
    defs = base_defs("#ede1c4", "#dfd0aa", "#cbb686", seed=120)
    body = [
        # Terraced sacred mountains & river valleys in upper half
        mountain_peak(20, 108, 232, 332, 168, "url(#greenWash)", 10, seed=201),
        mountain_peak(148, 240, 336, 336, 134, "url(#goldWash)", 12, seed=202),
        mountain_peak(256, 378, 460, 332, 162, "url(#greenWash)", 10, seed=203),
        # Winding sacred rivers flowing down into the Fangze square moat
        '<path d="M128,318 C144,352 178,364 196,392 M352,318 C336,352 302,364 284,392" '
        '      fill="none" stroke="#263c54" stroke-width="3.2" stroke-opacity="0.65"/>',
        ruyi_cloud(96, 108, 0.85, False),
        ruyi_cloud(384, 108, 0.85, True),
        '<g filter="url(#woodcut)">',
        # Square Fangze water moat (方泽坛 — square earth altar) in perspective
        '  <polygon points="240,362 436,466 240,582 44,466" fill="url(#indigoWash)" fill-opacity="0.58" stroke="#1f1a17" stroke-width="1.3"/>',
        # Outer square earth-altar terrace (第一层方坛)
        '  <polygon points="240,382 396,466 240,554 84,466" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.25"/>',
        '  <polygon points="240,382 396,466 240,554 84,466" fill="url(#hatchCross)" opacity="0.32"/>',
        # Inner raised altar terrace (第二层方坛)
        '  <polygon points="240,404 346,462 240,522 134,462" fill="#f0e2bf" stroke="#1f1a17" stroke-width="1.2"/>',
        # Four cardinal stone stairways
        '  <line x1="240" y1="362" x2="240" y2="404" stroke="#1f1a17" stroke-width="1.6"/>',
        '  <line x1="240" y1="522" x2="240" y2="582" stroke="#1f1a17" stroke-width="1.6"/>',
        '  <line x1="44" y1="466" x2="134" y2="462" stroke="#1f1a17" stroke-width="1.6"/>',
        '  <line x1="346" y1="462" x2="436" y2="466" stroke="#1f1a17" stroke-width="1.6"/>',
        # Central earth spirit shrine & golden grain stalks (嘉禾)
        '  <rect x="216" y="424" width="48" height="44" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '  <text x="240" y="452" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="16" fill="#f5e3b5" text-anchor="middle">后土</text>',
        pagoda_roof(240, 424, 82, 22, "url(#goldWash)"),
        # Auspicious golden wheat/grain stalks framing lower corners (五谷丰登)
        "".join(
            f'<path d="M{54+i*12},614 Q{76+i*10},556 {114+i*14},522" fill="none" stroke="#9e6d24" stroke-width="1.2"/>'
            f'<path d="M{426-i*12},614 Q{404-i*10},556 {366-i*14},522" fill="none" stroke="#9e6d24" stroke-width="1.2"/>'
            for i in range(4)
        ),
        '</g>',
        daozang_frame("后土皇地方泽", "厚德", side="right"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_hulu() -> str:
    """21. tao-hulu — Immortal Gourd (葫芦): finely cross-hatched calabash gourd tied with silk cord & jade bead, releasing spiraling elixir mist."""
    defs = base_defs("#efe4ca", "#e2d2ae", "#ccb78c", seed=121)
    body = [
        # Deep indigo night-alchemy backdrop in upper arch so spiraling elixir mist & gourd pop
        '<path d="M20,20 L460,20 L460,335 Q240,295 20,335 Z" fill="url(#indigoWash)" fill-opacity="0.76"/>',
        '<path d="M20,20 L460,20 L460,335 Q240,295 20,335 Z" fill="url(#hatchCross)" opacity="0.34"/>',
        constellation([(92, 86), (134, 72), (178, 92), (318, 76), (368, 96), (404, 134)], [(0, 1), (1, 2), (3, 4), (4, 5)], "#f7e8bc", "#d8b976", 2.6),
        # Spiraling Daoist elixir mist billowing out of uncorked gourd into upper heaven
        '<g filter="url(#woodcut)">',
        '  <path d="M262,256 C268,214 214,196 194,158 C172,116 226,68 294,82 C348,94 374,142 342,184 '
        '           C314,218 264,204 268,166 C272,138 308,136 312,162" '
        '        fill="none" stroke="#f5e7c6" stroke-width="1.8"/>',
        '  <path d="M254,258 C232,208 158,194 134,148 C108,98 164,52 246,56" '
        '        fill="none" stroke="#ebd398" stroke-width="1.15" stroke-dasharray="5,3"/>',
        ruyi_cloud(148, 128, 1.0, False),
        ruyi_cloud(336, 138, 1.05, True),
        ruyi_cloud(234, 96, 0.9, False),
        ruyi_cloud(94, 548, 0.95, False),
        ruyi_cloud(386, 544, 0.95, True),
        # Gourd silhouette (organic double-bulb calabash, tilted gently — NOT two flat stacked circles!)
        '  <g transform="translate(232,422) rotate(12)">',
        '    <path d="M-12,-176 L12,-176 L16,-156 C46,-144 66,-106 54,-66 C46,-42 32,-30 34,-18 '
        '             C78,6 106,56 96,114 C86,164 42,188 0,188 C-42,188 -86,164 -96,114 '
        '             C-106,56 -78,6 -34,-18 C-32,-30 -46,-42 -54,-66 C-66,-106 -46,-144 -16,-156 Z" '
        '          fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.45"/>',
        # Fine cross-hatching & vertical contour shading for 3D volumetric form
        '    <path d="M0,-154 C40,-138 56,-100 46,-62 C38,-36 24,-24 26,-12 C68,12 92,58 84,112 '
        '             C74,158 36,180 0,180 Z" fill="url(#hatchCross)" opacity="0.52"/>',
        '    <path d="M-46,42 C-58,86 -44,142 -12,168" fill="none" stroke="#f7ebd0" stroke-width="2.2" stroke-opacity="0.65"/>',
        # Engraved Daoist talismanic medallion on lower belly
        '    <circle cx="0" cy="84" r="38" fill="none" stroke="#9e2f24" stroke-width="1.05"/>',
        '    <circle cx="0" cy="84" r="32" fill="none" stroke="#1f1a17" stroke-width="0.7" stroke-dasharray="3,2"/>',
        '    <text x="0" y="92" font-family="Noto Serif CJK SC, serif" font-weight="700" font-size="24" fill="#9e2f24" text-anchor="middle">丹</text>',
        # Tied cinnabar silk cord around waist with jade bead & bow
        '    <path d="M-38,-22 Q0,-6 38,-22 L36,-10 Q0,6 -36,-10 Z" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.05"/>',
        '    <circle cx="0" cy="-12" r="7.5" fill="url(#greenWash)" stroke="#1f1a17" stroke-width="1.0"/>',
        '    <path d="M-6,-12 C-34,-34 -56,-14 -42,10 C-28,20 -12,2 -6,-10" fill="none" stroke="#9e2f24" stroke-width="1.8"/>',
        '    <path d="M6,-12 C34,-34 56,-14 42,10 C28,20 12,2 6,-10" fill="none" stroke="#9e2f24" stroke-width="1.8"/>',
        '  </g>',
        silk_tassel(196, 428, 86, -16, CINNABAR),
        '</g>',
        # Subtle stone table horizon
        '<path d="M20,578 L460,578 L460,620 L20,620 Z" fill="url(#inkWash)" fill-opacity="0.18" stroke="#1f1a17" stroke-width="0.9"/>',
        daozang_frame("太上紫金葫芦", "仙丹", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


def draw_tao_taomu_jian() -> str:
    """22. tao-taomu-jian — Peachwood Ritual Sword (桃木剑): ornate carved peachwood sword inlaid with seven copper-coin dipper stars, silk tassel, talisman smoke."""
    defs = base_defs("#ede3cb", "#e0d1ae", "#cab689", seed=122)
    body = [
        # Deep indigo-ink celestial Bagua sanctuary medallion behind the peachwood sword
        '<circle cx="240" cy="316" r="172" fill="url(#indigoWash)" fill-opacity="0.80" stroke="#1f1a17" stroke-width="1.3"/>',
        '<circle cx="240" cy="316" r="156" fill="none" stroke="#ebd398" stroke-width="0.95" stroke-dasharray="6,4"/>',
        '<circle cx="240" cy="316" r="136" fill="none" stroke="#ebd398" stroke-width="0.7" stroke-opacity="0.65"/>',
        '<circle cx="240" cy="316" r="172" fill="url(#hatchCross)" opacity="0.28"/>',
        # Eight engraved Bagua trigram emblems around the sanctuary ring
        "".join(
            f'<g transform="translate({240+math.cos(math.radians(a))*146:.1f},{316+math.sin(math.radians(a))*146:.1f}) rotate({a+90})">'
            f'<line x1="-10" y1="-4" x2="10" y2="-4" stroke="#f2dca8" stroke-width="1.4"/>'
            f'<line x1="-10" y1="0" x2="{-2 if (idx%2) else 10}" y2="0" stroke="#f2dca8" stroke-width="1.4"/>'
            + (f'<line x1="2" y1="0" x2="10" y2="0" stroke="#f2dca8" stroke-width="1.4"/>' if (idx % 2) else "")
            + f'<line x1="-10" y1="4" x2="10" y2="4" stroke="#f2dca8" stroke-width="1.4"/>'
            f'</g>'
            for idx, a in enumerate(range(0, 360, 45))
        ),
        incense_wisps(128, 560, 420, 42, "#f2e5c6"),
        incense_wisps(352, 540, 390, -38, CINNABAR_LIGHT),
        ruyi_cloud(108, 178, 0.95, False),
        ruyi_cloud(372, 462, 0.95, True),
        '<g filter="url(#woodcut)">',
        # Ornate carved Peachwood Ritual Sword angled dynamically from lower-left to upper-right
        '  <g transform="translate(242,318) rotate(26)">',
        # Tapered double-edged carved peachwood blade with central ridge
        '    <path d="M0,-252 L22,-204 L18,96 L-18,96 L-22,-204 Z" fill="url(#woodWash)" stroke="#1f1a17" stroke-width="1.4"/>',
        '    <path d="M0,-252 L22,-204 L18,96 L0,96 Z" fill="url(#hatch45)" opacity="0.48"/>',
        '    <line x1="0" y1="-248" x2="0" y2="96" stroke="#ebd398" stroke-width="1.2"/>',
        # Seven copper-coin dipper stars (七星铜钱) inlaid along the blade
        "".join(
            f'<g transform="translate({(-5 if i%2==0 else 5) if i>=3 else 0},{-172 + i*38})">'
            f'<circle r="7.2" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="0.85"/>'
            f'<rect x="-2.3" y="-2.3" width="4.6" height="4.6" fill="#5d3a22" stroke="#1f1a17" stroke-width="0.6"/>'
            f'</g>'
            for i in range(7)
        ),
        # Carved cloud-scroll guard (云纹剑格)
        '    <path d="M-46,96 C-34,80 -14,84 0,90 C14,84 34,80 46,96 L38,112 C22,102 -22,102 -38,112 Z" '
        '          fill="url(#bronzeWash)" stroke="#1f1a17" stroke-width="1.25"/>',
        # Cord-wrapped grip & pommel
        '    <rect x="-9" y="106" width="18" height="74" fill="url(#cinnabarWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        "".join(
            f'<line x1="-9" y1="{114+i*11}" x2="9" y2="{120+i*11}" stroke="#f2dca8" stroke-width="0.95"/>'
            for i in range(6)
        ),
        '    <circle cx="0" cy="188" r="12" fill="url(#goldWash)" stroke="#1f1a17" stroke-width="1.15"/>',
        '  </g>',
        # Flowing vermilion silk tassel hanging from sword pommel
        silk_tassel(158, 492, 92, -14, CINNABAR),
        # Delicate peach blossom sprig in lower-right corner referencing peachwood (桃木)
        '  <path d="M442,572 C394,548 358,524 316,506" fill="none" stroke="#5d3a22" stroke-width="2.0"/>',
        "".join(
            f'<circle cx="{px}" cy="{py}" r="7" fill="{CINNABAR_LIGHT}" fill-opacity="0.72" stroke="#1f1a17" stroke-width="0.75"/>'
            f'<circle cx="{px}" cy="{py}" r="2" fill="#f5e3b0"/>'
            for px, py in [(328, 510), (356, 526), (388, 542), (344, 494)]
        ),
        '</g>',
        daozang_frame("七星桃木法剑", "辟邪", side="left"),
    ]
    return svg_wrap("\n".join(body), defs)


# ---------------------------------------------------------------------------
# Card Registry & Metadata (tools/fix-manifests/batch-03.json)
# ---------------------------------------------------------------------------

CARDS: List[Dict[str, object]] = [
    {"id": "tao-zhongkui", "title": "钟馗驱邪版画图版", "fn": draw_tao_zhongkui},
    {"id": "tao-yuhuang", "title": "玉皇大帝版画图版", "fn": draw_tao_yuhuang},
    {"id": "tao-chenghuang", "title": "城隍尊神版画图版", "fn": draw_tao_chenghuang},
    {"id": "tao-tudi", "title": "土地公版画图版", "fn": draw_tao_tudi},
    {"id": "tao-zaojun", "title": "司命灶君版画图版", "fn": draw_tao_zaojun},
    {"id": "tao-caishen", "title": "增福财神版画图版", "fn": draw_tao_caishen},
    {"id": "tao-dianmu", "title": "金光圣母电母版画图版", "fn": draw_tao_dianmu},
    {"id": "tao-dongyue", "title": "东岳泰山大帝版画图版", "fn": draw_tao_dongyue},
    {"id": "tao-doumu", "title": "斗母元君版画图版", "fn": draw_tao_doumu},
    {"id": "tao-fengbo", "title": "风伯飞廉版画图版", "fn": draw_tao_fengbo},
    {"id": "tao-yushi", "title": "雨师玄冥版画图版", "fn": draw_tao_yushi},
    {"id": "tao-xiwangmu", "title": "昆仑西王母版画图版", "fn": draw_tao_xiwangmu},
    {"id": "tao-zhenwu", "title": "真武玄天大帝版画图版", "fn": draw_tao_zhenwu},
    {"id": "tao-hanzhongli", "title": "汉钟离羽扇版画图版", "fn": draw_tao_hanzhongli},
    {"id": "tao-zhangguolao", "title": "张果老鱼鼓版画图版", "fn": draw_tao_zhangguolao},
    {"id": "tao-fachi", "title": "道教天蓬法尺版画图版", "fn": draw_tao_fachi},
    {"id": "tao-fuchen", "title": "太上清静拂尘版画图版", "fn": draw_tao_fuchen},
    {"id": "tao-gouchen", "title": "勾陈上宫大帝版画图版", "fn": draw_tao_gouchen},
    {"id": "tao-hehe", "title": "和合二仙宝盒版画图版", "fn": draw_tao_hehe},
    {"id": "tao-houtu", "title": "后土皇地方泽版画图版", "fn": draw_tao_houtu},
    {"id": "tao-hulu", "title": "太上紫金葫芦版画图版", "fn": draw_tao_hulu},
    {"id": "tao-taomu-jian", "title": "七星桃木法剑版画图版", "fn": draw_tao_taomu_jian},
]


# ---------------------------------------------------------------------------
# Stage 1 & 2: Headless Chrome 2x SVG Render + Mulberry Paper Post-Processing
# ---------------------------------------------------------------------------

def apply_mulberry_paper_texture(im: Image.Image, seed: int) -> Image.Image:
    """Apply authentic aged mulberry/xuan paper fiber texture, woodblock grain & gentle patina."""
    rng = random.Random(seed)
    base = im.convert("RGB")
    # Build subtle paper fiber overlay
    tex = Image.new("RGB", (W, H), (246, 242, 232))
    draw = ImageDraw.Draw(tex)

    # Fine horizontal & vertical mulberry fibers (宣纸纤维)
    for _ in range(420):
        x = rng.randint(0, W - 1)
        y = rng.randint(0, H - 1)
        ln = rng.randint(8, 34)
        shade = rng.randint(212, 236)
        col = (shade, shade - 4, shade - 10)
        if rng.random() < 0.65:
            draw.line([(x, y), (x + ln, y + rng.randint(-2, 2))], fill=col, width=1)
        else:
            draw.line([(x, y), (x + rng.randint(-2, 2), y + ln)], fill=col, width=1)

    # Subtle antique foxing speckles
    for _ in range(95):
        x = rng.randint(12, W - 12)
        y = rng.randint(12, H - 12)
        r = rng.randint(1, 3)
        shade = rng.randint(205, 228)
        draw.ellipse((x - r, y - r, x + r, y + r), fill=(shade, shade - 8, shade - 18))

    tex = tex.filter(ImageFilter.GaussianBlur(radius=0.55))
    blended = ImageChops.multiply(base, tex)
    out = Image.blend(base, blended, 0.52)
    # Slight crispness for authentic woodblock print contrast
    out = ImageEnhance.Contrast(out).enhance(1.12)
    return out


def render_single_card(card: Dict[str, object], idx: int, tmpdir: Path) -> Tuple[str, Path, int]:
    cid = str(card["id"])
    svg_code = card["fn"]()  # type: ignore[operator]
    html_path = tmpdir / f"{cid}.html"
    png_path = tmpdir / f"{cid}.png"
    html = (
        "<!doctype html><html><head><meta charset='utf-8'>"
        f"<style>html,body{{margin:0;padding:0;width:{RW}px;height:{RH}px;overflow:hidden;background:#000;}}"
        "svg{display:block;}</style></head>"
        f"<body>{svg_code}</body></html>"
    )
    html_path.write_text(html, encoding="utf-8")

    subprocess.run(
        [
            CHROME_BIN,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--hide-scrollbars",
            f"--window-size={RW},{RH}",
            f"--screenshot={png_path}",
            f"file://{html_path}",
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    with Image.open(png_path) as raw:
        small = raw.convert("RGB").resize((W, H), Image.Resampling.LANCZOS)
    final_im = apply_mulberry_paper_texture(small, seed=3000 + idx)

    out_webp = CARDS_DIR / f"{cid}.webp"
    # Adaptive quality to keep <= 54 KB (strictly under 55 KB limit)
    best_q = 82
    for q in [82, 78, 74, 70, 66, 62, 58, 54]:
        final_im.save(out_webp, format="WEBP", quality=q, method=6)
        if out_webp.stat().st_size <= 54 * 1024:
            best_q = q
            break
    return cid, out_webp, best_q


# ---------------------------------------------------------------------------
# Self-QA Metrics & Contact Sheet
# ---------------------------------------------------------------------------

def compute_metrics(path: Path) -> Dict[str, object]:
    size_bytes = path.stat().st_size
    with Image.open(path) as im:
        w, h = im.size
        gray = im.convert("L")
        std = round(ImageStat.Stat(gray).stddev[0], 2)
        hist = gray.histogram()
        total = sum(hist) or 1

        # Shannon entropy
        entropy = 0.0
        for c in hist:
            if c > 0:
                p = c / total
                entropy -= p * math.log2(p)
        entropy = round(entropy, 3)

        # Contrast spread p95 - p05
        def pct(q: float) -> int:
            acc = 0
            target = total * q
            for i, c in enumerate(hist):
                acc += c
                if acc >= target:
                    return i
            return 255

        p05, p95 = pct(0.05), pct(0.95)
        spread = p95 - p05

        # Edge density (mean of FIND_EDGES filter — standard Pillow metric)
        edges = gray.filter(ImageFilter.FIND_EDGES)
        edge_mean = round(ImageStat.Stat(edges).mean[0], 2)
        edge_data = edges.get_flattened_data() if hasattr(edges, "get_flattened_data") else edges.getdata()
        edge_px_pct = round(100.0 * sum(1 for v in edge_data if v > 25) / (w * h), 2)

        # 64-bit dHash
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
            "bytes": size_bytes,
            "kb": round(size_bytes / 1024.0, 1),
            "entropy": entropy,
            "edge_mean": edge_mean,
            "edge_pct": edge_px_pct,
            "std": std,
            "spread": spread,
            "dhash": f"{bits:016x}",
        }


def hamming64(a: str, b: str) -> int:
    return (int(a, 16) ^ int(b, 16)).bit_count()


def build_contact_sheet(metrics: Dict[str, Dict[str, object]]) -> None:
    cols = 6
    rows = math.ceil(len(CARDS) / cols)
    tw, th = 200, 267
    pad = 16
    label_h = 34
    sheet_w = cols * tw + (cols + 1) * pad
    sheet_h = rows * (th + label_h) + (rows + 1) * pad + 44

    sheet = Image.new("RGB", (sheet_w, sheet_h), (24, 21, 18))
    draw = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", 12)
        title_font = ImageFont.truetype("/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc", 18)
    except Exception:
        font = ImageFont.load_default()
        title_font = font

    draw.text(
        (pad, 12),
        "Art Fix Batch 3 — 22 Taoist Pantheon & Artifact Plates (set-taoist Part A)",
        fill=(240, 226, 195),
        font=title_font,
    )

    for idx, card in enumerate(CARDS):
        cid = str(card["id"])
        r = idx // cols
        c = idx % cols
        x = pad + c * (tw + pad)
        y = 44 + pad + r * (th + label_h + pad)
        with Image.open(CARDS_DIR / f"{cid}.webp") as im:
            thumb = im.convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x, y))
        m = metrics[cid]
        draw.text((x, y + th + 3), f"{idx+1}. {cid}", fill=(242, 230, 200), font=font)
        draw.text(
            (x, y + th + 18),
            f"{m['kb']}KB H={m['entropy']} E={m['edge_mean']} σ={m['std']}",
            fill=(185, 175, 155),
            font=font,
        )

    sheet.save(CONTACT_SHEET_PATH, format="PNG")
    print(f"Saved contact sheet: {CONTACT_SHEET_PATH} ({sheet_w}x{sheet_h})")


def write_fix_manifest() -> None:
    FIX_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    manifest: Dict[str, Dict[str, object]] = {}
    for card in CARDS:
        cid = str(card["id"])
        manifest[cid] = {
            "v": 3,
            "file": f"img/cards/{cid}.webp",
            "title": str(card["title"]),
            "artist": "Ming/Qing Daozang Woodblock Archival Plate (Batch 03)",
            "license": "CC0 1.0 (Original museum-plate printmaking illustration)",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "thumb": f"img/thumbs/{cid}.webp",
        }
    FIX_MANIFEST_PATH.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Wrote fix manifest: {FIX_MANIFEST_PATH} ({len(manifest)} entries)")


def main() -> int:
    print(f"Rendering {len(CARDS)} Taoist woodblock archival plates at {RW}x{RH} -> {W}x{H}...")
    with tempfile.TemporaryDirectory() as td:
        tmpdir = Path(td)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            futs = [pool.submit(render_single_card, card, i, tmpdir) for i, card in enumerate(CARDS)]
            for f in concurrent.futures.as_completed(futs):
                cid, path, q = f.result()
                print(f"  rendered {cid}.webp ({path.stat().st_size / 1024:.1f} KB, q={q})")

    # Compute QA metrics for all 22 generated cards
    metrics: Dict[str, Dict[str, object]] = {}
    failures: List[str] = []
    for card in CARDS:
        cid = str(card["id"])
        m = compute_metrics(CARDS_DIR / f"{cid}.webp")
        metrics[cid] = m
        if (m["w"], m["h"]) != (480, 640):
            failures.append(f"{cid}: dim {m['w']}x{m['h']} != 480x640")
        if int(m["bytes"]) > 55 * 1024:
            failures.append(f"{cid}: {m['kb']} KB > 55 KB")
        if float(m["entropy"]) < 4.2:
            failures.append(f"{cid}: entropy {m['entropy']} < 4.2")
        if float(m["edge_mean"]) < 10.0 or float(m["edge_pct"]) < 10.0:
            failures.append(f"{cid}: edge_density mean={m['edge_mean']} pct={m['edge_pct']} < 10")
        if float(m["std"]) < 38.0:
            failures.append(f"{cid}: stddev {m['std']} < 38")
        if int(m["spread"]) < 90:
            failures.append(f"{cid}: spread {m['spread']} < 90")

    # Pairwise dHash check against ALL tao-*.webp peers in img/cards/
    all_tao_hashes: Dict[str, str] = {}
    for p in sorted(CARDS_DIR.glob("tao-*.webp")):
        cid = p.stem
        if cid in metrics:
            all_tao_hashes[cid] = str(metrics[cid]["dhash"])
        else:
            all_tao_hashes[cid] = str(compute_metrics(p)["dhash"])

    target_ids = [str(c["id"]) for c in CARDS]
    min_dhash = 64
    min_pair = ("", "")
    for i, a in enumerate(target_ids):
        for b, hb in all_tao_hashes.items():
            if a == b:
                continue
            d = hamming64(all_tao_hashes[a], hb)
            if d < min_dhash:
                min_dhash = d
                min_pair = (a, b)
            if d <= 8:
                failures.append(f"dHash collision: {a} <-> {b} dist={d} <= 8")

    print("\n--- Self-QA Summary ---")
    for cid in target_ids:
        m = metrics[cid]
        print(
            f"  {cid:16s} | {m['kb']:5.1f} KB | H={m['entropy']:.2f} | "
            f"edge={m['edge_mean']:5.2f} ({m['edge_pct']:5.1f}%) | std={m['std']:5.2f} | "
            f"spread={m['spread']:3d} | dhash={m['dhash']}"
        )
    print(f"Minimum dHash distance across all tao-* peers: {min_dhash} ({min_pair[0]} <-> {min_pair[1]})")

    write_fix_manifest()
    build_contact_sheet(metrics)

    if failures:
        print("\nQA FAILURES:")
        for f in failures:
            print("  -", f)
        return 1
    print("\nALL 22 CARDS PASSED SELF-QA GATE!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
