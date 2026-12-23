#!/usr/bin/env python3
"""
Wave 2 Art Elevation Batch 11 — Ming Dynasty Shan-Shui Woodblock Hexagram Plates
Redraws the 22 weakest remaining plates in set-hexagrams as museum-grade 480x640 WebP
Ming Dynasty woodblock & ink-wash (shuimo) engravings, and emits tools/fix-manifests/batch-11.json.

Usage:
  python3 tools/art-wave2/gen-batch-11.py                      # render all 22 + emit batch-11.json
  python3 tools/art-wave2/gen-batch-11.py --only gua-02,gua-14 # render subset for golden-sample QA
"""

import argparse
import json
import math
import os
import random
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageStat

ROOT = Path(__file__).resolve().parent.parent.parent
IMG_DIR = ROOT / "img" / "cards"
FIX_MANIFEST_PATH = ROOT / "tools" / "fix-manifests" / "batch-11.json"
HEX_SRC_PATH = ROOT / "tools" / "src" / "hexagrams.json"

# 2x supersampled canvas -> LANCZOS downsample to 480x640 (matching all 64 set-hexagrams & batch-05)
W, H = 960, 1280
OUT_W, OUT_H = 480, 640

FONT_BOLD = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"
FONT_REG = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc"

# Canonical 8 Trigrams (bottom-to-top: 1=yang solid, 0=yin broken)
TRIGRAMS = {
    "乾": (1, 1, 1),
    "坤": (0, 0, 0),
    "震": (1, 0, 0),
    "坎": (0, 1, 0),
    "艮": (0, 0, 1),
    "巽": (0, 1, 1),
    "离": (1, 0, 1),
    "兑": (1, 1, 0),
}

# 22 Weakest Remaining Hexagrams: (id, name, full_label, upper, lower, cartouche_side, palette_key)
TARGETS = [
    ("gua-02", "坤",   "坤为地",   "坤", "坤", "right", "loess_gold"),
    ("gua-05", "需",   "水天需",   "坎", "乾", "left",  "rain_indigo"),
    ("gua-06", "讼",   "天水讼",   "乾", "坎", "right", "chasm_slate"),
    ("gua-09", "小畜", "风天小畜", "巽", "乾", "left",  "cloud_celadon"),
    ("gua-14", "大有", "火天大有", "离", "乾", "right", "zenith_cinnabar"),
    ("gua-15", "谦",   "地山谦",   "坤", "艮", "left",  "humble_umber"),
    ("gua-18", "蛊",   "山风蛊",   "艮", "巽", "right", "ravine_moss"),
    ("gua-20", "观",   "风地观",   "巽", "坤", "right", "tower_ochre"),
    ("gua-21", "噬嗑", "火雷噬嗑", "离", "震", "left",  "ember_storm"),
    ("gua-23", "剥",   "山地剥",   "艮", "坤", "right", "autumn_rust"),
    ("gua-25", "无妄", "天雷无妄", "乾", "震", "left",  "spring_jade"),
    ("gua-28", "大过", "泽风大过", "兑", "巽", "right", "flood_teal"),
    ("gua-31", "咸",   "泽山咸",   "兑", "艮", "left",  "crater_jade"),
    ("gua-36", "明夷", "地火明夷", "坤", "离", "right", "dusk_cinnabar"),
    ("gua-37", "家人", "风火家人", "巽", "离", "left",  "hearth_amber"),
    ("gua-41", "损",   "山泽损",   "艮", "兑", "right", "tarn_mineral"),
    ("gua-42", "益",   "风雷益",   "巽", "震", "left",  "paddy_emerald"),
    ("gua-45", "萃",   "泽地萃",   "兑", "坤", "left",  "temple_ochre"),
    ("gua-48", "井",   "水风井",   "坎", "巽", "right", "well_teal"),
    ("gua-52", "艮",   "艮为山",   "艮", "艮", "left",  "granite_ink"),
    ("gua-53", "渐",   "风山渐",   "巽", "艮", "right", "geese_pine"),
    ("gua-60", "节",   "水泽节",   "坎", "兑", "left",  "weir_celadon"),
]

PALETTES = {
    "loess_gold":      {"paper": (240, 229, 202), "wash1": (146, 110, 64), "wash2": (96, 114, 86),  "accent": (170, 62, 42), "ink": (30, 24, 20)},
    "rain_indigo":     {"paper": (235, 227, 210), "wash1": (66, 86, 106),  "wash2": (134, 108, 76), "accent": (166, 58, 42), "ink": (26, 25, 24)},
    "chasm_slate":     {"paper": (234, 226, 208), "wash1": (68, 84, 98),   "wash2": (118, 96, 74),  "accent": (162, 56, 42), "ink": (25, 24, 23)},
    "cloud_celadon":   {"paper": (236, 229, 212), "wash1": (78, 98, 96),   "wash2": (98, 108, 90),  "accent": (158, 56, 44), "ink": (27, 26, 24)},
    "zenith_cinnabar": {"paper": (242, 230, 202), "wash1": (176, 86, 54),  "wash2": (152, 116, 62), "accent": (186, 54, 36), "ink": (32, 24, 20)},
    "humble_umber":    {"paper": (238, 227, 204), "wash1": (124, 98, 72),  "wash2": (82, 102, 90),  "accent": (162, 58, 42), "ink": (28, 24, 20)},
    "ravine_moss":     {"paper": (234, 226, 206), "wash1": (72, 92, 76),   "wash2": (112, 96, 72),  "accent": (160, 56, 42), "ink": (24, 24, 21)},
    "tower_ochre":     {"paper": (240, 229, 204), "wash1": (140, 104, 66), "wash2": (76, 98, 106),  "accent": (172, 58, 40), "ink": (30, 25, 21)},
    "ember_storm":     {"paper": (233, 223, 204), "wash1": (62, 72, 88),   "wash2": (164, 82, 48),  "accent": (188, 60, 36), "ink": (24, 22, 22)},
    "autumn_rust":     {"paper": (238, 225, 200), "wash1": (136, 86, 58),  "wash2": (106, 92, 74),  "accent": (178, 54, 38), "ink": (28, 23, 20)},
    "spring_jade":     {"paper": (237, 230, 210), "wash1": (74, 108, 86),  "wash2": (72, 92, 108),  "accent": (174, 64, 48), "ink": (26, 26, 24)},
    "flood_teal":      {"paper": (234, 227, 210), "wash1": (58, 92, 102),  "wash2": (118, 94, 68),  "accent": (162, 56, 42), "ink": (25, 25, 24)},
    "crater_jade":     {"paper": (236, 229, 212), "wash1": (68, 102, 98),  "wash2": (86, 94, 104),  "accent": (168, 56, 42), "ink": (26, 26, 25)},
    "dusk_cinnabar":   {"paper": (236, 224, 202), "wash1": (76, 82, 98),   "wash2": (162, 82, 54),  "accent": (184, 56, 38), "ink": (26, 23, 22)},
    "hearth_amber":    {"paper": (239, 227, 202), "wash1": (74, 102, 84),  "wash2": (164, 104, 54), "accent": (182, 62, 38), "ink": (28, 24, 20)},
    "tarn_mineral":    {"paper": (235, 228, 210), "wash1": (64, 94, 108),  "wash2": (118, 100, 76), "accent": (164, 58, 42), "ink": (26, 25, 24)},
    "paddy_emerald":   {"paper": (236, 229, 210), "wash1": (68, 104, 82),  "wash2": (74, 92, 106),  "accent": (168, 58, 42), "ink": (26, 26, 23)},
    "temple_ochre":    {"paper": (239, 228, 204), "wash1": (136, 98, 64),  "wash2": (68, 94, 106),  "accent": (176, 56, 40), "ink": (28, 24, 21)},
    "well_teal":       {"paper": (236, 228, 208), "wash1": (64, 98, 98),   "wash2": (112, 102, 78), "accent": (162, 56, 42), "ink": (26, 26, 23)},
    "granite_ink":     {"paper": (235, 228, 212), "wash1": (72, 82, 92),   "wash2": (96, 98, 92),   "accent": (160, 54, 42), "ink": (24, 24, 24)},
    "geese_pine":      {"paper": (237, 229, 208), "wash1": (72, 98, 84),   "wash2": (122, 104, 80), "accent": (166, 58, 42), "ink": (26, 25, 22)},
    "weir_celadon":    {"paper": (235, 229, 212), "wash1": (64, 96, 104),  "wash2": (72, 104, 84),  "accent": (160, 56, 42), "ink": (25, 26, 24)},
}

# Frame bounds on 960x1280 canvas
BX0, BY0, BX1, BY1 = 44, 48, W - 44, H - 48
IX0, IY0, IX1, IY1 = 62, 66, W - 62, H - 66


def get_font(path, size):
    return ImageFont.truetype(path, size)


def hex_lines(upper, lower):
    """Return 6 lines bottom-to-top (index 0 = line 1 bottom, index 5 = line 6 top)."""
    return list(TRIGRAMS[lower]) + list(TRIGRAMS[upper])


def verify_against_source():
    """Cross-check trigram definitions against tools/src/hexagrams.json."""
    if not HEX_SRC_PATH.exists():
        return
    src = json.loads(HEX_SRC_PATH.read_text("utf-8"))
    by_id = {c["id"]: c for c in src["cards"]}
    for cid, name, label, up, lo, _, _ in TARGETS:
        card = by_id.get(cid)
        assert card is not None, f"Missing {cid} in hexagrams.json"
        assert card["n"] == name, f"Name mismatch {cid}: {card['n']} != {name}"
        m = card["m"]
        if up == lo:
            assert f"上下皆{up}" in m, f"Trigram mismatch for {cid}: expected 上下皆{up} in {m}"
        else:
            assert (f"上{up}下{lo}" in m) or (f"上{up}" in m and f"下{lo}" in m), \
                f"Trigram mismatch for {cid}: expected 上{up}下{lo} in {m}"


# ---------------------------------------------------------------------------
# Archival Mulberry Paper & Ming Double-Rule Woodblock Frame
# ---------------------------------------------------------------------------

