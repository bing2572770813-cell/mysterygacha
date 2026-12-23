#!/usr/bin/env python3
"""
Art Fix Batch 23 — 24 World Tradition Archival Engraving Plates (v: 4)
3 cards per set across 8 traditions:
  - set-celtic:      celt-balor, celt-cuchulainn, celt-brigid
  - set-ogham:       ogam-beith, ogam-dair, ogam-ruis
  - set-slavic:      slav-baba-yaga, slav-needle, slav-rod
  - set-mesoamerica: meso-itzamna, meso-ahau, meso-tezcatlipoca
  - set-africa:      afr-eshu, afr-ifa, afr-osumare
  - set-inuit:       inuit-tupilaq, inuit-igaluk, inuit-bones
  - set-mantra:      india-cakrasamvara, india-five-buddhas, india-shiva
  - set-polynesia:   poly-canoe, poly-tangaroa, poly-pele

Pipeline:
  1. Generate bespoke 960x1280 (2x supersampled) archival SVG per card.
  2. Render via headless Chrome (--headless=new) to 960x1280 PNG.
  3. Downsample with Pillow Lanczos to 480x640 WebP (thumb_bytes < bytes <= 55 KB).
  4. Run built-in quantitative QA (dimensions, byte bounds, contrast floor, 64-bit dHash).
  5. Write tools/fix-manifests/batch-23.json (v: 4) and 256-color quantized contact sheet PNG (< 1 MB).
"""
import argparse
import concurrent.futures
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
THUMBS_DIR = ROOT / "img" / "thumbs"
FIX_MANIFEST = ROOT / "tools" / "fix-manifests" / "batch-23.json"
CONTACT_SHEET = Path("/tmp/batch23_contact_sheet.png")

W, H = 960, 1280
FINAL_W, FINAL_H = 480, 640
MAX_WEBP_BYTES = 55 * 1024

CHROME_BIN = "/usr/bin/google-chrome"


# ---------------------------------------------------------------------------
# SVG Geometry & Pattern Helpers
# ---------------------------------------------------------------------------
def polar(cx, cy, r, deg):
    rad = math.radians(deg)
    return cx + r * math.cos(rad), cy + r * math.sin(rad)


def star_points(cx, cy, r_out, r_in, n, start_deg=-90):
    pts = []
    for i in range(n * 2):
        r = r_out if i % 2 == 0 else r_in
        deg = start_deg + i * (180.0 / n)
        x, y = polar(cx, cy, r, deg)
        pts.append(f"{x:.1f},{y:.1f}")
    return " ".join(pts)


def petal_path(cx, cy, length, width, deg):
    rad = math.radians(deg)
    ca, sa = math.cos(rad), math.sin(rad)
    px, py = -sa, ca
    tip = (cx + length * ca, cy + length * sa)
    c1 = (cx + length * 0.45 * ca + width * px, cy + length * 0.45 * sa + width * py)
    c2 = (cx + length * 0.45 * ca - width * px, cy + length * 0.45 * sa - width * py)
    return (
        f"M {cx:.1f},{cy:.1f} "
        f"Q {c1[0]:.1f},{c1[1]:.1f} {tip[0]:.1f},{tip[1]:.1f} "
        f"Q {c2[0]:.1f},{c2[1]:.1f} {cx:.1f},{cy:.1f} Z"
    )


def hatch_defs(uid, color="#231911", opacity=0.22):
    return f"""
    <pattern id="h45-{uid}" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="10" stroke="{color}" stroke-width="1.4" stroke-opacity="{opacity}"/>
    </pattern>
    <pattern id="h135-{uid}" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
      <line x1="0" y1="0" x2="0" y2="10" stroke="{color}" stroke-width="1.3" stroke-opacity="{opacity}"/>
    </pattern>
    <pattern id="xhatch-{uid}" width="11" height="11" patternUnits="userSpaceOnUse">
      <path d="M0,0 L11,11 M11,0 L0,11" stroke="{color}" stroke-width="1.0" stroke-opacity="{opacity * 0.85}"/>
    </pattern>
    <pattern id="hline-{uid}" width="10" height="7" patternUnits="userSpaceOnUse">
      <line x1="0" y1="3.5" x2="10" y2="3.5" stroke="{color}" stroke-width="1.2" stroke-opacity="{opacity}"/>
    </pattern>
    <pattern id="stipple-{uid}" width="12" height="12" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="3" r="1.1" fill="{color}" fill-opacity="{opacity}"/>
      <circle cx="8" cy="7" r="0.9" fill="{color}" fill-opacity="{opacity * 0.8}"/>
      <circle cx="5" cy="10" r="0.8" fill="{color}" fill-opacity="{opacity * 0.7}"/>
    </pattern>
    """


def grain_filter(uid, freq=0.045, octaves=4, opacity=0.14):
    return f"""
    <filter id="grain-{uid}" x="0%" y="0%" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="{freq}" numOctaves="{octaves}" seed="17" result="noise"/>
      <feColorMatrix type="matrix" values="
        0 0 0 0 0.25
        0 0 0 0 0.18
        0 0 0 0 0.10
        0 0 0 {opacity} 0" in="noise" result="tint"/>
      <feBlend mode="multiply" in="SourceGraphic" in2="tint"/>
    </filter>
    """


def svg_wrap(uid, defs, body, bg_fill="#E8D8B9", grain_freq=0.04, grain_op=0.13):
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
  <defs>
    {hatch_defs(uid)}
    {grain_filter(uid, freq=grain_freq, opacity=grain_op)}
    <radialGradient id="vig-{uid}" cx="50%" cy="48%" r="65%">
      <stop offset="55%" stop-color="#000000" stop-opacity="0"/>
      <stop offset="100%" stop-color="#1A1109" stop-opacity="0.34"/>
    </radialGradient>
    {defs}
  </defs>
  <rect width="{W}" height="{H}" fill="{bg_fill}"/>
  <g filter="url(#grain-{uid})">
    {body}
  </g>
  <rect width="{W}" height="{H}" fill="url(#vig-{uid})" pointer-events="none"/>
