#!/usr/bin/env python3
"""
Art Fix Batch 10 — Archival Printmaking & Engraving Plate Generator
Generates 28 museum-grade 480x640 WebP plates across Mesoamerica (8), Africa (8),
Inuit (5), and Celtic/Slavic (7), plus tools/fix-manifests/batch-10.json and QA reports.
"""
import concurrent.futures
import json
import math
import os
import random
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
FIX_MANIFEST_PATH = ROOT / "tools" / "fix-manifests" / "batch-10.json"
CHROME_BIN = "/usr/bin/google-chrome"
W, H = 960, 1280  # 2x supersampled SVG canvas -> 480x640 WebP

CARD_META = {
    # Mesoamerica (8)
    "meso-eagle-cactus": {
        "title": "鹰与仙人掌 (Tenochtitlan) — Codex Borgia Amate Engraving Plate",
        "artist": "Guild 8 Archival Codex Workshop (Batch 10)",
        "region": "meso",
    },
    "meso-haab": {
        "title": "哈布历 (Haab') — Carved Maya Limestone Solar Calendar Relief",
        "artist": "Guild 8 Archival Codex Workshop (Batch 10)",
        "region": "meso",
    },
    "meso-hunahpu": {
        "title": "胡纳赫普 (Hunahpu) — Dresden Codex Amate Bark-Paper Plate",
        "artist": "Guild 8 Archival Codex Workshop (Batch 10)",
        "region": "meso",
    },
    "meso-ixchel": {
        "title": "伊希切尔 (Ixchel) — Lunar Loom Codex Amate Plate",
        "artist": "Guild 8 Archival Codex Workshop (Batch 10)",
        "region": "meso",
    },
    "meso-longcount": {
        "title": "长计历 (Long Count) — Weathered Maya Limestone Stela Engraving",
        "artist": "Guild 8 Archival Codex Workshop (Batch 10)",
        "region": "meso",
    },
    "meso-mictlan": {
        "title": "米克特兰 (Mictlān) — Nine Terraces Codex Stone Relief Plate",
        "artist": "Guild 8 Archival Codex Workshop (Batch 10)",
        "region": "meso",
    },
    "meso-yaxche": {
        "title": "亚克斯切 (Yaxché) — Codex Borgia Ceiba World Tree Plate",
        "artist": "Guild 8 Archival Codex Workshop (Batch 10)",
        "region": "meso",
    },
    "meso-yumkaax": {
        "title": "尤姆卡克斯 (Yum Kaax) — Classic Maya Maize Relief Engraving",
        "artist": "Guild 8 Archival Codex Workshop (Batch 10)",
        "region": "meso",
    },
    # Africa (8)
    "afr-aje": {
        "title": "阿杰 (Ajé) — Yoruba Cowrie Vessel Ethnographic Copperplate",
        "artist": "Guild 8 Benin & Yoruba Ethnographic Press (Batch 10)",
        "region": "africa",
    },
    "afr-egungun": {
        "title": "埃贡贡 (Eégún) — Yoruba Ancestral Masquerade Woodcut Plate",
        "artist": "Guild 8 Benin & Yoruba Ethnographic Press (Batch 10)",
        "region": "africa",
    },
    "afr-erinle": {
        "title": "埃林勒 (Erinlè) — Forged Opa Staff Ethnographic Engraving",
        "artist": "Guild 8 Benin & Yoruba Ethnographic Press (Batch 10)",
        "region": "africa",
    },
    "afr-ibeji": {
        "title": "伊贝吉 (Ìbejì) — Carved Ere Ibeji Twin Ethnographic Plate",
        "artist": "Guild 8 Benin & Yoruba Ethnographic Press (Batch 10)",
        "region": "africa",
    },
    "afr-ogun": {
        "title": "奥贡 (Ògún) — Sacred Iron Forge & Mariwo Copperplate",
        "artist": "Guild 8 Benin & Yoruba Ethnographic Press (Batch 10)",
        "region": "africa",
    },
    "afr-olokun": {
        "title": "奥洛昆 (Olókun) — Benin Bronze Coral Crown & Mudfish Plate",
        "artist": "Guild 8 Benin & Yoruba Ethnographic Press (Batch 10)",
        "region": "africa",
    },
    "afr-yemoja": {
        "title": "耶曼贾 (Yemọja) — Indigo Adire & Silver Abebe Copperplate",
        "artist": "Guild 8 Benin & Yoruba Ethnographic Press (Batch 10)",
        "region": "africa",
    },
    "afr-yewa": {
        "title": "耶瓦 (Yèwá) — Moonlit River-Shrine & White Owl Engraving",
        "artist": "Guild 8 Benin & Yoruba Ethnographic Press (Batch 10)",
        "region": "africa",
    },
    # Inuit (5)
    "inuit-igloo": {
        "title": "雪屋 (Iglu) — Arctic Qulliq & Aurora Stonecut Plate",
        "artist": "Guild 8 Cape Dorset Stonecut & Scrimshaw Press (Batch 10)",
        "region": "inuit",
    },
    "inuit-lead": {
        "title": "冰间水道 (Sea-Ice Lead) — Arctic Pack-Ice Scrimshaw Engraving",
        "artist": "Guild 8 Cape Dorset Stonecut & Scrimshaw Press (Batch 10)",
        "region": "inuit",
    },
    "inuit-malina": {
        "title": "玛丽娜 (Malina) — Solar Torch Cape Dorset Stonecut Plate",
        "artist": "Guild 8 Cape Dorset Stonecut & Scrimshaw Press (Batch 10)",
        "region": "inuit",
    },
    "inuit-nanook": {
        "title": "纳努克 (Nanook) — Polar Bear Ivory Scrimshaw & Stonecut Plate",
        "artist": "Guild 8 Cape Dorset Stonecut & Scrimshaw Press (Batch 10)",
        "region": "inuit",
    },
    "inuit-sedna": {
        "title": "塞德娜 (Sedna) — Sea-Goddess Currents Cape Dorset Stonecut",
        "artist": "Guild 8 Cape Dorset Stonecut & Scrimshaw Press (Batch 10)",
        "region": "inuit",
    },
    # Celtic & Slavic (7)
    "celt-ogma": {
        "title": "奥格玛 (Ogma) — Insular Bardic Harp & Ogham Pillar Copperplate",
        "artist": "Guild 5 Insular & Bilibin Woodblock Atelier (Batch 10)",
        "region": "celtic",
    },
    "celt-macha": {
        "title": "玛查 (Macha) — Twin War-Chariot Steeds La Tène Woodcut",
        "artist": "Guild 5 Insular & Bilibin Woodblock Atelier (Batch 10)",
        "region": "celtic",
    },
    "celt-bres": {
        "title": "布雷斯 (Bres) — Fractured Silver Torc & Megalith Copperplate",
        "artist": "Guild 5 Insular & Bilibin Woodblock Atelier (Batch 10)",
        "region": "celtic",
    },
    "celt-gae-bulg": {
        "title": "盖·博尔加 (Gáe Bulg) — Barbed Bone-Spear Insular Woodcut",
        "artist": "Guild 5 Insular & Bilibin Woodblock Atelier (Batch 10)",
        "region": "celtic",
    },
    "slav-veles": {
        "title": "韦莱斯 (Велес) — Bilibin Bear-Pelt Staff & Gusli Woodblock",
        "artist": "Guild 5 Insular & Bilibin Woodblock Atelier (Batch 10)",
        "region": "slavic",
    },
    "slav-dazhbog": {
        "title": "达日博格 (Дажьбог) — Bilibin Golden Sun-Chariot Woodblock",
        "artist": "Guild 5 Insular & Bilibin Woodblock Atelier (Batch 10)",
        "region": "slavic",
    },
    "slav-perun": {
        "title": "佩伦 (Перун) — Bilibin Sekira Thunder-Axe & Oak Woodblock",
        "artist": "Guild 5 Insular & Bilibin Woodblock Atelier (Batch 10)",
        "region": "slavic",
    },
}


# ---------------------------------------------------------------------------
# Shared SVG Substrate, Hatching, and Regional Archival Border Engine
# ---------------------------------------------------------------------------

def base_defs(seed: int, ink: str = "#1C1612", accent: str = "#8C3224",
              paper_hi: str = "#E9DEC6", paper_mid: str = "#D7C6A5",
              paper_lo: str = "#B7A07B", extra_defs: str = "") -> str:
    return f"""
<defs>
  <radialGradient id="paperGrad" cx="50%" cy="46%" r="68%">
    <stop offset="0%" stop-color="{paper_hi}"/>
    <stop offset="68%" stop-color="{paper_mid}"/>
    <stop offset="100%" stop-color="{paper_lo}"/>
  </radialGradient>
  <radialGradient id="vignette" cx="50%" cy="50%" r="64%">
    <stop offset="55%" stop-color="#000000" stop-opacity="0"/>
    <stop offset="100%" stop-color="#1A120B" stop-opacity="0.34"/>
  </radialGradient>
  <filter id="paperGrain" x="0%" y="0%" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.032 0.085" numOctaves="4" seed="{seed}" result="noise"/>
    <feColorMatrix type="matrix" values="
      0.30 0 0 0 0.42
      0.26 0 0 0 0.36
      0.18 0 0 0 0.26
      0    0 0 0.17 0" in="noise" result="tinted"/>
    <feBlend mode="multiply" in="SourceGraphic" in2="tinted"/>
  </filter>
  <filter id="fineTooth" x="0%" y="0%" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="3" seed="{seed + 71}" result="g"/>
    <feColorMatrix type="matrix" values="
      0 0 0 0 0.14
      0 0 0 0 0.11
      0 0 0 0 0.08
      0 0 0 0.13 0" in="g"/>
  </filter>
  <filter id="inkRoughen" x="-4%" y="-4%" width="108%" height="108%">
    <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="{seed + 13}" result="disp"/>
    <feDisplacementMap in="SourceGraphic" in2="disp" scale="2.2" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <filter id="softShadow" x="-10%" y="-10%" width="120%" height="120%">
    <feDropShadow dx="3" dy="5" stdDeviation="4" flood-color="#140E08" flood-opacity="0.32"/>
  </filter>
  <!-- Fine copperplate / woodcut hatching patterns -->
  <pattern id="hatch45" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
    <line x1="0" y1="0" x2="0" y2="9" stroke="{ink}" stroke-width="1.35" stroke-opacity="0.48"/>
  </pattern>
  <pattern id="hatchNeg45" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(-42)">
    <line x1="0" y1="0" x2="0" y2="9" stroke="{ink}" stroke-width="1.25" stroke-opacity="0.42"/>
  </pattern>
  <pattern id="crossHatch" width="8" height="8" patternUnits="userSpaceOnUse">
    <path d="M0,8 L8,0 M-2,2 L2,-2 M6,10 L10,6" stroke="{ink}" stroke-width="1.25" stroke-opacity="0.45"/>
    <path d="M0,0 L8,8 M-2,6 L2,10 M6,-2 L10,2" stroke="{ink}" stroke-width="1.05" stroke-opacity="0.34"/>
  </pattern>
  <pattern id="horizEngrave" width="12" height="6" patternUnits="userSpaceOnUse">
    <line x1="0" y1="3" x2="12" y2="3" stroke="{ink}" stroke-width="1.3" stroke-opacity="0.38"/>
  </pattern>
  <pattern id="vertChisel" width="7" height="14" patternUnits="userSpaceOnUse">
    <line x1="3.5" y1="0" x2="3.5" y2="11" stroke="{ink}" stroke-width="1.35" stroke-opacity="0.36"/>
  </pattern>
  <pattern id="stippleDots" width="10" height="10" patternUnits="userSpaceOnUse">
    <circle cx="2" cy="2" r="1.1" fill="{ink}" fill-opacity="0.34"/>
    <circle cx="7" cy="6" r="0.9" fill="{ink}" fill-opacity="0.28"/>
    <circle cx="4" cy="9" r="0.8" fill="{ink}" fill-opacity="0.25"/>
  </pattern>
  <pattern id="lightHatch" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
    <line x1="0" y1="0" x2="0" y2="10" stroke="#F6EEDB" stroke-width="1.2" stroke-opacity="0.32"/>
  </pattern>
  <pattern id="accentHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
    <line x1="0" y1="0" x2="0" y2="8" stroke="{accent}" stroke-width="1.5" stroke-opacity="0.42"/>
  </pattern>
  {extra_defs}
</defs>
"""


def substrate_backdrop(seed: int, fiber_color: str = "#8C7352", foxing_color: str = "#7A5835",
                       extra_bg: str = "") -> str:
    rng = random.Random(seed)
    fibers = []
    for _ in range(95):
        x1 = rng.randint(0, W)
        y1 = rng.randint(0, H)
        length = rng.randint(24, 140)
        ang = rng.uniform(-0.35, 0.35) + (0 if rng.random() < 0.7 else math.pi / 2)
        x2 = x1 + math.cos(ang) * length
        y2 = y1 + math.sin(ang) * length
        op = rng.uniform(0.05, 0.16)
        sw = rng.uniform(0.8, 2.2)
        fibers.append(
            f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{fiber_color}" stroke-width="{sw:.1f}" stroke-opacity="{op:.2f}"/>'
        )
    foxing = []
    for _ in range(38):
        cx = rng.randint(20, W - 20)
        cy = rng.randint(20, H - 20)
        rx = rng.randint(6, 36)
        ry = rng.randint(5, 28)
        op = rng.uniform(0.03, 0.09)
        foxing.append(
            f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{foxing_color}" fill-opacity="{op:.2f}"/>'
        )
    return f"""
<rect width="{W}" height="{H}" fill="url(#paperGrad)" filter="url(#paperGrain)"/>
<g>{"".join(foxing)}</g>
<g>{"".join(fibers)}</g>
{extra_bg}
"""


def border_meso(ink: str = "#221710", accent: str = "#8F2D22", gold: str = "#B68234",
                jade: str = "#2F6550") -> str:
    """Authentic Mesoamerican stepped-fret (xicalcoliuhqui) & Maya glyph stone frame."""
    blocks = []
    # Top and bottom stepped-fret frieze
    step_w = 52
    for x in range(54, W - 90, step_w):
        for y, flip in [(34, 1), (H - 34, -1)]:
            d = (
                f"M{x},{y} h42 v{14*flip} h-14 v{-7*flip} h-14 v{14*flip} h-14 z"
            )
            blocks.append(f'<path d="{d}" fill="none" stroke="{ink}" stroke-width="2.1"/>')
            blocks.append(f'<rect x="{x+18}" y="{y + (4 if flip==1 else -10)}" width="6" height="6" fill="{accent}"/>')
    # Side carved limestone bar-and-dot markers
    for y in range(96, H - 96, 68):
        for x in (40, W - 58):
            blocks.append(f'<rect x="{x}" y="{y}" width="18" height="44" rx="4" fill="{gold}" fill-opacity="0.28" stroke="{ink}" stroke-width="1.8"/>')
            blocks.append(f'<line x1="{x+4}" y1="{y+14}" x2="{x+14}" y2="{y+14}" stroke="{ink}" stroke-width="2"/>')
            blocks.append(f'<circle cx="{x+9}" cy="{y+26}" r="3.2" fill="{jade}" stroke="{ink}" stroke-width="1.2"/>')
            blocks.append(f'<circle cx="{x+9}" cy="{y+36}" r="2.6" fill="{accent}"/>')
    # Corner Maya cartouches
    corners = [(26, 26), (W - 78, 26), (26, H - 78), (W - 78, H - 78)]
    c_svg = []
    for cx, cy in corners:
        c_svg.append(
            f'<rect x="{cx}" y="{cy}" width="52" height="52" rx="8" fill="{accent}" fill-opacity="0.82" stroke="{ink}" stroke-width="2.6"/>'
            f'<rect x="{cx+8}" y="{cy+8}" width="36" height="36" rx="5" fill="{gold}" fill-opacity="0.72" stroke="{ink}" stroke-width="1.8"/>'
            f'<circle cx="{cx+26}" cy="{cy+26}" r="9" fill="{jade}" stroke="{ink}" stroke-width="1.8"/>'
            f'<circle cx="{cx+26}" cy="{cy+26}" r="3.2" fill="#EFE4CC"/>'
        )
    return f"""
<g filter="url(#inkRoughen)">
  <rect x="20" y="20" width="{W-40}" height="{H-40}" fill="none" stroke="{ink}" stroke-width="4.2"/>
  <rect x="30" y="30" width="{W-60}" height="{H-60}" fill="none" stroke="{ink}" stroke-width="1.6"/>
  <rect x="64" y="64" width="{W-128}" height="{H-128}" fill="none" stroke="{ink}" stroke-width="3.0"/>
  <rect x="72" y="72" width="{W-144}" height="{H-144}" fill="none" stroke="{accent}" stroke-width="1.4" stroke-opacity="0.75"/>
  {"".join(blocks)}
  {"".join(c_svg)}
</g>
"""


def border_africa(ink: str = "#1C140E", bronze: str = "#9E6E30", indigo: str = "#1E3552",
                  cream: str = "#EAE0CA") -> str:
    """Benin bronze guilloche / Yoruba adire & cowrie ethnographic copperplate border."""
    motifs = []
    # Top & bottom interlocking Benin guilloche braid
    for x in range(74, W - 74, 36):
        for y in (44, H - 44):
            motifs.append(
                f'<ellipse cx="{x}" cy="{y}" rx="15" ry="9" fill="none" stroke="{bronze}" stroke-width="2.6"/>'
                f'<ellipse cx="{x}" cy="{y}" rx="15" ry="9" fill="none" stroke="{ink}" stroke-width="1.3"/>'
                f'<circle cx="{x}" cy="{y}" r="3.4" fill="{indigo}" stroke="{ink}" stroke-width="1.1"/>'
            )
    # Left & right carved adire zigzag & cowrie dots
    for y in range(86, H - 86, 38):
        for x in (44, W - 44):
            motifs.append(
                f'<polygon points="{x},{y-12} {x+11},{y} {x},{y+12} {x-11},{y}" fill="{bronze}" fill-opacity="0.34" stroke="{ink}" stroke-width="1.7"/>'
                f'<line x1="{x}" y1="{y-7}" x2="{x}" y2="{y+7}" stroke="{ink}" stroke-width="1.5"/>'
            )
    corners = [(44, 44), (W - 44, 44), (44, H - 44), (W - 44, H - 44)]
    c_svg = []
    for cx, cy in corners:
        c_svg.append(
            f'<circle cx="{cx}" cy="{cy}" r="22" fill="{indigo}" stroke="{ink}" stroke-width="2.6"/>'
            f'<circle cx="{cx}" cy="{cy}" r="14" fill="{bronze}" stroke="{ink}" stroke-width="1.6"/>'
            f'<ellipse cx="{cx}" cy="{cy}" rx="5" ry="9" fill="{cream}" stroke="{ink}" stroke-width="1.4"/>'
            f'<line x1="{cx}" y1="{cy-7}" x2="{cx}" y2="{cy+7}" stroke="{ink}" stroke-width="1.5"/>'
        )
    return f"""
<g filter="url(#inkRoughen)">
  <rect x="20" y="20" width="{W-40}" height="{H-40}" fill="none" stroke="{ink}" stroke-width="4.0"/>
  <rect x="28" y="28" width="{W-56}" height="{H-56}" fill="none" stroke="{bronze}" stroke-width="2.0"/>
  <rect x="64" y="64" width="{W-128}" height="{H-128}" fill="none" stroke="{ink}" stroke-width="2.8"/>
  <rect x="72" y="72" width="{W-144}" height="{H-144}" fill="none" stroke="{ink}" stroke-width="1.2" stroke-dasharray="7,4"/>
  {"".join(motifs)}
  {"".join(c_svg)}
</g>
"""


def border_inuit(ink: str = "#16202A", ice: str = "#5A889B", ochre: str = "#B97D3B") -> str:
    """Authentic Cape Dorset stonecut & walrus-ivory scrimshaw chevron-and-dot frame."""
    marks = []
    # Scrimshaw chevron teeth top & bottom
    for x in range(66, W - 66, 28):
        for y, dy in [(48, -14), (H - 48, 14)]:
            marks.append(f'<polyline points="{x-12},{y} {x},{y+dy} {x+12},{y}" fill="none" stroke="{ink}" stroke-width="2.0"/>')
            marks.append(f'<circle cx="{x}" cy="{y + dy*0.35:.1f}" r="2.3" fill="{ochre}"/>')
    # Side scrimshaw harpoon-notch ticks
    for y in range(74, H - 74, 30):
        for x, dx in [(46, -12), (W - 46, 12)]:
            marks.append(f'<line x1="{x}" y1="{y}" x2="{x+dx}" y2="{y-8}" stroke="{ink}" stroke-width="1.9"/>')
            marks.append(f'<line x1="{x}" y1="{y}" x2="{x+dx}" y2="{y+8}" stroke="{ink}" stroke-width="1.9"/>')
            marks.append(f'<circle cx="{x - dx*0.45:.1f}" cy="{y}" r="2.2" fill="{ice}"/>')
    return f"""
<g filter="url(#inkRoughen)">
  <rect x="24" y="24" width="{W-48}" height="{H-48}" rx="6" fill="none" stroke="{ink}" stroke-width="3.6"/>
  <rect x="58" y="58" width="{W-116}" height="{H-116}" rx="4" fill="none" stroke="{ink}" stroke-width="2.2"/>
  <rect x="66" y="66" width="{W-132}" height="{H-132}" fill="none" stroke="{ice}" stroke-width="1.2" stroke-opacity="0.7"/>
  {"".join(marks)}
</g>
"""


def border_celtic(ink: str = "#1D1712", gold: str = "#B58534", moss: str = "#2C5640",
                  crimson: str = "#7E2620") -> str:
    """Insular illuminated manuscript interlaced knotwork & corner-boss frame."""
    knots = []
    # Top & bottom ribbon interlace
    for x in range(74, W - 74, 36):
        for y in (44, H - 44):
            knots.append(
                f'<path d="M{x-18},{y-7} C{x-6},{y-15} {x+6},{y+15} {x+18},{y+7}" fill="none" stroke="{gold}" stroke-width="4.2"/>'
                f'<path d="M{x-18},{y-7} C{x-6},{y-15} {x+6},{y+15} {x+18},{y+7}" fill="none" stroke="{ink}" stroke-width="1.6"/>'
                f'<path d="M{x-18},{y+7} C{x-6},{y+15} {x+6},{y-15} {x+18},{y-7}" fill="none" stroke="{moss}" stroke-width="3.8"/>'
                f'<path d="M{x-18},{y+7} C{x-6},{y+15} {x+6},{y-15} {x+18},{y-7}" fill="none" stroke="{ink}" stroke-width="1.5"/>'
            )
    # Left & right ribbon interlace
    for y in range(82, H - 82, 36):
        for x in (44, W - 44):
            knots.append(
                f'<path d="M{x-7},{y-18} C{x-15},{y-6} {x+15},{y+6} {x+7},{y+18}" fill="none" stroke="{gold}" stroke-width="4.2"/>'
                f'<path d="M{x-7},{y-18} C{x-15},{y-6} {x+15},{y+6} {x+7},{y+18}" fill="none" stroke="{ink}" stroke-width="1.6"/>'
                f'<path d="M{x+7},{y-18} C{x+15},{y-6} {x-15},{y+6} {x-7},{y+18}" fill="none" stroke="{moss}" stroke-width="3.8"/>'
                f'<path d="M{x+7},{y-18} C{x+15},{y-6} {x-15},{y+6} {x-7},{y+18}" fill="none" stroke="{ink}" stroke-width="1.5"/>'
            )
    # Insular spiral corner bosses
    c_svg = []
    for cx, cy in [(44, 44), (W - 44, 44), (44, H - 44), (W - 44, H - 44)]:
        c_svg.append(
            f'<rect x="{cx-22}" y="{cy-22}" width="44" height="44" fill="{crimson}" stroke="{ink}" stroke-width="2.4"/>'
            f'<circle cx="{cx}" cy="{cy}" r="16" fill="{gold}" stroke="{ink}" stroke-width="1.8"/>'
            f'<path d="M{cx},{cy} m-10,0 a10,10 0 1,1 20,0 a7,7 0 1,1 -14,0 a4,4 0 1,1 8,0" fill="none" stroke="{ink}" stroke-width="1.7"/>'
        )
    return f"""
<g filter="url(#inkRoughen)">
  <rect x="18" y="18" width="{W-36}" height="{H-36}" fill="none" stroke="{ink}" stroke-width="4.0"/>
  <rect x="26" y="26" width="{W-52}" height="{H-52}" fill="none" stroke="{gold}" stroke-width="2.0"/>
  <rect x="64" y="64" width="{W-128}" height="{H-128}" fill="none" stroke="{ink}" stroke-width="3.0"/>
  <rect x="72" y="72" width="{W-144}" height="{H-144}" fill="none" stroke="{moss}" stroke-width="1.5"/>
  {"".join(knots)}
  {"".join(c_svg)}
</g>
"""


def border_slavic(ink: str = "#1C1410", vermilion: str = "#A23022", gold: str = "#CC9636",
                  pine: str = "#264B35") -> str:
    """Ivan Bilibin Russian fairy-tale woodblock foliate & terem-arch frame."""
    orn = []
    # Top & bottom Bilibin floral vine & berry frieze
    for x in range(86, W - 86, 56):
        for y in (44, H - 44):
            orn.append(
                f'<path d="M{x-24},{y} Q{x-12},{y-15} {x},{y} Q{x+12},{y+15} {x+24},{y}" fill="none" stroke="{pine}" stroke-width="2.8"/>'
                f'<ellipse cx="{x-12}" cy="{y-7}" rx="7" ry="4" transform="rotate(-25 {x-12} {y-7})" fill="{pine}" stroke="{ink}" stroke-width="1.2"/>'
                f'<ellipse cx="{x+12}" cy="{y+7}" rx="7" ry="4" transform="rotate(-25 {x+12} {y+7})" fill="{pine}" stroke="{ink}" stroke-width="1.2"/>'
                f'<circle cx="{x}" cy="{y}" r="5.5" fill="{vermilion}" stroke="{ink}" stroke-width="1.4"/>'
                f'<circle cx="{x}" cy="{y}" r="1.8" fill="{gold}"/>'
            )
    # Side carved terem geometric diamonds
    for y in range(88, H - 88, 48):
        for x in (44, W - 44):
            orn.append(
                f'<polygon points="{x},{y-16} {x+12},{y} {x},{y+16} {x-12},{y}" fill="{gold}" fill-opacity="0.45" stroke="{ink}" stroke-width="1.8"/>'
                f'<polygon points="{x},{y-8} {x+6},{y} {x},{y+8} {x-6},{y}" fill="{vermilion}" stroke="{ink}" stroke-width="1.2"/>'
            )
    # Corner rosettes
    c_svg = []
    for cx, cy in [(44, 44), (W - 44, 44), (44, H - 44), (W - 44, H - 44)]:
        petals = []
        for k in range(8):
            ang = k * math.pi / 4
            px = cx + math.cos(ang) * 14
            py = cy + math.sin(ang) * 14
            petals.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="5.2" fill="{vermilion}" stroke="{ink}" stroke-width="1.2"/>')
        c_svg.append(
            f'<rect x="{cx-24}" y="{cy-24}" width="48" height="48" fill="{gold}" fill-opacity="0.35" stroke="{ink}" stroke-width="2.4"/>'
            + "".join(petals)
            + f'<circle cx="{cx}" cy="{cy}" r="7" fill="{gold}" stroke="{ink}" stroke-width="1.6"/>'
        )
    return f"""
<g filter="url(#inkRoughen)">
  <rect x="18" y="18" width="{W-36}" height="{H-36}" fill="none" stroke="{ink}" stroke-width="4.2"/>
  <rect x="26" y="26" width="{W-52}" height="{H-52}" fill="none" stroke="{vermilion}" stroke-width="2.2"/>
  <rect x="64" y="64" width="{W-128}" height="{H-128}" fill="none" stroke="{ink}" stroke-width="3.2"/>
  <rect x="72" y="72" width="{W-144}" height="{H-144}" fill="none" stroke="{gold}" stroke-width="1.8"/>
  {"".join(orn)}
  {"".join(c_svg)}
</g>
"""


def engraved_rays(cx: float, cy: float, r_in: float, r_out: float, count: int,
                  color: str = "#1C1612", sw: float = 1.6, op: float = 0.55,
                  alt_ratio: float = 0.72) -> str:
    lines = []
    for i in range(count):
        ang = 2 * math.pi * i / count
        ro = r_out if i % 2 == 0 else r_in + (r_out - r_in) * alt_ratio
        x1, y1 = cx + math.cos(ang) * r_in, cy + math.sin(ang) * r_in
        x2, y2 = cx + math.cos(ang) * ro, cy + math.sin(ang) * ro
        lines.append(
            f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
            f'stroke="{color}" stroke-width="{sw}" stroke-opacity="{op}"/>'
        )
    return "".join(lines)


def cowrie_shell(cx: float, cy: float, rx: float = 18, ry: float = 28,
                 angle: float = 0, ink: str = "#1C140E", fill: str = "#F0E6CE") -> str:
    teeth = []
    for t in range(-5, 6):
        ty = cy + t * (ry * 0.13)
        teeth.append(
            f'<line x1="{cx-5:.1f}" y1="{ty:.1f}" x2="{cx+5:.1f}" y2="{ty:.1f}" '
            f'stroke="{ink}" stroke-width="1.35"/>'
        )
    return (
        f'<g transform="rotate({angle} {cx} {cy})">'
        f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" fill="{fill}" stroke="{ink}" stroke-width="2.2"/>'
        f'<ellipse cx="{cx}" cy="{cy}" rx="{rx*0.84:.1f}" ry="{ry*0.86:.1f}" fill="url(#hatch45)" fill-opacity="0.45"/>'
        f'<path d="M{cx-2},{cy-ry*0.72:.1f} Q{cx+3},{cy} {cx-2},{cy+ry*0.72:.1f}" fill="none" stroke="{ink}" stroke-width="2.5"/>'
        + "".join(teeth)
        + "</g>"
    )


def wrap_svg(defs: str, body: str, border: str) -> str:
    return f"""<!doctype html>
<html><head><meta charset="utf-8"><style>
*{{margin:0;padding:0;box-sizing:border-box}}
html,body{{width:{W}px;height:{H}px;overflow:hidden;background:#1a1510}}
svg{{display:block;width:{W}px;height:{H}px}}
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
{defs}
{body}
{border}
<rect width="{W}" height="{H}" fill="url(#vignette)" pointer-events="none"/>
<rect width="{W}" height="{H}" filter="url(#fineTooth)" opacity="0.45" pointer-events="none"/>
</svg></body></html>"""


# ===========================================================================
# MESOAMERICA (8 Plates) — Codex Borgia / Dresden Codex & Maya Limestone Relief
# ===========================================================================

