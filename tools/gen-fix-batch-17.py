#!/usr/bin/env python3
"""
Wave 2 Art Elevation — Batch 17 Generator
Produces 8 museum-grade 480x640 WebP archival engraving plates (2x supersampled
from 960x1280 SVG via headless Chromium, <= 55 KB each) for remaining non-v:3
cards in `set-metals` (7) and `set-misc` (1), plus
`tools/fix-manifests/batch-17.json` (v: 4).
"""

import concurrent.futures
import hashlib
import json
import math
import random
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
MANIFEST_OUT = ROOT / "tools" / "fix-manifests" / "batch-17.json"
CHROME_BIN = "/usr/bin/google-chrome"
W, H = 960, 1280  # 2x supersampled 3:4 canvas -> 480x640 WebP
MAX_WEBP_BYTES = 55 * 1024

SERIF = "'FreeSerif', 'Liberation Serif', Georgia, serif"
CJK_SERIF = "'Noto Serif CJK SC', 'Noto Serif CJK TC', 'Songti SC', serif"


def rng_for(seed: str) -> random.Random:
    h = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:12], 16)
    return random.Random(h)


def paper_defs(uid: str, bg_center="#f2e7ce", bg_mid="#e5d4b0", bg_edge="#cbb387",
               hatch_ink="#2a1e15", sky_ink="#38291d") -> str:
    return f"""
  <defs>
    <radialGradient id="{uid}-paper" cx="50%" cy="46%" r="68%">
      <stop offset="0%" stop-color="{bg_center}"/>
      <stop offset="68%" stop-color="{bg_mid}"/>
      <stop offset="100%" stop-color="{bg_edge}"/>
    </radialGradient>
    <radialGradient id="{uid}-vignette" cx="50%" cy="50%" r="65%">
      <stop offset="55%" stop-color="#3a2818" stop-opacity="0"/>
      <stop offset="100%" stop-color="#3a2818" stop-opacity="0.28"/>
    </radialGradient>
    <pattern id="{uid}-laid" width="24" height="5" patternUnits="userSpaceOnUse">
      <line x1="0" y1="2.5" x2="24" y2="2.5" stroke="#7d6342" stroke-width="0.35" stroke-opacity="0.18"/>
      <line x1="12" y1="0" x2="12" y2="5" stroke="#7d6342" stroke-width="0.45" stroke-opacity="0.14"/>
    </pattern>
    <pattern id="{uid}-h-fine" width="6" height="3.2" patternUnits="userSpaceOnUse">
      <line x1="0" y1="1.6" x2="6" y2="1.6" stroke="{sky_ink}" stroke-width="0.55" stroke-opacity="0.55"/>
    </pattern>
    <pattern id="{uid}-hatch-45" width="4.5" height="4.5" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
      <line x1="0" y1="2.25" x2="4.5" y2="2.25" stroke="{hatch_ink}" stroke-width="0.6" stroke-opacity="0.55"/>
    </pattern>
    <pattern id="{uid}-hatch-m45" width="4.5" height="4.5" patternUnits="userSpaceOnUse" patternTransform="rotate(-42)">
      <line x1="0" y1="2.25" x2="4.5" y2="2.25" stroke="{hatch_ink}" stroke-width="0.6" stroke-opacity="0.5"/>
    </pattern>
    <pattern id="{uid}-cross" width="5" height="5" patternUnits="userSpaceOnUse">
      <path d="M0,5 L5,0 M-1,1 L1,-1 M4,6 L6,4" stroke="{hatch_ink}" stroke-width="0.55" stroke-opacity="0.52"/>
      <path d="M0,0 L5,5 M-1,4 L1,6 M4,-1 L6,1" stroke="{hatch_ink}" stroke-width="0.45" stroke-opacity="0.38"/>
    </pattern>
    <pattern id="{uid}-cross-dense" width="3.8" height="3.8" patternUnits="userSpaceOnUse">
      <path d="M0,3.8 L3.8,0" stroke="{hatch_ink}" stroke-width="0.6" stroke-opacity="0.65"/>
      <path d="M0,0 L3.8,3.8" stroke="{hatch_ink}" stroke-width="0.5" stroke-opacity="0.52"/>
    </pattern>
    <pattern id="{uid}-stipple" width="6" height="6" patternUnits="userSpaceOnUse">
      <circle cx="1.2" cy="1.5" r="0.45" fill="{hatch_ink}" fill-opacity="0.45"/>
      <circle cx="4.3" cy="2.8" r="0.38" fill="{hatch_ink}" fill-opacity="0.38"/>
      <circle cx="2.5" cy="4.9" r="0.42" fill="{hatch_ink}" fill-opacity="0.4"/>
    </pattern>
    <clipPath id="{uid}-inner-clip">
      <rect x="20" y="34" width="200" height="252"/>
    </clipPath>
  </defs>"""


def foxing_specks(seed: str, count=48) -> str:
    rng = rng_for("fox:" + seed)
    parts = ['  <g class="foxing" opacity="0.55">']
    for _ in range(count):
        x = round(rng.uniform(0, 240), 1)
        y = round(rng.uniform(8, 332), 1)
        r = round(rng.uniform(0.4, 1.35), 2)
        op = round(rng.uniform(0.12, 0.36), 2)
        parts.append(f'    <circle cx="{x}" cy="{y}" r="{r}" fill="#8a6239" fill-opacity="{op}"/>')
    parts.append("  </g>")
    return "\n".join(parts)


def engraved_sky_lines(seed: str, x0=20, y0=34, x1=220, y1=180, ink="#2c1f15") -> str:
    """Atalanta Fugiens style horizontal burin sky lines: denser at top, airy near horizon."""
    rng = rng_for("sky:" + seed)
    lines = ['  <g class="burin-sky">']
    y = float(y0) + 2.0
    while y < y1:
        frac = (y - y0) / max(1.0, (y1 - y0))
        step = 2.0 + 3.0 * (frac ** 1.35)
        op = round(max(0.22, 0.62 - 0.34 * frac), 2)
        sw = 0.65 if frac < 0.45 else 0.45
        cx = float(x0) + 1.0
        while cx < x1 - 3:
            seg = rng.uniform(22, 72)
            nx = min(float(x1) - 1.0, cx + seg)
            dy = round(rng.uniform(-0.18, 0.18), 2)
            lines.append(
                f'    <line x1="{cx:.1f}" y1="{y:.1f}" x2="{nx:.1f}" y2="{y+dy:.1f}" '
                f'stroke="{ink}" stroke-width="{sw}" stroke-opacity="{op}"/>'
            )
            cx = nx + rng.uniform(1.8, 5.5)
        y += step
    lines.append("  </g>")
    return "\n".join(lines)


def renaissance_frame(uid: str, tab_num: str, top_motto: str, bottom_title: str,
                      accent="#9b6d2c", rivet_fill="#3b536b") -> str:
    # Adaptive flanking rule gap based on motto length so rules NEVER touch text
    motto_half = min(78, max(38, len(top_motto) * 2.55 + 8))
    left_x2 = max(22, 120 - motto_half)
    right_x1 = min(218, 120 + motto_half)
    # Adaptive bottom title sizing so long Latin titles have generous cartouche padding
    title_fs = 8.0 if len(bottom_title) > 19 else 9.0
    title_ls = 0.65 if len(bottom_title) > 19 else 1.0
    left_rule = f'<line x1="20" y1="25.5" x2="{left_x2:.1f}" y2="25.5" stroke="#2c1f15" stroke-width="0.55"/>' if left_x2 > 26 else ""
    right_rule = f'<line x1="{right_x1:.1f}" y1="25.5" x2="220" y2="25.5" stroke="#2c1f15" stroke-width="0.55"/>' if right_x1 < 214 else ""

    return f"""
  <!-- Archival Copperplate Frame -->
  <g class="plate-frame">
    <!-- Outer plate border (equal 8-unit margin on all 4 sides in -7.5..247.5 x 0..340) -->
    <rect x="0.5" y="8" width="239" height="324" fill="none" stroke="#1d140e" stroke-width="1.6"/>
    <rect x="4" y="11.5" width="232" height="317" fill="none" stroke="#1d140e" stroke-width="0.65"/>
    <rect x="6.5" y="14" width="227" height="312" fill="none" stroke="#4a3728" stroke-width="0.4" stroke-dasharray="2,1.5"/>

    <!-- Top plate number cleanly in upper-right margin -->
    <text x="228" y="19.8" text-anchor="end" font-family="{SERIF}" font-size="5.8" font-style="italic"
          fill="#3d2d20">{tab_num}</text>
    <!-- Top inscription band -->
    {left_rule}
    {right_rule}
    <text x="120" y="28.2" text-anchor="middle" font-family="{SERIF}" font-size="7.4" font-weight="bold"
          letter-spacing="0.85" fill="#1d140e">{top_motto}</text>

    <!-- Inner plate picture frame -->
    <rect x="20" y="34" width="200" height="252" fill="none" stroke="#1d140e" stroke-width="1.2"/>
    <rect x="22" y="36" width="196" height="248" fill="none" stroke="#3a291c" stroke-width="0.45"/>

    <!-- Corner engraved miter flourishes & rivets -->
    <path d="M20,42 L28,34 M220,42 L212,34 M20,278 L28,286 M220,278 L212,286"
          stroke="#1d140e" stroke-width="0.7"/>
    <circle cx="20" cy="34" r="2.6" fill="{rivet_fill}" stroke="#1d140e" stroke-width="0.8"/>
    <circle cx="220" cy="34" r="2.6" fill="{rivet_fill}" stroke="#1d140e" stroke-width="0.8"/>
    <circle cx="20" cy="286" r="2.6" fill="{rivet_fill}" stroke="#1d140e" stroke-width="0.8"/>
    <circle cx="220" cy="286" r="2.6" fill="{rivet_fill}" stroke="#1d140e" stroke-width="0.8"/>
    <circle cx="20" cy="34" r="0.8" fill="#efe4cb"/>
    <circle cx="220" cy="34" r="0.8" fill="#efe4cb"/>
    <circle cx="20" cy="286" r="0.8" fill="#efe4cb"/>
    <circle cx="220" cy="286" r="0.8" fill="#efe4cb"/>

    <!-- Bottom engraved ribbon cartouche -->
    <g transform="translate(0, 294)">
      <!-- Left & right swallowtail ribbon ends -->
      <polygon points="24,5 39,5 39,21 24,21 29,13" fill="#dfd0b0" stroke="#1d140e" stroke-width="0.75"/>
      <polygon points="216,5 201,5 201,21 216,21 211,13" fill="#dfd0b0" stroke="#1d140e" stroke-width="0.75"/>
      <line x1="27" y1="9" x2="37" y2="9" stroke="#4a3728" stroke-width="0.4"/>
      <line x1="29" y1="13" x2="37" y2="13" stroke="#4a3728" stroke-width="0.4"/>
      <line x1="27" y1="17" x2="37" y2="17" stroke="#4a3728" stroke-width="0.4"/>
      <line x1="203" y1="9" x2="213" y2="9" stroke="#4a3728" stroke-width="0.4"/>
      <line x1="203" y1="13" x2="211" y2="13" stroke="#4a3728" stroke-width="0.4"/>
      <line x1="203" y1="17" x2="213" y2="17" stroke="#4a3728" stroke-width="0.4"/>
      <!-- Ribbon fold shadows -->
      <polygon points="36,21 43,21 43,24" fill="#3a291c"/>
      <polygon points="204,21 197,21 197,24" fill="#3a291c"/>
      <!-- Main cartouche plaque -->
      <rect x="37" y="2" width="166" height="22" fill="#f4ead3" stroke="#1d140e" stroke-width="1.15"/>
      <rect x="39.5" y="4.5" width="161" height="17" fill="none" stroke="{accent}" stroke-width="0.7"/>
      <text x="120" y="16.0" text-anchor="middle" font-family="{SERIF}" font-size="{title_fs}" font-weight="bold"
            letter-spacing="{title_ls}" fill="#19110c">{bottom_title}</text>
    </g>
  </g>"""