def make_mulberry_paper(base_rgb, seed):
    rng = random.Random(seed)
    img = Image.new("RGBA", (W, H), (*base_rgb, 255))

    # 1. Warm tea-wash mottling
    mottle = Image.frombytes("L", (48, 64), rng.randbytes(48 * 64))
    mottle = mottle.resize((W, H), Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(28))
    tint = Image.new("RGBA", (W, H), (max(0, base_rgb[0] - 26), max(0, base_rgb[1] - 30), max(0, base_rgb[2] - 36), 255))
    mask = mottle.point(lambda p: int(p * 0.22))
    img = Image.composite(tint, img, mask)

    # 2. Laid-paper horizontal & subtle vertical chain lines (xuan / sangpi paper)
    laid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(laid)
    for y in range(0, H, 7):
        alpha = rng.randint(5, 13)
        c = (120, 104, 82, alpha) if y % 14 == 0 else (255, 250, 238, alpha)
        ld.line([(0, y), (W, y)], fill=c, width=1)
    for x in range(36, W, 72):
        ld.line([(x, 0), (x, H)], fill=(130, 112, 88, 9), width=1)

    # 3. Mulberry bark fiber flecks
    for _ in range(280):
        fx = rng.randint(0, W)
        fy = rng.randint(0, H)
        flen = rng.randint(8, 34)
        ang = rng.uniform(-0.35, 0.35)
        fx2 = fx + math.cos(ang) * flen
        fy2 = fy + math.sin(ang) * flen
        fa = rng.randint(10, 26)
        fc = (118, 98, 74, fa) if rng.random() < 0.7 else (252, 246, 234, fa)
        ld.line([(fx, fy), (fx2, fy2)], fill=fc, width=rng.choice([1, 1, 2]))
    img = Image.alpha_composite(img, laid)

    # 4. Fine organic paper grain
    grain_small = Image.frombytes("L", (W // 2, H // 2), rng.randbytes((W // 2) * (H // 2)))
    grain = grain_small.resize((W, H), Image.Resampling.BILINEAR)
    dark_grain = Image.new("RGBA", (W, H), (90, 76, 58, 255))
    gmask = grain.point(lambda p: max(0, int((p - 128) * 0.16)))
    img = Image.composite(dark_grain, img, gmask)

    # 5. Soft aged-edge vignette
    vig = Image.new("L", (W, H), 0)
    vd = ImageDraw.Draw(vig)
    for step in range(22):
        pad = step * 8
        a = int(34 * (1.0 - step / 22.0) ** 1.7)
        vd.rectangle([pad, pad, W - pad, H - pad], outline=a, width=9)
    vig = vig.filter(ImageFilter.GaussianBlur(24))
    edge_col = Image.new("RGBA", (W, H), (112, 92, 66, 255))
    img = Image.composite(edge_col, img, vig)

    return img


def jitter_line(draw, x0, y0, x1, y1, color, width=2, rng=None, segs=18, amp=1.1):
    if rng is None:
        rng = random.Random(42)
    pts = []
    for i in range(segs + 1):
        t = i / segs
        px = x0 + (x1 - x0) * t
        py = y0 + (y1 - y0) * t
        if 0 < i < segs:
            px += rng.uniform(-amp, amp)
            py += rng.uniform(-amp, amp)
        pts.append((px, py))
    draw.line(pts, fill=color, width=width, joint="curve")


def draw_woodblock_frame(img, pal, rng):
    """Classical Ming double-rule woodblock border (shuangbian) with corner huiwen fretwork."""
    ink = (*pal["ink"], 235)
    ink_soft = (*pal["ink"], 175)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    for (a, b) in [
        ((BX0, BY0), (BX1, BY0)), ((BX1, BY0), (BX1, BY1)),
        ((BX1, BY1), (BX0, BY1)), ((BX0, BY1), (BX0, BY0)),
    ]:
        jitter_line(d, a[0], a[1], b[0], b[1], ink, width=7, rng=rng, segs=36, amp=0.9)

    for (a, b) in [
        ((IX0, IY0), (IX1, IY0)), ((IX1, IY0), (IX1, IY1)),
        ((IX1, IY1), (IX0, IY1)), ((IX0, IY1), (IX0, IY0)),
    ]:
        jitter_line(d, a[0], a[1], b[0], b[1], ink_soft, width=2, rng=rng, segs=36, amp=0.7)

    cs = 30
    for (cx, cy, sx, sy) in [
        (IX0, IY0, 1, 1), (IX1, IY0, -1, 1),
        (IX0, IY1, 1, -1), (IX1, IY1, -1, -1),
    ]:
        d.line([(cx, cy + sy * cs), (cx + sx * cs, cy + sy * cs), (cx + sx * cs, cy)], fill=ink_soft, width=2)
        d.line([(cx + sx * 10, cy + sy * (cs - 10)), (cx + sx * (cs - 10), cy + sy * (cs - 10)),
                (cx + sx * (cs - 10), cy + sy * 10)], fill=ink_soft, width=2)

    return Image.alpha_composite(img, ov)


def draw_cartouche(img, name, label, upper, lower, side, pal, rng):
    """Integrated Ming woodblock cartouche with 6-line hexagram, vermilion seal & title."""
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    cw, ch = 152, 342
    x0 = (IX1 - cw - 24) if side == "right" else (IX0 + 24)
    y0 = IY0 + 24
    x1, y1 = x0 + cw, y0 + ch

    paper = pal["paper"]
    d.rounded_rectangle([x0, y0, x1, y1], radius=6, fill=(paper[0], paper[1], paper[2], 216))
    ink = (*pal["ink"], 220)
    ink_thin = (*pal["ink"], 145)
    jitter_line(d, x0, y0, x1, y0, ink, width=3, rng=rng, segs=12, amp=0.6)
    jitter_line(d, x1, y0, x1, y1, ink, width=3, rng=rng, segs=18, amp=0.6)
    jitter_line(d, x1, y1, x0, y1, ink, width=3, rng=rng, segs=12, amp=0.6)
    jitter_line(d, x0, y1, x0, y0, ink, width=3, rng=rng, segs=18, amp=0.6)
    d.rectangle([x0 + 6, y0 + 6, x1 - 6, y1 - 6], outline=ink_thin, width=1)

    # 1. Six-line hexagram bars (top = line 6, bottom = line 1)
    lines_t2b = list(reversed(hex_lines(upper, lower)))
    bar_x0, bar_x1 = x0 + 24, x1 - 24
    gap, bar_h = 20, 11
    start_y = y0 + 24
    for idx, val in enumerate(lines_t2b):
        by = start_y + idx * 19 + (5 if idx >= 3 else 0)
        if val == 1:
            poly = [
                (bar_x0 + rng.uniform(-1, 1), by + rng.uniform(-0.6, 0.6)),
                (bar_x1 + rng.uniform(-1, 1), by + rng.uniform(-0.6, 0.6)),
                (bar_x1 - 1 + rng.uniform(-1, 1), by + bar_h + rng.uniform(-0.6, 0.6)),
                (bar_x0 + 1 + rng.uniform(-1, 1), by + bar_h + rng.uniform(-0.6, 0.6)),
            ]
            d.polygon(poly, fill=(*pal["ink"], 240))
        else:
            mid = (bar_x0 + bar_x1) / 2
            for sx0, sx1 in [(bar_x0, mid - gap / 2), (mid + gap / 2, bar_x1)]:
                poly = [
                    (sx0 + rng.uniform(-0.8, 0.8), by + rng.uniform(-0.6, 0.6)),
                    (sx1 + rng.uniform(-0.8, 0.8), by + rng.uniform(-0.6, 0.6)),
                    (sx1 - 0.8, by + bar_h + rng.uniform(-0.6, 0.6)),
                    (sx0 + 0.8, by + bar_h + rng.uniform(-0.6, 0.6)),
                ]
                d.polygon(poly, fill=(*pal["ink"], 240))

    div_y = start_y + 128
    jitter_line(d, x0 + 18, div_y, x1 - 18, div_y, ink_thin, width=2, rng=rng, segs=8, amp=0.5)

    # 2. Vertical classical inscription
    f_vert = get_font(FONT_REG, 24)
    col_x = x1 - 44
    vy = div_y + 16
    step_y = 32 if len(label) <= 4 else 27
    for ch in label:
        d.text((col_x, vy), ch, font=f_vert, fill=(*pal["ink"], 228))
        vy += step_y

    # 3. Weathered vermilion seal stamp (yinzhang)
    seal_x0, seal_y0, seal_s = x0 + 20, div_y + 34, 70
    vermilion = (168, 46, 36, 228)
    d.rounded_rectangle([seal_x0, seal_y0, seal_x0 + seal_s, seal_y0 + seal_s], radius=5, fill=vermilion)
    d.rounded_rectangle([seal_x0 + 4, seal_y0 + 4, seal_x0 + seal_s - 4, seal_y0 + seal_s - 4],
                        radius=3, outline=(245, 236, 218, 210), width=2)

    if len(name) == 1:
        f_seal = get_font(FONT_BOLD, 42)
        bbox = d.textbbox((0, 0), name, font=f_seal)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        d.text((seal_x0 + (seal_s - tw) / 2 - bbox[0], seal_y0 + (seal_s - th) / 2 - bbox[1]),
               name, font=f_seal, fill=(246, 238, 222, 245))
    else:
        f_seal = get_font(FONT_BOLD, 25)
        for idx, ch in enumerate(name[:2]):
            bbox = d.textbbox((0, 0), ch, font=f_seal)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
            d.text((seal_x0 + (seal_s - tw) / 2 - bbox[0],
                    seal_y0 + 7 + idx * 29 + (28 - th) / 2 - bbox[1]),
                   ch, font=f_seal, fill=(246, 238, 222, 245))

    for _ in range(36):
        sx = rng.randint(seal_x0 + 2, seal_x0 + seal_s - 2)
        sy = rng.randint(seal_y0 + 2, seal_y0 + seal_s - 2)
        d.ellipse([sx, sy, sx + rng.randint(1, 3), sy + rng.randint(1, 3)],
                  fill=(paper[0], paper[1], paper[2], rng.randint(55, 110)))

    return Image.alpha_composite(img, ov)


# ---------------------------------------------------------------------------
# Shuimo & Ming Woodblock Drawing Toolkit
# ---------------------------------------------------------------------------

def add_wash_layer(img, draw_fn, blur=18):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    draw_fn(d)
    if blur > 0:
        layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img, layer)


def clip_to_inner_frame(base_paper, scene_img):
    mask = Image.new("L", (W, H), 0)
    ImageDraw.Draw(mask).rectangle([IX0 + 2, IY0 + 2, IX1 - 2, IY1 - 2], fill=255)
    return Image.composite(scene_img, base_paper, mask)


def generate_ridge_points(x0, x1, base_y, peaks, rng, step=14):
    pts = []
    span = x1 - x0
    x = x0
    while x <= x1:
        t = (x - x0) / max(1, span)
        h = 0.0
        for px, ph, pw in peaks:
            d = (t - px) / pw
            h += ph * math.exp(-d * d * 2.2)
        crag = (
            math.sin(t * 23.0 + rng.uniform(-0.08, 0.08)) * 7.5
            + math.sin(t * 51.0) * 3.5
            + rng.uniform(-3.0, 3.0)
        )
        pts.append((x, base_y - h + crag))
        x += step
    if pts[-1][0] < x1:
        pts.append((x1, pts[-1][1]))
    return pts


def draw_mountain_layer(img, ridge_pts, bottom_y, wash_rgb, wash_alpha, ink_rgb,
                        hatch_density=1.0, moss_dots=True, outline_w=3, rng=None):
    if rng is None:
        rng = random.Random(101)
    poly = ridge_pts + [(ridge_pts[-1][0], bottom_y), (ridge_pts[0][0], bottom_y)]

    img = add_wash_layer(img, lambda d: d.polygon(poly, fill=(*wash_rgb, wash_alpha)), blur=6)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    n = len(ridge_pts)
    step = max(1, int(2 / max(0.3, hatch_density)))
    for i in range(1, n - 1, step):
        rx, ry = ridge_pts[i]
        slope = ridge_pts[min(n - 1, i + 1)][1] - ridge_pts[max(0, i - 1)][1]
        strokes = rng.randint(2, 4) if slope > -2 else rng.randint(1, 2)
        for s in range(strokes):
            sx = rx + rng.uniform(-10, 10)
            sy = ry + rng.uniform(6, 26)
            slen = rng.uniform(45, max(55, min(260, (bottom_y - ry) * 0.78)))
            lean = rng.uniform(18, 52) * (1 if slope >= 0 else -0.65)
            hpts = []
            for k in range(7):
                u = k / 6.0
                hx = sx + lean * (u ** 1.15) + math.sin(u * 4.5 + s) * 4.5
                hy = sy + slen * u
                if hy > bottom_y:
                    break
                hpts.append((hx, hy))
            if len(hpts) >= 2:
                ha = int(min(185, wash_alpha * 0.82) * rng.uniform(0.55, 1.0))
                d.line(hpts, fill=(*ink_rgb, ha), width=rng.choice([1, 2]))

    if outline_w > 0:
        d.line(ridge_pts, fill=(*ink_rgb, min(230, wash_alpha + 65)), width=outline_w, joint="curve")
        shifted = [(x, y + 3) for (x, y) in ridge_pts]
        d.line(shifted, fill=(*ink_rgb, min(115, wash_alpha)), width=max(1, outline_w - 1), joint="curve")

    if moss_dots:
        for i in range(2, n - 2, rng.randint(2, 4)):
            rx, ry = ridge_pts[i]
            if rng.random() < 0.65:
                for _ in range(rng.randint(2, 5)):
                    mx = rx + rng.uniform(-16, 16)
                    my = ry + rng.uniform(-4, 24)
                    mr = rng.uniform(2.2, 5.2)
                    d.ellipse([mx - mr * 1.3, my - mr * 0.75, mx + mr * 1.3, my + mr * 0.75],
                              fill=(*ink_rgb, rng.randint(120, 210)))

    return Image.alpha_composite(img, ov)


def draw_mist_band(img, y_center, height, paper_rgb, alpha=165, rng=None):
    if rng is None:
        rng = random.Random(77)
    def paint(d):
        for _ in range(14):
            cx = rng.uniform(IX0 - 60, IX1 + 60)
            cy = y_center + rng.uniform(-height * 0.35, height * 0.35)
            rx = rng.uniform(130, 320)
            ry = rng.uniform(height * 0.25, height * 0.65)
            d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=(*paper_rgb, alpha))
    return add_wash_layer(img, paint, blur=28)


def draw_sky_wash(img, y0, y1, color_rgb, alpha=70):
    def paint(d):
        bands = 16
        for i in range(bands):
            t = i / max(1, bands - 1)
            by0 = y0 + (y1 - y0) * (i / bands)
            by1 = y0 + (y1 - y0) * ((i + 1) / bands) + 4
            a = int(alpha * (1.0 - t * 0.85))
            d.rectangle([IX0 - 10, by0, IX1 + 10, by1], fill=(*color_rgb, a))
    return add_wash_layer(img, paint, blur=16)


def draw_cloud_cluster(img, cx, cy, scale, wash_rgb, ink_rgb, rng, alpha=110):
    """Classical Ming woodblock ruyi / yunwen auspicious cloud cluster."""
    def paint(d):
        lobes = [(-0.85, 0.1, 0.55, 0.34), (-0.3, -0.22, 0.62, 0.42),
                 (0.32, -0.15, 0.58, 0.38), (0.85, 0.12, 0.48, 0.30), (0.0, 0.18, 0.9, 0.28)]
        for ox, oy, rx, ry in lobes:
            d.ellipse([cx + (ox - rx) * scale, cy + (oy - ry) * scale,
                       cx + (ox + rx) * scale, cy + (oy + ry) * scale],
                      fill=(*wash_rgb, alpha))
    img = add_wash_layer(img, paint, blur=6)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Crisp woodblock cloud outlines & spiral tails
    lobes = [(-0.78, 0.08, 0.46, 0.28), (-0.28, -0.22, 0.52, 0.34),
             (0.30, -0.16, 0.48, 0.32), (0.78, 0.10, 0.40, 0.25)]
    for ox, oy, rx, ry in lobes:
        box = [cx + (ox - rx) * scale, cy + (oy - ry) * scale,
               cx + (ox + rx) * scale, cy + (oy + ry) * scale]
        d.arc(box, start=175, end=365, fill=(*ink_rgb, 165), width=2)
    # Flat cloud base + trailing wispy tail
    tail_y = cy + 0.32 * scale
    jitter_line(d, cx - 1.15 * scale, tail_y, cx + 1.15 * scale, tail_y, (*ink_rgb, 130), width=2, rng=rng, segs=14, amp=1.5)
    return Image.alpha_composite(img, ov)