def plate_meso_eagle_cactus() -> str:
    """1. Golden eagle perched on fruiting nopal cactus atop Tenochtitlan stone-glyph gripping feathered serpent."""
    ink = "#1E150F"
    extra_defs = """
    <linearGradient id="skyAmate" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#D7BE91"/>
      <stop offset="55%" stop-color="#E8D8B8"/>
      <stop offset="100%" stop-color="#C8AE82"/>
    </linearGradient>
    <linearGradient id="eagleGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#C58F3D"/>
      <stop offset="55%" stop-color="#8B5A24"/>
      <stop offset="100%" stop-color="#4A2D11"/>
    </linearGradient>
    <linearGradient id="nopalGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#4E7D54"/>
      <stop offset="100%" stop-color="#254832"/>
    </linearGradient>
    <linearGradient id="lakeBlue" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#2F6678"/>
      <stop offset="100%" stop-color="#193A47"/>
    </linearGradient>
    """
    defs = base_defs(101, ink=ink, accent="#922D21", paper_hi="#EADCC0", paper_mid="#D7C39D", paper_lo="#B49A6E", extra_defs=extra_defs)
    # Feathered wings (layered primary & secondary feathers with engraving shafts)
    wings = []
    # Left raised wing
    for i in range(9):
        ang = -52 + i * 7.5
        length = 235 - abs(i - 3) * 18
        wings.append(
            f'<g transform="translate(445,425) rotate({ang})">'
            f'<path d="M0,0 C-55,-26 -140,-24 -{length},0 C-145,22 -58,20 0,6 Z" fill="url(#eagleGold)" stroke="{ink}" stroke-width="2.1"/>'
            f'<path d="M-8,2 L-{length-18},1" stroke="#E8CE96" stroke-width="1.3" stroke-opacity="0.7"/>'
            f'<path d="M0,0 C-55,-26 -140,-24 -{length},0 C-145,22 -58,20 0,6 Z" fill="url(#hatch45)"/>'
            f'</g>'
        )
    # Right raised wing
    for i in range(9):
        ang = 52 - i * 7.5
        length = 235 - abs(i - 3) * 18
        wings.append(
            f'<g transform="translate(515,425) rotate({ang})">'
            f'<path d="M0,0 C55,-26 140,-24 {length},0 C145,22 58,20 0,6 Z" fill="url(#eagleGold)" stroke="{ink}" stroke-width="2.1"/>'
            f'<path d="M8,2 L{length-18},1" stroke="#E8CE96" stroke-width="1.3" stroke-opacity="0.7"/>'
            f'<path d="M0,0 C55,-26 140,-24 {length},0 C145,22 58,20 0,6 Z" fill="url(#hatchNeg45)"/>'
            f'</g>'
        )
    # Nopal pads with spines & red prickly pears (tunas)
    nopal_pads = [
        (480, 790, 56, 78, 0),
        (378, 720, 48, 68, -28),
        (582, 720, 48, 68, 28),
        (312, 648, 40, 56, -42),
        (648, 648, 40, 56, 42),
        (480, 678, 50, 64, 0),
    ]
    nopal_svg = []
    for px, py, rx, ry, rot in nopal_pads:
        nopal_svg.append(
            f'<g transform="rotate({rot} {px} {py})">'
            f'<ellipse cx="{px}" cy="{py}" rx="{rx}" ry="{ry}" fill="url(#nopalGrad)" stroke="{ink}" stroke-width="2.8"/>'
            f'<ellipse cx="{px}" cy="{py}" rx="{rx-4}" ry="{ry-4}" fill="url(#crossHatch)" fill-opacity="0.48"/>'
            f'<circle cx="{px-rx*0.35:.1f}" cy="{py-ry*0.25:.1f}" r="2.5" fill="#EBD8AE"/>'
            f'<circle cx="{px+rx*0.3:.1f}" cy="{py+ry*0.1:.1f}" r="2.5" fill="#EBD8AE"/>'
            f'<circle cx="{px}" cy="{py+ry*0.35:.1f}" r="2.5" fill="#EBD8AE"/>'
            f'<circle cx="{px-rx*0.2:.1f}" cy="{py+ry*0.05:.1f}" r="2.5" fill="#EBD8AE"/>'
            f'</g>'
        )
    # Fruiting prickly pears (tunas)
    tunas = [(310, 588), (376, 644), (584, 644), (650, 588), (442, 620), (522, 620)]
    for tx, ty in tunas:
        nopal_svg.append(
            f'<g><ellipse cx="{tx}" cy="{ty}" rx="15" ry="20" fill="#9E2D20" stroke="{ink}" stroke-width="2.1"/>'
            f'<ellipse cx="{tx}" cy="{ty}" rx="11" ry="15" fill="url(#hatch45)"/>'
            f'<path d="M{tx-8},{ty-18} L{tx-3},{ty-28} L{tx+2},{ty-18} L{tx+7},{ty-27} L{tx+9},{ty-17}" fill="#C88F35" stroke="{ink}" stroke-width="1.4"/></g>'
        )
    # Lake Texcoco wave scrolls at base
    waves = []
    for x in range(110, 860, 58):
        waves.append(
            f'<path d="M{x},1060 C{x+16},1040 {x+36},1040 {x+48},1060 C{x+56},1072 {x+68},1072 {x+74},1058" fill="none" stroke="#E5D5B4" stroke-width="2.2" stroke-opacity="0.72"/>'
            f'<circle cx="{x+28}" cy="1085" r="4.5" fill="#E5D5B4" fill-opacity="0.6" stroke="{ink}" stroke-width="1.1"/>'
        )
    body = f"""
{substrate_backdrop(101)}
<rect x="74" y="74" width="812" height="1132" fill="url(#skyAmate)" fill-opacity="0.55"/>
<!-- Solar codex halo behind eagle -->
<g opacity="0.88">
  <circle cx="480" cy="390" r="245" fill="#D4A654" fill-opacity="0.16" stroke="{ink}" stroke-width="1.8" stroke-dasharray="10,6"/>
  <circle cx="480" cy="390" r="190" fill="#B87E2E" fill-opacity="0.18" stroke="#922D21" stroke-width="2.2"/>
  {engraved_rays(480, 390, 194, 295, 48, ink, 1.5, 0.42)}
</g>
<!-- Lake Texcoco engraved waters -->
<path d="M74,1025 Q260,995 480,1018 Q700,1040 886,1010 L886,1206 L74,1206 Z" fill="url(#lakeBlue)" stroke="{ink}" stroke-width="2.8"/>
<path d="M74,1025 Q260,995 480,1018 Q700,1040 886,1010 L886,1206 L74,1206 Z" fill="url(#horizEngrave)" fill-opacity="0.55"/>
<g>{"".join(waves)}</g>
<!-- Tenochtitlan carved stone-glyph (tetl) island -->
<g filter="url(#softShadow)">
  <path d="M275,1030 C255,960 295,885 375,868 C420,835 540,835 585,868 C665,885 705,960 685,1030 Z" fill="#A9906A" stroke="{ink}" stroke-width="3.2"/>
  <path d="M275,1030 C255,960 295,885 375,868 C420,835 540,835 585,868 C665,885 705,960 685,1030 Z" fill="url(#crossHatch)" fill-opacity="0.45"/>
  <!-- Stone glyph volutes -->
  <path d="M325,980 C340,930 390,910 435,935 C455,945 450,975 425,975 C405,975 402,955 418,952" fill="none" stroke="{ink}" stroke-width="3.0"/>
  <path d="M635,980 C620,930 570,910 525,935 C505,945 510,975 535,975 C555,975 558,955 542,952" fill="none" stroke="{ink}" stroke-width="3.0"/>
  <path d="M360,1010 L600,1010" stroke="{ink}" stroke-width="2.4"/>
  <rect x="442" y="902" width="76" height="68" rx="10" fill="#8C3022" fill-opacity="0.72" stroke="{ink}" stroke-width="2.4"/>
  <circle cx="480" cy="936" r="18" fill="#D4A654" stroke="{ink}" stroke-width="2.0"/>
</g>
<!-- Nopal cactus -->
<g filter="url(#softShadow)">{"".join(nopal_svg)}</g>
<!-- Golden Eagle -->
<g filter="url(#softShadow)">
  {"".join(wings)}
  <!-- Tail fan -->
  <path d="M432,570 L395,685 L442,672 L480,702 L518,672 L565,685 L528,570 Z" fill="#6F441B" stroke="{ink}" stroke-width="2.6"/>
  <path d="M432,570 L395,685 L442,672 L480,702 L518,672 L565,685 L528,570 Z" fill="url(#vertChisel)"/>
  <!-- Torso & chest plumage -->
  <path d="M425,385 C405,465 418,560 480,602 C542,560 555,465 535,385 C512,355 448,355 425,385 Z" fill="url(#eagleGold)" stroke="{ink}" stroke-width="3.0"/>
  <path d="M425,385 C405,465 418,560 480,602 C542,560 555,465 535,385 Z" fill="url(#crossHatch)" fill-opacity="0.42"/>
  <!-- Scalloped chest feathers -->
  <path d="M442,435 Q460,455 480,435 Q500,455 518,435 M436,472 Q458,492 480,472 Q502,492 524,472 M444,510 Q462,530 480,510 Q498,530 516,510" fill="none" stroke="#E8CE96" stroke-width="2.0" stroke-opacity="0.75"/>
  <!-- Eagle head in fierce profile -->
  <path d="M452,375 C442,330 456,282 496,274 C534,268 566,294 568,325 C548,322 536,332 538,348 C520,352 516,374 510,390 Z" fill="#C9923E" stroke="{ink}" stroke-width="2.8"/>
  <!-- Crest hackles -->
  <path d="M460,296 L432,275 L468,284 L446,258 L480,275" fill="#922D21" stroke="{ink}" stroke-width="1.8"/>
  <!-- Hooked beak & fierce eye -->
  <path d="M555,302 C588,302 608,322 596,352 C586,334 570,328 548,330 Z" fill="#E3B85A" stroke="{ink}" stroke-width="2.5"/>
  <path d="M510,305 L534,300 L526,315 Z" fill="#EFE4CC" stroke="{ink}" stroke-width="1.8"/>
  <circle cx="523" cy="307" r="4.2" fill="{ink}"/>
  <!-- Talons gripping cactus & serpent -->
  <path d="M450,582 L438,638 M462,586 L455,642 M474,586 L474,638 M506,586 L516,642 M522,584 L540,636" stroke="#D8A74C" stroke-width="5.5" stroke-linecap="round"/>
  <path d="M450,582 L438,638 M462,586 L455,642 M506,586 L516,642 M522,584 L540,636" stroke="{ink}" stroke-width="1.8" stroke-linecap="round"/>
  <!-- Feathered Serpent writhing in beak and talons -->
  <path d="M588,340 C642,380 658,452 595,495 C525,542 548,608 625,622 C676,632 715,590 732,545" fill="none" stroke="#2D6A54" stroke-width="24" stroke-linecap="round"/>
  <path d="M588,340 C642,380 658,452 595,495 C525,542 548,608 625,622 C676,632 715,590 732,545" fill="none" stroke="{ink}" stroke-width="27" stroke-linecap="round" opacity="0.28"/>
  <path d="M588,340 C642,380 658,452 595,495 C525,542 548,608 625,622 C676,632 715,590 732,545" fill="none" stroke="#C5903B" stroke-width="6" stroke-dasharray="10,8" stroke-linecap="round"/>
  <!-- Serpent rattle & plumed head -->
  <path d="M726,545 L752,518 L742,556 L768,536 L748,568" fill="#922D21" stroke="{ink}" stroke-width="2.0"/>
  <path d="M582,340 C570,356 588,370 606,360 L622,374 M606,360 L624,352" fill="none" stroke="#922D21" stroke-width="2.4"/>
</g>
"""
    return wrap_svg(defs, body, border_meso(ink=ink))


def plate_meso_haab() -> str:
    """2. Carved limestone Haab' solar calendar wheel with authentic Maya glyph bands & weathered stone relief."""
    ink = "#201912"
    extra_defs = """
    <radialGradient id="stoneDisc" cx="46%" cy="44%" r="54%">
      <stop offset="0%" stop-color="#D9CCA9"/>
      <stop offset="62%" stop-color="#B9A782"/>
      <stop offset="100%" stop-color="#877554"/>
    </radialGradient>
    <radialGradient id="jadeCore" cx="45%" cy="42%" r="55%">
      <stop offset="0%" stop-color="#4A866E"/>
      <stop offset="100%" stop-color="#21463A"/>
    </radialGradient>
    """
    defs = base_defs(102, ink=ink, accent="#8D3324", paper_hi="#DDD2B7", paper_mid="#C6B692", paper_lo="#9E8B67", extra_defs=extra_defs)
    cx, cy = 480, 620
    # 18 Uinal month glyph cartouches around the outer carved stone band
    glyphs = []
    for i in range(18):
        ang = math.radians(i * 20 - 90)
        r_mid = 305
        gx = cx + math.cos(ang) * r_mid
        gy = cy + math.sin(ang) * r_mid
        deg = i * 20
        # Spokes separating stone cells
        a_sep = math.radians(i * 20 - 80)
        x1, y1 = cx + math.cos(a_sep) * 246, cy + math.sin(a_sep) * 246
        x2, y2 = cx + math.cos(a_sep) * 364, cy + math.sin(a_sep) * 364
        glyphs.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{ink}" stroke-width="2.6"/>')
        # Unique carved Maya-style glyph motif inside each cartouche
        bar_y = -12 + (i % 3) * 6
        dots = "".join(
            f'<circle cx="{-12 + d*12}" cy="12" r="3.4" fill="{ink}"/>'
            for d in range(1 + (i % 3))
        )
        glyphs.append(
            f'<g transform="translate({gx:.1f},{gy:.1f}) rotate({deg})">'
            f'<rect x="-26" y="-28" width="52" height="56" rx="10" fill="#CDBB96" stroke="{ink}" stroke-width="2.2"/>'
            f'<rect x="-26" y="-28" width="52" height="56" rx="10" fill="url(#hatch45)" fill-opacity="0.45"/>'
            f'<rect x="-17" y="{bar_y}" width="34" height="7" rx="3" fill="#8D3324" stroke="{ink}" stroke-width="1.3"/>'
            f'<path d="M-14,-20 Q0,-8 14,-20" fill="none" stroke="{ink}" stroke-width="2.0"/>'
            f'{dots}'
            f'</g>'
        )
    # Inner 20-day Kin notched ring + 4 cardinal solar pointers (carved stone relief, NOT a bullseye!)
    cardinals = []
    for k in range(4):
        deg = k * 90
        cardinals.append(
            f'<g transform="translate({cx},{cy}) rotate({deg})">'
            f'<polygon points="0,-244 26,-162 0,-182 -26,-162" fill="#9A3625" stroke="{ink}" stroke-width="2.5"/>'
            f'<polygon points="0,-244 26,-162 0,-182 -26,-162" fill="url(#hatch45)"/>'
            f'<circle cx="0" cy="-198" r="7" fill="#E3C888" stroke="{ink}" stroke-width="1.6"/>'
            f'</g>'
        )
    # 5 Wayeb' nameless days stone tablet at bottom
    wayeb = []
    for i in range(5):
        wx = 264 + i * 94
        wayeb.append(
            f'<rect x="{wx}" y="1048" width="76" height="84" rx="10" fill="#B6A17B" stroke="{ink}" stroke-width="2.5"/>'
            f'<rect x="{wx}" y="1048" width="76" height="84" rx="10" fill="url(#crossHatch)" fill-opacity="0.4"/>'
            f'<circle cx="{wx+38}" cy="1078" r="11" fill="#2A5E52" stroke="{ink}" stroke-width="1.8"/>'
            f'<rect x="{wx+18}" y="1102" width="40" height="8" rx="3" fill="{ink}"/>'
        )
    body = f"""
{substrate_backdrop(102, fiber_color="#736348", foxing_color="#594A34")}
<!-- Carved limestone slab masonry backdrop -->
<g opacity="0.55">
  <rect x="74" y="74" width="812" height="1132" fill="url(#stippleDots)"/>
  <path d="M74,240 L886,240 M74,1012 L886,1012 M260,74 L260,240 M700,74 L700,240" stroke="{ink}" stroke-width="1.6" stroke-dasharray="14,6"/>
</g>
<!-- Top Maya Solar Kinich Ahau header frieze -->
<g>
  <rect x="148" y="104" width="664" height="104" rx="12" fill="#C4B089" stroke="{ink}" stroke-width="2.8"/>
  <rect x="148" y="104" width="664" height="104" rx="12" fill="url(#horizEngrave)" fill-opacity="0.45"/>
  <path d="M180,156 L360,156 M600,156 L780,156" stroke="{ink}" stroke-width="3.0"/>
  <circle cx="480" cy="156" r="36" fill="#9A3625" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="480" cy="156" r="20" fill="#D4A654" stroke="{ink}" stroke-width="2.0"/>
  {engraved_rays(480, 156, 38, 62, 16, ink, 2.0, 0.7)}
</g>
<!-- Monumental Carved Limestone Haab' Wheel -->
<g filter="url(#softShadow)">
  <circle cx="{cx}" cy="{cy}" r="378" fill="url(#stoneDisc)" stroke="{ink}" stroke-width="4.2"/>
  <circle cx="{cx}" cy="{cy}" r="364" fill="none" stroke="{ink}" stroke-width="2.0"/>
  <circle cx="{cx}" cy="{cy}" r="378" fill="url(#crossHatch)" fill-opacity="0.28"/>
  <circle cx="{cx}" cy="{cy}" r="246" fill="#C4B18C" stroke="{ink}" stroke-width="3.2"/>
  <circle cx="{cx}" cy="{cy}" r="168" fill="#B59F76" stroke="{ink}" stroke-width="2.6"/>
  {engraved_rays(cx, cy, 170, 242, 36, ink, 1.8, 0.52)}
  {"".join(glyphs)}
  {"".join(cardinals)}
  <!-- Carved Kin (Sun-Day) 4-petal stone glyph center -->
  <circle cx="{cx}" cy="{cy}" r="118" fill="url(#jadeCore)" stroke="{ink}" stroke-width="3.2"/>
  <circle cx="{cx}" cy="{cy}" r="118" fill="url(#hatch45)" fill-opacity="0.45"/>
  <path d="M{cx-82},{cy} Q{cx-32},{cy-34} {cx},{cy-82} Q{cx+32},{cy-34} {cx+82},{cy} Q{cx+32},{cy+34} {cx},{cy+82} Q{cx-32},{cy+34} {cx-82},{cy} Z" fill="#D5B26E" stroke="{ink}" stroke-width="2.8"/>
  <path d="M{cx-82},{cy} Q{cx-32},{cy-34} {cx},{cy-82} Q{cx+32},{cy-34} {cx+82},{cy} Q{cx+32},{cy+34} {cx},{cy+82} Q{cx-32},{cy+34} {cx-82},{cy} Z" fill="url(#hatchNeg45)" fill-opacity="0.45"/>
  <circle cx="{cx}" cy="{cy}" r="34" fill="#9A3625" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="{cx}" cy="{cy}" r="14" fill="#E6D2A2" stroke="{ink}" stroke-width="1.8"/>
  <!-- Authentic stone weathering fracture lines -->
  <path d="M210,470 L288,505 L312,542 M745,745 L678,712 L642,732 M475,246 L490,302" fill="none" stroke="{ink}" stroke-width="2.0" stroke-opacity="0.58"/>
</g>
<!-- Bottom 5 Wayeb' days carved limestone plinth -->
<g>{"".join(wayeb)}</g>
"""
    return wrap_svg(defs, body, border_meso(ink=ink, accent="#8D3324", gold="#B89146", jade="#2E6352"))


def plate_meso_hunahpu() -> str:
    """3. Codex-style archival plate of Hero Twin Hunahpu with blowgun, spotted headband, and solar emblem."""
    ink = "#1D140E"
    extra_defs = """
    <linearGradient id="hunSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#D4AE74"/>
      <stop offset="50%" stop-color="#E8D7B5"/>
      <stop offset="100%" stop-color="#C8AE80"/>
    </linearGradient>
    <linearGradient id="jadeSpear" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#487F66"/>
      <stop offset="100%" stop-color="#1E4638"/>
    </linearGradient>
    """
    defs = base_defs(103, ink=ink, accent="#942E21", paper_hi="#ECDFC3", paper_mid="#D8C39C", paper_lo="#B29669", extra_defs=extra_defs)
    # Radiant solar emblem (Ajaw / Sun) in upper right
    sun_x, sun_y = 655, 315
    sun_petals = []
    for i in range(12):
        ang = i * 30
        sun_petals.append(
            f'<g transform="translate({sun_x},{sun_y}) rotate({ang})">'
            f'<polygon points="0,-168 18,-108 -18,-108" fill="#C48832" stroke="{ink}" stroke-width="2.0"/>'
            f'<polygon points="0,-168 18,-108 -18,-108" fill="url(#hatch45)"/>'
            f'</g>'
        )
    # Blowgun diagonal shaft with reed joints and engraved jade bands
    # Spotted jaguar/Hunahpu headband dots
    spots = [(316, 468), (344, 456), (374, 448), (404, 444), (434, 446), (460, 456)]
    spot_svg = "".join(f'<circle cx="{x}" cy="{y}" r="8.5" fill="{ink}"/>' for x, y in spots)
    # Quetzal headdress plumes sweeping left
    plumes = []
    for i in range(7):
        y_off = 365 + i * 20
        plumes.append(
            f'<path d="M355,{y_off} C260,{y_off-40} 185,{y_off-20} 135,{y_off+38} C198,{y_off+18} 275,{y_off+12} 355,{y_off+14} Z" '
            f'fill="url(#jadeSpear)" stroke="{ink}" stroke-width="2.0"/>'
            f'<path d="M350,{y_off+6} C265,{y_off-18} 195,{y_off-6} 148,{y_off+30}" fill="none" stroke="#E4CE98" stroke-width="1.3" stroke-opacity="0.7"/>'
        )
    body = f"""
{substrate_backdrop(103)}
<rect x="74" y="74" width="812" height="1132" fill="url(#hunSky)" fill-opacity="0.52"/>
<!-- Temple pyramid stepped silhouette in background -->
<g opacity="0.48">
  <polygon points="105,1120 105,980 185,980 185,890 275,890 275,810 380,810 380,745 580,745 580,810 685,810 685,890 775,890 775,980 855,980 855,1120" fill="#B89B6E" stroke="{ink}" stroke-width="2.2"/>
  <polygon points="105,1120 105,980 185,980 185,890 275,890 275,810 380,810 380,745 580,745 580,810 685,810 685,890 775,890 775,980 855,980 855,1120" fill="url(#horizEngrave)"/>
</g>
<!-- Solar Emblem of Hunahpu -->
<g filter="url(#softShadow)">
  {engraved_rays(sun_x, sun_y, 145, 225, 36, ink, 1.5, 0.45)}
  {"".join(sun_petals)}
  <circle cx="{sun_x}" cy="{sun_y}" r="112" fill="#9A3122" stroke="{ink}" stroke-width="3.2"/>
  <circle cx="{sun_x}" cy="{sun_y}" r="88" fill="#D5A044" stroke="{ink}" stroke-width="2.4"/>
  <circle cx="{sun_x}" cy="{sun_y}" r="88" fill="url(#crossHatch)" fill-opacity="0.32"/>
  <!-- Authentic Maya Kin 4-petal solar glyph inside sun (no cartoon face) -->
  <path d="M{sun_x-64},{sun_y} Q{sun_x-22},{sun_y-24} {sun_x},{sun_y-64} Q{sun_x+22},{sun_y-24} {sun_x+64},{sun_y} Q{sun_x+22},{sun_y+24} {sun_x},{sun_y+64} Q{sun_x-22},{sun_y+24} {sun_x-64},{sun_y} Z" fill="#9A3122" stroke="{ink}" stroke-width="2.4"/>
  <circle cx="{sun_x}" cy="{sun_y}" r="24" fill="#E8CE90" stroke="{ink}" stroke-width="2.2"/>
  <circle cx="{sun_x}" cy="{sun_y}" r="10" fill="{ink}"/>
</g>
<!-- Hero Twin Hunahpu in Classic Codex profile -->
<g filter="url(#softShadow)">
  {"".join(plumes)}
  <!-- Broad feathered cape & jade pectoral -->
  <path d="M275,665 C220,760 205,940 225,1125 L620,1125 C610,940 575,775 515,665 Z" fill="#922E21" stroke="{ink}" stroke-width="3.2"/>
  <path d="M275,665 C220,760 205,940 225,1125 L620,1125 C610,940 575,775 515,665 Z" fill="url(#crossHatch)" fill-opacity="0.45"/>
  <!-- Woven loincloth & codex band -->
  <rect x="348" y="810" width="128" height="315" fill="#D6B57A" stroke="{ink}" stroke-width="2.6"/>
  <rect x="348" y="810" width="128" height="315" fill="url(#hatch45)" fill-opacity="0.4"/>
  <path d="M362,855 L462,855 M362,920 L462,920 M362,985 L462,985 M362,1050 L462,1050" stroke="#922E21" stroke-width="4.0"/>
  <!-- Jade bead collar -->
  <path d="M292,658 Q405,740 520,658 L538,712 Q405,795 274,712 Z" fill="url(#jadeSpear)" stroke="{ink}" stroke-width="2.8"/>
  <path d="M292,658 Q405,740 520,658 L538,712 Q405,795 274,712 Z" fill="url(#stippleDots)"/>
  <!-- Classic Maya profile head (noble sloping brow, aquiline nose, jade earspool) -->
  <path d="M342,465 C352,445 430,445 462,475 L488,538 C495,552 486,562 472,562 L478,588 C472,616 445,634 415,636 L398,668 L325,658 L334,592 C316,562 322,502 342,465 Z" fill="#C98F54" stroke="{ink}" stroke-width="3.0"/>
  <path d="M342,465 C352,445 430,445 462,475 L488,538 L478,588 C472,616 445,634 415,636 L398,668 L325,658 Z" fill="url(#hatch45)" fill-opacity="0.34"/>
  <!-- Hunahpu black cheek spot -->
  <circle cx="436" cy="568" r="14" fill="{ink}" fill-opacity="0.88"/>
  <!-- Dignified almond eye in profile -->
  <path d="M432,516 Q450,506 464,518 Q448,528 432,516 Z" fill="#F0E4C8" stroke="{ink}" stroke-width="2.0"/>
  <circle cx="451" cy="517" r="4.5" fill="{ink}"/>
  <!-- Carved jade earspool -->
  <circle cx="358" cy="558" r="24" fill="#326D56" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="358" cy="558" r="10" fill="#DFC388" stroke="{ink}" stroke-width="1.8"/>
  <!-- Spotted Royal Headband -->
  <path d="M300,478 C345,425 445,420 486,465 L474,492 C435,456 352,458 310,504 Z" fill="#E8DAC0" stroke="{ink}" stroke-width="2.8"/>
  {spot_svg}
  <!-- Raised hands holding long carved blowgun aimed toward the heavens -->
  <g transform="rotate(-48 530 680)">
    <rect x="215" y="662" width="665" height="28" rx="6" fill="url(#jadeSpear)" stroke="{ink}" stroke-width="3.0"/>
    <rect x="215" y="662" width="665" height="28" rx="6" fill="url(#horizEngrave)"/>
    <rect x="330" y="660" width="22" height="32" fill="#D5A044" stroke="{ink}" stroke-width="2.0"/>
    <rect x="520" y="660" width="22" height="32" fill="#D5A044" stroke="{ink}" stroke-width="2.0"/>
    <rect x="710" y="660" width="22" height="32" fill="#9A3122" stroke="{ink}" stroke-width="2.0"/>
    <!-- Clay dart emerging -->
    <circle cx="905" cy="676" r="10" fill="#C98F54" stroke="{ink}" stroke-width="2.2"/>
    <path d="M884,664 L922,650 M886,688 L924,702" stroke="{ink}" stroke-width="1.8"/>
  </g>
</g>
<!-- Grounded codex baseline with twin rubber ballcourt glyph -->
<rect x="108" y="1115" width="744" height="58" fill="#8C714A" stroke="{ink}" stroke-width="2.6"/>
<rect x="108" y="1115" width="744" height="58" fill="url(#crossHatch)" fill-opacity="0.45"/>
<circle cx="742" cy="1062" r="46" fill="#2A231E" stroke="{ink}" stroke-width="2.8"/>
<circle cx="742" cy="1062" r="46" fill="url(#lightHatch)" fill-opacity="0.42"/>
<path d="M708,1044 Q742,1068 776,1044 M708,1080 Q742,1056 776,1080" fill="none" stroke="#D5A044" stroke-width="2.4"/>
"""
    return wrap_svg(defs, body, border_meso(ink=ink))


