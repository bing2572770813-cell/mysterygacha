#!/usr/bin/env python3
"""
Wave 2 Art Elevation Batch 18 — Final 20 Remaining I Ching Hexagram Plates
Completes 64/64 (100%) of set-hexagrams in museum-grade Ming Dynasty shan-shui
woodblock print craft (960x1280 supersampled -> 480x640 WebP, <= 55 KB each),
and emits tools/fix-manifests/batch-18.json ("v": 4).
"""

import argparse
import json
import math
import random
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageStat

ROOT = Path(__file__).resolve().parent.parent.parent
IMG_DIR = ROOT / "img" / "cards"
FIX_MANIFEST_PATH = ROOT / "tools" / "fix-manifests" / "batch-18.json"
BATCH05_MANIFEST_PATH = ROOT / "tools" / "fix-manifests" / "batch-05.json"
HEX_SRC_PATH = ROOT / "tools" / "src" / "hexagrams.json"

# Supersampled canvas (2x -> downsampled with LANCZOS to 480x640)
W, H = 960, 1280
OUT_W, OUT_H = 480, 640

FONT_BOLD = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"
FONT_REG = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc"

# Strict exclusion guard: Wave 2 Batch 11 IDs (must never be touched)
BATCH11_IDS = {
    "gua-02", "gua-05", "gua-06", "gua-09", "gua-14", "gua-15", "gua-18",
    "gua-20", "gua-21", "gua-23", "gua-25", "gua-28", "gua-31", "gua-36",
    "gua-37", "gua-41", "gua-42", "gua-45", "gua-48", "gua-52", "gua-53",
    "gua-60",
}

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

# Final 20 Target Hexagrams: (id, name, full_label, upper, lower, cartouche_side, palette_key)
TARGETS = [
    ("gua-01", "乾",   "乾为天",   "乾", "乾", "left",  "imperial_gold"),
    ("gua-04", "蒙",   "山水蒙",   "艮", "坎", "right", "spring_slate"),
    ("gua-08", "比",   "水地比",   "坎", "坤", "right", "alluvial_ochre"),
    ("gua-10", "履",   "天泽履",   "乾", "兑", "left",  "tiger_ochre"),
    ("gua-11", "泰",   "地天泰",   "坤", "乾", "right", "spring_jade"),
    ("gua-13", "同人", "天火同人", "乾", "离", "left",  "beacon_dusk"),
    ("gua-17", "随",   "泽雷随",   "兑", "震", "right", "marsh_twilight"),
    ("gua-22", "贲",   "山火贲",   "艮", "离", "left",  "autumn_brocade"),
    ("gua-24", "复",   "地雷复",   "坤", "震", "right", "solstice_plum"),
    ("gua-27", "颐",   "山雷颐",   "艮", "震", "left",  "cavern_jade"),
    ("gua-29", "坎",   "坎为水",   "坎", "坎", "right", "abyss_indigo"),
    ("gua-30", "离",   "离为火",   "离", "离", "left",  "cinnabar_blaze"),
    ("gua-33", "遁",   "天山遁",   "乾", "艮", "right", "hermit_mist"),
    ("gua-39", "蹇",   "水山蹇",   "坎", "艮", "left",  "gorge_slate"),
    ("gua-44", "姤",   "天风姤",   "乾", "巽", "right", "wind_celadon"),
    ("gua-47", "困",   "泽水困",   "兑", "坎", "left",  "parched_umber"),
    ("gua-49", "革",   "泽火革",   "兑", "离", "right", "molten_teal"),
    ("gua-55", "丰",   "雷火丰",   "震", "离", "left",  "zenith_amber"),
    ("gua-59", "涣",   "风水涣",   "巽", "坎", "right", "river_breeze"),
    ("gua-62", "小过", "雷山小过", "震", "艮", "left",  "swallow_ink"),
]

PALETTES = {
    "imperial_gold":  {"paper": (241, 230, 202), "wash1": (156, 114, 58), "wash2": (76, 94, 110),  "accent": (182, 54, 36), "ink": (28, 24, 20)},
    "spring_slate":   {"paper": (235, 228, 212), "wash1": (66, 94, 108),  "wash2": (118, 102, 82), "accent": (160, 56, 42), "ink": (26, 25, 24)},
    "alluvial_ochre": {"paper": (238, 227, 204), "wash1": (138, 106, 72), "wash2": (68, 96, 106),  "accent": (168, 58, 42), "ink": (30, 26, 22)},
    "tiger_ochre":    {"paper": (240, 229, 204), "wash1": (162, 112, 60), "wash2": (78, 104, 96),  "accent": (176, 58, 38), "ink": (28, 24, 20)},
    "spring_jade":    {"paper": (238, 230, 210), "wash1": (68, 106, 88),  "wash2": (170, 114, 68), "accent": (182, 66, 54), "ink": (26, 26, 22)},
    "beacon_dusk":    {"paper": (234, 224, 204), "wash1": (64, 78, 96),   "wash2": (166, 92, 48),  "accent": (190, 62, 34), "ink": (24, 22, 22)},
    "marsh_twilight": {"paper": (234, 226, 210), "wash1": (64, 88, 102),  "wash2": (132, 102, 66), "accent": (174, 64, 40), "ink": (24, 24, 24)},
    "autumn_brocade": {"paper": (240, 228, 204), "wash1": (74, 82, 92),   "wash2": (172, 86, 50),  "accent": (188, 58, 36), "ink": (28, 24, 22)},
    "solstice_plum":  {"paper": (235, 226, 208), "wash1": (88, 76, 66),   "wash2": (68, 84, 96),   "accent": (186, 48, 38), "ink": (24, 22, 22)},
    "cavern_jade":    {"paper": (237, 229, 210), "wash1": (72, 102, 86),  "wash2": (128, 104, 78), "accent": (164, 58, 42), "ink": (26, 25, 22)},
    "abyss_indigo":   {"paper": (233, 227, 214), "wash1": (54, 78, 104),  "wash2": (78, 92, 102),  "accent": (158, 54, 44), "ink": (22, 24, 26)},
    "cinnabar_blaze": {"paper": (242, 230, 202), "wash1": (178, 86, 52),  "wash2": (146, 108, 60), "accent": (192, 50, 32), "ink": (30, 24, 20)},
    "hermit_mist":    {"paper": (236, 230, 216), "wash1": (82, 94, 102),  "wash2": (74, 98, 86),   "accent": (158, 56, 44), "ink": (26, 26, 24)},
    "gorge_slate":    {"paper": (233, 225, 208), "wash1": (62, 84, 102),  "wash2": (112, 92, 72),  "accent": (162, 56, 42), "ink": (24, 24, 24)},
    "wind_celadon":   {"paper": (237, 230, 212), "wash1": (72, 104, 92),  "wash2": (142, 108, 64), "accent": (166, 58, 42), "ink": (26, 26, 22)},
    "parched_umber":  {"paper": (239, 227, 202), "wash1": (136, 104, 70), "wash2": (60, 82, 98),   "accent": (168, 56, 40), "ink": (28, 24, 20)},
    "molten_teal":    {"paper": (238, 227, 204), "wash1": (60, 100, 96),  "wash2": (172, 84, 44),  "accent": (192, 54, 34), "ink": (26, 24, 22)},
    "zenith_amber":   {"paper": (241, 229, 200), "wash1": (164, 110, 52), "wash2": (68, 82, 98),   "accent": (188, 56, 34), "ink": (28, 24, 20)},
    "river_breeze":   {"paper": (235, 229, 214), "wash1": (62, 94, 112),  "wash2": (78, 106, 94),  "accent": (164, 56, 42), "ink": (25, 25, 24)},
    "swallow_ink":    {"paper": (236, 228, 210), "wash1": (70, 82, 96),   "wash2": (116, 100, 80), "accent": (162, 56, 42), "ink": (24, 24, 24)},
}

# Frame bounds on 960x1280 canvas
BX0, BY0, BX1, BY1 = 44, 48, W - 44, H - 48
IX0, IY0, IX1, IY1 = 62, 66, W - 62, H - 66


def get_font(path, size):
    return ImageFont.truetype(path, size)


def hex_lines(upper, lower):
    """Return 6 lines bottom-to-top (index 0 = line 1 bottom, index 5 = line 6 top)."""
    return list(TRIGRAMS[lower]) + list(TRIGRAMS[upper])


def verify_ownership_and_source():
    """Verify zero overlap with Batch 05 / Batch 11 and cross-check trigrams against hexagrams.json."""
    target_ids = {t[0] for t in TARGETS}
    assert len(TARGETS) == 20 and len(target_ids) == 20, "Must target exactly 20 unique hexagrams"

    if BATCH05_MANIFEST_PATH.exists():
        b05_ids = set(json.loads(BATCH05_MANIFEST_PATH.read_text("utf-8")).keys())
        overlap05 = target_ids & b05_ids
        assert not overlap05, f"Overlap with batch-05.json: {overlap05}"

    overlap11 = target_ids & BATCH11_IDS
    assert not overlap11, f"Overlap with Batch 11: {overlap11}"

    if HEX_SRC_PATH.exists():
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
# Paper Substrate, Woodblock Frame & Cartouche (Consistent with Batch 05)
# ---------------------------------------------------------------------------

def make_mulberry_paper(base_rgb, seed):
    rng = random.Random(seed)
    img = Image.new("RGBA", (W, H), (*base_rgb, 255))

    mottle = Image.frombytes("L", (48, 64), rng.randbytes(48 * 64))
    mottle = mottle.resize((W, H), Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(28))
    tint = Image.new("RGBA", (W, H), (max(0, base_rgb[0] - 26), max(0, base_rgb[1] - 30), max(0, base_rgb[2] - 36), 255))
    mask = mottle.point(lambda p: int(p * 0.22))
    img = Image.composite(tint, img, mask)

    laid = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(laid)
    for y in range(0, H, 7):
        alpha = rng.randint(5, 13)
        c = (120, 104, 82, alpha) if y % 14 == 0 else (255, 250, 238, alpha)
        ld.line([(0, y), (W, y)], fill=c, width=1)
    for x in range(36, W, 72):
        ld.line([(x, 0), (x, H)], fill=(130, 112, 88, 9), width=1)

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

    grain_small = Image.frombytes("L", (W // 2, H // 2), rng.randbytes((W // 2) * (H // 2)))
    grain = grain_small.resize((W, H), Image.Resampling.BILINEAR)
    dark_grain = Image.new("RGBA", (W, H), (90, 76, 58, 255))
    gmask = grain.point(lambda p: max(0, int((p - 128) * 0.16)))
    img = Image.composite(dark_grain, img, gmask)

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
        (IX0, IY0, 1, 1),
        (IX1, IY0, -1, 1),
        (IX0, IY1, 1, -1),
        (IX1, IY1, -1, -1),
    ]:
        d.line([(cx, cy + sy * cs), (cx + sx * cs, cy + sy * cs), (cx + sx * cs, cy)], fill=ink_soft, width=2)
        d.line([
            (cx + sx * 10, cy + sy * (cs - 10)),
            (cx + sx * (cs - 10), cy + sy * (cs - 10)),
            (cx + sx * (cs - 10), cy + sy * 10),
        ], fill=ink_soft, width=2)

    return Image.alpha_composite(img, ov)


def draw_cartouche(img, name, label, upper, lower, side, pal, rng):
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
            d.polygon(poly, fill=(*pal["ink"], 238))
        else:
            mid = (bar_x0 + bar_x1) / 2
            for sx0, sx1 in [(bar_x0, mid - gap / 2), (mid + gap / 2, bar_x1)]:
                poly = [
                    (sx0 + rng.uniform(-0.8, 0.8), by + rng.uniform(-0.6, 0.6)),
                    (sx1 + rng.uniform(-0.8, 0.8), by + rng.uniform(-0.6, 0.6)),
                    (sx1 - 0.8, by + bar_h + rng.uniform(-0.6, 0.6)),
                    (sx0 + 0.8, by + bar_h + rng.uniform(-0.6, 0.6)),
                ]
                d.polygon(poly, fill=(*pal["ink"], 238))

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

    # 3. Vermilion seal stamp (yinzhang)
    seal_x0, seal_y0, seal_s = x0 + 20, div_y + 34, 70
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
        for idx, ch in enumerate(name[:2]):
            bbox = d.textbbox((0, 0), ch, font=f_seal)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
            tx = seal_x0 + (seal_s - tw) / 2 - bbox[0]
            ty = seal_y0 + 7 + idx * 29 + (28 - th) / 2 - bbox[1]
            d.text((tx, ty), ch, font=f_seal, fill=(246, 238, 222, 245))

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
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    draw_fn(d)
    if blur > 0:
        layer = layer.filter(ImageFilter.GaussianBlur(blur))
    return Image.alpha_composite(img, layer)


def clip_to_inner_frame(base_paper, scene_img):
    mask = Image.new("L", (W, H), 0)
    md = ImageDraw.Draw(mask)
    md.rectangle([IX0 + 2, IY0 + 2, IX1 - 2, IY1 - 2], fill=255)
    return Image.composite(scene_img, base_paper, mask)


def smooth_poly(pts, iters=3):
    """Chaikin corner-cutting for organic brush silhouettes."""
    for _ in range(iters):
        nxt = []
        n = len(pts)
        for i in range(n):
            p0, p1 = pts[i], pts[(i + 1) % n]
            nxt.append((p0[0] * 0.75 + p1[0] * 0.25, p0[1] * 0.75 + p1[1] * 0.25))
            nxt.append((p0[0] * 0.25 + p1[0] * 0.75, p0[1] * 0.25 + p1[1] * 0.75))
        pts = nxt
    return pts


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
            d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry],
                      fill=(*paper_rgb, rng.randint(int(alpha * 0.55), alpha)))
    return add_wash_layer(img, paint, blur=26)