# =============================================================================
# 1. METAL-GOLD: AURUM · SOL (TAB. I)
# =============================================================================
def gen_metal_gold() -> str:
    uid = "mgold"
    # Radial solar burin rays from (120, 114)
    rays = []
    cx, cy = 120, 114
    for deg in range(0, 360, 5):
        rad = math.radians(deg)
        r0 = 32 if deg % 10 == 0 else 36
        r1 = 155
        sw = 0.7 if deg % 15 == 0 else 0.4
        op = 0.52 if deg % 10 == 0 else 0.30
        x0, y0 = cx + math.cos(rad) * r0, cy + math.sin(rad) * r0
        x1, y1 = cx + math.cos(rad) * r1, cy + math.sin(rad) * r1
        rays.append(f'<line x1="{x0:.1f}" y1="{y0:.1f}" x2="{x1:.1f}" y2="{y1:.1f}" stroke="#4e3518" stroke-width="{sw}" stroke-opacity="{op}"/>')

    # 16 alternating straight & wavy flaming sun rays around the Sun-in-Splendour
    flames = []
    for i in range(16):
        ang = math.radians(i * 22.5)
        if i % 2 == 0:
            # Straight tapered spear-ray
            a_l = ang - 0.11
            a_r = ang + 0.11
            p1 = (cx + math.cos(a_l) * 28, cy + math.sin(a_l) * 28)
            p2 = (cx + math.cos(ang) * 58, cy + math.sin(ang) * 58)
            p3 = (cx + math.cos(a_r) * 28, cy + math.sin(a_r) * 28)
            mid = (cx + math.cos(ang) * 28, cy + math.sin(ang) * 28)
            flames.append(
                f'<polygon points="{p1[0]:.1f},{p1[1]:.1f} {p2[0]:.1f},{p2[1]:.1f} {p3[0]:.1f},{p3[1]:.1f}" '
                f'fill="#d6a33e" fill-opacity="0.72" stroke="#1e140c" stroke-width="0.85"/>'
                f'<line x1="{mid[0]:.1f}" y1="{mid[1]:.1f}" x2="{p2[0]:.1f}" y2="{p2[1]:.1f}" stroke="#1e140c" stroke-width="0.6"/>'
            )
        else:
            # Wavy S-curve flame tongue
            a_l = ang - 0.09
            a_r = ang + 0.09
            p_base_l = (cx + math.cos(a_l) * 28, cy + math.sin(a_l) * 28)
            p_base_r = (cx + math.cos(a_r) * 28, cy + math.sin(a_r) * 28)
            p_tip = (cx + math.cos(ang) * 52, cy + math.sin(ang) * 52)
            c1 = (cx + math.cos(ang + 0.18) * 38, cy + math.sin(ang + 0.18) * 38)
            c2 = (cx + math.cos(ang - 0.16) * 45, cy + math.sin(ang - 0.16) * 45)
            flames.append(
                f'<path d="M{p_base_l[0]:.1f},{p_base_l[1]:.1f} Q{c1[0]:.1f},{c1[1]:.1f} {p_tip[0]:.1f},{p_tip[1]:.1f} '
                f'Q{c2[0]:.1f},{c2[1]:.1f} {p_base_r[0]:.1f},{p_base_r[1]:.1f} Z" '
                f'fill="#c46e2b" fill-opacity="0.62" stroke="#1e140c" stroke-width="0.8"/>'
            )

    # Stepped altar masonry & laurel fronds below
    body = f"""
  <g clip-path="url(#{uid}-inner-clip)">
    <!-- Warm solar golden wash backdrop -->
    <radialGradient id="{uid}-sunwash" cx="50%" cy="35%" r="55%">
      <stop offset="0%" stop-color="#f7da84" stop-opacity="0.68"/>
      <stop offset="55%" stop-color="#d4a046" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#5c3d1e" stop-opacity="0.18"/>
    </radialGradient>
    <rect x="20" y="34" width="200" height="252" fill="url(#{uid}-sunwash)"/>
    <g>{"".join(rays)}</g>

    <!-- Engraved rolling horizon hills & distant citadel silhouette -->
    <path d="M20,206 Q62,188 120,198 Q176,188 220,204 L220,286 L20,286 Z" fill="#cbb387" stroke="#241810" stroke-width="0.9"/>
    <path d="M20,206 Q62,188 120,198 Q176,188 220,204 L220,286 L20,286 Z" fill="url(#{uid}-hatch-45)"/>
    <!-- Engraved ground terrace lines -->
    <rect x="20" y="232" width="200" height="54" fill="#bca072" stroke="#1e140c" stroke-width="0.9"/>
    <rect x="20" y="232" width="200" height="54" fill="url(#{uid}-cross)"/>

    <!-- Sun-in-Splendour (Upper Focal Subject) -->
    <g>
      {"".join(flames)}
      <!-- Main solar disc with burin shading -->
      <circle cx="{cx}" cy="{cy}" r="28" fill="#e6b74c" stroke="#1b120b" stroke-width="1.4"/>
      <circle cx="{cx}" cy="{cy}" r="24.5" fill="none" stroke="#1b120b" stroke-width="0.6" stroke-dasharray="1.8,1.2"/>
      <!-- Crescent shadow inside sun disc -->
      <path d="M134,90 A27,27 0 0,1 102,135 A23,23 0 0,0 134,90 Z" fill="url(#{uid}-cross)" opacity="0.65"/>
      <!-- Anthropomorphized Renaissance Sol face -->
      <path d="M107,108 Q112,104 117,108" fill="none" stroke="#1b120b" stroke-width="1.1"/>
      <path d="M123,108 Q128,104 133,108" fill="none" stroke="#1b120b" stroke-width="1.1"/>
      <circle cx="112" cy="110.5" r="1.8" fill="#1b120b"/>
      <circle cx="128" cy="110.5" r="1.8" fill="#1b120b"/>
      <path d="M120,108 L118.2,118 L122,118" fill="none" stroke="#1b120b" stroke-width="0.95" stroke-linecap="round"/>
      <path d="M113,124 Q120,128.5 127,124" fill="none" stroke="#1b120b" stroke-width="1.05" stroke-linecap="round"/>
      <path d="M116.5,127.5 Q120,129.5 123.5,127.5" fill="none" stroke="#1b120b" stroke-width="0.6"/>
      <!-- Cheek stipple -->
      <circle cx="105" cy="116" r="4.5" fill="#b8482a" fill-opacity="0.22"/>
      <circle cx="135" cy="116" r="4.5" fill="#b8482a" fill-opacity="0.22"/>
    </g>

    <!-- Classical Crowned Pedestal & Solar Gold Medallion (☉) -->
    <g>
      <!-- Laurel branches flanking pedestal -->
      <path d="M74,244 C56,226 52,196 66,174" fill="none" stroke="#241810" stroke-width="1.2"/>
      <path d="M166,244 C184,226 188,196 174,174" fill="none" stroke="#241810" stroke-width="1.2"/>
      <!-- Laurel leaves left -->
      <ellipse cx="59" cy="222" rx="7" ry="3" transform="rotate(-35 59 222)" fill="#7d8f56" fill-opacity="0.65" stroke="#1e140c" stroke-width="0.7"/>
      <ellipse cx="55" cy="206" rx="7.5" ry="3" transform="rotate(-18 55 206)" fill="#7d8f56" fill-opacity="0.65" stroke="#1e140c" stroke-width="0.7"/>
      <ellipse cx="57" cy="190" rx="7" ry="2.8" transform="rotate(8 57 190)" fill="#7d8f56" fill-opacity="0.65" stroke="#1e140c" stroke-width="0.7"/>
      <ellipse cx="64" cy="176" rx="6" ry="2.5" transform="rotate(32 64 176)" fill="#7d8f56" fill-opacity="0.65" stroke="#1e140c" stroke-width="0.7"/>
      <!-- Laurel leaves right -->
      <ellipse cx="181" cy="222" rx="7" ry="3" transform="rotate(35 181 222)" fill="#7d8f56" fill-opacity="0.65" stroke="#1e140c" stroke-width="0.7"/>
      <ellipse cx="185" cy="206" rx="7.5" ry="3" transform="rotate(18 185 206)" fill="#7d8f56" fill-opacity="0.65" stroke="#1e140c" stroke-width="0.7"/>
      <ellipse cx="183" cy="190" rx="7" ry="2.8" transform="rotate(-8 183 190)" fill="#7d8f56" fill-opacity="0.65" stroke="#1e140c" stroke-width="0.7"/>
      <ellipse cx="176" cy="176" rx="6" ry="2.5" transform="rotate(-32 176 176)" fill="#7d8f56" fill-opacity="0.65" stroke="#1e140c" stroke-width="0.7"/>

      <!-- Stepped stone altar plinth -->
      <rect x="66" y="256" width="108" height="14" fill="#d9c6a0" stroke="#1b120b" stroke-width="1.15"/>
      <rect x="66" y="256" width="108" height="14" fill="url(#{uid}-hatch-45)" opacity="0.5"/>
      <rect x="76" y="242" width="88" height="14" fill="#e5d5b5" stroke="#1b120b" stroke-width="1.1"/>
      <rect x="84" y="212" width="72" height="30" fill="#efe2c4" stroke="#1b120b" stroke-width="1.15"/>
      <!-- Shaded right face of pedestal -->
      <rect x="132" y="212" width="24" height="30" fill="url(#{uid}-cross)" opacity="0.55"/>
      <!-- Recessed arch with refining crucible flame -->
      <path d="M104,242 L104,224 A16,14 0 0,1 136,224 L136,242 Z" fill="#2b1b12" stroke="#1b120b" stroke-width="1.0"/>
      <path d="M111,241 Q113,228 120,219 Q127,228 129,241 Z" fill="#d8602c" stroke="#1b120b" stroke-width="0.7"/>
      <path d="M115,241 Q117,232 120,226 Q123,232 125,241 Z" fill="#f3c652"/>
      <!-- Pedestal cornice -->
      <rect x="78" y="206" width="84" height="6" fill="#d8c39b" stroke="#1b120b" stroke-width="1.1"/>

      <!-- Royal Crown atop Solar Orb -->
      <path d="M104,174 L100,160 L110,167 L120,156 L130,167 L140,160 L136,174 Z"
            fill="#dca43b" stroke="#1b120b" stroke-width="1.05" stroke-linejoin="round"/>
      <circle cx="100" cy="159" r="1.8" fill="#f2d272" stroke="#1b120b" stroke-width="0.7"/>
      <circle cx="120" cy="155" r="2.2" fill="#c9472c" stroke="#1b120b" stroke-width="0.7"/>
      <circle cx="140" cy="159" r="1.8" fill="#f2d272" stroke="#1b120b" stroke-width="0.7"/>

      <!-- Central Planetary Gold Seal (☉) -->
      <circle cx="120" cy="190" r="17" fill="#ecc258" stroke="#1b120b" stroke-width="1.45"/>
      <circle cx="120" cy="190" r="13.5" fill="#f6e7c0" stroke="#1b120b" stroke-width="0.9"/>
      <circle cx="120" cy="190" r="13.5" fill="url(#{uid}-stipple)" opacity="0.6"/>
      <circle cx="120" cy="190" r="4.8" fill="#b83c26" stroke="#1b120b" stroke-width="1.2"/>
      <circle cx="118.6" cy="188.6" r="1.2" fill="#f6d88c"/>
    </g>
  </g>"""

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7.5 0 255 340" width="960" height="1280">
  {paper_defs(uid, bg_center="#f4e9cf", bg_mid="#e7d6b1", bg_edge="#ccb485")}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-paper)"/>
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-laid)"/>
  {body}
  {foxing_specks(uid)}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-vignette)" pointer-events="none"/>
  {renaissance_frame(uid, "TAB. I", "REX METALLORUM · SOL", "AURUM · SOL", accent="#b58025", rivet_fill="#a83b28")}
