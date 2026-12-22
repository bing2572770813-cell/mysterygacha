#!/usr/bin/env python3
"""
Art Fix Batch 5 — Song/Ming Woodblock Shan-Shui & Classical Yijing Plate Generator
Replaces the 22 critical hexagram plates in set-hexagrams with bespoke 480x640 WebP
woodblock & ink-wash (shuimo) engravings, and emits tools/fix-manifests/batch-05.json.
"""

import json
import math
import os
import random
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps, ImageStat

ROOT = Path(__file__).resolve().parent.parent
IMG_DIR = ROOT / "img" / "cards"
FIX_MANIFEST_PATH = ROOT / "tools" / "fix-manifests" / "batch-05.json"
HEX_SRC_PATH = ROOT / "tools" / "src" / "hexagrams.json"

# Supersampled canvas (2x -> downsampled with LANCZOS to 480x640)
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

# 22 Target Hexagrams: (id, name, full_label, upper, lower, cartouche_side, palette_key)
TARGETS = [
    ("gua-03", "屯",   "水雷屯",   "坎", "震", "right", "rain_slate"),
    ("gua-07", "师",   "地水师",   "坤", "坎", "right", "earth_ochre"),
    ("gua-12", "否",   "天地否",   "乾", "坤", "left",  "mist_void"),
    ("gua-16", "豫",   "雷地豫",   "震", "坤", "left",  "bronze_gold"),
    ("gua-19", "临",   "地泽临",   "坤", "兑", "right", "autumn_ochre"),
    ("gua-26", "大畜", "山天大畜", "艮", "乾", "left",  "pine_slate"),
    ("gua-32", "恒",   "雷风恒",   "震", "巽", "right", "storm_ink"),
    ("gua-34", "大壮", "雷天大壮", "震", "乾", "left",  "cliff_ochre"),
    ("gua-35", "晋",   "火地晋",   "离", "坤", "left",  "dawn_cinnabar"),
    ("gua-38", "睽",   "火泽睽",   "离", "兑", "right", "dusk_lantern"),
    ("gua-40", "解",   "雷水解",   "震", "坎", "left",  "thaw_indigo"),
    ("gua-43", "夬",   "泽天夬",   "兑", "乾", "right", "cascade_blue"),
    ("gua-46", "升",   "地风升",   "坤", "巽", "right", "bamboo_jade"),
    ("gua-50", "鼎",   "火风鼎",   "离", "巽", "right", "verdigris_ember"),
    ("gua-51", "震",   "震为雷",   "震", "震", "left",  "thunder_ink"),
    ("gua-54", "归妹", "雷泽归妹", "震", "兑", "left",  "palace_lake"),
    ("gua-56", "旅",   "火山旅",   "离", "艮", "left",  "dusk_pass"),
    ("gua-57", "巽",   "巽为风",   "巽", "巽", "right", "reed_celadon"),
    ("gua-58", "兑",   "兑为泽",   "兑", "兑", "left",  "lotus_jade"),
    ("gua-61", "中孚", "风泽中孚", "巽", "兑", "right", "carp_pool"),
    ("gua-63", "既济", "水火既济", "坎", "离", "left",  "alchemy_warm"),
    ("gua-64", "未济", "火水未济", "离", "坎", "right", "winter_dusk"),
]

PALETTES = {
    "rain_slate":      {"paper": (235, 226, 206), "wash1": (74, 92, 104),  "wash2": (96, 112, 92),  "accent": (158, 62, 46),  "ink": (30, 27, 24)},
    "earth_ochre":     {"paper": (238, 226, 200), "wash1": (132, 102, 70), "wash2": (78, 96, 104),  "accent": (166, 56, 42),  "ink": (32, 26, 22)},
    "mist_void":       {"paper": (236, 229, 214), "wash1": (88, 96, 106),  "wash2": (124, 108, 88), "accent": (154, 58, 46),  "ink": (28, 26, 24)},
    "bronze_gold":     {"paper": (240, 228, 200), "wash1": (144, 112, 64), "wash2": (76, 102, 90),  "accent": (172, 64, 42),  "ink": (30, 24, 20)},
    "autumn_ochre":    {"paper": (240, 228, 204), "wash1": (152, 106, 62), "wash2": (76, 98, 106),  "accent": (168, 60, 42),  "ink": (32, 26, 22)},
    "pine_slate":      {"paper": (234, 226, 208), "wash1": (68, 86, 94),   "wash2": (72, 98, 82),   "accent": (162, 56, 44),  "ink": (26, 24, 22)},
    "storm_ink":       {"paper": (232, 224, 206), "wash1": (64, 78, 88),   "wash2": (82, 96, 86),   "accent": (158, 54, 42),  "ink": (24, 22, 20)},
    "cliff_ochre":     {"paper": (238, 226, 202), "wash1": (118, 92, 68),  "wash2": (68, 82, 96),   "accent": (168, 58, 40),  "ink": (28, 24, 20)},
    "dawn_cinnabar":   {"paper": (242, 230, 204), "wash1": (176, 92, 62),  "wash2": (126, 96, 74),  "accent": (182, 56, 38),  "ink": (32, 25, 22)},
    "dusk_lantern":    {"paper": (236, 224, 202), "wash1": (74, 88, 104),  "wash2": (164, 98, 56),  "accent": (186, 68, 38),  "ink": (28, 24, 22)},
    "thaw_indigo":     {"paper": (234, 228, 214), "wash1": (68, 94, 112),  "wash2": (96, 110, 116), "accent": (156, 56, 44),  "ink": (26, 26, 28)},
    "cascade_blue":    {"paper": (235, 228, 212), "wash1": (62, 90, 108),  "wash2": (106, 96, 82),  "accent": (160, 56, 44),  "ink": (26, 25, 24)},
    "bamboo_jade":     {"paper": (236, 230, 212), "wash1": (68, 104, 86),  "wash2": (104, 114, 92), "accent": (162, 54, 44),  "ink": (26, 28, 24)},
    "verdigris_ember": {"paper": (238, 226, 202), "wash1": (66, 104, 94),  "wash2": (152, 94, 52),  "accent": (182, 58, 36),  "ink": (28, 24, 20)},
    "thunder_ink":     {"paper": (233, 224, 204), "wash1": (62, 72, 86),   "wash2": (132, 92, 58),  "accent": (172, 54, 38),  "ink": (24, 22, 22)},
    "palace_lake":     {"paper": (238, 227, 204), "wash1": (72, 94, 108),  "wash2": (156, 94, 60),  "accent": (176, 58, 40),  "ink": (28, 24, 22)},
    "dusk_pass":       {"paper": (234, 222, 200), "wash1": (72, 80, 96),   "wash2": (158, 96, 52),  "accent": (188, 72, 36),  "ink": (24, 22, 22)},
    "reed_celadon":    {"paper": (236, 229, 210), "wash1": (76, 102, 94),  "wash2": (118, 106, 82), "accent": (158, 56, 44),  "ink": (28, 27, 24)},
    "lotus_jade":      {"paper": (237, 230, 212), "wash1": (68, 102, 94),  "wash2": (146, 92, 82),  "accent": (168, 58, 50),  "ink": (28, 26, 24)},
    "carp_pool":       {"paper": (235, 228, 212), "wash1": (66, 96, 104),  "wash2": (76, 108, 88),  "accent": (178, 62, 42),  "ink": (26, 26, 24)},
    "alchemy_warm":    {"paper": (238, 226, 200), "wash1": (70, 96, 102),  "wash2": (158, 92, 52),  "accent": (180, 56, 36),  "ink": (28, 24, 20)},
    "winter_dusk":     {"paper": (236, 226, 208), "wash1": (74, 88, 104),  "wash2": (158, 92, 58),  "accent": (176, 60, 38),  "ink": (26, 25, 24)},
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
    """Cross-check our trigram definitions against tools/src/hexagrams.json."""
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
# Paper Substrate & Woodblock Frame
# ---------------------------------------------------------------------------

def make_mulberry_paper(base_rgb, seed):
    rng = random.Random(seed)
    img = Image.new("RGBA", (W, H), (*base_rgb, 255))

    # 1. Subtle warm/cool tea-wash mottling (low-freq clouds)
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

    # 4. Fine organic paper grain (C-speed random bytes)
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
    """Hand-carved woodblock line with subtle organic micro-variation."""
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

    # Outer thick rule
    for (a, b) in [
        ((BX0, BY0), (BX1, BY0)), ((BX1, BY0), (BX1, BY1)),
        ((BX1, BY1), (BX0, BY1)), ((BX0, BY1), (BX0, BY0)),
    ]:
        jitter_line(d, a[0], a[1], b[0], b[1], ink, width=7, rng=rng, segs=36, amp=0.9)

    # Inner thin rule
    for (a, b) in [
        ((IX0, IY0), (IX1, IY0)), ((IX1, IY0), (IX1, IY1)),
        ((IX1, IY1), (IX0, IY1)), ((IX0, IY1), (IX0, IY0)),
    ]:
        jitter_line(d, a[0], a[1], b[0], b[1], ink_soft, width=2, rng=rng, segs=36, amp=0.7)

    # Corner huiwen (key-fret) ornaments inside the double border corners
    cs = 30
    for (cx, cy, sx, sy) in [
        (IX0, IY0, 1, 1),
        (IX1, IY0, -1, 1),
        (IX0, IY1, 1, -1),
        (IX1, IY1, -1, -1),
    ]:
        pts = [
            (cx, cy + sy * cs),
            (cx + sx * cs, cy + sy * cs),
            (cx + sx * cs, cy),
        ]
        d.line(pts, fill=ink_soft, width=2)
        pts2 = [
            (cx + sx * 10, cy + sy * (cs - 10)),
            (cx + sx * (cs - 10), cy + sy * (cs - 10)),
            (cx + sx * (cs - 10), cy + sy * 10),
        ]
        d.line(pts2, fill=ink_soft, width=2)

    return Image.alpha_composite(img, ov)


def draw_cartouche(img, name, label, upper, lower, side, pal, rng):
    """
    Integrated Ming woodblock cartouche:
    - Subtle paper reserve so the hexagram bars & calligraphy always read cleanly
    - 100% accurate 6-line hexagram bars carved in tapered woodblock ink
    - Weathered vermilion seal stamp (yinzhang) with hexagram name
    - Vertical classical title inscription (e.g. 水雷屯)
    """
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    cw, ch = 152, 342
    if side == "right":
        x0 = IX1 - cw - 24
    else:
        x0 = IX0 + 24
    y0 = IY0 + 24
    x1, y1 = x0 + cw, y0 + ch

    # Soft translucent paper reserve behind cartouche
    paper = pal["paper"]
    d.rounded_rectangle([x0, y0, x1, y1], radius=6, fill=(paper[0], paper[1], paper[2], 212))
    ink = (*pal["ink"], 220)
    ink_thin = (*pal["ink"], 145)
    # Fine double-hairline cartouche frame
    jitter_line(d, x0, y0, x1, y0, ink, width=3, rng=rng, segs=12, amp=0.6)
    jitter_line(d, x1, y0, x1, y1, ink, width=3, rng=rng, segs=18, amp=0.6)
    jitter_line(d, x1, y1, x0, y1, ink, width=3, rng=rng, segs=12, amp=0.6)
    jitter_line(d, x0, y1, x0, y0, ink, width=3, rng=rng, segs=18, amp=0.6)
    d.rectangle([x0 + 6, y0 + 6, x1 - 6, y1 - 6], outline=ink_thin, width=1)

    # 1. Six-line hexagram bars (top = line 6, bottom = line 1)
    lines_b2t = hex_lines(upper, lower)
    lines_t2b = list(reversed(lines_b2t))
    bar_x0 = x0 + 24
    bar_x1 = x1 - 24
    bar_w = bar_x1 - bar_x0
    gap = 20
    bar_h = 11
    start_y = y0 + 24
    for idx, val in enumerate(lines_t2b):
        by = start_y + idx * 19 + (5 if idx >= 3 else 0)  # subtle breath between upper & lower trigram
        if val == 1:
            # Slightly chiseled woodblock yang bar
            poly = [
                (bar_x0 + rng.uniform(-1, 1), by + rng.uniform(-0.6, 0.6)),
                (bar_x1 + rng.uniform(-1, 1), by + rng.uniform(-0.6, 0.6)),
                (bar_x1 - 1 + rng.uniform(-1, 1), by + bar_h + rng.uniform(-0.6, 0.6)),
                (bar_x0 + 1 + rng.uniform(-1, 1), by + bar_h + rng.uniform(-0.6, 0.6)),
            ]
            d.polygon(poly, fill=(*pal["ink"], 238))
        else:
            mid = (bar_x0 + bar_x1) / 2
            lx1 = mid - gap / 2
            rx0 = mid + gap / 2
            for sx0, sx1 in [(bar_x0, lx1), (rx0, bar_x1)]:
                poly = [
                    (sx0 + rng.uniform(-0.8, 0.8), by + rng.uniform(-0.6, 0.6)),
                    (sx1 + rng.uniform(-0.8, 0.8), by + rng.uniform(-0.6, 0.6)),
                    (sx1 - 0.8, by + bar_h + rng.uniform(-0.6, 0.6)),
                    (sx0 + 0.8, by + bar_h + rng.uniform(-0.6, 0.6)),
                ]
                d.polygon(poly, fill=(*pal["ink"], 238))

    # Divider hairline
    div_y = start_y + 128
    jitter_line(d, x0 + 18, div_y, x1 - 18, div_y, ink_thin, width=2, rng=rng, segs=8, amp=0.5)

    # 2. Vertical classical inscription on right column of lower cartouche
    f_vert = get_font(FONT_REG, 24)
    col_x = x1 - 44
    vy = div_y + 16
    step_y = 32 if len(label) <= 4 else 27
    for ch in label:
        d.text((col_x, vy), ch, font=f_vert, fill=(*pal["ink"], 228))
        vy += step_y

    # 3. Vermilion seal stamp (yinzhang) on left of lower cartouche
    seal_x0 = x0 + 20
    seal_y0 = div_y + 34
    seal_s = 70
    vermilion = (168, 46, 36, 228)
    d.rounded_rectangle([seal_x0, seal_y0, seal_x0 + seal_s, seal_y0 + seal_s], radius=5, fill=vermilion)
    d.rounded_rectangle([seal_x0 + 4, seal_y0 + 4, seal_x0 + seal_s - 4, seal_y0 + seal_s - 4],
                        radius=3, outline=(245, 236, 218, 210), width=2)

    if len(name) == 1:
        f_seal = get_font(FONT_BOLD, 42)
        bbox = d.textbbox((0, 0), name, font=f_seal)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        tx = seal_x0 + (seal_s - tw) / 2 - bbox[0]
        ty = seal_y0 + (seal_s - th) / 2 - bbox[1]
        d.text((tx, ty), name, font=f_seal, fill=(246, 238, 222, 245))
    else:
        f_seal = get_font(FONT_BOLD, 25)
        # Classical 2-char seal stacked vertically
        for idx, ch in enumerate(name[:2]):
            bbox = d.textbbox((0, 0), ch, font=f_seal)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
            tx = seal_x0 + (seal_s - tw) / 2 - bbox[0]
            ty = seal_y0 + 7 + idx * 29 + (28 - th) / 2 - bbox[1]
            d.text((tx, ty), ch, font=f_seal, fill=(246, 238, 222, 245))

    # Subtle weathered paper flecks on seal so it feels hand-stamped
    for _ in range(36):
        sx = rng.randint(seal_x0 + 2, seal_x0 + seal_s - 2)
        sy = rng.randint(seal_y0 + 2, seal_y0 + seal_s - 2)
        d.ellipse([sx, sy, sx + rng.randint(1, 3), sy + rng.randint(1, 3)],
                  fill=(paper[0], paper[1], paper[2], rng.randint(55, 110)))

    return Image.alpha_composite(img, ov)


# ---------------------------------------------------------------------------
# Authentic Shuimo & Woodblock Drawing Toolkit
# ---------------------------------------------------------------------------

def add_wash_layer(img, draw_fn, blur=18):
    """Helper to paint translucent ink/mineral washes on a blurred RGBA layer."""
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    draw_fn(d)
    if blur > 0:
        layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img, layer)


def clip_to_inner_frame(base_paper, scene_img):
    """Mask scene artwork cleanly inside the inner woodblock border."""
    mask = Image.new("L", (W, H), 0)
    md = ImageDraw.Draw(mask)
    md.rectangle([IX0 + 2, IY0 + 2, IX1 - 2, IY1 - 2], fill=255)
    return Image.composite(scene_img, base_paper, mask)


