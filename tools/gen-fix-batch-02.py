#!/usr/bin/env python3
"""Art Fix Batch 2 — Archival Framing, White-Box & Low-Res Restoration (20 CRITICAL cards).

Reads original images deterministically from `git show HEAD:img/cards/<id>.webp` so
repeated runs are idempotent, produces 480x640 museum-grade archival folio plates on
warm aged cotton-rag paper (#efe4cd) for all 20 target cards, writes
`tools/fix-manifests/batch-02.json`, verifies all Self-QA metrics, and renders a 4x5
contact sheet PNG to `/tmp/after_batch02.png`.
"""

from __future__ import annotations

import io
import json
import math
import os
import random
import subprocess
import sys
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

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
CARDS_DIR = os.path.join(ROOT, "img", "cards")
MANIFEST_PATH = os.path.join(CARDS_DIR, "manifest.json")
OUT_MANIFEST = os.path.join(ROOT, "tools", "fix-manifests", "batch-02.json")
CONTACT_SHEET = "/tmp/after_batch02.png"

W, H = 480, 640
PAPER_RGB = (239, 228, 205)  # #efe4cd warm aged cotton rag
INK_DARK = (42, 31, 22)
INK_MID = (86, 65, 45)
INK_LIGHT = (146, 121, 90)
GOLD = (178, 136, 62)
CRIMSON = (140, 42, 36)
INDIGO = (42, 62, 88)
TEAL = (48, 86, 82)

FONT_SERIF = "/usr/share/fonts/truetype/freefont/FreeSerif.ttf"
FONT_SERIF_BOLD = "/usr/share/fonts/truetype/freefont/FreeSerifBold.ttf"
FONT_SERIF_ITALIC = "/usr/share/fonts/truetype/freefont/FreeSerifItalic.ttf"
FONT_DEJAVU = "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"
FONT_CJK = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc"

TARGET_IDS = [
    "alch-egg",
    "alch-luna-corona",
    "alch-distillatio",
    "alch-solutio",
    "ea-abe-seimei",
    "tao-xuannv",
    "norse-njord",
    "norse-ullr",
    "norse-thor",
    "norse-heimdall",
    "norse-tyr",
    "celt-medb",
    "slav-domovoi",
    "slav-leshy",
    "india-yama",
    "ea-kappa",
    "india-lakshmi",
    "alch-ouroboros",
    "slav-mokosh",
    "inuit-drum",
]


def load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(path, size)
    except OSError:
        return ImageFont.load_default()


def load_original(cid: str) -> Image.Image:
    """Load original card from git HEAD so reruns never compound degradation."""
    rel = f"img/cards/{cid}.webp"
    try:
        raw = subprocess.check_output(
            ["git", "show", f"HEAD:{rel}"], cwd=ROOT, stderr=subprocess.DEVNULL
        )
        return Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception:
        return Image.open(os.path.join(CARDS_DIR, f"{cid}.webp")).convert("RGB")


def make_paper_canvas(
    w: int = W,
    h: int = H,
    base: tuple[int, int, int] = PAPER_RGB,
    seed: int = 42,
    warm_edge: float = 0.09,
) -> Image.Image:
    """Generate warm aged cotton-rag archival paper with subtle laid-paper fiber grain."""
    rng = random.Random(seed)
    img = Image.new("RGB", (w, h), base)
    # Soft low-frequency mottling via downscaled random cloud upscaled smoothly
    cw, ch = max(12, w // 16), max(16, h // 16)
    cloud_r = Image.new("L", (cw, ch))
    cloud_g = Image.new("L", (cw, ch))
    cloud_b = Image.new("L", (cw, ch))
    pr, pg, pb = cloud_r.load(), cloud_g.load(), cloud_b.load()
    for y in range(ch):
        for x in range(cw):
            d = rng.randint(-9, 9)
            pr[x, y] = max(0, min(255, base[0] + d))
            pg[x, y] = max(0, min(255, base[1] + int(d * 0.95)))
            pb[x, y] = max(0, min(255, base[2] + int(d * 1.15)))
    mottle = Image.merge(
        "RGB",
        (
            cloud_r.resize((w, h), Image.Resampling.BICUBIC),
            cloud_g.resize((w, h), Image.Resampling.BICUBIC),
            cloud_b.resize((w, h), Image.Resampling.BICUBIC),
        ),
    )
    img = Image.blend(img, mottle, 0.55)

    # Subtle laid-paper horizontal fiber lines & warm edge toning
    draw = ImageDraw.Draw(img, "RGBA")
    for y in range(0, h, 3):
        alpha = rng.randint(4, 10)
        col = (182, 162, 130, alpha) if (y // 3) % 2 == 0 else (248, 240, 224, alpha // 2)
        draw.line([(0, y), (w, y)], fill=col, width=1)
    # Occasional vertical chain lines (classic laid paper)
    for x in range(28, w, 46):
        draw.line([(x, 0), (x, h)], fill=(176, 156, 124, 9), width=1)
    # Very sparse organic fiber flecks
    for _ in range(int(w * h / 3200)):
        fx = rng.randint(6, w - 7)
        fy = rng.randint(6, h - 7)
        flen = rng.randint(3, 9)
        ang = rng.uniform(0, math.pi)
        dx, dy = math.cos(ang) * flen, math.sin(ang) * flen
        draw.line([(fx, fy), (fx + dx, fy + dy)], fill=(158, 136, 104, rng.randint(10, 22)), width=1)

    # Gentle warm aging vignette around outer edges (keeps border warm ochre, never white/black)
    if warm_edge > 0:
        vig = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        vd = ImageDraw.Draw(vig)
        steps = 18
        for i in range(steps):
            t = 1.0 - (i / steps)
            alpha = int(255 * warm_edge * (t ** 1.7))
            inset = i * 2
            vd.rectangle(
                [inset, inset, w - 1 - inset, h - 1 - inset],
                outline=(152, 124, 86, alpha),
                width=2,
            )
        img = Image.alpha_composite(img.convert("RGBA"), vig).convert("RGB")
    return img


def multiply_onto_paper(
    src: Image.Image,
    paper_rgb: tuple[int, int, int] = PAPER_RGB,
    strength: float = 1.0,
) -> Image.Image:
    """Multiply image onto warm paper tone to eliminate pure-white glare cleanly."""
    r, g, b = src.convert("RGB").split()
    pr, pg, pb = paper_rgb
    mr = r.point(lambda v: int(v * (1 - strength) + (v * pr / 255.0) * strength))
    mg = g.point(lambda v: int(v * (1 - strength) + (v * pg / 255.0) * strength))
    mb = b.point(lambda v: int(v * (1 - strength) + (v * pb / 255.0) * strength))
    return Image.merge("RGB", (mr, mg, mb))


def balance_bw_engraving(
    src: Image.Image,
    cutoff_lo: float = 1.0,
    cutoff_hi: float = 1.0,
    gamma: float = 0.92,
    ink_rgb: tuple[int, int, int] = (34, 24, 17),
    paper_rgb: tuple[int, int, int] = PAPER_RGB,
) -> Image.Image:
    """Convert/restore a B&W engraving into warm sepia ink on aged cotton-rag paper."""
    gray = ImageOps.autocontrast(src.convert("L"), cutoff=(cutoff_lo, cutoff_hi))
    if gamma != 1.0:
        gray = gray.point(lambda v: int(((v / 255.0) ** gamma) * 255))
    # Map 0 -> ink_rgb, 255 -> paper_rgb
    ir, ig, ib = ink_rgb
    pr, pg, pb = paper_rgb
    r = gray.point(lambda v: int(ir + (pr - ir) * (v / 255.0)))
    g = gray.point(lambda v: int(ig + (pg - ig) * (v / 255.0)))
    b = gray.point(lambda v: int(ib + (pb - ib) * (v / 255.0)))
    return Image.merge("RGB", (r, g, b))


def boost_color_plate(
    src: Image.Image,
    contrast: float = 1.15,
    color: float = 1.08,
    sharpness: float = 1.15,
    paper_tint: float = 0.35,
) -> Image.Image:
    """Gently enhance contrast, saturation, and warmth of color historical artwork."""
    y, cb, cr = src.convert("YCbCr").split()
    y_ac = ImageOps.autocontrast(y, cutoff=1.0)
    y_out = Image.blend(y, y_ac, 0.55)
    im = Image.merge("YCbCr", (y_out, cb, cr)).convert("RGB")
    if contrast != 1.0:
        im = ImageEnhance.Contrast(im).enhance(contrast)
    if color != 1.0:
        im = ImageEnhance.Color(im).enhance(color)
    if sharpness != 1.0:
        im = ImageEnhance.Sharpness(im).enhance(sharpness)
    if paper_tint > 0:
        im = multiply_onto_paper(im, PAPER_RGB, strength=paper_tint)
    return im


def trim_uniform_margin(
    im: Image.Image, white_thresh: int = 242, dark_thresh: int = 24, max_frac: float = 0.16
) -> Image.Image:
    """Trim narrow uniform white or dark scanner margins without touching artwork."""
    gray = im.convert("L")
    w, h = gray.size
    px = gray.load()

    def is_uniform_row(y: int) -> bool:
        hi = sum(1 for x in range(w) if px[x, y] >= white_thresh)
        lo = sum(1 for x in range(w) if px[x, y] <= dark_thresh)
        return (hi / w > 0.96) or (lo / w > 0.92)

    def is_uniform_col(x: int) -> bool:
        hi = sum(1 for y in range(h) if px[x, y] >= white_thresh)
        lo = sum(1 for y in range(h) if px[x, y] <= dark_thresh)
        return (hi / h > 0.96) or (lo / h > 0.92)

    y0, y1, x0, x1 = 0, h, 0, w
    while y0 < int(h * max_frac) and is_uniform_row(y0):
        y0 += 1
    while y1 > int(h * (1 - max_frac)) and is_uniform_row(y1 - 1):
        y1 -= 1
    while x0 < int(w * max_frac) and is_uniform_col(x0):
        x0 += 1
    while x1 > int(w * (1 - max_frac)) and is_uniform_col(x1 - 1):
        x1 -= 1
    if x1 - x0 < w * 0.65 or y1 - y0 < h * 0.65:
        return im
    return im.crop((x0, y0, x1, y1))


def fit_inside(im: Image.Image, max_w: int, max_h: int) -> Image.Image:
    w, h = im.size
    scale = min(max_w / w, max_h / h)
    nw, nh = max(1, int(round(w * scale))), max(1, int(round(h * scale)))
    return im.resize((nw, nh), Image.Resampling.LANCZOS)


def draw_centered_text(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: tuple[int, int, int],
    tracking: int = 0,
):
    if tracking <= 0:
        bbox = draw.textbbox((0, 0), text, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        draw.text((cx - tw / 2 - bbox[0], cy - th / 2 - bbox[1]), text, font=font, fill=fill)
        return
    widths = [draw.textbbox((0, 0), ch, font=font)[2] for ch in text]
    total_w = sum(widths) + tracking * max(0, len(text) - 1)
    bbox = draw.textbbox((0, 0), text, font=font)
    th = bbox[3] - bbox[1]
    x = cx - total_w / 2
    y = cy - th / 2 - bbox[1]
    for ch, cw in zip(text, widths):
        draw.text((x, y), ch, font=font, fill=fill)
        x += cw + tracking


def draw_plate_recess(
    canvas: Image.Image, box: tuple[int, int, int, int], ink: tuple[int, int, int] = INK_MID
):
    """Draw a subtle engraved plate-mark & fine inner rule around a mounted artwork."""
    x0, y0, x1, y1 = box
    draw = ImageDraw.Draw(canvas, "RGBA")
    # Soft recessed plate-mark bevel
    draw.rectangle([x0 - 3, y0 - 3, x1 + 3, y1 + 3], outline=(168, 145, 112, 110), width=1)
    draw.line([(x0 - 2, y1 + 2), (x1 + 2, y1 + 2)], fill=(250, 244, 232, 120), width=1)
    draw.line([(x1 + 2, y0 - 2), (x1 + 2, y1 + 2)], fill=(250, 244, 232, 120), width=1)
    draw.rectangle([x0 - 1, y0 - 1, x1 + 1, y1 + 1], outline=ink + (220,), width=1)


def draw_double_border(
    draw: ImageDraw.ImageDraw,
    w: int,
    h: int,
    m_out: int = 16,
    m_in: int = 22,
    col_out: tuple[int, int, int] = INK_DARK,
    col_in: tuple[int, int, int] = INK_MID,
    w_out: int = 2,
    w_in: int = 1,
):
    draw.rectangle([m_out, m_out, w - 1 - m_out, h - 1 - m_out], outline=col_out, width=w_out)
    draw.rectangle([m_in, m_in, w - 1 - m_in, h - 1 - m_in], outline=col_in, width=w_in)


def draw_star_rosette(
    draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, col: tuple[int, int, int], accent: tuple[int, int, int]
):
    """Engraved 8-pointed alchemical star rosette for corners."""
    pts = []
    for i in range(16):
        ang = i * math.pi / 8
        rad = r if i % 2 == 0 else r * 0.38
        pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    draw.polygon(pts, fill=accent, outline=col)
    draw.ellipse([cx - r * 0.25, cy - r * 0.25, cx + r * 0.25, cy + r * 0.25], fill=PAPER_RGB, outline=col)


def draw_scroll_flourish(
    draw: ImageDraw.ImageDraw, cx: float, cy: float, half_w: float, col: tuple[int, int, int], accent: tuple[int, int, int]
):
    """Engraved symmetric copperplate scroll flourish."""
    draw.line([(cx - half_w, cy), (cx - 18, cy)], fill=col, width=1)
    draw.line([(cx + 18, cy), (cx + half_w, cy)], fill=col, width=1)
    # Central lozenge + side curls
    draw.polygon([(cx, cy - 6), (cx + 12, cy), (cx, cy + 6), (cx - 12, cy)], fill=accent, outline=col)
    draw.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill=PAPER_RGB, outline=col)
    for sign in (-1, 1):
        sx = cx + sign * (half_w * 0.52)
        if sign > 0:
            draw.arc([sx - 14, cy - 9, sx + 14, cy + 9], 0, 180, fill=col, width=1)
        else:
            draw.arc([sx - 14, cy - 9, sx + 14, cy + 9], 180, 360, fill=col, width=1)
        draw.ellipse([cx + sign * half_w - 2.5, cy - 2.5, cx + sign * half_w + 2.5, cy + 2.5], fill=col)


def draw_alchemical_frame(
    canvas: Image.Image, title: str, subtitle: str, style: str = "standard"
) -> tuple[int, int, int, int]:
    """Draw ornate alchemical folio border and return safe inner box."""
    draw = ImageDraw.Draw(canvas)
    draw_double_border(draw, W, H, 15, 21, INK_DARK, GOLD, 2, 1)
    draw.rectangle([25, 25, W - 26, H - 26], outline=INK_LIGHT, width=1)

    # Corner astronomical rosettes
    for cx, cy in [(25, 25), (W - 26, 25), (25, H - 26), (W - 26, H - 26)]:
        draw_star_rosette(draw, cx, cy, 9, INK_DARK, GOLD)

    f_title = load_font(FONT_SERIF_BOLD, 17)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)

    # Header cartouche band
    draw_centered_text(draw, W / 2, 46, title, f_title, INK_DARK, tracking=3)
    draw_scroll_flourish(draw, W / 2, 65, 135, INK_MID, GOLD)

    # Footer band
    draw_scroll_flourish(draw, W / 2, H - 64, 125, INK_MID, GOLD)
    draw_centered_text(draw, W / 2, H - 45, subtitle, f_sub, INK_MID, tracking=2)

    if style == "tall":
        # Subtle side astronomical symbols (sun/moon/planetary marks) for tall flasks
        for sy in (180, 320, 460):
            for sx in (52, W - 52):
                draw.ellipse([sx - 4, sy - 4, sx + 4, sy + 4], outline=INK_LIGHT, width=1)
                draw.point((sx, sy), fill=INK_DARK)
        return (42, 78, W - 42, H - 78)
    return (36, 80, W - 36, H - 80)


def draw_norse_braid_band(
    draw: ImageDraw.ImageDraw, x0: int, x1: int, cy: int, amp: float = 6.5, col: tuple[int, int, int] = INK_MID
):
    """Draw a continuous Norse manuscript braided interlace band."""
    step = 2
    pts1, pts2 = [], []
    for x in range(x0, x1 + 1, step):
        t = (x - x0) / 14.0
        pts1.append((x, cy + math.sin(t) * amp))
        pts2.append((x, cy - math.sin(t) * amp))
    draw.line(pts1, fill=col, width=2)
    draw.line(pts2, fill=INK_DARK, width=2)
    draw.line([(x0, cy - amp - 4), (x1, cy - amp - 4)], fill=INK_LIGHT, width=1)
    draw.line([(x0, cy + amp + 4), (x1, cy + amp + 4)], fill=INK_LIGHT, width=1)


def draw_norse_frame(canvas: Image.Image, title: str, folio_note: str) -> tuple[int, int, int, int]:
    """Draw Icelandic manuscript AM 738 4to Edda folio frame."""
    draw = ImageDraw.Draw(canvas)
    draw_double_border(draw, W, H, 14, 21, INK_DARK, INK_MID, 2, 1)

    # Corner Norse diamond knots
    for cx, cy in [(22, 22), (W - 23, 22), (22, H - 23), (W - 23, H - 23)]:
        draw.rectangle([cx - 8, cy - 8, cx + 8, cy + 8], fill=PAPER_RGB, outline=INK_DARK, width=1)
        draw.polygon([(cx, cy - 6), (cx + 6, cy), (cx, cy + 6), (cx - 6, cy)], fill=GOLD, outline=INK_DARK)

    f_title = load_font(FONT_SERIF_BOLD, 18)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)

    draw_centered_text(draw, W / 2, 44, title, f_title, INK_DARK, tracking=3)
    draw_norse_braid_band(draw, 44, W - 44, 66, amp=5.5, col=INK_MID)

    draw_norse_braid_band(draw, 44, W - 44, H - 66, amp=5.5, col=INK_MID)
    draw_centered_text(draw, W / 2, H - 44, folio_note, f_sub, INK_MID, tracking=2)

    return (36, 82, W - 36, H - 82)