</svg>
"""


# =============================================================================
# 2. METAL-SILVER: ARGENTUM · LUNA (TAB. II)
# =============================================================================
def gen_metal_silver() -> str:
    uid = "msilver"
    rng = rng_for(uid)
    stars = []
    for _ in range(34):
        sx = round(rng.uniform(28, 212), 1)
        sy = round(rng.uniform(42, 168), 1)
        # Keep clear of crescent moon center
        if math.hypot(sx - 120, sy - 104) < 34:
            continue
        r = round(rng.uniform(0.6, 1.5), 2)
        if r > 1.2:
            stars.append(
                f'<path d="M{sx},{sy-3.2} L{sx+0.9},{sy-0.9} L{sx+3.2},{sy} L{sx+0.9},{sy+0.9} '
                f'L{sx},{sy+3.2} L{sx-0.9},{sy+0.9} L{sx-3.2},{sy} L{sx-0.9},{sy-0.9} Z" '
                f'fill="#f2ead4" stroke="#1e2a38" stroke-width="0.35"/>'
            )
        else:
            stars.append(f'<circle cx="{sx}" cy="{sy}" r="{r}" fill="#f0e7d0" fill-opacity="0.88"/>')

    # Rippling lunar reflection lines in the silver basin
    ripples = []
    for i in range(9):
        ry = 200 + i * 3.1
        rw = 34 - abs(i - 3) * 4.5
        ripples.append(
            f'<line x1="{120-rw:.1f}" y1="{ry:.1f}" x2="{120+rw:.1f}" y2="{ry:.1f}" '
            f'stroke="#f0ead8" stroke-width="{0.9 if i % 2 == 0 else 0.55}" stroke-opacity="{0.82 - i*0.06:.2f}"/>'
        )

    body = f"""
  <g clip-path="url(#{uid}-inner-clip)">
    <!-- Deep Prussian-indigo cross-hatched nocturnal sky -->
    <rect x="20" y="34" width="200" height="162" fill="#2c4157"/>
    <rect x="20" y="34" width="200" height="162" fill="url(#{uid}-cross-dense)" opacity="0.65"/>
    <rect x="20" y="34" width="200" height="162" fill="url(#{uid}-h-fine)" opacity="0.5"/>

    <!-- Subtle lunar halo glow -->
    <radialGradient id="{uid}-halo" cx="50%" cy="32%" r="36%">
      <stop offset="0%" stop-color="#f5efdc" stop-opacity="0.55"/>
      <stop offset="50%" stop-color="#9fb4c7" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#2c4157" stop-opacity="0"/>
    </radialGradient>
    <rect x="20" y="34" width="200" height="162" fill="url(#{uid}-halo)"/>

    <!-- Engraved Starfield -->
    <g>{"".join(stars)}</g>

    <!-- Classical Night-Terrace & Distant Dark Hills -->
    <path d="M20,186 Q70,174 120,182 Q170,173 220,186 L220,286 L20,286 Z" fill="#8b969e" stroke="#181b1e" stroke-width="0.9"/>
    <path d="M20,186 Q70,174 120,182 Q170,173 220,186 L220,286 L20,286 Z" fill="url(#{uid}-cross)"/>
    <!-- Perspective tiled terrace floor -->
    <rect x="20" y="218" width="200" height="68" fill="#d9d2c0" stroke="#181b1e" stroke-width="1.0"/>
    <g stroke="#2a2f35" stroke-width="0.55" opacity="0.65">
      <line x1="20" y1="230" x2="220" y2="230"/>
      <line x1="20" y1="246" x2="220" y2="246"/>
      <line x1="20" y1="266" x2="220" y2="266"/>
      <line x1="120" y1="218" x2="120" y2="286"/>
      <line x1="90" y1="218" x2="64" y2="286"/>
      <line x1="150" y1="218" x2="176" y2="286"/>
      <line x1="60" y1="218" x2="18" y2="286"/>
      <line x1="180" y1="218" x2="222" y2="286"/>
    </g>

    <!-- Large Engraved Lunar Crescent (☽) with Star -->
    <g>
      <!-- Outer celestial astrolabe ring -->
      <circle cx="120" cy="106" r="44" fill="none" stroke="#e4decb" stroke-width="0.7" stroke-dasharray="3,2" opacity="0.7"/>
      <circle cx="120" cy="106" r="39" fill="none" stroke="#c8d3db" stroke-width="0.45" opacity="0.55"/>
      <!-- Engraved Luminous Silver Crescent Moon (☽) -->
      <path d="M136,72 A35,35 0 1,0 136,140 A28,31 0 0,1 136,72 Z"
            fill="#f2efe4" stroke="#14181c" stroke-width="1.35"/>
      <!-- Inner burin shading along crescent curve -->
      <path d="M136,72 A35,35 0 1,0 136,140 A28,31 0 0,1 136,72 Z"
            fill="url(#{uid}-hatch-45)" opacity="0.28"/>
      <!-- Subtle lunar face profile along crescent inner concave edge -->
      <path d="M111,94 Q115,97 113,102 L117,106 L113,108 Q115,112 111,116"
            fill="none" stroke="#1c2228" stroke-width="0.9" stroke-linecap="round"/>
      <circle cx="106" cy="100" r="1.3" fill="#1c2228"/>
      <!-- 8-pointed Morning Star cradled by crescent -->
      <path d="M139,95 L141.3,103.2 L149.5,105.5 L141.3,107.8 L139,116 L136.7,107.8 L128.5,105.5 L136.7,103.2 Z"
            fill="#f7f1de" stroke="#14181c" stroke-width="0.85"/>
    </g>

    <!-- Scalloped Silver Mirror-Basin / Fountain & Albedo Lilies -->
    <g>
      <!-- Moonbeam descending to basin -->
      <polygon points="104,145 136,145 154,196 86,196" fill="#eef2f5" fill-opacity="0.16"/>
      <!-- Pedestal foot -->
      <path d="M98,274 L142,274 L136,262 L127,258 L127,232 L113,232 L113,258 L104,262 Z"
            fill="#cfd4d6" stroke="#181c20" stroke-width="1.15"/>
      <path d="M120,232 L127,232 L127,258 L136,262 L142,274 L120,274 Z" fill="url(#{uid}-cross)" opacity="0.5"/>
      <!-- Scalloped silver bowl -->
      <path d="M62,202 Q66,236 120,236 Q174,236 178,202 Z" fill="#c7ced2" stroke="#181c20" stroke-width="1.25"/>
      <path d="M62,202 Q66,236 120,236 Q174,236 178,202 Z" fill="url(#{uid}-hatch-m45)" opacity="0.45"/>
      <!-- Engraved fluting ribs on bowl -->
      <path d="M84,205 Q88,228 102,234 M102,206 Q104,228 112,235 M120,206 L120,235 M138,206 Q136,228 128,235 M156,205 Q152,228 138,234"
            fill="none" stroke="#222a30" stroke-width="0.7"/>
      <!-- Mirror-water surface inside basin -->
      <ellipse cx="120" cy="202" rx="58" ry="12" fill="#3a5269" stroke="#181c20" stroke-width="1.2"/>
      <ellipse cx="120" cy="202" rx="53" ry="9" fill="#4f6c86" stroke="#c8d4de" stroke-width="0.5"/>
      <!-- Reflected crescent & ripples -->
      <g>{"".join(ripples)}</g>
      <!-- Flanking White Albedo Lilies -->
      <g stroke="#181c20" stroke-width="0.85">
        <path d="M54,268 Q46,242 52,222" fill="none" stroke-width="1.1"/>
        <path d="M52,222 Q44,212 48,204 Q54,212 52,222 Z" fill="#f3eee0"/>
        <path d="M52,222 Q58,210 64,212 Q58,220 52,222 Z" fill="#e8e2d0"/>
        <path d="M52,222 Q40,218 38,212 Q46,214 52,222 Z" fill="#e8e2d0"/>
        <path d="M186,268 Q194,242 188,222" fill="none" stroke-width="1.1"/>
        <path d="M188,222 Q196,212 192,204 Q186,212 188,222 Z" fill="#f3eee0"/>
        <path d="M188,222 Q182,210 176,212 Q182,220 188,222 Z" fill="#e8e2d0"/>
        <path d="M188,222 Q200,218 202,212 Q194,214 188,222 Z" fill="#e8e2d0"/>
      </g>
    </g>
  </g>"""

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7.5 0 255 340" width="960" height="1280">
  {paper_defs(uid, bg_center="#f0ece0", bg_mid="#dfd9c6", bg_edge="#c0baa4", hatch_ink="#1e262e", sky_ink="#18222c")}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-paper)"/>
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-laid)"/>
  {body}
  {foxing_specks(uid)}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-vignette)" pointer-events="none"/>
  {renaissance_frame(uid, "TAB. II", "REGINA ALBEDINIS · LUNA", "ARGENTUM · LUNA", accent="#4b647a", rivet_fill="#3b536b")}
</svg>
"""