def draw_scroll_cloud(draw, cx, cy, scale, ink_rgb, wash_rgb=None, alpha=185, flip=1):
    s = scale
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

    for dy, tail_len, w in [(-4 * s, 145 * s, 2), (10 * s, 118 * s, 2), (22 * s, 85 * s, 1)]:
        tpts = []
        for i in range(18):
            u = i / 17.0
            tx = cx + flip * (-tail_len + tail_len * 1.15 * u)
            ty = cy + dy + math.sin(u * math.pi * 1.6) * 7 * s
            tpts.append((tx, ty))
        draw.line(tpts, fill=(*ink_rgb, int(alpha * 0.72)), width=max(1, int(w * s)), joint="curve")

    for lx, ly, rx, ry in lobes[:3]:
        bbox = [cx + lx - rx, cy + ly - ry, cx + lx + rx, cy + ly + ry]
        draw.arc(bbox, 190, 355, fill=(*ink_rgb, alpha), width=max(2, int(2.6 * s)))
        inner = [cx + lx - rx * 0.72, cy + ly - ry * 0.65, cx + lx + rx * 0.72, cy + ly + ry * 0.65]
        draw.arc(inner, 205, 340, fill=(*ink_rgb, int(alpha * 0.52)), width=1)

    cpts = []
    for i in range(16):
        u = i / 15.0
        ang = -math.pi * 0.8 + flip * u * math.pi * 1.85
        rad = 18 * s * (1.0 - 0.65 * u)
        cpts.append((cx + flip * 34 * s + math.cos(ang) * rad, cy + 2 * s + math.sin(ang) * rad * 0.75))
    draw.line(cpts, fill=(*ink_rgb, alpha), width=max(2, int(2.4 * s)), joint="curve")