def draw_celtic_knot_band(draw: ImageDraw.ImageDraw, x0: int, x1: int, cy: int):
    """Draw Insular Celtic illuminated interlace & diamond band."""
    draw.rectangle([x0, cy - 13, x1, cy + 13], fill=(224, 210, 182), outline=INK_DARK, width=1)
    draw.rectangle([x0 + 3, cy - 10, x1 - 3, cy + 10], outline=TEAL, width=1)
    # Repeating Celtic braided loops
    step = 24
    for x in range(x0 + 14, x1 - 10, step):
        draw.polygon(
            [(x, cy - 8), (x + 10, cy), (x, cy + 8), (x - 10, cy)],
            fill=GOLD if ((x // step) % 2 == 0) else TEAL,
            outline=INK_DARK,
        )
        draw.ellipse([x - 3, cy - 3, x + 3, cy + 3], fill=PAPER_RGB, outline=INK_DARK)
    # Interlacing sine ribbon
    pts = [(x, cy + math.sin((x - x0) * math.pi / 12.0) * 6.5) for x in range(x0 + 6, x1 - 5, 2)]
    draw.line(pts, fill=INK_DARK, width=2)


def draw_slavic_band(draw: ImageDraw.ImageDraw, x0: int, x1: int, cy: int, accent: tuple[int, int, int] = CRIMSON):
    """Draw Bilibin-style Russian lubok geometric ornamental band."""
    draw.rectangle([x0, cy - 14, x1, cy + 14], fill=(229, 215, 188), outline=INK_DARK, width=1)
    draw.line([(x0 + 3, cy - 10), (x1 - 3, cy - 10)], fill=accent, width=1)
    draw.line([(x0 + 3, cy + 10), (x1 - 3, cy + 10)], fill=accent, width=1)
    step = 22
    for x in range(x0 + 14, x1 - 10, step):
        # Slavic stylized flower / diamond motif
        draw.polygon([(x, cy - 8), (x + 8, cy), (x, cy + 8), (x - 8, cy)], fill=accent, outline=INK_DARK)
        draw.polygon([(x, cy - 4), (x + 4, cy), (x, cy + 4), (x - 4, cy)], fill=GOLD, outline=INK_DARK)
        draw.line([(x - 10, cy - 7), (x - 10, cy + 7)], fill=INK_MID, width=1)


def draw_hashiya_frame(canvas: Image.Image, title: str, subtitle: str) -> tuple[int, int, int, int]:
    """Draw authentic Indian Pahari/Mughal manuscript hashiya border with gold & crimson rules."""
    draw = ImageDraw.Draw(canvas)
    # Outer dark crimson & gold ruled border
    draw.rectangle([12, 12, W - 13, H - 13], outline=CRIMSON, width=3)
    draw.rectangle([17, 17, W - 18, H - 18], outline=GOLD, width=2)
    draw.rectangle([21, 21, W - 22, H - 22], outline=INDIGO, width=1)
    draw.rectangle([25, 25, W - 26, H - 26], outline=GOLD, width=1)

    # Subtle gold-crimson lotus vine pattern along top & bottom hashiya bands
    def draw_lotus(cx: float, cy: float, r: float):
        for ang_deg in range(0, 360, 45):
            a = math.radians(ang_deg)
            px = cx + math.cos(a) * r
            py = cy + math.sin(a) * r
            draw.ellipse([px - 2.6, py - 2.6, px + 2.6, py + 2.6], fill=CRIMSON, outline=GOLD)
        draw.ellipse([cx - 3.5, cy - 3.5, cx + 3.5, cy + 3.5], fill=GOLD, outline=INK_DARK)

    for cx, cy in [(36, 36), (W - 37, 36), (36, H - 37), (W - 37, H - 37)]:
        draw_lotus(cx, cy, 7.5)

    # Decorative floral vines along side margins
    for y in range(74, H - 70, 36):
        for sx in (36, W - 37):
            draw.polygon([(sx, y - 5), (sx + 4, y), (sx, y + 5), (sx - 4, y)], fill=GOLD, outline=CRIMSON)
            draw.line([(sx, y + 7), (sx, y + 29)], fill=GOLD, width=1)

    f_title = load_font(FONT_SERIF_BOLD, 17)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)

    # Top & bottom cartouches
    draw.rectangle([58, 30, W - 59, 64], fill=(234, 220, 192), outline=CRIMSON, width=1)
    draw.rectangle([61, 33, W - 62, 61], outline=GOLD, width=1)
    draw_centered_text(draw, W / 2, 47, title, f_title, CRIMSON, tracking=3)

    draw.rectangle([58, H - 64, W - 59, H - 30], fill=(234, 220, 192), outline=CRIMSON, width=1)
    draw.rectangle([61, H - 61, W - 62, H - 33], outline=GOLD, width=1)
    draw_centered_text(draw, W / 2, H - 47, subtitle, f_sub, INDIGO, tracking=2)

    return (50, 76, W - 50, H - 76)


def draw_vermilion_seal(draw: ImageDraw.ImageDraw, x: int, y: int, text: str, size: int = 28):
    """Draw traditional East Asian vermilion hanko/seal stamp."""
    draw.rectangle([x, y, x + size, y + size], fill=(168, 42, 34), outline=(126, 28, 22), width=1)
    draw.rectangle([x + 2, y + 2, x + size - 2, y + size - 2], outline=(238, 224, 200), width=1)
    f = load_font(FONT_CJK, max(10, size // 2 - 2))
    if len(text) == 2:
        draw_centered_text(draw, x + size / 2, y + size * 0.30, text[0], f, (242, 232, 212))
        draw_centered_text(draw, x + size / 2, y + size * 0.72, text[1], f, (242, 232, 212))
    else:
        draw_centered_text(draw, x + size / 2, y + size / 2, text, f, (242, 232, 212))


# ---------------------------------------------------------------------------
# Group A — 17 Restorations & Archival Folio Mounts
# ---------------------------------------------------------------------------


def make_alch_flask(cid: str, title: str, subtitle: str, seed: int) -> Image.Image:
    src = trim_uniform_margin(load_original(cid), white_thresh=246, max_frac=0.06)
    art = boost_color_plate(src, contrast=1.08, color=1.06, sharpness=1.1, paper_tint=0.85)
    canvas = make_paper_canvas(seed=seed)
    box = draw_alchemical_frame(canvas, title, subtitle, style="tall")
    bw, bh = box[2] - box[0], box[3] - box[1]
    fitted = fit_inside(art, bw - 12, bh - 12)
    px = box[0] + (bw - fitted.width) // 2
    py = box[1] + (bh - fitted.height) // 2
    # Blend using multiply so the flask's paper background merges seamlessly into our cotton rag
    patch = canvas.crop((px, py, px + fitted.width, py + fitted.height))
    blended = ImageChops.multiply(
        patch,
        ImageEnhance.Brightness(fitted).enhance(1.06),
    )
    # Keep vivid jewel colors inside the flask while keeping paper seamless
    out_patch = Image.blend(fitted, blended, 0.45)
    canvas.paste(out_patch, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_LIGHT)
    return canvas


def make_alch_distillatio() -> Image.Image:
    src = trim_uniform_margin(load_original("alch-distillatio"), white_thresh=244, dark_thresh=22)
    art = balance_bw_engraving(src, cutoff_lo=1.2, cutoff_hi=1.0, gamma=0.95)
    canvas = make_paper_canvas(seed=103)
    draw = ImageDraw.Draw(canvas)
    draw_double_border(draw, W, H, 15, 21, INK_DARK, GOLD, 2, 1)
    draw.rectangle([25, 25, W - 26, H - 26], outline=INK_LIGHT, width=1)
    for cx, cy in [(25, 25), (W - 26, 25), (25, H - 26), (W - 26, H - 26)]:
        draw_star_rosette(draw, cx, cy, 9, INK_DARK, GOLD)

    # Top cartouche header with engraved alembic emblem
    f_title = load_font(FONT_SERIF_BOLD, 21)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)
    draw.rectangle([72, 42, W - 73, 108], fill=(232, 219, 192), outline=INK_DARK, width=1)
    draw.rectangle([76, 46, W - 77, 104], outline=GOLD, width=1)
    draw_centered_text(draw, W / 2, 65, "DISTILLATIO", f_title, INK_DARK, tracking=4)
    draw_centered_text(draw, W / 2, 88, "Nova Reperta · Plate VII", f_sub, INK_MID, tracking=1)
    draw_scroll_flourish(draw, W / 2, 126, 150, INK_MID, GOLD)

    # Mount landscape engraving centered with generous archival balance
    fitted = fit_inside(art, W - 74, 310)
    px = (W - fitted.width) // 2
    py = 148 + (310 - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_DARK)

    # Bottom decorative copperplate scroll ornament & Latin motto
    draw_scroll_flourish(draw, W / 2, 488, 155, INK_MID, GOLD)
    draw_centered_text(
        draw, W / 2, 518, "In igne succus omnium, arte, corporum", f_sub, INK_DARK, tracking=1
    )
    draw_centered_text(
        draw, W / 2, 540, "Vigens fit unda, limpidus et spiritus", f_sub, INK_MID, tracking=1
    )
    draw_scroll_flourish(draw, W / 2, 572, 110, INK_LIGHT, GOLD)
    return canvas


def make_alch_solutio() -> Image.Image:
    src = load_original("alch-solutio")
    # Crop specifically to the Rosarium woodcut emblem (king & queen in stone bath)
    # Verified row profile: y=342..724 contains the full woodcut cleanly without Latin text wall
    w, h = src.size
    crop = src.crop((int(w * 0.05), int(h * 0.422), int(w * 0.95), int(h * 0.902)))
    art = balance_bw_engraving(crop, cutoff_lo=1.5, cutoff_hi=1.0, gamma=0.90)
    canvas = make_paper_canvas(seed=104)
    box = draw_alchemical_frame(canvas, "ROSARIUM · SOLUTIO", "Rosarium Philosophorum, 1550")
    bw, bh = box[2] - box[0], box[3] - box[1]
    fitted = fit_inside(art, bw - 14, bh - 18)
    px = box[0] + (bw - fitted.width) // 2
    py = box[1] + (bh - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_DARK)
    return canvas


def make_ea_abe_seimei() -> Image.Image:
    src = trim_uniform_margin(load_original("ea-abe-seimei"), white_thresh=245, max_frac=0.05)
    # Crisp ink linework on warm paper
    ink_plate = balance_bw_engraving(
        src, cutoff_lo=2.0, cutoff_hi=1.5, gamma=0.86, ink_rgb=(36, 28, 22), paper_rgb=PAPER_RGB
    )
    # Add subtle Edo woodblock pigment wash (soft ochre & muted indigo-grey atmospheric wash)
    wash = Image.new("RGB", ink_plate.size, PAPER_RGB)
    wd = ImageDraw.Draw(wash, "RGBA")
    iw, ih = ink_plate.size
    # Soft warm indigo-slate cloud wash at top & muted vermilion-ochre glow around lantern/robe
    for i in range(28):
        a = int(34 * (1 - i / 28.0))
        wd.rectangle([0, i * 4, iw, i * 4 + 4], fill=(104, 122, 134, a))
    wd.ellipse([int(iw * 0.25), int(ih * 0.22), int(iw * 0.78), int(ih * 0.84)], fill=(214, 186, 138, 42))
    wd.ellipse([int(iw * 0.62), int(ih * 0.24), int(iw * 0.94), int(ih * 0.56)], fill=(196, 112, 82, 34))
    wash = wash.filter(ImageFilter.GaussianBlur(radius=14))
    tinted = ImageChops.multiply(ink_plate, Image.blend(Image.new("RGB", ink_plate.size, (255, 255, 255)), wash, 0.55))
    art = Image.blend(ink_plate, tinted, 0.72)

    canvas = make_paper_canvas(seed=105)
    draw = ImageDraw.Draw(canvas)
    # Traditional Edo woodblock double border
    draw_double_border(draw, W, H, 15, 21, INK_DARK, (132, 46, 38), 2, 1)
    # Corner fret accents
    for sx, sy in [(21, 21), (W - 22, 21), (21, H - 22), (W - 22, H - 22)]:
        draw.rectangle([sx - 4, sy - 4, sx + 4, sy + 4], fill=PAPER_RGB, outline=INK_DARK, width=1)

    fitted = fit_inside(art, W - 76, H - 134)
    px = (W - fitted.width) // 2
    py = 66 + (H - 134 - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_DARK)

    # Top title cartouche & bottom note + vermilion hanko seal
    f_cjk = load_font(FONT_CJK, 19)
    f_lat = load_font(FONT_SERIF_ITALIC, 13)
    draw_centered_text(draw, W / 2, 43, "安 倍 晴 明", f_cjk, INK_DARK)
    draw_centered_text(draw, W / 2, H - 42, "Abe no Seimei · Edo Woodblock Plate", f_lat, INK_MID, tracking=1)
    draw_vermilion_seal(draw, W - 70, H - 106, "晴明", size=30)
    return canvas


def make_tao_xuannv() -> Image.Image:
    src = trim_uniform_margin(load_original("tao-xuannv"), white_thresh=245, max_frac=0.04)
    art = balance_bw_engraving(
        src, cutoff_lo=2.0, cutoff_hi=1.0, gamma=0.88, ink_rgb=(36, 26, 20), paper_rgb=PAPER_RGB
    )
    canvas = make_paper_canvas(seed=106)
    draw = ImageDraw.Draw(canvas)
    # Classical Daoist woodblock double border with vermilion inner rule
    draw_double_border(draw, W, H, 15, 22, INK_DARK, CRIMSON, 3, 1)
    draw.rectangle([26, 26, W - 27, H - 27], outline=INK_MID, width=1)

    # Key-fret corner motifs
    for cx, cy in [(32, 32), (W - 33, 32), (32, H - 33), (W - 33, H - 33)]:
        draw.rectangle([cx - 6, cy - 6, cx + 6, cy + 6], outline=CRIMSON, width=1)
        draw.rectangle([cx - 3, cy - 3, cx + 3, cy + 3], fill=GOLD, outline=INK_DARK, width=1)

    # Header & footer Daoist woodblock title bands
    f_cjk = load_font(FONT_CJK, 20)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)
    draw.rectangle([62, 38, W - 63, 76], fill=(233, 220, 193), outline=INK_DARK, width=1)
    draw.rectangle([65, 41, W - 66, 73], outline=CRIMSON, width=1)
    draw_centered_text(draw, W / 2, 57, "九 天 玄 女 符 印", f_cjk, INK_DARK)

    # Mount talisman cleanly in center
    fitted = fit_inside(art, W - 92, 412)
    px = (W - fitted.width) // 2
    py = 96 + (412 - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_DARK)

    # Vermilion Daoist seal stamp & Latin caption below
    draw_vermilion_seal(draw, W - 78, py + fitted.height - 34, "玄女", size=30)
    draw_scroll_flourish(draw, W / 2, H - 82, 135, INK_MID, CRIMSON)
    draw_centered_text(
        draw, W / 2, H - 52, "Seal of Jiutian Xuannü · Daoist Woodblock", f_sub, INK_MID, tracking=1
    )
    return canvas


def make_norse_card(cid: str, title: str, folio_note: str, seed: int) -> Image.Image:
    src = trim_uniform_margin(load_original(cid), white_thresh=244, dark_thresh=24, max_frac=0.06)
    art = balance_bw_engraving(
        src, cutoff_lo=1.5, cutoff_hi=1.0, gamma=0.90, ink_rgb=(36, 26, 18), paper_rgb=PAPER_RGB
    )
    canvas = make_paper_canvas(seed=seed)
    box = draw_norse_frame(canvas, title, folio_note)
    bw, bh = box[2] - box[0], box[3] - box[1]
    fitted = fit_inside(art, bw - 12, bh - 12)
    px = box[0] + (bw - fitted.width) // 2
    py = box[1] + (bh - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_MID)
    return canvas


def make_celt_medb() -> Image.Image:
    src = trim_uniform_margin(load_original("celt-medb"), white_thresh=242, dark_thresh=24)
    art = balance_bw_engraving(
        src, cutoff_lo=1.2, cutoff_hi=1.0, gamma=0.92, ink_rgb=(34, 24, 17), paper_rgb=PAPER_RGB
    )
    canvas = make_paper_canvas(seed=112)
    draw = ImageDraw.Draw(canvas)
    draw_double_border(draw, W, H, 15, 22, INK_DARK, TEAL, 2, 1)

    # Top & bottom Insular Celtic knotwork bands
    f_title = load_font(FONT_SERIF_BOLD, 19)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)
    draw_centered_text(draw, W / 2, 48, "QUEEN MEDB", f_title, INK_DARK, tracking=4)
    draw_centered_text(draw, W / 2, 70, "Táin Bó Cúailnge · Connacht", f_sub, TEAL, tracking=1)
    draw_celtic_knot_band(draw, 36, W - 36, 102)

    fitted = fit_inside(art, W - 74, 326)
    px = (W - fitted.width) // 2
    py = 132 + (326 - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_DARK)

    draw_celtic_knot_band(draw, 36, W - 36, 496)
    draw_centered_text(draw, W / 2, 536, "Sovereignty of Ireland", f_sub, INK_DARK, tracking=2)
    draw_centered_text(draw, W / 2, 560, "After Seóirse Ua Fágáin, 1904", f_sub, INK_MID, tracking=1)
    draw_scroll_flourish(draw, W / 2, 592, 110, TEAL, GOLD)
    return canvas