def draw_water_shuiwen(img, y0, y1, wash_rgb, ink_rgb, rng, style="calm", alpha=85):
    """Ming woodblock water surface with gentle wash and hand-carved shuiwen wave lines."""
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, y0, IX1, y1], fill=(*wash_rgb, alpha)), blur=8)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    if style == "calm":
        y = y0 + 16
        row = 0
        while y < y1 - 8:
            t = (y - y0) / max(1, y1 - y0)
            step_y = int(16 + t * 14)
            x = IX0 + (22 if row % 2 else 6)
            while x < IX1 - 24:
                seg_w = rng.uniform(46, 115) * (0.7 + 0.6 * t)
                pts = []
                for k in range(9):
                    u = k / 8.0
                    px = x + seg_w * u
                    py = y + math.sin(u * math.pi * 2.0) * (2.5 + t * 2.5)
                    pts.append((px, py))
                d.line(pts, fill=(*ink_rgb, int(72 + t * 65)), width=2 if t > 0.55 else 1, joint="curve")
                x += seg_w + rng.uniform(20, 52)
            y += step_y
            row += 1
    elif style == "rapid":
        # Swelling scalloped river waves (yu-lin shuiwen)
        y = y0 + 18
        row = 0
        while y < y1 - 10:
            t = (y - y0) / max(1, y1 - y0)
            amp = 7 + t * 10
            period = 44 + t * 34
            pts = []
            x = IX0
            while x <= IX1:
                phase = (x + row * 23) / period * math.pi * 2.0
                py = y + abs(math.sin(phase)) * amp - amp * 0.5
                pts.append((x, py))
                x += 8
            d.line(pts, fill=(*ink_rgb, int(110 + t * 75)), width=2, joint="curve")
            y += int(20 + t * 16)
            row += 1
    elif style == "mesh":
        # Classical diamond-ripple lake lattice
        y = y0 + 14
        row = 0
        while y < y1 - 6:
            t = (y - y0) / max(1, y1 - y0)
            dy = 15 + t * 10
            dx = 34 + t * 18
            x = IX0 - (dx / 2 if row % 2 else 0)
            while x < IX1 + dx:
                d.line([(x, y), (x + dx * 0.5, y + dy * 0.55), (x + dx, y)],
                       fill=(*ink_rgb, int(70 + t * 55)), width=1)
                x += dx
            y += dy
            row += 1

    return Image.alpha_composite(img, ov)


def draw_pine_tree(img, base_x, base_y, height, lean, ink_rgb, foliage_rgb, rng):
    """Ming shan-shui gnarled pine tree with fan-shaped needle pads (songzhen)."""
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Gnarled trunk
    trunk_pts = []
    segs = 10
    for i in range(segs + 1):
        u = i / segs
        tx = base_x + lean * (u ** 1.1) + math.sin(u * 4.2) * (height * 0.05)
        ty = base_y - height * u
        trunk_pts.append((tx, ty))

    for i in range(segs):
        w = max(3, int((1.0 - i / segs * 0.72) * max(8, height * 0.055)))
        d.line([trunk_pts[i], trunk_pts[i + 1]], fill=(*ink_rgb, 232), width=w)
        # Bark cross-hatch ticks
        mx = (trunk_pts[i][0] + trunk_pts[i + 1][0]) * 0.5
        my = (trunk_pts[i][1] + trunk_pts[i + 1][1]) * 0.5
        d.line([(mx - w * 0.4, my), (mx + w * 0.4, my + 2)], fill=(238, 228, 206, 110), width=1)

    # Branches & pine needle fans
    branch_nodes = [
        (0.48, -1, 0.42), (0.64, 1, 0.46), (0.78, -1, 0.38),
        (0.88, 1, 0.34), (1.0, 0.2, 0.30),
    ]
    pads = []
    for frac, side, bscale in branch_nodes:
        idx = min(segs, int(frac * segs))
        bx, by = trunk_pts[idx]
        blen = height * bscale
        ex = bx + side * blen + lean * 0.15
        ey = by - blen * 0.18 + rng.uniform(-8, 10)
        mx = (bx + ex) * 0.5
        my = (by + ey) * 0.5 + 10
        d.line([(bx, by), (mx, my), (ex, ey)], fill=(*ink_rgb, 225), width=max(2, int(height * 0.022)))
        pads.append((ex, ey, blen * 0.58))
        pads.append(((bx + ex) * 0.65, (by + ey) * 0.65 - 6, blen * 0.44))

    # Soft foliage wash behind needle fans
    def paint_foliage(wd):
        for px, py, pr in pads:
            wd.ellipse([px - pr * 1.15, py - pr * 0.46, px + pr * 1.15, py + pr * 0.36],
                       fill=(*foliage_rgb, 145))
    img = add_wash_layer(img, paint_foliage, blur=5)

    # Crisp radial needle fans (songzhen)
    for px, py, pr in pads:
        for sub in [-0.45, 0.0, 0.45]:
            cx = px + sub * pr
            cy = py + abs(sub) * pr * 0.15
            rad = pr * 0.58
            for k in range(11):
                ang = math.radians(-168 + k * 15.6)
                nx = cx + math.cos(ang) * rad
                ny = cy + math.sin(ang) * rad * 0.72
                d.line([(cx, cy + 4), (nx, ny)], fill=(*ink_rgb, 210), width=2)

    return Image.alpha_composite(img, ov)


def draw_bamboo_stalk(d, x0, y0, height, lean, ink_rgb, leaf_rgb, rng, thickness=9):
    """Draw a jointed woodblock bamboo stalk with crisp leaf blades."""
    segs = max(5, int(height / 85))
    pts = []
    for i in range(segs + 1):
        u = i / segs
        px = x0 + lean * (u ** 1.35)
        py = y0 - height * u
        pts.append((px, py))

    for i in range(segs):
        w = max(3, int(thickness * (1.0 - i / segs * 0.45)))
        d.line([pts[i], pts[i + 1]], fill=(*leaf_rgb, 200), width=w)
        d.line([pts[i], pts[i + 1]], fill=(*ink_rgb, 210), width=max(1, w // 3))
        # Bamboo node ring (竹节)
        nx, ny = pts[i + 1]
        d.line([(nx - w * 0.9, ny - 1), (nx + w * 0.9, ny + 1)], fill=(*ink_rgb, 238), width=3)
        # Leaves emerging from upper nodes
        if i >= 1:
            side = -1 if (i % 2 == 0) else 1
            for l in range(rng.randint(3, 5)):
                ang = math.radians((20 if side > 0 else 160) + rng.uniform(-38, 38) + lean * 0.08)
                llen = rng.uniform(42, 82)
                lx = nx + math.cos(ang) * llen
                ly = ny + math.sin(ang) * llen * 0.65
                midx = (nx + lx) * 0.5
                midy = (ny + ly) * 0.5 - 5
                perp_x = -math.sin(ang) * 5.5
                perp_y = math.cos(ang) * 5.5
                blade = [(nx, ny), (midx + perp_x, midy + perp_y), (lx, ly), (midx - perp_x, midy - perp_y)]
                d.polygon(blade, fill=(*leaf_rgb, 195), outline=(*ink_rgb, 215))


def draw_pavilion(d, cx, base_y, scale, roof_rgb, wall_rgb, accent_rgb, ink_rgb):
    """Classical Ming timber pavilion / tower with upturned eaves (feiyan)."""
    w = 110 * scale
    h = 72 * scale
    # Stone plinth
    d.rectangle([cx - w * 0.68, base_y - 12 * scale, cx + w * 0.68, base_y + 4 * scale],
                fill=(*wall_rgb, 220), outline=(*ink_rgb, 230), width=2)
    # Pillars & warm interior
    d.rectangle([cx - w * 0.46, base_y - h, cx + w * 0.46, base_y - 12 * scale],
                fill=(*accent_rgb, 115), outline=(*ink_rgb, 200), width=2)
    for px_f in [-0.46, -0.18, 0.18, 0.46]:
        px = cx + w * px_f
        d.line([(px, base_y - h), (px, base_y - 12 * scale)], fill=(*ink_rgb, 235), width=max(2, int(4 * scale)))
    # Balustrade
    ry = base_y - 26 * scale
    d.line([(cx - w * 0.50, ry), (cx + w * 0.50, ry)], fill=(*ink_rgb, 220), width=2)
    # Sweeping Ming curved roof
    roof_y = base_y - h
    roof_poly = [
        (cx - w * 0.84, roof_y + 6 * scale),
        (cx - w * 0.55, roof_y - 18 * scale),
        (cx - w * 0.14, roof_y - 46 * scale),
        (cx, roof_y - 58 * scale),
        (cx + w * 0.14, roof_y - 46 * scale),
        (cx + w * 0.55, roof_y - 18 * scale),
        (cx + w * 0.84, roof_y + 6 * scale),
        (cx + w * 0.62, roof_y + 10 * scale),
        (cx - w * 0.62, roof_y + 10 * scale),
    ]
    d.polygon(roof_poly, fill=(*roof_rgb, 225), outline=(*ink_rgb, 238))
    # Roof tile ribs
    for k in range(-4, 5):
        tx = cx + k * w * 0.15
        d.line([(cx + k * w * 0.04, roof_y - 42 * scale), (tx, roof_y + 7 * scale)],
               fill=(*ink_rgb, 145), width=1)
    # Finial
    d.ellipse([cx - 5 * scale, roof_y - 68 * scale, cx + 5 * scale, roof_y - 54 * scale],
              fill=(*ink_rgb, 235))


def draw_sun_disc(img, cx, cy, r, sun_rgb, paper_rgb, rays=True, ray_alpha=68):
    """Vermilion-cinnabar woodblock sun with soft atmospheric halo and optional rays."""
    def paint_halo(d):
        d.ellipse([cx - r * 2.2, cy - r * 2.2, cx + r * 2.2, cy + r * 2.2], fill=(*sun_rgb, 56))
        d.ellipse([cx - r * 1.45, cy - r * 1.45, cx + r * 1.45, cy + r * 1.45], fill=(*sun_rgb, 88))
    img = add_wash_layer(img, paint_halo, blur=26)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    if rays:
        for k in range(28):
            ang = k * (math.pi * 2 / 28)
            r0 = r * 1.12
            r1 = r * (2.25 if k % 2 == 0 else 1.75)
            d.line([(cx + math.cos(ang) * r0, cy + math.sin(ang) * r0),
                    (cx + math.cos(ang) * r1, cy + math.sin(ang) * r1)],
                   fill=(*sun_rgb, ray_alpha), width=2)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(*sun_rgb, 218), outline=(110, 34, 24, 210), width=3)
    return Image.alpha_composite(img, ov)


def draw_lightning_bolt(d, x0, y0, x1, y1, ink_rgb, accent_rgb, rng, width=6):
    """Crisp carved woodblock lightning bolt with ember glow."""
    pts = [(x0, y0)]
    steps = 7
    for i in range(1, steps):
        u = i / steps
        px = x0 + (x1 - x0) * u + (36 if i % 2 else -32) + rng.uniform(-10, 10)
        py = y0 + (y1 - y0) * u
        pts.append((px, py))
    pts.append((x1, y1))
    d.line(pts, fill=(*accent_rgb, 165), width=width + 8, joint="miter")
    d.line(pts, fill=(248, 236, 200, 242), width=width, joint="miter")
    d.line(pts, fill=(*ink_rgb, 165), width=2, joint="miter")
    # Fork branch
    bx, by = pts[3]
    fork = [(bx, by), (bx + 44, by + 56), (bx + 26, by + 115)]
    d.line(fork, fill=(*accent_rgb, 130), width=width + 2)
    d.line(fork, fill=(248, 236, 200, 220), width=max(2, width - 2))


def draw_wild_goose(d, cx, cy, scale, ink_rgb):
    """Graceful Ming woodblock silhouette of a soaring wild goose (鸿雁)."""
    s = scale
    # Body
    d.ellipse([cx - 14 * s, cy - 4 * s, cx + 14 * s, cy + 5 * s], fill=(*ink_rgb, 225))
    # Outstretched neck & head
    d.line([(cx + 12 * s, cy), (cx + 28 * s, cy - 5 * s), (cx + 34 * s, cy - 3 * s)],
           fill=(*ink_rgb, 230), width=max(2, int(3.5 * s)))
    # Swept wings
    d.polygon([(cx - 4 * s, cy - 2 * s), (cx - 18 * s, cy - 26 * s), (cx + 6 * s, cy - 14 * s), (cx + 5 * s, cy)],
              fill=(*ink_rgb, 220))
    d.polygon([(cx - 2 * s, cy + 2 * s), (cx - 22 * s, cy + 16 * s), (cx - 4 * s, cy + 12 * s), (cx + 4 * s, cy + 2 * s)],
              fill=(*ink_rgb, 200))


def draw_wind_streams(d, y0, y1, count, ink_rgb, rng, direction=1):
    """Flowing woodblock wind ribbons (风纹)."""
    for i in range(count):
        y = y0 + (y1 - y0) * (i + 0.5) / count + rng.uniform(-12, 12)
        x_start = IX0 + rng.uniform(10, 140)
        length = rng.uniform(320, 620)
        pts = []
        for k in range(24):
            u = k / 23.0
            px = x_start + length * u
            if px > IX1 - 20:
                break
            py = y + math.sin(u * math.pi * 2.5 + i) * 14 - u * 18 * direction
            pts.append((px, py))
        if len(pts) >= 4:
            d.line(pts, fill=(*ink_rgb, rng.randint(80, 145)), width=rng.choice([2, 3]), joint="curve")
            # Curl at wind tip
            ex, ey = pts[-1]
            d.arc([ex - 16, ey - 16, ex + 16, ey + 16], start=180, end=390, fill=(*ink_rgb, 115), width=2)


# ---------------------------------------------------------------------------
# 22 Bespoke Ming Shan-Shui Woodblock Scenes
# ---------------------------------------------------------------------------

def scene_gua_02_kun(img, pal, rng):
    """坤为地 (上坤下坤): Vast rolling loess terraces, meandering valley river, lone mare (牝马之贞)."""
    img = draw_sky_wash(img, IY0, 560, pal["wash1"], alpha=48)
    img = draw_cloud_cluster(img, 300, 220, 95, pal["wash1"], pal["ink"], rng, alpha=70)
    img = draw_cloud_cluster(img, 540, 310, 72, pal["wash1"], pal["ink"], rng, alpha=60)

    # Distant rolling earth horizon
    r1 = generate_ridge_points(IX0, IX1, 560, [(0.22, 75, 0.25), (0.62, 65, 0.28), (0.88, 55, 0.20)], rng)
    img = draw_mountain_layer(img, r1, 780, pal["wash1"], 95, pal["ink"], hatch_density=0.55, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 610, 95, pal["paper"], alpha=155, rng=rng)

    # Midground terraced loess hills (黄土梯田)
    r2 = generate_ridge_points(IX0, IX1, 740, [(0.18, 95, 0.24), (0.52, 80, 0.26), (0.85, 110, 0.22)], rng)
    img = draw_mountain_layer(img, r2, 1020, pal["wash1"], 135, pal["ink"], hatch_density=0.8, moss_dots=True, outline_w=3, rng=rng)

    # Gentle meandering river across fertile valley with subtle shuiwen ripples
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    river_l = [(IX0, 860), (280, 880), (490, 935), (720, 995), (IX1, 1030)]
    river_r = [(IX1, 1095), (700, 1055), (460, 985), (250, 925), (IX0, 895)]
    d.polygon(river_l + river_r, fill=(*pal["paper"], 208), outline=(*pal["ink"], 145))
    for u in [0.18, 0.36, 0.54, 0.72, 0.86]:
        rx = IX0 + (IX1 - IX0) * u
        ry = 878 + u * 185
        d.line([(rx - 32, ry - 4), (rx, ry + 2), (rx + 32, ry + 8)], fill=(*pal["ink"], 95), width=2, joint="curve")
    # Contoured agricultural terrace arcs on left and right slopes
    for k in range(6):
        ty = 770 + k * 34
        pts = [(IX0 + 18, ty), (220, ty - 14), (410, ty + 10), (540, ty + 28)]
        d.line(pts, fill=(*pal["ink"], 120), width=2, joint="curve")
    for k in range(5):
        ty = 805 + k * 32
        pts = [(560, ty - 10), (720, ty - 22), (IX1 - 20, ty + 4)]
        d.line(pts, fill=(*pal["ink"], 120), width=2, joint="curve")

    # Foreground broad fertile knoll
    r3 = generate_ridge_points(IX0, IX1, 1110, [(0.26, 95, 0.28), (0.76, 70, 0.26)], rng)
    img = Image.alpha_composite(img, ov)
    img = draw_mountain_layer(img, r3, IY1, pal["wash2"], 165, pal["ink"], hatch_density=0.95, moss_dots=True, outline_w=3, rng=rng)

    # Lone grazing mare (牝马) & wild grass tufts on foreground ridge
    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)
    mx, my = 310, 1020
    # Classic ink-wash grazing mare: arched neck dipping toward grass, dark mane & tail
    d2.ellipse([mx - 36, my - 16, mx + 32, my + 14], fill=(*pal["paper"], 238), outline=(*pal["ink"], 235), width=3)
    d2.polygon([(mx + 22, my - 12), (mx + 46, my - 22), (mx + 64, my + 8), (mx + 54, my + 14), (mx + 30, my + 4)],
               fill=(*pal["paper"], 238), outline=(*pal["ink"], 235))
    # Dark mane & ears
    d2.line([(mx + 24, my - 14), (mx + 48, my - 22), (mx + 56, my - 6)], fill=(*pal["ink"], 235), width=5)
    for lx in [-24, -14, 14, 24]:
        d2.line([(mx + lx, my + 10), (mx + lx - 2, my + 42)], fill=(*pal["ink"], 235), width=4)
    d2.line([(mx - 34, my - 6), (mx - 50, my + 8), (mx - 54, my + 28)], fill=(*pal["ink"], 225), width=4)
    # Grass tufts
    for gx, gy in [(180, 1090), (245, 1068), (430, 1095), (670, 1082), (760, 1110)]:
        for ang in [-55, -25, 10, 40]:
            rad = math.radians(ang - 90)
            d2.line([(gx, gy), (gx + math.cos(rad) * 28, gy + math.sin(rad) * 28)], fill=(*pal["ink"], 175), width=2)
    return Image.alpha_composite(img, ov2)