def plate_meso_ixchel() -> str:
    """4. Codex-style archival plate of lunar goddess Ixchel with crescent moon, backstrap weaving loom, and serpent headdress."""
    ink = "#1C1510"
    extra_defs = """
    <linearGradient id="ixNight" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1E3A4C"/>
      <stop offset="55%" stop-color="#2D576B"/>
      <stop offset="100%" stop-color="#D7C39B"/>
    </linearGradient>
    <linearGradient id="moonIvory" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F4EAD2"/>
      <stop offset="100%" stop-color="#C8B185"/>
    </linearGradient>
    """
    defs = base_defs(104, ink=ink, accent="#8F2E24", paper_hi="#E8DBC0", paper_mid="#D4C09B", paper_lo="#B0976E", extra_defs=extra_defs)
    # Backstrap loom warp threads & woven brocade diamond pattern
    warp_lines = []
    for i in range(13):
        t = i / 12.0
        x1 = 178 + t * 88
        y1 = 620 + t * 22
        x2 = 425 + t * 125
        y2 = 960 - t * 28
        warp_lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#E9D8B4" stroke-width="2.2" stroke-opacity="0.88"/>')
    # Stars in upper lunar sky
    rng = random.Random(404)
    stars = []
    for _ in range(28):
        sx = rng.randint(105, 855)
        sy = rng.randint(105, 420)
        r = rng.uniform(1.8, 4.2)
        stars.append(f'<circle cx="{sx}" cy="{sy}" r="{r:.1f}" fill="#F2E6CA" fill-opacity="0.78"/>')
    body = f"""
{substrate_backdrop(104)}
<!-- Maya blue twilight sky transitioning to amate earth -->
<rect x="74" y="74" width="812" height="580" fill="url(#ixNight)" fill-opacity="0.86"/>
<rect x="74" y="74" width="812" height="580" fill="url(#horizEngrave)" fill-opacity="0.35"/>
<g>{"".join(stars)}</g>
<!-- Luminous Crescent Moon cradling Ixchel's upper frame -->
<g filter="url(#softShadow)">
  <path d="M365,138 C235,152 155,275 182,398 C208,518 332,578 448,532 C345,512 272,438 265,332 C258,242 302,175 365,138 Z" fill="url(#moonIvory)" stroke="{ink}" stroke-width="3.2"/>
  <path d="M365,138 C235,152 155,275 182,398 C208,518 332,578 448,532 C345,512 272,438 265,332 C258,242 302,175 365,138 Z" fill="url(#hatch45)" fill-opacity="0.26"/>
  <!-- Engraved lunar rabbit glyph silhouette in crescent curve -->
  <circle cx="222" cy="378" r="18" fill="#B89B6B" fill-opacity="0.48" stroke="{ink}" stroke-width="1.6"/>
  <ellipse cx="216" cy="348" rx="4.5" ry="13" transform="rotate(-14 216 348)" fill="#B89B6B" fill-opacity="0.48" stroke="{ink}" stroke-width="1.5"/>
</g>
<!-- Sacred Ceiba loom-post on left -->
<g>
  <rect x="134" y="450" width="44" height="695" fill="#6F4E2D" stroke="{ink}" stroke-width="2.8"/>
  <rect x="134" y="450" width="44" height="695" fill="url(#vertChisel)"/>
  <path d="M134,540 L178,540 M134,630 L178,630 M134,760 L178,760" stroke="#D2A24B" stroke-width="4.0"/>
</g>
<!-- Ixchel seated in noble Codex profile wearing knotted Serpent Headdress -->
<g filter="url(#softShadow)">
  <!-- Embroidered huipil tunic -->
  <path d="M510,580 C470,680 455,890 470,1110 L795,1110 C790,890 775,695 725,580 Z" fill="#922E24" stroke="{ink}" stroke-width="3.2"/>
  <path d="M510,580 C470,680 455,890 470,1110 L795,1110 C790,890 775,695 725,580 Z" fill="url(#crossHatch)" fill-opacity="0.44"/>
  <!-- Brocade diamond bands on huipil -->
  <path d="M495,710 L755,710 M485,840 L775,840 M475,975 L788,975" stroke="#DFC080" stroke-width="3.2"/>
  <polygon points="565,775 615,735 665,775 615,815" fill="#2A5E6C" stroke="#DFC080" stroke-width="2.4"/>
  <polygon points="565,908 615,868 665,908 615,948" fill="#D5A044" stroke="{ink}" stroke-width="2.2"/>
  <!-- Jade collar -->
  <path d="M512,578 Q618,648 725,578 L738,626 Q618,696 498,626 Z" fill="#326D56" stroke="{ink}" stroke-width="2.6"/>
  <!-- Noble Codex profile facing left toward loom -->
  <path d="M652,402 C610,382 550,400 532,442 L512,494 C508,505 518,512 532,512 L528,542 C536,568 564,584 595,584 L622,605 L682,588 L674,515 C690,478 682,424 652,402 Z" fill="#CC955B" stroke="{ink}" stroke-width="3.0"/>
  <path d="M652,402 C610,382 550,400 532,442 L512,494 L528,542 C536,568 564,584 595,584 Z" fill="url(#hatchNeg45)" fill-opacity="0.34"/>
  <!-- Refined profile eye & earspool -->
  <path d="M540,466 Q556,456 572,468 Q556,476 540,466 Z" fill="#F2E7CE" stroke="{ink}" stroke-width="1.8"/>
  <circle cx="554" cy="467" r="4.2" fill="{ink}"/>
  <circle cx="642" cy="505" r="22" fill="#2E6755" stroke="{ink}" stroke-width="2.4"/>
  <circle cx="642" cy="505" r="9" fill="#E6CF9B"/>
  <!-- Coiled Serpent Headdress with feathered crest -->
  <path d="M515,432 C505,365 568,318 652,326 C735,334 762,395 724,442 C698,472 678,452 674,424 C638,395 574,398 515,432 Z" fill="#2B5F4B" stroke="{ink}" stroke-width="3.2"/>
  <path d="M515,432 C505,365 568,318 652,326 C735,334 762,395 724,442" fill="url(#crossHatch)" fill-opacity="0.45"/>
  <!-- Serpent head & forked tongue at brow -->
  <path d="M522,405 C490,398 474,412 478,432 C494,438 516,434 532,422 Z" fill="#3B7B60" stroke="{ink}" stroke-width="2.4"/>
  <circle cx="498" cy="414" r="4.5" fill="#E3B85A" stroke="{ink}" stroke-width="1.2"/>
  <path d="M478,426 L448,432 M460,430 L446,442" stroke="#922E24" stroke-width="2.4"/>
</g>
<!-- Backstrap Weaving Loom stretching from tree post to Ixchel's waist -->
<g filter="url(#softShadow)">
  <!-- Woven textile panel on loom -->
  <polygon points="176,618 268,642 552,932 424,962" fill="#244B5A" stroke="{ink}" stroke-width="2.8"/>
  <polygon points="176,618 268,642 552,932 424,962" fill="url(#hatch45)" fill-opacity="0.38"/>
  {"".join(warp_lines)}
  <!-- Wooden loom batten & shuttle bars -->
  <line x1="168" y1="612" x2="278" y2="646" stroke="#B67E35" stroke-width="13" stroke-linecap="round"/>
  <line x1="168" y1="612" x2="278" y2="646" stroke="{ink}" stroke-width="2.2" stroke-linecap="round"/>
  <line x1="305" y1="762" x2="438" y2="795" stroke="#D5A044" stroke-width="12" stroke-linecap="round"/>
  <line x1="305" y1="762" x2="438" y2="795" stroke="{ink}" stroke-width="2.0" stroke-linecap="round"/>
  <line x1="414" y1="964" x2="564" y2="928" stroke="#B67E35" stroke-width="14" stroke-linecap="round"/>
  <line x1="414" y1="964" x2="564" y2="928" stroke="{ink}" stroke-width="2.2" stroke-linecap="round"/>
</g>
<!-- Flowing lunar water band at base -->
<path d="M74,1100 Q260,1075 480,1098 Q700,1120 886,1092 L886,1206 L74,1206 Z" fill="#234B5D" stroke="{ink}" stroke-width="2.6"/>
<path d="M74,1100 Q260,1075 480,1098 Q700,1120 886,1092 L886,1206 L74,1206 Z" fill="url(#horizEngrave)"/>
"""
    return wrap_svg(defs, body, border_meso(ink=ink, accent="#8F2E24", gold="#C69442", jade="#2E6553"))


def plate_meso_longcount() -> str:
    """5. Authentic carved Maya limestone stela displaying vertical bar-and-dot Long Count date glyphs & moss."""
    ink = "#1D1A14"
    extra_defs = """
    <linearGradient id="stelaStone" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#9A8E74"/>
      <stop offset="22%" stop-color="#D0C4A5"/>
      <stop offset="76%" stop-color="#BEB08F"/>
      <stop offset="100%" stop-color="#7B6F57"/>
    </linearGradient>
    <linearGradient id="jungleBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#274033"/>
      <stop offset="60%" stop-color="#3E5B45"/>
      <stop offset="100%" stop-color="#233224"/>
    </linearGradient>
    """
    defs = base_defs(105, ink=ink, accent="#6E3B25", paper_hi="#D9CEB4", paper_mid="#C2B494", paper_lo="#978868", extra_defs=extra_defs)
    # 5 Long Count rows: 13.0.0.0.0 (Baktun=13, Katun=0, Tun=0, Winal=0, Kin=0) with real Maya bar-and-dot numerals on left + period glyph on right
    rows_spec = [
        ("BAKTUN", 2, 3),  # 2 bars + 3 dots = 13
        ("KATUN",  1, 4),  # 9
        ("TUN",    2, 0),  # 10
        ("WINAL",  1, 2),  # 7
        ("KIN",    0, 4),  # 4
    ]
    rows_svg = []
    for idx, (_, bars, dots) in enumerate(rows_spec):
        ry = 345 + idx * 144
        # Left carved numeral niche (bars + dots)
        num_el = []
        for d in range(dots):
            dy = ry + 26 + d * (74 / max(dots, 1))
            num_el.append(f'<circle cx="294" cy="{dy:.1f}" r="9.5" fill="#8C3626" stroke="{ink}" stroke-width="2.0"/>')
            num_el.append(f'<circle cx="291" cy="{dy-2.5:.1f}" r="2.8" fill="#E3CE9E"/>')
        for b in range(bars):
            bx = 326 + b * 24
            num_el.append(f'<rect x="{bx}" y="{ry+14}" width="15" height="96" rx="6" fill="#A28D66" stroke="{ink}" stroke-width="2.2"/>')
            num_el.append(f'<rect x="{bx}" y="{ry+14}" width="15" height="96" rx="6" fill="url(#vertChisel)"/>')
        # Right carved Maya period head-variant glyph cartouche
        gx, gy = 408, ry + 6
        rows_svg.append(
            f'<g>'
            f'<rect x="262" y="{ry}" width="436" height="126" rx="14" fill="#BFB190" stroke="{ink}" stroke-width="2.6"/>'
            f'<rect x="262" y="{ry}" width="436" height="126" rx="14" fill="url(#stippleDots)"/>'
            f'<line x1="392" y1="{ry+10}" x2="392" y2="{ry+116}" stroke="{ink}" stroke-width="2.0" stroke-dasharray="6,4"/>'
            f'{"".join(num_el)}'
            # Carved stone glyph relief inside right panel
            f'<rect x="{gx}" y="{gy}" width="272" height="112" rx="16" fill="#C9BC9C" stroke="{ink}" stroke-width="2.4"/>'
            f'<rect x="{gx}" y="{gy}" width="272" height="112" rx="16" fill="url(#crossHatch)" fill-opacity="0.34"/>'
            f'<path d="M{gx+24},{gy+26} C{gx+65},{gy+12} {gx+135},{gy+14} {gx+165},{gy+44} C{gx+182},{gy+62} {gx+168},{gy+94} {gx+132},{gy+96} L{gx+42},{gy+94} C{gx+18},{gy+88} {gx+14},{gy+48} {gx+24},{gy+26} Z" fill="#B2A07B" stroke="{ink}" stroke-width="2.2"/>'
            f'<circle cx="{gx+72}" cy="{gy+50}" r="14" fill="#2F5E4D" stroke="{ink}" stroke-width="2.0"/>'
            f'<circle cx="{gx+72}" cy="{gy+50}" r="5" fill="#E3D2AA"/>'
            f'<path d="M{gx+112},{gy+44} Q{gx+134},{gy+32} {gx+148},{gy+56} Q{gx+128},{gy+76} {gx+106},{gy+66}" fill="none" stroke="{ink}" stroke-width="2.4"/>'
            # Suffix glyph scrolls on far right
            f'<rect x="{gx+194}" y="{gy+18}" width="58" height="76" rx="10" fill="#A6946F" stroke="{ink}" stroke-width="2.0"/>'
            f'<path d="M{gx+208},{gy+36} L{gx+238},{gy+36} M{gx+208},{gy+56} L{gx+238},{gy+56} M{gx+208},{gy+76} L{gx+238},{gy+76}" stroke="{ink}" stroke-width="2.4"/>'
            f'</g>'
        )
    # Jungle ferns & hanging vines framing the stela
    ferns = []
    for side in (-1, 1):
        bx = 128 if side == -1 else 832
        for k in range(8):
            fy = 260 + k * 110
            ferns.append(
                f'<path d="M{bx},{fy} Q{bx+side*68},{fy-28} {bx+side*112},{fy+12} Q{bx+side*56},{fy+16} {bx},{fy+22} Z" fill="#2F593F" stroke="{ink}" stroke-width="2.0"/>'
                f'<path d="M{bx},{fy+10} Q{bx+side*58},{fy-6} {bx+side*98},{fy+12}" fill="none" stroke="#9EB68E" stroke-width="1.2" stroke-opacity="0.65"/>'
            )
    body = f"""
{substrate_backdrop(105, fiber_color="#6E634D", foxing_color="#4E4A36")}
<!-- Deep Maya Peten rainforest canopy backdrop -->
<rect x="74" y="74" width="812" height="1132" fill="url(#jungleBg)" fill-opacity="0.82"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#hatch45)" fill-opacity="0.45"/>
<g>{"".join(ferns)}</g>
<!-- Monumental Weathered Maya Limestone Stela (irregular carved monolith, NO rounded rectangle TV remote!) -->
<g filter="url(#softShadow)">
  <path d="M225,1135 L214,268 C214,172 288,118 480,112 C672,118 746,172 746,268 L735,1135 Z" fill="url(#stelaStone)" stroke="{ink}" stroke-width="4.2"/>
  <path d="M225,1135 L214,268 C214,172 288,118 480,112 C672,118 746,172 746,268 L735,1135 Z" fill="url(#crossHatch)" fill-opacity="0.28"/>
  <!-- Chipped ancient limestone edges & cracks -->
  <path d="M214,420 L254,442 L236,466 M746,612 L704,638 L722,664 M395,120 L412,175 L442,196" fill="none" stroke="{ink}" stroke-width="2.4" stroke-opacity="0.68"/>
  <!-- Initial Series Introducing Glyph (ISIG) carved crown at top of stela -->
  <path d="M275,204 C330,152 630,152 685,204 L672,322 L288,322 Z" fill="#B5A480" stroke="{ink}" stroke-width="2.8"/>
  <path d="M275,204 C330,152 630,152 685,204 L672,322 L288,322 Z" fill="url(#hatchNeg45)" fill-opacity="0.4"/>
  <!-- Patron deity scroll inside ISIG -->
  <rect x="385" y="198" width="190" height="102" rx="18" fill="#8C3626" fill-opacity="0.72" stroke="{ink}" stroke-width="2.4"/>
  <circle cx="480" cy="248" r="28" fill="#D4B06A" stroke="{ink}" stroke-width="2.2"/>
  <path d="M312,248 Q345,212 372,248 Q345,284 312,248 Z M648,248 Q615,212 588,248 Q615,284 648,248 Z" fill="#2F5E4D" stroke="{ink}" stroke-width="2.0"/>
  <!-- 5 Vertical Long Count Rows -->
  {"".join(rows_svg)}
  <!-- Moss & lichen patches clinging to weathered limestone -->
  <path d="M216,285 C242,272 272,292 262,322 C240,330 218,318 216,285 Z" fill="#3B6443" fill-opacity="0.78" stroke="{ink}" stroke-width="1.4"/>
  <path d="M688,895 C720,884 744,915 738,965 C708,972 678,944 688,895 Z" fill="#3B6443" fill-opacity="0.76" stroke="{ink}" stroke-width="1.4"/>
  <path d="M224,1045 C265,1035 305,1065 292,1135 L225,1135 Z" fill="#2E5438" fill-opacity="0.82"/>
</g>
<!-- Carved stepped altar base -->
<rect x="148" y="1118" width="664" height="58" fill="#8E7F61" stroke="{ink}" stroke-width="3.0"/>
<rect x="148" y="1118" width="664" height="58" fill="url(#horizEngrave)"/>
"""
    return wrap_svg(defs, body, border_meso(ink=ink, accent="#7B3524", gold="#B59858", jade="#34634A"))


def plate_meso_mictlan() -> str:
    """6. Atmospheric Mesoamerican codex/stone engraving of the nine terraced levels of Mictlan, obsidian blades & Xoloitzcuintli."""
    ink = "#14100E"
    extra_defs = """
    <linearGradient id="mictlanSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1A222B"/>
      <stop offset="48%" stop-color="#3B2524"/>
      <stop offset="100%" stop-color="#191314"/>
    </linearGradient>
    <linearGradient id="obsidianBlade" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#5C6B75"/>
      <stop offset="45%" stop-color="#1B2126"/>
      <stop offset="100%" stop-color="#0B0E11"/>
    </linearGradient>
    """
    defs = base_defs(106, ink=ink, accent="#8E2B20", paper_hi="#D5C4A6", paper_mid="#B8A27E", paper_lo="#8C7452", extra_defs=extra_defs)
    # 9 descending underworld terraces (inverted stepped subterranean ziggurat)
    terraces = []
    for lvl in range(9):
        y = 330 + lvl * 86
        inset = 95 + lvl * 28
        w = W - 2 * inset
        col = "#4A3A31" if lvl % 2 == 0 else "#362A24"
        terraces.append(
            f'<rect x="{inset}" y="{y}" width="{w}" height="74" fill="{col}" stroke="{ink}" stroke-width="2.6"/>'
            f'<rect x="{inset}" y="{y}" width="{w}" height="74" fill="url(#horizEngrave)" fill-opacity="0.55"/>'
            f'<line x1="{inset+12}" y1="{y+14}" x2="{inset+w-12}" y2="{y+14}" stroke="#C89E5E" stroke-width="1.4" stroke-opacity="0.45"/>'
        )
    # Clashing obsidian mountain peaks & tecpatl flint knives on sides
    blades = []
    for side in (-1, 1):
        cx = 215 if side == -1 else 745
        blades.append(
            f'<g transform="translate({cx},520) rotate({side*18})">'
            f'<path d="M0,-155 L42,0 L0,155 L-42,0 Z" fill="url(#obsidianBlade)" stroke="#D9C49B" stroke-width="2.0"/>'
            f'<path d="M0,-155 L42,0 L0,155 L-42,0 Z" fill="url(#lightHatch)" fill-opacity="0.32"/>'
            f'<line x1="0" y1="-142" x2="0" y2="142" stroke="#D9C49B" stroke-width="1.6" stroke-opacity="0.7"/>'
            f'</g>'
        )
    body = f"""
{substrate_backdrop(106, fiber_color="#594735", foxing_color="#3E2D20")}
<rect x="74" y="74" width="812" height="1132" fill="url(#mictlanSky)" fill-opacity="0.92"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#crossHatch)" fill-opacity="0.35"/>
<!-- Eclipsed Underworld Moon & Clashing Obsidian Crags -->
<g>
  <circle cx="480" cy="218" r="88" fill="#8E2B20" stroke="#DFC492" stroke-width="2.6"/>
  <circle cx="480" cy="218" r="64" fill="#181214" stroke="#DFC492" stroke-width="1.8"/>
  {engraved_rays(480, 218, 92, 165, 32, "#DFC492", 1.5, 0.48)}
  <polygon points="74,380 230,175 340,380" fill="#231D1E" stroke="#C8A878" stroke-width="2.0"/>
  <polygon points="886,380 730,175 620,380" fill="#231D1E" stroke="#C8A878" stroke-width="2.0"/>
  <polygon points="74,380 230,175 340,380" fill="url(#lightHatch)" fill-opacity="0.22"/>
  <polygon points="886,380 730,175 620,380" fill="url(#lightHatch)" fill-opacity="0.22"/>
</g>
<!-- 9 Terraced Levels of Mictlan descending to Chiconahuapan River -->
<g filter="url(#softShadow)">
  {"".join(terraces)}
</g>
<!-- Guarding Tecpatl Obsidian Blades -->
<g filter="url(#softShadow)">{"".join(blades)}</g>
<!-- Central Xoloitzcuintli (Hairless Guide Dog of Souls) engraved silhouette in bronze/bone relief -->
<g filter="url(#softShadow)" transform="translate(480,695)">
  <ellipse cx="0" cy="185" rx="195" ry="38" fill="#120E0D" fill-opacity="0.65"/>
  <!-- Alert seated Xoloitzcuintli profile -->
  <path d="M-92,165 C-112,115 -102,40 -62,-8 C-42,-32 -18,-52 -16,-92 L-38,-146 L-4,-118 L24,-154 L28,-102 C58,-96 86,-82 104,-68 C108,-54 92,-44 68,-44 C56,-22 52,18 66,65 C84,125 104,162 118,170 L68,170 L46,98 L16,170 L-18,170 L-14,88 C-34,115 -42,148 -40,170 Z" fill="#C9A875" stroke="{ink}" stroke-width="3.2"/>
  <path d="M-92,165 C-112,115 -102,40 -62,-8 C-42,-32 -18,-52 -16,-92 L28,-102 C58,-96 86,-82 104,-68 C56,-22 52,18 66,65 L118,170 Z" fill="url(#crossHatch)" fill-opacity="0.45"/>
  <!-- Curled tail -->
  <path d="M-92,155 C-148,148 -164,92 -130,68 C-108,54 -94,76 -112,92" fill="none" stroke="#C9A875" stroke-width="14" stroke-linecap="round"/>
  <path d="M-92,155 C-148,148 -164,92 -130,68 C-108,54 -94,76 -112,92" fill="none" stroke="{ink}" stroke-width="2.4" stroke-linecap="round"/>
  <!-- Glowing amber eye & sacred jade collar -->
  <circle cx="46" cy="-76" r="5.5" fill="#D98B2B" stroke="{ink}" stroke-width="1.5"/>
  <path d="M-24,-54 Q18,-32 52,-46" fill="none" stroke="#8E2B20" stroke-width="10"/>
  <path d="M-24,-54 Q18,-32 52,-46" fill="none" stroke="#DFC492" stroke-width="2.2" stroke-dasharray="6,5"/>
</g>
<!-- River Apanohuacalhuia at bottom -->
<path d="M74,1085 Q280,1055 480,1088 Q680,1118 886,1080 L886,1206 L74,1206 Z" fill="#1F4252" stroke="#C8A878" stroke-width="2.4"/>
<path d="M120,1128 Q240,1108 360,1128 T600,1128 T840,1128 M120,1162 Q240,1142 360,1162 T600,1162 T840,1162" fill="none" stroke="#DFC492" stroke-width="2.0" stroke-opacity="0.62"/>
"""
    return wrap_svg(defs, body, border_meso(ink="#1A120E", accent="#8E2B20", gold="#C6984A", jade="#2E6155"))


def plate_meso_yaxche() -> str:
    """7. Monumental Codex Borgia World Tree (Ceiba / Yaxche) with underworld roots, textured trunk, and Quetzal bird."""
    ink = "#1B140E"
    extra_defs = """
    <linearGradient id="yaxSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#275566"/>
      <stop offset="52%" stop-color="#D7C39A"/>
      <stop offset="78%" stop-color="#B89B6C"/>
      <stop offset="100%" stop-color="#35241D"/>
    </linearGradient>
    <linearGradient id="ceibaBark" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#4A321B"/>
      <stop offset="35%" stop-color="#8A6136"/>
      <stop offset="72%" stop-color="#6B4825"/>
      <stop offset="100%" stop-color="#362212"/>
    </linearGradient>
    <radialGradient id="canopyJade" cx="50%" cy="40%" r="58%">
      <stop offset="0%" stop-color="#46805B"/>
      <stop offset="65%" stop-color="#28543C"/>
      <stop offset="100%" stop-color="#173325"/>
    </radialGradient>
    """
    defs = base_defs(107, ink=ink, accent="#8E2D20", paper_hi="#E8DAC0", paper_mid="#D3BF99", paper_lo="#AE9369", extra_defs=extra_defs)
    # Multi-tiered natural Ceiba canopy foliage boughs (NOT a mushroom/UFO!)
    boughs = [
        (480, 315, 290, 82),
        (305, 375, 165, 68),
        (655, 375, 165, 68),
        (220, 445, 118, 56),
        (740, 445, 118, 56),
        (395, 425, 138, 62),
        (565, 425, 138, 62),
        (480, 245, 185, 62),
    ]
    canopy_svg = []
    for bx, by, rx, ry in boughs:
        canopy_svg.append(
            f'<ellipse cx="{bx}" cy="{by}" rx="{rx}" ry="{ry}" fill="url(#canopyJade)" stroke="{ink}" stroke-width="2.8"/>'
            f'<ellipse cx="{bx}" cy="{by}" rx="{rx-8}" ry="{ry-8}" fill="url(#crossHatch)" fill-opacity="0.46"/>'
        )
    # Spreading gnarly roots plunging into Xibalba underworld strata
    roots = [
        "M425,845 C375,920 265,955 155,1035",
        "M448,855 C410,945 345,1020 265,1125",
        "M478,860 C475,960 455,1040 432,1152",
        "M512,855 C548,945 612,1025 692,1128",
        "M535,845 C585,920 695,955 805,1035",
        "M492,860 C510,965 538,1045 568,1152",
    ]
    roots_svg = []
    for r in roots:
        roots_svg.append(f'<path d="{r}" fill="none" stroke="{ink}" stroke-width="20" stroke-linecap="round"/>')
        roots_svg.append(f'<path d="{r}" fill="none" stroke="#78522B" stroke-width="14" stroke-linecap="round"/>')
        roots_svg.append(f'<path d="{r}" fill="none" stroke="#C8A064" stroke-width="2.2" stroke-dasharray="10,7" stroke-linecap="round"/>')
    # Ceiba trunk thorns & bark ridges
    thorns = []
    for ty in range(495, 825, 42):
        thorns.append(f'<polygon points="434,{ty} 418,{ty+7} 434,{ty+14}" fill="#B89056" stroke="{ink}" stroke-width="1.6"/>')
        thorns.append(f'<polygon points="526,{ty+18} 542,{ty+25} 526,{ty+32}" fill="#B89056" stroke="{ink}" stroke-width="1.6"/>')
    body = f"""
{substrate_backdrop(107)}
<rect x="74" y="74" width="812" height="1132" fill="url(#yaxSky)" fill-opacity="0.72"/>
<!-- Three Cosmic Realms Horizontal Codex Dividers (Heavens, Earth, Xibalba) -->
<g opacity="0.55">
  <line x1="74" y1="490" x2="886" y2="490" stroke="{ink}" stroke-width="2.0" stroke-dasharray="12,6"/>
  <rect x="74" y="860" width="812" height="346" fill="#2A1D16" fill-opacity="0.75"/>
  <rect x="74" y="860" width="812" height="346" fill="url(#horizEngrave)"/>
  <!-- Earth Crocodile / Cipactli back-plate ridge -->
  <path d="M74,860 L130,835 L186,860 L242,835 L298,860 L354,835 L410,860 L550,860 L606,835 L662,860 L718,835 L774,860 L830,835 L886,860" fill="#7D5C36" stroke="{ink}" stroke-width="2.6"/>
</g>
<!-- Celestial stars & cardinal glyphs in upper sky -->
{engraved_rays(480, 290, 220, 390, 32, "#EFE2C2", 1.3, 0.34)}
<!-- Underworld Roots -->
<g filter="url(#softShadow)">{"".join(roots_svg)}</g>
<!-- Monumental Buttressed Ceiba Trunk & Ascending Branches -->
<g filter="url(#softShadow)">
  <path d="M432,860 C435,720 438,570 430,455 L305,365 L325,352 L448,430 L465,310 L495,310 L512,430 L635,352 L655,365 L530,455 C522,570 525,720 528,860 Z" fill="url(#ceibaBark)" stroke="{ink}" stroke-width="3.2"/>
  <path d="M432,860 C435,720 438,570 430,455 L530,455 C522,570 525,720 528,860 Z" fill="url(#vertChisel)"/>
  {"".join(thorns)}
  <!-- Carved World-Axis Jade Disk on trunk -->
  <circle cx="480" cy="655" r="36" fill="#2F6A54" stroke="{ink}" stroke-width="2.8"/>
  <circle cx="480" cy="655" r="18" fill="#D5A144" stroke="{ink}" stroke-width="2.0"/>
</g>
<!-- Layered Canopy Foliage -->
<g filter="url(#softShadow)">{"".join(canopy_svg)}</g>
<!-- Resplendent Quetzal Bird perched atop the World Tree canopy -->
<g filter="url(#softShadow)">
  <!-- Long flowing emerald tail plumes cascading down right -->
  <path d="M518,225 C612,245 695,335 724,495 C736,562 710,635 674,672" fill="none" stroke="#2D7858" stroke-width="11" stroke-linecap="round"/>
  <path d="M524,232 C605,270 672,368 688,522 C696,584 665,645 636,678" fill="none" stroke="#4CA178" stroke-width="6" stroke-linecap="round"/>
  <path d="M518,225 C612,245 695,335 724,495" fill="none" stroke="{ink}" stroke-width="1.8" stroke-dasharray="6,6"/>
  <!-- Quetzal body, crimson breast & golden crest -->
  <ellipse cx="480" cy="212" rx="44" ry="26" transform="rotate(-14 480 212)" fill="#2D7858" stroke="{ink}" stroke-width="2.6"/>
  <path d="M454,218 C464,242 496,242 508,222 C494,216 468,214 454,218 Z" fill="#9E2D20" stroke="{ink}" stroke-width="1.8"/>
  <circle cx="442" cy="192" r="20" fill="#2D7858" stroke="{ink}" stroke-width="2.4"/>
  <path d="M432,174 L444,152 L450,174 L462,156 L462,178" fill="#D8A644" stroke="{ink}" stroke-width="1.6"/>
  <polygon points="424,190 404,198 426,202" fill="#E3B85A" stroke="{ink}" stroke-width="1.8"/>
  <circle cx="437" cy="189" r="3.5" fill="#F2E7CE"/>
</g>
"""
    return wrap_svg(defs, body, border_meso(ink=ink))