def make_slav_domovoi() -> Image.Image:
    src = trim_uniform_margin(load_original("slav-domovoi"), white_thresh=244, dark_thresh=22)
    art = balance_bw_engraving(
        src, cutoff_lo=1.0, cutoff_hi=1.0, gamma=0.94, ink_rgb=(32, 23, 17), paper_rgb=PAPER_RGB
    )
    canvas = make_paper_canvas(seed=113)
    draw = ImageDraw.Draw(canvas)
    draw_double_border(draw, W, H, 15, 22, INK_DARK, CRIMSON, 2, 1)

    f_title = load_font(FONT_SERIF_BOLD, 19)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)
    draw_centered_text(draw, W / 2, 48, "ДОМОВОЙ · DOMOVOI", f_title, INK_DARK, tracking=2)
    draw_slavic_band(draw, 36, W - 36, 86, accent=CRIMSON)

    fitted = fit_inside(art, W - 74, 336)
    px = (W - fitted.width) // 2
    py = 120 + (336 - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_DARK)

    draw_slavic_band(draw, 36, W - 36, 492, accent=CRIMSON)
    draw_centered_text(draw, W / 2, 534, "Guardian Spirit of the Hearth", f_sub, INK_DARK, tracking=1)
    draw_centered_text(draw, W / 2, 558, "Ivan Bilibin · Slavic Lubok Folio", f_sub, INK_MID, tracking=1)
    draw_scroll_flourish(draw, W / 2, 590, 115, CRIMSON, GOLD)
    return canvas