def scene_gua_05_xu(img, pal, rng):
    """水天需 (上坎下乾): Heavy rainclouds gathering above high peaks; scholar waiting calmly in cliff pavilion."""
    img = draw_sky_wash(img, IY0, 620, pal["wash1"], alpha=105)
    # Heavy rolling rain clouds (云上于天)
    for cx, cy, sc in [(520, 210, 125), (720, 270, 115), (380, 320, 110), (620, 360, 120)]:
        img = draw_cloud_cluster(img, cx, cy, sc, pal["wash1"], pal["ink"], rng, alpha=145)

    # Soft slanted waiting-rain mist streaks in upper sky (雨未降)
    ov_r = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(ov_r)
    for _ in range(95):
        rx = rng.uniform(260, IX1 - 30)
        ry = rng.uniform(310, 560)
        rlen = rng.uniform(38, 85)
        dr.line([(rx, ry), (rx - rlen * 0.25, ry + rlen)], fill=(*pal["ink"], rng.randint(45, 95)), width=1)
    img = Image.alpha_composite(img, ov_r)

    # Distant misty ridge
    r1 = generate_ridge_points(IX0, IX1, 690, [(0.25, 160, 0.22), (0.72, 195, 0.24)], rng)
    img = draw_mountain_layer(img, r1, 900, pal["wash1"], 105, pal["ink"], hatch_density=0.65, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 760, 120, pal["paper"], alpha=185, rng=rng)

    # Calm river valley below
    img = draw_water_shuiwen(img, 840, IY1, pal["wash1"], pal["ink"], rng, style="calm", alpha=75)

    # Foreground rocky cliff promontory on right with tea pavilion (饮食宴乐)
    cliff = [(420, IY1), (455, 960), (520, 820), (630, 770), (790, 760), (IX1, 785), (IX1, IY1)]
    img = add_wash_layer(img, lambda d: d.polygon(cliff, fill=(*pal["wash2"], 175)), blur=4)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.line(cliff[:-1], fill=(*pal["ink"], 235), width=4)
    # Axe-cut cliff hatching
    for i in range(28):
        hx = 480 + i * 16
        hy = 800 + rng.uniform(10, 260)
        d.line([(hx, hy), (hx - 14, hy + rng.uniform(45, 120))], fill=(*pal["ink"], 130), width=2)
    draw_pavilion(d, 690, 768, 1.15, pal["wash1"], pal["wash2"], pal["accent"], pal["ink"])
    # Scholar silhouette seated inside pavilion with tea table
    d.ellipse([678, 725, 694, 740], fill=(*pal["ink"], 225))
    d.polygon([(672, 756), (686, 738), (700, 756)], fill=(*pal["ink"], 225))
    img = Image.alpha_composite(img, ov)

    # Pine tree sheltering the pavilion
    img = draw_pine_tree(img, 545, 815, 220, -45, pal["ink"], pal["wash1"], rng)
    return img


def scene_gua_06_song(img, pal, rng):
    """天水讼 (上乾下坎): Steep opposing canyon cliffs, upper clouds drifting opposite chasm torrent below."""
    img = draw_sky_wash(img, IY0, 520, pal["wash1"], alpha=65)
    # High celestial clouds sweeping right (天行上)
    img = draw_cloud_cluster(img, 240, 220, 96, pal["wash1"], pal["ink"], rng, alpha=95)
    img = draw_cloud_cluster(img, 490, 185, 85, pal["wash1"], pal["ink"], rng, alpha=85)
    ov_sky = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_wind_streams(ImageDraw.Draw(ov_sky), 150, 370, 5, pal["ink"], rng, direction=1)
    img = Image.alpha_composite(img, ov_sky)

    # Churning chasm torrent rushing downward/left (水违行下)
    img = draw_water_shuiwen(img, 760, IY1, pal["wash1"], pal["ink"], rng, style="rapid", alpha=130)

    # Left sheer canyon cliff
    left_cliff = [(IX0, 420), (195, 455), (305, 560), (365, 760), (310, 990), (240, IY1), (IX0, IY1)]
    img = add_wash_layer(img, lambda d: d.polygon(left_cliff, fill=(*pal["wash2"], 185)), blur=4)
    # Right sheer canyon cliff
    right_cliff = [(IX1, 470), (770, 505), (650, 610), (595, 790), (660, 1020), (740, IY1), (IX1, IY1)]
    img = add_wash_layer(img, lambda d: d.polygon(right_cliff, fill=(*pal["wash1"], 175)), blur=4)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.line(left_cliff[:-2], fill=(*pal["ink"], 238), width=4)
    d.line(right_cliff[:-2], fill=(*pal["ink"], 238), width=4)
    # Vertical fupi-cun cliff crevices
    for _ in range(36):
        side = rng.choice([0, 1])
        hx = rng.uniform(IX0 + 18, 300) if side == 0 else rng.uniform(660, IX1 - 18)
        hy = rng.uniform(480, 1060)
        d.line([(hx, hy), (hx + rng.uniform(-12, 12), hy + rng.uniform(55, 145))],
               fill=(*pal["ink"], rng.randint(95, 165)), width=2)

    # Narrow wooden plank bridge spanning the opposing cliffs (中正调停之象)
    bpts = [(325, 650), (410, 668), (480, 675), (550, 668), (635, 650)]
    d.line(bpts, fill=(*pal["ink"], 235), width=6, joint="curve")
    d.line([(x, y - 22) for x, y in bpts], fill=(*pal["ink"], 195), width=2, joint="curve")
    for bx, by in bpts:
        d.line([(bx, by), (bx, by - 24)], fill=(*pal["ink"], 210), width=2)

    # White foam spray where gorge torrent crashes
    for _ in range(18):
        fx = rng.uniform(350, 610)
        fy = rng.uniform(860, IY1 - 40)
        fr = rng.uniform(8, 22)
        d.arc([fx - fr, fy - fr * 0.5, fx + fr, fy + fr * 0.5], 190, 350, fill=(*pal["paper"], 210), width=3)

    img = Image.alpha_composite(img, ov)
    img = draw_pine_tree(img, 185, 455, 175, 55, pal["ink"], pal["wash1"], rng)
    return img


def scene_gua_09_xiaoxu(img, pal, rng):
    """风天小畜 (上巽下乾): Dense banking clouds (密云不雨) swept by wind over high cypress ridge."""
    img = draw_sky_wash(img, IY0, 640, pal["wash1"], alpha=90)
    # Dense stacked clouds banking across upper sky
    for cx, cy, sc in [(430, 195, 130), (650, 235, 140), (790, 310, 110), (500, 320, 135), (340, 375, 105)]:
        img = draw_cloud_cluster(img, cx, cy, sc, pal["wash1"], pal["ink"], rng, alpha=135)

    # Sweeping high-altitude wind ribbons
    ov_w = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_wind_streams(ImageDraw.Draw(ov_w), 260, 540, 7, pal["ink"], rng, direction=-1)
    img = Image.alpha_composite(img, ov_w)

    # Layered mountain ridges below
    r1 = generate_ridge_points(IX0, IX1, 740, [(0.20, 145, 0.22), (0.60, 185, 0.24), (0.88, 120, 0.18)], rng)
    img = draw_mountain_layer(img, r1, 980, pal["wash1"], 115, pal["ink"], hatch_density=0.75, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 810, 125, pal["paper"], alpha=180, rng=rng)

    r2 = generate_ridge_points(IX0, IX1, 1020, [(0.30, 175, 0.24), (0.78, 135, 0.24)], rng)
    img = draw_mountain_layer(img, r2, IY1, pal["wash2"], 165, pal["ink"], hatch_density=1.0, moss_dots=True, outline_w=3, rng=rng)

    # Wind-bent cypress / pine trees leaning dynamically to the right
    img = draw_pine_tree(img, 320, 880, 235, 105, pal["ink"], pal["wash1"], rng)
    img = draw_pine_tree(img, 240, 920, 160, 78, pal["ink"], pal["wash2"], rng)
    img = draw_pine_tree(img, 745, 925, 175, 72, pal["ink"], pal["wash1"], rng)
    return img