# =============================================================================
# 3. METAL-QUICKSILVER: HYDRARGYRUM · MERCURIUS (TAB. III)
# =============================================================================
def gen_metal_quicksilver() -> str:
    uid = "mquick"
    # Diagonal engraved studio backdrop + flowing liquid mercury droplets
    droplets = [
        (88, 224, 3.2), (82, 236, 2.5), (94, 240, 2.0),
        (152, 224, 3.2), (158, 236, 2.5), (146, 240, 2.0),
        (120, 248, 4.0), (108, 254, 2.4), (132, 254, 2.4),
    ]
    drop_svg = []
    for dx, dy, dr in droplets:
        drop_svg.append(
            f'<circle cx="{dx}" cy="{dy}" r="{dr}" fill="#c6ced2" stroke="#1a1d20" stroke-width="0.8"/>'
            f'<circle cx="{dx-dr*0.3:.1f}" cy="{dy-dr*0.3:.1f}" r="{dr*0.32:.1f}" fill="#ffffff"/>'
        )

    body = f"""
  <g clip-path="url(#{uid}-inner-clip)">
    <!-- Diagonal burin workshop background -->
    <rect x="20" y="34" width="200" height="196" fill="#dfd5be"/>
    <rect x="20" y="34" width="200" height="196" fill="url(#{uid}-hatch-45)" opacity="0.58"/>
    <!-- Alchemical bench shelf -->
    <rect x="20" y="230" width="200" height="56" fill="#bfa782" stroke="#1c1510" stroke-width="1.1"/>
    <rect x="20" y="230" width="200" height="56" fill="url(#{uid}-h-fine)" opacity="0.65"/>
    <line x1="20" y1="238" x2="220" y2="238" stroke="#1c1510" stroke-width="0.8"/>

    <!-- Billowing engraved vapor clouds flanking the alembic -->
    <g fill="#f1ead8" stroke="#2c221a" stroke-width="0.85">
      <path d="M26,112 Q34,96 48,100 Q58,88 74,98 Q84,104 76,118 Q62,126 42,122 Q24,122 26,112 Z"/>
      <path d="M214,112 Q206,96 192,100 Q182,88 166,98 Q156,104 164,118 Q178,126 198,122 Q216,122 214,112 Z"/>
    </g>
    <path d="M32,115 Q52,120 72,113" fill="none" stroke="#5a4938" stroke-width="0.55"/>
    <path d="M168,113 Q188,120 208,115" fill="none" stroke="#5a4938" stroke-width="0.55"/>

    <!-- Twin Receiving Glass Phials on Left & Right -->
    <g>
      <!-- Left phial -->
      <path d="M44,218 L44,232 Q34,242 36,256 Q38,266 50,266 Q62,266 64,256 Q66,242 56,232 L56,218 Z"
            fill="#d6dfe2" fill-opacity="0.72" stroke="#1a1d20" stroke-width="1.05"/>
      <path d="M38,252 Q50,256 62,252 Q61,264 50,264 Q39,264 38,252 Z" fill="#8f9ca4" stroke="#1a1d20" stroke-width="0.7"/>
      <ellipse cx="50" cy="218" rx="7" ry="2.2" fill="#eef2f4" stroke="#1a1d20" stroke-width="0.85"/>
      <!-- Right phial -->
      <path d="M184,218 L184,232 Q174,242 176,256 Q178,266 190,266 Q202,266 204,256 Q206,242 196,232 L196,218 Z"
            fill="#d6dfe2" fill-opacity="0.72" stroke="#1a1d20" stroke-width="1.05"/>
      <path d="M178,252 Q190,256 202,252 Q201,264 190,264 Q179,264 178,252 Z" fill="#8f9ca4" stroke="#1a1d20" stroke-width="0.7"/>
      <ellipse cx="190" cy="218" rx="7" ry="2.2" fill="#eef2f4" stroke="#1a1d20" stroke-width="0.85"/>
    </g>

    <!-- Curved Glass Condenser Tubes dripping quicksilver into twin phials -->
    <path d="M104,174 C76,174 52,188 50,217" fill="none" stroke="#1a1d20" stroke-width="3.4"/>
    <path d="M104,174 C76,174 52,188 50,217" fill="none" stroke="#e4ecef" stroke-width="1.8"/>
    <path d="M136,174 C164,174 188,188 190,217" fill="none" stroke="#1a1d20" stroke-width="3.4"/>
    <path d="M136,174 C164,174 188,188 190,217" fill="none" stroke="#e4ecef" stroke-width="1.8"/>

    <!-- Central Bulbous Glass Alembic filled with Liquid Quicksilver -->
    <g>
      <circle cx="120" cy="212" r="34" fill="#d9e2e6" fill-opacity="0.78" stroke="#1a1d20" stroke-width="1.35"/>
      <!-- Pooled liquid mercury in lower half -->
      <path d="M88,216 Q120,224 152,216 A33,33 0 0,1 88,216 Z" fill="#88959e" stroke="#1a1d20" stroke-width="0.9"/>
      <path d="M88,216 Q120,224 152,216 A33,33 0 0,1 88,216 Z" fill="url(#{uid}-cross)" opacity="0.5"/>
      <!-- Meniscus specular highlight -->
      <ellipse cx="120" cy="216" rx="31" ry="4.5" fill="#cfd8de" stroke="#1a1d20" stroke-width="0.8"/>
      <path d="M98,200 A25,25 0 0,1 114,184" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" opacity="0.8"/>
      <!-- Alembic neck -->
      <rect x="108" y="160" width="24" height="22" fill="#d9e2e6" fill-opacity="0.8" stroke="#1a1d20" stroke-width="1.15"/>
      <ellipse cx="120" cy="160" rx="13" ry="3.5" fill="#eef4f7" stroke="#1a1d20" stroke-width="1.0"/>
    </g>

    <!-- Winged Hermetic Mercury Emblem (☿) rising from the Alembic -->
    <g>
      <!-- Left & Right Engraved Wings -->
      <path d="M107,88 C84,66 56,58 38,66 C48,78 60,86 74,90 C62,92 52,96 46,102 C66,104 86,100 107,96 Z"
            fill="#ebe2cc" stroke="#1c1510" stroke-width="1.1"/>
      <path d="M107,88 C84,66 56,58 38,66 C48,78 60,86 74,90 C62,92 52,96 46,102 C66,104 86,100 107,96 Z"
            fill="url(#{uid}-hatch-m45)" opacity="0.55"/>
      <path d="M104,90 Q78,76 47,70 M104,92 Q78,84 56,82 M104,94 Q78,92 58,95" fill="none" stroke="#2c221a" stroke-width="0.65"/>
      <path d="M133,88 C156,66 184,58 202,66 C192,78 180,86 166,90 C178,92 188,96 194,102 C174,104 154,100 133,96 Z"
            fill="#ebe2cc" stroke="#1c1510" stroke-width="1.1"/>
      <path d="M133,88 C156,66 184,58 202,66 C192,78 180,86 166,90 C178,92 188,96 194,102 C174,104 154,100 133,96 Z"
            fill="url(#{uid}-hatch-45)" opacity="0.55"/>
      <path d="M136,90 Q162,76 193,70 M136,92 Q162,84 184,82 M136,94 Q162,92 182,95" fill="none" stroke="#2c221a" stroke-width="0.65"/>

      <!-- Central Staff & Cross of Mercury (☿) -->
      <line x1="120" y1="108" x2="120" y2="162" stroke="#1a1d20" stroke-width="3.2"/>
      <line x1="120" y1="108" x2="120" y2="162" stroke="#c89e4c" stroke-width="1.4"/>
      <line x1="104" y1="138" x2="136" y2="138" stroke="#1a1d20" stroke-width="3.0"/>
      <line x1="104" y1="138" x2="136" y2="138" stroke="#c89e4c" stroke-width="1.2"/>

      <!-- Twin Intertwined Serpents around lower staff -->
      <path d="M120,160 C104,152 104,142 120,134 C136,126 136,118 120,112"
            fill="none" stroke="#1a1d20" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M120,160 C104,152 104,142 120,134 C136,126 136,118 120,112"
            fill="none" stroke="#4f7478" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M120,160 C136,152 136,142 120,134 C104,126 104,118 120,112"
            fill="none" stroke="#1a1d20" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M120,160 C136,152 136,142 120,134 C104,126 104,118 120,112"
            fill="none" stroke="#b5883b" stroke-width="1.6" stroke-linecap="round"/>

      <!-- Crowned Mercury Circle & Crescent Horns (☿) -->
      <circle cx="120" cy="91" r="17" fill="#c7d0d6" stroke="#1a1d20" stroke-width="1.6"/>
      <circle cx="120" cy="91" r="12.5" fill="#eef3f5" stroke="#1a1d20" stroke-width="0.9"/>
      <circle cx="120" cy="91" r="12.5" fill="url(#{uid}-stipple)"/>
      <!-- Mercury crescent horns above circle -->
      <path d="M104,64 A17,15 0 0,0 136,64" fill="none" stroke="#1a1d20" stroke-width="3.0" stroke-linecap="round"/>
      <path d="M104,64 A17,15 0 0,0 136,64" fill="none" stroke="#dce4e8" stroke-width="1.2" stroke-linecap="round"/>
    </g>

    <!-- Scattered Quicksilver Droplets on Bench -->
    <g>{"".join(drop_svg)}</g>
  </g>"""

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7.5 0 255 340" width="960" height="1280">
  {paper_defs(uid, bg_center="#f2ebd8", bg_mid="#e2d7bc", bg_edge="#c4b594", hatch_ink="#26221e", sky_ink="#34302a")}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-paper)"/>
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-laid)"/>
  {body}
  {foxing_specks(uid)}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-vignette)" pointer-events="none"/>
  {renaissance_frame(uid, "TAB. III", "SPIRITUS VOLATILIS · MERCURIUS", "HYDRARGYRUM · MERCURIUS", accent="#4b6f74", rivet_fill="#4b6f74")}