def draw_water_ripples(img, x0, y0, x1, y1, wash_rgb, ink_rgb, rng, density=1.0, choppy=False):
    img = add_wash_layer(img, lambda d: d.rectangle([x0, y0, x1, y1], fill=(*wash_rgb, 62)), blur=10)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    y = y0 + 8
    while y < y1 - 4:
        prog = (y - y0) / max(1, (y1 - y0))
        step_y = (8 + prog * 14) / max(0.4, density)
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
        mx = (pts[i][0] + pts[i + 1][0]) / 2
        my = (pts[i][1] + pts[i + 1][1]) / 2
        draw.arc([mx - w, my - w // 2, mx + w, my + w // 2], 20, 160, fill=(235, 226, 208, 120), width=1)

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

    for (nx, ny, side) in branches:
        for _ in range(rng.randint(3, 5)):
            fx = nx + rng.uniform(-28, 28) * scale
            fy = ny + rng.uniform(-16, 12) * scale
            fr = rng.uniform(18, 30) * scale
            draw.ellipse([fx - fr, fy - fr * 0.55, fx + fr, fy + fr * 0.45], fill=(*foliage_rgb, 95))
            for k in range(11):
                ang = math.pi + (k / 10.0) * math.pi
                px2 = fx + math.cos(ang) * fr * rng.uniform(0.8, 1.15)
                py2 = fy + math.sin(ang) * fr * 0.72 * rng.uniform(0.8, 1.15)
                draw.line([(fx, fy), (px2, py2)], fill=(*ink_rgb, rng.randint(170, 235)), width=2)


def draw_bamboo_stalk(draw, x0, y0, height, lean, ink_rgb, leaf_rgb, rng, thickness=8):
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
        draw.line([(nx - w * 0.9, ny), (nx + w * 0.9, ny)], fill=(*ink_rgb, 240), width=max(2, w // 2))
        nodes.append((nx, ny))
        cx, cy = nx, ny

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
                perp_x, perp_y = -math.sin(ang) * 4.5, math.cos(ang) * 4.5
                draw.polygon([(twig_x, twig_y), (mx + perp_x, my + perp_y), (lx, ly), (mx - perp_x, my - perp_y)],
                             fill=(*leaf_rgb, rng.randint(135, 195)))
                draw.line([(twig_x, twig_y), (lx, ly)], fill=(*ink_rgb, 210), width=2)


def draw_pavilion(draw, cx, base_y, scale, ink_rgb, roof_rgb, lantern_rgb=None):
    s = scale
    pw, ph = 110 * s, 20 * s
    draw.rectangle([cx - pw / 2, base_y - ph, cx + pw / 2, base_y],
                   fill=(*roof_rgb, 115), outline=(*ink_rgb, 225), width=2)
    draw.line([(cx - pw / 2, base_y - ph / 2), (cx + pw / 2, base_y - ph / 2)], fill=(*ink_rgb, 145), width=1)

    col_top = base_y - ph - 66 * s
    col_bot = base_y - ph
    for frac in (-0.36, -0.14, 0.14, 0.36):
        px = cx + frac * pw
        draw.line([(px, col_bot), (px, col_top)], fill=(*ink_rgb, 235), width=max(2, int(4.5 * s)))
    rail_y = col_bot - 18 * s
    draw.line([(cx - pw * 0.42, rail_y), (cx + pw * 0.42, rail_y)], fill=(*ink_rgb, 210), width=2)
    for k in range(-4, 5):
        rx = cx + k * pw * 0.095
        draw.line([(rx, rail_y), (rx, col_bot)], fill=(*ink_rgb, 160), width=1)

    if lantern_rgb:
        ly = col_top + 18 * s
        draw.ellipse([cx - 16 * s, ly - 16 * s, cx + 16 * s, ly + 16 * s], fill=(*lantern_rgb, 105))
        draw.rounded_rectangle([cx - 7 * s, ly - 10 * s, cx + 7 * s, ly + 10 * s], radius=3,
                               fill=(*lantern_rgb, 235), outline=(*ink_rgb, 220), width=2)
        draw.line([(cx, col_top), (cx, ly - 10 * s)], fill=(*ink_rgb, 210), width=2)

    for (ty, rw, rh) in [(col_top, 148 * s, 34 * s), (col_top - 32 * s, 96 * s, 32 * s)]:
        pts = [
            (cx - rw * 0.56, ty - 6 * s),
            (cx - rw * 0.40, ty + 4 * s),
            (cx + rw * 0.40, ty + 4 * s),
            (cx + rw * 0.56, ty - 6 * s),
            (cx + rw * 0.24, ty - rh),
            (cx, ty - rh - 10 * s),
            (cx - rw * 0.24, ty - rh),
        ]
        draw.polygon(pts, fill=(*roof_rgb, 175), outline=(*ink_rgb, 240))
        for k in range(-6, 7):
            draw.line([(cx + k * rw * 0.065, ty + 2 * s), (cx + k * rw * 0.032, ty - rh + 2 * s)],
                      fill=(*ink_rgb, 145), width=1)

    top_y = col_top - 74 * s
    draw.line([(cx, top_y), (cx, top_y - 16 * s)], fill=(*ink_rgb, 235), width=max(2, int(3 * s)))
    draw.ellipse([cx - 4 * s, top_y - 12 * s, cx + 4 * s, top_y - 4 * s], fill=(*ink_rgb, 235))


def draw_willow_tree(draw, base_x, base_y, scale, ink_rgb, leaf_rgb, rng, lean=1):
    s = scale
    trunk = [
        (base_x, base_y),
        (base_x + lean * 24 * s, base_y - 55 * s),
        (base_x + lean * 58 * s, base_y - 115 * s),
        (base_x + lean * 82 * s, base_y - 150 * s),
    ]
    for i in range(len(trunk) - 1):
        draw.line([trunk[i], trunk[i + 1]], fill=(*ink_rgb, 230), width=max(3, int((15 - i * 4) * s)))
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
            fpts = [(fx + sway * ((k / 9.0) ** 1.5) + math.sin((k / 9.0) * 3.0) * 4 * s, fy + flen * (k / 9.0))
                    for k in range(10)]
            draw.line(fpts, fill=(*leaf_rgb, rng.randint(120, 175)), width=2)
            for k in range(2, 9):
                px, py = fpts[k]
                draw.line([(px, py), (px + lean * 6 * s, py + 7 * s)], fill=(*ink_rgb, 160), width=1)


def draw_woodblock_sun(img, cx, cy, r, pal, rays=24, ray_len=140):
    """Ming woodblock vermilion sun disc with horizontal woodcut kerf stripes & rays."""
    acc, ink, paper = pal["accent"], pal["ink"], pal["paper"]
    img = add_wash_layer(
        img,
        lambda d: d.ellipse([cx - r * 2.1, cy - r * 2.1, cx + r * 2.1, cy + r * 2.1], fill=(*acc, 62)),
        blur=34,
    )
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    for k in range(rays):
        ang = (k / rays) * math.tau
        r0 = r + 14
        r1 = r + (ray_len if k % 2 == 0 else ray_len * 0.62)
        d.line([(cx + math.cos(ang) * r0, cy + math.sin(ang) * r0),
                (cx + math.cos(ang) * r1, cy + math.sin(ang) * r1)],
               fill=(*acc, 145 if k % 2 == 0 else 95), width=2)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(*acc, 226), outline=(*ink, 235), width=3)
    # Woodblock horizontal relief bands inside disc
    for y in range(int(cy - r + 7), int(cy + r - 6), 10):
        dy = y - cy
        half_w = math.sqrt(max(0.0, r * r - dy * dy)) - 4
        if half_w > 4:
            d.line([(cx - half_w, y), (cx + half_w, y)], fill=(*paper, 155), width=2)
    return Image.alpha_composite(img, ov)


def draw_flame_tongues(draw, cx, base_y, width, height, pal, rng, count=9):
    """Carved Ming woodblock stylized flame licks in vermilion, ochre & ink."""
    acc, w2, ink = pal["accent"], pal["wash2"], pal["ink"]
    for i in range(count):
        t = (i / max(1, count - 1)) - 0.5
        fx = cx + t * width
        fh = height * (1.0 - 0.45 * abs(t * 2)) * rng.uniform(0.85, 1.15)
        sway = rng.uniform(-18, 18) + t * 24
        fw = (width / count) * 0.95
        poly = smooth_poly([
            (fx - fw, base_y),
            (fx - fw * 0.55 + sway * 0.4, base_y - fh * 0.45),
            (fx + sway, base_y - fh),
            (fx + fw * 0.55 + sway * 0.4, base_y - fh * 0.45),
            (fx + fw, base_y),
        ], iters=2)
        fill_c = acc if i % 2 == 0 else w2
        draw.polygon(poly, fill=(*fill_c, 215), outline=(*ink, 230))
        # Inner bright core lick
        inner = smooth_poly([
            (fx - fw * 0.42, base_y - 2),
            (fx + sway * 0.65, base_y - fh * 0.62),
            (fx + fw * 0.42, base_y - 2),
        ], iters=2)
        draw.polygon(inner, fill=(*pal["paper"], 155))


def draw_lightning_bolt(draw, x0, y0, x1, y1, ink_rgb, paper_rgb, rng, width=6, branches=True):
    """Crisp carved woodblock lightning bolt with pale paper reserve halo."""
    segs = 7
    pts = [(x0, y0)]
    for i in range(1, segs):
        t = i / segs
        px = x0 + (x1 - x0) * t + rng.uniform(-34, 34)
        py = y0 + (y1 - y0) * t
        pts.append((px, py))
    pts.append((x1, y1))
    draw.line(pts, fill=(*ink_rgb, 240), width=width + 5)
    draw.line(pts, fill=(*paper_rgb, 245), width=width)
    if branches:
        for idx in (2, 4):
            bx, by = pts[idx]
            side = -1 if idx == 2 else 1
            bpts = [(bx, by), (bx + side * 42, by + 38), (bx + side * 66, by + 84)]
            draw.line(bpts, fill=(*ink_rgb, 220), width=max(2, width - 1))
            draw.line(bpts, fill=(*paper_rgb, 230), width=max(1, width - 3))


def draw_bird(draw, cx, cy, scale, ink_rgb, tilt=0.0):
    """Calligraphic ink-wash flying swallow/crane silhouette."""
    s = scale
    cos_t, sin_t = math.cos(tilt), math.sin(tilt)
    def rot(dx, dy):
        return (cx + (dx * cos_t - dy * sin_t) * s, cy + (dx * sin_t + dy * cos_t) * s)
    left_wing = [rot(-28, -4), rot(-14, -14), rot(0, -2)]
    right_wing = [rot(0, -2), rot(14, -14), rot(28, -4)]
    draw.line(left_wing, fill=(*ink_rgb, 235), width=max(2, int(3.5 * s)), joint="curve")
    draw.line(right_wing, fill=(*ink_rgb, 235), width=max(2, int(3.5 * s)), joint="curve")
    draw.line([rot(-3, 2), rot(3, -1), rot(12, 4)], fill=(*ink_rgb, 225), width=max(2, int(2.5 * s)))


def draw_scholar_boat(draw, cx, cy, scale, ink_rgb, wood_rgb, sail=False, paper_rgb=(240, 232, 212)):
    """Classical Song/Ming wooden river skiff (wupengchuan) with optional bamboo-ribbed sail."""
    s = scale
    hull = [
        (cx - 96 * s, cy - 10 * s),
        (cx - 64 * s, cy + 16 * s),
        (cx + 68 * s, cy + 16 * s),
        (cx + 104 * s, cy - 14 * s),
        (cx + 62 * s, cy - 2 * s),
        (cx - 58 * s, cy - 2 * s),
    ]
    draw.polygon(hull, fill=(*wood_rgb, 200), outline=(*ink_rgb, 240))
    draw.line([(cx - 60 * s, cy + 7 * s), (cx + 64 * s, cy + 7 * s)], fill=(*ink_rgb, 165), width=2)
    # Canopy cabin
    canopy = [
        (cx - 38 * s, cy - 2 * s),
        (cx - 32 * s, cy - 30 * s),
        (cx + 12 * s, cy - 30 * s),
        (cx + 18 * s, cy - 2 * s),
    ]
    draw.polygon(canopy, fill=(*ink_rgb, 165), outline=(*ink_rgb, 235))
    for k in range(-24, 10, 10):
        draw.line([(cx + k * s, cy - 29 * s), (cx + k * s, cy - 2 * s)], fill=(*paper_rgb, 110), width=1)
    if sail:
        mx = cx + 14 * s
        draw.line([(mx, cy - 4 * s), (mx, cy - 178 * s)], fill=(*ink_rgb, 240), width=max(2, int(4.5 * s)))
        sail_poly = [
            (mx, cy - 168 * s),
            (mx + 68 * s, cy - 146 * s),
            (mx + 82 * s, cy - 42 * s),
            (mx, cy - 26 * s),
        ]
        draw.polygon(sail_poly, fill=(*paper_rgb, 224), outline=(*ink_rgb, 235))
        for rib in range(1, 6):
            u = rib / 6.0
            rx0, ry0 = mx, cy - (168 - 142 * u) * s
            rx1 = mx + (68 + 14 * u) * s
            ry1 = cy - (146 - 104 * u) * s
            draw.line([(rx0, ry0), (rx1, ry1)], fill=(*ink_rgb, 185), width=2)


# ---------------------------------------------------------------------------
# 20 Bespoke Hexagram Scenes (Faithful to Zhouyi Trigrams & Classical Imagery)
# ---------------------------------------------------------------------------

def scene_gua_01(img, pal, rng):
    """乾为天 (上乾下乾): Majestic Ming celestial cloud-dragon weaving through layered clouds toward a flaming pearl & sun."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Luminous imperial sky gradient
    img = add_wash_layer(img, lambda d: [
        d.rectangle([IX0, IY0, IX1, 860], fill=(*w2, 46)),
        d.ellipse([240, 90, 920, 680], fill=(*w1, 64)),
    ], blur=38)

    # Radiant vermilion sun disc at upper right (balanced opposite left cartouche)
    img = draw_woodblock_sun(img, 678, 265, 92, pal, rays=24, ray_len=135)

    # Sacred peaks emerging far below the sea of clouds
    far_ridge = generate_ridge_points(IX0, IX1, 1130, [(0.16, 185, 0.14), (0.50, 145, 0.15), (0.84, 210, 0.14)], rng)
    img = draw_mountain_layer(img, far_ridge, IY1, w2, 145, ink, hatch_density=1.0, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 965, 165, paper, alpha=195, rng=rng)

    # Back layer of clouds behind dragon coils
    ov_bg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dbg = ImageDraw.Draw(ov_bg)
    for (cx, cy, sc, fl) in [(480, 480, 1.35, 1), (310, 740, 1.45, -1), (675, 760, 1.4, 1)]:
        draw_scroll_cloud(dbg, cx, cy, sc, ink, w2, alpha=155, flip=fl)
    img = Image.alpha_composite(img, ov_bg)

    # Sinuous Ming cloud-dragon coils (飞龙在天)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    spine = []
    for i in range(72):
        t = i / 71.0
        sx = 175 + 435 * t + math.sin(t * math.pi * 2.5) * 115
        sy = 975 - 525 * t + math.cos(t * math.pi * 2.1) * 60
        spine.append((sx, sy))

    left_edge, right_edge = [], []
    for i, (sx, sy) in enumerate(spine):
        t = i / (len(spine) - 1)
        nx_p = spine[min(len(spine) - 1, i + 1)][0] - spine[max(0, i - 1)][0]
        ny_p = spine[min(len(spine) - 1, i + 1)][1] - spine[max(0, i - 1)][1]
        norm = math.hypot(nx_p, ny_p) or 1.0
        px, py = -ny_p / norm, nx_p / norm
        rad = 8 + 38 * math.sin(t * math.pi) ** 0.65
        left_edge.append((sx + px * rad, sy + py * rad))
        right_edge.append((sx - px * rad, sy - py * rad))

    d.polygon(left_edge + list(reversed(right_edge)), fill=(*w1, 200), outline=(*ink, 240))
    d.line(left_edge, fill=(*ink, 240), width=4, joint="curve")
    d.line(right_edge, fill=(*ink, 240), width=4, joint="curve")

    # Scalloped overlapping woodblock dragon scales & sinuous dorsal mane
    for i in range(5, len(spine) - 4, 3):
        sx, sy = spine[i]
        lx, ly = left_edge[i]
        d.arc([sx - 18, sy - 14, sx + 18, sy + 14], 20, 175, fill=(*ink, 140), width=2)
        # Flowing flame-like dorsal fin
        dx, dy = lx - sx, ly - sy
        fin = [(lx, ly), (lx + dx * 0.55 - 6, ly + dy * 0.55 - 12), (left_edge[i + 2][0], left_edge[i + 2][1])]
        d.polygon(fin, fill=(*acc, 165), outline=(*ink, 210))

    # Sculpted imperial dragon head facing the flaming pearl/sun
    hx, hy = spine[-1]
    # Sweeping mane locks behind head
    for ang, mlen in [(-2.6, 54), (-2.3, 62), (-2.0, 52), (2.5, 44)]:
        d.line([(hx - 8, hy), (hx + math.cos(ang) * mlen, hy + math.sin(ang) * mlen)],
               fill=(*ink, 225), width=4, joint="curve")
    # Upper snout & brow
    upper_jaw = smooth_poly([
        (hx - 24, hy + 8), (hx - 18, hy - 34), (hx + 22, hy - 44),
        (hx + 68, hy - 34), (hx + 84, hy - 14), (hx + 48, hy - 4), (hx + 8, hy + 2),
    ], iters=2)
    d.polygon(upper_jaw, fill=(*w1, 232), outline=(*ink, 245))
    # Lower open jaw
    lower_jaw = smooth_poly([
        (hx - 6, hy + 4), (hx + 58, hy + 8), (hx + 46, hy + 24), (hx - 14, hy + 22),
    ], iters=2)
    d.polygon(lower_jaw, fill=(*w1, 225), outline=(*ink, 245))
    # Branched deer antlers & sweeping imperial whiskers
    d.line([(hx - 4, hy - 34), (hx - 28, hy - 90), (hx - 14, hy - 112)], fill=(*ink, 240), width=4, joint="curve")
    d.line([(hx - 18, hy - 68), (hx - 42, hy - 82)], fill=(*ink, 235), width=3)
    d.line([(hx + 12, hy - 36), (hx - 2, hy - 96), (hx + 16, hy - 116)], fill=(*ink, 240), width=4, joint="curve")
    w1_pts = [(hx + 76, hy - 22), (hx + 118, hy - 42), (hx + 148, hy - 16), (hx + 165, hy - 34)]
    w2_pts = [(hx + 72, hy - 12), (hx + 114, hy + 14), (hx + 146, hy + 4)]
    d.line(w1_pts, fill=(*ink, 225), width=3, joint="curve")
    d.line(w2_pts, fill=(*ink, 225), width=3, joint="curve")
    # Fierce vermilion eye
    d.ellipse([hx + 14, hy - 28, hx + 28, hy - 16], fill=(*acc, 245), outline=(*ink, 245), width=2)

    # Foreground billowing xiangyun clouds concealing portions of the dragon's coils (神龙见首不见尾)
    for (cx, cy, sc, fl) in [
        (250, 585, 1.5, 1), (665, 650, 1.45, -1),
        (235, 865, 1.6, 1), (695, 905, 1.45, -1),
        (465, 765, 1.35, 1),
    ]:
        draw_scroll_cloud(d, cx, cy, sc, ink, paper, alpha=225, flip=fl)

    return Image.alpha_composite(img, ov)


def scene_gua_04(img, pal, rng):
    """山水蒙 (上艮下坎): Towering craggy mountain peak with clear spring gushing from its foot."""
    w1, w2, ink, paper = pal["wash1"], pal["wash2"], pal["ink"], pal["paper"]

    # Misty upper sky
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 520], fill=(*w1, 34)), blur=28)

    # Far pale ridge behind main peak
    far_r = generate_ridge_points(IX0, IX1, 610, [(0.22, 210, 0.16), (0.68, 175, 0.18)], rng)
    img = draw_mountain_layer(img, far_r, 820, w1, 82, ink, hatch_density=0.5, moss_dots=False, outline_w=2, rng=rng)
    img = draw_mist_band(img, 580, 120, paper, alpha=175, rng=rng)

    # Massive monumental艮 mountain rising on left/center-left
    main_r = generate_ridge_points(IX0, IX1, 790, [(0.34, 480, 0.22), (0.62, 230, 0.18)], rng)
    img = draw_mountain_layer(img, main_r, 980, w2, 165, ink, hatch_density=1.25, moss_dots=True, outline_w=4, rng=rng)

    # Dark rocky cleft at mountain foot where the spring emerges (山下出泉)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Spring gushing from cleft at (390, 740) and cascading into meandering foreground stream
    d.polygon([(340, 725), (430, 715), (445, 795), (325, 795)], fill=(*ink, 190))

    # Meandering stream ribbon widening toward viewer
    stream_left = [(372, 745), (365, 825), (445, 905), (535, 985), (465, 1085), (330, IY1)]
    stream_right = [(412, 745), (435, 820), (560, 895), (675, 975), (635, 1085), (575, IY1)]
    stream_poly = stream_left + list(reversed(stream_right))
    d.polygon(stream_poly, fill=(*paper, 235), outline=(*ink, 230))
    d.polygon(stream_poly, fill=(*w1, 95))

    # Cascading spring lines & foaming ripples inside stream
    for k in range(6):
        u = k / 5.0
        pts = [(stream_left[i][0] * (1 - u) + stream_right[i][0] * u, stream_left[i][1]) for i in range(len(stream_left))]
        d.line(pts, fill=(*ink, 145 if k in (0, 5) else 105), width=2, joint="curve")

    # Concentric splash rings at cleft pool
    for r in (22, 40, 58):
        d.arc([392 - r, 785 - r * 0.4, 392 + r, 785 + r * 0.4], 10, 175, fill=(*ink, 175), width=2)

    # Foreground rocky riverbanks & boulders
    left_bank = generate_ridge_points(IX0, 440, 1080, [(0.22, 130, 0.25), (0.72, 85, 0.22)], rng)
    right_bank = generate_ridge_points(560, IX1, 1095, [(0.35, 115, 0.28), (0.82, 145, 0.22)], rng)
    img = Image.alpha_composite(img, ov)
    img = draw_mountain_layer(img, left_bank, IY1, w2, 185, ink, hatch_density=1.1, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mountain_layer(img, right_bank, IY1, w2, 185, ink, hatch_density=1.1, moss_dots=True, outline_w=3, rng=rng)

    # Gnarled pine clinging to left cliff & scholarly pavilion overlooking the spring
    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)
    draw_gnarled_pine(d2, 200, 650, 220, 0.28, ink, w1, rng, scale=0.95)
    draw_pavilion(d2, 745, 960, 0.82, ink, w1)
    draw_scroll_cloud(d2, 260, 235, 1.15, ink, paper, alpha=175, flip=1)
    return Image.alpha_composite(img, ov2)


def scene_gua_08(img, pal, rng):
    """水地比 (上坎下坤): Water flowing harmoniously across fertile terraced plains toward a central pavilion."""
    w1, w2, ink, paper = pal["wash1"], pal["wash2"], pal["ink"], pal["paper"]

    # Broad warm sky
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 460], fill=(*w1, 32)), blur=26)

    # Gentle rolling earth hills (坤) on distant horizon
    far_h = generate_ridge_points(IX0, IX1, 510, [(0.2, 85, 0.22), (0.52, 65, 0.25), (0.85, 95, 0.2)], rng)
    img = draw_mountain_layer(img, far_h, 660, w1, 105, ink, hatch_density=0.7, moss_dots=True, outline_w=2, rng=rng)

    # Broad nourishing water expanse (水行地上)
    img = draw_water_ripples(img, IX0, 560, IX1, IY1, w2, ink, rng, density=1.05, choppy=False)

    # Converging earthen peninsulas & terraced dikes embracing a central sacred mound (五阴归附九五)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Left & right terraced alluvial embankments converging inward
    banks = [
        [(IX0, 680), (310, 710), (360, 760), (IX0, 795)],
        [(IX1, 695), (645, 725), (605, 775), (IX1, 805)],
        [(IX0, 910), (330, 945), (390, 1020), (IX0, 1095)],
        [(IX1, 925), (625, 955), (565, 1035), (IX1, 1110)],
    ]
    for b in banks:
        bp = smooth_poly(b, iters=2)
        d.polygon(bp, fill=(*w1, 175), outline=(*ink, 230))
        # Terraced soil hatching
        cx_b = sum(p[0] for p in b) / 4
        cy_b = sum(p[1] for p in b) / 4
        for dy in (-14, 0, 14):
            d.line([(cx_b - 75, cy_b + dy), (cx_b + 75, cy_b + dy)], fill=(*ink, 95), width=1)

    # Central elevated earthen isle & royal pavilion (建国亲侯)
    isle = smooth_poly([(315, 835), (480, 775), (645, 835), (615, 892), (345, 892)], iters=2)
    d.polygon(isle, fill=(*w1, 205), outline=(*ink, 240))
    draw_pavilion(d, 480, 822, 1.15, ink, w2, lantern_rgb=pal["accent"])

    # Delicate wooden footbridges linking outer banks to central isle
    for (x0, y0, x1, y1) in [(275, 770, 355, 825), (685, 778, 605, 825)]:
        d.line([(x0, y0), (x1, y1)], fill=(*ink, 235), width=6)
        d.line([(x0, y0 - 12), (x1, y1 - 12)], fill=(*ink, 190), width=2)

    # Weeping willows & bamboo along foreground alluvial banks
    draw_willow_tree(d, 145, 1060, 0.95, ink, w2, rng, lean=1)
    draw_bamboo_stalk(d, 790, 1160, 260, -0.14, ink, w2, rng, thickness=7)
    draw_bamboo_stalk(d, 825, 1175, 220, -0.08, ink, w2, rng, thickness=6)

    # Upper clouds
    draw_scroll_cloud(d, 310, 210, 1.25, ink, paper, alpha=175, flip=1)
    draw_scroll_cloud(d, 560, 325, 1.0, ink, paper, alpha=160, flip=-1)
    return Image.alpha_composite(img, ov)


def scene_gua_10(img, pal, rng):
    """天泽履 (上乾下兑): High sky over tranquil lakeside path with crouching Ming woodblock tiger (履虎尾不咥人)."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # High expansive sky (上乾)
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 540], fill=(*w2, 32)), blur=26)

    # Calm marsh lake (下兑)
    img = draw_water_ripples(img, IX0, 520, IX1, 960, w2, ink, rng, density=0.95)

    # Distant low shore across lake
    far_s = generate_ridge_points(IX0, IX1, 535, [(0.3, 62, 0.2), (0.76, 88, 0.18)], rng)
    img = draw_mountain_layer(img, far_s, 565, w2, 110, ink, hatch_density=0.6, moss_dots=True, outline_w=2, rng=rng)

    # Foreground rocky lakeside path & causeway stones (素履往)
    fg_bank = generate_ridge_points(IX0, IX1, 950, [(0.2, 80, 0.25), (0.65, 105, 0.28)], rng)
    img = draw_mountain_layer(img, fg_bank, IY1, w1, 145, ink, hatch_density=0.95, moss_dots=True, outline_w=3, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # High drifting celestial clouds
    draw_scroll_cloud(d, 580, 215, 1.35, ink, paper, alpha=185, flip=-1)
    draw_scroll_cloud(d, 370, 330, 1.05, ink, paper, alpha=165, flip=1)

    # Stepping stones along the water's edge
    for (sx, sy, rw, rh) in [(165, 920, 42, 16), (255, 900, 46, 17), (350, 882, 42, 16)]:
        d.ellipse([sx - rw, sy - rh, sx + rw, sy + rh], fill=(*paper, 215), outline=(*ink, 225), width=2)

    # Dignified Ming woodblock crouching tiger on foreground rocky ledge (looking calmly back)
    tx, ty = 555, 975
    # Curved upright tail (虎尾)
    tail_pts = [(tx - 125, ty + 15), (tx - 185, ty - 15), (tx - 210, ty - 75), (tx - 185, ty - 115)]
    d.line(tail_pts, fill=(*w1, 235), width=16, joint="curve")
    d.line(tail_pts, fill=(*ink, 240), width=4, joint="curve")

    # Tiger body silhouette
    tiger_body = smooth_poly([
        (tx - 132, ty + 32), (tx - 108, ty - 34), (tx - 25, ty - 56),
        (tx + 72, ty - 50), (tx + 125, ty - 12), (tx + 135, ty + 44),
        (tx + 82, ty + 52), (tx - 10, ty + 42), (tx - 95, ty + 54),
    ], iters=2)
    d.polygon(tiger_body, fill=(*w1, 226), outline=(*ink, 245))
    # Pale belly & chest
    belly = smooth_poly([(tx - 40, ty + 16), (tx + 68, ty + 18), (tx + 82, ty + 48), (tx - 35, ty + 42)], iters=2)
    d.polygon(belly, fill=(*paper, 195))

    # Tiger head turned calmly in profile
    head = smooth_poly([
        (tx + 72, ty - 62), (tx + 122, ty - 76), (tx + 162, ty - 48),
        (tx + 156, ty - 8), (tx + 104, ty + 4), (tx + 68, ty - 22),
    ], iters=2)
    d.polygon(head, fill=(*w1, 234), outline=(*ink, 245))
    # Rounded ears, calm eye, whiskers
    d.ellipse([tx + 86, ty - 82, tx + 108, ty - 62], fill=(*w1, 230), outline=(*ink, 240), width=3)
    d.ellipse([tx + 126, ty - 48, tx + 136, ty - 38], fill=(*ink, 245))
    d.line([(tx + 148, ty - 24), (tx + 184, ty - 30)], fill=(*ink, 215), width=2)
    d.line([(tx + 148, ty - 18), (tx + 186, ty - 14)], fill=(*ink, 215), width=2)

    # Bold woodblock tiger stripes
    for sx_off, sh in [(-88, 42), (-54, 52), (-18, 56), (18, 54), (52, 48), (82, 38)]:
        d.line([(tx + sx_off, ty - 48), (tx + sx_off - 8, ty - 48 + sh)], fill=(*ink, 225), width=6)

    # Crouching paws
    for (px, py) in [(tx + 115, ty + 48), (tx + 62, ty + 52), (tx - 98, ty + 54)]:
        d.ellipse([px - 28, py - 14, px + 28, py + 14], fill=(*w1, 225), outline=(*ink, 240), width=3)

    # Tall marsh reeds on right edge
    for rx in (775, 795, 820, 845):
        d.line([(rx, IY1), (rx - rng.uniform(10, 28), 690 + rng.uniform(-35, 35))], fill=(*ink, 200), width=3)

    return Image.alpha_composite(img, ov)


def scene_gua_11(img, pal, rng):
    """地天泰 (上坤下乾): Harmonious union of heaven and earth — verdant hills, rising golden clouds, twin cranes."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Luminous golden-dawn sky rising from the center-bottom (天降地腾)
    img = add_wash_layer(img, lambda d: [
        d.ellipse([140, 220, 820, 960], fill=(*w2, 68)),
        d.ellipse([260, 380, 700, 820], fill=(*acc, 42)),
    ], blur=42)

    # Layered verdant mountain terraces descending gently from upper-midground
    r1 = generate_ridge_points(IX0, IX1, 520, [(0.16, 175, 0.2), (0.48, 125, 0.22), (0.82, 165, 0.2)], rng)
    img = draw_mountain_layer(img, r1, IY1, w1, 108, ink, hatch_density=0.75, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 645, 155, paper, alpha=190, rng=rng)

    # Fertile middle jade hills
    r2 = generate_ridge_points(IX0, IX1, 860, [(0.24, 155, 0.22), (0.76, 170, 0.22)], rng)
    img = draw_mountain_layer(img, r2, IY1, w1, 155, ink, hatch_density=1.0, moss_dots=True, outline_w=3, rng=rng)

    # Radiant sunbeams & rising auspicious golden cloud ribbons intermingling in center
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Sun at harmonious center-left
    img = draw_woodblock_sun(img, 420, 575, 72, pal, rays=20, ray_len=125)

    # Swirling cloud bands linking earth & sky
    for (cx, cy, sc, fl) in [
        (250, 260, 1.25, 1), (470, 340, 1.15, -1),
        (280, 760, 1.4, 1), (660, 730, 1.35, -1), (485, 865, 1.3, 1),
    ]:
        draw_scroll_cloud(d, cx, cy, sc, ink, paper, alpha=195, flip=fl)

    # Blossoming spring peach/plum boughs reaching inward from lower corners (拔茅茹汇)
    for (bx, by, lean) in [(IX0 + 10, 1140, 1), (IX1 - 10, 1110, -1)]:
        pts = [(bx, by), (bx + lean * 115, by - 95), (bx + lean * 225, by - 145)]
        d.line(pts, fill=(*ink, 235), width=9, joint="curve")
        d.line([pts[1], (bx + lean * 175, by - 210)], fill=(*ink, 225), width=5)
        for (fx, fy) in [
            (bx + lean * 135, by - 110), (bx + lean * 185, by - 140),
            (bx + lean * 225, by - 150), (bx + lean * 175, by - 208),
            (bx + lean * 150, by - 175),
        ]:
            for k in range(5):
                ang = k * (math.tau / 5)
                px, py = fx + math.cos(ang) * 11, fy + math.sin(ang) * 11
                d.ellipse([px - 8, py - 8, px + 8, py + 8], fill=(*acc, 215), outline=(*ink, 200), width=1)
            d.ellipse([fx - 4, fy - 4, fx + 4, fy + 4], fill=(*paper, 240))

    # Twin auspicious cranes soaring across the luminous center
    draw_bird(d, 355, 435, 1.45, ink, tilt=-0.18)
    draw_bird(d, 515, 465, 1.25, ink, tilt=-0.12)

    return Image.alpha_composite(img, ov)


def scene_gua_13(img, pal, rng):
    """天火同人 (上乾下离): Vast twilight wilderness plain with tall ceremonial beacon fire rising to starry sky."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Deep dusk twilight sky (穹苍)
    img = add_wash_layer(img, lambda d: [
        d.rectangle([IX0, IY0, IX1, 760], fill=(*w1, 138)),
        d.ellipse([240, 320, 740, 920], fill=(*w2, 72)),
    ], blur=36)

    # Subtle constellation stars in upper right sky
    ov_sky = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(ov_sky)
    stars = [(420, 180), (540, 155), (670, 210), (775, 175), (610, 290), (745, 315), (485, 255)]
    for i in range(len(stars) - 1):
        if i % 2 == 0:
            ds.line([stars[i], stars[i + 1]], fill=(*paper, 95), width=1)
    for (sx, sy) in stars:
        ds.ellipse([sx - 4, sy - 4, sx + 4, sy + 4], fill=(*paper, 230))
    img = Image.alpha_composite(img, ov_sky)

    # Vast open wilderness horizon with low flanking ridges (同人于野)
    far_h = generate_ridge_points(IX0, IX1, 760, [(0.15, 95, 0.16), (0.86, 110, 0.16)], rng)
    img = draw_mountain_layer(img, far_h, 920, w1, 155, ink, hatch_density=0.8, moss_dots=True, outline_w=3, rng=rng)

    # Open plain foreground
    fg = generate_ridge_points(IX0, IX1, 935, [(0.5, 45, 0.35)], rng)
    img = draw_mountain_layer(img, fg, IY1, w2, 135, ink, hatch_density=0.85, moss_dots=False, outline_w=3, rng=rng)

    # Tall ceremonial stone/bronze beacon brazier blazing straight upward into the heavens
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    bx, by = 520, 895
    # Stepped stone altar base
    d.polygon([(bx - 125, by + 75), (bx + 125, by + 75), (bx + 100, by + 35), (bx - 100, by + 35)],
              fill=(*w1, 165), outline=(*ink, 240))
    d.polygon([(bx - 92, by + 35), (bx + 92, by + 35), (bx + 76, by), (bx - 76, by)],
              fill=(*w1, 190), outline=(*ink, 240))
    # Bronze brazier bowl
    d.polygon([(bx - 88, by - 55), (bx + 88, by - 55), (bx + 54, by), (bx - 54, by)],
              fill=(*ink, 205), outline=(*ink, 245))
    d.rectangle([bx - 96, by - 68, bx + 96, by - 54], fill=(*w2, 215), outline=(*ink, 245), width=3)

    # Tall rising beacon flame column (炎火上腾)
    draw_flame_tongues(d, bx, by - 66, 155, 295, pal, rng, count=11)

    # Rising sparks & smoke ribbons ascending to meet the sky
    for k in range(18):
        px = bx + rng.uniform(-75, 75)
        py = by - 330 - rng.uniform(0, 220)
        d.ellipse([px - 3, py - 3, px + 3, py + 3], fill=(*acc, rng.randint(150, 235)))

    # Twin distant watch-pavilions on opposite low ridges (symbolizing fellowship across distance)
    draw_pavilion(d, 195, 690, 0.56, ink, w1, lantern_rgb=acc)
    draw_pavilion(d, 785, 675, 0.56, ink, w1, lantern_rgb=acc)

    return Image.alpha_composite(img, ov)


def scene_gua_17(img, pal, rng):
    """泽雷随 (上兑下震): Calm dusk marsh with moored boat & lakeside pavilion, thunder ripples stirring beneath water."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Soft twilight sky
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 510], fill=(*w1, 68)), blur=26)

    # Distant quiet hills
    far_h = generate_ridge_points(IX0, IX1, 510, [(0.24, 110, 0.2), (0.66, 95, 0.22)], rng)
    img = draw_mountain_layer(img, far_h, 560, w1, 125, ink, hatch_density=0.65, moss_dots=True, outline_w=2, rng=rng)

    # Broad dusk marsh lake (上兑)
    img = draw_water_ripples(img, IX0, 540, IX1, IY1, w1, ink, rng, density=1.0)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Crescent dusk moon (向晦入宴息)
    mx, my = 285, 225
    d.ellipse([mx - 42, my - 42, mx + 42, my + 42], fill=(*paper, 235), outline=(*ink, 210), width=2)
    d.ellipse([mx - 22, my - 46, mx + 52, my + 34], fill=(*w1, 95))

    # Lakeside promontory on left with warm-lantern pavilion (入宴息)
    prom = smooth_poly([(IX0, 620), (315, 635), (345, 705), (IX0, 720)], iters=2)
    d.polygon(prom, fill=(*w2, 165), outline=(*ink, 235))
    draw_pavilion(d, 215, 655, 0.92, ink, w1, lantern_rgb=acc)
    draw_willow_tree(d, 115, 695, 0.85, ink, w1, rng, lean=1)

    # Moored scholar skiff floating peacefully at mid-right
    draw_scholar_boat(d, 635, 795, 1.05, ink, w2, sail=False, paper_rgb=paper)

    # Submerged concentric thunder-rings & stylized coiled lightning stirring deep beneath marsh (泽中有雷)
    cx, cy = 480, 1020
    for rx, ry, a in [(240, 74, 145), (175, 52, 175), (112, 34, 210)]:
        d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], outline=(*ink, a), width=3)
        d.ellipse([cx - rx + 6, cy - ry + 4, cx + rx - 6, cy + ry - 4], outline=(*paper, int(a * 0.65)), width=2)
    # Submerged horizontal crackling thunder motif inside rings
    bolt = [(cx - 120, cy + 4), (cx - 58, cy - 18), (cx - 8, cy + 16), (cx + 52, cy - 16), (cx + 122, cy + 6)]
    d.line(bolt, fill=(*ink, 235), width=8)
    d.line(bolt, fill=(*acc, 220), width=4)

    # Foreground marsh reeds
    for rx in (125, 148, 176, 800, 828, 852):
        d.line([(rx, IY1), (rx + rng.uniform(-16, 16), 940 + rng.uniform(-30, 40))], fill=(*ink, 215), width=3)

    return Image.alpha_composite(img, ov)


def scene_gua_22(img, pal, rng):
    """山火贲 (上艮下离): Noble mountain illuminated from below by glowing valley fire & autumn brocade trees."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Warm upward firelight glow illuminating the mountain base
    img = add_wash_layer(img, lambda d: [
        d.ellipse([180, 620, 820, 1220], fill=(*w2, 95)),
        d.ellipse([300, 760, 700, 1140], fill=(*acc, 72)),
    ], blur=38)

    # Noble sculpted艮 mountain range rising across upper-midground
    m_ridge = generate_ridge_points(IX0, IX1, 690, [(0.26, 260, 0.2), (0.58, 360, 0.2), (0.85, 220, 0.16)], rng)
    img = draw_mountain_layer(img, m_ridge, 960, w1, 165, ink, hatch_density=1.15, moss_dots=True, outline_w=4, rng=rng)
    img = draw_mist_band(img, 795, 110, paper, alpha=145, rng=rng)

    # Lower valley slopes glowing with autumn foliage (光映草木生文采)
    fg_l = generate_ridge_points(IX0, 470, 1080, [(0.3, 145, 0.26), (0.78, 90, 0.22)], rng)
    fg_r = generate_ridge_points(520, IX1, 1090, [(0.28, 95, 0.24), (0.76, 155, 0.24)], rng)
    img = draw_mountain_layer(img, fg_l, IY1, w2, 165, ink, hatch_density=0.95, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mountain_layer(img, fg_r, IY1, w2, 165, ink, hatch_density=0.95, moss_dots=True, outline_w=3, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Glowing hearth/lantern bonfire nestled in valley floor (山下有火)
    fx, fy = 495, 1070
    d.polygon([(fx - 95, fy + 20), (fx + 95, fy + 20), (fx + 75, fy - 4), (fx - 75, fy - 4)],
              fill=(*ink, 215))
    draw_flame_tongues(d, fx, fy - 2, 150, 185, pal, rng, count=9)

    # Ornate autumn maple / brocade trees flanking the glowing hearth
    for (tx, ty, lean) in [(240, 1020, 1), (745, 1015, -1)]:
        d.line([(tx, ty), (tx + lean * 24, ty - 115)], fill=(*ink, 235), width=10)
        d.line([(tx + lean * 20, ty - 85), (tx + lean * 85, ty - 145)], fill=(*ink, 220), width=5)
        d.line([(tx + lean * 16, ty - 95), (tx - lean * 58, ty - 140)], fill=(*ink, 220), width=5)
        for (cx, cy, r) in [
            (tx + lean * 75, ty - 155, 42), (tx + lean * 20, ty - 175, 48),
            (tx - lean * 48, ty - 145, 38), (tx + lean * 45, ty - 125, 34),
        ]:
            d.ellipse([cx - r, cy - r * 0.72, cx + r, cy + r * 0.72], fill=(*acc, 145), outline=(*ink, 180), width=2)
            for _ in range(9):
                lx = cx + rng.uniform(-r * 0.7, r * 0.7)
                ly = cy + rng.uniform(-r * 0.45, r * 0.45)
                d.ellipse([lx - 5, ly - 3, lx + 5, ly + 3], fill=(*w2, 220))

    # Simple white unpainted silk banner beside pine on high ridge (白贲终归素朴)
    d.line([(655, 650), (655, 520)], fill=(*ink, 225), width=3)
    d.polygon([(655, 526), (722, 538), (712, 582), (655, 572)], fill=(*paper, 238), outline=(*ink, 220))

    draw_scroll_cloud(d, 585, 220, 1.2, ink, paper, alpha=175, flip=-1)
    return Image.alpha_composite(img, ov)


def scene_gua_24(img, pal, rng):
    """地雷复 (上坤下震): Winter solstice cross-section — snow hills & closed pass above, crimson yang spark pulsing deep in earth."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Crisp pale winter sky
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 520], fill=(*w2, 52)), blur=26)

    # Snow-dusted bare winter hills above ground line (y ~ 580)
    snow_r = generate_ridge_points(IX0, IX1, 565, [(0.22, 175, 0.2), (0.62, 130, 0.22), (0.86, 155, 0.16)], rng)
    img = draw_mountain_layer(img, snow_r, 640, w2, 115, ink, hatch_density=0.7, moss_dots=False, outline_w=3, rng=rng)
    # Pale snow cap highlight along ridge
    ov_sn = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dsn = ImageDraw.Draw(ov_sn)
    dsn.line([(x, y + 4) for (x, y) in snow_r], fill=(*paper, 215), width=7, joint="curve")
    img = Image.alpha_composite(img, ov_sn)

    # Closed winter pass gatehouse on upper-left ridge (先王至日闭关)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    gx, gy = 315, 572
    d.rectangle([gx - 68, gy - 44, gx + 68, gy + 8], fill=(*w1, 185), outline=(*ink, 235), width=3)
    # Closed double arched gate doors
    d.pieslice([gx - 22, gy - 26, gx + 22, gy + 16], 180, 360, fill=(*ink, 210), outline=(*ink, 240))
    d.line([(gx, gy - 26), (gx, gy + 8)], fill=(*paper, 190), width=2)
    draw_pavilion(d, gx, gy - 42, 0.72, ink, w2)

    # Deep layered winter earth strata (cross-section of 坤 earth below y=615)
    img = Image.alpha_composite(img, ov)
    earth_top = generate_ridge_points(IX0, IX1, 615, [(0.5, 22, 0.4)], rng)
    img = draw_mountain_layer(img, earth_top, IY1, w1, 205, ink, hatch_density=1.2, moss_dots=False, outline_w=4, rng=rng)

    # Radiant subterranean crimson-gold yang seed-spark (冬至一阳复生 / 雷在地中)
    sx, sy = 480, 965
    img = add_wash_layer(img, lambda d2: [
        d2.ellipse([sx - 185, sy - 165, sx + 185, sy + 165], fill=(*acc, 125)),
        d2.ellipse([sx - 95, sy - 85, sx + 95, sy + 85], fill=(*paper, 155)),
    ], blur=30)

    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)

    # Concentric geological strata lines curving around the subterranean yang chamber
    for dy in (690, 775, 860, 1085, 1155):
        pts = [(x, dy + math.sin(x * 0.012) * 14) for x in range(IX0, IX1 + 1, 24)]
        d2.line(pts, fill=(*ink, 135), width=2, joint="curve")

    # Vibrant yang orb + radiating thunder tendrils underground
    d2.ellipse([sx - 56, sy - 56, sx + 56, sy + 56], fill=(*acc, 238), outline=(*ink, 245), width=4)
    d2.ellipse([sx - 28, sy - 28, sx + 28, sy + 28], fill=(*paper, 230))
    for k in range(12):
        ang = (k / 12.0) * math.tau
        r0, r1 = 64, 155 if k % 2 == 0 else 118
        mx_t = sx + math.cos(ang + 0.14) * ((r0 + r1) / 2)
        my_t = sy + math.sin(ang + 0.14) * ((r0 + r1) / 2)
        d2.line([(sx + math.cos(ang) * r0, sy + math.sin(ang) * r0), (mx_t, my_t),
                 (sx + math.cos(ang) * r1, sy + math.sin(ang) * r1)],
                fill=(*paper, 225), width=3)

    # Single luminous tender plum shoot breaking straight up through the frozen earth!
    stem = [(sx, sy - 58), (sx - 10, 810), (sx + 8, 700), (sx + 2, 545), (sx + 34, 465)]
    d2.line(stem, fill=(*paper, 235), width=9, joint="curve")
    d2.line(stem, fill=(*ink, 245), width=4, joint="curve")
    for (bx, by) in [(sx + 2, 535), (sx + 34, 465), (sx - 22, 500)]:
        d2.ellipse([bx - 13, by - 13, bx + 13, by + 13], fill=(*acc, 238), outline=(*ink, 220), width=2)
        d2.ellipse([bx - 4, by - 4, bx + 4, by + 4], fill=(*paper, 240))

    return Image.alpha_composite(img, ov2)


def scene_gua_27(img, pal, rng):
    """山雷颐 (上艮下震): Overarching cliff-cavern (upper/lower jaws) framing spirit tortoise & simple nourishment."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Luminous hollow center (外实中虚)
    img = add_wash_layer(img, lambda d: d.ellipse([180, 380, 780, 960], fill=(*w1, 45)), blur=34)

    # Upper overhanging mountain arch (上艮止 — upper jaw)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    upper_arch = [
        (IX0, IY0), (IX1, IY0), (IX1, 610), (815, 535),
        (725, 435), (560, 380), (390, 395), (245, 485), (145, 620), (IX0, 660),
    ]
    d.polygon(upper_arch, fill=(*w2, 185), outline=(*ink, 240))
    # Rock facet axe-cut hatching (fupi-cun) on upper cliff arch
    for x in range(120, 840, 26):
        top_y = IY0 + rng.randint(15, 110)
        bot_y = min(520, top_y + rng.randint(120, 240))
        d.line([(x, top_y), (x + rng.uniform(-18, 18), bot_y)], fill=(*ink, 135), width=2)

    # Lower rocky thunder-stirred basin (下震动 — lower jaw)
    lower_jaw = generate_ridge_points(IX0, IX1, 955, [(0.14, 155, 0.16), (0.86, 165, 0.16)], rng)
    img = Image.alpha_composite(img, ov)
    img = draw_mountain_layer(img, lower_jaw, IY1, w2, 195, ink, hatch_density=1.15, moss_dots=True, outline_w=4, rng=rng)

    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)

    # Quiet spring pool in hollow center
    d2.ellipse([235, 865, 725, 975], fill=(*w1, 105), outline=(*ink, 210), width=2)
    for r in (160, 210):
        d2.arc([480 - r, 920 - r * 0.22, 480 + r, 920 + r * 0.22], 15, 165, fill=(*ink, 155), width=2)

    # Archaic Ming woodblock Spirit Tortoise (灵龟) resting calmly on central flat stone
    stone = smooth_poly([(315, 845), (480, 818), (645, 845), (625, 902), (335, 902)], iters=2)
    d2.polygon(stone, fill=(*paper, 225), outline=(*ink, 235))

    tx, ty = 435, 800
    # Tortoise domed hexagonal carapace
    shell = smooth_poly([
        (tx - 86, ty + 28), (tx - 68, ty - 28), (tx, ty - 52),
        (tx + 68, ty - 28), (tx + 86, ty + 28),
    ], iters=2)
    d2.polygon(shell, fill=(*w1, 215), outline=(*ink, 245))
    # Hexagonal scute lines on carapace
    for (a, b) in [
        ((tx - 44, ty - 14), (tx + 44, ty - 14)),
        ((tx - 64, ty + 10), (tx + 64, ty + 10)),
        ((tx - 24, ty - 44), (tx - 38, ty + 26)),
        ((tx + 24, ty - 44), (tx + 38, ty + 26)),
    ]:
        d2.line([a, b], fill=(*ink, 200), width=2)
    # Extending head & feet
    d2.line([(tx + 78, ty + 14), (tx + 118, ty - 10)], fill=(*w1, 225), width=18)
    d2.line([(tx + 78, ty + 14), (tx + 118, ty - 10)], fill=(*ink, 240), width=4)
    d2.ellipse([tx + 104, ty - 26, tx + 136, ty], fill=(*w1, 230), outline=(*ink, 245), width=3)
    d2.ellipse([tx + 120, ty - 18, tx + 127, ty - 11], fill=(*ink, 245))
    for fx in (tx - 60, tx + 52):
        d2.ellipse([fx - 18, ty + 22, fx + 18, ty + 42], fill=(*w1, 215), outline=(*ink, 240), width=3)

    # Simple celadon tea bowl & steaming bamboo nourishment vessel beside tortoise (节饮食)
    bx, by = 602, 824
    d2.polygon([(bx - 36, by - 16), (bx + 36, by - 16), (bx + 24, by + 18), (bx - 24, by + 18)],
               fill=(*w1, 185), outline=(*ink, 240))
    d2.ellipse([bx - 36, by - 24, bx + 36, by - 8], fill=(*paper, 235), outline=(*ink, 235), width=2)
    # Delicate rising steam wisps
    for dx in (-14, 0, 14):
        spts = [(bx + dx + math.sin(u * 4.0) * 10, by - 32 - u * 115) for u in [k / 10.0 for k in range(11)]]
        d2.line(spts, fill=(*ink, 145), width=2, joint="curve")

    # Hanging pine bough from upper cavern cliff
    draw_gnarled_pine(d2, 735, 520, 145, -0.45, ink, w1, rng, scale=0.72)

    return Image.alpha_composite(img, ov2)


def scene_gua_29(img, pal, rng):
    """坎为水 (上坎下坎): Dramatic double-tiered canyon waterfalls plunging through sheer dark cliffs into swirling rapids."""
    w1, w2, ink, paper = pal["wash1"], pal["wash2"], pal["ink"], pal["paper"]

    # Stormy slate sky
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 420], fill=(*w1, 78)), blur=24)

    # Distant canyon headwall behind cliffs & upper waterfall lip
    headwall = generate_ridge_points(IX0, IX1, 415, [(0.5, 65, 0.28)], rng)
    img = draw_mountain_layer(img, headwall, 960, w1, 115, ink, hatch_density=0.75, moss_dots=False, outline_w=2, rng=rng)

    # Sheer dark canyon walls framing left and right (重险)
    left_cliff = generate_ridge_points(IX0, 445, 720, [(0.18, 420, 0.28), (0.72, 290, 0.25)], rng)
    right_cliff = generate_ridge_points(525, IX1, 740, [(0.28, 280, 0.24), (0.82, 410, 0.28)], rng)
    img = draw_mountain_layer(img, left_cliff, 1020, w2, 195, ink, hatch_density=1.3, moss_dots=True, outline_w=4, rng=rng)
    img = draw_mountain_layer(img, right_cliff, 1020, w2, 195, ink, hatch_density=1.3, moss_dots=True, outline_w=4, rng=rng)

    # Double-tiered cascading waterfall (水洊至，习坎)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Upper waterfall ribbon (y: 360 -> 660)
    d.polygon([(422, 360), (534, 360), (558, 660), (398, 660)], fill=(*paper, 232), outline=(*ink, 225))
    d.polygon([(422, 360), (534, 360), (558, 660), (398, 660)], fill=(*w1, 64))
    for k in range(11):
        u = k / 10.0
        x0 = 428 + u * 100
        x1 = 406 + u * 144
        d.line([(x0, 365), (x1, 655)], fill=(*ink, 145 if k % 2 == 0 else 90), width=2)

    # Lower second waterfall plunging into foreground abyss (y: 685 -> 975)
    d.polygon([(405, 685), (555, 685), (595, 975), (365, 975)], fill=(*paper, 236), outline=(*ink, 230))
    d.polygon([(405, 685), (555, 685), (595, 975), (365, 975)], fill=(*w1, 78))
    for k in range(13):
        u = k / 12.0
        x0 = 412 + u * 136
        x1 = 374 + u * 212
        d.line([(x0, 690), (x1, 970)], fill=(*ink, 165 if k % 2 == 0 else 100), width=2)

    # Organic craggy mid-gorge rock shoulders framing the splash basin
    for rock_pts in [
        [(315, 655), (365, 622), (422, 648), (432, 698), (345, 708)],
        [(538, 648), (595, 622), (645, 655), (615, 708), (528, 698)],
    ]:
        d.polygon(smooth_poly(rock_pts, iters=2), fill=(*w2, 215), outline=(*ink, 240))

    img = Image.alpha_composite(img, ov)
    # Organic billowing waterfall mist spray at mid-gorge & base
    img = add_wash_layer(img, lambda dm: [
        dm.ellipse([365, 632, 595, 718], fill=(*paper, 215)),
        dm.ellipse([345, 925, 615, 1005], fill=(*paper, 195)),
    ], blur=20)
    img = draw_mist_band(img, 965, 115, paper, alpha=165, rng=rng)

    # Churning foreground abyss rapids with bold Ming woodblock spiral wave crests (haitao)
    img = draw_water_ripples(img, IX0, 955, IX1, IY1, w1, ink, rng, density=1.25, choppy=True)
    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)
    for (wx, wy, sc) in [(225, 1085, 1.15), (480, 1055, 1.35), (735, 1105, 1.15), (340, 1165, 1.1), (620, 1175, 1.05)]:
        for r in (36 * sc, 24 * sc, 13 * sc):
            d2.arc([wx - r, wy - r * 0.7, wx + r, wy + r * 0.7], 160, 390, fill=(*ink, 220), width=3)
            d2.arc([wx - r + 4, wy - r * 0.7 + 3, wx + r - 4, wy + r * 0.7 - 3], 180, 350, fill=(*paper, 195), width=2)

    # Clinging cliff pines on steep rock walls
    draw_gnarled_pine(d2, 165, 515, 175, 0.35, ink, w1, rng, scale=0.8)
    return Image.alpha_composite(img, ov2)