</svg>
"""


# ---------------------------------------------------------------------------
# 1. SET-CELTIC — Insular Illuminated Manuscript & La Tene Bronze/Knotwork
# ---------------------------------------------------------------------------
def celtic_frame(uid, accent="#2D5A43", accent2="#8C2A24", gold="#C89B3C"):
    # Insular carpet-page double border with corner interlace bosses & braided rails
    parts = [
        f'<rect x="18" y="18" width="924" height="1244" fill="none" stroke="#22170F" stroke-width="5"/>',
        f'<rect x="26" y="26" width="908" height="1228" fill="none" stroke="{accent}" stroke-width="18"/>',
        f'<rect x="35" y="35" width="890" height="1210" fill="none" stroke="{gold}" stroke-width="4"/>',
        f'<rect x="52" y="52" width="856" height="1176" fill="none" stroke="#22170F" stroke-width="3.5"/>',
        f'<rect x="60" y="60" width="840" height="1160" fill="none" stroke="{accent2}" stroke-width="2.5" stroke-dasharray="14 6"/>',
    ]
    # Braided knotwork ticks along top/bottom & left/right green band
    for x in range(110, 860, 42):
        for y in (26, 1254):
            parts.append(
                f'<path d="M{x-16},{y-6} C{x-6},{y-12} {x+6},{y+12} {x+16},{y+6} '
                f'M{x-16},{y+6} C{x-6},{y+12} {x+6},{y-12} {x+16},{y-6}" '
                f'fill="none" stroke="{gold}" stroke-width="2.8" stroke-linecap="round"/>'
            )
    for y in range(120, 1170, 46):
        for x in (26, 934):
            parts.append(
                f'<path d="M{x-6},{y-18} C{x-12},{y-6} {x+12},{y+6} {x+6},{y+18} '
                f'M{x+6},{y-18} C{x+12},{y-6} {x-12},{y+6} {x-6},{y+18}" '
                f'fill="none" stroke="{gold}" stroke-width="2.8" stroke-linecap="round"/>'
            )
    # 4 corner illuminated bosses with triquetra-style spiral
    for cx, cy in ((52, 52), (908, 52), (52, 1228), (908, 1228)):
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="34" fill="{accent2}" stroke="#22170F" stroke-width="4"/>')
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="25" fill="{gold}" stroke="#22170F" stroke-width="2.5"/>')
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="16" fill="{accent}" stroke="#22170F" stroke-width="2"/>')
        for a in (0, 120, 240):
            x1, y1 = polar(cx, cy, 12, a)
            x2, y2 = polar(cx, cy, 12, a + 120)
            parts.append(f'<path d="M{cx},{cy} Q{x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f}" fill="none" stroke="#F4E5C0" stroke-width="2.5"/>')
    return "\n".join(parts)


def gen_celt_balor():
    uid = "cbalor"
    defs = """
    <linearGradient id="cb-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#E7D4AF"/>
      <stop offset="55%" stop-color="#D7BC8C"/>
      <stop offset="100%" stop-color="#B99664"/>
    </linearGradient>
    <radialGradient id="cb-fire" cx="50%" cy="42%" r="48%">
      <stop offset="0%" stop-color="#FFF2B8"/>
      <stop offset="28%" stop-color="#E87A24"/>
      <stop offset="68%" stop-color="#8C2018"/>
      <stop offset="100%" stop-color="#29120E"/>
    </radialGradient>
    <radialGradient id="cb-iris" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#1A0907"/>
      <stop offset="35%" stop-color="#B52216"/>
      <stop offset="72%" stop-color="#F29F24"/>
      <stop offset="100%" stop-color="#FFF1A8"/>
    </radialGradient>
    """
    rays = []
    for i in range(24):
        a = i * 15
        r_out = 365 if i % 2 == 0 else 285
        x1, y1 = polar(480, 520, 125, a - 4.5)
        x2, y2 = polar(480, 520, r_out, a)
        x3, y3 = polar(480, 520, 125, a + 4.5)
        col = "#D4882A" if i % 2 == 0 else "#9A261D"
        rays.append(f'<polygon points="{x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f} {x3:.1f},{y3:.1f}" fill="{col}" stroke="#23140D" stroke-width="2"/>')

    # Four iron lid-chains pulling the giant eyelid open
    chains = []
    for sx, sy, ex, ey in ((140, 210, 345, 395), (820, 210, 615, 395), (140, 825, 345, 645), (820, 825, 615, 645)):
        chains.append(f'<line x1="{sx}" y1="{sy}" x2="{ex}" y2="{ey}" stroke="#251D1A" stroke-width="14" stroke-linecap="round"/>')
        chains.append(f'<line x1="{sx}" y1="{sy}" x2="{ex}" y2="{ey}" stroke="#8B8073" stroke-width="8" stroke-dasharray="16 12" stroke-linecap="round"/>')
        chains.append(f'<circle cx="{sx}" cy="{sy}" r="18" fill="#5A4F46" stroke="#1E140E" stroke-width="4"/>')

    # Dark storm waves & standing stones along bottom (strictly clipped inside frame x=60..900)
    waves = []
    for row, (y0, col) in enumerate(((950, "#243442"), (1015, "#1C2936"), (1085, "#15202B"))):
        d = f"M 60,{y0}"
        for x in range(60, 900, 84):
            d += f" Q {x+42},{y0-34} {x+84},{y0}"
        d += f" L 900,1220 L 60,1220 Z"
        waves.append(f'<path d="{d}" fill="{col}" stroke="#120D0A" stroke-width="3"/>')
        waves.append(f'<path d="{d}" fill="url(#h45-{uid})"/>')

    body = f"""
    <rect x="60" y="60" width="840" height="1160" fill="url(#cb-bg)"/>
    <rect x="60" y="60" width="840" height="1160" fill="url(#stipple-{uid})"/>
    <!-- Pointed Insular arch niche -->
    <path d="M 110,1180 L 110,430 Q 110,130 480,108 Q 850,130 850,430 L 850,1180 Z"
          fill="#2B1C16" stroke="#1C120D" stroke-width="6"/>
    <path d="M 128,1165 L 128,435 Q 128,155 480,132 Q 832,155 832,435 L 832,1165 Z"
          fill="url(#cb-fire)" stroke="#C89B3C" stroke-width="5"/>
    <path d="M 128,1165 L 128,435 Q 128,155 480,132 Q 832,155 832,435 L 832,1165 Z"
          fill="url(#xhatch-{uid})"/>
    <!-- Radiating destruction beams -->
    {''.join(rays)}
    <!-- Iron chains holding the eyelid -->
    {''.join(chains)}
    <!-- Heavy La Tene bronze brow & mandorla eye socket -->
    <path d="M 165,520 Q 480,260 795,520 Q 480,780 165,520 Z"
          fill="#5C3A21" stroke="#1B110B" stroke-width="8"/>
    <path d="M 205,520 Q 480,305 755,520 Q 480,735 205,520 Z"
          fill="#F4E2BE" stroke="#1B110B" stroke-width="6"/>
    <path d="M 205,520 Q 480,305 755,520 Q 480,735 205,520 Z"
          fill="url(#h135-{uid})"/>
    <!-- Apocalyptic Iris & Slit Pupil -->
    <circle cx="480" cy="520" r="145" fill="url(#cb-iris)" stroke="#1E100A" stroke-width="6"/>
    <circle cx="480" cy="520" r="118" fill="none" stroke="#F8D26A" stroke-width="3" stroke-dasharray="10 7"/>
    <ellipse cx="480" cy="520" rx="34" ry="102" fill="#160907" stroke="#F4BE49" stroke-width="4"/>
    <ellipse cx="452" cy="472" rx="16" ry="26" fill="#FFF8DC" opacity="0.88"/>
    <!-- Bronze brow spirals -->
    <path d="M 180,455 C 260,340 400,305 480,305 C 560,305 700,340 780,455"
          fill="none" stroke="#C89B3C" stroke-width="9" stroke-linecap="round"/>
    <circle cx="180" cy="455" r="16" fill="#C89B3C" stroke="#1E120B" stroke-width="3.5"/>
    <circle cx="780" cy="455" r="16" fill="#C89B3C" stroke="#1E120B" stroke-width="3.5"/>
    <!-- Standing stones & Tory Island storm waves -->
    <polygon points="175,975 215,830 250,975" fill="#4C4840" stroke="#1A1510" stroke-width="4"/>
    <polygon points="710,975 745,815 790,975" fill="#4C4840" stroke="#1A1510" stroke-width="4"/>
    {''.join(waves)}
    <!-- Lugh's fateful glowing sling-stone rising from below -->
    <circle cx="480" cy="1030" r="36" fill="#F6E2A0" stroke="#1E140D" stroke-width="4.5"/>
    <circle cx="480" cy="1030" r="22" fill="#D49A2A" stroke="#1E140D" stroke-width="2.5"/>
    <path d="M 480,994 L 480,825" stroke="#F8E29B" stroke-width="5" stroke-dasharray="14 10"/>
    <polygon points="480,795 466,830 494,830" fill="#F8E29B" stroke="#1E140D" stroke-width="3"/>
    {celtic_frame(uid, accent="#2D5A43", accent2="#8C2A24", gold="#C89B3C")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E7D4AF")


def gen_celt_cuchulainn():
    uid = "ccuch"
    defs = """
    <linearGradient id="cc-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#EBDAC0"/>
      <stop offset="100%" stop-color="#CFAF7E"/>
    </linearGradient>
    <radialGradient id="cc-shield" cx="45%" cy="42%" r="55%">
      <stop offset="0%" stop-color="#C9412A"/>
      <stop offset="68%" stop-color="#871F17"/>
      <stop offset="100%" stop-color="#4A110C"/>
    </radialGradient>
    <linearGradient id="cc-bronze" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F2D17A"/>
      <stop offset="50%" stop-color="#B8822A"/>
      <stop offset="100%" stop-color="#694513"/>
    </linearGradient>
    """
    # Warp-spasm (riastrad) flame spirals behind the shield
    flames = []
    for i in range(16):
        a = i * 22.5
        flames.append(f'<path d="{petal_path(480, 610, 345 if i%2==0 else 285, 58, a)}" fill="{"#C9412A" if i%2==0 else "#D69B30"}" stroke="#22140D" stroke-width="3"/>')
    # Barbed Gae Bulg spear rising diagonally
    barbs = []
    for i in range(5):
        t = 0.24 + i * 0.055
        bx = 210 + (750 - 210) * t
        by = 1090 + (170 - 1090) * t
        barbs.append(f'<path d="M{bx:.1f},{by:.1f} L{bx-44:.1f},{by+16:.1f} L{bx-10:.1f},{by+32:.1f} Z" fill="url(#cc-bronze)" stroke="#1B120B" stroke-width="3"/>')
        barbs.append(f'<path d="M{bx:.1f},{by:.1f} L{bx+42:.1f},{by+22:.1f} L{bx+6:.1f},{by+34:.1f} Z" fill="url(#cc-bronze)" stroke="#1B120B" stroke-width="3"/>')

    # Chariot wheels at bottom corners
    wheels = []
    for wx in (230, 730):
        wy = 1045
        wheels.append(f'<circle cx="{wx}" cy="{wy}" r="92" fill="none" stroke="#3D2918" stroke-width="14"/>')
        wheels.append(f'<circle cx="{wx}" cy="{wy}" r="92" fill="none" stroke="#C89B3C" stroke-width="5"/>')
        for k in range(8):
            x2, y2 = polar(wx, wy, 85, k * 45)
            wheels.append(f'<line x1="{wx}" y1="{wy}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#2A1B10" stroke-width="6"/>')
        wheels.append(f'<circle cx="{wx}" cy="{wy}" r="22" fill="#C89B3C" stroke="#1D120B" stroke-width="4"/>')

    body = f"""
    <rect x="60" y="60" width="840" height="1160" fill="url(#cc-bg)"/>
    <rect x="95" y="100" width="770" height="1080" fill="#1F4236" stroke="#1E140D" stroke-width="5"/>
    <rect x="112" y="118" width="736" height="1044" fill="url(#xhatch-{uid})"/>
    <!-- Solar-fire riastrad halo -->
    {''.join(flames)}
    <!-- Chariot wheels -->
    {''.join(wheels)}
    <!-- Crossed Gae Bulg barbed spear & bronze sword -->
    <line x1="210" y1="1090" x2="730" y2="195" stroke="#3A2516" stroke-width="18" stroke-linecap="round"/>
    <line x1="210" y1="1090" x2="730" y2="195" stroke="#C89B3C" stroke-width="6" stroke-dasharray="22 14"/>
    <polygon points="775,118 688,204 744,236" fill="url(#cc-bronze)" stroke="#1A110A" stroke-width="4.5"/>
    {''.join(barbs)}
    <line x1="750" y1="1090" x2="230" y2="195" stroke="#3A2516" stroke-width="14" stroke-linecap="round"/>
    <polygon points="185,118 272,204 216,236" fill="url(#cc-bronze)" stroke="#1A110A" stroke-width="4.5"/>
    <!-- Ulster round bronze shield -->
    <circle cx="480" cy="610" r="245" fill="url(#cc-bronze)" stroke="#1C110A" stroke-width="7"/>
    <circle cx="480" cy="610" r="218" fill="url(#cc-shield)" stroke="#1C110A" stroke-width="5"/>
    <circle cx="480" cy="610" r="192" fill="none" stroke="#F0CC6E" stroke-width="3.5" stroke-dasharray="14 8"/>
    <circle cx="480" cy="610" r="218" fill="url(#h45-{uid})"/>
    <!-- Fierce leaping Hound of Culann in La Tene gold relief -->
    <path d="M 335,685 C 345,620 390,565 445,540 C 490,520 555,500 600,475 L 642,492 L 615,525
             C 628,542 612,562 582,562 L 545,575 C 562,615 595,648 632,672 L 605,692
             C 565,672 535,642 512,608 C 468,618 430,636 402,688 L 368,698 Z"
          fill="url(#cc-bronze)" stroke="#1B100A" stroke-width="5" stroke-linejoin="round"/>
    <!-- Hound eye, collar & shoulder spiral -->
    <circle cx="590" cy="508" r="7" fill="#1B100A"/>
    <path d="M 548,512 L 566,556" stroke="#8C2A24" stroke-width="8"/>
    <path d="M 465,580 C 455,560 482,550 492,568 C 500,584 480,598 468,588" fill="none" stroke="#1B100A" stroke-width="4"/>
    <!-- Central shield boss rivet -->
    <circle cx="480" cy="610" r="28" fill="#F2D17A" stroke="#1B100A" stroke-width="4.5"/>
    <circle cx="480" cy="610" r="12" fill="#8C2A24" stroke="#1B100A" stroke-width="2.5"/>
    {celtic_frame(uid, accent="#23483A", accent2="#8C2A24", gold="#D1A13D")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#EBDAC0")


def gen_celt_brigid():
    uid = "cbrig"
    defs = """
    <linearGradient id="cbr-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F1E4C8"/>
      <stop offset="100%" stop-color="#D7BC8D"/>
    </linearGradient>
    <radialGradient id="cbr-flame" cx="50%" cy="62%" r="52%">
      <stop offset="0%" stop-color="#FFF7C4"/>
      <stop offset="40%" stop-color="#F0A52B"/>
      <stop offset="80%" stop-color="#B8361E"/>
      <stop offset="100%" stop-color="#5E160E"/>
    </radialGradient>
    <linearGradient id="cbr-rush" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F2D479"/>
      <stop offset="55%" stop-color="#C99838"/>
      <stop offset="100%" stop-color="#8B631B"/>
    </linearGradient>
    """
    # Woven St. Brigid's Cross (4 rotating rush arms around central woven square)
    arms = []
    for deg in (0, 90, 180, 270):
        arms.append(f"""
        <g transform="rotate({deg} 480 560)">
          <rect x="440" y="295" width="54" height="225" rx="6" fill="url(#cbr-rush)" stroke="#23160D" stroke-width="4.5"/>
          <line x1="454" y1="305" x2="454" y2="515" stroke="#5E3E12" stroke-width="2.2"/>
          <line x1="467" y1="305" x2="467" y2="515" stroke="#5E3E12" stroke-width="2.2"/>
          <line x1="480" y1="305" x2="480" y2="515" stroke="#5E3E12" stroke-width="2.2"/>
          <rect x="434" y="340" width="66" height="16" rx="4" fill="#8C2A24" stroke="#23160D" stroke-width="3"/>
          <path d="M446,295 L442,272 M460,295 L460,268 M474,295 L478,268 M488,295 L492,272" stroke="#C99838" stroke-width="3.5" stroke-linecap="round"/>
        </g>""")

    body = f"""
    <rect x="60" y="60" width="840" height="1160" fill="url(#cbr-bg)"/>
    <!-- Illuminated manuscript twin-column arch -->
    <path d="M 135,1140 L 135,380 A 345,270 0 0 1 825,380 L 825,1140 Z"
          fill="#223A59" stroke="#1E140D" stroke-width="6"/>
    <path d="M 158,1122 L 158,388 A 322,248 0 0 1 802,388 L 802,1122 Z"
          fill="#2C5240" stroke="#D1A13D" stroke-width="4.5"/>
    <path d="M 158,1122 L 158,388 A 322,248 0 0 1 802,388 L 802,1122 Z"
          fill="url(#h135-{uid})"/>
    <!-- Sacred perpetual flame mandorla behind the cross -->
    <path d="M 480,175 C 610,310 685,445 660,605 C 638,735 555,815 480,825
             C 405,815 322,735 300,605 C 275,445 350,310 480,175 Z"
          fill="url(#cbr-flame)" stroke="#1E120B" stroke-width="5"/>
    <path d="M 480,235 C 570,340 618,455 600,585 C 584,695 530,758 480,766
             C 430,758 376,695 360,585 C 342,455 390,340 480,235 Z"
          fill="#F9D978" opacity="0.55"/>
    <!-- Woven St Brigid Cross -->
    {''.join(arms)}
    <rect x="430" y="510" width="100" height="100" fill="#E8C25B" stroke="#23160D" stroke-width="5"/>
    <rect x="450" y="530" width="60" height="60" fill="#9E2B22" stroke="#23160D" stroke-width="4"/>
    <circle cx="480" cy="560" r="16" fill="#FFF2B8" stroke="#23160D" stroke-width="3"/>
    <!-- Three Arts Medallions along bottom: Harp (Poetry), Anvil (Forge), Healing Spring (Medicine) -->
    <!-- Left: Celtic Harp -->
    <circle cx="245" cy="995" r="78" fill="#EBD8B2" stroke="#23160D" stroke-width="5"/>
    <path d="M 218,1040 L 218,950 C 245,935 280,948 286,978 L 260,1040 Z" fill="none" stroke="#8B5A1B" stroke-width="8" stroke-linejoin="round"/>
    <line x1="230" y1="952" x2="230" y2="1038" stroke="#23160D" stroke-width="2.2"/>
    <line x1="244" y1="950" x2="244" y2="1038" stroke="#23160D" stroke-width="2.2"/>
    <line x1="258" y1="956" x2="258" y2="1038" stroke="#23160D" stroke-width="2.2"/>
    <!-- Center: Healing Well & Ripples -->
    <circle cx="480" cy="995" r="88" fill="#EBD8B2" stroke="#23160D" stroke-width="5"/>
    <ellipse cx="480" cy="1018" rx="60" ry="30" fill="#2A657C" stroke="#1E140D" stroke-width="4"/>
    <ellipse cx="480" cy="1018" rx="36" ry="15" fill="none" stroke="#CFE9EE" stroke-width="3"/>
    <path d="M 480,995 C 460,955 480,925 480,925 C 480,925 500,955 480,995 Z" fill="#59A3B8" stroke="#1E140D" stroke-width="3.5"/>
    <!-- Right: Blacksmith Anvil -->
    <circle cx="715" cy="995" r="78" fill="#EBD8B2" stroke="#23160D" stroke-width="5"/>
    <path d="M 658,982 L 762,982 L 775,968 L 732,968 L 725,1012 L 752,1034 L 676,1034 L 698,1012 L 692,996 L 658,982 Z"
          fill="#4A4642" stroke="#1C140E" stroke-width="4"/>
    {celtic_frame(uid, accent="#2C5240", accent2="#9E2B22", gold="#D1A13D")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#F1E4C8")


# ---------------------------------------------------------------------------
# 2. SET-OGHAM — Carved Megalithic Standing Stones (Accurate Notch Encoding)
# ---------------------------------------------------------------------------
def ogham_frame(uid):
    parts = [
        '<rect x="20" y="20" width="920" height="1240" fill="none" stroke="#242725" stroke-width="6"/>',
        '<rect x="34" y="34" width="892" height="1212" fill="none" stroke="#5E635B" stroke-width="10"/>',
        '<rect x="48" y="48" width="864" height="1184" fill="none" stroke="#242725" stroke-width="3.5"/>',
    ]
    # Cup-and-ring Neolithic petroglyphs in 4 corners
    for cx, cy in ((72, 72), (888, 72), (72, 1208), (888, 1208)):
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="26" fill="#C7C2B4" stroke="#242725" stroke-width="3.5"/>')
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="16" fill="none" stroke="#242725" stroke-width="2.5"/>')
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="6" fill="#242725"/>')
    # Megalithic chevron notches along top & bottom frame
    for x in range(130, 840, 44):
        parts.append(f'<polyline points="{x-14},42 {x},28 {x+14},42" fill="none" stroke="#EFECE2" stroke-width="2.4"/>')
        parts.append(f'<polyline points="{x-14},1238 {x},1252 {x+14},1238" fill="none" stroke="#EFECE2" stroke-width="2.4"/>')
    return "\n".join(parts)


def ogham_stone_base(uid, stone_light, stone_mid, stone_dark, sky_top, sky_bot, hill_col, foliage_svg, notches_svg, sky_orb_svg=""):
    defs = f"""
    <linearGradient id="og-sky-{uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="{sky_top}"/>
      <stop offset="68%" stop-color="{sky_bot}"/>
      <stop offset="100%" stop-color="#9A9686"/>
    </linearGradient>
    <linearGradient id="og-st-l-{uid}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="{stone_dark}"/>
      <stop offset="100%" stop-color="{stone_mid}"/>
    </linearGradient>
    <linearGradient id="og-st-r-{uid}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="{stone_light}"/>
      <stop offset="100%" stop-color="{stone_mid}"/>
    </linearGradient>
    """
    body = f"""
    <rect x="48" y="48" width="864" height="1184" fill="url(#og-sky-{uid})"/>
    <rect x="48" y="48" width="864" height="1184" fill="url(#hline-{uid})"/>
    {sky_orb_svg}
    <!-- Distant Irish coastal hills -->
    <path d="M 48,885 Q 240,765 470,845 Q 705,745 912,855 L 912,1232 L 48,1232 Z"
          fill="{hill_col}" stroke="#232624" stroke-width="3.5"/>
    <path d="M 48,885 Q 240,765 470,845 Q 705,745 912,855 L 912,1232 L 48,1232 Z"
          fill="url(#h45-{uid})"/>
    <!-- Mossy turf mound -->
    <path d="M 48,1045 Q 480,965 912,1045 L 912,1232 L 48,1232 Z"
          fill="#3E4D3B" stroke="#1E221D" stroke-width="4"/>
    <path d="M 48,1045 Q 480,965 912,1045 L 912,1232 L 48,1232 Z"
          fill="url(#xhatch-{uid})"/>
    <!-- Botanical tree framing behind/beside monolith -->
    {foliage_svg}
    <!-- Megalithic Standing Stone (two chamfered facets meeting at central vertical arris x=480) -->
    <polygon points="480,175 342,248 318,1068 480,1095" fill="url(#og-st-l-{uid})" stroke="#1A1D1B" stroke-width="5" stroke-linejoin="round"/>
    <polygon points="480,175 618,248 642,1068 480,1095" fill="url(#og-st-r-{uid})" stroke="#1A1D1B" stroke-width="5" stroke-linejoin="round"/>
    <polygon points="480,175 342,248 318,1068 480,1095" fill="url(#stipple-{uid})"/>
    <polygon points="480,175 618,248 642,1068 480,1095" fill="url(#h135-{uid})"/>
    <!-- Lichen patches -->
    <ellipse cx="385" cy="360" rx="28" ry="18" fill="#A29A5E" opacity="0.55"/>
    <ellipse cx="578" cy="860" rx="34" ry="22" fill="#8C8F54" opacity="0.5"/>
    <ellipse cx="372" cy="910" rx="26" ry="16" fill="#9A9459" opacity="0.48"/>
    <!-- Central vertical Ogham stemline (arris) -->
    <line x1="480" y1="185" x2="480" y2="1085" stroke="#171A18" stroke-width="9"/>
    <line x1="483" y1="185" x2="483" y2="1085" stroke="#DFDBD0" stroke-width="2.5" opacity="0.7"/>
    <!-- Accurate Ogham Carved Notches -->
    {notches_svg}
    <!-- Base turf stones -->
    <ellipse cx="355" cy="1082" rx="68" ry="24" fill="#52564E" stroke="#1D201D" stroke-width="3.5"/>
    <ellipse cx="605" cy="1086" rx="74" ry="26" fill="#4B4F47" stroke="#1D201D" stroke-width="3.5"/>
    {ogham_frame(uid)}
    """
    return svg_wrap(uid, defs, body, bg_fill=sky_top, grain_freq=0.055, grain_op=0.16)


def gen_ogam_beith():
    # Beith (Birch, B-aicme #1): 1 horizontal notch extending RIGHT of the stemline
    notches = """
    <!-- 1 bold chiseled notch extending RIGHT from x=480 to x=608 -->
    <polygon points="480,582 608,582 602,612 480,612" fill="#181B19"/>
    <line x1="482" y1="614" x2="604" y2="614" stroke="#E5E1D5" stroke-width="3.5"/>
    <!-- Subtle ceremonial framing bar above/below -->
    <circle cx="480" cy="480" r="9" fill="#181B19"/>
    <circle cx="480" cy="715" r="9" fill="#181B19"/>
    """
    # White silver birch branches & catkins flanking the monolith
    foliage = """
    <path d="M 155,1050 C 165,780 185,520 155,240" fill="none" stroke="#EAE4D6" stroke-width="26" stroke-linecap="round"/>
    <path d="M 155,1050 C 165,780 185,520 155,240" fill="none" stroke="#222523" stroke-width="4"/>
    <path d="M 145,420 L 170,422 M 152,580 L 178,582 M 148,760 L 172,762 M 150,910 L 174,912" stroke="#222523" stroke-width="5"/>
    <path d="M 805,1050 C 795,780 775,520 805,240" fill="none" stroke="#EAE4D6" stroke-width="24" stroke-linecap="round"/>
    <path d="M 805,1050 C 795,780 775,520 805,240" fill="none" stroke="#222523" stroke-width="4"/>
    <path d="M 792,390 L 816,392 M 786,560 L 812,562 M 790,740 L 814,742" stroke="#222523" stroke-width="5"/>
    """
    # Birch twigs, diamond leaves & drooping catkins connected to trunks
    leaves = []
    for tx, lx, ly, ang in ((158, 245, 310, -25), (165, 282, 430, -15), (162, 255, 555, -30), (802, 715, 320, 205), (795, 678, 445, 195), (798, 708, 570, 210)):
        leaves.append(f'<path d="M{tx},{ly+24} Q{(tx+lx)/2:.1f},{ly+6} {lx},{ly}" fill="none" stroke="#3A352C" stroke-width="4" stroke-linecap="round"/>')
        leaves.append(f'<path d="{petal_path(lx, ly, 62, 24, ang)}" fill="#7B9B64" stroke="#1E241C" stroke-width="3"/>')
        leaves.append(f'<path d="M{lx},{ly+14} Q{lx+6},{ly+50} {lx-4},{ly+80}" fill="none" stroke="#B7A054" stroke-width="7" stroke-dasharray="6 4"/>')
    orb = '<path d="M 745,165 A 55,55 0 1 1 685,235 A 42,42 0 1 0 745,165 Z" fill="#F5ECD4" stroke="#222523" stroke-width="3.5"/>'
    return ogham_stone_base("obeith", "#B4B7AE", "#7D827A", "#4F544E", "#D6DFDC", "#B2BDB8", "#5E6E64", foliage + "".join(leaves), notches, orb)


def gen_ogam_dair():
    # Dair (Oak, H-aicme #2): 2 horizontal notches extending LEFT of the stemline
    notches = """
    <!-- 2 bold chiseled notches extending LEFT from x=480 to x=352 -->
    <polygon points="352,515 480,515 480,545 358,545" fill="#171916"/>
    <line x1="356" y1="548" x2="478" y2="548" stroke="#DDD6C5" stroke-width="3.5"/>
    <polygon points="352,615 480,615 480,645 358,645" fill="#171916"/>
    <line x1="356" y1="648" x2="478" y2="648" stroke="#DDD6C5" stroke-width="3.5"/>
    """
    # Ancient gnarled oak boughs, lobed leaves & acorns arching over the monolith
    foliage = """
    <path d="M 75,380 C 175,260 285,180 480,150 C 675,180 785,260 885,380"
          fill="none" stroke="#4D3724" stroke-width="24" stroke-linecap="round"/>
    <path d="M 75,380 C 175,260 285,180 480,150 C 675,180 785,260 885,380"
          fill="none" stroke="#1E160F" stroke-width="4.5"/>
    """
    oak_parts = []
    for lx, ly, ang in ((165, 290, -130), (265, 220, -110), (370, 170, -95), (590, 170, -85), (695, 220, -70), (795, 290, -50), (195, 610, -150), (765, 610, -30)):
        oak_parts.append(f'<path d="{petal_path(lx, ly, 86, 36, ang)}" fill="#526B3B" stroke="#1A2115" stroke-width="3.5"/>')
    # Large hanging acorns flanking the stone
    for ax, ay in ((225, 435), (735, 435), (215, 760), (745, 760)):
        oak_parts.append(f'<ellipse cx="{ax}" cy="{ay+22}" rx="22" ry="30" fill="#B6833A" stroke="#1E140B" stroke-width="3.5"/>')
        oak_parts.append(f'<path d="M{ax-26},{ay+6} Q{ax},{ay-18} {ax+26},{ay+6} Z" fill="#5D4224" stroke="#1E140B" stroke-width="3.5"/>')
    orb = '<circle cx="480" cy="145" r="56" fill="#E9C774" stroke="#241C12" stroke-width="3.5" opacity="0.88"/>'
    return ogham_stone_base("odair", "#ADA796", "#787364", "#4A463B", "#DECFA8", "#BEB08D", "#665E49", foliage + "".join(oak_parts), notches, orb)


def gen_ogam_ruis():
    # Ruis (Elder, M-aicme #5): 5 diagonal strokes crossing completely across the stemline
    notches_list = []
    for i in range(5):
        y = 395 + i * 82
        notches_list.append(
            f'<polygon points="365,{y+38} 595,{y-38} 602,{y-14} 372,{y+62}" fill="#181210"/>'
            f'<line x1="372" y1="{y+65}" x2="602" y2="{y-11}" stroke="#DFC7B8" stroke-width="3"/>'
        )
    notches = "\n".join(notches_list)
    # Elderberry umbel clusters in deep crimson-russet & serrated leaves
    berries = []
    for cx, cy in ((205, 365), (755, 365), (225, 755), (735, 755)):
        berries.append(f'<line x1="{cx}" y1="{cy-55}" x2="{cx}" y2="{cy+15}" stroke="#3E2A20" stroke-width="6"/>')
        for dx, dy in ((-32, 10), (-12, 0), (12, 0), (32, 10), (-22, 28), (0, 26), (22, 28), (-10, 46), (12, 46)):
            berries.append(f'<circle cx="{cx+dx}" cy="{cy+dy}" r="13" fill="#7D2024" stroke="#1E0E0F" stroke-width="2.5"/>')
            berries.append(f'<circle cx="{cx+dx-4}" cy="{cy+dy-4}" r="3.5" fill="#D97A74"/>')
    for lx, ly, ang in ((175, 535, -145), (245, 595, -125), (785, 535, -35), (715, 595, -55)):
        berries.append(f'<path d="{petal_path(lx, ly, 78, 22, ang)}" fill="#4A5A3A" stroke="#1C2018" stroke-width="3"/>')
    orb = '<circle cx="220" cy="185" r="54" fill="#B84B36" stroke="#221410" stroke-width="3.5"/>'
    return ogham_stone_base("oruis", "#A8887A", "#775B50", "#4A362E", "#D5B8A8", "#B38E7D", "#5E433B", "".join(berries), notches, orb)


# ---------------------------------------------------------------------------
# 3. SET-SLAVIC — Bilibin-Style Folklore Woodblock & Vyshyvanka Borders
# ---------------------------------------------------------------------------
def slavic_frame(uid):
    parts = [
        '<rect x="16" y="16" width="928" height="1248" fill="#F2E4C8" stroke="#1A120D" stroke-width="5"/>',
        '<rect x="58" y="58" width="844" height="1164" fill="none" stroke="#1A120D" stroke-width="5"/>',
    ]
    # Vyshyvanka red & black cross-stitch diamond band around all 4 edges
    for x in range(88, 880, 44):
        for y in (37, 1243):
            parts.append(f'<polygon points="{x},{y-14} {x+14},{y} {x},{y+14} {x-14},{y}" fill="#B52B20" stroke="#1A120D" stroke-width="2.2"/>')
            parts.append(f'<circle cx="{x}" cy="{y}" r="4" fill="#F2E4C8"/>')
            parts.append(f'<polygon points="{x+22},{y-7} {x+29},{y} {x+22},{y+7} {x+15},{y}" fill="#1A120D"/>')
    for y in range(96, 1200, 44):
        for x in (37, 923):
            parts.append(f'<polygon points="{x},{y-14} {x+14},{y} {x},{y+14} {x-14},{y}" fill="#B52B20" stroke="#1A120D" stroke-width="2.2"/>')
            parts.append(f'<circle cx="{x}" cy="{y}" r="4" fill="#F2E4C8"/>')
            parts.append(f'<polygon points="{x},{y+15} {x+7},{y+22} {x},{y+29} {x-7},{y+22}" fill="#1A120D"/>')
    # 4 corner Alatyr 8-pointed folk stars
    for cx, cy in ((37, 37), (923, 37), (37, 1243), (923, 1243)):
        parts.append(f'<rect x="{cx-21}" y="{cy-21}" width="42" height="42" fill="#1A120D"/>')
        parts.append(f'<polygon points="{star_points(cx, cy, 18, 8, 8)}" fill="#D99B2A" stroke="#B52B20" stroke-width="2"/>')
    return "\n".join(parts)


def gen_slav_baba_yaga():
    uid = "sbaba"
    defs = """
    <linearGradient id="sb-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1A2C3B"/>
      <stop offset="55%" stop-color="#2E4E52"/>
      <stop offset="100%" stop-color="#B86B35"/>
    </linearGradient>
    <radialGradient id="sb-moon" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FFF2BD"/>
      <stop offset="70%" stop-color="#E5A43B"/>
      <stop offset="100%" stop-color="#C97324"/>
    </radialGradient>
    """
    # Dark spruce trees silhouettes in Bilibin woodblock rhythm
    trees = []
    for tx, ty, sc in ((140, 860, 1.0), (240, 820, 0.85), (720, 810, 0.9), (825, 860, 1.05)):
        for tier in range(4):
            w = (68 + tier * 24) * sc
            y0 = ty - 340 * sc + tier * 75 * sc
            trees.append(f'<polygon points="{tx},{y0} {tx-w:.1f},{y0+95*sc:.1f} {tx+w:.1f},{y0+95*sc:.1f}" fill="#132520" stroke="#0B1310" stroke-width="3"/>')

    # Picket fence with glowing skull lanterns across foreground
    fence = []
    for fx in range(105, 880, 95):
        if 370 < fx < 590:
            continue
        fence.append(f'<rect x="{fx-8}" y="975" width="16" height="245" fill="#4A301F" stroke="#18100A" stroke-width="3.5"/>')
        fence.append(f'<ellipse cx="{fx}" cy="952" rx="22" ry="26" fill="#F2E2BE" stroke="#18100A" stroke-width="3.5"/>')
        fence.append(f'<circle cx="{fx-8}" cy="948" r="5.5" fill="#E86A1A"/>')
        fence.append(f'<circle cx="{fx+8}" cy="948" r="5.5" fill="#E86A1A"/>')
        fence.append(f'<path d="M{fx-7},966 L{fx+7},966" stroke="#18100A" stroke-width="3"/>')

    # Timber log lines on the izbushka
    logs = []
    for ly in range(565, 765, 28):
        logs.append(f'<rect x="305" y="{ly}" width="350" height="28" rx="10" fill="#8C542B" stroke="#1A100A" stroke-width="4"/>')

    body = f"""
    {slavic_frame(uid)}
    <rect x="60" y="60" width="840" height="1160" fill="url(#sb-sky)"/>
    <rect x="60" y="60" width="840" height="1160" fill="url(#hline-{uid})"/>
    <!-- Glowing amber folklore moon -->
    <circle cx="480" cy="285" r="142" fill="url(#sb-moon)" stroke="#1A120D" stroke-width="5"/>
    <!-- Baba Yaga's mortar & pestle silhouette soaring across moon -->
    <path d="M 380,260 L 448,260 L 434,330 L 394,330 Z" fill="#1C1410"/>
    <path d="M 412,260 C 412,212 442,198 460,218 C 446,232 446,248 456,260 Z" fill="#1C1410"/>
    <line x1="355" y1="305" x2="565" y2="232" stroke="#1C1410" stroke-width="9" stroke-linecap="round"/>
    <polygon points="555,236 602,205 612,248" fill="#1C1410"/>
    <!-- Spruce forest -->
    {''.join(trees)}
    <!-- Forest floor -->
    <path d="M 60,960 Q 480,910 900,960 L 900,1220 L 60,1220 Z" fill="#1E352B" stroke="#121C16" stroke-width="4"/>
    <!-- Giant chicken legs holding up the hut -->
    <path d="M 390,765 L 368,940 L 312,992 M 368,940 L 372,1005 M 368,940 L 422,990"
          fill="none" stroke="#C98D32" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M 390,765 L 368,940 L 312,992 M 368,940 L 372,1005 M 368,940 L 422,990"
          fill="none" stroke="#1A100A" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M 570,765 L 592,940 L 538,990 M 592,940 L 588,1005 M 592,940 L 648,992"
          fill="none" stroke="#C98D32" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M 570,765 L 592,940 L 538,990 M 592,940 L 588,1005 M 592,940 L 648,992"
          fill="none" stroke="#1A100A" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <!-- Izbushka log cabin -->
    {''.join(logs)}
    <!-- Steep carved roof & konyok horse-head ridge -->
    <polygon points="245,570 480,388 715,570" fill="#A62D20" stroke="#1A100A" stroke-width="6" stroke-linejoin="round"/>
    <polygon points="245,570 480,388 715,570" fill="url(#h45-{uid})"/>
    <path d="M 464,395 C 464,355 505,342 522,368 C 505,372 496,382 496,395 Z" fill="#D99B2A" stroke="#1A100A" stroke-width="4"/>
    <!-- Glowing yellow shuttered window -->
    <rect x="435" y="612" width="90" height="98" fill="#F7C948" stroke="#1A100A" stroke-width="5"/>
    <line x1="480" y1="612" x2="480" y2="710" stroke="#1A100A" stroke-width="4"/>
    <line x1="435" y1="660" x2="525" y2="660" stroke="#1A100A" stroke-width="4"/>
    <rect x="392" y="612" width="38" height="98" fill="#2A5848" stroke="#1A100A" stroke-width="4"/>
    <rect x="530" y="612" width="38" height="98" fill="#2A5848" stroke="#1A100A" stroke-width="4"/>
    <!-- Skull fence -->
    {''.join(fence)}
    """
    return svg_wrap(uid, defs, body, bg_fill="#F2E4C8")


def gen_slav_needle():
    uid = "sneed"
    defs = """
    <linearGradient id="sn-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#192842"/>
      <stop offset="65%" stop-color="#294364"/>
      <stop offset="100%" stop-color="#1B2E3C"/>
    </linearGradient>
    <radialGradient id="sn-egg" cx="42%" cy="38%" r="58%">
      <stop offset="0%" stop-color="#FFF5C8"/>
      <stop offset="55%" stop-color="#E2A836"/>
      <stop offset="100%" stop-color="#9A6016"/>
    </radialGradient>
    """
    stars = []
    for sx, sy, sr in ((165, 165, 16), (795, 165, 16), (225, 290, 11), (735, 290, 11), (155, 445, 10), (805, 445, 10)):
        stars.append(f'<polygon points="{star_points(sx, sy, sr, sr*0.42, 8)}" fill="#F4D372"/>')

    body = f"""
    {slavic_frame(uid)}
    <rect x="60" y="60" width="840" height="1160" fill="url(#sn-sky)"/>
    <rect x="60" y="60" width="840" height="1160" fill="url(#stipple-{uid})"/>
    {''.join(stars)}
    <!-- Stylized folk duck silhouette soaring at top -->
    <path d="M 270,220 C 335,165 415,175 480,228 C 545,175 625,165 690,220
             C 620,235 555,250 480,275 C 405,250 340,235 270,220 Z"
          fill="#D49A34" stroke="#16100A" stroke-width="4.5"/>
    <!-- Radiating red-gold mandorla around Koschei's egg -->
    <ellipse cx="480" cy="545" rx="235" ry="285" fill="#8C221B" stroke="#D99B2A" stroke-width="6"/>
    <ellipse cx="480" cy="545" rx="210" ry="258" fill="url(#xhatch-{uid})" stroke="#1A120D" stroke-width="3.5"/>
    <!-- Cracked Golden Egg -->
    <path d="M 480,318 C 588,318 642,438 642,560 C 642,672 572,748 480,748
             C 388,748 318,672 318,560 C 318,438 372,318 480,318 Z"
          fill="url(#sn-egg)" stroke="#1A120D" stroke-width="6"/>
    <!-- Zigzag crack opening across egg -->
    <polygon points="324,525 395,555 442,505 480,552 522,502 570,555 636,522
                     636,568 570,602 522,555 480,602 442,555 395,602 324,572"
             fill="#181214" stroke="#1A120D" stroke-width="3"/>
    <!-- Gleaming Steel Needle of Death vertically centered -->
    <polygon points="480,235 496,350 487,825 480,860 473,825 464,350"
             fill="#E8F0F4" stroke="#14181C" stroke-width="5"/>
    <ellipse cx="480" cy="312" rx="5.5" ry="26" fill="#181214"/>
    <line x1="480" y1="350" x2="480" y2="835" stroke="#8CA0AE" stroke-width="3"/>
    <!-- Iron-bound treasure chest resting on oak roots -->
    <path d="M 165,1175 C 225,1075 340,1045 480,1055 C 620,1045 735,1075 795,1175 Z"
          fill="#3B291B" stroke="#160F0A" stroke-width="4.5"/>
    <rect x="275" y="905" width="410" height="190" rx="10" fill="#6E3B22" stroke="#160F0A" stroke-width="6"/>
    <rect x="275" y="905" width="410" height="44" fill="#4A2716" stroke="#160F0A" stroke-width="5"/>
    <!-- Iron straps & padlock -->
    <rect x="335" y="905" width="26" height="190" fill="#3C4246" stroke="#160F0A" stroke-width="3.5"/>
    <rect x="599" y="905" width="26" height="190" fill="#3C4246" stroke="#160F0A" stroke-width="3.5"/>
    <rect x="454" y="936" width="52" height="58" rx="6" fill="#D99B2A" stroke="#160F0A" stroke-width="4"/>
    <circle cx="480" cy="962" r="9" fill="#160F0A"/>
    <!-- Bounding hare motif inside chest band -->
    <path d="M 385,1045 C 410,1012 455,1012 495,1030 C 525,1010 555,1018 572,1042 C 538,1055 425,1060 385,1045 Z"
          fill="#F2E4C8" stroke="#160F0A" stroke-width="3"/>
    """
    return svg_wrap(uid, defs, body, bg_fill="#F2E4C8")


def gen_slav_rod():
    uid = "srod"
    defs = """
    <linearGradient id="sr-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F2E2BE"/>
      <stop offset="65%" stop-color="#DFC18D"/>
      <stop offset="100%" stop-color="#C49A62"/>
    </linearGradient>
    """
    # Symmetrical Tree of Kinship branches, golden solar wheel, red berries & paired ancestral birds
    branches = []
    for side in (-1, 1):
        branches.append(f'<path d="M 480,830 C {480+side*55},720 {480+side*180},690 {480+side*275},580" fill="none" stroke="#5A331C" stroke-width="18" stroke-linecap="round"/>')
        branches.append(f'<path d="M 480,680 C {480+side*60},575 {480+side*185},515 {480+side*265},395" fill="none" stroke="#5A331C" stroke-width="15" stroke-linecap="round"/>')
        branches.append(f'<path d="M 480,530 C {480+side*50},440 {480+side*135},365 {480+side*195},265" fill="none" stroke="#5A331C" stroke-width="12" stroke-linecap="round"/>')
        # Lush crimson & emerald folk-art leaves/berries
        for bx, by in ((480 + side*265, 575), (480 + side*255, 395), (480 + side*190, 265), (480 + side*155, 650), (480 + side*155, 470)):
            branches.append(f'<circle cx="{bx}" cy="{by}" r="28" fill="#B52B20" stroke="#1A120D" stroke-width="4"/>')
            branches.append(f'<circle cx="{bx}" cy="{by}" r="12" fill="#F2C85B"/>')
            branches.append(f'<path d="{petal_path(bx, by-24, 52, 20, -90+side*35)}" fill="#265941" stroke="#1A120D" stroke-width="3"/>')
        # Paired Rozhanitsy ancestral birds perched on middle branches
        px = 480 + side * 215
        py = 735
        branches.append(f"""
        <path d="M {px},{py} C {px+side*45},{py-40} {px+side*95},{py-12} {px+side*85},{py+28}
                 C {px+side*45},{py+42} {px-side*25},{py+36} {px-side*55},{py+18} Z"
              fill="#B52B20" stroke="#1A120D" stroke-width="4"/>
        <circle cx="{px-side*22}" cy="{py-14}" r="18" fill="#F2E2BE" stroke="#1A120D" stroke-width="3.5"/>
        <circle cx="{px-side*26}" cy="{py-16}" r="4" fill="#1A120D"/>
        """)

    # Solar Kolovrat / 8-ray Slavic Sun Crown at top
    rays = []
    for i in range(8):
        a = i * 45
        x1, y1 = polar(480, 235, 32, a)
        x2, y2 = polar(480, 235, 98, a)
        x3, y3 = polar(480, 235, 112, a + 22)
        rays.append(f'<polyline points="{x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f} {x3:.1f},{y3:.1f}" fill="none" stroke="#1A120D" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>')
        rays.append(f'<polyline points="{x1:.1f},{y1:.1f} {x2:.1f},{y2:.1f} {x3:.1f},{y3:.1f}" fill="none" stroke="#F4CA5A" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>')

    body = f"""
    {slavic_frame(uid)}
    <rect x="60" y="60" width="840" height="1160" fill="url(#sr-bg)"/>
    <rect x="60" y="60" width="840" height="1160" fill="url(#h45-{uid})"/>
    <!-- Sacred green-gold arch behind the Ancestor Tree -->
    <path d="M 110,1160 L 110,410 A 370,290 0 0 1 850,410 L 850,1160 Z"
          fill="#1F443E" stroke="#1A120D" stroke-width="5"/>
    <path d="M 135,1140 L 135,418 A 345,265 0 0 1 825,418 L 825,1140 Z"
          fill="#EFE0BE" stroke="#D19933" stroke-width="5"/>
    <!-- Solar wheel crown -->
    <circle cx="480" cy="235" r="118" fill="#B52B20" stroke="#1A120D" stroke-width="5"/>
    <circle cx="480" cy="235" r="92" fill="#D99B2A" stroke="#1A120D" stroke-width="3.5"/>
    {''.join(rays)}
    <circle cx="480" cy="235" r="24" fill="#F2E2BE" stroke="#1A120D" stroke-width="4"/>
    <!-- Central Trunk & Roots of Rod -->
    <path d="M 455,955 L 464,370 L 496,370 L 505,955 Z" fill="#6E3D20" stroke="#1A120D" stroke-width="5"/>
    {''.join(branches)}
    <!-- Woven Earth Mound & Intertwined Roots -->
    <path d="M 135,1035 Q 480,910 825,1035 L 825,1140 L 135,1140 Z" fill="#265941" stroke="#1A120D" stroke-width="5"/>
    <path d="M 480,945 C 430,1015 350,1040 245,1105 M 480,945 C 530,1015 610,1040 715,1105 M 480,955 L 480,1115"
          fill="none" stroke="#D99B2A" stroke-width="11" stroke-linecap="round"/>
    <!-- Central diamond Alatyr heart on trunk -->
    <polygon points="480,690 526,750 480,810 434,750" fill="#B52B20" stroke="#1A120D" stroke-width="4.5"/>
    <polygon points="480,712 508,750 480,788 452,750" fill="#F4CA5A" stroke="#1A120D" stroke-width="3"/>
    """
    return svg_wrap(uid, defs, body, bg_fill="#F2E4C8")


# ---------------------------------------------------------------------------
# 4. SET-MESOAMERICA — Maya/Aztec Codex Amate Bark-Paper & Carved Limestone
# ---------------------------------------------------------------------------
def meso_frame(uid, band="#2A6D7C", accent="#A22B23"):
    parts = [
        '<rect x="18" y="18" width="924" height="1244" fill="none" stroke="#1D1610" stroke-width="6"/>',
        f'<rect x="26" y="26" width="908" height="1228" fill="none" stroke="{band}" stroke-width="20"/>',
        '<rect x="46" y="46" width="868" height="1188" fill="none" stroke="#1D1610" stroke-width="4.5"/>',
        f'<rect x="56" y="56" width="848" height="1168" fill="none" stroke="{accent}" stroke-width="4"/>',
    ]
    # Stepped-fret (xicalcoliuhqui) blocks along top & bottom
    for x in range(105, 860, 64):
        for y in (26, 1254):
            parts.append(f'<rect x="{x-22}" y="{y-7}" width="44" height="14" fill="#E6CFA2" stroke="#1D1610" stroke-width="2"/>')
            parts.append(f'<rect x="{x-10}" y="{y-4}" width="20" height="8" fill="{accent}"/>')
    # Corner jade earspool medallions
    for cx, cy in ((46, 46), (914, 46), (46, 1234), (914, 1234)):
        parts.append(f'<rect x="{cx-26}" y="{cy-26}" width="52" height="52" rx="8" fill="#3A7552" stroke="#1D1610" stroke-width="4"/>')
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="14" fill="#E6CFA2" stroke="#1D1610" stroke-width="3"/>')
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="5" fill="{accent}"/>')
    return "\n".join(parts)


def gen_meso_itzamna():
    uid = "mitza"
    defs = """
    <linearGradient id="mi-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#E7D1A6"/>
      <stop offset="100%" stop-color="#C9A874"/>
    </linearGradient>
    """
    # Skyband cartouches arching overhead (Sun K'in, Venus, Moon, Darkness)
    sky_glyphs = []
    for i, (gx, gy, col) in enumerate(((205, 255, "#A22B23"), (335, 175, "#2A6D7C"), (480, 148, "#C98C2B"), (625, 175, "#2A6D7C"), (755, 255, "#A22B23"))):
        sky_glyphs.append(f'<rect x="{gx-44}" y="{gy-34}" width="88" height="68" rx="12" fill="{col}" stroke="#1D1610" stroke-width="4.5"/>')
        sky_glyphs.append(f'<circle cx="{gx}" cy="{gy}" r="18" fill="#F2E0B6" stroke="#1D1610" stroke-width="3"/>')
        if i == 2:
            for a in (0, 90, 180, 270):
                px, py = polar(gx, gy, 24, a)
                sky_glyphs.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="6" fill="#F2E0B6" stroke="#1D1610" stroke-width="2"/>')

    # Quetzal-feather plumes radiating behind Itzamna
    plumes = []
    for a in range(-155, -20, 14):
        plumes.append(f'<path d="{petal_path(480, 560, 285, 24, a)}" fill="#3A7552" stroke="#1A1510" stroke-width="3.5"/>')

    body = f"""
    <rect x="56" y="56" width="848" height="1168" fill="url(#mi-bg)"/>
    <rect x="56" y="56" width="848" height="1168" fill="url(#hline-{uid})"/>
    <!-- Celestial Skyband Arch of the Bicephalic Caiman -->
    <path d="M 125,410 Q 480,75 835,410 L 800,475 Q 480,185 160,475 Z"
          fill="#1D1610" stroke="#1D1610" stroke-width="5"/>
    <path d="M 145,405 Q 480,105 815,405" fill="none" stroke="#D4A036" stroke-width="10"/>
    {''.join(sky_glyphs)}
    <!-- Quetzal headdress plumes -->
    {''.join(plumes)}
    <!-- Classic Maya Scribe-Deity Medallion -->
    <circle cx="480" cy="610" r="215" fill="#A22B23" stroke="#1D1610" stroke-width="6"/>
    <circle cx="480" cy="610" r="192" fill="#EBD7AE" stroke="#1D1610" stroke-width="4.5"/>
    <circle cx="480" cy="610" r="192" fill="url(#stipple-{uid})"/>
    <!-- Aged Maya Lord Itzamna Profile (headdress band, aquiline nose, squared deity eye, jade collar) -->
    <path d="M 412,462 C 482,448 548,482 566,542 L 608,584 L 568,610
             C 572,626 558,640 538,642 C 556,654 552,676 525,686 L 502,742 L 388,742
             C 376,665 382,538 412,462 Z"
          fill="#C98856" stroke="#1D1610" stroke-width="5.5" stroke-linejoin="round"/>
    <!-- Royal Jade Headdress Diadem Band -->
    <path d="M 404,488 Q 485,468 552,508 L 564,480 Q 485,436 414,458 Z"
          fill="#2A6D7C" stroke="#1D1610" stroke-width="4"/>
    <circle cx="546" cy="488" r="14" fill="#D4A036" stroke="#1D1610" stroke-width="3.5"/>
    <!-- Squared Maya Deity Eye with scroll pupil & brow ridge -->
    <path d="M 484,532 Q 518,522 544,536" fill="none" stroke="#1D1610" stroke-width="5" stroke-linecap="round"/>
    <rect x="492" y="544" width="46" height="32" rx="8" fill="#F5EBD0" stroke="#1D1610" stroke-width="4"/>
    <circle cx="520" cy="560" r="10" fill="#1D1610"/>
    <!-- Mouth line & aged cheek scroll -->
    <path d="M 538,642 L 566,640" stroke="#1D1610" stroke-width="4" stroke-linecap="round"/>
    <path d="M 482,638 C 495,624 514,628 512,644" fill="none" stroke="#7A4424" stroke-width="3.5" stroke-linecap="round"/>
    <!-- Jade earspool & beaded royal collar -->
    <circle cx="428" cy="616" r="34" fill="#3A7552" stroke="#1D1610" stroke-width="4.5"/>
    <circle cx="428" cy="616" r="14" fill="#F2E0B6" stroke="#1D1610" stroke-width="3"/>
    <path d="M 382,728 Q 446,758 510,728" fill="none" stroke="#3A7552" stroke-width="18" stroke-linecap="round"/>
    <path d="M 382,728 Q 446,758 510,728" fill="none" stroke="#D4A036" stroke-width="5" stroke-dasharray="10 12"/>
    <!-- Folded Maya Screenfold Codex & Brush at bottom -->
    <polygon points="185,935 315,895 445,935 575,895 775,935 775,1125 575,1085 445,1125 315,1085 185,1125"
             fill="#F0DFB8" stroke="#1D1610" stroke-width="5.5" stroke-linejoin="round"/>
    <line x1="315" y1="895" x2="315" y2="1085" stroke="#1D1610" stroke-width="4"/>
    <line x1="445" y1="935" x2="445" y2="1125" stroke="#1D1610" stroke-width="4"/>
    <line x1="575" y1="895" x2="575" y2="1085" stroke="#1D1610" stroke-width="4"/>
    <!-- Bar-and-dot codex numerals in Maya red & black -->
    <rect x="218" y="972" width="66" height="14" rx="4" fill="#A22B23"/>
    <circle cx="232" cy="954" r="7" fill="#A22B23"/>
    <circle cx="251" cy="954" r="7" fill="#A22B23"/>
    <circle cx="270" cy="954" r="7" fill="#A22B23"/>
    <rect x="348" y="965" width="66" height="14" rx="4" fill="#1D1610"/>
    <rect x="348" y="988" width="66" height="14" rx="4" fill="#1D1610"/>
    <rect x="478" y="975" width="66" height="14" rx="4" fill="#2A6D7C"/>
    <circle cx="511" cy="954" r="8" fill="#2A6D7C"/>
    <rect x="620" y="962" width="110" height="82" rx="10" fill="#2A6D7C" stroke="#1D1610" stroke-width="3.5"/>
    <circle cx="675" cy="1003" r="22" fill="#E8C66A" stroke="#1D1610" stroke-width="3"/>
    {meso_frame(uid, band="#2A6D7C", accent="#A22B23")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E7D1A6")


def gen_meso_ahau():
    uid = "mahau"
    defs = """
    <linearGradient id="ma-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#E8D4AE"/>
      <stop offset="100%" stop-color="#C6A672"/>
    </linearGradient>
    <linearGradient id="ma-stone" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F2E2BD"/>
      <stop offset="55%" stop-color="#D7BE8E"/>
      <stop offset="100%" stop-color="#AE8E5E"/>
    </linearGradient>
    """
    # Solar rays radiating behind the Ajaw cartouche
    rays = []
    for i in range(16):
        a = i * 22.5
        rays.append(f'<path d="{petal_path(480, 560, 355 if i%2==0 else 290, 44, a)}" fill="{"#D4962A" if i%2==0 else "#A22B23"}" stroke="#1D1610" stroke-width="3.5"/>')

    body = f"""
    <rect x="56" y="56" width="848" height="1168" fill="url(#ma-bg)"/>
    <rect x="92" y="96" width="776" height="1088" fill="#214E5C" stroke="#1D1610" stroke-width="5"/>
    <rect x="92" y="96" width="776" height="1088" fill="url(#xhatch-{uid})"/>
    <!-- 16 Solar Rays -->
    {''.join(rays)}
    <!-- Stepped Maya Temple Plinth at bottom -->
    <polygon points="150,1150 210,1045 750,1045 810,1150" fill="#B69868" stroke="#1D1610" stroke-width="5"/>
    <polygon points="225,1045 270,965 690,965 735,1045" fill="#CBB080" stroke="#1D1610" stroke-width="5"/>
    <polygon points="300,965 335,900 625,900 660,965" fill="#DEC495" stroke="#1D1610" stroke-width="5"/>
    <!-- Maya Day-Sign 20 Ajaw Limestone Cartouche -->
    <rect x="255" y="335" width="450" height="450" rx="95" fill="#3A7552" stroke="#1D1610" stroke-width="7"/>
    <rect x="285" y="365" width="390" height="390" rx="76" fill="url(#ma-stone)" stroke="#1D1610" stroke-width="5.5"/>
    <rect x="285" y="365" width="390" height="390" rx="76" fill="url(#stipple-{uid})"/>
    <!-- Trilobed Royal Ajaw Diadem at top of cartouche -->
    <circle cx="480" cy="295" r="44" fill="#D4962A" stroke="#1D1610" stroke-width="5"/>
    <circle cx="408" cy="315" r="32" fill="#3A7552" stroke="#1D1610" stroke-width="4.5"/>
    <circle cx="552" cy="315" r="32" fill="#3A7552" stroke="#1D1610" stroke-width="4.5"/>
    <!-- Iconic Frontal Ajaw Face (two bold oval eyes, vertical forehead band, circle mouth) -->
    <path d="M 442,365 L 442,465 L 518,465 L 518,365" fill="none" stroke="#1D1610" stroke-width="7"/>
    <circle cx="395" cy="515" r="44" fill="#1D1610"/>
    <circle cx="395" cy="515" r="24" fill="#F2E2BD"/>
    <circle cx="395" cy="515" r="10" fill="#1D1610"/>
    <circle cx="565" cy="515" r="44" fill="#1D1610"/>
    <circle cx="565" cy="515" r="24" fill="#F2E2BD"/>
    <circle cx="565" cy="515" r="10" fill="#1D1610"/>
    <!-- Stylized nose bridge & round Ajaw mouth -->
    <path d="M 480,475 L 456,578 L 504,578 Z" fill="#A22B23" stroke="#1D1610" stroke-width="4.5"/>
    <circle cx="480" cy="655" r="38" fill="#1D1610"/>
    <circle cx="480" cy="655" r="18" fill="#D4962A"/>
    <!-- Cheek scrolls -->
    <path d="M 332,615 C 332,658 372,668 388,638" fill="none" stroke="#1D1610" stroke-width="6" stroke-linecap="round"/>
    <path d="M 628,615 C 628,658 588,668 572,638" fill="none" stroke="#1D1610" stroke-width="6" stroke-linecap="round"/>
    <!-- Three-foot pedestal glyph beneath cartouche -->
    <rect x="330" y="795" width="76" height="44" rx="16" fill="#D4962A" stroke="#1D1610" stroke-width="4.5"/>
    <rect x="442" y="795" width="76" height="44" rx="16" fill="#D4962A" stroke="#1D1610" stroke-width="4.5"/>
    <rect x="554" y="795" width="76" height="44" rx="16" fill="#D4962A" stroke="#1D1610" stroke-width="4.5"/>
    <!-- Numeral 20 shell-and-dot bar on plinth -->
    <ellipse cx="480" cy="1095" rx="68" ry="26" fill="#A22B23" stroke="#1D1610" stroke-width="4.5"/>
    <line x1="422" y1="1095" x2="538" y2="1095" stroke="#F2E2BD" stroke-width="4"/>
    <circle cx="480" cy="1005" r="18" fill="#F2E2BD" stroke="#1D1610" stroke-width="4"/>
    {meso_frame(uid, band="#A22B23", accent="#2A6D7C")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E8D4AE")


def gen_meso_tezcatlipoca():
    uid = "mtezc"
    defs = """
    <linearGradient id="mt-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1E1C24"/>
      <stop offset="60%" stop-color="#2E2730"/>
      <stop offset="100%" stop-color="#4A2B22"/>
    </linearGradient>
    <radialGradient id="mt-obs" cx="38%" cy="35%" r="60%">
      <stop offset="0%" stop-color="#6E7886"/>
      <stop offset="32%" stop-color="#282B34"/>
      <stop offset="78%" stop-color="#111216"/>
      <stop offset="100%" stop-color="#060608"/>
    </radialGradient>
    """
    # Curling Aztec smoke volutes (Borgia style) rising from the obsidian mirror
    volutes = []
    for deg, col in ((-135, "#2A8596"), (-90, "#D9962B"), (-45, "#2A8596"), (145, "#A22B23"), (35, "#A22B23")):
        sx, sy = polar(480, 560, 175, deg)
        mx, my = polar(480, 560, 290, deg - 12)
        ex, ey = polar(480, 560, 345, deg + 10)
        volutes.append(f'<path d="M{sx:.1f},{sy:.1f} Q{mx:.1f},{my:.1f} {ex:.1f},{ey:.1f}" fill="none" stroke="{col}" stroke-width="26" stroke-linecap="round"/>')
        volutes.append(f'<path d="M{sx:.1f},{sy:.1f} Q{mx:.1f},{my:.1f} {ex:.1f},{ey:.1f}" fill="none" stroke="#14100E" stroke-width="5" stroke-linecap="round"/>')
        volutes.append(f'<circle cx="{ex:.1f}" cy="{ey:.1f}" r="18" fill="#EBD7AE" stroke="#14100E" stroke-width="4"/>')

    # Night-sky star eyes along top band
    stareyes = []
    for x in range(155, 830, 130):
        stareyes.append(f'<circle cx="{x}" cy="135" r="24" fill="#F2E2BD" stroke="#14100E" stroke-width="4"/>')
        stareyes.append(f'<circle cx="{x}" cy="135" r="11" fill="#A22B23"/>')

    # Obsidian blades along macuahuitl edges
    blades = []
    for i in range(6):
        y = 265 + i * 75
        blades.append(f'<polygon points="445,{y} 418,{y+12} 418,{y+42} 445,{y+54}" fill="#22262E" stroke="#C9D2DC" stroke-width="2.5"/>')
        blades.append(f'<polygon points="515,{y} 542,{y+12} 542,{y+42} 515,{y+54}" fill="#22262E" stroke="#C9D2DC" stroke-width="2.5"/>')

    body = f"""
    <rect x="56" y="56" width="848" height="1168" fill="url(#mt-bg)"/>
    <rect x="56" y="56" width="848" height="1168" fill="url(#h45-{uid})"/>
    <!-- Horizontal Aztec face-paint stripes (black & ochre-gold) -->
    <rect x="75" y="475" width="810" height="44" fill="#D4962A" opacity="0.72"/>
    <rect x="75" y="605" width="810" height="44" fill="#D4962A" opacity="0.72"/>
    <!-- Starry Night-Sky Band -->
    <rect x="75" y="92" width="810" height="86" fill="#141218" stroke="#D4962A" stroke-width="4"/>
    {''.join(stareyes)}
    <!-- Vertical Macuahuitl obsidian club behind mirror -->
    <rect x="445" y="220" width="70" height="865" rx="14" fill="#7D4826" stroke="#14100E" stroke-width="5"/>
    {''.join(blades)}
    <!-- Curling Turquoise & Ochre Smoke Volutes -->
    {''.join(volutes)}
    <!-- Central Smoking Obsidian Mirror (Tezcatl) -->
    <circle cx="480" cy="560" r="205" fill="#D4962A" stroke="#14100E" stroke-width="6"/>
    <circle cx="480" cy="560" r="184" fill="#A22B23" stroke="#14100E" stroke-width="4.5"/>
    <circle cx="480" cy="560" r="162" fill="url(#mt-obs)" stroke="#EBD7AE" stroke-width="4"/>
    <!-- Specular obsidian crescent & sacred cross reflection -->
    <path d="M 372,495 A 120,120 0 0 1 540,425" fill="none" stroke="#DCE4EE" stroke-width="9" stroke-linecap="round" opacity="0.7"/>
    <circle cx="480" cy="560" r="56" fill="none" stroke="#2A8596" stroke-width="5" stroke-dasharray="14 8"/>
    <circle cx="480" cy="560" r="18" fill="#E8B84A" stroke="#14100E" stroke-width="3"/>
    <!-- Jaguar-pelt & white down-feather war shield at bottom -->
    <circle cx="480" cy="985" r="102" fill="#D99A34" stroke="#14100E" stroke-width="5.5"/>
    <circle cx="445" cy="952" r="14" fill="#14100E"/>
    <circle cx="515" cy="952" r="14" fill="#14100E"/>
    <circle cx="480" cy="990" r="16" fill="#14100E"/>
    <circle cx="436" cy="1025" r="12" fill="#14100E"/>
    <circle cx="524" cy="1025" r="12" fill="#14100E"/>
    <circle cx="480" cy="985" r="102" fill="none" stroke="#F5EAD2" stroke-width="10" stroke-dasharray="16 14"/>
    {meso_frame(uid, band="#1E1C24", accent="#D4962A")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E5CFA6")


# ---------------------------------------------------------------------------
# 5. SET-AFRICA — Yoruba Cosmology, Vodun Veve & Benin Bronze/Coral-Bead Framing
# ---------------------------------------------------------------------------
def africa_frame(uid, bead="#B63222", bronze="#593822"):
    parts = [
        '<rect x="16" y="16" width="928" height="1248" fill="none" stroke="#1E130B" stroke-width="6"/>',
        f'<rect x="26" y="26" width="908" height="1228" fill="none" stroke="{bronze}" stroke-width="22"/>',
        '<rect x="48" y="48" width="864" height="1184" fill="none" stroke="#D49A2A" stroke-width="4.5"/>',
        '<rect x="56" y="56" width="848" height="1168" fill="none" stroke="#1E130B" stroke-width="3.5"/>',
    ]
    # Coral beads (ileke) strung along all 4 sides
    for x in range(88, 880, 36):
        for y in (26, 1254):
            parts.append(f'<ellipse cx="{x}" cy="{y}" rx="12" ry="7.5" fill="{bead}" stroke="#1E130B" stroke-width="2"/>')
    for y in range(88, 1200, 36):
        for x in (26, 934):
            parts.append(f'<ellipse cx="{x}" cy="{y}" rx="7.5" ry="12" fill="{bead}" stroke="#1E130B" stroke-width="2"/>')
    # Cowrie-shell corner medallions
    for cx, cy in ((46, 46), (914, 46), (46, 1234), (914, 1234)):
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="28" fill="#1E3252" stroke="#D49A2A" stroke-width="4"/>')
        parts.append(f'<ellipse cx="{cx}" cy="{cy}" rx="12" ry="18" fill="#F5EBD6" stroke="#1E130B" stroke-width="2.5"/>')
        parts.append(f'<line x1="{cx}" y1="{cy-12}" x2="{cx}" y2="{cy+12}" stroke="#1E130B" stroke-width="3"/>')
    return "\n".join(parts)


def gen_afr_eshu():
    uid = "aeshu"
    defs = """
    <linearGradient id="ae-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#E4C89B"/>
      <stop offset="100%" stop-color="#C19A68"/>
    </linearGradient>
    """
    # Cowrie shell necklace arcs
    cowries = []
    for i in range(9):
        a = 20 + i * 17.5
        cx, cy = polar(480, 680, 155, a)
        cowries.append(f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="13" ry="19" transform="rotate({a-90:.1f} {cx:.1f} {cy:.1f})" fill="#F5EBD6" stroke="#1E130B" stroke-width="3"/>')
        cowries.append(f'<line x1="{cx:.1f}" y1="{cy-9:.1f}" x2="{cx:.1f}" y2="{cy+9:.1f}" stroke="#1E130B" stroke-width="2.5"/>')

    body = f"""
    <rect x="56" y="56" width="848" height="1168" fill="url(#ae-bg)"/>
    <rect x="56" y="56" width="848" height="1168" fill="url(#stipple-{uid})"/>
    <!-- Sacred Four-Way Crossroads (Orita) & Veve lines -->
    <polygon points="480,105 565,585 875,670 565,755 480,1185 395,755 85,670 395,585"
             fill="#1E1815" opacity="0.16"/>
    <line x1="480" y1="95" x2="480" y2="1185" stroke="#B63222" stroke-width="18"/>
    <line x1="85" y1="670" x2="875" y2="670" stroke="#1E1815" stroke-width="18"/>
    <line x1="480" y1="95" x2="480" y2="1185" stroke="#F0CC6E" stroke-width="4" stroke-dasharray="16 12"/>
    <line x1="85" y1="670" x2="875" y2="670" stroke="#F0CC6E" stroke-width="4" stroke-dasharray="16 12"/>
    <!-- Bifurcated Red & Black Aura behind Eshu -->
    <path d="M 480,310 A 265,265 0 0 0 480,840 Z" fill="#B63222" stroke="#1E130B" stroke-width="5"/>
    <path d="M 480,310 A 265,265 0 0 1 480,840 Z" fill="#1D1A1C" stroke="#1E130B" stroke-width="5"/>
    <circle cx="480" cy="575" r="265" fill="url(#h45-{uid})"/>
    <!-- Iconic Long-Tailed Red & Black Cap (Fila) of Eshu -->
    <path d="M 355,465 C 365,305 450,210 565,165 C 620,145 695,180 680,240
             C 665,295 575,300 545,355 L 605,465 Z"
          fill="#B63222" stroke="#1E130B" stroke-width="6" stroke-linejoin="round"/>
    <path d="M 480,465 L 480,220 C 535,178 625,152 680,240 C 665,295 575,300 545,355 L 605,465 Z"
          fill="#1D1A1C" stroke="#1E130B" stroke-width="5"/>
    <!-- Carved Yoruba Laterite Pillar Head of Eshu -->
    <path d="M 365,465 L 595,465 L 580,690 C 565,755 395,755 380,690 Z"
          fill="#7D4325" stroke="#1E130B" stroke-width="6"/>
    <path d="M 365,465 L 595,465 L 580,690 C 565,755 395,755 380,690 Z"
          fill="url(#h135-{uid})"/>
    <!-- Cowrie-shell inlaid eyes & carved scarification marks -->
    <ellipse cx="430" cy="555" rx="28" ry="18" fill="#F5EBD6" stroke="#1E130B" stroke-width="4"/>
    <line x1="406" y1="555" x2="454" y2="555" stroke="#1E130B" stroke-width="3.5"/>
    <ellipse cx="530" cy="555" rx="28" ry="18" fill="#F5EBD6" stroke="#1E130B" stroke-width="4"/>
    <line x1="506" y1="555" x2="554" y2="555" stroke="#1E130B" stroke-width="3.5"/>
    <path d="M 480,565 L 462,625 L 498,625 Z" fill="#592C16" stroke="#1E130B" stroke-width="3.5"/>
    <path d="M 432,668 Q 480,692 528,668" fill="none" stroke="#F5EBD6" stroke-width="6" stroke-linecap="round"/>
    <!-- Cowrie necklace -->
    {''.join(cowries)}
    <!-- Hooked Ogo dance-club & crossroads stone plinth -->
    <path d="M 275,935 L 685,935 L 725,1095 L 235,1095 Z" fill="#593822" stroke="#1E130B" stroke-width="5.5"/>
    <path d="M 295,1015 L 665,1015" stroke="#D49A2A" stroke-width="6" stroke-dasharray="20 12"/>
    <circle cx="480" cy="1015" r="38" fill="#B63222" stroke="#1E130B" stroke-width="4.5"/>
    <circle cx="480" cy="1015" r="18" fill="#F5EBD6" stroke="#1E130B" stroke-width="3"/>
    {africa_frame(uid)}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E4C89B")


def gen_afr_ifa():
    uid = "aifa"
    defs = """
    <linearGradient id="ai-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1C304E"/>
      <stop offset="100%" stop-color="#132036"/>
    </linearGradient>
    <radialGradient id="ai-dust" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#F6E5B6"/>
      <stop offset="75%" stop-color="#DFC07A"/>
      <stop offset="100%" stop-color="#BA934B"/>
    </radialGradient>
    """
    # Carved rim geometry around the circular Opon Ifa tray
    rim_ticks = []
    for i in range(24):
        a = i * 15
        x1, y1 = polar(480, 585, 290, a)
        x2, y2 = polar(480, 585, 345, a)
        rim_ticks.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#D49A2A" stroke-width="4.5"/>')

    # Odu Ifa binary divination marks (2 columns x 4 rows of single/double vertical strokes)
    odu_pattern = [
        (1, 2), (2, 1), (1, 1), (2, 2)
    ]
    odu_svg = []
    for row, (left_c, right_c) in enumerate(odu_pattern):
        y = 445 + row * 82
        for col_x, count in ((408, left_c), (552, right_c)):
            if count == 1:
                odu_svg.append(f'<line x1="{col_x}" y1="{y-22}" x2="{col_x}" y2="{y+22}" stroke="#4E3118" stroke-width="11" stroke-linecap="round"/>')
            else:
                odu_svg.append(f'<line x1="{col_x-16}" y1="{y-22}" x2="{col_x-16}" y2="{y+22}" stroke="#4E3118" stroke-width="10" stroke-linecap="round"/>')
                odu_svg.append(f'<line x1="{col_x+16}" y1="{y-22}" x2="{col_x+16}" y2="{y+22}" stroke="#4E3118" stroke-width="10" stroke-linecap="round"/>')

    # Opele divining chain draped below the tray (8 half-pod links)
    chain = ['<path d="M 185,990 Q 480,1155 775,990" fill="none" stroke="#D49A2A" stroke-width="7"/>']
    for i in range(8):
        t = (i + 0.5) / 8.0
        cx = 185 + 590 * t
        cy = 990 + 165 * (4 * t * (1 - t))
        chain.append(f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="18" ry="26" fill="#6D3C1E" stroke="#1B100A" stroke-width="3.5"/>')
        chain.append(f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="7" ry="13" fill="#E8C678"/>')

    body = f"""
    <rect x="56" y="56" width="848" height="1168" fill="url(#ai-bg)"/>
    <rect x="56" y="56" width="848" height="1168" fill="url(#xhatch-{uid})"/>
    <!-- Sacred Opon Ifa Carved Wooden Divination Tray -->
    <circle cx="480" cy="585" r="355" fill="#5E361B" stroke="#140C07" stroke-width="7"/>
    {''.join(rim_ticks)}
    <circle cx="480" cy="585" r="288" fill="#3D2210" stroke="#140C07" stroke-width="5"/>
    <!-- Golden Iye-Irosun Divination Powder Field -->
    <circle cx="480" cy="585" r="268" fill="url(#ai-dust)" stroke="#140C07" stroke-width="4.5"/>
    <circle cx="480" cy="585" r="268" fill="url(#stipple-{uid})"/>
    <!-- Carved Face of Eshu at Top Rim (12 o'clock) -->
    <rect x="424" y="232" width="112" height="92" rx="18" fill="#8C4E24" stroke="#140C07" stroke-width="5"/>
    <circle cx="454" cy="270" r="11" fill="#F5EBD6" stroke="#140C07" stroke-width="3"/>
    <circle cx="506" cy="270" r="11" fill="#F5EBD6" stroke="#140C07" stroke-width="3"/>
    <path d="M 454,300 Q 480,312 506,300" fill="none" stroke="#F5EBD6" stroke-width="4"/>
    <!-- Four-quadrant cosmic cross & Odu Ifa marks -->
    <line x1="480" y1="340" x2="480" y2="830" stroke="#9B6E32" stroke-width="4" stroke-dasharray="10 8"/>
    <line x1="235" y1="585" x2="725" y2="585" stroke="#9B6E32" stroke-width="4" stroke-dasharray="10 8"/>
    {''.join(odu_svg)}
    <!-- Ivory Iroke tapper & Opele divining chain -->
    <path d="M 220,165 Q 480,105 740,165 L 725,195 Q 480,145 235,195 Z" fill="#F4EAD2" stroke="#140C07" stroke-width="4.5"/>
    {''.join(chain)}
    {africa_frame(uid, bead="#D49A2A", bronze="#4D2D18")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#1C304E")


def gen_afr_osumare():
    uid = "aosum"
    defs = """
    <linearGradient id="ao-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#E5CCA0"/>
      <stop offset="55%" stop-color="#D4B27D"/>
      <stop offset="100%" stop-color="#22455A"/>
    </linearGradient>
    """
    # Rainbow Serpent Ouroboros coiled in a grand ring with mineral-pigment bands
    bands = ["#B63222", "#D98A26", "#E8C654", "#2E754E", "#214D78", "#B63222", "#D98A26", "#E8C654", "#2E754E", "#214D78", "#B63222", "#D98A26"]
    segs = []
    cx, cy, r = 480, 610, 245
    for i, col in enumerate(bands):
        a0 = -70 + i * (320 / len(bands))
        a1 = -70 + (i + 1.05) * (320 / len(bands))
        x0, y0 = polar(cx, cy, r, a0)
        x1, y1 = polar(cx, cy, r, a1)
        segs.append(f'<path d="M{x0:.1f},{y0:.1f} A{r},{r} 0 0 1 {x1:.1f},{y1:.1f}" fill="none" stroke="#1B120C" stroke-width="84" stroke-linecap="butt"/>')
        segs.append(f'<path d="M{x0:.1f},{y0:.1f} A{r},{r} 0 0 1 {x1:.1f},{y1:.1f}" fill="none" stroke="{col}" stroke-width="70" stroke-linecap="butt"/>')
        # Scale diamond accent
        xm, ym = polar(cx, cy, r, (a0 + a1) / 2)
        segs.append(f'<circle cx="{xm:.1f}" cy="{ym:.1f}" r="11" fill="#F5EBD6" stroke="#1B120C" stroke-width="2.5"/>')

    # Rain drops falling from top storm clouds into river below
    rain = []
    for rx in range(280, 690, 56):
        rain.append(f'<line x1="{rx}" y1="220" x2="{rx-18}" y2="330" stroke="#22455A" stroke-width="4" stroke-dasharray="14 12"/>')

    body = f"""
    <rect x="56" y="56" width="848" height="1168" fill="url(#ao-bg)"/>
    <rect x="56" y="56" width="848" height="1168" fill="url(#h45-{uid})"/>
    <!-- Sky Storm Clouds at top -->
    <path d="M 120,210 C 120,145 215,120 280,155 C 335,105 445,100 500,145
             C 565,100 675,110 720,160 C 790,135 845,170 845,220 L 120,220 Z"
          fill="#263B54" stroke="#18120C" stroke-width="5"/>
    {''.join(rain)}
    <!-- Swirling River Waters at bottom -->
    <path d="M 56,955 Q 260,895 480,955 Q 700,1015 904,955 L 904,1224 L 56,1224 Z"
          fill="#1B4258" stroke="#14100C" stroke-width="5"/>
    <path d="M 56,1045 Q 260,985 480,1045 Q 700,1105 904,1045 L 904,1224 L 56,1224 Z"
          fill="#143042" stroke="#D49A2A" stroke-width="3.5"/>
    <!-- Central Sun-Water Medallion inside the Serpent Ring -->
    <circle cx="480" cy="610" r="165" fill="#F2E2BE" stroke="#1B120C" stroke-width="5"/>
    <circle cx="480" cy="610" r="138" fill="#1E3A5C" stroke="#D49A2A" stroke-width="4"/>
    <polygon points="{star_points(480, 610, 110, 48, 12)}" fill="#D99B2A" stroke="#1B120C" stroke-width="3.5"/>
    <circle cx="480" cy="610" r="34" fill="#B63222" stroke="#1B120C" stroke-width="3.5"/>
    <!-- Rainbow Serpent Ouroboros Body -->
    {''.join(segs)}
    <!-- Serpent Head biting its golden tail at top-right -->
    <path d="M 480,322 L 568,358 L 535,412 L 455,392 Z" fill="#B63222" stroke="#1B120C" stroke-width="5.5" stroke-linejoin="round"/>
    <circle cx="515" cy="362" r="10" fill="#F5EBD6" stroke="#1B120C" stroke-width="3"/>
    <circle cx="515" cy="362" r="4.5" fill="#1B120C"/>
    <!-- Tail tip entering jaws -->
    <polygon points="410,365 468,350 458,388" fill="#E8C654" stroke="#1B120C" stroke-width="4"/>
    {africa_frame(uid, bead="#B63222", bronze="#263B54")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E5CCA0")


# ---------------------------------------------------------------------------
# 6. SET-INUIT — Cape Dorset Stonecut & Walrus-Ivory Scrimshaw Prints
# ---------------------------------------------------------------------------
def inuit_frame(uid):
    parts = [
        '<rect x="18" y="18" width="924" height="1244" fill="none" stroke="#1B2128" stroke-width="4.5"/>',
        '<rect x="44" y="44" width="872" height="1192" fill="none" stroke="#1B2128" stroke-width="3.5"/>',
    ]
    # Walrus-ivory scrimshaw harpoon-head chevrons & dot rhythm in margin
    for x in range(100, 870, 56):
        for y in (31, 1249):
            parts.append(f'<polygon points="{x-14},{y+5} {x},{y-7} {x+14},{y+5}" fill="#1B2128"/>')
            parts.append(f'<circle cx="{x+28}" cy="{y}" r="3.5" fill="#9C382A"/>')
    for y in range(105, 1185, 56):
        for x in (31, 929):
            parts.append(f'<polygon points="{x-5},{y-10} {x+6},{y} {x-5},{y+10}" fill="#1B2128"/>')
            parts.append(f'<circle cx="{x}" cy="{y+28}" r="3.5" fill="#2A4D69"/>')
    # Corner Ulu (Inuit crescent knife) stamps
    for cx, cy in ((31, 31), (929, 31), (31, 1249), (929, 1249)):
        parts.append(f'<rect x="{cx-14}" y="{cy-14}" width="28" height="28" fill="#EFE9DC" stroke="#1B2128" stroke-width="2.5"/>')
        parts.append(f'<path d="M{cx-9},{cy+4} A 10,10 0 0 0 {cx+9},{cy+4} Z" fill="#1B2128"/>')
    return "\n".join(parts)


def gen_inuit_tupilaq():
    uid = "itupi"
    defs = """
    <linearGradient id="it-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#EFE9DC"/>
      <stop offset="70%" stop-color="#E2DAC8"/>
      <stop offset="100%" stop-color="#CFC4AE"/>
    </linearGradient>
    """
    # Skeletal ribs carved in scrimshaw on the Tupilaq torso
    ribs = []
    for y in range(565, 765, 36):
        ribs.append(f'<path d="M 480,{y} C 430,{y-8} 395,{y+12} 388,{y+32}" fill="none" stroke="#EFE9DC" stroke-width="9" stroke-linecap="round"/>')
        ribs.append(f'<path d="M 480,{y} C 530,{y-8} 565,{y+12} 572,{y+32}" fill="none" stroke="#EFE9DC" stroke-width="9" stroke-linecap="round"/>')

    body = f"""
    <rect x="44" y="44" width="872" height="1192" fill="url(#it-bg)"/>
    <rect x="44" y="44" width="872" height="1192" fill="url(#stipple-{uid})"/>
    <!-- Swirling Cape Dorset Prussian-Blue Arctic Sea Vortex -->
    <circle cx="480" cy="610" r="345" fill="#2A4D69" stroke="#1B2128" stroke-width="6"/>
    <circle cx="480" cy="610" r="312" fill="none" stroke="#EFE9DC" stroke-width="10" stroke-dasharray="48 22"/>
    <circle cx="480" cy="610" r="270" fill="#1B2D3E" stroke="#EFE9DC" stroke-width="4"/>
    <circle cx="480" cy="610" r="270" fill="url(#h45-{uid})"/>
    <!-- Jagged drift-ice floes framing top & bottom -->
    <polygon points="75,215 245,155 340,255 150,295" fill="#F5F0E4" stroke="#1B2128" stroke-width="5"/>
    <polygon points="885,225 715,165 620,260 810,300" fill="#F5F0E4" stroke="#1B2128" stroke-width="5"/>
    <!-- Greenlandic Carved Bone Chimera (Tupilaq) Silhouette -->
    <path d="M 480,225 C 568,225 625,295 612,385 L 655,445 L 605,490
             C 645,565 655,680 618,795 L 695,865 L 610,905 L 555,845
             C 528,915 505,980 480,1045 C 455,980 432,915 405,845 L 350,905
             L 265,865 L 342,795 C 305,680 315,565 355,490 L 305,445
             L 348,385 C 335,295 392,225 480,225 Z"
          fill="#1B2128" stroke="#EFE9DC" stroke-width="6" stroke-linejoin="round"/>
    <!-- Scrimshaw spine & ribs -->
    <line x1="480" y1="520" x2="480" y2="835" stroke="#EFE9DC" stroke-width="11" stroke-linecap="round"/>
    {''.join(ribs)}
    <!-- Fierce carved eyes, nostrils & walrus tusks -->
    <ellipse cx="428" cy="340" rx="26" ry="18" fill="#EFE9DC"/>
    <circle cx="428" cy="340" r="8" fill="#9C382A"/>
    <ellipse cx="532" cy="340" rx="26" ry="18" fill="#EFE9DC"/>
    <circle cx="532" cy="340" r="8" fill="#9C382A"/>
    <!-- Curved ivory tusks -->
    <path d="M 422,425 C 412,485 392,520 375,542 C 415,522 442,485 452,430 Z" fill="#EFE9DC" stroke="#1B2128" stroke-width="3.5"/>
    <path d="M 538,425 C 548,485 568,520 585,542 C 545,522 518,485 508,430 Z" fill="#EFE9DC" stroke="#1B2128" stroke-width="3.5"/>
    <!-- Arctic wave crest at bottom -->
    <path d="M 44,1075 Q 190,1005 340,1075 Q 480,1135 620,1075 Q 770,1005 916,1075 L 916,1236 L 44,1236 Z"
          fill="#2A4D69" stroke="#1B2128" stroke-width="5"/>
    <path d="M 44,1135 Q 240,1075 480,1135 Q 720,1195 916,1135 L 916,1236 L 44,1236 Z"
          fill="#1B2128"/>
    {inuit_frame(uid)}
    """
    return svg_wrap(uid, defs, body, bg_fill="#EFE9DC")


def gen_inuit_igaluk():
    uid = "iigal"
    defs = """
    <linearGradient id="ii-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#142334"/>
      <stop offset="65%" stop-color="#23425E"/>
      <stop offset="100%" stop-color="#355D7A"/>
    </linearGradient>
    """
    stars = []
    for sx, sy in ((155, 175), (265, 130), (745, 155), (825, 255), (145, 355), (815, 425), (215, 520)):
        stars.append(f'<polygon points="{star_points(sx, sy, 14, 5, 4)}" fill="#EFE9DC"/>')

    # Sled dogs silhouetted pulling across the moonlit snow ridge
    dogs = []
    for dx, dy in ((565, 835), (655, 815), (745, 795)):
        dogs.append(f'<path d="M{dx},{dy} L{dx+46},{dy-10} L{dx+62},{dy-28} L{dx+54},{dy-4} L{dx+58},{dy+22} L{dx+44},{dy+22} L{dx+38},{dy+4} L{dx+12},{dy+10} L{dx+6},{dy+26} L{dx-8},{dy+26} L{dx},{dy} Z" fill="#1B2128"/>')

    body = f"""
    <rect x="44" y="44" width="872" height="1192" fill="url(#ii-sky)"/>
    <rect x="44" y="44" width="872" height="1192" fill="url(#hline-{uid})"/>
    {''.join(stars)}
    <!-- Luminous Full Moon Disk (Igaluk) in Cape Dorset stonecut cream -->
    <circle cx="465" cy="435" r="245" fill="#EFE9DC" stroke="#1B2128" stroke-width="6"/>
    <circle cx="465" cy="435" r="218" fill="none" stroke="#2A4D69" stroke-width="4" stroke-dasharray="22 14"/>
    <!-- Distant Sun-sister Malina crescent at upper right -->
    <circle cx="775" cy="215" r="46" fill="#C95036" stroke="#EFE9DC" stroke-width="4"/>
    <!-- Igaluk figure holding glowing ember-torch across moon disk -->
    <path d="M 380,625 L 420,455 C 435,385 500,385 518,455 L 550,625 Z" fill="#1B2128"/>
    <circle cx="468" cy="368" r="42" fill="#1B2128"/>
    <!-- Raised arm & glowing red-ochre ember torch -->
    <path d="M 505,465 L 610,365" stroke="#1B2128" stroke-width="24" stroke-linecap="round"/>
    <line x1="600" y1="395" x2="645" y2="295" stroke="#5A3722" stroke-width="14" stroke-linecap="round"/>
    <path d="M 645,295 C 618,248 648,200 668,180 C 686,215 696,265 645,295 Z" fill="#C9442A" stroke="#1B2128" stroke-width="4"/>
    <circle cx="662" cy="245" r="14" fill="#F4CC64"/>
    <!-- Swirling snowdrifts & dog-sled trace -->
    <path d="M 44,875 Q 320,765 585,845 Q 760,895 916,815 L 916,1236 L 44,1236 Z"
          fill="#EFE9DC" stroke="#1B2128" stroke-width="5"/>
    <path d="M 44,1025 Q 420,935 916,1045 L 916,1236 L 44,1236 Z"
          fill="#2A4D69" stroke="#1B2128" stroke-width="5"/>
    <!-- Sled & runners -->
    <path d="M 220,885 L 465,865 L 495,840 M 245,882 L 245,830 L 420,822 L 420,868"
          fill="none" stroke="#1B2128" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="465" y1="860" x2="765" y2="800" stroke="#1B2128" stroke-width="4.5"/>
    {''.join(dogs)}
    <!-- Tidal waves at bottom -->
    <path d="M 105,1135 Q 230,1085 355,1135 T 605,1135 T 855,1135" fill="none" stroke="#EFE9DC" stroke-width="7" stroke-linecap="round"/>
    {inuit_frame(uid)}
    """
    return svg_wrap(uid, defs, body, bg_fill="#EFE9DC")


def gen_inuit_bones():
    uid = "ibone"
    defs = """
    <linearGradient id="ib-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#EFE8D8"/>
      <stop offset="100%" stop-color="#D7CBB4"/>
    </linearGradient>
    <linearGradient id="ib-scap" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FAF5E8"/>
      <stop offset="65%" stop-color="#E5D7BC"/>
      <stop offset="100%" stop-color="#C5B18E"/>
    </linearGradient>
    """
    # Arctic directional compass lines behind the scapula bone
    compass = []
    for i in range(8):
        x2, y2 = polar(480, 525, 365, i * 45)
        compass.append(f'<line x1="480" y1="525" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#2A4D69" stroke-width="3" stroke-dasharray="14 10"/>')

    body = f"""
    <rect x="44" y="44" width="872" height="1192" fill="url(#ib-bg)"/>
    <rect x="44" y="44" width="872" height="1192" fill="url(#stipple-{uid})"/>
    <!-- Dark stonecut medallion behind the scapula -->
    <circle cx="480" cy="525" r="335" fill="#1C2733" stroke="#14191F" stroke-width="6"/>
    <circle cx="480" cy="525" r="306" fill="none" stroke="#EFE8D8" stroke-width="4" stroke-dasharray="16 12"/>
    {''.join(compass)}
    <!-- Caribou / Seal Scapula Bone for Scapulamancy -->
    <path d="M 480,825 C 442,825 425,795 432,750 L 442,665 C 350,625 255,475 245,325
             C 242,265 320,215 480,215 C 640,215 718,265 715,325
             C 705,475 610,625 518,665 L 528,750 C 535,795 518,825 480,825 Z"
          fill="url(#ib-scap)" stroke="#1B2128" stroke-width="7" stroke-linejoin="round"/>
    <path d="M 480,825 C 442,825 425,795 432,750 L 442,665 C 350,625 255,475 245,325
             C 242,265 320,215 480,215 C 640,215 718,265 715,325
             C 705,475 610,625 518,665 L 528,750 C 535,795 518,825 480,825 Z"
          fill="url(#h135-{uid})"/>
    <!-- Charred scorch mark & branching oracle heat-cracks -->
    <ellipse cx="480" cy="485" rx="68" ry="82" fill="#4A2E1E" opacity="0.45"/>
    <path d="M 480,520 L 452,445 L 385,375 L 325,355 M 452,445 L 440,340 L 465,270
             M 480,520 L 522,455 L 598,395 L 652,360 M 522,455 L 548,345 L 528,265
             M 480,520 L 480,635 M 480,520 L 405,545 M 480,520 L 560,555"
          fill="none" stroke="#1A120E" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
    <!-- Traditional Stone Qulliq (Seal-Oil Lamp) & Flame below -->
    <path d="M 275,980 Q 480,945 685,980 Q 655,1095 480,1095 Q 305,1095 275,980 Z"
          fill="#2B3238" stroke="#14181C" stroke-width="6"/>
    <!-- Glowing Qulliq wick flames -->
    <path d="M 385,965 C 378,925 398,895 405,875 C 416,900 428,935 412,965 Z" fill="#C9442A" stroke="#1B2128" stroke-width="3"/>
    <path d="M 462,960 C 455,905 475,862 480,838 C 495,872 512,920 496,960 Z" fill="#D97A26" stroke="#1B2128" stroke-width="3.5"/>
    <path d="M 548,965 C 542,925 562,895 568,875 C 580,900 592,935 576,965 Z" fill="#C9442A" stroke="#1B2128" stroke-width="3"/>
    <!-- Scrimshaw caribou & seal silhouettes flanking lower corners -->
    <path d="M 125,1120 C 165,1085 225,1095 265,1125 C 225,1145 165,1148 125,1120 Z" fill="#2A4D69" stroke="#1B2128" stroke-width="3.5"/>
    <path d="M 835,1120 C 795,1085 735,1095 695,1125 C 735,1145 795,1148 835,1120 Z" fill="#2A4D69" stroke="#1B2128" stroke-width="3.5"/>
    {inuit_frame(uid)}
    """
    return svg_wrap(uid, defs, body, bg_fill="#EFE8D8")


# ---------------------------------------------------------------------------
# 7. SET-MANTRA — Himalayan Sand Mandala, Lotus Chakra & Temple Plates
# ---------------------------------------------------------------------------
def mantra_frame(uid, outer="#9E251E", inner="#1E3A6D", gold="#D4A034"):
    parts = [
        '<rect x="16" y="16" width="928" height="1248" fill="none" stroke="#1C120C" stroke-width="5"/>',
        f'<rect x="26" y="26" width="908" height="1228" fill="none" stroke="{outer}" stroke-width="20"/>',
        f'<rect x="44" y="44" width="872" height="1192" fill="none" stroke="{gold}" stroke-width="5"/>',
        f'<rect x="54" y="54" width="852" height="1172" fill="none" stroke="{inner}" stroke-width="6"/>',
        '<rect x="64" y="64" width="832" height="1152" fill="none" stroke="#1C120C" stroke-width="3"/>',
    ]
    # Gold lotus-petal scalloped dots along outer crimson brocade
    for x in range(88, 880, 44):
        for y in (26, 1254):
            parts.append(f'<circle cx="{x}" cy="{y}" r="5.5" fill="{gold}"/>')
    for y in range(88, 1200, 44):
        for x in (26, 934):
            parts.append(f'<circle cx="{x}" cy="{y}" r="5.5" fill="{gold}"/>')
    # 4 corner golden dorje (vajra) rosettes
    for cx, cy in ((45, 45), (915, 45), (45, 1235), (915, 1235)):
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="26" fill="{inner}" stroke="{gold}" stroke-width="4"/>')
        parts.append(f'<polygon points="{star_points(cx, cy, 17, 7, 8)}" fill="{gold}"/>')
    return "\n".join(parts)


def gen_india_cakrasamvara():
    uid = "icakr"
    defs = """
    <linearGradient id="ic-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#192F59"/>
      <stop offset="50%" stop-color="#223D6E"/>
      <stop offset="100%" stop-color="#152546"/>
    </linearGradient>
    <radialGradient id="ic-gold" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FFF2B8"/>
      <stop offset="55%" stop-color="#D9A032"/>
      <stop offset="100%" stop-color="#8C5B14"/>
    </radialGradient>
    """
    # Flaming wisdom aureole ring (32 flames)
    flames = []
    for i in range(32):
        a = i * 11.25
        flames.append(f'<path d="{petal_path(480, 620, 355 if i%2==0 else 320, 26, a)}" fill="{"#D46024" if i%2==0 else "#E6B038"}" stroke="#1C100A" stroke-width="2.5"/>')

    # 8-petal crimson lotus at center
    lotus = []
    for i in range(8):
        lotus.append(f'<path d="{petal_path(480, 620, 195, 58, i * 45)}" fill="#A82820" stroke="#F4D378" stroke-width="3.5"/>')

    # Four T-shaped mandala palace gates (N, E, S, W)
    gates = []
    for deg, col in ((0, "#2B6A4F"), (90, "#A82820"), (180, "#D9A032"), (270, "#1E3A6D")):
        gates.append(f"""
        <g transform="rotate({deg} 480 620)">
          <rect x="442" y="340" width="76" height="58" fill="{col}" stroke="#1C120C" stroke-width="4"/>
          <rect x="415" y="315" width="130" height="30" fill="#D9A032" stroke="#1C120C" stroke-width="4"/>
        </g>""")

    body = f"""
    <rect x="64" y="64" width="832" height="1152" fill="url(#ic-bg)"/>
    <rect x="64" y="64" width="832" height="1152" fill="url(#stipple-{uid})"/>
    <!-- Flaming Wisdom Outer Ring -->
    {''.join(flames)}
    <circle cx="480" cy="620" r="308" fill="#1C3058" stroke="#E6B038" stroke-width="6"/>
    <!-- Four-Gated Square Mandala Sanctuary -->
    <rect x="260" y="400" width="440" height="440" fill="#EBD7AE" stroke="#1C120C" stroke-width="6"/>
    <polygon points="260,400 700,400 480,620" fill="#2B6A4F" opacity="0.88"/>
    <polygon points="700,400 700,840 480,620" fill="#A82820" opacity="0.88"/>
    <polygon points="700,840 260,840 480,620" fill="#D9A032" opacity="0.88"/>
    <polygon points="260,840 260,400 480,620" fill="#1E3A6D" opacity="0.88"/>
    <rect x="260" y="400" width="440" height="440" fill="none" stroke="#F4D378" stroke-width="5"/>
    {''.join(gates)}
    <!-- Central 8-Petal Crimson Lotus -->
    <circle cx="480" cy="620" r="198" fill="#1C120C"/>
    {''.join(lotus)}
    <circle cx="480" cy="620" r="105" fill="#1E3A6D" stroke="#F4D378" stroke-width="5"/>
    <!-- Crossed Golden Vajra (Method) & Silver Ghanta Bell (Wisdom) -->
    <!-- Vajra (diagonal) -->
    <g transform="rotate(-45 480 620)">
      <path d="M 480,455 C 512,485 512,535 480,575 C 448,535 448,485 480,455 Z" fill="url(#ic-gold)" stroke="#1C120C" stroke-width="4"/>
      <path d="M 480,785 C 512,755 512,705 480,665 C 448,705 448,755 480,785 Z" fill="url(#ic-gold)" stroke="#1C120C" stroke-width="4"/>
      <line x1="480" y1="455" x2="480" y2="785" stroke="#1C120C" stroke-width="6"/>
      <circle cx="480" cy="620" r="24" fill="#FFF2B8" stroke="#1C120C" stroke-width="4"/>
    </g>
    <!-- Ghanta Ritual Bell (diagonal /) -->
    <g transform="rotate(45 480 620)">
      <path d="M 435,730 L 456,635 L 504,635 L 525,730 Z" fill="#DFE6EC" stroke="#1C120C" stroke-width="4.5"/>
      <ellipse cx="480" cy="730" rx="46" ry="14" fill="#B5C2CC" stroke="#1C120C" stroke-width="4"/>
      <rect x="468" y="545" width="24" height="92" fill="url(#ic-gold)" stroke="#1C120C" stroke-width="4"/>
      <path d="M 480,475 C 504,500 504,532 480,552 C 456,532 456,500 480,475 Z" fill="url(#ic-gold)" stroke="#1C120C" stroke-width="4"/>
    </g>
    <!-- Tibetan Cloud Scrolls top & bottom -->
    <path d="M 160,155 Q 240,105 320,155 Q 400,115 480,155 Q 560,115 640,155 Q 720,105 800,155"
          fill="none" stroke="#F4D378" stroke-width="8" stroke-linecap="round"/>
    <path d="M 180,1105 Q 330,1045 480,1095 Q 630,1045 780,1105"
          fill="none" stroke="#F4D378" stroke-width="8" stroke-linecap="round"/>
    {mantra_frame(uid, outer="#9E251E", inner="#1E3A6D", gold="#D4A034")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#192F59")


def gen_india_five_buddhas():
    uid = "ifive"
    defs = """
    <linearGradient id="if-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#EED9AF"/>
      <stop offset="100%" stop-color="#D2B078"/>
    </linearGradient>
    """
    # Four cardinal Buddha medallions around central White/Gold Vairocana
    medallions = [
        # (cx, cy, bg_col, emblem)
        (480, 275, "#2B6A4F", "cross"),   # North: Amoghasiddhi (Emerald green, crossed vajra)
        (735, 625, "#1E3A6D", "vajra"),   # East: Aksobhya (Lapis blue, vajra)
        (480, 975, "#D9A032", "jewel"),   # South: Ratnasambhava (Gold, wish-fulfilling jewel)
        (225, 625, "#A82820", "lotus"),   # West: Amitabha (Ruby red, lotus)
    ]
    med_svg = []
    for cx, cy, col, kind in medallions:
        # 8 outer petals
        for i in range(8):
            med_svg.append(f'<path d="{petal_path(cx, cy, 134, 34, i * 45)}" fill="{col}" stroke="#1C120C" stroke-width="3"/>')
        med_svg.append(f'<circle cx="{cx}" cy="{cy}" r="96" fill="{col}" stroke="#F4D378" stroke-width="5"/>')
        med_svg.append(f'<circle cx="{cx}" cy="{cy}" r="76" fill="#F5E9CE" stroke="#1C120C" stroke-width="3.5"/>')
        if kind == "cross":
            med_svg.append(f'<line x1="{cx-46}" y1="{cy}" x2="{cx+46}" y2="{cy}" stroke="#2B6A4F" stroke-width="14" stroke-linecap="round"/>')
            med_svg.append(f'<line x1="{cx}" y1="{cy-46}" x2="{cx}" y2="{cy+46}" stroke="#2B6A4F" stroke-width="14" stroke-linecap="round"/>')
            med_svg.append(f'<circle cx="{cx}" cy="{cy}" r="16" fill="#D9A032" stroke="#1C120C" stroke-width="3"/>')
        elif kind == "vajra":
            med_svg.append(f'<path d="M{cx},{cy-52} C{cx+28},{cy-24} {cx+28},{cy+24} {cx},{cy+52} C{cx-28},{cy+24} {cx-28},{cy-24} {cx},{cy-52} Z" fill="#1E3A6D" stroke="#1C120C" stroke-width="3.5"/>')
            med_svg.append(f'<circle cx="{cx}" cy="{cy}" r="14" fill="#F4D378" stroke="#1C120C" stroke-width="3"/>')
        elif kind == "jewel":
            med_svg.append(f'<polygon points="{cx},{cy-50} {cx+42},{cy+12} {cx},{cy+48} {cx-42},{cy+12}" fill="#D9A032" stroke="#1C120C" stroke-width="4"/>')
            med_svg.append(f'<circle cx="{cx}" cy="{cy+6}" r="14" fill="#FFF3C0"/>')
        elif kind == "lotus":
            for a in (-90, -135, -45, -165, -15):
                med_svg.append(f'<path d="{petal_path(cx, cy+26, 66, 20, a)}" fill="#A82820" stroke="#1C120C" stroke-width="2.5"/>')

    # Central Dharmacakra 8 spokes
    spokes = []
    for i in range(8):
        x2, y2 = polar(480, 625, 86, i * 45)
        spokes.append(f'<line x1="480" y1="625" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#C88E24" stroke-width="8"/>')

    body = f"""
    <rect x="64" y="64" width="832" height="1152" fill="url(#if-bg)"/>
    <rect x="64" y="64" width="832" height="1152" fill="url(#xhatch-{uid})"/>
    <!-- Diamond Realm Cosmic Geometry Grid -->
    <rect x="145" y="190" width="670" height="870" fill="#233754" stroke="#1C120C" stroke-width="6"/>
    <polygon points="480,190 815,625 480,1060 145,625" fill="#7D241C" stroke="#D9A032" stroke-width="5"/>
    <line x1="480" y1="190" x2="480" y2="1060" stroke="#F4D378" stroke-width="5"/>
    <line x1="145" y1="625" x2="815" y2="625" stroke="#F4D378" stroke-width="5"/>
    <!-- 4 Cardinal Tathagata Medallions -->
    {''.join(med_svg)}
    <!-- Central White/Gold Vairocana Medallion & 8-Spoked Dharmacakra -->
    <circle cx="480" cy="625" r="142" fill="#D9A032" stroke="#1C120C" stroke-width="6"/>
    <circle cx="480" cy="625" r="120" fill="#FAF4E4" stroke="#1C120C" stroke-width="4.5"/>
    {''.join(spokes)}
    <circle cx="480" cy="625" r="88" fill="none" stroke="#C88E24" stroke-width="14"/>
    <circle cx="480" cy="625" r="88" fill="none" stroke="#1C120C" stroke-width="3.5"/>
    <circle cx="480" cy="625" r="28" fill="#A82820" stroke="#1C120C" stroke-width="4"/>
    <circle cx="480" cy="625" r="10" fill="#FAF4E4"/>
    {mantra_frame(uid, outer="#1E3A6D", inner="#9E251E", gold="#D4A034")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#EED9AF")


def gen_india_shiva():
    uid = "ishiv"
    defs = """
    <linearGradient id="is-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#EAD4A8"/>
      <stop offset="100%" stop-color="#CFA972"/>
    </linearGradient>
    <radialGradient id="is-halo" cx="50%" cy="46%" r="52%">
      <stop offset="0%" stop-color="#F7DF9C"/>
      <stop offset="52%" stop-color="#C96426"/>
      <stop offset="100%" stop-color="#3E1614"/>
    </radialGradient>
    """
    # Chola Prabhāmaṇḍala ring of 24 cosmic flames
    ring_flames = []
    for i in range(24):
        a = i * 15
        fx, fy = polar(480, 565, 308, a)
        ring_flames.append(f'<path d="{petal_path(fx, fy, 56, 20, a)}" fill="#D96B24" stroke="#1C100B" stroke-width="3"/>')

    # Lush overlapping lotus pedestal petals
    ped_petals = []
    for i in range(9):
        px = 240 + i * 60
        ped_petals.append(f'<path d="M{px-36},1042 Q{px-42},955 {px},915 Q{px+42},955 {px+36},1042 Z" fill="{"#C94B56" if i%2==0 else "#E07A82"}" stroke="#1C100B" stroke-width="3.5"/>')

    body = f"""
    <rect x="64" y="64" width="832" height="1152" fill="url(#is-bg)"/>
    <rect x="64" y="64" width="832" height="1152" fill="url(#h45-{uid})"/>
    <!-- Dark Shaiva Temple Niche -->
    <path d="M 118,1130 L 118,450 A 362,320 0 0 1 842,450 L 842,1130 Z"
          fill="#26181A" stroke="#1C100B" stroke-width="6"/>
    <path d="M 138,1112 L 138,458 A 342,300 0 0 1 822,458 L 822,1112 Z"
          fill="url(#is-halo)" stroke="#D9A032" stroke-width="4.5"/>
    <!-- Cosmic Fire Ring (Prabhamandala) -->
    {''.join(ring_flames)}
    <circle cx="480" cy="565" r="306" fill="none" stroke="#D9A032" stroke-width="18"/>
    <circle cx="480" cy="565" r="306" fill="none" stroke="#1C100B" stroke-width="4.5"/>
    <circle cx="480" cy="565" r="286" fill="#1E283B" stroke="#1C100B" stroke-width="4"/>
    <circle cx="480" cy="565" r="286" fill="url(#xhatch-{uid})"/>
    <!-- Silver Crescent Moon crowning behind the Trident -->
    <path d="M 385,320 A 102,102 0 1 0 575,320 A 84,78 0 1 1 385,320 Z"
          fill="#F4F0E4" stroke="#1C100B" stroke-width="4.5"/>
    <!-- Iconic Upright Trishula (Three-Pronged Trident) -->
    <rect x="467" y="255" width="26" height="720" fill="#E6B84C" stroke="#1C100B" stroke-width="5"/>
    <!-- Central spear blade -->
    <polygon points="480,165 516,305 480,340 444,305" fill="#F2D27A" stroke="#1C100B" stroke-width="5"/>
    <!-- Curved outer prongs -->
    <path d="M 480,465 C 385,465 340,395 345,285 C 365,355 405,405 468,415 Z"
          fill="#E6B84C" stroke="#1C100B" stroke-width="5" stroke-linejoin="round"/>
    <path d="M 480,465 C 575,465 620,395 615,285 C 595,355 555,405 492,415 Z"
          fill="#E6B84C" stroke="#1C100B" stroke-width="5" stroke-linejoin="round"/>
    <!-- Damaru Hourglass Drum tied to shaft -->
    <polygon points="415,525 545,525 495,585 545,645 415,645 465,585"
             fill="#A82820" stroke="#1C100B" stroke-width="5" stroke-linejoin="round"/>
    <line x1="415" y1="525" x2="545" y2="525" stroke="#F4E4B8" stroke-width="7"/>
    <line x1="415" y1="645" x2="545" y2="645" stroke="#F4E4B8" stroke-width="7"/>
    <!-- Hooded Cobra Vasuki coiled around the lower shaft -->
    <path d="M 480,865 C 390,825 570,765 480,715 C 405,675 370,635 375,585"
          fill="none" stroke="#2D6A4F" stroke-width="24" stroke-linecap="round"/>
    <path d="M 480,865 C 390,825 570,765 480,715 C 405,675 370,635 375,585"
          fill="none" stroke="#1C100B" stroke-width="4.5" stroke-linecap="round"/>
    <ellipse cx="375" cy="565" rx="34" ry="44" fill="#2D6A4F" stroke="#1C100B" stroke-width="4.5"/>
    <circle cx="364" cy="555" r="5" fill="#F4D378"/>
    <circle cx="386" cy="555" r="5" fill="#F4D378"/>
    <!-- Third Eye & Tripundra Ash-Stripes Emblem -->
    <rect x="425" y="458" width="110" height="44" rx="14" fill="#F4F0E4" stroke="#1C100B" stroke-width="4"/>
    <line x1="438" y1="470" x2="522" y2="470" stroke="#1C100B" stroke-width="3"/>
    <line x1="438" y1="490" x2="522" y2="490" stroke="#1C100B" stroke-width="3"/>
    <ellipse cx="480" cy="480" rx="10" ry="18" fill="#A82820" stroke="#1C100B" stroke-width="2.5"/>
    <!-- Lotus Pedestal -->
    {''.join(ped_petals)}
    <rect x="200" y="1038" width="560" height="48" rx="8" fill="#8C5428" stroke="#1C100B" stroke-width="5"/>
    {mantra_frame(uid, outer="#A82820", inner="#26181A", gold="#D9A032")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#EAD4A8")


# ---------------------------------------------------------------------------
# 8. SET-POLYNESIA — Tapa Barkcloth, Tatau Motifs & Pounamu Carving
# ---------------------------------------------------------------------------
def poly_frame(uid, red="#9E3422", ink="#221A14"):
    parts = [
        '<rect x="16" y="16" width="928" height="1248" fill="none" stroke="#221A14" stroke-width="5"/>',
        '<rect x="54" y="54" width="852" height="1172" fill="none" stroke="#221A14" stroke-width="4.5"/>',
        f'<rect x="62" y="62" width="836" height="1156" fill="none" stroke="{red}" stroke-width="3.5"/>',
    ]
    # Niho mano (shark-tooth triangles) along top & bottom
    for x in range(74, 880, 34):
        parts.append(f'<polygon points="{x},54 {x+17},20 {x+34},54" fill="{red if (x//34)%2==0 else ink}" stroke="{ink}" stroke-width="2"/>')
        parts.append(f'<polygon points="{x},1226 {x+17},1260 {x+34},1226" fill="{red if (x//34)%2==0 else ink}" stroke="{ink}" stroke-width="2"/>')
    # Tatau diamond bands along left & right
    for y in range(86, 1200, 40):
        for x in (35, 925):
            parts.append(f'<polygon points="{x},{y-16} {x+14},{y} {x},{y+16} {x-14},{y}" fill="{ink}"/>')
            parts.append(f'<polygon points="{x},{y-8} {x+7},{y} {x},{y+8} {x-7},{y}" fill="{red}"/>')
    # Corner koru spiral medallions
    for cx, cy in ((35, 35), (925, 35), (35, 1245), (925, 1245)):
        parts.append(f'<rect x="{cx-20}" y="{cy-20}" width="40" height="40" fill="{ink}"/>')
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="11" fill="#E6CE9E"/>')
        parts.append(f'<circle cx="{cx}" cy="{cy}" r="4.5" fill="{red}"/>')
    return "\n".join(parts)


def gen_poly_canoe():
    uid = "pcano"
    defs = """
    <linearGradient id="pc-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1D3E54"/>
      <stop offset="52%" stop-color="#3B6D7D"/>
      <stop offset="56%" stop-color="#E6CE9E"/>
      <stop offset="100%" stop-color="#C8A26A"/>
    </linearGradient>
    """
    # Star-compass & Southern Cross in Pacific night sky
    stars = []
    for sx, sy, sr in ((480, 155, 22), (480, 315, 18), (410, 225, 16), (555, 235, 16), (220, 210, 13), (745, 200, 13), (315, 145, 10), (655, 145, 10)):
        stars.append(f'<polygon points="{star_points(sx, sy, sr, sr*0.38, 4)}" fill="#F6E5B8"/>')

    # Tapa-style rhythmic ocean swells at bottom (strictly clipped inside frame x=62..898)
    waves = []
    for row, (y0, col) in enumerate(((885, "#1C485C"), (965, "#153647"), (1055, "#102836"))):
        d = f"M 62,{y0}"
        for x in range(62, 898, 104):
            nx = min(x + 104, 898)
            d += f" Q {(x+nx)/2:.1f},{y0-40} {nx},{y0}"
        d += " L 898,1218 L 62,1218 Z"
        waves.append(f'<path d="{d}" fill="{col}" stroke="#1C140E" stroke-width="4"/>')
        waves.append(f'<path d="{d}" fill="url(#hline-{uid})"/>')

    body = f"""
    <rect x="62" y="62" width="836" height="1156" fill="url(#pc-bg)"/>
    <rect x="62" y="62" width="836" height="1156" fill="url(#stipple-{uid})"/>
    <!-- Star Compass Horizon Arc -->
    <circle cx="480" cy="480" r="355" fill="none" stroke="#F0D8A2" stroke-width="3.5" stroke-dasharray="16 12"/>
    {''.join(stars)}
    <!-- Soaring Frigatebird ('Iwa) guiding the canoe -->
    <path d="M 625,295 C 675,255 725,265 765,285 C 725,285 695,305 685,325 C 665,305 645,298 625,295 Z"
          fill="#221A14"/>
    <!-- Double-Hulled Voyaging Canoe (Wa'a Kaulua) -->
    <!-- Tall Pandanus Crab-Claw Sail (La) with woven tapa stripes -->
    <path d="M 415,795 C 375,585 415,375 565,255 C 585,435 615,595 725,735 C 605,765 510,780 415,795 Z"
          fill="#EFE0BE" stroke="#221A14" stroke-width="6" stroke-linejoin="round"/>
    <path d="M 415,795 C 375,585 415,375 565,255 C 585,435 615,595 725,735 C 605,765 510,780 415,795 Z"
          fill="url(#h45-{uid})"/>
    <!-- Red tapa chevron band on sail -->
    <path d="M 422,575 L 625,525 L 650,575 L 415,625 Z" fill="#9E3422" stroke="#221A14" stroke-width="4"/>
    <!-- Mast & boom -->
    <line x1="415" y1="815" x2="565" y2="250" stroke="#3B2516" stroke-width="11" stroke-linecap="round"/>
    <line x1="415" y1="805" x2="732" y2="735" stroke="#3B2516" stroke-width="9" stroke-linecap="round"/>
    <!-- Twin lashed wooden hulls -->
    <path d="M 155,785 C 245,875 685,885 805,765 C 765,865 655,915 480,915 C 305,915 195,865 155,785 Z"
          fill="#5E351C" stroke="#1E140E" stroke-width="6"/>
    <path d="M 215,825 L 745,825" stroke="#D9A84E" stroke-width="6" stroke-dasharray="18 10"/>
    <!-- Ocean swells -->
    {''.join(waves)}
    {poly_frame(uid)}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E6CE9E")


def gen_poly_tangaroa():
    uid = "ptang"
    defs = """
    <linearGradient id="pt-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#E6CE9E"/>
      <stop offset="100%" stop-color="#C5A068"/>
    </linearGradient>
    <linearGradient id="pt-jade" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#4B9474"/>
      <stop offset="55%" stop-color="#2B6B50"/>
      <stop offset="100%" stop-color="#184232"/>
    </linearGradient>
    """
    # Twin carved Matau (fishhooks) flanking Tangaroa
    hooks = []
    for side in (-1, 1):
        hx = 480 + side * 275
        hooks.append(f"""
        <path d="M {hx},410 L {hx},710 C {hx},{785} {hx-side*75},{795} {hx-side*75},{715}
                 C {hx-side*75},{665} {hx-side*35},{655} {hx-side*35},{695}"
              fill="none" stroke="#1C485C" stroke-width="26" stroke-linecap="round"/>
        <path d="M {hx},410 L {hx},710 C {hx},{785} {hx-side*75},{795} {hx-side*75},{715}
                 C {hx-side*75},{665} {hx-side*35},{655} {hx-side*35},{695}"
              fill="none" stroke="#EFE2C2" stroke-width="8" stroke-linecap="round"/>
        """)

    body = f"""
    <rect x="62" y="62" width="836" height="1156" fill="url(#pt-bg)"/>
    <rect x="62" y="62" width="836" height="1156" fill="url(#xhatch-{uid})"/>
    <!-- Deep Pacific Indigo Medallion -->
    <rect x="115" y="125" width="730" height="995" rx="36" fill="#1C485C" stroke="#221A14" stroke-width="6"/>
    <rect x="138" y="148" width="684" height="949" rx="26" fill="none" stroke="#E6CE9E" stroke-width="4" stroke-dasharray="18 10"/>
    {''.join(hooks)}
    <!-- Carved Pounamu Jade Ocean Deity (Tangaroa Tiki) -->
    <path d="M 480,195 C 585,195 635,285 620,415 C 645,485 655,615 625,745
             L 660,855 L 555,905 L 535,825 L 425,825 L 405,905 L 300,855
             L 335,745 C 305,615 315,485 340,415 C 325,285 375,195 480,195 Z"
          fill="url(#pt-jade)" stroke="#141C18" stroke-width="7" stroke-linejoin="round"/>
    <!-- Paua-shell gleaming eyes -->
    <ellipse cx="415" cy="340" rx="44" ry="28" fill="#82D4C8" stroke="#141C18" stroke-width="5"/>
    <circle cx="415" cy="340" r="13" fill="#141C18"/>
    <ellipse cx="545" cy="340" rx="44" ry="28" fill="#82D4C8" stroke="#141C18" stroke-width="5"/>
    <circle cx="545" cy="340" r="13" fill="#141C18"/>
    <!-- Traditional Figure-8 Carved Tiki Mouth & Tongue -->
    <path d="M 382,455 C 382,415 445,415 480,445 C 515,415 578,415 578,455
             C 578,505 520,515 480,492 C 440,515 382,505 382,455 Z"
          fill="#9E3422" stroke="#141C18" stroke-width="5"/>
    <path d="M 452,475 L 508,475 L 480,552 Z" fill="#E6CE9E" stroke="#141C18" stroke-width="4"/>
    <!-- Koru ocean-spiral carvings on torso -->
    <circle cx="425" cy="655" r="46" fill="none" stroke="#E6CE9E" stroke-width="8"/>
    <circle cx="425" cy="655" r="22" fill="none" stroke="#E6CE9E" stroke-width="6"/>
    <circle cx="535" cy="655" r="46" fill="none" stroke="#E6CE9E" stroke-width="8"/>
    <circle cx="535" cy="655" r="22" fill="none" stroke="#E6CE9E" stroke-width="6"/>
    <!-- Stylized leaping ocean fish at bottom -->
    <path d="M 245,995 Q 355,935 455,995 Q 355,1055 245,995 Z" fill="#E6CE9E" stroke="#141C18" stroke-width="4"/>
    <path d="M 715,995 Q 605,935 505,995 Q 605,1055 715,995 Z" fill="#E6CE9E" stroke="#141C18" stroke-width="4"/>
    {poly_frame(uid, red="#2B6B50", ink="#221A14")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E6CE9E")


def gen_poly_pele():
    uid = "ppele"
    defs = """
    <linearGradient id="pp-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#321814"/>
      <stop offset="48%" stop-color="#8C2618"/>
      <stop offset="100%" stop-color="#E58B28"/>
    </linearGradient>
    <linearGradient id="pp-lava" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFF2A8"/>
      <stop offset="45%" stop-color="#F28522"/>
      <stop offset="100%" stop-color="#B02418"/>
    </linearGradient>
    """
    # Streaming golden filaments of Pele's Hair (Lauoho o Pele) arcing across sky
    hairs = []
    for i in range(9):
        cx = 160 + i * 80
        hairs.append(f'<path d="M 480,535 Q {cx},245 {120 + i*92},115" fill="none" stroke="#F4CA5A" stroke-width="4.5" opacity="0.82"/>')

    # Obsidian Pele's Tears framing lower crest
    tears = []
    for tx in (200, 320, 640, 760):
        tears.append(f'<path d="M{tx},1045 C{tx-18},1090 {tx-24},1130 {tx},1145 C{tx+24},1130 {tx+18},1090 {tx},1045 Z" fill="#1C191A" stroke="#F4CA5A" stroke-width="3.5"/>')

    body = f"""
    <rect x="62" y="62" width="836" height="1156" fill="url(#pp-sky)"/>
    <rect x="62" y="62" width="836" height="1156" fill="url(#h45-{uid})"/>
    <!-- Pele's Hair golden volcanic glass filaments -->
    {''.join(hairs)}
    <!-- Blazing Volcanic Sun / Caldera Plume -->
    <circle cx="480" cy="445" r="195" fill="url(#pp-lava)" stroke="#1E110C" stroke-width="5"/>
    <circle cx="480" cy="445" r="155" fill="none" stroke="#1E110C" stroke-width="4" stroke-dasharray="16 12"/>
    <!-- Basalt Kilauea Volcano Silhouette -->
    <polygon points="62,1025 325,535 415,575 545,575 635,535 898,1025"
             fill="#241C1A" stroke="#140D0B" stroke-width="6" stroke-linejoin="round"/>
    <polygon points="62,1025 325,535 415,575 545,575 635,535 898,1025"
             fill="url(#xhatch-{uid})"/>
    <!-- Glowing Lava Rivers plunging down the caldera slopes -->
    <path d="M 425,575 C 405,715 315,795 285,1025 L 365,1025 C 390,825 455,735 470,575 Z"
          fill="url(#pp-lava)" stroke="#1E110C" stroke-width="4"/>
    <path d="M 535,575 C 555,715 645,795 675,1025 L 595,1025 C 570,825 505,735 490,575 Z"
          fill="url(#pp-lava)" stroke="#1E110C" stroke-width="4"/>
    <path d="M 465,575 L 495,575 L 525,1025 L 435,1025 Z"
          fill="url(#pp-lava)" stroke="#1E110C" stroke-width="4"/>
    <!-- Steaming Dark Pacific Surf at bottom -->
    <path d="M 62,1015 Q 270,965 480,1015 Q 690,1065 898,1015 L 898,1218 L 62,1218 Z"
          fill="#1B3C4E" stroke="#140D0B" stroke-width="5"/>
    <!-- Pele's Tears obsidian droplets -->
    {''.join(tears)}
    {poly_frame(uid, red="#9E3422", ink="#221A14")}
    """
    return svg_wrap(uid, defs, body, bg_fill="#E6CE9E")


# ---------------------------------------------------------------------------
# Card Registry & Manifest Metadata (24 Cards, v: 4)
# ---------------------------------------------------------------------------
CARDS = [
    # set-celtic
    ("celt-balor", gen_celt_balor, "巴罗尔（Balor）独眼毁灭之光海岛写本图版", "Batch 23 Archival Studio · Insular Illuminated & La Tène Plate"),
    ("celt-cuchulainn", gen_celt_cuchulainn, "库丘林（Cú Chulainn）棘矛猎犬盾海岛写本图版", "Batch 23 Archival Studio · Insular Illuminated & La Tène Plate"),
    ("celt-brigid", gen_celt_brigid, "布里吉德（Brigid）圣火灯芯草十字写本图版", "Batch 23 Archival Studio · Insular Illuminated & La Tène Plate"),
    # set-ogham
    ("ogam-beith", gen_ogam_beith, "桦（Beith）欧甘立石右向单刻划碑拓图版", "Batch 23 Archival Studio · Megalithic Ogham Stonecut Plate"),
    ("ogam-dair", gen_ogam_dair, "橡（Dair）欧甘立石左向双刻划碑拓图版", "Batch 23 Archival Studio · Megalithic Ogham Stonecut Plate"),
    ("ogam-ruis", gen_ogam_ruis, "接骨木（Ruis）欧甘立石五斜划贯干碑拓图版", "Batch 23 Archival Studio · Megalithic Ogham Stonecut Plate"),
    # set-slavic
    ("slav-baba-yaga", gen_slav_baba_yaga, "巴巴·雅加（Баба-Яга）鸡足木屋比利宾木版画", "Batch 23 Archival Studio · Bilibin Folklore Woodblock Plate"),
    ("slav-needle", gen_slav_needle, "不死的针（игла）金卵铁箱斯拉夫民俗木版画", "Batch 23 Archival Studio · Bilibin Folklore Woodblock Plate"),
    ("slav-rod", gen_slav_rod, "罗得（Род）族系生命树与日轮民俗木版画", "Batch 23 Archival Studio · Bilibin Folklore Woodblock Plate"),
    # set-mesoamerica
    ("meso-itzamna", gen_meso_itzamna, "伊察姆纳（Itzamná）天鳄星带与玛雅抄本图版", "Batch 23 Archival Studio · Amate Codex & Limestone Relief Plate"),
    ("meso-ahau", gen_meso_ahau, "阿豪（Ajaw）玛雅第二十日太阳王徽石雕图版", "Batch 23 Archival Studio · Amate Codex & Limestone Relief Plate"),
    ("meso-tezcatlipoca", gen_meso_tezcatlipoca, "特斯卡特利波卡（Tezcatlipoca）烟镜与黑曜剑抄本图版", "Batch 23 Archival Studio · Amate Codex & Limestone Relief Plate"),
    # set-africa
    ("afr-eshu", gen_afr_eshu, "埃舒（Èṣù）红黑双色帽与十字路口贝宁铜版图版", "Batch 23 Archival Studio · Yoruba & Benin Archival Plate"),
    ("afr-ifa", gen_afr_ifa, "伊法占卜（Ifá）木雕占盘与占链约鲁巴图版", "Batch 23 Archival Studio · Yoruba & Benin Archival Plate"),
    ("afr-osumare", gen_afr_osumare, "奥舒马雷（Òṣùmàrè）衔尾彩虹巨蛇贝宁图版", "Batch 23 Archival Studio · Yoruba & Benin Archival Plate"),
    # set-inuit
    ("inuit-tupilaq", gen_inuit_tupilaq, "图皮拉克（Tupilaq）格陵兰骨雕海怪多塞特石版画", "Batch 23 Archival Studio · Cape Dorset Stonecut & Scrimshaw Plate"),
    ("inuit-igaluk", gen_inuit_igaluk, "伊加卢克（Igaluk）执炬月神与雪橇多塞特石版画", "Batch 23 Archival Studio · Cape Dorset Stonecut & Scrimshaw Plate"),
    ("inuit-bones", gen_inuit_bones, "骨占（Scapulamancy）灼骨裂纹与石灯象牙版画", "Batch 23 Archival Studio · Cape Dorset Stonecut & Scrimshaw Plate"),
    # set-mantra
    ("india-cakrasamvara", gen_india_cakrasamvara, "胜乐金刚（Cakrasaṃvara）坛城杵铃双运唐卡图版", "Batch 23 Archival Studio · Himalayan Mandala & Temple Plate"),
    ("india-five-buddhas", gen_india_five_buddhas, "五方佛（Pañca-Tathāgata）金刚界五智曼荼罗图版", "Batch 23 Archival Studio · Himalayan Mandala & Temple Plate"),
    ("india-shiva", gen_india_shiva, "湿婆（Śiva）火环三叉戟与蛇鼓神庙图版", "Batch 23 Archival Studio · Himalayan Mandala & Temple Plate"),
    # set-polynesia
    ("poly-canoe", gen_poly_canoe, "远航独木舟（Waʻa）星盘双体舟树皮布图版", "Batch 23 Archival Studio · Tapa Barkcloth & Pounamu Plate"),
    ("poly-tangaroa", gen_poly_tangaroa, "塔加罗阿（Tangaroa）软玉提基海神与鱼钩图版", "Batch 23 Archival Studio · Tapa Barkcloth & Pounamu Plate"),
    ("poly-pele", gen_poly_pele, "佩蕾（Pele）基拉韦厄火山熔岩与黑曜泪树皮布图版", "Batch 23 Archival Studio · Tapa Barkcloth & Pounamu Plate"),
]


# ---------------------------------------------------------------------------
# Rendering & Quantitative QA
# ---------------------------------------------------------------------------
def render_svg_to_webp(cid, svg_text, out_webp, tmpdir):
    svg_path = Path(tmpdir) / f"{cid}.svg"
    png_path = Path(tmpdir) / f"{cid}.png"
    svg_path.write_text(svg_text, encoding="utf-8")

    cmd = [
        CHROME_BIN,
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        f"--window-size={W},{H}",
        "--force-device-scale-factor=1",
        f"--screenshot={png_path}",
        f"file://{svg_path}",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
    if res.returncode != 0 or not png_path.exists():
        raise RuntimeError(f"Chrome render failed for {cid}: {res.stderr[:400]}")

    with Image.open(png_path) as im:
        rgb = im.convert("RGB")
        if rgb.size != (W, H):
            rgb = rgb.crop((0, 0, W, H))
        small = rgb.resize((FINAL_W, FINAL_H), Image.Resampling.LANCZOS)

    thumb_path = THUMBS_DIR / f"{cid}.webp"
    thumb_bytes = thumb_path.stat().st_size if thumb_path.exists() else 2000

    # Adaptive WebP quality so thumb_bytes < bytes <= 55 KB
    for q in (90, 86, 82, 78, 72, 66, 60):
        small.save(out_webp, "WEBP", quality=q, method=6)
        sz = out_webp.stat().st_size
        if thumb_bytes < sz <= MAX_WEBP_BYTES:
            return sz, q, thumb_bytes
    sz = out_webp.stat().st_size
    return sz, 60, thumb_bytes


def img_metrics(path):
    with Image.open(path) as im:
        w, h = im.size
        gray = im.convert("L")
        std = round(ImageStat.Stat(gray).stddev[0], 2)
        hist = gray.histogram()
        total = sum(hist) or 1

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
            "bytes": path.stat().st_size,
            "std": std,
            "p05": p05,
            "p95": p95,
            "spread": p95 - p05,
            "dhash": bits,
        }


def hamming64(a, b):
    return (a ^ b).bit_count()


def build_contact_sheet(card_ids, out_path):
    cols, rows = 6, 4
    tw, th = 220, 293
    pad, label_h = 12, 22
    cw = cols * (tw + pad) + pad
    ch = rows * (th + label_h + pad) + pad + 36
    sheet = Image.new("RGB", (cw, ch), (24, 22, 20))
    draw = ImageDraw.Draw(sheet)
    draw.text((pad, 10), "Art Fix Batch 23 - 24 World Tradition Archival Engraving Plates (v: 4)", fill=(240, 224, 186))

    for idx, cid in enumerate(card_ids):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = 36 + pad + r * (th + label_h + pad)
        with Image.open(CARDS_DIR / f"{cid}.webp") as im:
            thumb = im.convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x, y))
        draw.text((x + 4, y + th + 4), cid, fill=(224, 214, 194))

    # Quantize to 256-color adaptive palette PNG so file size is strictly < 1 MB
    quant = sheet.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
    quant.save(out_path, "PNG", optimize=True)
    return out_path.stat().st_size


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sample", nargs="*", help="Render only specific card IDs to /tmp/sample_<id>.webp")
    args = parser.parse_args()

    by_id = {c[0]: c for c in CARDS}
    targets = args.sample if args.sample else [c[0] for c in CARDS]
    is_sample = bool(args.sample)

    tmpdir = tempfile.mkdtemp(prefix="batch23_svg_")
    try:
        def worker(cid):
            _, fn, _, _ = by_id[cid]
            svg = fn()
            out_path = Path(f"/tmp/sample_{cid}.webp") if is_sample else (CARDS_DIR / f"{cid}.webp")
            sz, q, tb = render_svg_to_webp(cid, svg, out_path, tmpdir)
            m = img_metrics(out_path)
            return cid, sz, q, tb, m

        results = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            futs = [ex.submit(worker, cid) for cid in targets]
            for fut in concurrent.futures.as_completed(futs):
                cid, sz, q, tb, m = fut.result()
                results[cid] = (sz, q, tb, m)
                print(f"[OK] {cid:20s} {m['w']}x{m['h']} {sz/1024:5.1f}KB (q={q}, thumb={tb/1024:.1f}KB) std={m['std']:5.2f} spread={m['spread']:3d}")
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)

    if is_sample:
        return

    # Quantitative QA across ALL existing img/cards/*.webp plates
    errors = []
    all_hashes = {}
    for p in sorted(CARDS_DIR.glob("*.webp")):
        all_hashes[p.stem] = img_metrics(p)["dhash"]

    for cid in targets:
        sz, q, tb, m = results[cid]
        if (m["w"], m["h"]) != (FINAL_W, FINAL_H):
            errors.append(f"{cid}: bad dims {m['w']}x{m['h']}")
        if sz > MAX_WEBP_BYTES:
            errors.append(f"{cid}: size {sz} > {MAX_WEBP_BYTES}")
        if sz <= tb:
            errors.append(f"{cid}: size {sz} <= thumb {tb}")
        if m["std"] < 22 or m["spread"] < 90:
            errors.append(f"{cid}: low contrast std={m['std']} spread={m['spread']}")
        h1 = all_hashes[cid]
        min_d, min_peer = 64, ""
        for peer, h2 in all_hashes.items():
            if peer == cid:
                continue
            d = hamming64(h1, h2)
            if d < min_d:
                min_d, min_peer = d, peer
        if min_d <= 6:
            errors.append(f"{cid}: dHash collision with {min_peer} (dist={min_d})")
        else:
            print(f"  [dHash] {cid:20s} min_dist={min_d:2d} (nearest: {min_peer})")

    if errors:
        print("\nQA FAILURES:")
        for e in errors:
            print("  -", e)
        sys.exit(1)

    # Write tools/fix-manifests/batch-23.json (v: 4)
    manifest = {}
    for cid, _, title, artist in CARDS:
        manifest[cid] = {
            "file": f"img/cards/{cid}.webp",
            "title": title,
            "license": "CC0 1.0 (Original archival museum-plate illustration)",
            "artist": artist,
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "thumb": f"img/thumbs/{cid}.webp",
            "v": 4,
        }
    FIX_MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nWrote {FIX_MANIFEST} ({len(manifest)} entries, v: 4)")

    cs_bytes = build_contact_sheet(targets, CONTACT_SHEET)
    print(f"Wrote {CONTACT_SHEET} ({cs_bytes/1024:.1f} KB)")
    if cs_bytes >= 1024 * 1024:
        print("ERROR: Contact sheet >= 1 MB!")
        sys.exit(1)


if __name__ == "__main__":
    main()