</svg>
"""


# =============================================================================
# 4. METAL-COPPER: CUPRUM · VENUS (TAB. IV)
# =============================================================================
def gen_metal_copper() -> str:
    uid = "mcopper"
    # Archway botanical copperplate with Venusian Hand-Mirror (♀), roses & verdigris
    # Engraved rose helper
    def rose(rx, ry, sc=1.0):
        return f"""
      <g transform="translate({rx},{ry}) scale({sc})">
        <circle cx="0" cy="0" r="9.5" fill="#b84a39" stroke="#1f140e" stroke-width="0.9"/>
        <circle cx="0" cy="0" r="6.5" fill="#cf6652" stroke="#1f140e" stroke-width="0.7"/>
        <path d="M-4,-2 Q0,-6 4,-2 Q5,3 0,4 Q-4,3 -2,-1 Q0,-3 2,-1" fill="none" stroke="#1f140e" stroke-width="0.8"/>
      </g>"""

    # Scalloped Cyprian shell pedestal lines
    shell_ribs = []
    for deg in range(-75, 80, 15):
        rad = math.radians(deg - 90)
        x1 = 120 + math.cos(rad) * 44
        y1 = 264 + math.sin(rad) * 26
        shell_ribs.append(f'<line x1="120" y1="268" x2="{x1:.1f}" y2="{y1:.1f}" stroke="#261910" stroke-width="0.65"/>')

    body = f"""
  <g clip-path="url(#{uid}-inner-clip)">
    <!-- Verdigris-tinted engraved architectural niche -->
    <rect x="20" y="34" width="200" height="252" fill="#4f6d5c" fill-opacity="0.28"/>
    <rect x="20" y="34" width="200" height="252" fill="url(#{uid}-cross)" opacity="0.45"/>

    <!-- Arched Renaissance Botanical Niche -->
    <path d="M36,286 L36,112 A84,70 0 0,1 204,112 L204,286 Z" fill="#efe4cb" stroke="#1e140d" stroke-width="1.35"/>
    <path d="M42,286 L42,114 A78,64 0 0,1 198,114 L198,286 Z" fill="none" stroke="#4f6d5c" stroke-width="0.7"/>
    <!-- Sky engraving inside niche -->
    {engraved_sky_lines(uid, x0=44, y0=56, x1=196, y1=186, ink="#3e5347")}

    <!-- Cyprian Sea-Shell Pedestal at Bottom -->
    <g>
      <path d="M74,264 Q76,236 120,236 Q164,236 166,264 L152,276 L88,276 Z"
            fill="#d79b72" stroke="#1e140d" stroke-width="1.2"/>
      <path d="M74,264 Q76,236 120,236 Q164,236 166,264 L152,276 L88,276 Z"
            fill="url(#{uid}-hatch-45)" opacity="0.4"/>
      <g>{"".join(shell_ribs)}</g>
      <rect x="78" y="274" width="84" height="8" fill="#c98960" stroke="#1e140d" stroke-width="1.0"/>
    </g>

    <!-- Entwined Climbing Rose & Myrtle Vines -->
    <g stroke="#1e140d" stroke-width="1.05" fill="none">
      <path d="M62,272 C46,232 52,188 74,162 C56,132 62,88 94,68"/>
      <path d="M178,272 C194,232 188,188 166,162 C184,132 178,88 146,68"/>
      <!-- Leaves -->
      <g fill="#5b7e64" fill-opacity="0.75" stroke-width="0.75">
        <ellipse cx="52" cy="228" rx="9" ry="4" transform="rotate(-30 52 228)"/>
        <ellipse cx="64" cy="194" rx="8" ry="3.6" transform="rotate(24 64 194)"/>
        <ellipse cx="58" cy="134" rx="9" ry="4" transform="rotate(-22 58 134)"/>
        <ellipse cx="76" cy="84" rx="8" ry="3.5" transform="rotate(-48 76 84)"/>
        <ellipse cx="188" cy="228" rx="9" ry="4" transform="rotate(30 188 228)"/>
        <ellipse cx="176" cy="194" rx="8" ry="3.6" transform="rotate(-24 176 194)"/>
        <ellipse cx="182" cy="134" rx="9" ry="4" transform="rotate(22 182 134)"/>
        <ellipse cx="164" cy="84" rx="8" ry="3.5" transform="rotate(48 164 84)"/>
      </g>
    </g>
    {rose(58, 168, 0.95)}
    {rose(182, 168, 0.95)}
    {rose(74, 104, 0.85)}
    {rose(166, 104, 0.85)}

    <!-- Ornate Chased Copper Hand-Mirror (Venus Glyph ♀) -->
    <g>
      <!-- Handle shaft & crossbar (forming ♀) -->
      <rect x="114.5" y="168" width="11" height="72" rx="3" fill="#c47144" stroke="#1e140d" stroke-width="1.3"/>
      <rect x="114.5" y="168" width="11" height="72" rx="3" fill="url(#{uid}-hatch-45)" opacity="0.4"/>
      <!-- Ornate Crossbar of Venus -->
      <path d="M90,204 L150,204 L146,214 L94,214 Z" fill="#c47144" stroke="#1e140d" stroke-width="1.25"/>
      <circle cx="90" cy="209" r="4.2" fill="#d98c5c" stroke="#1e140d" stroke-width="1.0"/>
      <circle cx="150" cy="209" r="4.2" fill="#d98c5c" stroke="#1e140d" stroke-width="1.0"/>
      <circle cx="120" cy="209" r="5.5" fill="#5e8a70" stroke="#1e140d" stroke-width="1.0"/>

      <!-- Chased Copper Mirror Bezel -->
      <circle cx="120" cy="126" r="46" fill="#c47144" stroke="#1e140d" stroke-width="1.5"/>
      <circle cx="120" cy="126" r="42" fill="none" stroke="#f0c9a2" stroke-width="0.9" stroke-dasharray="3,2"/>
      <circle cx="120" cy="126" r="37" fill="#d99466" stroke="#1e140d" stroke-width="1.15"/>

      <!-- Gleaming Specular Copper Mirror Glass -->
      <circle cx="120" cy="126" r="33" fill="#f3ebd6" stroke="#1e140d" stroke-width="1.0"/>
      <circle cx="120" cy="126" r="33" fill="url(#{uid}-stipple)" opacity="0.55"/>
      <!-- Diagonal gleam bands across mirror -->
      <path d="M96,110 L134,148" stroke="#ffffff" stroke-width="5.5" stroke-opacity="0.72" stroke-linecap="round"/>
      <path d="M106,100 L144,138" stroke="#ffffff" stroke-width="2.2" stroke-opacity="0.65" stroke-linecap="round"/>
      <!-- Subtle reflected Venusian star inside mirror -->
      <path d="M120,108 L122.8,123.2 L138,126 L122.8,128.8 L120,144 L117.2,128.8 L102,126 L117.2,123.2 Z"
            fill="#c47144" fill-opacity="0.38" stroke="#1e140d" stroke-width="0.8"/>

      <!-- Crown finial atop mirror -->
      <path d="M112,80 Q120,66 128,80 Z" fill="#5b8269" stroke="#1e140d" stroke-width="1.0"/>
      <circle cx="120" cy="68" r="2.6" fill="#d98c5c" stroke="#1e140d" stroke-width="0.85"/>
    </g>
  </g>"""

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7.5 0 255 340" width="960" height="1280">
  {paper_defs(uid, bg_center="#f4ead5", bg_mid="#e6d6b8", bg_edge="#cab48f", hatch_ink="#2a1d14", sky_ink="#3a4c40")}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-paper)"/>
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-laid)"/>
  {body}
  {foxing_specks(uid)}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-vignette)" pointer-events="none"/>
  {renaissance_frame(uid, "TAB. IV", "SPECULUM CYPRIUM · VENUS", "CUPRUM · VENUS", accent="#527861", rivet_fill="#b56038")}
</svg>
"""


# =============================================================================
# 5. METAL-IRON: FERRUM · MARS (TAB. V)
# =============================================================================
def gen_metal_iron() -> str:
    uid = "miron"
    rng = rng_for(uid)
    sparks = []
    for _ in range(36):
        sx = round(rng.uniform(42, 198), 1)
        sy = round(rng.uniform(52, 224), 1)
        ang = rng.uniform(-2.6, -0.5)
        ln = rng.uniform(4, 11)
        ex = sx + math.cos(ang) * ln
        ey = sy + math.sin(ang) * ln
        col = rng.choice(["#d95826", "#e89e38", "#2a1812"])
        sparks.append(f'<line x1="{sx}" y1="{sy}" x2="{ex:.1f}" y2="{ey:.1f}" stroke="{col}" stroke-width="0.95" stroke-linecap="round"/>')

    # Rivets around iron buckler shield
    rivets = []
    for i in range(12):
        rad = math.radians(i * 30)
        rx = 108 + math.cos(rad) * 37
        ry = 136 + math.sin(rad) * 37
        rivets.append(f'<circle cx="{rx:.1f}" cy="{ry:.1f}" r="2.0" fill="#d4cab8" stroke="#18120e" stroke-width="0.7"/>')

    body = f"""
  <g clip-path="url(#{uid}-inner-clip)">
    <!-- Smoky cross-hatched iron forge interior -->
    <rect x="20" y="34" width="200" height="252" fill="#524640" fill-opacity="0.34"/>
    <rect x="20" y="34" width="200" height="252" fill="url(#{uid}-cross-dense)" opacity="0.58"/>

    <!-- Crimson forge glow behind anvil & shield -->
    <radialGradient id="{uid}-ember" cx="50%" cy="68%" r="55%">
      <stop offset="0%" stop-color="#c94626" stop-opacity="0.55"/>
      <stop offset="55%" stop-color="#7c281c" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#221814" stop-opacity="0"/>
    </radialGradient>
    <rect x="20" y="34" width="200" height="252" fill="url(#{uid}-ember)"/>

    <!-- Flying forge sparks -->
    <g>{"".join(sparks)}</g>

    <!-- Diagonal Martial Spear piercing upward-right (forming Mars ♂ with shield) -->
    <g>
      <!-- Spear shaft passing behind shield -->
      <line x1="48" y1="196" x2="188" y2="56" stroke="#16100c" stroke-width="5.2" stroke-linecap="round"/>
      <line x1="48" y1="196" x2="188" y2="56" stroke="#8c7a68" stroke-width="2.2" stroke-linecap="round"/>
      <!-- Broad Leaf-Shaped Iron Spearhead -->
      <polygon points="198,46 168,58 178,66 186,76" fill="#9ea3a6" stroke="#16100c" stroke-width="1.3" stroke-linejoin="round"/>
      <polygon points="198,46 178,66 186,76" fill="#5f6468"/>
      <line x1="176" y1="68" x2="196" y2="48" stroke="#f0ebe0" stroke-width="0.8"/>
      <!-- Spear butt-cap -->
      <polygon points="44,200 54,194 50,190" fill="#6f7478" stroke="#16100c" stroke-width="0.9"/>
    </g>

    <!-- Heavy Riveted Iron Buckler Shield (Mars Circle) -->
    <g>
      <circle cx="108" cy="136" r="44" fill="#6d7276" stroke="#14100d" stroke-width="1.6"/>
      <circle cx="108" cy="136" r="44" fill="url(#{uid}-cross)" opacity="0.55"/>
      <circle cx="108" cy="136" r="33" fill="#8d9194" stroke="#14100d" stroke-width="1.15"/>
      <!-- Crimson martial quadrant cross on shield -->
      <path d="M108,103 A33,33 0 0,1 141,136 L108,136 Z" fill="#9c3224" fill-opacity="0.78" stroke="#14100d" stroke-width="0.8"/>
      <path d="M108,169 A33,33 0 0,1 75,136 L108,136 Z" fill="#9c3224" fill-opacity="0.78" stroke="#14100d" stroke-width="0.8"/>
      <!-- Central spiked iron shield boss (umbo) -->
      <circle cx="108" cy="136" r="13" fill="#b4b7b8" stroke="#14100d" stroke-width="1.3"/>
      <circle cx="108" cy="136" r="13" fill="url(#{uid}-hatch-45)" opacity="0.45"/>
      <circle cx="108" cy="136" r="4.5" fill="#2c2420" stroke="#14100d" stroke-width="0.9"/>
      <circle cx="106.5" cy="134.5" r="1.4" fill="#f0eae0"/>
      <g>{"".join(rivets)}</g>
    </g>

    <!-- Heavy Forged Smithing Anvil & Glowing Hearth Bed (Lower Foreground) -->
    <g>
      <!-- Forge stone hearth base -->
      <rect x="20" y="256" width="200" height="30" fill="#3a2c24" stroke="#14100d" stroke-width="1.1"/>
      <rect x="20" y="256" width="200" height="30" fill="url(#{uid}-cross)"/>
      <!-- Glowing red-hot iron bar / embers beneath anvil -->
      <path d="M36,256 Q62,240 84,256 M156,256 Q178,240 204,256" fill="#d45526" stroke="#14100d" stroke-width="0.8"/>
      <!-- Anvil silhouette -->
      <path d="M54,216 L168,216 L196,222 L166,232 L152,232 L144,248 L164,258 L76,258 L96,248 L88,232 L72,232 L54,224 Z"
            fill="#56595c" stroke="#14100d" stroke-width="1.45" stroke-linejoin="round"/>
      <path d="M54,216 L168,216 L196,222 L166,232 L152,232 L144,248 L164,258 L76,258 L96,248 L88,232 L72,232 L54,224 Z"
            fill="url(#{uid}-cross-dense)" opacity="0.5"/>
      <!-- Anvil top steel face highlight -->
      <polygon points="56,216 168,216 164,221 58,221" fill="#c2c6c8" stroke="#14100d" stroke-width="0.8"/>
      <!-- Blacksmith Hammer resting across anvil -->
      <line x1="128" y1="215" x2="176" y2="196" stroke="#14100d" stroke-width="4.2" stroke-linecap="round"/>
      <line x1="128" y1="215" x2="176" y2="196" stroke="#a67c52" stroke-width="2.0" stroke-linecap="round"/>
      <rect x="114" y="201" width="22" height="12" rx="1.5" transform="rotate(-22 125 207)"
            fill="#7b8084" stroke="#14100d" stroke-width="1.15"/>
    </g>
  </g>"""

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7.5 0 255 340" width="960" height="1280">
  {paper_defs(uid, bg_center="#efe4d2", bg_mid="#dfd0b8", bg_edge="#bfa98b", hatch_ink="#1c1511", sky_ink="#261d18")}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-paper)"/>
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-laid)"/>
  {body}
  {foxing_specks(uid)}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-vignette)" pointer-events="none"/>
  {renaissance_frame(uid, "TAB. V", "VIS MARTIS · FERRUM", "FERRUM · MARS", accent="#943224", rivet_fill="#8c2e22")}