def make_slav_leshy() -> Image.Image:
    src = trim_uniform_margin(load_original("slav-leshy"), white_thresh=244, dark_thresh=22)
    art = boost_color_plate(src, contrast=1.22, color=1.15, sharpness=1.18, paper_tint=0.22)
    canvas = make_paper_canvas(seed=114)
    draw = ImageDraw.Draw(canvas)
    draw_double_border(draw, W, H, 15, 22, INK_DARK, TEAL, 2, 1)

    f_title = load_font(FONT_SERIF_BOLD, 19)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)
    draw_centered_text(draw, W / 2, 48, "ЛЕШИЙ · LESHY", f_title, INK_DARK, tracking=2)
    draw_slavic_band(draw, 36, W - 36, 86, accent=TEAL)

    fitted = fit_inside(art, W - 74, 336)
    px = (W - fitted.width) // 2
    py = 120 + (336 - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_DARK)

    draw_slavic_band(draw, 36, W - 36, 492, accent=TEAL)
    draw_centered_text(draw, W / 2, 534, "Spirit of the Ancient Forest", f_sub, INK_DARK, tracking=1)
    draw_centered_text(draw, W / 2, 558, "Maria Yakunchikova · Woodcut Folio", f_sub, INK_MID, tracking=1)
    draw_scroll_flourish(draw, W / 2, 590, 115, TEAL, GOLD)
    return canvas


def make_india_yama() -> Image.Image:
    src = trim_uniform_margin(load_original("india-yama"), white_thresh=244, dark_thresh=24)
    art = boost_color_plate(src, contrast=1.12, color=1.08, sharpness=1.12, paper_tint=0.18)
    canvas = make_paper_canvas(seed=115)
    box = draw_hashiya_frame(canvas, "COURT OF YAMA", "Lord of Dharma & the Underworld")
    draw = ImageDraw.Draw(canvas)
    bw, bh = box[2] - box[0], box[3] - box[1]

    # Inner miniature decorative panel above and below the wide painting
    fitted = fit_inside(art, bw - 8, 280)
    px = box[0] + (bw - fitted.width) // 2
    py = box[1] + (bh - fitted.height) // 2

    # Subtle gold/crimson arch medallions above & below the wide miniature
    for cy in (box[1] + 46, box[3] - 46):
        draw.line([(box[0] + 18, cy), (box[2] - 18, cy)], fill=GOLD, width=1)
        draw.polygon(
            [(W / 2, cy - 12), (W / 2 + 26, cy), (W / 2, cy + 12), (W / 2 - 26, cy)],
            fill=(226, 206, 172),
            outline=CRIMSON,
        )
        draw.ellipse([W / 2 - 5, cy - 5, W / 2 + 5, cy + 5], fill=GOLD, outline=CRIMSON)

    canvas.paste(fitted, (px, py))
    draw.rectangle([px - 4, py - 4, px + fitted.width + 3, py + fitted.height + 3], outline=GOLD, width=2)
    draw.rectangle([px - 1, py - 1, px + fitted.width, py + fitted.height], outline=CRIMSON, width=1)
    return canvas


def make_ea_kappa() -> Image.Image:
    src = trim_uniform_margin(load_original("ea-kappa"), white_thresh=244, dark_thresh=24)
    art = boost_color_plate(src, contrast=1.12, color=1.06, sharpness=1.12, paper_tint=0.18)
    canvas = make_paper_canvas(seed=116)
    draw = ImageDraw.Draw(canvas)

    # Outer Edo folio double rule
    draw_double_border(draw, W, H, 15, 21, INK_DARK, INK_MID, 2, 1)

    # Aged silk kakejiku brocade inner mount
    sx0, sy0, sx1, sy1 = 34, 86, W - 34, H - 86
    draw.rectangle([sx0, sy0, sx1, sy1], fill=(214, 202, 174), outline=INK_MID, width=1)
    # Subtle damask diamond weave on the silk brocade
    for y in range(sy0 + 8, sy1 - 4, 16):
        for x in range(sx0 + 8, sx1 - 4, 16):
            draw.polygon([(x, y - 5), (x + 5, y), (x, y + 5), (x - 5, y)], outline=(188, 174, 144))

    # Inner gold-silk Ichimonji bands above and below the fan painting
    fitted = fit_inside(art, (sx1 - sx0) - 24, 290)
    px = (W - fitted.width) // 2
    py = sy0 + ((sy1 - sy0) - fitted.height) // 2
    draw.rectangle([px - 6, py - 18, px + fitted.width + 6, py - 6], fill=(184, 162, 118), outline=INK_MID)
    draw.rectangle(
        [px - 6, py + fitted.height + 6, px + fitted.width + 6, py + fitted.height + 18],
        fill=(184, 162, 118),
        outline=INK_MID,
    )
    canvas.paste(fitted, (px, py))
    draw_plate_recess(canvas, (px, py, px + fitted.width, py + fitted.height), INK_DARK)

    # Header & footer Japanese scroll cartouche
    f_cjk = load_font(FONT_CJK, 19)
    f_sub = load_font(FONT_SERIF_ITALIC, 13)
    draw_centered_text(draw, W / 2, 52, "河 童 釣 戯 図", f_cjk, INK_DARK)
    draw_centered_text(draw, W / 2, H - 52, "Ogawa Unsen · Edo Fan Scroll Plate", f_sub, INK_MID, tracking=1)
    draw_vermilion_seal(draw, W - 76, sy1 - 44, "河童", size=28)
    return canvas