def plate_meso_yumkaax() -> str:
    """8. Refined Maya relief engraving of the Maize God emerging from a finely hatched flowering ear of corn with jade collar."""
    ink = "#1D1610"
    extra_defs = """
    <linearGradient id="cornGold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#9A6D26"/>
      <stop offset="42%" stop-color="#E3B85A"/>
      <stop offset="78%" stop-color="#C28D34"/>
      <stop offset="100%" stop-color="#764F19"/>
    </linearGradient>
    <linearGradient id="huskGreen" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#53855A"/>
      <stop offset="100%" stop-color="#224531"/>
    </linearGradient>
    """
    defs = base_defs(108, ink=ink, accent="#8E3224", paper_hi="#EAE0C6", paper_mid="#D6C49D", paper_lo="#B2996F", extra_defs=extra_defs)
    # Finely engraved maize kernels inside the upper ear of corn
    kernels = []
    for row in range(7):
        ky = 212 + row * 24
        half_w = 52 - abs(row - 3.2) * 8.5
        cols = max(3, int(half_w / 10))
        for c in range(-cols, cols + 1):
            kx = 480 + c * 15
            if abs(c * 15) <= half_w:
                kernels.append(
                    f'<rect x="{kx-6}" y="{ky-9}" width="12" height="18" rx="4" fill="url(#cornGold)" stroke="{ink}" stroke-width="1.5"/>'
                )
    # Flowing maize silk tassels
    silks = []
    for i in range(11):
        dx = -55 + i * 11
        silks.append(f'<path d="M{480+dx*0.4:.1f},198 Q{480+dx*1.4:.1f},145 {480+dx*2.2:.1f},112" fill="none" stroke="#C99438" stroke-width="2.4"/>')
    # Jade bead pectoral collar rows
    beads = []
    for row_i, (ry, count, r_bead) in enumerate([(742, 9, 13), (776, 11, 14), (814, 9, 12)]):
        for b in range(count):
            t = (b / (count - 1)) - 0.5
            bx = 480 + t * (230 + row_i * 36)
            by = ry + (1 - 4 * t * t) * 32
            beads.append(f'<circle cx="{bx:.1f}" cy="{by:.1f}" r="{r_bead}" fill="#326E58" stroke="{ink}" stroke-width="2.0"/>')
            beads.append(f'<circle cx="{bx-3:.1f}" cy="{by-3:.1f}" r="{r_bead*0.32:.1f}" fill="#A7D4BC"/>')
    body = f"""
{substrate_backdrop(108)}
<!-- Carved limestone temple niche behind the Maize God -->
<g opacity="0.62">
  <path d="M135,1140 L135,285 C135,165 280,105 480,105 C680,105 825,165 825,285 L825,1140 Z" fill="#C9B690" stroke="{ink}" stroke-width="2.8"/>
  <path d="M135,1140 L135,285 C135,165 280,105 480,105 C680,105 825,165 825,285 L825,1140 Z" fill="url(#horizEngrave)" fill-opacity="0.45"/>
  {engraved_rays(480, 485, 185, 345, 40, ink, 1.4, 0.36)}
</g>
<!-- Sweeping Engraved Maize Husks parting symmetrically -->
<g filter="url(#softShadow)">
  <path d="M480,995 C340,940 205,785 152,555 C235,610 345,705 432,815 Z" fill="url(#huskGreen)" stroke="{ink}" stroke-width="3.0"/>
  <path d="M480,995 C620,940 755,785 808,555 C725,610 615,705 528,815 Z" fill="url(#huskGreen)" stroke="{ink}" stroke-width="3.0"/>
  <path d="M480,995 C340,940 205,785 152,555 C235,610 345,705 432,815 Z" fill="url(#hatch45)"/>
  <path d="M480,995 C620,940 755,785 808,555 C725,610 615,705 528,815 Z" fill="url(#hatchNeg45)"/>
  <!-- Upper arching maize leaves flanking the cob -->
  <path d="M425,415 C310,365 205,390 148,475 C232,452 332,462 418,505 Z" fill="url(#huskGreen)" stroke="{ink}" stroke-width="2.8"/>
  <path d="M535,415 C650,365 755,390 812,475 C728,452 628,462 542,505 Z" fill="url(#huskGreen)" stroke="{ink}" stroke-width="2.8"/>
</g>
<!-- Flowering Ear of Corn Headdress -->
<g filter="url(#softShadow)">
  {"".join(silks)}
  <ellipse cx="480" cy="292" rx="68" ry="118" fill="url(#cornGold)" stroke="{ink}" stroke-width="3.0"/>
  {"".join(kernels)}
  <!-- Jade foliate browband -->
  <path d="M388,410 Q480,375 572,410 L558,455 Q480,428 402,455 Z" fill="#2E6852" stroke="{ink}" stroke-width="2.8"/>
  <circle cx="480" cy="416" r="16" fill="#E3B85A" stroke="{ink}" stroke-width="2.0"/>
</g>
<!-- Serene Classic Maya Limestone Relief Bust of Yum Kaax (graceful stone relief, NO goofy red face!) -->
<g filter="url(#softShadow)">
  <!-- Carved earspools & jade pendants -->
  <circle cx="372" cy="575" r="28" fill="#2E6852" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="372" cy="575" r="11" fill="#E3CE9E" stroke="{ink}" stroke-width="1.6"/>
  <circle cx="588" cy="575" r="28" fill="#2E6852" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="588" cy="575" r="11" fill="#E3CE9E" stroke="{ink}" stroke-width="1.6"/>
  <!-- Sculpted serene limestone-and-ochre face -->
  <path d="M396,455 C390,545 408,655 480,686 C552,655 570,545 564,455 C525,436 435,436 396,455 Z" fill="#D5BD91" stroke="{ink}" stroke-width="3.2"/>
  <path d="M396,455 C390,545 408,655 480,686 C552,655 570,545 564,455 Z" fill="url(#hatch45)" fill-opacity="0.34"/>
  <!-- Classical Maya calm closed-lidded meditation eyes, bridged nose, serene lips -->
  <path d="M418,538 Q442,522 464,538 Q442,548 418,538 Z M496,538 Q518,522 542,538 Q518,548 496,538 Z" fill="#EFE4C8" stroke="{ink}" stroke-width="2.2"/>
  <circle cx="442" cy="538" r="5" fill="{ink}"/>
  <circle cx="518" cy="538" r="5" fill="{ink}"/>
  <path d="M480,492 L472,584 L488,584 Z" fill="#B89B6B" stroke="{ink}" stroke-width="2.0"/>
  <path d="M452,622 Q480,636 508,622 Q480,614 452,622 Z" fill="#B28F5E" stroke="{ink}" stroke-width="2.0"/>
  <!-- Broad shoulders & Jade Bead Collar -->
  <path d="M312,732 C345,682 412,674 480,688 C548,674 615,682 648,732 L685,985 L275,985 Z" fill="#C2A677" stroke="{ink}" stroke-width="3.0"/>
  <path d="M312,732 C345,682 412,674 480,688 C548,674 615,682 648,732 L685,985 L275,985 Z" fill="url(#crossHatch)" fill-opacity="0.4"/>
  {"".join(beads)}
</g>
<!-- Fertile Earth Turtle-Shell / Water Glyph Pedestal -->
<g filter="url(#softShadow)">
  <path d="M165,1125 C185,1015 310,968 480,968 C650,968 775,1015 795,1125 Z" fill="#2A5B6B" stroke="{ink}" stroke-width="3.2"/>
  <path d="M165,1125 C185,1015 310,968 480,968 C650,968 775,1015 795,1125 Z" fill="url(#horizEngrave)"/>
  <path d="M245,1065 L715,1065 M320,1015 L640,1015" stroke="#DFC492" stroke-width="2.4" stroke-opacity="0.72"/>
</g>
"""
    return wrap_svg(defs, body, border_meso(ink=ink))


# ===========================================================================
# AFRICA (8 Plates) — Benin Bronze-Casting, Yoruba Adire & Ethnographic Copperplate
# ===========================================================================

def plate_afr_aje() -> str:
    """9. Finely engraved woven cowrie-shell shrine vessel brimming with cross-hatched cowries & antique brass coins."""
    ink = "#1C140E"
    extra_defs = """
    <linearGradient id="vesselClay" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#6B4423"/>
      <stop offset="35%" stop-color="#B87E42"/>
      <stop offset="72%" stop-color="#8F5D2B"/>
      <stop offset="100%" stop-color="#4A2D14"/>
    </linearGradient>
    <radialGradient id="brassCoin" cx="38%" cy="35%" r="60%">
      <stop offset="0%" stop-color="#EDD07E"/>
      <stop offset="65%" stop-color="#B98532"/>
      <stop offset="100%" stop-color="#6A4714"/>
    </radialGradient>
    """
    defs = base_defs(201, ink=ink, accent="#9E6E30", paper_hi="#ECE2CC", paper_mid="#D7C7A5", paper_lo="#B09B72", extra_defs=extra_defs)
    # Brimming mound of cowrie shells & engraved brass manilla/coins spilling from shrine vessel
    cowries = [
        (360, 565, 22, 34, -32), (420, 525, 24, 36, -15), (480, 505, 25, 38, 4),
        (542, 528, 23, 35, 18), (602, 566, 22, 34, 34),
        (395, 595, 22, 33, -22), (458, 578, 24, 36, -6), (522, 580, 24, 36, 12), (576, 602, 21, 32, 28),
        # Overflowing cowries on altar table
        (215, 1025, 19, 29, -55), (275, 1055, 20, 30, 24), (705, 1048, 20, 30, -35), (762, 1018, 19, 29, 48),
    ]
    cowrie_svg = "".join(cowrie_shell(x, y, rx, ry, ang, ink=ink) for x, y, rx, ry, ang in cowries)
    # Antique engraved brass coins & manilla rings suspended above / nestled among cowries
    coins = [(315, 455, 32), (480, 385, 38), (645, 455, 32), (385, 488, 24), (575, 488, 24), (242, 982, 26), (735, 976, 26)]
    coin_svg = []
    for cx, cy, r in coins:
        coin_svg.append(
            f'<g><circle cx="{cx}" cy="{cy}" r="{r}" fill="url(#brassCoin)" stroke="{ink}" stroke-width="2.4"/>'
            f'<circle cx="{cx}" cy="{cy}" r="{r*0.72:.1f}" fill="none" stroke="{ink}" stroke-width="1.4" stroke-dasharray="4,3"/>'
            f'<circle cx="{cx}" cy="{cy}" r="{r*0.28:.1f}" fill="{ink}" fill-opacity="0.25" stroke="{ink}" stroke-width="1.3"/></g>'
        )
    # Woven herringbone basket bands on the vessel body
    weave = []
    for row in range(6):
        wy = 665 + row * 48
        half_w = 225 - row * 18
        weave.append(f'<line x1="{480-half_w}" y1="{wy}" x2="{480+half_w}" y2="{wy}" stroke="{ink}" stroke-width="2.2"/>')
        for x in range(int(480 - half_w + 18), int(480 + half_w - 18), 32):
            weave.append(f'<path d="M{x-12},{wy+8} L{x},{wy+24} L{x+12},{wy+8}" fill="none" stroke="#E8CE96" stroke-width="1.8" stroke-opacity="0.72"/>')
            weave.append(f'<path d="M{x-12},{wy+38} L{x},{wy+22} L{x+12},{wy+38}" fill="none" stroke="{ink}" stroke-width="1.6" stroke-opacity="0.65"/>')
    body = f"""
{substrate_backdrop(201)}
<!-- Archival ethnographic backdrop with radiant brass prosperity aureole -->
<g opacity="0.86">
  <circle cx="480" cy="485" r="280" fill="#C69644" fill-opacity="0.16" stroke="{ink}" stroke-width="1.8" stroke-dasharray="10,6"/>
  {engraved_rays(480, 485, 160, 325, 48, ink, 1.4, 0.36)}
</g>
<!-- Carved wooden Yoruba shrine altar plinth -->
<g>
  <polygon points="105,1095 165,945 795,945 855,1095" fill="#9E8259" stroke="{ink}" stroke-width="2.8"/>
  <polygon points="105,1095 165,945 795,945 855,1095" fill="url(#horizEngrave)" fill-opacity="0.5"/>
  <rect x="105" y="1095" width="750" height="72" fill="#5A3E24" stroke="{ink}" stroke-width="2.8"/>
  <rect x="105" y="1095" width="750" height="72" fill="url(#crossHatch)" fill-opacity="0.45"/>
</g>
<!-- Overflowing Coins & Cowrie Mound -->
<g filter="url(#softShadow)">
  {"".join(coin_svg)}
  {cowrie_svg}
</g>
<!-- Woven Cowrie-Shrine Vessel (Ile Ori / Aje Calabash Bowl) -->
<g filter="url(#softShadow)">
  <!-- Vessel rim -->
  <ellipse cx="480" cy="618" rx="236" ry="52" fill="#523318" stroke="{ink}" stroke-width="3.2"/>
  <path d="M244,618 C252,825 325,975 415,1018 L545,1018 C635,975 708,825 716,618 Q480,682 244,618 Z" fill="url(#vesselClay)" stroke="{ink}" stroke-width="3.4"/>
  <path d="M244,618 C252,825 325,975 415,1018 L545,1018 C635,975 708,825 716,618 Q480,682 244,618 Z" fill="url(#crossHatch)" fill-opacity="0.38"/>
  {"".join(weave)}
  <!-- Braided cowrie-studded rim collar -->
  <path d="M238,618 Q480,688 722,618" fill="none" stroke="#E6CE98" stroke-width="11" stroke-linecap="round"/>
  <path d="M238,618 Q480,688 722,618" fill="none" stroke="{ink}" stroke-width="3.0" stroke-dasharray="14,8"/>
  <!-- Pedestal foot ring -->
  <path d="M388,1012 L362,1065 L598,1065 L572,1012 Z" fill="#6F4722" stroke="{ink}" stroke-width="2.8"/>
  <path d="M388,1012 L362,1065 L598,1065 L572,1012 Z" fill="url(#vertChisel)"/>
</g>
"""
    return wrap_svg(defs, body, border_africa(ink=ink, bronze="#A67432", indigo="#1E3854"))


def plate_afr_egungun() -> str:
    """10. Dramatic ethnographic woodcut of a whirling Yoruba Egungun ancestral masquerade in layered embroidered textile strips."""
    ink = "#18110C"
    extra_defs = """
    <linearGradient id="egSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#D2B688"/>
      <stop offset="65%" stop-color="#E6D5B4"/>
      <stop offset="100%" stop-color="#B99A6C"/>
    </linearGradient>
    """
    defs = base_defs(202, ink=ink, accent="#8E2A1E", paper_hi="#EAE0C8", paper_mid="#D5C39F", paper_lo="#AE956C", extra_defs=extra_defs)
    # Whirling kinetic dust & motion engraving arcs around the spinning masquerader
    swirls = []
    for i in range(6):
        ry = 520 + i * 105
        rx = 215 + i * 32
        swirls.append(
            f'<path d="M{480-rx},{ry} Q480,{ry+48} {480+rx},{ry-18}" fill="none" stroke="{ink}" stroke-width="2.0" stroke-opacity="0.38" stroke-dasharray="18,10"/>'
        )
    # Layered flying embroidered cloth lappets (agbada / labala strips) fanning dynamically in a whirl!
    lappet_colors = ["#8F291E", "#1F3E58", "#C48A30", "#2E5B43", "#70242A", "#B86B28", "#23495E", "#9E3622", "#C99A3B"]
    lappets = []
    for idx in range(11):
        t = (idx / 10.0) - 0.5  # -0.5 to +0.5
        top_x = 480 + t * 185
        top_y = 445 + abs(t) * 35
        # Dramatic centrifugal sweep to right & left as dancer spins
        bot_x = 480 + t * 620 + (42 if idx % 2 == 0 else -28)
        bot_y = 1045 - abs(t) * 140
        ctrl_x = 480 + t * 430 + 65
        ctrl_y = 760
        col = lappet_colors[idx % len(lappet_colors)]
        w_bot = 34
        d = (
            f"M{top_x-18:.1f},{top_y:.1f} Q{ctrl_x-22:.1f},{ctrl_y:.1f} {bot_x-w_bot:.1f},{bot_y:.1f} "
            f"L{bot_x+w_bot:.1f},{bot_y+14:.1f} Q{ctrl_x+24:.1f},{ctrl_y:.1f} {top_x+18:.1f},{top_y:.1f} Z"
        )
        lappets.append(f'<path d="{d}" fill="{col}" stroke="{ink}" stroke-width="2.6"/>')
        lappets.append(f'<path d="{d}" fill="url(#crossHatch)" fill-opacity="0.44"/>')
        # Embroidered geometric brocade stripe down center of each textile strip
        lappets.append(
            f'<path d="M{top_x:.1f},{top_y+10:.1f} Q{ctrl_x:.1f},{ctrl_y:.1f} {bot_x:.1f},{bot_y+4:.1f}" '
            f'fill="none" stroke="#EED8A2" stroke-width="3.2" stroke-dasharray="10,8"/>'
        )
    # Upper shoulder mantle layered patchwork
    mantle_strips = []
    for idx in range(7):
        t = (idx / 6.0) - 0.5
        mx = 480 + t * 240
        col = lappet_colors[(idx + 3) % len(lappet_colors)]
        mantle_strips.append(
            f'<path d="M{480+t*110:.1f},380 Q{mx+28:.1f},495 {mx+t*130:.1f},645 L{mx+t*130+46:.1f},635 Q{mx+52:.1f},490 {480+t*110+32:.1f},380 Z" '
            f'fill="{col}" stroke="{ink}" stroke-width="2.4"/>'
            f'<path d="M{480+t*110:.1f},380 Q{mx+28:.1f},495 {mx+t*130:.1f},645 L{mx+t*130+46:.1f},635 Q{mx+52:.1f},490 {480+t*110+32:.1f},380 Z" fill="url(#hatch45)" fill-opacity="0.42"/>'
        )
    body = f"""
{substrate_backdrop(202)}
<rect x="74" y="74" width="812" height="1132" fill="url(#egSky)" fill-opacity="0.55"/>
<!-- Kinetic woodcut dust-and-spirit vortex behind the whirling masquerade -->
<g>
  {engraved_rays(480, 520, 120, 385, 52, ink, 1.35, 0.30)}
  {"".join(swirls)}
</g>
<!-- Sweeping ground shadow of the spinning dancer -->
<ellipse cx="480" cy="1088" rx="315" ry="48" fill="#2A1E15" fill-opacity="0.45"/>
<ellipse cx="480" cy="1088" rx="285" ry="38" fill="url(#horizEngrave)"/>
<!-- Whirling Layered Egungun Embroidered Textile Lappets -->
<g filter="url(#softShadow)">
  {"".join(lappets)}
  {"".join(mantle_strips)}
  <!-- Woven net-mesh veil (awon) over masquerader's face -->
  <path d="M404,282 C404,235 556,235 556,282 L572,418 Q480,452 388,418 Z" fill="#261D17" stroke="{ink}" stroke-width="3.0"/>
  <path d="M404,282 C404,235 556,235 556,282 L572,418 Q480,452 388,418 Z" fill="url(#crossHatch)" stroke="#E5CCA0" stroke-width="1.2"/>
  <rect x="424" y="318" width="112" height="46" rx="8" fill="#8F291E" fill-opacity="0.72" stroke="#E5CCA0" stroke-width="2.0"/>
  <line x1="428" y1="341" x2="532" y2="341" stroke="#E5CCA0" stroke-width="1.6"/>
  <line x1="456" y1="320" x2="456" y2="362" stroke="#E5CCA0" stroke-width="1.6"/>
  <line x1="480" y1="320" x2="480" y2="362" stroke="#E5CCA0" stroke-width="1.6"/>
  <line x1="504" y1="320" x2="504" y2="362" stroke="#E5CCA0" stroke-width="1.6"/>
  <!-- Sculpted Wooden Ancestral Crest Headpiece (Ere Egungun) with cowrie trim -->
  <path d="M384,274 L412,188 L452,218 L480,145 L508,218 L548,188 L576,274 Z" fill="#6B4423" stroke="{ink}" stroke-width="3.2"/>
  <path d="M384,274 L412,188 L452,218 L480,145 L508,218 L548,188 L576,274 Z" fill="url(#vertChisel)"/>
  <circle cx="480" cy="222" r="24" fill="#C9923A" stroke="{ink}" stroke-width="2.4"/>
  <circle cx="480" cy="222" r="10" fill="#8F291E" stroke="{ink}" stroke-width="1.6"/>
  {cowrie_shell(415, 255, 11, 17, -20, ink=ink)}
  {cowrie_shell(448, 264, 11, 17, -8, ink=ink)}
  {cowrie_shell(512, 264, 11, 17, 8, ink=ink)}
  {cowrie_shell(545, 255, 11, 17, 20, ink=ink)}
</g>
"""
    return wrap_svg(defs, body, border_africa(ink=ink, bronze="#B47C32", indigo="#1E3C56"))


def plate_afr_erinle() -> str:
    """11. Engraved river-hunter's forged iron opa staff with perched bird finial, winding forest stream, and ivory tusk motifs."""
    ink = "#1A1510"
    extra_defs = """
    <linearGradient id="forgedIron" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#222528"/>
      <stop offset="45%" stop-color="#586168"/>
      <stop offset="100%" stop-color="#1A1D20"/>
    </linearGradient>
    <linearGradient id="ivoryTusk" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F2E7CE"/>
      <stop offset="65%" stop-color="#D4C29A"/>
      <stop offset="100%" stop-color="#A69066"/>
    </linearGradient>
    <linearGradient id="forestStream" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#295466"/>
      <stop offset="100%" stop-color="#173342"/>
    </linearGradient>
    """
    defs = base_defs(203, ink=ink, accent="#2F5E48", paper_hi="#EAE0C8", paper_mid="#D4C39E", paper_lo="#AD966E", extra_defs=extra_defs)
    # Forged iron bells & curled prongs branching from the sacred Opa Erinle staff
    prongs = []
    for y_p in (405, 515, 625):
        for side in (-1, 1):
            prongs.append(
                f'<path d="M480,{y_p} C{480+side*75},{y_p-15} {480+side*110},{y_p-55} {480+side*88},{y_p-82} C{480+side*68},{y_p-96} {480+side*52},{y_p-74} {480+side*68},{y_p-62}" '
                f'fill="none" stroke="url(#forgedIron)" stroke-width="9" stroke-linecap="round"/>'
                f'<path d="M480,{y_p} C{480+side*75},{y_p-15} {480+side*110},{y_p-55} {480+side*88},{y_p-82}" fill="none" stroke="#C8CFD4" stroke-width="1.6" stroke-opacity="0.6"/>'
            )
    # Forest river reeds & palm foliage along the winding stream banks
    reeds = []
    for side in (-1, 1):
        for i in range(6):
            rx = (135 + i * 26) if side == -1 else (825 - i * 26)
            ry = 860 + (i % 3) * 45
            reeds.append(f'<path d="M{rx},{ry+180} Q{rx+side*25},{ry+70} {rx+side*48},{ry-45}" fill="none" stroke="#28503A" stroke-width="4.2"/>')
            reeds.append(f'<ellipse cx="{rx+side*48}" cy="{ry-45}" rx="7" ry="22" transform="rotate({side*18} {rx+side*48} {ry-45})" fill="#36664B" stroke="{ink}" stroke-width="1.5"/>')
    body = f"""
{substrate_backdrop(203)}
<!-- Lush engraved forest canopy & sunlit glade -->
<g opacity="0.58">
  <rect x="74" y="74" width="812" height="680" fill="#325642" fill-opacity="0.22"/>
  <rect x="74" y="74" width="812" height="680" fill="url(#hatch45)" fill-opacity="0.26"/>
</g>
<!-- Winding Forest Stream (Erinle River) curving from upper valley to foreground -->
<g>
  <path d="M355,660 C220,725 185,815 390,875 C615,940 740,1010 665,1206 L255,1206 C380,1045 275,980 185,905 C90,825 145,715 310,660 Z" fill="url(#forestStream)" stroke="{ink}" stroke-width="2.8"/>
  <path d="M355,660 C220,725 185,815 390,875 C615,940 740,1010 665,1206 L255,1206 C380,1045 275,980 185,905 C90,825 145,715 310,660 Z" fill="url(#horizEngrave)"/>
  <!-- Engraved silver water ripples -->
  <path d="M245,795 Q365,815 475,855 M315,925 Q465,955 585,1015 M365,1065 Q485,1095 575,1145" fill="none" stroke="#DCE6E8" stroke-width="2.4" stroke-opacity="0.68"/>
  {"".join(reeds)}
</g>
<!-- Twin Carved Elephant Ivory Tusks framing the sacred Opa staff -->
<g filter="url(#softShadow)">
  <path d="M320,1065 C195,935 148,730 188,495 C208,390 258,315 305,275 C275,365 256,475 268,615 C280,758 328,895 392,1025 Z" fill="url(#ivoryTusk)" stroke="{ink}" stroke-width="3.0"/>
  <path d="M640,1065 C765,935 812,730 772,495 C752,390 702,315 655,275 C685,365 704,475 692,615 C680,758 632,895 568,1025 Z" fill="url(#ivoryTusk)" stroke="{ink}" stroke-width="3.0"/>
  <path d="M320,1065 C195,935 148,730 188,495 C208,390 258,315 305,275 C275,365 256,475 268,615 Z" fill="url(#hatch45)" fill-opacity="0.34"/>
  <path d="M640,1065 C765,935 812,730 772,495 C752,390 702,315 655,275 C685,365 704,475 692,615 Z" fill="url(#hatchNeg45)" fill-opacity="0.34"/>
  <!-- Carved geometric bands on ivory tusks -->
  <path d="M188,680 L272,665 M214,810 L306,785 M772,680 L688,665 M746,810 L654,785" stroke="#8C5D2B" stroke-width="4.5"/>
</g>
<!-- Central Forged-Iron Opa Staff of Erinle with Perched Bird Finial -->
<g filter="url(#softShadow)">
  {"".join(prongs)}
  <!-- Main wrought-iron shaft -->
  <rect x="468" y="305" width="24" height="845" rx="6" fill="url(#forgedIron)" stroke="{ink}" stroke-width="2.8"/>
  <!-- Brass collar bindings -->
  <rect x="460" y="395" width="40" height="18" rx="4" fill="#C48E38" stroke="{ink}" stroke-width="2.0"/>
  <rect x="460" y="505" width="40" height="18" rx="4" fill="#C48E38" stroke="{ink}" stroke-width="2.0"/>
  <rect x="460" y="615" width="40" height="18" rx="4" fill="#C48E38" stroke="{ink}" stroke-width="2.0"/>
  <!-- Forged iron circular disk platform & perched messenger bird finial -->
  <ellipse cx="480" cy="306" rx="78" ry="18" fill="url(#forgedIron)" stroke="{ink}" stroke-width="2.6"/>
  <!-- Perched Iron Bird (Eye) with engraved wing feathers -->
  <path d="M442,272 C432,235 452,195 495,192 C522,190 546,204 556,225 L592,238 L552,248 C542,278 505,295 462,292 L392,315 L418,278 Z" fill="url(#forgedIron)" stroke="{ink}" stroke-width="2.8"/>
  <path d="M452,238 C478,225 512,232 528,255 C502,262 468,262 448,252 Z" fill="#C48E38" stroke="{ink}" stroke-width="2.0"/>
  <circle cx="525" cy="218" r="5" fill="#EBD8A8"/>
</g>
"""
    return wrap_svg(defs, body, border_africa(ink=ink, bronze="#9E6E30", indigo="#204556"))


def plate_afr_ibeji() -> str:
    """12. Museum-grade ethnographic engraving of twin carved Yoruba Ere Ibeji wooden figures with scarification, beads & cowrie base."""
    ink = "#1A120C"
    extra_defs = """
    <linearGradient id="irokoWood" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#4A2914"/>
      <stop offset="38%" stop-color="#8A5228"/>
      <stop offset="72%" stop-color="#6B3C1B"/>
      <stop offset="100%" stop-color="#331B0B"/>
    </linearGradient>
    <linearGradient id="indigoCoiffure" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#28466B"/>
      <stop offset="100%" stop-color="#132338"/>
    </linearGradient>
    """
    defs = base_defs(204, ink=ink, accent="#8C3122", paper_hi="#ECE2CC", paper_mid="#D6C4A1", paper_lo="#AF976E", extra_defs=extra_defs)

    def ere_ibeji(cx: float) -> str:
        # Carved Yoruba Ere Ibeji statuette: high conical indigo-dyed coiffure, serene almond eyes,
        # fine cheek scarification (ila), beaded coral/brass waist & neck strands, carved pedestal
        return f"""
        <g filter="url(#softShadow)">
          <!-- High tiered indigo-dyed carved coiffure -->
          <path d="M{cx-66},345 C{cx-72},255 {cx-42},175 {cx},158 C{cx+42},175 {cx+72},255 {cx+66},345 Z" fill="url(#indigoCoiffure)" stroke="{ink}" stroke-width="3.0"/>
          <path d="M{cx-66},345 C{cx-72},255 {cx-42},175 {cx},158 C{cx+42},175 {cx+72},255 {cx+66},345 Z" fill="url(#crossHatch)" fill-opacity="0.5"/>
          <path d="M{cx-54},298 Q{cx},278 {cx+54},298 M{cx-44},245 Q{cx},226 {cx+44},245" fill="none" stroke="#9BB6CE" stroke-width="2.0" stroke-opacity="0.55"/>
          <!-- Sculpted wooden head -->
          <path d="M{cx-62},338 C{cx-64},425 {cx-42},492 {cx},504 C{cx+42},492 {cx+64},425 {cx+62},338 Q{cx},320 {cx-62},338 Z" fill="url(#irokoWood)" stroke="{ink}" stroke-width="3.0"/>
          <path d="M{cx-62},338 C{cx-64},425 {cx-42},492 {cx},504 C{cx+42},492 {cx+64},425 {cx+62},338 Z" fill="url(#vertChisel)" fill-opacity="0.45"/>
          <!-- Classic Yoruba carved almond eyes with heavy lids -->
          <path d="M{cx-44},405 Q{cx-25},388 {cx-8},405 Q{cx-25},418 {cx-44},405 Z" fill="#C99A64" stroke="{ink}" stroke-width="2.2"/>
          <path d="M{cx+8},405 Q{cx+25},388 {cx+44},405 Q{cx+25},418 {cx+8},405 Z" fill="#C99A64" stroke="{ink}" stroke-width="2.2"/>
          <line x1="{cx-42}" y1="405" x2="{cx-10}" y2="405" stroke="{ink}" stroke-width="1.8"/>
          <line x1="{cx+10}" y1="405" x2="{cx+42}" y2="405" stroke="{ink}" stroke-width="1.8"/>
          <!-- Carved nose, calm lips & 3 horizontal cheek scarification marks (ila) -->
          <path d="M{cx},404 L{cx-9},444 L{cx+9},444 Z" fill="#5A3316" stroke="{ink}" stroke-width="1.8"/>
          <path d="M{cx-20},466 Q{cx},476 {cx+20},466 Q{cx},460 {cx-20},466 Z" fill="#5A3316" stroke="{ink}" stroke-width="1.8"/>
          <path d="M{cx-48},434 L{cx-32},434 M{cx-47},442 L{cx-31},442 M{cx-45},450 L{cx-31},450 M{cx+32},434 L{cx+48},434 M{cx+31},442 L{cx+47},442 M{cx+31},450 L{cx+45},450" stroke="#E2C391" stroke-width="1.6" stroke-opacity="0.8"/>
          <!-- Cylindrical neck & coral/cowrie beaded necklace -->
          <rect x="{cx-22}" y="496" width="44" height="44" fill="url(#irokoWood)" stroke="{ink}" stroke-width="2.6"/>
          <path d="M{cx-48},538 Q{cx},572 {cx+48},538" fill="none" stroke="#A63424" stroke-width="12" stroke-linecap="round"/>
          <path d="M{cx-48},538 Q{cx},572 {cx+48},538" fill="none" stroke="#F0E2C0" stroke-width="4" stroke-dasharray="6,6"/>
          <!-- Carved torso, shoulders & arms resting at flanks -->
          <path d="M{cx-66},555 C{cx-76},635 {cx-76},735 {cx-66},815 L{cx-46},815 L{cx-44},648 L{cx-42},825 L{cx+42},825 L{cx+44},648 L{cx+46},815 L{cx+66},815 C{cx+76},735 {cx+76},635 {cx+66},555 C{cx+36},538 {cx-36},538 {cx-66},555 Z" fill="url(#irokoWood)" stroke="{ink}" stroke-width="3.0"/>
          <path d="M{cx-42},565 L{cx+42},565 L{cx+42},825 L{cx-42},825 Z" fill="url(#crossHatch)" fill-opacity="0.35"/>
          <!-- Beaded waist belt -->
          <rect x="{cx-46}" y="732" width="92" height="22" rx="4" fill="#C99238" stroke="{ink}" stroke-width="2.0"/>
          <path d="M{cx-42},743 L{cx+42},743" stroke="#1E3B56" stroke-width="5" stroke-dasharray="8,6"/>
          <!-- Sturdy carved legs on plinth -->
          <rect x="{cx-38}" y="822" width="30" height="158" rx="6" fill="url(#irokoWood)" stroke="{ink}" stroke-width="2.8"/>
          <rect x="{cx+8}" y="822" width="30" height="158" rx="6" fill="url(#irokoWood)" stroke="{ink}" stroke-width="2.8"/>
          <rect x="{cx-58}" y="975" width="116" height="32" rx="4" fill="#523017" stroke="{ink}" stroke-width="2.8"/>
        </g>
        """

    base_cowries = "".join(
        cowrie_shell(215 + i * 66, 1068, 16, 24, 90, ink=ink) for i in range(9)
    )
    body = f"""
{substrate_backdrop(204)}
<!-- Twin architectural museum niche arches -->
<g opacity="0.58">
  <path d="M128,1045 L128,255 C128,155 245,112 315,112 C385,112 465,155 465,255 L465,1045 Z" fill="#C6B18B" stroke="{ink}" stroke-width="2.4"/>
  <path d="M495,1045 L495,255 C495,155 575,112 645,112 C715,112 832,155 832,255 L832,1045 Z" fill="#C6B18B" stroke="{ink}" stroke-width="2.4"/>
  <rect x="128" y="112" width="704" height="933" fill="url(#horizEngrave)" fill-opacity="0.34"/>
</g>
<!-- Shared Cowrie-Shell Ceremonial Pedestal -->
<g filter="url(#softShadow)">
  <rect x="135" y="1008" width="690" height="122" rx="8" fill="#634224" stroke="{ink}" stroke-width="3.2"/>
  <rect x="135" y="1008" width="690" height="122" rx="8" fill="url(#crossHatch)" fill-opacity="0.45"/>
  {base_cowries}
</g>
<!-- Linking Sacred Cowrie Strand between the Twins -->
<path d="M362,745 Q480,825 598,745" fill="none" stroke="#8C3122" stroke-width="8"/>
<path d="M362,745 Q480,825 598,745" fill="none" stroke="#F0E4C8" stroke-width="4" stroke-dasharray="7,7"/>
{cowrie_shell(480, 785, 16, 25, 0, ink=ink)}
<!-- Twin Ere Ibeji Figures -->
{ere_ibeji(315)}
{ere_ibeji(645)}
"""
    return wrap_svg(defs, body, border_africa(ink=ink, bronze="#9E6E30", indigo="#1E3654"))


