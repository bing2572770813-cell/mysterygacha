#!/usr/bin/env python3
"""
Art Fix Batch 4 — Generator for 21 Ming Daozang Woodblock Talisman & Cosmology Plates
Target: 21 cards in set-taoist (480x640 archival WebP, <= 55 KB, entropy >= 4.2,
edge_density >= 10, stddev >= 38, dHash > 8 from all peers).

Exclusive outputs:
  - img/cards/<id>.webp (21 target files)
  - tools/fix-manifests/batch-04.json
  - /tmp/batch-04-contact-sheet.png (QA contact sheet)
"""

import json
import math
import os
import random
import sys
from pathlib import Path
from PIL import (
    Image,
    ImageChops,
    ImageDraw,
    ImageEnhance,
    ImageFilter,
    ImageFont,
    ImageOps,
    ImageStat,
)

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
MANIFEST_OUT = ROOT / "tools" / "fix-manifests" / "batch-04.json"
CONTACT_SHEET_OUT = Path("/tmp/batch-04-contact-sheet.png")

# Render at 2x supersampling for crisp woodblock engraving lines & organic brushwork
W, H = 960, 1280
OUT_W, OUT_H = 480, 640

FONT_BOLD_PATH = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"
FONT_REG_PATH = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc"

_FONT_CACHE = {}


def get_font(size, bold=True):
    key = (size, bold)
    if key not in _FONT_CACHE:
        path = FONT_BOLD_PATH if bold else FONT_REG_PATH
        _FONT_CACHE[key] = ImageFont.truetype(path, size, index=2)  # SC/TC serif
    return _FONT_CACHE[key]


# =============================================================================
# 1. ARCHIVAL PAPER & SUBSTRATE ENGINE (Multi-Octave Aged Xuan / Silk / Rubbing)
# =============================================================================

PALETTES = {
    "xuan": {
        "bg": (232, 220, 192),
        "tint": (196, 174, 134),
        "ink": (24, 21, 18),
        "ink_soft": (62, 54, 46),
        "red": (166, 36, 26),
        "gold": (176, 132, 52),
        "accent": (118, 86, 46),
        "vig": 0.24,
    },
    "saffron": {
        "bg": (232, 202, 130),
        "tint": (194, 152, 74),
        "ink": (26, 20, 14),
        "ink_soft": (74, 56, 36),
        "red": (168, 30, 22),
        "gold": (188, 128, 34),
        "accent": (132, 84, 30),
        "vig": 0.28,
    },
    "mulberry": {
        "bg": (214, 196, 162),
        "tint": (168, 144, 108),
        "ink": (20, 18, 16),
        "ink_soft": (58, 49, 40),
        "red": (162, 32, 24),
        "gold": (164, 122, 48),
        "accent": (98, 74, 48),
        "vig": 0.30,
    },
    "silk": {
        "bg": (222, 220, 202),
        "tint": (176, 178, 154),
        "ink": (22, 24, 22),
        "ink_soft": (64, 66, 58),
        "red": (164, 34, 28),
        "gold": (166, 134, 62),
        "accent": (84, 104, 88),
        "vig": 0.22,
    },
    "cinnabar_scroll": {
        "bg": (234, 212, 182),
        "tint": (198, 154, 118),
        "ink": (24, 18, 16),
        "ink_soft": (72, 52, 42),
        "red": (168, 28, 20),
        "gold": (182, 128, 46),
        "accent": (138, 66, 44),
        "vig": 0.26,
    },
    "indigo_rubbing": {
        "bg": (32, 40, 56),
        "tint": (18, 22, 34),
        "ink": (236, 228, 206),
        "ink_soft": (172, 168, 152),
        "red": (192, 56, 42),
        "gold": (222, 184, 96),
        "accent": (118, 142, 174),
        "vig": 0.35,
    },
    "verdigris_sheet": {
        "bg": (224, 216, 194),
        "tint": (174, 168, 142),
        "ink": (24, 26, 22),
        "ink_soft": (68, 76, 66),
        "red": (162, 34, 26),
        "gold": (174, 138, 62),
        "accent": (66, 112, 92),
        "vig": 0.26,
    },
}


