#!/usr/bin/env python3
"""
Art Fix Batch 6 — 25 Renaissance Copperplate & Illuminated Manuscript Plates
for `set-alchemy` (15) and `set-kabbalah` (10).

Renders at 2x supersampling (960x1280) with genuine intaglio cross-hatching,
stippling, laid rag paper texture, restrained antique washes, and FreeSerif
Latin/Hebrew typography, then downsamples via LANCZOS to 480x640 WebP (<=55 KB).
"""

import hashlib
import json
import math
import os
import random
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
FIX_MANIFEST = ROOT / "tools" / "fix-manifests" / "batch-06.json"

W, H = 960, 1280          # 2x supersampled canvas
OUT_W, OUT_H = 480, 640   # Final WebP dimensions

FONT_SERIF = "/usr/share/fonts/truetype/freefont/FreeSerif.ttf"
FONT_SERIF_BOLD = "/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf"
FONT_SERIF_ITALIC = "/usr/share/fonts/truetype/freefont/FreeSerifItalic.ttf"
FONT_SERIF_BI = "/usr/share/fonts/truetype/freefont/FreeSerifBoldItalic.ttf"

# Palette — authentic 16th-17th c. sepia intaglio ink & antique hand-tinted washes
INK = (34, 24, 17, 255)
INK_DARK = (22, 15, 10, 255)
INK_MID = (68, 50, 36, 255)
INK_LIGHT = (112, 88, 66, 255)
INK_FAINT = (155, 132, 106, 180)

WASH_GOLD = (204, 158, 58)
WASH_OCHRE = (188, 138, 62)
WASH_VERMILION = (168, 56, 42)
WASH_CRIMSON = (138, 38, 36)
WASH_PRUSSIAN = (44, 74, 102)
WASH_SLATE = (76, 98, 114)
WASH_VERDIGRIS = (68, 104, 78)
WASH_UMBER = (110, 78, 52)
WASH_SILVER = (178, 184, 186)
WASH_CREAM = (242, 232, 208)


def font(path, size):
    return ImageFont.truetype(path, size)


def rng_for(seed_str):
    h = int(hashlib.sha256(seed_str.encode("utf-8")).hexdigest()[:12], 16)
    return random.Random(h)


# =============================================================================
# 1. AGED RAG PAPER & COPPERPLATE ENGINE
# =============================================================================

_PAPER_CACHE = {}


