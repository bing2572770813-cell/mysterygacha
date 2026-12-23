#!/usr/bin/env python3
"""
Art Batch 22 — Museum-Grade Archival Engraving Plate Generator (v: 4)
Elevates 24 legacy cards:
  - 12 Tarot Minor Arcana Court Cards (set-tarot): 15th-17th c. Marseille/Renaissance woodcut & illuminated plates
  - 12 Ars Goetia Seals (set-goetia): 17th c. Lemegeton grimoire copperplate folio seals

Pipeline:
  2x supersampled SVG (960x1280) -> Chrome Headless PNG -> Lanczos 480x640 -> UnsharpMask
  -> WebP (method=6, quality auto-tuned so thumb_bytes < size <= 55 KB)
  -> Quantitative QA (dim, size, contrast floor, 64-bit dHash vs all cards)
  -> Quantized 256-color PNG 6x4 contact sheet (< 1 MB)
  -> tools/fix-manifests/batch-22.json (v: 4)
"""
import concurrent.futures
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
THUMBS_DIR = ROOT / "img" / "thumbs"
FIX_MANIFEST_PATH = ROOT / "tools" / "fix-manifests" / "batch-22.json"
CONTACT_SHEET_PATH = Path("/tmp/batch-22-contact-sheet.png")
CHROME_BIN = "/usr/bin/google-chrome"
W, H = 960, 1280