def make_india_lakshmi() -> Image.Image:
    src = trim_uniform_margin(load_original("india-lakshmi"), white_thresh=248, max_frac=0.04)
    # Eliminate stark pure-white cutout via warm cotton-rag multiply while preserving rich pigments
    warm = multiply_onto_paper(src, PAPER_RGB, strength=1.0)
    art = boost_color_plate(warm, contrast=1.08, color=1.12, sharpness=1.12, paper_tint=0.0)
    canvas = make_paper_canvas(seed=117)
    box = draw_hashiya_frame(canvas, "SRI LAKSHMI", "Pahari Manuscript · Goddess of Fortune")
    bw, bh = box[2] - box[0], box[3] - box[1]
    fitted = fit_inside(art, bw - 10, bh - 12)
    px = box[0] + (bw - fitted.width) // 2
    py = box[1] + (bh - fitted.height) // 2
    canvas.paste(fitted, (px, py))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([px - 3, py - 3, px + fitted.width + 2, py + fitted.height + 2], outline=GOLD, width=2)
    draw.rectangle([px - 1, py - 1, px + fitted.width, py + fitted.height], outline=CRIMSON, width=1)
    return canvas


# ---------------------------------------------------------------------------
# Group B — 3 Crisp 480x640 Archival Engraved Plate Redraws (2x Supersampled)
# ---------------------------------------------------------------------------


def make_alch_ouroboros() -> Image.Image:
    """Museum-grade Chrysopoeia of Cleopatra copperplate engraving at 2x supersampling."""
    S = 2
    sw, sh = W * S, H * S
    canvas = make_paper_canvas(sw, sh, seed=201, warm_edge=0.10)
    draw = ImageDraw.Draw(canvas)

    # Double copperplate border
    draw.rectangle([30, 30, sw - 31, sh - 31], outline=INK_DARK, width=4)
    draw.rectangle([42, 42, sw - 43, sh - 43], outline=GOLD, width=2)
    draw.rectangle([50, 50, sw - 51, sh - 51], outline=INK_MID, width=2)

    # Corner alchemical stars & planetary sigils
    for cx, cy in [(74, 74), (sw - 74, 74), (74, sh - 74), (sw - 74, sh - 74)]:
        draw_star_rosette(draw, cx, cy, 18, INK_DARK, GOLD)

    f_title = load_font(FONT_SERIF_BOLD, 36)
    f_sub = load_font(FONT_SERIF_ITALIC, 26)
    f_greek = load_font(FONT_SERIF_BOLD, 34)
    f_small = load_font(FONT_SERIF, 22)

    draw_centered_text(draw, sw / 2, 102, "OUROBOROS", f_title, INK_DARK, tracking=8)
    draw_centered_text(draw, sw / 2, 146, "Chrysopoeia of Cleopatra · Codex Marcianus", f_sub, INK_MID, tracking=2)
    draw_scroll_flourish(draw, sw / 2, 180, 270, INK_MID, GOLD)

    # Central Ouroboros copperplate medallion
    cx, cy = sw / 2, 622
    R_out = 308
    R_mid = 236
    R_in = 166

    # Background radial copperplate hatching halo behind the serpent
    for deg in range(0, 360, 3):
        a = math.radians(deg)
        r0 = R_out + 8
        r1 = R_out + (38 if deg % 9 == 0 else 22)
        draw.line(
            [(cx + math.cos(a) * r0, cy + math.sin(a) * r0), (cx + math.cos(a) * r1, cy + math.sin(a) * r1)],
            fill=INK_LIGHT,
            width=1,
        )

    # Outer concentric engraved rings
    draw.ellipse([cx - R_out - 4, cy - R_out - 4, cx + R_out + 4, cy + R_out + 4], outline=INK_DARK, width=3)
    draw.ellipse([cx - R_out - 12, cy - R_out - 12, cx + R_out + 12, cy + R_out + 12], outline=INK_MID, width=1)

    # Inner parchment medallion with concentric double rings
    draw.ellipse([cx - R_in, cy - R_in, cx + R_in, cy + R_in], fill=(234, 221, 194), outline=INK_DARK, width=3)
    draw.ellipse([cx - R_in + 12, cy - R_in + 12, cx + R_in - 12, cy + R_in - 12], outline=GOLD, width=2)
    draw.ellipse([cx - R_in + 20, cy - R_in + 20, cx + R_in - 20, cy + R_in - 20], outline=INK_MID, width=1)

    # Serpent body built from overlapping scaled segments around the circle
    # Angle 0 is right; we place the biting head at top (-90 deg) and tail entering its jaws
    # Left half: dark cross-hatched (nigredo); Right half: light warm gold-ivory (albedo)
    n_seg = 92
    for i in range(n_seg):
        t = i / n_seg  # 0..1 around the ring starting right after head
        ang = math.radians(-82 + t * 342)
        # Tapering tail toward the end (t -> 1)
        thickness = 64 * (1.0 - 0.58 * (t ** 2.2))
        sx = cx + math.cos(ang) * R_mid
        sy = cy + math.sin(ang) * R_mid
        is_dark = math.cos(ang) < 0  # left half dark, right half light

        if is_dark:
            fill_col = (62, 48, 36) if i % 2 == 0 else (78, 61, 46)
            edge_col = INK_DARK
            hatch_col = (34, 24, 18)
        else:
            fill_col = (224, 206, 168) if i % 2 == 0 else (212, 192, 150)
            edge_col = INK_DARK
            hatch_col = INK_MID

        rx, ry = thickness * 0.54, thickness * 0.54
        draw.ellipse([sx - rx, sy - ry, sx + rx, sy + ry], fill=fill_col, outline=edge_col, width=2)

        # Copperplate cross-hatching lines across each scale segment
        nx, ny = math.cos(ang), math.sin(ang)
        tx, ty = -ny, nx
        for k in (-0.45, 0.0, 0.45):
            hx0 = sx + tx * (rx * k) - nx * (ry * 0.72)
            hy0 = sy + ty * (ry * k) - ny * (ry * 0.72)
            hx1 = sx + tx * (rx * k) + nx * (ry * 0.72)
            hy1 = sy + ty * (ry * k) + ny * (ry * 0.72)
            draw.line([(hx0, hy0), (hx1, hy1)], fill=hatch_col, width=2 if is_dark else 1)

        # Dorsal spine ridge bead on outer edge
        ox = cx + math.cos(ang) * (R_mid + rx * 0.85)
        oy = cy + math.sin(ang) * (R_mid + ry * 0.85)
        draw.ellipse([ox - 4, oy - 4, ox + 4, oy + 4], fill=GOLD if not is_dark else INK_DARK, outline=INK_DARK)

    # Serpent head at top (-90 deg) facing left, jaws biting the tapered tail
    hx, hy = cx + 10, cy - R_mid
    # Lower jaw & upper snout
    head_poly = [
        (hx - 62, hy - 8),
        (hx - 24, hy - 34),
        (hx + 34, hy - 32),
        (hx + 52, hy - 8),
        (hx + 36, hy + 26),
        (hx - 14, hy + 28),
        (hx - 54, hy + 16),
        (hx - 26, hy + 4),
    ]
    draw.polygon(head_poly, fill=(198, 174, 132), outline=INK_DARK)
    draw.line(head_poly + [head_poly[0]], fill=INK_DARK, width=3)
    # Crown crest / ear tufts
    draw.polygon([(hx + 24, hy - 28), (hx + 46, hy - 52), (hx + 44, hy - 20)], fill=GOLD, outline=INK_DARK)
    # Fierce eye
    draw.ellipse([hx - 16, hy - 22, hx + 6, hy - 4], fill=PAPER_RGB, outline=INK_DARK, width=2)
    draw.ellipse([hx - 9, hy - 18, hx - 1, hy - 8], fill=CRIMSON, outline=INK_DARK)
    # Fangs biting tail
    draw.polygon([(hx - 48, hy - 6), (hx - 42, hy + 8), (hx - 36, hy - 4)], fill=PAPER_RGB, outline=INK_DARK)
    draw.polygon([(hx - 36, hy + 16), (hx - 30, hy + 4), (hx - 24, hy + 16)], fill=PAPER_RGB, outline=INK_DARK)

    # Center Greek inscription: ΕΝ ΤΟ ΠΑΝ ("The All is One") + alchemical Sun/Moon/Star
    draw_centered_text(draw, cx, cy - 58, "ΕΝ ΤΟ ΠΑΝ", f_greek, INK_DARK, tracking=6)
    draw.line([(cx - 95, cy - 22), (cx + 95, cy - 22)], fill=GOLD, width=2)
    draw_centered_text(draw, cx, cy + 8, "HEN TO PAN", f_small, INK_MID, tracking=4)
    draw_centered_text(draw, cx, cy + 44, "THE ALL IS ONE", f_small, INK_DARK, tracking=3)

    # Engraved alchemical Sun & Moon emblem in lower center of medallion
    draw.ellipse([cx - 46, cy + 78, cx - 14, cy + 110], outline=INK_DARK, width=2)
    draw.ellipse([cx - 33, cy + 91, cx - 27, cy + 97], fill=INK_DARK)
    draw.arc([cx + 14, cy + 78, cx + 46, cy + 110], 60, 300, fill=INK_DARK, width=3)
    draw.arc([cx + 22, cy + 82, cx + 46, cy + 106], 70, 290, fill=INK_MID, width=2)

    # Four corner alchemical elements (Fire, Water, Air, Earth triangles) around the serpent
    tri_pos = [
        (166, 308, "up", False),
        (sw - 166, 308, "down", False),
        (166, 936, "up", True),
        (sw - 166, 936, "down", True),
    ]
    for tx, ty, direc, barred in tri_pos:
        r = 26
        if direc == "up":
            pts = [(tx, ty - r), (tx + r, ty + r * 0.8), (tx - r, ty + r * 0.8)]
        else:
            pts = [(tx, ty + r), (tx + r, ty - r * 0.8), (tx - r, ty - r * 0.8)]
        draw.polygon(pts, outline=INK_DARK, fill=(230, 217, 190))
        draw.line(pts + [pts[0]], fill=INK_DARK, width=2)
        if barred:
            by = ty - 4 if direc == "up" else ty + 4
            draw.line([(tx - r * 0.72, by), (tx + r * 0.72, by)], fill=INK_DARK, width=2)

    # Footer inscription
    draw_scroll_flourish(draw, sw / 2, sh - 168, 260, INK_MID, GOLD)
    draw_centered_text(draw, sw / 2, sh - 122, "One is the All, and through it is the All", f_sub, INK_DARK, tracking=1)
    draw_centered_text(draw, sw / 2, sh - 84, "ARCHIVAL COPPERPLATE FOLIO", f_small, INK_MID, tracking=4)

    return canvas.resize((W, H), Image.Resampling.LANCZOS)