</svg>
"""


# =============================================================================
# 6. METAL-TIN: STANNUM · IUPPITER (TAB. VI)
# =============================================================================
def gen_metal_tin() -> str:
    uid = "mtin"
    body = f"""
  <g clip-path="url(#{uid}-inner-clip)">
    <!-- Storm-slate engraved sky -->
    <rect x="20" y="34" width="200" height="172" fill="#637482" fill-opacity="0.42"/>
    {engraved_sky_lines(uid, x0=20, y0=34, x1=220, y1=188, ink="#25313b")}

    <!-- Swirling Renaissance Cumulus Storm Clouds across top -->
    <g fill="#ebe3cf" stroke="#1b2229" stroke-width="1.05">
      <path d="M18,74 Q32,52 54,60 Q68,42 96,52 Q118,38 144,50 Q172,42 188,60 Q210,54 222,74 L222,94 Q196,102 174,90 Q150,104 120,92 Q90,104 66,90 Q42,100 18,92 Z"/>
    </g>
    <path d="M24,84 Q48,92 70,82 Q96,94 122,82 Q150,94 176,82 Q198,90 216,84"
          fill="none" stroke="#4a5864" stroke-width="0.8"/>
    <path d="M18,74 Q32,52 54,60 Q68,42 96,52 Q118,38 144,50 Q172,42 188,60 Q210,54 222,74 L222,94 Q196,102 174,90 Q150,104 120,92 Q90,104 66,90 Q42,100 18,92 Z"
          fill="url(#{uid}-hatch-45)" opacity="0.32"/>

    <!-- Jovian Double-Barbed Fulmen (Thunderbolt) & Jupiter Glyph (♃) -->
    <g>
      <!-- Twin diagonal lightning bolts radiating from storm center -->
      <polygon points="118,86 78,124 94,126 62,162 104,132 88,130 124,94"
               fill="#e3b64b" stroke="#18130d" stroke-width="1.05" stroke-linejoin="round"/>
      <polygon points="122,86 162,124 146,126 178,162 136,132 152,130 116,94"
               fill="#e3b64b" stroke="#18130d" stroke-width="1.05" stroke-linejoin="round"/>

      <!-- Central Jovian Emblem Medallion with Jupiter Glyph (♃) -->
      <circle cx="120" cy="128" r="28" fill="#d5dce0" stroke="#181c20" stroke-width="1.45"/>
      <circle cx="120" cy="128" r="23.5" fill="#f3ede0" stroke="#181c20" stroke-width="0.8"/>
      <circle cx="120" cy="128" r="23.5" fill="url(#{uid}-stipple)" opacity="0.5"/>
      <!-- Drawn Jupiter Glyph ♃ -->
      <path d="M107,118 C107,108 122,108 122,118 C122,126 112,132 106,135 L134,135"
            fill="none" stroke="#181c20" stroke-width="3.0" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="126" y1="112" x2="126" y2="146" stroke="#181c20" stroke-width="3.0" stroke-linecap="round"/>
    </g>

    <!-- Classical Carved Stone Plinth, Pewter Chalice & Stamped Tin Ingots -->
    <g>
      <!-- Ground & plinth -->
      <rect x="20" y="206" width="200" height="80" fill="#cfc5b0" stroke="#1a1815" stroke-width="1.0"/>
      <rect x="20" y="206" width="200" height="80" fill="url(#{uid}-hatch-m45)" opacity="0.4"/>
      <rect x="40" y="246" width="160" height="28" fill="#ded4bf" stroke="#1a1815" stroke-width="1.2"/>
      <rect x="46" y="251" width="148" height="18" fill="none" stroke="#4a5864" stroke-width="0.65"/>

      <!-- Flanking Oak Leaves (Sacred to Jupiter) -->
      <g fill="#6d8258" fill-opacity="0.72" stroke="#1a1815" stroke-width="0.8">
        <path d="M46,244 C34,232 32,216 44,204 C48,214 54,210 56,222 C60,224 58,236 46,244 Z"/>
        <path d="M194,244 C206,232 208,216 196,204 C192,214 186,210 184,222 C180,224 182,236 194,244 Z"/>
      </g>

      <!-- Stamped Pewter / Tin Ingots on Left & Right -->
      <polygon points="48,246 56,230 88,230 94,246" fill="#bfc8ce" stroke="#181c20" stroke-width="1.15"/>
      <polygon points="56,230 88,230 84,235 60,235" fill="#e5ecee" stroke="#181c20" stroke-width="0.6"/>
      <polygon points="146,246 152,230 184,230 192,246" fill="#bfc8ce" stroke="#181c20" stroke-width="1.15"/>
      <polygon points="152,230 184,230 180,235 156,235" fill="#e5ecee" stroke="#181c20" stroke-width="0.6"/>

      <!-- Royal Pewter Goblet / Chalice in Center -->
      <path d="M100,180 L140,180 Q138,212 120,218 Q102,212 100,180 Z"
            fill="#c4cdd2" stroke="#181c20" stroke-width="1.3"/>
      <path d="M120,180 L140,180 Q138,212 120,218 Z" fill="url(#{uid}-cross)" opacity="0.5"/>
      <ellipse cx="120" cy="180" rx="20" ry="4.5" fill="#e4ebee" stroke="#181c20" stroke-width="1.1"/>
      <!-- Knop & stem -->
      <rect x="115.5" y="218" width="9" height="18" fill="#adb8bf" stroke="#181c20" stroke-width="1.1"/>
      <ellipse cx="120" cy="227" rx="8" ry="3.8" fill="#d8a944" stroke="#181c20" stroke-width="0.95"/>
      <!-- Foot -->
      <path d="M102,246 Q108,236 120,236 Q132,236 138,246 Z" fill="#bfc8ce" stroke="#181c20" stroke-width="1.2"/>
    </g>
  </g>"""

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7.5 0 255 340" width="960" height="1280">
  {paper_defs(uid, bg_center="#f0ece0", bg_mid="#e0dac8", bg_edge="#c1b9a2", hatch_ink="#20262c", sky_ink="#24303a")}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-paper)"/>
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-laid)"/>
  {body}
  {foxing_specks(uid)}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-vignette)" pointer-events="none"/>
  {renaissance_frame(uid, "TAB. VI", "FULMEN IOVIS · STANNUM", "STANNUM · IUPPITER", accent="#4c6478", rivet_fill="#b58932")}
</svg>
"""


# =============================================================================
# 7. METAL-LEAD: PLUMBUM · SATURNUS (TAB. VII)
# =============================================================================
def gen_metal_lead() -> str:
    uid = "mlead"
    # Masonry courses in background crypt arch
    bricks = []
    for row in range(10):
        y = 38 + row * 24
        bricks.append(f'<line x1="20" y1="{y}" x2="220" y2="{y}" stroke="#261f1a" stroke-width="0.5" stroke-opacity="0.45"/>')
        off = 18 if row % 2 else 0
        for col in range(5):
            x = 24 + off + col * 42
            bricks.append(f'<line x1="{x}" y1="{y}" x2="{x}" y2="{y+24}" stroke="#261f1a" stroke-width="0.5" stroke-opacity="0.4"/>')

    body = f"""
  <g clip-path="url(#{uid}-inner-clip)">
    <!-- Heavy brooding Nigredo stone vault -->
    <rect x="20" y="34" width="200" height="252" fill="#5e554c" fill-opacity="0.38"/>
    <rect x="20" y="34" width="200" height="252" fill="url(#{uid}-cross-dense)" opacity="0.62"/>
    <g>{"".join(bricks)}</g>

    <!-- Recessed Dark Crypt Archway -->
    <path d="M40,286 L40,126 A80,74 0 0,1 200,126 L200,286 Z" fill="#2c2622" stroke="#14100d" stroke-width="1.5"/>
    <path d="M48,286 L48,128 A72,66 0 0,1 192,128 L192,286 Z" fill="#cfc5b2" stroke="#14100d" stroke-width="1.1"/>
    <path d="M48,286 L48,128 A72,66 0 0,1 192,128 L192,286 Z" fill="url(#{uid}-h-fine)" opacity="0.58"/>

    <!-- Saturnian Scythe crossed behind Hourglass -->
    <g>
      <!-- Curved sweeping iron scythe blade -->
      <path d="M168,94 C132,64 78,66 52,102 C82,84 128,84 162,108 Z"
            fill="#888c8f" stroke="#14100d" stroke-width="1.35" stroke-linejoin="round"/>
      <path d="M168,94 C132,64 78,66 52,102 C82,84 128,84 162,108 Z"
            fill="url(#{uid}-hatch-45)" opacity="0.55"/>
      <path d="M58,98 C86,78 130,78 164,102" fill="none" stroke="#ece6d8" stroke-width="0.8"/>
      <!-- Wooden snath (handle) -->
      <path d="M164,96 Q156,162 174,252" fill="none" stroke="#14100d" stroke-width="5.2" stroke-linecap="round"/>
      <path d="M164,96 Q156,162 174,252" fill="none" stroke="#7c6348" stroke-width="2.4" stroke-linecap="round"/>
    </g>

    <!-- Massive Antique Saturnian Hourglass (Center Focal Subject) -->
    <g>
      <!-- Top & bottom turned lead/ebony caps -->
      <rect x="82" y="102" width="76" height="8" rx="1.5" fill="#4f4d4b" stroke="#14100d" stroke-width="1.25"/>
      <rect x="86" y="110" width="68" height="4.5" fill="#706d6a" stroke="#14100d" stroke-width="0.9"/>
      <rect x="82" y="218" width="76" height="8" rx="1.5" fill="#4f4d4b" stroke="#14100d" stroke-width="1.25"/>
      <rect x="86" y="213.5" width="68" height="4.5" fill="#706d6a" stroke="#14100d" stroke-width="0.9"/>
      <!-- Twin bronze/lead side pillars -->
      <rect x="88" y="114.5" width="4.5" height="99" fill="#6d6a66" stroke="#14100d" stroke-width="0.9"/>
      <rect x="147.5" y="114.5" width="4.5" height="99" fill="#6d6a66" stroke="#14100d" stroke-width="0.9"/>

      <!-- Glass bulbs -->
      <path d="M96,115 C96,144 114,158 118,164 C114,170 96,184 96,213 L144,213 C144,184 126,170 122,164 C126,158 144,144 144,115 Z"
            fill="#ebe4d3" fill-opacity="0.86" stroke="#14100d" stroke-width="1.2"/>
      <!-- Upper lead-ash sand -->
      <path d="M101,134 Q120,138 139,134 C135,148 124,158 120,162 C116,158 105,148 101,134 Z"
            fill="#56524e" stroke="#14100d" stroke-width="0.7"/>
      <!-- Trickling vertical grain stream -->
      <line x1="120" y1="163" x2="120" y2="196" stroke="#2c2825" stroke-width="1.1" stroke-dasharray="1.5,1.2"/>
      <!-- Lower accumulated leaden sand mound with faint golden seed inside -->
      <path d="M97,212 Q120,184 143,212 Z" fill="#4a4642" stroke="#14100d" stroke-width="0.8"/>
      <path d="M97,212 Q120,184 143,212 Z" fill="url(#{uid}-stipple)"/>
      <!-- Hidden spark of gold inside lead (all gold was once lead) -->
      <circle cx="120" cy="204" r="3.4" fill="#d4a03c" stroke="#14100d" stroke-width="0.7"/>
      <!-- Glass specular highlight -->
      <path d="M102,122 Q103,140 112,152" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" opacity="0.75"/>
      <path d="M102,206 Q103,188 112,176" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity="0.65"/>
    </g>

    <!-- Heavy Cracked Stone Sarcophagus Plinth & Saturn Glyph (♄) -->
    <g>
      <rect x="44" y="226" width="152" height="58" fill="#8b847a" stroke="#14100d" stroke-width="1.35"/>
      <rect x="44" y="226" width="152" height="58" fill="url(#{uid}-cross)" opacity="0.48"/>
      <!-- Engraved stone crack -->
      <path d="M62,226 L68,242 L61,254 L70,270" fill="none" stroke="#14100d" stroke-width="0.9"/>
      <!-- Recessed stone cartouche with Saturn Glyph (♄) -->
      <rect x="92" y="234" width="56" height="42" fill="#d9d1c1" stroke="#14100d" stroke-width="1.1"/>
      <path d="M114,240 L114,267 M108,246 L122,246 M114,254 C122,248 129,252 127,260 C125,266 122,268 128,270"
            fill="none" stroke="#1a1614" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Hanging Plumb-Bob on Left -->
      <line x1="68" y1="126" x2="68" y2="196" stroke="#14100d" stroke-width="0.9"/>
      <polygon points="68,214 61,196 75,196" fill="#636669" stroke="#14100d" stroke-width="1.1"/>
      <line x1="68" y1="196" x2="68" y2="213" stroke="#d8d4cc" stroke-width="0.6"/>
    </g>
  </g>"""

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7.5 0 255 340" width="960" height="1280">
  {paper_defs(uid, bg_center="#e9e1cf", bg_mid="#d7ccb4", bg_edge="#b4a68b", hatch_ink="#1c1814", sky_ink="#26201b")}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-paper)"/>
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-laid)"/>
  {body}
  {foxing_specks(uid)}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-vignette)" pointer-events="none"/>
  {renaissance_frame(uid, "TAB. VII", "NIGREDO · SATURNUS", "PLUMBUM · SATURNUS", accent="#524c46", rivet_fill="#3e3b38")}