def scene_gua_14_dayou(img, pal, rng):
    """火天大有 (上离下乾): Blazing cinnabar sun at zenith above golden terraced fields & mountain citadel."""
    img = draw_sky_wash(img, IY0, 620, pal["wash1"], alpha=78)
    img = draw_sun_disc(img, 420, 290, 92, pal["accent"], pal["paper"], rays=True, ray_alpha=82)
    img = draw_cloud_cluster(img, 200, 385, 78, pal["wash2"], pal["ink"], rng, alpha=85)

    # Distant majestic mountain range bathed in golden light
    r1 = generate_ridge_points(IX0, IX1, 690, [(0.16, 175, 0.20), (0.50, 195, 0.22), (0.85, 165, 0.20)], rng)
    img = draw_mountain_layer(img, r1, 900, pal["wash1"], 115, pal["ink"], hatch_density=0.75, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 740, 100, pal["paper"], alpha=165, rng=rng)

    # Citadel / granary hall on central knoll (富有四海)
    r2 = generate_ridge_points(IX0, IX1, 885, [(0.48, 120, 0.28), (0.15, 75, 0.20), (0.85, 80, 0.20)], rng)
    img = draw_mountain_layer(img, r2, 1080, pal["wash2"], 145, pal["ink"], hatch_density=0.85, moss_dots=True, outline_w=3, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    draw_pavilion(d, 470, 775, 1.05, pal["accent"], pal["wash2"], pal["paper"], pal["ink"])
    # Golden harvest wheat terraces in foreground
    r3 = generate_ridge_points(IX0, IX1, 1085, [(0.25, 70, 0.26), (0.75, 85, 0.26)], rng)
    img = Image.alpha_composite(img, ov)
    img = draw_mountain_layer(img, r3, IY1, pal["wash2"], 170, pal["ink"], hatch_density=0.65, moss_dots=False, outline_w=3, rng=rng)

    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)
    # Ripening golden grain ears (金穗) swaying gracefully along foreground ridges
    for x in range(IX0 + 28, IX1 - 24, 20):
        by = 1045 + int(math.sin(x * 0.015) * 28) + rng.randint(-10, 14)
        bend = rng.uniform(14, 28)
        top_x = x + bend
        top_y = by - rng.uniform(52, 82)
        d2.line([(x, by + 35), (x + bend * 0.45, by - 12), (top_x, top_y)], fill=(*pal["ink"], 165), width=2, joint="curve")
        # Drooping tapered golden millet/wheat ear
        ear = [(top_x - 3, top_y), (top_x + 12, top_y + 2), (top_x + 22, top_y + 18), (top_x + 8, top_y + 14)]
        d2.polygon(ear, fill=(214, 158, 62, 225), outline=(*pal["ink"], 195))
    return Image.alpha_composite(img, ov2)