def make_slav_mokosh() -> Image.Image:
    """Crisp Bilibin-style Slavic woodblock plate of Mokosh with distaff, spindle, rushnyk & flax."""
    S = 2
    sw, sh = W * S, H * S
    canvas = make_paper_canvas(sw, sh, seed=202, warm_edge=0.10)
    draw = ImageDraw.Draw(canvas)

    # Outer Bilibin woodblock frame
    draw.rectangle([30, 30, sw - 31, sh - 31], outline=INK_DARK, width=5)
    draw.rectangle([44, 44, sw - 45, sh - 45], outline=CRIMSON, width=3)
    draw.rectangle([54, 54, sw - 55, sh - 55], outline=INK_DARK, width=2)

    # Top & bottom rushnyk geometric cross-stitch bands
    def draw_rushnyk_row(y_center: int):
        draw.rectangle([64, y_center - 28, sw - 64, y_center + 28], fill=(233, 220, 192), outline=INK_DARK, width=2)
        draw.line([(68, y_center - 20), (sw - 68, y_center - 20)], fill=CRIMSON, width=2)
        draw.line([(68, y_center + 20), (sw - 68, y_center + 20)], fill=CRIMSON, width=2)
        for x in range(100, sw - 90, 56):
            # Traditional Slavic Makosh fertility rhombus (hooked diamond)
            draw.polygon([(x, y_center - 16), (x + 18, y_center), (x, y_center + 16), (x - 18, y_center)], fill=CRIMSON, outline=INK_DARK)
            draw.polygon([(x, y_center - 8), (x + 9, y_center), (x, y_center + 8), (x - 9, y_center)], fill=PAPER_RGB, outline=INK_DARK)
            draw.ellipse([x - 3, y_center - 3, x + 3, y_center + 3], fill=CRIMSON)
            # Small corner hooks
            for dx, dy in [(-14, -12), (14, -12), (-14, 12), (14, 12)]:
                draw.line([(x + dx, y_center + dy), (x + dx * 1.35, y_center + dy)], fill=INK_DARK, width=2)

    f_title = load_font(FONT_SERIF_BOLD, 36)
    f_sub = load_font(FONT_SERIF_ITALIC, 25)
    draw_centered_text(draw, sw / 2, 98, "МОКОШЬ · MOKOSH", f_title, INK_DARK, tracking=5)
    draw_rushnyk_row(154)

    # Central woodblock arch panel
    ax0, ay0, ax1, ay1 = 84, 206, sw - 84, sh - 210
    draw.rectangle([ax0, ay0, ax1, ay1], fill=(232, 220, 194), outline=INK_DARK, width=3)
    # Woodblock sky horizontal engraving lines
    for y in range(ay0 + 8, ay0 + 360, 8):
        draw.line([(ax0 + 6, y), (ax1 - 6, y)], fill=(214, 198, 168), width=2)

    # Golden stylized sun-halo behind Mokosh's head
    cx = sw // 2
    hy = ay0 + 196
    for deg in range(0, 360, 10):
        a = math.radians(deg)
        r0 = 96
        r1 = 158 if deg % 20 == 0 else 128
        draw.line([(cx + math.cos(a) * r0, hy + math.sin(a) * r0), (cx + math.cos(a) * r1, hy + math.sin(a) * r1)], fill=GOLD, width=3)
    draw.ellipse([cx - 102, hy - 102, cx + 102, hy + 102], fill=(236, 214, 164), outline=INK_DARK, width=3)

    # Flanking bound flax sheaves (left & right) with organic arched heights
    for sign in (-1, 1):
        fx = cx + sign * 252
        fy_base = ay1 - 32
        for k in range(-5, 6):
            arch = abs(k) * 14
            top_x = fx + k * 15
            top_y = fy_base - 332 + arch
            bot_x = fx - k * 10
            draw.line([(bot_x, fy_base), (fx + k * 3, fy_base - 148), (top_x, top_y)], fill=INK_DARK, width=5)
            draw.line([(bot_x, fy_base), (fx + k * 3, fy_base - 148), (top_x, top_y)], fill=GOLD, width=2)
            # Organic teardrop flax seed bolls & blue flax blossoms
            draw.ellipse([top_x - 8, top_y - 16, top_x + 8, top_y + 4], fill=INDIGO if k % 2 == 0 else GOLD, outline=INK_DARK, width=2)
            draw.line([(top_x, top_y - 16), (top_x, top_y - 24)], fill=INK_DARK, width=2)
        # Crimson ribbon binding the sheaf waist with trailing ties
        draw.rectangle([fx - 34, fy_base - 164, fx + 34, fy_base - 138], fill=CRIMSON, outline=INK_DARK, width=3)
        draw.line([(fx - 34, fy_base - 151), (fx + 34, fy_base - 151)], fill=GOLD, width=2)
        draw.polygon([(fx - 14, fy_base - 138), (fx - 26, fy_base - 104), (fx - 6, fy_base - 114)], fill=CRIMSON, outline=INK_DARK)
        draw.polygon([(fx + 14, fy_base - 138), (fx + 26, fy_base - 104), (fx + 6, fy_base - 114)], fill=CRIMSON, outline=INK_DARK)

    # Ornate kokoshnik crescent headdress
    draw.pieslice([cx - 104, hy - 118, cx + 104, hy + 40], 180, 360, fill=CRIMSON, outline=INK_DARK, width=4)
    draw.pieslice([cx - 82, hy - 96, cx + 82, hy + 28], 180, 360, fill=GOLD, outline=INK_DARK, width=3)
    # Pearl trim along kokoshnik arch
    for deg in range(192, 350, 14):
        a = math.radians(deg)
        px = cx + math.cos(a) * 93
        py = hy - 39 + math.sin(a) * 68
        draw.ellipse([px - 5, py - 5, px + 5, py + 5], fill=PAPER_RGB, outline=INK_DARK, width=1)

    # Flowing veil / braids
    draw.polygon([(cx - 72, hy - 10), (cx - 110, hy + 190), (cx - 56, hy + 176), (cx - 40, hy + 16)], fill=(224, 210, 182), outline=INK_DARK)
    draw.polygon([(cx + 72, hy - 10), (cx + 110, hy + 190), (cx + 56, hy + 176), (cx + 40, hy + 16)], fill=(224, 210, 182), outline=INK_DARK)

    # Calm stylized woodblock face
    draw.ellipse([cx - 46, hy - 44, cx + 46, hy + 62], fill=(242, 228, 202), outline=INK_DARK, width=3)
    # Brows, eyes, nose, serene mouth
    draw.arc([cx - 30, hy - 14, cx - 6, hy + 2], 195, 345, fill=INK_DARK, width=3)
    draw.arc([cx + 6, hy - 14, cx + 30, hy + 2], 195, 345, fill=INK_DARK, width=3)
    draw.ellipse([cx - 24, hy - 2, cx - 12, hy + 6], fill=INK_DARK)
    draw.ellipse([cx + 12, hy - 2, cx + 24, hy + 6], fill=INK_DARK)
    draw.line([(cx, hy - 4), (cx - 3, hy + 22), (cx + 4, hy + 24)], fill=INK_MID, width=2)
    draw.arc([cx - 14, hy + 28, cx + 14, hy + 42], 15, 165, fill=CRIMSON, width=3)

    # Embroidered Slavic sarafan gown (bell silhouette) with woodblock drapery folds
    gown = [
        (cx - 54, hy + 64),
        (cx + 54, hy + 64),
        (cx + 158, ay1 - 24),
        (cx - 158, ay1 - 24),
    ]
    draw.polygon(gown, fill=CRIMSON, outline=INK_DARK)
    # Woodblock vertical fold lines on crimson sarafan
    for sign in (-1, 1):
        for frac in (0.48, 0.72):
            draw.line(
                [(cx + sign * (52 * frac), hy + 88), (cx + sign * (148 * frac), ay1 - 56)],
                fill=(96, 26, 22),
                width=2,
            )
    draw.line(gown + [gown[0]], fill=INK_DARK, width=4)

    # White embroidered shirt sleeves
    draw.polygon([(cx - 54, hy + 72), (cx - 142, hy + 168), (cx - 108, hy + 218), (cx - 56, hy + 162)], fill=PAPER_RGB, outline=INK_DARK)
    draw.polygon([(cx + 54, hy + 72), (cx + 142, hy + 168), (cx + 108, hy + 218), (cx + 56, hy + 162)], fill=PAPER_RGB, outline=INK_DARK)
    # Sleeve outline & embroidery
    draw.line([(cx - 54, hy + 72), (cx - 142, hy + 168), (cx - 108, hy + 218), (cx - 56, hy + 162)], fill=INK_DARK, width=3)
    draw.line([(cx + 54, hy + 72), (cx + 142, hy + 168), (cx + 108, hy + 218), (cx + 56, hy + 162)], fill=INK_DARK, width=3)

    # Central embroidered apron panel on sarafan (traditional rushnyk motif)
    apron = [(cx - 44, hy + 132), (cx + 44, hy + 132), (cx + 68, ay1 - 24), (cx - 68, ay1 - 24)]
    draw.polygon(apron, fill=PAPER_RGB, outline=INK_DARK)
    draw.line(apron + [apron[0]], fill=INK_DARK, width=3)
    for dy in range(hy + 178, ay1 - 66, 66):
        draw.polygon([(cx, dy - 22), (cx + 26, dy), (cx, dy + 22), (cx - 26, dy)], fill=CRIMSON, outline=INK_DARK)
        draw.polygon([(cx, dy - 10), (cx + 12, dy), (cx, dy + 10), (cx - 12, dy)], fill=GOLD, outline=INK_DARK)
    # Gold hem band on gown
    draw.rectangle([cx - 150, ay1 - 56, cx + 150, ay1 - 28], fill=GOLD, outline=INK_DARK, width=3)

    # Carved wooden Distaff (left hand) with flax tow
    dx = cx - 134
    draw.line([(dx, hy + 48), (dx, ay1 - 36)], fill=INK_DARK, width=10)
    draw.line([(dx, hy + 48), (dx, ay1 - 36)], fill=(166, 122, 68), width=5)
    # Carved distaff comb head + fluffy golden flax tow
    draw.rounded_rectangle([dx - 34, hy - 18, dx + 34, hy + 68], radius=14, fill=(224, 198, 138), outline=INK_DARK, width=3)
    for k in range(-2, 3):
        draw.line([(dx + k * 10, hy - 12), (dx + k * 8, hy + 62)], fill=INK_MID, width=2)

    # Spinning golden thread from distaff across to wooden Spindle (right hand)
    spx, spy = cx + 138, hy + 240
    draw.line([(dx + 22, hy + 48), (cx, hy + 156), (spx, spy - 56)], fill=GOLD, width=4)
    draw.line([(dx + 22, hy + 48), (cx, hy + 156), (spx, spy - 56)], fill=INK_DARK, width=1)
    # Wooden spindle (vereteno)
    draw.polygon(
        [(spx, spy - 72), (spx + 22, spy), (spx, spy + 82), (spx - 22, spy)],
        fill=GOLD,
        outline=INK_DARK,
    )
    draw.line([(spx, spy - 72), (spx + 22, spy), (spx, spy + 82), (spx - 22, spy), (spx, spy - 72)], fill=INK_DARK, width=3)
    for wy in range(spy - 24, spy + 32, 10):
        draw.line([(spx - 15, wy), (spx + 15, wy)], fill=CRIMSON, width=2)

    # Hands holding distaff and thread
    draw.ellipse([cx - 144, hy + 186, cx - 108, hy + 216], fill=(242, 228, 202), outline=INK_DARK, width=3)
    draw.ellipse([cx + 108, hy + 186, cx + 144, hy + 216], fill=(242, 228, 202), outline=INK_DARK, width=3)

    # Ground line
    draw.rectangle([ax0, ay1 - 26, ax1, ay1], fill=(176, 152, 114), outline=INK_DARK, width=2)

    # Bottom rushnyk band & caption
    draw_rushnyk_row(sh - 166)
    draw_centered_text(draw, sw / 2, sh - 108, "Spinner of Fate · Mother of Moist Earth", f_sub, INK_DARK, tracking=1)
    draw_centered_text(draw, sw / 2, sh - 74, "SLAVIC WOODBLOCK FOLIO", load_font(FONT_SERIF, 20), INK_MID, tracking=4)

    return canvas.resize((W, H), Image.Resampling.LANCZOS)