def plate_afr_ogun() -> str:
    """13. Dramatic forged-iron engraving of Ogun's blacksmith anvil, hammer, ceremonial cutlass, and sacred mariwo palm fronds over glowing forge sparks."""
    ink = "#14100E"
    extra_defs = """
    <radialGradient id="forgeGlow" cx="38%" cy="48%" r="64%">
      <stop offset="0%" stop-color="#F6BE54"/>
      <stop offset="38%" stop-color="#C94E20"/>
      <stop offset="76%" stop-color="#581C14"/>
      <stop offset="100%" stop-color="#1C1410"/>
    </radialGradient>
    <linearGradient id="steelBlade" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#DCE1E3"/>
      <stop offset="45%" stop-color="#76818A"/>
      <stop offset="100%" stop-color="#282E33"/>
    </linearGradient>
    <linearGradient id="anvilIron" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#565E64"/>
      <stop offset="45%" stop-color="#2B3035"/>
      <stop offset="100%" stop-color="#14171A"/>
    </linearGradient>
    """
    defs = base_defs(205, ink=ink, accent="#B64222", paper_hi="#D8C8AA", paper_mid="#BAA47E", paper_lo="#8E7550", extra_defs=extra_defs)
    # Sacred Mariwo shredded golden-green palm fronds hanging along the shrine lintel
    mariwo = []
    for x in range(112, 852, 24):
        length = 128 + ((x * 17) % 68)
        col = "#4E7843" if (x // 24) % 2 == 0 else "#9AA848"
        mariwo.append(
            f'<path d="M{x},82 Q{x+8},{82+length*0.55:.1f} {x-4},{82+length:.1f}" fill="none" stroke="{col}" stroke-width="5.2" stroke-linecap="round"/>'
            f'<path d="M{x},82 Q{x+8},{82+length*0.55:.1f} {x-4},{82+length:.1f}" fill="none" stroke="{ink}" stroke-width="1.3"/>'
        )
    # Rising forge sparks & ember streaks
    rng = random.Random(505)
    sparks = []
    for _ in range(52):
        sx = rng.randint(150, 810)
        sy = rng.randint(250, 880)
        r = rng.uniform(1.8, 5.2)
        sparks.append(f'<circle cx="{sx}" cy="{sy}" r="{r:.1f}" fill="#F4C768" fill-opacity="{rng.uniform(0.5, 0.95):.2f}"/>')
        if rng.random() < 0.45:
            sparks.append(f'<line x1="{sx}" y1="{sy}" x2="{sx+rng.randint(-12,12)}" y2="{sy-rng.randint(14,32)}" stroke="#E69238" stroke-width="1.5" stroke-opacity="0.7"/>')
    body = f"""
{substrate_backdrop(205, fiber_color="#4E3B2B", foxing_color="#38251A")}
<!-- Dark iron-forge chamber glowing with charcoal fire -->
<rect x="74" y="74" width="812" height="1132" fill="url(#forgeGlow)" fill-opacity="0.93"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#crossHatch)" fill-opacity="0.4"/>
{engraved_rays(480, 680, 95, 360, 44, "#F0BE64", 1.35, 0.28)}
<g>{"".join(sparks)}</g>
<!-- Sacred Mariwo Palm-Frond Curtain at Top -->
<g filter="url(#softShadow)">
  <rect x="74" y="74" width="812" height="24" fill="#4A2E18" stroke="{ink}" stroke-width="2.4"/>
  {"".join(mariwo)}
</g>
<!-- Crossed Ceremonial Cutlass (Ada Ogun) & Blacksmith Sledgehammer -->
<g filter="url(#softShadow)">
  <!-- Ceremonial Cutlass angled bottom-left to top-right -->
  <g transform="translate(480,580) rotate(-38)">
    <!-- Carved wooden & brass hilt -->
    <rect x="-295" y="-18" width="122" height="36" rx="10" fill="#6F421E" stroke="{ink}" stroke-width="2.8"/>
    <rect x="-182" y="-34" width="18" height="68" rx="4" fill="#C99238" stroke="{ink}" stroke-width="2.4"/>
    <!-- Broad curved ceremonial iron blade with pierced geometric motifs -->
    <path d="M-164,-24 L155,-44 C248,-46 292,-12 310,16 C255,44 175,38 -164,22 Z" fill="url(#steelBlade)" stroke="{ink}" stroke-width="3.2"/>
    <path d="M-164,-24 L155,-44 C248,-46 292,-12 310,16 C255,44 175,38 -164,22 Z" fill="url(#hatch45)" fill-opacity="0.38"/>
    <circle cx="95" cy="-4" r="11" fill="#1E1714" stroke="#DCE1E3" stroke-width="2.0"/>
    <circle cx="150" cy="-6" r="14" fill="#1E1714" stroke="#DCE1E3" stroke-width="2.0"/>
    <line x1="-145" y1="0" x2="65" y2="-4" stroke="#EFE6D0" stroke-width="2.2" stroke-opacity="0.72"/>
  </g>
  <!-- Heavy Blacksmith Hammer angled bottom-right to top-left -->
  <g transform="translate(480,575) rotate(36)">
    <rect x="-255" y="-15" width="465" height="30" rx="8" fill="#7A4C24" stroke="{ink}" stroke-width="2.8"/>
    <rect x="-255" y="-15" width="465" height="30" rx="8" fill="url(#horizEngrave)"/>
    <path d="M145,-78 L242,-66 L242,66 L145,78 L112,56 L112,-56 Z" fill="url(#anvilIron)" stroke="#C6CFD4" stroke-width="2.4"/>
    <path d="M145,-78 L242,-66 L242,66 L145,78 Z" fill="url(#lightHatch)" fill-opacity="0.26"/>
  </g>
</g>
<!-- Monumental Forged-Iron Blacksmith Anvil resting on Glowing Hearth -->
<g filter="url(#softShadow)">
  <!-- Glowing hearth embers beneath anvil -->
  <ellipse cx="480" cy="1085" rx="345" ry="56" fill="#C94B1E" fill-opacity="0.65"/>
  <path d="M160,1045 L255,1045 L280,1010 L680,1010 L705,1045 L800,1045 L825,1125 L135,1125 Z" fill="#2A1D16" stroke="#C89B54" stroke-width="2.4"/>
  <!-- Anvil body with horn and hardy hole -->
  <path d="M168,815 C225,795 288,788 335,788 L675,788 L715,824 L658,865 C625,905 632,965 695,1015 L265,1015 C328,965 335,905 302,865 C255,856 196,842 168,815 Z" fill="url(#anvilIron)" stroke="#D4C29A" stroke-width="2.8"/>
  <path d="M168,815 L675,788 L715,824 L658,865 L695,1015 L265,1015 Z" fill="url(#lightHatch)" fill-opacity="0.22"/>
  <line x1="315" y1="812" x2="665" y2="812" stroke="#E5B664" stroke-width="2.4" stroke-opacity="0.72"/>
  <!-- Sacred iron chain links draped across anvil foot -->
  <ellipse cx="415" cy="1055" rx="34" ry="16" fill="none" stroke="#D2A24C" stroke-width="7"/>
  <ellipse cx="478" cy="1055" rx="34" ry="16" fill="none" stroke="#8C959C" stroke-width="7"/>
  <ellipse cx="541" cy="1055" rx="34" ry="16" fill="none" stroke="#D2A24C" stroke-width="7"/>
</g>
"""
    return wrap_svg(defs, body, border_africa(ink="#16100C", bronze="#C48534", indigo="#7E2B1E"))


def plate_afr_olokun() -> str:
    """14. Museum-grade Benin-bronze inspired engraving of sea-king Olokun's coral-beaded crown, mudfish motifs & deeply hatched ocean swells."""
    ink = "#18120C"
    extra_defs = """
    <linearGradient id="beninBronze" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#D9A852"/>
      <stop offset="45%" stop-color="#9A6828"/>
      <stop offset="100%" stop-color="#4A2E11"/>
    </linearGradient>
    <linearGradient id="coralBead" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#B83B28"/>
      <stop offset="100%" stop-color="#6B1B12"/>
    </linearGradient>
    <linearGradient id="abyssSea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#223D4E"/>
      <stop offset="100%" stop-color="#10202C"/>
    </linearGradient>
    """
    defs = base_defs(206, ink=ink, accent="#9E3422", paper_hi="#E6D7B6", paper_mid="#CDB68B", paper_lo="#9E8458", extra_defs=extra_defs)
    # Conical Benin coral-beaded royal crown (Ade) latticework
    crown_beads = []
    for row in range(8):
        ry = 245 + row * 38
        half_w = 58 + row * 19
        cols = 5 + row
        for c in range(cols):
            bx = (480 - half_w) + (2 * half_w) * (c / max(cols - 1, 1))
            crown_beads.append(f'<circle cx="{bx:.1f}" cy="{ry}" r="11" fill="url(#coralBead)" stroke="{ink}" stroke-width="1.8"/>')
            crown_beads.append(f'<circle cx="{bx-3:.1f}" cy="{ry-3}" r="3.2" fill="#EBB48A"/>')
    # Hanging royal coral bead fringe (Iboju) veiling crown rim
    fringe = []
    for x in range(292, 672, 22):
        fringe.append(f'<line x1="{x}" y1="548" x2="{x}" y2="668" stroke="#9E2D20" stroke-width="5.2" stroke-dasharray="8,4"/>')
        fringe.append(f'<circle cx="{x}" cy="672" r="5.5" fill="#D9A852" stroke="{ink}" stroke-width="1.4"/>')
    # Deeply engraved oceanic swells at bottom
    swells = []
    for row in range(4):
        sy = 845 + row * 78
        col = "#1D3849" if row % 2 == 0 else "#142937"
        swells.append(
            f'<path d="M74,{sy} Q185,{sy-44} 295,{sy} T515,{sy} T735,{sy} T886,{sy-18} L886,1206 L74,1206 Z" fill="{col}" stroke="{ink}" stroke-width="2.6"/>'
            f'<path d="M74,{sy} Q185,{sy-44} 295,{sy} T515,{sy} T735,{sy} T886,{sy-18}" fill="none" stroke="#D9BE8C" stroke-width="2.2" stroke-opacity="0.65"/>'
        )
    # Twin Benin Bronze Mudfish (Eja-Aro) curling symmetrically on left and right of the crown
    def mudfish(side: int) -> str:
        cx = 480 + side * 248
        return f"""
        <g transform="translate({cx},715) scale({side},1)" filter="url(#softShadow)">
          <path d="M-45,-125 C28,-135 88,-72 78,24 C68,110 8,162 -64,152 C-12,118 18,62 12,-10 C6,-62 -15,-98 -45,-125 Z" fill="url(#beninBronze)" stroke="{ink}" stroke-width="3.0"/>
          <path d="M-45,-125 C28,-135 88,-72 78,24 C68,110 8,162 -64,152" fill="url(#crossHatch)" fill-opacity="0.45"/>
          <!-- Mudfish barbels & carved scale rings -->
          <path d="M-42,-120 C-74,-140 -92,-120 -82,-95 M-35,-112 C-66,-115 -84,-92 -72,-74" fill="none" stroke="#D9A852" stroke-width="3.2"/>
          <circle cx="-12" cy="-102" r="6" fill="#18120C"/>
          <path d="M22,-65 Q48,-55 58,-28 M36,-10 Q60,0 56,34 M26,52 Q46,72 30,104" fill="none" stroke="#EFE0B8" stroke-width="2.0" stroke-opacity="0.72"/>
        </g>
        """

    body = f"""
{substrate_backdrop(206, fiber_color="#7A6242", foxing_color="#594228")}
<!-- Cast Benin Bronze Plaque Background with Stippled River-Leaf Rosettes -->
<rect x="74" y="74" width="812" height="1132" fill="#B6945A" fill-opacity="0.34"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#stippleDots)"/>
{engraved_rays(480, 420, 175, 345, 48, ink, 1.4, 0.32)}
<!-- Deeply Hatched Abyssal Ocean Swells -->
<g>
  {"".join(swells)}
  <rect x="74" y="830" width="812" height="376" fill="url(#horizEngrave)" fill-opacity="0.45"/>
</g>
<!-- Twin Benin Bronze Mudfish Guardians -->
{mudfish(-1)}
{mudfish(1)}
<!-- Monumental Benin Royal Coral-Beaded Crown (Ade Olokun) -->
<g filter="url(#softShadow)">
  <!-- Tall coral-beaded spire & bronze bird finial -->
  <rect x="466" y="128" width="28" height="115" rx="8" fill="url(#coralBead)" stroke="{ink}" stroke-width="2.6"/>
  <path d="M480,102 L512,134 L480,154 L448,134 Z" fill="url(#beninBronze)" stroke="{ink}" stroke-width="2.4"/>
  <!-- Conical Crown Shell -->
  <path d="M286,545 L425,222 L535,222 L674,545 Z" fill="url(#beninBronze)" stroke="{ink}" stroke-width="3.6"/>
  <path d="M286,545 L425,222 L535,222 L674,545 Z" fill="url(#crossHatch)" fill-opacity="0.38"/>
  {"".join(crown_beads)}
  <!-- Engraved bronze brow band with rosette bosses -->
  <rect x="274" y="518" width="412" height="36" rx="8" fill="url(#beninBronze)" stroke="{ink}" stroke-width="3.0"/>
  <circle cx="340" cy="536" r="10" fill="#9E2D20" stroke="{ink}" stroke-width="1.8"/>
  <circle cx="480" cy="536" r="13" fill="#9E2D20" stroke="{ink}" stroke-width="2.0"/>
  <circle cx="620" cy="536" r="10" fill="#9E2D20" stroke="{ink}" stroke-width="1.8"/>
  <!-- Veiling Coral Bead Fringe -->
  {"".join(fringe)}
  <!-- Engraved Benin Bronze Collar Plinth below veil -->
  <path d="M335,685 Q480,752 625,685 L655,785 Q480,858 305,785 Z" fill="url(#beninBronze)" stroke="{ink}" stroke-width="3.2"/>
  <path d="M335,685 Q480,752 625,685 L655,785 Q480,858 305,785 Z" fill="url(#horizEngrave)"/>
</g>
"""
    return wrap_svg(defs, body, border_africa(ink=ink, bronze="#B07A30", indigo="#1B364A"))


def plate_afr_yemoja() -> str:
    """15. Archival indigo-adire & copperplate engraving of river-mother Yemoja's silver crescent fan (abebe), cowrie waves & water-jar."""
    ink = "#111A26"
    extra_defs = """
    <linearGradient id="adireIndigo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#4A759E"/>
      <stop offset="48%" stop-color="#22466E"/>
      <stop offset="100%" stop-color="#11243B"/>
    </linearGradient>
    <radialGradient id="silverFan" cx="42%" cy="38%" r="60%">
      <stop offset="0%" stop-color="#F2F4F5"/>
      <stop offset="58%" stop-color="#B8C4CE"/>
      <stop offset="100%" stop-color="#6B7C8A"/>
    </radialGradient>
    <linearGradient id="waterJar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#224568"/>
      <stop offset="40%" stop-color="#5D89B0"/>
      <stop offset="78%" stop-color="#315E85"/>
      <stop offset="100%" stop-color="#152C44"/>
    </linearGradient>
    """
    defs = base_defs(207, ink=ink, accent="#386896", paper_hi="#DCE4EC", paper_mid="#BAC9D8", paper_lo="#889EB4", extra_defs=extra_defs)
    # Indigo Adire starch-resist geometric dots & spirals in background
    adire_dots = []
    for r in range(6):
        for c in range(7):
            ax = 128 + c * 116
            ay = 124 + r * 118
            adire_dots.append(f'<circle cx="{ax}" cy="{ay}" r="18" fill="none" stroke="#DCE8F2" stroke-width="1.4" stroke-opacity="0.22" stroke-dasharray="4,4"/>')
            adire_dots.append(f'<circle cx="{ax}" cy="{ay}" r="5" fill="#DCE8F2" fill-opacity="0.24"/>')
    # Flowing silver-and-cowrie river currents cascading from the tilted water-jar
    cowries = [
        cowrie_shell(215, 985, 16, 25, -42, ink=ink, fill="#EEF2F5"),
        cowrie_shell(345, 1045, 17, 26, -15, ink=ink, fill="#EEF2F5"),
        cowrie_shell(480, 1085, 18, 27, 8, ink=ink, fill="#EEF2F5"),
        cowrie_shell(615, 1048, 17, 26, 25, ink=ink, fill="#EEF2F5"),
        cowrie_shell(748, 988, 16, 25, 44, ink=ink, fill="#EEF2F5"),
    ]
    body = f"""
{substrate_backdrop(207, fiber_color="#486480", foxing_color="#2C445C")}
<!-- Deep Yoruba Indigo-Adire Cloth Substrate -->
<rect x="74" y="74" width="812" height="1132" fill="url(#adireIndigo)" fill-opacity="0.90"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#crossHatch)" fill-opacity="0.26"/>
<g>{"".join(adire_dots)}</g>
<!-- Luminous Silver Crescent Fan (Abebe) held aloft on the left-center -->
<g filter="url(#softShadow)" transform="translate(345,425) rotate(-18)">
  <!-- Carved silver handle -->
  <rect x="-14" y="155" width="28" height="225" rx="8" fill="url(#silverFan)" stroke="{ink}" stroke-width="2.8"/>
  <circle cx="0" cy="382" r="20" fill="url(#silverFan)" stroke="{ink}" stroke-width="2.6"/>
  <!-- Round repousse silver mirror-fan disc -->
  <circle cx="0" cy="0" r="172" fill="url(#silverFan)" stroke="{ink}" stroke-width="3.6"/>
  <circle cx="0" cy="0" r="146" fill="none" stroke="{ink}" stroke-width="2.0" stroke-dasharray="10,6"/>
  <circle cx="0" cy="0" r="172" fill="url(#hatch45)" fill-opacity="0.25"/>
  <!-- Engraved crescent moon & radiating ripples inside the Abebe mirror -->
  {engraved_rays(0, 0, 78, 140, 32, ink, 1.5, 0.45)}
  <path d="M28,-78 C-38,-82 -86,-28 -78,34 C-70,92 -12,118 46,92 C-8,84 -36,42 -32,-12 C-28,-46 -6,-68 28,-78 Z" fill="#1D3E63" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="32" cy="8" r="14" fill="#2A5885" stroke="{ink}" stroke-width="2.0"/>
  <!-- Silver scallop fringe along fan rim -->
  {engraved_rays(0, 0, 172, 194, 36, "#E6EEF5", 2.2, 0.72)}
</g>
<!-- Serene Tilted Water-Jar (Odu / Ikoko) pouring shimmering silver-blue streams on the right -->
<g filter="url(#softShadow)" transform="translate(648,665) rotate(-26)">
  <ellipse cx="0" cy="-148" rx="58" ry="20" fill="#142942" stroke="{ink}" stroke-width="2.8"/>
  <path d="M-56,-146 C-52,-95 -128,-55 -134,35 C-140,138 -72,195 0,198 C72,195 140,138 134,35 C128,-55 52,-95 56,-146 Z" fill="url(#waterJar)" stroke="{ink}" stroke-width="3.4"/>
  <path d="M-56,-146 C-52,-95 -128,-55 -134,35 C-140,138 -72,195 0,198 C72,195 140,138 134,35 C128,-55 52,-95 56,-146 Z" fill="url(#crossHatch)" fill-opacity="0.34"/>
  <!-- Silver filigree wave bands around the jar -->
  <path d="M-126,18 Q-65,-8 0,18 T126,18 M-122,74 Q-62,48 0,74 T122,74" fill="none" stroke="#E4EEF5" stroke-width="3.2"/>
</g>
<!-- Flowing Silver River Cascades & Cowrie Waves -->
<g>
  <path d="M562,562 C475,655 435,785 452,925 C468,940 538,935 556,920 C525,795 545,675 612,575 Z" fill="#DCE8F2" fill-opacity="0.72" stroke="{ink}" stroke-width="2.2"/>
  <path d="M74,935 Q205,875 340,935 T610,935 T886,925 L886,1206 L74,1206 Z" fill="#12273D" stroke="#DCE8F2" stroke-width="2.6"/>
  <path d="M74,995 Q215,945 355,995 T635,995 T886,985 M74,1058 Q225,1012 375,1058 T665,1058 T886,1048" fill="none" stroke="#DCE8F2" stroke-width="2.6" stroke-opacity="0.72"/>
  {"".join(cowries)}
</g>
"""
    return wrap_svg(defs, body, border_africa(ink=ink, bronze="#9DB4C8", indigo="#193454", cream="#EEF3F8"))


def plate_afr_yewa() -> str:
    """16. Solemn engraved moonlight river-shrine with white owl perched on carved wooden staff amidst mist and delicate reed hatching."""
    ink = "#14161A"
    extra_defs = """
    <linearGradient id="yewaNight" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#141C2B"/>
      <stop offset="48%" stop-color="#27364A"/>
      <stop offset="78%" stop-color="#4B5B6E"/>
      <stop offset="100%" stop-color="#1A222E"/>
    </linearGradient>
    <radialGradient id="fullMoon" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#F5F0E2"/>
      <stop offset="75%" stop-color="#D8CEBA"/>
      <stop offset="100%" stop-color="#A89F8D"/>
    </radialGradient>
    """
    defs = base_defs(208, ink=ink, accent="#6E4C5E", paper_hi="#E0DDD4", paper_mid="#C2BFA8", paper_lo="#8E8B7A", extra_defs=extra_defs)
    # Delicate vertical river reeds flanking the moonlit shrine
    reeds = []
    rng = random.Random(808)
    for side in (-1, 1):
        for i in range(14):
            rx = (98 + i * 16) if side == -1 else (862 - i * 16)
            top_y = rng.randint(520, 820)
            bend = side * rng.randint(12, 42)
            reeds.append(f'<path d="M{rx},1190 Q{rx+bend*0.5:.1f},{(top_y+1190)/2:.1f} {rx+bend},{top_y}" fill="none" stroke="#18202B" stroke-width="3.2"/>')
            reeds.append(f'<path d="M{rx+2},1190 Q{rx+bend*0.5+2:.1f},{(top_y+1190)/2:.1f} {rx+bend+2},{top_y}" fill="none" stroke="#C8CFD4" stroke-width="1.0" stroke-opacity="0.45"/>')
    # Fine owl breast plumage chevrons
    owl_feathers = []
    for row in range(6):
        fy = 448 + row * 28
        cnt = 4 if row % 2 == 0 else 3
        for c in range(cnt):
            fx = 480 + (c - (cnt - 1) / 2.0) * 32
            owl_feathers.append(f'<path d="M{fx-10:.1f},{fy} Q{fx:.1f},{fy+12} {fx+10:.1f},{fy}" fill="none" stroke="{ink}" stroke-width="1.6" stroke-opacity="0.65"/>')
    body = f"""
{substrate_backdrop(208, fiber_color="#484C54", foxing_color="#2C3038")}
<rect x="74" y="74" width="812" height="1132" fill="url(#yewaNight)" fill-opacity="0.92"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#horizEngrave)" fill-opacity="0.34"/>
<!-- Solemn Full Moon Halo behind the White Owl -->
<g>
  <circle cx="480" cy="375" r="225" fill="#E8E2D2" fill-opacity="0.14"/>
  <circle cx="480" cy="375" r="168" fill="url(#fullMoon)" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="480" cy="375" r="168" fill="url(#stippleDots)" fill-opacity="0.35"/>
  {engraved_rays(480, 375, 174, 280, 40, "#EAE4D6", 1.2, 0.32)}
</g>
<!-- Misty Moonlit River & Shrine Reflection -->
<g>
  <rect x="74" y="885" width="812" height="321" fill="#182330" stroke="{ink}" stroke-width="2.4"/>
  <path d="M320,918 L640,918 M355,955 L605,955 M385,992 L575,992 M405,1032 L555,1032 M425,1072 L535,1072 M445,1112 L515,1112" stroke="#E8E2D2" stroke-width="3.2" stroke-opacity="0.58" stroke-linecap="round"/>
  <!-- Drifting river mist ribbons -->
  <path d="M74,855 Q280,825 480,858 T886,842 L886,905 Q680,925 480,895 T74,905 Z" fill="#D8DCE0" fill-opacity="0.22"/>
  <path d="M74,775 Q260,745 480,775 T886,758 L886,808 Q660,828 480,800 T74,812 Z" fill="#D8DCE0" fill-opacity="0.16"/>
</g>
<!-- Carved Wooden River-Shrine Staff rising from the mist -->
<g filter="url(#softShadow)">
  <rect x="462" y="648" width="36" height="495" fill="#5A3F2B" stroke="{ink}" stroke-width="3.0"/>
  <rect x="462" y="648" width="36" height="495" fill="url(#vertChisel)"/>
  <!-- Carved ceremonial T-perch & shrine rings -->
  <path d="M342,648 L618,648 L595,682 L365,682 Z" fill="#6F4F38" stroke="{ink}" stroke-width="3.0"/>
  <circle cx="480" cy="755" r="24" fill="#7D4C5E" stroke="#E8E2D2" stroke-width="2.2"/>
  <circle cx="480" cy="835" r="18" fill="#B59E7A" stroke="{ink}" stroke-width="2.0"/>
  <!-- Draped pale ceremonial cloth strips -->
  <path d="M402,682 C382,755 372,825 388,895 M558,682 C578,755 588,825 572,895" fill="none" stroke="#E6E0D2" stroke-width="8" stroke-opacity="0.72" stroke-linecap="round"/>
</g>
<!-- Solemn White Owl perched serenely atop the shrine staff -->
<g filter="url(#softShadow)">
  <!-- Tail feathers below perch -->
  <path d="M446,648 L434,748 L480,765 L526,748 L514,648 Z" fill="#DDD6C5" stroke="{ink}" stroke-width="2.6"/>
  <path d="M446,648 L434,748 L480,765 L526,748 L514,648 Z" fill="url(#vertChisel)"/>
  <!-- Folded wings & rounded owl torso -->
  <path d="M402,372 C368,455 372,582 435,648 L525,648 C588,582 592,455 558,372 C525,342 435,342 402,372 Z" fill="#F2ECE0" stroke="{ink}" stroke-width="3.2"/>
  <!-- Folded wing engraved shading -->
  <path d="M402,388 C368,465 374,578 424,642 C436,568 438,462 426,396 Z" fill="#CFC7B6" stroke="{ink}" stroke-width="2.2"/>
  <path d="M558,388 C592,465 586,578 536,642 C524,568 522,462 534,396 Z" fill="#CFC7B6" stroke="{ink}" stroke-width="2.2"/>
  <path d="M402,388 C368,465 374,578 424,642 Z M558,388 C592,465 586,578 536,642 Z" fill="url(#hatch45)"/>
  {"".join(owl_feathers)}
  <!-- Heart-shaped Barn/White Owl facial disc & dignified amber eyes -->
  <path d="M412,338 C412,272 548,272 548,338 C548,392 508,422 480,430 C452,422 412,392 412,338 Z" fill="#F6F2E8" stroke="{ink}" stroke-width="2.8"/>
  <path d="M424,334 C424,292 476,296 480,334 C484,296 536,292 536,334 C536,374 504,402 480,410 C456,402 424,374 424,334 Z" fill="none" stroke="#8C8272" stroke-width="2.2"/>
  <circle cx="452" cy="346" r="10.5" fill="#1C1917"/>
  <circle cx="508" cy="346" r="10.5" fill="#1C1917"/>
  <circle cx="449" cy="343" r="3.2" fill="#F6F2E8"/>
  <circle cx="505" cy="343" r="3.2" fill="#F6F2E8"/>
  <polygon points="472,366 488,366 480,394" fill="#B5945A" stroke="{ink}" stroke-width="2.0"/>
  <!-- Talons gripping staff perch -->
  <path d="M452,638 L446,660 M462,638 L462,662 M498,638 L498,662 M508,638 L514,660" stroke="#9E8254" stroke-width="5.0" stroke-linecap="round"/>
</g>
<!-- Foreground Reeds Silhouette -->
<g>{"".join(reeds)}</g>
"""
    return wrap_svg(defs, body, border_africa(ink=ink, bronze="#9E9688", indigo="#243548", cream="#EFECE2"))


# ===========================================================================
# INUIT (5 Plates) — Cape Dorset Stonecut Print & Antique Ivory Scrimshaw
# ===========================================================================

def plate_inuit_igloo() -> str:
    """17. Atmospheric Arctic stonecut of a snow-block dome iglu glowing warmly from a qulliq lamp beneath shimmering aurora curtains."""
    ink = "#131C26"
    extra_defs = """
    <linearGradient id="arcticNight" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0D1928"/>
      <stop offset="55%" stop-color="#1A3348"/>
      <stop offset="100%" stop-color="#29485C"/>
    </linearGradient>
    <linearGradient id="auroraRibbon" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#6DD4B0" stop-opacity="0.05"/>
      <stop offset="45%" stop-color="#63C8A8" stop-opacity="0.72"/>
      <stop offset="85%" stop-color="#3E8CA6" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#1A3348" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="qulliqGlow" cx="50%" cy="65%" r="52%">
      <stop offset="0%" stop-color="#F7C868"/>
      <stop offset="52%" stop-color="#D47B2A"/>
      <stop offset="100%" stop-color="#7A3618" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="snowSlope" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#DCE4E8"/>
      <stop offset="100%" stop-color="#9CB2C0"/>
    </linearGradient>
    """
    defs = base_defs(301, ink=ink, accent="#3C7A8C", paper_hi="#E6E4DC", paper_mid="#CBD2D4", paper_lo="#97AAB5", extra_defs=extra_defs)
    # Shimmering vertical aurora curtain striations
    aurora_rays = []
    for x in range(110, 860, 14):
        top_y = 145 + math.sin(x * 0.015) * 48
        bot_y = 465 + math.cos(x * 0.012) * 58
        aurora_rays.append(f'<line x1="{x}" y1="{top_y:.1f}" x2="{x+18}" y2="{bot_y:.1f}" stroke="#8FE3C4" stroke-width="2.2" stroke-opacity="0.34"/>')
    # Stars
    rng = random.Random(301)
    stars = "".join(
        f'<circle cx="{rng.randint(95,865)}" cy="{rng.randint(95,430)}" r="{rng.uniform(1.4,3.4):.1f}" fill="#F2EFE4" fill-opacity="{rng.uniform(0.45,0.92):.2f}"/>'
        for _ in range(44)
    )
    # Spiral snow-block masonry seams on the iglu dome
    dome_lines = []
    for row_y, rx in [(650, 148), (710, 212), (770, 255), (830, 282), (890, 294)]:
        dome_lines.append(f'<path d="M{480-rx},{row_y} Q480,{row_y+26} {480+rx},{row_y}" fill="none" stroke="{ink}" stroke-width="2.0" stroke-opacity="0.72"/>')
        # Vertical block joints staggered per row
        step = 68
        off = 34 if (row_y // 60) % 2 == 0 else 0
        for bx in range(int(480 - rx + 25 + off), int(480 + rx - 25), step):
            dome_lines.append(f'<line x1="{bx}" y1="{row_y-52}" x2="{bx}" y2="{row_y+6}" stroke="{ink}" stroke-width="1.8" stroke-opacity="0.65"/>')
    body = f"""
{substrate_backdrop(301, fiber_color="#526878", foxing_color="#354A58")}
<rect x="74" y="74" width="812" height="1132" fill="url(#arcticNight)"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#horizEngrave)" fill-opacity="0.32"/>
<g>{stars}</g>
<!-- Sweeping Borealis Aurora Curtains -->
<g>
  <path d="M74,230 C235,120 405,310 585,180 C715,95 815,175 886,155 L886,475 C755,445 635,540 465,455 C305,375 185,495 74,435 Z" fill="url(#auroraRibbon)"/>
  {"".join(aurora_rays)}
</g>
<!-- Distant serrated Arctic snow-ridges -->
<polygon points="74,775 215,635 345,715 515,605 695,705 815,628 886,725 886,865 74,865" fill="#2A465C" stroke="{ink}" stroke-width="2.4"/>
<polygon points="74,775 215,635 345,715 515,605 695,705 815,628 886,725 886,865 74,865" fill="url(#lightHatch)" fill-opacity="0.24"/>
<!-- Sweeping Snowfield Foreground -->
<path d="M74,855 Q285,815 480,842 Q695,868 886,828 L886,1206 L74,1206 Z" fill="url(#snowSlope)" stroke="{ink}" stroke-width="2.6"/>
<path d="M74,855 Q285,815 480,842 Q695,868 886,828 L886,1206 L74,1206 Z" fill="url(#hatch45)" fill-opacity="0.22"/>
<!-- Warm golden light pool spilling across the snow from the qulliq seal-oil lamp -->
<ellipse cx="480" cy="1005" rx="225" ry="62" fill="url(#qulliqGlow)" fill-opacity="0.82"/>
<!-- Snow-Block Dome Iglu with Warm Translucent Ice-Window & Entrance Tunnel -->
<g filter="url(#softShadow)">
  <path d="M182,945 C182,705 315,575 480,575 C645,575 778,705 778,945 Z" fill="#DFE6EA" stroke="{ink}" stroke-width="3.6"/>
  <!-- Inner warm qulliq glow radiating through snow blocks -->
  <path d="M182,945 C182,705 315,575 480,575 C645,575 778,705 778,945 Z" fill="url(#qulliqGlow)" fill-opacity="0.48"/>
  <path d="M182,945 C182,705 315,575 480,575 C645,575 778,705 778,945 Z" fill="url(#stippleDots)" fill-opacity="0.35"/>
  {"".join(dome_lines)}
  <!-- Translucent freshwater-ice window block glowing amber -->
  <rect x="442" y="692" width="76" height="52" rx="6" fill="#F2BA5A" stroke="{ink}" stroke-width="2.6"/>
  <line x1="480" y1="692" x2="480" y2="744" stroke="{ink}" stroke-width="1.6"/>
  <!-- Low arched snow-block entrance tunnel (katak) -->
  <path d="M355,955 C355,838 410,792 480,792 C550,792 605,838 605,955 Z" fill="#C9D6DE" stroke="{ink}" stroke-width="3.2"/>
  <path d="M405,955 C405,868 438,835 480,835 C522,835 555,868 555,955 Z" fill="#E89A38" stroke="{ink}" stroke-width="2.8"/>
  <!-- Flickering qulliq stone oil-lamp silhouette inside tunnel -->
  <path d="M446,942 Q480,928 514,942 L505,952 L455,952 Z" fill="#2A1E16"/>
  <path d="M465,932 Q480,902 495,932 Z" fill="#FFF2B8"/>
</g>
<!-- Engraved snowdrift tracks & sled runners in foreground -->
<path d="M125,1105 Q325,1055 520,1088 T845,1055 M145,1148 Q355,1102 555,1135 T835,1105" fill="none" stroke="#4D687A" stroke-width="2.4" stroke-opacity="0.65"/>
"""
    return wrap_svg(defs, body, border_inuit(ink=ink, ice="#6398AC", ochre="#CC8C3C"))


def plate_inuit_lead() -> str:
    """18. Dramatic Arctic engraving of a dark open-water sea-ice lead winding between fractured, cross-hatched pack-ice floes under northern stars."""
    ink = "#101822"
    extra_defs = """
    <linearGradient id="polarSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0D1926"/>
      <stop offset="65%" stop-color="#1E394E"/>
      <stop offset="100%" stop-color="#4A7085"/>
    </linearGradient>
    <linearGradient id="leadWater" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1C3A4E"/>
      <stop offset="50%" stop-color="#0F2333"/>
      <stop offset="100%" stop-color="#08131E"/>
    </linearGradient>
    <linearGradient id="packIce" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#EFF2F2"/>
      <stop offset="62%" stop-color="#C8D6DE"/>
      <stop offset="100%" stop-color="#8AA4B5"/>
    </linearGradient>
    """
    defs = base_defs(302, ink=ink, accent="#386880", paper_hi="#E8EAE6", paper_mid="#CCD6DC", paper_lo="#95AABB", extra_defs=extra_defs)
    # Constellation & Polaris north star in upper Arctic sky
    rng = random.Random(302)
    stars = "".join(
        f'<circle cx="{rng.randint(95,865)}" cy="{rng.randint(95,380)}" r="{rng.uniform(1.3,3.2):.1f}" fill="#F4F1E6" fill-opacity="{rng.uniform(0.45,0.9):.2f}"/>'
        for _ in range(52)
    )
    # Fractured pack-ice pressure ridges & floating ice floes along both sides of the winding open-water lead
    left_floes = [
        "M74,445 L412,445 L385,515 L445,595 L325,688 L382,785 L245,895 L322,1025 L195,1206 L74,1206 Z",
        "M74,565 L285,542 L355,612 L245,675 L74,648 Z",
        "M74,845 L268,815 L312,915 L188,995 L74,965 Z",
    ]
    right_floes = [
        "M886,445 L515,445 L492,512 L585,595 L488,698 L615,795 L535,915 L695,1035 L645,1206 L886,1206 Z",
        "M886,575 L665,552 L592,625 L715,695 L886,668 Z",
        "M886,875 L645,838 L595,935 L748,1012 L886,982 Z",
    ]
    # Vertical ice-cliff facets showing thickness of fractured sea ice
    cliffs = [
        "M385,515 L445,595 L445,622 L385,542 Z",
        "M325,688 L382,785 L382,816 L325,718 Z",
        "M245,895 L322,1025 L322,1062 L245,932 Z",
        "M585,595 L488,698 L488,728 L585,624 Z",
        "M615,795 L535,915 L535,948 L615,826 Z",
        "M695,1035 L645,1206 L645,1206 L695,1068 Z",
    ]
    body = f"""
{substrate_backdrop(302, fiber_color="#4D6475", foxing_color="#2D4150")}
<!-- Polar Twilight Sky with Guiding North Star (Polaris) -->
<rect x="74" y="74" width="812" height="390" fill="url(#polarSky)"/>
<rect x="74" y="74" width="812" height="390" fill="url(#horizEngrave)" fill-opacity="0.32"/>
<g>{stars}</g>
<g>
  {engraved_rays(465, 220, 14, 92, 16, "#F4EFE0", 1.8, 0.72)}
  <circle cx="465" cy="220" r="10" fill="#F8F5EA"/>
</g>
<!-- Dark Open-Water Arctic Lead stretching in dramatic perspective toward the horizon -->
<rect x="74" y="445" width="812" height="761" fill="url(#leadWater)"/>
<rect x="74" y="445" width="812" height="761" fill="url(#horizEngrave)" fill-opacity="0.48"/>
<!-- Shimmering starlight reflection & current ripples down the dark open-water channel -->
<path d="M465,465 L455,540 L488,635 L435,755 L492,895 L425,1065 L458,1185" fill="none" stroke="#9AC0D4" stroke-width="3.2" stroke-opacity="0.55" stroke-dasharray="14,12"/>
<path d="M412,565 Q465,558 512,565 M395,725 Q455,712 525,728 M352,925 Q445,905 552,928 M295,1115 Q435,1088 595,1118" fill="none" stroke="#DCE8EE" stroke-width="2.2" stroke-opacity="0.62"/>
<!-- Fractured Pack-Ice Floes framing the dark lead -->
<g filter="url(#softShadow)">
  <path d="{left_floes[0]}" fill="url(#packIce)" stroke="{ink}" stroke-width="3.2"/>
  <path d="{right_floes[0]}" fill="url(#packIce)" stroke="{ink}" stroke-width="3.2"/>
  <path d="{left_floes[0]}" fill="url(#crossHatch)" fill-opacity="0.34"/>
  <path d="{right_floes[0]}" fill="url(#crossHatch)" fill-opacity="0.34"/>
  <!-- Secondary pressure-ridge fracture slabs -->
  <path d="{left_floes[1]}" fill="#E6EEF2" stroke="{ink}" stroke-width="2.2"/>
  <path d="{left_floes[2]}" fill="#E6EEF2" stroke="{ink}" stroke-width="2.2"/>
  <path d="{right_floes[1]}" fill="#E6EEF2" stroke="{ink}" stroke-width="2.2"/>
  <path d="{right_floes[2]}" fill="#E6EEF2" stroke="{ink}" stroke-width="2.2"/>
  <!-- Deep glacial-blue sheared ice-cliff edges -->
  {"".join(f'<path d="{c}" fill="#4A748C" stroke="{ink}" stroke-width="2.0"/>' for c in cliffs)}
  <!-- Small drifting brash-ice floes inside the lead -->
  <polygon points="418,838 468,826 485,848 432,858" fill="#DCE6EC" stroke="{ink}" stroke-width="2.0"/>
  <polygon points="365,1035 425,1022 442,1048 382,1058" fill="#DCE6EC" stroke="{ink}" stroke-width="2.0"/>
  <!-- Tiny distant silhouette of a traditional Inuit qajaq (kayak) navigating the open lead -->
  <path d="M402,975 Q468,992 534,975 Q468,966 402,975 Z" fill="#18222B" stroke="#E8EFEF" stroke-width="1.6"/>
  <circle cx="468" cy="962" r="7" fill="#18222B" stroke="#E8EFEF" stroke-width="1.4"/>
  <line x1="428" y1="958" x2="508" y2="972" stroke="#E8EFEF" stroke-width="2.4"/>
</g>
"""
    return wrap_svg(defs, body, border_inuit(ink=ink, ice="#5889A0", ochre="#B8823E"))


def plate_inuit_malina() -> str:
    """19. Cape Dorset stonecut-inspired plate of solar spirit Malina carrying a blazing moss-wick torch streaking across the Arctic twilight sky."""
    ink = "#161B24"
    extra_defs = """
    <linearGradient id="malinaSky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#142338"/>
      <stop offset="52%" stop-color="#38344B"/>
      <stop offset="100%" stop-color="#8C4832"/>
    </linearGradient>
    <radialGradient id="torchSun" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FFF2B8"/>
      <stop offset="45%" stop-color="#E89634"/>
      <stop offset="82%" stop-color="#B83E22"/>
      <stop offset="100%" stop-color="#8C281A" stop-opacity="0"/>
    </radialGradient>
    """
    defs = base_defs(303, ink=ink, accent="#C45A28", paper_hi="#ECE2CC", paper_mid="#D4C4A6", paper_lo="#A89474", extra_defs=extra_defs)
    # Streaming solar flame-ribbons & hair sweeping diagonally behind Malina in Cape Dorset stonecut rhythm
    streams = []
    for i in range(8):
        dy = i * 24
        streams.append(
            f'<path d="M560,{380+dy} C415,{435+dy} 285,{495+dy} 105,{575+dy}" fill="none" stroke="#E89A38" stroke-width="{6.5 - i*0.45:.1f}" stroke-opacity="{0.78 - i*0.06:.2f}" stroke-linecap="round"/>'
        )
    # Arctic mountain silhouettes below
    body = f"""
{substrate_backdrop(303, fiber_color="#6E5A48", foxing_color="#4E3B2B")}
<rect x="74" y="74" width="812" height="1132" fill="url(#malinaSky)" fill-opacity="0.94"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#hatch45)" fill-opacity="0.28"/>
<!-- Blazing Solar Halo around Malina's Moss-Wick Torch -->
<g>
  <circle cx="668" cy="315" r="245" fill="url(#torchSun)"/>
  {engraved_rays(668, 315, 76, 265, 44, "#F6D482", 1.8, 0.62)}
</g>
<!-- Sweeping Stonecut Solar-Wind & Flame Trails -->
<g>{"".join(streams)}</g>
<!-- Cape Dorset Stonecut Silhouette of Solar Spirit Malina soaring across the Arctic sky -->
<g filter="url(#softShadow)">
  <!-- Flowing fur-trimmed parka (amauti) & streaming braids -->
  <path d="M215,725 C285,615 395,525 515,495 C555,485 595,505 585,548 C545,625 465,715 335,795 C275,832 215,825 185,785 Z" fill="#C44424" stroke="{ink}" stroke-width="3.2"/>
  <path d="M215,725 C285,615 395,525 515,495 C555,485 595,505 585,548 C545,625 465,715 335,795 Z" fill="url(#crossHatch)" fill-opacity="0.38"/>
  <!-- Fur-trimmed amauti hem & embroidered Arctic geometric trim -->
  <path d="M185,785 Q265,765 345,792" fill="none" stroke="#F0E4C8" stroke-width="14" stroke-linecap="round"/>
  <path d="M245,735 Q365,675 495,595" fill="none" stroke="#F0D284" stroke-width="3.4" stroke-dasharray="10,7"/>
  <!-- Graceful Inuit profile head framed in fur-lined hood -->
  <circle cx="515" cy="465" r="56" fill="#F0E4C8" stroke="{ink}" stroke-width="3.0"/>
  <circle cx="526" cy="465" r="40" fill="#D4A676" stroke="{ink}" stroke-width="2.4"/>
  <!-- Calm resolute eye in profile -->
  <path d="M536,458 Q548,452 556,460" fill="none" stroke="{ink}" stroke-width="2.4"/>
  <!-- Streaming black ink hair merging with the twilight wind -->
  <path d="M482,425 C395,385 285,412 165,478 C245,468 355,455 465,472 Z" fill="#161B24" stroke="#E8C684" stroke-width="1.8"/>
  <!-- Outstretched arm lifting the blazing moss-wick torch (tuggaq) -->
  <path d="M542,508 L632,422 L652,442 L565,532 Z" fill="#9E3420" stroke="{ink}" stroke-width="2.8"/>
  <!-- Carved driftwood & bone torch handle -->
  <line x1="608" y1="478" x2="672" y2="345" stroke="#5A3920" stroke-width="18" stroke-linecap="round"/>
  <line x1="608" y1="478" x2="672" y2="345" stroke="{ink}" stroke-width="2.4" stroke-linecap="round"/>
  <!-- Blazing multi-tongued solar flame -->
  <path d="M672,362 C618,348 598,288 638,242 C652,226 668,182 678,155 C695,205 738,238 732,298 C728,342 702,362 672,362 Z" fill="#E88B28" stroke="{ink}" stroke-width="2.8"/>
  <path d="M672,352 C642,338 634,295 662,258 C674,242 678,215 680,198 C694,235 712,268 706,312 C702,338 688,352 672,352 Z" fill="#FFF0AE"/>
</g>
<!-- Snow-blanketed Arctic Tundra & Distant Moon-Chaser Silhouette (Anningan) far below -->
<path d="M74,945 L225,855 L385,915 L565,838 L745,912 L886,865 L886,1206 L74,1206 Z" fill="#D4DCE0" stroke="{ink}" stroke-width="2.8"/>
<path d="M74,945 L225,855 L385,915 L565,838 L745,912 L886,865 L886,1206 L74,1206 Z" fill="url(#hatchNeg45)" fill-opacity="0.34"/>
<path d="M74,1045 Q285,1005 480,1042 T886,1022 L886,1206 L74,1206 Z" fill="#253E52" stroke="{ink}" stroke-width="2.6"/>
<!-- Pale crescent moon low on left horizon (brother Anningan in eternal pursuit) -->
<path d="M172,968 A48,48 0 1,0 232,1028 A36,36 0 1,1 172,968 Z" fill="#E6E8E8" stroke="{ink}" stroke-width="2.0"/>
"""
    return wrap_svg(defs, body, border_inuit(ink=ink, ice="#5C869E", ochre="#D48836"))


def plate_inuit_nanook() -> str:
    """20. Powerful Inuit stonecut/scrimshaw engraving of a striding polar bear (Nanook) carved in textured ivory-and-ink relief across jagged sea ice."""
    ink = "#141A21"
    extra_defs = """
    <linearGradient id="nanookSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1E3648"/>
      <stop offset="58%" stop-color="#4A6F82"/>
      <stop offset="100%" stop-color="#C8D4D8"/>
    </linearGradient>
    <linearGradient id="bearIvory" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#F5EFE0"/>
      <stop offset="58%" stop-color="#DDD4BE"/>
      <stop offset="100%" stop-color="#B0A690"/>
    </linearGradient>
    """
    defs = base_defs(304, ink=ink, accent="#325E75", paper_hi="#EDE6D6", paper_mid="#D4CEBE", paper_lo="#A2A6A0", extra_defs=extra_defs)
    # Fine scrimshaw fur-direction contour lines across Nanook's massive shoulders and haunches
    fur_lines = []
    for x in range(255, 655, 22):
        fur_lines.append(f'<path d="M{x},535 Q{x-12},595 {x-4},655" fill="none" stroke="{ink}" stroke-width="1.5" stroke-opacity="0.38"/>')
    body = f"""
{substrate_backdrop(304, fiber_color="#5B6770", foxing_color="#3E4852")}
<rect x="74" y="74" width="812" height="1132" fill="url(#nanookSky)" fill-opacity="0.88"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#horizEngrave)" fill-opacity="0.32"/>
<!-- Pale Low Arctic Winter Sun & Scrimshaw Wind Arcs -->
<g>
  <circle cx="715" cy="248" r="78" fill="#E6B268" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="715" cy="248" r="78" fill="url(#stippleDots)"/>
  {engraved_rays(715, 248, 86, 175, 32, "#F2E6CE", 1.5, 0.52)}
  <!-- Distant jagged glacial peaks -->
  <polygon points="74,625 225,435 345,535 515,388 685,515 805,418 886,525 886,755 74,755" fill="#2A4A5E" stroke="{ink}" stroke-width="2.6"/>
  <polygon points="74,625 225,435 345,535 515,388 685,515 805,418 886,525 886,755 74,755" fill="url(#lightHatch)" fill-opacity="0.24"/>
</g>
<!-- Dark Arctic Ocean & Jagged Pressure-Ridge Sea-Ice Floe -->
<rect x="74" y="755" width="812" height="451" fill="#142938"/>
<rect x="74" y="755" width="812" height="451" fill="url(#horizEngrave)" fill-opacity="0.55"/>
<g filter="url(#softShadow)">
  <!-- Angular jagged sea-ice floe supporting Nanook -->
  <polygon points="102,915 245,845 735,848 862,922 768,1035 525,1072 215,1038" fill="#DCE6EC" stroke="{ink}" stroke-width="3.2"/>
  <polygon points="102,915 215,1038 525,1072 768,1035 862,922 838,975 745,1085 522,1122 205,1085 118,965" fill="#5D849A" stroke="{ink}" stroke-width="2.8"/>
  <polygon points="102,915 245,845 735,848 862,922 768,1035 525,1072 215,1038" fill="url(#crossHatch)" fill-opacity="0.26"/>
</g>
<!-- Powerful Anatomical Striding Polar Bear (Nanook) in Carved Ivory-and-Ink Relief (NO toaster box!) -->
<g filter="url(#softShadow)">
  <!-- Rear far leg & front far leg in darker shadow tone -->
  <path d="M275,705 C265,765 245,825 225,872 L292,876 C305,828 325,775 342,728 Z" fill="#A6A090" stroke="{ink}" stroke-width="3.0"/>
  <path d="M548,708 C578,768 612,825 662,865 L708,852 C668,808 638,755 612,705 Z" fill="#A6A090" stroke="{ink}" stroke-width="3.0"/>
  <!-- Massive muscular body, humped Arctic shoulders, lowered stalking neck & snout -->
  <path d="M172,688 C162,632 195,552 268,518 C345,482 435,468 518,465 C585,462 648,488 708,522 C748,544 785,568 806,592 C810,612 782,632 740,634 C698,636 668,655 654,685 C636,728 625,795 612,882 L538,886 C546,812 558,762 565,738 C495,752 405,748 338,728 C322,785 298,842 282,894 L198,892 C215,832 232,782 236,752 C202,738 182,718 172,688 Z" fill="url(#bearIvory)" stroke="{ink}" stroke-width="3.8"/>
  <path d="M172,688 C162,632 195,552 268,518 C345,482 435,468 518,465 C585,462 648,488 708,522 C748,544 785,568 806,592 C740,634 668,655 654,685 L612,882 L538,886 L565,738 L338,728 L282,894 L198,892 Z" fill="url(#hatch45)" fill-opacity="0.28"/>
  {"".join(fur_lines)}
  <!-- Rounded ear, obsidian nose, fierce eye & engraved claws -->
  <ellipse cx="668" cy="508" rx="14" ry="12" fill="#D5CCB6" stroke="{ink}" stroke-width="2.6"/>
  <path d="M786,586 C802,586 810,598 800,608 C788,608 780,598 786,586 Z" fill="{ink}"/>
  <circle cx="728" cy="562" r="5.5" fill="{ink}"/>
  <path d="M738,618 Q765,622 790,612" fill="none" stroke="{ink}" stroke-width="2.4"/>
  <!-- Inuit spirit-line / scrimshaw heart-and-breath motif subtly engraved inside shoulder -->
  <path d="M498,568 L545,542 L592,568 L545,594 Z" fill="none" stroke="#8C3D28" stroke-width="2.4" stroke-opacity="0.72"/>
  <path d="M425,568 L498,568 M592,568 L668,582" stroke="#8C3D28" stroke-width="2.0" stroke-opacity="0.65" stroke-dasharray="6,4"/>
  <!-- Heavy claws gripping the jagged sea ice -->
  <path d="M202,892 L190,906 M222,892 L212,908 M242,892 L234,908 M546,886 L558,902 M568,885 L580,901 M590,884 L602,900" stroke="{ink}" stroke-width="3.6" stroke-linecap="round"/>
</g>
"""
    return wrap_svg(defs, body, border_inuit(ink=ink, ice="#58849B", ochre="#C48942"))


def plate_inuit_sedna() -> str:
    """21. Dramatic Inuit stonecut print of sea-goddess Sedna's flowing hair transforming into finely engraved Arctic whales, seals & narwhals."""
    ink = "#101A24"
    extra_defs = """
    <linearGradient id="sednaSea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1A3B4F"/>
      <stop offset="50%" stop-color="#122B3D"/>
      <stop offset="100%" stop-color="#0B1924"/>
    </linearGradient>
    <linearGradient id="hairCurrent" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#141C24"/>
      <stop offset="100%" stop-color="#28465C"/>
    </linearGradient>
    """
    defs = base_defs(305, ink=ink, accent="#2D6A7A", paper_hi="#E2E6E2", paper_mid="#C2D0D4", paper_lo="#88A0AC", extra_defs=extra_defs)
    # Flowing Cape Dorset stonecut hair-currents spiraling from Sedna across the entire ocean canvas
    hair_strands = [
        "M455,345 C315,315 165,395 128,535 C95,665 185,785 335,765",
        "M445,385 C295,385 175,495 195,625 C215,735 345,745 435,685",
        "M505,345 C655,315 805,405 832,555 C855,685 755,795 615,765",
        "M515,385 C665,395 765,505 745,635 C725,735 595,745 515,695",
        "M472,465 C365,615 225,735 152,925 C115,1025 185,1125 325,1105",
        "M488,465 C595,615 735,735 808,925 C845,1025 775,1125 635,1105",
    ]
    strands_svg = []
    for h in hair_strands:
        strands_svg.append(f'<path d="{h}" fill="none" stroke="#0C141C" stroke-width="18" stroke-linecap="round"/>')
        strands_svg.append(f'<path d="{h}" fill="none" stroke="#8EB8C9" stroke-width="3.2" stroke-opacity="0.72" stroke-linecap="round"/>')
    body = f"""
{substrate_backdrop(305, fiber_color="#486475", foxing_color="#2A4150")}
<!-- Deep Arctic Ocean Stonecut Field -->
<rect x="74" y="74" width="812" height="1132" fill="url(#sednaSea)"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#crossHatch)" fill-opacity="0.28"/>
<!-- Swirling underwater current rings -->
<g opacity="0.45">
  <circle cx="480" cy="495" r="325" fill="none" stroke="#8FB8C8" stroke-width="2.2" stroke-dasharray="16,10"/>
  <circle cx="480" cy="495" r="245" fill="none" stroke="#8FB8C8" stroke-width="1.8" stroke-dasharray="10,8"/>
  <path d="M74,215 Q280,175 480,215 T886,205" fill="none" stroke="#DCE8EC" stroke-width="2.6"/>
</g>
<!-- Flowing Hair-Currents of Sedna -->
<g>{"".join(strands_svg)}</g>
<!-- Carved Inuit Stonecut Marine Creatures emerging directly from Sedna's hair-currents -->
<g filter="url(#softShadow)">
  <!-- Bowhead Whale sweeping left-middle -->
  <g transform="translate(245,625) rotate(-18)">
    <path d="M-125,0 C-95,-58 15,-65 95,-22 C118,-10 132,12 115,32 C72,48 -35,52 -105,22 L-152,48 L-138,6 L-158,-32 Z" fill="#DDE6E8" stroke="{ink}" stroke-width="3.0"/>
    <path d="M-125,0 C-95,-58 15,-65 95,-22 C72,48 -35,52 -105,22 Z" fill="url(#hatch45)" fill-opacity="0.34"/>
    <circle cx="72" cy="-2" r="5" fill="{ink}"/>
    <path d="M45,22 Q85,18 112,24" fill="none" stroke="{ink}" stroke-width="2.4"/>
  </g>
  <!-- Narwhal with spiraled ivory tusk darting right-middle -->
  <g transform="translate(715,615) rotate(16)">
    <line x1="-185" y1="-4" x2="-72" y2="-4" stroke="#F0E6CE" stroke-width="7" stroke-linecap="round"/>
    <line x1="-185" y1="-4" x2="-72" y2="-4" stroke="{ink}" stroke-width="1.8" stroke-dasharray="7,5"/>
    <path d="M-82,-6 C-52,-42 42,-38 95,-8 L138,-32 L122,4 L142,36 L92,16 C35,40 -48,38 -82,-6 Z" fill="#C9D8DE" stroke="{ink}" stroke-width="2.8"/>
    <path d="M-82,-6 C-52,-42 42,-38 95,-8 L92,16 C35,40 -48,38 -82,-6 Z" fill="url(#stippleDots)"/>
    <circle cx="-46" cy="-6" r="4.5" fill="{ink}"/>
  </g>
  <!-- Ringed Seals curving gracefully in lower currents -->
  <g transform="translate(265,985) rotate(22)">
    <path d="M-85,10 C-65,-32 25,-34 78,-6 C95,4 96,24 72,30 C25,38 -48,32 -85,10 L-118,26 L-108,4 L-116,-14 Z" fill="#D4DEE2" stroke="{ink}" stroke-width="2.6"/>
    <circle cx="62" cy="4" r="4" fill="{ink}"/>
  </g>
  <g transform="translate(695,975) rotate(-22) scale(-1,1)">
    <path d="M-85,10 C-65,-32 25,-34 78,-6 C95,4 96,24 72,30 C25,38 -48,32 -85,10 L-118,26 L-108,4 L-116,-14 Z" fill="#D4DEE2" stroke="{ink}" stroke-width="2.6"/>
    <circle cx="62" cy="4" r="4" fill="{ink}"/>
  </g>
</g>
<!-- Dignified Stonecut Sea-Goddess Sedna rising in the center (graceful Inuit features, NO blob-woman!) -->
<g filter="url(#softShadow)">
  <!-- Flowing seal-tail / mermaid lower form sweeping through the abyss -->
  <path d="M425,655 C418,785 438,915 480,1045 C522,915 542,785 535,655 Z" fill="#2A586E" stroke="{ink}" stroke-width="3.2"/>
  <path d="M425,655 C418,785 438,915 480,1045 C522,915 542,785 535,655 Z" fill="url(#crossHatch)" fill-opacity="0.4"/>
  <!-- Graceful forked tail fluke -->
  <path d="M480,1032 C432,1075 365,1125 325,1165 C405,1152 458,1128 480,1092 C502,1128 555,1152 635,1165 C595,1125 528,1075 480,1032 Z" fill="#3B728A" stroke="{ink}" stroke-width="3.0"/>
  <!-- Upper torso & fur-trimmed tunic -->
  <path d="M408,525 C395,585 408,655 425,675 L535,675 C552,655 565,585 552,525 C525,495 435,495 408,525 Z" fill="#8C3626" stroke="{ink}" stroke-width="3.0"/>
  <path d="M408,525 C395,585 408,655 425,675 L535,675 C552,655 565,585 552,525 Z" fill="url(#hatch45)" fill-opacity="0.38"/>
  <!-- Ivory collar & beaded trim -->
  <path d="M415,522 Q480,565 545,522" fill="none" stroke="#F0E6CE" stroke-width="10" stroke-linecap="round"/>
  <!-- Outstretched graceful arms commanding the sea -->
  <path d="M412,535 C355,515 315,478 292,438 M548,535 C605,515 645,478 668,438" fill="none" stroke="#D8B388" stroke-width="18" stroke-linecap="round"/>
  <path d="M412,535 C355,515 315,478 292,438 M548,535 C605,515 645,478 668,438" fill="none" stroke="{ink}" stroke-width="2.6" stroke-linecap="round"/>
  <!-- Dignified oval Inuit face with traditional tunniit chin tattoo lines -->
  <ellipse cx="480" cy="405" rx="64" ry="78" fill="#DFBE96" stroke="{ink}" stroke-width="3.2"/>
  <ellipse cx="480" cy="405" rx="64" ry="78" fill="url(#stippleDots)" fill-opacity="0.22"/>
  <!-- Hair crown parting -->
  <path d="M416,395 C416,335 455,318 480,335 C505,318 544,335 544,395 C524,358 498,355 480,368 C462,355 436,358 416,395 Z" fill="#121820" stroke="{ink}" stroke-width="2.2"/>
  <!-- Serene engraved eyes, nose, lips & 3 traditional Inuit chin lines (tunniit) -->
  <path d="M438,398 Q455,388 470,398 M490,398 Q505,388 522,398" fill="none" stroke="{ink}" stroke-width="2.6" stroke-linecap="round"/>
  <circle cx="454" cy="399" r="3.8" fill="{ink}"/>
  <circle cx="506" cy="399" r="3.8" fill="{ink}"/>
  <path d="M480,396 L475,424 L485,424" fill="none" stroke="{ink}" stroke-width="2.0"/>
  <path d="M462,442 Q480,450 498,442" fill="none" stroke="#7A3428" stroke-width="2.4"/>
  <path d="M468,456 L468,476 M480,458 L480,478 M492,456 L492,476" stroke="#1E384C" stroke-width="2.0"/>
</g>
"""
    return wrap_svg(defs, body, border_inuit(ink=ink, ice="#689EB2", ochre="#C98D44"))


# ===========================================================================
# CELTIC & SLAVIC (7 Plates) — Insular Illuminated Woodcut & Bilibin Woodblock
# ===========================================================================

def plate_celt_ogma() -> str:
    """22. Insular copperplate engraving of golden chains of eloquence linking a carved stone bardic harp and Ogham pillar."""
    ink = "#1B1510"
    extra_defs = """
    <linearGradient id="oghamStone" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#7E776B"/>
      <stop offset="35%" stop-color="#C4BCA9"/>
      <stop offset="72%" stop-color="#A69D8B"/>
      <stop offset="100%" stop-color="#5E584E"/>
    </linearGradient>
    <linearGradient id="harpGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#E8C268"/>
      <stop offset="55%" stop-color="#B5822E"/>
      <stop offset="100%" stop-color="#6B4814"/>
    </linearGradient>
    """
    defs = base_defs(401, ink=ink, accent="#2C5A42", paper_hi="#EDE2CA", paper_mid="#D7C7A5", paper_lo="#AE9A74", extra_defs=extra_defs)
    # Authentic Ogham inscription strokes along the vertical arris (edge) of the standing stone pillar
    ogham_notches = []
    groups = [(275, 4, -1), (365, 3, 1), (455, 5, -1), (565, 2, 0), (655, 4, 1), (765, 3, -1), (865, 5, 1)]
    for gy, cnt, side in groups:
        for k in range(cnt):
            ny = gy + k * 14
            if side == -1:
                ogham_notches.append(f'<line x1="258" y1="{ny}" x2="294" y2="{ny}" stroke="{ink}" stroke-width="3.2"/>')
            elif side == 1:
                ogham_notches.append(f'<line x1="294" y1="{ny}" x2="332" y2="{ny}" stroke="{ink}" stroke-width="3.2"/>')
            else:
                ogham_notches.append(f'<line x1="266" y1="{ny-6}" x2="324" y2="{ny+6}" stroke="{ink}" stroke-width="3.2"/>')
    # Harp strings
    strings = []
    for i in range(11):
        t = i / 10.0
        x1 = 556 + t * 185
        y1 = 445 - t * 68 + math.sin(t * math.pi) * 28
        x2 = 588 + t * 142
        y2 = 918 - t * 225
        strings.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#EED38A" stroke-width="2.1"/>')
        strings.append(f'<line x1="{x1+1:.1f}" y1="{y1:.1f}" x2="{x2+1:.1f}" y2="{y2:.1f}" stroke="{ink}" stroke-width="0.9" stroke-opacity="0.5"/>')
    # Delicate golden chains of eloquence arcing between the Ogham pillar and the Bardic Harp
    chains = []
    for cy_off, sag in [(340, 85), (485, 105), (645, 95)]:
        d = f"M355,{cy_off} Q475,{cy_off+sag} 585,{cy_off+18}"
        chains.append(f'<path d="{d}" fill="none" stroke="{ink}" stroke-width="9.5" stroke-dasharray="14,7" stroke-linecap="round"/>')
        chains.append(f'<path d="{d}" fill="none" stroke="#E5B952" stroke-width="5.5" stroke-dasharray="14,7" stroke-linecap="round"/>')
    body = f"""
{substrate_backdrop(401)}
<!-- Misty Irish hills & illuminated scriptorium arch background -->
<g opacity="0.65">
  <path d="M108,1135 L108,295 C108,145 275,105 480,105 C685,105 852,145 852,295 L852,1135 Z" fill="#C9BA98" stroke="{ink}" stroke-width="2.4"/>
  <path d="M108,1135 L108,295 C108,145 275,105 480,105 C685,105 852,145 852,295 L852,1135 Z" fill="url(#horizEngrave)" fill-opacity="0.32"/>
  <path d="M74,985 Q285,895 480,955 T886,915 L886,1206 L74,1206 Z" fill="#2F5942" fill-opacity="0.68" stroke="{ink}" stroke-width="2.4"/>
  <path d="M74,985 Q285,895 480,955 T886,915 L886,1206 L74,1206 Z" fill="url(#hatch45)"/>
</g>
<!-- Solar Triskelion Halo behind chains of eloquence -->
<g opacity="0.72">
  <circle cx="480" cy="465" r="195" fill="#C89A42" fill-opacity="0.16" stroke="{ink}" stroke-width="1.6" stroke-dasharray="8,6"/>
  {engraved_rays(480, 465, 110, 225, 36, ink, 1.3, 0.34)}
</g>
<!-- Left: Weathered Carved Ogham Standing Pillar Stone -->
<g filter="url(#softShadow)">
  <path d="M198,1085 L186,265 C188,205 235,168 294,162 C345,168 378,205 384,265 L372,1085 Z" fill="url(#oghamStone)" stroke="{ink}" stroke-width="3.6"/>
  <path d="M198,1085 L186,265 C188,205 235,168 294,162 C345,168 378,205 384,265 L372,1085 Z" fill="url(#crossHatch)" fill-opacity="0.32"/>
  <!-- Central vertical arris line of Ogham stone -->
  <line x1="294" y1="215" x2="294" y2="1045" stroke="{ink}" stroke-width="3.2"/>
  {"".join(ogham_notches)}
  <!-- Moss tufts at base of stone -->
  <path d="M185,1035 Q235,995 285,1035 T385,1035 L395,1095 L175,1095 Z" fill="#2D573E" stroke="{ink}" stroke-width="2.2"/>
</g>
<!-- Right: Carved Insular Bardic Harp (Clairsach) -->
<g filter="url(#softShadow)">
  {"".join(strings)}
  <!-- Curved forepillar, harmonic neck & resonant soundbox -->
  <path d="M555,985 L522,385 C585,335 668,365 738,312 C768,292 795,318 785,365 C758,495 745,675 725,945 L555,985 Z" fill="none" stroke="url(#harpGold)" stroke-width="32" stroke-linejoin="round"/>
  <path d="M555,985 L522,385 C585,335 668,365 738,312 C768,292 795,318 785,365 C758,495 745,675 725,945 L555,985 Z" fill="none" stroke="{ink}" stroke-width="3.6" stroke-linejoin="round"/>
  <!-- Broad carved soundbox on right side of harp -->
  <path d="M735,345 L792,355 L752,965 L698,955 Z" fill="url(#harpGold)" stroke="{ink}" stroke-width="3.0"/>
  <path d="M735,345 L792,355 L752,965 L698,955 Z" fill="url(#crossHatch)" fill-opacity="0.38"/>
  <!-- Carved soundholes -->
  <circle cx="754" cy="545" r="14" fill="#2A1D12" stroke="#EED38A" stroke-width="2.0"/>
  <circle cx="744" cy="695" r="16" fill="#2A1D12" stroke="#EED38A" stroke-width="2.0"/>
  <!-- Carved stone pedestal under harp -->
  <polygon points="512,985 785,952 805,1078 492,1078" fill="#8C8374" stroke="{ink}" stroke-width="3.0"/>
  <polygon points="512,985 785,952 805,1078 492,1078" fill="url(#vertChisel)"/>
</g>
<!-- Golden Chains of Eloquence linking Ogham Pillar and Bardic Harp -->
<g filter="url(#softShadow)">{"".join(chains)}</g>
"""
    return wrap_svg(defs, body, border_celtic(ink=ink))


def plate_celt_macha() -> str:
    """23. Dynamic Celtic woodcut of twin galloping war-chariot steeds with swirling La Tene spiral harness motifs."""
    ink = "#18130F"
    extra_defs = """
    <linearGradient id="machaSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#233742"/>
      <stop offset="55%" stop-color="#6B786D"/>
      <stop offset="100%" stop-color="#C8BC9E"/>
    </linearGradient>
    <linearGradient id="steedRed" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#A23826"/>
      <stop offset="65%" stop-color="#6E2116"/>
      <stop offset="100%" stop-color="#3A110B"/>
    </linearGradient>
    <linearGradient id="steedDark" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#4A3E36"/>
      <stop offset="100%" stop-color="#1E1814"/>
    </linearGradient>
    """
    defs = base_defs(402, ink=ink, accent="#8C2C1E", paper_hi="#E8DEC6", paper_mid="#D1C19E", paper_lo="#A6936E", extra_defs=extra_defs)

    def galloping_steed(dx: float, dy: float, fill_id: str, scale: float = 1.0) -> str:
        # Dynamic muscular Celtic war-horse in full flying gallop (anatomical silhouette, NO stick horse!)
        return f"""
        <g transform="translate({dx},{dy}) scale({scale})" filter="url(#softShadow)">
          <!-- Flowing wind-whipped tail -->
          <path d="M-215,-22 C-278,-42 -325,-10 -345,35 C-298,28 -258,18 -212,12 Z" fill="{fill_id}" stroke="{ink}" stroke-width="2.6"/>
          <!-- Muscular torso, arched neck, fierce head, and extended galloping legs -->
          <path d="M-218,-8 C-205,-68 -125,-92 -35,-78 C45,-65 112,-115 152,-182 C168,-212 198,-218 228,-204 L268,-156 C272,-138 252,-126 226,-132 L195,-112 C188,-65 162,-22 142,12 L238,72 L272,118 L242,128 L195,88 L112,48 L158,125 L125,136 L68,52 C15,65 -65,62 -128,44 L-185,138 L-238,148 L-248,125 L-198,108 L-168,38 L-242,98 L-285,95 L-282,74 L-218,32 Z" fill="url(#{fill_id})" stroke="{ink}" stroke-width="3.2"/>
          <path d="M-218,-8 C-205,-68 -125,-92 -35,-78 C45,-65 112,-115 152,-182 L226,-132 L142,12 L-128,44 Z" fill="url(#crossHatch)" fill-opacity="0.38"/>
          <!-- Streaming woodcut mane -->
          <path d="M148,-182 C105,-175 68,-148 35,-118 C75,-124 112,-136 144,-152 Z" fill="#1C1410" stroke="{ink}" stroke-width="2.0"/>
          <!-- La Tene spiral bronze shoulder boss & bridle harness -->
          <circle cx="96" cy="-28" r="24" fill="#D29E42" stroke="{ink}" stroke-width="2.4"/>
          <path d="M96,-28 m-14,0 a14,14 0 1,1 28,0 a9,9 0 1,1 -18,0 a4,4 0 1,1 8,0" fill="none" stroke="{ink}" stroke-width="2.0"/>
          <path d="M-95,-58 Q15,-12 96,-28 L228,-156" fill="none" stroke="#E5B95A" stroke-width="5.2"/>
          <path d="M-95,-58 Q15,-12 96,-28 L228,-156" fill="none" stroke="{ink}" stroke-width="1.6" stroke-dasharray="8,5"/>
          <circle cx="212" cy="-174" r="5.5" fill="#F2E4C2"/>
        </g>
        """

    # Spoked bronze La Tene chariot wheel partially visible at lower-left trailing behind the twin steeds
    spokes = "".join(
        f'<line x1="215" y1="905" x2="{215+math.cos(math.radians(a))*118:.1f}" y2="{905+math.sin(math.radians(a))*118:.1f}" stroke="{ink}" stroke-width="4.5"/>'
        for a in range(0, 360, 30)
    )
    body = f"""
{substrate_backdrop(402)}
<rect x="74" y="74" width="812" height="1132" fill="url(#machaSky)" fill-opacity="0.82"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#horizEngrave)" fill-opacity="0.32"/>
<!-- Sweeping Woodcut Wind & Storm-Cloud Volutes across Ulster Sky -->
<g opacity="0.62">
  <path d="M95,245 C225,175 385,285 565,195 C695,135 805,195 865,165" fill="none" stroke="#EFE6CE" stroke-width="4.0"/>
  <path d="M115,325 C285,255 465,355 685,255 C765,222 825,245 865,232" fill="none" stroke="#EFE6CE" stroke-width="2.8" stroke-dasharray="18,10"/>
</g>
<!-- Rolling Emerald Ulster Hills & Megalithic Ridge -->
<path d="M74,825 Q285,735 515,815 T886,775 L886,1206 L74,1206 Z" fill="#2F523B" stroke="{ink}" stroke-width="2.8"/>
<path d="M74,825 Q285,735 515,815 T886,775 L886,1206 L74,1206 Z" fill="url(#crossHatch)" fill-opacity="0.38"/>
<path d="M74,975 Q315,925 565,985 T886,955 L886,1206 L74,1206 Z" fill="#233B2A" stroke="{ink}" stroke-width="2.6"/>
<!-- Bronze-Rimmed Celtic War-Chariot Frame & Wheel on Left -->
<g filter="url(#softShadow)">
  <path d="M95,785 L275,785 L295,885 L115,885 Z" fill="#7D4C24" stroke="{ink}" stroke-width="3.0"/>
  <path d="M95,785 C135,705 225,705 265,785" fill="none" stroke="#C99238" stroke-width="10"/>
  {spokes}
  <circle cx="215" cy="905" r="122" fill="none" stroke="#C99238" stroke-width="16"/>
  <circle cx="215" cy="905" r="122" fill="none" stroke="{ink}" stroke-width="3.2"/>
  <circle cx="215" cy="905" r="28" fill="#8C2C1E" stroke="{ink}" stroke-width="2.8"/>
  <!-- Chariot draught pole linking to twin steeds -->
  <line x1="255" y1="815" x2="625" y2="635" stroke="#5A391E" stroke-width="12" stroke-linecap="round"/>
</g>
<!-- Twin Galloping War-Chariot Steeds (Background Dark Steed + Foreground Crimson Steed) -->
{galloping_steed(545, 535, "steedDark", 0.92)}
{galloping_steed(585, 685, "steedRed", 1.02)}
<!-- Swirling La Tene Spiral Dust Cloud beneath Thundering Hooves -->
<g opacity="0.82">
  <path d="M355,1055 C415,1005 495,1065 555,1015 C615,965 715,1045 785,995" fill="none" stroke="#EAE0C8" stroke-width="4.0" stroke-linecap="round"/>
  <path d="M415,1105 C495,1065 595,1125 695,1065" fill="none" stroke="#D4A654" stroke-width="3.0" stroke-dasharray="14,8"/>
</g>
"""
    return wrap_svg(defs, body, border_celtic(ink=ink, gold="#C49038", moss="#2A543B", crimson="#8C2C1E"))


def plate_celt_bres() -> str:
    """24. Engraved fractured silver torc and fallen crown resting on weathered megalithic stone with Insular knotwork border."""
    ink = "#181615"
    extra_defs = """
    <linearGradient id="silverMetal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F2F4F5"/>
      <stop offset="48%" stop-color="#AEB8C0"/>
      <stop offset="100%" stop-color="#58636C"/>
    </linearGradient>
    <linearGradient id="megaStone" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#A8A194"/>
      <stop offset="55%" stop-color="#7A7368"/>
      <stop offset="100%" stop-color="#4A453E"/>
    </linearGradient>
    <linearGradient id="bresSky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#D8CEBA"/>
      <stop offset="52%" stop-color="#8A9296"/>
      <stop offset="100%" stop-color="#28313A"/>
    </linearGradient>
    """
    defs = base_defs(403, ink=ink, accent="#6E2822", paper_hi="#E2DED4", paper_mid="#C6C2B6", paper_lo="#949084", extra_defs=extra_defs)
    # Engraved twisted rope-strand marks along the two halves of the fractured silver torc
    torc_twists = []
    for deg in range(130, 265, 14):
        ang = math.radians(deg)
        x1, y1 = 448 + math.cos(ang) * 142, 495 + math.sin(ang) * 142
        x2, y2 = 448 + math.cos(ang) * 172, 495 + math.sin(ang) * 172
        torc_twists.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{ink}" stroke-width="2.2"/>')
    for deg in range(-75, 55, 14):
        ang = math.radians(deg)
        x1, y1 = 515 + math.cos(ang) * 142, 512 + math.sin(ang) * 142
        x2, y2 = 515 + math.cos(ang) * 172, 512 + math.sin(ang) * 172
        torc_twists.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{ink}" stroke-width="2.2"/>')
    body = f"""
{substrate_backdrop(403, fiber_color="#595750", foxing_color="#3E3B35")}
<rect x="74" y="74" width="812" height="1132" fill="url(#bresSky)" fill-opacity="0.86"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#crossHatch)" fill-opacity="0.28"/>
<!-- Overcast moorland sky with pale eclipsed sun & sweeping rain hatching -->
<g opacity="0.65">
  <circle cx="480" cy="245" r="95" fill="#D8D4C8" fill-opacity="0.28" stroke="#E8E4D8" stroke-width="2.0" stroke-dasharray="10,6"/>
  {engraved_rays(480, 245, 98, 225, 36, "#E8E4D8", 1.3, 0.34)}
</g>
<!-- Weathered Megalithic Altar Dolmen Stone Slab -->
<g filter="url(#softShadow)">
  <!-- Supporting standing stones -->
  <polygon points="168,845 288,845 272,1185 152,1185" fill="#5B564D" stroke="{ink}" stroke-width="3.2"/>
  <polygon points="672,845 792,845 808,1185 688,1185" fill="#5B564D" stroke="{ink}" stroke-width="3.2"/>
  <polygon points="168,845 288,845 272,1185 152,1185" fill="url(#vertChisel)"/>
  <polygon points="672,845 792,845 808,1185 688,1185" fill="url(#vertChisel)"/>
  <!-- Massive Capstone Altar with carved Newgrange triple-spiral relief -->
  <path d="M112,855 L145,732 C315,705 645,705 815,732 L848,855 C645,882 315,882 112,855 Z" fill="url(#megaStone)" stroke="{ink}" stroke-width="3.8"/>
  <path d="M112,855 L145,732 C315,705 645,705 815,732 L848,855 Z" fill="url(#crossHatch)" fill-opacity="0.36"/>
  <!-- Carved triple spiral on megalith front face -->
  <g stroke="{ink}" stroke-width="2.2" fill="none" opacity="0.72">
    <path d="M412,805 m-24,0 a24,24 0 1,1 48,0 a16,16 0 1,1 -32,0 a8,8 0 1,1 16,0"/>
    <path d="M480,792 m-24,0 a24,24 0 1,1 48,0 a16,16 0 1,1 -32,0 a8,8 0 1,1 16,0"/>
    <path d="M548,805 m-24,0 a24,24 0 1,1 48,0 a16,16 0 1,1 -32,0 a8,8 0 1,1 16,0"/>
  </g>
  <!-- Crack cleaving the megalith -->
  <path d="M475,712 L462,765 L492,812 L478,868" fill="none" stroke="{ink}" stroke-width="3.2"/>
</g>
<!-- Fallen Ornate Royal Crown of Bres resting askew upon the Megalith -->
<g filter="url(#softShadow)" transform="translate(480,695) rotate(-8)">
  <path d="M-168,38 L-188,-72 L-112,-14 L-62,-102 L0,-24 L62,-102 L112,-14 L188,-72 L168,38 Z" fill="#C49238" stroke="{ink}" stroke-width="3.4"/>
  <path d="M-168,38 L-188,-72 L-112,-14 L-62,-102 L0,-24 L62,-102 L112,-14 L188,-72 L168,38 Z" fill="url(#crossHatch)" fill-opacity="0.38"/>
  <!-- Deep fracture crack splitting the fallen crown -->
  <path d="M-6,-28 L12,6 L-8,38" fill="none" stroke="{ink}" stroke-width="4.2"/>
  <rect x="-172" y="12" width="344" height="28" rx="4" fill="#9E6E24" stroke="{ink}" stroke-width="2.6"/>
  <circle cx="-112" cy="26" r="7" fill="#8C2820" stroke="{ink}" stroke-width="1.5"/>
  <circle cx="0" cy="26" r="8" fill="#2A584A" stroke="{ink}" stroke-width="1.5"/>
  <circle cx="112" cy="26" r="7" fill="#8C2820" stroke="{ink}" stroke-width="1.5"/>
</g>
<!-- Fractured Heavy Silver Celtic Torc hovering / broken in two above the fallen crown -->
<g filter="url(#softShadow)">
  <!-- Left broken arc of silver torc -->
  <path d="M352,612 A156,156 0 0,1 442,338" fill="none" stroke="url(#silverMetal)" stroke-width="32" stroke-linecap="butt"/>
  <path d="M352,612 A156,156 0 0,1 442,338" fill="none" stroke="{ink}" stroke-width="3.2"/>
  <!-- Right broken arc of silver torc -->
  <path d="M522,352 A156,156 0 0,1 612,626" fill="none" stroke="url(#silverMetal)" stroke-width="32" stroke-linecap="butt"/>
  <path d="M522,352 A156,156 0 0,1 612,626" fill="none" stroke="{ink}" stroke-width="3.2"/>
  {"".join(torc_twists)}
  <!-- Heavy buffer terminals of the torc -->
  <circle cx="352" cy="612" r="28" fill="url(#silverMetal)" stroke="{ink}" stroke-width="3.2"/>
  <circle cx="612" cy="626" r="28" fill="url(#silverMetal)" stroke="{ink}" stroke-width="3.2"/>
  <!-- Sharp fracture gap & falling silver splinters at top -->
  <path d="M465,305 L485,345 M498,312 L482,368 M478,382 L472,418" stroke="#F2F4F5" stroke-width="2.6" stroke-linecap="round"/>
</g>
<!-- Dark creeping brambles & ivy at the foot of the megalith -->
<path d="M74,1135 Q285,1075 480,1115 T886,1085 L886,1206 L74,1206 Z" fill="#1E2C24" stroke="{ink}" stroke-width="2.6"/>
"""
    return wrap_svg(defs, body, border_celtic(ink=ink, gold="#A8B0B8", moss="#2E4C3E", crimson="#7A2822"))


def plate_celt_gae_bulg() -> str:
    """25. Finely engraved barbed bone-spear Gae Bulg rising from foaming river rapids with intricate Celtic knotwork shaft."""
    ink = "#141A1E"
    extra_defs = """
    <linearGradient id="riverRapids" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1E3F4F"/>
      <stop offset="55%" stop-color="#16303E"/>
      <stop offset="100%" stop-color="#0D1E28"/>
    </linearGradient>
    <linearGradient id="boneSpear" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#D2C4A4"/>
      <stop offset="45%" stop-color="#F5EFE0"/>
      <stop offset="100%" stop-color="#9A8B6E"/>
    </linearGradient>
    """
    defs = base_defs(404, ink=ink, accent="#8C2A20", paper_hi="#E6E2D6", paper_mid="#C9C8BE", paper_lo="#949B98", extra_defs=extra_defs)
    # 7 pairs of wickedly curved engraved sea-monster bone barbs erupting along the Gae Bulg spearhead
    barbs = []
    for i in range(7):
        by = -255 + i * 56
        span = 36 + i * 11
        barbs.append(
            f'<path d="M-12,{by} C-{span},{by+16} -{span+18},{by+48} -{span+26},{by+78} C-{span-2},{by+52} -24,{by+36} -12,{by+28} Z" fill="url(#boneSpear)" stroke="{ink}" stroke-width="2.4"/>'
            f'<path d="M12,{by} C{span},{by+16} {span+18},{by+48} {span+26},{by+78} C{span-2},{by+52} 24,{by+36} 12,{by+28} Z" fill="url(#boneSpear)" stroke="{ink}" stroke-width="2.4"/>'
            f'<path d="M-14,{by+14} L-{span+10},{by+56} M14,{by+14} L{span+10},{by+56}" stroke="#8C2A20" stroke-width="2.0" stroke-opacity="0.72"/>'
        )
    # Intricate Celtic knotwork wrappings carved down the lower ash-and-bronze shaft
    shaft_knots = []
    for ky in range(185, 425, 36):
        shaft_knots.append(
            f'<path d="M-14,{ky} Q0,{ky+18} 14,{ky} M-14,{ky+18} Q0,{ky} 14,{ky+18}" fill="none" stroke="#D29E42" stroke-width="2.6"/>'
        )
    # Foaming surging river rapids & spray volutes at the ford
    rapids = []
    for row in range(5):
        ry = 815 + row * 72
        rapids.append(
            f'<path d="M74,{ry} Q185,{ry-48} 305,{ry-8} T545,{ry-12} T765,{ry-24} T886,{ry} L886,1206 L74,1206 Z" fill="{"#234B5E" if row%2==0 else "#153242"}" stroke="{ink}" stroke-width="2.6"/>'
            f'<path d="M95,{ry-6} Q195,{ry-44} 305,{ry-8} T545,{ry-12} T765,{ry-24}" fill="none" stroke="#EAF0F0" stroke-width="3.4" stroke-opacity="0.76"/>'
        )
    body = f"""
{substrate_backdrop(404, fiber_color="#4E5C64", foxing_color="#323F48")}
<!-- Stormy River-Ford Gorge Backdrop with Dramatic Sunlit Mist Above Rapids -->
<rect x="74" y="74" width="812" height="780" fill="#CFD8D6" fill-opacity="0.82"/>
<rect x="74" y="74" width="812" height="780" fill="url(#hatch45)" fill-opacity="0.28"/>
<!-- Steep engraved gorge cliffs on left and right -->
<polygon points="74,245 235,385 185,845 74,845" fill="#3B423D" stroke="{ink}" stroke-width="2.8"/>
<polygon points="886,215 725,365 775,845 886,845" fill="#3B423D" stroke="{ink}" stroke-width="2.8"/>
<polygon points="74,245 235,385 185,845 74,845" fill="url(#crossHatch)"/>
<polygon points="886,215 725,365 775,845 886,845" fill="url(#crossHatch)"/>
<!-- Explosive foam plume bursting upward from the ford -->
<g opacity="0.82">
  {engraved_rays(480, 815, 65, 295, 36, "#EEF3F2", 2.0, 0.52)}
</g>
<!-- Monumental Barbed Bone-Spear Gae Bulg surging diagonally out of the river rapids -->
<g filter="url(#softShadow)" transform="translate(485,575) rotate(-24)">
  <!-- Carved knotwork shaft -->
  <rect x="-15" y="145" width="30" height="335" fill="#5A3920" stroke="{ink}" stroke-width="3.0"/>
  {"".join(shaft_knots)}
  <!-- Bronze Celtic socket collar -->
  <path d="M-24,148 L-18,108 L18,108 L24,148 Z" fill="#C49038" stroke="{ink}" stroke-width="2.8"/>
  <!-- Wickedly barbed sea-monster bone spearhead -->
  {"".join(barbs)}
  <path d="M0,-385 L28,-245 L18,112 L-18,112 L-28,-245 Z" fill="url(#boneSpear)" stroke="{ink}" stroke-width="3.2"/>
  <path d="M0,-385 L28,-245 L18,112 L-18,112 L-28,-245 Z" fill="url(#vertChisel)" fill-opacity="0.34"/>
  <!-- Central blood-groove flute -->
  <line x1="0" y1="-345" x2="0" y2="95" stroke="#8C2A20" stroke-width="3.2"/>
</g>
<!-- Foaming River Rapids & Swirling Foam Spray -->
<g>
  {"".join(rapids)}
  <rect x="74" y="810" width="812" height="396" fill="url(#horizEngrave)" fill-opacity="0.34"/>
</g>
"""
    return wrap_svg(defs, body, border_celtic(ink=ink, gold="#C49238", moss="#2A5854", crimson="#8C2A20"))


def plate_slav_veles() -> str:
    """26. Atmospheric Bilibin-style woodblock of Veles's horned bear-pelt staff, gusli lyre, and ancient oak roots."""
    ink = "#1A1410"
    extra_defs = """
    <linearGradient id="velesForest" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#192B26"/>
      <stop offset="52%" stop-color="#284638"/>
      <stop offset="100%" stop-color="#1E1814"/>
    </linearGradient>
    <linearGradient id="oakWood" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#3E2818"/>
      <stop offset="45%" stop-color="#785130"/>
      <stop offset="100%" stop-color="#2C1B0F"/>
    </linearGradient>
    <linearGradient id="gusliGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#DFB25A"/>
      <stop offset="65%" stop-color="#A8742A"/>
      <stop offset="100%" stop-color="#5E3E14"/>
    </linearGradient>
    """
    defs = base_defs(501, ink=ink, accent="#8F2E20", paper_hi="#E8DBC2", paper_mid="#D0BE9B", paper_lo="#A28D68", extra_defs=extra_defs)
    # Bilibin dark-pine forest trunks receding into golden twilight mist
    pines = []
    for px in (128, 192, 265, 695, 768, 832):
        pines.append(f'<rect x="{px-14}" y="95" width="28" height="725" fill="#18261E" stroke="{ink}" stroke-width="2.0"/>')
        for py in range(145, 580, 68):
            pines.append(f'<polygon points="{px},{py-48} {px-56},{py+28} {px+56},{py+28}" fill="#223F2E" stroke="{ink}" stroke-width="1.8"/>')
    # Gusli (Slavic wing-shaped psaltery lyre) strings
    g_strings = []
    for i in range(9):
        sy = 712 + i * 16
        g_strings.append(f'<line x1="548" y1="{sy}" x2="{752 - i*10}" y2="{sy - 26 + i*4}" stroke="#F2E2B8" stroke-width="2.0"/>')
    # Gnarled ancient oak roots coiling across the underworld threshold
    roots = [
        "M480,825 C385,875 245,915 115,1035",
        "M480,845 C405,945 315,1035 235,1165",
        "M480,845 C555,945 645,1035 725,1165",
        "M480,825 C575,875 715,915 845,1035",
    ]
    roots_svg = "".join(
        f'<path d="{r}" fill="none" stroke="{ink}" stroke-width="26" stroke-linecap="round"/>'
        f'<path d="{r}" fill="none" stroke="#6B4828" stroke-width="18" stroke-linecap="round"/>'
        f'<path d="{r}" fill="none" stroke="#C8A064" stroke-width="2.2" stroke-dasharray="12,8"/>'
        for r in roots
    )
    body = f"""
{substrate_backdrop(501)}
<rect x="74" y="74" width="812" height="1132" fill="url(#velesForest)" fill-opacity="0.90"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#crossHatch)" fill-opacity="0.34"/>
<!-- Bilibin twilight clearing & sacred pine grove -->
<circle cx="480" cy="395" r="245" fill="#D5A654" fill-opacity="0.18"/>
{engraved_rays(480, 395, 130, 295, 36, "#E5C88A", 1.3, 0.32)}
<g opacity="0.88">{"".join(pines)}</g>
<!-- Ancient Oak Roots & Mossy Underworld Mound -->
<path d="M74,835 Q285,785 480,818 T886,805 L886,1206 L74,1206 Z" fill="#2A2018" stroke="{ink}" stroke-width="2.8"/>
<g filter="url(#softShadow)">{roots_svg}</g>
<!-- Sacred Horned Bear-Pelt Ceremonial Staff of Veles planted into the oak roots -->
<g filter="url(#softShadow)">
  <!-- Carved staff shaft -->
  <rect x="458" y="295" width="44" height="635" rx="8" fill="url(#oakWood)" stroke="{ink}" stroke-width="3.2"/>
  <rect x="458" y="295" width="44" height="635" rx="8" fill="url(#vertChisel)"/>
  <!-- Heavy ragged draped bear-pelt mantle hanging from the staff's cross-bar -->
  <path d="M295,392 C375,355 585,355 665,392 C648,485 655,585 628,695 L592,728 L558,698 L522,732 L480,695 L438,732 L402,698 L368,728 L332,695 C305,585 312,485 295,392 Z" fill="#4A3222" stroke="{ink}" stroke-width="3.4"/>
  <path d="M295,392 C375,355 585,355 665,392 C648,485 655,585 628,695 L480,695 L332,695 Z" fill="url(#crossHatch)" fill-opacity="0.52"/>
  <!-- Fur-tuft engraving strokes across the bear pelt -->
  <path d="M355,455 Q375,475 395,455 M460,465 Q480,485 500,465 M565,455 Q585,475 605,455 M385,545 Q405,565 425,545 M515,545 Q535,565 555,545 M435,625 Q455,645 475,625" fill="none" stroke="#9E7A56" stroke-width="2.2" stroke-opacity="0.65"/>
  <!-- Embroidered Bilibin Slavic vermilion-and-gold trim along the shoulder yoke -->
  <path d="M312,404 Q480,374 648,404" fill="none" stroke="#A63022" stroke-width="11"/>
  <path d="M312,404 Q480,374 648,404" fill="none" stroke="#E5B954" stroke-width="3.2" stroke-dasharray="10,6"/>
  <!-- Sweeping Curved Bull/Aurochs Horns crowning the staff (emblem of Veles, Cattle-Lord & Magus) -->
  <path d="M445,325 C345,325 268,255 248,155 C288,205 345,248 448,275 Z" fill="#DFCEAA" stroke="{ink}" stroke-width="3.2"/>
  <path d="M515,325 C615,325 692,255 712,155 C672,205 615,248 512,275 Z" fill="#DFCEAA" stroke="{ink}" stroke-width="3.2"/>
  <path d="M445,325 C345,325 268,255 248,155 C288,205 345,248 448,275 Z" fill="url(#hatch45)"/>
  <path d="M515,325 C615,325 692,255 712,155 C672,205 615,248 512,275 Z" fill="url(#hatchNeg45)"/>
  <!-- Carved wooden bear-skull / forest-spirit medallion at staff crown (NO cartoon blue beard!) -->
  <path d="M415,285 C415,222 545,222 545,285 L525,388 L480,418 L435,388 Z" fill="#B89B6C" stroke="{ink}" stroke-width="3.2"/>
  <path d="M415,285 C415,222 545,222 545,285 L525,388 L480,418 L435,388 Z" fill="url(#stippleDots)"/>
  <path d="M442,302 L465,292 L462,318 Z M518,302 L495,292 L498,318 Z" fill="#1C1410"/>
  <path d="M472,338 L488,338 L480,368 Z" fill="#1C1410"/>
  <circle cx="480" cy="252" r="14" fill="#A63022" stroke="{ink}" stroke-width="2.0"/>
</g>
<!-- Carved Slavic Gusli (Bardic Lyre) resting against the oak roots on the right -->
<g filter="url(#softShadow)" transform="rotate(-12 650 780)">
  <path d="M525,685 L778,615 C798,665 785,785 735,845 L535,872 C515,825 512,735 525,685 Z" fill="url(#gusliGold)" stroke="{ink}" stroke-width="3.2"/>
  <path d="M525,685 L778,615 C798,665 785,785 735,845 L535,872 Z" fill="url(#crossHatch)" fill-opacity="0.34"/>
  <circle cx="645" cy="765" r="28" fill="#2A1C12" stroke="#F0D898" stroke-width="2.2"/>
  {"".join(g_strings)}
</g>
<!-- Coiled Underworld Grass-Snake (Volos serpent) woven through the left roots -->
<path d="M165,985 C235,935 305,995 365,945 C405,912 385,875 345,878" fill="none" stroke="#366E54" stroke-width="18" stroke-linecap="round"/>
<path d="M165,985 C235,935 305,995 365,945 C405,912 385,875 345,878" fill="none" stroke="#E5B954" stroke-width="4" stroke-dasharray="9,7"/>
"""
    return wrap_svg(defs, body, border_slavic(ink=ink, vermilion="#A23022", gold="#CC9636", pine="#264B35"))


def plate_slav_dazhbog() -> str:
    """27. Radiant Bilibin-style woodblock of Dazhbog's ornate golden sun-wheel chariot drawn by fire-maned horses across ornamental clouds."""
    ink = "#1C140E"
    extra_defs = """
    <linearGradient id="dazhSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1E3554"/>
      <stop offset="42%" stop-color="#8C3622"/>
      <stop offset="78%" stop-color="#D9983A"/>
      <stop offset="100%" stop-color="#F0D284"/>
    </linearGradient>
    <radialGradient id="sunWheel" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#FFF0AE"/>
      <stop offset="55%" stop-color="#E5A235"/>
      <stop offset="100%" stop-color="#A6521C"/>
    </radialGradient>
    """
    defs = base_defs(502, ink=ink, accent="#B23622", paper_hi="#F0E2C2", paper_mid="#DCC496", paper_lo="#B2925E", extra_defs=extra_defs)
    # 12 ornate Bilibin solar chariot spokes radiating symmetrically from the golden sun-wheel
    spokes = []
    for i in range(12):
        ang = math.radians(i * 30)
        x2, y2 = 480 + math.cos(ang) * 212, 435 + math.sin(ang) * 212
        spokes.append(f'<line x1="480" y1="435" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{ink}" stroke-width="6.5"/>')
        spokes.append(f'<line x1="480" y1="435" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#F6DC8C" stroke-width="2.6"/>')
    # Ornamental Bilibin scrolled cloud banks (layered billowing ribbons, NO plain circles!)
    clouds = [
        f'<path d="M74,975 C135,915 225,925 275,975 C325,905 435,905 480,965 C525,905 635,905 685,975 C735,925 825,915 886,975 L886,1206 L74,1206 Z" fill="#EFE4CC" stroke="{ink}" stroke-width="3.0"/>',
        f'<path d="M74,975 C135,915 225,925 275,975 C325,905 435,905 480,965 C525,905 635,905 685,975 C735,925 825,915 886,975 L886,1206 L74,1206 Z" fill="url(#hatch45)" fill-opacity="0.26"/>',
        f'<path d="M74,1065 C155,1015 255,1025 325,1072 C395,1008 565,1008 635,1072 C705,1025 805,1015 886,1065 L886,1206 L74,1206 Z" fill="#DFCEAA" stroke="{ink}" stroke-width="2.8"/>',
        f'<path d="M125,1012 C165,982 225,985 255,1018 M365,998 C415,965 545,965 595,998 M705,1018 C735,985 795,982 835,1012" fill="none" stroke="#C48E38" stroke-width="2.4"/>',
        f'<path d="M155,1122 C235,1078 335,1088 395,1135 M565,1135 C625,1088 725,1078 805,1122" fill="none" stroke="#A63022" stroke-width="2.2" stroke-dasharray="10,6"/>',
    ]
    # Symmetrical rearing fire-maned solar horses flanking the ascending golden sun-wheel chariot
    def solar_steed(side: int) -> str:
        tx = 480 + side * 238
        return f"""
        <g transform="translate({tx},742) scale({side},1)" filter="url(#softShadow)">
          <!-- Flaming Bilibin vermilion-and-gold mane -->
          <path d="M-12,-175 C-75,-195 -125,-135 -112,-58 C-145,-35 -125,35 -78,52 C-55,-5 -32,-82 -4,-145 Z" fill="#C43820" stroke="{ink}" stroke-width="2.6"/>
          <path d="M-8,-152 C-55,-162 -92,-112 -82,-55 M-28,-95 C-68,-82 -95,-42 -82,12" fill="none" stroke="#F6D072" stroke-width="4.0" stroke-linecap="round"/>
          <!-- Muscular rearing golden-ivory solar steed with raised hooves -->
          <path d="M-68,145 C-85,78 -72,-15 -34,-98 C-15,-142 18,-184 62,-178 L108,-132 C110,-112 88,-102 58,-108 L36,-82 C52,-38 82,-12 128,15 L142,48 L112,56 L72,18 C52,48 68,85 95,125 L68,142 L28,78 C16,112 18,148 26,182 L-22,185 L-26,112 L-68,145 Z" fill="#F2E2BC" stroke="{ink}" stroke-width="3.2"/>
          <path d="M-68,145 C-85,78 -72,-15 -34,-98 C-15,-142 18,-184 62,-178 L36,-82 L28,78 L-26,112 Z" fill="url(#hatch45)" fill-opacity="0.28"/>
          <circle cx="52" cy="-146" r="5" fill="#A23022"/>
          <!-- Golden solar harness & bridle -->
          <path d="M-45,-12 Q15,-35 72,-122" fill="none" stroke="#C88B2E" stroke-width="5.5"/>
        </g>
        """

    body = f"""
{substrate_backdrop(502)}
<rect x="74" y="74" width="812" height="1132" fill="url(#dazhSky)" fill-opacity="0.92"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#horizEngrave)" fill-opacity="0.28"/>
<!-- Radiant Bilibin Solar Aureole & Woodblock Sky Rays -->
<g>
  {engraved_rays(480, 435, 228, 430, 48, "#F8E098", 2.2, 0.65)}
</g>
<!-- Monumental Ornate Golden Sun-Wheel Chariot ascending in the Center -->
<g filter="url(#softShadow)">
  <!-- Outer blazing sun-petal crown -->
  <circle cx="480" cy="435" r="228" fill="url(#sunWheel)" stroke="{ink}" stroke-width="4.0"/>
  <circle cx="480" cy="435" r="204" fill="#1F3654" fill-opacity="0.72" stroke="#F6DC8C" stroke-width="2.6"/>
  {"".join(spokes)}
  <!-- Carved Chariot Nave / Solar Kolovrat Hub -->
  <circle cx="480" cy="435" r="92" fill="url(#sunWheel)" stroke="{ink}" stroke-width="3.4"/>
  <circle cx="480" cy="435" r="92" fill="url(#crossHatch)" fill-opacity="0.26"/>
  <circle cx="480" cy="435" r="46" fill="#A83020" stroke="{ink}" stroke-width="2.8"/>
  <circle cx="480" cy="435" r="18" fill="#FFF0AE" stroke="{ink}" stroke-width="2.0"/>
  <!-- Ornate Russian Terem-Carved Chariot Box mounted atop the sun-axle -->
  <path d="M355,615 L385,515 L575,515 L605,615 Q480,665 355,615 Z" fill="#A83020" stroke="{ink}" stroke-width="3.4"/>
  <path d="M355,615 L385,515 L575,515 L605,615 Q480,665 355,615 Z" fill="url(#crossHatch)" fill-opacity="0.38"/>
  <path d="M385,555 L575,555 M405,595 L555,595" stroke="#F4D278" stroke-width="3.2"/>
</g>
<!-- Flanking Rearing Fire-Maned Solar Steeds -->
{solar_steed(-1)}
{solar_steed(1)}
<!-- Ornamental Bilibin Cloud Banks -->
<g filter="url(#softShadow)">{"".join(clouds)}</g>
"""
    return wrap_svg(defs, body, border_slavic(ink=ink, vermilion="#B23622", gold="#D49A36", pine="#224538"))


def plate_slav_perun() -> str:
    """28. Powerful Slavic woodcut of Perun's carved double-headed thunder-axe (sekira) & ancient oak struck by engraved silver lightning amidst storm clouds."""
    ink = "#11161C"
    extra_defs = """
    <linearGradient id="stormSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0E1826"/>
      <stop offset="52%" stop-color="#1E3145"/>
      <stop offset="100%" stop-color="#3A4B58"/>
    </linearGradient>
    <linearGradient id="sekiraSteel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#EEF2F5"/>
      <stop offset="52%" stop-color="#8C9AA6"/>
      <stop offset="100%" stop-color="#35404A"/>
    </linearGradient>
    """
    defs = base_defs(503, ink=ink, accent="#9E3022", paper_hi="#E0E2DE", paper_mid="#C2C8CA", paper_lo="#8C98A0", extra_defs=extra_defs)
    # Billowing woodblock storm-cloud banks cleanly inside inner frame (NO PowerPoint cloud or overlapping circles!)
    storm_scrolls = [
        f'<path d="M74,74 L886,74 L886,295 C815,325 735,285 685,335 C615,285 525,345 455,295 C385,345 295,285 225,325 C165,285 115,315 74,285 Z" fill="#182838" stroke="#8BA4B8" stroke-width="2.6"/>',
        f'<path d="M74,74 L886,74 L886,295 C815,325 735,285 685,335 C615,285 525,345 455,295 C385,345 295,285 225,325 C165,285 115,315 74,285 Z" fill="url(#crossHatch)" fill-opacity="0.45"/>',
        f'<path d="M74,215 C165,175 245,255 345,205 C445,155 545,245 645,195 C735,155 815,235 886,205" fill="none" stroke="#8EB0C8" stroke-width="2.4" stroke-opacity="0.72"/>',
        f'<path d="M105,265 C195,235 285,295 385,252 C485,212 585,285 695,248 C765,222 825,268 865,252" fill="none" stroke="#6C8DA6" stroke-width="2.0" stroke-dasharray="12,7"/>',
    ]
    # Diagonal woodcut storm-rain streaks
    rain = []
    for x in range(105, 885, 32):
        rain.append(f'<line x1="{x}" y1="245" x2="{x-95}" y2="945" stroke="#B6C8D4" stroke-width="1.3" stroke-opacity="0.22"/>')
    body = f"""
{substrate_backdrop(503, fiber_color="#485662", foxing_color="#2A3540")}
<rect x="74" y="74" width="812" height="1132" fill="url(#stormSky)"/>
<rect x="74" y="74" width="812" height="1132" fill="url(#horizEngrave)" fill-opacity="0.34"/>
<g>{"".join(rain)}</g>
<!-- Swirling Woodblock Storm-Cloud Canopy -->
<g filter="url(#softShadow)">{"".join(storm_scrolls)}</g>
<!-- Ancient Sacred Oak Tree of Perun on the Stormy Ridge -->
<g filter="url(#softShadow)">
  <path d="M74,975 Q285,895 480,945 T886,915 L886,1206 L74,1206 Z" fill="#1F3328" stroke="{ink}" stroke-width="2.8"/>
  <path d="M74,975 Q285,895 480,945 T886,915 L886,1206 L74,1206 Z" fill="url(#crossHatch)" fill-opacity="0.42"/>
  <!-- Gnarled oak trunk & spreading boughs -->
  <path d="M165,1045 C215,965 255,895 268,755 L175,625 L205,605 L288,712 L315,545 L355,545 L345,735 C355,885 395,965 445,1045 Z" fill="#4E3520" stroke="{ink}" stroke-width="3.2"/>
  <path d="M165,1045 C215,965 255,895 268,755 L345,735 C355,885 395,965 445,1045 Z" fill="url(#vertChisel)"/>
  <!-- Multi-lobed organic oak foliage crown -->
  <path d="M108,615 C98,545 155,485 215,495 C235,435 325,425 365,465 C425,455 468,515 442,575 C462,625 415,672 355,662 C315,692 235,688 205,655 C145,672 112,648 108,615 Z" fill="#234832" stroke="{ink}" stroke-width="3.0"/>
  <path d="M108,615 C98,545 155,485 215,495 C235,435 325,425 365,465 C425,455 468,515 442,575 C462,625 415,672 355,662 C315,692 235,688 205,655 Z" fill="url(#crossHatch)" fill-opacity="0.44"/>
</g>
<!-- Finely Engraved Silver Lightning Bolts cleaving the storm clouds and striking the sacred oak -->
<g filter="url(#softShadow)">
  <!-- Main forked silver bolt -->
  <polygon points="485,185 412,355 468,362 342,548 395,555 288,745 435,532 385,525 518,342 465,335 538,185" fill="#F2F6F8" stroke="#6E96B2" stroke-width="2.6"/>
  <!-- Secondary crackling branch right -->
  <polyline points="488,345 612,465 568,485 695,635" fill="none" stroke="#E4EEF5" stroke-width="6.5" stroke-linejoin="round"/>
  <polyline points="488,345 612,465 568,485 695,635" fill="none" stroke="#7EA8C4" stroke-width="2.2" stroke-linejoin="round"/>
</g>
<!-- Monumental Carved Double-Headed Slavic Thunder-Axe (Sekira Peruna) -->
<g filter="url(#softShadow)" transform="translate(595,665) rotate(14)">
  <!-- Carved oak & bronze-bound haft -->
  <rect x="-20" y="-235" width="40" height="635" rx="8" fill="#6E4624" stroke="{ink}" stroke-width="3.2"/>
  <rect x="-20" y="-235" width="40" height="635" rx="8" fill="url(#vertChisel)"/>
  <!-- Leather & brass grip bands -->
  <rect x="-23" y="185" width="46" height="24" fill="#C99238" stroke="{ink}" stroke-width="2.2"/>
  <rect x="-23" y="255" width="46" height="24" fill="#C99238" stroke="{ink}" stroke-width="2.2"/>
  <rect x="-23" y="325" width="46" height="24" fill="#C99238" stroke="{ink}" stroke-width="2.2"/>
  <!-- Double-headed flared Slavic Sekira blades with engraved Thunder-Mark (Gromovik) -->
  <path d="M-24,-105 C-88,-128 -165,-175 -212,-225 C-238,-145 -238,-15 -212,65 C-165,15 -88,-32 -24,-55 Z" fill="url(#sekiraSteel)" stroke="{ink}" stroke-width="3.6"/>
  <path d="M24,-105 C88,-128 165,-175 212,-225 C238,-145 238,-15 212,65 C165,15 88,-32 24,-55 Z" fill="url(#sekiraSteel)" stroke="{ink}" stroke-width="3.6"/>
  <path d="M-24,-105 C-88,-128 -165,-175 -212,-225 C-238,-145 -238,-15 -212,65 Z" fill="url(#hatch45)" fill-opacity="0.38"/>
  <path d="M24,-105 C88,-128 165,-175 212,-225 C238,-145 238,-15 212,65 Z" fill="url(#hatchNeg45)" fill-opacity="0.38"/>
  <!-- Central socket & Gromovik six-petal thunder-rosette -->
  <rect x="-32" y="-128" width="64" height="96" rx="8" fill="#C49038" stroke="{ink}" stroke-width="3.0"/>
  <circle cx="0" cy="-80" r="24" fill="#9E3022" stroke="{ink}" stroke-width="2.2"/>
  {engraved_rays(0, -80, 4, 20, 6, "#F4DC92", 2.6, 0.95, 1.0)}
  <!-- Spear-point finial atop axe -->
  <polygon points="0,-295 22,-225 -22,-225" fill="url(#sekiraSteel)" stroke="{ink}" stroke-width="2.8"/>
</g>
"""
    return wrap_svg(defs, body, border_slavic(ink=ink, vermilion="#9E3022", gold="#C8963A", pine="#234832"))


# ===========================================================================
# Registry, Parallel Renderer, WebP Optimizer, Manifest & Self-QA Gate
# ===========================================================================

BUILDERS = {
    "meso-eagle-cactus": plate_meso_eagle_cactus,
    "meso-haab": plate_meso_haab,
    "meso-hunahpu": plate_meso_hunahpu,
    "meso-ixchel": plate_meso_ixchel,
    "meso-longcount": plate_meso_longcount,
    "meso-mictlan": plate_meso_mictlan,
    "meso-yaxche": plate_meso_yaxche,
    "meso-yumkaax": plate_meso_yumkaax,
    "afr-aje": plate_afr_aje,
    "afr-egungun": plate_afr_egungun,
    "afr-erinle": plate_afr_erinle,
    "afr-ibeji": plate_afr_ibeji,
    "afr-ogun": plate_afr_ogun,
    "afr-olokun": plate_afr_olokun,
    "afr-yemoja": plate_afr_yemoja,
    "afr-yewa": plate_afr_yewa,
    "inuit-igloo": plate_inuit_igloo,
    "inuit-lead": plate_inuit_lead,
    "inuit-malina": plate_inuit_malina,
    "inuit-nanook": plate_inuit_nanook,
    "inuit-sedna": plate_inuit_sedna,
    "celt-ogma": plate_celt_ogma,
    "celt-macha": plate_celt_macha,
    "celt-bres": plate_celt_bres,
    "celt-gae-bulg": plate_celt_gae_bulg,
    "slav-veles": plate_slav_veles,
    "slav-dazhbog": plate_slav_dazhbog,
    "slav-perun": plate_slav_perun,
}


def compute_dhash(gray_im: Image.Image) -> int:
    small = gray_im.resize((9, 8), Image.Resampling.LANCZOS)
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
        entropy_rgb = round(rgb.entropy(), 3)
        # Edge density (both mean FIND_EDGES intensity and % of pixels > 30)
        edges = gray.filter(ImageFilter.FIND_EDGES)
        edge_mean = round(ImageStat.Stat(edges).mean[0], 2)
        edge_hist = edges.histogram()
        total_px = sum(edge_hist) or 1
        edge_pct = round(100.0 * sum(edge_hist[31:]) / total_px, 2)
        # p95 - p05 spread
        hist = gray.histogram()
        def pct(q: float) -> int:
            acc = 0
            target = total_px * q
            for i, c in enumerate(hist):
                acc += c
                if acc >= target:
                    return i
            return 255
        spread = pct(0.95) - pct(0.05)
        dh = compute_dhash(gray)
    return {
        "w": w, "h": h, "bytes": size_bytes, "kb": round(size_bytes / 1024.0, 1),
        "std": std, "spread": spread,
        "entropy": entropy_gray, "entropy_rgb": entropy_rgb,
        "edge_mean": edge_mean, "edge_pct": edge_pct,
        "dhash": dh,
    }


def render_one(cid: str, tmpdir: Path) -> tuple[str, dict]:
    html_str = BUILDERS[cid]()
    html_path = tmpdir / f"{cid}.html"
    png_path = tmpdir / f"{cid}.png"
    out_webp = CARDS_DIR / f"{cid}.webp"
    html_path.write_text(html_str, encoding="utf-8")
    subprocess.run(
        [
            CHROME_BIN,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--hide-scrollbars",
            f"--window-size={W},{H}",
            f"--screenshot={png_path}",
            f"file://{html_path}",
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    with Image.open(png_path) as raw:
        im = raw.convert("RGB").resize((480, 640), Image.Resampling.LANCZOS)
        # Subtle archival engraving unsharp mask for crisp linework at 480x640
        im = im.filter(ImageFilter.UnsharpMask(radius=0.8, percent=55, threshold=2))
        # Auto-tune WebP quality to stay <= 55 KB while maximizing crispness
        for q in (84, 80, 76, 72, 68, 64, 60, 56, 52):
            im.save(out_webp, "WEBP", quality=q, method=6)
            if out_webp.stat().st_size <= 55 * 1024:
                break
    return cid, compute_metrics(out_webp)


def write_fix_manifest() -> None:
    FIX_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    out = {}
    for cid in sorted(CARD_META.keys()):
        meta = CARD_META[cid]
        out[cid] = {
            "v": 3,
            "file": f"img/cards/{cid}.webp",
            "title": meta["title"],
            "artist": meta["artist"],
            "license": "CC BY-SA 4.0 (Original Project Plate)",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "thumb": f"img/thumbs/{cid}.webp",
        }
    FIX_MANIFEST_PATH.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def build_contact_sheets(ids: list[str]) -> None:
    from PIL import ImageDraw
    # Full 7x4 contact sheet
    cols, rows = 7, 4
    tw, th = 240, 320
    sheet = Image.new("RGB", (cols * tw, rows * (th + 24)), (18, 18, 20))
    draw = ImageDraw.Draw(sheet)
    for idx, cid in enumerate(ids):
        r, c = divmod(idx, cols)
        im = Image.open(CARDS_DIR / f"{cid}.webp").convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(im, (c * tw, r * (th + 24)))
        draw.text((c * tw + 6, r * (th + 24) + th + 4), cid, fill=(235, 230, 215))
    sheet.save("/tmp/batch10_contact_sheet.png")
    # High-res regional 4x2 / 5x1 inspection sheets
    groups = [
        ("meso", ids[0:8]),
        ("africa", ids[8:16]),
        ("inuit", ids[16:21]),
        ("celt_slav", ids[21:28]),
    ]
    for name, gids in groups:
        gc = 4 if len(gids) > 5 else len(gids)
        gr = math.ceil(len(gids) / gc)
        gw, gh = 300, 400
        gsheet = Image.new("RGB", (gc * gw, gr * (gh + 26)), (18, 18, 20))
        gdraw = ImageDraw.Draw(gsheet)
        for idx, cid in enumerate(gids):
            r, c = divmod(idx, gc)
            im = Image.open(CARDS_DIR / f"{cid}.webp").convert("RGB").resize((gw, gh), Image.Resampling.LANCZOS)
            gsheet.paste(im, (c * gw, r * (gh + 26)))
            gdraw.text((c * gw + 8, r * (gh + 26) + gh + 5), cid, fill=(235, 230, 215))
        gsheet.save(f"/tmp/batch10_{name}.png")


def main() -> int:
    target_ids = list(BUILDERS.keys())
    if len(sys.argv) > 1:
        target_ids = [a for a in sys.argv[1:] if a in BUILDERS]
    print(f"Rendering {len(target_ids)} archival plates at {W}x{H} -> 480x640 WebP...")
    results: dict[str, dict] = {}
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
            futs = [ex.submit(render_one, cid, tdir) for cid in target_ids]
            for f in concurrent.futures.as_completed(futs):
                cid, m = f.result()
                results[cid] = m
                print(
                    f"  {cid:18s} | {m['w']}x{m['h']} | {m['kb']:4.1f} KB | "
                    f"ent={m['entropy']:.2f} | edge={m['edge_mean']:5.1f} ({m['edge_pct']:4.1f}%) | "
                    f"std={m['std']:5.1f} | spread={m['spread']:3d}"
                )

    # Full QA Gate across all 28 cards + peer dHash check
    all_28 = list(BUILDERS.keys())
    all_metrics = {cid: results.get(cid) or compute_metrics(CARDS_DIR / f"{cid}.webp") for cid in all_28}
    failures = []
    for cid, m in all_metrics.items():
        if (m["w"], m["h"]) != (480, 640):
            failures.append(f"{cid}: dim {m['w']}x{m['h']} != 480x640")
        if m["bytes"] > 55 * 1024:
            failures.append(f"{cid}: size {m['kb']} KB > 55 KB")
        if m["entropy"] < 4.4:
            failures.append(f"{cid}: entropy {m['entropy']} < 4.4")
        if m["edge_mean"] < 11.0 or m["edge_pct"] < 11.0:
            failures.append(f"{cid}: edge_density mean={m['edge_mean']} pct={m['edge_pct']} < 11")
        if m["std"] < 38.0:
            failures.append(f"{cid}: stddev {m['std']} < 38")
        if m["spread"] < 90:
            failures.append(f"{cid}: spread {m['spread']} < 90")

    # Pairwise dHash > 8 among our 28 cards AND against all existing cards with matching prefixes
    prefixes = ("meso-", "afr-", "inuit-", "celt-", "slav-")
    peer_hashes: dict[str, int] = {}
    for p in CARDS_DIR.glob("*.webp"):
        pid = p.stem
        if pid in all_metrics:
            peer_hashes[pid] = all_metrics[pid]["dhash"]
        elif pid.startswith(prefixes):
            with Image.open(p) as pim:
                peer_hashes[pid] = compute_dhash(pim.convert("L"))

    min_dist = 64
    min_pair = ("", "")
    for cid in all_28:
        h1 = peer_hashes[cid]
        for pid, h2 in peer_hashes.items():
            if pid == cid:
                continue
            d = hamming(h1, h2)
            if d < min_dist:
                min_dist = d
                min_pair = (cid, pid)
            if d <= 8:
                failures.append(f"dHash collision: {cid} <-> {pid} (dist={d} <= 8)")

    write_fix_manifest()
    build_contact_sheets(all_28)
    print(f"\nMinimum peer dHash distance: {min_dist} ({min_pair[0]} <-> {min_pair[1]})")
    print(f"Wrote {FIX_MANIFEST_PATH.relative_to(ROOT)} and /tmp/batch10_contact_sheet.png")
    if failures:
        print("\nQA GATE FAILURES:")
        for fl in failures:
            print("  ✖", fl)
        return 1
    print("\n✔ ALL 28 PLATES PASSED QUANTITATIVE QA GATE!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())