def scene_gua_15_qian(img, pal, rng):
    """地山谦 (上坤下艮): Noble mountain peak humbly cradled beneath vast sweeping earth plains & clouds."""
    img = draw_sky_wash(img, IY0, 560, pal["wash1"], alpha=55)
    # Vast overarching serene earth plateau / sky horizon band (上坤)
    r_high = generate_ridge_points(IX0, IX1, 510, [(0.55, 58, 0.38), (0.86, 48, 0.22)], rng)
    img = draw_mountain_layer(img, r_high, 680, pal["wash1"], 92, pal["ink"], hatch_density=0.5, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 585, 130, pal["paper"], alpha=195, rng=rng)

    # Humbly recessed noble mountain peak nestled in the lower valley (地中有山)
    r_peak = generate_ridge_points(200, 760, 955, [(0.50, 245, 0.22), (0.28, 125, 0.18), (0.74, 140, 0.18)], rng)
    img = draw_mountain_layer(img, r_peak, 1120, pal["wash2"], 165, pal["ink"], hatch_density=1.1, moss_dots=True, outline_w=3, rng=rng)

    # Broad cradling earthen foreground banks left & right enveloping the mountain's base
    r_left = generate_ridge_points(IX0, 520, 1080, [(0.22, 130, 0.34)], rng)
    r_right = generate_ridge_points(460, IX1, 1090, [(0.78, 140, 0.34)], rng)
    img = draw_mountain_layer(img, r_left, IY1, pal["wash1"], 170, pal["ink"], hatch_density=0.8, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mountain_layer(img, r_right, IY1, pal["wash1"], 175, pal["ink"], hatch_density=0.8, moss_dots=True, outline_w=3, rng=rng)

    # A lone bowing pine on the lower slope echoing humility
    img = draw_pine_tree(img, 690, 995, 190, -82, pal["ink"], pal["wash2"], rng)
    # Small scholar walking along the valley trail
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    sx, sy = 445, 1088
    d.ellipse([sx - 6, sy - 34, sx + 6, sy - 22], fill=(*pal["ink"], 235))
    d.polygon([(sx - 9, sy), (sx, sy - 24), (sx + 10, sy)], fill=(*pal["ink"], 230))
    d.line([(sx + 11, sy - 20), (sx + 18, sy + 2)], fill=(*pal["ink"], 220), width=2)
    return Image.alpha_composite(img, ov)


def scene_gua_18_gu(img, pal, rng):
    """山风蛊 (上艮下巽): Deep shadowed mountain ravine, swirling valley winds & moss-grown stone shrine."""
    img = draw_sky_wash(img, IY0, 480, pal["wash1"], alpha=72)
    # Towering enclosing mountain walls (上艮)
    r_back = generate_ridge_points(IX0, IX1, 610, [(0.24, 290, 0.22), (0.68, 250, 0.24)], rng)
    img = draw_mountain_layer(img, r_back, 940, pal["wash1"], 150, pal["ink"], hatch_density=1.15, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 690, 120, pal["paper"], alpha=165, rng=rng)

    # Ravine floor & ancient mossy rock terrace
    r_mid = generate_ridge_points(IX0, IX1, 960, [(0.15, 130, 0.20), (0.85, 145, 0.22)], rng)
    img = draw_mountain_layer(img, r_mid, IY1, pal["wash2"], 175, pal["ink"], hatch_density=1.0, moss_dots=True, outline_w=3, rng=rng)

    # Swirling valley winds & falling leaves beneath the mountain (山下有风)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    draw_wind_streams(d, 740, 1070, 6, pal["ink"], rng, direction=1)

    # Moss-grown weathered stone stele / shrine in the ravine clearing (革旧鼎新)
    stx, sty = 465, 985
    d.rectangle([stx - 44, sty - 115, stx + 44, sty], fill=(*pal["paper"], 215), outline=(*pal["ink"], 235), width=3)
    d.polygon([(stx - 58, sty - 115), (stx, sty - 155), (stx + 58, sty - 115)],
              fill=(*pal["wash1"], 215), outline=(*pal["ink"], 235))
    d.rectangle([stx - 56, sty, stx + 56, sty + 20], fill=(*pal["wash2"], 220), outline=(*pal["ink"], 235), width=2)
    # Ancient carved lines & creeping vine
    for k in range(3):
        jitter_line(d, stx - 22 + k * 22, sty - 98, stx - 22 + k * 22, sty - 20, (*pal["ink"], 145), width=2, rng=rng, segs=8)
    # Swirling fallen leaves
    for _ in range(28):
        lx = rng.uniform(180, 760)
        ly = rng.uniform(760, 1130)
        d.ellipse([lx - 6, ly - 3, lx + 6, ly + 3], fill=(*pal["accent"], rng.randint(135, 200)), outline=(*pal["ink"], 165))
    img = Image.alpha_composite(img, ov)

    # Gnarled ancient pine clinging to left cliff
    img = draw_pine_tree(img, 225, 910, 260, 68, pal["ink"], pal["wash1"], rng)
    return img


def scene_gua_20_guan(img, pal, rng):
    """风地观 (上巽下坤): Tall Ming watchtower (观台) on earthen bluff overlooking sweeping wind-rippled plains."""
    img = draw_sky_wash(img, IY0, 560, pal["wash2"], alpha=62)
    # High wind ribbons across open sky
    ov_w = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_wind_streams(ImageDraw.Draw(ov_w), 140, 440, 5, pal["ink"], rng, direction=1)
    img = Image.alpha_composite(img, ov_w)

    # Sweeping distant plains & river estuary (风行地上)
    r_far = generate_ridge_points(IX0, IX1, 610, [(0.35, 55, 0.28), (0.78, 65, 0.25)], rng)
    img = draw_mountain_layer(img, r_far, 730, pal["wash2"], 88, pal["ink"], hatch_density=0.45, moss_dots=False, outline_w=2, rng=rng)
    img = draw_water_shuiwen(img, 690, 960, pal["wash2"], pal["ink"], rng, style="calm", alpha=70)
    img = draw_mist_band(img, 730, 95, pal["paper"], alpha=155, rng=rng)

    # Broad earthen bluff on left supporting the tall observation tower
    bluff = [(IX0, 695), (220, 680), (415, 705), (535, 840), (630, 1020), (740, IY1), (IX0, IY1)]
    img = add_wash_layer(img, lambda d: d.polygon(bluff, fill=(*pal["wash1"], 175)), blur=5)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.line(bluff[:-2], fill=(*pal["ink"], 235), width=4)
    # Terraced bluff stone steps & rammed-earth hatching
    for i in range(24):
        hx = rng.uniform(IX0 + 20, 480)
        hy = rng.uniform(730, 1120)
        d.line([(hx, hy), (hx + rng.uniform(30, 90), hy + rng.uniform(12, 28))], fill=(*pal["ink"], 115), width=2)

    # Two-story Ming observation tower (观台) on bluff summit
    tx, ty = 295, 688
    # Stone platform base
    d.polygon([(tx - 108, ty), (tx - 92, ty - 75), (tx + 92, ty - 75), (tx + 108, ty)],
              fill=(*pal["wash1"], 215), outline=(*pal["ink"], 235))
    # Lower tier
    draw_pavilion(d, tx, ty - 75, 1.18, pal["wash2"], pal["wash1"], pal["accent"], pal["ink"])
    # Upper lookout tier
    draw_pavilion(d, tx, ty - 178, 0.86, pal["accent"], pal["wash1"], pal["paper"], pal["ink"])

    # Tiny distant sails on the winding plain river
    for bx, by in [(660, 815), (760, 865)]:
        d.polygon([(bx - 16, by), (bx + 18, by), (bx + 12, by + 7), (bx - 12, by + 7)], fill=(*pal["ink"], 200))
        d.polygon([(bx, by - 2), (bx, by - 22), (bx + 12, by - 5)], fill=(*pal["paper"], 220), outline=(*pal["ink"], 200))

    img = Image.alpha_composite(img, ov)
    img = draw_pine_tree(img, 145, 760, 185, -35, pal["ink"], pal["wash2"], rng)
    return img


def scene_gua_21_shike(img, pal, rng):
    """火雷噬嗑 (上离下震): Lightning bolt splitting storm clouds between twin mountain jaws over beacon fire."""
    img = draw_sky_wash(img, IY0, 620, pal["wash1"], alpha=125)
    # Dark thunderclouds
    for cx, cy, sc in [(480, 195, 130), (690, 240, 120), (340, 280, 105)]:
        img = draw_cloud_cluster(img, cx, cy, sc, pal["wash1"], pal["ink"], rng, alpha=165)

    # Twin opposing craggy mountain jaws (颐中有物) framing a narrow pass (unified ridge, zero seam)
    r_jaws = generate_ridge_points(IX0, IX1, 930, [
        (0.16, 360, 0.16), (0.36, 210, 0.12),
        (0.64, 225, 0.12), (0.84, 375, 0.16),
    ], rng)
    img = draw_mountain_layer(img, r_jaws, IY1, pal["wash1"], 182, pal["ink"], hatch_density=1.1, moss_dots=True, outline_w=3, rng=rng)

    # Radiant firelight glow inside the pass (电明火照)
    img = add_wash_layer(img, lambda d: d.ellipse([330, 740, 630, 1060], fill=(*pal["accent"], 115)), blur=34)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Jagged woodblock lightning striking straight into the mountain pass
    draw_lightning_bolt(d, 540, 235, 480, 855, pal["ink"], pal["accent"], rng, width=7)

    # Stone watch-pass brazier with leaping Ming woodblock flames (火雷并作)
    fx, fy = 480, 965
    d.polygon([(fx - 54, fy), (fx - 40, fy - 42), (fx + 40, fy - 42), (fx + 54, fy)],
              fill=(*pal["ink"], 210), outline=(*pal["ink"], 240))
    d.rectangle([fx - 64, fy, fx + 64, fy + 22], fill=(*pal["wash2"], 215), outline=(*pal["ink"], 235), width=3)
    # Layered tongues of flame
    flames = [
        [(fx - 34, fy - 42), (fx - 26, fy - 115), (fx - 8, fy - 78), (fx, fy - 148),
         (fx + 14, fy - 86), (fx + 30, fy - 118), (fx + 34, fy - 42)],
        [(fx - 20, fy - 42), (fx - 10, fy - 95), (fx + 2, fy - 118), (fx + 16, fy - 88), (fx + 20, fy - 42)],
    ]
    d.polygon(flames[0], fill=(*pal["accent"], 225), outline=(*pal["ink"], 225))
    d.polygon(flames[1], fill=(246, 212, 130, 225))

    return Image.alpha_composite(img, ov)


def scene_gua_23_bo(img, pal, rng):
    """山地剥 (上艮下坤): Autumn twilight cliff with crumbling earthen strata & lone crimson tree at summit (硕果不食)."""
    img = draw_sky_wash(img, IY0, 580, pal["wash1"], alpha=78)
    # Pale autumn crescent moon in upper left sky
    ov_m = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dm = ImageDraw.Draw(ov_m)
    dm.ellipse([180, 175, 250, 245], fill=(248, 240, 220, 225))
    dm.ellipse([198, 168, 266, 236], fill=(*pal["paper"], 220))
    img = Image.alpha_composite(img, ov_m)

    # Distant low autumn hills
    r1 = generate_ridge_points(IX0, IX1, 740, [(0.20, 90, 0.25), (0.75, 110, 0.25)], rng)
    img = draw_mountain_layer(img, r1, 950, pal["wash2"], 105, pal["ink"], hatch_density=0.6, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 790, 110, pal["paper"], alpha=165, rng=rng)

    # Eroded stepped earthen cliff (高山蚀附于地)
    cliff_pts = generate_ridge_points(IX0, IX1, 930, [(0.36, 330, 0.22), (0.68, 120, 0.24)], rng)
    img = draw_mountain_layer(img, cliff_pts, IY1, pal["wash1"], 165, pal["ink"], hatch_density=1.15, moss_dots=True, outline_w=3, rng=rng)

    # Horizontal crumbling sedimentary strata lines & fallen scree rocks
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for k in range(6):
        sy = 840 + k * 54
        jitter_line(d, IX0 + 25, sy, 560 + k * 35, sy + 18, (*pal["ink"], 145), width=2, rng=rng, segs=18, amp=3.0)
    # Falling autumn leaves drifting down
    for _ in range(34):
        lx = rng.uniform(190, 740)
        ly = rng.uniform(620, 1140)
        d.ellipse([lx - 5, ly - 3, lx + 5, ly + 3], fill=(*pal["accent"], rng.randint(155, 220)))

    # Lone hardy persimmon/crimson tree clinging to the highest summit (硕果不食)
    tx, ty = 375, 618
    d.line([(tx, ty), (tx - 10, ty - 65), (tx + 18, ty - 115)], fill=(*pal["ink"], 238), width=8)
    d.line([(tx - 8, ty - 60), (tx - 58, ty - 95)], fill=(*pal["ink"], 230), width=5)
    d.line([(tx + 6, ty - 85), (tx + 68, ty - 105)], fill=(*pal["ink"], 230), width=5)
    # Glowing vermilion fruit & remaining autumn foliage clusters
    for fx, fy, fr in [(tx - 55, ty - 98, 14), (tx + 18, ty - 122, 16), (tx + 66, ty - 108, 13), (tx - 15, ty - 108, 11)]:
        d.ellipse([fx - fr, fy - fr, fx + fr, fy + fr], fill=(*pal["accent"], 235), outline=(*pal["ink"], 220), width=2)
    return Image.alpha_composite(img, ov)


def scene_gua_25_wuwang(img, pal, rng):
    """天雷无妄 (上乾下震): Spring thunder beneath vaulted clear sky awakening hillside blossoms & clear brook."""
    img = draw_sky_wash(img, IY0, 540, pal["wash2"], alpha=78)
    # Vaulted auspicious clouds & spring thunderbolt
    img = draw_cloud_cluster(img, 540, 210, 115, pal["wash2"], pal["ink"], rng, alpha=110)
    img = draw_cloud_cluster(img, 735, 290, 95, pal["wash2"], pal["ink"], rng, alpha=95)

    ov_l = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_lightning_bolt(ImageDraw.Draw(ov_l), 590, 245, 535, 635, pal["ink"], pal["accent"], rng, width=6)
    img = Image.alpha_composite(img, ov_l)

    # Verdant spring hills awakening (万物各正性命)
    r1 = generate_ridge_points(IX0, IX1, 720, [(0.22, 150, 0.24), (0.68, 190, 0.24)], rng)
    img = draw_mountain_layer(img, r1, 960, pal["wash1"], 125, pal["ink"], hatch_density=0.75, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 780, 100, pal["paper"], alpha=165, rng=rng)

    # Spring valley brook
    img = draw_water_shuiwen(img, 875, IY1, pal["wash2"], pal["ink"], rng, style="calm", alpha=82)

    # Foreground sunlit meadow bank sloping smoothly into the spring brook (no abrupt vertical cut)
    bank_pts = generate_ridge_points(IX0, IX1, 1085, [(0.22, 185, 0.24), (0.50, 75, 0.22)], rng)
    # Taper right half smoothly below the water line
    bank_pts = [(x, y + max(0, (x - 520) * 0.42)) for (x, y) in bank_pts]
    img = draw_mountain_layer(img, bank_pts, IY1, pal["wash1"], 165, pal["ink"], hatch_density=0.85, moss_dots=True, outline_w=3, rng=rng)

    # Blooming wild spring tree with delicate vermilion-pink blossoms
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    bx, by = 275, 925
    d.line([(bx, by + 35), (bx + 12, by - 55), (bx + 75, by - 135)], fill=(*pal["ink"], 235), width=10)
    d.line([(bx + 10, by - 45), (bx - 65, by - 115)], fill=(*pal["ink"], 225), width=6)
    d.line([(bx + 38, by - 88), (bx + 118, by - 105)], fill=(*pal["ink"], 225), width=5)
    for _ in range(42):
        px = bx + rng.uniform(-85, 135)
        py = by - rng.uniform(75, 175)
        pr = rng.uniform(5, 10)
        d.ellipse([px - pr, py - pr, px + pr, py + pr], fill=(*pal["accent"], 210), outline=(*pal["paper"], 200))
    return Image.alpha_composite(img, ov)


def scene_gua_28_daguo(img, pal, rng):
    """泽风大过 (上兑下巽): Swollen marsh floodwaters surging around a grand bowed timber bridge (栋挠) & willows."""
    img = draw_sky_wash(img, IY0, 500, pal["wash1"], alpha=75)
    img = draw_cloud_cluster(img, 260, 215, 105, pal["wash1"], pal["ink"], rng, alpha=95)

    # Distant low marsh hills
    r1 = generate_ridge_points(IX0, IX1, 590, [(0.25, 105, 0.25), (0.72, 120, 0.24)], rng)
    img = draw_mountain_layer(img, r1, 740, pal["wash1"], 105, pal["ink"], hatch_density=0.65, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 635, 95, pal["paper"], alpha=165, rng=rng)

    # High surging marsh floodwaters (泽灭木)
    img = draw_water_shuiwen(img, 650, IY1, pal["wash1"], pal["ink"], rng, style="rapid", alpha=125)

    # Weeping willow trees curving gracefully from left & right banks over the floodwaters
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for wx, wy, lean in [(145, 865, 95), (815, 875, -90)]:
        trunk = [(wx, wy + 25), (wx + lean * 0.35, wy - 60), (wx + lean * 0.78, wy - 130), (wx + lean, wy - 165)]
        d.line(trunk, fill=(*pal["ink"], 235), width=10, joint="curve")
        # Secondary bough
        d.line([(wx + lean * 0.45, wy - 78), (wx + lean * 1.15, wy - 115)], fill=(*pal["ink"], 220), width=6, joint="curve")
        # Flowing weeping willow fronds trailing toward floodwater
        for k in range(14):
            u = k / 13.0
            sx = wx + lean * (0.28 + u * 0.95)
            sy = wy - 155 + abs(u - 0.5) * 45 + rng.uniform(-8, 8)
            sway = (22 if lean > 0 else -22)
            pts = [(sx, sy), (sx + sway * 0.6, sy + 58), (sx + sway, sy + 125)]
            d.line(pts, fill=(*pal["ink"], 165), width=2, joint="curve")

    # Grand bowed timber beam bridge under heavy strain (栋挠)
    by = 855
    # Heavy stone abutments
    d.polygon([(IX0, by - 20), (245, by - 15), (265, by + 115), (IX0, by + 115)],
              fill=(*pal["wash2"], 220), outline=(*pal["ink"], 235))
    d.polygon([(IX1, by - 20), (715, by - 15), (695, by + 115), (IX1, by + 115)],
              fill=(*pal["wash2"], 220), outline=(*pal["ink"], 235))
    # Noticeably sagging / bowed main timber span (栋挠之象)
    deck = [(240, by), (360, by + 22), (480, by + 34), (600, by + 22), (720, by)]
    d.line(deck, fill=(*pal["wash2"], 240), width=18, joint="curve")
    d.line(deck, fill=(*pal["ink"], 238), width=4, joint="curve")
    d.line([(x, y + 12) for x, y in deck], fill=(*pal["ink"], 225), width=3, joint="curve")
    # Timber railings & submerged central pilings
    rail = [(x, y - 34) for x, y in deck]
    d.line(rail, fill=(*pal["ink"], 215), width=3, joint="curve")
    for px, py in deck:
        d.line([(px, py - 36), (px, py + 85)], fill=(*pal["ink"], 225), width=5)

    return Image.alpha_composite(img, ov)


def scene_gua_31_xian(img, pal, rng):
    """泽山咸 (上兑下艮): Serene alpine crater lake atop a misty mountain summit, silver rills & paired cranes."""
    img = draw_sky_wash(img, IY0, 520, pal["wash1"], alpha=65)
    img = draw_cloud_cluster(img, 620, 210, 108, pal["wash2"], pal["ink"], rng, alpha=90)

    # Distant misty peaks
    r_far = generate_ridge_points(IX0, IX1, 610, [(0.20, 165, 0.22), (0.82, 185, 0.22)], rng)
    img = draw_mountain_layer(img, r_far, 860, pal["wash2"], 95, pal["ink"], hatch_density=0.6, moss_dots=False, outline_w=2, rng=rng)

    # Central majestic mountain cradling a high alpine lake (山上有泽)
    r_main = generate_ridge_points(IX0, IX1, 980, [(0.18, 320, 0.20), (0.82, 330, 0.20), (0.50, 190, 0.28)], rng)
    img = draw_mountain_layer(img, r_main, IY1, pal["wash2"], 165, pal["ink"], hatch_density=1.05, moss_dots=True, outline_w=3, rng=rng)

    # High alpine crater lake nestled in the summit saddle
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    lake_box = [255, 675, 705, 795]
    d.ellipse(lake_box, fill=(*pal["wash1"], 175), outline=(*pal["ink"], 225), width=3)
    # Gentle concentric ripples on summit lake
    for k in range(3):
        d.arc([315 + k * 35, 705 + k * 10, 645 - k * 35, 765 - k * 8], 10, 170, fill=(*pal["paper"], 185), width=2)
    # Silver overflow rills trickling down the mountain face (润气相通)
    for sx, ex in [(450, 415), (485, 495), (515, 555)]:
        pts = [(sx, 792), ((sx + ex) * 0.5 + rng.uniform(-12, 12), 920), (ex, 1080)]
        d.line(pts, fill=(*pal["paper"], 215), width=6, joint="curve")
        d.line(pts, fill=(*pal["ink"], 145), width=2, joint="curve")

    img = Image.alpha_composite(img, ov)
    img = draw_mist_band(img, 1030, 110, pal["paper"], alpha=165, rng=rng)

    # Two graceful cranes facing each other on a mossy waterside ledge (感应相通)
    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)
    for cx, cy, face in [(365, 742, 1), (575, 745, -1)]:
        # Long legs
        d2.line([(cx - 4, cy), (cx - 6, cy + 36)], fill=(*pal["ink"], 230), width=2)
        d2.line([(cx + 4, cy), (cx + 7, cy + 36)], fill=(*pal["ink"], 230), width=2)
        # White feathered body
        d2.ellipse([cx - 22, cy - 16, cx + 22, cy + 6], fill=(248, 244, 232, 240), outline=(*pal["ink"], 230), width=2)
        # Slender S-neck & crimson crown
        d2.line([(cx + face * 16, cy - 8), (cx + face * 24, cy - 34), (cx + face * 36, cy - 32)],
                fill=(*pal["ink"], 235), width=3)
        d2.ellipse([cx + face * 21 - 4, cy - 39, cx + face * 21 + 4, cy - 31], fill=(*pal["accent"], 235))
    return Image.alpha_composite(img, ov2)