def generate_ridge_points(x0, x1, base_y, peaks, rng, step=14):
    """Generate organic mountain ridge silhouette from peak descriptors (x_frac, height, width)."""
    pts = []
    span = x1 - x0
    x = x0
    while x <= x1:
        t = (x - x0) / max(1, span)
        h = 0.0
        for px, ph, pw in peaks:
            d = (t - px) / pw
            h += ph * math.exp(-d * d * 2.2)
        # Craggy multi-octave harmonic detail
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
    """
    Draw a Song/Ming shan-shui mountain range:
    - Translucent ink/mineral wash body
    - Pima-cun (hemp-fiber) & fupi-cun (axe-cut) contour hatching inside the slope
    - Calligraphic ridge crest ink line
    - Diantai moss dots along the crest
    """
    if rng is None:
        rng = random.Random(101)
    poly = ridge_pts + [(ridge_pts[-1][0], bottom_y), (ridge_pts[0][0], bottom_y)]

    # Soft wash base
    def paint_wash(d):
        d.polygon(poly, fill=(*wash_rgb, wash_alpha))
    img = add_wash_layer(img, paint_wash, blur=6)

    # Crisp woodblock hatching & ridge line clipped to mountain polygon
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Shaded right/left slope pima-cun hatching strokes
    n = len(ridge_pts)
    step = max(1, int(2 / max(0.3, hatch_density)))
    for i in range(1, n - 1, step):
        rx, ry = ridge_pts[i]
        slope = ridge_pts[min(n - 1, i + 1)][1] - ridge_pts[max(0, i - 1)][1]
        # More strokes on steeper/shaded facets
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

    # Ridge crest outline (variable-weight calligraphic stroke)
    if outline_w > 0:
        d.line(ridge_pts, fill=(*ink_rgb, min(230, wash_alpha + 65)), width=outline_w, joint="curve")
        # Secondary faint double-stroke on crests
        shifted = [(x, y + 3) for (x, y) in ridge_pts]
        d.line(shifted, fill=(*ink_rgb, min(115, wash_alpha)), width=max(1, outline_w - 1), joint="curve")

    # Diantai (moss dots) clustered near ridge crests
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
    """Soft horizontal atmospheric yunqi mist band separating shan-shui planes."""
    if rng is None:
        rng = random.Random(77)
    def paint(d):
        for i in range(14):
            cx = rng.uniform(IX0 - 60, IX1 + 60)
            cy = y_center + rng.uniform(-height * 0.35, height * 0.35)
            rx = rng.uniform(130, 320)
            ry = rng.uniform(height * 0.25, height * 0.65)
            d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry],
                      fill=(*paper_rgb, rng.randint(int(alpha * 0.55), alpha)))
    return add_wash_layer(img, paint, blur=26)


def draw_scroll_cloud(draw, cx, cy, scale, ink_rgb, wash_rgb=None, alpha=185, flip=1):
    """Classical Ming woodblock xiangyun / ruyi cloud bank with billowing lobes & trailing mist ribbons."""
    s = scale
    # Soft billowing multi-lobe ruyi cloud silhouette
    lobes = [
        (-52 * s * flip, 6 * s, 44 * s, 20 * s),
        (-10 * s * flip, -12 * s, 52 * s, 26 * s),
        (38 * s * flip, -2 * s, 40 * s, 21 * s),
        (6 * s * flip, 12 * s, 68 * s, 18 * s),
    ]
    if wash_rgb:
        for lx, ly, rx, ry in lobes:
            draw.ellipse([cx + lx - rx, cy + ly - ry, cx + lx + rx, cy + ly + ry],
                         fill=(*wash_rgb, int(alpha * 0.34)))

    # Trailing elongated Ming mist-ribbon tails
    for dy, tail_len, w in [(-4 * s, 145 * s, 2), (10 * s, 118 * s, 2), (22 * s, 85 * s, 1)]:
        tpts = []
        for i in range(18):
            u = i / 17.0
            tx = cx + flip * (-tail_len + tail_len * 1.15 * u)
            ty = cy + dy + math.sin(u * math.pi * 1.6) * 7 * s
            tpts.append((tx, ty))
        draw.line(tpts, fill=(*ink_rgb, int(alpha * 0.72)), width=max(1, int(w * s)), joint="curve")

    # Sculpted upper ruyi arcs + inner curl whorls
    for lx, ly, rx, ry in lobes[:3]:
        bbox = [cx + lx - rx, cy + ly - ry, cx + lx + rx, cy + ly + ry]
        draw.arc(bbox, 190, 355, fill=(*ink_rgb, alpha), width=max(2, int(2.6 * s)))
        inner = [cx + lx - rx * 0.72, cy + ly - ry * 0.65, cx + lx + rx * 0.72, cy + ly + ry * 0.65]
        draw.arc(inner, 205, 340, fill=(*ink_rgb, int(alpha * 0.52)), width=1)

    # Fine delicate inner scroll curl at leading head
    cpts = []
    for i in range(16):
        u = i / 15.0
        ang = -math.pi * 0.8 + flip * u * math.pi * 1.85
        rad = 18 * s * (1.0 - 0.65 * u)
        cpts.append((cx + flip * 34 * s + math.cos(ang) * rad, cy + 2 * s + math.sin(ang) * rad * 0.75))
    draw.line(cpts, fill=(*ink_rgb, alpha), width=max(2, int(2.4 * s)), joint="curve")


def draw_water_ripples(img, x0, y0, x1, y1, wash_rgb, ink_rgb, rng, density=1.0, choppy=False):
    """Fine Ming woodblock water hatching (shuiwen) with perspective wave spacing."""
    def paint_water(d):
        d.rectangle([x0, y0, x1, y1], fill=(*wash_rgb, 62))
    img = add_wash_layer(img, paint_water, blur=10)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    y = y0 + 8
    while y < y1 - 4:
        prog = (y - y0) / max(1, (y1 - y0))
        step_y = (8 + prog * 14) / max(0.4, density)
        # Several broken ripple segments across width
        cx = x0 + rng.uniform(0, 35)
        while cx < x1 - 20:
            seg_len = rng.uniform(55, 165) * (0.65 + 0.55 * prog)
            amp = (3.5 + 4.5 * prog) * (1.6 if choppy else 1.0)
            freq = 0.085 if choppy else 0.055
            pts = []
            steps = max(8, int(seg_len / 7))
            for i in range(steps + 1):
                px = cx + (seg_len * i / steps)
                if px > x1:
                    break
                py = y + math.sin(px * freq + y * 0.13) * amp
                pts.append((px, py))
            if len(pts) >= 2:
                a = int((78 + 95 * prog) * rng.uniform(0.65, 1.0))
                d.line(pts, fill=(*ink_rgb, a), width=1 if prog < 0.45 else 2, joint="curve")
            cx += seg_len + rng.uniform(18, 65)
        y += step_y
    return Image.alpha_composite(img, ov)