</svg>
"""


# =============================================================================
# 8. CN-TAIJI: TAIJITU · 太极图 (TAB. VIII — Song-Ming Woodblock Cosmogram)
# =============================================================================
def gen_cn_taiji() -> str:
    uid = "cntaiji"
    # Accurate Xiantian Bagua (先天八卦) around the Taiji diagram (top=Qian ☰, bottom=Kun ☷)
    # Each trigram listed from inner yao (closest to center) to outer yao: 1=yang (solid), 0=yin (broken)
    trigrams = [
        (0,   "乾", (1, 1, 1)),  # Top (South in Xiantian)
        (45,  "巽", (0, 1, 1)),  # Top-Right (SW)
        (90,  "坎", (0, 1, 0)),  # Right (West)
        (135, "艮", (0, 0, 1)),  # Bottom-Right (NW)
        (180, "坤", (0, 0, 0)),  # Bottom (North)
        (225, "震", (1, 0, 0)),  # Bottom-Left (NE)
        (270, "离", (1, 0, 1)),  # Left (East)
        (315, "兑", (1, 1, 0)),  # Top-Left (SE)
    ]

    cx, cy = 120, 160
    bagua_svg = []
    for deg, _label, yaos in trigrams:
        # Draw each trigram rotated around (cx, cy)
        bars = []
        for idx, is_yang in enumerate(yaos):
            y_pos = -65 - idx * 5.6  # inner to outer
            if is_yang:
                bars.append(f'<rect x="-15" y="{y_pos:.1f}" width="30" height="3.2" fill="#18120e"/>')
            else:
                bars.append(f'<rect x="-15" y="{y_pos:.1f}" width="12.5" height="3.2" fill="#18120e"/>')
                bars.append(f'<rect x="2.5" y="{y_pos:.1f}" width="12.5" height="3.2" fill="#18120e"/>')
        bagua_svg.append(f'<g transform="translate({cx},{cy}) rotate({deg})">{"".join(bars)}</g>')

    # Engraved radiating woodblock stipple/chisel aura between Taiji and Bagua
    rays = []
    for deg in range(0, 360, 6):
        rad = math.radians(deg)
        x0, y0 = cx + math.cos(rad) * 48, cy + math.sin(rad) * 48
        x1, y1 = cx + math.cos(rad) * 58, cy + math.sin(rad) * 58
        rays.append(f'<line x1="{x0:.1f}" y1="{y0:.1f}" x2="{x1:.1f}" y2="{y1:.1f}" stroke="#8c3224" stroke-width="0.65" stroke-opacity="0.55"/>')

    # Traditional woodblock corner cloud scrolls (祥云)
    def corner_cloud(tx, ty, sx=1, sy=1):
        return f"""
      <g transform="translate({tx},{ty}) scale({sx},{sy})" fill="none" stroke="#2c2017" stroke-width="1.05" stroke-linecap="round">
        <path d="M0,0 C12,0 16,6 14,12 C12,17 6,16 7,11 C8,7 14,8 22,6 C28,4 32,9 29,14 C26,18 20,17 22,12"/>
        <path d="M0,6 C6,6 8,12 6,20 C4,26 10,30 14,26 C17,22 14,18 10,20"/>
      </g>"""

    body = f"""
  <!-- Song-Ming Archival Woodblock Frame (四周双边) -->
  <g class="woodblock-frame">
    <rect x="0.5" y="8" width="239" height="324" fill="none" stroke="#18120e" stroke-width="2.2"/>
    <rect x="5" y="12.5" width="230" height="315" fill="none" stroke="#18120e" stroke-width="0.8"/>
    <rect x="8" y="15.5" width="224" height="309" fill="none" stroke="#a63224" stroke-width="0.65"/>

    <!-- Top classical header -->
    <text x="120" y="30" text-anchor="middle" font-family="{CJK_SERIF}" font-size="11.5" font-weight="bold"
          letter-spacing="4" fill="#18120e">太極先天圖</text>
    <text x="225" y="25" text-anchor="end" font-family="{SERIF}" font-size="6.4" font-style="italic"
          fill="#5a3b2a">TAB. VIII</text>
    <line x1="20" y1="36" x2="220" y2="36" stroke="#18120e" stroke-width="1.1"/>
    <line x1="20" y1="38.5" x2="220" y2="38.5" stroke="#a63224" stroke-width="0.55"/>

    <!-- Inner plate ground with subtle Xuan bamboo grain -->
    <rect x="20" y="38.5" width="200" height="247" fill="#f3ead4" fill-opacity="0.4"/>
    <rect x="20" y="38.5" width="200" height="247" fill="url(#{uid}-stipple)" opacity="0.32"/>

    <!-- Top spandrel cloud scrolls (祥云) & subtle bottom corner fretwork (cleanly framing twin seals) -->
    {corner_cloud(26, 46, 1, 1)}
    {corner_cloud(214, 46, -1, 1)}
    <g fill="none" stroke="#2c2017" stroke-width="0.85">
      <path d="M23,282 L39,282 M23,282 L23,274"/>
      <path d="M217,282 L201,282 M217,282 L217,274"/>
    </g>

    <!-- Outer Octagonal Ming Woodblock Compass Ring -->
    <circle cx="{cx}" cy="{cy}" r="88" fill="none" stroke="#18120e" stroke-width="1.35"/>
    <circle cx="{cx}" cy="{cy}" r="84.5" fill="none" stroke="#a63224" stroke-width="0.7" stroke-dasharray="2.5,1.8"/>
    <circle cx="{cx}" cy="{cy}" r="59.5" fill="none" stroke="#18120e" stroke-width="0.9"/>

    <!-- Radiating vermilion chisel ticks -->
    <g>{"".join(rays)}</g>

    <!-- Eight Trigrams (先天八卦) -->
    <g>{"".join(bagua_svg)}</g>

    <!-- Central Hand-Cut Taijitu (Yin-Yang) -->
    <g>
      <!-- Outer bold sumi ring -->
      <circle cx="{cx}" cy="{cy}" r="45.5" fill="#f4ecd8" stroke="#16110d" stroke-width="2.4"/>
      <!-- Yin (black) S-curve half -->
      <path d="M{cx},{cy-45} A45,45 0 0,1 {cx},{cy+45} A22.5,22.5 0 0,1 {cx},{cy} A22.5,22.5 0 0,0 {cx},{cy-45} Z"
            fill="#1a1410"/>
      <!-- Subtle woodcut chisel highlight inside Yin -->
      <path d="M{cx+28},{cy-24} A38,38 0 0,1 {cx+24},{cy+30}" fill="none" stroke="#efe6cf" stroke-width="0.7" stroke-opacity="0.28" stroke-dasharray="6,3"/>
      <!-- Subtle burin shading on Yang edge -->
      <path d="M{cx-28},{cy+22} A38,38 0 0,1 {cx-24},{cy-28}" fill="none" stroke="#1a1410" stroke-width="0.65" stroke-opacity="0.24" stroke-dasharray="5,3"/>
      <!-- Yang-in-Yin & Yin-in-Yang eyes -->
      <circle cx="{cx}" cy="{cy-22.5}" r="7.2" fill="#1a1410"/>
      <circle cx="{cx}" cy="{cy-22.5}" r="2.2" fill="#f4ecd8" fill-opacity="0.18"/>
      <circle cx="{cx}" cy="{cy+22.5}" r="7.2" fill="#f4ecd8" stroke="#1a1410" stroke-width="0.9"/>
    </g>

    <!-- Twin Cinnabar Vermilion Collector Seal Stamps (朱文印 / 白文印) -->
    <g>
      <!-- Left seal: 陰陽 -->
      <rect x="26" y="238" width="18" height="32" rx="1.5" fill="#a82f22" stroke="#7d1f16" stroke-width="0.8"/>
      <rect x="28" y="240" width="14" height="28" fill="none" stroke="#f4ead4" stroke-width="0.7"/>
      <text x="35" y="252" text-anchor="middle" font-family="{CJK_SERIF}" font-size="9.5" font-weight="bold" fill="#f4ead4">陰</text>
      <text x="35" y="264" text-anchor="middle" font-family="{CJK_SERIF}" font-size="9.5" font-weight="bold" fill="#f4ead4">陽</text>

      <!-- Right seal: 生化 -->
      <rect x="196" y="238" width="18" height="32" rx="1.5" fill="none" stroke="#a82f22" stroke-width="1.3"/>
      <text x="205" y="252" text-anchor="middle" font-family="{CJK_SERIF}" font-size="9.5" font-weight="bold" fill="#a82f22">生</text>
      <text x="205" y="264" text-anchor="middle" font-family="{CJK_SERIF}" font-size="9.5" font-weight="bold" fill="#a82f22">化</text>
    </g>

    <!-- Bottom Woodblock Colophon Plaque -->
    <line x1="20" y1="286" x2="220" y2="286" stroke="#18120e" stroke-width="1.1"/>
    <rect x="34" y="294" width="172" height="24" fill="#f4ead3" stroke="#18120e" stroke-width="1.25"/>
    <rect x="37" y="297" width="166" height="18" fill="none" stroke="#a63224" stroke-width="0.7"/>
    <text x="120" y="309.5" text-anchor="middle" font-family="{SERIF}" font-size="9.4" font-weight="bold"
          letter-spacing="1.2" fill="#18120e">TAIJITU · 太極圖</text>
  </g>"""

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="-7.5 0 255 340" width="960" height="1280">
  {paper_defs(uid, bg_center="#f5edd9", bg_mid="#e8dbc0", bg_edge="#ccb894", hatch_ink="#1c1510", sky_ink="#261c15")}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-paper)"/>
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-laid)"/>
  {body}
  {foxing_specks(uid, count=42)}
  <rect x="-8" y="-1" width="256" height="342" fill="url(#{uid}-vignette)" pointer-events="none"/>
</svg>
"""