def scene_gua_30(img, pal, rng):
    """离为火 (上离下离): Twin radiant suns / double flame halos — celestial sun above, sacred fire brazier below (明两作)."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Warm radiant golden-cinnabar atmosphere
    img = add_wash_layer(img, lambda d: [
        d.ellipse([160, 120, 840, 740], fill=(*w1, 66)),
        d.ellipse([200, 620, 780, 1180], fill=(*w2, 72)),
    ], blur=42)

    # Upper grand celestial blazing sun (明两作 — upper Li)
    img = draw_woodblock_sun(img, 540, 375, 108, pal, rays=28, ray_len=155)

    # Distant symmetrical glowing horizon ridges
    far_h = generate_ridge_points(IX0, IX1, 795, [(0.15, 145, 0.16), (0.85, 155, 0.16)], rng)
    img = draw_mountain_layer(img, far_h, 960, w2, 125, ink, hatch_density=0.8, moss_dots=True, outline_w=3, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Concentric ornamental woodblock flame-halo around upper sun
    for r in (136, 158):
        d.ellipse([540 - r, 375 - r, 540 + r, 375 + r], outline=(*acc, 145), width=2)

    # Lower ceremonial stone terrace & ornate sacred flame vessel (lower Li — 继明照于四方)
    cx, cy = 480, 1045
    # Stepped terrace
    d.polygon([(140, IY1), (820, IY1), (740, cy + 45), (220, cy + 45)], fill=(*w2, 165), outline=(*ink, 235))
    for k in range(-4, 5):
        d.line([(480 + k * 62, cy + 45), (480 + k * 80, IY1)], fill=(*ink, 115), width=2)

    # Ornate Ming tripod lamp pedestal
    d.polygon([(cx - 115, cy + 45), (cx + 115, cy + 45), (cx + 95, cy + 10), (cx - 95, cy + 10)],
              fill=(*ink, 195), outline=(*ink, 245))
    d.polygon([(cx - 98, cy - 68), (cx + 98, cy - 68), (cx + 68, cy + 10), (cx - 68, cy + 10)],
              fill=(*w1, 205), outline=(*ink, 245))
    d.rectangle([cx - 108, cy - 82, cx + 108, cy - 66], fill=(*w2, 225), outline=(*ink, 245), width=3)
    # Leiwen fretwork band on brazier
    for lx in range(cx - 78, cx + 66, 28):
        d.rectangle([lx, cy - 54, lx + 20, cy - 28], outline=(*ink, 220), width=2)
        d.rectangle([lx + 5, cy - 48, lx + 15, cy - 34], outline=(*paper, 175), width=1)

    # Blazing secondary fire rising from lower brazier toward upper sun
    draw_flame_tongues(d, cx, cy - 80, 180, 245, pal, rng, count=11)

    # Symmetrical illuminated clouds flanking both sides
    draw_scroll_cloud(d, 230, 560, 1.15, ink, paper, alpha=175, flip=1)
    draw_scroll_cloud(d, 745, 550, 1.15, ink, paper, alpha=175, flip=-1)

    return Image.alpha_composite(img, ov)


def scene_gua_33(img, pal, rng):
    """天山遁 (上乾下艮): Vast open sky above steep mist-shrouded receding mountains with high hermit cottage."""
    w1, w2, ink, paper = pal["wash1"], pal["wash2"], pal["ink"], pal["paper"]

    # Vast pale celestial sky occupying upper half (天下有山)
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 680], fill=(*w1, 36)), blur=30)

    # Distant receding misty peaks
    r_far = generate_ridge_points(IX0, IX1, 695, [(0.2, 220, 0.18), (0.55, 165, 0.2), (0.85, 195, 0.16)], rng)
    img = draw_mountain_layer(img, r_far, 940, w1, 95, ink, hatch_density=0.6, moss_dots=True, outline_w=2, rng=rng)
    img = draw_mist_band(img, 720, 145, paper, alpha=190, rng=rng)

    # High secluded hermit crag on left-center (嘉遁贞吉)
    r_mid = generate_ridge_points(IX0, IX1, 935, [(0.28, 315, 0.18), (0.76, 175, 0.22)], rng)
    img = draw_mountain_layer(img, r_mid, IY1, w1, 165, ink, hatch_density=1.15, moss_dots=True, outline_w=4, rng=rng)
    img = draw_mist_band(img, 995, 125, paper, alpha=175, rng=rng)

    # Foreground pine-clad rock & empty receding mountain trail below
    r_fg = generate_ridge_points(IX0, IX1, 1140, [(0.16, 110, 0.2), (0.82, 130, 0.22)], rng)
    img = draw_mountain_layer(img, r_fg, IY1, w2, 190, ink, hatch_density=1.1, moss_dots=True, outline_w=3, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # High pale drifting clouds & lone distant wild goose retreating into vast sky
    draw_scroll_cloud(d, 285, 220, 1.35, ink, paper, alpha=175, flip=1)
    draw_scroll_cloud(d, 535, 345, 1.1, ink, paper, alpha=155, flip=-1)
    draw_bird(d, 415, 285, 1.25, ink, tilt=-0.22)
    draw_bird(d, 485, 245, 0.95, ink, tilt=-0.18)

    # Secluded hermit's thatched cottage perched high on the mist-sheltered crag
    hx, hy = 310, 645
    d.rectangle([hx - 44, hy - 34, hx + 44, hy], fill=(*paper, 225), outline=(*ink, 235), width=2)
    d.polygon([(hx - 58, hy - 32), (hx, hy - 66), (hx + 58, hy - 32)], fill=(*w2, 190), outline=(*ink, 240))
    d.rectangle([hx - 10, hy - 22, hx + 10, hy], fill=(*ink, 200))
    draw_gnarled_pine(d, 225, 695, 155, 0.25, ink, w2, rng, scale=0.72)

    # Winding empty stone path disappearing into lower mist
    path_pts = [(520, IY1), (565, 1135), (490, 1065), (535, 995), (465, 935)]
    d.line(path_pts, fill=(*paper, 215), width=16, joint="curve")
    d.line(path_pts, fill=(*ink, 175), width=2, joint="curve")

    return Image.alpha_composite(img, ov)


def scene_gua_39(img, pal, rng):
    """水山蹇 (上坎下艮): Precipitous mountain wall with swollen chasm torrent & broken bridge — scholar pausing to reflect."""
    w1, w2, ink, paper = pal["wash1"], pal["wash2"], pal["ink"], pal["paper"]

    # Overcast rain-heavy sky
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 520], fill=(*w1, 78)), blur=24)

    # Distant steep impassable peak
    r_far = generate_ridge_points(IX0, IX1, 520, [(0.58, 260, 0.22), (0.88, 190, 0.16)], rng)
    img = draw_mountain_layer(img, r_far, 780, w1, 140, ink, hatch_density=0.95, moss_dots=True, outline_w=3, rng=rng)

    # Swollen diagonal mountain torrent cutting across the middle gorge (险水横前)
    ov_w = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dw = ImageDraw.Draw(ov_w)
    gorge = [(IX0, 680), (IX1, 540), (IX1, 795), (IX0, 955)]
    dw.polygon(gorge, fill=(*w1, 135))
    # Turbulent diagonal rapids lines
    for k in range(18):
        u = k / 17.0
        y0 = 695 + u * 245
        y1 = 555 + u * 225
        pts = []
        for s in range(14):
            t = s / 13.0
            px = IX0 + (IX1 - IX0) * t
            py = y0 + (y1 - y0) * t + math.sin(t * 14 + k) * 9
            pts.append((px, py))
        dw.line(pts, fill=(*ink, 175 if k % 2 == 0 else 110), width=2, joint="curve")
    img = Image.alpha_composite(img, ov_w)

    # Steep obstructing foreground mountain cliff on lower-right/left (高山止后)
    fg_cliff = generate_ridge_points(IX0, IX1, 1020, [(0.24, 155, 0.22), (0.78, 265, 0.22)], rng)
    img = draw_mountain_layer(img, fg_cliff, IY1, w2, 200, ink, hatch_density=1.25, moss_dots=True, outline_w=4, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Broken wooden footbridge spanning part of the chasm
    d.line([(245, 865), (415, 790)], fill=(*ink, 240), width=8)
    d.line([(245, 845), (410, 772)], fill=(*ink, 210), width=3)
    for k in range(5):
        t = k / 4.0
        px, py = 245 + 165 * t, 865 - 73 * t
        d.line([(px, py), (px, py - 22)], fill=(*ink, 220), width=3)
    # Far broken bridge stub
    d.line([(575, 725), (695, 670)], fill=(*ink, 235), width=8)

    # Quiet robed scholar figure pausing calmly on foreground ledge beneath a gnarled pine (见险能止，反身修德)
    sx, sy = 250, 912
    # Robe silhouette
    robe = smooth_poly([(sx - 24, sy), (sx - 16, sy - 64), (sx + 12, sy - 64), (sx + 26, sy)], iters=2)
    d.polygon(robe, fill=(*paper, 232), outline=(*ink, 240))
    d.ellipse([sx - 11, sy - 86, sx + 11, sy - 64], fill=(*paper, 235), outline=(*ink, 240), width=2)
    # Scholar's tall walking staff
    d.line([(sx + 24, sy), (sx + 32, sy - 98)], fill=(*ink, 235), width=3)

    draw_gnarled_pine(d, 745, 920, 245, -0.35, ink, w1, rng, scale=0.95)
    # Slanting cold rain streaks in upper sky
    for _ in range(55):
        rx = rng.uniform(IX0, IX1)
        ry = rng.uniform(IY0, 520)
        d.line([(rx, ry), (rx - 22, ry + 75)], fill=(*ink, rng.randint(55, 115)), width=1)

    return Image.alpha_composite(img, ov)


def scene_gua_44(img, pal, rng):
    """天风姤 (上乾下巽): Vaulted sky with five horizontal cloud ribbons above sweeping wind, medlar willow & vine melon."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Broad sunlit vaulted sky (上乾)
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 640], fill=(*w1, 34)), blur=26)

    # Low rolling meadow horizon
    meadow = generate_ridge_points(IX0, IX1, 860, [(0.24, 95, 0.25), (0.76, 115, 0.25)], rng)
    img = draw_mountain_layer(img, meadow, IY1, w1, 145, ink, hatch_density=0.9, moss_dots=True, outline_w=3, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Five bold horizontal auspicious cloud ribbons in upper sky (five yang lines above one yin!)
    for idx, (cx, cy, sc, fl) in enumerate([
        (295, 200, 1.15, 1), (485, 290, 1.25, -1), (265, 390, 1.2, 1),
        (560, 470, 1.2, -1), (340, 565, 1.15, 1),
    ]):
        draw_scroll_cloud(d, cx, cy, sc, ink, paper, alpha=185, flip=fl)

    # Sweeping calligraphic wind ribbons curling across the lower meadow (天下有风)
    for wy, amp in [(680, 26), (735, 32), (795, 24), (860, 20)]:
        pts = [(x, wy + math.sin((x - IX0) * 0.011 + wy) * amp - (x - IX0) * 0.08)
               for x in range(IX0 + 20, IX1 - 20, 18)]
        d.line(pts, fill=(*ink, 145), width=2, joint="curve")
        # Trailing curl at wind tip
        ex, ey = pts[-1]
        d.arc([ex - 36, ey - 18, ex + 12, ey + 24], 240, 520, fill=(*ink, 155), width=2)

    # Graceful wind-swept medlar/willow tree (杞) sheltering a ripening vine melon (以杞包瓜)
    draw_willow_tree(d, 215, 1085, 1.25, ink, w1, rng, lean=1)

    # Ripening gourd/melon nestled in broad medlar leaves on foreground mound
    mx, my = 495, 1055
    for ang in (-0.8, 0.0, 0.8, 2.4, -2.4):
        lx, ly = mx + math.cos(ang) * 58, my + math.sin(ang) * 32
        d.ellipse([lx - 38, ly - 22, lx + 38, ly + 22], fill=(*w1, 185), outline=(*ink, 230), width=2)
    d.ellipse([mx - 54, my - 38, mx + 54, my + 38], fill=(*w2, 225), outline=(*ink, 245), width=3)
    for dx in (-26, 0, 26):
        d.arc([mx + dx - 18, my - 36, mx + dx + 18, my + 36], 270, 90, fill=(*ink, 165), width=2)

    # Antique bronze carriage wheel & brake-chock (系于金柅) on right foreground
    wx, wy, wr = 720, 1030, 74
    d.ellipse([wx - wr, wy - wr, wx + wr, wy + wr], outline=(*ink, 240), width=7)
    d.ellipse([wx - wr + 10, wy - wr + 10, wx + wr - 10, wy + wr - 10], outline=(*w2, 210), width=4)
    d.ellipse([wx - 14, wy - 14, wx + 14, wy + 14], fill=(*w2, 230), outline=(*ink, 240), width=3)
    for k in range(8):
        ang = (k / 8.0) * math.tau
        d.line([(wx, wy), (wx + math.cos(ang) * (wr - 8), wy + math.sin(ang) * (wr - 8))], fill=(*ink, 225), width=3)
    # Bronze wedge chock halting the wheel
    d.polygon([(wx - 92, wy + wr), (wx - 36, wy + wr), (wx - 44, wy + wr - 34)],
              fill=(*acc, 225), outline=(*ink, 245))

    return Image.alpha_composite(img, ov)


def scene_gua_47(img, pal, rng):
    """泽水困 (上兑下坎): Parched cracked dry lakebed with boulders & thorns above, drained subterranean water cleft below."""
    w1, w2, ink, paper = pal["wash1"], pal["wash2"], pal["ink"], pal["paper"]

    # Dry pale ochre sky
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 460], fill=(*w1, 42)), blur=26)

    # Arid distant barren ridge
    far_h = generate_ridge_points(IX0, IX1, 495, [(0.3, 115, 0.2), (0.76, 145, 0.2)], rng)
    img = draw_mountain_layer(img, far_h, 585, w1, 135, ink, hatch_density=0.9, moss_dots=False, outline_w=3, rng=rng)

    # Parched cracked dry lakebed (泽无水 — y: 560 -> 885)
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.rectangle([IX0, 560, IX1, 900], fill=(*w1, 88))

    # Perspective polygonal mud-crack network across dry lakebed
    rows = [585, 635, 700, 780, 875]
    pts_grid = []
    for r_idx, ry in enumerate(rows):
        cols = 6
        row_pts = []
        for c_idx in range(cols + 1):
            px = IX0 + (IX1 - IX0) * (c_idx / cols) + (rng.uniform(-24, 24) if 0 < c_idx < cols else 0)
            py = ry + rng.uniform(-10, 10)
            row_pts.append((px, py))
        pts_grid.append(row_pts)
    for r in range(len(pts_grid) - 1):
        for c in range(len(pts_grid[r]) - 1):
            quad = [pts_grid[r][c], pts_grid[r][c + 1], pts_grid[r + 1][c + 1], pts_grid[r + 1][c]]
            d.polygon(quad, outline=(*ink, 175))

    # Angular boulders (困于石) & thorny brambles (据于蒺藜) on dry bed
    for (bx, by, rw, rh) in [(295, 745, 76, 46), (625, 785, 88, 52), (465, 710, 52, 32)]:
        rock = [
            (bx - rw, by + rh * 0.5), (bx - rw * 0.65, by - rh * 0.6),
            (bx + rw * 0.15, by - rh), (bx + rw * 0.85, by - rh * 0.3),
            (bx + rw, by + rh * 0.5),
        ]
        d.polygon(rock, fill=(*w1, 195), outline=(*ink, 240))
        d.line([(bx - rw * 0.3, by - rh * 0.7), (bx + rw * 0.1, by + rh * 0.4)], fill=(*ink, 155), width=2)

    # Thorny bramble vines
    for (tx, ty) in [(365, 795), (545, 815), (440, 835)]:
        for k in range(5):
            ang = -math.pi * 0.9 + k * 0.42
            ex, ey = tx + math.cos(ang) * 58, ty + math.sin(ang) * 44
            d.line([(tx, ty), (ex, ey)], fill=(*ink, 220), width=3)
            # Thorn barbs
            mx, my = (tx + ex) / 2, (ty + ey) / 2
            d.line([(mx, my), (mx - 6, my - 10)], fill=(*ink, 220), width=2)

    # Resilient upright bamboo / pine on stony bank (致命遂志 — enduring spirit!)
    draw_gnarled_pine(d, 745, 735, 255, -0.22, ink, w2, rng, scale=0.92)

    # Cross-sectioned dark earthen lip & drained subterranean water channel below (下坎渗漏)
    d.polygon([(IX0, 885), (IX1, 885), (IX1, 955), (IX0, 955)], fill=(*ink, 205))
    img = Image.alpha_composite(img, ov)

    # Deep dark subterranean water channel at bottom (y: 955 -> IY1)
    img = draw_water_ripples(img, IX0, 955, IX1, IY1, w2, ink, rng, density=1.2, choppy=True)
    ov2 = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d2 = ImageDraw.Draw(ov2)
    # Water seepage drips trickling down through cracks from dry bed into subterranean channel
    for sx in (260, 415, 565, 705):
        d2.line([(sx, 885), (sx, 975)], fill=(*paper, 175), width=3)
        d2.ellipse([sx - 4, 968, sx + 4, 980], fill=(*paper, 210))
    return Image.alpha_composite(img, ov2)