def draw_gnarled_pine(draw, base_x, base_y, height, lean, ink_rgb, foliage_rgb, rng, scale=1.0):
    """Classical Song/Ming gnarled pine with scaled bark and fanned needle clusters."""
    # Trunk segments
    pts = [(base_x, base_y)]
    cx, cy = base_x, base_y
    segs = 7
    for i in range(1, segs + 1):
        t = i / segs
        cx += lean * (height / segs) + math.sin(t * 4.2) * 18 * scale + rng.uniform(-6, 6)
        cy -= (height / segs)
        pts.append((cx, cy))

    for i in range(len(pts) - 1):
        t = i / (len(pts) - 1)
        w = max(3, int((18 * (1 - 0.65 * t)) * scale))
        draw.line([pts[i], pts[i + 1]], fill=(*ink_rgb, 232), width=w)
        # Pine bark scale ticks
        mx = (pts[i][0] + pts[i + 1][0]) / 2
        my = (pts[i][1] + pts[i + 1][1]) / 2
        draw.arc([mx - w, my - w // 2, mx + w, my + w // 2], 20, 160, fill=(235, 226, 208, 120), width=1)

    # Major reaching boughs + needle fans
    branches = []
    for idx in range(2, len(pts)):
        bx, by = pts[idx]
        side = -1 if (idx % 2 == 0) else 1
        blen = rng.uniform(55, 125) * scale * (1.15 - 0.35 * (idx / len(pts)))
        ex = bx + side * blen
        ey = by + rng.uniform(-22, 16) * scale
        midx = (bx + ex) / 2
        midy = (by + ey) / 2 - rng.uniform(8, 20) * scale
        draw.line([(bx, by), (midx, midy), (ex, ey)], fill=(*ink_rgb, 220), width=max(2, int(6 * scale)), joint="curve")
        branches.append((ex, ey, side))
        branches.append((midx, midy - 6 * scale, side))
    branches.append((pts[-1][0], pts[-1][1], 0))

    # Needle-fan clusters (songzhen)
    for (nx, ny, side) in branches:
        for _ in range(rng.randint(3, 5)):
            fx = nx + rng.uniform(-28, 28) * scale
            fy = ny + rng.uniform(-16, 12) * scale
            fr = rng.uniform(18, 30) * scale
            # Soft foliage wash under needles
            draw.ellipse([fx - fr, fy - fr * 0.55, fx + fr, fy + fr * 0.45],
                         fill=(*foliage_rgb, 95))
            # Radiating calligraphic pine needles (upper semicircle fan)
            for k in range(11):
                ang = math.pi + (k / 10.0) * math.pi
                px2 = fx + math.cos(ang) * fr * rng.uniform(0.8, 1.15)
                py2 = fy + math.sin(ang) * fr * 0.72 * rng.uniform(0.8, 1.15)
                draw.line([(fx, fy), (px2, py2)], fill=(*ink_rgb, rng.randint(170, 235)), width=2)


def draw_bamboo_stalk(draw, x0, y0, height, lean, ink_rgb, leaf_rgb, rng, thickness=8):
    """Segmented ink-wash bamboo culm with nodal rings and pointed calligraphic leaves."""
    segs = rng.randint(5, 8)
    seg_h = height / segs
    cx, cy = x0, y0
    nodes = [(cx, cy)]
    for i in range(segs):
        nx = cx + lean * seg_h * (0.7 + 0.5 * (i / segs))
        ny = cy - seg_h
        w = max(2, int(thickness * (1.0 - 0.45 * (i / segs))))
        draw.line([(cx, cy), (nx, ny)], fill=(*leaf_rgb, 140), width=w + 2)
        draw.line([(cx, cy), (nx, ny)], fill=(*ink_rgb, 215), width=w)
        # Bamboo node ring
        draw.line([(nx - w * 0.9, ny), (nx + w * 0.9, ny)], fill=(*ink_rgb, 240), width=max(2, w // 2))
        nodes.append((nx, ny))
        cx, cy = nx, ny

    # Calligraphic bamboo leaf clusters (ge-zi / jie-zi strokes)
    for idx in range(2, len(nodes)):
        nx, ny = nodes[idx]
        for side in ([-1, 1] if rng.random() < 0.65 else [rng.choice([-1, 1])]):
            twig_x = nx + side * rng.uniform(18, 42)
            twig_y = ny - rng.uniform(8, 26)
            draw.line([(nx, ny), (twig_x, twig_y)], fill=(*ink_rgb, 185), width=2)
            for _ in range(rng.randint(3, 5)):
                ang = math.atan2(rng.uniform(-0.3, 0.9), side * rng.uniform(0.5, 1.2))
                llen = rng.uniform(30, 58)
                lx = twig_x + math.cos(ang) * llen
                ly = twig_y + math.sin(ang) * llen
                mx = (twig_x + lx) / 2 - math.sin(ang) * 5
                my = (twig_y + ly) / 2 + math.cos(ang) * 5
                perp_x = -math.sin(ang) * 4.5
                perp_y = math.cos(ang) * 4.5
                leaf_poly = [
                    (twig_x, twig_y),
                    (mx + perp_x, my + perp_y),
                    (lx, ly),
                    (mx - perp_x, my - perp_y),
                ]
                draw.polygon(leaf_poly, fill=(*leaf_rgb, rng.randint(135, 195)))
                draw.line([(twig_x, twig_y), (lx, ly)], fill=(*ink_rgb, 210), width=2)


def draw_pavilion(draw, cx, base_y, scale, ink_rgb, roof_rgb, lantern_rgb=None):
    """Classical Chinese upturned-eave woodblock pavilion (ting) with optional lantern glow."""
    s = scale
    # Stone terrace platform
    pw, ph = 110 * s, 20 * s
    draw.rectangle([cx - pw / 2, base_y - ph, cx + pw / 2, base_y],
                   fill=(*roof_rgb, 115), outline=(*ink_rgb, 225), width=2)
    # Stone course lines
    draw.line([(cx - pw / 2, base_y - ph / 2), (cx + pw / 2, base_y - ph / 2)], fill=(*ink_rgb, 145), width=1)

    # Pillars & lattice balustrade
    col_top = base_y - ph - 66 * s
    col_bot = base_y - ph
    for frac in (-0.36, -0.14, 0.14, 0.36):
        px = cx + frac * pw
        draw.line([(px, col_bot), (px, col_top)], fill=(*ink_rgb, 235), width=max(2, int(4.5 * s)))
    # Railing
    rail_y = col_bot - 18 * s
    draw.line([(cx - pw * 0.42, rail_y), (cx + pw * 0.42, rail_y)], fill=(*ink_rgb, 210), width=2)
    for k in range(-4, 5):
        rx = cx + k * pw * 0.095
        draw.line([(rx, rail_y), (rx, col_bot)], fill=(*ink_rgb, 160), width=1)

    # Optional glowing lantern under eaves
    if lantern_rgb:
        ly = col_top + 18 * s
        draw.ellipse([cx - 16 * s, ly - 16 * s, cx + 16 * s, ly + 16 * s], fill=(*lantern_rgb, 105))
        draw.rounded_rectangle([cx - 7 * s, ly - 10 * s, cx + 7 * s, ly + 10 * s], radius=3,
                               fill=(*lantern_rgb, 235), outline=(*ink_rgb, 220), width=2)
        draw.line([(cx, col_top), (cx, ly - 10 * s)], fill=(*ink_rgb, 210), width=2)

    # Double-tier upturned eaves (feiyan)
    for tier, (ty, rw, rh) in enumerate([
        (col_top, 148 * s, 34 * s),
        (col_top - 32 * s, 96 * s, 32 * s),
    ]):
        # Swept concave roof curve
        pts = [
            (cx - rw * 0.56, ty - 6 * s),   # upturned left eave tip
            (cx - rw * 0.40, ty + 4 * s),
            (cx + rw * 0.40, ty + 4 * s),
            (cx + rw * 0.56, ty - 6 * s),   # upturned right eave tip
            (cx + rw * 0.24, ty - rh),
            (cx, ty - rh - 10 * s),
            (cx - rw * 0.24, ty - rh),
        ]
        draw.polygon(pts, fill=(*roof_rgb, 175), outline=(*ink_rgb, 240))
        # Fine roof tile ribs
        for k in range(-6, 7):
            tx0 = cx + k * (rw * 0.065)
            tx1 = cx + k * (rw * 0.032)
            draw.line([(tx0, ty + 2 * s), (tx1, ty - rh + 2 * s)], fill=(*ink_rgb, 145), width=1)
    # Top finial spire
    top_y = col_top - 74 * s
    draw.line([(cx, top_y), (cx, top_y - 16 * s)], fill=(*ink_rgb, 235), width=max(2, int(3 * s)))
    draw.ellipse([cx - 4 * s, top_y - 12 * s, cx + 4 * s, top_y - 4 * s], fill=(*ink_rgb, 235))


def draw_willow_tree(draw, base_x, base_y, scale, ink_rgb, leaf_rgb, rng, lean=1):
    """Graceful ink-wash weeping willow with cascading fine fronds."""
    s = scale
    trunk = [
        (base_x, base_y),
        (base_x + lean * 24 * s, base_y - 55 * s),
        (base_x + lean * 58 * s, base_y - 115 * s),
        (base_x + lean * 82 * s, base_y - 150 * s),
    ]
    for i in range(len(trunk) - 1):
        draw.line([trunk[i], trunk[i + 1]], fill=(*ink_rgb, 230), width=max(3, int((15 - i * 4) * s)))
    # Hanging willow fronds
    anchors = [
        (base_x + lean * 35 * s, base_y - 115 * s),
        (base_x + lean * 68 * s, base_y - 145 * s),
        (base_x + lean * 105 * s, base_y - 138 * s),
        (base_x + lean * 135 * s, base_y - 122 * s),
        (base_x + lean * 10 * s, base_y - 128 * s),
    ]
    for (ax, ay) in anchors:
        draw.line([trunk[-2], (ax, ay)], fill=(*ink_rgb, 195), width=max(2, int(4 * s)))
        for _ in range(rng.randint(5, 8)):
            fx = ax + rng.uniform(-22, 22) * s
            fy = ay + rng.uniform(-8, 8) * s
            flen = rng.uniform(75, 165) * s
            sway = rng.uniform(14, 34) * s * lean
            fpts = []
            for k in range(10):
                u = k / 9.0
                px = fx + sway * (u ** 1.5) + math.sin(u * 3.0) * 4 * s
                py = fy + flen * u
                fpts.append((px, py))
            draw.line(fpts, fill=(*leaf_rgb, rng.randint(120, 175)), width=2)
            # Tiny willow leaf ticks along frond
            for k in range(2, 9):
                px, py = fpts[k]
                draw.line([(px, py), (px + lean * 6 * s, py + 7 * s)], fill=(*ink_rgb, 160), width=1)


def draw_stone_bridge(draw, x0, x1, deck_y, arch_h, ink_rgb, stone_rgb):
    """Carved stone arched garden bridge with voussoirs and balustrade posts."""
    cx = (x0 + x1) / 2
    span = x1 - x0
    # Bridge body polygon with semicircular arch cut
    top_pts = []
    for i in range(21):
        t = i / 20.0
        px = x0 + span * t
        py = deck_y - math.sin(t * math.pi) * (arch_h * 0.55)
        top_pts.append((px, py))
    bot_pts = []
    for i in range(20, -1, -1):
        t = i / 20.0
        px = x0 + span * t
        if 0.22 <= t <= 0.78:
            u = (t - 0.22) / 0.56
            py = deck_y + 38 - math.sin(u * math.pi) * arch_h
        else:
            py = deck_y + 38
        bot_pts.append((px, py))
    draw.polygon(top_pts + bot_pts, fill=(*stone_rgb, 165), outline=(*ink_rgb, 235))
    # Arch voussoir lines
    for i in range(1, 10):
        u = i / 10.0
        ang = math.pi - u * math.pi
        ax = cx + math.cos(ang) * (span * 0.28)
        ay = deck_y + 38 - math.sin(ang) * arch_h
        bx = cx + math.cos(ang) * (span * 0.28 + 18)
        by = deck_y + 38 - math.sin(ang) * (arch_h + 18)
        draw.line([(ax, ay), (bx, by)], fill=(*ink_rgb, 185), width=2)
    # Balustrade posts & handrail
    rail_pts = [(px, py - 24) for (px, py) in top_pts]
    draw.line(rail_pts, fill=(*ink_rgb, 225), width=3, joint="curve")
    for i in range(0, len(top_pts), 3):
        px, py = top_pts[i]
        draw.line([(px, py), (px, py - 28)], fill=(*ink_rgb, 225), width=3)
        draw.ellipse([px - 4, py - 32, px + 4, py - 24], fill=(*ink_rgb, 230))


def draw_bronze_ding(img, cx, cy, scale, pal, rng, steam=False):
    """
    Museum-grade Shang/Zhou bronze tripod cauldron (ding) with authentic leiwen
    & geometric taotie relief band, upright loop handles (er), cabriole tripod legs,
    verdigris patina wash, and glowing embers below. ZERO cartoon faces!
    """
    s = scale
    ink = pal["ink"]
    bronze_dark = (52, 68, 60)
    bronze_mid = (84, 112, 98)
    bronze_hi = (158, 144, 108)
    ember = pal["accent"]

    # Glowing hearth embers wash underneath
    def paint_embers(d):
        d.ellipse([cx - 140 * s, cy + 165 * s, cx + 140 * s, cy + 245 * s], fill=(*ember, 125))
        d.ellipse([cx - 85 * s, cy + 180 * s, cx + 85 * s, cy + 230 * s], fill=(215, 118, 46, 130))
    img = add_wash_layer(img, paint_embers, blur=24)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Three sculpted tripod legs (left, center-back, right)
    leg_specs = [
        (cx - 82 * s, cy + 78 * s, cx - 102 * s, cy + 205 * s, 26 * s),
        (cx + 82 * s, cy + 78 * s, cx + 102 * s, cy + 205 * s, 26 * s),
        (cx,          cy + 88 * s, cx,           cy + 195 * s, 22 * s),
    ]
    for (lx0, ly0, lx1, ly1, lw) in leg_specs:
        poly = [
            (lx0 - lw * 0.6, ly0),
            (lx0 + lw * 0.6, ly0),
            (lx1 + lw * 0.42, ly1),
            (lx1 - lw * 0.42, ly1),
        ]
        d.polygon(poly, fill=(*bronze_dark, 225), outline=(*ink, 240))
        # Fluted vertical ridge & upper leg collar ring
        d.line([(lx0, ly0 + 8 * s), (lx1, ly1 - 6 * s)], fill=(*bronze_hi, 165), width=2)
        d.line([(lx0 - lw * 0.55, ly0 + 26 * s), (lx0 + lw * 0.55, ly0 + 26 * s)], fill=(*ink, 225), width=3)
        d.line([(lx0 - lw * 0.52, ly0 + 34 * s), (lx0 + lw * 0.52, ly0 + 34 * s)], fill=(*bronze_hi, 170), width=2)

    # Upright loop handles (er) on rim
    for side in (-1, 1):
        hx = cx + side * 112 * s
        hy_bot = cy - 92 * s
        hy_top = cy - 178 * s
        d.rounded_rectangle([hx - 24 * s, hy_top, hx + 24 * s, hy_bot + 14 * s], radius=16,
                            fill=(*bronze_dark, 232), outline=(*ink, 245), width=3)
        d.rounded_rectangle([hx - 11 * s, hy_top + 16 * s, hx + 11 * s, hy_bot + 2 * s], radius=8,
                            fill=(*pal["paper"], 235), outline=(*ink, 225), width=2)

    # Deep hemispherical bronze cauldron belly
    belly_pts = []
    for i in range(37):
        ang = math.pi * (i / 36.0)
        bx = cx - math.cos(ang) * 142 * s
        by = cy - 68 * s + math.sin(ang) * 172 * s
        belly_pts.append((bx, by))
    d.polygon(belly_pts, fill=(*bronze_mid, 230), outline=(*ink, 245))

    # Shading gradient hatching on left/right curves of belly
    for side in (-1, 1):
        for k in range(10):
            u = k / 9.0
            rx = cx + side * (86 + u * 50) * s
            d.arc([cx - 140 * s, cy - 100 * s, cx + 140 * s, cy + 104 * s],
                  10 if side == 1 else 130, 55 if side == 1 else 172,
                  fill=(*ink, 110), width=2)

    # Flared bronze lip rim
    d.rounded_rectangle([cx - 156 * s, cy - 96 * s, cx + 156 * s, cy - 66 * s], radius=7,
                        fill=(*bronze_dark, 240), outline=(*ink, 245), width=3)
    d.line([(cx - 146 * s, cy - 82 * s), (cx + 146 * s, cy - 82 * s)], fill=(*bronze_hi, 175), width=2)

    # Authentic Shang/Zhou decorative frieze band (leiwen thunder-scroll + vertical flanges)
    fy0, fy1 = cy - 58 * s, cy + 6 * s
    d.rectangle([cx - 136 * s, fy0, cx + 136 * s, fy1], fill=(*bronze_dark, 195), outline=(*ink, 240), width=2)
    # Fine horizontal border fillets
    d.line([(cx - 134 * s, fy0 + 7 * s), (cx + 134 * s, fy0 + 7 * s)], fill=(*bronze_hi, 195), width=2)
    d.line([(cx - 134 * s, fy1 - 7 * s), (cx + 134 * s, fy1 - 7 * s)], fill=(*bronze_hi, 195), width=2)

    # Geometric leiwen (squared spiral) & classical bronze fretwork cells (NO smiling mouth or cartoon eyes!)
    cell_w = 34 * s
    for idx in range(-3, 4):
        mx = cx + idx * cell_w
        my = (fy0 + fy1) / 2
        if idx == 0:
            # Central bronze flange ridge (lengji)
            d.rectangle([mx - 5 * s, fy0 - 4 * s, mx + 5 * s, fy1 + 4 * s],
                        fill=(*bronze_hi, 225), outline=(*ink, 240), width=2)
        else:
            # Interlocking squared thunder-scroll (huiwen / leiwen)
            hw, hh = cell_w * 0.38, (fy1 - fy0) * 0.32
            sq = [
                (mx - hw, my + hh), (mx - hw, my - hh), (mx + hw, my - hh),
                (mx + hw, my + hh), (mx - hw * 0.45, my + hh), (mx - hw * 0.45, my - hh * 0.45),
                (mx + hw * 0.45, my - hh * 0.45), (mx + hw * 0.45, my + hh * 0.35),
            ]
            d.line(sq, fill=(*bronze_hi, 210), width=2)

    # Lower belly hanging cicada-blade (chanwen / jiaoye) triangular lappets
    lappet_y0 = fy1 + 6 * s
    for idx in range(-3, 4):
        lx = cx + idx * 34 * s
        l_bot = lappet_y0 + (54 - abs(idx) * 8) * s
        tri = [(lx - 14 * s, lappet_y0), (lx + 14 * s, lappet_y0), (lx, l_bot)]
        d.polygon(tri, outline=(*ink, 210), fill=(*bronze_dark, 110))
        d.line([(lx, lappet_y0 + 4 * s), (lx, l_bot - 6 * s)], fill=(*bronze_hi, 165), width=2)

    # Sculpted charcoal hearth logs & curling woodblock flame-scrolls (huowen 火纹)
    # Crossed charcoal sticks beneath tripod
    for lx0, ly0, lx1, ly1 in [
        (cx - 88 * s, cy + 216 * s, cx + 68 * s, cy + 206 * s),
        (cx - 64 * s, cy + 204 * s, cx + 92 * s, cy + 218 * s),
    ]:
        d.line([(lx0, ly0), (lx1, ly1)], fill=(*ink, 230), width=max(6, int(10 * s)))
        d.line([(lx0 + 6, ly0 - 2), (lx1 - 6, ly1 - 2)], fill=(*ember, 145), width=2)

    # Organic S-curved woodblock flame tongues curling upward
    for k in range(-3, 4):
        fx = cx + k * 24 * s + rng.uniform(-4, 4)
        fy = cy + 210 * s
        fh = rng.uniform(46, 84) * s * (1.18 - abs(k) * 0.14)
        lean = -k * 6 * s + rng.uniform(-8, 8) * s
        left_c, right_c = [], []
        for j in range(9):
            u = j / 8.0
            sway = math.sin(u * math.pi * 1.45) * (10 * s) + lean * (u ** 1.3)
            hw = (11 * s) * (1.0 - u) ** 0.78
            py = fy - fh * u
            left_c.append((fx + sway - hw, py))
            right_c.append((fx + sway + hw, py))
        fpoly = left_c + list(reversed(right_c))
        d.polygon(fpoly, fill=(*ember, rng.randint(155, 212)), outline=(*ink, 200))
        # Inner golden-ochre flame core curl
        core = [(fx + math.sin((j / 6.0) * math.pi * 1.4) * 7 * s + lean * ((j / 6.0) ** 1.3),
                 fy - fh * 0.68 * (j / 6.0)) for j in range(7)]
        d.line(core, fill=(238, 188, 108, 195), width=2, joint="curve")

    # Optional rising aromatic steam / incense curls
    if steam:
        for sx_off in (-52, 0, 52):
            spts = []
            for k in range(22):
                u = k / 21.0
                sx = cx + sx_off * s + math.sin(u * math.pi * 2.4 + sx_off) * (22 * s * (0.4 + u))
                sy = cy - 102 * s - u * 235 * s
                spts.append((sx, sy))
            d.line(spts, fill=(*ink, 115), width=3, joint="curve")
            spts2 = [(x + 8 * s, y - 6 * s) for (x, y) in spts]
            d.line(spts2, fill=(*pal["wash1"], 110), width=2, joint="curve")

    return Image.alpha_composite(img, ov)


# ---------------------------------------------------------------------------
# 22 Bespoke Plate Scenes
# ---------------------------------------------------------------------------

def scene_gua_03(img, pal, rng):
    """gua-03 屯 (Water over Thunder): Germinating fern/bamboo shoots breaking dark craggy rock beneath swirling ink rain-clouds."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Heavy swirling storm-cloud washes at top
    def sky_wash(d):
        d.rectangle([IX0, IY0, IX1, IY0 + 360], fill=(*w1, 68))
    img = add_wash_layer(img, sky_wash, blur=24)

    # Distant misty ridge
    r_far = generate_ridge_points(IX0, IX1, 620, [(0.22, 175, 0.24), (0.65, 130, 0.28)], rng)
    img = draw_mountain_layer(img, r_far, 780, w1, 78, ink, hatch_density=0.5, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 635, 110, pal["paper"], alpha=165, rng=rng)

    # Swirling ink rain-clouds + diagonal woodblock rain shafts
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for cx, cy, sc, fl in [(250, 210, 1.35, 1), (455, 270, 1.15, -1), (340, 355, 0.95, 1), (185, 315, 0.85, -1)]:
        draw_scroll_cloud(d, cx, cy, sc, ink, wash_rgb=w1, alpha=195, flip=fl)
    # Fine slanting ink-rain strokes
    for _ in range(110):
        rx = rng.uniform(IX0 + 20, IX1 - 20)
        ry = rng.uniform(210, 620)
        rlen = rng.uniform(45, 125)
        d.line([(rx, ry), (rx - rlen * 0.24, ry + rlen)], fill=(*ink, rng.randint(48, 108)), width=1)
    img = Image.alpha_composite(img, ov)

    # Dark craggy foreground cleft rock massif
    r_left = generate_ridge_points(IX0, 500, 960, [(0.22, 230, 0.35), (0.72, 165, 0.30)], rng)
    img = draw_mountain_layer(img, r_left, IY1, ink, 155, ink, hatch_density=1.4, moss_dots=True, outline_w=4, rng=rng)
    r_right = generate_ridge_points(465, IX1, 980, [(0.35, 190, 0.32), (0.82, 240, 0.34)], rng)
    img = draw_mountain_layer(img, r_right, IY1, ink, 148, ink, hatch_density=1.4, moss_dots=True, outline_w=4, rng=rng)

    # Luminous cleft & vigorous germinating fern/bamboo shoots breaking through rock
    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)
    # Jagged cleft fissure
    fissure = [(472, 810), (458, 910), (492, 1015), (465, 1135), (480, IY1)]
    d2.line(fissure, fill=(*pal["paper"], 210), width=14, joint="curve")
    d2.line(fissure, fill=(*ink, 210), width=3, joint="curve")

    # Hero bamboo shoots & unfurling fern fiddleheads emerging from cleft
    for sx, sy, sh, lean in [(468, 935, 290, -0.08), (506, 955, 230, 0.14), (425, 975, 185, -0.18)]:
        # Sheathed conical bamboo shoot base
        sheath = [(sx - 18, sy + 20), (sx + 18, sy + 20), (sx + lean * sh * 0.45, sy - sh * 0.42)]
        d2.polygon(sheath, fill=(*w2, 195), outline=(*ink, 235))
        draw_bamboo_stalk(d2, sx, sy, sh, lean, ink, w2, rng, thickness=7)

    # Unfurling fern fiddlehead spirals flanking the shoots
    for fx, fy, dir_x, fsc in [(390, 910, -1, 1.1), (562, 930, 1, 1.0), (528, 865, 1, 0.78)]:
        pts = []
        for k in range(26):
            t = k / 25.0
            if t < 0.6:
                u = t / 0.6
                px = fx + dir_x * (18 * fsc * u)
                py = fy - 115 * fsc * u
            else:
                u = (t - 0.6) / 0.4
                ang = -math.pi / 2 + dir_x * u * math.pi * 2.1
                rad = 26 * fsc * (1.0 - 0.62 * u)
                px = fx + dir_x * 40 * fsc + math.cos(ang) * rad
                py = fy - 115 * fsc + math.sin(ang) * rad
            pts.append((px, py))
        d2.line(pts, fill=(*w2, 195), width=6, joint="curve")
        d2.line(pts, fill=(*ink, 230), width=3, joint="curve")

    return Image.alpha_composite(img, ov2)


def scene_gua_07(img, pal, rng):
    """gua-07 师 (Earth over Water): Classical Ming woodblock encampment banner & disciplined river-valley terrain."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Layered earth-ochre mountain valley walls flanking a strategic river
    r_far = generate_ridge_points(IX0, IX1, 510, [(0.18, 170, 0.22), (0.52, 110, 0.25), (0.84, 155, 0.22)], rng)
    img = draw_mountain_layer(img, r_far, 680, w1, 88, ink, hatch_density=0.65, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 540, 85, pal["paper"], alpha=155, rng=rng)

    # Winding strategic valley river
    img = draw_water_ripples(img, IX0, 590, IX1, 980, w2, ink, rng, density=1.1)

    # Left bank disciplined fortified earthwork / river bluff
    r_bank_l = generate_ridge_points(IX0, 620, 825, [(0.25, 175, 0.34), (0.65, 95, 0.32)], rng)
    img = draw_mountain_layer(img, r_bank_l, IY1, w1, 145, ink, hatch_density=1.25, moss_dots=True, outline_w=4, rng=rng)

    # Right foreground rocky bank
    r_bank_r = generate_ridge_points(560, IX1, 1020, [(0.65, 165, 0.42)], rng)
    img = draw_mountain_layer(img, r_bank_r, IY1, w1, 130, ink, hatch_density=1.15, moss_dots=True, outline_w=3, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Disciplined Ming timber palisade & command tents along the river bluff
    for tx, ty, sc in [(165, 765, 0.85), (275, 785, 0.92), (385, 815, 0.80)]:
        # Classical peaked military tent (zhangpeng)
        tw, th = 78 * sc, 56 * sc
        d.polygon([(tx - tw / 2, ty), (tx, ty - th), (tx + tw / 2, ty)],
                  fill=(*pal["paper"], 220), outline=(*ink, 230))
        d.polygon([(tx - tw * 0.46, ty), (tx - tw * 0.46, ty + 24 * sc),
                   (tx + tw * 0.46, ty + 24 * sc), (tx + tw * 0.46, ty)],
                  fill=(*w1, 125), outline=(*ink, 225))
        d.line([(tx, ty - th), (tx, ty + 24 * sc)], fill=(*ink, 175), width=2)

    # Disciplined palisade stakes along river edge
    for px in range(110, 520, 18):
        py = 835 + int(math.sin(px * 0.012) * 18) + int((px - 110) * 0.12)
        d.line([(px, py + 32), (px, py - 14)], fill=(*ink, 225), width=3)
    d.line([(110, 845), (520, 895)], fill=(*ink, 215), width=3)

    # Hero Classical Ming Command Standard (Shuai-qi 帅旗) with serrated flame-edge streamers
    pole_x, pole_bot, pole_top = 310, 920, 290
    d.line([(pole_x, pole_bot), (pole_x, pole_top)], fill=(*ink, 245), width=6)
    # Spear-tip finial & silk tassel
    d.polygon([(pole_x, pole_top - 32), (pole_x - 10, pole_top), (pole_x + 10, pole_top)], fill=(*ink, 245))
    d.line([(pole_x, pole_top + 6), (pole_x - 24, pole_top + 42)], fill=(*acc, 215), width=4)

    # Flowing rectangular silk banner with serrated flame border & inscribed '师'
    bpts = [
        (pole_x + 4, pole_top + 22),
        (pole_x + 125, pole_top + 38),
        (pole_x + 255, pole_top + 16),
        (pole_x + 242, pole_top + 195),
        (pole_x + 122, pole_top + 215),
        (pole_x + 4, pole_top + 192),
    ]
    d.polygon(bpts, fill=(*pal["paper"], 235), outline=(*ink, 240))
    # Serrated cinnabar flame-border ribbons along right & bottom edges
    for i in range(6):
        sy = pole_top + 24 + i * 28
        d.polygon([(pole_x + 246, sy), (pole_x + 286, sy + 10), (pole_x + 244, sy + 24)],
                  fill=(*acc, 210), outline=(*ink, 190))
    # Inner decorative frame & calligraphic emblem '师'
    d.line([(pole_x + 22, pole_top + 44), (pole_x + 230, pole_top + 40),
            (pole_x + 222, pole_top + 178), (pole_x + 22, pole_top + 174), (pole_x + 22, pole_top + 44)],
           fill=(*acc, 195), width=3)
    f_flag = get_font(FONT_BOLD, 86)
    d.text((pole_x + 76, pole_top + 62), "师", font=f_flag, fill=(*ink, 238))

    # Distant disciplined spear-tips along the ridge line
    for sx in range(590, 830, 14):
        sy = 980 - int(math.sin((sx - 560) * 0.012) * 75)
        d.line([(sx, sy + 18), (sx - 4, sy - 38)], fill=(*ink, 175), width=2)

    return Image.alpha_composite(img, ov)


def scene_gua_12(img, pal, rng):
    """gua-12 否 (Heaven over Earth): Parted upper celestial clouds and lower barren earth strata separated by misty chasm."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Upper celestial vault wash (ascending, aloof)
    def top_wash(d):
        d.rectangle([IX0, IY0, IX1, 520], fill=(*w1, 82))
        d.ellipse([260, 110, 880, 440], fill=(*w1, 55))
    img = add_wash_layer(img, top_wash, blur=26)

    # Intricate upper celestial scroll-clouds & ascending ink-wash hatching
    ov_top = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dt = ImageDraw.Draw(ov_top)
    # Fine celestial cross-hatching sky strata
    for y in range(IY0 + 18, 440, 11):
        a = int(68 * (1.0 - (y - IY0) / 400.0))
        jitter_line(dt, IX0 + 220, y, IX1 - 24, y + math.sin(y * 0.05) * 6, (*ink, a), width=1, rng=rng, segs=14, amp=0.8)
    for cx, cy, sc, fl in [(530, 210, 1.45, 1), (730, 265, 1.25, -1), (420, 355, 1.15, 1),
                           (640, 395, 1.30, -1), (785, 165, 0.95, 1), (320, 455, 0.95, -1)]:
        draw_scroll_cloud(dt, cx, cy, sc, ink, wash_rgb=w1, alpha=205, flip=fl)
    img = Image.alpha_composite(img, ov_top)

    # Central parted misty chasm (luminous emptiness with delicate drifting mist wisps)
    img = draw_mist_band(img, 600, 185, pal["paper"], alpha=205, rng=rng)
    ov_mid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dm = ImageDraw.Draw(ov_mid)
    for y in range(525, 700, 22):
        pts = [(x, y + math.sin(x * 0.018 + y) * 8) for x in range(IX0 + 30, IX1 - 30, 20)]
        dm.line(pts, fill=(*ink, 36), width=1, joint="curve")
    img = Image.alpha_composite(img, ov_mid)

    # Lower barren cracked earth strata & dry eroded cliffs (descending, heavy)
    r_mid = generate_ridge_points(IX0, IX1, 825, [(0.16, 125, 0.20), (0.82, 145, 0.24)], rng)
    img = draw_mountain_layer(img, r_mid, 1020, w2, 118, ink, hatch_density=1.15, moss_dots=False, outline_w=3, rng=rng)

    r_fg = generate_ridge_points(IX0, IX1, 1045, [(0.22, 130, 0.26), (0.55, 75, 0.22), (0.84, 155, 0.24)], rng)
    img = draw_mountain_layer(img, r_fg, IY1, w2, 155, ink, hatch_density=1.45, moss_dots=False, outline_w=4, rng=rng)

    # Sedimentary strata & withered winter tree gripping dry cliff
    ov_bot = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    db = ImageDraw.Draw(ov_bot)
    for sy in (940, 1005, 1075, 1145):
        pts = [(x, sy + math.sin(x * 0.014 + sy) * 14) for x in range(IX0 + 10, IX1 - 10, 22)]
        db.line(pts, fill=(*ink, 145), width=2, joint="curve")
    # Barren gnarled winter mulberry branch (referencing '系于苞桑')
    bx, by = 710, 925
    db.line([(bx, by + 55), (bx - 22, by - 25), (bx - 68, by - 78)], fill=(*ink, 235), width=7, joint="curve")
    db.line([(bx - 22, by - 25), (bx + 36, by - 68)], fill=(*ink, 220), width=5)
    db.line([(bx - 52, by - 60), (bx - 105, by - 88)], fill=(*ink, 200), width=3)
    db.line([(bx + 18, by - 52), (bx + 62, by - 98)], fill=(*ink, 190), width=3)
    return Image.alpha_composite(img, ov_bot)


def scene_gua_16(img, pal, rng):
    """gua-16 豫 (Thunder over Earth): Festive antique bronze chimes/bells (bianzhong) resounding over terraced hills with thunder-scroll clouds."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Terraced hills in lower half
    r_far = generate_ridge_points(IX0, IX1, 790, [(0.20, 140, 0.25), (0.58, 120, 0.28), (0.86, 150, 0.22)], rng)
    img = draw_mountain_layer(img, r_far, 980, w1, 88, ink, hatch_density=0.7, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 835, 85, pal["paper"], alpha=145, rng=rng)

    r_near = generate_ridge_points(IX0, IX1, 1020, [(0.15, 115, 0.26), (0.78, 130, 0.30)], rng)
    img = draw_mountain_layer(img, r_near, IY1, w1, 135, ink, hatch_density=1.1, moss_dots=True, outline_w=3, rng=rng)

    # Engraved thunder-scroll clouds in upper right & left sky
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for cx, cy, sc, fl in [(680, 195, 1.35, -1), (480, 245, 1.05, 1), (760, 325, 1.0, -1)]:
        draw_scroll_cloud(d, cx, cy, sc, ink, wash_rgb=w1, alpha=185, flip=fl)

    # Hero Antique Zhou Bronze Chime Rack (Bianzhong 编钟) on carved terrace
    rx0, rx1 = 235, 825
    top_beam_y = 435
    mid_beam_y = 600
    base_y = 925

    # Carved lacquer-and-bronze uprights with dragon-head beam finials
    for px in (rx0 + 42, rx1 - 42):
        d.rectangle([px - 14, top_beam_y - 24, px + 14, base_y], fill=(*w1, 175), outline=(*ink, 240), width=3)
        # Carved pedestal beast-foot base
        d.polygon([(px - 42, base_y + 18), (px - 28, base_y - 18), (px + 28, base_y - 18), (px + 42, base_y + 18)],
                  fill=(*w2, 195), outline=(*ink, 240))
    # Horizontal suspension beams
    for by in (top_beam_y, mid_beam_y):
        d.rectangle([rx0, by - 12, rx1, by + 12], fill=(*acc, 185), outline=(*ink, 240), width=3)
        d.line([(rx0 + 12, by), (rx1 - 12, by)], fill=(238, 224, 192, 185), width=2)

    # Upper tier: 6 smaller bronze bells; Lower tier: 5 grand bronze bells with nipple bosses (mei)
    def draw_bell(cx, ty, bw, bh):
        # Suspension hook
        d.line([(cx, ty + 10), (cx, ty + 32)], fill=(*ink, 235), width=3)
        # Bell body (flared almond-mouth bronze zhong)
        pts = [
            (cx - bw * 0.36, ty + 32),
            (cx + bw * 0.36, ty + 32),
            (cx + bw * 0.50, ty + 32 + bh),
            (cx, ty + 32 + bh - 12),
            (cx - bw * 0.50, ty + 32 + bh),
        ]
        d.polygon(pts, fill=(*w2, 220), outline=(*ink, 242))
        # Bronze boss studs (mei 枚) in 3 rows
        for row in range(3):
            ry = ty + 46 + row * (bh * 0.16)
            for side in (-1, 1):
                for col in range(2):
                    bx = cx + side * (bw * 0.14 + col * bw * 0.13)
                    d.ellipse([bx - 3, ry - 3, bx + 3, ry + 3], fill=(*ink, 225))
        # Central vertical striking panel (zheng)
        d.rectangle([cx - bw * 0.08, ty + 42, cx + bw * 0.08, ty + 32 + bh - 18],
                    outline=(*ink, 190), width=1)

    for i in range(6):
        bx = rx0 + 102 + i * 76
        draw_bell(bx, top_beam_y, 52 + i * 2.5, 92 + i * 3)
    for i in range(5):
        bx = rx0 + 114 + i * 90
        draw_bell(bx, mid_beam_y, 68 + i * 3.5, 132 + i * 4)

    # Subtle resonant acoustic ripple arcs radiating from the bells
    for rad in (260, 310, 360):
        d.arc([530 - rad, 640 - rad * 0.7, 530 + rad, 640 + rad * 0.7], 200, 340,
              fill=(*ink, 72), width=2)

    return Image.alpha_composite(img, ov)


def scene_gua_19(img, pal, rng):
    """gua-19 临 (Earth over Lake): High cliffside pavilion overlooking a serene, finely rippled autumn lake with weeping willows."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Distant low autumn hills across the lake
    r_far = generate_ridge_points(IX0, IX1, 560, [(0.18, 95, 0.24), (0.52, 120, 0.28), (0.82, 85, 0.22)], rng)
    img = draw_mountain_layer(img, r_far, 680, w1, 78, ink, hatch_density=0.55, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 585, 80, pal["paper"], alpha=160, rng=rng)

    # Expansive serene rippled autumn lake in middle & lower-right
    img = draw_water_ripples(img, IX0, 610, IX1, IY1, w2, ink, rng, density=1.15)

    # High towering cliff promontory on left overlooking the lake (居高临下)
    cliff_pts = [
        (IX0, 340), (165, 365), (290, 390), (415, 425),
        (455, 480), (430, 615), (465, 765), (410, 910), (460, 1080), (390, IY1), (IX0, IY1)
    ]
    def paint_cliff(d):
        d.polygon(cliff_pts, fill=(*w1, 148))
    img = add_wash_layer(img, paint_cliff, blur=5)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Axe-cut cliff strata hatching
    d.line(cliff_pts[:-2], fill=(*ink, 238), width=4, joint="curve")
    for sy in range(440, 1120, 26):
        ex = 385 + math.sin(sy * 0.025) * 35
        d.line([(IX0 + 18, sy + rng.uniform(-10, 10)), (ex, sy + rng.uniform(-8, 12))],
               fill=(*ink, rng.randint(95, 165)), width=rng.choice([1, 2]))
    for sx in range(110, 410, 34):
        d.line([(sx, 420 + rng.uniform(0, 60)), (sx - 18, 860 + rng.uniform(0, 200))],
               fill=(*ink, rng.randint(85, 145)), width=2)

    # High cliffside pavilion perched on the bluff
    draw_pavilion(d, 268, 412, 1.32, ink, w1, lantern_rgb=acc)

    # Weeping willows leaning from the cliff edge & far shoreline
    draw_willow_tree(d, 388, 445, 1.05, ink, w2, rng, lean=1)
    draw_willow_tree(d, 745, 710, 0.72, ink, w1, rng, lean=-1)

    # Tiny scholar boat gliding on the autumn lake below
    bx, by = 640, 945
    d.polygon([(bx - 62, by), (bx - 42, by + 18), (bx + 44, by + 18), (bx + 68, by - 4)],
              fill=(*ink, 225))
    d.arc([bx - 22, by - 22, bx + 20, by + 10], 180, 360, fill=(*ink, 220), width=3)
    d.line([(bx + 42, by + 6), (bx + 84, by + 26)], fill=(*ink, 195), width=2)

    return Image.alpha_composite(img, ov)


def scene_gua_26(img, pal, rng):
    """gua-26 大畜 (Mountain over Heaven): Grand stone mountain gateway/citadel cradling celestial clouds and pine trees."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Swirling celestial clouds cradled in the mountain amphitheater
    def sky_wash(d):
        d.rectangle([IX0, IY0, IX1, 560], fill=(*w1, 56))
    img = add_wash_layer(img, sky_wash, blur=24)

    ov_sky = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(ov_sky)
    for cx, cy, sc, fl in [(510, 230, 1.4, 1), (710, 295, 1.25, -1), (420, 385, 1.15, 1), (620, 440, 1.2, -1)]:
        draw_scroll_cloud(ds, cx, cy, sc, ink, wash_rgb=w1, alpha=190, flip=fl)
    img = Image.alpha_composite(img, ov_sky)

    # Towering twin mountain shoulders framing the citadel pass
    r_peaks = generate_ridge_points(IX0, IX1, 760, [(0.16, 320, 0.20), (0.84, 345, 0.22)], rng)
    img = draw_mountain_layer(img, r_peaks, 1080, w1, 132, ink, hatch_density=1.25, moss_dots=True, outline_w=4, rng=rng)
    img = draw_mist_band(img, 760, 110, pal["paper"], alpha=165, rng=rng)

    # Grand stone mountain gateway & citadel wall spanning the pass
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Fortified battered stone citadel base
    gx0, gx1, gy_top, gy_bot = 235, 725, 650, 995
    d.polygon([(gx0 + 28, gy_top), (gx1 - 28, gy_top), (gx1 + 18, gy_bot), (gx0 - 18, gy_bot)],
              fill=(*w1, 165), outline=(*ink, 242))
    # Ashlar masonry courses
    for sy in range(gy_top + 28, gy_bot, 28):
        d.line([(gx0 + 10, sy), (gx1 - 10, sy)], fill=(*ink, 135), width=2)
        for sx in range(gx0 + 36, gx1 - 24, 52):
            off = 26 if (sy // 28) % 2 else 0
            d.line([(sx + off, sy), (sx + off, sy + 28)], fill=(*ink, 110), width=1)
    # Battlements (crenellations)
    for bx in range(gx0 + 28, gx1 - 44, 34):
        d.rectangle([bx, gy_top - 22, bx + 20, gy_top], fill=(*w1, 195), outline=(*ink, 235), width=2)

    # Grand central arched stone gateway opening onto celestial mist
    acx = (gx0 + gx1) / 2
    aw, ah = 140, 185
    arch_poly = [(acx - aw / 2, gy_bot)]
    for i in range(21):
        ang = math.pi - (i / 20.0) * math.pi
        arch_poly.append((acx + math.cos(ang) * (aw / 2), gy_bot - ah + 65 - math.sin(ang) * 72))
    arch_poly.append((acx + aw / 2, gy_bot))
    d.polygon(arch_poly, fill=(*pal["paper"], 235), outline=(*ink, 245))
    # Stone stair steps ascending to the gate
    for k in range(7):
        sy = gy_bot + k * 24
        sw = 95 + k * 24
        d.rectangle([acx - sw, sy, acx + sw, sy + 22], fill=(*w1, 115 + k * 10), outline=(*ink, 210), width=2)

    # Watchtower pavilion atop the citadel gateway
    draw_pavilion(d, acx, gy_top - 18, 1.42, ink, w2)

    # Ancient pines gripping both rocky flanks
    draw_gnarled_pine(d, 165, 960, 260, 0.16, ink, w2, rng, scale=1.15)
    draw_gnarled_pine(d, 795, 990, 250, -0.18, ink, w2, rng, scale=1.10)

    return Image.alpha_composite(img, ov)


def scene_gua_32(img, pal, rng):
    """gua-32 恒 (Thunder over Wind): Enduring ancient gnarled pine gripping a cliff amidst swirling wind-and-thunder woodblock currents."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Swirling atmospheric gale wash
    def storm_wash(d):
        d.ellipse([120, 120, 860, 760], fill=(*w1, 64))
    img = add_wash_layer(img, storm_wash, blur=30)

    # Swirling wind-and-thunder calligraphic currents sweeping diagonally across the sky
    ov_wind = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dw = ImageDraw.Draw(ov_wind)
    for k in range(18):
        y0 = 155 + k * 44
        pts = []
        for i in range(28):
            t = i / 27.0
            px = IX0 + t * (IX1 - IX0)
            py = y0 - t * 145 + math.sin(t * math.pi * 2.6 + k * 0.7) * (24 + (k % 3) * 10)
            pts.append((px, py))
        dw.line(pts, fill=(*ink, rng.randint(65, 138)), width=rng.choice([2, 2, 3]), joint="curve")
    for cx, cy, sc, fl in [(250, 240, 1.35, 1), (465, 195, 1.15, -1), (630, 395, 1.05, 1)]:
        draw_scroll_cloud(dw, cx, cy, sc, ink, wash_rgb=w1, alpha=190, flip=fl)
    img = Image.alpha_composite(img, ov_wind)

    # Distant misty gorge ridge
    r_far = generate_ridge_points(IX0, IX1, 960, [(0.75, 220, 0.25)], rng)
    img = draw_mountain_layer(img, r_far, IY1, w1, 88, ink, hatch_density=0.7, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 960, 130, pal["paper"], alpha=175, rng=rng)

    # Sheer dramatic cliff face on left-bottom
    cliff = [(IX0, 620), (240, 665), (385, 725), (425, 825), (360, 995), (435, IY1), (IX0, IY1)]
    def paint_c(d):
        d.polygon(cliff, fill=(*w1, 165))
    img = add_wash_layer(img, paint_c, blur=5)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.line(cliff[:-1], fill=(*ink, 242), width=5, joint="curve")
    for sy in range(690, 1180, 24):
        d.line([(IX0 + 16, sy), (375 + math.sin(sy * 0.04) * 30, sy + 18)], fill=(*ink, 130), width=2)

    # Hero enduring ancient gnarled pine gripping the cliff edge, leaning defiantly into the gale
    draw_gnarled_pine(d, 315, 735, 420, 0.38, ink, w2, rng, scale=1.55)
    # Exposed knotted roots gripping the cliff rock
    for rx, ry in [(255, 785), (290, 820), (355, 795), (225, 748)]:
        d.line([(315, 730), ((315 + rx) / 2, (730 + ry) / 2 - 12), (rx, ry)], fill=(*ink, 238), width=7, joint="curve")

    return Image.alpha_composite(img, ov)


def scene_gua_34(img, pal, rng):
    """gua-34 大壮 (Thunder over Heaven): Majestic mountain ram cresting a rocky ridge beneath dramatic engraved thunder-clouds."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Dramatic thunder-cloud bank sweeping across upper sky
    def sky(d):
        d.rectangle([IX0, IY0, IX1, 480], fill=(*w2, 74))
    img = add_wash_layer(img, sky, blur=24)

    ov_sky = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(ov_sky)
    for cx, cy, sc, fl in [(540, 200, 1.5, -1), (735, 275, 1.3, 1), (420, 320, 1.15, -1), (630, 385, 1.05, 1)]:
        draw_scroll_cloud(ds, cx, cy, sc, ink, wash_rgb=w2, alpha=205, flip=fl)
    # Crisp woodblock lightning-flash accent in upper right sky
    bolt = [(680, 165), (642, 265), (676, 275), (618, 395)]
    ds.line(bolt, fill=(*pal["paper"], 235), width=8)
    ds.line(bolt, fill=(*ink, 225), width=3)
    img = Image.alpha_composite(img, ov_sky)

    # Layered alpine ridges
    r_far = generate_ridge_points(IX0, IX1, 790, [(0.15, 190, 0.22), (0.85, 220, 0.24)], rng)
    img = draw_mountain_layer(img, r_far, 1020, w2, 92, ink, hatch_density=0.75, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 815, 90, pal["paper"], alpha=160, rng=rng)

    # Steep foreground rocky peak ridge
    r_fg = generate_ridge_points(IX0, IX1, 1030, [(0.52, 315, 0.30), (0.14, 150, 0.22), (0.88, 130, 0.20)], rng)
    img = draw_mountain_layer(img, r_fg, IY1, w1, 162, ink, hatch_density=1.45, moss_dots=True, outline_w=4, rng=rng)

    # Hero Majestic Mountain Ram (羝羊) standing proudly on the rocky crest — smooth calligraphic woodblock form
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    cx, cy = 498, 672

    def smooth_closed(ctrl, steps=6):
        """Subdivide polygon via Chaikin corner-cutting for organic ink-brush contours."""
        pts = list(ctrl)
        for _ in range(3):
            nxt = []
            n = len(pts)
            for i in range(n):
                p0, p1 = pts[i], pts[(i + 1) % n]
                nxt.append((p0[0] * 0.75 + p1[0] * 0.25, p0[1] * 0.75 + p1[1] * 0.25))
                nxt.append((p0[0] * 0.25 + p1[0] * 0.75, p0[1] * 0.25 + p1[1] * 0.75))
            pts = nxt
        return pts

    # Four sturdy braced legs planted on the rocky crest (drawn behind body)
    legs = [
        [(cx - 66, cy + 28), (cx - 82, cy + 92), (cx - 72, cy + 128)],
        [(cx - 38, cy + 32), (cx - 42, cy + 94), (cx - 26, cy + 126)],
        [(cx + 50, cy + 28), (cx + 66, cy + 92), (cx + 56, cy + 128)],
        [(cx + 76, cy + 20), (cx + 96, cy + 86), (cx + 92, cy + 120)],
    ]
    for lpts in legs:
        d.line(lpts, fill=(*ink, 242), width=12, joint="curve")
        d.line(lpts, fill=(*w1, 185), width=5, joint="curve")

    # Smooth organic torso + neck + proud head
    body_ctrl = [
        (cx - 122, cy - 8), (cx - 98, cy - 64), (cx - 52, cy - 62), (cx + 22, cy - 60),
        (cx + 88, cy - 44), (cx + 112, cy + 2), (cx + 84, cy + 44), (cx + 12, cy + 46),
        (cx - 68, cy + 42), (cx - 108, cy + 26),
    ]
    d.polygon(smooth_closed(body_ctrl), fill=(*pal["paper"], 236), outline=(*ink, 245))
    # Soft underbelly wool wash & fine calligraphic fleece strokes
    belly_ctrl = [(cx - 84, cy + 6), (cx + 86, cy + 4), (cx + 72, cy + 42), (cx - 72, cy + 38)]
    d.polygon(smooth_closed(belly_ctrl), fill=(*w1, 115))
    for k in range(32):
        hx = cx - 96 + k * 6.2
        hy = cy - 34 + math.sin(k * 0.65) * 14
        d.line([(hx, hy), (hx - 6, hy + 26)], fill=(*ink, 115), width=2)

    # Arched proud neck & sculpted ram head facing left
    neck_head = smooth_closed([
        (cx - 64, cy - 28), (cx - 118, cy - 118), (cx - 168, cy - 108),
        (cx - 196, cy - 72), (cx - 166, cy - 54), (cx - 126, cy - 66), (cx - 96, cy + 18),
    ])
    d.polygon(neck_head, fill=(*pal["paper"], 240), outline=(*ink, 245))
    d.ellipse([cx - 158, cy - 96, cx - 148, cy - 88], fill=(*ink, 245))

    # Grand ribbed spiral ram horns
    for h_off, h_sc in [(0, 1.0), (14, 0.86)]:
        hpts = []
        for k in range(24):
            t = k / 23.0
            ang = -math.pi * 0.72 + t * math.pi * 1.72
            rad = (52 - t * 23) * h_sc
            hx = cx - 104 + h_off + math.cos(ang) * rad
            hy = cy - 112 + math.sin(ang) * rad * 0.88
            hpts.append((hx, hy))
        d.line(hpts, fill=(*ink, 245), width=int(14 * h_sc), joint="curve")
        d.line(hpts, fill=(*w1, 195), width=int(6 * h_sc), joint="curve")

    return Image.alpha_composite(img, ov)


def scene_gua_35(img, pal, rng):
    """gua-35 晋 (Fire over Earth): Finely engraved sun rising over layered misty shan-shui mountain ridges."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Luminous dawn sky wash
    def dawn_wash(d):
        d.ellipse([260, 120, 880, 680], fill=(*w1, 68))
        d.ellipse([380, 210, 760, 560], fill=(*acc, 52))
    img = add_wash_layer(img, dawn_wash, blur=32)

    # Finely engraved classical sun with woodblock concentric hatching & delicate rays (NO MS-Paint red half-circle!)
    ov_sun = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(ov_sun)
    scx, scy, sr = 575, 425, 118
    # Delicate radiating engraved sunbeams
    for i in range(48):
        ang = (i / 48.0) * math.pi * 2
        r0 = sr + 14
        r1 = sr + (165 if i % 2 == 0 else 95)
        ds.line([(scx + math.cos(ang) * r0, scy + math.sin(ang) * r0),
                 (scx + math.cos(ang) * r1, scy + math.sin(ang) * r1)],
                fill=(*acc, 105 if i % 2 == 0 else 65), width=2 if i % 2 == 0 else 1)
    # Engraved solar disc with fine horizontal woodblock line-shading
    ds.ellipse([scx - sr, scy - sr, scx + sr, scy + sr], fill=(*acc, 168), outline=(*ink, 215), width=3)
    for dy in range(-sr + 8, sr, 9):
        half_w = math.sqrt(max(0, sr * sr - dy * dy))
        ds.line([(scx - half_w + 4, scy + dy), (scx + half_w - 4, scy + dy)],
                fill=(242, 224, 192, 125), width=2)
    ds.ellipse([scx - sr + 8, scy - sr + 8, scx + sr - 8, scy + sr - 8], outline=(245, 232, 206, 155), width=2)
    img = Image.alpha_composite(img, ov_sun)

    # Four receding layers of misty shan-shui mountain ridges rising toward the dawn
    r1 = generate_ridge_points(IX0, IX1, 610, [(0.20, 130, 0.24), (0.50, 95, 0.25), (0.82, 155, 0.22)], rng)
    img = draw_mountain_layer(img, r1, 790, w2, 82, ink, hatch_density=0.55, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 650, 95, pal["paper"], alpha=175, rng=rng)

    r2 = generate_ridge_points(IX0, IX1, 775, [(0.32, 165, 0.24), (0.72, 145, 0.26)], rng)
    img = draw_mountain_layer(img, r2, 980, w2, 112, ink, hatch_density=0.85, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 835, 95, pal["paper"], alpha=165, rng=rng)

    r3 = generate_ridge_points(IX0, IX1, 965, [(0.16, 175, 0.22), (0.56, 115, 0.24), (0.86, 185, 0.24)], rng)
    img = draw_mountain_layer(img, r3, 1140, w1, 138, ink, hatch_density=1.15, moss_dots=True, outline_w=3, rng=rng)

    r4 = generate_ridge_points(IX0, IX1, 1120, [(0.25, 130, 0.28), (0.78, 125, 0.26)], rng)
    img = draw_mountain_layer(img, r4, IY1, ink, 158, ink, hatch_density=1.4, moss_dots=True, outline_w=4, rng=rng)

    # Pine silhouette on foreground ridge welcoming the dawn
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    draw_gnarled_pine(d, 225, 1025, 220, 0.22, ink, w2, rng, scale=1.05)
    return Image.alpha_composite(img, ov)


def scene_gua_38(img, pal, rng):
    """gua-38 睽 (Fire over Lake): Twin diverging river-bends and opposing lantern-lit pavilions on opposite shores, intricate woodblock water hatching."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Distant twilight peaks
    r_far = generate_ridge_points(IX0, IX1, 445, [(0.20, 120, 0.22), (0.55, 95, 0.26)], rng)
    img = draw_mountain_layer(img, r_far, 560, w1, 82, ink, hatch_density=0.55, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 470, 75, pal["paper"], alpha=160, rng=rng)

    # Broad diverging river/lake expanse with intricate woodblock water hatching
    img = draw_water_ripples(img, IX0, 485, IX1, IY1, w1, ink, rng, density=1.3)

    # Opposing rocky river-bend promontories (left-mid & right-lower, facing away)
    left_shore = [(IX0, 560), (240, 595), (395, 650), (355, 735), (210, 790), (IX0, 825)]
    right_shore = [(IX1, 795), (680, 820), (545, 885), (585, 980), (740, 1045), (IX1, 1075)]
    def paint_shores(d):
        d.polygon(left_shore, fill=(*w1, 152))
        d.polygon(right_shore, fill=(*w1, 160))
    img = add_wash_layer(img, paint_shores, blur=5)

    # Warm glowing lantern reflections shimmering on the water below each pavilion
    def paint_glows(d):
        d.ellipse([195, 515, 315, 635], fill=(*acc, 95))
        d.ellipse([215, 760, 295, 955], fill=(*acc, 65))
        d.ellipse([650, 725, 770, 845], fill=(*acc, 95))
        d.ellipse([670, 1020, 750, 1185], fill=(*acc, 65))
    img = add_wash_layer(img, paint_glows, blur=20)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.line(left_shore, fill=(*ink, 238), width=4, joint="curve")
    d.line(right_shore, fill=(*ink, 238), width=4, joint="curve")
    # Shore contour hatching
    for sy in range(610, 780, 20):
        d.line([(IX0 + 14, sy), (335 - (sy - 610) * 0.5, sy + 12)], fill=(*ink, 125), width=2)
    for sy in range(845, 1030, 20):
        d.line([(610 + (sy - 845) * 0.4, sy), (IX1 - 14, sy + 12)], fill=(*ink, 125), width=2)

    # Opposing lantern-lit pavilions on opposite shores
    draw_pavilion(d, 255, 615, 1.18, ink, w1, lantern_rgb=acc)
    draw_pavilion(d, 710, 825, 1.24, ink, w1, lantern_rgb=acc)

    # Diverging wooden jetties & reflected lantern ripples
    for rx, ry0, ry1 in [(255, 775, 950), (710, 1045, 1190)]:
        for y in range(ry0, ry1, 14):
            hw = max(8, 36 - (y - ry0) * 0.16)
            d.line([(rx - hw, y), (rx + hw, y)], fill=(*acc, 165), width=3)

    # Pines framing opposite shores
    draw_gnarled_pine(d, 130, 625, 175, 0.14, ink, w1, rng, scale=0.85)
    draw_gnarled_pine(d, 825, 860, 185, -0.16, ink, w1, rng, scale=0.90)

    return Image.alpha_composite(img, ov)


def scene_gua_40(img, pal, rng):
    """gua-40 解 (Thunder over Water): Spring thaw: breaking mountain ice cascades feeding a rushing valley stream beneath parting storm clouds."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Parting storm clouds at top (opening to clear spring light in center)
    ov_sky = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(ov_sky)
    for cx, cy, sc, fl in [(680, 185, 1.35, -1), (780, 290, 1.1, 1), (485, 195, 0.95, -1)]:
        draw_scroll_cloud(ds, cx, cy, sc, ink, wash_rgb=w1, alpha=175, flip=fl)
    img = Image.alpha_composite(img, ov_sky)

    # Steep twin canyon cliffs framing the central ice cascade
    r_left = generate_ridge_points(IX0, 480, 560, [(0.25, 220, 0.35), (0.75, 140, 0.30)], rng)
    img = draw_mountain_layer(img, r_left, 940, w1, 145, ink, hatch_density=1.3, moss_dots=True, outline_w=4, rng=rng)
    r_right = generate_ridge_points(520, IX1, 530, [(0.25, 160, 0.32), (0.78, 250, 0.34)], rng)
    img = draw_mountain_layer(img, r_right, 940, w1, 140, ink, hatch_density=1.3, moss_dots=True, outline_w=4, rng=rng)

    # Rushing valley stream at bottom
    img = draw_water_ripples(img, IX0, 880, IX1, IY1, w1, ink, rng, density=1.35, choppy=True)

    # Central dramatic waterfall & breaking spring-thaw ice cascades
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Luminous waterfall chute
    fall_poly = [(452, 430), (548, 430), (585, 920), (415, 920)]
    d.polygon(fall_poly, fill=(*pal["paper"], 230))
    # Fine vertical woodblock waterfall striations
    for i in range(18):
        t = i / 17.0
        tx0 = 458 + t * 84
        tx1 = 425 + t * 150
        pts = [(tx0 + (tx1 - tx0) * (k / 14.0) + math.sin(k * 0.9 + i) * 3.5, 435 + k * 34) for k in range(15)]
        d.line(pts, fill=(*w1, rng.randint(120, 200)), width=2, joint="curve")

    # Jagged crystalline breaking ice shelves & foaming stream boulders
    floes = [
        [(335, 515), (425, 498), (468, 518), (442, 548), (378, 558), (328, 540)],
        [(532, 575), (618, 555), (668, 578), (642, 612), (562, 616), (518, 598)],
        [(368, 725), (455, 706), (492, 728), (470, 762), (392, 768), (355, 748)],
        [(448, 968), (535, 952), (595, 982), (558, 1018), (478, 1016), (432, 992)],
        [(235, 1048), (332, 1028), (392, 1058), (368, 1086), (268, 1088), (222, 1068)],
        [(618, 1068), (718, 1048), (772, 1076), (748, 1106), (652, 1110), (608, 1090)],
    ]
    for fp in floes:
        d.polygon(fp, fill=(228, 234, 236, 224), outline=(*ink, 220))
        # Shaded crystalline underside & fracture lines
        d.polygon([fp[3], fp[4], fp[5], ((fp[0][0] + fp[3][0]) / 2, (fp[0][1] + fp[3][1]) / 2)],
                  fill=(*w1, 88))
        d.line([fp[0], fp[3]], fill=(*w1, 155), width=2)
        d.line([fp[1], fp[4]], fill=(*ink, 110), width=1)

    # Pine boughs leaning from the canyon cliff walls
    draw_gnarled_pine(d, 155, 560, 185, 0.24, ink, w2, rng, scale=0.88)
    draw_gnarled_pine(d, 805, 515, 195, -0.22, ink, w2, rng, scale=0.90)

    # Spray foam mist at waterfall plunge pool
    img = Image.alpha_composite(img, ov)
    img = draw_mist_band(img, 915, 82, pal["paper"], alpha=190, rng=rng)
    return img


def scene_gua_43(img, pal, rng):
    """gua-43 夬 (Lake over Heaven): Overflowing mountain reservoir spilling dramatically down a carved stone sluicegate in fine woodblock linework."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # High mountain reservoir water at top-left
    r_far = generate_ridge_points(IX0, IX1, 355, [(0.16, 115, 0.22), (0.48, 85, 0.24)], rng)
    img = draw_mountain_layer(img, r_far, 460, w2, 85, ink, hatch_density=0.6, moss_dots=True, outline_w=2, rng=rng)
    img = draw_water_ripples(img, IX0, 385, IX1, 560, w1, ink, rng, density=1.15)

    # Massive carved stone dam & sluicegate wall across mid-frame
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Left & right carved masonry retaining walls
    for (wx0, wx1) in [(IX0, 345), (615, IX1)]:
        d.rectangle([wx0, 520, wx1, 960], fill=(*w2, 165), outline=(*ink, 240), width=4)
        for sy in range(548, 960, 28):
            d.line([(wx0, sy), (wx1, sy)], fill=(*ink, 145), width=2)
            for sx in range(wx0 + 24, wx1 - 16, 56):
                off = 28 if (sy // 28) % 2 else 0
                d.line([(sx + off, sy), (sx + off, sy + 28)], fill=(*ink, 115), width=1)
        # Carved coping parapet
        d.rectangle([wx0, 504, wx1, 524], fill=(*w2, 205), outline=(*ink, 245), width=3)

    # Carved timber-and-stone sluicegate lintel beam & raised gate slats
    d.rectangle([325, 488, 635, 524], fill=(*ink, 228), outline=(*ink, 245), width=3)
    for gx in range(365, 600, 38):
        d.line([(gx, 452), (gx, 520)], fill=(*ink, 235), width=6)

    # Dramatic overflowing torrent pouring through the sluicegate
    spill = [(350, 524), (610, 524), (665, 1020), (295, 1020)]
    d.polygon(spill, fill=(*pal["paper"], 235))
    for i in range(26):
        t = i / 25.0
        tx0 = 358 + t * 244
        tx1 = 305 + t * 350
        pts = [(tx0 + (tx1 - tx0) * (k / 16.0) + math.sin(k * 0.8 + i) * 4, 526 + k * 31) for k in range(17)]
        d.line(pts, fill=(*w1, rng.randint(130, 215)), width=2 if i % 2 else 3, joint="curve")

    img = Image.alpha_composite(img, ov)

    # Churning foaming lower basin with scalloped woodblock spray curls
    img = draw_water_ripples(img, IX0, 960, IX1, IY1, w1, ink, rng, density=1.4, choppy=True)
    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)
    for fx in range(255, 725, 62):
        fy = 1005 + rng.uniform(-18, 18)
        draw_scroll_cloud(d2, fx, fy, 0.58, ink, wash_rgb=pal["paper"], alpha=195, flip=1 if fx < 480 else -1)
    return Image.alpha_composite(img, ov2)


def scene_gua_46(img, pal, rng):
    """gua-46 升 (Earth over Wind): Graceful ink-wash bamboo grove ascending through misty hillside terraces toward the sky."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Soft upward celadon atmospheric wash
    def sky_wash(d):
        d.rectangle([IX0, IY0, IX1, IY1], fill=(*w1, 34))
    img = add_wash_layer(img, sky_wash, blur=20)

    # Misty hillside terraces rising diagonally from lower-left to mid-right
    r1 = generate_ridge_points(IX0, IX1, 780, [(0.20, 145, 0.28), (0.68, 110, 0.30)], rng)
    img = draw_mountain_layer(img, r1, 980, w2, 92, ink, hatch_density=0.7, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 825, 115, pal["paper"], alpha=175, rng=rng)

    r2 = generate_ridge_points(IX0, IX1, 1020, [(0.18, 130, 0.28), (0.65, 155, 0.32)], rng)
    img = draw_mountain_layer(img, r2, IY1, w2, 135, ink, hatch_density=1.1, moss_dots=True, outline_w=3, rng=rng)

    # Background pale ink-wash bamboo grove (distant depth layer)
    ov_bg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dbg = ImageDraw.Draw(ov_bg)
    for bx, by, bh, lean in [
        (165, 960, 620, 0.05), (245, 980, 690, 0.03), (345, 940, 660, -0.02),
        (525, 960, 600, 0.04), (620, 990, 560, -0.04), (710, 975, 510, 0.05),
    ]:
        draw_bamboo_stalk(dbg, bx, by, bh, lean, w1, w1, rng, thickness=6)
    ov_bg = ov_bg.filter(ImageFilter.GaussianBlur(1.5))
    img = Image.alpha_composite(img, ov_bg)

    # Mid-height mist veil weaving through the bamboo grove
    img = draw_mist_band(img, 610, 125, pal["paper"], alpha=145, rng=rng)

    # Foreground crisp calligraphic bamboo stalks ascending skyward
    ov_fg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dfg = ImageDraw.Draw(ov_fg)
    for bx, by, bh, lean, th in [
        (205, 1175, 920, 0.06, 11),
        (315, 1190, 980, 0.03, 12),
        (435, 1165, 860, -0.03, 10),
        (560, 1185, 760, 0.05, 9),
        (685, 1195, 690, -0.04, 9),
    ]:
        draw_bamboo_stalk(dfg, bx, by, bh, lean, ink, w1, rng, thickness=th)

    return Image.alpha_composite(img, ov_fg)


def scene_gua_50(img, pal, rng):
    """gua-50 鼎 (Fire over Wind): Museum-grade Shang/Zhou bronze tripod cauldron (ding) with authentic taotie fretwork relief over glowing embers."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Subtle archival woodblock radial aura behind the ritual bronze vessel
    def aura(d):
        d.ellipse([160, 320, 760, 980], fill=(*w1, 46))
    img = add_wash_layer(img, aura, blur=32)

    # Subtle carved ritual altar plinth & fine background cloud-scrolls
    ov_bg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dbg = ImageDraw.Draw(ov_bg)
    draw_scroll_cloud(dbg, 235, 235, 1.15, ink, wash_rgb=w1, alpha=145, flip=1)
    draw_scroll_cloud(dbg, 465, 290, 0.95, ink, wash_rgb=w1, alpha=130, flip=-1)
    # Stone hearth plinth
    d_y = 975
    dbg.polygon([(145, d_y), (795, d_y), (835, d_y + 115), (105, d_y + 115)],
                fill=(*w2, 115), outline=(*ink, 225))
    dbg.line([(135, d_y + 28), (805, d_y + 28)], fill=(*ink, 165), width=2)
    for sx in range(180, 780, 72):
        dbg.line([(sx, d_y + 28), (sx - 8, d_y + 112)], fill=(*ink, 115), width=2)
    img = Image.alpha_composite(img, ov_bg)

    # Hero Shang/Zhou bronze tripod cauldron (ding)
    img = draw_bronze_ding(img, 455, 735, 1.32, pal, rng, steam=True)
    return img


def scene_gua_51(img, pal, rng):
    """gua-51 震 (Thunder over Thunder): Dramatic Ming woodblock of twin thunder-drums and jagged sky-fissures above ancient temple eaves."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Dark storm-vault wash in upper half
    def sky(d):
        d.rectangle([IX0, IY0, IX1, 740], fill=(*w1, 96))
    img = add_wash_layer(img, sky, blur=24)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Swirling thunder-scroll clouds & twin jagged sky-fissures
    for cx, cy, sc, fl in [(510, 200, 1.45, -1), (730, 265, 1.35, 1), (360, 415, 1.25, 1), (645, 480, 1.30, -1)]:
        draw_scroll_cloud(d, cx, cy, sc, ink, wash_rgb=w1, alpha=210, flip=fl)

    # Twin jagged luminous woodblock lightning fissures descending toward temple eaves
    for bolt in [
        [(525, 145), (475, 275), (528, 305), (448, 468), (492, 495), (420, 685)],
        [(715, 175), (670, 315), (725, 345), (638, 535), (675, 560), (595, 715)],
    ]:
        d.line(bolt, fill=(*pal["paper"], 240), width=11, joint="curve")
        d.line(bolt, fill=(*ink, 235), width=4, joint="curve")

    # Twin classical Taoist/Ming Thunder-Drums (Leigu 雷鼓) suspended in the storm clouds
    for dcx, dcy, dr in [(365, 395, 78), (640, 340, 86)]:
        # Outer rim & rivets
        d.ellipse([dcx - dr, dcy - dr, dcx + dr, dcy + dr], fill=(*acc, 205), outline=(*ink, 245), width=5)
        d.ellipse([dcx - dr * 0.78, dcy - dr * 0.78, dcx + dr * 0.78, dcy + dr * 0.78],
                  fill=(*pal["paper"], 238), outline=(*ink, 235), width=3)
        # Rivet dots around rim
        for i in range(12):
            ang = (i / 12.0) * math.pi * 2
            rx = dcx + math.cos(ang) * (dr * 0.89)
            ry = dcy + math.sin(ang) * (dr * 0.89)
            d.ellipse([rx - 3, ry - 3, rx + 3, ry + 3], fill=(*ink, 235))
        # Classical spiral thunder-whorl (san-ba / leiwen) on drumhead
        for k in range(3):
            a0 = k * (2 * math.pi / 3)
            spts = []
            for j in range(14):
                u = j / 13.0
                ang = a0 + u * 1.45
                rad = u * dr * 0.65
                spts.append((dcx + math.cos(ang) * rad, dcy + math.sin(ang) * rad))
            d.line(spts, fill=(*ink, 230), width=4, joint="curve")

    # Ancient double-tier Ming temple eaves & carved roof ridges anchoring the lower frame
    # Upper sweeping pagoda gable roof with upturned eaves (feiyan) & chiwen ridge finials
    u_roof = [
        (215, 815), (315, 795), (370, 735), (590, 735), (645, 795), (745, 815),
        (710, 858), (250, 858),
    ]
    d.polygon(u_roof, fill=(*w1, 215), outline=(*ink, 245))
    # Ridge beam & dragon-tail chiwen finials
    d.line([(365, 735), (595, 735)], fill=(*ink, 245), width=6)
    for fx, sd in [(365, -1), (595, 1)]:
        d.polygon([(fx, 735), (fx + sd * 18, 705), (fx + sd * 6, 705), (fx - sd * 6, 735)], fill=(*ink, 240))
    for k in range(-7, 8):
        d.line([(480 + k * 28, 854), (480 + k * 14, 738)], fill=(*ink, 175), width=2)

    # Lower grand sweeping temple eaves
    roof_pts = [
        (IX0 + 18, 912), (210, 892), (255, 858), (705, 858), (750, 892), (IX1 - 18, 912),
        (IX1 - 58, 968), (IX0 + 58, 968),
    ]
    d.polygon(roof_pts, fill=(*w1, 225), outline=(*ink, 245))
    for k in range(-10, 11):
        d.line([(480 + k * 34, 964), (480 + k * 21, 860)], fill=(*ink, 185), width=2)

    # Carved dougong bracket frieze under eaves
    d.rectangle([155, 968, 805, 996], fill=(*acc, 165), outline=(*ink, 240), width=3)
    for bx in range(180, 790, 44):
        d.rectangle([bx - 10, 972, bx + 10, 992], fill=(*ink, 210))

    # Temple hall columns & lattice doors below eaves
    d.rectangle([165, 996, 795, 1175], fill=(*w2, 135), outline=(*ink, 240), width=4)
    for px in (215, 345, 480, 615, 745):
        d.line([(px, 996), (px, 1175)], fill=(*ink, 240), width=11)
    # Central carved temple lattice doorway
    d.rectangle([422, 1022, 538, 1175], fill=(*acc, 125), outline=(*ink, 235), width=3)
    for ly in range(1042, 1165, 22):
        d.line([(422, ly), (538, ly)], fill=(*ink, 175), width=2)
    d.line([(480, 1022), (480, 1175)], fill=(*ink, 220), width=3)

    # Stone courtyard steps
    for k in range(3):
        d.rectangle([140 - k * 16, 1175 + k * 16, 820 + k * 16, 1191 + k * 16],
                    fill=(*w1, 135), outline=(*ink, 220), width=2)

    return Image.alpha_composite(img, ov)


def scene_gua_54(img, pal, rng):
    """gua-54 归妹 (Thunder over Lake): Classical ceremonial river-ferry pavilion and hanging palace lanterns reflected in rippled lake water."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Distant misty lakeshore hills
    r_far = generate_ridge_points(IX0, IX1, 495, [(0.35, 115, 0.28), (0.78, 140, 0.25)], rng)
    img = draw_mountain_layer(img, r_far, 615, w1, 82, ink, hatch_density=0.6, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 520, 75, pal["paper"], alpha=165, rng=rng)

    # Expansive rippled lake water
    img = draw_water_ripples(img, IX0, 560, IX1, IY1, w1, ink, rng, density=1.25)

    # Warm palace lantern glows & reflections in water
    def glows(d):
        for lx in (455, 585, 715):
            d.ellipse([lx - 45, 555, lx + 45, 645], fill=(*acc, 95))
            d.ellipse([lx - 32, 780, lx + 32, 1020], fill=(*acc, 62))
    img = add_wash_layer(img, glows, blur=22)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Ceremonial stone jetty & waterside ferry pavilion on right-center
    d.polygon([(355, 705), (IX1, 705), (IX1, 765), (330, 765)], fill=(*w2, 165), outline=(*ink, 240))
    for px in range(385, IX1 - 20, 46):
        d.line([(px, 705), (px, 765)], fill=(*ink, 175), width=3)

    # Grand ceremonial ferry pavilion with hanging palace lanterns
    draw_pavilion(d, 585, 705, 1.75, ink, w1, lantern_rgb=acc)
    # Flanking hanging palace lanterns under outer eaves
    for lx in (455, 715):
        d.line([(lx, 565), (lx, 592)], fill=(*ink, 225), width=2)
        d.rounded_rectangle([lx - 13, 592, lx + 13, 628], radius=6, fill=(*acc, 232), outline=(*ink, 235), width=2)
        d.line([(lx, 628), (lx, 648)], fill=(*acc, 210), width=3)

    # Ceremonial wooden river-ferry boat with canopy moored at left-foreground
    bx, by = 295, 965
    d.polygon([(bx - 135, by - 8), (bx - 95, by + 34), (bx + 115, by + 34), (bx + 148, by - 16)],
              fill=(*w2, 195), outline=(*ink, 245))
    d.line([(bx - 115, by + 12), (bx + 128, by + 12)], fill=(*ink, 195), width=2)
    # Arched woven silk boat canopy
    d.chord([bx - 72, by - 68, bx + 72, by + 30], 180, 360, fill=(*pal["paper"], 230), outline=(*ink, 240), width=3)
    d.rounded_rectangle([bx + 88, by - 46, bx + 106, by - 18], radius=4, fill=(*acc, 235), outline=(*ink, 230), width=2)
    d.line([(bx + 97, by - 58), (bx + 97, by - 46)], fill=(*ink, 225), width=2)

    # Shimmering lantern reflections in rippled water
    for lx in (455, 585, 715):
        for y in range(795, 1025, 16):
            hw = max(6, 28 - (y - 795) * 0.08)
            d.line([(lx - hw, y), (lx + hw, y)], fill=(*acc, 145), width=3)

    # Weeping willow framing far right shore
    draw_willow_tree(d, 820, 685, 0.95, ink, w1, rng, lean=-1)
    return Image.alpha_composite(img, ov)


def scene_gua_56(img, pal, rng):
    """gua-56 旅 (Fire over Mountain): Lone scholar-traveler's mountain inn lantern glowing high on a craggy cliff pass at dusk."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Deep dusk indigo sky wash
    def dusk(d):
        d.rectangle([IX0, IY0, IX1, 780], fill=(*w1, 108))
    img = add_wash_layer(img, dusk, blur=26)

    # Distant craggy mountain silhouettes receding into dusk mist
    r_far = generate_ridge_points(IX0, IX1, 610, [(0.24, 210, 0.22), (0.68, 250, 0.24)], rng)
    img = draw_mountain_layer(img, r_far, 880, w1, 118, ink, hatch_density=0.85, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 695, 110, pal["paper"], alpha=155, rng=rng)

    # Towering foreground craggy cliff pass rising on the right
    r_cliff = generate_ridge_points(260, IX1, 980, [(0.55, 420, 0.34), (0.92, 260, 0.25)], rng)
    img = draw_mountain_layer(img, r_cliff, IY1, ink, 178, ink, hatch_density=1.5, moss_dots=True, outline_w=4, rng=rng)

    # Lower-left winding mountain footpath ridge
    r_path = generate_ridge_points(IX0, 540, 1080, [(0.18, 165, 0.35)], rng)
    img = draw_mountain_layer(img, r_path, IY1, w1, 155, ink, hatch_density=1.35, moss_dots=True, outline_w=3, rng=rng)

    # Warm glowing halo of the high cliffside mountain inn lantern
    lx, ly = 638, 525
    def glow(d):
        d.ellipse([lx - 135, ly - 135, lx + 135, ly + 135], fill=(*w2, 105))
        d.ellipse([lx - 65, ly - 65, lx + 65, ly + 65], fill=(*acc, 145))
    img = add_wash_layer(img, glow, blur=26)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Mountain inn perched on the craggy pass ledge
    draw_pavilion(d, 638, 595, 1.25, ink, w1, lantern_rgb=acc)
    # Hanging inn sign-lantern pole extending over the cliff
    d.line([(565, 525), (520, 505)], fill=(*ink, 235), width=3)
    d.rounded_rectangle([510, 512, 530, 542], radius=5, fill=(*acc, 245), outline=(*ink, 235), width=2)

    # Winding stone mountain switchback steps ascending toward the inn
    switchback = [(210, 1140), (355, 1020), (295, 920), (465, 815), (415, 725), (565, 620)]
    d.line(switchback, fill=(*pal["paper"], 185), width=12, joint="curve")
    d.line(switchback, fill=(*ink, 210), width=2, joint="curve")

    # Tiny lone scholar-traveler with walking staff & wide bamboo hat ascending the pass
    tx, ty = 342, 995
    # Bamboo hat (douli)
    d.polygon([(tx - 18, ty - 28), (tx, ty - 38), (tx + 18, ty - 28)], fill=(*ink, 245))
    # Scholar robe silhouette
    d.polygon([(tx - 10, ty - 26), (tx + 10, ty - 26), (tx + 14, ty + 8), (tx - 12, ty + 8)], fill=(*ink, 240))
    # Walking staff
    d.line([(tx + 12, ty - 24), (tx + 22, ty + 14)], fill=(*ink, 240), width=3)

    # Dusk crescent moon in upper right
    mx, my = 795, 185
    d.ellipse([mx - 26, my - 26, mx + 26, my + 26], fill=(*pal["paper"], 235))
    d.ellipse([mx - 14, my - 30, mx + 34, my + 18], fill=(*w1, 140))

    draw_gnarled_pine(d, 770, 680, 195, -0.22, ink, w1, rng, scale=0.95)
    return Image.alpha_composite(img, ov)


def scene_gua_57(img, pal, rng):
    """gua-57 巽 (Wind over Wind): Bending ink-wash reed marsh and willow branches swept by layered, calligraphic woodblock wind lines."""
    ink, w1, w2 = pal["ink"], pal["wash1"], pal["wash2"]

    # Low distant marsh shore & rippled marsh water
    img = draw_water_ripples(img, IX0, 790, IX1, IY1, w1, ink, rng, density=1.2)

    # Layered calligraphic woodblock wind currents sweeping left-to-right across the entire plate
    ov_wind = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dw = ImageDraw.Draw(ov_wind)
    for k in range(22):
        y0 = 150 + k * 38
        pts = []
        for i in range(30):
            t = i / 29.0
            px = IX0 + t * (IX1 - IX0)
            py = y0 + math.sin(t * math.pi * 2.2 + k * 0.55) * (20 + (k % 3) * 9) + t * 35
            pts.append((px, py))
        dw.line(pts, fill=(*w1, rng.randint(68, 142)), width=rng.choice([1, 2, 2]), joint="curve")
    img = Image.alpha_composite(img, ov_wind)

    # Marsh banks on left & bottom
    bank = [(IX0, 745), (320, 785), (445, 870), (260, 960), (IX0, 995)]
    def paint_b(d):
        d.polygon(bank, fill=(*w2, 138))
    img = add_wash_layer(img, paint_b, blur=6)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.line(bank, fill=(*ink, 225), width=3, joint="curve")

    # Sweeping willow tree on left bank with branches streaming horizontally in the wind
    trunk = [(145, 860), (185, 710), (245, 560), (315, 455)]
    for i in range(len(trunk) - 1):
        d.line([trunk[i], trunk[i + 1]], fill=(*ink, 235), width=16 - i * 4)
    for (ax, ay) in [(225, 595), (275, 515), (315, 455), (365, 495), (255, 465)]:
        for _ in range(9):
            fx = ax + rng.uniform(-16, 16)
            fy = ay + rng.uniform(-14, 14)
            flen = rng.uniform(180, 340)
            pts = []
            for k in range(12):
                u = k / 11.0
                px = fx + flen * u
                py = fy + 95 * (u ** 1.45) + math.sin(u * 4.5) * 10
                pts.append((px, py))
            d.line(pts, fill=(*w1, rng.randint(135, 195)), width=2, joint="curve")
            for k in range(2, 11, 2):
                px, py = pts[k]
                d.line([(px, py), (px + 12, py + 5)], fill=(*ink, 175), width=1)

    # Dense marsh reed stalks bending gracefully in the wind across foreground & midground
    for _ in range(72):
        rx = rng.uniform(IX0 + 25, IX1 - 45)
        ry = rng.uniform(860, IY1 - 15)
        rh = rng.uniform(135, 295)
        bend = rng.uniform(95, 195)
        pts = []
        for k in range(10):
            u = k / 9.0
            px = rx + bend * (u ** 1.65)
            py = ry - rh * math.sin(u * math.pi * 0.52)
            pts.append((px, py))
        d.line(pts, fill=(*ink, rng.randint(155, 235)), width=rng.choice([2, 3]), joint="curve")
        # Feathery reed plume at tip
        tx, ty = pts[-1]
        for p in range(5):
            d.line([(tx - p * 5, ty + p * 2), (tx + 18 - p * 3, ty - 4 + p * 3)],
                   fill=(*w2, 185), width=2)

    return Image.alpha_composite(img, ov)


def scene_gua_58(img, pal, rng):
    """gua-58 兑 (Lake over Lake): Twin terraced garden lotus ponds linked by a carved stone arched bridge with fine water ripples."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Classical scholar's garden wall & distant willow at top
    r_far = generate_ridge_points(IX0, IX1, 340, [(0.65, 95, 0.25)], rng)
    img = draw_mountain_layer(img, r_far, 430, w1, 75, ink, hatch_density=0.5, moss_dots=True, outline_w=2, rng=rng)

    # Upper terraced lotus pond
    img = draw_water_ripples(img, IX0, 385, IX1, 690, w1, ink, rng, density=1.2)
    # Lower terraced lotus pond
    img = draw_water_ripples(img, IX0, 745, IX1, IY1, w1, ink, rng, density=1.35)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Carved stone garden terrace embankment separating upper & lower ponds (with spill channel under bridge)
    for (ex0, ex1) in [(IX0, 315), (645, IX1)]:
        d.rectangle([ex0, 678, ex1, 760], fill=(*pal["paper"], 215), outline=(*ink, 235), width=3)
        d.line([(ex0, 704), (ex1, 704)], fill=(*ink, 175), width=2)
        for sx in range(ex0 + 24, ex1 - 12, 44):
            d.line([(sx, 704), (sx, 760)], fill=(*ink, 130), width=1)

    # Hero Carved Stone Arched Bridge linking the twin lotus ponds
    draw_stone_bridge(d, 275, 685, 706, 98, ink, (148, 138, 120))

    # Classical ink-wash lotus leaves & blossoms floating in BOTH upper and lower ponds
    def draw_lotus_cluster(cx, cy, sc):
        # Broad scalloped lotus pads
        for ox, oy, r in [(-38, 8, 34), (26, -6, 38), (6, 22, 30)]:
            px, py, pr = cx + ox * sc, cy + oy * sc, r * sc
            d.ellipse([px - pr, py - pr * 0.56, px + pr, py + pr * 0.56],
                      fill=(*w1, 165), outline=(*ink, 225), width=2)
            # Radial lotus leaf veins
            for v in range(7):
                ang = (v / 7.0) * math.pi * 2
                d.line([(px, py), (px + math.cos(ang) * pr * 0.85, py + math.sin(ang) * pr * 0.48)],
                       fill=(*ink, 135), width=1)
        # Delicate cinnabar-pink lotus blossom
        bx, by = cx - 4 * sc, cy - 28 * sc
        d.line([(bx, by + 28 * sc), (bx, by)], fill=(*ink, 215), width=2)
        for ang_deg in (-42, -20, 0, 20, 42):
            rad = math.radians(ang_deg)
            p_tip = (bx + math.sin(rad) * 26 * sc, by - math.cos(rad) * 26 * sc)
            p_l = (bx + math.sin(rad - 0.35) * 14 * sc, by - math.cos(rad - 0.35) * 14 * sc)
            p_r = (bx + math.sin(rad + 0.35) * 14 * sc, by - math.cos(rad + 0.35) * 14 * sc)
            d.polygon([(bx, by + 4 * sc), p_l, p_tip, p_r], fill=(*acc, 185), outline=(*ink, 215))

    for lx, ly, lsc in [(465, 515, 0.92), (285, 595, 0.85), (275, 925, 1.15), (655, 965, 1.22), (435, 1085, 1.05)]:
        draw_lotus_cluster(lx, ly, lsc)

    # Garden willow & scholar's Taihu rock framing the terrace
    draw_willow_tree(d, 795, 678, 1.0, ink, w1, rng, lean=-1)
    draw_pavilion(d, 740, 415, 0.85, ink, w1)

    return Image.alpha_composite(img, ov)


def scene_gua_61(img, pal, rng):
    """gua-61 中孚 (Wind over Lake): Graceful ink-wash carp swimming beneath wind-rippled lotus leaves in a clear mountain pool."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Clear mountain pool water wash & fine concentric + wind-swept ripples
    img = draw_water_ripples(img, IX0, IY0, IX1, IY1, w1, ink, rng, density=1.15)

    # Soft underwater ink-wash shadows beneath the carp & lotus pads
    def sub_wash(d):
        d.ellipse([230, 560, 620, 920], fill=(*w1, 65))
        d.ellipse([140, 260, 540, 560], fill=(*w2, 58))
    img = add_wash_layer(img, sub_wash, blur=26)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Pair of graceful ink-wash carp (jinli) curving harmoniously through the clear pool
    def draw_carp(cx, cy, angle_deg, sc, color_rgb):
        rad = math.radians(angle_deg)
        ca, sa = math.cos(rad), math.sin(rad)
        def rot(x, y):
            return (cx + (x * ca - y * sa) * sc, cy + (x * sa + y * ca) * sc)

        # Smooth curved S-body spline (24 interpolated stations for graceful ink-wash silhouette)
        left_edge, right_edge = [], []
        for i in range(25):
            u = i / 24.0
            sx = -96 + u * 206
            sy = math.sin(u * math.pi * 1.45 - 0.5) * 14
            # Natural carp profile: slender peduncle -> full mid-body -> rounded head
            w = 34 * (math.sin(u * math.pi) ** 0.72) * (0.65 + 0.55 * math.sin(u * math.pi * 0.85))
            w = max(5.5, w)
            left_edge.append(rot(sx, sy - w))
            right_edge.append(rot(sx, sy + w))
        body_poly = left_edge + list(reversed(right_edge))
        d.polygon(body_poly, fill=(*color_rgb, 215), outline=(*ink, 240))

        # Flowing bifurcated tail fin (veiled ink-wash fan)
        for ty in (-38, -16, 8, 30, 48):
            d.line([rot(-95, 14), rot(-152, ty)], fill=(*ink, 195), width=2)
        tail_poly = [rot(-92, 10), rot(-155, -36), rot(-138, 12), rot(-155, 52), rot(-92, 18)]
        d.polygon(tail_poly, fill=(*color_rgb, 145), outline=(*ink, 215))

        # Pectoral fins
        d.polygon([rot(35, -28), rot(5, -62), rot(-18, -42), rot(18, -22)], fill=(*color_rgb, 155), outline=(*ink, 215))
        d.polygon([rot(35, 24), rot(8, 62), rot(-16, 44), rot(16, 20)], fill=(*color_rgb, 155), outline=(*ink, 215))

        # Subtle dorsal scale arcs & eye
        for sx in (-30, -8, 14, 36):
            p1, p2 = rot(sx, -14), rot(sx - 6, 12)
            d.line([p1, p2], fill=(*ink, 130), width=2)
        ex, ey = rot(78, -6)
        d.ellipse([ex - 4 * sc, ey - 4 * sc, ex + 4 * sc, ey + 4 * sc], fill=(*ink, 245))
        # Whiskers (barbels)
        d.line([rot(102, 10), rot(128, -8)], fill=(*ink, 210), width=2)
        d.line([rot(102, 16), rot(126, 32)], fill=(*ink, 210), width=2)

    draw_carp(415, 765, -24, 1.42, acc)
    draw_carp(585, 975, 148, 1.15, w1)

    # Concentric water ripple rings around the swimming carp
    for rx, ry, r in [(430, 755, 145), (430, 755, 195), (585, 975, 115)]:
        d.ellipse([rx - r, ry - r * 0.58, rx + r, ry + r * 0.58], outline=(*ink, 75), width=2)

    # Wind-rippled overhanging lotus leaves & swaying stems from upper-left bank
    for lx, ly, lr in [(235, 365, 98), (395, 445, 86), (175, 535, 78), (520, 330, 68), (760, 565, 74)]:
        d.ellipse([lx - lr, ly - lr * 0.62, lx + lr, ly + lr * 0.62],
                  fill=(*w2, 185), outline=(*ink, 235), width=3)
        for v in range(9):
            ang = (v / 9.0) * math.pi * 2
            d.line([(lx, ly), (lx + math.cos(ang) * lr * 0.88, ly + math.sin(ang) * lr * 0.54)],
                   fill=(*ink, 155), width=2)

    # Graceful wind-swept reed blades from left edge
    for k in range(10):
        pts = [(IX0, 260 + k * 42), (165 + k * 14, 245 + k * 38), (295 + k * 12, 275 + k * 36)]
        d.line(pts, fill=(*ink, 165), width=2, joint="curve")

    return Image.alpha_composite(img, ov)


def scene_gua_63(img, pal, rng):
    """gua-63 既济 (Water over Fire): Finely engraved bronze alchemy/tea tripod vessel steaming evenly over gentle hearth embers with balanced water/fire scroll border."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Balanced decorative inner scroll border: water-wave (shuiwen) upper frieze, fire-scroll lower frieze
    ov_b = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    db = ImageDraw.Draw(ov_b)
    # Upper balanced water-scroll frieze
    for sx in range(285, IX1 - 45, 72):
        db.arc([sx, IY0 + 36, sx + 72, IY0 + 96], 0, 180, fill=(*w1, 185), width=3)
        db.arc([sx + 10, IY0 + 48, sx + 62, IY0 + 88], 0, 180, fill=(*ink, 145), width=2)
    # Lower balanced hearth-scroll frieze
    for sx in range(IX0 + 38, IX1 - 45, 72):
        db.arc([sx, IY1 - 96, sx + 72, IY1 - 36], 180, 360, fill=(*acc, 185), width=3)
        db.arc([sx + 10, IY1 - 88, sx + 62, IY1 - 48], 180, 360, fill=(*ink, 145), width=2)

    # Symmetrical engraved circular halo medallion behind the vessel (harmony of completion)
    db.ellipse([190, 355, 770, 935], outline=(*w1, 135), width=3)
    db.ellipse([212, 377, 748, 913], outline=(*ink, 105), width=2)
    img = Image.alpha_composite(img, ov_b)

    # Balanced bronze alchemy / tea tripod vessel (hu / ding) steaming evenly
    img = draw_bronze_ding(img, 480, 725, 1.22, pal, rng, steam=True)

    # Finely engraved domed lid with lotus-bud finial on the alchemy vessel
    ov_lid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dl = ImageDraw.Draw(ov_lid)
    cx, cy, s = 480, 725, 1.22
    dl.chord([cx - 142 * s, cy - 155 * s, cx + 142 * s, cy - 35 * s], 180, 360,
             fill=(*w1, 215), outline=(*ink, 245), width=3)
    dl.ellipse([cx - 18 * s, cy - 178 * s, cx + 18 * s, cy - 144 * s],
               fill=(*w2, 225), outline=(*ink, 245), width=3)
    # Balanced rising steam plumes emerging symmetrically around the lid
    for side in (-1, 1):
        for k in range(2):
            pts = []
            for j in range(18):
                u = j / 17.0
                px = cx + side * (58 + k * 34) * s + math.sin(u * math.pi * 2.2) * 18 * side
                py = cy - 135 * s - u * 225
                pts.append((px, py))
            dl.line(pts, fill=(*w1, 155), width=3, joint="curve")
    return Image.alpha_composite(img, ov_lid)


def scene_gua_64(img, pal, rng):
    """gua-64 未济 (Fire over Water): Woodblock scene of a cautious winter fox stepping across a half-frozen river beneath a glowing dusk horizon."""
    ink, w1, w2, acc = pal["ink"], pal["wash1"], pal["wash2"], pal["accent"]

    # Glowing dusk horizon band (Fire above)
    def dusk_glow(d):
        d.rectangle([IX0, IY0, IX1, 520], fill=(*w2, 72))
        d.ellipse([120, 260, 720, 590], fill=(*acc, 68))
    img = add_wash_layer(img, dusk_glow, blur=30)

    # Engraved low dusk sun sinking toward distant winter hills
    ov_sun = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(ov_sun)
    scx, scy, sr = 355, 425, 76
    ds.ellipse([scx - sr, scy - sr, scx + sr, scy + sr], fill=(*acc, 165), outline=(*ink, 200), width=2)
    for dy in range(-sr + 8, sr, 9):
        hw = math.sqrt(max(0, sr * sr - dy * dy))
        ds.line([(scx - hw + 4, scy + dy), (scx + hw - 4, scy + dy)], fill=(242, 226, 204, 115), width=2)
    img = Image.alpha_composite(img, ov_sun)

    # Distant snow-dusted winter ridge
    r_far = generate_ridge_points(IX0, IX1, 565, [(0.18, 125, 0.24), (0.62, 145, 0.26), (0.88, 110, 0.22)], rng)
    img = draw_mountain_layer(img, r_far, 680, w1, 95, ink, hatch_density=0.65, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 585, 75, pal["paper"], alpha=165, rng=rng)

    # Half-frozen winter river (Water below)
    img = draw_water_ripples(img, IX0, 620, IX1, IY1, w1, ink, rng, density=1.25)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Organic jagged river ice-sheets with icy blue-grey shading & crystalline fracture hatching
    ice_sheets = [
        [(IX0, 765), (220, 750), (345, 760), (418, 808), (392, 875), (340, 922), (215, 955), (IX0, 985)],
        [(395, 855), (475, 832), (585, 838), (642, 888), (592, 948), (512, 962), (418, 942)],
        [(625, 918), (745, 892), (IX1, 885), (IX1, 1085), (765, 1070), (668, 1045), (610, 982)],
        [(165, 1048), (275, 1028), (385, 1032), (412, 1088), (315, 1118), (195, 1122)],
    ]
    for sheet in ice_sheets:
        d.polygon(sheet, fill=(230, 232, 232, 218), outline=(*ink, 225))
        # Subtle blue-grey ice edge bevel wash
        sub = sheet[len(sheet) // 2:] + [sheet[0]]
        d.polygon(sub, fill=(*w1, 62))
        c0, c1 = sheet[1], sheet[len(sheet) // 2 + 1]
        mid = ((c0[0] + c1[0]) / 2 + 14, (c0[1] + c1[1]) / 2 - 10)
        d.line([c0, mid, c1], fill=(*w1, 145), width=2)

    # Hero Cautious Winter Fox (小狐汔济，濡其尾) — smooth calligraphic ink-wash silhouette
    def smooth_poly(ctrl):
        pts = list(ctrl)
        for _ in range(3):
            nxt = []
            n = len(pts)
            for i in range(n):
                p0, p1 = pts[i], pts[(i + 1) % n]
                nxt.append((p0[0] * 0.75 + p1[0] * 0.25, p0[1] * 0.75 + p1[1] * 0.25))
                nxt.append((p0[0] * 0.25 + p1[0] * 0.75, p0[1] * 0.25 + p1[1] * 0.75))
            pts = nxt
        return pts

    fx, fy = 488, 870
    # Delicate stepping legs (drawn behind body; front paw gingerly testing the ice edge)
    for leg in [
        [(fx + 52, fy + 8),  (fx + 74, fy + 40), (fx + 96, fy + 56)],
        [(fx + 32, fy + 12), (fx + 34, fy + 52), (fx + 42, fy + 66)],
        [(fx - 38, fy + 12), (fx - 52, fy + 50), (fx - 44, fy + 66)],
        [(fx - 56, fy + 8),  (fx - 76, fy + 46), (fx - 70, fy + 62)],
    ]:
        d.line(leg, fill=(*ink, 240), width=6, joint="curve")

    # Graceful arched fox body & muzzle
    fox_body = smooth_poly([
        (fx - 76, fy - 6), (fx - 32, fy - 34), (fx + 28, fy - 32), (fx + 74, fy - 24),
        (fx + 114, fy - 12), (fx + 132, fy + 6), (fx + 98, fy + 14), (fx + 58, fy + 14),
        (fx - 26, fy + 18), (fx - 74, fy + 10),
    ])
    d.polygon(fox_body, fill=(*w2, 222), outline=(*ink, 245))
    # Pale throat/chest fur & delicate brush fur strokes
    d.polygon(smooth_poly([(fx + 44, fy - 2), (fx + 92, fy + 4), (fx + 62, fy + 15), (fx + 26, fy + 12)]),
              fill=(*pal["paper"], 185))
    for k in range(14):
        hx = fx - 54 + k * 9
        d.line([(hx, fy - 18), (hx - 6, fy + 4)], fill=(*ink, 105), width=2)

    # Erect alert fox ears & keen eye
    d.polygon([(fx + 64, fy - 24), (fx + 72, fy - 54), (fx + 86, fy - 22)], fill=(*ink, 240))
    d.polygon([(fx + 80, fy - 22), (fx + 94, fy - 48), (fx + 100, fy - 16)], fill=(*w2, 228), outline=(*ink, 240))
    d.ellipse([fx + 96, fy - 9, fx + 103, fy - 3], fill=(*ink, 245))

    # Flowing curved bushy fox tail trailing near the dark winter water (濡其尾)
    tail = smooth_poly([
        (fx - 68, fy - 4), (fx - 122, fy - 22), (fx - 182, fy + 8),
        (fx - 162, fy + 42), (fx - 104, fy + 30), (fx - 66, fy + 10),
    ])
    d.polygon(tail, fill=(*w2, 218), outline=(*ink, 245))
    tail_tip = smooth_poly([(fx - 142, fy - 2), (fx - 180, fy + 10), (fx - 160, fy + 38), (fx - 134, fy + 24)])
    d.polygon(tail_tip, fill=(*pal["paper"], 230), outline=(*ink, 210))

    # Dry winter reeds on foreground banks
    for rx in (118, 138, 162, 815, 838):
        d.line([(rx, IY1), (rx + rng.uniform(-18, 18), 995 + rng.uniform(-25, 35))], fill=(*ink, 210), width=3)

    return Image.alpha_composite(img, ov)


SCENES = {
    "gua-03": scene_gua_03,
    "gua-07": scene_gua_07,
    "gua-12": scene_gua_12,
    "gua-16": scene_gua_16,
    "gua-19": scene_gua_19,
    "gua-26": scene_gua_26,
    "gua-32": scene_gua_32,
    "gua-34": scene_gua_34,
    "gua-35": scene_gua_35,
    "gua-38": scene_gua_38,
    "gua-40": scene_gua_40,
    "gua-43": scene_gua_43,
    "gua-46": scene_gua_46,
    "gua-50": scene_gua_50,
    "gua-51": scene_gua_51,
    "gua-54": scene_gua_54,
    "gua-56": scene_gua_56,
    "gua-57": scene_gua_57,
    "gua-58": scene_gua_58,
    "gua-61": scene_gua_61,
    "gua-63": scene_gua_63,
    "gua-64": scene_gua_64,
}


# ---------------------------------------------------------------------------
# Rendering, Adaptive WebP Compression, Manifest & Self-QA
# ---------------------------------------------------------------------------

def save_webp_under_budget(img_rgb, out_path, max_bytes=54 * 1024):
    """Save 480x640 WebP with adaptive quality to stay cleanly under 55 KB."""
    for q in (84, 80, 76, 72, 68, 64, 58, 52):
        img_rgb.save(out_path, format="WEBP", quality=q, method=6)
        sz = out_path.stat().st_size
        if sz <= max_bytes:
            return sz, q
    return out_path.stat().st_size, 52


def compute_metrics(path):
    sz = path.stat().st_size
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
        epx = list(edges.get_flattened_data() if hasattr(edges, "get_flattened_data") else edges.getdata())
        edge_pct = round(100.0 * sum(1 for v in epx if v > 24) / len(epx), 2)

        small = gray.resize((9, 8), Image.Resampling.LANCZOS)
        px = list(small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata())
        bits = 0
        for row in range(8):
            base = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)

    return {
        "w": w, "h": h, "bytes": sz, "std": std, "spread": spread,
        "entropy": round(entropy, 2), "edge_mean": edge_mean, "edge_pct": edge_pct,
        "dhash": bits,
    }


def hamming(a, b):
    return (a ^ b).bit_count()


def render_contact_sheet(out_path="/tmp/batch-05-contact-sheet.png"):
    cols, rows = 6, 4
    tw, th = 240, 320
    pad = 16
    label_h = 26
    sheet = Image.new("RGB", (cols * (tw + pad) + pad, rows * (th + label_h + pad) + pad), (34, 30, 26))
    d = ImageDraw.Draw(sheet)
    f = get_font(FONT_REG, 16)
    for idx, (cid, name, label, up, lo, _, _) in enumerate(TARGETS):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = pad + r * (th + label_h + pad)
        with Image.open(IMG_DIR / f"{cid}.webp") as im:
            thumb = im.resize((tw, th), Image.Resampling.LANCZOS)
            sheet.paste(thumb, (x, y))
        d.text((x + 4, y + th + 4), f"{cid} {label}", font=f, fill=(238, 228, 208))
    sheet.save(out_path)
    print(f"Contact sheet saved -> {out_path}")


def main():
    verify_against_source()
    FIX_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    manifest = {}

    for idx, (cid, name, label, up, lo, side, pal_key) in enumerate(TARGETS):
        seed = 5000 + idx * 137 + sum(ord(ch) for ch in cid)
        rng = random.Random(seed)
        pal = PALETTES[pal_key]

        paper = make_mulberry_paper(pal["paper"], seed)
        scene = SCENES[cid](paper.copy(), pal, rng)
        img = clip_to_inner_frame(paper, scene)
        img = draw_woodblock_frame(img, pal, rng)
        img = draw_cartouche(img, name, label, up, lo, side, pal, rng)

        # Gentle contrast enhancement & crisp woodblock downsample
        out = img.convert("RGB").resize((OUT_W, OUT_H), Image.Resampling.LANCZOS)
        out = ImageEnhance.Contrast(out).enhance(1.08)
        out = out.filter(ImageFilter.UnsharpMask(radius=0.8, percent=55, threshold=2))

        out_path = IMG_DIR / f"{cid}.webp"
        sz, q = save_webp_under_budget(out, out_path)
        print(f"Rendered {cid} ({label}) -> {sz/1024:.1f} KB (q={q})")

        manifest[cid] = {
            "v": 3,
            "file": f"img/cards/{cid}.webp",
            "title": f"《周易》{name}卦（{label}）明清木刻山水版画",
            "license": "CC BY-SA 4.0 (Original Project Plate)",
            "artist": "MysteryGacha Archival Plate Studio",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
        }

    FIX_MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nWrote manifest -> {FIX_MANIFEST_PATH}")

    # Full Self-QA Gate across all 22 redrawn plates + dHash against ALL cards in img/cards/
    all_hashes = {}
    for p in sorted(IMG_DIR.glob("*.webp")):
        all_hashes[p.stem] = compute_metrics(p)

    target_ids = [t[0] for t in TARGETS]
    failures = []
    print("\n=== Batch 05 Self-QA Metrics ===")
    print(f"{'ID':<8} {'KB':>5} {'Std':>5} {'Spr':>4} {'Ent':>5} {'EdgeM':>6} {'Edge%':>6} {'MinDH':>6} {'Nearest'}")
    for cid in target_ids:
        m = all_hashes[cid]
        min_d, nearest = 64, ""
        for oid, om in all_hashes.items():
            if oid == cid:
                continue
            dist = hamming(m["dhash"], om["dhash"])
            if dist < min_d:
                min_d, nearest = dist, oid
        print(f"{cid:<8} {m['bytes']/1024:>5.1f} {m['std']:>5.1f} {m['spread']:>4d} "
              f"{m['entropy']:>5.2f} {m['edge_mean']:>6.1f} {m['edge_pct']:>6.1f} {min_d:>6d} {nearest}")
        if (m["w"], m["h"]) != (480, 640):
            failures.append(f"{cid}: dim {m['w']}x{m['h']} != 480x640")
        if m["bytes"] > 55 * 1024:
            failures.append(f"{cid}: size {m['bytes']/1024:.1f} KB > 55 KB")
        if m["entropy"] < 4.5:
            failures.append(f"{cid}: entropy {m['entropy']} < 4.5")
        if m["edge_mean"] < 10 and m["edge_pct"] < 10:
            failures.append(f"{cid}: edge_density too low ({m['edge_mean']} / {m['edge_pct']}%)")
        if m["std"] < 38:
            failures.append(f"{cid}: stddev {m['std']} < 38")
        if m["spread"] < 90:
            failures.append(f"{cid}: spread {m['spread']} < 90")
        if min_d <= 8:
            failures.append(f"{cid}: dHash {min_d} <= 8 against {nearest}")

    render_contact_sheet()

    if failures:
        print("\nFAILED QA GATES:")
        for f in failures:
            print("  -", f)
        sys.exit(1)
    print("\nALL 22 PLATES PASSED EVERY QA GATE!")


if __name__ == "__main__":
    main()