def scene_gua_36_mingyi(img, pal, rng):
    """地火明夷 (上坤下离): Glowing vermilion sun sinking half-submerged beneath dark layered earth ridges."""
    img = draw_sky_wash(img, IY0, 680, pal["wash1"], alpha=118)
    # Warm dusk afterglow near horizon
    img = add_wash_layer(img, lambda d: d.ellipse([120, 480, 840, 860], fill=(*pal["wash2"], 95)), blur=38)

    # Half-submerged setting sun (明入地中)
    img = draw_sun_disc(img, 460, 670, 108, pal["accent"], pal["paper"], rays=True, ray_alpha=62)

    # Dark heavy overarching earth strata swallowing the lower half of the sun
    r1 = generate_ridge_points(IX0, IX1, 715, [(0.18, 72, 0.24), (0.80, 88, 0.24)], rng)
    img = draw_mountain_layer(img, r1, 960, pal["wash1"], 178, pal["ink"], hatch_density=0.95, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 845, 90, pal["paper"], alpha=115, rng=rng)

    r2 = generate_ridge_points(IX0, IX1, 955, [(0.30, 110, 0.28), (0.76, 95, 0.26)], rng)
    img = draw_mountain_layer(img, r2, IY1, pal["ink"], 145, pal["ink"], hatch_density=1.1, moss_dots=True, outline_w=3, rng=rng)

    # A solitary scholar in dark robes walking quietly along the dusk ridge (内文明而外柔顺)
    img = draw_pine_tree(img, 215, 920, 210, 42, pal["ink"], pal["wash1"], rng)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Subtle flock of dusk birds returning to roost
    for bx, by, sc in [(260, 320, 0.65), (325, 290, 0.58), (385, 335, 0.52)]:
        draw_wild_goose(d, bx, by, sc, pal["ink"])
    return Image.alpha_composite(img, ov)


def scene_gua_37_jiaren(img, pal, rng):
    """风火家人 (上巽下离): Warm courtyard timber home under wind-rustled bamboo with lantern-lit hearth glow."""
    img = draw_sky_wash(img, IY0, 520, pal["wash1"], alpha=58)
    # Soft garden hill behind courtyard
    r1 = generate_ridge_points(IX0, IX1, 690, [(0.35, 130, 0.28), (0.78, 165, 0.24)], rng)
    img = draw_mountain_layer(img, r1, 940, pal["wash1"], 115, pal["ink"], hatch_density=0.7, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 740, 100, pal["paper"], alpha=165, rng=rng)

    # Courtyard garden terrace
    r2 = generate_ridge_points(IX0, IX1, 1010, [(0.20, 60, 0.26), (0.80, 75, 0.26)], rng)
    img = draw_mountain_layer(img, r2, IY1, pal["wash1"], 135, pal["ink"], hatch_density=0.65, moss_dots=True, outline_w=3, rng=rng)

    # Warm hearth glow radiating from inside the courtyard hall (风自火出)
    img = add_wash_layer(img, lambda d: d.ellipse([330, 720, 680, 990], fill=(*pal["wash2"], 135)), blur=34)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Ming courtyard residence with glowing lattice windows & chimney smoke
    hx, hy = 505, 965
    # Courtyard stone wall with moon gate
    d.rectangle([220, hy - 55, 790, hy + 20], fill=(*pal["paper"], 215), outline=(*pal["ink"], 230), width=3)
    d.ellipse([285, hy - 48, 365, hy + 24], fill=(*pal["wash2"], 165), outline=(*pal["ink"], 235), width=3)
    # Main timber dwelling
    draw_pavilion(d, hx, hy - 45, 1.55, pal["wash1"], pal["paper"], pal["accent"], pal["ink"])
    # Warm glowing lattice window panes
    for wx in [hx - 48, hx + 48]:
        d.rectangle([wx - 22, hy - 125, wx + 22, hy - 82], fill=(248, 212, 128, 235), outline=(*pal["ink"], 225), width=2)
        d.line([(wx, hy - 125), (wx, hy - 82)], fill=(*pal["ink"], 200), width=2)
        d.line([(wx - 22, hy - 103), (wx + 22, hy - 103)], fill=(*pal["ink"], 200), width=2)
    # Gentle hearth smoke curling upward into the breeze
    smoke = [(hx + 65, hy - 230), (hx + 88, hy - 295), (hx + 130, hy - 355), (hx + 185, hy - 410)]
    d.line(smoke, fill=(*pal["ink"], 115), width=4, joint="curve")

    # Wind-rustled bamboo grove framing the right & left of the home
    for bx, bh, lean in [(765, 580, -45), (815, 640, -55), (725, 470, -35), (165, 420, 38)]:
        draw_bamboo_stalk(d, bx, 1080, bh, lean, pal["ink"], pal["wash1"], rng, thickness=10)

    return Image.alpha_composite(img, ov)


def scene_gua_41_sun(img, pal, rng):
    """山泽损 (上艮下兑): Towering peak rising above a clear mountain tarn with two simple ritual bowls (二簋可用享)."""
    img = draw_sky_wash(img, IY0, 500, pal["wash1"], alpha=65)
    # Monumental single mountain peak (上艮)
    r_peak = generate_ridge_points(IX0, IX1, 725, [(0.38, 410, 0.24), (0.70, 215, 0.22)], rng)
    img = draw_mountain_layer(img, r_peak, 860, pal["wash2"], 165, pal["ink"], hatch_density=1.15, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 745, 95, pal["paper"], alpha=165, rng=rng)

    # Clear mountain tarn at the foot of the peak (山下有泽)
    img = draw_water_shuiwen(img, 765, IY1, pal["wash1"], pal["ink"], rng, style="mesh", alpha=105)

    # Flat waterside stone altar in foreground holding two humble earthen gui vessels (二簋可用享)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    altar = [(150, IY1), (195, 1045), (765, 1045), (810, IY1)]
    d.polygon(altar, fill=(*pal["wash2"], 210), outline=(*pal["ink"], 235))
    d.line([(195, 1045), (765, 1045)], fill=(*pal["ink"], 238), width=4)

    # Two simple archaic bronze/earthen ritual bowls (二簋)
    for gx in [375, 585]:
        gy = 1045
        # Pedestal foot
        d.polygon([(gx - 32, gy), (gx - 20, gy - 26), (gx + 20, gy - 26), (gx + 32, gy)],
                  fill=(*pal["wash1"], 225), outline=(*pal["ink"], 235))
        # Bowl body
        d.polygon([(gx - 56, gy - 72), (gx - 42, gy - 26), (gx + 42, gy - 26), (gx + 56, gy - 72)],
                  fill=(*pal["wash1"], 230), outline=(*pal["ink"], 235))
        # Rim & twin ear handles
        d.ellipse([gx - 56, gy - 82, gx + 56, gy - 62], fill=(*pal["paper"], 215), outline=(*pal["ink"], 235), width=3)
        d.arc([gx - 72, gy - 68, gx - 44, gy - 34], 90, 270, fill=(*pal["ink"], 235), width=4)
        d.arc([gx + 44, gy - 68, gx + 72, gy - 34], 270, 90, fill=(*pal["ink"], 235), width=4)
        # Rising wisp of sincere offering steam
        d.line([(gx, gy - 86), (gx - 10, gy - 122), (gx + 8, gy - 158)], fill=(*pal["ink"], 115), width=2, joint="curve")

    return Image.alpha_composite(img, ov)


def scene_gua_42_yi(img, pal, rng):
    """风雷益 (上巽下震): Driving wind & spring lightning nourishing lush terraced rice paddies & swollen stream."""
    img = draw_sky_wash(img, IY0, 560, pal["wash2"], alpha=92)
    img = draw_cloud_cluster(img, 540, 200, 125, pal["wash2"], pal["ink"], rng, alpha=135)
    img = draw_cloud_cluster(img, 735, 285, 105, pal["wash2"], pal["ink"], rng, alpha=120)

    ov_s = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(ov_s)
    draw_wind_streams(ds, 240, 540, 6, pal["ink"], rng, direction=1)
    draw_lightning_bolt(ds, 620, 235, 560, 630, pal["ink"], pal["accent"], rng, width=6)
    img = Image.alpha_composite(img, ov_s)

    # Distant rain-fed hills
    r1 = generate_ridge_points(IX0, IX1, 680, [(0.26, 155, 0.24), (0.76, 180, 0.22)], rng)
    img = draw_mountain_layer(img, r1, 880, pal["wash2"], 115, pal["ink"], hatch_density=0.7, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 725, 95, pal["paper"], alpha=155, rng=rng)

    # Stepped water-filled rice paddy terraces (损上益下)
    img = draw_water_shuiwen(img, 750, IY1, pal["wash1"], pal["ink"], rng, style="calm", alpha=105)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for k in range(5):
        ty = 800 + k * 82
        pts = [(IX0, ty + 20), (260, ty - 14), (520, ty + 12), (760, ty - 18), (IX1, ty + 8)]
        d.line(pts, fill=(*pal["ink"], 225), width=6, joint="curve")
        d.line([(x, y + 6) for x, y in pts], fill=(*pal["wash1"], 195), width=10, joint="curve")
        # Fresh green rice shoots bending in the nourishing wind
        for sx in range(IX0 + 35, IX1 - 35, 38):
            sy = ty + int(math.sin(sx * 0.012) * 12) + 26
            for ang in [-25, -5, 18]:
                rad = math.radians(ang - 72)
                d.line([(sx, sy), (sx + math.cos(rad) * 32, sy + math.sin(rad) * 32)],
                       fill=(*pal["ink"], 195), width=2)
    return Image.alpha_composite(img, ov)


def scene_gua_45_cui(img, pal, rng):
    """泽地萃 (上兑下坤): Grand ancestral temple hall (王假有庙) beside wide marsh lake with converging boats."""
    img = draw_sky_wash(img, IY0, 500, pal["wash1"], alpha=58)
    img = draw_cloud_cluster(img, 580, 200, 105, pal["wash1"], pal["ink"], rng, alpha=85)

    # Distant surrounding plains & gentle hills
    r1 = generate_ridge_points(IX0, IX1, 610, [(0.25, 95, 0.26), (0.72, 115, 0.24)], rng)
    img = draw_mountain_layer(img, r1, 760, pal["wash1"], 100, pal["ink"], hatch_density=0.6, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 645, 95, pal["paper"], alpha=165, rng=rng)

    # Wide reflective marsh lake (泽上于地)
    img = draw_water_shuiwen(img, 675, IY1, pal["wash2"], pal["ink"], rng, style="mesh", alpha=95)

    # Ceremonial temple island / peninsula in center-right
    isl = [(310, 815), (390, 765), (760, 765), (840, 815), (785, 845), (355, 845)]
    img = add_wash_layer(img, lambda d: d.polygon(isl, fill=(*pal["wash1"], 195)), blur=4)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.polygon(isl, outline=(*pal["ink"], 230))
    # Grand ancestral temple hall (宗庙) with twin side pavilions
    draw_pavilion(d, 575, 785, 1.55, pal["wash2"], pal["wash1"], pal["accent"], pal["ink"])
    draw_pavilion(d, 415, 800, 0.82, pal["wash2"], pal["wash1"], pal["accent"], pal["ink"])
    draw_pavilion(d, 735, 800, 0.82, pal["wash2"], pal["wash1"], pal["accent"], pal["ink"])

    # Stone steps & ceremonial landing pier extending into the marsh lake (万物归聚)
    d.polygon([(495, 845), (565, 845), (555, 920), (485, 920)], fill=(*pal["paper"], 210), outline=(*pal["ink"], 220))
    for sy in [862, 880, 898]:
        d.line([(492, sy), (560, sy)], fill=(*pal["ink"], 155), width=2)
    # Timber pier posts & subtle water reflection under pier
    for px in [488, 552]:
        d.line([(px, 912), (px, 934)], fill=(*pal["ink"], 225), width=4)
    for bx, by, sc in [(230, 950, 1.0), (745, 985, 1.05), (345, 1085, 1.25), (650, 1110, 1.15)]:
        d.polygon([(bx - 36 * sc, by), (bx + 36 * sc, by), (bx + 24 * sc, by + 13 * sc), (bx - 24 * sc, by + 13 * sc)],
                  fill=(*pal["wash1"], 230), outline=(*pal["ink"], 235))
        d.chord([bx - 16 * sc, by - 14 * sc, bx + 16 * sc, by + 10 * sc], 180, 360,
                fill=(*pal["accent"], 210), outline=(*pal["ink"], 230), width=2)

    img = Image.alpha_composite(img, ov)
    img = draw_pine_tree(img, 815, 815, 175, -35, pal["ink"], pal["wash2"], rng)
    return img