def make_paper(palette_name, seed, laid_lines=True, silk_weave=False):
    """Create rich multi-octave aged Xuan paper / silk / stone-rubbing substrate."""
    rng = random.Random(seed)
    pal = PALETTES[palette_name]
    base_rgb = pal["bg"]
    tint_rgb = pal["tint"]
    is_dark = sum(base_rgb) < 250

    # Base solid
    img = Image.new("RGB", (W, H), base_rgb)

    # 1) Coarse antique mottling / foxing clouds
    n_coarse = Image.effect_noise((W // 10, H // 10), 42).resize((W, H), Image.Resampling.BICUBIC)
    # 2) Medium paper pulp variation
    n_med = Image.effect_noise((W // 3, H // 3), 26).resize((W, H), Image.Resampling.BILINEAR)
    # 3) Fine xuan paper tooth
    n_fine = Image.effect_noise((W, H), 16)

    # Combine noise octaves
    grain = ImageChops.blend(n_coarse, n_med, 0.45)
    grain = ImageChops.blend(grain, n_fine, 0.35)

    # Tint layer modulated by grain
    tint_layer = Image.new("RGB", (W, H), tint_rgb)
    # Scale grain alpha so paper feels genuinely textured
    mask = ImageEnhance.Contrast(grain).enhance(1.35)
    mask = mask.point(lambda p: int(p * (0.48 if not is_dark else 0.55)))
    img = Image.composite(tint_layer, img, mask)

    # 4) Fine high-frequency luminance tooth (boosts natural Shannon entropy & tactile look)
    tooth = Image.effect_noise((W, H), 16).convert("RGB")
    if is_dark:
        img = ImageChops.blend(img, tooth, 0.08)
    else:
        tooth_soft = ImageEnhance.Brightness(tooth).enhance(1.88)
        img = ImageChops.multiply(img, tooth_soft)

    draw = ImageDraw.Draw(img, "RGBA")

    # 5) Horizontal laid-paper chain lines (lianwen 帘纹)
    if laid_lines:
        line_col = (120, 102, 74, 18) if not is_dark else (210, 205, 190, 14)
        for y in range(6, H, 10):
            draw.line([(0, y), (W, y)], fill=line_col, width=1)
        chain_col = (110, 92, 66, 22) if not is_dark else (210, 205, 190, 16)
        for x in range(48, W, 96):
            draw.line([(x, 0), (x, H)], fill=chain_col, width=1)

    if silk_weave:
        wcol = (130, 124, 104, 15)
        for x in range(4, W, 8):
            draw.line([(x, 0), (x, H)], fill=wcol, width=1)
        for y in range(4, H, 8):
            draw.line([(0, y), (W, y)], fill=wcol, width=1)

    # 6) Organic mulberry fibers & antique foxing specks
    for _ in range(180):
        fx = rng.randint(10, W - 10)
        fy = rng.randint(10, H - 10)
        flen = rng.randint(8, 28)
        ang = rng.uniform(0, math.pi * 2)
        fx2 = fx + math.cos(ang) * flen
        fy2 = fy + math.sin(ang) * flen
        if is_dark:
            fc = (180, 184, 192, rng.randint(14, 34))
        else:
            fc = (rng.randint(120, 165), rng.randint(98, 136), rng.randint(68, 98), rng.randint(18, 42))
        draw.line([(fx, fy), (fx2, fy2)], fill=fc, width=rng.choice([1, 1, 2]))

    for _ in range(45):
        sx = rng.randint(20, W - 20)
        sy = rng.randint(20, H - 20)
        sr = rng.randint(3, 14)
        sc = (145, 112, 72, rng.randint(12, 26)) if not is_dark else (200, 198, 185, rng.randint(10, 22))
        draw.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=sc)

    # 7) Subtle antique edge vignette
    vig_strength = pal["vig"]
    vig = Image.new("L", (W // 4, H // 4), 255)
    vdraw = ImageDraw.Draw(vig)
    vw, vh = W // 4, H // 4
    steps = 28
    for i in range(steps):
        t = i / steps
        val = int(255 * (1.0 - vig_strength * (1.0 - t) ** 2))
        pad_x = int(t * vw * 0.22)
        pad_y = int(t * vh * 0.22)
        vdraw.rectangle([pad_x, pad_y, vw - pad_x, vh - pad_y], fill=val)
    vig = vig.filter(ImageFilter.GaussianBlur(14)).resize((W, H), Image.Resampling.BILINEAR)
    img = ImageChops.multiply(img, vig.convert("RGB"))

    return img, pal


def apply_woodblock_patina(img, seed, dark_mode=False):
    """Add authentic Ming woodblock ink-transfer texture and micro-speckling."""
    rng = random.Random(seed + 777)
    draw = ImageDraw.Draw(img, "RGBA")
    # Subtle woodgrain micro-skips across dark ink areas (carved pearwood block feel)
    n_specks = 260
    for _ in range(n_specks):
        x = rng.randint(24, W - 24)
        y = rng.randint(24, H - 24)
        l = rng.randint(3, 12)
        col = (232, 220, 194, rng.randint(24, 52)) if not dark_mode else (32, 40, 56, rng.randint(24, 52))
        draw.line([(x, y), (x + l, y + rng.randint(-1, 1))], fill=col, width=1)
    return img


# =============================================================================
# 2. CALLIGRAPHIC BRUSH-STROKE ENGINE (Variable-Pressure Maobi 毛笔)
# =============================================================================

def catmull_rom(pts, samples_per_seg=18):
    """Smooth Catmull-Rom spline interpolation through control points."""
    if len(pts) < 2:
        return pts
    if len(pts) == 2:
        p0, p1 = pts
        return [
            (p0[0] + (p1[0] - p0[0]) * i / samples_per_seg,
             p0[1] + (p1[1] - p0[1]) * i / samples_per_seg)
            for i in range(samples_per_seg + 1)
        ]
    ext = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for s in range(samples_per_seg):
            t = s / samples_per_seg
            t2 = t * t
            t3 = t2 * t
            x = 0.5 * (
                (2 * p1[0])
                + (-p0[0] + p2[0]) * t
                + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
            )
            y = 0.5 * (
                (2 * p1[1])
                + (-p0[1] + p2[1]) * t
                + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
            )
            out.append((x, y))
    out.append(pts[-1])
    return out


class BrushPen:
    """Variable-pressure Daoist maobi brush renderer with ink bleed & dry-brush feibai."""

    def __init__(self, img, seed=1):
        self.img = img
        self.draw = ImageDraw.Draw(img, "RGBA")
        self.rng = random.Random(seed)

    def stroke(self, pts, w0=14, wm=18, w1=6, color=(22, 19, 16), alpha=245,
               bleed=True, dry=True, wave=0.18):
        if len(pts) < 2:
            return
        curve = catmull_rom(pts, samples_per_seg=16)
        n = len(curve)
        r_c, g_c, b_c = color[:3]

        # Subtle ink-bleed halo along stroke
        if bleed:
            bleed_col = (r_c, g_c, b_c, int(alpha * 0.16))
            for i in range(0, n, 2):
                t = i / max(1, n - 1)
                w = self._width(t, w0, wm, w1, wave) * 1.28
                x, y = curve[i]
                self.draw.ellipse([x - w * 0.52, y - w * 0.44, x + w * 0.52, y + w * 0.44], fill=bleed_col)

        # Dunbi (pressed brush entry)
        x0, y0 = curve[0]
        r0 = w0 * 0.56
        self.draw.ellipse([x0 - r0 * 1.15, y0 - r0 * 0.85, x0 + r0 * 1.15, y0 + r0 * 0.85],
                          fill=(r_c, g_c, b_c, alpha))

        # Main variable-pressure calligraphic body
        main_col = (r_c, g_c, b_c, alpha)
        for i in range(n):
            t = i / max(1, n - 1)
            w = self._width(t, w0, wm, w1, wave)
            x, y = curve[i]
            # Slight calligraphic nib tilt (45 deg)
            rx = w * 0.52
            ry = w * 0.42
            self.draw.ellipse([x - rx, y - ry, x + rx, y + ry], fill=main_col)

        # Dry-brush feibai (飞白) hair streaks along trailing third
        if dry and wm >= 10:
            for k in range(3):
                off_x = self.rng.uniform(-wm * 0.22, wm * 0.22)
                off_y = self.rng.uniform(-wm * 0.22, wm * 0.22)
                start_i = int(n * self.rng.uniform(0.45, 0.72))
                seg = [(curve[j][0] + off_x, curve[j][1] + off_y) for j in range(start_i, n, 2)]
                if len(seg) >= 2:
                    self.draw.line(seg, fill=(235, 224, 198, 42), width=max(1, int(wm * 0.09)))

    def _width(self, t, w0, wm, w1, wave):
        if t < 0.5:
            u = t * 2.0
            base = w0 + (wm - w0) * math.sin(u * math.pi * 0.5)
        else:
            u = (t - 0.5) * 2.0
            base = wm + (w1 - wm) * (u ** 1.35)
        return max(2.2, base * (1.0 + wave * math.sin(t * math.pi * 3.5)))

    def dot(self, x, y, r=9, color=(22, 19, 16), alpha=245):
        r_c, g_c, b_c = color[:3]
        self.draw.ellipse([x - r * 1.25, y - r * 0.85, x + r * 1.25, y + r * 0.85],
                          fill=(r_c, g_c, b_c, alpha))

    def yunzhuan_coil(self, cx, cy, rx, ry, turns=2.3, color=(22, 19, 16),
                      w0=15, wm=12, w1=4, clockwise=True, phase=0.0):
        """Authentic Daoist swirling cloud-seal (云篆) calligraphic spiral."""
        pts = []
        steps = int(turns * 16)
        sign = 1 if clockwise else -1
        for i in range(steps + 1):
            t = i / steps
            ang = phase + sign * t * turns * 2 * math.pi
            rad = 1.0 - 0.82 * t
            px = cx + math.cos(ang) * rx * rad
            py = cy + math.sin(ang) * ry * rad
            pts.append((px, py))
        self.stroke(pts, w0=w0, wm=wm, w1=w1, color=color, dry=True)

    def sanqing_head(self, cx, y, scale=1.0, color=(22, 19, 16), accent_red=None):
        """Authentic triple-tick Sanqing (三清三勾) Daoist fu head."""
        s = scale
        # Three rhythmic calligraphic ticks (三清一气化三清)
        for dx, dy_off, tilt in [(-68, 8, -14), (0, -8, 0), (68, 8, 14)]:
            pts = [
                (cx + (dx - 24 + tilt) * s, y + (34 + dy_off) * s),
                (cx + (dx - 8) * s, y + (-18 + dy_off) * s),
                (cx + (dx + 16) * s, y + (-24 + dy_off) * s),
                (cx + (dx + 22) * s, y + (16 + dy_off) * s),
            ]
            self.stroke(pts, w0=13 * s, wm=18 * s, w1=7 * s, color=color)
        # Sweeping horizontal unifying bar (敕令横笔)
        bar = [
            (cx - 122 * s, y + 48 * s),
            (cx - 35 * s, y + 36 * s),
            (cx + 42 * s, y + 38 * s),
            (cx + 126 * s, y + 46 * s),
        ]
        self.stroke(bar, w0=16 * s, wm=14 * s, w1=8 * s, color=color)
        # Secondary fine under-sweep
        bar2 = [
            (cx - 88 * s, y + 66 * s),
            (cx, y + 58 * s),
            (cx + 90 * s, y + 65 * s),
        ]
        self.stroke(bar2, w0=9 * s, wm=10 * s, w1=5 * s, color=accent_red or color)
        # Three astral dots above
        for dx, dy in [(-46, -46), (0, -56), (46, -46)]:
            self.dot(cx + dx * s, y + dy * s, r=8 * s, color=accent_red or color)


# =============================================================================
# 3. MING WOODBLOCK ORNAMENTS, BORDERS, SEALS & ENGRAVING PRIMITIVES
# =============================================================================

def draw_vertical_text(draw, text, x, y, size, color, bold=True, spacing=4):
    font = get_font(size, bold=bold)
    cy = y
    for ch in text:
        bbox = draw.textbbox((0, 0), ch, font=font)
        cw = bbox[2] - bbox[0]
        ch_h = bbox[3] - bbox[1]
        draw.text((x - cw // 2, cy - bbox[1]), ch, font=font, fill=color)
        cy += ch_h + spacing


def draw_centered_text(draw, text, cx, cy, size, color, bold=True):
    font = get_font(size, bold=bold)
    bbox = draw.textbbox((0, 0), text, font=font)
    cw = bbox[2] - bbox[0]
    ch = bbox[3] - bbox[1]
    draw.text((cx - cw // 2 - bbox[0], cy - ch // 2 - bbox[1]), text, font=font, fill=color)


def draw_cinnabar_seal(img, cx, cy, size, chars, style="zhuwen", seed=1, color=(166, 34, 24)):
    """Stamp an authentic weathered Ming cinnabar vermilion square seal (朱文/白文)."""
    rng = random.Random(seed)
    layer = Image.new("RGBA", (size + 16, size + 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    pad = 8
    r, g, b = color[:3]
    red_a = (r, g, b, 224)

    if style == "baiwen":
        # Solid cinnabar square with carved white characters
        d.rounded_rectangle([pad, pad, pad + size, pad + size], radius=5, fill=red_a)
        d.rounded_rectangle([pad + 5, pad + 5, pad + size - 5, pad + size - 5],
                            radius=3, outline=(240, 228, 200, 190), width=2)
        text_col = (238, 228, 204, 235)
    else:
        # Zhuwen: crisp cinnabar border + cinnabar characters
        d.rounded_rectangle([pad, pad, pad + size, pad + size], radius=5, outline=red_a, width=6)
        d.rounded_rectangle([pad + 9, pad + 9, pad + size - 9, pad + size - 9],
                            radius=2, outline=(r, g, b, 150), width=2)
        text_col = red_a

    # Arrange 4 chars in classic 2x2 traditional order (top-right, bottom-right, top-left, bottom-left)
    if len(chars) == 4:
        fsize = int(size * 0.36)
        positions = [
            (pad + size * 0.71, pad + size * 0.29),
            (pad + size * 0.71, pad + size * 0.71),
            (pad + size * 0.29, pad + size * 0.29),
            (pad + size * 0.29, pad + size * 0.71),
        ]
        for ch, (px, py) in zip(chars, positions):
            draw_centered_text(d, ch, int(px), int(py), fsize, text_col, bold=True)
    elif len(chars) == 2:
        fsize = int(size * 0.42)
        draw_centered_text(d, chars[0], pad + size // 2, int(pad + size * 0.30), fsize, text_col, bold=True)
        draw_centered_text(d, chars[1], pad + size // 2, int(pad + size * 0.72), fsize, text_col, bold=True)
    else:
        fsize = int(size * 0.56)
        draw_centered_text(d, chars[0], pad + size // 2, pad + size // 2, fsize, text_col, bold=True)

    # Weathering: tiny paper-tooth speckles breaking up the vermilion ink
    for _ in range(int(size * 1.4)):
        sx = rng.randint(pad, pad + size)
        sy = rng.randint(pad, pad + size)
        sr = rng.randint(1, 2)
        d.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=(0, 0, 0, 0))

    # Slight organic stamp rotation (-2.5 to +2.5 deg)
    layer = layer.rotate(rng.uniform(-2.6, 2.6), resample=Image.Resampling.BICUBIC, expand=True)
    img.paste(layer, (int(cx - layer.width // 2), int(cy - layer.height // 2)), layer)


def draw_cloud_scroll(draw, cx, cy, scale=1.0, ink=(24, 21, 18), fill=None, flip_x=False):
    """Draw authentic Ming woodblock auspicious cloud (xiangyun 祥云) with curled lobes & hatching."""
    s = scale
    fx = -1 if flip_x else 1
    lobes = [
        (-52, 8, 28, 20),
        (-22, -10, 34, 24),
        (16, -6, 30, 22),
        (48, 10, 24, 16),
        (0, 14, 46, 18),
    ]
    if fill:
        for lx, ly, rx, ry in lobes:
            x0 = cx + (lx * fx - rx) * s
            y0 = cy + (ly - ry) * s
            x1 = cx + (lx * fx + rx) * s
            y1 = cy + (ly + ry) * s
            draw.ellipse([x0, y0, x1, y1], fill=fill)

    # Outer scalloped cloud outline
    for lx, ly, rx, ry in lobes[:4]:
        x0 = cx + (lx * fx - rx) * s
        y0 = cy + (ly - ry) * s
        x1 = cx + (lx * fx + rx) * s
        y1 = cy + (ly + ry) * s
        draw.arc([x0, y0, x1, y1], start=170 if not flip_x else 10, end=20 if not flip_x else 190,
                 fill=ink, width=max(2, int(4 * s)))

    # Trailing cloud tail swirl
    tail = [
        (cx - 72 * fx * s, cy + 20 * s),
        (cx - 18 * fx * s, cy + 30 * s),
        (cx + 42 * fx * s, cy + 24 * s),
        (cx + 84 * fx * s, cy + 8 * s),
        (cx + 68 * fx * s, cy - 4 * s),
    ]
    c_pts = catmull_rom(tail, 10)
    draw.line(c_pts, fill=ink, width=max(2, int(4 * s)))
    # Inner spiral curls
    for sx, sy, sr in [(-24, -4, 10), (18, 0, 9)]:
        pts = []
        for i in range(18):
            t = i / 17
            a = t * 2.5 * math.pi
            r = sr * s * (1 - 0.7 * t)
            pts.append((cx + sx * fx * s + math.cos(a) * r * fx, cy + sy * s + math.sin(a) * r))
        draw.line(pts, fill=ink, width=max(2, int(2.6 * s)))


def draw_trigram(draw, cx, cy, bits, size=44, angle_deg=0, color=(24, 21, 18), thickness=7):
    """Draw a crisp Bagua trigram (bits: tuple of 3 ints, 1=yang solid, 0=yin broken)."""
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)

    def rot(px, py):
        return (cx + px * ca - py * sa, cy + px * sa + py * ca)

    spacing = size * 0.34
    half_w = size * 0.56
    gap = size * 0.14
    for idx, bit in enumerate(bits):
        ly = (idx - 1) * spacing
        if bit == 1:
            draw.line([rot(-half_w, ly), rot(half_w, ly)], fill=color, width=thickness)
        else:
            draw.line([rot(-half_w, ly), rot(-gap, ly)], fill=color, width=thickness)
            draw.line([rot(gap, ly), rot(half_w, ly)], fill=color, width=thickness)


def draw_constellation(draw, pts, color=(24, 21, 18), fill=(235, 224, 198), r=9, line_w=3):
    """Draw connected Daoist star-nodes (xingdou 星斗)."""
    if len(pts) >= 2:
        draw.line(pts, fill=color, width=line_w)
    for x, y in pts:
        draw.ellipse([x - r, y - r, x + r, y + r], fill=fill, outline=color, width=line_w)
        draw.ellipse([x - r * 0.32, y - r * 0.32, x + r * 0.32, y + r * 0.32], fill=color)


def draw_lanxian_border(draw, pal, style="classic", pad=44, title_left=None, title_right=None):
    """Draw authentic Ming Daozang woodblock frame (四周双边 + corners + optional cartouche)."""
    ink = pal["ink"]
    soft = pal["ink_soft"]
    red = pal["red"]
    gold = pal["gold"]

    x0, y0, x1, y1 = pad, pad, W - pad, H - pad
    # Outer thick woodcut frame
    draw.rectangle([x0, y0, x1, y1], outline=ink, width=8)
    # Inner hairline
    ix0, iy0, ix1, iy1 = x0 + 14, y0 + 14, x1 - 14, y1 - 14
    draw.rectangle([ix0, iy0, ix1, iy1], outline=ink, width=3)

    if style == "leiwen":
        # Thunder-coil key-fret band between outer & inner border
        draw.rectangle([x0 + 36, y0 + 36, x1 - 36, y1 - 36], outline=ink, width=3)
        step = 36
        for x in range(x0 + 18, x1 - 36, step):
            for by in (y0 + 16, y1 - 34):
                draw.rectangle([x + 2, by + 2, x + step - 4, by + 18], outline=soft, width=2)
                draw.line([(x + 8, by + 10), (x + step - 10, by + 10)], fill=soft, width=2)
        for y in range(y0 + 38, y1 - 36, step):
            for bx in (x0 + 16, x1 - 34):
                draw.rectangle([bx + 2, y + 2, bx + 18, y + step - 4], outline=soft, width=2)
                draw.line([(bx + 10, y + 8), (bx + 10, y + step - 10)], fill=soft, width=2)

    elif style == "bagua_corners":
        # Engraved corner medallions with Bagua trigrams
        trigrams = [(1, 1, 1), (0, 0, 0), (1, 0, 1), (0, 1, 0)]
        corners = [(ix0 + 54, iy0 + 54), (ix1 - 54, iy0 + 54),
                   (ix0 + 54, iy1 - 54), (ix1 - 54, iy1 - 54)]
        for (cx, cy), bits in zip(corners, trigrams):
            draw.ellipse([cx - 38, cy - 38, cx + 38, cy + 38], outline=ink, width=3)
            draw.ellipse([cx - 31, cy - 31, cx + 31, cy + 31], outline=soft, width=1)
            draw_trigram(draw, cx, cy, bits, size=34, color=ink, thickness=5)

    elif style == "classic":
        # Corner ruyi-fret brackets
        c = 44
        for cx, cy, dx, dy in [(ix0, iy0, 1, 1), (ix1, iy0, -1, 1),
                               (ix0, iy1, 1, -1), (ix1, iy1, -1, -1)]:
            draw.line([(cx + dx * 10, cy + dy * c), (cx + dx * c, cy + dy * c),
                       (cx + dx * c, cy + dy * 10)], fill=ink, width=4)
            rx0, rx1 = sorted((cx + dx * 10, cx + dx * 24))
            ry0, ry1 = sorted((cy + dy * 10, cy + dy * 24))
            draw.rectangle([rx0, ry0, rx1, ry1], outline=red, width=2)

    elif style == "cloud_arch":
        # Temple arch corner spandrels with fine woodcut hatching
        draw.rectangle([ix0 + 10, iy0 + 10, ix1 - 10, iy1 - 10], outline=soft, width=2)
        for cx, flip in [(ix0 + 96, False), (ix1 - 96, True)]:
            draw_cloud_scroll(draw, cx, iy0 + 48, scale=0.85, ink=ink, flip_x=flip)
            draw_cloud_scroll(draw, cx, iy1 - 48, scale=0.85, ink=ink, flip_x=flip)

    elif style == "celestial":
        # Astronomical degree ticks along inner frame
        for x in range(ix0 + 20, ix1 - 16, 20):
            tick = 14 if (x - ix0) % 100 == 0 else 7
            draw.line([(x, iy0), (x, iy0 + tick)], fill=soft, width=2)
            draw.line([(x, iy1), (x, iy1 - tick)], fill=soft, width=2)
        for y in range(iy0 + 20, iy1 - 16, 20):
            tick = 14 if (y - iy0) % 100 == 0 else 7
            draw.line([(ix0, y), (ix0 + tick, y)], fill=soft, width=2)
            draw.line([(ix1, y), (ix1 - tick, y)], fill=soft, width=2)

    # Optional Ming Daozang side archival title cartouche
    if title_right:
        bx0, by0, bx1, by1 = ix1 - 68, iy0 + 36, ix1 - 14, iy0 + 36 + len(title_right) * 44 + 34
        draw.rectangle([bx0, by0, bx1, by1], fill=pal["bg"], outline=ink, width=3)
        draw.rectangle([bx0 + 4, by0 + 4, bx1 - 4, by1 - 4], outline=soft, width=1)
        draw_vertical_text(draw, title_right, (bx0 + bx1) // 2, by0 + 18, 34, ink, bold=True, spacing=8)

    if title_left:
        bx0, by0, bx1, by1 = ix0 + 14, iy0 + 36, ix0 + 68, iy0 + 36 + len(title_left) * 44 + 34
        draw.rectangle([bx0, by0, bx1, by1], fill=pal["bg"], outline=ink, width=3)
        draw.rectangle([bx0 + 4, by0 + 4, bx1 - 4, by1 - 4], outline=soft, width=1)
        draw_vertical_text(draw, title_left, (bx0 + bx1) // 2, by0 + 18, 34, ink, bold=True, spacing=8)


def draw_mounted_talisman_strip(draw, pal, cx, y0, y1, half_w=175, strip_fill=(238, 212, 138)):
    """Draw a traditional yellow-paper talisman strip mounted on aged archival paper."""
    ink = pal["ink"]
    soft = pal["ink_soft"]
    # Drop shadow / woodblock recessed edge
    draw.rectangle([cx - half_w + 8, y0 + 8, cx + half_w + 8, y1 + 8], fill=(80, 62, 40, 55))
    # Talisman paper body
    draw.rectangle([cx - half_w, y0, cx + half_w, y1], fill=strip_fill, outline=ink, width=4)
    draw.rectangle([cx - half_w + 10, y0 + 10, cx + half_w - 10, y1 - 10], outline=soft, width=2)
    # Subtle woodblock vertical paper-crease & grain lines inside strip
    for x in range(cx - half_w + 22, cx + half_w - 18, 18):
        draw.line([(x, y0 + 14), (x, y1 - 14)], fill=(150, 118, 62, 24), width=1)


def draw_woodcut_hatching(draw, x0, y0, x1, y1, step=10, color=(40, 32, 24, 90), angle="diag", width=2):
    """Draw fine woodblock parallel hatching lines inside a bounding box."""
    if angle == "horiz":
        for y in range(int(y0), int(y1), step):
            draw.line([(x0, y), (x1, y)], fill=color, width=width)
    elif angle == "vert":
        for x in range(int(x0), int(x1), step):
            draw.line([(x, y0), (x, y1)], fill=color, width=width)
    else:
        w = x1 - x0
        h = y1 - y0
        for d in range(-int(h), int(w + h), step):
            ax = x0 + d
            ay = y0
            bx = x0 + d - h
            by = y1
            draw.line([(ax, ay), (bx, by)], fill=color, width=width)


def draw_calligraphic_seal_char(img, cx, cy, ch, size, color, seed=1):
    """Draw a bold classical serif character softened with brush-ink feel."""
    draw = ImageDraw.Draw(img, "RGBA")
    draw_centered_text(draw, ch, cx, cy, size, color, bold=True)


# =============================================================================
# 4. TWENTY-ONE BESPOKE MING DAOZANG PLATE RENDERERS
# =============================================================================

def render_tao_huasha():
    """1. tao-huasha — Ward-Off-Malignance Talisman (化煞符)"""
    img, pal = make_paper("xuan", seed=101)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, red, gold = pal["ink"], pal["red"], pal["gold"]

    # Woodblock background subtle radial hatching behind talisman
    for a in range(0, 360, 6):
        rad = math.radians(a)
        draw.line([(W // 2 + math.cos(rad) * 140, H // 2 + math.sin(rad) * 180),
                   (W // 2 + math.cos(rad) * 390, H // 2 + math.sin(rad) * 520)],
                  fill=(130, 108, 76, 34), width=2)

    draw_lanxian_border(draw, pal, style="bagua_corners", title_right="化煞神符")
    draw_mounted_talisman_strip(draw, pal, W // 2 - 20, 130, 1140, half_w=176, strip_fill=(234, 204, 134))

    pen = BrushPen(img, seed=101)
    cx = W // 2 - 20
    # Sanqing head
    pen.sanqing_head(cx, 225, scale=0.95, color=ink, accent_red=red)
    # Cinnabar command header
    draw_centered_text(draw, "敕令", cx, 338, 66, red, bold=True)
    # Layered calligraphic fu body: interlocking diagonal ward strokes framing crisp 化煞 calligraphy
    for y_off, w_span in [(415, 118), (605, 128), (795, 114)]:
        pen.stroke([(cx - w_span, y_off - 24), (cx, y_off + 12), (cx + w_span, y_off - 20)],
                   w0=14, wm=14, w1=7, color=ink)
        pen.stroke([(cx + w_span * 0.85, y_off + 20), (cx, y_off - 8), (cx - w_span * 0.85, y_off + 28)],
                   w0=10, wm=11, w1=5, color=red, alpha=215)
    # Crisp seal characters framed cleanly in fu belly
    draw_centered_text(draw, "化", cx, 505, 96, ink, bold=True)
    draw_centered_text(draw, "煞", cx, 695, 96, ink, bold=True)
    # Swirling cloud-seal tail (yunzhuan)
    pen.yunzhuan_coil(cx - 52, 875, 72, 56, turns=2.2, color=ink, w0=14, wm=11, w1=4, clockwise=True)
    pen.yunzhuan_coil(cx + 52, 875, 72, 56, turns=2.2, color=ink, w0=14, wm=11, w1=4, clockwise=False)
    pen.stroke([(cx - 108, 995), (cx, 1045), (cx + 115, 988)], w0=16, wm=18, w1=7, color=ink)
    # Dipper star-nodes flanking
    draw_constellation(draw, [(cx - 126, 440), (cx - 132, 545), (cx - 118, 650), (cx - 128, 760)],
                       color=red, fill=(238, 212, 138), r=8, line_w=2)
    draw_constellation(draw, [(cx + 126, 440), (cx + 132, 545), (cx + 118, 650), (cx + 128, 760)],
                       color=ink, fill=(238, 212, 138), r=8, line_w=2)

    draw_cinnabar_seal(img, cx + 110, 1030, 126, "化煞镇坛", style="zhuwen", seed=101, color=red)
    return apply_woodblock_patina(img, 101)


def render_tao_jingtiandi():
    """2. tao-jingtiandi — Purify Heaven & Earth Talisman (净天地符)"""
    img, pal = make_paper("silk", seed=102, silk_weave=True)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    # Ming woodblock Heaven (dark ink sky canopy) & Earth (aged silk) cosmological division
    draw.rectangle([58, 58, W - 58, 420], fill=(38, 42, 46))
    draw_woodcut_hatching(draw, 58, 58, W - 58, 420, step=14, color=(62, 68, 74, 120), angle="horiz", width=2)
    # Engraved celestial stars & pale clouds in Heaven band
    draw_constellation(draw, [(165, 165), (275, 130), (390, 150)], color=(234, 224, 196), fill=(38, 42, 46), r=8, line_w=2)
    draw_constellation(draw, [(585, 150), (695, 130), (805, 165)], color=(234, 224, 196), fill=(38, 42, 46), r=8, line_w=2)
    draw_cloud_scroll(draw, 220, 345, scale=1.08, ink=(232, 224, 200), fill=(54, 60, 66), flip_x=False)
    draw_cloud_scroll(draw, W - 220, 345, scale=1.08, ink=(232, 224, 200), fill=(54, 60, 66), flip_x=True)

    draw_lanxian_border(draw, pal, style="classic", title_left="净天地神咒")

    cx = W // 2 + 18
    # Flanking symmetrical engraved cloud scrolls in Earth zone
    for y in (580, 775):
        draw_cloud_scroll(draw, 195, y, scale=0.98, ink=ink, fill=(214, 212, 194, 210), flip_x=False)
        draw_cloud_scroll(draw, W - 155, y, scale=0.98, ink=ink, fill=(214, 212, 194, 210), flip_x=True)

    # Engraved lotus pedestal at bottom
    ly = 1055
    for dx, rx, ry, h_off in [
        (-168, 50, 68, 18), (-90, 58, 80, 8), (0, 66, 92, 0), (90, 58, 80, 8), (168, 50, 68, 18)
    ]:
        px = cx + dx
        py = ly + h_off
        draw.pieslice([px - rx, py - ry, px + rx, py + ry], 190, 350,
                      fill=(206, 192, 166), outline=ink, width=4)
        for v in (-0.4, 0, 0.4):
            draw.line([(px, py), (px + rx * v * 0.8, py - ry * 0.85)], fill=soft, width=2)
    draw.rectangle([cx - 215, ly + 18, cx + 215, ly + 44], fill=(182, 168, 142), outline=ink, width=4)
    draw_woodcut_hatching(draw, cx - 208, ly + 22, cx + 208, ly + 40, step=10, color=soft, angle="vert", width=2)

    # Central calligraphic fu bridging Heaven & Earth
    pen = BrushPen(img, seed=102)
    # Pale-gold Sanqing head gleaming in Heaven band
    pen.sanqing_head(cx, 205, scale=1.02, color=(238, 224, 184), accent_red=(212, 74, 54))
    draw_centered_text(draw, "敕令", cx, 335, 62, (238, 214, 152), bold=True)

    # Clean, un-obscured calligraphic characters in Earth band flanked by brush arcs
    for idx, (ch, y) in enumerate([("净", 495), ("天", 620), ("地", 745)]):
        w_l = 126 if idx % 2 == 0 else 108
        pen.stroke([(cx - w_l, y - 52), (cx, y - 66), (cx + w_l, y - 50)], w0=11, wm=13, w1=5, color=ink)
        draw_centered_text(draw, ch, cx, y, 88, red if idx == 0 else ink, bold=True)
    # Swirling water/purification yunzhuan coils above lotus
    pen.yunzhuan_coil(cx - 86, 895, 86, 56, turns=2.3, color=ink, w0=14, wm=11, w1=4, clockwise=True)
    pen.yunzhuan_coil(cx + 86, 895, 86, 56, turns=2.3, color=ink, w0=14, wm=11, w1=4, clockwise=False)

    draw_cinnabar_seal(img, 188, 1042, 120, "净坛神印", style="baiwen", seed=102, color=red)
    return apply_woodblock_patina(img, 102)


def render_tao_jinguang():
    """3. tao-jinguang — Golden Light Talisman (金光神咒符)"""
    img, pal = make_paper("saffron", seed=103)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, red, gold = pal["ink"], pal["red"], pal["gold"]

    # Rich antique dark-umber woodblock border surround for dramatic luminous contrast
    draw.rectangle([58, 58, W - 58, H - 58], fill=(64, 46, 26))
    cx, cy = W // 2, 600
    # Warm golden-ochre luminous aura discs stepping outward
    for rr, fc in [(440, (112, 80, 36)), (385, (162, 120, 52)), (335, (206, 164, 78)), (285, (238, 208, 128))]:
        draw.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=fc)

    # Radiant Ming woodblock sunburst rays (high-contrast gold & dark ink alternating rays)
    for i in range(72):
        ang = math.radians(i * 5)
        r_in = 85 if i % 2 == 0 else 135
        r_out = 580
        col = (242, 212, 126, 175) if i % 2 == 0 else (38, 26, 14, 145)
        w = 5 if i % 2 == 0 else 2
        draw.line([(cx + math.cos(ang) * r_in, cy + math.sin(ang) * r_in),
                   (cx + math.cos(ang) * r_out, cy + math.sin(ang) * r_out)], fill=col, width=w)

    # Central bright solar medallion for crisp calligraphy
    draw.ellipse([cx - 225, cy - 225, cx + 225, cy + 225], fill=(242, 216, 142), outline=ink, width=6)
    draw.ellipse([cx - 208, cy - 208, cx + 208, cy + 208], outline=red, width=3)

    draw_lanxian_border(draw, pal, style="cloud_arch", title_right="金光神咒")

    # Bold ink & gold-ochre calligraphic fu
    pen = BrushPen(img, seed=103)
    pen.sanqing_head(cx, 215, scale=1.08, color=(244, 222, 152), accent_red=(214, 68, 44))

    # Crisp calligraphic 金光神咒 inside golden solar disc
    draw_centered_text(draw, "金光", cx, 505, 108, ink, bold=True)
    pen.stroke([(cx - 145, 595), (cx, 578), (cx + 145, 595)], w0=16, wm=18, w1=8, color=red)
    draw_centered_text(draw, "神咒", cx, 690, 96, ink, bold=True)

    # Lower sweeping cloud-seal & rays
    pen.yunzhuan_coil(cx, 965, 155, 68, turns=2.3, color=(244, 222, 152), w0=16, wm=13, w1=5)
    pen.stroke([(cx - 185, 1070), (cx, 1098), (cx + 185, 1068)], w0=16, wm=16, w1=7, color=(244, 222, 152))

    # Eight golden solar nodes around halo
    for a in range(0, 360, 45):
        sx = cx + math.cos(math.radians(a)) * 265
        sy = cy + math.sin(math.radians(a)) * 265
        draw.ellipse([sx - 11, sy - 11, sx + 11, sy + 11], fill=(248, 228, 162), outline=ink, width=3)

    draw_cinnabar_seal(img, 185, 1055, 124, "金光护体", style="baiwen", seed=103, color=red)
    return apply_woodblock_patina(img, 103)


def render_tao_leizu():
    """4. tao-leizu — Thunder Ancestor Talisman (雷祖符)"""
    img, pal = make_paper("mulberry", seed=104)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    # Dramatic dark storm-cloud lower-left to upper-right woodblock contrast band
    draw.rectangle([82, 82, W - 82, 330], fill=(38, 34, 32))
    draw_woodcut_hatching(draw, 82, 82, W - 82, 330, step=12, color=(68, 60, 52, 115), angle="diag", width=2)
    draw_cloud_scroll(draw, 250, 278, scale=1.18, ink=(232, 214, 174), fill=(52, 46, 42))
    draw_cloud_scroll(draw, 730, 278, scale=1.18, ink=(232, 214, 174), fill=(52, 46, 42), flip_x=True)

    # Dramatic leiwen thunder-coil woodblock border
    draw_lanxian_border(draw, pal, style="leiwen", title_left="九天应元雷祖")

    cx = W // 2 + 22
    pen = BrushPen(img, seed=104)
    # Glowing Sanqing head + Rain/Thunder canopy in the dark storm band
    pen.sanqing_head(cx, 178, scale=0.98, color=(240, 222, 174), accent_red=(212, 68, 48))

    # Bold calligraphic "雨" (rain/thunder canopy)
    pen.stroke([(cx - 165, 375), (cx, 362), (cx + 168, 375)], w0=20, wm=22, w1=14, color=ink)
    pen.stroke([(cx - 158, 380), (cx - 175, 485)], w0=16, wm=14, w1=8, color=ink)
    pen.stroke([(cx + 160, 380), (cx + 175, 485)], w0=16, wm=14, w1=8, color=ink)
    for dx in (-92, -34, 34, 92):
        pen.dot(cx + dx, 428, r=10, color=ink)
        pen.dot(cx + dx, 465, r=8, color=red)

    # Dynamic calligraphic lightning-script fu body
    draw_centered_text(draw, "雷祖", cx, 558, 96, ink, bold=True)
    bolt = [
        (cx + 18, 622),
        (cx - 112, 695),
        (cx + 102, 755),
        (cx - 122, 835),
        (cx + 108, 905),
        (cx - 28, 995),
        (cx + 22, 1085),
    ]
    pen.stroke(bolt, w0=24, wm=20, w1=7, color=ink, wave=0.25)
    bolt_red = [(x + 14, y + 6) for x, y in bolt[:5]]
    pen.stroke(bolt_red, w0=10, wm=9, w1=4, color=red, alpha=205)

    # Thunder-drum medallions flanking
    for tx, ty in [(200, 665), (200, 825), (815, 665), (815, 825)]:
        draw.ellipse([tx - 34, ty - 34, tx + 34, ty + 34], fill=(64, 52, 40), outline=gold, width=4)
        draw.ellipse([tx - 18, ty - 18, tx + 18, ty + 18], outline=(234, 214, 168), width=2)

    pen.yunzhuan_coil(cx - 102, 1025, 86, 52, turns=2.1, color=ink, w0=14, wm=11, w1=4)
    pen.yunzhuan_coil(cx + 108, 1025, 86, 52, turns=2.1, color=ink, w0=14, wm=11, w1=4, clockwise=False)

    draw_cinnabar_seal(img, 738, 1060, 128, "雷霆都司", style="baiwen", seed=104, color=red)
    return apply_woodblock_patina(img, 104)


def render_tao_lingpai():
    """5. tao-lingpai — Daoist Command Tablet (令牌)"""
    img, pal = make_paper("xuan", seed=105)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    draw_lanxian_border(draw, pal, style="classic", title_right="五雷令牌")

    cx = W // 2 - 12
    # Braided cinnabar silk hanging cord at top
    draw.arc([cx - 56, 86, cx + 56, 235], 180, 360, fill=red, width=10)
    draw.arc([cx - 48, 94, cx + 48, 227], 180, 360, fill=ink, width=2)
    # Decorative Chinese knot at cord base
    draw.polygon([(cx, 175), (cx + 28, 205), (cx, 235), (cx - 28, 205)], fill=red, outline=ink, width=3)

    # Carved antique hardwood / dark-jade command plaque silhouette
    # Arched dragon-cloud crest at top
    plaque_top = 235
    plaque_bot = 985
    pw = 192
    # Drop shadow
    draw.rounded_rectangle([cx - pw + 12, plaque_top + 60, cx + pw + 12, plaque_bot + 12],
                           radius=24, fill=(60, 48, 34, 65))
    # Main plaque body (deep antique jujube-wood / sandalwood tone)
    wood_dark = (88, 56, 36)
    wood_mid = (118, 78, 48)
    wood_hi = (156, 114, 72)
    draw.pieslice([cx - pw, plaque_top, cx + pw, plaque_top + 220], 180, 360,
                  fill=wood_dark, outline=ink, width=6)
    draw.rounded_rectangle([cx - pw, plaque_top + 100, cx + pw, plaque_bot],
                           radius=20, fill=wood_dark, outline=ink, width=6)

    # Bevelled inner carved frame
    draw.pieslice([cx - pw + 22, plaque_top + 22, cx + pw - 22, plaque_top + 210], 180, 360,
                  fill=wood_mid, outline=gold, width=4)
    draw.rounded_rectangle([cx - pw + 22, plaque_top + 108, cx + pw - 22, plaque_bot - 22],
                           radius=12, fill=wood_mid, outline=gold, width=4)

    # Woodgrain woodblock hatching on plaque face
    draw_woodcut_hatching(draw, cx - pw + 28, plaque_top + 115, cx + pw - 28, plaque_bot - 28,
                          step=11, color=(56, 34, 20, 72), angle="vert", width=2)

    # Carved dragon-cloud crest relief in arch
    draw_cloud_scroll(draw, cx - 72, plaque_top + 96, scale=0.72, ink=gold, fill=(104, 68, 42))
    draw_cloud_scroll(draw, cx + 72, plaque_top + 96, scale=0.72, ink=gold, fill=(104, 68, 42), flip_x=True)
    # Sun/Pearl at top center
    draw.ellipse([cx - 24, plaque_top + 54, cx + 24, plaque_top + 102], fill=red, outline=gold, width=4)
    draw_centered_text(draw, "敕", cx, plaque_top + 78, 32, (242, 224, 174), bold=True)

    # Carved inner cartouche with bold engraved gold/ivory seal script: 五雷號令
    draw.rectangle([cx - 112, plaque_top + 165, cx + 112, plaque_bot - 68],
                   fill=(72, 44, 28), outline=gold, width=4)
    draw.rectangle([cx - 102, plaque_top + 175, cx + 102, plaque_bot - 78],
                   outline=wood_hi, width=2)
    draw_vertical_text(draw, "五雷號令", cx, plaque_top + 205, 114, (238, 214, 152), bold=True, spacing=24)

    # Flanking engraved thunder-stars on plaque side rails
    for y in (460, 580, 700, 820):
        draw.ellipse([cx - 148, y - 8, cx - 132, y + 8], fill=gold, outline=ink, width=2)
        draw.ellipse([cx + 132, y - 8, cx + 148, y + 8], fill=gold, outline=ink, width=2)

    # Hanging silk tassel below plaque
    draw.line([(cx, plaque_bot), (cx, plaque_bot + 42)], fill=red, width=8)
    draw.ellipse([cx - 22, plaque_bot + 36, cx + 22, plaque_bot + 72], fill=gold, outline=ink, width=3)
    for dx in range(-36, 37, 6):
        draw.line([(cx + dx * 0.35, plaque_bot + 70), (cx + dx, plaque_bot + 195)],
                  fill=red if abs(dx) % 12 == 0 else (138, 26, 20), width=4)

    draw_cinnabar_seal(img, 185, 1085, 116, "道藏法器", style="zhuwen", seed=105, color=red)
    return apply_woodblock_patina(img, 105)


def render_tao_liujia():
    """6. tao-liujia — Six Jia Guardians Talisman (六甲符)"""
    img, pal = make_paper("xuan", seed=106)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red = pal["ink"], pal["ink_soft"], pal["red"]

    draw_lanxian_border(draw, pal, style="classic")

    # Top header banner: Classical Ming Daozang woodblock plate title
    draw.rectangle([76, 82, W - 76, 178], fill=(222, 208, 176), outline=ink, width=4)
    draw_centered_text(draw, "太上六甲护身神符", W // 2, 130, 54, ink, bold=True)

    # Big Dipper (Beidou) star constellation across upper sky band
    dipper = [(160, 255), (270, 232), (385, 252), (495, 276), (595, 240), (705, 248), (795, 295)]
    draw_constellation(draw, dipper, color=red, fill=pal["bg"], r=11, line_w=3)
    draw.line([(76, 330), (W - 76, 330)], fill=ink, width=4)

    # Six rhythmic Daozang calligraphic columns (甲子 甲戌 甲申 甲午 甲辰 甲寅)
    stems = ["甲子", "甲戌", "甲申", "甲午", "甲辰", "甲寅"]
    col_x0, col_x1 = 86, W - 86
    col_w = (col_x1 - col_x0) / 6.0
    pen = BrushPen(img, seed=106)

    for i, label in enumerate(stems):
        x_left = int(col_x0 + i * col_w)
        x_right = int(col_x0 + (i + 1) * col_w)
        cx = (x_left + x_right) // 2
        if i > 0:
            draw.line([(x_left, 330), (x_left, 1085)], fill=ink, width=3)

        # Column header cartouche
        draw.rectangle([x_left + 8, 344, x_right - 8, 434], outline=soft, width=2)
        draw_vertical_text(draw, label, cx, 352, 34, red if i % 2 == 0 else ink, bold=True, spacing=2)

        # Distinct calligraphic fu glyph in each of the 6 columns
        y_top = 465
        # Mini triple tick
        pen.stroke([(cx - 32, y_top + 18), (cx, y_top - 4), (cx + 34, y_top + 18)], w0=9, wm=11, w1=5, color=ink)
        # Vertical spine with varying rhythm per column
        sway = 18 if i % 2 == 0 else -18
        pen.stroke([(cx, y_top + 22), (cx + sway, 640), (cx - sway, 810), (cx, 995)],
                   w0=13, wm=11, w1=5, color=ink)
        # Rhythmic horizontal & coiled brush ligatures
        for k in range(3):
            yy = 545 + k * 135 + (i % 3) * 14
            pen.stroke([(cx - 38, yy - 12), (cx, yy + 10), (cx + 38, yy - 10)], w0=9, wm=10, w1=4, color=ink)
        pen.yunzhuan_coil(cx, 960, 38, 44, turns=1.9, color=ink, w0=9, wm=8, w1=3, clockwise=(i % 2 == 0))
        pen.dot(cx, 1042, r=7, color=red)

    draw.line([(76, 1085), (W - 76, 1085)], fill=ink, width=4)
    draw_centered_text(draw, "正统道藏洞神部", 310, 1142, 38, soft, bold=False)
    draw_cinnabar_seal(img, 760, 1125, 118, "六甲护身", style="zhuwen", seed=106, color=red)
    return apply_woodblock_patina(img, 106)


def render_tao_pingan():
    """7. tao-pingan — Peace & Safety Talisman (平安符)"""
    img, pal = make_paper("saffron", seed=107)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    # Rich antique brocade mounting mat around unrolled temple talisman
    draw.rectangle([52, 52, W - 52, H - 52], fill=(166, 122, 62), outline=ink, width=8)
    for x in range(60, W - 60, 32):
        for y in range(60, H - 60, 32):
            draw.polygon([(x + 16, y + 4), (x + 28, y + 16), (x + 16, y + 28), (x + 4, y + 16)],
                         outline=(114, 78, 34), width=2)

    # Asymmetric traditional temple mounting: tall unrolled saffron talisman on LEFT,
    # paired with an octagonal folded-talisman sachet & blessing inscription on RIGHT
    sx0, sx1 = 108, 608
    draw.rectangle([sx0, 118, sx1, H - 118], fill=(242, 216, 144), outline=ink, width=6)
    draw.rectangle([sx0 + 16, 134, sx1 - 16, H - 134], outline=red, width=3)

    cx = (sx0 + sx1) // 2
    draw_cloud_scroll(draw, cx, 200, scale=0.88, ink=ink, fill=(236, 204, 128))

    pen = BrushPen(img, seed=107)
    pen.sanqing_head(cx, 285, scale=0.92, color=ink, accent_red=red)
    draw_centered_text(draw, "敕令", cx, 405, 64, red, bold=True)

    pen.stroke([(cx - 132, 472), (cx, 456), (cx + 132, 472)], w0=16, wm=18, w1=10, color=ink)
    draw_centered_text(draw, "平", cx, 575, 118, ink, bold=True)
    pen.stroke([(cx - 124, 675), (cx, 695), (cx + 124, 675)], w0=14, wm=14, w1=7, color=red)
    draw_centered_text(draw, "安", cx, 795, 118, ink, bold=True)
    pen.yunzhuan_coil(cx, 948, 126, 62, turns=2.2, color=ink, w0=15, wm=12, w1=5)
    pen.stroke([(cx - 110, 1052), (cx, 1078), (cx + 110, 1048)], w0=14, wm=15, w1=6, color=ink)

    # Right side: classical temple woodblock inscription panel + triangular folded talisman (八卦折符)
    rx = 745
    draw.rectangle([646, 142, 844, 685], fill=(234, 214, 168), outline=ink, width=4)
    draw.rectangle([656, 152, 834, 675], outline=soft, width=2)
    draw_vertical_text(draw, "太上平安清吉", rx, 195, 50, ink, bold=True, spacing=18)

    # Traditional folded triangular temple talisman pouch hanging below inscription
    draw.line([(rx, 685), (rx, 765)], fill=red, width=6)
    tri = [(rx, 765), (rx + 106, 955), (rx - 106, 955)]
    draw.polygon(tri, fill=(224, 178, 86), outline=ink, width=5)
    draw.polygon([(rx, 795), (rx + 80, 938), (rx - 80, 938)], outline=red, width=3)
    draw_centered_text(draw, "安", rx, 892, 56, red, bold=True)
    for dx in range(-24, 25, 6):
        draw.line([(rx + dx * 0.3, 955), (rx + dx, 1095)], fill=red, width=4)

    draw_cinnabar_seal(img, cx, 1020, 116, "四季平安", style="zhuwen", seed=107, color=red)
    return apply_woodblock_patina(img, 107)


def render_tao_qixing_deng():
    """8. tao-qixing-deng — Seven-Star Lamp Altar (七星灯)"""
    img, pal = make_paper("mulberry", seed=108)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    # Dark engraved nocturnal temple sky panel in upper half
    draw.rectangle([66, 66, W - 66, 670], fill=(42, 38, 34))
    draw_woodcut_hatching(draw, 66, 66, W - 66, 670, step=14, color=(66, 58, 48, 110), angle="horiz", width=2)

    draw_lanxian_border(draw, pal, style="classic", title_right="北斗七星灯")

    # Seven stars of the Big Dipper in the night sky above
    sky_dipper = [(155, 225), (255, 195), (365, 215), (465, 245), (565, 200), (670, 212), (755, 265)]
    draw_constellation(draw, sky_dipper, color=(234, 212, 148), fill=(42, 38, 34), r=10, line_w=3)

    # Rising curling incense smoke plumes from lamps toward the stars
    pen = BrushPen(img, seed=108)
    for sx, sy in [(210, 590), (420, 560), (630, 590)]:
        smoke = [(sx, sy), (sx - 28, sy - 90), (sx + 32, sy - 185), (sx - 22, sy - 275), (sx + 16, sy - 340)]
        pen.stroke(smoke, w0=10, wm=7, w1=2, color=(212, 202, 178), alpha=155, bleed=False, dry=False)

    # Carved Daoist wooden altar table in lower half
    ax0, ax1, ay_top, ay_bot = 110, W - 110, 740, 1155
    # Tabletop surface in slight perspective
    draw.polygon([(ax0 + 48, ay_top - 85), (ax1 - 48, ay_top - 85), (ax1, ay_top), (ax0, ay_top)],
                 fill=(136, 98, 62), outline=ink, width=5)
    # Front apron & carved legs
    draw.rectangle([ax0, ay_top, ax1, ay_top + 78], fill=(104, 70, 44), outline=ink, width=5)
    # Carved cloud-scroll apron relief
    draw_cloud_scroll(draw, W // 2 - 150, ay_top + 40, scale=0.68, ink=gold)
    draw_cloud_scroll(draw, W // 2 + 150, ay_top + 40, scale=0.68, ink=gold, flip_x=True)
    # Altar cloth drape (vermilion brocade hanging down center)
    draw.polygon([(260, ay_top + 78), (W - 260, ay_top + 78), (W - 285, ay_bot - 40),
                  (W // 2, ay_bot + 10), (285, ay_bot - 40)],
                 fill=(146, 36, 26), outline=ink, width=5)
    draw.polygon([(286, ay_top + 96), (W - 286, ay_top + 96), (W - 306, ay_bot - 56),
                  (W // 2, ay_bot - 14), (306, ay_bot - 56)],
                 outline=gold, width=3)
    draw_centered_text(draw, "北斗", W // 2, ay_top + 215, 78, (236, 212, 148), bold=True)
    # Left & right altar legs with woodcut hatching
    for lx in (ax0 + 26, ax1 - 74):
        draw.rectangle([lx, ay_top + 78, lx + 48, ay_bot], fill=(92, 60, 38), outline=ink, width=4)
        draw_woodcut_hatching(draw, lx + 6, ay_top + 84, lx + 42, ay_bot - 6, step=10, color=ink, angle="diag", width=1)

    # Seven ornate bronze oil lamps arranged in the Big Dipper pattern across the altar
    lamps = [
        (195, 700), (295, 678), (395, 692), (495, 712),
        (585, 672), (685, 678), (770, 718),
    ]
    # Connecting golden constellation lines between lamps
    draw.line([(x, y - 48) for x, y in lamps], fill=(224, 186, 98, 120), width=2)
    for lx, ly in lamps:
        # Warm radiant glow halo behind flame
        draw.ellipse([lx - 34, ly - 108, lx + 34, ly - 32], fill=(236, 178, 68, 70))
        # Bronze pedestal base & stem
        draw.ellipse([lx - 26, ly - 6, lx + 26, ly + 12], fill=(128, 96, 52), outline=ink, width=3)
        draw.rectangle([lx - 6, ly - 38, lx + 6, ly - 2], fill=(142, 108, 58), outline=ink, width=2)
        # Ornate bronze oil bowl
        draw.pieslice([lx - 30, ly - 64, lx + 30, ly - 24], 0, 180, fill=(164, 126, 62), outline=ink, width=3)
        draw.ellipse([lx - 30, ly - 52, lx + 30, ly - 38], fill=(192, 152, 78), outline=ink, width=2)
        # Flickering flame tongue
        draw.polygon([(lx, ly - 100), (lx + 14, ly - 64), (lx, ly - 48), (lx - 14, ly - 64)],
                     fill=(242, 194, 72), outline=red, width=2)
        draw.polygon([(lx, ly - 88), (lx + 6, ly - 64), (lx, ly - 54), (lx - 6, ly - 64)],
                     fill=(255, 244, 198))

    draw_cinnabar_seal(img, 182, 1068, 114, "延寿七星", style="zhuwen", seed=108, color=red)
    return apply_woodblock_patina(img, 108)


def render_tao_sanqing_fu():
    """9. tao-sanqing-fu — Three Pure Ones Talisman (三清符)"""
    img, pal = make_paper("cinnabar_scroll", seed=109)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    draw_lanxian_border(draw, pal, style="classic")

    cx = W // 2
    # Grand triptych Three Pure Ones (玉清 / 上清 / 太清) woodblock talisman plate
    # Upper dark-cinnabar carved title plaque
    draw.rectangle([108, 96, W - 108, 186], fill=(142, 34, 24), outline=ink, width=5)
    draw.rectangle([118, 106, W - 118, 176], outline=gold, width=2)
    draw_centered_text(draw, "三清总召神符", cx, 141, 56, (244, 226, 184), bold=True)

    # Three distinct vertical talisman panels (玉清 / 上清 / 太清)
    pen = BrushPen(img, seed=109)
    columns = [
        (232, "玉清", 260, (240, 222, 184)),
        (cx, "上清", 225, (244, 228, 192)),
        (W - 232, "太清", 260, (240, 222, 184)),
    ]
    for col_x, label, top_y, fill_c in columns:
        draw.rectangle([col_x - 108, top_y, col_x + 108, 985], fill=fill_c, outline=ink, width=4)
        draw.rectangle([col_x - 98, top_y + 10, col_x + 98, 975], outline=soft, width=2)
        draw_cloud_scroll(draw, col_x, top_y + 54, scale=0.66, ink=ink, fill=fill_c)
        pen.sanqing_head(col_x, top_y + 128, scale=0.62, color=ink, accent_red=red)
        draw_vertical_text(draw, label, col_x, top_y + 215, 70, red if col_x == cx else ink, bold=True, spacing=16)
        # Calligraphic sacred ligature & yunzhuan coil per Pure One
        pen.stroke([(col_x - 68, 635), (col_x, 615), (col_x + 68, 635)], w0=12, wm=13, w1=6, color=ink)
        pen.stroke([(col_x, 625), (col_x - 14, 745), (col_x + 12, 855)], w0=14, wm=12, w1=5, color=ink)
        pen.yunzhuan_coil(col_x, 865, 68, 52, turns=2.1, color=ink, w0=12, wm=10, w1=4, clockwise=(col_x <= cx))
        draw_constellation(draw, [(col_x - 56, 720), (col_x, 745), (col_x + 56, 720)],
                           color=red, fill=fill_c, r=7, line_w=2)

    # Twin symmetrical vermilion official seals flanking bottom cartouche
    draw_cinnabar_seal(img, 200, 1090, 120, "道经师宝", style="zhuwen", seed=109, color=red)
    draw_centered_text(draw, "一气化三清", cx, 1090, 46, ink, bold=True)
    draw_cinnabar_seal(img, W - 200, 1090, 120, "三清法印", style="baiwen", seed=119, color=red)
    return apply_woodblock_patina(img, 109)


def render_tao_sanqing_ling():
    """10. tao-sanqing-ling — Three Pure Ones Ritual Bell (三清铃)"""
    img, pal = make_paper("verdigris_sheet", seed=110)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold, accent = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"], pal["accent"]

    cx = W // 2
    # Deep carved woodblock shrine niche behind the bronze bell (rich tonal depth & high stddev!)
    draw.pieslice([135, 95, W - 135, 685], 180, 360, fill=(44, 52, 46), outline=ink, width=6)
    draw.rectangle([135, 390, W - 135, 1145], fill=(44, 52, 46), outline=ink, width=6)
    draw_woodcut_hatching(draw, 145, 190, W - 145, 1135, step=14, color=(74, 88, 76, 110), angle="horiz", width=2)
    draw.pieslice([155, 115, W - 155, 685], 180, 360, outline=gold, width=3)
    draw.rectangle([155, 390, W - 155, 1125], outline=gold, width=2)

    draw_lanxian_border(draw, pal, style="classic", title_left="帝钟三清铃")

    bronze_dark = (88, 96, 68)
    bronze_mid = (146, 148, 98)
    bronze_hi = (206, 192, 124)

    # 1) Three-pronged Shanzizi (山字形) vajra/trident finial at top
    fy_base = 385
    draw.polygon([(cx, 152), (cx + 26, 232), (cx + 16, fy_base), (cx - 16, fy_base), (cx - 26, 232)],
                 fill=bronze_hi, outline=ink, width=5)
    for sign in (-1, 1):
        prong = [
            (cx + sign * 16, fy_base - 25),
            (cx + sign * 92, fy_base - 48),
            (cx + sign * 108, 242),
            (cx + sign * 84, 194),
            (cx + sign * 64, 255),
            (cx + sign * 60, fy_base - 82),
            (cx + sign * 16, fy_base - 62),
        ]
        draw.polygon(prong, fill=bronze_mid, outline=ink, width=5)
    draw.rounded_rectangle([cx - 66, fy_base - 24, cx + 66, fy_base + 14],
                           radius=12, fill=bronze_hi, outline=ink, width=4)

    # 2) Ringed cast-bronze grip handle
    draw.rectangle([cx - 26, fy_base + 14, cx + 26, 575], fill=bronze_dark, outline=ink, width=5)
    for ry in (428, 472, 516, 558):
        draw.rounded_rectangle([cx - 40, ry - 12, cx + 40, ry + 12],
                               radius=8, fill=bronze_hi, outline=ink, width=4)

    # 3) Flared cast-bronze bell body (di-zhong 帝钟)
    bell_top = 575
    bell_bot = 955
    bell_pts = [
        (cx - 88, bell_top),
        (cx + 88, bell_top),
        (cx + 168, 755),
        (cx + 216, bell_bot),
        (cx - 216, bell_bot),
        (cx - 168, 755),
    ]
    draw.polygon(bell_pts, fill=bronze_mid, outline=ink, width=6)
    draw.polygon([(cx - 72, bell_top + 10), (cx - 18, bell_top + 10), (cx - 48, bell_bot - 14), (cx - 148, bell_bot - 14)],
                 fill=(222, 210, 142, 130))
    draw.polygon([(cx + 35, bell_top + 10), (cx + 84, bell_top + 10), (cx + 206, bell_bot - 10), (cx + 94, bell_bot - 10)],
                 fill=(48, 56, 44, 105))
    draw_woodcut_hatching(draw, cx + 30, bell_top + 18, cx + 194, bell_bot - 18,
                          step=9, color=(30, 36, 26, 95), angle="diag", width=2)

    for by in (660, 785, 898):
        half_w = 128 + int((by - bell_top) * 0.22)
        draw.line([(cx - half_w, by), (cx + half_w, by)], fill=ink, width=4)
        draw.line([(cx - half_w + 4, by + 10), (cx + half_w - 4, by + 10)], fill=bronze_hi, width=2)
    draw_cloud_scroll(draw, cx - 72, 722, scale=0.68, ink=ink, fill=bronze_hi)
    draw_cloud_scroll(draw, cx + 72, 722, scale=0.68, ink=ink, fill=bronze_hi, flip_x=True)
    draw_centered_text(draw, "三清", cx, 845, 62, ink, bold=True)

    draw.ellipse([cx - 216, bell_bot - 26, cx + 216, bell_bot + 32], fill=bronze_dark, outline=ink, width=6)
    draw.ellipse([cx - 34, bell_bot + 6, cx + 34, bell_bot + 64], fill=bronze_hi, outline=ink, width=5)

    # Flowing cinnabar silk tassel tied to grip
    draw.line([(cx + 38, 475), (cx + 150, 530), (cx + 225, 645), (cx + 245, 795)], fill=(196, 44, 32), width=8)
    draw.ellipse([cx + 228, 783, cx + 262, 819], fill=gold, outline=ink, width=3)
    for dx in range(-28, 29, 6):
        draw.line([(cx + 245 + dx * 0.3, 817), (cx + 245 + dx, 958)], fill=(196, 44, 32), width=4)

    draw_cinnabar_seal(img, 205, 1068, 114, "帝钟震坛", style="baiwen", seed=110, color=red)
    return apply_woodblock_patina(img, 110)


def render_tao_taibai():
    """11. tao-taibai — Taibai Jinxing (太白金星)"""
    img, pal = make_paper("silk", seed=111, silk_weave=True)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    draw_lanxian_border(draw, pal, style="celestial", title_right="太白金星")

    cx, cy = W // 2 - 20, 470
    # Engraved Venus 8-point celestial star-wheel in double-ring halo
    for rr, rw in [(252, 5), (236, 2), (176, 4), (164, 2)]:
        draw.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=ink, width=rw)
    # Woodcut radial hatching in outer star-wheel ring
    for a in range(0, 360, 4):
        rad = math.radians(a)
        draw.line([(cx + math.cos(rad) * 176, cy + math.sin(rad) * 176),
                   (cx + math.cos(rad) * 236, cy + math.sin(rad) * 236)],
                  fill=(110, 106, 92, 95), width=2)

    # 8-pointed Venus compass/star-wheel
    for i in range(8):
        ang = math.radians(i * 45)
        ang_l = math.radians(i * 45 - 12)
        ang_r = math.radians(i * 45 + 12)
        r_tip = 228 if i % 2 == 0 else 172
        r_mid = 66
        p_tip = (cx + math.cos(ang) * r_tip, cy + math.sin(ang) * r_tip)
        p_l = (cx + math.cos(ang_l) * r_mid, cy + math.sin(ang_l) * r_mid)
        p_r = (cx + math.cos(ang_r) * r_mid, cy + math.sin(ang_r) * r_mid)
        draw.polygon([(cx, cy), p_l, p_tip], fill=(214, 184, 110) if i % 2 == 0 else (188, 178, 152), outline=ink, width=3)
        draw.polygon([(cx, cy), p_tip, p_r], fill=(154, 126, 68) if i % 2 == 0 else (128, 124, 106), outline=ink, width=3)

    # Central Venus medallion
    draw.ellipse([cx - 64, cy - 64, cx + 64, cy + 64], fill=(238, 228, 202), outline=ink, width=5)
    draw_centered_text(draw, "太白", cx, cy, 52, ink, bold=True)

    # Auspicious cloud scrolls framing the star-wheel
    draw_cloud_scroll(draw, 225, 225, scale=1.05, ink=ink, fill=(216, 214, 196))
    draw_cloud_scroll(draw, 695, 240, scale=0.95, ink=ink, fill=(216, 214, 196), flip_x=True)
    draw_cloud_scroll(draw, 245, 765, scale=1.15, ink=ink, fill=(216, 214, 196))

    # Gracefully curved Daoist horsetail whisk (fuchen 拂尘) across lower half
    pen = BrushPen(img, seed=111)
    # Carved wooden whisk handle (diagonal from lower-left to center-right)
    handle = [(165, 1110), (310, 1020), (455, 925), (565, 845)]
    pen.stroke(handle, w0=18, wm=20, w1=14, color=(94, 62, 38), dry=False)
    pen.stroke([(168, 1106), (562, 842)], w0=5, wm=5, w1=4, color=gold, dry=False, bleed=False)
    # Whisk ferrule
    draw.ellipse([545, 822, 595, 868], fill=gold, outline=ink, width=4)
    # Flowing fine engraved horsetail strands sweeping gracefully right & up
    for k in range(18):
        off = (k - 9) * 8
        strand = [
            (580, 838),
            (665 + off * 0.6, 785 + off * 1.1),
            (765 + off * 0.9, 825 + off * 1.8),
            (835 + off * 0.5, 935 + off * 1.4),
        ]
        c_pts = catmull_rom(strand, 10)
        draw.line(c_pts, fill=ink if k % 2 == 0 else soft, width=3 if k % 3 == 0 else 2)

    # Western White Tiger / Venus star cluster at bottom-left
    draw_constellation(draw, [(140, 895), (215, 855), (295, 885), (365, 845)], color=red, fill=pal["bg"], r=8)

    draw_cinnabar_seal(img, 738, 1085, 118, "金星启明", style="zhuwen", seed=111, color=red)
    return apply_woodblock_patina(img, 111)


def render_tao_taisui():
    """12. tao-taisui — Tai Sui Talisman (太岁符)"""
    img, pal = make_paper("xuan", seed=112)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    draw_lanxian_border(draw, pal, style="classic", title_left="值年太岁符")

    cx, cy = W // 2 + 16, 610
    # Engraved 12 Earthly Branches celestial-cycle ring behind the fu
    r_out, r_in = 345, 255
    draw.ellipse([cx - r_out, cy - r_out, cx + r_out, cy + r_out], fill=(224, 210, 178), outline=ink, width=5)
    draw.ellipse([cx - r_in, cy - r_in, cx + r_in, cy + r_in], fill=pal["bg"], outline=ink, width=4)

    branches = "子丑寅卯辰巳午未申酉戌亥"
    for i, ch in enumerate(branches):
        ang = math.radians(-90 + i * 30)
        ang_div = math.radians(-105 + i * 30)
        draw.line([(cx + math.cos(ang_div) * r_in, cy + math.sin(ang_div) * r_in),
                   (cx + math.cos(ang_div) * r_out, cy + math.sin(ang_div) * r_out)], fill=ink, width=3)
        r_mid = (r_out + r_in) * 0.5
        tx = int(cx + math.cos(ang) * r_mid)
        ty = int(cy + math.sin(ang) * r_mid)
        draw_centered_text(draw, ch, tx, ty, 44, red if i % 3 == 0 else ink, bold=True)

    # Bold vertical calligraphic Tai Sui fu superimposed over the celestial ring
    pen = BrushPen(img, seed=112)
    pen.sanqing_head(cx, 195, scale=1.0, color=ink, accent_red=red)
    # Vertical scroll strip behind fu belly for legibility
    draw.rectangle([cx - 122, 295, cx + 122, 1055], fill=(236, 224, 196, 218), outline=ink, width=3)
    draw_centered_text(draw, "敕令", cx, 358, 56, red, bold=True)
    pen.stroke([(cx, 405), (cx - 10, 620), (cx + 12, 835), (cx, 1015)], w0=20, wm=17, w1=8, color=ink)
    for y, ch in [(485, "太"), (635, "岁"), (785, "星")]:
        pen.stroke([(cx - 98, y - 34), (cx, y - 48), (cx + 98, y - 34)], w0=12, wm=13, w1=6, color=ink)
        draw_centered_text(draw, ch, cx, y, 86, ink, bold=True)
    pen.yunzhuan_coil(cx, 945, 98, 54, turns=2.3, color=red, w0=14, wm=11, w1=4)

    draw_cinnabar_seal(img, 195, 1068, 122, "太岁星君", style="baiwen", seed=112, color=red)
    return apply_woodblock_patina(img, 112)


def render_tao_tianshi():
    """13. tao-tianshi — Celestial Master Talisman (天师符)"""
    img, pal = make_paper("mulberry", seed=113)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    # Authoritative dark-ink carved woodblock top plaque (龙虎山天师府) + asymmetric dragon/tiger seal layout
    draw.rectangle([80, 80, W - 80, 224], fill=(42, 34, 28), outline=ink, width=5)
    draw.rectangle([92, 92, W - 92, 212], outline=gold, width=2)
    draw_centered_text(draw, "龙虎山正一盟威天师符", W // 2, 152, 48, (238, 218, 166), bold=True)

    draw_lanxian_border(draw, pal, style="leiwen")

    # Left-shifted commanding talisman column + right-side monumental official seal & dragon/tiger emblems
    cx = 360
    draw_cloud_scroll(draw, 220, 295, scale=0.95, ink=ink, fill=(198, 178, 144))
    draw_cloud_scroll(draw, 500, 295, scale=0.95, ink=ink, fill=(198, 178, 144), flip_x=True)

    pen = BrushPen(img, seed=113)
    pen.sanqing_head(cx, 355, scale=1.02, color=ink, accent_red=red)
    pen.stroke([(cx - 165, 460), (cx, 445), (cx + 165, 460)], w0=20, wm=22, w1=12, color=ink)
    draw_centered_text(draw, "天", cx, 575, 128, ink, bold=True)
    pen.stroke([(cx - 150, 680), (cx, 698), (cx + 150, 678)], w0=16, wm=16, w1=8, color=red)
    draw_centered_text(draw, "师", cx, 795, 128, ink, bold=True)
    pen.yunzhuan_coil(cx - 72, 965, 86, 56, turns=2.2, color=ink, w0=16, wm=12, w1=5)
    pen.yunzhuan_coil(cx + 76, 965, 86, 56, turns=2.2, color=ink, w0=16, wm=12, w1=5, clockwise=False)
    pen.stroke([(cx - 155, 1085), (cx, 1118), (cx + 155, 1082)], w0=18, wm=16, w1=7, color=ink)

    # Right vertical column: carved Dragon & Tiger roundels + large imposing cinnabar official seal (阳平治都功印)
    rx = 715
    draw.line([(578, 250), (578, 1145)], fill=soft, width=3)
    for my, ch, desc in [(360, "龙", "青龙孟章"), (575, "虎", "白虎监兵")]:
        draw.ellipse([rx - 72, my - 72, rx + 72, my + 72], fill=(64, 52, 40), outline=ink, width=5)
        draw.ellipse([rx - 60, my - 60, rx + 60, my + 60], outline=gold, width=2)
        draw_centered_text(draw, ch, rx, my, 66, (240, 222, 174), bold=True)
        draw_centered_text(draw, desc, rx, my + 98, 28, soft, bold=True)

    draw_cinnabar_seal(img, rx, 955, 178, "阳平治印", style="baiwen", seed=113, color=red)
    return apply_woodblock_patina(img, 113)


def render_tao_wenchang():
    """14. tao-wenchang — Wenchang Literary Talisman (文昌符)"""
    img, pal = make_paper("xuan", seed=114)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    draw_lanxian_border(draw, pal, style="classic", title_right="文昌帝君符")

    # Wenchang 6-star constellation (文昌六星) arcing gracefully across top
    wc_stars = [(145, 225), (245, 175), (365, 165), (495, 185), (615, 225), (715, 285)]
    draw_constellation(draw, wc_stars, color=ink, fill=pal["bg"], r=10, line_w=3)

    # Left/center refined slender calligraphic Wenchang fu
    cx = 365
    pen = BrushPen(img, seed=114)
    pen.sanqing_head(cx, 305, scale=0.92, color=ink, accent_red=red)
    pen.stroke([(cx, 385), (cx - 8, 620), (cx + 10, 860), (cx, 1065)], w0=16, wm=14, w1=6, color=ink)
    for y, ch in [(465, "文"), (615, "昌"), (765, "开"), (905, "慧")]:
        pen.stroke([(cx - 108, y - 34), (cx, y - 48), (cx + 108, y - 32)], w0=10, wm=11, w1=5, color=ink)
        draw_centered_text(draw, ch, cx, y, 82, red if ch == "文" else ink, bold=True)
    pen.yunzhuan_coil(cx, 1025, 108, 48, turns=2.2, color=ink, w0=12, wm=10, w1=4)

    # Right-side engraved scholar's implements: carved inkstone (砚) & bamboo calligraphy brush (毛笔)
    # Carved Duan inkstone at lower right
    ix, iy = 695, 925
    draw.rounded_rectangle([ix - 115, iy - 145, ix + 115, iy + 145], radius=28,
                           fill=(72, 68, 64), outline=ink, width=5)
    draw.rounded_rectangle([ix - 95, iy - 125, ix + 95, iy + 125], radius=20,
                           fill=(96, 90, 84), outline=ink, width=3)
    # Ink well pool (砚池)
    draw.ellipse([ix - 74, iy - 102, ix + 74, iy - 22], fill=(28, 26, 24), outline=ink, width=3)
    draw_woodcut_hatching(draw, ix - 82, iy + 2, ix + 82, iy + 108, step=10, color=(42, 38, 34, 90), angle="horiz", width=2)

    # Bamboo-jointed calligraphy brush resting diagonally across right side
    bx0, by0, bx1, by1 = 765, 425, 625, 845
    draw.line([(bx0, by0), (bx1, by1)], fill=(154, 122, 68), width=22)
    draw.line([(bx0 - 10, by0 - 3), (bx1 - 10, by1 - 3)], fill=ink, width=3)
    draw.line([(bx0 + 10, by0 + 3), (bx1 + 10, by1 + 3)], fill=ink, width=3)
    # Bamboo joints
    for t in (0.25, 0.55, 0.82):
        jx = bx0 + (bx1 - bx0) * t
        jy = by0 + (by1 - by0) * t
        draw.line([(jx - 13, jy - 4), (jx + 13, jy + 4)], fill=ink, width=4)
    # Brush hair tip dipped in ink
    draw.polygon([(bx1 - 12, by1 - 4), (bx1 + 12, by1 + 4), (bx1 - 18, by1 + 78)],
                 fill=(36, 32, 28), outline=ink, width=3)

    draw_cinnabar_seal(img, 175, 1085, 114, "魁星点斗", style="zhuwen", seed=114, color=red)
    return apply_woodblock_patina(img, 114)


def render_tao_wulei():
    """15. tao-wulei — Five Thunders Talisman (五雷符)"""
    img, pal = make_paper("saffron", seed=115)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    # Dramatic diagonal storm-cloud woodblock wash (upper-left & lower-right dark storm clouds)
    draw.polygon([(60, 60), (W - 60, 60), (60, 620)], fill=(48, 44, 42))
    draw.polygon([(W - 60, H - 60), (60, H - 60), (W - 60, 660)], fill=(48, 44, 42))
    draw_woodcut_hatching(draw, 60, 60, W - 60, H - 60, step=16, color=(78, 68, 56, 75), angle="diag", width=2)

    cx, cy = W // 2, 640
    # Warm saffron-gold sacred Luoshu diamond field in the center of the storm
    diamond = [(cx, 170), (cx + 330, cy), (cx, 1110), (cx - 330, cy)]
    draw.polygon(diamond, fill=(238, 208, 134), outline=ink, width=6)
    draw.polygon([(cx, 195), (cx + 305, cy), (cx, 1085), (cx - 305, cy)], outline=red, width=3)

    draw_lanxian_border(draw, pal, style="leiwen", title_right="五雷正法符")

    # Five directional thunder-nodes (东 南 中 西 北)
    nodes = [
        (cx, 255, "北"),
        (cx - 245, cy, "西"),
        (cx + 245, cy, "东"),
        (cx, 1025, "南"),
    ]
    for nx, ny, label in nodes:
        draw.ellipse([nx - 36, ny - 36, nx + 36, ny + 36], fill=(56, 46, 38), outline=gold, width=4)
        draw_centered_text(draw, label, nx, ny, 36, (242, 222, 156), bold=True)

    # Dynamic multi-layered calligraphic Five Thunders fu inside the diamond
    pen = BrushPen(img, seed=115)
    pen.sanqing_head(cx, 385, scale=0.88, color=ink, accent_red=red)
    draw_centered_text(draw, "五雷", cx, 575, 116, ink, bold=True)
    # Brushed thunder-cloud swirls below 五雷
    pen.stroke([(cx - 165, 690), (cx - 42, 650), (cx + 42, 710), (cx + 165, 670)], w0=16, wm=16, w1=7, color=red)
    pen.yunzhuan_coil(cx - 72, 815, 76, 54, turns=2.1, color=ink, w0=14, wm=11, w1=4)
    pen.yunzhuan_coil(cx + 72, 815, 76, 54, turns=2.1, color=ink, w0=14, wm=11, w1=4, clockwise=False)

    draw_cinnabar_seal(img, 185, 1065, 122, "五雷正法", style="baiwen", seed=115, color=red)
    return apply_woodblock_patina(img, 115)


def render_tao_wuse_qi():
    """16. tao-wuse-qi — Five-Colored Ritual Banners (五色令旗)"""
    img, pal = make_paper("xuan", seed=116)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    draw_lanxian_border(draw, pal, style="classic", title_left="五方五色令旗")

    # Five finely engraved silk ceremonial banners fanned radially from an altar stand
    cx, base_y = W // 2 + 12, 1025
    # Subtle five-element mineral washes: Qing(Green), Chi(Red), Huang(Yellow), Bai(Ivory), Hei(Indigo-Black)
    banners = [
        (-34, (74, 124, 92), "青", "东"),
        (-17, (172, 52, 40), "赤", "南"),
        (0, (212, 168, 68), "黄", "中"),
        (17, (236, 230, 212), "白", "西"),
        (34, (48, 56, 68), "黑", "北"),
    ]

    for deg, fill_col, col_ch, dir_ch in banners:
        rad = math.radians(deg - 90)
        ca, sa = math.cos(rad), math.sin(rad)
        nx, ny = -sa, ca  # perpendicular

        pole_len = 740 if deg == 0 else (690 if abs(deg) == 17 else 640)
        tx = cx + ca * pole_len
        ty = base_y + sa * pole_len

        # Bamboo-jointed wooden pole
        draw.line([(cx, base_y), (tx, ty)], fill=(122, 86, 48), width=12)
        draw.line([(cx, base_y), (tx, ty)], fill=ink, width=3)

        # Carved jade finial spearhead at pole tip
        f_tip = (tx + ca * 48, ty + sa * 48)
        f_l = (tx + ca * 14 + nx * 16, ty + sa * 14 + ny * 16)
        f_r = (tx + ca * 14 - nx * 16, ty + sa * 14 - ny * 16)
        draw.polygon([f_tip, f_l, (tx, ty), f_r], fill=(166, 192, 164), outline=ink, width=3)

        # Triangular/swallowtail silk banner fluttering from upper half of pole
        p_top = (tx - ca * 18, ty - sa * 18)
        p_bot = (tx - ca * 265, ty - sa * 265)
        side = 1 if deg >= 0 else -1
        p_fly = (tx - ca * 135 + nx * 155 * side, ty - sa * 135 + ny * 155 * side)
        # Silk border trim + main banner body
        draw.polygon([p_top, p_fly, p_bot], fill=fill_col, outline=ink, width=5)
        # Inner embroidered border
        p_top_i = (tx - ca * 42 + nx * 12 * side, ty - sa * 42 + ny * 12 * side)
        p_bot_i = (tx - ca * 242 + nx * 12 * side, ty - sa * 242 + ny * 12 * side)
        p_fly_i = (tx - ca * 135 + nx * 128 * side, ty - sa * 135 + ny * 128 * side)
        trim_col = gold if fill_col != (212, 168, 68) else red
        draw.polygon([p_top_i, p_fly_i, p_bot_i], outline=trim_col, width=3)

        # Embroidered character inside banner
        mx = int((p_top[0] + p_bot[0] + p_fly[0]) / 3)
        my = int((p_top[1] + p_bot[1] + p_fly[1]) / 3)
        txt_col = (242, 234, 210) if sum(fill_col) < 360 else ink
        draw_centered_text(draw, dir_ch, mx, my, 42, txt_col, bold=True)

    # Carved wooden banner stand at base
    draw.rounded_rectangle([cx - 165, base_y - 24, cx + 165, base_y + 42],
                           radius=12, fill=(104, 72, 46), outline=ink, width=5)
    draw.rectangle([cx - 210, base_y + 42, cx + 210, base_y + 84],
                   fill=(84, 56, 36), outline=ink, width=5)
    draw_woodcut_hatching(draw, cx - 202, base_y + 48, cx + 202, base_y + 78,
                          step=12, color=gold, angle="vert", width=2)
    draw_centered_text(draw, "五方令旗", cx, base_y + 10, 36, (238, 214, 152), bold=True)

    draw_cinnabar_seal(img, 765, 1085, 114, "五方神将", style="zhuwen", seed=116, color=red)
    return apply_woodblock_patina(img, 116)


def render_tao_yunzhuan():
    """17. tao-yunzhuan — Cloud-Seal Script Scroll (云篆)"""
    img, pal = make_paper("silk", seed=117, silk_weave=True)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    # Antique dark brocade background behind the unrolled scroll
    draw.rectangle([0, 0, W, H], fill=(74, 68, 56))
    draw_woodcut_hatching(draw, 0, 0, W, H, step=16, color=(52, 46, 38, 120), angle="diag", width=2)

    # Unrolled silk/paper scroll body
    sx0, sx1, sy0, sy1 = 108, W - 108, 118, H - 118
    # Copy paper texture into scroll area
    paper_inner, _ = make_paper("xuan", seed=217)
    img.paste(paper_inner.crop((sx0, sy0, sx1, sy1)), (sx0, sy0))
    draw = ImageDraw.Draw(img, "RGBA")

    # Silk mounting borders inside scroll
    draw.rectangle([sx0, sy0, sx1, sy1], outline=ink, width=6)
    draw.rectangle([sx0 + 18, sy0 + 18, sx1 - 18, sy1 - 18], outline=gold, width=4)
    draw.rectangle([sx0 + 28, sy0 + 28, sx1 - 28, sy1 - 28], outline=soft, width=2)

    # Carved sandalwood & jade roller bars at top and bottom of scroll
    for ry in (sy0 - 16, sy1 + 16):
        # Main wooden roller rod
        draw.rounded_rectangle([54, ry - 22, W - 54, ry + 22], radius=10,
                               fill=(92, 58, 36), outline=ink, width=5)
        draw.line([(64, ry - 8), (W - 64, ry - 8)], fill=(148, 104, 64), width=4)
        # Carved celadon-jade roller end caps (轴头)
        for ex in (28, W - 66):
            draw.rounded_rectangle([ex, ry - 26, ex + 38, ry + 26], radius=8,
                                   fill=(178, 198, 174), outline=ink, width=4)

    # Intricate multi-column swirling Daoist yunzhuan (云篆) celestial script
    pen = BrushPen(img, seed=117)
    cols = [695, 550, 405, 260]
    for c_idx, cx in enumerate(cols):
        # Fine vertical column rule
        if c_idx > 0:
            draw.line([(cx + 72, sy0 + 48), (cx + 72, sy1 - 48)], fill=(140, 120, 92, 110), width=2)
        for r_idx in range(5):
            cy = 250 + r_idx * 190
            # Each yunzhuan glyph: layered swirling cloud-seal spirals + calligraphic hooks
            cw = (c_idx + r_idx) % 2 == 0
            pen.yunzhuan_coil(cx, cy - 18, 48, 38, turns=2.0, color=ink, w0=11, wm=9, w1=3,
                              clockwise=cw, phase=c_idx * 0.7 + r_idx * 0.5)
            pen.yunzhuan_coil(cx + (12 if cw else -12), cy + 32, 42, 30, turns=1.7,
                              color=ink if (c_idx + r_idx) % 4 != 0 else red,
                              w0=10, wm=8, w1=3, clockwise=(not cw), phase=r_idx * 0.9)
            # Connecting celestial vertical ligature
            pen.stroke([(cx - 32, cy - 58), (cx, cy - 42), (cx + 34, cy - 58)], w0=8, wm=9, w1=4, color=ink)
            if r_idx < 4:
                pen.stroke([(cx, cy + 58), (cx + (10 if cw else -10), cy + 95)], w0=7, wm=6, w1=3, color=soft)

    # Title inscription & twin miniature collector chops
    draw_vertical_text(draw, "灵宝云篆天书", 174, 215, 36, red, bold=True, spacing=8)
    draw_cinnabar_seal(img, 174, 845, 76, "云篆", style="zhuwen", seed=117, color=red)
    draw_cinnabar_seal(img, 174, 948, 76, "天书", style="baiwen", seed=217, color=red)
    return apply_woodblock_patina(img, 117)


def render_tao_zhenzhai():
    """18. tao-zhenzhai — House-Guarding Talisman (镇宅符)"""
    img, pal = make_paper("saffron", seed=118)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    # Auspicious Bagua & cloud key-fret border
    draw_lanxian_border(draw, pal, style="bagua_corners")

    cx = W // 2
    # Architectural temple-roof gable crest at top (镇宅门楣)
    roof = [
        (165, 295), (270, 235), (cx, 175), (W - 270, 235), (W - 165, 295),
        (W - 210, 315), (cx, 225), (210, 315),
    ]
    draw.polygon(roof, fill=(104, 72, 46), outline=ink, width=5)
    # Roof tile ribs
    for dx in range(-210, 215, 30):
        draw.line([(cx + dx * 0.45, 210 + abs(dx) * 0.25), (cx + dx, 295)], fill=gold, width=2)
    # Central ridge pearl
    draw.ellipse([cx - 24, 146, cx + 24, 194], fill=red, outline=ink, width=4)

    # Strong architectural lintel pillars framing the talisman
    draw.rectangle([205, 315, 232, 1110], fill=(128, 88, 52), outline=ink, width=4)
    draw.rectangle([W - 232, 315, W - 205, 1110], fill=(128, 88, 52), outline=ink, width=4)
    draw.rectangle([180, 1085, W - 180, 1125], fill=(104, 72, 46), outline=ink, width=4)

    # Commanding bold temple woodblock talisman calligraphy
    pen = BrushPen(img, seed=118)
    pen.sanqing_head(cx, 355, scale=0.98, color=ink, accent_red=red)
    draw_centered_text(draw, "敕令", cx, 465, 64, red, bold=True)

    # Strong horizontal lintel brush strokes + 镇宅光明
    pen.stroke([(cx - 195, 520), (cx, 508), (cx + 195, 520)], w0=20, wm=22, w1=12, color=ink)
    draw_centered_text(draw, "镇", cx, 625, 116, ink, bold=True)
    pen.stroke([(cx - 175, 718), (cx, 706), (cx + 175, 718)], w0=16, wm=18, w1=10, color=red)
    draw_centered_text(draw, "宅", cx, 825, 116, ink, bold=True)
    pen.yunzhuan_coil(cx, 975, 152, 66, turns=2.3, color=ink, w0=16, wm=13, w1=5)

    draw_cinnabar_seal(img, cx, 985, 128, "镇宅光明", style="zhuwen", seed=118, color=red)
    return apply_woodblock_patina(img, 118)


def render_tao_ziwei():
    """19. tao-ziwei — Ziwei Emperor of the North Star (紫微大帝)"""
    # Antique Chinese stone-stele star-chart woodblock rubbing (inspired by Suzhou Tianwen Tu)
    img, pal = make_paper("indigo_rubbing", seed=119)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold, accent = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"], pal["accent"]

    draw_lanxian_border(draw, pal, style="celestial", title_left="紫微垣星图")

    cx, cy = W // 2 + 12, 650
    # Concentric circumpolar celestial circles & radial right-ascension lines (28 mansions)
    for rr, rw, rc in [(375, 5, ink), (355, 2, soft), (275, 3, ink), (185, 2, accent), (95, 2, gold)]:
        draw.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=rc, width=rw)

    for i in range(28):
        ang = math.radians(i * (360 / 28))
        draw.line([(cx + math.cos(ang) * 95, cy + math.sin(ang) * 95),
                   (cx + math.cos(ang) * 375, cy + math.sin(ang) * 375)],
                  fill=(118, 142, 174, 82), width=1)

    # Purple Forbidden Enclosure (紫微垣) — East Wall (8 stars) & West Wall (7 stars)
    east_wall = [
        (cx + 35, cy - 225), (cx + 125, cy - 195), (cx + 185, cy - 115), (cx + 210, cy - 20),
        (cx + 195, cy + 85), (cx + 145, cy + 168), (cx + 75, cy + 218), (cx + 25, cy + 235),
    ]
    west_wall = [
        (cx - 38, cy - 222), (cx - 128, cy - 188), (cx - 192, cy - 102), (cx - 212, cy + 5),
        (cx - 188, cy + 108), (cx - 125, cy + 185), (cx - 48, cy + 228),
    ]
    draw_constellation(draw, east_wall, color=ink, fill=(32, 40, 56), r=9, line_w=3)
    draw_constellation(draw, west_wall, color=ink, fill=(32, 40, 56), r=9, line_w=3)

    # Big Dipper (北斗七星) in outer ring
    dipper = [
        (cx - 290, cy - 165), (cx - 245, cy - 225), (cx - 175, cy - 255),
        (cx - 105, cy - 285), (cx - 55, cy - 332), (cx + 25, cy - 335), (cx + 95, cy - 305),
    ]
    draw_constellation(draw, dipper, color=gold, fill=(32, 40, 56), r=10, line_w=3)

    # Central Polaris / Ziwei North Star (北辰紫微大帝) radiant emblem
    for a in range(0, 360, 30):
        rad = math.radians(a)
        r_len = 56 if a % 60 == 0 else 36
        draw.line([(cx, cy), (cx + math.cos(rad) * r_len, cy + math.sin(rad) * r_len)], fill=gold, width=3)
    draw.ellipse([cx - 24, cy - 24, cx + 24, cy + 24], fill=gold, outline=ink, width=3)
    draw_centered_text(draw, "北辰", cx, cy + 54, 34, gold, bold=True)

    # Background star field
    rng = random.Random(119)
    for _ in range(95):
        a = rng.uniform(0, math.pi * 2)
        rr = rng.uniform(110, 350)
        sx, sy = cx + math.cos(a) * rr, cy + math.sin(a) * rr
        sr = rng.choice([2, 3, 4])
        draw.ellipse([sx - sr, sy - sr, sx + sr, sy + sr], fill=ink)

    # Top archival title banner
    draw_centered_text(draw, "中天北极紫微大帝", W // 2 + 12, 165, 52, ink, bold=True)
    draw.line([(180, 212), (W - 140, 212)], fill=gold, width=2)
    draw_centered_text(draw, "紫微垣左右蕃垣星官图", W // 2 + 12, 1118, 36, soft, bold=False)

    draw_cinnabar_seal(img, 770, 1110, 108, "北极紫微", style="zhuwen", seed=119, color=red)
    return apply_woodblock_patina(img, 119, dark_mode=True)


def render_tao_bagua_jing():
    """20. tao-bagua-jing — Bagua Bronze Mirror (八卦镜) — 480x640 museum plate!"""
    img, pal = make_paper("verdigris_sheet", seed=120)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold, accent = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"], pal["accent"]

    draw_lanxian_border(draw, pal, style="classic")

    # Top classical antiquarian catalogue header (金石索 / 博古图 style)
    draw_centered_text(draw, "古铸先天八卦青铜镜", W // 2, 142, 50, ink, bold=True)
    draw.line([(140, 186), (W - 140, 186)], fill=ink, width=3)

    cx, cy = W // 2, 628
    # Patinated cast-bronze octagonal-rimmed mirror with verdigris relief
    r_oct = 365
    oct_pts = [(cx + math.cos(math.radians(22.5 + i * 45)) * r_oct,
                cy + math.sin(math.radians(22.5 + i * 45)) * r_oct) for i in range(8)]
    # Cast shadow on archival sheet
    shadow_pts = [(x + 12, y + 14) for x, y in oct_pts]
    draw.polygon(shadow_pts, fill=(76, 72, 58, 72))

    # Outer bronze rim (patinated verdigris-bronze)
    bronze_rim = (76, 98, 82)
    bronze_body = (118, 134, 104)
    bronze_hi = (176, 174, 124)
    bronze_dark = (52, 68, 56)

    draw.polygon(oct_pts, fill=bronze_rim, outline=ink, width=6)
    oct_in = [(cx + math.cos(math.radians(22.5 + i * 45)) * (r_oct - 24),
               cy + math.sin(math.radians(22.5 + i * 45)) * (r_oct - 24)) for i in range(8)]
    draw.polygon(oct_in, fill=bronze_body, outline=ink, width=4)

    # Concentric cast bronze rings
    for rr, fill_c, rw in [
        (312, (98, 118, 92), 4),
        (292, (132, 146, 114), 3),
        (195, (86, 106, 84), 4),
        (178, (152, 160, 126), 3),
    ]:
        draw.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=fill_c, outline=ink, width=rw)

    # Fine radial bronze engraving / patina hatching in ornamental rim
    for a in range(0, 360, 4):
        rad = math.radians(a)
        draw.line([(cx + math.cos(rad) * 292, cy + math.sin(rad) * 292),
                   (cx + math.cos(rad) * 312, cy + math.sin(rad) * 312)],
                  fill=bronze_dark, width=2)

    # Xiantian Bagua trigrams (先天八卦) cast in high relief around the ring
    xiantian = [
        (0, (1, 1, 1)),    # Qian S/Top
        (45, (0, 1, 1)),   # Xun
        (90, (0, 1, 0)),   # Kan
        (135, (0, 0, 1)),  # Gen
        (180, (0, 0, 0)),  # Kun
        (225, (1, 0, 0)),  # Zhen
        (270, (1, 0, 1)),  # Li
        (315, (1, 1, 0)),  # Dui
    ]
    for deg, bits in xiantian:
        rad = math.radians(deg - 90)
        tx = cx + math.cos(rad) * 242
        ty = cy + math.sin(rad) * 242
        # Raised cast shadow + relief trigram
        draw_trigram(draw, tx + 2, ty + 2, bits, size=62, angle_deg=deg, color=bronze_hi, thickness=9)
        draw_trigram(draw, tx, ty, bits, size=62, angle_deg=deg, color=ink, thickness=8)

    # Central Taiji mirror boss (太极镜钮) with engraved yin-yang
    r_tj = 132
    draw.ellipse([cx - r_tj, cy - r_tj, cx + r_tj, cy + r_tj], fill=bronze_hi, outline=ink, width=5)
    # Dark half (left)
    draw.pieslice([cx - r_tj, cy - r_tj, cx + r_tj, cy + r_tj], 90, 270, fill=bronze_dark, outline=ink, width=3)
    # Upper & lower S-curve lobes
    r_half = r_tj // 2
    draw.ellipse([cx - r_half, cy - r_tj, cx + r_half, cy], fill=bronze_hi)
    draw.ellipse([cx - r_half, cy, cx + r_half, cy + r_tj], fill=bronze_dark)
    # Eyes
    draw.ellipse([cx - 18, cy - r_half - 18, cx + 18, cy - r_half + 18], fill=bronze_dark, outline=ink, width=2)
    draw.ellipse([cx - 18, cy + r_half - 18, cx + 18, cy + r_half + 18], fill=bronze_hi, outline=ink, width=2)
    # Central bronze cord-boss ring
    draw.ellipse([cx - 22, cy - 22, cx + 22, cy + 22], fill=gold, outline=ink, width=4)

    # Bottom antiquarian plate inscription & seal
    draw.line([(140, 1046), (W - 140, 1046)], fill=ink, width=3)
    draw_centered_text(draw, "径七寸二分  青铜错金  宣和博古图式", W // 2 - 48, 1112, 32, soft, bold=False)
    draw_cinnabar_seal(img, 800, 1112, 106, "宣和博古", style="zhuwen", seed=120, color=red)
    return apply_woodblock_patina(img, 120)


def render_tao_wuxing():
    """21. tao-wuxing — Five Phases Cosmological Chart (五行图)"""
    img, pal = make_paper("xuan", seed=121)
    draw = ImageDraw.Draw(img, "RGBA")
    ink, soft, red, gold = pal["ink"], pal["ink_soft"], pal["red"], pal["gold"]

    draw_lanxian_border(draw, pal, style="celestial")

    # Top classical Ming cosmological chart header
    draw_centered_text(draw, "五行生克流转图", W // 2, 146, 56, ink, bold=True)
    draw.line([(160, 194), (W - 160, 194)], fill=ink, width=3)

    cx, cy = W // 2, 625
    r_pent = 278

    # Outer generating (相生) concentric rings with woodblock hatching
    draw.ellipse([cx - 355, cy - 355, cx + 355, cy + 355], outline=ink, width=5)
    draw.ellipse([cx - 332, cy - 332, cx + 332, cy + 332], outline=soft, width=2)
    for a in range(0, 360, 6):
        rad = math.radians(a)
        draw.line([(cx + math.cos(rad) * 332, cy + math.sin(rad) * 332),
                   (cx + math.cos(rad) * 355, cy + math.sin(rad) * 355)], fill=soft, width=2)

    # Five Phases positions (pentagon clockwise generating order: 木 -> 火 -> 土 -> 金 -> 水)
    phases = [
        (-90, "火", "南·夏", (184, 72, 54)),    # Fire (Top/South in classical Chinese maps!)
        (-18, "土", "中·季", (202, 164, 84)),   # Earth
        (54, "金", "西·秋", (218, 212, 192)),   # Metal
        (126, "水", "北·冬", (74, 102, 132)),   # Water
        (198, "木", "东·春", (86, 132, 94)),    # Wood
    ]
    pts = [(cx + math.cos(math.radians(deg)) * r_pent,
            cy + math.sin(math.radians(deg)) * r_pent) for deg, *_ in phases]

    # Inner overcoming (相克) pentagram star web (dashed/engraved cinnabar lines)
    for i in range(5):
        p0 = pts[i]
        p1 = pts[(i + 2) % 5]
        draw.line([p0, p1], fill=red, width=4)
        # Directional arrowhead near midpoint
        mx = p0[0] * 0.42 + p1[0] * 0.58
        my = p0[1] * 0.42 + p1[1] * 0.58
        ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        a1 = (mx - math.cos(ang - 0.45) * 18, my - math.sin(ang - 0.45) * 18)
        a2 = (mx - math.cos(ang + 0.45) * 18, my - math.sin(ang + 0.45) * 18)
        draw.polygon([(mx, my), a1, a2], fill=red)

    # Outer generating (相生) pentagon flow arrows
    for i in range(5):
        p0 = pts[i]
        p1 = pts[(i + 1) % 5]
        draw.line([p0, p1], fill=ink, width=5)
        mx = (p0[0] + p1[0]) * 0.5
        my = (p0[1] + p1[1]) * 0.5
        ang = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        a1 = (mx - math.cos(ang - 0.45) * 20, my - math.sin(ang - 0.45) * 20)
        a2 = (mx - math.cos(ang + 0.45) * 20, my - math.sin(ang + 0.45) * 20)
        draw.polygon([(mx, my), a1, a2], fill=ink)

    # Central Taiji / Wuji cosmological hub
    draw.ellipse([cx - 64, cy - 64, cx + 64, cy + 64], fill=(236, 224, 194), outline=ink, width=5)
    draw.ellipse([cx - 52, cy - 52, cx + 52, cy + 52], outline=soft, width=2)
    draw_centered_text(draw, "太极", cx, cy, 42, ink, bold=True)

    # Five engraved medallions with subtle mineral pigment washes
    for (px, py), (deg, ch, sub, wash) in zip(pts, phases):
        r_m = 74
        draw.ellipse([px - r_m, py - r_m, px + r_m, py + r_m], fill=wash, outline=ink, width=6)
        draw.ellipse([px - r_m + 10, py - r_m + 10, px + r_m - 10, py + r_m - 10], outline=ink, width=2)
        txt_c = (244, 236, 214) if sum(wash) < 350 else ink
        draw_centered_text(draw, ch, int(px), int(py - 8), 66, txt_c, bold=True)
        draw_centered_text(draw, sub, int(px), int(py + 42), 24, txt_c, bold=False)

    # Legend & seal at bottom
    draw.line([(160, 1028), (W - 160, 1028)], fill=ink, width=3)
    draw_centered_text(draw, "外环相生 · 内星相克", W // 2 - 42, 1086, 38, ink, bold=True)
    draw_centered_text(draw, "木生火  火生土  土生金  金生水  水生木", W // 2 - 42, 1142, 28, soft, bold=False)
    draw_cinnabar_seal(img, 792, 1104, 108, "五行生克", style="zhuwen", seed=121, color=red)
    return apply_woodblock_patina(img, 121)


# =============================================================================
# 5. BATCH REGISTRY, ADAPTIVE WEBP EXPORT, SELF-QA GATE & CONTACT SHEET
# =============================================================================

CARDS = [
    ("tao-huasha", "化煞符（化煞）明刊道藏雕版图版", render_tao_huasha),
    ("tao-jingtiandi", "净天地符（净天地神咒）明刊道藏雕版图版", render_tao_jingtiandi),
    ("tao-jinguang", "金光神咒符（金光神咒）明刊道藏雕版图版", render_tao_jinguang),
    ("tao-leizu", "雷祖符（雷祖）明刊道藏雕版图版", render_tao_leizu),
    ("tao-lingpai", "令牌（五雷令牌）明刊道藏法器图版", render_tao_lingpai),
    ("tao-liujia", "六甲符（六丁六甲）明刊道藏雕版图版", render_tao_liujia),
    ("tao-pingan", "平安符（平安）明刊道藏雕版图版", render_tao_pingan),
    ("tao-qixing-deng", "七星灯（续命灯坛）明刊道藏科仪图版", render_tao_qixing_deng),
    ("tao-sanqing-fu", "三清符（三清）明刊道藏雕版图版", render_tao_sanqing_fu),
    ("tao-sanqing-ling", "三清铃（帝钟）明刊道藏法器图版", render_tao_sanqing_ling),
    ("tao-taibai", "太白金星（启明星官）明刊道藏星图版", render_tao_taibai),
    ("tao-taisui", "太岁符（值年太岁）明刊道藏雕版图版", render_tao_taisui),
    ("tao-tianshi", "天师符（正一盟威）明刊道藏雕版图版", render_tao_tianshi),
    ("tao-wenchang", "文昌符（文昌帝君）明刊道藏雕版图版", render_tao_wenchang),
    ("tao-wulei", "五雷符（五雷正法）明刊道藏雕版图版", render_tao_wulei),
    ("tao-wuse-qi", "五色令旗（五方旗）明刊道藏法器图版", render_tao_wuse_qi),
    ("tao-yunzhuan", "云篆（灵宝云篆天书）明刊道藏卷轴图版", render_tao_yunzhuan),
    ("tao-zhenzhai", "镇宅符（镇宅光明）明刊道藏雕版图版", render_tao_zhenzhai),
    ("tao-ziwei", "紫微大帝（紫微垣星图）明刊天文拓片图版", render_tao_ziwei),
    ("tao-bagua-jing", "八卦镜（先天八卦青铜镜）古籍博古图版", render_tao_bagua_jing),
    ("tao-wuxing", "五行图（五行生克流转图）明刊道藏数术图版", render_tao_wuxing),
]


def save_adaptive_webp(img_2x, out_path, max_bytes=54 * 1024):
    """Downsample 960x1280 -> 480x640 and encode WebP safely under 55 KB."""
    im = img_2x.resize((OUT_W, OUT_H), Image.Resampling.LANCZOS)
    # Slight sharpening after LANCZOS to preserve crisp woodblock engraving tooth
    im = ImageEnhance.Sharpness(im).enhance(1.12)
    for q in (84, 80, 76, 72, 68, 64, 60, 56, 52):
        im.save(out_path, "WEBP", quality=q, method=6)
        sz = out_path.stat().st_size
        if sz <= max_bytes:
            return im, sz, q
    return im, out_path.stat().st_size, 52


def compute_metrics(webp_path):
    with Image.open(webp_path) as im:
        w, h = im.size
        gray = im.convert("L")
        ent = round(gray.entropy(), 3)
        st = ImageStat.Stat(gray)
        std = round(st.stddev[0], 2)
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

        spread = pct(0.95) - pct(0.05)

        # Edge density (% of pixels with FIND_EDGES > 28)
        edges = gray.filter(ImageFilter.FIND_EDGES)
        ehist = edges.histogram()
        edge_pct = round(sum(ehist[29:]) * 100.0 / total, 2)

        # 64-bit dHash (exact same algorithm as tools/qa-art-and-lore.mjs)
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
            "bytes": webp_path.stat().st_size,
            "entropy": ent,
            "edge_density": edge_pct,
            "stddev": std,
            "spread": spread,
            "dhash": bits,
        }


def hamming(a, b):
    return (a ^ b).bit_count()


def build_contact_sheet(thumbs):
    cols, rows = 7, 3
    tw, th = 240, 320
    pad, label_h = 16, 36
    sheet = Image.new("RGB", (cols * (tw + pad) + pad, rows * (th + label_h + pad) + pad), (28, 26, 24))
    draw = ImageDraw.Draw(sheet)
    font = get_font(16, bold=True)
    for idx, (cid, im, m) in enumerate(thumbs):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = pad + r * (th + label_h + pad)
        sheet.paste(im.resize((tw, th), Image.Resampling.LANCZOS), (x, y))
        lbl = f"{cid}  {m['bytes']/1024:.0f}K e={m['entropy']:.1f} s={m['stddev']:.0f}"
        draw.text((x + 2, y + th + 6), lbl, font=font, fill=(236, 228, 206))
    sheet.save(CONTACT_SHEET_OUT)
    print(f"Saved contact sheet: {CONTACT_SHEET_OUT}")


def main():
    CARDS_DIR.mkdir(parents=True, exist_ok=True)
    MANIFEST_OUT.parent.mkdir(parents=True, exist_ok=True)

    manifest = {}
    metrics_map = {}
    thumbs = []

    print(f"Generating {len(CARDS)} Ming Daozang woodblock plates (Batch 4)...")
    for cid, title, render_fn in CARDS:
        img_2x = render_fn()
        out_path = CARDS_DIR / f"{cid}.webp"
        im_out, sz, q = save_adaptive_webp(img_2x, out_path)
        m = compute_metrics(out_path)
        metrics_map[cid] = m
        thumbs.append((cid, im_out, m))
        print(
            f"  {cid:18s} {m['w']}x{m['h']} {sz/1024:5.1f}KB (q={q}) "
            f"ent={m['entropy']:.2f} edge={m['edge_density']:5.1f}% std={m['stddev']:5.1f} spr={m['spread']}"
        )
        manifest[cid] = {
            "file": f"img/cards/{cid}.webp",
            "title": title,
            "license": "CC0 1.0 (Original Ming Daozang woodblock printmaking plate)",
            "artist": "Guild 2 (Art Fix Batch 4) — 道藏雕版工坊",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "thumb": f"img/thumbs/{cid}.webp",
            "v": 3,
        }

    # Write tools/fix-manifests/batch-04.json
    sorted_manifest = {k: manifest[k] for k in sorted(manifest)}
    MANIFEST_OUT.write_text(json.dumps(sorted_manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote manifest: {MANIFEST_OUT}")

    # Build contact sheet for visual QA
    build_contact_sheet(thumbs)

    # Self-QA Gate Verification
    failures = []
    for cid, m in metrics_map.items():
        if (m["w"], m["h"]) != (480, 640):
            failures.append(f"{cid}: dim {m['w']}x{m['h']} != 480x640")
        if m["bytes"] > 55 * 1024:
            failures.append(f"{cid}: size {m['bytes']/1024:.1f}KB > 55KB")
        if m["entropy"] < 4.2:
            failures.append(f"{cid}: entropy {m['entropy']} < 4.2")
        if m["edge_density"] < 10.0:
            failures.append(f"{cid}: edge_density {m['edge_density']} < 10")
        if m["stddev"] < 38.0:
            failures.append(f"{cid}: stddev {m['stddev']} < 38")
        if m["spread"] < 90:
            failures.append(f"{cid}: spread {m['spread']} < 90")

    # Check dHash > 8 against ALL peers in set-taoist (both within batch and outside batch)
    peer_hashes = {}
    cards_json = ROOT / "data" / "cards.json"
    if cards_json.exists():
        cdata = json.loads(cards_json.read_text(encoding="utf-8"))
        for c in cdata.get("cards", []):
            if c.get("set") == "set-taoist":
                pid = c["id"]
                ppath = CARDS_DIR / f"{pid}.webp"
                if ppath.exists():
                    peer_hashes[pid] = compute_metrics(ppath)["dhash"]
    else:
        for cid, m in metrics_map.items():
            peer_hashes[cid] = m["dhash"]

    min_dist = 64
    min_pair = None
    for cid in metrics_map:
        h1 = metrics_map[cid]["dhash"]
        for pid, h2 in peer_hashes.items():
            if cid == pid:
                continue
            d = hamming(h1, h2)
            if d < min_dist:
                min_dist = d
                min_pair = (cid, pid, d)
            if d <= 8:
                failures.append(f"dHash collision: {cid} <-> {pid} (dist={d} <= 8)")

    print(f"Minimum dHash distance across all {len(peer_hashes)} set-taoist peers: {min_dist} {min_pair}")
    if failures:
        print("\nSELF-QA FAILURES:")
        for f in failures:
            print("  FAIL:", f)
        sys.exit(1)
    print("\nALL 21 PLATES PASSED SELF-QA GATE!")


if __name__ == "__main__":
    main()