CARD_META = {
    # Tarot Minor Arcana — 12 Court Cards
    "tarot-cups-14": {
        "title": "圣杯国王 (King of Cups) — Marseille & Renaissance Illuminated Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-pentacles-13": {
        "title": "星币王后 (Queen of Pentacles) — Renaissance Botanical Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-swords-13": {
        "title": "宝剑王后 (Queen of Swords) — Engraved Guilloché Tarot Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-wands-14": {
        "title": "权杖国王 (King of Wands) — Salamander & Solar Throne Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-wands-12": {
        "title": "权杖骑士 (Knight of Wands) — Desert Charger Illuminated Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-cups-12": {
        "title": "圣杯骑士 (Knight of Cups) — Venetian Cavalier Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-swords-12": {
        "title": "宝剑骑士 (Knight of Swords) — Gale-Charge Copper-Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-pentacles-12": {
        "title": "星币骑士 (Knight of Pentacles) — Harvest Furrow Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-wands-11": {
        "title": "权杖侍从 (Page of Wands) — Salamander Tunic & Pyramids Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-cups-11": {
        "title": "圣杯侍从 (Page of Cups) — Silver Fish & Chalice Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-swords-11": {
        "title": "宝剑侍从 (Page of Swords) — Windswept Crag Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    "tarot-pentacles-11": {
        "title": "星币侍从 (Page of Pentacles) — Meadow Scholar Woodcut Plate",
        "artist": "Archival Tarot Woodcut Atelier (Batch 22)",
        "set": "set-tarot",
    },
    # Ars Goetia — 12 Lemegeton Copperplate Seals
    "goetia-amon": {
        "title": "阿蒙 (Amon · VII) — Lemegeton Lunar-Silver Grimoire Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "goetia-seere": {
        "title": "西尔 (Seere · LXX) — Lemegeton Jovian Astrolabe Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "marchosias": {
        "title": "马可西亚斯 (Marchosias · XXXV) — Lemegeton Nocturnal Mezzotint Seal",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "orobas": {
        "title": "欧若博司 (Orobas · LV) — Lemegeton Cartouche & Stallion Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "goetia-agares": {
        "title": "阿加雷斯 (Agares · II) — Lemegeton Verdigris Copper Seal Plate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "goetia-vassago": {
        "title": "瓦沙克 (Vassago · III) — Lemegeton Hexagram Divination Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "goetia-barbatos": {
        "title": "巴巴托斯 (Barbatos · VIII) — Lemegeton Woodland Folio Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "sitri": {
        "title": "西迪 (Sitri · XII) — Lemegeton Alchemical Lozenge Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "purson": {
        "title": "普尔森 (Purson · XX) — Lemegeton Solar-Gold Regal Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "aim": {
        "title": "艾姆 (Aim · XXIII) — Lemegeton Tri-Crowned Flame Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "gaap": {
        "title": "嘎普 (Gaap · XXXIII) — Lemegeton Armillary & Caduceus Copperplate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
    "gremory": {
        "title": "格莫瑞 (Gremory · LVI) — Lemegeton Rose-Copper Ducal Seal Plate",
        "artist": "17th-Century Lemegeton Engraving Press (Batch 22)",
        "set": "set-goetia",
    },
}

# ─────────────────────────────────────────────────────────────────────────────
# Shared SVG HTML Shell & Archival Texture / Hatching Helpers
# ─────────────────────────────────────────────────────────────────────────────

def wrap_html(svg_body: str, bg: str = "#1a1612") -> str:
    return f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
* {{ margin: 0; padding: 0; box-sizing: border-box; }}
html, body {{ width: {W}px; height: {H}px; overflow: hidden; background: {bg}; }}
svg {{ display: block; width: {W}px; height: {H}px; }}
</style></head><body>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
{svg_body}
</svg></body></html>"""


def common_defs(paper_light: str, paper_mid: str, paper_dark: str, ink: str = "#1a1410", seed: int = 11) -> str:
    return f"""
<defs>
  <linearGradient id="paperBg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="{paper_light}"/>
    <stop offset="55%" stop-color="{paper_mid}"/>
    <stop offset="100%" stop-color="{paper_dark}"/>
  </linearGradient>
  <radialGradient id="vignette" cx="50%" cy="48%" r="68%">
    <stop offset="55%" stop-color="#000000" stop-opacity="0"/>
    <stop offset="100%" stop-color="#140e09" stop-opacity="0.34"/>
  </radialGradient>
  <linearGradient id="goldLeaf" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#f7dc88"/>
    <stop offset="35%" stop-color="#d8a236"/>
    <stop offset="70%" stop-color="#f0cd68"/>
    <stop offset="100%" stop-color="#8d5d16"/>
  </linearGradient>
  <linearGradient id="silverPlate" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#edf1f5"/>
    <stop offset="40%" stop-color="#a8b4c0"/>
    <stop offset="75%" stop-color="#dce4ec"/>
    <stop offset="100%" stop-color="#5d6875"/>
  </linearGradient>
  <linearGradient id="copperPlate" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#ebb18a"/>
    <stop offset="45%" stop-color="#b86238"/>
    <stop offset="80%" stop-color="#d88c5e"/>
    <stop offset="100%" stop-color="#6e3118"/>
  </linearGradient>
  <linearGradient id="tinPlate" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#dce2e6"/>
    <stop offset="45%" stop-color="#8d99a3"/>
    <stop offset="80%" stop-color="#bcc6ce"/>
    <stop offset="100%" stop-color="#4e5860"/>
  </linearGradient>
  <pattern id="hatch45" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
    <line x1="0" y1="0" x2="0" y2="10" stroke="{ink}" stroke-width="1.35" stroke-opacity="0.32"/>
  </pattern>
  <pattern id="hatch135" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(135)">
    <line x1="0" y1="0" x2="0" y2="10" stroke="{ink}" stroke-width="1.25" stroke-opacity="0.28"/>
  </pattern>
  <pattern id="crossHatch" width="9" height="9" patternUnits="userSpaceOnUse">
    <path d="M0,9 L9,0 M-2,2 L2,-2 M7,11 L11,7" stroke="{ink}" stroke-width="1.15" stroke-opacity="0.26"/>
    <path d="M0,0 L9,9 M-2,7 L2,11 M7,-2 L11,2" stroke="{ink}" stroke-width="0.95" stroke-opacity="0.18"/>
  </pattern>
  <pattern id="horizHatch" width="8" height="7" patternUnits="userSpaceOnUse">
    <line x1="0" y1="3.5" x2="8" y2="3.5" stroke="{ink}" stroke-width="1.1" stroke-opacity="0.24"/>
  </pattern>
  <pattern id="stipple" width="12" height="12" patternUnits="userSpaceOnUse">
    <circle cx="2" cy="3" r="0.9" fill="{ink}" fill-opacity="0.25"/>
    <circle cx="8" cy="2" r="0.7" fill="{ink}" fill-opacity="0.2"/>
    <circle cx="5" cy="9" r="1.0" fill="{ink}" fill-opacity="0.22"/>
    <circle cx="10" cy="8" r="0.7" fill="{ink}" fill-opacity="0.18"/>
  </pattern>
  <filter id="paperGrain" x="0%" y="0%" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.72" numOctaves="3" seed="{seed}" result="noise"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0.22  0 0 0 0 0.16  0 0 0 0 0.10  0 0 0 0.11 0" in="noise"/>
  </filter>
  <filter id="woodcutInk" x="-5%" y="-5%" width="110%" height="110%">
    <feTurbulence type="turbulence" baseFrequency="0.035" numOctaves="2" seed="{seed + 3}" result="w"/>
    <feDisplacementMap in="SourceGraphic" in2="w" scale="2.2" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
</defs>"""


def polar(cx: float, cy: float, r: float, deg: float) -> tuple[float, float]:
    rad = math.radians(deg)
    return cx + r * math.cos(rad), cy + r * math.sin(rad)


def star_poly(cx: float, cy: float, r_out: float, r_in: float, pts: int, rot: float = -90.0) -> str:
    coords = []
    for i in range(pts * 2):
        r = r_out if i % 2 == 0 else r_in
        ang = rot + i * (180.0 / pts)
        x, y = polar(cx, cy, r, ang)
        coords.append(f"{x:.1f},{y:.1f}")
    return " ".join(coords)


def sun_rays(cx: float, cy: float, r1: float, r2: float, count: int, color: str, stroke_w: float = 2.4) -> str:
    parts = []
    for i in range(count):
        ang = i * (360.0 / count)
        rr = r2 if i % 2 == 0 else (r1 + r2) * 0.56
        x1, y1 = polar(cx, cy, r1, ang)
        x2, y2 = polar(cx, cy, rr, ang)
        parts.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{color}" stroke-width="{stroke_w:.1f}" stroke-linecap="round"/>')
    return "\n".join(parts)


# ─────────────────────────────────────────────────────────────────────────────
# TAROT MINOR ARCANA (12 COURT CARDS) — 4 Distinct Suit Frame Architectures
# ─────────────────────────────────────────────────────────────────────────────

def tarot_frame(suit: str, rank_label: str, latin_title: str, numeral: str, ink: str = "#1c1510") -> str:
    """Four distinct Renaissance / Marseille woodcut border architectures (zero monoculture)."""
    if suit == "wands":
        # Gothic-Renaissance flame & salamander-scroll architectural frame
        border_col = "#9c2d19"
        accent = "#d49a2a"
        corner_flames = []
        for cx, cy in [(66, 66), (W - 66, 66), (66, H - 66), (W - 66, H - 66)]:
            corner_flames.append(f"""
            <g transform="translate({cx},{cy})">
              <circle r="30" fill="#f3e1bc" stroke="{ink}" stroke-width="3.5"/>
              <circle r="23" fill="{border_col}" stroke="{ink}" stroke-width="2"/>
              <polygon points="{star_poly(0,0,18,7,8)}" fill="{accent}" stroke="{ink}" stroke-width="1.6"/>
              <circle r="5" fill="#f7e8c8" stroke="{ink}" stroke-width="1.4"/>
            </g>""")
        ticks = []
        for y in range(130, H - 130, 36):
            ticks.append(f'<path d="M26,{y} Q42,{y+9} 26,{y+18} Q42,{y+27} 26,{y+36}" fill="none" stroke="{accent}" stroke-width="2.5"/>')
            ticks.append(f'<path d="M{W-26},{y} Q{W-42},{y+9} {W-26},{y+18} Q{W-42},{y+27} {W-26},{y+36}" fill="none" stroke="{accent}" stroke-width="2.5"/>')
        return f"""
        <rect x="18" y="18" width="{W-36}" height="{H-36}" rx="6" fill="none" stroke="{ink}" stroke-width="6"/>
        <rect x="28" y="28" width="{W-56}" height="{H-56}" fill="none" stroke="{border_col}" stroke-width="18"/>
        <rect x="38" y="38" width="{W-76}" height="{H-76}" fill="none" stroke="{ink}" stroke-width="3.5"/>
        <rect x="52" y="52" width="{W-104}" height="{H-104}" fill="none" stroke="{ink}" stroke-width="2.5"/>
        {''.join(ticks)}
        {''.join(corner_flames)}
        <!-- Top Roman numeral cartouche -->
        <path d="M350,30 L610,30 L590,82 L370,82 Z" fill="#f4e4c1" stroke="{ink}" stroke-width="3.5"/>
        <text x="480" y="67" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="30" font-weight="bold" letter-spacing="4" fill="{ink}">{numeral} · {rank_label}</text>
        <!-- Bottom banner -->
        <rect x="115" y="{H-118}" width="{W-230}" height="68" rx="4" fill="#f3e2be" stroke="{ink}" stroke-width="3.8"/>
        <rect x="123" y="{H-110}" width="{W-246}" height="52" fill="none" stroke="{border_col}" stroke-width="2"/>
        <text x="480" y="{H-74}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="4.5" fill="{ink}">{latin_title}</text>
        """

    if suit == "cups":
        # Venetian wave, scallop-shell & lapis-gold illuminated border
        lapis = "#1d4570"
        verdigris = "#2c7a6b"
        waves = []
        for x in range(110, W - 110, 44):
            waves.append(f'<path d="M{x},36 Q{x+11},24 {x+22},36 T{x+44},36" fill="none" stroke="#e4c26a" stroke-width="2.6"/>')
            waves.append(f'<path d="M{x},{H-36} Q{x+11},{H-24} {x+22},{H-36} T{x+44},{H-36}" fill="none" stroke="#e4c26a" stroke-width="2.6"/>')
        shells = []
        for cx, cy in [(68, 68), (W - 68, 68), (68, H - 68), (W - 68, H - 68)]:
            shells.append(f"""
            <g transform="translate({cx},{cy})">
              <rect x="-28" y="-28" width="56" height="56" rx="12" fill="#f5ecd8" stroke="{ink}" stroke-width="3.2"/>
              <path d="M-18,12 C-20,-12 20,-12 18,12 Z" fill="{verdigris}" stroke="{ink}" stroke-width="2"/>
              <line x1="0" y1="12" x2="-12" y2="-8" stroke="#f5ecd8" stroke-width="1.6"/>
              <line x1="0" y1="12" x2="0" y2="-11" stroke="#f5ecd8" stroke-width="1.6"/>
              <line x1="0" y1="12" x2="12" y2="-8" stroke="#f5ecd8" stroke-width="1.6"/>
              <circle cx="0" cy="12" r="4" fill="#e4c26a" stroke="{ink}" stroke-width="1.5"/>
            </g>""")
        return f"""
        <rect x="18" y="18" width="{W-36}" height="{H-36}" rx="14" fill="none" stroke="{ink}" stroke-width="5.5"/>
        <rect x="28" y="28" width="{W-56}" height="{H-56}" rx="10" fill="none" stroke="{lapis}" stroke-width="18"/>
        <rect x="40" y="40" width="{W-80}" height="{H-80}" rx="6" fill="none" stroke="#e4c26a" stroke-width="3"/>
        <rect x="50" y="50" width="{W-100}" height="{H-100}" rx="4" fill="none" stroke="{ink}" stroke-width="3"/>
        {''.join(waves)}
        {''.join(shells)}
        <!-- Top arched Venetian cartouche -->
        <rect x="330" y="26" width="300" height="56" rx="26" fill="#f7eed9" stroke="{ink}" stroke-width="3.5"/>
        <text x="480" y="64" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="29" font-weight="bold" letter-spacing="3.5" fill="{lapis}">{numeral} · {rank_label}</text>
        <!-- Bottom scroll plaque -->
        <path d="M120,{H-118} Q480,{H-134} {W-120},{H-118} L{W-108},{H-52} Q480,{H-38} 108,{H-52} Z" fill="#f7eed9" stroke="{ink}" stroke-width="3.8"/>
        <text x="480" y="{H-74}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="4" fill="{ink}">{latin_title}</text>
        """

    if suit == "swords":
        # Steel-engraved guilloché, chamfered-corner & wind-rose frame
        steel = "#2f4354"
        accent = "#c79a3b"
        chevrons = []
        for y in range(120, H - 120, 32):
            chevrons.append(f'<polyline points="26,{y} 38,{y+16} 26,{y+32}" fill="none" stroke="#d9e2ea" stroke-width="2.2"/>')
            chevrons.append(f'<polyline points="{W-26},{y} {W-38},{y+16} {W-26},{y+32}" fill="none" stroke="#d9e2ea" stroke-width="2.2"/>')
        roses = []
        for cx, cy in [(64, 64), (W - 64, 64), (64, H - 64), (W - 64, H - 64)]:
            roses.append(f"""
            <g transform="translate({cx},{cy})">
              <polygon points="0,-32 32,0 0,32 -32,0" fill="#eef1f3" stroke="{ink}" stroke-width="3.2"/>
              <polygon points="{star_poly(0,0,22,6,4,-90)}" fill="{steel}" stroke="{ink}" stroke-width="1.5"/>
              <polygon points="{star_poly(0,0,15,5,4,-45)}" fill="{accent}" stroke="{ink}" stroke-width="1.2"/>
            </g>""")
        return f"""
        <rect x="18" y="18" width="{W-36}" height="{H-36}" fill="none" stroke="{ink}" stroke-width="5.5"/>
        <rect x="28" y="28" width="{W-56}" height="{H-56}" fill="none" stroke="{steel}" stroke-width="18"/>
        <polygon points="82,48 {W-82},48 {W-48},82 {W-48},{H-82} {W-82},{H-48} 82,{H-48} 48,{H-82} 48,82" fill="none" stroke="{ink}" stroke-width="3.8"/>
        <polygon points="90,56 {W-90},56 {W-56},90 {W-56},{H-90} {W-90},{H-56} 90,{H-56} 56,{H-90} 56,90" fill="none" stroke="{accent}" stroke-width="2"/>
        {''.join(chevrons)}
        {''.join(roses)}
        <!-- Top steel plaque -->
        <polygon points="340,26 620,26 644,54 620,82 340,82 316,54" fill="#edf0f2" stroke="{ink}" stroke-width="3.4"/>
        <text x="480" y="64" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="28" font-weight="bold" letter-spacing="4" fill="{steel}">{numeral} · {rank_label}</text>
        <!-- Bottom chamfered title plate -->
        <polygon points="135,{H-116} {W-135},{H-116} {W-105},{H-84} {W-135},{H-50} 135,{H-50} 105,{H-84}" fill="#edf0f2" stroke="{ink}" stroke-width="3.8"/>
        <text x="480" y="{H-72}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="33" font-weight="bold" letter-spacing="4.2" fill="{ink}">{latin_title}</text>
        """

    # suit == "pentacles": Illuminated botanical trellis & burnished gold medallion frame
    forest = "#2c5434"
    crimson = "#8d2b22"
    gold = "#d7a438"
    leaves = []
    for y in range(130, H - 130, 44):
        leaves.append(f'<ellipse cx="32" cy="{y}" rx="9" ry="16" transform="rotate(-22 32 {y})" fill="{gold}" stroke="{ink}" stroke-width="1.5"/>')
        leaves.append(f'<ellipse cx="{W-32}" cy="{y}" rx="9" ry="16" transform="rotate(22 {W-32} {y})" fill="{gold}" stroke="{ink}" stroke-width="1.5"/>')
    coins = []
    for cx, cy in [(66, 66), (W - 66, 66), (66, H - 66), (W - 66, H - 66)]:
        coins.append(f"""
        <g transform="translate({cx},{cy})">
          <circle r="30" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.4"/>
          <circle r="23" fill="none" stroke="{ink}" stroke-width="1.8"/>
          <polygon points="{star_poly(0,0,19,7.5,5)}" fill="{crimson}" stroke="{ink}" stroke-width="1.6"/>
        </g>""")
    return f"""
    <rect x="18" y="18" width="{W-36}" height="{H-36}" rx="8" fill="none" stroke="{ink}" stroke-width="5.5"/>
    <rect x="28" y="28" width="{W-56}" height="{H-56}" rx="6" fill="none" stroke="{forest}" stroke-width="20"/>
    <rect x="42" y="42" width="{W-84}" height="{H-84}" fill="none" stroke="{gold}" stroke-width="3"/>
    <rect x="50" y="50" width="{W-100}" height="{H-100}" fill="none" stroke="{ink}" stroke-width="3.2"/>
    {''.join(leaves)}
    {''.join(coins)}
    <!-- Top botanical plaque -->
    <rect x="325" y="26" width="310" height="56" rx="8" fill="#f5e6c4" stroke="{ink}" stroke-width="3.5"/>
    <rect x="333" y="33" width="294" height="42" rx="4" fill="none" stroke="{crimson}" stroke-width="1.8"/>
    <text x="480" y="64" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="28" font-weight="bold" letter-spacing="3.5" fill="{forest}">{numeral} · {rank_label}</text>
    <!-- Bottom illuminated plate -->
    <rect x="112" y="{H-118}" width="{W-224}" height="68" rx="8" fill="#f5e6c4" stroke="{ink}" stroke-width="3.8"/>
    <rect x="122" y="{H-109}" width="{W-244}" height="50" rx="4" fill="none" stroke="{forest}" stroke-width="2.2"/>
    <text x="480" y="{H-73}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="32" font-weight="bold" letter-spacing="3.5" fill="{ink}">{latin_title}</text>
    """


def draw_pentacle(cx: float, cy: float, r: float, ink: str = "#1c1510") -> str:
    return f"""
    <g transform="translate({cx},{cy})">
      <circle r="{r}" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="4"/>
      <circle r="{r*0.84:.1f}" fill="#f5de93" stroke="{ink}" stroke-width="2.4"/>
      <polygon points="{star_poly(0,0,r*0.76,r*0.30,5)}" fill="#b83424" stroke="{ink}" stroke-width="2.4"/>
      <polygon points="{star_poly(0,0,r*0.38,r*0.18,5,180)}" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="1.6"/>
      <circle r="{r*0.12:.1f}" fill="{ink}"/>
    </g>"""


def draw_chalice(cx: float, cy: float, scale: float = 1.0, ink: str = "#1c1510") -> str:
    return f"""
    <g transform="translate({cx},{cy}) scale({scale})">
      <path d="M-42,-48 C-44,-6 -24,14 0,18 C24,14 44,-6 42,-48 Z" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.8"/>
      <ellipse cx="0" cy="-48" rx="42" ry="11" fill="#f8e296" stroke="{ink}" stroke-width="3.2"/>
      <path d="M-30,-30 Q0,-18 30,-30" fill="none" stroke="{ink}" stroke-width="2"/>
      <rect x="-8" y="16" width="16" height="42" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.2"/>
      <ellipse cx="0" cy="36" rx="16" ry="9" fill="#f5d573" stroke="{ink}" stroke-width="2.8"/>
      <path d="M-36,68 C-28,54 28,54 36,68 Z" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.5"/>
      <line x1="-40" y1="68" x2="40" y2="68" stroke="{ink}" stroke-width="4" stroke-linecap="round"/>
    </g>"""


def draw_sword(x: float, y: float, length: float = 340, angle: float = 0.0, ink: str = "#1c1510") -> str:
    return f"""
    <g transform="translate({x},{y}) rotate({angle})">
      <polygon points="0,{-length} 14,{-length+34} 11,0 -11,0 -14,{-length+34}" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.4"/>
      <line x1="0" y1="{-length+28}" x2="0" y2="0" stroke="{ink}" stroke-width="2.2"/>
      <path d="M-56,0 Q0,-16 56,0 Q0,14 -56,0 Z" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.2"/>
      <rect x="-9" y="6" width="18" height="58" rx="4" fill="#5e2318" stroke="{ink}" stroke-width="3"/>
      <line x1="-9" y1="22" x2="9" y2="30" stroke="#e4c26a" stroke-width="2.5"/>
      <line x1="-9" y1="38" x2="9" y2="46" stroke="#e4c26a" stroke-width="2.5"/>
      <circle cx="0" cy="72" r="15" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.2"/>
    </g>"""


def draw_wand(x: float, y: float, length: float = 360, angle: float = 0.0, ink: str = "#1c1510") -> str:
    sprouts = []
    for dy, side in [(-length*0.78, -1), (-length*0.58, 1), (-length*0.36, -1), (-length*0.18, 1)]:
        sx = side * 24
        sprouts.append(f'<path d="M0,{dy:.0f} Q{sx},{dy-18:.0f} {sx*1.35:.0f},{dy-6:.0f} Q{sx*0.6:.0f},{dy+8:.0f} 0,{dy+4:.0f}" fill="#3d7a3c" stroke="{ink}" stroke-width="2.2"/>')
    return f"""
    <g transform="translate({x},{y}) rotate({angle})">
      <path d="M-11,20 L-7,{-length} Q0,{-length-14} 7,{-length} L11,20 Z" fill="#8f5b2c" stroke="{ink}" stroke-width="3.4"/>
      <path d="M-4,10 L-2,{-length+10}" stroke="#d9a461" stroke-width="2.5" opacity="0.6"/>
      {''.join(sprouts)}
      <path d="M-14,{-length-6} Q0,{-length-42} 14,{-length-6} Q0,{-length-18} -14,{-length-6} Z" fill="#52913e" stroke="{ink}" stroke-width="2.4"/>
    </g>"""


# ── 12 Bespoke Tarot Court Card Builders ──────────────────────────────────────

def build_tarot_cups_14() -> str:
    ink = "#1a1410"
    defs = common_defs("#f4ebd7", "#e8d7b7", "#cfb88e", ink, seed=21)
    # Stormy sea waves, stone throne rising from sea, bearded king with fish amulet, chalice, scepter, caravel & dolphin
    waves = []
    for row, (wy, col) in enumerate([(845, "#23537d"), (895, "#1a4266"), (950, "#2c6d7a"), (1010, "#193957"), (1075, "#122a42")]):
        d = f"M52,{wy}"
        for x in range(52, W - 40, 88):
            d += f" Q{x+22},{wy-26} {x+44},{wy} T{x+88},{wy}"
        d += f" L{W-52},1160 L52,1160 Z"
        waves.append(f'<path d="{d}" fill="{col}" stroke="{ink}" stroke-width="3"/>')
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Sky & sunlit clouds -->
    <rect x="52" y="52" width="{W-104}" height="810" fill="#dfeaf0"/>
    <rect x="52" y="52" width="{W-104}" height="320" fill="url(#horizHatch)" opacity="0.65"/>
    <circle cx="480" cy="240" r="145" fill="#f7e3a8" opacity="0.72"/>
    {sun_rays(480, 240, 152, 240, 24, "#c9962c", 2.4)}
    <!-- Distant caravel sailing on left -->
    <g transform="translate(155,735)">
      <path d="M-48,18 L48,18 L32,42 L-34,42 Z" fill="#6b3d22" stroke="{ink}" stroke-width="2.8"/>
      <line x1="0" y1="18" x2="0" y2="-62" stroke="{ink}" stroke-width="3.2"/>
      <path d="M0,-54 Q46,-26 4,8 Z" fill="#f7eed8" stroke="{ink}" stroke-width="2.6"/>
      <path d="M-4,-42 Q-38,-20 -6,6 Z" fill="#e9dab8" stroke="{ink}" stroke-width="2.4"/>
      <polygon points="0,-62 28,-54 0,-46" fill="#b83424" stroke="{ink}" stroke-width="1.8"/>
    </g>
    <!-- Leaping silver dolphin on right -->
    <g transform="translate(795,770) rotate(-18)">
      <path d="M-42,24 C-26,-34 26,-36 48,14 C28,4 10,8 -10,22 C-24,32 -32,36 -42,24 Z" fill="#7aa6b8" stroke="{ink}" stroke-width="3"/>
      <circle cx="24" cy="-2" r="3.5" fill="{ink}"/>
      <path d="M-42,24 L-58,12 L-50,36 Z" fill="#538196" stroke="{ink}" stroke-width="2.4"/>
    </g>
    <!-- Stone throne rising from the waves -->
    <rect x="275" y="425" width="410" height="445" fill="#b8afa0" stroke="{ink}" stroke-width="4.2"/>
    <rect x="275" y="425" width="410" height="445" fill="url(#crossHatch)"/>
    <rect x="295" y="445" width="370" height="390" fill="#cfc5b4" stroke="{ink}" stroke-width="3"/>
    <rect x="248" y="405" width="464" height="34" fill="#9a907f" stroke="{ink}" stroke-width="3.8"/>
    <!-- King's crimson & lapis mantle -->
    <path d="M292,515 C320,450 640,450 668,515 L720,900 L240,900 Z" fill="#1d4b78" stroke="{ink}" stroke-width="4.2"/>
    <path d="M350,480 L610,480 L645,900 L315,900 Z" fill="#d9a12b" stroke="{ink}" stroke-width="3.6"/>
    <path d="M350,480 L610,480 L645,900 L315,900 Z" fill="url(#hatch45)" opacity="0.5"/>
    <!-- Crimson inner cloak & collar -->
    <path d="M375,470 L585,470 L535,625 L425,625 Z" fill="#a82c22" stroke="{ink}" stroke-width="3.4"/>
    <!-- Fish-shaped golden amulet on chain -->
    <path d="M402,475 Q480,585 558,475" fill="none" stroke="url(#goldLeaf)" stroke-width="5"/>
    <g transform="translate(480,562)">
      <ellipse rx="28" ry="12" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="2.6"/>
      <polygon points="-24,0 -40,-12 -40,12" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="2.4"/>
      <circle cx="14" cy="-2" r="3" fill="{ink}"/>
    </g>
    <!-- Head, beard, and Venetian wave-crown -->
    <circle cx="480" cy="365" r="56" fill="#eed0ad" stroke="{ink}" stroke-width="3.8"/>
    <path d="M428,378 C432,442 454,470 480,476 C506,470 528,442 532,378 C510,398 450,398 428,378 Z" fill="#c9bfa8" stroke="{ink}" stroke-width="3.4"/>
    <path d="M454,352 L470,352 M490,352 L506,352" stroke="{ink}" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M420,334 L436,262 L462,306 L480,248 L498,306 L524,262 L540,334 Z" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.6"/>
    <rect x="418" y="324" width="124" height="18" rx="4" fill="#a82c22" stroke="{ink}" stroke-width="3"/>
    <!-- Right arm holding golden chalice -->
    <path d="M350,515 L258,610 L292,652 L390,575 Z" fill="#1d4b78" stroke="{ink}" stroke-width="3.6"/>
    {draw_chalice(266, 560, 1.12, ink)}
    <!-- Left arm holding short trident-scepter -->
    <path d="M610,515 L702,605 L668,648 L570,575 Z" fill="#1d4b78" stroke="{ink}" stroke-width="3.6"/>
    <g transform="translate(702,590) rotate(14)">
      <rect x="-7" y="-135" width="14" height="225" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.2"/>
      <path d="M-28,-135 Q0,-175 28,-135 M0,-135 L0,-185" fill="none" stroke="{ink}" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="0" cy="-135" r="14" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3"/>
    </g>
    <!-- Foreground rolling sea waves -->
    {''.join(waves)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("cups", "KING", "ROY DE COVPES", "XIV", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.55"/>
    """
    return wrap_html(body)


def build_tarot_pentacles_13() -> str:
    ink = "#1b140e"
    defs = common_defs("#f5ead0", "#e6d2a8", "#cbb07e", ink, seed=22)
    # Lush rose-and-vine arbor, ram-horned stone throne, enthroned matriarch cradling pentacle, bounding hare in meadow
    roses = []
    for rx, ry in [(165,240),(235,165),(335,125),(480,108),(625,125),(725,165),(795,240),(145,355),(815,355)]:
        roses.append(f"""
        <g transform="translate({rx},{ry})">
          <circle r="24" fill="#b32e24" stroke="{ink}" stroke-width="2.6"/>
          <circle r="14" fill="#d95240" stroke="{ink}" stroke-width="2"/>
          <circle r="5" fill="#f3d474" stroke="{ink}" stroke-width="1.4"/>
        </g>""")
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Golden pastoral sky -->
    <rect x="52" y="52" width="{W-104}" height="650" fill="#f0d992"/>
    <rect x="52" y="52" width="{W-104}" height="280" fill="url(#horizHatch)" opacity="0.45"/>
    <!-- Distant rolling green hills -->
    <path d="M52,700 Q260,600 480,675 T908,655 L908,1160 L52,1160 Z" fill="#4f7d42" stroke="{ink}" stroke-width="3.2"/>
    <path d="M52,825 Q300,775 560,835 T908,815 L908,1160 L52,1160 Z" fill="#365c2e" stroke="{ink}" stroke-width="3.2"/>
    <path d="M52,825 Q300,775 560,835 T908,815 L908,1160 L52,1160 Z" fill="url(#hatch45)" opacity="0.45"/>
    <!-- Rose & vine arbor arch -->
    <path d="M125,840 L125,360 C125,110 835,110 835,360 L835,840" fill="none" stroke="#284f29" stroke-width="46"/>
    <path d="M125,840 L125,360 C125,110 835,110 835,360 L835,840" fill="none" stroke="{ink}" stroke-width="4"/>
    {''.join(roses)}
    <!-- Carved stone throne with ram-horn armrests -->
    <rect x="278" y="385" width="404" height="500" fill="#cfc1a4" stroke="{ink}" stroke-width="4"/>
    <rect x="278" y="385" width="404" height="500" fill="url(#crossHatch)" opacity="0.7"/>
    <!-- Ram-horn scroll finials -->
    <path d="M278,575 C212,565 206,645 256,650 C282,652 288,620 264,612" fill="none" stroke="#8a7a5c" stroke-width="18" stroke-linecap="round"/>
    <path d="M278,575 C212,565 206,645 256,650 C282,652 288,620 264,612" fill="none" stroke="{ink}" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M682,575 C748,565 754,645 704,650 C678,652 672,620 696,612" fill="none" stroke="#8a7a5c" stroke-width="18" stroke-linecap="round"/>
    <path d="M682,575 C748,565 754,645 704,650 C678,652 672,620 696,612" fill="none" stroke="{ink}" stroke-width="3.6" stroke-linecap="round"/>
    <!-- Queen's crimson gown & verdigris cloak -->
    <path d="M310,490 C340,440 620,440 650,490 L708,945 L252,945 Z" fill="#a82c22" stroke="{ink}" stroke-width="4.2"/>
    <path d="M365,475 L595,475 L640,945 L320,945 Z" fill="#f3ebd2" stroke="{ink}" stroke-width="3.4"/>
    <path d="M310,490 L420,485 L370,945 L252,945 Z" fill="#2c633b" stroke="{ink}" stroke-width="3.4"/>
    <path d="M650,490 L540,485 L590,945 L708,945 Z" fill="#2c633b" stroke="{ink}" stroke-width="3.4"/>
    <!-- Queen's head, veil, and foliate crown -->
    <path d="M405,345 C400,435 415,485 435,500 L525,500 C545,485 560,435 555,345 Z" fill="#2c633b" stroke="{ink}" stroke-width="3.4"/>
    <ellipse cx="480" cy="365" rx="46" ry="54" fill="#f2d6b6" stroke="{ink}" stroke-width="3.6"/>
    <path d="M458,360 Q466,354 474,360 M486,360 Q494,354 502,360" fill="none" stroke="{ink}" stroke-width="2.8"/>
    <path d="M468,392 Q480,400 492,392" fill="none" stroke="{ink}" stroke-width="2.6"/>
    <path d="M425,332 L442,272 L466,308 L480,262 L494,308 L518,272 L535,332 Z" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.4"/>
    <!-- Arms cradling radiant golden pentacle in lap -->
    <path d="M352,515 L395,675 L445,670 L410,550 Z" fill="#a82c22" stroke="{ink}" stroke-width="3.4"/>
    <path d="M608,515 L565,675 L515,670 L550,550 Z" fill="#a82c22" stroke="{ink}" stroke-width="3.4"/>
    {draw_pentacle(480, 695, 92, ink)}
    <!-- Bounding hare in bottom-right meadow -->
    <g transform="translate(745,980)">
      <ellipse cx="0" cy="14" rx="52" ry="26" transform="rotate(-12)" fill="#b38858" stroke="{ink}" stroke-width="3.4"/>
      <circle cx="42" cy="-12" r="20" fill="#b38858" stroke="{ink}" stroke-width="3.2"/>
      <ellipse cx="32" cy="-42" rx="7" ry="24" transform="rotate(-18 32 -42)" fill="#c99f6e" stroke="{ink}" stroke-width="2.6"/>
      <ellipse cx="46" cy="-42" rx="7" ry="24" transform="rotate(8 46 -42)" fill="#c99f6e" stroke="{ink}" stroke-width="2.6"/>
      <circle cx="50" cy="-14" r="3" fill="{ink}"/>
      <circle cx="-50" cy="10" r="11" fill="#f3ebd2" stroke="{ink}" stroke-width="2.4"/>
    </g>
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("pentacles", "QUEEN", "REYNE DE DENIERS", "XIII", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


def build_tarot_swords_13() -> str:
    ink = "#161b20"
    defs = common_defs("#eef1f3", "#dce3e8", "#bec8d0", ink, seed=23)
    # Cloud-and-butterfly carved stone throne, profile-seated queen holding upright broadsword, left hand extended, cypresses & soaring bird
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Crisp wind-swept sky with billowy engraved cumulus -->
    <rect x="52" y="52" width="{W-104}" height="820" fill="#cddbe6"/>
    <rect x="52" y="52" width="{W-104}" height="440" fill="url(#horizHatch)" opacity="0.6"/>
    <path d="M52,650 Q150,575 245,630 Q340,565 450,625 Q585,555 710,625 Q825,570 908,635 L908,870 L52,870 Z" fill="#f2f5f7" stroke="{ink}" stroke-width="3.2"/>
    <path d="M52,830 L908,830 L908,1160 L52,1160 Z" fill="#5b6f7d" stroke="{ink}" stroke-width="3.4"/>
    <path d="M52,830 L908,830 L908,1160 L52,1160 Z" fill="url(#crossHatch)" opacity="0.6"/>
    <!-- Wind-bent cypress trees on right horizon -->
    <g transform="translate(770,835)">
      <path d="M0,0 Q18,-95 44,-185 Q24,-95 16,0 Z" fill="#243a2e" stroke="{ink}" stroke-width="2.8"/>
      <path d="M-45,0 Q-28,-70 -8,-140 Q-24,-70 -30,0 Z" fill="#2f4a3b" stroke="{ink}" stroke-width="2.6"/>
    </g>
    <!-- High soaring swift bird -->
    <path d="M690,235 Q730,205 760,238 Q795,205 832,235 Q792,226 760,256 Q728,226 690,235 Z" fill="{ink}"/>
    <!-- Cloud & butterfly carved stone throne on left -->
    <rect x="140" y="340" width="240" height="585" fill="#9ea8b0" stroke="{ink}" stroke-width="4"/>
    <rect x="140" y="340" width="240" height="585" fill="url(#crossHatch)"/>
    <rect x="140" y="655" width="380" height="270" fill="#89959e" stroke="{ink}" stroke-width="4"/>
    <!-- Carved butterfly emblem on throne back -->
    <g transform="translate(225,445)">
      <path d="M0,0 C-42,-46 -58,12 -14,22 C-42,40 -20,66 0,32 C20,66 42,40 14,22 C58,12 42,-46 0,0 Z" fill="#dce4ea" stroke="{ink}" stroke-width="2.8"/>
    </g>
    <!-- Queen's cloud-patterned mantle (facing right in crisp profile) -->
    <path d="M250,475 C325,435 460,445 505,525 L595,945 L205,945 Z" fill="#3a6085" stroke="{ink}" stroke-width="4.2"/>
    <path d="M250,475 C325,435 460,445 505,525 L595,945 L205,945 Z" fill="url(#hatch135)" opacity="0.5"/>
    <path d="M320,505 L475,525 L540,945 L295,945 Z" fill="#e6edf2" stroke="{ink}" stroke-width="3.4"/>
    <!-- Profile head & butterfly crown -->
    <path d="M350,350 C345,300 415,295 435,342 L448,370 L435,378 L434,405 C420,428 368,426 355,396 Z" fill="#f0d8c0" stroke="{ink}" stroke-width="3.6"/>
    <circle cx="416" cy="356" r="4" fill="{ink}"/>
    <path d="M342,332 L365,264 L392,306 L418,266 L440,328 Z" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.4"/>
    <!-- Extended left hand (gesture of boundary & clarity) -->
    <path d="M475,540 L635,515 L645,555 L490,595 Z" fill="#3a6085" stroke="{ink}" stroke-width="3.6"/>
    <path d="M635,518 L688,505 L692,522 L658,538 L684,548 L640,554 Z" fill="#f0d8c0" stroke="{ink}" stroke-width="3"/>
    <!-- Right arm holding upright broadsword -->
    <path d="M365,540 L515,615 L498,660 L345,600 Z" fill="#2b4966" stroke="{ink}" stroke-width="3.6"/>
    {draw_sword(520, 610, 415, 0, ink)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("swords", "QUEEN", "REYNE D'ESPEES", "XIII", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.45"/>
    """
    return wrap_html(body)


def build_tarot_wands_14() -> str:
    ink = "#1c140e"
    defs = common_defs("#f7e8ca", "#ebd3a3", "#d4b074", ink, seed=24)
    # Solar-throne monarch in lion & salamander mantle, holding sprouting oak wand, crowned salamander at feet
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Radiant solar gold sky -->
    <rect x="52" y="52" width="{W-104}" height="870" fill="#f3d589"/>
    {sun_rays(480, 320, 110, 430, 32, "#c87822", 2.6)}
    <rect x="52" y="885" width="{W-104}" height="275" fill="#9c6a38" stroke="{ink}" stroke-width="3.6"/>
    <rect x="52" y="885" width="{W-104}" height="275" fill="url(#crossHatch)" opacity="0.6"/>
    <!-- Carved solar throne with lion medallions -->
    <rect x="230" y="255" width="500" height="645" fill="#c99342" stroke="{ink}" stroke-width="4.4"/>
    <rect x="255" y="280" width="450" height="595" fill="#e6c47a" stroke="{ink}" stroke-width="3.2"/>
    <rect x="255" y="280" width="450" height="595" fill="url(#hatch45)" opacity="0.4"/>
    <!-- Carved lion & salamander relief medallions on throne back -->
    <circle cx="318" cy="355" r="42" fill="#a82c1c" stroke="{ink}" stroke-width="3"/>
    <polygon points="{star_poly(318,355,30,13,12)}" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="1.8"/>
    <circle cx="642" cy="355" r="42" fill="#a82c1c" stroke="{ink}" stroke-width="3"/>
    <polygon points="{star_poly(642,355,30,13,12)}" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="1.8"/>
    <!-- King's vermilion cloak & saffron-gold tunic -->
    <path d="M275,470 C320,420 640,420 685,470 L745,935 L215,935 Z" fill="#b32a1b" stroke="{ink}" stroke-width="4.4"/>
    <path d="M355,465 L605,465 L655,935 L305,935 Z" fill="#e6a728" stroke="{ink}" stroke-width="3.6"/>
    <path d="M355,465 L605,465 L655,935 L305,935 Z" fill="url(#hatch135)" opacity="0.45"/>
    <!-- Ermine & flame cape collar -->
    <path d="M335,455 L625,455 L580,565 L380,565 Z" fill="#f5ead0" stroke="{ink}" stroke-width="3.4"/>
    <circle cx="415" cy="505" r="6" fill="{ink}"/><circle cx="480" cy="525" r="6" fill="{ink}"/><circle cx="545" cy="505" r="6" fill="{ink}"/>
    <!-- Head, fierce beard & flame-crested crown -->
    <circle cx="480" cy="355" r="56" fill="#ecc9a2" stroke="{ink}" stroke-width="3.8"/>
    <path d="M430,368 C438,432 458,462 480,468 C502,462 522,432 530,368 C506,390 454,390 430,368 Z" fill="#8f3b1e" stroke="{ink}" stroke-width="3.4"/>
    <path d="M415,326 L432,248 L458,298 L480,235 L502,298 L528,248 L545,326 Z" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="3.8"/>
    <!-- Right arm gripping tall sprouting oak wand -->
    <path d="M340,510 L255,640 L300,678 L392,575 Z" fill="#b32a1b" stroke="{ink}" stroke-width="3.6"/>
    {draw_wand(270, 875, 580, 4, ink)}
    <!-- Crowned salamander curled at throne base -->
    <g transform="translate(650,995)">
      <path d="M-90,10 C-60,-42 20,-42 65,-8 C95,14 115,6 125,-16" fill="none" stroke="#2d6e3a" stroke-width="24" stroke-linecap="round"/>
      <path d="M-90,10 C-60,-42 20,-42 65,-8 C95,14 115,6 125,-16" fill="none" stroke="{ink}" stroke-width="3.8" stroke-linecap="round"/>
      <circle cx="-92" cy="8" r="18" fill="#2d6e3a" stroke="{ink}" stroke-width="3.2"/>
      <polygon points="-104,-8 -96,-28 -88,-12 -80,-28 -74,-8" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="2"/>
    </g>
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("wands", "KING", "ROY DE BASTONS", "XIV", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


def build_tarot_wands_12() -> str:
    ink = "#1c140e"
    defs = common_defs("#f7e8ca", "#e9cfa0", "#cfa86c", ink, seed=25)
    # Plumed armored knight on rearing chestnut charger leaping over desert dunes, red-plumed helm, raised budding wand
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Blazing desert sky & distant pyramids -->
    <rect x="52" y="52" width="{W-104}" height="740" fill="#f5d27d"/>
    <circle cx="755" cy="215" r="78" fill="#e86e25" stroke="{ink}" stroke-width="3.2"/>
    {sun_rays(755, 215, 86, 155, 16, "#b8341b", 2.8)}
    <!-- Three distant pyramids -->
    <polygon points="555,785 655,610 755,785" fill="#d49e52" stroke="{ink}" stroke-width="3.2"/>
    <polygon points="655,610 755,785 700,785" fill="#9c6a2c" stroke="{ink}" stroke-width="2.2"/>
    <polygon points="710,785 795,655 880,785" fill="#c48a40" stroke="{ink}" stroke-width="3"/>
    <!-- Sweeping desert dunes -->
    <path d="M52,775 Q280,695 520,780 T908,750 L908,1160 L52,1160 Z" fill="#d49b4a" stroke="{ink}" stroke-width="3.6"/>
    <path d="M52,895 Q320,830 620,910 T908,875 L908,1160 L52,1160 Z" fill="#b07630" stroke="{ink}" stroke-width="3.6"/>
    <path d="M52,895 Q320,830 620,910 T908,875 L908,1160 L52,1160 Z" fill="url(#hatch45)" opacity="0.5"/>
    <!-- Rearing chestnut warhorse (facing right, dynamic diagonal) -->
    <g transform="translate(465,715)">
      <!-- Hind legs planted on dune -->
      <path d="M-135,55 L-175,215 L-135,220 L-95,85 Z" fill="#7d361c" stroke="{ink}" stroke-width="3.8"/>
      <path d="M-85,65 L-115,228 L-75,232 L-45,95 Z" fill="#994624" stroke="{ink}" stroke-width="3.8"/>
      <!-- Flowing flame-red tail -->
      <path d="M-165,15 C-255,35 -275,135 -225,185 C-215,120 -185,85 -140,65 Z" fill="#b82c1c" stroke="{ink}" stroke-width="3.4"/>
      <!-- Muscular barrel & rearing chest -->
      <ellipse cx="-20" cy="5" rx="165" ry="88" transform="rotate(-28)" fill="#a34924" stroke="{ink}" stroke-width="4.2"/>
      <!-- Rearing forelegs -->
      <path d="M95,-45 L215,-125 L235,-92 L125,-5 Z" fill="#8c3b1c" stroke="{ink}" stroke-width="3.8"/>
      <path d="M105,-10 L235,-35 L242,4 L125,35 Z" fill="#a34924" stroke="{ink}" stroke-width="3.8"/>
      <!-- Arched neck & bridled head -->
      <path d="M60,-75 C95,-175 165,-225 225,-205 L245,-145 L175,-125 L125,-45 Z" fill="#a34924" stroke="{ink}" stroke-width="4"/>
      <path d="M45,-85 C65,-165 120,-215 170,-218 C135,-185 110,-145 92,-85 Z" fill="#b82c1c" stroke="{ink}" stroke-width="3"/>
      <circle cx="198" cy="-175" r="5" fill="{ink}"/>
      <!-- Saddlecloth with flame tassels -->
      <path d="M-110,-20 L55,-85 L85,35 L-85,78 Z" fill="#e6a825" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-85,78 L-65,112 L-45,70 L-25,105 L-5,62 L18,98 L38,52 L60,86 L85,35" fill="#b82c1c" stroke="{ink}" stroke-width="2.8"/>
    </g>
    <!-- Knight in steel plate & flame surcoat -->
    <g transform="translate(425,525)">
      <path d="M-65,-45 L55,-55 L85,115 L-75,125 Z" fill="#d99a24" stroke="{ink}" stroke-width="3.8"/>
      <path d="M-65,-45 L55,-55 L85,115 L-75,125 Z" fill="url(#hatch135)" opacity="0.4"/>
      <!-- Armored leg in stirrup -->
      <path d="M-25,110 L45,195 L8,215 L-55,125 Z" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.6"/>
      <!-- Steel helmet with dramatic crimson plume -->
      <path d="M-15,-145 C-95,-185 -175,-155 -205,-95 C-145,-118 -85,-112 -25,-98 Z" fill="#b82c1c" stroke="{ink}" stroke-width="3.4"/>
      <ellipse cx="0" cy="-102" rx="44" ry="50" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.8"/>
      <line x1="8" y1="-108" x2="42" y2="-102" stroke="{ink}" stroke-width="5"/>
      <!-- Raised right arm gripping budding wand -->
      <path d="M35,-25 L145,-105 L168,-72 L65,20 Z" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.6"/>
    </g>
    {draw_wand(595, 495, 340, 22, ink)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("wands", "KNIGHT", "CAVALIER DE BASTONS", "XII", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


def build_tarot_cups_12() -> str:
    ink = "#181410"
    defs = common_defs("#f4edd9", "#e5d7b8", "#c9b58e", ink, seed=26)
    # Winged-helm cavalier on white steed fording a meandering brook, holding golden goblet, distant cypress hills
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Serene Venetian sky & distant ochre hills -->
    <rect x="52" y="52" width="{W-104}" height="650" fill="#d9e7ee"/>
    <path d="M52,650 Q240,515 445,625 Q675,495 908,615 L908,820 L52,820 Z" fill="#c79e65" stroke="{ink}" stroke-width="3.2"/>
    <path d="M52,780 L908,780 L908,1160 L52,1160 Z" fill="#6f8f54" stroke="{ink}" stroke-width="3.2"/>
    <!-- Meandering silver-blue brook -->
    <path d="M52,985 Q265,915 480,995 T908,955 L908,1160 L52,1160 Z" fill="#2c6b8c" stroke="{ink}" stroke-width="3.4"/>
    <path d="M100,1045 Q300,1010 520,1055 T860,1025" fill="none" stroke="#d8ecf5" stroke-width="3"/>
    <!-- White steed pacing calmly right -->
    <g transform="translate(445,735)">
      <path d="M-125,65 L-135,235 L-100,235 L-88,75 Z" fill="#e6e1d5" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-55,68 L-45,235 L-10,235 L-18,75 Z" fill="#f5f1e6" stroke="{ink}" stroke-width="3.6"/>
      <path d="M85,55 L118,225 L150,220 L118,55 Z" fill="#e6e1d5" stroke="{ink}" stroke-width="3.6"/>
      <path d="M125,45 L195,125 L172,152 L105,78 Z" fill="#f5f1e6" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-165,12 C-225,55 -235,145 -195,215 C-182,145 -172,95 -135,55 Z" fill="#f5f1e6" stroke="{ink}" stroke-width="3.4"/>
      <ellipse cx="0" cy="18" rx="160" ry="82" fill="#f5f1e6" stroke="{ink}" stroke-width="4.2"/>
      <!-- Graceful arched neck & head -->
      <path d="M98,-25 C128,-135 192,-185 245,-165 L252,-102 L192,-95 L145,25 Z" fill="#f5f1e6" stroke="{ink}" stroke-width="4"/>
      <circle cx="215" cy="-136" r="4.5" fill="{ink}"/>
      <!-- Lapis & fish-embroidered caparison -->
      <path d="M-95,-45 L88,-45 L105,75 L-110,75 Z" fill="#1e4d7a" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-95,-45 L88,-45 L105,75 L-110,75 Z" fill="url(#hatch45)" opacity="0.45"/>
      <ellipse cx="0" cy="15" rx="34" ry="14" fill="#d95238" stroke="{ink}" stroke-width="2.4"/>
      <polygon points="-30,15 -48,4 -48,26" fill="#d95238" stroke="{ink}" stroke-width="2.2"/>
    </g>
    <!-- Cavalier in steel plate & winged helm -->
    <g transform="translate(435,520)">
      <path d="M-55,-45 L58,-45 L75,125 L-65,125 Z" fill="#f2ead4" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-55,-45 L58,-45 L25,55 L-35,55 Z" fill="#2c7a6b" stroke="{ink}" stroke-width="3"/>
      <path d="M-20,120 L25,225 L-12,235 L-52,130 Z" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.6"/>
      <!-- Winged helm -->
      <ellipse cx="4" cy="-98" rx="42" ry="48" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.8"/>
      <path d="M-12,-112 C-65,-168 -105,-145 -85,-98 C-62,-108 -36,-98 -15,-92 Z" fill="#f5f1e6" stroke="{ink}" stroke-width="3"/>
      <path d="M22,-112 C75,-168 115,-145 95,-98 C72,-108 46,-98 25,-92 Z" fill="#f5f1e6" stroke="{ink}" stroke-width="3"/>
      <!-- Outstretched right arm bearing golden chalice -->
      <path d="M45,-15 L175,-28 L178,12 L48,25 Z" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.4"/>
    </g>
    {draw_chalice(655, 485, 1.05, ink)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("cups", "KNIGHT", "CAVALIER DE COVPES", "XII", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


def build_tarot_swords_12() -> str:
    ink = "#14191e"
    defs = common_defs("#edf1f4", "#d8e0e6", "#b8c4ce", ink, seed=27)
    # Full-plate lancer charging headlong against gale-bent trees and torn storm clouds, raised broadsword
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Storm-torn indigo-grey sky & slashing wind lines -->
    <rect x="52" y="52" width="{W-104}" height="820" fill="#7c96ab"/>
    <path d="M52,185 Q210,105 385,175 Q595,90 908,165 L908,420 Q650,350 420,415 Q200,360 52,425 Z" fill="#dce5ec" stroke="{ink}" stroke-width="3.2"/>
    <path d="M52,185 Q210,105 385,175 Q595,90 908,165 L908,420 Q650,350 420,415 Q200,360 52,425 Z" fill="url(#hatch135)" opacity="0.5"/>
    <!-- Slashing gale lines -->
    <path d="M90,280 L380,235 M560,210 L870,170 M110,485 L360,445 M610,435 L880,390" stroke="#1e2a34" stroke-width="3" stroke-dasharray="28 14" opacity="0.6"/>
    <!-- Gale-bent trees on left -->
    <path d="M125,885 Q175,765 245,675 Q195,775 155,885 Z" fill="#273d32" stroke="{ink}" stroke-width="3"/>
    <path d="M78,885 Q135,795 198,725 Q148,805 108,885 Z" fill="#1e3026" stroke="{ink}" stroke-width="2.8"/>
    <!-- Rocky windswept plain -->
    <path d="M52,860 Q320,825 600,875 T908,845 L908,1160 L52,1160 Z" fill="#4f5f6b" stroke="{ink}" stroke-width="3.6"/>
    <path d="M52,860 Q320,825 600,875 T908,845 L908,1160 L52,1160 Z" fill="url(#crossHatch)" opacity="0.6"/>
    <!-- Galloping white-grey warhorse charging LEFT at full stretch -->
    <g transform="translate(505,745)">
      <!-- Extended hind legs -->
      <path d="M125,25 L265,135 L240,165 L100,62 Z" fill="#ced6dc" stroke="{ink}" stroke-width="3.8"/>
      <path d="M140,-5 L285,55 L268,92 L120,32 Z" fill="#e6ecf0" stroke="{ink}" stroke-width="3.8"/>
      <!-- Extended forelegs -->
      <path d="M-115,25 L-265,115 L-245,148 L-95,62 Z" fill="#ced6dc" stroke="{ink}" stroke-width="3.8"/>
      <path d="M-125,-12 L-285,22 L-275,60 L-110,28 Z" fill="#e6ecf0" stroke="{ink}" stroke-width="3.8"/>
      <!-- Streaming wind-blown tail -->
      <path d="M165,-15 C245,-45 295,-15 315,28 C255,15 210,18 155,22 Z" fill="#e6ecf0" stroke="{ink}" stroke-width="3.4"/>
      <!-- Horse body -->
      <ellipse cx="10" cy="5" rx="168" ry="76" transform="rotate(8)" fill="#e6ecf0" stroke="{ink}" stroke-width="4.2"/>
      <!-- Straining neck & head facing left -->
      <path d="M-115,-25 C-165,-105 -225,-125 -275,-95 L-262,-35 L-202,-42 L-135,28 Z" fill="#e6ecf0" stroke="{ink}" stroke-width="4"/>
      <circle cx="-238" cy="-76" r="4.5" fill="{ink}"/>
      <!-- Crimson & steel saddlecloth -->
      <path d="M-75,-55 L95,-45 L112,68 L-92,58 Z" fill="#a82820" stroke="{ink}" stroke-width="3.6"/>
    </g>
    <!-- Leaning armored knight with billowing crimson cloak -->
    <g transform="translate(495,535)">
      <!-- Billowing crimson cloak streaming behind -->
      <path d="M15,-45 C135,-85 255,-65 325,-105 C285,-15 205,25 75,35 Z" fill="#a82820" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-65,-38 L55,-52 L72,115 L-72,118 Z" fill="url(#silverPlate)" stroke="{ink}" stroke-width="4"/>
      <!-- Visored steel helm -->
      <ellipse cx="-18" cy="-98" rx="44" ry="48" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.8"/>
      <line x1="-58" y1="-98" x2="-15" y2="-92" stroke="{ink}" stroke-width="5"/>
      <!-- Raised sword arm thrusting forward-up -->
      <path d="M-38,-22 L-135,-108 L-108,-138 L-10,-52 Z" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.6"/>
    </g>
    {draw_sword(368, 412, 345, -36, ink)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("swords", "KNIGHT", "CAVALIER D'ESPEES", "XII", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.45"/>
    """
    return wrap_html(body)


def build_tarot_pentacles_12() -> str:
    ink = "#1c150e"
    defs = common_defs("#f4e8ca", "#e4cf9f", "#c9aa6e", ink, seed=28)
    # Black-armored knight on heavy dark draft horse standing still at edge of plowed furrows, holding pentacle aloft
    furrows = []
    for i in range(7):
        y = 875 + i * 38
        furrows.append(f'<path d="M52,{y} Q300,{y-18} 580,{y+12} T908,{y-8}" fill="none" stroke="#3b2614" stroke-width="4.2"/>')
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Golden harvest sky & distant rolling hills -->
    <rect x="52" y="52" width="{W-104}" height="730" fill="#edd180"/>
    <rect x="52" y="52" width="{W-104}" height="300" fill="url(#horizHatch)" opacity="0.4"/>
    <path d="M52,720 Q285,615 540,705 T908,675 L908,860 L52,860 Z" fill="#6f8746" stroke="{ink}" stroke-width="3.4"/>
    <!-- Plowed earth furrows -->
    <rect x="52" y="845" width="{W-104}" height="315" fill="#7d532b" stroke="{ink}" stroke-width="3.6"/>
    {''.join(furrows)}
    <!-- Heavy black draft charger standing firmly still -->
    <g transform="translate(465,735)">
      <!-- Four sturdy planted legs with feathered fetlocks -->
      <rect x="-132" y="55" width="38" height="190" rx="8" fill="#23201e" stroke="{ink}" stroke-width="3.8"/>
      <rect x="-62" y="65" width="38" height="180" rx="8" fill="#302b28" stroke="{ink}" stroke-width="3.8"/>
      <rect x="75" y="58" width="38" height="188" rx="8" fill="#23201e" stroke="{ink}" stroke-width="3.8"/>
      <rect x="132" y="52" width="38" height="194" rx="8" fill="#302b28" stroke="{ink}" stroke-width="3.8"/>
      <!-- Heavy barrel & arched dark neck -->
      <ellipse cx="10" cy="18" rx="172" ry="92" fill="#2b2623" stroke="{ink}" stroke-width="4.4"/>
      <path d="M105,-25 C135,-125 188,-168 242,-148 L248,-82 L192,-76 L152,32 Z" fill="#2b2623" stroke="{ink}" stroke-width="4.2"/>
      <circle cx="215" cy="-118" r="4.5" fill="#e6c47a"/>
      <!-- Oak-leaf & gold caparison -->
      <path d="M-98,-48 L95,-48 L112,82 L-112,82 Z" fill="#2d5734" stroke="{ink}" stroke-width="3.6"/>
      <rect x="-85" y="-35" width="170" height="102" fill="none" stroke="#d8a236" stroke-width="3"/>
    </g>
    <!-- Black-armored knight with oak-sprig helm crest -->
    <g transform="translate(445,515)">
      <path d="M-58,-48 L62,-48 L78,125 L-68,125 Z" fill="#343230" stroke="{ink}" stroke-width="4"/>
      <path d="M-58,-48 L62,-48 L78,125 L-68,125 Z" fill="url(#hatch45)" opacity="0.5"/>
      <rect x="-32" y="118" width="44" height="125" rx="8" fill="#2b2927" stroke="{ink}" stroke-width="3.6"/>
      <!-- Helm with oak-leaf sprig -->
      <ellipse cx="4" cy="-98" rx="44" ry="50" fill="#3b3937" stroke="{ink}" stroke-width="3.8"/>
      <line x1="12" y1="-102" x2="46" y2="-98" stroke="#d8a236" stroke-width="4.5"/>
      <path d="M-12,-146 Q10,-195 36,-152 Q12,-160 -12,-146 Z" fill="#3e7838" stroke="{ink}" stroke-width="2.6"/>
      <!-- Steady outstretched arm holding radiant pentacle -->
      <path d="M48,-18 L175,-28 L178,16 L52,26 Z" fill="#343230" stroke="{ink}" stroke-width="3.6"/>
    </g>
    {draw_pentacle(670, 505, 76, ink)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("pentacles", "KNIGHT", "CAVALIER DE DENIERS", "XII", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


def build_tarot_wands_11() -> str:
    ink = "#1c140e"
    defs = common_defs("#f7ead0", "#ebd5a8", "#d2b076", ink, seed=29)
    # Youth in salamander-patterned tunic standing before stepped desert pyramids, examining tall sprouting staff
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Sunlit desert sky -->
    <rect x="52" y="52" width="{W-104}" height="740" fill="#f2d68a"/>
    <circle cx="220" cy="215" r="74" fill="#f7e6a8" stroke="{ink}" stroke-width="3"/>
    {sun_rays(220, 215, 82, 165, 20, "#c7681f", 2.4)}
    <!-- Stepped desert pyramids -->
    <polygon points="95,820 225,585 355,820" fill="#cf9548" stroke="{ink}" stroke-width="3.4"/>
    <polygon points="225,585 355,820 285,820" fill="#9c682a" stroke="{ink}" stroke-width="2.4"/>
    <polygon points="625,820 755,610 885,820" fill="#c48a3f" stroke="{ink}" stroke-width="3.4"/>
    <polygon points="755,610 885,820 815,820" fill="#8f5c22" stroke="{ink}" stroke-width="2.4"/>
    <!-- Desert floor -->
    <path d="M52,815 Q320,785 600,825 T908,805 L908,1160 L52,1160 Z" fill="#c98e42" stroke="{ink}" stroke-width="3.6"/>
    <path d="M52,815 Q320,785 600,825 T908,805 L908,1160 L52,1160 Z" fill="url(#stipple)" opacity="0.7"/>
    <!-- Standing Page of Wands (facing right toward his sprouting staff) -->
    <g transform="translate(425,680)">
      <!-- Crimson hose & Renaissance boots -->
      <path d="M-48,145 L-62,335 L-18,342 L-6,150 Z" fill="#a82c1c" stroke="{ink}" stroke-width="3.6"/>
      <path d="M18,145 L48,335 L92,332 L58,145 Z" fill="#a82c1c" stroke="{ink}" stroke-width="3.6"/>
      <!-- Saffron-gold tunic with salamander motifs -->
      <path d="M-78,-155 L75,-155 L105,155 L-98,155 Z" fill="#e6a628" stroke="{ink}" stroke-width="4"/>
      <path d="M-78,-155 L75,-155 L105,155 L-98,155 Z" fill="url(#hatch45)" opacity="0.4"/>
      <!-- Mini salamander heraldic emblem on tunic -->
      <path d="M-38,-25 C-15,-58 28,-58 42,-20 C52,12 18,45 -18,35" fill="none" stroke="#286634" stroke-width="11" stroke-linecap="round"/>
      <path d="M-38,-25 C-15,-58 28,-58 42,-20 C52,12 18,45 -18,35" fill="none" stroke="{ink}" stroke-width="2.4" stroke-linecap="round"/>
      <!-- Crimson shoulder cape -->
      <path d="M-82,-155 L78,-155 L-55,110 L-125,85 Z" fill="#b32a1b" stroke="{ink}" stroke-width="3.6"/>
      <!-- Youthful head & feathered Renaissance cap -->
      <circle cx="0" cy="-218" r="48" fill="#f0d0ac" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-54,-238 C-48,-295 45,-298 56,-238 Z" fill="#a82c1c" stroke="{ink}" stroke-width="3.4"/>
      <path d="M-18,-282 C-65,-345 -115,-325 -132,-278 C-92,-285 -52,-272 -12,-268 Z" fill="#e6a628" stroke="{ink}" stroke-width="2.8"/>
      <!-- Arms extended right holding tall sprouting staff -->
      <path d="M55,-115 L178,-62 L166,-22 L42,-68 Z" fill="#e6a628" stroke="{ink}" stroke-width="3.4"/>
      <path d="M45,-55 L176,-12 L168,26 L38,-12 Z" fill="#d4921e" stroke="{ink}" stroke-width="3.4"/>
    </g>
    {draw_wand(612, 1020, 650, -3, ink)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("wands", "PAGE", "VALET DE BASTONS", "XI", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


def build_tarot_cups_11() -> str:
    ink = "#181410"
    defs = common_defs("#f4ecd8", "#e6d8b9", "#cab690", ink, seed=30)
    # Page in lotus-patterned doublet & folded cap on shingle shore, gazing in wonder at a silver fish emerging from his chalice
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Pale coastal sky & tossing indigo sea behind -->
    <rect x="52" y="52" width="{W-104}" height="620" fill="#dceaf0"/>
    <path d="M52,650 Q165,610 280,655 T510,650 T740,655 T908,640 L908,870 L52,870 Z" fill="#215580" stroke="{ink}" stroke-width="3.4"/>
    <path d="M52,725 Q180,695 310,730 T580,725 T908,720 L908,870 L52,870 Z" fill="#2c7585" stroke="{ink}" stroke-width="3"/>
    <!-- Shingle shore -->
    <path d="M52,855 Q340,835 620,868 T908,848 L908,1160 L52,1160 Z" fill="#c9b48c" stroke="{ink}" stroke-width="3.6"/>
    <path d="M52,855 Q340,835 620,868 T908,848 L908,1160 L52,1160 Z" fill="url(#stipple)" opacity="0.75"/>
    <!-- Standing Page of Cups -->
    <g transform="translate(390,675)">
      <!-- Lapis hose -->
      <path d="M-42,145 L-56,340 L-12,345 L2,150 Z" fill="#1d4570" stroke="{ink}" stroke-width="3.6"/>
      <path d="M20,145 L46,340 L90,335 L58,145 Z" fill="#1d4570" stroke="{ink}" stroke-width="3.6"/>
      <!-- Lotus-patterned sky-blue doublet & crimson cape -->
      <path d="M-80,-152 L75,-152 L98,155 L-96,155 Z" fill="#467ba3" stroke="{ink}" stroke-width="4"/>
      <!-- Lotus medallions on doublet -->
      <circle cx="-22" cy="-55" r="22" fill="#e8c166" stroke="{ink}" stroke-width="2.2"/>
      <circle cx="32" cy="35" r="22" fill="#e8c166" stroke="{ink}" stroke-width="2.2"/>
      <circle cx="-30" cy="85" r="18" fill="#e8c166" stroke="{ink}" stroke-width="2.2"/>
      <!-- Vermilion flowing cape -->
      <path d="M-82,-150 L-20,-150 L-120,185 L-168,145 Z" fill="#b33528" stroke="{ink}" stroke-width="3.6"/>
      <!-- Head & folded Renaissance chaperon cap -->
      <circle cx="4" cy="-215" r="48" fill="#f2d6b6" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-52,-232 C-48,-295 48,-298 62,-235 L95,-252 L65,-205 Z" fill="#2c7a6b" stroke="{ink}" stroke-width="3.4"/>
      <path d="M-52,-232 C-98,-205 -115,-145 -88,-105 L-52,-145 Z" fill="#2c7a6b" stroke="{ink}" stroke-width="3.2"/>
      <!-- Outstretched arm holding chalice -->
      <path d="M58,-95 L228,-92 L226,-52 L54,-52 Z" fill="#467ba3" stroke="{ink}" stroke-width="3.6"/>
    </g>
    <!-- Golden chalice with leaping silver fish peeking out -->
    {draw_chalice(678, 595, 1.25, ink)}
    <g transform="translate(678,495)">
      <path d="M-12,42 C-24,-18 4,-68 38,-54 C52,-48 36,-12 22,12 C14,26 10,36 10,42 Z" fill="url(#silverPlate)" stroke="{ink}" stroke-width="3.4"/>
      <circle cx="22" cy="-38" r="4" fill="{ink}"/>
      <path d="M-14,-8 L-34,-26 L-24,8 Z" fill="#9eb5c4" stroke="{ink}" stroke-width="2.4"/>
    </g>
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("cups", "PAGE", "VALET DE COVPES", "XI", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


def build_tarot_swords_11() -> str:
    ink = "#14191e"
    defs = common_defs("#eef2f5", "#d8e0e7", "#b7c4cf", ink, seed=31)
    # Windswept crag, alert youth gripping upright broadsword with both hands, glancing back over shoulder, wheeling swallows
    swallows = []
    for bx, by, sc in [(185,225,1.0), (285,175,0.85), (695,205,1.05), (785,275,0.8), (610,155,0.75)]:
        swallows.append(f'<path d="M{bx-32*sc:.0f},{by} Q{bx-10*sc:.0f},{by-22*sc:.0f} {bx},{by} Q{bx+10*sc:.0f},{by-22*sc:.0f} {bx+32*sc:.0f},{by} Q{bx+10*sc:.0f},{by-8*sc:.0f} {bx},{by+10*sc:.0f} Q{bx-10*sc:.0f},{by-8*sc:.0f} {bx-32*sc:.0f},{by} Z" fill="{ink}"/>')
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Turbulent sky with racing cloud bands -->
    <rect x="52" y="52" width="{W-104}" height="770" fill="#b4c8d8"/>
    <path d="M52,320 Q240,255 460,335 T908,290 L908,520 Q620,465 380,535 T52,495 Z" fill="#e8eff4" stroke="{ink}" stroke-width="3"/>
    <rect x="52" y="52" width="{W-104}" height="420" fill="url(#hatch135)" opacity="0.38"/>
    {''.join(swallows)}
    <!-- High rocky crag -->
    <path d="M52,875 L235,775 L465,815 L715,765 L908,865 L908,1160 L52,1160 Z" fill="#5b6a75" stroke="{ink}" stroke-width="3.8"/>
    <path d="M52,875 L235,775 L465,815 L715,765 L908,865 L908,1160 L52,1160 Z" fill="url(#crossHatch)" opacity="0.65"/>
    <!-- Standing Page of Swords on crag -->
    <g transform="translate(465,675)">
      <!-- Wide braced stance -->
      <path d="M-45,135 L-115,335 L-68,342 L-2,145 Z" fill="#324657" stroke="{ink}" stroke-width="3.6"/>
      <path d="M25,135 L95,335 L142,328 L65,135 Z" fill="#324657" stroke="{ink}" stroke-width="3.6"/>
      <!-- Wind-whipped ochre-verdigris tunic -->
      <path d="M-76,-145 L72,-145 L108,148 L-102,148 Z" fill="#38685c" stroke="{ink}" stroke-width="4"/>
      <!-- Billowing ochre scarf/cloak -->
      <path d="M-72,-135 C-165,-125 -235,-75 -275,-15 C-195,-25 -125,-45 -68,-65 Z" fill="#c9952e" stroke="{ink}" stroke-width="3.4"/>
      <!-- Head glancing sharply left over shoulder -->
      <circle cx="-4" cy="-205" r="48" fill="#f0d4b6" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-54,-220 C-45,-275 42,-275 56,-215 C22,-235 -18,-238 -54,-220 Z" fill="#5e3a20" stroke="{ink}" stroke-width="3.2"/>
      <circle cx="-24" cy="-208" r="4" fill="{ink}"/>
      <!-- Both arms raised to right gripping tall sword hilt -->
      <path d="M45,-105 L165,-142 L176,-105 L52,-65 Z" fill="#38685c" stroke="{ink}" stroke-width="3.4"/>
      <path d="M35,-55 L162,-95 L172,-58 L42,-18 Z" fill="#2c5249" stroke="{ink}" stroke-width="3.4"/>
    </g>
    {draw_sword(645, 575, 405, 14, ink)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("swords", "PAGE", "VALET D'ESPEES", "XI", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.45"/>
    """
    return wrap_html(body)


def build_tarot_pentacles_11() -> str:
    ink = "#1c150e"
    defs = common_defs("#f5ead0", "#e6d2a6", "#cbb07c", ink, seed=32)
    # Green-cloaked scholar standing in a flowering meadow beside a tilled field, reverently studying a raised golden pentacle
    flowers = []
    for fx, fy, col in [(145,985,"#d43f2a"),(225,1035,"#f0c94a"),(315,965,"#f5f0e0"),(655,980,"#d43f2a"),(745,1035,"#f0c94a"),(815,955,"#f5f0e0")]:
        flowers.append(f'<g transform="translate({fx},{fy})"><circle r="11" fill="{col}" stroke="{ink}" stroke-width="2"/><circle r="4" fill="{ink}"/></g>')
    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    <!-- Warm gold sky & distant blue-green mountains -->
    <rect x="52" y="52" width="{W-104}" height="650" fill="#f0d990"/>
    <path d="M52,695 L245,535 L435,685 L685,520 L908,685 L908,820 L52,820 Z" fill="#5c7d6e" stroke="{ink}" stroke-width="3.2"/>
    <!-- Tilled field & flowering meadow -->
    <path d="M52,785 L908,785 L908,1160 L52,1160 Z" fill="#4c783c" stroke="{ink}" stroke-width="3.4"/>
    <path d="M52,785 L365,785 L285,915 L52,915 Z" fill="#82562d" stroke="{ink}" stroke-width="3"/>
    <path d="M52,825 L340,825 M52,865 L315,865" stroke="#422a14" stroke-width="3"/>
    {''.join(flowers)}
    <!-- Standing Page of Pentacles -->
    <g transform="translate(465,675)">
      <!-- Earth-ochre hose -->
      <path d="M-45,145 L-62,340 L-16,345 L0,150 Z" fill="#9c682b" stroke="{ink}" stroke-width="3.6"/>
      <path d="M18,145 L46,340 L92,335 L58,145 Z" fill="#9c682b" stroke="{ink}" stroke-width="3.6"/>
      <!-- Verdigris green scholar's tunic -->
      <path d="M-82,-152 L82,-152 L106,158 L-106,158 Z" fill="#2b6138" stroke="{ink}" stroke-width="4.2"/>
      <path d="M-82,-152 L82,-152 L106,158 L-106,158 Z" fill="url(#hatch45)" opacity="0.45"/>
      <!-- Gold-embroidered hem & crimson belt -->
      <rect x="-98" y="128" width="196" height="26" fill="url(#goldLeaf)" stroke="{ink}" stroke-width="2.8"/>
      <rect x="-86" y="15" width="172" height="22" fill="#a82c22" stroke="{ink}" stroke-width="2.8"/>
      <!-- Head & crimson Renaissance chaperon -->
      <circle cx="0" cy="-212" r="48" fill="#f0d2b0" stroke="{ink}" stroke-width="3.6"/>
      <path d="M-54,-232 C-48,-295 48,-295 54,-232 Z" fill="#a82c22" stroke="{ink}" stroke-width="3.4"/>
      <path d="M-54,-232 C-92,-195 -98,-140 -75,-105 L-46,-145 Z" fill="#a82c22" stroke="{ink}" stroke-width="3.2"/>
      <!-- Both hands raised reverently cradling a radiant golden pentacle -->
      <path d="M-65,-105 L-72,-235 L-35,-238 L-28,-108 Z" fill="#2b6138" stroke="{ink}" stroke-width="3.4"/>
      <path d="M65,-105 L72,-235 L35,-238 L28,-108 Z" fill="#2b6138" stroke="{ink}" stroke-width="3.4"/>
    </g>
    {draw_pentacle(465, 345, 92, ink)}
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    {tarot_frame("pentacles", "PAGE", "VALET DE DENIERS", "XI", ink)}
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


# ─────────────────────────────────────────────────────────────────────────────
# ARS GOETIA (12 LEMEGETON COPPERPLATE SEALS) — Varied Folio Architectures
# ─────────────────────────────────────────────────────────────────────────────

def goetia_ring_text(cx: float, cy: float, r: float, text: str, color: str, font_size: int = 24, path_id: str = "ringPath") -> str:
    return f"""
    <defs>
      <path id="{path_id}" d="M {cx - r},{cy} a {r},{r} 0 1,1 {2*r},0 a {r},{r} 0 1,1 {-2*r},0"/>
    </defs>
    <text font-family="Georgia, 'Times New Roman', serif" font-size="{font_size}" font-weight="bold" letter-spacing="6" fill="{color}">
      <textPath href="#{path_id}" startOffset="2%">{text}</textPath>
    </text>"""


def goetia_folio_plate(
    *,
    numeral: str,
    name: str,
    rank_latin: str,
    legions: str,
    planet_label: str,
    metal_grad: str,
    layout: str,
    bg_light: str,
    bg_mid: str,
    bg_dark: str,
    ink: str,
    accent: str,
    sigil_svg: str,
    emblem_svg: str,
    ring_inscription: str,
    seed: int,
) -> str:
    """
    Builds a 17th-century Lemegeton copperplate folio with 5 distinct plate architectures:
      - 'nocturnal_oct': Dark mezzotint nocturnal plate with octagonal metallic bezel
      - 'astrolabe': Aged parchment copperplate with calibrated degree-tick astrolabe ring
      - 'twin_pillar': Solomon's twin-pillar architectural folio frame
      - 'cartouche': Baroque scrolled cartouche & corner-rosette engraving
      - 'solar_regal': Imperial dark-obsidian & burnished-gold sunburst folio
    """
    defs = common_defs(bg_light, bg_mid, bg_dark, ink, seed=seed)
    cx, cy = 480, 565

    # Distinct outer folio frame per layout
    emblem_left = False
    cx, cy = 480, 565
    ring_r = 274
    plaque_y = 1045

    if layout == "nocturnal_oct":
        oct_pts = " ".join(f"{polar(cx, cy, 345, -90 + i*45)[0]:.1f},{polar(cx, cy, 345, -90 + i*45)[1]:.1f}" for i in range(8))
        oct_in = " ".join(f"{polar(cx, cy, 308, -90 + i*45)[0]:.1f},{polar(cx, cy, 308, -90 + i*45)[1]:.1f}" for i in range(8))
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" fill="none" stroke="url(#{metal_grad})" stroke-width="8"/>
        <rect x="40" y="40" width="{W-80}" height="{H-80}" fill="none" stroke="{accent}" stroke-width="2.5"/>
        <polygon points="{oct_pts}" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4"/>
        <polygon points="{oct_in}" fill="{bg_dark}" stroke="{ink}" stroke-width="3.2"/>
        <circle cx="{cx}" cy="{cy}" r="275" fill="none" stroke="url(#{metal_grad})" stroke-width="3.5"/>
        <circle cx="{cx}" cy="{cy}" r="236" fill="{bg_mid}" stroke="{accent}" stroke-width="2.5"/>
        <circle cx="{cx}" cy="{cy}" r="236" fill="url(#crossHatch)" opacity="0.45"/>
        """
        title_box = f"""
        <rect x="110" y="64" width="{W-220}" height="74" fill="{bg_dark}" stroke="url(#{metal_grad})" stroke-width="3.5"/>
        <text x="480" y="112" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="5" fill="{accent}">NO. {numeral} · {name}</text>
        """
        ring_r = 250
    elif layout == "celestial_astrolabe":
        # Light parchment exterior + diagonal brass alidade + DARK indigo celestial inner sphere + emblem on LEFT
        emblem_left = True
        ticks = []
        for i in range(72):
            ang = i * 5
            r1 = 312 if i % 6 == 0 else 324
            x1, y1 = polar(cx, cy, r1, ang)
            x2, y2 = polar(cx, cy, 336, ang)
            ticks.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{ink}" stroke-width="{2.4 if i%6==0 else 1.2}"/>')
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" fill="none" stroke="{ink}" stroke-width="6"/>
        <rect x="38" y="38" width="{W-76}" height="{H-76}" fill="none" stroke="{accent}" stroke-width="3"/>
        <!-- Diagonal celestial alidade bar -->
        <line x1="75" y1="220" x2="885" y2="910" stroke="url(#{metal_grad})" stroke-width="28" stroke-linecap="round"/>
        <line x1="75" y1="220" x2="885" y2="910" stroke="{ink}" stroke-width="3"/>
        <circle cx="{cx}" cy="{cy}" r="342" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4.2"/>
        <circle cx="{cx}" cy="{cy}" r="310" fill="{bg_light}" stroke="{ink}" stroke-width="3"/>
        {''.join(ticks)}
        <circle cx="{cx}" cy="{cy}" r="256" fill="#182a3e" stroke="{ink}" stroke-width="3.4"/>
        <circle cx="{cx}" cy="{cy}" r="236" fill="none" stroke="#c8d8e6" stroke-width="2"/>
        """
        title_box = f"""
        <path d="M135,66 L825,66 L795,134 L165,134 Z" fill="#182a3e" stroke="url(#{metal_grad})" stroke-width="3.5"/>
        <text x="480" y="112" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="5" fill="#e6eff5">SIGILLVM {name} · {numeral}</text>
        """
        ring_r = 274
    elif layout == "heraldic_shield":
        # Pointed Gothic-arch heraldic shield frame on parchment with deep slate-emerald field
        cy = 535
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" fill="none" stroke="{ink}" stroke-width="6"/>
        <path d="M56,160 L904,160 L904,450 L56,450 Z" fill="#233d38" opacity="0.18"/>
        <path d="M155,215 L805,215 L805,575 C805,745 635,855 480,895 C325,855 155,745 155,575 Z" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4.5"/>
        <path d="M188,248 L772,248 L772,565 C772,712 622,814 480,852 C338,814 188,712 188,565 Z" fill="#1b302c" stroke="{ink}" stroke-width="3.5"/>
        <circle cx="{cx}" cy="{cy}" r="244" fill="none" stroke="url(#{metal_grad})" stroke-width="3"/>
        """
        title_box = f"""
        <rect x="140" y="60" width="{W-280}" height="74" rx="8" fill="#1b302c" stroke="url(#{metal_grad})" stroke-width="3.8"/>
        <text x="480" y="108" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="5" fill="#f0e4cc">{numeral} · {name}</text>
        """
        ring_r = 258
    elif layout == "midnight_hexagram":
        # Deep midnight indigo folio with crisp bright ivory inner medallion
        emblem_left = True
        hex1 = " ".join(f"{polar(cx, cy, 345, -90 + i*120)[0]:.1f},{polar(cx, cy, 345, -90 + i*120)[1]:.1f}" for i in range(3))
        hex2 = " ".join(f"{polar(cx, cy, 345, 90 + i*120)[0]:.1f},{polar(cx, cy, 345, 90 + i*120)[1]:.1f}" for i in range(3))
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" fill="none" stroke="url(#{metal_grad})" stroke-width="7"/>
        <rect x="42" y="42" width="{W-84}" height="{H-84}" fill="none" stroke="{accent}" stroke-width="2.4"/>
        <polygon points="{hex1}" fill="none" stroke="url(#{metal_grad})" stroke-width="10"/>
        <polygon points="{hex2}" fill="none" stroke="url(#{metal_grad})" stroke-width="10"/>
        <circle cx="{cx}" cy="{cy}" r="296" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4"/>
        <circle cx="{cx}" cy="{cy}" r="258" fill="#f2ece0" stroke="{ink}" stroke-width="3.2"/>
        <circle cx="{cx}" cy="{cy}" r="218" fill="none" stroke="{accent}" stroke-width="2.2"/>
        """
        title_box = f"""
        <rect x="130" y="60" width="{W-260}" height="72" rx="32" fill="#f2ece0" stroke="{ink}" stroke-width="3.6"/>
        <text x="480" y="107" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="33" font-weight="bold" letter-spacing="4.5" fill="#162230">SIGILLVM {name} · {numeral}</text>
        """
        ring_r = 232
    elif layout == "woodland_arch":
        # Deep forest-copper folio with Gothic woodland arch & warm ivory inner medallion
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" fill="none" stroke="url(#{metal_grad})" stroke-width="8"/>
        <path d="M90,910 L90,390 C90,155 870,155 870,390 L870,910 Z" fill="#18261a" stroke="url(#{metal_grad})" stroke-width="7"/>
        <path d="M116,890 L116,400 C116,195 844,195 844,400 L844,890 Z" fill="none" stroke="#c78152" stroke-width="2.5"/>
        <circle cx="{cx}" cy="{cy}" r="290" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4"/>
        <circle cx="{cx}" cy="{cy}" r="252" fill="#efe3cc" stroke="{ink}" stroke-width="3.2"/>
        <circle cx="{cx}" cy="{cy}" r="216" fill="none" stroke="#8a3d1c" stroke-width="2.2"/>
        """
        title_box = f"""
        <rect x="165" y="54" width="{W-330}" height="70" rx="6" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="3.6"/>
        <text x="480" y="100" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="33" font-weight="bold" letter-spacing="5" fill="{ink}">{numeral} · {name}</text>
        """
        ring_r = 228
    elif layout == "oxblood_lozenge":
        # Deep oxblood-crimson grimoire binding with large pewter diamond lozenge & bright ivory inner lozenge
        emblem_left = True
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" fill="none" stroke="url(#{metal_grad})" stroke-width="8"/>
        <rect x="42" y="42" width="{W-84}" height="{H-84}" fill="none" stroke="#e2b494" stroke-width="2.4"/>
        <polygon points="{cx},{cy-355} {cx+355},{cy} {cx},{cy+355} {cx-355},{cy}" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4.5"/>
        <polygon points="{cx},{cy-310} {cx+310},{cy} {cx},{cy+310} {cx-310},{cy}" fill="#f3e6d6" stroke="{ink}" stroke-width="3.5"/>
        <circle cx="{cx}" cy="{cy}" r="212" fill="none" stroke="#8f2419" stroke-width="2.8"/>
        """
        title_box = f"""
        <polygon points="150,58 810,58 838,94 810,130 150,130 122,94" fill="#f3e6d6" stroke="url(#{metal_grad})" stroke-width="3.8"/>
        <text x="480" y="105" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="5" fill="#4a1410">{numeral} · {name}</text>
        """
        ring_r = 222
    elif layout == "fire_triangle":
        # Split-horizon volcanic-copper folio with giant upright alchemical Fire triangle framing the seal
        tri_out = f"{cx},185 845,865 115,865"
        tri_in = f"{cx},242 792,832 168,832"
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" fill="none" stroke="{ink}" stroke-width="6"/>
        <!-- Split horizon: parchment sky above, dark charred-umber below -->
        <rect x="42" y="565" width="{W-84}" height="673" fill="#291710"/>
        <polygon points="{tri_out}" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4.5"/>
        <polygon points="{tri_in}" fill="#f5e4d0" stroke="{ink}" stroke-width="3.5"/>
        <circle cx="{cx}" cy="{cy+48}" r="228" fill="none" stroke="#a63218" stroke-width="3"/>
        """
        title_box = f"""
        <rect x="135" y="56" width="{W-270}" height="72" fill="#291710" stroke="url(#{metal_grad})" stroke-width="3.8"/>
        <text x="480" y="103" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="33" font-weight="bold" letter-spacing="4.5" fill="#f5d8b8">{numeral} · {name} · HABORYM</text>
        """
        cy = 613
        ring_r = 236
    elif layout == "illuminated_folio":
        # Asymmetric illuminated manuscript folio: ornate vertical rose-copper band on LEFT, seal shifted RIGHT
        cx, cy = 568, 535
        emblem_left = True
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" fill="none" stroke="{ink}" stroke-width="6"/>
        <!-- Ornate Left Illuminated Marginalia Column -->
        <rect x="42" y="42" width="168" height="{H-84}" fill="#5c211b" stroke="{ink}" stroke-width="3.5"/>
        <rect x="54" y="54" width="144" height="{H-108}" fill="none" stroke="url(#{metal_grad})" stroke-width="3"/>
        <text x="126" y="460" text-anchor="middle" transform="rotate(-90 126 460)" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="8" fill="#f2d6c4">DVX GREMORY · LVI</text>
        <!-- Crescent-cradled seal shifted right -->
        <circle cx="{cx}" cy="{cy}" r="296" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4.2"/>
        <circle cx="{cx}" cy="{cy}" r="258" fill="{bg_light}" stroke="{ink}" stroke-width="3.2"/>
        <circle cx="{cx}" cy="{cy}" r="222" fill="{bg_mid}" stroke="{accent}" stroke-width="2.4"/>
        """
        title_box = f"""
        <rect x="236" y="62" width="664" height="72" rx="10" fill="#5c211b" stroke="url(#{metal_grad})" stroke-width="3.6"/>
        <text x="568" y="109" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="32" font-weight="bold" letter-spacing="4.5" fill="#f5e6df">{numeral} · {name}</text>
        """
        ring_r = 234
    elif layout == "twin_pillar":
        flutes = []
        for px in [76, 94, 112, W-112, W-94, W-76]:
            flutes.append(f'<line x1="{px}" y1="185" x2="{px}" y2="1085" stroke="{ink}" stroke-width="2.4" opacity="0.65"/>')
        frame = f"""
        <rect x="22" y="22" width="{W-44}" height="{H-44}" fill="none" stroke="{ink}" stroke-width="6"/>
        <rect x="56" y="175" width="76" height="920" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="3.8"/>
        <rect x="{W-132}" y="175" width="76" height="920" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="3.8"/>
        <rect x="44" y="148" width="100" height="32" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="3.4"/>
        <rect x="{W-144}" y="148" width="100" height="32" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="3.4"/>
        {''.join(flutes)}
        <path d="M132,205 Q480,105 {W-132},205" fill="none" stroke="{accent}" stroke-width="5"/>
        <circle cx="{cx}" cy="{cy}" r="298" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4.2"/>
        <circle cx="{cx}" cy="{cy}" r="264" fill="{bg_dark}" stroke="{ink}" stroke-width="3.2"/>
        <circle cx="{cx}" cy="{cy}" r="228" fill="{bg_mid}" stroke="{accent}" stroke-width="2.4"/>
        <circle cx="{cx}" cy="{cy}" r="228" fill="url(#hatch45)" opacity="0.35"/>
        """
        title_box = f"""
        <rect x="155" y="54" width="{W-310}" height="70" rx="6" fill="{bg_dark}" stroke="url(#{metal_grad})" stroke-width="3.6"/>
        <text x="480" y="100" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="33" font-weight="bold" letter-spacing="5" fill="{accent}">{numeral} · {name}</text>
        """
        ring_r = 250
    elif layout == "solar_regal":
        frame = f"""
        <rect x="22" y="22" width="{W-44}" height="{H-44}" fill="none" stroke="url(#{metal_grad})" stroke-width="8"/>
        <rect x="38" y="38" width="{W-76}" height="{H-76}" fill="none" stroke="{accent}" stroke-width="2.5"/>
        {sun_rays(cx, cy, 315, 425, 36, accent, 3.2)}
        <circle cx="{cx}" cy="{cy}" r="325" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4.5"/>
        <circle cx="{cx}" cy="{cy}" r="288" fill="#17120c" stroke="{ink}" stroke-width="3.5"/>
        <circle cx="{cx}" cy="{cy}" r="244" fill="#221910" stroke="url(#{metal_grad})" stroke-width="3"/>
        <circle cx="{cx}" cy="{cy}" r="244" fill="url(#crossHatch)" opacity="0.4"/>
        """
        title_box = f"""
        <polygon points="150,58 810,58 845,96 810,134 150,134 115,96" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="3.8"/>
        <text x="480" y="108" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="5.5" fill="{ink}">REX {name} · {numeral}</text>
        """
        ring_r = 262
    else:  # cartouche (used by goetia-agares)
        corners = []
        for kx, ky in [(82, 82), (W-82, 82), (82, H-82), (W-82, H-82)]:
            corners.append(f'<circle cx="{kx}" cy="{ky}" r="34" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="3"/><polygon points="{star_poly(kx,ky,22,9,6)}" fill="{bg_light}" stroke="{ink}" stroke-width="1.8"/>')
        frame = f"""
        <rect x="24" y="24" width="{W-48}" height="{H-48}" rx="12" fill="none" stroke="{ink}" stroke-width="6"/>
        <rect x="40" y="40" width="{W-80}" height="{H-80}" rx="8" fill="none" stroke="{accent}" stroke-width="3.5"/>
        {''.join(corners)}
        <circle cx="{cx}" cy="{cy}" r="332" fill="url(#{metal_grad})" stroke="{ink}" stroke-width="4.2"/>
        <circle cx="{cx}" cy="{cy}" r="296" fill="{bg_light}" stroke="{ink}" stroke-width="3.2"/>
        <circle cx="{cx}" cy="{cy}" r="252" fill="{bg_mid}" stroke="{accent}" stroke-width="2.6"/>
        <circle cx="{cx}" cy="{cy}" r="252" fill="url(#hatch135)" opacity="0.4"/>
        """
        title_box = f"""
        <rect x="160" y="54" width="{W-320}" height="74" rx="28" fill="{bg_light}" stroke="{ink}" stroke-width="3.8"/>
        <text x="480" y="102" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-weight="bold" letter-spacing="5" fill="{ink}">{numeral} · {name}</text>
        """

    dark_plaque = layout in ("nocturnal_oct", "twin_pillar", "solar_regal", "midnight_hexagram", "woodland_arch", "oxblood_lozenge", "fire_triangle")
    plaque_fill = "#181512" if dark_plaque else bg_light
    plaque_text = "#efe4ce" if dark_plaque else ink
    ring_color = "#efe4ce" if layout in ("nocturnal_oct", "twin_pillar", "solar_regal", "heraldic_shield") else ink

    plaque_cx = 568 if layout == "illuminated_folio" else 480
    plaque_w = 664 if layout == "illuminated_folio" else 690
    half_w = plaque_w // 2
    text_x = (-half_w + 195) if emblem_left else (-half_w + 32)
    emblem_x = (-half_w + 95) if emblem_left else (half_w - 115)

    body = f"""
    {defs}
    <rect width="{W}" height="{H}" fill="url(#paperBg)"/>
    {frame}
    {title_box}
    {goetia_ring_text(cx, cy, ring_r, ring_inscription, ring_color, 20, f"rp_{seed}")}
    <!-- Central Solomonic Sigil -->
    <g transform="translate({cx},{cy})" filter="url(#woodcutInk)">
      {sigil_svg}
    </g>
    <!-- Lower Heraldic / Daemonic Emblem Vignette & Marginalia -->
    <g transform="translate({plaque_cx},{plaque_y})">
      <rect x="{-half_w}" y="-128" width="{plaque_w}" height="195" rx="8" fill="{plaque_fill}" stroke="url(#{metal_grad})" stroke-width="4"/>
      <rect x="{-half_w+10}" y="-118" width="{plaque_w-20}" height="175" rx="4" fill="none" stroke="{accent}" stroke-width="1.8"/>
      <text x="{text_x}" y="-76" font-family="Georgia, 'Times New Roman', serif" font-size="22" font-weight="bold" letter-spacing="2.2" fill="{plaque_text}">{rank_latin}</text>
      <text x="{text_x}" y="-36" font-family="Georgia, 'Times New Roman', serif" font-size="19" letter-spacing="1.6" fill="{plaque_text}" opacity="0.9">{planet_label}</text>
      <text x="{text_x}" y="6" font-family="Georgia, 'Times New Roman', serif" font-size="19" letter-spacing="1.6" fill="{plaque_text}" opacity="0.9">LEGIONES: {legions}</text>
      <text x="{text_x}" y="42" font-family="Georgia, 'Times New Roman', serif" font-size="17" font-style="italic" fill="{plaque_text}" opacity="0.78">Lemegeton · Ars Goetia</text>
      <g transform="translate({emblem_x},-30)">
        <circle r="72" fill="{bg_mid}" stroke="url(#{metal_grad})" stroke-width="4"/>
        <circle r="62" fill="none" stroke="{ink}" stroke-width="1.8"/>
        {emblem_svg}
      </g>
    </g>
    <rect width="{W}" height="{H}" fill="url(#vignette)"/>
    <rect width="{W}" height="{H}" filter="url(#paperGrain)" opacity="0.5"/>
    """
    return wrap_html(body)


def sigil_node(x: float, y: float, r: float = 11, fill: str = "#f0d484", stroke: str = "#1a1410") -> str:
    return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}" stroke="{stroke}" stroke-width="3.5"/>'


# ── 12 Bespoke Ars Goetia Plate Builders ──────────────────────────────────────

def build_goetia_amon() -> str:
    # No. VII AMON — Grand Marquis, Moon/Silver, Wolf with serpent tail & flame breath
    sc = "#e2eaf2"
    sigil = f"""
      <path d="M-145,-110 L0,0 L145,-110 M0,-165 L0,155 M-125,85 C-65,25 65,25 125,85 M-95,-45 L95,-45 M-55,155 L55,155"
            fill="none" stroke="{sc}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M-145,-110 L-168,-75 M145,-110 L168,-75 M-125,85 L-145,125 M125,85 L145,125"
            fill="none" stroke="{sc}" stroke-width="8" stroke-linecap="round"/>
      {sigil_node(0, -165, 13, "#1a2230", sc)}{sigil_node(-145, -110, 11, "#1a2230", sc)}{sigil_node(145, -110, 11, "#1a2230", sc)}
      {sigil_node(0, 0, 14, "#d95628", sc)}
    """
    emblem = """
      <!-- Wolf head & flame breath + crescent -->
      <path d="M-42,18 L-28,-36 L-8,-14 L12,-36 L24,6 L48,18 L18,32 L-24,34 Z" fill="#9fb0c2" stroke="#10151c" stroke-width="3"/>
      <path d="M26,12 Q46,-8 58,12 Q44,24 26,18 Z" fill="#e6642c" stroke="#10151c" stroke-width="2"/>
      <circle cx="4" cy="-4" r="4" fill="#10151c"/>
      <path d="M-48,-28 A22,22 0 1,1 -26,-50 A16,16 0 1,0 -48,-28 Z" fill="#e2eaf2"/>
    """
    return goetia_folio_plate(
        numeral="VII", name="AMON", rank_latin="MARCHIO MAGNVS", legions="XL",
        planet_label="LVNA · ARGENTVM (SILVER)", metal_grad="silverPlate", layout="nocturnal_oct",
        bg_light="#263242", bg_mid="#1b2533", bg_dark="#101722", ink="#0d121a", accent="#d5e2f0",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· AMON · MARCHIO · LVNA · ARGENTVM · XL LEGIONES · LEMEGETON · ", seed=101,
    )


def build_goetia_seere() -> str:
    # No. LXX SEERE — Mighty Prince, Jupiter/Tin, Celestial Astrolabe with dark indigo sphere
    sc = "#e6eff5"
    sigil = f"""
      <path d="M-155,-45 Q0,-165 155,-45 M-135,55 Q0,165 135,55 M0,-155 L0,155 M-155,-45 L135,55 M155,-45 L-135,55"
            fill="none" stroke="{sc}" stroke-width="10.5" stroke-linecap="round"/>
      <polygon points="0,-62 52,0 0,62 -52,0" fill="none" stroke="#e4b24e" stroke-width="6.5"/>
      {sigil_node(-155, -45, 12, "#182a3e", sc)}{sigil_node(155, -45, 12, "#182a3e", sc)}
      {sigil_node(0, -155, 12, "#182a3e", sc)}{sigil_node(0, 155, 12, "#182a3e", sc)}
    """
    emblem = """
      <!-- Winged steed silhouette -->
      <path d="M-42,26 C-34,-8 12,-14 38,-28 L48,-12 L24,6 L38,34 L12,24 L-12,34 L-26,18 Z" fill="#465a6e" stroke="#181c20" stroke-width="2.6"/>
      <path d="M-12,-4 C-42,-48 -6,-56 14,-22 C-2,-18 -6,-10 -12,-4 Z" fill="#e6edf2" stroke="#181c20" stroke-width="2.4"/>
    """
    return goetia_folio_plate(
        numeral="LXX", name="SEERE", rank_latin="PRINCEPS POTENS", legions="XXVI",
        planet_label="IVPITER · STANNVM (TIN)", metal_grad="tinPlate", layout="celestial_astrolabe",
        bg_light="#f2ead8", bg_mid="#e4d6bc", bg_dark="#cbb999", ink="#1a1f24", accent="#35526e",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· SEERE · PRINCEPS · IVPITER · STANNVM · XXVI LEGIONES · CLAVICVLA · ", seed=102,
    )


def build_marchosias() -> str:
    # No. XXXV MARCHOSIAS — Great Marquis, Moon/Silver, Griffin-winged wolf with serpent tail
    sc = "#eef2f6"
    sigil = f"""
      <path d="M-135,-135 L135,135 M135,-135 L-135,135 M-160,0 L160,0 M0,-165 L0,165"
            fill="none" stroke="{sc}" stroke-width="9.5" stroke-linecap="round"/>
      <path d="M-135,-135 L-65,-135 M135,-135 L135,-65 M-135,135 L-135,65 M135,135 L65,135"
            fill="none" stroke="#d95830" stroke-width="8.5" stroke-linecap="round"/>
      <circle cx="0" cy="0" r="56" fill="none" stroke="{sc}" stroke-width="7"/>
      {sigil_node(0, -165, 11, "#1e1a18", sc)}{sigil_node(0, 165, 11, "#1e1a18", sc)}
      {sigil_node(-160, 0, 11, "#1e1a18", sc)}{sigil_node(160, 0, 11, "#1e1a18", sc)}
    """
    emblem = """
      <!-- Griffin-winged wolf + 7-pointed star -->
      <path d="M-38,26 L-24,-18 L8,-26 L36,-10 L26,28 Z" fill="#9ea8b2" stroke="#121010" stroke-width="2.8"/>
      <path d="M-10,-16 C-46,-54 -14,-56 12,-28 Z" fill="#d95830" stroke="#121010" stroke-width="2.2"/>
      <polygon points="0,-54 6,-40 20,-42 10,-32 18,-18 0,-26 -18,-18 -10,-32 -20,-42 -6,-40" fill="#eef2f6" transform="translate(26,-8) scale(0.55)"/>
    """
    return goetia_folio_plate(
        numeral="XXXV", name="MARCHOSIAS", rank_latin="MARCHIO MAGNVS", legions="XXX",
        planet_label="LVNA · ARGENTVM (SILVER)", metal_grad="silverPlate", layout="twin_pillar",
        bg_light="#2c282a", bg_mid="#1f1c1e", bg_dark="#131012", ink="#0d0b0c", accent="#e3eaf0",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· MARCHOSIAS · MARCHIO · LVNA · XXX LEGIONES · SEPTIMVS THRONVS · ", seed=103,
    )


def build_orobas() -> str:
    # No. LV OROBAS — Great Prince, Jupiter/Tin, Heraldic Shield with slate-emerald inner field
    sc = "#f0e4cc"
    sigil = f"""
      <path d="M0,-165 L0,165 M-115,-95 C-115,-25 115,-25 115,-95 M-135,25 L135,25 M-95,125 L0,25 L95,125"
            fill="none" stroke="{sc}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M-65,-165 L65,-165 M-45,165 L45,165" fill="none" stroke="#e4b452" stroke-width="8" stroke-linecap="round"/>
      {sigil_node(-115, -95, 12, "#1b302c", sc)}{sigil_node(115, -95, 12, "#1b302c", sc)}
      {sigil_node(-95, 125, 12, "#1b302c", sc)}{sigil_node(95, 125, 12, "#1b302c", sc)}
    """
    emblem = """
      <!-- Noble stallion head & laurel -->
      <path d="M-26,38 C-28,-8 -4,-44 32,-38 L42,-10 L14,-4 L18,38 Z" fill="#6b5138" stroke="#1a1410" stroke-width="2.8"/>
      <circle cx="20" cy="-22" r="3.5" fill="#f2e6cc"/>
      <path d="M-46,24 Q-52,-18 -24,-42" fill="none" stroke="#2d6e44" stroke-width="5" stroke-linecap="round"/>
    """
    return goetia_folio_plate(
        numeral="LV", name="OROBAS", rank_latin="PRINCEPS MAGNVS", legions="XX",
        planet_label="IVPITER · STANNVM (TIN)", metal_grad="tinPlate", layout="heraldic_shield",
        bg_light="#f5ebd6", bg_mid="#e6d6b8", bg_dark="#c9b48e", ink="#1b1612", accent="#2c536e",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· OROBAS · PRINCEPS · FIDELIS · IVPITER · XX LEGIONES · VERITAS · ", seed=104,
    )


def build_goetia_agares() -> str:
    # No. II AGARES — Great Duke, Venus/Copper, Crocodile & perched goshawk
    sc = "#18241d"
    sigil = f"""
      <path d="M-150,-85 L150,-85 M-95,-145 L-95,135 M95,-145 L95,135 M-95,15 C-35,95 35,95 95,15 M-145,115 Q0,175 145,115"
            fill="none" stroke="{sc}" stroke-width="10.5" stroke-linecap="round"/>
      <circle cx="0" cy="-85" r="34" fill="none" stroke="#9e4722" stroke-width="7"/>
      {sigil_node(-150, -85, 12, "#d8e6dc", sc)}{sigil_node(150, -85, 12, "#d8e6dc", sc)}
      {sigil_node(-95, -145, 11, "#d8e6dc", sc)}{sigil_node(95, -145, 11, "#d8e6dc", sc)}
    """
    emblem = """
      <!-- Crocodile below & perched goshawk above -->
      <path d="M-52,26 Q0,10 52,26 L44,38 Q0,30 -44,38 Z" fill="#2d6644" stroke="#121c16" stroke-width="2.6"/>
      <path d="M-12,12 L0,-34 L22,-22 L12,12 Z" fill="#9e4722" stroke="#121c16" stroke-width="2.6"/>
      <path d="M0,-22 L-28,-38 L-10,-6 Z" fill="#c77646" stroke="#121c16" stroke-width="2.2"/>
    """
    return goetia_folio_plate(
        numeral="II", name="AGARES", rank_latin="DVX MAGNVS", legions="XXXI",
        planet_label="VENVS · CVPRVM (COPPER)", metal_grad="copperPlate", layout="cartouche",
        bg_light="#e3ece4", bg_mid="#cadbd0", bg_dark="#a4beae", ink="#16211a", accent="#9e4722",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· AGARES · DVX · VENVS · CVPRVM · XXXI LEGIONES · LINGVAE · ", seed=105,
    )


def build_goetia_vassago() -> str:
    # No. III VASSAGO — Mighty Prince, Jupiter/Tin, Divining eye & hexagram
    sc = "#18222e"
    sigil = f"""
      <polygon points="0,-165 142,82 -142,82" fill="none" stroke="{sc}" stroke-width="9"/>
      <polygon points="0,165 142,-82 -142,-82" fill="none" stroke="#315c82" stroke-width="7.5"/>
      <path d="M0,-165 L0,165 M-142,0 L142,0" fill="none" stroke="{sc}" stroke-width="6.5"/>
      {sigil_node(0, 0, 18, "#d4a438", sc)}{sigil_node(0, -165, 11, "#e8edf2", sc)}{sigil_node(0, 165, 11, "#e8edf2", sc)}
    """
    emblem = """
      <!-- Divining eye & compass star -->
      <path d="M-48,0 Q0,-36 48,0 Q0,36 -48,0 Z" fill="#f0f4f7" stroke="#16202b" stroke-width="3"/>
      <circle cx="0" cy="0" r="16" fill="#2c5c85" stroke="#16202b" stroke-width="2.4"/>
      <circle cx="0" cy="0" r="6" fill="#16202b"/>
    """
    return goetia_folio_plate(
        numeral="III", name="VASSAGO", rank_latin="PRINCEPS BONVS", legions="XXVI",
        planet_label="IVPITER · STANNVM (TIN)", metal_grad="tinPlate", layout="midnight_hexagram",
        bg_light="#22364d", bg_mid="#162638", bg_dark="#0d1824", ink="#121a24", accent="#8fb2d1",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· VASSAGO · PRINCEPS · IVPITER · PRAETERITA ET FVTVRA · XXVI · ", seed=106,
    )


def build_goetia_barbatos() -> str:
    # No. VIII BARBATOS — Great Duke, Venus/Copper, Stag antler & woodland hunting horn
    sc = "#1e1710"
    sigil = f"""
      <path d="M-125,-145 Q-65,-45 0,-45 Q65,-45 125,-145 M0,-45 L0,155 M-145,45 L145,45 M-85,155 Q0,85 85,155"
            fill="none" stroke="{sc}" stroke-width="11" stroke-linecap="round"/>
      <path d="M-85,-95 L-135,-65 M85,-95 L135,-65 M-145,45 L-115,15 M145,45 L115,15"
            fill="none" stroke="#8a3f1d" stroke-width="7.5" stroke-linecap="round"/>
      {sigil_node(-125, -145, 12, "#e8dcc4", sc)}{sigil_node(125, -145, 12, "#e8dcc4", sc)}
      {sigil_node(0, -45, 13, "#b86238", sc)}
    """
    emblem = """
      <!-- Hunting horn & stag antlers -->
      <path d="M-36,12 C-24,42 28,42 42,4 L24,-4 C16,20 -16,20 -24,4 Z" fill="url(#copperPlate)" stroke="#1a120c" stroke-width="2.6"/>
      <path d="M-12,-4 L-34,-42 M-22,-22 L-42,-18 M12,-4 L34,-42 M22,-22 L42,-18" stroke="#1a120c" stroke-width="4" stroke-linecap="round"/>
    """
    return goetia_folio_plate(
        numeral="VIII", name="BARBATOS", rank_latin="DVX MAGNVS", legions="XXX",
        planet_label="VENVS · CVPRVM (COPPER)", metal_grad="copperPlate", layout="woodland_arch",
        bg_light="#2b3d2d", bg_mid="#1f2e21", bg_dark="#131e15", ink="#14120d", accent="#d89262",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· BARBATOS · DVX · VENVS · CVPRVM · CANTVS AVIVM · XXX LEGIONES · ", seed=107,
    )


def build_sitri() -> str:
    # No. XII SITRI — Great Prince, Jupiter/Tin, Leopard head & griffin wings
    sc = "#221210"
    sigil = f"""
      <polygon points="0,-162 152,0 0,162 -152,0" fill="none" stroke="{sc}" stroke-width="10"/>
      <path d="M-95,-95 L95,-95 L-95,95 L95,95" fill="none" stroke="#99261b" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="0" cy="0" r="42" fill="none" stroke="{sc}" stroke-width="7"/>
      {sigil_node(0, -162, 12, "#f0d8c8", sc)}{sigil_node(0, 162, 12, "#f0d8c8", sc)}
      {sigil_node(-152, 0, 12, "#f0d8c8", sc)}{sigil_node(152, 0, 12, "#f0d8c8", sc)}
    """
    emblem = """
      <!-- Leopard head with griffin wings -->
      <path d="M-18,-6 C-52,-42 -58,8 -24,18 Z M18,-6 C52,-42 58,8 24,18 Z" fill="#b83828" stroke="#1a0e0c" stroke-width="2.4"/>
      <circle cx="0" cy="4" r="24" fill="#d9a44a" stroke="#1a0e0c" stroke-width="2.8"/>
      <circle cx="-8" cy="-2" r="3.5" fill="#1a0e0c"/><circle cx="8" cy="-2" r="3.5" fill="#1a0e0c"/>
      <polygon points="-20,-16 -14,-32 -4,-18" fill="#d9a44a" stroke="#1a0e0c" stroke-width="2"/>
      <polygon points="20,-16 14,-32 4,-18" fill="#d9a44a" stroke="#1a0e0c" stroke-width="2"/>
    """
    return goetia_folio_plate(
        numeral="XII", name="SITRI", rank_latin="PRINCEPS MAGNVS", legions="LX",
        planet_label="IVPITER · STANNVM (TIN)", metal_grad="tinPlate", layout="oxblood_lozenge",
        bg_light="#54201c", bg_mid="#3d1512", bg_dark="#260c0a", ink="#1c0d0b", accent="#e3b698",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· SITRI · PRINCEPS · IVPITER · STANNVM · LX LEGIONES · ARCANA · ", seed=108,
    )


def build_purson() -> str:
    # No. XX PURSON — Great King, Sun/Gold, Lion-headed figure with serpent & heralding trumpets
    sc = "#f2cf74"
    sigil = f"""
      <circle cx="0" cy="0" r="88" fill="none" stroke="{sc}" stroke-width="10"/>
      <path d="M0,-170 L0,170 M-165,0 L165,0 M-115,-115 L-62,-62 M115,-115 L62,-62 M-115,115 L-62,62 M115,115 L62,62"
            fill="none" stroke="{sc}" stroke-width="9.5" stroke-linecap="round"/>
      <path d="M-55,-170 L55,-170 M-75,140 L75,140" fill="none" stroke="#d95826" stroke-width="8" stroke-linecap="round"/>
      {sigil_node(0, 0, 18, "#d95826", sc)}{sigil_node(-165, 0, 12, "#1c150c", sc)}{sigil_node(165, 0, 12, "#1c150c", sc)}
    """
    emblem = f"""
      <!-- Heraldic Solar Lion Mane, Coiled Serpent & Crossed Trumpets -->
      <line x1="-48" y1="36" x2="48" y2="-36" stroke="#f2cf74" stroke-width="4.5"/>
      <polygon points="48,-36 36,-42 44,-24" fill="#f2cf74"/>
      <line x1="48" y1="36" x2="-48" y2="-36" stroke="#f2cf74" stroke-width="4.5"/>
      <polygon points="-48,-36 -36,-42 -44,-24" fill="#f2cf74"/>
      <polygon points="{star_poly(0,0,40,26,14)}" fill="url(#goldLeaf)" stroke="#140e08" stroke-width="2.6"/>
      <circle cx="0" cy="0" r="22" fill="#d49328" stroke="#140e08" stroke-width="2.6"/>
      <path d="M-10,-6 L-3,-2 L-10,2 M10,-6 L3,-2 L10,2 M0,-2 L0,8 M-8,12 L0,8 L8,12" fill="none" stroke="#140e08" stroke-width="2.6" stroke-linecap="round"/>
    """
    return goetia_folio_plate(
        numeral="XX", name="PURSON", rank_latin="REX MAGNVS", legions="XXII",
        planet_label="SOL · AVRVM (GOLD)", metal_grad="goldLeaf", layout="solar_regal",
        bg_light="#2b2116", bg_mid="#1f170f", bg_dark="#120d08", ink="#0d0905", accent="#f0cb6c",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· PVRSON · REX · SOL · AVRVM · XXII LEGIONES · CORONA SOLIS · ", seed=109,
    )


def build_aim() -> str:
    # No. XXIII AIM / HABORYM — Great Duke, Venus/Copper, Three-headed emblem & blazing firebrand
    sc = "#21120c"
    sigil = f"""
      <path d="M0,-168 L0,160 M-135,-85 L0,-168 L135,-85 M-135,-85 L-135,75 L135,75 L135,-85 M-85,160 L85,160"
            fill="none" stroke="{sc}" stroke-width="10.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M-75,-15 L0,-95 L75,-15" fill="none" stroke="#b83418" stroke-width="8.5" stroke-linecap="round"/>
      {sigil_node(0, -168, 12, "#f5d8b8", sc)}{sigil_node(-135, -85, 11, "#f5d8b8", sc)}{sigil_node(135, -85, 11, "#f5d8b8", sc)}
      {sigil_node(0, 75, 13, "#b83418", sc)}
    """
    emblem = """
      <!-- Blazing Firebrand & Twin Stars -->
      <rect x="-8" y="4" width="16" height="44" fill="#6b341a" stroke="#1a0e08" stroke-width="2.6"/>
      <path d="M0,-48 C28,-22 24,8 0,14 C-24,8 -28,-22 0,-48 Z" fill="#d94a1e" stroke="#1a0e08" stroke-width="2.6"/>
      <path d="M0,-28 C12,-14 10,4 0,8 C-10,4 -12,-14 0,-28 Z" fill="#f5cc58"/>
      <circle cx="-36" cy="-24" r="7" fill="#f5cc58" stroke="#1a0e08" stroke-width="1.8"/>
      <circle cx="36" cy="-24" r="7" fill="#f5cc58" stroke="#1a0e08" stroke-width="1.8"/>
    """
    return goetia_folio_plate(
        numeral="XXIII", name="AIM", rank_latin="DVX MAGNVS (HABORYM)", legions="XXVI",
        planet_label="VENVS · CVPRVM (COPPER)", metal_grad="copperPlate", layout="fire_triangle",
        bg_light="#f2dfd0", bg_mid="#e2c2a8", bg_dark="#c79b79", ink="#21120c", accent="#d96b38",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· AIM · HABORYM · DVX · VENVS · IGNIS · XXVI LEGIONES · ", seed=110,
    )


def build_gaap() -> str:
    # No. XXXIII GAAP — Great President & Prince, Mercury/Jupiter, Caduceus & four crowns
    sc = "#e2ebf2"
    sigil = f"""
      <path d="M0,-165 L0,165 M-110,-120 C-170,-40 -40,40 -110,120 M110,-120 C170,-40 40,40 110,120 M-145,0 L145,0"
            fill="none" stroke="{sc}" stroke-width="10" stroke-linecap="round"/>
      <circle cx="0" cy="-72" r="36" fill="none" stroke="#d4a63c" stroke-width="6.5"/>
      <circle cx="0" cy="72" r="36" fill="none" stroke="#d4a63c" stroke-width="6.5"/>
      {sigil_node(0, -165, 12, "#1c242b", sc)}{sigil_node(0, 165, 12, "#1c242b", sc)}
      {sigil_node(-145, 0, 11, "#1c242b", sc)}{sigil_node(145, 0, 11, "#1c242b", sc)}
    """
    emblem = """
      <!-- Armillary sphere & caduceus staff -->
      <circle cx="0" cy="0" r="38" fill="none" stroke="#d4a63c" stroke-width="3.5"/>
      <ellipse cx="0" cy="0" rx="38" ry="15" transform="rotate(-28)" fill="none" stroke="#e2ebf2" stroke-width="2.6"/>
      <ellipse cx="0" cy="0" rx="38" ry="15" transform="rotate(28)" fill="none" stroke="#e2ebf2" stroke-width="2.6"/>
      <line x1="0" y1="-48" x2="0" y2="48" stroke="#d4a63c" stroke-width="4.5"/>
    """
    return goetia_folio_plate(
        numeral="XXXIII", name="GAAP", rank_latin="PRAESES ET PRINCEPS", legions="LXVI",
        planet_label="MERCVRIVS · HYDRARGYRVM", metal_grad="silverPlate", layout="nocturnal_oct",
        bg_light="#2a333c", bg_mid="#1e262e", bg_dark="#12181e", ink="#0d1216", accent="#dce6ef",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· GAAP · PRAESES · PRINCEPS · MERCVRIVS · LXVI LEGIONES · ", seed=111,
    )


def build_gremory() -> str:
    # No. LVI GREMORY — Strong Duke, Venus/Copper, Ducal coronet & camel vignette
    sc = "#241412"
    sigil = f"""
      <path d="M-125,-125 C-125,45 125,45 125,-125 M0,-162 L0,158 M-135,82 L135,82 M-85,158 L0,82 L85,158"
            fill="none" stroke="{sc}" stroke-width="10.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M-55,-110 A55,55 0 1,0 55,-110" fill="none" stroke="#a83b28" stroke-width="7.5" stroke-linecap="round"/>
      {sigil_node(-125, -125, 12, "#f5e3da", sc)}{sigil_node(125, -125, 12, "#f5e3da", sc)}
      {sigil_node(0, -162, 12, "#f5e3da", sc)}{sigil_node(-135, 82, 11, "#f5e3da", sc)}{sigil_node(135, 82, 11, "#f5e3da", sc)}
    """
    emblem = """
      <!-- Ducal Coronet & Crescent -->
      <path d="M-38,24 L-32,-18 L-12,4 L0,-26 L12,4 L32,-18 L38,24 Z" fill="url(#copperPlate)" stroke="#1e100e" stroke-width="2.8"/>
      <rect x="-40" y="18" width="80" height="14" rx="3" fill="#a83b28" stroke="#1e100e" stroke-width="2.4"/>
      <circle cx="-32" cy="-22" r="5" fill="#f5d578" stroke="#1e100e" stroke-width="1.6"/>
      <circle cx="0" cy="-30" r="6" fill="#f5d578" stroke="#1e100e" stroke-width="1.6"/>
      <circle cx="32" cy="-22" r="5" fill="#f5d578" stroke="#1e100e" stroke-width="1.6"/>
    """
    return goetia_folio_plate(
        numeral="LVI", name="GREMORY", rank_latin="DVX FORTIS (GOMORY)", legions="XXVI",
        planet_label="VENVS · CVPRVM (COPPER)", metal_grad="copperPlate", layout="illuminated_folio",
        bg_light="#f5e6df", bg_mid="#e6cdc2", bg_dark="#caa899", ink="#241412", accent="#9e3826",
        sigil_svg=sigil, emblem_svg=emblem,
        ring_inscription="· GREMORY · DVX · VENVS · CVPRVM · THESAVRI · XXVI LEGIONES · ", seed=112,
    )


BUILDERS = {
    # 12 Tarot Minor Arcana Court Cards
    "tarot-cups-14": build_tarot_cups_14,
    "tarot-pentacles-13": build_tarot_pentacles_13,
    "tarot-swords-13": build_tarot_swords_13,
    "tarot-wands-14": build_tarot_wands_14,
    "tarot-wands-12": build_tarot_wands_12,
    "tarot-cups-12": build_tarot_cups_12,
    "tarot-swords-12": build_tarot_swords_12,
    "tarot-pentacles-12": build_tarot_pentacles_12,
    "tarot-wands-11": build_tarot_wands_11,
    "tarot-cups-11": build_tarot_cups_11,
    "tarot-swords-11": build_tarot_swords_11,
    "tarot-pentacles-11": build_tarot_pentacles_11,
    # 12 Ars Goetia Seals
    "goetia-amon": build_goetia_amon,
    "goetia-seere": build_goetia_seere,
    "marchosias": build_marchosias,
    "orobas": build_orobas,
    "goetia-agares": build_goetia_agares,
    "goetia-vassago": build_goetia_vassago,
    "goetia-barbatos": build_goetia_barbatos,
    "sitri": build_sitri,
    "purson": build_purson,
    "aim": build_aim,
    "gaap": build_gaap,
    "gremory": build_gremory,
}


# ─────────────────────────────────────────────────────────────────────────────
# Rendering, Metrics, Manifest & Quantized Contact Sheet
# ─────────────────────────────────────────────────────────────────────────────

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
        gray = im.convert("L")
        std = round(ImageStat.Stat(gray).stddev[0], 2)
        hist = gray.histogram()
        total = sum(hist) or 1

        def pct(q: float) -> int:
            acc = 0
            target = total * q
            for i, c in enumerate(hist):
                acc += c
                if acc >= target:
                    return i
            return 255

        p05, p95 = pct(0.05), pct(0.95)
        dh = compute_dhash(gray)
    return {
        "w": w, "h": h, "bytes": size_bytes, "kb": round(size_bytes / 1024.0, 1),
        "std": std, "p05": p05, "p95": p95, "spread": p95 - p05, "dhash": dh,
    }


def render_one(cid: str, tmpdir: Path) -> tuple[str, dict]:
    html_str = BUILDERS[cid]()
    html_path = tmpdir / f"{cid}.html"
    png_path = tmpdir / f"{cid}.png"
    out_webp = CARDS_DIR / f"{cid}.webp"
    thumb_path = THUMBS_DIR / f"{cid}.webp"
    thumb_bytes = thumb_path.stat().st_size if thumb_path.exists() else 0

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
        im = im.filter(ImageFilter.UnsharpMask(radius=0.8, percent=55, threshold=2))
        chosen = False
        for q in (88, 84, 80, 76, 72, 68, 64, 60, 56, 52):
            im.save(out_webp, "WEBP", quality=q, method=6)
            sz = out_webp.stat().st_size
            if sz <= 55 * 1024:
                chosen = True
                # If below thumb_bytes, bump quality up toward 95 while staying <= 55 KB
                if sz <= thumb_bytes:
                    for q_up in (92, 95, 98):
                        im.save(out_webp, "WEBP", quality=q_up, method=6)
                        if out_webp.stat().st_size > thumb_bytes and out_webp.stat().st_size <= 55 * 1024:
                            break
                break
        if not chosen:
            im.save(out_webp, "WEBP", quality=48, method=6)
    return cid, compute_metrics(out_webp)


def write_fix_manifest() -> None:
    FIX_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    out = {}
    for cid in sorted(CARD_META.keys()):
        meta = CARD_META[cid]
        out[cid] = {
            "v": 4,
            "file": f"img/cards/{cid}.webp",
            "title": meta["title"],
            "artist": meta["artist"],
            "license": "CC BY-SA 4.0 (Original Project Plate)",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "thumb": f"img/thumbs/{cid}.webp",
        }
    FIX_MANIFEST_PATH.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def build_contact_sheet(ids: list[str]) -> Path:
    """Build 6x4 contact sheet from final .webp plates and quantize to 256-color PNG strictly < 1 MB."""
    cols, rows = 6, 4
    tw, th = 220, 293
    label_h = 22
    pad = 8
    sheet_w = cols * (tw + pad) + pad
    sheet_h = rows * (th + label_h + pad) + pad
    sheet = Image.new("RGB", (sheet_w, sheet_h), (18, 16, 15))
    draw = ImageDraw.Draw(sheet)
    for idx, cid in enumerate(ids):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = pad + r * (th + label_h + pad)
        with Image.open(CARDS_DIR / f"{cid}.webp") as im:
            tile = im.convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(tile, (x, y))
        draw.text((x + 4, y + th + 4), cid, fill=(235, 228, 212))

    # Quantize to 256-color adaptive palette PNG for crisp archival preview < 1 MB
    q_sheet = sheet.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
    q_sheet.save(CONTACT_SHEET_PATH, "PNG", optimize=True)
    if CONTACT_SHEET_PATH.stat().st_size >= 1024 * 1024:
        # Fallback slightly smaller tile if needed to guarantee strictly < 1 MB
        smaller = sheet.resize((int(sheet_w * 0.85), int(sheet_h * 0.85)), Image.Resampling.LANCZOS)
        q_sheet = smaller.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
        q_sheet.save(CONTACT_SHEET_PATH, "PNG", optimize=True)
    return CONTACT_SHEET_PATH


def main() -> int:
    target_ids = list(BUILDERS.keys())
    partial = False
    if len(sys.argv) > 1:
        target_ids = [a for a in sys.argv[1:] if a in BUILDERS]
        partial = True
    print(f"Rendering {len(target_ids)} archival plates at {W}x{H} -> 480x640 WebP...")
    results: dict[str, dict] = {}
    with tempfile.TemporaryDirectory() as td:
        tdir = Path(td)
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
            futs = [ex.submit(render_one, cid, tdir) for cid in target_ids]
            for f in concurrent.futures.as_completed(futs):
                cid, m = f.result()
                results[cid] = m
                thumb_b = (THUMBS_DIR / f"{cid}.webp").stat().st_size if (THUMBS_DIR / f"{cid}.webp").exists() else 0
                print(
                    f"  {cid:20s} | {m['w']}x{m['h']} | {m['kb']:4.1f} KB (thumb {thumb_b/1024:4.1f} KB) | "
                    f"std={m['std']:5.1f} | spread={m['spread']:3d} | dhash={m['dhash']:016x}"
                )

    if partial:
        return 0

    all_24 = list(BUILDERS.keys())
    all_metrics = {cid: results[cid] for cid in all_24}
    failures = []
    for cid, m in all_metrics.items():
        thumb_b = (THUMBS_DIR / f"{cid}.webp").stat().st_size if (THUMBS_DIR / f"{cid}.webp").exists() else 0
        if (m["w"], m["h"]) != (480, 640):
            failures.append(f"{cid}: dim {m['w']}x{m['h']} != 480x640")
        if m["bytes"] > 55 * 1024:
            failures.append(f"{cid}: size {m['kb']} KB > 55 KB")
        if m["bytes"] <= thumb_b:
            failures.append(f"{cid}: size {m['bytes']} <= thumb {thumb_b}")
        if m["std"] < 22.0:
            failures.append(f"{cid}: stddev {m['std']} < 22")
        if m["spread"] < 90:
            failures.append(f"{cid}: spread {m['spread']} < 90")

    # 64-bit dHash collision check (> 6) within Batch 22 AND across ALL existing img/cards/*.webp plates
    all_hashes: dict[str, int] = {}
    for p in sorted(CARDS_DIR.glob("*.webp")):
        pid = p.stem
        if pid in all_metrics:
            all_hashes[pid] = all_metrics[pid]["dhash"]
        else:
            with Image.open(p) as pim:
                all_hashes[pid] = compute_dhash(pim.convert("L"))

    min_dist = 64
    min_pair = ("", "")
    for cid in all_24:
        h1 = all_hashes[cid]
        for pid, h2 in all_hashes.items():
            if pid == cid:
                continue
            d = hamming(h1, h2)
            if d < min_dist:
                min_dist = d
                min_pair = (cid, pid)
            if d <= 6:
                failures.append(f"dHash collision: {cid} <-> {pid} (dist={d} <= 6)")

    write_fix_manifest()
    cs_path = build_contact_sheet(all_24)
    cs_kb = cs_path.stat().st_size / 1024.0
    print(f"\nMinimum global dHash distance (vs all {len(all_hashes)} plates): {min_dist} ({min_pair[0]} <-> {min_pair[1]})")
    print(f"Wrote {FIX_MANIFEST_PATH.relative_to(ROOT)} and {cs_path} ({cs_kb:.1f} KB)")
    if cs_path.stat().st_size >= 1024 * 1024:
        failures.append(f"Contact sheet {cs_kb:.1f} KB >= 1024 KB")

    if failures:
        print("\nQA GATE FAILURES:")
        for fl in failures:
            print("  ✖", fl)
        return 1
    print("\n✔ ALL 24 PLATES PASSED QUANTITATIVE QA GATE!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