def scene_gua_48_jing(img, pal, rng):
    """水风井 (上坎下巽): Ancient stone-curbed village well with wooden windlass under scholar-tree (改邑不改井)."""
    img = draw_sky_wash(img, IY0, 500, pal["wash1"], alpha=55)
    # Distant quiet village hills
    r1 = generate_ridge_points(IX0, IX1, 640, [(0.25, 110, 0.25), (0.72, 125, 0.24)], rng)
    img = draw_mountain_layer(img, r1, 860, pal["wash2"], 95, pal["ink"], hatch_density=0.6, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 690, 105, pal["paper"], alpha=170, rng=rng)

    # Flagstone village courtyard ground
    r2 = generate_ridge_points(IX0, IX1, 950, [(0.22, 48, 0.28), (0.78, 55, 0.26)], rng)
    img = draw_mountain_layer(img, r2, IY1, pal["wash2"], 135, pal["ink"], hatch_density=0.55, moss_dots=False, outline_w=3, rng=rng)

    # Spreading ancient scholar-tree / pine canopy sheltering the well (木上有水)
    img = draw_pine_tree(img, 195, 965, 420, 125, pal["ink"], pal["wash1"], rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    wx, wy = 485, 975
    # Octagonal carved stone well curb (井栏)
    d.polygon([(wx - 115, wy), (wx - 95, wy - 72), (wx + 95, wy - 72), (wx + 115, wy),
               (wx + 95, wy + 42), (wx - 95, wy + 42)], fill=(*pal["paper"], 230), outline=(*pal["ink"], 238))
    # Clear teal spring water shimmering inside the well rim
    d.ellipse([wx - 84, wy - 86, wx + 84, wy - 44], fill=(*pal["wash1"], 215), outline=(*pal["ink"], 235), width=3)
    d.arc([wx - 58, wy - 76, wx + 58, wy - 54], 15, 165, fill=(*pal["paper"], 200), width=2)
    # Stone masonry courses on curb
    d.line([(wx - 102, wy - 32), (wx + 102, wy - 32)], fill=(*pal["ink"], 175), width=2)
    for vx in [-55, 0, 55]:
        d.line([(wx + vx, wy - 62), (wx + vx, wy + 38)], fill=(*pal["ink"], 155), width=2)

    # Tall timber well-head frame & windlass (辘轳)
    d.line([(wx - 92, wy - 64), (wx - 92, wy - 295)], fill=(*pal["ink"], 238), width=10)
    d.line([(wx + 92, wy - 64), (wx + 92, wy - 295)], fill=(*pal["ink"], 238), width=10)
    # Small tiled roof over well-head
    d.polygon([(wx - 148, wy - 285), (wx, wy - 355), (wx + 148, wy - 285), (wx + 122, wy - 270), (wx - 122, wy - 270)],
              fill=(*pal["wash1"], 225), outline=(*pal["ink"], 238))
    # Horizontal windlass roller & crank
    d.rectangle([wx - 88, wy - 228, wx + 88, wy - 204], fill=(*pal["wash2"], 230), outline=(*pal["ink"], 235), width=3)
    d.line([(wx + 92, wy - 216), (wx + 122, wy - 216), (wx + 122, wy - 184)], fill=(*pal["ink"], 235), width=5)
    # Rope & brimming wooden bucket rising with clear water droplets
    d.line([(wx, wy - 204), (wx, wy - 125)], fill=(*pal["ink"], 225), width=3)
    d.polygon([(wx - 28, wy - 125), (wx + 28, wy - 125), (wx + 22, wy - 76), (wx - 22, wy - 76)],
              fill=(*pal["wash2"], 235), outline=(*pal["ink"], 238))
    d.line([(wx - 26, wy - 102), (wx + 26, wy - 102)], fill=(*pal["ink"], 220), width=2)
    # Sparkling water drops falling back into the well
    for dx, dy in [(-14, -68), (6, -62), (18, -70)]:
        d.ellipse([wx + dx - 3, wy + dy - 5, wx + dx + 3, wy + dy + 5], fill=(*pal["paper"], 235), outline=(*pal["ink"], 180))

    return Image.alpha_composite(img, ov)


def scene_gua_52_gen(img, pal, rng):
    """艮为山 (上艮下艮): Twin monumental granite peaks (兼山艮) in balanced stillness above cloud sea & stone hut."""
    img = draw_sky_wash(img, IY0, 480, pal["wash1"], alpha=60)
    # Rear monumental granite peak (上艮)
    r_rear = generate_ridge_points(IX0, IX1, 710, [(0.62, 460, 0.22), (0.34, 240, 0.20)], rng)
    img = draw_mountain_layer(img, r_rear, 980, pal["wash1"], 135, pal["ink"], hatch_density=1.15, moss_dots=True, outline_w=3, rng=rng)

    # Thick serene cloud sea separating the twin mountains (兼山)
    img = draw_mist_band(img, 760, 145, pal["paper"], alpha=205, rng=rng)

    # Front monumental granite peak (下艮)
    r_front = generate_ridge_points(IX0, IX1, 1080, [(0.34, 430, 0.22), (0.76, 235, 0.22)], rng)
    img = draw_mountain_layer(img, r_front, IY1, pal["wash2"], 175, pal["ink"], hatch_density=1.2, moss_dots=True, outline_w=4, rng=rng)

    # Solitary quiet stone meditation hut tucked on the lower saddle (止其所)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    draw_pavilion(d, 630, 995, 0.88, pal["wash1"], pal["paper"], pal["accent"], pal["ink"])
    img = Image.alpha_composite(img, ov)

    # Still ancient pine beside the hermitage
    img = draw_pine_tree(img, 735, 1015, 185, -45, pal["ink"], pal["wash1"], rng)
    return img


def scene_gua_53_jian(img, pal, rng):
    """风山渐 (上巽下艮): Slender pines growing on stepped rocky crags as wild geese ascend in V-formation (鸿渐于磐)."""
    img = draw_sky_wash(img, IY0, 520, pal["wash2"], alpha=55)
    img = draw_cloud_cluster(img, 275, 225, 95, pal["wash2"], pal["ink"], rng, alpha=85)

    # Distant misty peaks
    r_far = generate_ridge_points(IX0, IX1, 690, [(0.22, 165, 0.22), (0.78, 195, 0.22)], rng)
    img = draw_mountain_layer(img, r_far, 940, pal["wash2"], 98, pal["ink"], hatch_density=0.65, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 760, 115, pal["paper"], alpha=175, rng=rng)

    # Stepped ascending rocky crags (磐石循阶渐进)
    r_step = generate_ridge_points(IX0, IX1, 1080, [(0.18, 120, 0.20), (0.48, 250, 0.22), (0.80, 385, 0.22)], rng)
    img = draw_mountain_layer(img, r_step, IY1, pal["wash1"], 165, pal["ink"], hatch_density=1.05, moss_dots=True, outline_w=3, rng=rng)

    # Ascending pines growing steadily on each stepped crag (山上有木)
    img = draw_pine_tree(img, 240, 990, 165, 28, pal["ink"], pal["wash1"], rng)
    img = draw_pine_tree(img, 465, 875, 210, 34, pal["ink"], pal["wash1"], rng)
    img = draw_pine_tree(img, 745, 765, 225, -24, pal["ink"], pal["wash1"], rng)

    # Graceful V-formation of wild geese ascending diagonally through the mist (鸿渐于陆/磐)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    geese = [
        (560, 290, 1.05), (485, 345, 0.95), (420, 405, 0.88),
        (360, 465, 0.80), (505, 395, 0.82), (445, 455, 0.75),
    ]
    for gx, gy, sc in geese:
        draw_wild_goose(d, gx, gy, sc, pal["ink"])
    return Image.alpha_composite(img, ov)


def scene_gua_60_jie(img, pal, rng):
    """水泽节 (上坎下兑): Stone sluice weir regulating a full mountain reservoir, framed by jointed bamboo (竹节)."""
    img = draw_sky_wash(img, IY0, 480, pal["wash1"], alpha=60)
    # Distant misty hills holding the upper reservoir
    r1 = generate_ridge_points(IX0, IX1, 560, [(0.28, 125, 0.24), (0.76, 145, 0.24)], rng)
    img = draw_mountain_layer(img, r1, 700, pal["wash1"], 100, pal["ink"], hatch_density=0.65, moss_dots=True, outline_w=2, rng=rng)

    # Upper full reservoir surface (泽上有水)
    img = draw_water_shuiwen(img, 620, 795, pal["wash1"], pal["ink"], rng, style="calm", alpha=95)
    # Lower calm regulated pool
    img = draw_water_shuiwen(img, 900, IY1, pal["wash1"], pal["ink"], rng, style="mesh", alpha=105)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Dressed stone sluice dam & timber regulating gate across the middle
    dy = 795
    d.rectangle([IX0, dy, 385, dy + 112], fill=(*pal["wash2"], 215), outline=(*pal["ink"], 235), width=3)
    d.rectangle([575, dy, IX1, dy + 112], fill=(*pal["wash2"], 215), outline=(*pal["ink"], 235), width=3)
    # Ashlar stone block courses
    for sy in [dy + 36, dy + 74]:
        d.line([(IX0, sy), (385, sy)], fill=(*pal["ink"], 165), width=2)
        d.line([(575, sy), (IX1, sy)], fill=(*pal["ink"], 165), width=2)
    # Timber sluice gate posts & crossbeam
    d.line([(385, dy - 75), (385, dy + 112)], fill=(*pal["ink"], 238), width=10)
    d.line([(575, dy - 75), (575, dy + 112)], fill=(*pal["ink"], 238), width=10)
    d.line([(365, dy - 58), (595, dy - 58)], fill=(*pal["ink"], 238), width=9)
    # Measured, orderly cascade of water flowing through the sluice opening (节制有度)
    d.rectangle([390, dy + 4, 570, dy + 118], fill=(*pal["paper"], 225))
    for kx in range(398, 566, 12):
        d.line([(kx, dy + 6), (kx + rng.uniform(-3, 3), dy + 116)], fill=(*pal["wash1"], 185), width=3)
    # Gentle white foam arcs at weir base
    for fx in range(395, 570, 26):
        d.arc([fx - 14, dy + 106, fx + 14, dy + 128], 180, 360, fill=(*pal["paper"], 230), width=3)

    # Tall crisp jointed bamboo stalks (竹节) framing the right bank & lower left
    for bx, bh, lean in [(755, 760, -28), (805, 820, -22), (845, 680, -18), (155, 520, 26)]:
        draw_bamboo_stalk(d, bx, IY1 - 12, bh, lean, pal["ink"], pal["wash2"], rng, thickness=12)

    return Image.alpha_composite(img, ov)


SCENES = {
    "gua-02": scene_gua_02_kun,
    "gua-05": scene_gua_05_xu,
    "gua-06": scene_gua_06_song,
    "gua-09": scene_gua_09_xiaoxu,
    "gua-14": scene_gua_14_dayou,
    "gua-15": scene_gua_15_qian,
    "gua-18": scene_gua_18_gu,
    "gua-20": scene_gua_20_guan,
    "gua-21": scene_gua_21_shike,
    "gua-23": scene_gua_23_bo,
    "gua-25": scene_gua_25_wuwang,
    "gua-28": scene_gua_28_daguo,
    "gua-31": scene_gua_31_xian,
    "gua-36": scene_gua_36_mingyi,
    "gua-37": scene_gua_37_jiaren,
    "gua-41": scene_gua_41_sun,
    "gua-42": scene_gua_42_yi,
    "gua-45": scene_gua_45_cui,
    "gua-48": scene_gua_48_jing,
    "gua-52": scene_gua_52_gen,
    "gua-53": scene_gua_53_jian,
    "gua-60": scene_gua_60_jie,
}


# ---------------------------------------------------------------------------
# Rendering, Size-Guarded WebP Export & Manifest Generation
# ---------------------------------------------------------------------------

def render_card(entry):
    cid, name, label, upper, lower, side, pal_key = entry
    pal = PALETTES[pal_key]
    seed = int(cid.split("-")[1]) * 1009 + 773
    rng = random.Random(seed)

    base_paper = make_mulberry_paper(pal["paper"], seed)
    scene_img = SCENES[cid](base_paper.copy(), pal, rng)
    composed = clip_to_inner_frame(base_paper, scene_img)
    composed = draw_woodblock_frame(composed, pal, rng)
    composed = draw_cartouche(composed, name, label, upper, lower, side, pal, rng)

    # Subtle archival contrast polish before 2x LANCZOS downsample
    rgb = composed.convert("RGB")
    rgb = ImageEnhance.Contrast(rgb).enhance(1.06)
    out = rgb.resize((OUT_W, OUT_H), Image.Resampling.LANCZOS)

    out_path = IMG_DIR / f"{cid}.webp"
    # Adaptive WebP quality so every plate stays crisp and strictly under 55 KB
    for q in (88, 84, 80, 76, 72):
        out.save(out_path, "WEBP", quality=q, method=6)
        if out_path.stat().st_size <= 54 * 1024:
            break

    return out_path, out_path.stat().st_size


def emit_fix_manifest():
    manifest = {}
    for cid, name, label, upper, lower, _, _ in sorted(TARGETS, key=lambda x: x[0]):
        manifest[cid] = {
            "v": 4,
            "file": f"img/cards/{cid}.webp",
            "title": f"《周易》{name}卦（{label}）明清木刻山水版画",
            "license": "CC BY-SA 4.0 (Original Project Plate)",
            "artist": "MysteryGacha Archival Plate Studio",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
        }
    FIX_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    FIX_MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {FIX_MANIFEST_PATH} ({len(manifest)} entries, v=4)")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", default="", help="Comma-separated subset of card IDs to render")
    parser.add_argument("--skip-manifest", action="store_true", help="Do not write batch-11.json")
    args = parser.parse_args()

    verify_against_source()
    only = {s.strip() for s in args.only.split(",") if s.strip()}
    targets = [t for t in TARGETS if not only or t[0] in only]

    for entry in targets:
        out_path, sz = render_card(entry)
        print(f"  {entry[0]} ({entry[1]:2s} · {entry[2]}) -> {out_path.name} ({sz/1024:.1f} KB)")

    if not only and not args.skip_manifest:
        emit_fix_manifest()


if __name__ == "__main__":
    main()