PLATES = [
    (
        "metal-gold",
        gen_metal_gold,
        "Aurum (Sol) — Solar-in-Splendour & Refining Pedestal Copperplate",
        "Radiating burin sunbeams, anthropomorphized Sol face, crowned golden orb (☉), laurel fronds, and crucible flame niche on laid rag paper.",
    ),
    (
        "metal-silver",
        gen_metal_silver,
        "Argentum (Luna) — Nocturnal Crescent & Silver Reflection Basin Copperplate",
        "Cross-hatched Prussian-indigo starlit sky, engraved lunar crescent (☽) with Morning Star, scalloped silver mirror-basin, and Albedo lilies.",
    ),
    (
        "metal-quicksilver",
        gen_metal_quicksilver,
        "Hydrargyrum (Mercurius) — Winged Caduceus & Glass Alembic Copperplate",
        "Diagonal workshop hatching, winged Hermetic Mercury emblem (☿) with intertwined serpents rising from a bulbous alembic into twin receiving phials.",
    ),
    (
        "metal-copper",
        gen_metal_copper,
        "Cuprum (Venus) — Chased Copper Hand-Mirror & Cyprian Rose Arbor Copperplate",
        "Verdigris-framed Renaissance botanical niche, chased copper hand-mirror (♀), entwined climbing roses, and Cyprian sea-shell plinth.",
    ),
    (
        "metal-iron",
        gen_metal_iron,
        "Ferrum (Mars) — Forged Anvil, Buckler Shield & Martial Spear Copperplate",
        "Cross-hatched forge interior, crimson ember glow, riveted iron buckler pierced by a diagonal spear (♂), smithing anvil, hammer, and rising sparks.",
    ),
    (
        "metal-tin",
        gen_metal_tin,
        "Stannum (Iuppiter) — Storm Clouds, Jovian Fulmen & Pewter Chalice Copperplate",
        "Engraved storm-slate sky, swirling cumulus clouds, double-barbed golden fulmen thunderbolt with Jupiter glyph (♃), royal pewter chalice, ingots, and oak leaves.",
    ),
    (
        "metal-lead",
        gen_metal_lead,
        "Plumbum (Saturnus) — Nigredo Crypt, Hourglass & Saturnian Scythe Copperplate",
        "Vaulted stone crypt masonry, crossed Saturnian iron scythe and antique hourglass with hidden golden seed, plumb-bob weight, and carved Saturn glyph (♄).",
    ),
    (
        "cn-taiji",
        gen_cn_taiji,
        "Taijitu (太极) — Song-Ming Woodblock Yin-Yang & Xiantian Bagua Cosmogram",
        "Authentic Chinese antique woodblock print (四周双边) with spandrel cloud scrolls, radiating vermilion chisel ticks, accurate Xiantian Eight Trigrams, bold Taiji whirl, and twin cinnabar seals.",
    ),
]


def compute_dhash(gray: Image.Image) -> int:
    small = gray.resize((9, 8), Image.Resampling.LANCZOS)
    px = list(small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata())
    bits = 0
    for row in range(8):
        base = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
    return bits


def hamming(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def compute_metrics(path: Path) -> dict:
    size_bytes = path.stat().st_size
    with Image.open(path) as im:
        w, h = im.size
        rgb = im.convert("RGB")
        gray = rgb.convert("L")
        std = round(ImageStat.Stat(gray).stddev[0], 2)
        entropy_gray = round(gray.entropy(), 3)
        edges = gray.filter(ImageFilter.FIND_EDGES)
        edge_mean = round(ImageStat.Stat(edges).mean[0], 2)
        edge_hist = edges.histogram()
        total_px = sum(edge_hist) or 1
        edge_pct = round(100.0 * sum(edge_hist[31:]) / total_px, 2)
        hist = gray.histogram()

        def pct(q: float) -> int:
            acc = 0
            target = total_px * q
            for i, c in enumerate(hist):
                acc += c
                if acc >= target:
                    return i
            return 255

        p05, p95 = pct(0.05), pct(0.95)
        dh = compute_dhash(gray)
    return {
        "w": w,
        "h": h,
        "bytes": size_bytes,
        "kb": round(size_bytes / 1024.0, 1),
        "std": std,
        "p05": p05,
        "p95": p95,
        "spread": p95 - p05,
        "entropy": entropy_gray,
        "edge_mean": edge_mean,
        "edge_pct": edge_pct,
        "dhash": dh,
    }


def render_one(cid: str, svg_fn, tmpdir: Path) -> tuple[str, dict, int]:
    svg_text = svg_fn()
    html_path = tmpdir / f"{cid}.html"
    png_path = tmpdir / f"{cid}.png"
    out_webp = CARDS_DIR / f"{cid}.webp"
    html_path.write_text(
        f"""<!doctype html><html><body style="margin:0;padding:0;background:#e5d4b0;overflow:hidden;">
{svg_text}
</body></html>""",
        encoding="utf-8",
    )
    subprocess.run(
        [
            CHROME_BIN,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--hide-scrollbars",
            "--force-device-scale-factor=1",
            f"--window-size={W},{H}",
            f"--screenshot={png_path}",
            f"file://{html_path}",
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    chosen_q = 52
    with Image.open(png_path) as raw:
        im = raw.convert("RGB").resize((480, 640), Image.Resampling.LANCZOS)
        im = im.filter(ImageFilter.UnsharpMask(radius=0.8, percent=55, threshold=2))
        for q in (88, 84, 80, 76, 72, 68, 64, 60, 56, 52, 48):
            im.save(out_webp, "WEBP", quality=q, method=6)
            chosen_q = q
            if out_webp.stat().st_size <= MAX_WEBP_BYTES:
                break
    return cid, compute_metrics(out_webp), chosen_q


def build_contact_sheet(ids: list[str], out_path: Path) -> None:
    cols, rows = 4, 2
    tw, th = 270, 360
    pad_x, pad_y = 22, 26
    margin_x, top_h, cap_h = 28, 64, 28
    sheet_w = margin_x * 2 + cols * tw + (cols - 1) * pad_x
    sheet_h = top_h + rows * (th + cap_h) + (rows - 1) * pad_y + 24
    sheet = Image.new("RGB", (sheet_w, sheet_h), (27, 22, 18))
    draw = ImageDraw.Draw(sheet)
    title = "WAVE 2 ART ELEVATION - BATCH 17: SET-METALS (7) & SET-MISC (1)  [480x640 WebP]"
    draw.text((margin_x, 22), title, fill=(242, 228, 196))
    for idx, cid in enumerate(ids):
        r, c = divmod(idx, cols)
        x = margin_x + c * (tw + pad_x)
        y = top_h + r * (th + cap_h + pad_y)
        p = CARDS_DIR / f"{cid}.webp"
        kb = p.stat().st_size / 1024.0
        with Image.open(p) as im:
            thumb = im.convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(thumb, (x, y))
        draw.text((x + 4, y + th + 6), f"{cid}.webp ({kb:.1f} KB)", fill=(214, 197, 163))
    sheet.save(out_path)


def main() -> int:
    CARDS_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_OUT.parent.mkdir(parents=True, exist_ok=True)

    target_filter = set(sys.argv[1:]) if len(sys.argv) > 1 else None
    plates_to_run = [p for p in PLATES if not target_filter or p[0] in target_filter]

    print(f"Rendering {len(plates_to_run)} archival plates at {W}x{H} -> 480x640 WebP (<= 55 KB)...")
    results: dict[str, dict] = {}
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            futs = [ex.submit(render_one, cid, fn, tdir) for cid, fn, _, _ in plates_to_run]
            for f in concurrent.futures.as_completed(futs):
                cid, m, q = f.result()
                results[cid] = m
                print(
                    f"  {cid:18s} | {m['w']}x{m['h']} | {m['kb']:4.1f} KB (q={q}) | "
                    f"ent={m['entropy']:.2f} | edge={m['edge_mean']:5.1f} ({m['edge_pct']:4.1f}%) | "
                    f"std={m['std']:5.2f} | spread={m['spread']:3d} | dhash={m['dhash']:016x}"
                )

    all_ids = [cid for cid, _, _, _ in PLATES]
    all_metrics = {cid: results.get(cid) or compute_metrics(CARDS_DIR / f"{cid}.webp") for cid in all_ids}

    failures = []
    for cid, m in all_metrics.items():
        if (m["w"], m["h"]) != (480, 640):
            failures.append(f"{cid}: dim {m['w']}x{m['h']} != 480x640")
        if m["bytes"] > MAX_WEBP_BYTES:
            failures.append(f"{cid}: size {m['kb']} KB > 55 KB")
        if m["std"] < 22.0:
            failures.append(f"{cid}: stddev {m['std']} < 22")
        if m["spread"] < 90:
            failures.append(f"{cid}: spread {m['spread']} < 90")

    # Pairwise dHash within set-metals
    metals = all_ids[:7]
    min_metal_dist = 64
    min_metal_pair = ("", "")
    for i in range(len(metals)):
        for j in range(i + 1, len(metals)):
            d = hamming(all_metrics[metals[i]]["dhash"], all_metrics[metals[j]]["dhash"])
            if d < min_metal_dist:
                min_metal_dist = d
                min_metal_pair = (metals[i], metals[j])
            if d <= 6:
                failures.append(f"dHash collision in set-metals: {metals[i]} <-> {metals[j]} (dist={d} <= 6)")

    # Pairwise dHash in set-misc (cn-taiji vs folk-pentagram)
    with Image.open(CARDS_DIR / "folk-pentagram.webp") as fp:
        fp_dh = compute_dhash(fp.convert("L"))
    misc_dist = hamming(all_metrics["cn-taiji"]["dhash"], fp_dh)
    if misc_dist <= 6:
        failures.append(f"dHash collision in set-misc: cn-taiji <-> folk-pentagram (dist={misc_dist} <= 6)")

    # Write tools/fix-manifests/batch-17.json (sorted keys, v: 4, .webp)
    manifest = {}
    for cid, _, title, notes in sorted(PLATES, key=lambda x: x[0]):
        manifest[cid] = {
            "v": 4,
            "file": f"img/cards/{cid}.webp",
            "title": title,
            "artist": "Wave 2 Archival Engraving Atelier — Batch 17",
            "license": "CC0 / Original Archival Copperplate & Woodblock Plate",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "thumb": f"img/thumbs/{cid}.webp",
            "notes": notes,
        }
    MANIFEST_OUT.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    sheet_path = Path("/tmp/batch-17-contact-sheet.png")
    build_contact_sheet(all_ids, sheet_path)

    print(f"\nMin set-metals pairwise dHash distance: {min_metal_dist} ({min_metal_pair[0]} <-> {min_metal_pair[1]})")
    print(f"set-misc dHash distance (cn-taiji <-> folk-pentagram): {misc_dist}")
    print(f"Wrote {MANIFEST_OUT.relative_to(ROOT)} ({len(manifest)} entries) and {sheet_path}")

    if failures:
        print("\nQA GATE FAILURES:")
        for fl in failures:
            print("  ✖", fl)
        return 1
    print("\n✔ ALL 8 BATCH 17 WEBP PLATES PASSED QUANTITATIVE QA GATE!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