def scene_gua_49(img, pal, rng):
    """泽火革 (上兑下离): Steaming circular cauldron-lake over roaring vermilion furnace fire, with celestial armillary calendar ring."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Atmospheric steam & furnace glow
    img = add_wash_layer(img, lambda d: [
        d.ellipse([180, 180, 780, 740], fill=(*w1, 56)),
        d.ellipse([220, 780, 740, 1220], fill=(*acc, 95)),
    ], blur=38)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Archaic celestial armillary / calendar ring in upper sky (治历明时)
    ax, ay = 435, 345
    for r, w in [(165, 3), (144, 2), (104, 2)]:
        d.ellipse([ax - r, ay - r, ax + r, ay + r], outline=(*ink, 175), width=w)
    # 12 solar-term / earthly-branch graduation ticks around calendar ring
    for k in range(12):
        ang = (k / 12.0) * math.tau
        d.line([(ax + math.cos(ang) * 144, ay + math.sin(ang) * 144),
                (ax + math.cos(ang) * 165, ay + math.sin(ang) * 165)], fill=(*ink, 210), width=3)
    # Tilted ecliptic meridian ellipse inside armillary
    d.ellipse([ax - 150, ay - 62, ax + 150, ay + 62], outline=(*w2, 185), width=3)
    d.ellipse([ax - 22, ay - 22, ax + 22, ay + 22], fill=(*acc, 215), outline=(*ink, 235), width=2)

    # Billowing transformation steam clouds rising from the boiling lake
    for (cx, cy, sc, fl) in [(310, 565, 1.35, 1), (610, 545, 1.3, -1), (470, 625, 1.45, 1)]:
        draw_scroll_cloud(d, cx, cy, sc, ink, paper, alpha=205, flip=fl)

    # Steaming rocky cauldron-lake basin (上兑 — y: 690 -> 905)
    basin_rim = smooth_poly([
        (130, 775), (265, 725), (480, 712), (695, 725), (830, 775),
        (775, 890), (480, 915), (185, 890),
    ], iters=2)
    d.polygon(basin_rim, fill=(*w1, 195), outline=(*ink, 245))
    # Churning boiling lake surface inside basin
    d.ellipse([175, 735, 785, 845], fill=(*w1, 145), outline=(*ink, 230), width=3)
    for k in range(6):
        yy = 755 + k * 14
        pts = [(x, yy + math.sin(x * 0.065 + k) * 5) for x in range(215, 745, 14)]
        d.line(pts, fill=(*paper, 200), width=2, joint="curve")

    # Roaring vermilion furnace fire erupting directly beneath the lakebed (泽中有火，水火相息)
    d.polygon([(205, 1135), (755, 1135), (710, 1165), (250, 1165)], fill=(*ink, 225))
    draw_flame_tongues(d, 480, 1138, 420, 260, pal, rng, count=15)

    # Rising steam ribbons curling upward from boiling water
    for dx in (-150, -65, 25, 115, 185):
        spts = [(480 + dx + math.sin(u * 5.0 + dx) * 18, 765 - u * 255) for u in [k / 14.0 for k in range(15)]]
        d.line(spts, fill=(*ink, 145), width=3, joint="curve")

    return Image.alpha_composite(img, ov)


def scene_gua_55(img, pal, rng):
    """雷火丰 (上震下离): Blazing zenith noon sun (with subtle crescent rim) & crackling thunderbolts above bountiful pavilion valley."""
    w1, w2, acc, ink, paper = pal["wash1"], pal["wash2"], pal["accent"], pal["ink"], pal["paper"]

    # Rich amber-storm sky
    img = add_wash_layer(img, lambda d: [
        d.rectangle([IX0, IY0, IX1, 560], fill=(*w2, 72)),
        d.ellipse([260, 220, 820, 740], fill=(*w1, 78)),
    ], blur=34)

    # Grand blazing noon sun (宜日中) at upper-center-right
    img = draw_woodblock_sun(img, 555, 435, 92, pal, rays=24, ray_len=130)

    # Subtle shadow crescent rim on sun edge (日中则昃，月盈则食)
    ov_sun = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ds = ImageDraw.Draw(ov_sun)
    ds.arc([555 - 92, 435 - 92, 555 + 92, 435 + 92], 315, 65, fill=(*ink, 210), width=10)
    img = Image.alpha_composite(img, ov_sun)

    # Bountiful terraced mountain valley below
    r_mid = generate_ridge_points(IX0, IX1, 835, [(0.2, 165, 0.2), (0.52, 110, 0.24), (0.82, 175, 0.2)], rng)
    img = draw_mountain_layer(img, r_mid, 1050, w1, 155, ink, hatch_density=1.0, moss_dots=True, outline_w=3, rng=rng)
    r_fg = generate_ridge_points(IX0, IX1, 1065, [(0.3, 90, 0.28), (0.74, 105, 0.26)], rng)
    img = draw_mountain_layer(img, r_fg, IY1, w2, 175, ink, hatch_density=1.05, moss_dots=True, outline_w=3, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Dark storm clouds crowning the top & forked lightning bolts (雷电皆至)
    for (cx, cy, sc, fl) in [(365, 195, 1.35, 1), (695, 215, 1.35, -1), (530, 165, 1.25, 1)]:
        draw_scroll_cloud(d, cx, cy, sc, ink, w2, alpha=215, flip=fl)
    draw_lightning_bolt(d, 355, 230, 295, 685, ink, paper, rng, width=6, branches=True)
    draw_lightning_bolt(d, 725, 245, 765, 690, ink, paper, rng, width=5, branches=True)

    # Grand multi-tiered abundance pavilion (丰其屋) in center valley
    draw_pavilion(d, 485, 965, 1.25, ink, w1, lantern_rgb=acc)

    # Tall ripening golden grain sheaves in foreground corners
    for gx in (140, 175, 210, 755, 790, 825):
        sway = 22 if gx < 480 else -22
        d.line([(gx, IY1), (gx + sway, 1040)], fill=(*ink, 225), width=4)
        for k in range(5):
            ey = 1045 + k * 14
            ex = gx + sway * (1.0 - k * 0.14)
            d.ellipse([ex - 10, ey - 5, ex + 10, ey + 5], fill=(*w1, 220), outline=(*ink, 210), width=1)

    return Image.alpha_composite(img, ov)


def scene_gua_59(img, pal, rng):
    """风水涣 (上巽下坎): Sweeping wind ribbons dispersing river waves, carrying a single-sail wooden boat across the great river."""
    w1, w2, ink, paper = pal["wash1"], pal["wash2"], pal["ink"], pal["paper"]

    # Crisp breezy sky
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 500], fill=(*w2, 38)), blur=26)

    # Distant serene temple shore across the great river (王假有庙)
    far_s = generate_ridge_points(IX0, IX1, 515, [(0.24, 125, 0.2), (0.62, 85, 0.22)], rng)
    img = draw_mountain_layer(img, far_s, 565, w2, 125, ink, hatch_density=0.7, moss_dots=True, outline_w=2, rng=rng)

    # Wide expanse of open river water with dispersing ripple patterns (风行水上)
    img = draw_water_ripples(img, IX0, 545, IX1, IY1, w1, ink, rng, density=1.1, choppy=True)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Distant ancestral temple pavilion on far shore
    draw_pavilion(d, 255, 455, 0.75, ink, w1)

    # Sweeping diagonal calligraphic wind gusts across sky & river surface (上巽)
    for (y0, y1, amp) in [(245, 195, 22), (320, 265, 26), (415, 355, 20), (635, 585, 18)]:
        pts = [(x, y0 + (y1 - y0) * ((x - IX0) / (IX1 - IX0)) + math.sin(x * 0.015) * amp)
               for x in range(IX0 + 25, IX1 - 25, 16)]
        d.line(pts, fill=(*ink, 145), width=2, joint="curve")
        # Flowing curl at right end
        ex, ey = pts[-1]
        d.arc([ex - 32, ey - 16, ex + 10, ey + 20], 220, 500, fill=(*ink, 155), width=2)

    # Graceful Ming single-sail wooden riverboat gliding smoothly across the great river (利涉大川)
    draw_scholar_boat(d, 465, 865, 1.45, ink, w2, sail=True, paper_rgb=paper)

    # Radiating dispersing wake-ripples trailing behind the boat
    for dy, span in [(28, 160), (54, 240), (84, 320)]:
        d.arc([465 - span, 865 + dy - 18, 465 + span, 865 + dy + 28], 12, 168, fill=(*paper, 210), width=3)
        d.arc([465 - span, 865 + dy - 14, 465 + span, 865 + dy + 32], 12, 168, fill=(*ink, 185), width=2)

    # Foreground wind-bent reeds on lower-left shore
    shore = smooth_poly([(IX0, 1060), (275, 1110), (315, IY1), (IX0, IY1)], iters=2)
    d.polygon(shore, fill=(*w2, 185), outline=(*ink, 235))
    for rx in (110, 138, 165, 195, 225):
        pts = [(rx, IY1), (rx + 42, 1065), (rx + 95, 995 + rng.uniform(-25, 25))]
        d.line(pts, fill=(*ink, 215), width=3, joint="curve")

    return Image.alpha_composite(img, ov)


def scene_gua_62(img, pal, rng):
    """雷山小过 (上震下艮): Rumbling thunderclouds high above, low mist-wrapped ridge below, flock of swallows banking downward (飞鸟遗音，宜下不宜上)."""
    w1, w2, ink, paper = pal["wash1"], pal["wash2"], pal["ink"], pal["paper"]

    # High storm-laden upper sky (上震)
    img = add_wash_layer(img, lambda d: d.rectangle([IX0, IY0, IX1, 460], fill=(*w1, 96)), blur=28)

    # Low sheltered mountain ridge across lower third (下艮)
    far_r = generate_ridge_points(IX0, IX1, 860, [(0.22, 145, 0.22), (0.58, 120, 0.24), (0.86, 160, 0.18)], rng)
    img = draw_mountain_layer(img, far_r, 1060, w1, 135, ink, hatch_density=0.9, moss_dots=True, outline_w=3, rng=rng)
    img = draw_mist_band(img, 885, 110, paper, alpha=165, rng=rng)

    fg_r = generate_ridge_points(IX0, IX1, 1055, [(0.18, 125, 0.22), (0.78, 145, 0.22)], rng)
    img = draw_mountain_layer(img, fg_r, IY1, w2, 195, ink, hatch_density=1.15, moss_dots=True, outline_w=4, rng=rng)

    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)

    # Heavy brooding thunderclouds & high lightning crackling near top border (不宜上)
    for (cx, cy, sc, fl) in [(430, 195, 1.4, 1), (710, 225, 1.4, -1), (575, 290, 1.25, 1)]:
        draw_scroll_cloud(d, cx, cy, sc, ink, w1, alpha=215, flip=fl)
    draw_lightning_bolt(d, 640, 220, 685, 425, ink, paper, rng, width=5, branches=False)

    # Graceful descending V-arc of ink-wash swallows/birds banking gently downward toward the sheltered pines (飞鸟遗音，宜下)
    birds = [
        (330, 515, 1.55, 0.22),
        (455, 575, 1.45, 0.26),
        (585, 645, 1.35, 0.24),
        (395, 650, 1.15, 0.20),
        (515, 715, 1.20, 0.18),
        (685, 735, 1.10, 0.15),
        (275, 610, 1.05, 0.24),
    ]
    for (bx, by, sc, tilt) in birds:
        draw_bird(d, bx, by, sc, ink, tilt=tilt)

    # Subtle trailing calligraphy sound-wave arcs behind leading birds (遗音)
    for (ax, ay) in [(310, 505), (435, 565), (565, 635)]:
        d.arc([ax - 45, ay - 28, ax + 15, ay + 18], 130, 240, fill=(*ink, 115), width=2)

    # Sheltered valley pines welcoming the descending birds
    draw_gnarled_pine(d, 210, 1085, 215, 0.25, ink, w1, rng, scale=0.88)
    draw_gnarled_pine(d, 760, 1075, 205, -0.28, ink, w1, rng, scale=0.85)

    return Image.alpha_composite(img, ov)


SCENES = {
    "gua-01": scene_gua_01,
    "gua-04": scene_gua_04,
    "gua-08": scene_gua_08,
    "gua-10": scene_gua_10,
    "gua-11": scene_gua_11,
    "gua-13": scene_gua_13,
    "gua-17": scene_gua_17,
    "gua-22": scene_gua_22,
    "gua-24": scene_gua_24,
    "gua-27": scene_gua_27,
    "gua-29": scene_gua_29,
    "gua-30": scene_gua_30,
    "gua-33": scene_gua_33,
    "gua-39": scene_gua_39,
    "gua-44": scene_gua_44,
    "gua-47": scene_gua_47,
    "gua-49": scene_gua_49,
    "gua-55": scene_gua_55,
    "gua-59": scene_gua_59,
    "gua-62": scene_gua_62,
}


# ---------------------------------------------------------------------------
# Export, Adaptive WebP Compression, Manifest & Self-QA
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


def render_contact_sheet(out_path="/tmp/batch-18-contact-sheet.png"):
    cols, rows = 5, 4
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
    parser = argparse.ArgumentParser(description="Generate Wave 2 Batch 18 Hexagram Woodblock Plates")
    parser.add_argument("--only", help="Comma-separated list of IDs to render (e.g. gua-01,gua-11,gua-29,gua-49)")
    args = parser.parse_args()

    verify_ownership_and_source()
    only_ids = set(x.strip() for x in args.only.split(",") if x.strip()) if args.only else None

    FIX_MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    manifest = {}

    for idx, (cid, name, label, up, lo, side, pal_key) in enumerate(TARGETS):
        if only_ids is not None and cid not in only_ids:
            continue
        seed = 18000 + idx * 149 + sum(ord(ch) for ch in cid)
        rng = random.Random(seed)
        pal = PALETTES[pal_key]

        paper = make_mulberry_paper(pal["paper"], seed)
        scene = SCENES[cid](paper.copy(), pal, rng)
        img = clip_to_inner_frame(paper, scene)
        img = draw_woodblock_frame(img, pal, rng)
        img = draw_cartouche(img, name, label, up, lo, side, pal, rng)

        out = img.convert("RGB").resize((OUT_W, OUT_H), Image.Resampling.LANCZOS)
        out = ImageEnhance.Contrast(out).enhance(1.08)
        out = out.filter(ImageFilter.UnsharpMask(radius=0.8, percent=55, threshold=2))

        out_path = IMG_DIR / f"{cid}.webp"
        sz, q = save_webp_under_budget(out, out_path)
        print(f"Rendered {cid} ({label}) -> {sz/1024:.1f} KB (q={q})")

        manifest[cid] = {
            "v": 4,
            "file": f"img/cards/{cid}.webp",
            "title": f"《周易》{name}卦（{label}）明清木刻山水版画",
            "license": "CC BY-SA 4.0 (Original Project Plate)",
            "artist": "MysteryGacha Archival Plate Studio",
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
        }

    if only_ids is not None:
        print("\n(--only mode: skipped manifest write & full contact sheet)")
        return

    FIX_MANIFEST_PATH.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nWrote manifest -> {FIX_MANIFEST_PATH}")

    # Full Self-QA Gate across all 20 plates + dHash against ALL cards in img/cards/
    all_hashes = {}
    for p in sorted(IMG_DIR.glob("*.webp")):
        all_hashes[p.stem] = compute_metrics(p)

    target_ids = [t[0] for t in TARGETS]
    failures = []
    print("\n=== Batch 18 Self-QA Metrics ===")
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
    print("\nALL 20 PLATES PASSED EVERY QA GATE!")


if __name__ == "__main__":
    main()