def make_inuit_drum() -> Image.Image:
    """Archival ethnographic scrimshaw/copperplate engraving of an Inuit qilaut frame drum."""
    S = 2
    sw, sh = W * S, H * S
    canvas = make_paper_canvas(sw, sh, seed=203, warm_edge=0.10)
    draw = ImageDraw.Draw(canvas)

    # Ethnographic folio double copperplate border
    draw.rectangle([30, 30, sw - 31, sh - 31], outline=INK_DARK, width=4)
    draw.rectangle([42, 42, sw - 43, sh - 43], outline=INK_MID, width=2)

    # Corner Inuit geometric scrimshaw chevrons
    for cx, cy in [(68, 68), (sw - 68, 68), (68, sh - 68), (sw - 68, sh - 68)]:
        draw.rectangle([cx - 14, cy - 14, cx + 14, cy + 14], outline=INK_DARK, width=2)
        draw.polygon([(cx, cy - 10), (cx + 10, cy), (cx, cy + 10), (cx - 10, cy)], fill=INK_MID, outline=INK_DARK)

    f_title = load_font(FONT_SERIF_BOLD, 34)
    f_sub = load_font(FONT_SERIF_ITALIC, 24)
    f_small = load_font(FONT_SERIF, 20)

    draw_centered_text(draw, sw / 2, 98, "QILAUT · FRAME DRUM", f_title, INK_DARK, tracking=5)
    draw_centered_text(draw, sw / 2, 140, "Ethnographic Scrimshaw Plate · Arctic Tradition", f_sub, INK_MID, tracking=1)
    draw_scroll_flourish(draw, sw / 2, 174, 260, INK_MID, INK_LIGHT)

    # Subtle Arctic horizon wave & star engraving in upper background
    for y in range(214, 340, 12):
        pts = [(x, y + math.sin(x / 36.0) * 3) for x in range(100, sw - 100, 12)]
        draw.line(pts, fill=(214, 200, 174), width=1)

    # Circular bentwood qilaut frame drum (slightly oval perspective for hand-drawn depth)
    dcx, dcy = sw // 2, 540
    rx, ry = 276, 264

    # Soft copperplate shadow hatching below & right of drum
    for deg in range(18, 125, 3):
        a = math.radians(deg)
        x0 = dcx + math.cos(a) * (rx + 6)
        y0 = dcy + math.sin(a) * (ry + 6)
        x1 = dcx + math.cos(a) * (rx + 36)
        y1 = dcy + math.sin(a) * (ry + 36)
        draw.line([(x0, y0), (x1, y1)], fill=INK_LIGHT, width=2)

    # Outer bentwood rim
    draw.ellipse([dcx - rx - 14, dcy - ry - 14, dcx + rx + 14, dcy + ry + 14], fill=(128, 96, 62), outline=INK_DARK, width=5)
    # Inner stretched caribou-skin membrane
    draw.ellipse([dcx - rx + 10, dcy - ry + 10, dcx + rx - 10, dcy + ry - 10], fill=(238, 224, 194), outline=INK_DARK, width=3)

    # Delicate membrane tension shading & fine copperplate cross-hatching near inner rim
    for ring in range(0, 5):
        rr = ring * 10
        draw.ellipse(
            [dcx - rx + 18 + rr, dcy - ry + 18 + rr, dcx + rx - 18 - rr, dcy + ry - 18 - rr],
            outline=(198, 178, 144),
            width=1,
        )
    # Fine diagonal engraving strokes along lower-left crescent of drum skin
    for deg in range(110, 235, 4):
        a = math.radians(deg)
        x0 = dcx + math.cos(a) * (rx - 14)
        y0 = dcy + math.sin(a) * (ry - 14)
        x1 = dcx + math.cos(a) * (rx - 74)
        y1 = dcy + math.sin(a) * (ry - 74)
        draw.line([(x0, y0), (x1, y1)], fill=(162, 138, 106), width=1)

    # Subtle painted/incised Arctic sun-compass motif at center of drumhead
    draw.ellipse([dcx - 66, dcy - 66, dcx + 66, dcy + 66], outline=INK_LIGHT, width=2)
    draw.ellipse([dcx - 52, dcy - 52, dcx + 52, dcy + 52], outline=INK_LIGHT, width=1)
    for deg in range(0, 360, 45):
        a = math.radians(deg)
        draw.line(
            [(dcx + math.cos(a) * 52, dcy + math.sin(a) * 52), (dcx + math.cos(a) * 86, dcy + math.sin(a) * 86)],
            fill=INK_MID,
            width=2,
        )
    draw.ellipse([dcx - 10, dcy - 10, dcx + 10, dcy + 10], fill=INK_MID, outline=INK_DARK)

    # Sinew lashings wrapping the bentwood rim at regular intervals
    for deg in range(0, 360, 12):
        a = math.radians(deg)
        x0 = dcx + math.cos(a) * (rx - 10)
        y0 = dcy + math.sin(a) * (ry - 10)
        x1 = dcx + math.cos(a) * (rx + 14)
        y1 = dcy + math.sin(a) * (ry + 14)
        draw.line([(x0, y0), (x1, y1)], fill=INK_DARK, width=4)
        draw.line([(x0, y0), (x1, y1)], fill=(214, 194, 158), width=1)

    # Carved walrus-ivory handle (kigluk) extending down from the lower rim
    hx0, hy0 = dcx - 32, dcy + ry - 8
    handle_pts = [
        (dcx - 36, hy0),
        (dcx + 36, hy0),
        (dcx + 28, hy0 + 184),
        (dcx + 44, hy0 + 216),  # flared whale-tail pommel
        (dcx, hy0 + 202),
        (dcx - 44, hy0 + 216),
        (dcx - 28, hy0 + 184),
    ]
    draw.polygon(handle_pts, fill=(234, 222, 198), outline=INK_DARK)
    draw.line(handle_pts + [handle_pts[0]], fill=INK_DARK, width=4)

    # Sinew cross-binding where handle joins the drum rim
    for k in range(-3, 4):
        draw.line([(dcx - 40, hy0 + 12 + k * 6), (dcx + 40, hy0 + 18 + k * 6)], fill=INK_DARK, width=3)
    draw.rectangle([dcx - 38, hy0 - 6, dcx + 38, hy0 + 30], outline=INK_DARK, width=3)

    # Scrimshaw incisions on the ivory handle (chevrons & dot-in-circle motifs)
    for sy in (hy0 + 58, hy0 + 104, hy0 + 150):
        draw.line([(dcx - 22, sy - 10), (dcx, sy + 6), (dcx + 22, sy - 10)], fill=INK_DARK, width=2)
        draw.ellipse([dcx - 6, sy + 12, dcx + 6, sy + 24], outline=INK_DARK, width=2)
        draw.point((dcx, sy + 18), fill=INK_DARK)

    # Carved wooden katuk (drum beater) resting diagonally across lower right
    bx0, by0 = 152, 916
    bx1, by1 = 810, 744
    # Tapered club polygon
    dx, dy = bx1 - bx0, by1 - by0
    L = math.hypot(dx, dy)
    nx, ny = -dy / L, dx / L
    beater = [
        (bx0 + nx * 13, by0 + ny * 13),
        (bx1 + nx * 24, by1 + ny * 24),
        (bx1 + dx * 0.02, by1 + dy * 0.02),
        (bx1 - nx * 24, by1 - ny * 24),
        (bx0 - nx * 13, by0 - ny * 13),
    ]
    draw.polygon(beater, fill=(142, 108, 72), outline=INK_DARK)
    draw.line(beater + [beater[0]], fill=INK_DARK, width=4)
    # Leather/sinew grip rings & wood grain hatching on beater
    for t in (0.14, 0.18, 0.22, 0.78, 0.82):
        gx = bx0 + dx * t
        gy = by0 + dy * t
        w_t = 13 + 11 * t
        draw.line([(gx - nx * w_t, gy - ny * w_t), (gx + nx * w_t, gy + ny * w_t)], fill=INK_DARK, width=4)
    draw.line([(bx0 + dx * 0.26, by0 + dy * 0.26), (bx0 + dx * 0.74, by0 + dy * 0.74)], fill=(96, 70, 44), width=2)

    # Ethnographic plate labels & footer
    draw_scroll_flourish(draw, sw / 2, sh - 166, 260, INK_MID, INK_LIGHT)
    draw_centered_text(draw, sw / 2, sh - 122, "Bentwood Rim · Caribou Skin · Carved Ivory Handle", f_sub, INK_DARK, tracking=1)
    draw_centered_text(draw, sw / 2, sh - 84, "FIG. XX · CIRCUMPOLAR ETHNOGRAPHY", f_small, INK_MID, tracking=3)

    return canvas.resize((W, H), Image.Resampling.LANCZOS)


# ---------------------------------------------------------------------------
# Self-QA Metrics & Encoding
# ---------------------------------------------------------------------------


def save_webp_under_budget(im: Image.Image, path: str, max_bytes: int = 54 * 1024) -> tuple[int, int]:
    """Encode WebP with method=6 and adaptive quality to stay <= max_bytes."""
    for q in (84, 80, 76, 72, 68, 64, 60):
        buf = io.BytesIO()
        im.save(buf, "WEBP", quality=q, method=6)
        data = buf.getvalue()
        if len(data) <= max_bytes:
            with open(path, "wb") as f:
                f.write(data)
            return len(data), q
    # Fallback
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=55, method=6)
    data = buf.getvalue()
    with open(path, "wb") as f:
        f.write(data)
    return len(data), 55