def make_rag_paper(seed_str, tone_shift=0):
    """Create aged 16th-century laid rag paper with chain lines, fiber grain, foxing & vignette."""
    rng = rng_for("paper:" + seed_str)
    # Warm cream base
    base_r = max(210, min(244, 236 + tone_shift))
    base_g = max(195, min(232, 224 + tone_shift))
    base_b = max(165, min(206, 196 + tone_shift))
    img = Image.new("RGB", (W, H), (base_r, base_g, base_b))

    # Fine organic paper fiber noise (fast C-level effect_noise)
    noise = Image.effect_noise((W // 2, H // 2), 14).resize((W, H), Image.Resampling.BILINEAR)
    noise_rgb = Image.merge("RGB", (noise, noise, noise))
    img = Image.blend(img, noise_rgb, 0.055)

    # Subtle blotchy aging mottling (low-frequency parchment clouds)
    mottle = Image.effect_noise((48, 64), 38).resize((W, H), Image.Resampling.BICUBIC)
    mottle_tint = ImageOps.colorize(mottle, (176, 152, 118), (248, 240, 220))
    img = Image.blend(img, mottle_tint, 0.22)

    # Laid paper horizontal wire lines + vertical chain lines
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for y in range(0, H, 6):
        alpha = rng.randint(6, 14)
        od.line([(0, y), (W, y)], fill=(120, 96, 68, alpha), width=1)
    for x in range(rng.randint(40, 80), W, 92):
        od.line([(x, 0), (x, H)], fill=(115, 92, 65, 16), width=2)

    # Subtle foxing specks & aged ink flecks
    for _ in range(140):
        fx = rng.randint(10, W - 10)
        fy = rng.randint(10, H - 10)
        fr = rng.choice([1, 1, 2, 2, 3, 4])
        fa = rng.randint(14, 42)
        od.ellipse((fx - fr, fy - fr, fx + fr, fy + fr), fill=(138, 98, 58, fa))

    # Radial antique edge vignette
    vig = Image.new("L", (W // 4, H // 4), 255)
    vd = ImageDraw.Draw(vig)
    vw, vh = vig.size
    for i in range(28):
        inset = i * 2
        val = int(175 + (80 * i / 27))
        vd.rectangle((inset, inset, vw - inset, vh - inset), outline=val, width=3)
    vig = vig.filter(ImageFilter.GaussianBlur(12)).resize((W, H), Image.Resampling.BILINEAR)
    dark_edge = Image.new("RGB", (W, H), (146, 118, 84))
    img = Image.composite(img, dark_edge, vig)

    img = Image.alpha_composite(img.convert("RGBA"), overlay)
    return img


def apply_wash(canvas, mask, color, opacity=0.38, blur=4):
    """Apply a restrained translucent watercolor wash clipped to `mask` (mode 'L')."""
    if blur > 0:
        mask = mask.filter(ImageFilter.GaussianBlur(blur))
    # Multiply-style tinting so rag paper grain shows through
    rgb = canvas.convert("RGB")
    tint = Image.new("RGB", (W, H), color)
    mult = ImageChops.multiply(rgb, tint)
    # Blend toward multiplied wash according to opacity
    scaled_mask = mask.point(lambda p: int(p * opacity))
    blended = Image.composite(mult, rgb, scaled_mask)
    out = blended.convert("RGBA")
    canvas.paste(out)


def make_hatch_layer(angle_deg, spacing, width=2, color=INK, jitter_seed="h", wobble=0):
    """Create a full-canvas parallel hatching layer at given angle & spacing."""
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    rng = rng_for(jitter_seed)
    rad = math.radians(angle_deg)
    dx, dy = math.cos(rad), math.sin(rad)
    nx, ny = -dy, dx
    diag = int(math.hypot(W, H)) + 40
    cx, cy = W / 2, H / 2
    t = -diag
    while t <= diag:
        ox = cx + nx * t
        oy = cy + ny * t
        x0 = ox - dx * diag
        y0 = oy - dy * diag
        x1 = ox + dx * diag
        y1 = oy + dy * diag
        if wobble > 0:
            steps = 10
            pts = []
            for s in range(steps + 1):
                u = s / steps
                px = x0 + (x1 - x0) * u + rng.uniform(-wobble, wobble)
                py = y0 + (y1 - y0) * u + rng.uniform(-wobble, wobble)
                pts.append((px, py))
            d.line(pts, fill=color, width=width)
        else:
            d.line([(x0, y0), (x1, y1)], fill=color, width=width)
        t += spacing + rng.uniform(-0.35, 0.35)
    return layer


def hatch_mask(canvas, mask, angle_deg=-35, spacing=8, width=2, color=INK_MID, cross_angle=None, cross_spacing=None, seed="hm"):
    """Clip fine engraved parallel hatching (and optional cross-hatching) to an 'L' mask."""
    h1 = make_hatch_layer(angle_deg, spacing, width=width, color=color, jitter_seed=seed + ":1", wobble=0.7)
    empty = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    clipped = Image.composite(h1, empty, mask)
    canvas.alpha_composite(clipped)
    if cross_angle is not None:
        h2 = make_hatch_layer(
            cross_angle, cross_spacing or spacing + 2, width=max(1, width - 1),
            color=color, jitter_seed=seed + ":2", wobble=0.7
        )
        clipped2 = Image.composite(h2, empty, mask)
        canvas.alpha_composite(clipped2)


def stipple_mask(canvas, mask, count=1800, color=INK_MID, r_range=(1, 2), seed="st"):
    """Render fine Renaissance intaglio stippling inside an 'L' mask."""
    rng = rng_for(seed)
    bbox = mask.getbbox()
    if not bbox:
        return
    x0, y0, x1, y1 = bbox
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(count):
        px = rng.randint(x0, x1 - 1)
        py = rng.randint(y0, y1 - 1)
        r = rng.randint(r_range[0], r_range[1])
        d.ellipse((px - r, py - r, px + r, py + r), fill=color)
    empty = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.alpha_composite(Image.composite(layer, empty, mask))


def draw_engraved_sky(canvas, box, horizon_y, style="parallel", sun_pos=None, clouds=None, seed="sky"):
    """Classic Atalanta Fugiens engraved sky: denser horizontal burin lines near top, lighter near horizon."""
    x0, y0, x1, y1 = box
    rng = rng_for(seed)
    sky_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sky_layer)

    if style == "parallel":
        y = y0 + 4
        while y < horizon_y:
            frac = (y - y0) / max(1, (horizon_y - y0))
            step = 5.0 + 7.5 * (frac ** 1.3)
            alpha = int(165 - 75 * frac)
            col = (INK[0], INK[1], INK[2], max(55, alpha))
            # Slightly broken hand-engraved horizontal strokes
            cx = x0 + 2
            while cx < x1 - 4:
                seg = rng.randint(60, 220)
                nx = min(x1 - 2, cx + seg)
                sd.line([(cx, y), (nx, y + rng.uniform(-0.4, 0.4))], fill=col, width=2 if frac < 0.45 else 1)
                cx = nx + rng.randint(3, 14)
            y += step
    elif style == "night":
        # Deep cross-hatched nocturnal celestial sky
        mask = Image.new("L", (W, H), 0)
        ImageDraw.Draw(mask).rectangle((x0, y0, x1, horizon_y), fill=255)
        apply_wash(canvas, mask, WASH_PRUSSIAN, opacity=0.42, blur=2)
        hatch_mask(canvas, mask, angle_deg=0, spacing=6, width=2, color=(28, 22, 18, 175),
                   cross_angle=-32, cross_spacing=11, seed=seed + ":n")
    elif style == "radial" and sun_pos:
        sx, sy = sun_pos
        for deg in range(0, 360, 3):
            rad = math.radians(deg)
            r_in = 36 + (deg % 6) * 6
            r_out = 900
            col = (INK_MID[0], INK_MID[1], INK_MID[2], 125 if deg % 6 == 0 else 70)
            sd.line([(sx + math.cos(rad) * r_in, sy + math.sin(rad) * r_in),
                     (sx + math.cos(rad) * r_out, sy + math.sin(rad) * r_out)],
                    fill=col, width=2 if deg % 9 == 0 else 1)

    # Carve out cumulus clouds if provided
    if clouds:
        cmask = Image.new("L", (W, H), 255)
        cd = ImageDraw.Draw(cmask)
        for (cx, cy, rx, ry) in clouds:
            cd.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=0)
        empty = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        sky_layer = Image.composite(sky_layer, empty, cmask)

    # Clip to box
    bmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(bmask).rectangle((x0, y0, x1, horizon_y), fill=255)
    empty = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.alpha_composite(Image.composite(sky_layer, empty, bmask))

    # Outline cloud undersides with fine engraved curls
    if clouds:
        d = ImageDraw.Draw(canvas)
        for (cx, cy, rx, ry) in clouds:
            d.arc((cx - rx, cy - ry, cx + rx, cy + ry), 190, 355, fill=INK_MID, width=2)
            d.arc((cx - rx + 6, cy - ry + 8, cx + rx - 6, cy + ry + 2), 15, 165, fill=INK_LIGHT, width=1)


def draw_plate_border(canvas, plate_num="", header_text="", footer_text="", ornament="renaissance", accent_color=WASH_GOLD):
    """Draw authentic 16th-17th c. copperplate double border, platemark, corner florets, and cartouche."""
    d = ImageDraw.Draw(canvas)
    # Faint outer platemark indentation
    d.rectangle((22, 22, W - 22, H - 22), outline=(140, 114, 84, 95), width=2)
    d.rectangle((24, 24, W - 24, H - 24), outline=(250, 244, 228, 120), width=1)

    # Outer double engraved frame
    d.rectangle((42, 42, W - 42, H - 42), outline=INK_DARK, width=4)
    d.rectangle((50, 50, W - 50, H - 50), outline=INK, width=2)
    d.rectangle((58, 58, W - 58, H - 58), outline=INK_MID, width=2)

    # Inner picture frame (leaving room for bottom motto ribbon / cartouche)
    top_y = 112 if header_text else 68
    bot_y = H - 146 if footer_text else H - 68
    d.rectangle((66, top_y, W - 66, bot_y), outline=INK_DARK, width=3)

    # Subtle frame hatching between outer & inner border
    for x in range(52, W - 52, 8):
        d.line([(x, 44), (x, 50)], fill=INK_LIGHT, width=1)
        d.line([(x, H - 50), (x, H - 44)], fill=INK_LIGHT, width=1)
    for y in range(52, H - 52, 8):
        d.line([(44, y), (50, y)], fill=INK_LIGHT, width=1)
        d.line([(W - 50, y), (W - 44, y)], fill=INK_LIGHT, width=1)

    # Corner ornaments (varied per plate)
    corners = [(66, top_y, 1, 1), (W - 66, top_y, -1, 1), (66, bot_y, 1, -1), (W - 66, bot_y, -1, -1)]
    for (cx, cy, sx, sy) in corners:
        if ornament == "renaissance":
            # Engraved acanthus scroll & floret
            d.ellipse((cx + sx * 6 - 10, cy + sy * 6 - 10, cx + sx * 6 + 10, cy + sy * 6 + 10),
                      outline=INK, width=2, fill=(accent_color[0], accent_color[1], accent_color[2], 70))
            d.line([(cx + sx * 16, cy + sy * 4), (cx + sx * 42, cy + sy * 4)], fill=INK, width=2)
            d.line([(cx + sx * 4, cy + sy * 16), (cx + sx * 4, cy + sy * 42)], fill=INK, width=2)
            d.line([(cx + sx * 12, cy + sy * 12), (cx + sx * 28, cy + sy * 28)], fill=INK_MID, width=2)
        elif ornament == "kabbalah":
            # Geometric manuscript knotwork corner
            pts = [
                (cx + sx * 4, cy + sy * 4),
                (cx + sx * 36, cy + sy * 4),
                (cx + sx * 26, cy + sy * 14),
                (cx + sx * 14, cy + sy * 26),
                (cx + sx * 4, cy + sy * 36),
            ]
            d.polygon(pts, outline=INK, fill=(accent_color[0], accent_color[1], accent_color[2], 65))
            d.ellipse((cx + sx * 10 - 5, cy + sy * 10 - 5, cx + sx * 10 + 5, cy + sy * 10 + 5), fill=INK)
        elif ornament == "baroque":
            # Double crescent & dot corner
            d.arc((cx + sx * 4 - 22, cy + sy * 4 - 22, cx + sx * 4 + 22, cy + sy * 4 + 22), 0, 360, fill=INK, width=2)
            d.ellipse((cx + sx * 12 - 4, cy + sy * 12 - 4, cx + sx * 12 + 4, cy + sy * 12 + 4), fill=INK)
            d.line([(cx + sx * 24, cy + sy * 8), (cx + sx * 52, cy + sy * 8)], fill=INK_MID, width=2)
            d.line([(cx + sx * 8, cy + sy * 24), (cx + sx * 8, cy + sy * 52)], fill=INK_MID, width=2)

    # Plate numeral top-right
    if plate_num:
        pf = font(FONT_SERIF_ITALIC, 22)
        d.text((W - 76, 62), plate_num, font=pf, fill=INK_MID, anchor="ra")

    # Header band
    if header_text:
        hf = font(FONT_SERIF_BOLD, 30)
        d.text((W // 2, 84), header_text, font=hf, fill=INK_DARK, anchor="mm")
        # Decorative flanking rules
        tw = d.textlength(header_text, font=hf)
        d.line([(82, 84), (W // 2 - tw / 2 - 18, 84)], fill=INK_MID, width=2)
        d.line([(W // 2 + tw / 2 + 18, 84), (W - 82, 84)], fill=INK_MID, width=2)

    # Footer engraved banderole / cartouche
    if footer_text:
        cy = H - 96
        draw_scroll_ribbon(canvas, W // 2, cy, 620, 62, footer_text, wash_color=accent_color)

    return (66, top_y, W - 66, bot_y)


def draw_scroll_ribbon(canvas, cx, cy, rw, rh, text, wash_color=WASH_GOLD, font_size=30):
    """Draw a classic Renaissance folded parchment banderole with shaded tails and serif lettering."""
    d = ImageDraw.Draw(canvas)
    x0, x1 = cx - rw // 2, cx + rw // 2
    y0, y1 = cy - rh // 2, cy + rh // 2

    # Folded back tails left & right
    tail_l = [(x0 + 18, y0 + 10), (x0 - 44, y0 + 14), (x0 - 26, cy + 4), (x0 - 48, y1 + 10), (x0 + 18, y1 + 6)]
    tail_r = [(x1 - 18, y0 + 10), (x1 + 44, y0 + 14), (x1 + 26, cy + 4), (x1 + 48, y1 + 10), (x1 - 18, y1 + 6)]
    d.polygon(tail_l, fill=(214, 198, 168, 255), outline=INK)
    d.polygon(tail_r, fill=(214, 198, 168, 255), outline=INK)
    # Shadow folds underneath ribbon ends
    d.polygon([(x0, y1), (x0 + 18, y1 + 6), (x0 + 18, y1)], fill=INK_MID)
    d.polygon([(x1, y1), (x1 - 18, y1 + 6), (x1 - 18, y1)], fill=INK_MID)

    # Main ribbon body
    d.rectangle((x0, y0, x1, y1), fill=(242, 232, 208, 255), outline=INK_DARK, width=3)
    d.rectangle((x0 + 6, y0 + 6, x1 - 6, y1 - 6), outline=INK_LIGHT, width=1)
    # Subtle warm gold wash inside ribbon border
    d.line([(x0 + 8, y0 + 9), (x1 - 8, y0 + 9)], fill=(wash_color[0], wash_color[1], wash_color[2], 140), width=3)
    d.line([(x0 + 8, y1 - 9), (x1 - 8, y1 - 9)], fill=(wash_color[0], wash_color[1], wash_color[2], 140), width=3)

    # Hatching inside ribbon tails
    for i in range(6):
        ty = y0 + 16 + i * 7
        d.line([(x0 - 30, ty), (x0 - 4, ty)], fill=INK_LIGHT, width=1)
        d.line([(x1 + 4, ty), (x1 + 30, ty)], fill=INK_LIGHT, width=1)

    tf = font(FONT_SERIF_BOLD, font_size)
    d.text((cx, cy + 1), text, font=tf, fill=INK_DARK, anchor="mm")


def draw_engraved_sun(canvas, cx, cy, r, with_face=True, rays=16, wash=WASH_GOLD):
    """Draw a classic 16th-century Rosarium/Atalanta engraved sun with alternating straight & wavy rays."""
    d = ImageDraw.Draw(canvas)
    # Alternating straight and flamboyant wavy rays
    for i in range(rays * 2):
        ang = math.radians(i * (360 / (rays * 2)))
        if i % 2 == 0:
            # Straight tapered ray
            r_out = r * 2.15
            p1 = (cx + math.cos(ang - 0.08) * (r * 1.02), cy + math.sin(ang - 0.08) * (r * 1.02))
            p2 = (cx + math.cos(ang) * r_out, cy + math.sin(ang) * r_out)
            p3 = (cx + math.cos(ang + 0.08) * (r * 1.02), cy + math.sin(ang + 0.08) * (r * 1.02))
            d.polygon([p1, p2, p3], fill=(wash[0], wash[1], wash[2], 165), outline=INK)
            d.line([(cx + math.cos(ang) * (r * 1.05), cy + math.sin(ang) * (r * 1.05)), p2], fill=INK_MID, width=1)
        else:
            # Wavy flame ray
            pts = []
            for s in range(9):
                u = s / 8
                rr = r * (1.02 + 0.92 * u)
                wob = math.sin(u * math.pi * 2.5) * 0.09 * (1 - u * 0.4)
                pts.append((cx + math.cos(ang + wob) * rr, cy + math.sin(ang + wob) * rr))
            d.line(pts, fill=INK, width=2)

    # Solar disc with subtle wash & hatched edge
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    apply_wash(canvas, mask, wash, opacity=0.52, blur=2)
    d = ImageDraw.Draw(canvas)
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=INK_DARK, width=3)
    d.ellipse((cx - r + 5, cy - r + 5, cx + r - 5, cy + r - 5), outline=INK_MID, width=1)

    if with_face and r >= 28:
        # Classical Renaissance solar face
        er = max(3, r // 8)
        d.arc((cx - r * 0.48, cy - r * 0.34, cx - r * 0.12, cy - r * 0.12), 190, 350, fill=INK, width=2)
        d.arc((cx + r * 0.12, cy - r * 0.34, cx + r * 0.48, cy - r * 0.12), 190, 350, fill=INK, width=2)
        d.ellipse((cx - r * 0.34 - er, cy - r * 0.16 - er, cx - r * 0.34 + er, cy - r * 0.16 + er), fill=INK)
        d.ellipse((cx + r * 0.34 - er, cy - r * 0.16 - er, cx + r * 0.34 + er, cy - r * 0.16 + er), fill=INK)
        # Nose
        d.line([(cx, cy - r * 0.18), (cx - 3, cy + r * 0.12), (cx + 4, cy + r * 0.15)], fill=INK, width=2)
        # Serene mouth
        d.arc((cx - r * 0.22, cy + r * 0.18, cx + r * 0.22, cy + r * 0.42), 15, 165, fill=INK, width=2)


def draw_engraved_crescent(canvas, cx, cy, r, facing="left", wash=WASH_SLATE):
    """Draw a fine Renaissance crescent moon with hatched inner shadow."""
    mask = Image.new("L", (W, H), 0)
    md = ImageDraw.Draw(mask)
    md.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    off = int(r * 0.48) * (1 if facing == "left" else -1)
    md.ellipse((cx - r + off, cy - r - int(r * 0.08), cx + r + off, cy + r - int(r * 0.08)), fill=0)
    apply_wash(canvas, mask, wash, opacity=0.45, blur=1)
    hatch_mask(canvas, mask, angle_deg=45, spacing=7, width=1, color=INK_MID, seed=f"moon:{cx}:{cy}")
    # Crisp edge outline from mask contour
    edge = mask.filter(ImageFilter.FIND_EDGES)
    ink_img = Image.new("RGBA", (W, H), INK_DARK)
    empty = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.alpha_composite(Image.composite(ink_img, empty, edge))


def draw_hebrew_illuminated(canvas, text, cx, cy, size, gold_wash=WASH_GOLD, outline_ink=INK_DARK, halo=True):
    """Render authentic FreeSerifBold Hebrew calligraphy with engraved gold/sepia illumination."""
    f = font(FONT_SERIF_BOLD, size)
    # Render glyph mask
    gmask = Image.new("L", (W, H), 0)
    gd = ImageDraw.Draw(gmask)
    gd.text((cx, cy), text, font=f, fill=255, anchor="mm")

    if halo:
        hmask = gmask.filter(ImageFilter.GaussianBlur(14))
        apply_wash(canvas, hmask, gold_wash, opacity=0.35, blur=4)

    # Engraved drop shadow
    smask = ImageChops.offset(gmask, 5, 6)
    shadow = Image.new("RGBA", (W, H), (INK[0], INK[1], INK[2], 115))
    empty = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    canvas.alpha_composite(Image.composite(shadow, empty, smask))

    # Gilded body with fine internal hatching
    body = Image.new("RGBA", (W, H), (gold_wash[0], gold_wash[1], gold_wash[2], 235))
    canvas.alpha_composite(Image.composite(body, empty, gmask))
    hatch_mask(canvas, gmask, angle_deg=-40, spacing=8, width=1, color=(70, 42, 16, 155), seed=f"heb:{text}:{cx}:{cy}")

    # Crisp double engraved outline
    dilated = gmask.filter(ImageFilter.MaxFilter(5))
    outline = ImageChops.subtract(dilated, gmask)
    ink_layer = Image.new("RGBA", (W, H), outline_ink)
    canvas.alpha_composite(Image.composite(ink_layer, empty, outline))

    # Inner highlight hairline
    eroded = gmask.filter(ImageFilter.MinFilter(5))
    inner_line = ImageChops.subtract(gmask, eroded)
    hi_layer = Image.new("RGBA", (W, H), (250, 238, 200, 140))
    canvas.alpha_composite(Image.composite(hi_layer, empty, inner_line))


def draw_shaded_polygon(canvas, pts, wash=None, wash_opacity=0.35, hatch_angle=-35, hatch_spacing=8,
                        cross_angle=None, outline=INK_DARK, width=3, seed="poly"):
    """Fill a polygon with antique wash + clipped intaglio hatching + crisp sepia outline."""
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).polygon(pts, fill=255)
    if wash is not None:
        apply_wash(canvas, mask, wash, opacity=wash_opacity, blur=1)
    if hatch_spacing:
        hatch_mask(canvas, mask, angle_deg=hatch_angle, spacing=hatch_spacing, width=2,
                   color=INK_MID, cross_angle=cross_angle, seed=seed)
    d = ImageDraw.Draw(canvas)
    d.polygon(pts, outline=outline, width=width)


def draw_shaded_ellipse(canvas, box, wash=None, wash_opacity=0.35, hatch_angle=-35, hatch_spacing=8,
                        cross_angle=None, outline=INK_DARK, width=3, seed="ell"):
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).ellipse(box, fill=255)
    if wash is not None:
        apply_wash(canvas, mask, wash, opacity=wash_opacity, blur=1)
    if hatch_spacing:
        hatch_mask(canvas, mask, angle_deg=hatch_angle, spacing=hatch_spacing, width=2,
                   color=INK_MID, cross_angle=cross_angle, seed=seed)
    d = ImageDraw.Draw(canvas)
    d.ellipse(box, outline=outline, width=width)


def draw_beaker_highlights(d, cx, cy, rx, ry):
    """Add delicate engraved glass-reflection arcs to an alchemical vessel."""
    d.arc((cx - rx + 14, cy - ry + 16, cx + rx - 14, cy + ry - 16), 195, 250, fill=(252, 246, 232, 220), width=5)
    d.arc((cx - rx + 22, cy - ry + 26, cx + rx - 22, cy + ry - 26), 205, 240, fill=INK_LIGHT, width=1)
    d.arc((cx - rx + 12, cy - ry + 14, cx + rx - 12, cy + ry - 14), 310, 350, fill=INK_MID, width=2)


def draw_brick_arch_furnace(canvas, cx, base_y, fw, fh, glow=True, seed="furn"):
    """Draw a classic 16th-century vaulted brick athanor/cupellation furnace with glowing hearth."""
    x0, x1 = cx - fw // 2, cx + fw // 2
    y0, y1 = base_y - fh, base_y
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rectangle((x0, y0, x1, y1), fill=255)
    apply_wash(canvas, mask, WASH_UMBER, opacity=0.38, blur=1)
    hatch_mask(canvas, mask, angle_deg=-25, spacing=10, width=1, color=INK_LIGHT, seed=seed + ":b")
    d = ImageDraw.Draw(canvas)
    d.rectangle((x0, y0, x1, y1), outline=INK_DARK, width=4)
    # Stone cornice top
    d.rectangle((x0 - 16, y0 - 22, x1 + 16, y0), fill=(224, 208, 178, 255), outline=INK_DARK, width=3)
    for bx in range(x0 - 10, x1 + 10, 22):
        d.line([(bx, y0 - 22), (bx, y0)], fill=INK_MID, width=1)
    # Brick courses
    row_h = 26
    for idx, ry in enumerate(range(y0 + row_h, y1, row_h)):
        d.line([(x0, ry), (x1, ry)], fill=INK_MID, width=2)
        off = 22 if idx % 2 else 0
        for rx in range(x0 + off, x1, 44):
            d.line([(rx, ry - row_h), (rx, ry)], fill=INK_MID, width=1)
    # Arched hearth opening
    aw, ah = int(fw * 0.46), int(fh * 0.56)
    ax0, ax1 = cx - aw // 2, cx + aw // 2
    ay0, ay1 = y1 - ah, y1
    arch_mask = Image.new("L", (W, H), 0)
    ad = ImageDraw.Draw(arch_mask)
    ad.rectangle((ax0, ay0 + aw // 2, ax1, ay1), fill=255)
    ad.pieslice((ax0, ay0, ax1, ay0 + aw), 180, 360, fill=255)
    if glow:
        apply_wash(canvas, arch_mask, WASH_VERMILION, opacity=0.62, blur=3)
        hatch_mask(canvas, arch_mask, angle_deg=30, spacing=7, width=2, color=(95, 25, 16, 175),
                   cross_angle=-30, cross_spacing=9, seed=seed + ":fire")
        # Engraved flickering flames inside hearth
        d = ImageDraw.Draw(canvas)
        for fi in range(-3, 4):
            fx = cx + fi * (aw // 8)
            fh_i = int(ah * (0.48 + 0.16 * math.cos(fi * 0.9)))
            flame = [
                (fx - 14, ay1),
                (fx - 6, ay1 - fh_i * 0.55),
                (fx + 2, ay1 - fh_i),
                (fx + 10, ay1 - fh_i * 0.45),
                (fx + 14, ay1),
            ]
            d.polygon(flame, fill=(235, 178, 72, 210), outline=INK)
    else:
        hatch_mask(canvas, arch_mask, angle_deg=45, spacing=5, width=2, color=INK_DARK, cross_angle=-45, seed=seed + ":dk")
    d = ImageDraw.Draw(canvas)
    d.arc((ax0, ay0, ax1, ay0 + aw), 180, 360, fill=INK_DARK, width=4)
    d.line([(ax0, ay0 + aw // 2), (ax0, ay1)], fill=INK_DARK, width=4)
    d.line([(ax1, ay0 + aw // 2), (ax1, ay1)], fill=INK_DARK, width=4)
    # Arch voussoir stones
    for deg in range(180, 361, 18):
        rad = math.radians(deg)
        r1 = aw / 2
        r2 = aw / 2 + 18
        d.line([(cx + math.cos(rad) * r1, ay0 + aw / 2 + math.sin(rad) * r1),
                (cx + math.cos(rad) * r2, ay0 + aw / 2 + math.sin(rad) * r2)], fill=INK, width=2)
    d.arc((ax0 - 18, ay0 - 18, ax1 + 18, ay0 + aw + 18), 180, 360, fill=INK, width=2)


# =============================================================================
# 2. FIFTEEN ALCHEMY COPPERPLATES (Atalanta Fugiens / Rosarium style)
# =============================================================================

def draw_alch_two_trees():
    canvas = make_rag_paper("alch-two-trees", tone_shift=2)
    box = draw_plate_border(canvas, "TAB. I", "SOL ET LUNA", "ARBOR SOLIS ET LUNAE", "renaissance", WASH_GOLD)
    x0, y0, x1, y1 = box
    horizon = y0 + 520

    # Engraved sky with cumulus clouds
    clouds = [(240, y0 + 130, 120, 44), (340, y0 + 115, 90, 36), (690, y0 + 145, 130, 46), (590, y0 + 125, 85, 34)]
    draw_engraved_sky(canvas, box, horizon, style="parallel", clouds=clouds, seed="two-trees-sky")

    # Distant mountain range
    mtn = [(x0, horizon), (x0 + 120, horizon - 75), (x0 + 270, horizon - 35),
           (W // 2, horizon - 95), (x1 - 240, horizon - 40), (x1 - 110, horizon - 82),
           (x1, horizon - 20), (x1, horizon + 20), (x0, horizon + 20)]
    draw_shaded_polygon(canvas, mtn, wash=WASH_SLATE, wash_opacity=0.25, hatch_angle=-22, hatch_spacing=9, seed="mtn")

    # Foreground rocky hill
    hill = [(x0, y1), (x0, horizon + 120), (x0 + 170, horizon + 45), (W // 2, horizon + 18),
            (x1 - 170, horizon + 48), (x1, horizon + 125), (x1, y1)]
    draw_shaded_polygon(canvas, hill, wash=WASH_VERDIGRIS, wash_opacity=0.32,
                        hatch_angle=-18, hatch_spacing=8, cross_angle=24, seed="hill")

    # Winding alchemical river in foreground valley
    river = [
        (W // 2 - 22, horizon + 22), (W // 2 + 18, horizon + 22),
        (W // 2 + 88, horizon + 135), (W // 2 - 48, horizon + 245),
        (W // 2 + 150, y1), (W // 2 - 120, y1),
        (W // 2 - 110, horizon + 240), (W // 2 + 22, horizon + 135),
    ]
    rmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(rmask).polygon(river, fill=255)
    apply_wash(canvas, rmask, WASH_PRUSSIAN, opacity=0.45, blur=2)
    hatch_mask(canvas, rmask, angle_deg=0, spacing=7, width=1, color=INK_MID, seed="river")
    d = ImageDraw.Draw(canvas)
    d.polygon(river, outline=INK_DARK, width=3)

    # Boulders at roots
    for (bx, by, rx, ry) in [(250, horizon + 95, 58, 28), (335, horizon + 108, 42, 22),
                             (635, horizon + 105, 48, 24), (710, horizon + 92, 56, 28)]:
        draw_shaded_ellipse(canvas, (bx - rx, by - ry, bx + rx, by + ry), wash=WASH_UMBER,
                            wash_opacity=0.36, hatch_angle=-40, hatch_spacing=7, cross_angle=35, seed=f"rock:{bx}")

    def draw_gnarled_tree(tx, base_y, lean, is_solar):
        # Tapered gnarled trunk with exposed roots
        trunk = [
            (tx - 34, base_y + 24), (tx - 22, base_y - 40), (tx - 20 + lean * 0.4, base_y - 170),
            (tx - 14 + lean, base_y - 310), (tx + 12 + lean, base_y - 310),
            (tx + 18 + lean * 0.4, base_y - 165), (tx + 24, base_y - 38), (tx + 38, base_y + 26),
            (tx + 10, base_y + 8), (tx - 8, base_y + 28), (tx - 16, base_y + 6),
        ]
        draw_shaded_polygon(canvas, trunk, wash=WASH_UMBER, wash_opacity=0.48,
                            hatch_angle=82, hatch_spacing=6, cross_angle=-20, seed=f"trunk:{tx}")
        # Gnarled branches
        d = ImageDraw.Draw(canvas)
        top_x, top_y = tx + lean, base_y - 305
        branch_tips = [
            (top_x - 105, top_y - 110), (top_x - 62, top_y - 180),
            (top_x, top_y - 210), (top_x + 68, top_y - 175), (top_x + 105, top_y - 105),
        ]
        for (ex, ey) in branch_tips:
            mx, my = (top_x + ex) / 2 + (12 if ex < top_x else -12), (top_y + ey) / 2 + 18
            d.line([(top_x, top_y + 15), (mx, my), (ex, ey)], fill=INK_DARK, width=8)
            d.line([(top_x + 2, top_y + 15), (mx + 2, my), (ex, ey)], fill=INK_MID, width=3)

        # Foliage canopy clusters (richly cross-hatched Renaissance botanical leaves)
        canopy = [
            (top_x - 95, top_y - 105, 72, 54), (top_x - 52, top_y - 175, 76, 58),
            (top_x + 5, top_y - 205, 84, 62), (top_x + 65, top_y - 170, 74, 56),
            (top_x + 98, top_y - 100, 68, 52), (top_x, top_y - 120, 96, 68),
        ]
        cmask = Image.new("L", (W, H), 0)
        cd = ImageDraw.Draw(cmask)
        for (fx, fy, frx, fry) in canopy:
            cd.ellipse((fx - frx, fy - fry, fx + frx, fy + fry), fill=255)
        apply_wash(canvas, cmask, WASH_VERDIGRIS if is_solar else WASH_SLATE, opacity=0.38, blur=2)
        hatch_mask(canvas, cmask, angle_deg=-38, spacing=7, width=2, color=INK_MID,
                   cross_angle=32, cross_spacing=10, seed=f"canopy:{tx}")
        d = ImageDraw.Draw(canvas)
        for (fx, fy, frx, fry) in canopy:
            d.arc((fx - frx, fy - fry, fx + frx, fy + fry), 160, 380, fill=INK_DARK, width=2)

        # Fruits: golden suns on Solar Tree, silver crescents on Lunar Tree
        fruits = [
            (top_x - 86, top_y - 105, 22), (top_x - 42, top_y - 172, 24),
            (top_x + 4, top_y - 215, 28), (top_x + 62, top_y - 165, 23),
            (top_x + 86, top_y - 98, 21), (top_x - 4, top_y - 122, 24),
        ]
        for (fx, fy, fr) in fruits:
            if is_solar:
                draw_engraved_sun(canvas, fx, fy, fr, with_face=(fr >= 26), rays=10, wash=WASH_GOLD)
            else:
                draw_engraved_crescent(canvas, fx, fy, fr, facing="left", wash=WASH_PRUSSIAN)

    draw_gnarled_tree(290, horizon + 78, -14, is_solar=True)
    draw_gnarled_tree(670, horizon + 78, 14, is_solar=False)

    # Crowned alchemical star between the two canopies
    d = ImageDraw.Draw(canvas)
    sx, sy = W // 2, y0 + 185
    for k in range(8):
        ang = math.radians(k * 45)
        r_len = 52 if k % 2 == 0 else 30
        d.line([(sx, sy), (sx + math.cos(ang) * r_len, sy + math.sin(ang) * r_len)], fill=INK_DARK, width=3 if k % 2 == 0 else 2)
    draw_shaded_ellipse(canvas, (sx - 12, sy - 12, sx + 12, sy + 12), wash=WASH_GOLD, wash_opacity=0.65, hatch_spacing=None)
    return canvas


def draw_alch_salt():
    canvas = make_rag_paper("alch-salt", tone_shift=-2)
    box = draw_plate_border(canvas, "TAB. II", "SAL PHILOSOPHORUM", "SAL SAPIENTIAE", "renaissance", WASH_OCHRE)
    x0, y0, x1, y1 = box

    # Hatched draped velvet curtain in upper corners
    drape_l = [(x0, y0), (x0 + 260, y0), (x0 + 145, y0 + 180), (x0 + 82, y0 + 380), (x0, y0 + 430)]
    drape_r = [(x1, y0), (x1 - 260, y0), (x1 - 145, y0 + 180), (x1 - 82, y0 + 380), (x1, y0 + 430)]
    draw_shaded_polygon(canvas, drape_l, wash=WASH_PRUSSIAN, wash_opacity=0.34, hatch_angle=-68, hatch_spacing=6, cross_angle=-12, seed="dl")
    draw_shaded_polygon(canvas, drape_r, wash=WASH_PRUSSIAN, wash_opacity=0.34, hatch_angle=68, hatch_spacing=6, cross_angle=12, seed="dr")

    # Background crystal furnace on right side
    draw_brick_arch_furnace(canvas, x1 - 195, y1 - 80, 230, 320, glow=True, seed="salt-furn")

    # Stone laboratory floor & plinth on left-center
    floor = [(x0, y1 - 95), (x1, y1 - 95), (x1, y1), (x0, y1)]
    draw_shaded_polygon(canvas, floor, wash=WASH_UMBER, wash_opacity=0.25, hatch_angle=0, hatch_spacing=9, seed="salt-fl")
    plinth = [(150, y1 - 70), (540, y1 - 70), (520, y1 - 265), (170, y1 - 265)]
    draw_shaded_polygon(canvas, plinth, wash=WASH_OCHRE, wash_opacity=0.28, hatch_angle=-30, hatch_spacing=8, cross_angle=60, seed="plinth")
    d = ImageDraw.Draw(canvas)
    d.rectangle((140, y1 - 285, 550, y1 - 260), fill=(228, 214, 186, 255), outline=INK_DARK, width=3)

    # Isometric engraved crystalline halite salt cube resting on plinth
    cx, cy = 345, y1 - 405
    s = 135
    top_face = [(cx, cy - s), (cx + s * 0.92, cy - s * 0.45), (cx, cy + s * 0.1), (cx - s * 0.92, cy - s * 0.45)]
    left_face = [(cx - s * 0.92, cy - s * 0.45), (cx, cy + s * 0.1), (cx, cy + s * 1.05), (cx - s * 0.92, cy + s * 0.5)]
    right_face = [(cx + s * 0.92, cy - s * 0.45), (cx, cy + s * 0.1), (cx, cy + s * 1.05), (cx + s * 0.92, cy + s * 0.5)]
    draw_shaded_polygon(canvas, top_face, wash=WASH_CREAM, wash_opacity=0.25, hatch_angle=25, hatch_spacing=14, seed="c-top")
    draw_shaded_polygon(canvas, left_face, wash=WASH_SLATE, wash_opacity=0.35, hatch_angle=-35, hatch_spacing=7, seed="c-left")
    draw_shaded_polygon(canvas, right_face, wash=WASH_PRUSSIAN, wash_opacity=0.45, hatch_angle=35, hatch_spacing=6, cross_angle=-25, seed="c-right")
    # Internal crystalline cleavage lines & secondary salt crystals at base
    d = ImageDraw.Draw(canvas)
    d.line([(cx - 45, cy - 60), (cx + 40, cy - 15), (cx + 35, cy + 75)], fill=INK_LIGHT, width=2)
    d.line([(cx - 80, cy - 10), (cx - 18, cy + 32), (cx - 18, cy + 115)], fill=INK_LIGHT, width=1)
    # Smaller companion cubic crystals
    for (ox, oy, cs) in [(210, y1 - 315, 36), (470, y1 - 305, 42)]:
        cf1 = [(ox, oy - cs), (ox + cs, oy - cs * 0.4), (ox, oy + cs * 0.2), (ox - cs, oy - cs * 0.4)]
        cf2 = [(ox - cs, oy - cs * 0.4), (ox, oy + cs * 0.2), (ox, oy + cs), (ox - cs, oy + cs * 0.4)]
        cf3 = [(ox + cs, oy - cs * 0.4), (ox, oy + cs * 0.2), (ox, oy + cs), (ox + cs, oy + cs * 0.4)]
        draw_shaded_polygon(canvas, cf1, wash=WASH_CREAM, wash_opacity=0.2, hatch_spacing=12, seed=f"sc1:{ox}")
        draw_shaded_polygon(canvas, cf2, wash=WASH_SLATE, wash_opacity=0.35, hatch_spacing=7, seed=f"sc2:{ox}")
        draw_shaded_polygon(canvas, cf3, wash=WASH_PRUSSIAN, wash_opacity=0.45, hatch_spacing=6, seed=f"sc3:{ox}")

    # Sal emblem medallion above (circle bisected by horizontal bar + rays)
    mx, my, mr = W // 2, y0 + 195, 76
    for deg in range(0, 360, 12):
        rad = math.radians(deg)
        r_out = mr + (48 if deg % 24 == 0 else 28)
        d.line([(mx + math.cos(rad) * (mr + 6), my + math.sin(rad) * (mr + 6)),
                (mx + math.cos(rad) * r_out, my + math.sin(rad) * r_out)], fill=INK_MID, width=2)
    draw_shaded_ellipse(canvas, (mx - mr, my - mr, mx + mr, my + mr), wash=WASH_GOLD, wash_opacity=0.42,
                        hatch_angle=-40, hatch_spacing=12, seed="sal-med")
    d = ImageDraw.Draw(canvas)
    d.ellipse((mx - mr + 12, my - mr + 12, mx + mr - 12, my + mr - 12), outline=INK_DARK, width=4)
    d.line([(mx - mr + 12, my), (mx + mr - 12, my)], fill=INK_DARK, width=6)
    d.text((mx, my - 30), "SAL", font=font(FONT_SERIF_BOLD, 24), fill=INK_DARK, anchor="mm")
    return canvas


def draw_alch_saltpeter():
    canvas = make_rag_paper("alch-saltpeter", tone_shift=-4)
    box = draw_plate_border(canvas, "TAB. III", "NITRUM PHILOSOPHICUM", "SAL NITRI", "baroque", WASH_VERMILION)
    x0, y0, x1, y1 = box

    # Dark vaulted stone cellar arch interior
    vmask = Image.new("L", (W, H), 0)
    vd = ImageDraw.Draw(vmask)
    vd.rectangle((x0, y0, x1, y1), fill=255)
    apply_wash(canvas, vmask, WASH_UMBER, opacity=0.35, blur=2)
    hatch_mask(canvas, vmask, angle_deg=-35, spacing=8, width=2, color=INK_MID, cross_angle=35, cross_spacing=10, seed="vault")

    # Inner vaulted opening (lighter carved recess)
    ax0, ay0, ax1, ay1 = x0 + 68, y0 + 70, x1 - 68, y1 - 35
    inner = Image.new("L", (W, H), 0)
    idraw = ImageDraw.Draw(inner)
    aw = ax1 - ax0
    idraw.rectangle((ax0, ay0 + aw // 2, ax1, ay1), fill=255)
    idraw.pieslice((ax0, ay0, ax1, ay0 + aw), 180, 360, fill=255)
    cream = Image.new("RGBA", (W, H), (235, 224, 198, 235))
    canvas.paste(Image.composite(cream, canvas, inner))
    hatch_mask(canvas, inner, angle_deg=0, spacing=10, width=1, color=INK_LIGHT, seed="vault-in")

    # Stone arch voussoirs
    d = ImageDraw.Draw(canvas)
    cx = W // 2
    d.arc((ax0, ay0, ax1, ay0 + aw), 180, 360, fill=INK_DARK, width=5)
    d.arc((ax0 - 38, ay0 - 38, ax1 + 38, ay0 + aw + 38), 180, 360, fill=INK_DARK, width=3)
    for deg in range(180, 361, 12):
        rad = math.radians(deg)
        d.line([(cx + math.cos(rad) * (aw / 2), ay0 + aw / 2 + math.sin(rad) * (aw / 2)),
                (cx + math.cos(rad) * (aw / 2 + 38), ay0 + aw / 2 + math.sin(rad) * (aw / 2 + 38))], fill=INK, width=2)
    d.line([(ax0, ay0 + aw // 2), (ax0, ay1)], fill=INK_DARK, width=5)
    d.line([(ax1, ay0 + aw // 2), (ax1, ay1)], fill=INK_DARK, width=5)

    # Flame rays radiating from Sal Nitri medallion in upper arch
    mx, my, mr = cx, y0 + 245, 74
    for deg in range(0, 360, 10):
        rad = math.radians(deg)
        r_out = mr + (115 if deg % 20 == 0 else 65)
        col = WASH_VERMILION + (165,) if deg % 20 == 0 else INK_MID
        d.line([(mx + math.cos(rad) * (mr + 4), my + math.sin(rad) * (mr + 4)),
                (mx + math.cos(rad) * r_out, my + math.sin(rad) * r_out)], fill=col, width=3 if deg % 20 == 0 else 1)
    draw_shaded_ellipse(canvas, (mx - mr, my - mr, mx + mr, my + mr), wash=WASH_GOLD, wash_opacity=0.45,
                        hatch_angle=-30, hatch_spacing=11, seed="nit-med")
    d = ImageDraw.Draw(canvas)
    d.ellipse((mx - mr + 10, my - mr + 10, mx + mr - 10, my + mr - 10), outline=INK_DARK, width=3)
    # Alchemical Saltpeter symbol (circle with vertical bar)
    d.line([(mx, my - mr + 10), (mx, my + mr - 10)], fill=INK_DARK, width=6)

    # Radiating cluster of acicular/prismatic nitre crystals growing from stone floor
    base_y = ay1 - 12
    # Rocky stone base
    rock_pts = [(ax0 + 18, base_y), (ax0 + 90, base_y - 75), (cx, base_y - 95),
                (ax1 - 90, base_y - 72), (ax1 - 18, base_y)]
    draw_shaded_polygon(canvas, rock_pts, wash=WASH_UMBER, wash_opacity=0.48,
                        hatch_angle=-28, hatch_spacing=6, cross_angle=42, seed="nit-rock")

    crystals = [
        (-52, 260, 32), (-34, 340, 38), (-16, 415, 44), (0, 465, 50),
        (17, 405, 42), (35, 330, 36), (54, 245, 30), (-68, 175, 26), (68, 180, 26),
    ]
    for idx, (ang_deg, length, wid) in enumerate(crystals):
        rad = math.radians(ang_deg - 90)
        px, py = cx + ang_deg * 2.2, base_y - 52
        tx, ty = px + math.cos(rad) * length, py + math.sin(rad) * length
        nx, ny = -math.sin(rad), math.cos(rad)
        sh_l = (px + math.cos(rad) * (length * 0.82) + nx * (wid / 2),
                py + math.sin(rad) * (length * 0.82) + ny * (wid / 2))
        sh_r = (px + math.cos(rad) * (length * 0.82) - nx * (wid / 2),
                py + math.sin(rad) * (length * 0.82) - ny * (wid / 2))
        b_l = (px + nx * (wid * 0.45), py + ny * (wid * 0.45))
        b_r = (px - nx * (wid * 0.45), py - ny * (wid * 0.45))
        # Left bright facet, right shaded facet
        draw_shaded_polygon(canvas, [b_l, sh_l, (tx, ty), (px, py)], wash=WASH_CREAM, wash_opacity=0.25,
                            hatch_angle=ang_deg + 15, hatch_spacing=12, width=2, seed=f"crL:{idx}")
        draw_shaded_polygon(canvas, [(px, py), (tx, ty), sh_r, b_r], wash=WASH_SLATE, wash_opacity=0.45,
                            hatch_angle=ang_deg - 35, hatch_spacing=6, width=2, seed=f"crR:{idx}")
    return canvas


def draw_alch_borax():
    canvas = make_rag_paper("alch-borax", tone_shift=0)
    box = draw_plate_border(canvas, "TAB. IV", "CHRYSOCOLLA · BORAX", "BORAX METALLORUM", "renaissance", WASH_OCHRE)
    x0, y0, x1, y1 = box

    # Apothecary laboratory back wall with arched shelf niche
    wall_mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(wall_mask).rectangle((x0, y0, x1, y1 - 280), fill=255)
    hatch_mask(canvas, wall_mask, angle_deg=0, spacing=9, width=1, color=INK_LIGHT, seed="bor-wall")

    # Background apothecary shelf with small phials
    d = ImageDraw.Draw(canvas)
    sy = y0 + 225
    d.rectangle((x0 + 40, sy, x1 - 40, sy + 20), fill=(214, 194, 160, 255), outline=INK_DARK, width=3)
    for px in [x0 + 135, x0 + 235, x1 - 235, x1 - 135]:
        draw_shaded_ellipse(canvas, (px - 28, sy - 66, px + 28, sy - 2), wash=WASH_PRUSSIAN, wash_opacity=0.3,
                            hatch_spacing=8, width=2, seed=f"ph:{px}")
        d.rectangle((px - 10, sy - 98, px + 10, sy - 64), fill=(235, 224, 198, 255), outline=INK_DARK, width=2)
        d.ellipse((px - 14, sy - 106, px + 14, sy - 94), fill=(220, 200, 168, 255), outline=INK_DARK, width=2)

    # Heavy oak workbench table in foreground
    table = [(x0, y1 - 280), (x1, y1 - 280), (x1, y1), (x0, y1)]
    draw_shaded_polygon(canvas, table, wash=WASH_UMBER, wash_opacity=0.4, hatch_angle=0, hatch_spacing=8,
                        cross_angle=-20, seed="bor-tbl")
    d = ImageDraw.Draw(canvas)
    d.line([(x0, y1 - 280), (x1, y1 - 280)], fill=INK_DARK, width=4)
    d.line([(x0, y1 - 252), (x1, y1 - 252)], fill=INK_MID, width=2)

    # Classical Renaissance bronze/stone apothecary mortar & pestle (left-center)
    mx, my = 340, y1 - 260
    # Pestle angled diagonally out of mortar
    pestle = [(mx - 15, my - 130), (mx + 125, my - 355), (mx + 158, my - 332), (mx + 22, my - 115)]
    draw_shaded_polygon(canvas, pestle, wash=WASH_OCHRE, wash_opacity=0.45, hatch_angle=-40, hatch_spacing=7, seed="pestle")
    # Mortar body (flared chalice-like bowl with turned rings)
    mortar = [
        (mx - 145, my - 190), (mx + 145, my - 190), (mx + 128, my - 160),
        (mx + 105, my - 35), (mx + 122, my + 25), (mx - 122, my + 25),
        (mx - 105, my - 35), (mx - 128, my - 160),
    ]
    draw_shaded_polygon(canvas, mortar, wash=WASH_GOLD, wash_opacity=0.42, hatch_angle=80, hatch_spacing=7,
                        cross_angle=-25, seed="mortar")
    d = ImageDraw.Draw(canvas)
    d.ellipse((mx - 145, my - 210, mx + 145, my - 170), fill=(230, 214, 182, 255), outline=INK_DARK, width=4)
    d.ellipse((mx - 118, my - 202, mx + 118, my - 178), outline=INK_MID, width=2)
    # Turned horizontal mouldings on mortar
    d.line([(mx - 115, my - 110), (mx + 115, my - 110)], fill=INK_DARK, width=3)
    d.line([(mx - 108, my - 42), (mx + 108, my - 42)], fill=INK_DARK, width=3)
    d.rectangle((mx - 132, my + 20, mx + 132, my + 48), fill=(198, 174, 134, 255), outline=INK_DARK, width=3)

    # Faceted monoclinic borax crystal prism (right foreground)
    bx, by = 665, y1 - 245
    c_top = [(bx - 22, by - 195), (bx + 42, by - 172), (bx + 18, by - 125), (bx - 52, by - 148)]
    c_l = [(bx - 52, by - 148), (bx + 18, by - 125), (bx - 8, by + 48), (bx - 78, by + 22)]
    c_r = [(bx + 18, by - 125), (bx + 42, by - 172), (bx + 84, by - 18), (bx + 54, by + 36), (bx - 8, by + 48)]
    draw_shaded_polygon(canvas, c_top, wash=WASH_CREAM, wash_opacity=0.25, hatch_spacing=12, seed="bt")
    draw_shaded_polygon(canvas, c_l, wash=WASH_SLATE, wash_opacity=0.38, hatch_angle=-35, hatch_spacing=7, seed="bl")
    draw_shaded_polygon(canvas, c_r, wash=WASH_PRUSSIAN, wash_opacity=0.48, hatch_angle=35, hatch_spacing=6, cross_angle=-30, seed="br")

    # Forged iron crucible tongs resting across foreground table
    d = ImageDraw.Draw(canvas)
    d.line([(165, y1 - 85), (540, y1 - 120), (770, y1 - 75)], fill=INK_DARK, width=9)
    d.line([(170, y1 - 55), (540, y1 - 120), (765, y1 - 145)], fill=INK_DARK, width=9)
    d.ellipse((528, y1 - 132, 552, y1 - 108), fill=(210, 195, 165, 255), outline=INK_DARK, width=3)
    return canvas


def draw_alch_antimony():
    canvas = make_rag_paper("alch-antimony", tone_shift=-3)
    box = draw_plate_border(canvas, "TAB. V", "CLAVIS PRIMA · ANTIMONIUM", "LUPUS METALLORUM", "renaissance", WASH_VERMILION)
    x0, y0, x1, y1 = box
    horizon = y0 + 540

    draw_engraved_sky(canvas, box, horizon, style="parallel",
                      clouds=[(230, y0 + 110, 120, 42), (710, y0 + 135, 115, 42)], seed="ant-sky")

    # Stone courtyard ground
    ground = [(x0, horizon), (x1, horizon), (x1, y1), (x0, y1)]
    draw_shaded_polygon(canvas, ground, wash=WASH_UMBER, wash_opacity=0.28, hatch_angle=-12, hatch_spacing=9, seed="ant-gr")

    # Blazing cupellation furnace in right background with billowing hatched smoke
    draw_brick_arch_furnace(canvas, x1 - 175, horizon + 120, 220, 310, glow=True, seed="ant-furn")
    # Billowing smoke plume from chimney
    smoke_blobs = [(x1 - 175, horizon - 210, 52, 36), (x1 - 145, horizon - 275, 68, 44),
                   (x1 - 195, horizon - 340, 82, 52), (x1 - 130, horizon - 405, 76, 46)]
    smask = Image.new("L", (W, H), 0)
    sd = ImageDraw.Draw(smask)
    for (sx, sy, srx, sry) in smoke_blobs:
        sd.ellipse((sx - srx, sy - sry, sx + srx, sy + sry), fill=255)
    apply_wash(canvas, smask, WASH_SLATE, opacity=0.35, blur=4)
    hatch_mask(canvas, smask, angle_deg=-42, spacing=7, width=1, color=INK_MID, seed="ant-smk")

    # Fallen crowned King on stone bier (lower center-left)
    king_robe = [(125, y1 - 82), (210, y1 - 148), (385, y1 - 155), (515, y1 - 135),
                 (530, y1 - 72), (485, y1 - 38), (145, y1 - 42)]
    draw_shaded_polygon(canvas, king_robe, wash=WASH_CRIMSON, wash_opacity=0.48,
                        hatch_angle=-30, hatch_spacing=7, cross_angle=25, seed="king-robe")
    # Draped mantle folds on King
    d = ImageDraw.Draw(canvas)
    d.arc((215, y1 - 148, 415, y1 - 58), 10, 175, fill=INK_DARK, width=2)
    d.arc((285, y1 - 145, 485, y1 - 52), 15, 170, fill=INK_DARK, width=2)
    # King's bearded head & royal crown
    kx, ky = 548, y1 - 122
    draw_shaded_ellipse(canvas, (kx - 42, ky - 42, kx + 42, ky + 38), wash=WASH_CREAM, wash_opacity=0.35,
                        hatch_spacing=9, width=3, seed="king-hd")
    # Beard & closed eyes
    draw_shaded_polygon(canvas, [(kx - 36, ky + 8), (kx + 28, ky + 12), (kx - 8, ky + 56)],
                        wash=WASH_UMBER, wash_opacity=0.45, hatch_angle=85, hatch_spacing=6, width=2, seed="k-brd")
    crown = [(kx - 36, ky - 32), (kx - 42, ky - 78), (kx - 16, ky - 52), (kx, ky - 88),
             (kx + 16, ky - 52), (kx + 42, ky - 78), (kx + 36, ky - 32)]
    draw_shaded_polygon(canvas, crown, wash=WASH_GOLD, wash_opacity=0.75, hatch_spacing=8, width=3, seed="king-cr")
    # Fallen royal scepter beside king
    d.line([(215, y1 - 48), (475, y1 - 56)], fill=INK_DARK, width=5)

    # Fierce engraved Renaissance Grey Wolf (Lupus Metallorum) striding/leaping over the King
    wolf_body = [
        (115, horizon + 125), (165, horizon + 82), (225, horizon + 42),
        (305, horizon + 18), (405, horizon + 12), (478, horizon - 14),  # arched spine & ruff
        (535, horizon - 28), (585, horizon + 2), (558, horizon + 42),   # snout & jaw
        (505, horizon + 55), (472, horizon + 105), (488, horizon + 188), # foreleg stepping onto king
        (452, horizon + 195), (425, horizon + 128), (378, horizon + 98),
        (292, horizon + 108), (262, horizon + 205), (218, horizon + 205), # hind leg
        (228, horizon + 132), (165, horizon + 158), (112, horizon + 198), # sweeping bushy tail
        (98, horizon + 168),
    ]
    draw_shaded_polygon(canvas, wolf_body, wash=WASH_SLATE, wash_opacity=0.52,
                        hatch_angle=-38, hatch_spacing=6, cross_angle=28, width=3, seed="wolf-body")
    d = ImageDraw.Draw(canvas)
    # Pointed wolf ears & neck ruff
    draw_shaded_polygon(canvas, [(468, horizon - 12), (482, horizon - 66), (508, horizon - 20)],
                        wash=WASH_SLATE, wash_opacity=0.52, hatch_spacing=6, width=3, seed="ear1")
    draw_shaded_polygon(canvas, [(500, horizon - 16), (520, horizon - 60), (534, horizon - 22)],
                        wash=WASH_SLATE, wash_opacity=0.52, hatch_spacing=6, width=3, seed="ear2")
    # Fierce open jaws, fangs & eye
    d.polygon([(530, horizon + 12), (585, horizon + 6), (562, horizon + 36), (522, horizon + 32)],
              fill=(160, 48, 38, 225), outline=INK_DARK)
    for fx in [546, 560, 572]:
        d.polygon([(fx, horizon + 10), (fx + 4, horizon + 22), (fx + 8, horizon + 10)], fill=(248, 240, 224, 255))
    d.ellipse((502, horizon - 10, 516, horizon + 2), fill=INK_DARK)
    # Antimony orb-and-cross emblem floating in upper left sky
    ex, ey = 210, y0 + 185
    draw_shaded_ellipse(canvas, (ex - 38, ey - 38, ex + 38, ey + 38), wash=WASH_GOLD, wash_opacity=0.42, hatch_spacing=10, seed="ant-emb")
    d.line([(ex, ey - 38), (ex, ey - 98)], fill=INK_DARK, width=5)
    d.line([(ex - 28, ey - 72), (ex + 28, ey - 72)], fill=INK_DARK, width=5)
    return canvas


def draw_alch_white_eagle():
    canvas = make_rag_paper("alch-white-eagle", tone_shift=3)
    box = draw_plate_border(canvas, "TAB. VI", "SUBLIMATIO · AQUILA", "AQUILA ALBA", "renaissance", WASH_PRUSSIAN)
    x0, y0, x1, y1 = box
    horizon = y0 + 580

    # Deep engraved sky so the white heraldic eagle stands out luminously
    draw_engraved_sky(canvas, box, horizon, style="night", seed="eagle-sky")

    # Steaming vapor plume rising from retort into sky
    steam_mask = Image.new("L", (W, H), 0)
    sd = ImageDraw.Draw(steam_mask)
    for (sx, sy, sr) in [(480, y1 - 240, 62), (450, y1 - 315, 78), (510, y1 - 370, 74), (480, y1 - 445, 92)]:
        sd.ellipse((sx - sr, sy - sr * 0.75, sx + sr, sy + sr * 0.75), fill=255)
    cream = Image.new("RGBA", (W, H), (242, 234, 214, 185))
    canvas.paste(Image.composite(cream, canvas, steam_mask))
    stipple_mask(canvas, steam_mask, count=1400, color=INK_LIGHT, seed="eagle-st")

    # Heraldic White Eagle soaring with finely cross-hatched layered wing feathers
    cx, cy = W // 2, y0 + 295
    # Layered wing feathers (left & right)
    for side in (-1, 1):
        # Upper wing covert arch
        wing_poly = [
            (cx + side * 22, cy - 22),
            (cx + side * 145, cy - 155),
            (cx + side * 320, cy - 175),
            (cx + side * 355, cy - 95),
            (cx + side * 285, cy - 15),
            (cx + side * 165, cy + 48),
            (cx + side * 28, cy + 32),
        ]
        # Bright parchment-white base so eagle pops against dark engraved sky
        wmask = Image.new("L", (W, H), 0)
        ImageDraw.Draw(wmask).polygon(wing_poly, fill=255)
        white_wash = Image.new("RGBA", (W, H), (244, 236, 218, 255))
        canvas.paste(Image.composite(white_wash, canvas, wmask))
        hatch_mask(canvas, wmask, angle_deg=side * 28, spacing=10, width=1, color=INK_LIGHT, seed=f"ew:{side}")
        d = ImageDraw.Draw(canvas)
        d.polygon(wing_poly, outline=INK_DARK, width=3)
        # Individual engraved primary flight feathers
        for fi in range(7):
            fx0 = cx + side * (120 + fi * 32)
            fy0 = cy - 40 - fi * 12
            fx1 = cx + side * (225 + fi * 24)
            fy1 = cy + 35 - fi * 28
            d.line([(fx0, fy0), (fx1, fy1)], fill=INK_DARK, width=3)
            # Fine barb hatching along each feather
            for bi in range(4):
                u = 0.25 + bi * 0.2
                bx = fx0 + (fx1 - fx0) * u
                by = fy0 + (fy1 - fy0) * u
                d.line([(bx, by), (bx - side * 10, by + 12)], fill=INK_MID, width=1)

    # Eagle torso, tail fan & fierce profile head
    tail = [(cx - 22, cy + 55), (cx - 75, cy + 165), (cx, cy + 185), (cx + 75, cy + 165), (cx + 22, cy + 55)]
    tmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(tmask).polygon(tail, fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (242, 234, 214, 255)), canvas, tmask))
    hatch_mask(canvas, tmask, angle_deg=90, spacing=8, width=1, color=INK_MID, seed="etail")
    d = ImageDraw.Draw(canvas)
    d.polygon(tail, outline=INK_DARK, width=3)

    body = [(cx, cy - 68), (cx + 42, cy - 10), (cx + 32, cy + 68), (cx, cy + 88), (cx - 32, cy + 68), (cx - 42, cy - 10)]
    bmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(bmask).polygon(body, fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (246, 238, 220, 255)), canvas, bmask))
    hatch_mask(canvas, bmask, angle_deg=-40, spacing=9, width=1, color=INK_LIGHT, seed="ebod")
    d.polygon(body, outline=INK_DARK, width=3)

    # Eagle neck, head, hooked beak & small golden crown
    head = [(cx - 18, cy - 65), (cx - 12, cy - 128), (cx + 24, cy - 135), (cx + 55, cy - 112),
            (cx + 24, cy - 104), (cx + 18, cy - 65)]
    hmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(hmask).polygon(head, fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (246, 238, 220, 255)), canvas, hmask))
    d.polygon(head, outline=INK_DARK, width=3)
    d.ellipse((cx + 8, cy - 122, cx + 18, cy - 112), fill=INK_DARK)

    # Lower laboratory table with charcoal brazier & glass retort/alembic
    table = [(x0, horizon), (x1, horizon), (x1, y1), (x0, y1)]
    draw_shaded_polygon(canvas, table, wash=WASH_UMBER, wash_opacity=0.38, hatch_angle=0, hatch_spacing=8, seed="eag-tbl")

    # Iron tripod brazier with glowing coals
    bx, by = W // 2, y1 - 85
    draw_shaded_polygon(canvas, [(bx - 95, by - 75), (bx + 95, by - 75), (bx + 68, by - 12), (bx - 68, by - 12)],
                        wash=WASH_VERMILION, wash_opacity=0.45, hatch_angle=-35, hatch_spacing=7, cross_angle=35, seed="braz")
    d = ImageDraw.Draw(canvas)
    d.line([(bx - 75, by - 12), (bx - 105, by + 55)], fill=INK_DARK, width=8)
    d.line([(bx + 75, by - 12), (bx + 105, by + 55)], fill=INK_DARK, width=8)
    d.line([(bx, by - 12), (bx, by + 55)], fill=INK_DARK, width=7)

    # Glass retort resting on brazier with curved condensing spout
    rx, ry = bx, by - 145
    draw_shaded_ellipse(canvas, (rx - 86, ry - 72, rx + 86, ry + 72), wash=WASH_SILVER, wash_opacity=0.32,
                        hatch_angle=-30, hatch_spacing=10, width=4, seed="retort")
    draw_beaker_highlights(d, rx, ry, 86, 72)
    # Long curved retort spout angling to receiver flask on right
    spout = [(rx + 42, ry - 58), (rx + 185, ry - 20), (rx + 235, ry + 55), (rx + 215, ry + 65),
             (rx + 168, ry + 2), (rx + 56, ry - 26)]
    draw_shaded_polygon(canvas, spout, wash=WASH_SILVER, wash_opacity=0.28, hatch_spacing=12, width=3, seed="spout")
    draw_shaded_ellipse(canvas, (rx + 195, ry + 52, rx + 295, ry + 152), wash=WASH_GOLD, wash_opacity=0.4,
                        hatch_spacing=9, width=3, seed="recv")
    return canvas


def draw_alch_fermentatio():
    canvas = make_rag_paper("alch-fermentatio", tone_shift=1)
    box = draw_plate_border(canvas, "TAB. VII", "FERMENTATIO SOLIS", "FERMENTATIO", "renaissance", WASH_GOLD)
    x0, y0, x1, y1 = box
    d = ImageDraw.Draw(canvas)

    # Background Rosarium radial engraving halo
    cx, cy = W // 2, y0 + 470
    draw_engraved_sky(canvas, box, y1 - 145, style="radial", sun_pos=(cx, cy - 80), seed="ferm-rad")

    # Stone pedestal base
    draw_shaded_polygon(canvas, [(x0, y1 - 145), (x1, y1 - 145), (x1, y1), (x0, y1)],
                        wash=WASH_UMBER, wash_opacity=0.35, hatch_angle=0, hatch_spacing=8, seed="ferm-fl")

    # Iron tripod stand
    d = ImageDraw.Draw(canvas)
    d.line([(cx - 125, y1 - 185), (cx - 155, y1 - 35)], fill=INK_DARK, width=10)
    d.line([(cx + 125, y1 - 185), (cx + 155, y1 - 35)], fill=INK_DARK, width=10)
    d.line([(cx, y1 - 185), (cx, y1 - 35)], fill=INK_DARK, width=8)
    d.rectangle((cx - 140, y1 - 205, cx + 140, y1 - 180), fill=(182, 162, 134, 255), outline=INK_DARK, width=4)

    # Rosarium-style bulbous glass vessel (Cucurbit)
    vx, vy, vrx, vry = cx, y1 - 355, 165, 165
    draw_shaded_ellipse(canvas, (vx - vrx, vy - vry, vx + vrx, vy + vry), wash=WASH_CREAM, wash_opacity=0.2,
                        hatch_angle=-35, hatch_spacing=12, width=4, seed="ferm-ves")
    # Swirling golden fermenting elixir in lower two-thirds of vessel
    liq_mask = Image.new("L", (W, H), 0)
    ld = ImageDraw.Draw(liq_mask)
    ld.pieslice((vx - vrx + 10, vy - vry + 10, vx + vrx - 10, vy + vry - 10), 10, 170, fill=255)
    apply_wash(canvas, liq_mask, WASH_GOLD, opacity=0.62, blur=2)
    hatch_mask(canvas, liq_mask, angle_deg=-15, spacing=8, width=2, color=(122, 76, 18, 175), seed="ferm-liq")
    stipple_mask(canvas, liq_mask, count=900, color=(156, 52, 24, 175), r_range=(1, 3), seed="ferm-bub")

    # Vessel neck & flared collar
    d = ImageDraw.Draw(canvas)
    d.rectangle((vx - 52, vy - vry - 85, vx + 52, vy - vry + 12), fill=(238, 228, 204, 200), outline=INK_DARK, width=4)
    d.ellipse((vx - 64, vy - vry - 96, vx + 64, vy - vry - 74), fill=(238, 228, 204, 255), outline=INK_DARK, width=4)
    draw_beaker_highlights(d, vx, vy, vrx, vry)

    # Curling engraved grapevine tendrils & clusters emerging symmetrically from the vessel neck
    for side in (-1, 1):
        pts = [
            (vx + side * 22, vy - vry - 82),
            (vx + side * 95, vy - vry - 115),
            (vx + side * 175, vy - vry - 55),
            (vx + side * 235, vy - vry + 35),
            (vx + side * 205, vy - vry + 135),
        ]
        d.line(pts, fill=INK_DARK, width=5)
        # Vine leaves & grape clusters
        for (gx, gy) in [(vx + side * 145, vy - vry - 88), (vx + side * 225, vy - vry + 15)]:
            draw_shaded_polygon(canvas, [(gx, gy - 32), (gx + side * 34, gy - 10), (gx + side * 22, gy + 28),
                                         (gx - side * 18, gy + 18)],
                                wash=WASH_VERDIGRIS, wash_opacity=0.48, hatch_spacing=7, width=2, seed=f"vl:{gx}")
        # Cluster of golden grapes
        for r_idx, (dx, dy) in enumerate([(0, 0), (14, 6), (-12, 8), (6, 20), (-8, 22), (0, 34)]):
            ex, ey = vx + side * 195 + dx * side, vy - vry + 80 + dy
            d.ellipse((ex - 9, ey - 9, ex + 9, ey + 9), fill=(WASH_GOLD[0], WASH_GOLD[1], WASH_GOLD[2], 210), outline=INK_DARK, width=2)

    # Rising engraved Phoenix crowned with golden halo emerging above vessel mouth
    px, py = vx, vy - vry - 175
    for side in (-1, 1):
        pwing = [
            (px + side * 14, py + 28), (px + side * 78, py - 42), (px + side * 155, py - 118),
            (px + side * 238, py - 115), (px + side * 218, py - 58), (px + side * 185, py - 18),
            (px + side * 135, py + 15), (px + side * 72, py + 38), (px + side * 18, py + 52),
        ]
        draw_shaded_polygon(canvas, pwing, wash=WASH_VERMILION, wash_opacity=0.55,
                            hatch_angle=side * 32, hatch_spacing=7, width=3, seed=f"phw:{side}")
        d = ImageDraw.Draw(canvas)
        for fi in range(5):
            d.line([(px + side * (55 + fi * 28), py + 18 - fi * 16),
                    (px + side * (135 + fi * 22), py - 25 - fi * 20)], fill=INK_DARK, width=2)
    pbody = [(px, py - 62), (px + 28, py - 8), (px + 22, py + 62), (px, py + 88), (px - 22, py + 62), (px - 28, py - 8)]
    draw_shaded_polygon(canvas, pbody, wash=WASH_GOLD, wash_opacity=0.65, hatch_spacing=7, width=3, seed="phb")
    d = ImageDraw.Draw(canvas)
    # Phoenix crest plumes & solar nimbus
    d.ellipse((px - 48, py - 112, px + 48, py - 16), outline=WASH_GOLD + (235,), width=3)
    d.ellipse((px - 54, py - 118, px + 54, py - 10), outline=INK_MID, width=1)
    d.line([(px, py - 62), (px - 20, py - 102)], fill=INK_DARK, width=3)
    d.line([(px, py - 62), (px, py - 110)], fill=INK_DARK, width=3)
    d.line([(px, py - 62), (px + 20, py - 102)], fill=INK_DARK, width=3)
    return canvas


def draw_alch_mercury():
    canvas = make_rag_paper("alch-mercury", tone_shift=0)
    box = draw_plate_border(canvas, "TAB. VIII", "AZOTH · ARGENTUM VIVUM", "MERCURIUS PHILOSOPHORUM", "renaissance", WASH_PRUSSIAN)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Subtle engraved horizontal sky behind upper composition
    draw_engraved_sky(canvas, box, y1 - 240, style="parallel",
                      clouds=[(210, y0 + 250, 105, 36), (750, y0 + 250, 105, 36)], seed="merc-sky")

    # Engraved Sun (left) and Crescent Moon (right) flanking the staff
    draw_engraved_sun(canvas, x0 + 135, y0 + 170, 52, with_face=True, rays=12, wash=WASH_GOLD)
    draw_engraved_crescent(canvas, x1 - 135, y0 + 170, 54, facing="left", wash=WASH_PRUSSIAN)

    # Stone pedestal floor
    draw_shaded_polygon(canvas, [(x0, y1 - 125), (x1, y1 - 125), (x1, y1), (x0, y1)],
                        wash=WASH_UMBER, wash_opacity=0.35, hatch_angle=0, hatch_spacing=8, seed="merc-fl")

    # Ornate Lunar-Solar Goblet at bottom center
    gy = y1 - 230
    cup = [(cx - 125, gy - 85), (cx + 125, gy - 85), (cx + 92, gy + 15), (cx + 26, gy + 45),
           (cx + 22, gy + 115), (cx + 102, gy + 155), (cx - 102, gy + 155),
           (cx - 22, gy + 115), (cx - 26, gy + 45), (cx - 92, gy + 15)]
    draw_shaded_polygon(canvas, cup, wash=WASH_GOLD, wash_opacity=0.5, hatch_angle=82, hatch_spacing=7,
                        cross_angle=-20, width=3, seed="goblet")
    d = ImageDraw.Draw(canvas)
    d.ellipse((cx - 125, gy - 102, cx + 125, gy - 68), fill=(238, 226, 198, 255), outline=INK_DARK, width=4)
    # Central caduceus staff rising from goblet
    staff_top = y0 + 135
    d.rectangle((cx - 11, staff_top, cx + 11, gy - 72), fill=(208, 178, 118, 255), outline=INK_DARK, width=3)
    draw_shaded_ellipse(canvas, (cx - 30, staff_top - 32, cx + 30, staff_top + 28), wash=WASH_GOLD, wash_opacity=0.65,
                        hatch_spacing=8, width=3, seed="staff-orb")

    # Spread engraved Caduceus Wings at top of staff
    for side in (-1, 1):
        wpoly = [(cx + side * 14, staff_top + 12), (cx + side * 125, staff_top - 68),
                 (cx + side * 245, staff_top - 48), (cx + side * 210, staff_top + 28),
                 (cx + side * 115, staff_top + 68), (cx + side * 14, staff_top + 48)]
        draw_shaded_polygon(canvas, wpoly, wash=WASH_CREAM, wash_opacity=0.35,
                            hatch_angle=side * 25, hatch_spacing=7, width=3, seed=f"cw:{side}")
        for fi in range(5):
            d.line([(cx + side * (45 + fi * 35), staff_top + 25),
                    (cx + side * (115 + fi * 28), staff_top - 15 + fi * 12)], fill=INK_DARK, width=2)

    # Two intricately hatched entwining serpents (Solar gold & Lunar slate-blue)
    for phase, wash_col, s_name in [(0, WASH_GOLD, "s1"), (math.pi, WASH_PRUSSIAN, "s2")]:
        pts_l, pts_r = [], []
        steps = 48
        y_start, y_end = gy - 75, staff_top + 78
        for i in range(steps + 1):
            u = i / steps
            yy = y_start + (y_end - y_start) * u
            amp = 108 * math.sin(u * math.pi * 0.92 + 0.12)
            xx = cx + math.sin(u * math.pi * 3.0 + phase) * amp
            thick = 18 * (1 - 0.35 * u) + 6
            pts_l.append((xx - thick, yy))
            pts_r.append((xx + thick, yy))
        poly = pts_l + list(reversed(pts_r))
        draw_shaded_polygon(canvas, poly, wash=wash_col, wash_opacity=0.52,
                            hatch_angle=45 if phase == 0 else -45, hatch_spacing=6, width=3, seed=s_name)
        # Serpent head facing inward near top of staff
        hx, hy = pts_l[-1][0] + 12, y_end
        draw_shaded_ellipse(canvas, (hx - 22, hy - 14, hx + 22, hy + 14), wash=wash_col, wash_opacity=0.6,
                            hatch_spacing=7, width=3, seed=s_name + "hd")
    return canvas


def draw_alch_coagulatio():
    canvas = make_rag_paper("alch-coagulatio", tone_shift=-1)
    box = draw_plate_border(canvas, "TAB. IX", "FIXATIO · COAGULATIO", "COAGULATIO", "baroque", WASH_CRIMSON)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Dark cross-hatched studio chamber background to make glowing philosopher's stone pop
    bg_mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(bg_mask).rectangle((x0, y0, x1, y1 - 240), fill=255)
    apply_wash(canvas, bg_mask, WASH_UMBER, opacity=0.22, blur=1)
    hatch_mask(canvas, bg_mask, angle_deg=-32, spacing=9, width=1, color=INK_LIGHT, seed="coag-bg")

    # Gentle sand-bath brick furnace (Balneum Arena) in lower half
    draw_brick_arch_furnace(canvas, cx, y1 - 20, 440, 295, glow=True, seed="coag-furn")
    # Sand bath rim & stippled sand mound on top of furnace
    sand_y = y1 - 315
    sand_mound = [(cx - 195, sand_y), (cx - 160, sand_y - 45), (cx + 160, sand_y - 45), (cx + 195, sand_y)]
    draw_shaded_polygon(canvas, sand_mound, wash=WASH_OCHRE, wash_opacity=0.45, hatch_spacing=None, width=3, seed="sand")
    smask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(smask).polygon(sand_mound, fill=255)
    stipple_mask(canvas, smask, count=1400, color=INK_MID, seed="sand-st")

    # Sealed Hermetic Oval Flask (Philosophical Egg / Vas Hermeticum) nestled in sand
    fx, fy, frx, fry = cx, sand_y - 225, 168, 225
    # Luminous engraved aura rays around the flask
    d = ImageDraw.Draw(canvas)
    for deg in range(0, 360, 8):
        rad = math.radians(deg)
        r0 = 190
        r1 = 275 + (45 if deg % 16 == 0 else 0)
        d.line([(fx + math.cos(rad) * r0, fy + math.sin(rad) * r0),
                (fx + math.cos(rad) * r1, fy + math.sin(rad) * r1)], fill=INK_MID, width=2 if deg % 16 == 0 else 1)

    # Clear parchment interior of glass egg
    emask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(emask).ellipse((fx - frx, fy - fry, fx + frx, fy + fry), fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (242, 234, 214, 245)), canvas, emask))
    hatch_mask(canvas, emask, angle_deg=-40, spacing=13, width=1, color=INK_LIGHT, seed="egg-in")
    d = ImageDraw.Draw(canvas)
    d.ellipse((fx - frx, fy - fry, fx + frx, fy + fry), outline=INK_DARK, width=5)
    d.ellipse((fx - frx + 8, fy - fry + 8, fx + frx - 8, fy + fry - 8), outline=INK_MID, width=2)
    # Hermetic wax seal & twisted neck at apex of egg
    draw_shaded_polygon(canvas, [(fx - 26, fy - fry - 5), (fx - 16, fy - fry - 72),
                                 (fx + 16, fy - fry - 72), (fx + 26, fy - fry - 5)],
                        wash=WASH_VERMILION, wash_opacity=0.65, hatch_spacing=7, width=3, seed="seal")
    draw_shaded_ellipse(canvas, (fx - 22, fy - fry - 84, fx + 22, fy - fry - 48), wash=WASH_VERMILION,
                        wash_opacity=0.72, hatch_spacing=8, width=3, seed="seal-top")

    # Faceted Octahedral Philosopher's Stone crystallizing inside the flask
    sr = 108
    top_pt = (fx, fy - sr - 15)
    bot_pt = (fx, fy + sr + 15)
    mid_l = (fx - sr, fy)
    mid_c = (fx - 12, fy + 22)
    mid_r = (fx + sr, fy)
    draw_shaded_polygon(canvas, [top_pt, mid_l, mid_c], wash=WASH_VERMILION, wash_opacity=0.42, hatch_angle=-30, hatch_spacing=10, width=3, seed="st1")
    draw_shaded_polygon(canvas, [top_pt, mid_c, mid_r], wash=WASH_CRIMSON, wash_opacity=0.62, hatch_angle=35, hatch_spacing=6, width=3, seed="st2")
    draw_shaded_polygon(canvas, [bot_pt, mid_l, mid_c], wash=WASH_GOLD, wash_opacity=0.55, hatch_angle=25, hatch_spacing=8, width=3, seed="st3")
    draw_shaded_polygon(canvas, [bot_pt, mid_c, mid_r], wash=WASH_CRIMSON, wash_opacity=0.72, hatch_angle=-35, hatch_spacing=5, cross_angle=35, width=3, seed="st4")
    # Radiating crystallization lines inside the egg
    for deg in range(0, 360, 15):
        rad = math.radians(deg)
        d.line([(fx + math.cos(rad) * 116, fy + math.sin(rad) * 116),
                (fx + math.cos(rad) * 148, fy + math.sin(rad) * 155)], fill=INK_MID, width=1)
    draw_beaker_highlights(d, fx, fy, frx, fry)
    return canvas


def draw_alch_circulatio():
    canvas = make_rag_paper("alch-circulatio", tone_shift=1)
    box = draw_plate_border(canvas, "TAB. X", "VAS PELICANUS", "CIRCULATIO · PELICANUS", "renaissance", WASH_PRUSSIAN)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Fine horizontal engraved laboratory backdrop
    draw_engraved_sky(canvas, box, y1 - 155, style="parallel", seed="circ-bg")
    draw_shaded_polygon(canvas, [(x0, y1 - 155), (x1, y1 - 155), (x1, y1), (x0, y1)],
                        wash=WASH_UMBER, wash_opacity=0.35, hatch_angle=0, hatch_spacing=8, seed="circ-fl")

    # Small tripod stove beneath pelican
    d = ImageDraw.Draw(canvas)
    by = y1 - 175
    draw_shaded_polygon(canvas, [(cx - 115, by), (cx + 115, by), (cx + 95, by + 95), (cx - 95, by + 95)],
                        wash=WASH_VERMILION, wash_opacity=0.42, hatch_angle=-35, hatch_spacing=7, cross_angle=35, seed="pel-st")
    d.line([(cx - 92, by + 95), (cx - 125, y1 - 28)], fill=INK_DARK, width=9)
    d.line([(cx + 92, by + 95), (cx + 125, y1 - 28)], fill=INK_DARK, width=9)

    # Authentic Pelican Circulation Vessel (Pelicanus)
    # 1. Twin curved glass side-return tubes looping gracefully from head to belly
    belly_y = by - 115
    head_y = y0 + 235
    for side in (-1, 1):
        outer_pts = []
        inner_pts = []
        for i in range(25):
            u = i / 24
            ang = math.radians(-85 + 175 * u)
            rx_o = 235
            ry_o = (belly_y - head_y) / 2 + 12
            cy_mid = (belly_y + head_y) / 2
            ox = cx + side * (40 + math.cos(ang) * rx_o)
            oy = cy_mid + math.sin(ang) * ry_o
            ix = cx + side * (40 + math.cos(ang) * (rx_o - 34))
            iy = cy_mid + math.sin(ang) * (ry_o - 28)
            outer_pts.append((ox, oy))
            inner_pts.append((ix, iy))
        tube_poly = outer_pts + list(reversed(inner_pts))
        draw_shaded_polygon(canvas, tube_poly, wash=WASH_SILVER, wash_opacity=0.38,
                            hatch_angle=side * 40, hatch_spacing=9, width=4, seed=f"ptube:{side}")
        # Ascending/descending circulation arrows engraved beside tubes
        ay = (belly_y + head_y) // 2
        ax = cx + side * 310
        d.line([(ax, ay - 65), (ax, ay + 65)], fill=INK_DARK, width=3)
        # Downward return arrow
        d.polygon([(ax, ay + 75), (ax - 10, ay + 52), (ax + 10, ay + 52)], fill=INK_DARK)

    # 2. Central bulbous belly & slender neck & domed head
    draw_shaded_ellipse(canvas, (cx - 142, belly_y - 118, cx + 142, belly_y + 118),
                        wash=WASH_CREAM, wash_opacity=0.22, hatch_angle=-35, hatch_spacing=11, width=5, seed="pel-bel")
    # Amber liquid in lower belly
    lmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(lmask).pieslice((cx - 134, belly_y - 110, cx + 134, belly_y + 110), 18, 162, fill=255)
    apply_wash(canvas, lmask, WASH_GOLD, opacity=0.55, blur=2)
    hatch_mask(canvas, lmask, angle_deg=0, spacing=7, width=2, color=(120, 74, 22, 165), seed="pel-liq")

    # Neck & head
    neck = [(cx - 54, belly_y - 102), (cx - 42, head_y + 62), (cx + 42, head_y + 62), (cx + 54, belly_y - 102)]
    draw_shaded_polygon(canvas, neck, wash=WASH_SILVER, wash_opacity=0.24, hatch_spacing=12, width=4, seed="pel-nk")
    draw_shaded_ellipse(canvas, (cx - 88, head_y - 78, cx + 88, head_y + 78),
                        wash=WASH_CREAM, wash_opacity=0.22, hatch_angle=-30, hatch_spacing=11, width=5, seed="pel-hd")

    # Stippled ascending vapor clouds inside central neck & head
    vmask = Image.new("L", (W, H), 0)
    vd = ImageDraw.Draw(vmask)
    for (vx, vy, vr) in [(cx, belly_y - 60, 48), (cx - 8, belly_y - 140, 34), (cx + 6, belly_y - 210, 32), (cx, head_y, 58)]:
        vd.ellipse((vx - vr, vy - vr, vx + vr, vy + vr), fill=255)
    stipple_mask(canvas, vmask, count=1500, color=INK_MID, r_range=(1, 2), seed="pel-vap")
    draw_beaker_highlights(d, cx, belly_y, 142, 118)
    draw_beaker_highlights(d, cx, head_y, 88, 78)
    return canvas


def draw_alch_crucible():
    canvas = make_rag_paper("alch-crucible", tone_shift=-3)
    box = draw_plate_border(canvas, "TAB. XI", "IGNIS PROBATIONIS", "CRUCIBULUM", "renaissance", WASH_VERMILION)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Dark vaulted brick athanor furnace filling the lower/background chamber
    bg = Image.new("L", (W, H), 0)
    ImageDraw.Draw(bg).rectangle((x0, y0, x1, y1), fill=255)
    apply_wash(canvas, bg, WASH_UMBER, opacity=0.25, blur=1)
    hatch_mask(canvas, bg, angle_deg=-35, spacing=8, width=1, color=INK_MID, seed="cruc-bg")

    draw_brick_arch_furnace(canvas, cx, y1 - 15, 580, 410, glow=True, seed="cruc-athanor")

    # Radiant incandescent clay crucible held above furnace mouth
    crx, cry = cx, y0 + 365
    # Radiant heat aura behind crucible
    aura = Image.new("L", (W, H), 0)
    ImageDraw.Draw(aura).ellipse((crx - 210, cry - 190, crx + 210, cry + 190), fill=255)
    apply_wash(canvas, aura, WASH_GOLD, opacity=0.45, blur=24)
    d = ImageDraw.Draw(canvas)
    for deg in range(0, 360, 10):
        rad = math.radians(deg)
        d.line([(crx + math.cos(rad) * 120, cry + math.sin(rad) * 120),
                (crx + math.cos(rad) * (185 + (deg % 20) * 3), cry + math.sin(rad) * (185 + (deg % 20) * 3))],
               fill=WASH_VERMILION + (145,), width=2)

    # Forged iron tongs gripping the crucible from upper left
    d.line([(x0 + 18, y0 + 145), (crx - 135, cry - 18), (crx - 98, cry + 12)], fill=INK_DARK, width=14)
    d.line([(x0 + 48, y0 + 85), (crx - 135, cry - 18), (crx + 115, cry - 15), (crx + 98, cry + 18)], fill=INK_DARK, width=14)
    d.ellipse((crx - 152, cry - 35, crx - 118, cry - 1), fill=(195, 178, 150, 255), outline=INK_DARK, width=4)

    # Clay crucible body (tapered classical cup with pouring lip)
    cruc_poly = [(crx - 115, cry - 72), (crx + 115, cry - 72), (crx + 82, cry + 98),
                 (crx + 56, cry + 128), (crx - 56, cry + 128), (crx - 82, cry + 98)]
    draw_shaded_polygon(canvas, cruc_poly, wash=WASH_VERMILION, wash_opacity=0.58,
                        hatch_angle=-35, hatch_spacing=6, cross_angle=35, width=4, seed="cruc-body")
    # Molten golden metal glowing at crucible rim
    draw_shaded_ellipse(canvas, (crx - 115, cry - 94, crx + 115, cry - 50), wash=WASH_GOLD, wash_opacity=0.82,
                        hatch_spacing=None, width=4, seed="cruc-rim")
    # Rising engraved sparks & smoke wisps
    rng = rng_for("cruc-sparks")
    for _ in range(55):
        sx = crx + rng.randint(-155, 155)
        sy = cry - rng.randint(85, 290)
        sl = rng.randint(8, 22)
        d.line([(sx, sy), (sx + rng.randint(-6, 6), sy - sl)], fill=WASH_VERMILION + (220,), width=3)
        d.ellipse((sx - 3, sy - 3, sx + 3, sy + 3), fill=WASH_GOLD + (240,))
    return canvas


def draw_alch_projectio():
    canvas = make_rag_paper("alch-projectio", tone_shift=2)
    box = draw_plate_border(canvas, "TAB. XII", "OPUS CONSUMMATUM", "PROJECTIO", "baroque", WASH_GOLD)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Fine engraved sunburst rays radiating upward from the crucible
    crx, cry = cx, y1 - 195
    draw_engraved_sky(canvas, box, y1 - 85, style="radial", sun_pos=(crx, cry - 40), seed="proj-rays")

    # Stone altar table & glowing molten crucible at bottom center
    draw_shaded_polygon(canvas, [(x0, y1 - 95), (x1, y1 - 95), (x1, y1), (x0, y1)],
                        wash=WASH_UMBER, wash_opacity=0.38, hatch_angle=0, hatch_spacing=8, seed="proj-fl")
    cruc = [(crx - 135, cry - 55), (crx + 135, cry - 55), (crx + 95, cry + 105), (crx - 95, cry + 105)]
    draw_shaded_polygon(canvas, cruc, wash=WASH_UMBER, wash_opacity=0.52, hatch_angle=-35, hatch_spacing=6,
                        cross_angle=35, width=4, seed="proj-cr")
    draw_shaded_ellipse(canvas, (crx - 135, cry - 80, crx + 135, cry - 30), wash=WASH_GOLD, wash_opacity=0.85,
                        hatch_spacing=None, width=4, seed="proj-molt")

    # Engraved alchemist's cuffed Renaissance sleeve & hand descending from upper right
    sleeve = [(x1, y0 + 55), (x1, y0 + 235), (cx + 155, y0 + 285), (cx + 118, y0 + 135)]
    draw_shaded_polygon(canvas, sleeve, wash=WASH_PRUSSIAN, wash_opacity=0.48,
                        hatch_angle=-32, hatch_spacing=6, cross_angle=25, width=4, seed="sleeve")
    # Pleated linen cuff
    cuff = [(cx + 118, y0 + 135), (cx + 155, y0 + 285), (cx + 102, y0 + 292), (cx + 76, y0 + 152)]
    draw_shaded_polygon(canvas, cuff, wash=WASH_CREAM, wash_opacity=0.3, hatch_angle=75, hatch_spacing=8, width=3, seed="cuff")
    # Detailed engraved hand & pinched fingers holding folded paper packet
    hand = [(cx + 82, y0 + 165), (cx + 12, y0 + 185), (cx - 48, y0 + 225), (cx - 32, y0 + 245),
            (cx + 18, y0 + 228), (cx - 12, y0 + 275), (cx + 12, y0 + 290), (cx + 52, y0 + 265),
            (cx + 98, y0 + 278)]
    draw_shaded_polygon(canvas, hand, wash=WASH_CREAM, wash_opacity=0.35, hatch_angle=-40, hatch_spacing=8, width=3, seed="hand")
    # Folded paper packet of Red Tincture
    pkt = [(cx - 58, y0 + 220), (cx - 12, y0 + 235), (cx - 28, y0 + 285), (cx - 82, y0 + 255)]
    draw_shaded_polygon(canvas, pkt, wash=WASH_VERMILION, wash_opacity=0.42, hatch_spacing=9, width=3, seed="pkt")

    # Cascading stippled stream of vermilion Powder of Projection falling into molten gold
    stream_mask = Image.new("L", (W, H), 0)
    sd = ImageDraw.Draw(stream_mask)
    sd.polygon([(cx - 42, y0 + 272), (cx - 20, y0 + 272), (crx + 48, cry - 45), (crx - 48, cry - 45)], fill=255)
    apply_wash(canvas, stream_mask, WASH_VERMILION, opacity=0.38, blur=6)
    stipple_mask(canvas, stream_mask, count=2200, color=(165, 38, 24, 235), r_range=(1, 3), seed="proj-pow")

    # Golden sunburst stars erupting from crucible surface
    d = ImageDraw.Draw(canvas)
    for (sx, sy, sr) in [(crx - 145, cry - 135, 22), (crx + 155, cry - 125, 24),
                         (crx - 210, cry - 245, 18), (crx + 200, cry - 265, 18)]:
        for k in range(8):
            ang = math.radians(k * 45)
            d.line([(sx, sy), (sx + math.cos(ang) * sr, sy + math.sin(ang) * sr)], fill=INK_DARK, width=2)
    return canvas


def draw_alch_aqua_regia():
    canvas = make_rag_paper("alch-aqua-regia", tone_shift=0)
    box = draw_plate_border(canvas, "TAB. XIII", "AQUA REGIS · SOLVENS", "AQUA REGIA", "baroque", WASH_GOLD)
    x0, y0, x1, y1 = box
    d = ImageDraw.Draw(canvas)

    # Baroque ornamental acanthus scrollwork framing upper corners & sides
    for side in (-1, 1):
        scx = W // 2 + side * 265
        for ry in [y0 + 155, y0 + 365, y0 + 575]:
            d.arc((scx - 72, ry - 72, scx + 72, ry + 72), 0, 270, fill=INK_MID, width=3)
            d.arc((scx - 52, ry - 52, scx + 52, ry + 52), 40, 310, fill=INK_LIGHT, width=2)
            d.ellipse((scx - 8, ry - 8, scx + 8, ry + 8), fill=WASH_GOLD + (180,), outline=INK)

    # Stone pedestal at bottom
    draw_shaded_polygon(canvas, [(x0, y1 - 120), (x1, y1 - 120), (x1, y1), (x0, y1)],
                        wash=WASH_UMBER, wash_opacity=0.35, hatch_angle=0, hatch_spacing=8, seed="ar-fl")

    # Crowned Baroque Lion-Ewer tilted in upper left pouring golden acid
    lx, ly = x0 + 235, y0 + 295
    # Classical sculpted baroque ewer body with pouring beak spout
    ewer = [
        (lx - 102, ly - 58), (lx - 42, ly - 98), (lx + 52, ly - 86),
        (lx + 152, ly - 10), (lx + 125, ly + 25), (lx + 65, ly + 88),
        (lx - 35, ly + 108), (lx - 115, ly + 68), (lx - 125, ly - 8),
    ]
    draw_shaded_polygon(canvas, ewer, wash=WASH_GOLD, wash_opacity=0.55,
                        hatch_angle=-30, hatch_spacing=7, cross_angle=30, width=4, seed="ewer")
    # Embossed heraldic Lion-Head relief medallion on ewer belly
    draw_shaded_ellipse(canvas, (lx - 58, ly - 48, lx + 48, ly + 58), wash=WASH_OCHRE, wash_opacity=0.62,
                        hatch_angle=45, hatch_spacing=7, width=3, seed="lion-m")
    d = ImageDraw.Draw(canvas)
    # Lion eyes, brow & mane tufts
    for deg in range(0, 360, 24):
        rad = math.radians(deg)
        d.line([(lx - 5 + math.cos(rad) * 38, ly + 5 + math.sin(rad) * 38),
                (lx - 5 + math.cos(rad) * 56, ly + 5 + math.sin(rad) * 56)], fill=INK_DARK, width=2)
    d.ellipse((lx - 26, ly - 10, lx - 14, ly + 2), fill=INK_DARK)
    d.ellipse((lx + 6, ly - 10, lx + 18, ly + 2), fill=INK_DARK)
    d.polygon([(lx - 12, ly + 12), (lx + 4, ly + 12), (lx - 4, ly + 24)], fill=INK_DARK)
    # Royal crown atop ewer lid
    crown = [(lx - 58, ly - 88), (lx - 68, ly - 152), (lx - 24, ly - 118), (lx + 4, ly - 165),
             (lx + 32, ly - 118), (lx + 62, ly - 148), (lx + 46, ly - 84)]
    draw_shaded_polygon(canvas, crown, wash=WASH_GOLD, wash_opacity=0.75, hatch_spacing=8, width=3, seed="ar-cr")
    # Ornate S-scroll handle on left of ewer
    d.arc((lx - 195, ly - 78, lx - 75, ly + 98), 85, 295, fill=INK_DARK, width=10)
    d.arc((lx - 185, ly - 68, lx - 85, ly + 88), 85, 295, fill=WASH_GOLD + (220,), width=4)

    # Shimmering curved stream of dissolving golden acid pouring into faceted phial
    px, py = x1 - 245, y1 - 265
    stream = [(lx + 125, ly + 12), (lx + 148, ly + 22), (px + 12, py - 155), (px - 14, py - 155)]
    draw_shaded_polygon(canvas, stream, wash=WASH_GOLD, wash_opacity=0.72, hatch_angle=75, hatch_spacing=6, width=2, seed="acid-st")

    # Faceted octagonal glass phial on lower right
    phial_pts = [
        (px - 32, py - 155), (px + 32, py - 155), (px + 28, py - 88),
        (px + 115, py - 25), (px + 115, py + 95), (px + 62, py + 150),
        (px - 62, py + 150), (px - 115, py + 95), (px - 115, py - 25), (px - 28, py - 88),
    ]
    draw_shaded_polygon(canvas, phial_pts, wash=WASH_CREAM, wash_opacity=0.22, hatch_angle=-35, hatch_spacing=11, width=4, seed="phial")
    # Dissolving golden elixir inside phial with rising engraved effervescence
    fmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(fmask).polygon([(px - 108, py + 12), (px + 108, py + 12), (px + 108, py + 92),
                                   (px + 58, py + 144), (px - 58, py + 144), (px - 108, py + 92)], fill=255)
    apply_wash(canvas, fmask, WASH_GOLD, opacity=0.68, blur=2)
    hatch_mask(canvas, fmask, angle_deg=-20, spacing=7, width=2, color=(135, 82, 16, 175), seed="ar-liq")
    stipple_mask(canvas, fmask, count=800, color=INK_MID, seed="ar-bub")
    # Facet ribs on glass phial
    d = ImageDraw.Draw(canvas)
    d.line([(px - 36, py - 88), (px - 52, py - 22), (px - 52, py + 95), (px - 30, py + 150)], fill=INK_MID, width=2)
    d.line([(px + 36, py - 88), (px + 52, py - 22), (px + 52, py + 95), (px + 30, py + 150)], fill=INK_MID, width=2)
    return canvas


def draw_alch_aqua_vitae():
    canvas = make_rag_paper("alch-aqua-vitae", tone_shift=1)
    box = draw_plate_border(canvas, "TAB. XIV", "SPIRITUS VINI · SERPENTINA", "AQUA VITAE", "renaissance", WASH_PRUSSIAN)
    x0, y0, x1, y1 = box
    d = ImageDraw.Draw(canvas)

    draw_engraved_sky(canvas, box, y1 - 165, style="parallel", seed="av-bg")
    draw_shaded_polygon(canvas, [(x0, y1 - 165), (x1, y1 - 165), (x1, y1), (x0, y1)],
                        wash=WASH_UMBER, wash_opacity=0.35, hatch_angle=0, hatch_spacing=8, seed="av-fl")

    # Left: Copper Alembic dome & still pot
    ax, ay = x0 + 165, y1 - 315
    draw_shaded_polygon(canvas, [(ax - 95, ay), (ax + 95, ay), (ax + 82, ay + 165), (ax - 82, ay + 165)],
                        wash=WASH_VERMILION, wash_opacity=0.45, hatch_angle=82, hatch_spacing=7, cross_angle=-20, width=4, seed="still-b")
    draw_shaded_ellipse(canvas, (ax - 95, ay - 95, ax + 95, ay + 72), wash=WASH_OCHRE, wash_opacity=0.52,
                        hatch_angle=-35, hatch_spacing=7, width=4, seed="still-d")

    # Center: Wooden stave cooling tub containing multi-turn spiral copper condensing coil (Serpentina)
    tx, ty = W // 2 + 10, y1 - 345
    tub = [(tx - 115, ty - 145), (tx + 115, ty - 145), (tx + 98, ty + 185), (tx - 98, ty + 185)]
    draw_shaded_polygon(canvas, tub, wash=WASH_UMBER, wash_opacity=0.42, hatch_angle=90, hatch_spacing=9, width=4, seed="tub")
    d = ImageDraw.Draw(canvas)
    # Iron barrel hoops around wooden tub
    for hy in [ty - 95, ty + 15, ty + 125]:
        d.rectangle((tx - 112, hy, tx + 112, hy + 18), fill=(125, 108, 92, 220), outline=INK_DARK, width=3)
    # Cutaway window showing the spiral copper Serpentina coil inside
    cut = (tx - 82, ty - 122, tx + 82, ty + 152)
    cmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(cmask).rectangle(cut, fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (235, 228, 212, 245)), canvas, cmask))
    apply_wash(canvas, cmask, WASH_PRUSSIAN, opacity=0.28, blur=1)
    d.rectangle(cut, outline=INK_DARK, width=3)

    # Swan-neck copper pipe from alembic dome to top of serpentina coil
    d.line([(ax + 15, ay - 92), (ax + 95, ay - 195), (tx - 35, ty - 195), (tx - 45, ty - 105)], fill=INK_DARK, width=14)
    d.line([(ax + 15, ay - 92), (ax + 95, ay - 195), (tx - 35, ty - 195), (tx - 45, ty - 105)], fill=WASH_OCHRE + (235,), width=8)

    # 6-turn copper spiral coil inside tub
    for turn in range(6):
        cy_t = ty - 95 + turn * 42
        d.arc((tx - 65, cy_t, tx + 65, cy_t + 36), 0, 360, fill=INK_DARK, width=12)
        d.arc((tx - 65, cy_t, tx + 65, cy_t + 36), 0, 360, fill=WASH_GOLD + (235,), width=6)

    # Spout exiting tub to right & dripping luminous Aqua Vitae drops into crystal chalice
    cx_ch, cy_ch = x1 - 140, y1 - 215
    d.line([(tx + 62, ty + 128), (cx_ch - 12, ty + 148)], fill=INK_DARK, width=10)
    d.line([(tx + 62, ty + 128), (cx_ch - 12, ty + 148)], fill=WASH_GOLD + (235,), width=5)

    # Luminous falling drops with tiny engraved starburst rays
    for dy in [ty + 178, ty + 215, ty + 252]:
        d.polygon([(cx_ch, dy - 14), (cx_ch + 9, dy + 4), (cx_ch, dy + 12), (cx_ch - 9, dy + 4)],
                  fill=WASH_GOLD + (240,), outline=INK_DARK)
    # Fluted Crystal Chalice receiving drops
    ch_poly = [(cx_ch - 75, cy_ch + 45), (cx_ch + 75, cy_ch + 45), (cx_ch + 52, cy_ch + 128),
               (cx_ch + 16, cy_ch + 148), (cx_ch + 14, cy_ch + 195), (cx_ch + 62, cy_ch + 215),
               (cx_ch - 62, cy_ch + 215), (cx_ch - 14, cy_ch + 195), (cx_ch - 16, cy_ch + 148), (cx_ch - 52, cy_ch + 128)]
    draw_shaded_polygon(canvas, ch_poly, wash=WASH_SILVER, wash_opacity=0.35, hatch_angle=85, hatch_spacing=8, width=3, seed="chal")
    d.ellipse((cx_ch - 75, cy_ch + 32, cx_ch + 75, cy_ch + 58), fill=WASH_GOLD + (185,), outline=INK_DARK, width=3)
    return canvas


def draw_alch_raven():
    canvas = make_rag_paper("alch-raven", tone_shift=-5)
    box = draw_plate_border(canvas, "TAB. XV", "NIGREDO · PUTREFACTIO", "CAPUT CORVI", "baroque", WASH_SLATE)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Heavy dramatic intaglio chiaroscuro backdrop (Nigredo darkness)
    bg = Image.new("L", (W, H), 0)
    ImageDraw.Draw(bg).rectangle((x0, y0, x1, y1 - 150), fill=255)
    apply_wash(canvas, bg, WASH_PRUSSIAN, opacity=0.34, blur=1)
    hatch_mask(canvas, bg, angle_deg=-35, spacing=7, width=2, color=INK_MID, cross_angle=35, cross_spacing=9, seed="rav-bg")

    # Pale lunar disc centered directly behind the raven so silhouette is crisp & unmistakable
    halo = Image.new("L", (W, H), 0)
    ImageDraw.Draw(halo).ellipse((cx - 245, y0 + 195, cx + 195, y0 + 635), fill=255)
    halo = halo.filter(ImageFilter.GaussianBlur(12))
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (238, 228, 204, 240)), canvas, halo))

    # Stone slab & charred broken glass retort at lower right
    draw_shaded_polygon(canvas, [(x0, y1 - 155), (x1, y1 - 155), (x1, y1), (x0, y1)],
                        wash=WASH_UMBER, wash_opacity=0.45, hatch_angle=0, hatch_spacing=7, seed="rav-fl")
    # Charred broken retort on right
    draw_shaded_ellipse(canvas, (cx + 105, y1 - 255, cx + 285, y1 - 105), wash=WASH_UMBER, wash_opacity=0.52,
                        hatch_angle=-35, hatch_spacing=6, cross_angle=40, width=4, seed="rav-ret")
    d = ImageDraw.Draw(canvas)
    # Jagged crack across retort
    d.line([(cx + 155, y1 - 245), (cx + 185, y1 - 195), (cx + 165, y1 - 165), (cx + 215, y1 - 125)], fill=INK_DARK, width=3)

    # Weathered anatomical skull (center-left foreground)
    sx, sy = cx - 45, y1 - 245
    cranium = (sx - 122, sy - 112, sx + 122, sy + 78)
    smask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(smask).ellipse(cranium, fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (238, 228, 204, 255)), canvas, smask))
    hatch_mask(canvas, smask, angle_deg=-32, spacing=9, width=1, color=INK_LIGHT, seed="skull")
    d = ImageDraw.Draw(canvas)
    d.ellipse(cranium, outline=INK_DARK, width=4)
    # Maxilla & teeth
    jaw = [(sx - 72, sy + 35), (sx + 72, sy + 35), (sx + 56, sy + 115), (sx - 56, sy + 115)]
    draw_shaded_polygon(canvas, jaw, wash=WASH_CREAM, wash_opacity=0.3, hatch_spacing=10, width=4, seed="jaw")
    for tx in range(sx - 44, sx + 48, 18):
        d.line([(tx, sy + 75), (tx, sy + 115)], fill=INK_DARK, width=2)
    # Deep cross-hatched eye sockets & nasal cavity
    draw_shaded_ellipse(canvas, (sx - 72, sy - 22, sx - 16, sy + 28), wash=WASH_PRUSSIAN, wash_opacity=0.65,
                        hatch_angle=-45, hatch_spacing=4, cross_angle=45, width=4, seed="eye1")
    draw_shaded_ellipse(canvas, (sx + 16, sy - 22, sx + 72, sy + 28), wash=WASH_PRUSSIAN, wash_opacity=0.65,
                        hatch_angle=-45, hatch_spacing=4, cross_angle=45, width=4, seed="eye2")
    draw_shaded_polygon(canvas, [(sx, sy + 16), (sx + 18, sy + 56), (sx - 18, sy + 56)],
                        wash=WASH_UMBER, wash_opacity=0.72, hatch_spacing=4, width=3, seed="nose")

    # Black Raven (Caput Corvi) perched regally atop the skull in rich cross-hatched plumage
    rx, ry = sx + 10, sy - 195
    raven_body = [
        (rx - 155, ry + 118),  # long tail tip
        (rx - 65, ry + 32),
        (rx - 22, ry - 48),
        (rx + 28, ry - 115),   # head crown
        (rx + 105, ry - 98),   # heavy hooked beak tip
        (rx + 56, ry - 72),    # throat
        (rx + 72, ry - 10),    # puffed chest
        (rx + 38, ry + 62),    # belly
        (rx - 45, ry + 85),
    ]
    rmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(rmask).polygon(raven_body, fill=255)
    apply_wash(canvas, rmask, (32, 30, 36), opacity=0.72, blur=1)
    hatch_mask(canvas, rmask, angle_deg=-30, spacing=5, width=2, color=INK_DARK,
               cross_angle=35, cross_spacing=7, seed="raven-plume")
    d = ImageDraw.Draw(canvas)
    d.polygon(raven_body, outline=INK_DARK, width=4)
    # Wing fold highlight feathers
    d.arc((rx - 75, ry - 25, rx + 55, ry + 68), 15, 170, fill=(215, 204, 182, 220), width=3)
    d.arc((rx - 55, ry - 5, rx + 42, ry + 55), 25, 155, fill=(190, 178, 156, 190), width=2)
    # Gleaming pale eye
    d.ellipse((rx + 28, ry - 102, rx + 44, ry - 86), fill=(242, 232, 206, 255), outline=INK_DARK, width=2)
    d.ellipse((rx + 33, ry - 97, rx + 39, ry - 91), fill=INK_DARK)
    # Talons gripping skull cranium
    d.line([(rx - 8, ry + 72), (rx - 22, sy - 108)], fill=INK_DARK, width=6)
    d.line([(rx + 18, ry + 68), (rx + 18, sy - 110)], fill=INK_DARK, width=6)
    return canvas


# =============================================================================
# 3. TEN KABBALAH COPPERPLATES (Kircher Oedipus Aegyptiacus / 17th c. Hebrew MS)
# =============================================================================

def draw_kab_adam_kadmon():
    canvas = make_rag_paper("kab-adam-kadmon", tone_shift=0)
    box = draw_plate_border(canvas, "FIG. I", "OEDIPUS KABBALISTICUS", "אדם קדמון · ADAM KADMON", "kabbalah", WASH_GOLD)
    x0, y0, x1, y1 = box
    cx, cy = W // 2, (y0 + y1) // 2
    d = ImageDraw.Draw(canvas)

    # Concentric Kircher celestial spheres with engraved degree ticks & subtle stippled bands
    radii = [385, 345, 295, 235, 170]
    for idx, r in enumerate(radii):
        if idx == 0:
            rmask = Image.new("L", (W, H), 0)
            ImageDraw.Draw(rmask).ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
            ImageDraw.Draw(rmask).ellipse((cx - radii[1], cy - radii[1], cx + radii[1], cy + radii[1]), fill=0)
            apply_wash(canvas, rmask, WASH_PRUSSIAN, opacity=0.3, blur=1)
            stipple_mask(canvas, rmask, count=1400, color=INK_MID, seed="ak-ring")
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=INK_DARK if idx < 2 else INK_MID, width=3 if idx < 2 else 2)
    # Degree ticks around outer zodiacal ring
    for deg in range(0, 360, 5):
        rad = math.radians(deg)
        r_in = 345 if deg % 30 == 0 else 362
        d.line([(cx + math.cos(rad) * r_in, cy + math.sin(rad) * r_in),
                (cx + math.cos(rad) * 385, cy + math.sin(rad) * 385)],
               fill=INK_DARK if deg % 30 == 0 else INK_MID, width=2 if deg % 30 == 0 else 1)

    # Vitruvian / Renaissance classical anatomical silhouette of Adam Kadmon (NO gingerbread man!)
    # Sculpted proportions: head, neck, broad shoulders, muscular torso, outstretched arms, contrapposto legs
    head_y = cy - 235
    fig_pts = [
        # Right arm outstretched
        (cx + 38, head_y + 62), (cx + 112, head_y + 74), (cx + 265, head_y + 82),
        (cx + 305, head_y + 72), (cx + 312, head_y + 92), (cx + 265, head_y + 108),
        (cx + 105, head_y + 116),
        # Right torso, waist, hip, leg
        (cx + 72, cy - 45), (cx + 62, cy + 45), (cx + 76, cy + 125),
        (cx + 95, cy + 285), (cx + 118, cy + 312), (cx + 68, cy + 318),
        (cx + 42, cy + 275), (cx + 16, cy + 115), (cx, cy + 92),
        # Left leg, hip, waist, torso
        (cx - 16, cy + 115), (cx - 42, cy + 275), (cx - 68, cy + 318),
        (cx - 118, cy + 312), (cx - 95, cy + 285), (cx - 76, cy + 125),
        (cx - 62, cy + 45), (cx - 72, cy - 45),
        # Left arm outstretched
        (cx - 105, head_y + 116), (cx - 265, head_y + 108), (cx - 312, head_y + 92),
        (cx - 305, head_y + 72), (cx - 265, head_y + 82), (cx - 112, head_y + 74),
        (cx - 38, head_y + 62), (cx - 22, head_y + 42), (cx + 22, head_y + 42),
    ]
    draw_shaded_polygon(canvas, fig_pts, wash=WASH_OCHRE, wash_opacity=0.34,
                        hatch_angle=-32, hatch_spacing=7, cross_angle=25, width=3, seed="ak-fig")
    # Classical engraved head & radiant nimbus
    draw_shaded_ellipse(canvas, (cx - 34, head_y - 44, cx + 34, head_y + 42), wash=WASH_CREAM, wash_opacity=0.28,
                        hatch_angle=-35, hatch_spacing=9, width=3, seed="ak-hd")
    d = ImageDraw.Draw(canvas)
    # Fine classical anatomical contour lines (clavicles, pectoral arcs, ribcage, linea alba)
    d.line([(cx - 68, head_y + 82), (cx, head_y + 96), (cx + 68, head_y + 82)], fill=INK_MID, width=2)
    d.arc((cx - 64, head_y + 102, cx - 4, head_y + 148), 15, 165, fill=INK_MID, width=2)
    d.arc((cx + 4, head_y + 102, cx + 64, head_y + 148), 15, 165, fill=INK_MID, width=2)
    d.line([(cx, head_y + 96), (cx, cy + 68)], fill=INK_LIGHT, width=1)

    # 10 Sefirot light-channels overlaid in sacred Tree of Life geometry
    sef = [
        (cx, head_y - 78, "כתר", WASH_GOLD),         # 0 Keter
        (cx + 128, head_y + 22, "חכמה", WASH_PRUSSIAN),  # 1 Chokhmah
        (cx - 128, head_y + 22, "בינה", WASH_CRIMSON),   # 2 Binah
        (cx + 138, cy - 72, "חסד", WASH_PRUSSIAN),       # 3 Chesed
        (cx - 138, cy - 72, "גבורה", WASH_VERMILION),    # 4 Gevurah
        (cx, cy - 18, "תפארת", WASH_GOLD),               # 5 Tiferet
        (cx + 118, cy + 95, "נצח", WASH_VERDIGRIS),      # 6 Netzach
        (cx - 118, cy + 95, "הוד", WASH_OCHRE),          # 7 Hod
        (cx, cy + 168, "יסוד", WASH_PRUSSIAN),           # 8 Yesod
        (cx, cy + 288, "מלכות", WASH_UMBER),             # 9 Malkhut
    ]
    paths = [
        (0, 1), (0, 2), (0, 5), (1, 2), (1, 3), (1, 5), (2, 4), (2, 5),
        (3, 4), (3, 5), (3, 6), (4, 5), (4, 7), (5, 6), (5, 7), (5, 8),
        (6, 7), (6, 8), (6, 9), (7, 8), (7, 9), (8, 9),
    ]
    for a, b in paths:
        d.line([(sef[a][0], sef[a][1]), (sef[b][0], sef[b][1])], fill=WASH_GOLD + (210,), width=4)
        d.line([(sef[a][0], sef[a][1]), (sef[b][0], sef[b][1])], fill=INK_DARK, width=1)
    sf = font(FONT_SERIF_BOLD, 19)
    for (sx, sy, label, col) in sef:
        draw_shaded_ellipse(canvas, (sx - 28, sy - 28, sx + 28, sy + 28), wash=col, wash_opacity=0.58,
                            hatch_spacing=None, width=3, seed=f"sf:{sx}:{sy}")
        d.ellipse((sx - 22, sy - 22, sx + 22, sy + 22), outline=INK_MID, width=1)
        d.text((sx, sy + 1), label, font=sf, fill=INK_DARK, anchor="mm")
    return canvas


def draw_kab_chokhmah():
    canvas = make_rag_paper("kab-chokhmah", tone_shift=-2)
    box = draw_plate_border(canvas, "FIG. II", "SEFIRAH SECUNDA · SAPIENTIA", "CHOKHMAH · חכמה", "kabbalah", WASH_PRUSSIAN)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Deep nocturnal celestial engraving field
    draw_engraved_sky(canvas, box, y1, style="night", seed="chokh-sky")

    # Starry Celestial Sphere / Astrolabe at top center
    sx, sy, sr = cx, y0 + 215, 138
    d = ImageDraw.Draw(canvas)
    # Fine intaglio light-rays & stippled starlight fountain cascading downward from sphere
    for deg in range(25, 156, 4):
        rad = math.radians(deg)
        length = 640 + (85 if deg % 8 == 0 else 0)
        ex = sx + math.cos(rad) * length
        ey = sy + math.sin(rad) * length
        col = (242, 224, 178, 195) if deg % 8 == 0 else (206, 186, 146, 115)
        d.line([(sx + math.cos(rad) * (sr - 6), sy + math.sin(rad) * (sr - 6)), (ex, ey)],
               fill=col, width=3 if deg % 8 == 0 else 1)

    # Fountain basin of starlight cascading in graceful parabolic arcs
    for side in (-1, 1):
        for arc_i in range(5):
            pts = []
            for s in range(20):
                u = s / 19
                px = sx + side * (25 + arc_i * 58) * u
                py = sy + sr - 12 + (560 * (u ** 1.45)) - 35 * math.sin(u * math.pi)
                pts.append((px, py))
            d.line(pts, fill=(246, 232, 194, 215), width=3 if arc_i % 2 == 0 else 2)

    # Stippled starfield shower
    fmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(fmask).polygon([(sx - 60, sy + sr - 20), (sx + 60, sy + sr - 20),
                                   (x1 - 30, y1 - 20), (x0 + 30, y1 - 20)], fill=255)
    stipple_mask(canvas, fmask, count=2200, color=(248, 236, 198, 220), r_range=(1, 3), seed="chokh-stars")

    # Starry Sphere orb with engraved ecliptic & meridian rings
    smask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(smask).ellipse((sx - sr, sy - sr, sx + sr, sy + sr), fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (36, 52, 74, 255)), canvas, smask))
    d = ImageDraw.Draw(canvas)
    d.ellipse((sx - sr, sy - sr, sx + sr, sy + sr), outline=WASH_GOLD + (255,), width=5)
    d.ellipse((sx - sr + 10, sy - sr + 10, sx + sr - 10, sy + sr - 10), outline=(235, 218, 178, 210), width=2)
    # Armillary ellipses
    d.ellipse((sx - sr, sy - 42, sx + sr, sy + 42), outline=WASH_GOLD + (210,), width=2)
    d.ellipse((sx - 46, sy - sr, sx + 46, sy + sr), outline=WASH_GOLD + (210,), width=2)
    # 8-pointed stars inside sphere
    rng = rng_for("chokh-orb-stars")
    for _ in range(18):
        px = sx + rng.randint(-sr + 28, sr - 28)
        py = sy + rng.randint(-sr + 28, sr - 28)
        if math.hypot(px - sx, py - sy) < sr - 22:
            d.line([(px - 8, py), (px + 8, py)], fill=(250, 238, 196, 240), width=2)
            d.line([(px, py - 8), (px, py + 8)], fill=(250, 238, 196, 240), width=2)

    # Central Illuminated Cartouche bearing monumental serif Hebrew חכמה
    cy_c = y0 + 575
    cmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(cmask).ellipse((cx - 215, cy_c - 108, cx + 215, cy_c + 108), fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (240, 230, 206, 248)), canvas, cmask))
    d.ellipse((cx - 215, cy_c - 108, cx + 215, cy_c + 108), outline=INK_DARK, width=5)
    d.ellipse((cx - 202, cy_c - 95, cx + 202, cy_c + 95), outline=WASH_GOLD + (230,), width=3)
    draw_hebrew_illuminated(canvas, "חכמה", cx, cy_c, 124, gold_wash=WASH_GOLD, halo=False)
    return canvas


def draw_kab_qof():
    canvas = make_rag_paper("kab-qof", tone_shift=-2)
    box = draw_plate_border(canvas, "FIG. III", "LITTERA QOF · CREPUSCULUM", "QOF · ק", "kabbalah", WASH_PRUSSIAN)
    x0, y0, x1, y1 = box
    cx = W // 2
    horizon = y0 + 545

    # Twilight engraved horizon with rising/setting sunbeams
    draw_engraved_sky(canvas, box, horizon, style="parallel",
                      clouds=[(215, y0 + 185, 115, 38), (745, y0 + 195, 115, 38)], seed="qof-sky")
    # Half-sun on horizon with radiating twilight beams
    d = ImageDraw.Draw(canvas)
    for deg in range(185, 356, 7):
        rad = math.radians(deg)
        d.line([(cx + math.cos(rad) * 58, horizon + math.sin(rad) * 58),
                (cx + math.cos(rad) * 340, horizon + math.sin(rad) * 340)],
               fill=WASH_GOLD + (175,) if deg % 14 == 0 else INK_MID, width=3 if deg % 14 == 0 else 1)
    smask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(smask).pieslice((cx - 64, horizon - 64, cx + 64, horizon + 64), 180, 360, fill=255)
    apply_wash(canvas, smask, WASH_GOLD, opacity=0.72, blur=2)
    d.arc((cx - 64, horizon - 64, cx + 64, horizon + 64), 180, 360, fill=INK_DARK, width=3)

    # Foreground rolling landscape & winding sacred path to horizon
    draw_shaded_polygon(canvas, [(x0, horizon), (x1, horizon), (x1, y1), (x0, y1)],
                        wash=WASH_VERDIGRIS, wash_opacity=0.32, hatch_angle=-12, hatch_spacing=8, cross_angle=22, seed="qof-gr")
    path_poly = [(cx - 18, horizon), (cx + 18, horizon), (cx + 115, y1), (cx - 115, y1)]
    draw_shaded_polygon(canvas, path_poly, wash=WASH_CREAM, wash_opacity=0.35, hatch_angle=0, hatch_spacing=12, width=3, seed="qof-pth")

    # Twin Classical Stone Temple Watchtowers flanking the horizon path
    for side in (-1, 1):
        tx = cx + side * 235
        tw, th = 148, 365
        ty0 = horizon - 215
        ty1 = horizon + 150
        # Tower masonry shaft
        draw_shaded_polygon(canvas, [(tx - tw // 2, ty0), (tx + tw // 2, ty0), (tx + tw // 2 + 12, ty1), (tx - tw // 2 - 12, ty1)],
                            wash=WASH_UMBER, wash_opacity=0.38, hatch_angle=side * -30, hatch_spacing=7, cross_angle=0, width=4, seed=f"tw:{side}")
        # Crenellations / parapet battlements
        d = ImageDraw.Draw(canvas)
        for bi in range(4):
            bx = tx - tw // 2 - 8 + bi * 42
            d.rectangle((bx, ty0 - 34, bx + 28, ty0), fill=(220, 206, 178, 255), outline=INK_DARK, width=3)
        # Tall arched watchtower window
        d.pieslice((tx - 24, ty0 + 48, tx + 24, ty0 + 96), 180, 360, fill=INK_DARK)
        d.rectangle((tx - 24, ty0 + 72, tx + 24, ty0 + 162), fill=INK_DARK)
        # Stone courses
        for sy in range(ty0 + 35, ty1, 32):
            d.line([(tx - tw // 2, sy), (tx + tw // 2, sy)], fill=INK_MID, width=1)

    # Ornate Manuscript Cartouche in upper center bearing monumental serif Hebrew ק (Qof)
    cy_c = y0 + 205
    cmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(cmask).ellipse((cx - 135, cy_c - 145, cx + 135, cy_c + 145), fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (242, 232, 208, 252)), canvas, cmask))
    d.ellipse((cx - 135, cy_c - 145, cx + 135, cy_c + 145), outline=INK_DARK, width=5)
    d.ellipse((cx - 120, cy_c - 130, cx + 120, cy_c + 130), outline=WASH_GOLD + (235,), width=3)
    draw_hebrew_illuminated(canvas, "ק", cx, cy_c - 8, 195, gold_wash=WASH_GOLD, halo=False)
    return canvas


def draw_kab_aleph():
    canvas = make_rag_paper("kab-aleph", tone_shift=2)
    box = draw_plate_border(canvas, "FIG. IV", "LITTERA PRIMA · RUACH", "ALEPH · א", "kabbalah", WASH_GOLD)
    x0, y0, x1, y1 = box
    cx, cy = W // 2, (y0 + y1) // 2
    d = ImageDraw.Draw(canvas)

    # Illuminated manuscript geometric filigree & hatched diamond lattice background
    bg_mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(bg_mask).rectangle((x0, y0, x1, y1), fill=255)
    hatch_mask(canvas, bg_mask, angle_deg=-45, spacing=18, width=1, color=INK_FAINT, cross_angle=45, cross_spacing=18, seed="al-lat")

    # Four corner swirling Wind-Cherub breath engravings (Classical Renaissance Zephyrus clouds)
    for (wx, wy, sx, sy) in [(x0 + 135, y0 + 145, 1, 1), (x1 - 135, y0 + 145, -1, 1),
                             (x0 + 135, y1 - 145, 1, -1), (x1 - 135, y1 - 145, -1, -1)]:
        # Multi-lobed baroque cloud bank
        cmask = Image.new("L", (W, H), 0)
        cd = ImageDraw.Draw(cmask)
        for (ox, oy, rr) in [(0, 0, 52), (-38, 12, 36), (38, 12, 36), (0, -28, 34)]:
            cd.ellipse((wx + ox - rr, wy + oy - rr, wx + ox + rr, wy + oy + rr), fill=255)
        apply_wash(canvas, cmask, WASH_PRUSSIAN, opacity=0.32, blur=2)
        hatch_mask(canvas, cmask, angle_deg=-35, spacing=8, width=1, color=INK_MID, seed=f"wc:{wx}:{wy}")
        d = ImageDraw.Draw(canvas)
        for (ox, oy, rr) in [(0, 0, 52), (-38, 12, 36), (38, 12, 36), (0, -28, 34)]:
            d.arc((wx + ox - rr, wy + oy - rr, wx + ox + rr, wy + oy + rr), 0, 360, fill=INK_DARK, width=2)
        # Feathered cherub wing flourishes flanking cloud
        d.polygon([(wx - sx * 12, wy - sy * 18), (wx - sx * 82, wy - sy * 62), (wx - sx * 48, wy + sy * 12)],
                  fill=(242, 234, 212, 215), outline=INK_DARK)
        # Swirling wind breath streams curving toward center
        for k in range(5):
            pts = []
            for s in range(18):
                u = s / 17
                px = wx + sx * (35 + 165 * u) + math.sin(u * math.pi * 2.5 + k * 0.7) * 16
                py = wy + sy * (28 + 135 * u) + (k - 2) * 15
                pts.append((px, py))
            d.line(pts, fill=INK_MID, width=2)

    # Central pointed Vesica / Mandorla manuscript medallion
    mandorla = []
    for i in range(40):
        ang = math.radians(i * 9)
        rx = 245 * (1 + 0.08 * math.cos(2 * ang))
        ry = 325
        mandorla.append((cx + math.cos(ang) * rx, cy + math.sin(ang) * ry))
    mmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mmask).polygon(mandorla, fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (242, 232, 208, 250)), canvas, mmask))
    apply_wash(canvas, mmask, WASH_GOLD, opacity=0.18, blur=2)
    d.polygon(mandorla, outline=INK_DARK, width=5)
    # Inner concentric filigree ring
    d.ellipse((cx - 208, cy - 268, cx + 208, cy + 268), outline=WASH_GOLD + (225,), width=4)
    d.ellipse((cx - 196, cy - 256, cx + 196, cy + 256), outline=INK_MID, width=2)
    # Radiating filigree petals around medallion
    for deg in range(0, 360, 15):
        rad = math.radians(deg)
        d.line([(cx + math.cos(rad) * 208, cy + math.sin(rad) * 268),
                (cx + math.cos(rad) * 238, cy + math.sin(rad) * 305)], fill=INK_MID, width=2)

    # Monumental ornate engraved Hebrew א (Aleph)
    draw_hebrew_illuminated(canvas, "א", cx, cy - 12, 345, gold_wash=WASH_GOLD, halo=True)
    return canvas


def draw_kab_ayin():
    canvas = make_rag_paper("kab-ayin", tone_shift=0)
    box = draw_plate_border(canvas, "FIG. V", "FONS ET OCULUS · PROVIDENTIA", "AYIN · ע", "renaissance", WASH_PRUSSIAN)
    x0, y0, x1, y1 = box
    cx = W // 2
    horizon = y0 + 505

    # Upper celestial engraved sky with radiating rays from Triangle of Providence
    ey = y0 + 235
    draw_engraved_sky(canvas, box, horizon, style="radial", sun_pos=(cx, ey), seed="ayin-rad")

    # Engraved Baroque Cloud Ring framing the Triangle of Providence
    clouds = [(cx - 195, ey + 55, 95, 48), (cx + 195, ey + 55, 95, 48),
              (cx - 145, ey - 85, 82, 42), (cx + 145, ey - 85, 82, 42)]
    cmask = Image.new("L", (W, H), 0)
    cd = ImageDraw.Draw(cmask)
    for (ccx, ccy, crx, cry) in clouds:
        cd.ellipse((ccx - crx, ccy - cry, ccx + crx, ccy + cry), fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (242, 234, 214, 240)), canvas, cmask))
    hatch_mask(canvas, cmask, angle_deg=-30, spacing=9, width=1, color=INK_LIGHT, seed="ay-cl")

    # Radiant Triangle & Renaissance Celestial Eye of Providence (classical anatomical engraving, NO cartoon eyeball!)
    tri = [(cx, ey - 165), (cx + 185, ey + 115), (cx - 185, ey + 115)]
    draw_shaded_polygon(canvas, tri, wash=WASH_GOLD, wash_opacity=0.42, hatch_angle=0, hatch_spacing=12, width=5, seed="ay-tri")
    d = ImageDraw.Draw(canvas)
    # Inner triangle rule
    d.polygon([(cx, ey - 142), (cx + 162, ey + 102), (cx - 162, ey + 102)], outline=INK_MID, width=2)
    # Classical almond-shaped engraved eye with upper eyelid fold, iris hatching & brow
    e_top = [(cx - 88, ey + 20), (cx - 42, ey - 22), (cx, ey - 32), (cx + 42, ey - 22), (cx + 88, ey + 20)]
    e_bot = [(cx + 88, ey + 20), (cx + 42, ey + 54), (cx, ey + 60), (cx - 42, ey + 54), (cx - 88, ey + 20)]
    emask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(emask).polygon(e_top + e_bot, fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (246, 240, 224, 255)), canvas, emask))
    d.line(e_top, fill=INK_DARK, width=5)
    d.line(e_bot, fill=INK_DARK, width=3)
    # Upper eyelid crease & brow
    d.arc((cx - 95, ey - 48, cx + 95, ey + 38), 195, 345, fill=INK_MID, width=2)
    # Engraved iris with radial fibers
    draw_shaded_ellipse(canvas, (cx - 34, ey - 18, cx + 34, ey + 48), wash=WASH_PRUSSIAN, wash_opacity=0.62,
                        hatch_spacing=None, width=3, seed="ay-iris")
    for deg in range(0, 360, 18):
        rad = math.radians(deg)
        d.line([(cx + math.cos(rad) * 14, ey + 15 + math.sin(rad) * 14),
                (cx + math.cos(rad) * 32, ey + 15 + math.sin(rad) * 32)], fill=INK_DARK, width=1)
    d.ellipse((cx - 13, ey + 2, cx + 13, ey + 28), fill=INK_DARK)
    d.ellipse((cx - 9, ey + 5, cx - 2, ey + 12), fill=(252, 246, 232, 255))

    # Lower half: Mountain rocks with a clear cascading spring (Ayin also means "wellspring")
    rock_l = [(x0, horizon), (x0 + 270, horizon - 20), (cx - 45, horizon + 85), (cx - 140, y1), (x0, y1)]
    rock_r = [(x1, horizon), (x1 - 270, horizon - 20), (cx + 45, horizon + 85), (cx + 140, y1), (x1, y1)]
    draw_shaded_polygon(canvas, rock_l, wash=WASH_UMBER, wash_opacity=0.45, hatch_angle=-38, hatch_spacing=7, cross_angle=25, width=3, seed="ay-rl")
    draw_shaded_polygon(canvas, rock_r, wash=WASH_UMBER, wash_opacity=0.45, hatch_angle=38, hatch_spacing=7, cross_angle=-25, width=3, seed="ay-rr")
    # Clear mountain spring cascading into pool
    spring = [(cx - 45, horizon + 65), (cx + 45, horizon + 65), (cx + 145, y1), (cx - 145, y1)]
    draw_shaded_polygon(canvas, spring, wash=WASH_PRUSSIAN, wash_opacity=0.42, hatch_angle=90, hatch_spacing=7, width=3, seed="ay-sp")
    # Ornate serif Hebrew ע (Ayin) illuminated in center over the springhead
    draw_hebrew_illuminated(canvas, "ע", cx, horizon + 175, 195, gold_wash=WASH_GOLD, halo=True)
    return canvas


def draw_kab_peh():
    canvas = make_rag_paper("kab-peh", tone_shift=1)
    box = draw_plate_border(canvas, "FIG. VI", "VERBUM ET ORATIO", "PEH · פ", "baroque", WASH_CRIMSON)
    x0, y0, x1, y1 = box
    cx, cy = W // 2, (y0 + y1) // 2
    d = ImageDraw.Draw(canvas)

    # Fine engraved background foliage & baroque acanthus scrolls
    bg = Image.new("L", (W, H), 0)
    ImageDraw.Draw(bg).rectangle((x0, y0, x1, y1), fill=255)
    hatch_mask(canvas, bg, angle_deg=-35, spacing=13, width=1, color=INK_FAINT, seed="peh-bg")

    # Baroque ornamental brass trumpet / shofar angled diagonally from lower-left to upper-right
    trump_pts = [
        (x0 + 85, y1 - 155), (x0 + 102, y1 - 135),
        (cx + 125, y0 + 275), (cx + 225, y0 + 265), (cx + 275, y0 + 195),
        (cx + 185, y0 + 115), (cx + 135, y0 + 195), (x0 + 85, y1 - 155),
    ]
    draw_shaded_polygon(canvas, trump_pts, wash=WASH_GOLD, wash_opacity=0.58,
                        hatch_angle=-42, hatch_spacing=6, cross_angle=25, width=4, seed="trumpet")
    # Bell mouth of trumpet & engraved sound-wave rays emerging
    draw_shaded_ellipse(canvas, (cx + 165, y0 + 112, cx + 278, y0 + 268), wash=WASH_VERMILION, wash_opacity=0.42,
                        hatch_angle=45, hatch_spacing=7, width=4, seed="t-bell")
    for deg in range(-55, 25, 12):
        rad = math.radians(deg)
        d.line([(cx + 245, y0 + 185), (cx + 245 + math.cos(rad) * 145, y0 + 185 + math.sin(rad) * 145)],
               fill=INK_MID, width=2)

    # Graceful S-curved baroque parchment banner/scroll unfurling across center
    scroll_pts = [
        (x0 + 68, y0 + 275), (cx - 115, y0 + 195), (cx + 125, y0 + 245), (x1 - 72, y0 + 175),
        (x1 - 68, y1 - 245), (cx + 105, y1 - 175), (cx - 125, y1 - 225), (x0 + 72, y1 - 165),
    ]
    smask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(smask).polygon(scroll_pts, fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (242, 232, 206, 248)), canvas, smask))
    hatch_mask(canvas, smask, angle_deg=-25, spacing=13, width=1, color=INK_LIGHT, seed="peh-scr")
    d.polygon(scroll_pts, outline=INK_DARK, width=4)
    # Inner double gold-and-ink manuscript scroll border
    inner_sc = [(x * 0.92 + cx * 0.08, y * 0.90 + cy * 0.10) for (x, y) in scroll_pts]
    d.polygon(inner_sc, outline=WASH_GOLD + (215,), width=3)
    # Rolled wooden scroll spindles at left & right edges
    draw_shaded_polygon(canvas, [(x0 + 46, y0 + 245), (x0 + 82, y0 + 245), (x0 + 82, y1 - 145), (x0 + 46, y1 - 145)],
                        wash=WASH_OCHRE, wash_opacity=0.52, hatch_angle=90, hatch_spacing=7, width=3, seed="sr1")
    draw_shaded_polygon(canvas, [(x1 - 82, y0 + 155), (x1 - 46, y0 + 155), (x1 - 46, y1 - 225), (x1 - 82, y1 - 225)],
                        wash=WASH_OCHRE, wash_opacity=0.52, hatch_angle=90, hatch_spacing=7, width=3, seed="sr2")

    # Fine hatched acanthus foliage flourishes around top-left and bottom-right
    for (fx, fy, sx, sy) in [(x0 + 135, y0 + 125, 1, 1), (x1 - 135, y1 - 125, -1, -1), (x0 + 165, y1 - 115, 1, -1)]:
        leaf = [(fx, fy), (fx + sx * 95, fy - sy * 36), (fx + sx * 145, fy + sy * 12),
                (fx + sx * 75, fy + sy * 62), (fx + sx * 18, fy + sy * 32)]
        draw_shaded_polygon(canvas, leaf, wash=WASH_VERDIGRIS, wash_opacity=0.45,
                            hatch_angle=-35, hatch_spacing=7, width=2, seed=f"ac:{fx}:{fy}")

    # Monumental ornate serif Hebrew פ (Peh) on the unfurling scroll
    draw_hebrew_illuminated(canvas, "פ", cx, cy, 315, gold_wash=WASH_CRIMSON, halo=True)
    return canvas


def draw_kab_bet():
    canvas = make_rag_paper("kab-bet", tone_shift=-1)
    box = draw_plate_border(canvas, "FIG. VII", "DOMUS SAPIENTIAE · TABERNACULUM", "BET · ב", "kabbalah", WASH_GOLD)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Engraved sky behind classical stone sanctuary
    draw_engraved_sky(canvas, box, y1 - 145, style="parallel",
                      clouds=[(205, y0 + 135, 110, 38), (755, y0 + 135, 110, 38)], seed="bet-sky")

    # Stepped classical temple stylobate / stone steps
    for idx in range(4):
        inset = 36 + idx * 24
        sy = y1 - 36 - idx * 28
        draw_shaded_polygon(canvas, [(x0 + inset, sy - 28), (x1 - inset, sy - 28), (x1 - inset, sy), (x0 + inset, sy)],
                            wash=WASH_UMBER, wash_opacity=0.32 + idx * 0.04, hatch_angle=0, hatch_spacing=8, width=3, seed=f"st:{idx}")

    # Classical Corinthian Temple Facade (NO clipart house!)
    top_col = y0 + 305
    bot_col = y1 - 148
    # Dark inner sanctuary cella behind columns
    draw_shaded_polygon(canvas, [(cx - 255, top_col), (cx + 255, top_col), (cx + 255, bot_col), (cx - 255, bot_col)],
                        wash=WASH_PRUSSIAN, wash_opacity=0.45, hatch_angle=-35, hatch_spacing=6, cross_angle=35, width=4, seed="cella")
    # Veiled arched inner doorway & glowing sanctuary lamp
    draw_shaded_polygon(canvas, [(cx - 72, top_col + 125), (cx + 72, top_col + 125), (cx + 72, bot_col), (cx - 72, bot_col)],
                        wash=WASH_GOLD, wash_opacity=0.42, hatch_angle=90, hatch_spacing=9, width=3, seed="veil")

    # Four fluted Corinthian columns
    d = ImageDraw.Draw(canvas)
    for col_x in [cx - 235, cx - 125, cx + 125, cx + 235]:
        draw_shaded_polygon(canvas, [(col_x - 24, top_col), (col_x + 24, top_col), (col_x + 28, bot_col), (col_x - 28, bot_col)],
                            wash=WASH_CREAM, wash_opacity=0.35, hatch_angle=90, hatch_spacing=8, width=3, seed=f"col:{col_x}")
        # Capital & base mouldings
        d.rectangle((col_x - 34, top_col - 18, col_x + 34, top_col + 12), fill=(224, 210, 182, 255), outline=INK_DARK, width=3)
        d.rectangle((col_x - 34, bot_col - 16, col_x + 34, bot_col), fill=(224, 210, 182, 255), outline=INK_DARK, width=3)

    # Entablature & classical triangular pediment
    draw_shaded_polygon(canvas, [(cx - 295, top_col - 68), (cx + 295, top_col - 68), (cx + 285, top_col - 18), (cx - 285, top_col - 18)],
                        wash=WASH_OCHRE, wash_opacity=0.35, hatch_angle=0, hatch_spacing=9, width=4, seed="entab")
    ped = [(cx, y0 + 85), (cx + 320, top_col - 68), (cx - 320, top_col - 68)]
    draw_shaded_polygon(canvas, ped, wash=WASH_CREAM, wash_opacity=0.28, hatch_angle=-30, hatch_spacing=10, width=5, seed="ped")
    d.polygon([(cx, y0 + 114), (cx + 265, top_col - 82), (cx - 265, top_col - 82)], outline=INK_MID, width=2)

    # Ornate Laurel Cartouche crowning the sanctuary bearing monumental serif Hebrew ב (Bet)
    cy_b = top_col + 225
    cmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(cmask).ellipse((cx - 122, cy_b - 135, cx + 122, cy_b + 135), fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (244, 234, 210, 252)), canvas, cmask))
    d.ellipse((cx - 122, cy_b - 135, cx + 122, cy_b + 135), outline=INK_DARK, width=5)
    d.ellipse((cx - 108, cy_b - 121, cx + 108, cy_b + 121), outline=WASH_GOLD + (235,), width=3)
    draw_hebrew_illuminated(canvas, "ב", cx, cy_b - 4, 195, gold_wash=WASH_GOLD, halo=False)
    return canvas


def draw_kab_dalet():
    canvas = make_rag_paper("kab-dalet", tone_shift=-2)
    box = draw_plate_border(canvas, "FIG. VIII", "PORTA CAELI · JANUA LUCIS", "DALET · ד", "kabbalah", WASH_PRUSSIAN)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Heavy carved stone masonry temple wall surrounding the portal
    wmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(wmask).rectangle((x0, y0, x1, y1), fill=255)
    apply_wash(canvas, wmask, WASH_UMBER, opacity=0.32, blur=1)
    hatch_mask(canvas, wmask, angle_deg=-30, spacing=9, width=1, color=INK_MID, seed="dal-wall")
    d = ImageDraw.Draw(canvas)
    for sy in range(y0 + 55, y1, 55):
        d.line([(x0, sy), (x1, sy)], fill=INK_LIGHT, width=2)

    # Arched Portal Opening revealing blazing starry celestial light
    px0, py0, px1, py1 = cx - 225, y0 + 135, cx + 225, y1 - 45
    pw = px1 - px0
    pmask = Image.new("L", (W, H), 0)
    pd = ImageDraw.Draw(pmask)
    pd.rectangle((px0, py0 + pw // 2, px1, py1), fill=255)
    pd.pieslice((px0, py0, px1, py0 + pw), 180, 360, fill=255)
    # Celestial night-blue & golden light inside open doorway
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (34, 54, 78, 255)), canvas, pmask))
    # Blazing stippled celestial light rays pouring out from center of portal
    ly = py0 + pw // 2 + 85
    ray_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    rd = ImageDraw.Draw(ray_layer)
    for deg in range(0, 360, 6):
        rad = math.radians(deg)
        rd.line([(cx, ly), (cx + math.cos(rad) * 460, ly + math.sin(rad) * 460)],
                fill=(248, 232, 182, 195 if deg % 12 == 0 else 95), width=3 if deg % 12 == 0 else 1)
    canvas.alpha_composite(Image.composite(ray_layer, Image.new("RGBA", (W, H), (0, 0, 0, 0)), pmask))
    stipple_mask(canvas, pmask, count=1800, color=(252, 242, 206, 225), r_range=(1, 3), seed="dal-stars")

    # Carved Renaissance panelled wooden doors swinging ajar (left & right perspective)
    door_l = [(px0, py0 + pw // 2), (px0 + 115, py0 + pw // 2 + 45), (px0 + 115, py1 - 35), (px0, py1)]
    door_r = [(px1, py0 + pw // 2), (px1 - 115, py0 + pw // 2 + 45), (px1 - 115, py1 - 35), (px1, py1)]
    draw_shaded_polygon(canvas, door_l, wash=WASH_UMBER, wash_opacity=0.62, hatch_angle=90, hatch_spacing=7, cross_angle=-20, width=4, seed="dl-d")
    draw_shaded_polygon(canvas, door_r, wash=WASH_UMBER, wash_opacity=0.62, hatch_angle=90, hatch_spacing=7, cross_angle=20, width=4, seed="dr-d")
    # Carved coffered door panels
    for pts in [
        [(px0 + 22, py0 + pw // 2 + 45), (px0 + 92, py0 + pw // 2 + 72), (px0 + 92, py0 + pw // 2 + 215), (px0 + 22, py0 + pw // 2 + 195)],
        [(px0 + 22, py0 + pw // 2 + 235), (px0 + 92, py0 + pw // 2 + 255), (px0 + 92, py1 - 68), (px0 + 22, py1 - 45)],
        [(px1 - 22, py0 + pw // 2 + 45), (px1 - 92, py0 + pw // 2 + 72), (px1 - 92, py0 + pw // 2 + 215), (px1 - 22, py0 + pw // 2 + 195)],
        [(px1 - 22, py0 + pw // 2 + 235), (px1 - 92, py0 + pw // 2 + 255), (px1 - 92, py1 - 68), (px1 - 22, py1 - 45)],
    ]:
        d.polygon(pts, outline=INK_DARK, width=3)

    # Stone arch frame around portal
    d.arc((px0, py0, px1, py0 + pw), 180, 360, fill=INK_DARK, width=6)
    d.arc((px0 - 32, py0 - 32, px1 + 32, py0 + pw + 32), 180, 360, fill=INK_DARK, width=3)
    for deg in range(180, 361, 15):
        rad = math.radians(deg)
        d.line([(cx + math.cos(rad) * (pw / 2), py0 + pw / 2 + math.sin(rad) * (pw / 2)),
                (cx + math.cos(rad) * (pw / 2 + 32), py0 + pw / 2 + math.sin(rad) * (pw / 2 + 32))], fill=INK_DARK, width=2)

    # Monumental gilded serif Hebrew ד (Dalet) framed in a luminous celestial aureole inside doorway
    amask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(amask).ellipse((cx - 115, ly - 142, cx + 115, ly + 112), fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (242, 232, 206, 225)), canvas, amask))
    d.ellipse((cx - 115, ly - 142, cx + 115, ly + 112), outline=WASH_GOLD + (245,), width=4)
    d.ellipse((cx - 104, ly - 131, cx + 104, ly + 101), outline=INK_DARK, width=2)
    draw_hebrew_illuminated(canvas, "ד", cx, ly - 18, 225, gold_wash=WASH_GOLD, halo=False)
    return canvas


def draw_kab_shin():
    canvas = make_rag_paper("kab-shin", tone_shift=-2)
    box = draw_plate_border(canvas, "FIG. IX", "IGNIS SACER · FLAMMA TRIPLICIS", "SHIN · ש", "baroque", WASH_VERMILION)
    x0, y0, x1, y1 = box
    cx = W // 2

    # Engraved radiant background behind sacred altar flame
    draw_engraved_sky(canvas, box, y1 - 225, style="radial", sun_pos=(cx, y0 + 365), seed="shin-rad")

    # Carved Renaissance stone altar in lower foreground
    alt_y = y1 - 225
    draw_shaded_polygon(canvas, [(x0 + 75, alt_y), (x1 - 75, alt_y), (x1 - 95, y1 - 25), (x0 + 95, y1 - 25)],
                        wash=WASH_UMBER, wash_opacity=0.45, hatch_angle=-28, hatch_spacing=7, cross_angle=35, width=4, seed="altar")
    d = ImageDraw.Draw(canvas)
    d.rectangle((x0 + 55, alt_y - 28, x1 - 55, alt_y + 6), fill=(228, 214, 186, 255), outline=INK_DARK, width=4)
    # Recessed carved altar panel
    d.rectangle((x0 + 135, alt_y + 38, x1 - 135, y1 - 62), outline=INK_DARK, width=3)
    d.rectangle((x0 + 148, alt_y + 51, x1 - 148, y1 - 75), outline=INK_MID, width=2)

    # Bronze Menorah-like triple-branched fire basin resting on altar
    draw_shaded_polygon(canvas, [(cx - 165, alt_y - 78), (cx + 165, alt_y - 78), (cx + 115, alt_y - 28), (cx - 115, alt_y - 28)],
                        wash=WASH_GOLD, wash_opacity=0.58, hatch_angle=82, hatch_spacing=7, width=4, seed="fbasin")

    # Triple-tongued sacred intaglio flame rising organically from the altar basin
    flame_branches = [
        # Left tongue
        [(cx - 135, alt_y - 78), (cx - 215, alt_y - 265), (cx - 175, alt_y - 495),
         (cx - 135, alt_y - 595), (cx - 105, alt_y - 445), (cx - 125, alt_y - 265), (cx - 52, alt_y - 78)],
        # Center tongue
        [(cx - 58, alt_y - 78), (cx - 65, alt_y - 315), (cx - 28, alt_y - 525),
         (cx, alt_y - 645), (cx + 32, alt_y - 515), (cx + 65, alt_y - 315), (cx + 58, alt_y - 78)],
        # Right tongue
        [(cx + 52, alt_y - 78), (cx + 125, alt_y - 265), (cx + 105, alt_y - 445),
         (cx + 135, alt_y - 595), (cx + 175, alt_y - 495), (cx + 215, alt_y - 265), (cx + 135, alt_y - 78)],
    ]
    for idx, fb in enumerate(flame_branches):
        draw_shaded_polygon(canvas, fb, wash=WASH_VERMILION, wash_opacity=0.52,
                            hatch_angle=-35 + idx * 25, hatch_spacing=7, width=3, seed=f"fl:{idx}")
        # Inner bright golden flame core
        inner = [(x * 0.6 + cx * 0.4, y * 0.82 + (alt_y - 78) * 0.18) for (x, y) in fb]
        draw_shaded_polygon(canvas, inner, wash=WASH_GOLD, wash_opacity=0.68, hatch_spacing=10, width=2, seed=f"fli:{idx}")

    # Monumental serif Hebrew ש (Shin) organically fused into the triple sacred flame
    draw_hebrew_illuminated(canvas, "ש", cx, alt_y - 295, 330, gold_wash=WASH_GOLD, halo=True)
    return canvas


def draw_kab_keter():
    canvas = make_rag_paper("kab-keter", tone_shift=2)
    box = draw_plate_border(canvas, "FIG. X", "CORONA SUPREMA · SEFIRAH PRIMA", "KETER · כתר", "kabbalah", WASH_GOLD)
    x0, y0, x1, y1 = box
    cx, cy = W // 2, y0 + 385
    d = ImageDraw.Draw(canvas)

    # Luminous Halo of Concentric Stippled Light-Rays & Starbursts
    for r_ring in [335, 295, 250, 205]:
        rmask = Image.new("L", (W, H), 0)
        ImageDraw.Draw(rmask).ellipse((cx - r_ring, cy - r_ring, cx + r_ring, cy + r_ring), fill=255)
        ImageDraw.Draw(rmask).ellipse((cx - r_ring + 22, cy - r_ring + 22, cx + r_ring - 22, cy + r_ring - 22), fill=0)
        stipple_mask(canvas, rmask, count=1100, color=INK_MID, seed=f"kr:{r_ring}")
        d.ellipse((cx - r_ring, cy - r_ring, cx + r_ring, cy + r_ring), outline=INK_LIGHT, width=1)

    for deg in range(0, 360, 5):
        rad = math.radians(deg)
        r_in = 145
        r_out = 365 if deg % 15 == 0 else (315 if deg % 10 == 0 else 265)
        col = WASH_GOLD + (190,) if deg % 15 == 0 else INK_MID
        d.line([(cx + math.cos(rad) * r_in, cy + math.sin(rad) * r_in),
                (cx + math.cos(rad) * r_out, cy + math.sin(rad) * r_out)],
               fill=col, width=3 if deg % 15 == 0 else 1)

    # Jewel-encrusted Renaissance Celestial Diadem / Imperial Crown suspended in the halo
    # Crimson velvet cap inside crown arches
    draw_shaded_ellipse(canvas, (cx - 155, cy - 115, cx + 155, cy + 55), wash=WASH_CRIMSON, wash_opacity=0.58,
                        hatch_angle=-35, hatch_spacing=7, cross_angle=35, width=3, seed="kcap")

    # Ornate arched imperial crown ribs
    for arc_w in [165, 92]:
        d.arc((cx - arc_w, cy - 155, cx + arc_w, cy + 65), 185, 355, fill=INK_DARK, width=12)
        d.arc((cx - arc_w, cy - 155, cx + arc_w, cy + 65), 185, 355, fill=WASH_GOLD + (245,), width=6)

    # Central celestial orb & 8-pointed star finial at crown apex
    draw_shaded_ellipse(canvas, (cx - 28, cy - 195, cx + 28, cy - 139), wash=WASH_GOLD, wash_opacity=0.75,
                        hatch_spacing=8, width=3, seed="korb")
    for k in range(8):
        ang = math.radians(k * 45)
        d.line([(cx, cy - 228), (cx + math.cos(ang) * 28, cy - 228 + math.sin(ang) * 28)], fill=INK_DARK, width=3)

    # Crown fleur-de-lis & trefoil spires rising from circlet
    circ_y = cy + 32
    spires = [
        (cx - 168, circ_y - 88), (cx - 118, circ_y - 125), (cx - 58, circ_y - 102),
        (cx, circ_y - 148), (cx + 58, circ_y - 102), (cx + 118, circ_y - 125), (cx + 168, circ_y - 88),
    ]
    poly = [(cx - 185, circ_y)]
    for (sx, sy) in spires:
        poly.extend([(sx - 18, circ_y - 25), (sx, sy), (sx + 18, circ_y - 25)])
    poly.append((cx + 185, circ_y))
    draw_shaded_polygon(canvas, poly, wash=WASH_GOLD, wash_opacity=0.68, hatch_angle=-30, hatch_spacing=8, width=4, seed="kspires")

    # Broad jewel-encrusted circlet band
    band = [(cx - 192, circ_y - 12), (cx + 192, circ_y - 12), (cx + 178, circ_y + 72), (cx - 178, circ_y + 72)]
    draw_shaded_polygon(canvas, band, wash=WASH_GOLD, wash_opacity=0.74, hatch_angle=0, hatch_spacing=9, width=4, seed="kband")
    # Faceted cabochon jewels (ruby, sapphire, emerald) along circlet
    jewels = [(-132, WASH_PRUSSIAN), (-66, WASH_VERMILION), (0, WASH_PRUSSIAN), (66, WASH_VERMILION), (132, WASH_VERDIGRIS)]
    for (jx, jcol) in jewels:
        draw_shaded_ellipse(canvas, (cx + jx - 20, circ_y + 12, cx + jx + 20, circ_y + 48),
                            wash=jcol, wash_opacity=0.78, hatch_spacing=None, width=3, seed=f"jw:{jx}")
        d.ellipse((cx + jx - 10, circ_y + 18, cx + jx - 2, circ_y + 26), fill=(252, 246, 232, 230))
    # Pearls along upper & lower circlet rims
    for px in range(cx - 172, cx + 176, 24):
        d.ellipse((px - 5, circ_y - 17, px + 5, circ_y - 7), fill=(248, 242, 224, 255), outline=INK_DARK, width=2)
        d.ellipse((px - 5, circ_y + 66, px + 5, circ_y + 76), fill=(248, 242, 224, 255), outline=INK_DARK, width=2)

    # Engraved Baroque Cartouche below crown bearing monumental serif Hebrew כתר
    cy_t = y1 - 155
    cmask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(cmask).ellipse((cx - 195, cy_t - 92, cx + 195, cy_t + 92), fill=255)
    canvas.paste(Image.composite(Image.new("RGBA", (W, H), (242, 232, 208, 250)), canvas, cmask))
    d.ellipse((cx - 195, cy_t - 92, cx + 195, cy_t + 92), outline=INK_DARK, width=5)
    d.ellipse((cx - 182, cy_t - 79, cx + 182, cy_t + 79), outline=WASH_GOLD + (235,), width=3)
    draw_hebrew_illuminated(canvas, "כתר", cx, cy_t, 118, gold_wash=WASH_GOLD, halo=False)
    return canvas


# =============================================================================
# 4. REGISTRY, MANIFEST, EXPORT & SELF-QA GATE
# =============================================================================

PLATES = [
    # Alchemy (15)
    ("alch-two-trees", "Arbor Solis et Lunae — Twin Alchemical Trees Copperplate", draw_alch_two_trees),
    ("alch-salt", "Sal Philosophorum — Crystalline Salt & Furnace Copperplate", draw_alch_salt),
    ("alch-saltpeter", "Sal Nitri — Vaulted Saltpeter Crystal Cluster Copperplate", draw_alch_saltpeter),
    ("alch-borax", "Borax Metallorum — Apothecary Mortar & Crystal Prism Copperplate", draw_alch_borax),
    ("alch-antimony", "Lupus Metallorum — Grey Wolf & Cupellation Furnace Copperplate", draw_alch_antimony),
    ("alch-white-eagle", "Aquila Alba — White Eagle & Steaming Retort Copperplate", draw_alch_white_eagle),
    ("alch-fermentatio", "Fermentatio — Rosarium Vessel & Rising Phoenix Copperplate", draw_alch_fermentatio),
    ("alch-mercury", "Mercurius Philosophorum — Winged Caduceus & Goblet Copperplate", draw_alch_mercury),
    ("alch-coagulatio", "Coagulatio — Hermetic Egg & Crystallizing Stone Copperplate", draw_alch_coagulatio),
    ("alch-circulatio", "Circulatio — Pelicanus Circulation Vessel Copperplate", draw_alch_circulatio),
    ("alch-crucible", "Crucibulum — Glowing Crucible & Athanor Furnace Copperplate", draw_alch_crucible),
    ("alch-projectio", "Projectio — Casting the Red Powder of Projection Copperplate", draw_alch_projectio),
    ("alch-aqua-regia", "Aqua Regia — Crowned Lion Ewer & Dissolving Phial Copperplate", draw_alch_aqua_regia),
    ("alch-aqua-vitae", "Aqua Vitae — Spiral Serpentina Condenser & Chalice Copperplate", draw_alch_aqua_vitae),
    ("alch-raven", "Caput Corvi — Black Raven, Skull & Retort Copperplate", draw_alch_raven),
    # Kabbalah (10)
    ("kab-adam-kadmon", "Adam Kadmon — Celestial Spheres & Ten Sefirot Copperplate", draw_kab_adam_kadmon),
    ("kab-chokhmah", "Chokhmah — Celestial Fountain of Starlight Copperplate", draw_kab_chokhmah),
    ("kab-qof", "Qof (ק) — Twilight Watchtowers & Manuscript Cartouche Plate", draw_kab_qof),
    ("kab-aleph", "Aleph (א) — Illuminated Wind-Cherub Manuscript Plate", draw_kab_aleph),
    ("kab-ayin", "Ayin (ע) — Celestial Eye of Providence & Mountain Spring Plate", draw_kab_ayin),
    ("kab-peh", "Peh (פ) — Baroque Trumpet & Scroll of Speech Plate", draw_kab_peh),
    ("kab-bet", "Bet (ב) — Classical Stone Sanctuary & Tabernacle Plate", draw_kab_bet),
    ("kab-dalet", "Dalet (ד) — Carved Temple Portal of Starry Light Plate", draw_kab_dalet),
    ("kab-shin", "Shin (ש) — Triple-Tongued Sacred Altar Flame Plate", draw_kab_shin),
    ("kab-keter", "Keter (כתר) — Celestial Diadem in Stippled Halo Plate", draw_kab_keter),
]


def save_webp_under_budget(img_rgba, out_path, max_bytes=55 * 1024):
    """Downsample 2x canvas to 480x640 RGB and encode crisp WebP strictly <= 55 KB."""
    small = img_rgba.convert("RGB").resize((OUT_W, OUT_H), Image.Resampling.LANCZOS)
    small = small.filter(ImageFilter.UnsharpMask(radius=0.7, percent=32, threshold=3))
    for q in (88, 84, 80, 76, 72, 66, 60, 54, 48, 42, 36):
        small.save(out_path, "WEBP", quality=q, method=6)
        if out_path.stat().st_size <= max_bytes:
            return q, out_path.stat().st_size
    return q, out_path.stat().st_size


def compute_metrics(path):
    with Image.open(path) as im:
        w, h = im.size
        gray = im.convert("L")
        st = ImageStat.Stat(gray)
        std = round(st.stddev[0], 2)
        hist = gray.histogram()
        total = sum(hist) or 1
        entropy = -sum((c / total) * math.log2(c / total) for c in hist if c > 0)

        def pct(q):
            acc = 0
            target = total * q
            for i, c in enumerate(hist):
                acc += c
                if acc >= target:
                    return i
            return 255

        spread = pct(0.95) - pct(0.05)
        edges = gray.filter(ImageFilter.FIND_EDGES)
        edge_mean = round(ImageStat.Stat(edges).mean[0], 2)
        edge_hist = edges.histogram()
        edge_pct = round(100.0 * sum(edge_hist[28:]) / total, 2)

        small = gray.resize((9, 8), Image.Resampling.LANCZOS)
        px = list(small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata())
        bits = 0
        for row in range(8):
            base = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
        return {
            "w": w, "h": h, "bytes": path.stat().st_size,
            "entropy": round(entropy, 2),
            "edge_mean": edge_mean, "edge_pct": edge_pct,
            "std": std, "spread": spread, "dhash": bits,
        }


def hamming64(a, b):
    return (a ^ b).bit_count()


def make_contact_sheet(ids, cols, out_png, title):
    tw, th = 240, 320
    pad = 16
    hdr = 48
    rows = math.ceil(len(ids) / cols)
    sheet = Image.new("RGB", (cols * (tw + pad) + pad, hdr + rows * (th + pad + 26) + pad), (32, 26, 22))
    d = ImageDraw.Draw(sheet)
    d.text((pad, 14), title, font=font(FONT_SERIF_BOLD, 24), fill=(240, 226, 196))
    lf = font(FONT_SERIF_BOLD, 16)
    for idx, cid in enumerate(ids):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = hdr + r * (th + pad + 26)
        with Image.open(CARDS_DIR / f"{cid}.webp") as im:
            sheet.paste(im.resize((tw, th), Image.Resampling.LANCZOS), (x, y))
        d.text((x + tw // 2, y + th + 12), cid, font=lf, fill=(235, 222, 198), anchor="mm")
    sheet.save(out_png)
    print(f"Saved contact sheet: {out_png}")


def main():
    FIX_MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    manifest_out = {}
    metrics = {}

    for cid, title, fn in PLATES:
        canvas = fn()
        out_path = CARDS_DIR / f"{cid}.webp"
        q, nbytes = save_webp_under_budget(canvas, out_path)
        m = compute_metrics(out_path)
        metrics[cid] = m
        manifest_out[cid] = {
            "file": f"img/cards/{cid}.webp",
            "title": title,
            "license": "CC0 / Original Copperplate Engraving",
            "artist": "Renaissance Hermetic Copperplate Atelier — Batch 6",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "thumb": f"img/thumbs/{cid}.webp",
            "v": 3,
        }
        print(f"  {cid:18s} q={q:2d} {nbytes/1024:5.1f}KB  ent={m['entropy']:4.2f}  edge={m['edge_mean']:5.2f}/{m['edge_pct']:5.1f}%  std={m['std']:5.2f}  spr={m['spread']:3d}")

    with open(FIX_MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest_out, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"\nWrote manifest: {FIX_MANIFEST}")

    # Self-QA Gate across all 25 cards + all existing set-alchemy / set-kabbalah peers
    errors = []
    # Load peer dHashes from img/cards/
    peer_hashes = {}
    for p in CARDS_DIR.glob("*.webp"):
        if p.stem.startswith("alch-") or p.stem.startswith("kab-"):
            if p.stem in metrics:
                peer_hashes[p.stem] = metrics[p.stem]["dhash"]
            else:
                peer_hashes[p.stem] = compute_metrics(p)["dhash"]

    target_ids = [cid for cid, _, _ in PLATES]
    for cid in target_ids:
        m = metrics[cid]
        if (m["w"], m["h"]) != (480, 640):
            errors.append(f"{cid}: bad dims {m['w']}x{m['h']}")
        if m["bytes"] > 55 * 1024:
            errors.append(f"{cid}: size {m['bytes']} > 55KB")
        if m["entropy"] < 4.5:
            errors.append(f"{cid}: entropy {m['entropy']} < 4.5")
        if m["edge_mean"] < 11 or m["edge_pct"] < 11:
            errors.append(f"{cid}: edge_density {m['edge_mean']}/{m['edge_pct']}% < 11")
        if m["std"] < 38:
            errors.append(f"{cid}: stddev {m['std']} < 38")
        if m["spread"] < 90:
            errors.append(f"{cid}: spread {m['spread']} < 90")

        prefix = cid.split("-")[0] + "-"
        min_d = 64
        nearest = ""
        for other, oh in peer_hashes.items():
            if other == cid or not other.startswith(prefix):
                continue
            d = hamming64(m["dhash"], oh)
            if d < min_d:
                min_d, nearest = d, other
        if min_d <= 8:
            errors.append(f"{cid}: dHash distance {min_d} <= 8 vs {nearest}")

    # Generate contact sheets for visual inspection
    alch_ids = [c for c in target_ids if c.startswith("alch-")]
    kab_ids = [c for c in target_ids if c.startswith("kab-")]
    make_contact_sheet(alch_ids, 5, "/tmp/batch-06-alchemy.png", "Art Fix Batch 6 — Alchemy (15 Renaissance Copperplates)")
    make_contact_sheet(kab_ids, 5, "/tmp/batch-06-kabbalah.png", "Art Fix Batch 6 — Kabbalah (10 Illuminated Copperplates)")
    make_contact_sheet(target_ids, 5, "/tmp/batch-06-contact-sheet.png", "Art Fix Batch 6 — All 25 Alchemy & Kabbalah Copperplates")

    if errors:
        print("\nSELF-QA FAILURES:")
        for e in errors:
            print("  FAIL:", e)
        sys.exit(1)
    else:
        print("\nSELF-QA PASSED: All 25 plates meet dimensions, size, entropy, edge_density, stddev, spread, and dHash > 8!")


if __name__ == "__main__":
    main()