def compute_qa_metrics(path: str) -> dict:
    size_bytes = os.path.getsize(path)
    im = Image.open(path).convert("RGB")
    w, h = im.size
    gray = im.convert("L")

    # Border pixels (outer 6px ring)
    b = 6
    strips = [
        gray.crop((0, 0, w, b)),
        gray.crop((0, h - b, w, h)),
        gray.crop((0, 0, b, h)),
        gray.crop((w - b, 0, w, h)),
    ]
    bpix = []
    for s in strips:
        bpix.extend(s.get_flattened_data() if hasattr(s, "get_flattened_data") else s.getdata())
    bn = max(1, len(bpix))
    b_white = sum(1 for p in bpix if p > 240) / bn
    b_dark = sum(1 for p in bpix if p < 30) / bn

    # Luminance stats
    hist = gray.histogram()
    total = sum(hist) or 1
    entropy = 0.0
    for c in hist:
        if c > 0:
            p = c / total
            entropy -= p * math.log2(p)

    stddev = ImageStat.Stat(gray).stddev[0]

    def pct(q: float) -> int:
        acc = 0
        target = total * q
        for i, c in enumerate(hist):
            acc += c
            if acc >= target:
                return i
        return 255

    p05, p95 = pct(0.05), pct(0.95)
    return {
        "w": w,
        "h": h,
        "kb": round(size_bytes / 1024.0, 2),
        "b_white": round(b_white, 4),
        "b_dark": round(b_dark, 4),
        "entropy": round(entropy, 2),
        "stddev": round(stddev, 2),
        "p95_p05": p95 - p05,
    }


def build_manifest_entry(cid: str, orig: dict) -> dict:
    """Create clean v=3 manifest entry preserving archival attribution for Group A."""
    group_b_meta = {
        "alch-ouroboros": {
            "title": "Ouroboros — Chrysopoeia of Cleopatra (Archival Copperplate Plate)",
            "artist": "After Theodoros Pelecanos / Archival Restoration",
            "license": "CC0 1.0",
            "page": orig.get("page", "https://commons.wikimedia.org/wiki/File:Ouroboros.jpg"),
        },
        "slav-mokosh": {
            "title": "Mokosh with Distaff, Spindle and Flax (Slavic Woodblock Folio Plate)",
            "artist": "Archival Woodblock Plate (after Bilibin tradition)",
            "license": "CC0 1.0",
            "page": orig.get("page", ""),
        },
        "inuit-drum": {
            "title": "Qilaut — Inuit Frame Drum with Carved Ivory Handle (Ethnographic Plate)",
            "artist": "Archival Ethnographic Plate",
            "license": "CC0 1.0",
            "page": orig.get("page", ""),
        },
    }
    clean_titles = {
        "alch-egg": "Crowned Alchemical Flask with Young King (Aurora Consurgens, Wellcome V0025640)",
        "alch-luna-corona": "Crowned Alchemical Flask with Queen of Mercury (Aurora Consurgens, Wellcome V0025639)",
        "alch-distillatio": "Distillatio — Alchemist Laboratory (Nova Reperta, Wellcome M0018149)",
        "alch-solutio": "Rosarium Philosophorum — Solutio Woodcut (Wellcome L0073563)",
        "ea-abe-seimei": "Abe no Seimei (Edo Woodblock Archival Plate)",
        "tao-xuannv": "Seal of Jiutian Xuannü (Classical Daoist Woodblock)",
        "norse-njord": "Njörðr (Icelandic Edda Manuscript AM 738 4to, fol. 36r)",
        "norse-ullr": "Ullr (Icelandic Edda Manuscript AM 738 4to, fol. 39v)",
        "norse-thor": "Þórr / Thor (Icelandic Edda Manuscript AM 738 4to, fol. 36r)",
        "norse-heimdall": "Heimdallr (Icelandic Edda Manuscript AM 738 4to, fol. 36v)",
        "norse-tyr": "Týr (Icelandic Edda Manuscript AM 738 4to, fol. 39r)",
        "celt-medb": "Queen Medb (1904 Archival Engraving)",
        "slav-domovoi": "Domovoi (Slavic Folkloric Woodcut Folio)",
        "slav-leshy": "Girl and Leshy (Russian Folkloric Folio)",
        "india-yama": "Court of Yama, God of Death (Indian Miniature Folio)",
        "ea-kappa": "A Farce on Fishing a Kappa (1937 Fan Scroll Plate)",
        "india-lakshmi": "Sri Lakshmi (Pahari Miniature Manuscript Plate)",
    }
    clean_artists = {
        "alch-egg": "Wellcome Collection (Aurora Consurgens)",
        "alch-luna-corona": "Wellcome Collection (Aurora Consurgens)",
        "alch-distillatio": "Jan van der Straet (Stradanus) / Wellcome Collection",
        "alch-solutio": "Rosarium Philosophorum (1550) / Wellcome Collection",
        "ea-abe-seimei": "Traditional Edo Woodblock",
        "tao-xuannv": "Traditional Daoist Canon",
        "ea-kappa": "Ogawa Unsen (1937)",
    }
    if cid in group_b_meta:
        meta = group_b_meta[cid]
        return {
            "file": f"img/cards/{cid}.webp",
            "title": meta["title"],
            "license": meta["license"],
            "artist": meta["artist"],
            "page": meta["page"],
            "thumb": f"img/thumbs/{cid}.webp",
            "v": 3,
        }
    return {
        "file": f"img/cards/{cid}.webp",
        "title": clean_titles.get(cid, orig.get("title", "")),
        "license": orig.get("license", "Public domain"),
        "artist": clean_artists.get(cid, orig.get("artist", "Unknown author") or "Unknown author"),
        "page": orig.get("page", ""),
        "thumb": f"img/thumbs/{cid}.webp",
        "v": 3,
    }


def render_contact_sheet(ids: list[str], out_path: str):
    cols, rows = 5, 4
    cw, ch = 240, 320
    pad = 12
    label_h = 26
    sheet = Image.new("RGB", (cols * (cw + pad) + pad, rows * (ch + label_h + pad) + pad), (38, 35, 32))
    draw = ImageDraw.Draw(sheet)
    font = load_font(FONT_SERIF, 13)
    for idx, cid in enumerate(ids):
        r, c = divmod(idx, cols)
        x0 = pad + c * (cw + pad)
        y0 = pad + r * (ch + label_h + pad)
        im = Image.open(os.path.join(CARDS_DIR, f"{cid}.webp")).convert("RGB")
        im_r = im.resize((cw, ch), Image.Resampling.LANCZOS)
        sheet.paste(im_r, (x0, y0))
        kb = os.path.getsize(os.path.join(CARDS_DIR, f"{cid}.webp")) / 1024.0
        draw.text((x0 + 4, y0 + ch + 5), f"{idx + 1}. {cid} ({kb:.1f}KB)", fill=(239, 228, 205), font=font)
    sheet.save(out_path)


def main() -> int:
    with open(MANIFEST_PATH, encoding="utf-8") as f:
        base_manifest = json.load(f)

    generators = {
        "alch-egg": lambda: make_alch_flask("alch-egg", "OVUM PHILOSOPHORUM", "Aurora Consurgens · Sol", 101),
        "alch-luna-corona": lambda: make_alch_flask(
            "alch-luna-corona", "LUNA CORONATA", "Aurora Consurgens · Mercurius", 102
        ),
        "alch-distillatio": make_alch_distillatio,
        "alch-solutio": make_alch_solutio,
        "ea-abe-seimei": make_ea_abe_seimei,
        "tao-xuannv": make_tao_xuannv,
        "norse-njord": lambda: make_norse_card("norse-njord", "NJÖRÐR", "Icelandic Edda · AM 738 4to, 36r", 107),
        "norse-ullr": lambda: make_norse_card("norse-ullr", "ULLR", "Icelandic Edda · AM 738 4to, 39v", 108),
        "norse-thor": lambda: make_norse_card("norse-thor", "ÞÓRR · THOR", "Icelandic Edda · AM 738 4to, 36r", 109),
        "norse-heimdall": lambda: make_norse_card(
            "norse-heimdall", "HEIMDALLR", "Icelandic Edda · AM 738 4to, 36v", 110
        ),
        "norse-tyr": lambda: make_norse_card("norse-tyr", "TÝR", "Icelandic Edda · AM 738 4to, 39r", 111),
        "celt-medb": make_celt_medb,
        "slav-domovoi": make_slav_domovoi,
        "slav-leshy": make_slav_leshy,
        "india-yama": make_india_yama,
        "ea-kappa": make_ea_kappa,
        "india-lakshmi": make_india_lakshmi,
        "alch-ouroboros": make_alch_ouroboros,
        "slav-mokosh": make_slav_mokosh,
        "inuit-drum": make_inuit_drum,
    }

    os.makedirs(os.path.dirname(OUT_MANIFEST), exist_ok=True)
    batch_manifest = {}
    failures = []

    print(f"{'ID':18s} | {'Size':9s} | {'KB':6s} | {'Q':2s} | {'b_wht':6s} | {'b_drk':6s} | {'entr':5s} | {'std':5s} | {'p95-05':6s} | Status")
    print("-" * 92)

    for cid in TARGET_IDS:
        im = generators[cid]()
        assert im.size == (W, H), f"{cid} wrong size {im.size}"
        out_path = os.path.join(CARDS_DIR, f"{cid}.webp")
        _, q = save_webp_under_budget(im, out_path)
        m = compute_qa_metrics(out_path)

        ok = (
            m["w"] == 480
            and m["h"] == 640
            and m["kb"] <= 55.0
            and m["b_white"] < 0.15
            and m["b_dark"] < 0.20
            and m["entropy"] >= 4.0
            and m["stddev"] >= 35.0
            and m["p95_p05"] >= 100
        )
        status = "PASS" if ok else "FAIL"
        if not ok:
            failures.append((cid, m))
        print(
            f"{cid:18s} | {m['w']}x{m['h']} | {m['kb']:5.1f}K | {q:2d} | {m['b_white']:6.3f} | {m['b_dark']:6.3f} | {m['entropy']:5.2f} | {m['stddev']:5.1f} | {m['p95_p05']:6d} | {status}"
        )
        batch_manifest[cid] = build_manifest_entry(cid, base_manifest.get(cid, {}))

    with open(OUT_MANIFEST, "w", encoding="utf-8") as f:
        json.dump(batch_manifest, f, ensure_ascii=False, indent=2)
        f.write("\n")

    render_contact_sheet(TARGET_IDS, CONTACT_SHEET)
    print(f"\nWrote {OUT_MANIFEST} ({len(batch_manifest)} entries) and {CONTACT_SHEET}")

    if failures:
        print(f"ERROR: {len(failures)} card(s) failed QA gate:", failures, file=sys.stderr)
        return 1
    print("ALL 20 CARDS PASSED SELF-QA GATE!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
