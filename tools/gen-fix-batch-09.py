#!/usr/bin/env python3
"""
Art Fix Batch 9 — Redraw 26 CRITICAL India, Polynesia & East Asia Plates
(set-mantra: 13, set-polynesia: 7, set-eastasia: 6)

Renders at 2x supersampling (960x1280) and downsamples with Lanczos to 480x640 WebP.
Produces:
  - 26 img/cards/<id>.webp files (480x640, <= 55 KB)
  - tools/fix-manifests/batch-09.json
  - /tmp/batch-09-contact-sheet.png (+ regional detail sheets)
"""
import hashlib
import json
import math
import os
import random
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageStat

ROOT = Path(__file__).resolve().parent.parent
CARDS_DIR = ROOT / "img" / "cards"
FIX_MANIFEST = ROOT / "tools" / "fix-manifests" / "batch-09.json"

W, H = 960, 1280  # 2x supersampled canvas -> 480x640 final
FINAL_W, FINAL_H = 480, 640

# ---------------------------------------------------------------------------
# Color & Geometry Helpers
# ---------------------------------------------------------------------------
def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def rgba(c, a=255):
    if isinstance(c, str):
        c = hex_rgb(c)
    return (c[0], c[1], c[2], a)

def lerp_rgb(c1, c2, t):
    if isinstance(c1, str): c1 = hex_rgb(c1)
    if isinstance(c2, str): c2 = hex_rgb(c2)
    t = max(0.0, min(1.0, t))
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))

def darken(c, f=0.72):
    if isinstance(c, str): c = hex_rgb(c)
    return tuple(max(0, int(v * f)) for v in c[:3])

def lighten(c, f=0.28):
    if isinstance(c, str): c = hex_rgb(c)
    return tuple(min(255, int(v + (255 - v) * f)) for v in c[:3])

def seed_rng(name):
    h = int(hashlib.sha256(name.encode("utf-8")).hexdigest()[:12], 16)
    return random.Random(h)

def bezier_quad(p0, p1, p2, steps=20):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0]
        y = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]
        pts.append((x, y))
    return pts

def bezier_cubic(p0, p1, p2, p3, steps=24):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        x = u**3*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t**3*p3[0]
        y = u**3*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t**3*p3[1]
        pts.append((x, y))
    return pts

def rotate_pt(pt, cx, cy, deg):
    r = math.radians(deg)
    c, s = math.cos(r), math.sin(r)
    dx, dy = pt[0] - cx, pt[1] - cy
    return (cx + dx * c - dy * s, cy + dx * s + dy * c)

def ellipse_pts(cx, cy, rx, ry, steps=40, start_deg=0, end_deg=360, rot_deg=0):
    pts = []
    for i in range(steps + 1):
        a = math.radians(start_deg + (end_deg - start_deg) * i / steps)
        p = (cx + rx * math.cos(a), cy + ry * math.sin(a))
        if rot_deg:
            p = rotate_pt(p, cx, cy, rot_deg)
        pts.append(p)
    return pts

# ---------------------------------------------------------------------------
# Fast C-Accelerated Procedural Substrates
# ---------------------------------------------------------------------------
def vertical_gradient(w, h, stops):
    """stops: list of (t, rgb) with t in [0,1]."""
    buf = bytearray(h * 3)
    for y in range(h):
        t = y / max(1, h - 1)
        c = stops[-1][1]
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]
            t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                u = (t - t0) / max(1e-6, t1 - t0)
                c = lerp_rgb(c0, c1, u)
                break
        buf[y*3:y*3+3] = bytes(c)
    return Image.frombytes("RGB", (1, h), bytes(buf)).resize((w, h), Image.Resampling.BILINEAR)

def radial_vignette(w, h, inner=255, outer=185):
    sw, sh = 120, 160
    buf = bytearray(sw * sh)
    cx, cy = sw / 2.0, sh / 2.0
    maxd = math.hypot(cx, cy)
    for y in range(sh):
        dy = (y - cy) / (sh * 0.52)
        for x in range(sw):
            dx = (x - cx) / (sw * 0.52)
            d = min(1.0, math.hypot(dx, dy) / 1.32)
            v = int(inner + (outer - inner) * (d ** 1.85))
            buf[y * sw + x] = max(0, min(255, v))
    return Image.frombytes("L", (sw, sh), bytes(buf)).resize((w, h), Image.Resampling.BICUBIC)

def noise_layer(w, h, scale, sigma, seed_offset=0):
    # PIL effect_noise is fast C Gaussian noise centered at 128
    nw = max(8, w // scale)
    nh = max(8, h // scale)
    n = Image.effect_noise((nw, nh), sigma)
    if scale > 1:
        n = n.resize((w, h), Image.Resampling.BICUBIC)
    return n

def make_wasli_substrate(card_id, stops, warm_tint=(242, 226, 194)):
    """Aged Indian Pahari wasli handmade rag paper with laid lines & mineral grain."""
    rng = seed_rng(card_id + ":wasli")
    base = vertical_gradient(W, H, stops)
    # Multi-octave paper fiber & tea-stain blotches
    n_coarse = noise_layer(W, H, 16, 26)
    n_med = noise_layer(W, H, 4, 18)
    n_fine = noise_layer(W, H, 1, 14)
    # Combine into paper modulation
    tex = ImageChops.blend(n_coarse, n_med, 0.45)
    tex = ImageChops.blend(tex, n_fine, 0.35)
    tex_rgb = Image.merge("RGB", (tex, tex, tex))
    # Softly blend texture
    img = ImageChops.soft_light(base, tex_rgb)
    # Apply warm radial vignette
    vig = radial_vignette(W, H, inner=255, outer=195)
    img = ImageChops.multiply(img, Image.merge("RGB", (vig, vig, vig)))
    img = img.convert("RGBA")
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Fine horizontal laid-paper chain lines
    for y in range(6, H, 14):
        a = rng.randint(6, 14)
        d.line([(0, y), (W, y)], fill=(110, 82, 52, a), width=1)
    # Subtle foxing / mineral paper flecks
    for _ in range(180):
        x, y = rng.randint(0, W - 1), rng.randint(0, H - 1)
        r = rng.randint(1, 3)
        c = rng.choice([(135, 92, 48, 22), (92, 66, 38, 18), (255, 245, 222, 24)])
        d.ellipse([x - r, y - r, x + r, y + r], fill=c)
    return Image.alpha_composite(img, ov)

def make_tapa_substrate(card_id, stops):
    """Authentic Polynesian beaten mulberry-bark tapa/kapa substrate with crossed fibers & beater grooves."""
    rng = seed_rng(card_id + ":tapa")
    base = vertical_gradient(W, H, stops)
    # Coarse organic dye mottling + elongated horizontal & vertical bark fibers
    n_mottle = noise_layer(W, H, 12, 34)
    n_horiz = Image.effect_noise((W // 8, H // 2), 28).resize((W, H), Image.Resampling.BILINEAR)
    n_vert = Image.effect_noise((W // 2, H // 8), 24).resize((W, H), Image.Resampling.BILINEAR)
    n_fine = noise_layer(W, H, 1, 20)
    tex = ImageChops.blend(n_horiz, n_vert, 0.42)
    tex = ImageChops.blend(tex, n_mottle, 0.38)
    tex = ImageChops.blend(tex, n_fine, 0.25)
    img = ImageChops.soft_light(base, Image.merge("RGB", (tex, tex, tex)))
    vig = radial_vignette(W, H, inner=255, outer=175)
    img = ImageChops.multiply(img, Image.merge("RGB", (vig, vig, vig)))
    img = img.convert("RGBA")
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Watermarked i'e kuku beater parallel grooves
    for y in range(4, H, 9):
        a = rng.randint(10, 22)
        d.line([(0, y), (W, y)], fill=(72, 46, 26, a), width=1)
    # Random fibrous bark strands
    for _ in range(260):
        x0 = rng.randint(0, W)
        y0 = rng.randint(0, H)
        ln = rng.randint(18, 70)
        ang = rng.choice([0, math.pi / 2]) + rng.uniform(-0.18, 0.18)
        x1 = x0 + ln * math.cos(ang)
        y1 = y0 + ln * math.sin(ang)
        c = rng.choice([(84, 52, 28, 28), (236, 214, 174, 24), (56, 36, 20, 22)])
        d.line([(x0, y0), (x1, y1)], fill=c, width=1)
    return Image.alpha_composite(img, ov)

def make_washi_substrate(card_id, stops):
    """Edo ukiyo-e kozo washi paper with subtle cherry-woodblock (mokume) grain & bokashi."""
    rng = seed_rng(card_id + ":washi")
    base = vertical_gradient(W, H, stops)
    # Horizontal cherry-woodgrain streaks (mokume)
    n_wood = Image.effect_noise((W // 16, H // 2), 26).resize((W, H), Image.Resampling.BICUBIC)
    n_paper = noise_layer(W, H, 2, 16)
    tex = ImageChops.blend(n_wood, n_paper, 0.45)
    img = ImageChops.soft_light(base, Image.merge("RGB", (tex, tex, tex)))
    vig = radial_vignette(W, H, inner=255, outer=205)
    img = ImageChops.multiply(img, Image.merge("RGB", (vig, vig, vig)))
    img = img.convert("RGBA")
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    # Subtle woodblock grain rings & kozo fibers
    for i in range(60):
        y = rng.randint(0, H)
        pts = []
        amp = rng.uniform(3, 12)
        freq = rng.uniform(0.004, 0.012)
        ph = rng.uniform(0, 6.28)
        for x in range(0, W + 32, 32):
            pts.append((x, y + amp * math.sin(x * freq + ph)))
        d.line(pts, fill=(95, 78, 56, rng.randint(8, 16)), width=1)
    for _ in range(140):
        x, y = rng.randint(0, W - 1), rng.randint(0, H - 1)
        d.line([(x, y), (x + rng.randint(-14, 14), y + rng.randint(-6, 6))],
               fill=(120, 98, 70, 20), width=1)
    return Image.alpha_composite(img, ov)

# ---------------------------------------------------------------------------
# Engraving & Woodblock Hatching Primitives
# ---------------------------------------------------------------------------
def hatch_poly(draw, pts, angle_deg=35, spacing=8, color=(42, 28, 18, 110), width=1):
    """Draw parallel engraving lines clipped strictly inside polygon `pts`."""
    if len(pts) < 3:
        return
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    # Rotate polygon so hatch lines are horizontal (constant y')
    rpts = [(p[0] * ca + p[1] * sa, -p[0] * sa + p[1] * ca) for p in pts]
    ys = [p[1] for p in rpts]
    ymin, ymax = min(ys), max(ys)
    n = len(rpts)
    y = ymin + spacing * 0.5
    while y < ymax:
        xs = []
        for i in range(n):
            x1, y1 = rpts[i]
            x2, y2 = rpts[(i + 1) % n]
            if (y1 <= y < y2) or (y2 <= y < y1):
                t = (y - y1) / (y2 - y1)
                xs.append(x1 + t * (x2 - x1))
        xs.sort()
        for k in range(0, len(xs) - 1, 2):
            xa, xb = xs[k], xs[k + 1]
            if xb - xa < 2:
                continue
            # Rotate back
            p0 = (xa * ca - y * sa, xa * sa + y * ca)
            p1 = (xb * ca - y * sa, xb * sa + y * ca)
            draw.line([p0, p1], fill=color, width=width)
        y += spacing

def engraved_poly(draw, pts, fill, ink=(36, 22, 14, 235), width=2,
                  hatch_angle=35, hatch_spacing=9, hatch_color=None,
                  cross_angle=None, cross_spacing=12):
    """Fill polygon with mineral wash, add interior engraving hatching, and stroke ink contour."""
    if fill is not None:
        draw.polygon(pts, fill=fill)
    if hatch_angle is not None:
        hc = hatch_color if hatch_color is not None else rgba(darken(fill if isinstance(fill, tuple) else hex_rgb(fill), 0.58), 105)
        hatch_poly(draw, pts, angle_deg=hatch_angle, spacing=hatch_spacing, color=hc, width=1)
    if cross_angle is not None:
        hc = hatch_color if hatch_color is not None else rgba(darken(fill if isinstance(fill, tuple) else hex_rgb(fill), 0.45), 85)
        hatch_poly(draw, pts, angle_deg=cross_angle, spacing=cross_spacing, color=hc, width=1)
    if ink is not None and width > 0:
        draw.line(list(pts) + [pts[0]], fill=ink, width=width, joint="curve")

def engraved_ellipse(draw, cx, cy, rx, ry, fill, ink=(36, 22, 14, 235), width=2,
                     hatch_angle=35, hatch_spacing=9, hatch_color=None, rot_deg=0,
                     cross_angle=None, cross_spacing=12):
    pts = ellipse_pts(cx, cy, rx, ry, steps=36, rot_deg=rot_deg)
    engraved_poly(draw, pts, fill, ink=ink, width=width,
                  hatch_angle=hatch_angle, hatch_spacing=hatch_spacing,
                  hatch_color=hatch_color, cross_angle=cross_angle,
                  cross_spacing=cross_spacing)

def draw_rays(draw, cx, cy, r_in, r_out, count, color, width=2, alternating=True):
    for i in range(count):
        a = 2 * math.pi * i / count
        ro = r_out if (not alternating or i % 2 == 0) else (r_in + (r_out - r_in) * 0.65)
        draw.line([(cx + r_in * math.cos(a), cy + r_in * math.sin(a)),
                   (cx + ro * math.cos(a), cy + ro * math.sin(a))], fill=color, width=width)

def add_soft_glow(img, shapes, blur_radius=42):
    """Composite soft Gaussian-blurred atmospheric glow or mist ellipses onto img."""
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    for bbox, col in shapes:
        od.ellipse(bbox, fill=col)
    ov = ov.filter(ImageFilter.GaussianBlur(radius=blur_radius))
    return Image.alpha_composite(img, ov)

def draw_lotus_petal(draw, cx, cy, length, width_px, angle_deg, fill, ink, hatch_color=None):
    """Pointed classical Indian lotus petal pointing along angle_deg (0=up)."""
    rad = math.radians(angle_deg - 90)
    ca, sa = math.cos(rad), math.sin(rad)
    def tf(lx, ly):
        return (cx + lx * ca - ly * sa, cy + lx * sa + ly * ca)
    left = bezier_cubic(tf(0, 0), tf(length * 0.32, -width_px * 0.62),
                        tf(length * 0.72, -width_px * 0.45), tf(length, 0), steps=14)
    right = bezier_cubic(tf(length, 0), tf(length * 0.72, width_px * 0.45),
                         tf(length * 0.32, width_px * 0.62), tf(0, 0), steps=14)
    pts = left + right[1:]
    engraved_poly(draw, pts, fill=fill, ink=ink, width=2,
                  hatch_angle=angle_deg + 15, hatch_spacing=9, hatch_color=hatch_color)
    # Central vein
    draw.line([tf(length * 0.1, 0), tf(length * 0.85, 0)], fill=ink, width=1)

def draw_lotus_throne(draw, cx, cy, rx, ry, fill_outer, fill_inner, ink):
    """Multi-tiered classical Indian lotus pedestal."""
    # Base carved plinth
    plinth = [(cx - rx * 0.92, cy + ry * 0.35), (cx + rx * 0.92, cy + ry * 0.35),
              (cx + rx * 1.02, cy + ry * 0.92), (cx - rx * 1.02, cy + ry * 0.92)]
    engraved_poly(draw, plinth, fill=rgba(darken(fill_outer, 0.72), 245), ink=ink, width=2, hatch_angle=0, hatch_spacing=7)
    # Lower downward petals
    for i in range(-4, 5):
        t = i / 4.0
        px = cx + t * rx * 0.85
        py = cy + ry * 0.25 + (1 - t * t) * ry * 0.12
        ang = 180 + t * 28
        draw_lotus_petal(draw, px, py, ry * 0.72, rx * 0.16, ang, fill_outer, ink)
    # Upper upward petals
    for i in range(-4, 5):
        t = i / 4.0
        px = cx + t * rx * 0.82
        py = cy + ry * 0.12
        ang = t * 42
        draw_lotus_petal(draw, px, py, ry * 0.95 * (1 - 0.18 * abs(t)), rx * 0.19, ang, fill_inner, ink)
    # Central seat cushion
    engraved_ellipse(draw, cx, cy + ry * 0.05, rx * 0.62, ry * 0.22,
                     fill=rgba(lighten(fill_inner, 0.25), 245), ink=ink, width=2, hatch_angle=20, hatch_spacing=8)

def draw_pahari_cloud(draw, cx, cy, scale, fill, ink, accent=None):
    """Swirling Pahari miniature stylized cloud scroll."""
    for dx, dy, r in [(-0.8, 0.1, 0.42), (-0.35, -0.22, 0.52), (0.2, -0.25, 0.55),
                      (0.75, -0.05, 0.44), (0.15, 0.12, 0.46), (-0.3, 0.15, 0.42)]:
        engraved_ellipse(draw, cx + dx * scale, cy + dy * scale, r * scale, r * scale * 0.62,
                         fill=fill, ink=ink, width=2, hatch_angle=-20, hatch_spacing=8)
    # Inner spiral curls
    for sx, sy in [(-0.45, -0.1), (0.25, -0.15)]:
        pts = []
        for k in range(18):
            a = k * 0.45
            rr = scale * 0.015 * k
            pts.append((cx + sx * scale + rr * math.cos(a), cy + sy * scale + rr * math.sin(a) * 0.7))
        draw.line(pts, fill=accent or ink, width=2)

# ---------------------------------------------------------------------------
# Cultural Ornamental Borders
# ---------------------------------------------------------------------------
def draw_hashiya_border(img, primary="#8c261e", gold="#c89b3c", ink="#2b1a10"):
    """Authentic Pahari/Mughal manuscript hashiya border with lotus corner medallions & vine scroll."""
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    p = rgba(primary, 235)
    p_dark = rgba(darken(primary, 0.65), 240)
    g = rgba(gold, 235)
    k = rgba(ink, 230)
    # Outer margin band
    m = 22
    bw = 38
    # Top, bottom, left, right colored bands
    d.rectangle([m, m, W - m, m + bw], fill=p, outline=k, width=2)
    d.rectangle([m, H - m - bw, W - m, H - m], fill=p, outline=k, width=2)
    d.rectangle([m, m + bw, m + bw, H - m - bw], fill=p, outline=k, width=2)
    d.rectangle([W - m - bw, m + bw, W - m, H - m - bw], fill=p, outline=k, width=2)
    # Gold inner rules
    im = m + bw + 8
    d.rectangle([im, im, W - im, H - im], outline=g, width=4)
    d.rectangle([im + 7, im + 7, W - im - 7, H - im - 7], outline=k, width=2)
    d.rectangle([m - 5, m - 5, W - m + 5, H - m + 5], outline=k, width=2)
    # Fine gold vine & lotus florets along bands
    for x in range(m + bw + 24, W - m - bw - 16, 44):
        for y in (m + bw // 2, H - m - bw // 2):
            d.ellipse([x - 7, y - 5, x + 7, y + 5], fill=g, outline=k, width=1)
            d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=p_dark)
            d.arc([x + 6, y - 10, x + 38, y + 10], 0, 180, fill=g, width=2)
    for y in range(m + bw + 24, H - m - bw - 16, 44):
        for x in (m + bw // 2, W - m - bw // 2):
            d.ellipse([x - 5, y - 7, x + 5, y + 7], fill=g, outline=k, width=1)
            d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=p_dark)
            d.arc([x - 10, y + 6, x + 10, y + 38], 90, 270, fill=g, width=2)
    # Corner lotus medallions
    for cx, cy in [(m + bw // 2, m + bw // 2), (W - m - bw // 2, m + bw // 2),
                   (m + bw // 2, H - m - bw // 2), (W - m - bw // 2, H - m - bw // 2)]:
        d.rectangle([cx - bw // 2, cy - bw // 2, cx + bw // 2, cy + bw // 2], fill=p_dark, outline=g, width=2)
        for a in range(0, 360, 45):
            r = math.radians(a)
            d.line([(cx, cy), (cx + 14 * math.cos(r), cy + 14 * math.sin(r))], fill=g, width=2)
        d.ellipse([cx - 6, cy - 6, cx + 6, cy + 6], fill=g, outline=k, width=1)
    # Subtle scalloped inner arch corners
    for cx, cy, sa in [(im + 7, im + 7, 0), (W - im - 7, im + 7, 90),
                       (W - im - 7, H - im - 7, 180), (im + 7, H - im - 7, 270)]:
        d.pieslice([cx - 26, cy - 26, cx + 26, cy + 26], sa, sa + 90, fill=g, outline=k, width=2)
    return Image.alpha_composite(img, ov)

def draw_kapa_border(img, dye="#7c291b", soot="#201610", ochre="#b9833a"):
    """Polynesian geometric kapa/tapa border with niho mano (shark teeth) & braided sennit."""
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    c_dye = rgba(dye, 235)
    c_soot = rgba(soot, 235)
    c_ochre = rgba(ochre, 225)
    m = 20
    bw = 44
    # Outer & inner soot rules
    d.rectangle([m, m, W - m, H - m], outline=c_soot, width=4)
    d.rectangle([m + bw, m + bw, W - m - bw, H - m - bw], outline=c_soot, width=3)
    d.rectangle([m + bw + 8, m + bw + 8, W - m - bw - 8, H - m - bw - 8], outline=c_dye, width=2)
    # Niho mano (shark-tooth) triangular frieze along top & bottom
    step = 26
    for x in range(m + bw, W - m - bw - step + 1, step):
        # Top
        d.polygon([(x, m + bw), (x + step // 2, m + 10), (x + step, m + bw)], fill=c_soot)
        d.polygon([(x + 5, m + bw - 3), (x + step // 2, m + 19), (x + step - 5, m + bw - 3)], fill=c_dye)
        # Bottom
        d.polygon([(x, H - m - bw), (x + step // 2, H - m - 10), (x + step, H - m - bw)], fill=c_soot)
        d.polygon([(x + 5, H - m - bw + 3), (x + step // 2, H - m - 19), (x + step - 5, H - m - bw + 3)], fill=c_dye)
    # Left & right braided sennit + diamond kupesi bands
    for y in range(m + bw, H - m - bw - step + 1, step):
        for bx in (m, W - m - bw):
            mid = bx + bw // 2
            d.polygon([(mid, y + 2), (bx + bw - 6, y + step // 2), (mid, y + step - 2), (bx + 6, y + step // 2)],
                      fill=c_dye, outline=c_soot, width=2)
            d.ellipse([mid - 3, y + step // 2 - 3, mid + 3, y + step // 2 + 3], fill=c_ochre)
    # Corner kapa cross-blocks
    for cx, cy in [(m, m), (W - m - bw, m), (m, H - m - bw), (W - m - bw, H - m - bw)]:
        d.rectangle([cx, cy, cx + bw, cy + bw], fill=c_soot)
        d.polygon([(cx + bw // 2, cy + 5), (cx + bw - 5, cy + bw // 2),
                   (cx + bw // 2, cy + bw - 5), (cx + 5, cy + bw // 2)], fill=c_ochre)
        d.rectangle([cx + bw // 2 - 5, cy + bw // 2 - 5, cx + bw // 2 + 5, cy + bw // 2 + 5], fill=c_dye)
    return Image.alpha_composite(img, ov)

def draw_ehon_border(img, ink="#1d1b19", seal="#b52b22", accent="#344c63"):
    """Edo ukiyo-e / ehon woodblock double sumi frame with corner key-fret & vermilion hanko seal."""
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    k = rgba(ink, 240)
    s = rgba(seal, 230)
    ac = rgba(accent, 195)
    m = 34
    # Classic thick outer + thin inner sumi ehon rule
    d.rectangle([m, m, W - m, H - m], outline=k, width=6)
    d.rectangle([m + 12, m + 12, W - m - 12, H - m - 12], outline=k, width=2)
    # Corner sayagata / key-fret notches
    L = 32
    for sx, sy, dx, dy in [(m + 12, m + 12, 1, 1), (W - m - 12, m + 12, -1, 1),
                           (m + 12, H - m - 12, 1, -1), (W - m - 12, H - m - 12, -1, -1)]:
        d.line([(sx + dx * L, sy), (sx + dx * L, sy + dy * 14),
                (sx + dx * 14, sy + dy * 14), (sx + dx * 14, sy + dy * L), (sx, sy + dy * L)],
               fill=ac, width=3)
    # Vermilion hanko artist seal stamp (bottom-left inside frame)
    hx, hy = m + 36, H - m - 96
    d.rectangle([hx, hy, hx + 38, hy + 58], fill=s, outline=rgba(darken(seal, 0.7), 240), width=2)
    # Carved seal-script abstract strokes inside hanko
    for seg in [((hx+8, hy+10), (hx+30, hy+10)), ((hx+19, hy+10), (hx+19, hy+48)),
                ((hx+10, hy+24), (hx+28, hy+24)), ((hx+10, hy+38), (hx+28, hy+38)),
                ((hx+10, hy+24), (hx+10, hy+46)), ((hx+28, hy+24), (hx+28, hy+46))]:
        d.line(seg, fill=(246, 234, 210, 220), width=2)
    # Top-right Edo vertical title cartouche (ornamental blank/geometric tanzaku)
    tx, ty = W - m - 64, m + 32
    d.rectangle([tx, ty, tx + 32, ty + 148], fill=(245, 235, 212, 210), outline=k, width=2)
    d.rectangle([tx + 4, ty + 4, tx + 28, ty + 144], outline=s, width=1)
    # Stylized calligraphic brush ticks inside cartouche
    for i in range(4):
        by = ty + 20 + i * 30
        d.line([(tx + 9, by), (tx + 23, by - 2)], fill=k, width=3)
        d.line([(tx + 16, by - 4), (tx + 15, by + 16)], fill=k, width=2)
        d.line([(tx + 10, by + 12), (tx + 22, by + 10)], fill=k, width=2)
    return Image.alpha_composite(img, ov)

# ===========================================================================
# INDIA & TANTRIC PLATES (13) — Pahari Manuscript / Temple Stone-Carving
# ===========================================================================

def render_india_ganesha():
    """1. Classical temple-carving/miniature of elephant-headed Ganesha on lotus throne."""
    img = make_wasli_substrate("india-ganesha", [
        (0.0, hex_rgb("#e8caa0")), (0.55, hex_rgb("#f0d8b2")), (1.0, hex_rgb("#d6af7d"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (42, 22, 14, 240)
    arch_outer = ellipse_pts(480, 560, 315, 390, steps=48, start_deg=180, end_deg=360) + [(795, 980), (165, 980)]
    engraved_poly(d, arch_outer, fill=rgba("#c99d68", 160), ink=ink, width=3, hatch_angle=0, hatch_spacing=11)
    arch_inner = ellipse_pts(480, 575, 255, 330, steps=48, start_deg=180, end_deg=360) + [(735, 960), (225, 960)]
    engraved_poly(d, arch_inner, fill=rgba("#a63326", 205), ink=ink, width=2, hatch_angle=45, hatch_spacing=11,
                  hatch_color=(65, 16, 12, 85))
    engraved_ellipse(d, 480, 415, 148, 148, fill=rgba("#e5b856", 215), ink=ink, width=2, hatch_angle=-30, hatch_spacing=10)
    draw_rays(d, 480, 415, 102, 146, 36, rgba("#8c5218", 180), width=2)
    draw_lotus_throne(d, 480, 915, 245, 115, rgba("#c85a62", 240), rgba("#e88c8a", 245), ink)
    ul_arm = [(375, 620), (295, 550), (268, 465), (308, 455), (336, 528), (402, 582)]
    engraved_poly(d, ul_arm, fill=rgba("#d97f54", 245), ink=ink, width=2, hatch_angle=25, hatch_spacing=8)
    d.line([(286, 460), (286, 310)], fill=rgba("#52361c", 245), width=7)
    hook = bezier_cubic((286, 330), (242, 335), (235, 385), (266, 398), steps=14)
    d.line(hook, fill=rgba("#c99c3c", 245), width=6)
    d.polygon([(286, 282), (274, 318), (298, 318)], fill=rgba("#d8b056", 245), outline=ink)
    ur_arm = [(585, 620), (665, 550), (692, 465), (652, 455), (624, 528), (558, 582)]
    engraved_poly(d, ur_arm, fill=rgba("#d97f54", 245), ink=ink, width=2, hatch_angle=-25, hatch_spacing=8)
    for a in (-40, -20, 0, 20, 40):
        draw_lotus_petal(d, 672, 438, 66, 18, a, rgba("#e68684", 245), ink)
    dhoti = bezier_cubic((335, 780), (285, 860), (355, 915), (480, 910), steps=18) + \
            bezier_cubic((480, 910), (605, 915), (675, 860), (625, 780), steps=18) + [(480, 745)]
    engraved_poly(d, dhoti, fill=rgba("#e2a73b", 245), ink=ink, width=3, hatch_angle=15, hatch_spacing=8,
                  cross_angle=-35, cross_spacing=16)
    engraved_ellipse(d, 480, 720, 128, 126, fill=rgba("#dc8558", 248), ink=ink, width=3, hatch_angle=30, hatch_spacing=9)
    d.line(bezier_quad((412, 608), (485, 685), (568, 760), 18), fill=rgba("#f4e2b4", 240), width=6)
    d.line(bezier_quad((412, 608), (485, 685), (568, 760), 18), fill=ink, width=2)
    ll_arm = [(368, 665), (312, 748), (368, 808), (412, 788), (365, 742), (398, 682)]
    engraved_poly(d, ll_arm, fill=rgba("#d97f54", 245), ink=ink, width=2, hatch_angle=35, hatch_spacing=8)
    lr_arm = [(592, 665), (648, 748), (598, 805), (558, 785), (600, 740), (562, 682)]
    engraved_poly(d, lr_arm, fill=rgba("#d97f54", 245), ink=ink, width=2, hatch_angle=-35, hatch_spacing=8)
    bowl = [(345, 785), (425, 785), (412, 822), (358, 822)]
    engraved_poly(d, bowl, fill=rgba("#c99838", 245), ink=ink, width=2, hatch_angle=0, hatch_spacing=6)
    for mx, my in [(368, 774), (386, 766), (404, 774), (386, 778)]:
        engraved_ellipse(d, mx, my, 12, 14, fill=rgba("#f4d898", 250), ink=ink, width=2, hatch_angle=45, hatch_spacing=5)
    for side in (-1, 1):
        ear = bezier_cubic((480 + side * 66, 388), (480 + side * 165, 365),
                           (480 + side * 172, 488), (480 + side * 88, 520), steps=20) + \
              [(480 + side * 62, 465)]
        engraved_poly(d, ear, fill=rgba("#d1764c", 248), ink=ink, width=3, hatch_angle=side * 25, hatch_spacing=8)
    engraved_ellipse(d, 480, 448, 86, 82, fill=rgba("#e08b5e", 252), ink=ink, width=3, hatch_angle=20, hatch_spacing=9)
    trunk_l = bezier_cubic((452, 476), (446, 562), (432, 640), (392, 672), steps=20)
    trunk_r = bezier_cubic((392, 672), (455, 678), (508, 588), (508, 476), steps=20)
    engraved_poly(d, trunk_l + trunk_r[1:], fill=rgba("#dc8254", 252), ink=ink, width=3, hatch_angle=-10, hatch_spacing=9)
    tusk_l = bezier_quad((432, 496), (404, 535), (418, 566), 12) + [(438, 542), (448, 502)]
    engraved_poly(d, tusk_l, fill=rgba("#f8f0dc", 252), ink=ink, width=2, hatch_angle=45, hatch_spacing=6)
    tusk_r = [(518, 496), (540, 526), (528, 534), (508, 506)]
    engraved_poly(d, tusk_r, fill=rgba("#f8f0dc", 252), ink=ink, width=2, hatch_angle=45, hatch_spacing=6)
    for side in (-1, 1):
        ex = 480 + side * 34
        d.ellipse([ex - 11, 428, ex + 11, 444], fill=(250, 244, 232, 250), outline=ink, width=2)
        d.ellipse([ex - 5, 431, ex + 5, 441], fill=ink)
    for dy in (-10, -2, 6):
        d.line([(460, 398 + dy), (500, 398 + dy)], fill=rgba("#f5ebd2", 245), width=3)
    d.ellipse([474, 396, 486, 408], fill=rgba("#b8221a", 250))
    for tier, (tw, ty, th) in enumerate([(74, 354, 42), (56, 316, 40), (38, 280, 38), (18, 248, 34)]):
        cpts = [(480 - tw, ty + th), (480 - tw * 0.78, ty), (480 + tw * 0.78, ty), (480 + tw, ty + th)]
        engraved_poly(d, cpts, fill=rgba("#dfb042" if tier % 2 == 0 else "#c88e28", 250),
                      ink=ink, width=2, hatch_angle=0, hatch_spacing=6)
    d.ellipse([470, 224, 490, 250], fill=rgba("#e8c058", 250), outline=ink, width=2)
    return draw_hashiya_border(img, primary="#8c231c", gold="#d4a442")


def render_india_bodhi():
    """2. Spreading Bodhi tree canopy with veined heart-shaped leaves sheltering the diamond throne."""
    img = make_wasli_substrate("india-bodhi", [
        (0.0, hex_rgb("#d5c39c")), (0.45, hex_rgb("#ebd7ad")), (1.0, hex_rgb("#c7a97c"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (36, 24, 14, 238)
    rng = seed_rng("india-bodhi-leaves")
    engraved_ellipse(d, 480, 500, 330, 330, fill=rgba("#e7c46a", 125), ink=rgba("#b4832c", 160), width=2, hatch_angle=None)
    draw_rays(d, 480, 520, 120, 360, 48, rgba("#b88228", 115), width=2)
    engraved_poly(d, [(72, 920), (888, 920), (888, 1200), (72, 1200)],
                  fill=rgba("#b8956a", 215), ink=ink, width=2, hatch_angle=0, hatch_spacing=12)
    trunk = bezier_cubic((415, 920), (435, 780), (442, 660), (420, 535), steps=18) + \
            [(480, 515), (540, 535)] + \
            bezier_cubic((540, 535), (518, 660), (525, 780), (545, 920), steps=18)
    engraved_poly(d, trunk, fill=rgba("#7e5a3b", 248), ink=ink, width=3, hatch_angle=86, hatch_spacing=8,
                  cross_angle=20, cross_spacing=18)
    for bpts in [
        [(448, 560), (350, 470), (235, 430), (242, 448), (355, 495), (455, 590)],
        [(512, 560), (610, 470), (725, 430), (718, 448), (605, 495), (505, 590)],
        [(472, 540), (430, 400), (370, 305), (388, 300), (450, 395), (488, 535)],
        [(488, 540), (530, 400), (590, 305), (572, 300), (510, 395), (472, 535)],
    ]:
        engraved_poly(d, bpts, fill=rgba("#6e4c30", 245), ink=ink, width=2, hatch_angle=60, hatch_spacing=7)
    leaf_colors = ["#3b6e3c", "#4d8246", "#2f5c34", "#608e48", "#3f7442"]
    def draw_bodhi_leaf(cx, cy, sz, ang, col):
        rad = math.radians(ang)
        ca, sa = math.cos(rad), math.sin(rad)
        def tf(lx, ly):
            return (cx + lx * ca - ly * sa, cy + lx * sa + ly * ca)
        pts = (
            bezier_cubic(tf(0, -sz*0.6), tf(-sz*0.75, -sz*0.95), tf(-sz*0.95, sz*0.15), tf(0, sz*0.95), 10) +
            bezier_cubic(tf(0, sz*0.95), tf(sz*0.95, sz*0.15), tf(sz*0.75, -sz*0.95), tf(0, -sz*0.6), 10)[1:]
        )
        d.polygon(pts, fill=rgba(col, 240), outline=ink)
        d.line([tf(0, -sz*0.52), tf(0, sz*1.08)], fill=rgba("#e0cfa0", 170), width=1)
        for vy in (-0.2, 0.1, 0.4):
            d.line([tf(0, sz*vy), tf(-sz*0.42, sz*(vy+0.16))], fill=rgba("#e0cfa0", 120), width=1)
            d.line([tf(0, sz*vy), tf(sz*0.42, sz*(vy+0.16))], fill=rgba("#e0cfa0", 120), width=1)
    engraved_ellipse(d, 480, 395, 315, 225, fill=rgba("#254528", 230), ink=ink, width=2, hatch_angle=45, hatch_spacing=9)
    for _ in range(95):
        ang_c = rng.uniform(0, 2 * math.pi)
        rad_f = math.sqrt(rng.uniform(0.02, 1.0))
        lx = 480 + math.cos(ang_c) * 305 * rad_f
        ly = 395 + math.sin(ang_c) * 215 * rad_f
        sz = rng.uniform(22, 38)
        rot = math.degrees(math.atan2(ly - 420, lx - 480)) - 90 + rng.uniform(-35, 35)
        draw_bodhi_leaf(lx, ly, sz, rot, rng.choice(leaf_colors))
    engraved_poly(d, [(255, 915), (705, 915), (730, 1020), (230, 1020)],
                  fill=rgba("#c69c6d", 250), ink=ink, width=3, hatch_angle=0, hatch_spacing=8)
    engraved_poly(d, [(290, 845), (670, 845), (695, 915), (265, 915)],
                  fill=rgba("#d8b482", 250), ink=ink, width=3, hatch_angle=35, hatch_spacing=9)
    for px in range(300, 650, 58):
        d.polygon([(px + 28, 926), (px + 52, 965), (px + 28, 1004), (px + 4, 965)],
                  fill=rgba("#a67848", 220), outline=ink, width=2)
        d.ellipse([px + 22, 959, px + 34, 971], fill=rgba("#e5c268", 235), outline=ink)
    engraved_poly(d, [(320, 815), (640, 815), (656, 848), (304, 848)],
                  fill=rgba("#a83424", 248), ink=ink, width=2, hatch_angle=-25, hatch_spacing=7)
    for gx in range(315, 646, 26):
        d.ellipse([gx - 10, 836, gx + 10, 856], fill=rgba("#e8b038" if gx % 52 == 0 else "#f2e2b8", 248), outline=ink, width=1)
    for sx in (185, 775):
        engraved_poly(d, [(sx - 24, 1020), (sx + 24, 1020), (sx + 16, 955), (sx - 16, 955)],
                      fill=rgba("#c49338", 245), ink=ink, width=2, hatch_angle=0, hatch_spacing=6)
        d.line(bezier_cubic((sx, 950), (sx - 18, 900), (sx + 18, 860), (sx - 8, 810), 16),
               fill=rgba("#f4ebd4", 170), width=4)
    return draw_hashiya_border(img, primary="#315636", gold="#d2a442")


def render_india_brahma():
    """3. Classical manuscript plate of four-faced Brahma on pink lotus with Veda scrolls & kamandalu."""
    img = make_wasli_substrate("india-brahma", [
        (0.0, hex_rgb("#2c4266")), (0.38, hex_rgb("#48698c")), (0.68, hex_rgb("#c9aa80")), (1.0, hex_rgb("#3d6078"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (34, 20, 14, 240)
    for y in range(920, 1210, 18):
        pts = [(x, y + 6 * math.sin(x * 0.03 + y)) for x in range(68, 892, 16)]
        d.line(pts, fill=rgba("#d9ceb2", 120), width=2)
    engraved_ellipse(d, 480, 470, 225, 225, fill=rgba("#e4b952", 215), ink=ink, width=3, hatch_angle=45, hatch_spacing=11)
    draw_rays(d, 480, 470, 150, 224, 40, rgba("#9a5e18", 175), width=2)
    draw_lotus_throne(d, 480, 880, 265, 130, rgba("#c85668", 245), rgba("#ef96a2", 248), ink)
    engraved_poly(d, [(388, 595), (295, 535), (275, 468), (312, 460), (332, 515), (410, 565)],
                  fill=rgba("#d98b60", 248), ink=ink, width=2, hatch_angle=30, hatch_spacing=8)
    pothi = [(210, 428), (345, 408), (352, 456), (217, 476)]
    engraved_poly(d, pothi, fill=rgba("#ebd49b", 250), ink=ink, width=2, hatch_angle=-8, hatch_spacing=6)
    d.line([(278, 418), (285, 466)], fill=rgba("#a62820", 245), width=5)
    engraved_poly(d, [(572, 595), (665, 535), (685, 468), (648, 460), (628, 515), (550, 565)],
                  fill=rgba("#d98b60", 248), ink=ink, width=2, hatch_angle=-30, hatch_spacing=8)
    for i in range(14):
        a = 2 * math.pi * i / 14
        bx, by = 678 + 30 * math.cos(a), 418 + 38 * math.sin(a)
        d.ellipse([bx - 6, by - 6, bx + 6, by + 6], fill=rgba("#8c4420", 248), outline=ink, width=1)
    engraved_poly(d, [(565, 655), (640, 725), (618, 768), (582, 755), (602, 720), (545, 678)],
                  fill=rgba("#d98b60", 248), ink=ink, width=2, hatch_angle=-20, hatch_spacing=8)
    engraved_ellipse(d, 632, 795, 34, 38, fill=rgba("#d4a03c", 250), ink=ink, width=2, hatch_angle=25, hatch_spacing=6)
    engraved_poly(d, [(622, 742), (642, 742), (646, 764), (618, 764)], fill=rgba("#dfb24c", 250), ink=ink, width=2, hatch_angle=0, hatch_spacing=5)
    d.arc([602, 726, 662, 780], 180, 360, fill=rgba("#c8922c", 250), width=4)
    engraved_poly(d, [(395, 655), (320, 725), (342, 768), (378, 755), (358, 720), (415, 678)],
                  fill=rgba("#d98b60", 248), ink=ink, width=2, hatch_angle=20, hatch_spacing=8)
    draw_lotus_petal(d, 336, 752, 54, 18, -20, rgba("#ef96a2", 248), ink)
    engraved_poly(d, [(355, 765), (605, 765), (645, 868), (315, 868)],
                  fill=rgba("#f2e4c4", 248), ink=ink, width=3, hatch_angle=20, hatch_spacing=8)
    engraved_poly(d, [(410, 575), (550, 575), (578, 770), (382, 770)],
                  fill=rgba("#de8f64", 248), ink=ink, width=3, hatch_angle=35, hatch_spacing=9)
    d.line(bezier_cubic((395, 588), (440, 680), (520, 680), (565, 588), 20), fill=rgba("#c8362a", 235), width=16)
    d.line(bezier_cubic((395, 588), (440, 680), (520, 680), (565, 588), 20), fill=rgba("#e5be58", 230), width=4)
    for fx, fy, rx, ry, crown_h in [(404, 466, 38, 48, 86), (556, 466, 38, 48, 86), (480, 458, 48, 58, 108)]:
        engraved_ellipse(d, fx, fy, rx, ry, fill=rgba("#e49c70", 252), ink=ink, width=2, hatch_angle=25, hatch_spacing=8)
        beard = [(fx - rx * 0.72, fy + ry * 0.25), (fx, fy + ry * 1.15), (fx + rx * 0.72, fy + ry * 0.25)]
        engraved_poly(d, beard, fill=rgba("#efe8d8", 248), ink=ink, width=2, hatch_angle=90, hatch_spacing=5)
        if fx == 480:
            for side in (-1, 1):
                d.ellipse([fx + side * 16 - 6, fy - 12, fx + side * 16 + 6, fy - 4], fill=(250, 246, 238, 250), outline=ink)
                d.ellipse([fx + side * 16 - 2, fy - 10, fx + side * 16 + 2, fy - 6], fill=ink)
        else:
            sx = 1 if fx > 480 else -1
            d.ellipse([fx + sx * 12 - 5, fy - 10, fx + sx * 12 + 5, fy - 3], fill=(250, 246, 238, 250), outline=ink)
            d.ellipse([fx + sx * 12 - 2, fy - 9, fx + sx * 12 + 2, fy - 5], fill=ink)
        crown = [(fx - rx * 0.82, fy - ry * 0.65), (fx - rx * 0.48, fy - ry * 0.65 - crown_h * 0.7),
                 (fx, fy - ry * 0.65 - crown_h), (fx + rx * 0.48, fy - ry * 0.65 - crown_h * 0.7),
                 (fx + rx * 0.82, fy - ry * 0.65)]
        engraved_poly(d, crown, fill=rgba("#deb040", 250), ink=ink, width=2, hatch_angle=0, hatch_spacing=6)
    return draw_hashiya_border(img, primary="#293f62", gold="#d8aa46")


def render_india_chakra_chart():
    """4. Antique yogic manuscript scroll depicting the seven-lotus Sushumna subtle-body axis."""
    img = make_wasli_substrate("india-chakra-chart", [
        (0.0, hex_rgb("#e5d0a8")), (0.5, hex_rgb("#eedcb6")), (1.0, hex_rgb("#d4ba8c"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (40, 26, 16, 238)
    for ry in (118, 1142):
        engraved_poly(d, [(135, ry), (825, ry), (825, ry + 26), (135, ry + 26)],
                      fill=rgba("#6e4626", 245), ink=ink, width=2, hatch_angle=0, hatch_spacing=5)
        for ex in (122, 838):
            engraved_ellipse(d, ex, ry + 13, 16, 18, fill=rgba("#c9993c", 250), ink=ink, width=2, hatch_angle=45, hatch_spacing=5)
    body = (
        bezier_cubic((480, 268), (540, 268), (545, 360), (515, 395), 14) +
        bezier_cubic((515, 395), (610, 428), (645, 560), (630, 740), 18) +
        bezier_cubic((630, 740), (755, 815), (765, 965), (640, 995), 18) +
        [(480, 1008), (320, 995)] +
        bezier_cubic((320, 995), (195, 965), (205, 815), (330, 740), 18) +
        bezier_cubic((330, 740), (315, 560), (350, 428), (445, 395), 18) +
        bezier_cubic((445, 395), (415, 360), (420, 268), (480, 268), 14)
    )
    engraved_poly(d, body, fill=rgba("#d5b78a", 215), ink=ink, width=3, hatch_angle=40, hatch_spacing=12,
                  hatch_color=(98, 70, 44, 70))
    d.rectangle([471, 215, 489, 985], fill=rgba("#f2dfb2", 230), outline=ink, width=2)
    ida_pts, ping_pts = [], []
    for y in range(290, 960, 8):
        t = (y - 290) / 670.0
        amp = 68 * math.sin(t * math.pi) + 22
        off = amp * math.sin(t * 6 * math.pi)
        ida_pts.append((480 - off, y))
        ping_pts.append((480 + off, y))
    d.line(ida_pts, fill=rgba("#2a4a78", 220), width=5)
    d.line(ping_pts, fill=rgba("#b83a24", 220), width=5)
    chakras = [
        (215, 62, 16, "#7b4c94", "#e4c268"),
        (332, 34, 2,  "#3a4f8c", "#d8c494"),
        (445, 38, 12, "#2f7894", "#a8d2dc"),
        (565, 46, 12, "#3a7d4c", "#c6dc9c"),
        (692, 44, 10, "#d4982c", "#f2d882"),
        (818, 42, 6,  "#d25e28", "#f0b478"),
        (938, 44, 4,  "#a82624", "#e08474"),
    ]
    for cy, rad, n_petals, col, inner in chakras:
        for i in range(n_petals):
            a = i * 360.0 / n_petals
            draw_lotus_petal(d, 480, cy, rad, max(7, rad * 0.28), a, rgba(col, 238), ink)
        engraved_ellipse(d, 480, cy, rad * 0.42, rad * 0.42, fill=rgba(inner, 248), ink=ink, width=2, hatch_angle=0, hatch_spacing=5)
        for side in (-1, 1):
            d.line([(480 + side * (rad + 14), cy), (480 + side * 265, cy)], fill=rgba("#5a3e24", 150), width=1)
            for k in range(3):
                lx = 480 + side * (275 + k * 24)
                d.line([(lx, cy - 5), (lx + side * 14, cy - 5)], fill=rgba("#4e331c", 180), width=2)
                d.line([(lx, cy + 4), (lx + side * 10, cy + 4)], fill=rgba("#4e331c", 140), width=1)
    return draw_hashiya_border(img, primary="#2a3c5e", gold="#c89b3c")


def render_india_gandharva():
    """5. Celestial Gandharva's ornate veena lute surrounded by Pahari lotus clouds & floral border."""
    img = make_wasli_substrate("india-gandharva", [
        (0.0, hex_rgb("#2e4064")), (0.45, hex_rgb("#546e8e")), (0.8, hex_rgb("#c89f74")), (1.0, hex_rgb("#9e6b48"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (34, 20, 14, 240)
    for cx, cy, sc, col in [
        (230, 260, 115, rgba("#ebd8b2", 215)), (730, 290, 120, rgba("#e4caa0", 210)),
        (210, 880, 130, rgba("#e0c296", 215)), (740, 920, 125, rgba("#ebd6ae", 215)),
        (480, 1040, 150, rgba("#d8b282", 220)),
    ]:
        draw_pahari_cloud(d, cx, cy, sc, col, ink, accent=rgba("#a6442a", 180))
    draw_rays(d, 480, 620, 80, 340, 32, rgba("#e8c878", 95), width=2)
    engraved_ellipse(d, 325, 865, 132, 116, fill=rgba("#a84824", 250), ink=ink, width=3,
                     hatch_angle=25, hatch_spacing=8, rot_deg=-30, cross_angle=-45)
    engraved_ellipse(d, 338, 845, 58, 50, fill=rgba("#dfba68", 248), ink=ink, width=2, hatch_angle=0, hatch_spacing=6, rot_deg=-30)
    for i in range(12):
        draw_lotus_petal(d, 338, 845, 42, 10, i * 30, rgba("#c85a32", 230), ink)
    engraved_ellipse(d, 632, 472, 72, 66, fill=rgba("#b4582a", 248), ink=ink, width=3, hatch_angle=-30, hatch_spacing=8)
    engraved_ellipse(d, 632, 472, 32, 32, fill=rgba("#dfb862", 245), ink=ink, width=2, hatch_angle=45, hatch_spacing=6)
    neck = [(365, 760), (632, 315), (674, 340), (408, 785)]
    engraved_poly(d, neck, fill=rgba("#6e361c", 252), ink=ink, width=3, hatch_angle=-58, hatch_spacing=6)
    for i in range(1, 16):
        t = i / 16.0
        fx0 = 374 + (638 - 374) * t
        fy0 = 766 + (322 - 766) * t
        d.line([(fx0 - 16, fy0 - 10), (fx0 + 24, fy0 + 14)], fill=rgba("#e4bc58", 240), width=3)
    for s in (-10, -4, 2, 8):
        d.line([(340 + s, 838 + s * 0.6), (650 + s, 328 + s * 0.6)], fill=rgba("#f4dfa0", 230), width=1)
    yali = bezier_cubic((636, 320), (670, 235), (755, 235), (748, 305), 18) + \
           bezier_cubic((748, 305), (742, 355), (688, 368), (668, 336), 16)
    engraved_poly(d, yali, fill=rgba("#d49c36", 250), ink=ink, width=3, hatch_angle=35, hatch_spacing=6)
    d.ellipse([700, 272, 714, 286], fill=rgba("#b4241a", 250), outline=ink)
    for px, py in [(620, 348), (602, 378), (675, 365), (656, 395)]:
        d.line([(px, py), (px - 26, py - 16)], fill=rgba("#5a2e16", 248), width=5)
        d.ellipse([px - 34, py - 24, px - 18, py - 8], fill=rgba("#e2b852", 250), outline=ink, width=2)
    for bx, by, sc in [(260, 445, 0.85), (710, 695, 0.9), (515, 960, 0.75)]:
        for a in (-50, -25, 0, 25, 50):
            draw_lotus_petal(d, bx, by, 54 * sc, 15 * sc, a, rgba("#ea8e92", 242), ink)
    return draw_hashiya_border(img, primary="#7a2434", gold="#d8aa44")


def render_india_ganges():
    """6. Sacred River Ganga descending from Himalayan snow-peaks past carved temple ghats & floating lotus lamps."""
    img = make_wasli_substrate("india-ganges", [
        (0.0, hex_rgb("#c89b6e")), (0.28, hex_rgb("#ebd3a8")), (0.55, hex_rgb("#d5c29e")), (1.0, hex_rgb("#2c506e"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (34, 22, 14, 238)
    peaks = [
        ([(72, 480), (225, 220), (380, 470)], "#dce2e6", "#7a8c9e"),
        ([(550, 470), (735, 200), (888, 465)], "#d8dfe4", "#72869a"),
        ([(285, 495), (480, 155), (680, 495)], "#f0ece0", "#6c8094"),
    ]
    for pts, light, shade in peaks:
        engraved_poly(d, pts, fill=rgba(light, 248), ink=ink, width=3, hatch_angle=-35, hatch_spacing=10)
        apex = pts[1]
        mid_b = ((pts[0][0] + pts[2][0]) * 0.5, pts[2][1])
        engraved_poly(d, [apex, pts[2], mid_b], fill=rgba(shade, 220), ink=ink, width=2, hatch_angle=40, hatch_spacing=7)
    river_l = bezier_cubic((462, 330), (390, 460), (545, 560), (350, 740), 20) + \
              bezier_cubic((350, 740), (240, 860), (140, 1020), (72, 1210), 16)
    river_r = bezier_cubic((888, 1210), (780, 990), (650, 860), (575, 740), 16) + \
              bezier_cubic((575, 740), (640, 560), (490, 460), (498, 330), 20)
    engraved_poly(d, river_l + river_r, fill=rgba("#3b6f8e", 242), ink=ink, width=3, hatch_angle=0, hatch_spacing=10,
                  hatch_color=(215, 232, 240, 110))
    engraved_poly(d, [(72, 650), (340, 650), (310, 880), (72, 880)],
                  fill=rgba("#cfa26e", 248), ink=ink, width=2, hatch_angle=0, hatch_spacing=9)
    for step_i in range(6):
        sy = 770 + step_i * 18
        d.line([(72, sy), (330 - step_i * 5, sy)], fill=ink, width=2)
    shikhara_l = [(130, 650), (148, 520), (185, 455), (222, 520), (240, 650)]
    engraved_poly(d, shikhara_l, fill=rgba("#c4864a", 250), ink=ink, width=3, hatch_angle=0, hatch_spacing=7)
    d.ellipse([172, 434, 198, 456], fill=rgba("#e2b444", 250), outline=ink, width=2)
    engraved_poly(d, [(625, 665), (888, 665), (888, 895), (655, 895)],
                  fill=rgba("#c89864", 248), ink=ink, width=2, hatch_angle=0, hatch_spacing=9)
    for step_i in range(6):
        sy = 785 + step_i * 18
        d.line([(632 + step_i * 5, sy), (888, sy)], fill=ink, width=2)
    shikhara_r = [(705, 665), (724, 530), (762, 468), (800, 530), (818, 665)]
    engraved_poly(d, shikhara_r, fill=rgba("#bc7e42", 250), ink=ink, width=3, hatch_angle=0, hatch_spacing=7)
    d.ellipse([748, 446, 776, 468], fill=rgba("#e2b444", 250), outline=ink, width=2)
    for lx, ly, sc in [(480, 910, 0.72), (340, 1020, 0.92), (595, 1045, 0.88), (465, 1135, 1.05)]:
        d.ellipse([lx - 44 * sc, ly - 16 * sc, lx + 44 * sc, ly + 22 * sc], fill=rgba("#f4c454", 75))
        for a in (-55, -28, 0, 28, 55):
            draw_lotus_petal(d, lx, ly + 4 * sc, 34 * sc, 11 * sc, a, rgba("#ec8e8c", 245), ink)
        flame = [(lx, ly - 26 * sc), (lx + 9 * sc, ly - 4 * sc), (lx, ly + 4 * sc), (lx - 9 * sc, ly - 4 * sc)]
        d.polygon(flame, fill=rgba("#ffe074", 252), outline=rgba("#c85218", 230))
    return draw_hashiya_border(img, primary="#264b68", gold="#d6a846")


def render_india_hanuman():
    """7. Classical Pahari plate of Hanuman's golden gada mace & banner bearing Mount Dronagiri amidst clouds."""
    img = make_wasli_substrate("india-hanuman", [
        (0.0, hex_rgb("#c85a32")), (0.42, hex_rgb("#e59d54")), (0.78, hex_rgb("#ecc88a")), (1.0, hex_rgb("#b87444"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (38, 20, 12, 240)
    draw_rays(d, 480, 560, 75, 420, 44, rgba("#f8df94", 130), width=3)
    for cx, cy, sc in [(210, 270, 115), (750, 260, 115), (200, 960, 135), (760, 940, 130), (480, 1065, 155)]:
        draw_pahari_cloud(d, cx, cy, sc, rgba("#f0dfc0", 225), ink, accent=rgba("#b23a22", 185))
    d.line([(245, 225), (645, 1030)], fill=rgba("#5c361a", 250), width=14)
    d.line([(245, 225), (645, 1030)], fill=rgba("#d8a642", 240), width=4)
    top_edge = bezier_cubic((262, 255), (430, 210), (590, 315), (785, 250), 22)
    bot_edge = bezier_cubic((765, 445), (595, 515), (445, 445), (345, 430), 22)
    banner = top_edge + [(695, 365)] + bot_edge
    engraved_poly(d, banner, fill=rgba("#c4331c", 248), ink=ink, width=3, hatch_angle=15, hatch_spacing=9,
                  hatch_color=(72, 16, 10, 95))
    d.line(top_edge, fill=rgba("#e8be52", 245), width=5)
    mtn = [(430, 426), (488, 326), (525, 355), (568, 294), (622, 376), (656, 432)]
    engraved_poly(d, mtn, fill=rgba("#3c6e44", 248), ink=ink, width=2, hatch_angle=-35, hatch_spacing=7)
    engraved_poly(d, [(568, 294), (622, 376), (578, 430), (542, 372)],
                  fill=rgba("#284e30", 230), ink=ink, width=2, hatch_angle=35, hatch_spacing=6)
    for hx, hy in [(488, 318), (568, 286), (536, 336)]:
        d.ellipse([hx - 12, hy - 12, hx + 12, hy + 12], fill=rgba("#f8dc76", 245), outline=ink, width=1)
    shaft = [(265, 985), (545, 675), (575, 702), (295, 1012)]
    engraved_poly(d, shaft, fill=rgba("#d69e32", 252), ink=ink, width=3, hatch_angle=-48, hatch_spacing=7)
    for t in (0.12, 0.25, 0.45, 0.72, 0.88):
        gx = 280 + (560 - 280) * t
        gy = 998 + (688 - 998) * t
        engraved_ellipse(d, gx, gy, 24, 12, fill=rgba("#b87c22", 250), ink=ink, width=2, hatch_angle=42, hatch_spacing=5, rot_deg=42)
    gx, gy = 625, 615
    engraved_ellipse(d, gx, gy, 118, 108, fill=rgba("#e2b03c", 252), ink=ink, width=3,
                     hatch_angle=35, hatch_spacing=8, rot_deg=-45, cross_angle=-45)
    for off in (-65, -32, 0, 32, 65):
        p0 = rotate_pt((gx + off, gy - 98), gx, gy, 42)
        p1 = rotate_pt((gx + off * 1.25, gy), gx, gy, 42)
        p2 = rotate_pt((gx + off, gy + 98), gx, gy, 42)
        d.line(bezier_quad(p0, p1, p2, 16), fill=ink, width=3)
    tip = [rotate_pt((gx - 28, gy - 102), gx, gy, 42),
           rotate_pt((gx, gy - 168), gx, gy, 42),
           rotate_pt((gx + 28, gy - 102), gx, gy, 42)]
    engraved_poly(d, tip, fill=rgba("#f0c858", 252), ink=ink, width=3, hatch_angle=42, hatch_spacing=6)
    return draw_hashiya_border(img, primary="#962a18", gold="#e0b246")


def render_india_homa():
    """8. Engraved Vedic fire-altar (homa kunda) with layered brick geometry, rising flames, sruva ladle & smoke."""
    img = make_wasli_substrate("india-homa", [
        (0.0, hex_rgb("#2e201e")), (0.45, hex_rgb("#5e3424")), (0.78, hex_rgb("#c48b56")), (1.0, hex_rgb("#94623c"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (34, 18, 12, 242)
    # Warm fire-glow aura (soft blurred atmospheric light)
    img = add_soft_glow(img, [
        ([210, 310, 750, 840], rgba("#e88c2c", 135)),
        ([320, 460, 640, 810], rgba("#f6cf62", 140)),
    ], blur_radius=55)
    d = ImageDraw.Draw(img, "RGBA")
    # Curling incense & sacrificial smoke ribbons rising into dark sanctuary ceiling
    for sx, amp, ph in [(415, 36, 0.2), (480, 44, 1.5), (545, 34, 2.8)]:
        pts = [(sx + amp * math.sin((540 - y) * 0.014 + ph), y) for y in range(520, 125, -10)]
        d.line(pts, fill=rgba("#e8dcc4", 95), width=12)
        d.line(pts, fill=rgba("#f6efe0", 135), width=4)
    # Isometric three-tiered stepped brick Vedic Homa Kunda altar
    # Tier 1 (lowest wide terrace)
    t1_front_l = [(155, 920), (480, 1065), (480, 1135), (155, 990)]
    t1_front_r = [(805, 920), (480, 1065), (480, 1135), (805, 990)]
    t1_top = [(480, 775), (805, 920), (480, 1065), (155, 920)]
    engraved_poly(d, t1_top, fill=rgba("#d4945c", 250), ink=ink, width=3, hatch_angle=25, hatch_spacing=9)
    engraved_poly(d, t1_front_l, fill=rgba("#b26838", 252), ink=ink, width=3, hatch_angle=24, hatch_spacing=7)
    engraved_poly(d, t1_front_r, fill=rgba("#8c4c26", 252), ink=ink, width=3, hatch_angle=-24, hatch_spacing=7)
    # Brick masonry courses on Tier 1
    for i in range(1, 6):
        u = i / 6.0
        d.line([(155 + 325 * u, 920 + 145 * u), (155 + 325 * u, 990 + 145 * u)], fill=ink, width=2)
        d.line([(805 - 325 * u, 920 + 145 * u), (805 - 325 * u, 990 + 145 * u)], fill=ink, width=2)
    # Tier 2 (middle stepped rim)
    t2_front_l = [(220, 845), (480, 960), (480, 1015), (220, 900)]
    t2_front_r = [(740, 845), (480, 960), (480, 1015), (740, 900)]
    t2_top = [(480, 730), (740, 845), (480, 960), (220, 845)]
    engraved_poly(d, t2_top, fill=rgba("#dea068", 250), ink=ink, width=3, hatch_angle=-25, hatch_spacing=8)
    engraved_poly(d, t2_front_l, fill=rgba("#bd713e", 252), ink=ink, width=3, hatch_angle=24, hatch_spacing=7)
    engraved_poly(d, t2_front_r, fill=rgba("#96522a", 252), ink=ink, width=3, hatch_angle=-24, hatch_spacing=7)
    # Inner sunken fire pit
    pit = [(480, 760), (675, 845), (480, 930), (285, 845)]
    engraved_poly(d, pit, fill=rgba("#3c1b12", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=6)
    # Stacked sacrificial samidha firewood logs inside pit
    for p0, p1 in [((360, 842), (575, 882)), ((385, 882), (590, 835)), ((410, 818), (555, 868))]:
        d.line([p0, p1], fill=rgba("#6e3e1e", 252), width=16)
        d.line([p0, p1], fill=ink, width=2)
    # Roaring layered sacred Agni flames (outer crimson, mid saffron, inner gold)
    def draw_flame(cx, cy, w, h, lean, col):
        l = bezier_cubic((cx - w, cy), (cx - w * 1.15, cy - h * 0.45), (cx + lean - w * 0.25, cy - h * 0.72), (cx + lean, cy - h), 16)
        r = bezier_cubic((cx + lean, cy - h), (cx + lean + w * 0.35, cy - h * 0.65), (cx + w * 1.1, cy - h * 0.4), (cx + w, cy), 16)
        engraved_poly(d, l + r[1:], fill=rgba(col, 245), ink=ink, width=2, hatch_angle=80, hatch_spacing=8)
    draw_flame(410, 845, 58, 250, -35, "#c4321a")
    draw_flame(550, 845, 58, 240, 38, "#c4321a")
    draw_flame(480, 855, 92, 375, 10, "#d4421c")
    draw_flame(445, 855, 55, 250, -16, "#e88a28")
    draw_flame(518, 855, 52, 235, 18, "#e88a28")
    draw_flame(480, 860, 48, 225, 4, "#f8d458")
    # Carved wooden sruva ghee ladle resting diagonally across right altar corner
    d.line([(530, 862), (792, 742)], fill=rgba("#5e3418", 252), width=14)
    d.line([(530, 862), (792, 742)], fill=rgba("#c68c3e", 230), width=4)
    engraved_ellipse(d, 525, 865, 28, 18, fill=rgba("#8c5024", 252), ink=ink, width=2, hatch_angle=30, hatch_spacing=5, rot_deg=-24)
    # Scattered kusha grass blades & brass ghee offering cup in foreground
    for gx in range(180, 340, 22):
        d.line([(gx, 1075), (gx + 45, 1030)], fill=rgba("#4b7238", 230), width=3)
    engraved_ellipse(d, 745, 1060, 44, 24, fill=rgba("#d4a03c", 250), ink=ink, width=2, hatch_angle=0, hatch_spacing=5)
    return draw_hashiya_border(img, primary="#8e2818", gold="#d8a23c")


def render_india_kalachakra():
    """9. Tibetan thangka-style engraved Kalachakra ('Wheel of Time') sacred mandala & monogram."""
    img = make_wasli_substrate("india-kalachakra", [
        (0.0, hex_rgb("#1c2b48")), (0.5, hex_rgb("#283c5e")), (1.0, hex_rgb("#1a263e"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (26, 16, 12, 245)
    cx, cy = 480, 625
    # Outer flaming vajra ring of wisdom fire
    for i in range(48):
        a = i * 360.0 / 48.0
        col = "#d84824" if i % 2 == 0 else "#e6a434"
        rad = math.radians(a)
        fx, fy = cx + 336 * math.cos(rad), cy + 336 * math.sin(rad)
        draw_lotus_petal(d, fx, fy, 46, 14, a + 90, rgba(col, 238), ink)
    # Concentric mandala rings: gold vajra ring, 16-petal lotus sanctuary ring
    engraved_ellipse(d, cx, cy, 336, 336, fill=rgba("#c99836", 242), ink=ink, width=3, hatch_angle=45, hatch_spacing=10)
    engraved_ellipse(d, cx, cy, 314, 314, fill=rgba("#264268", 248), ink=ink, width=2, hatch_angle=-45, hatch_spacing=10)
    # 16-petal polychrome thangka lotus ring
    lotus_cols = ["#c83c2b", "#3a7d52", "#d8a436", "#3a5c94"]
    for i in range(16):
        a = i * 22.5
        draw_lotus_petal(d, cx, cy, 306, 44, a, rgba(lotus_cols[i % 4], 242), ink)
    # Inner dark indigo sanctuary disk
    engraved_ellipse(d, cx, cy, 236, 236, fill=rgba("#1c2a44", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=9)
    # Square mandala palace with four cardinal T-shaped torana temple gates
    s = 152
    # Four directional quadrant triangles (traditional Kalachakra colors: east black/blue, south red, west yellow, north white/green)
    engraved_poly(d, [(cx, cy), (cx - s, cy - s), (cx + s, cy - s)], fill=rgba("#2f6e4e", 242), ink=ink, width=2, hatch_angle=0, hatch_spacing=8)
    engraved_poly(d, [(cx, cy), (cx + s, cy - s), (cx + s, cy + s)], fill=rgba("#c83828", 242), ink=ink, width=2, hatch_angle=90, hatch_spacing=8)
    engraved_poly(d, [(cx, cy), (cx + s, cy + s), (cx - s, cy + s)], fill=rgba("#dca434", 242), ink=ink, width=2, hatch_angle=0, hatch_spacing=8)
    engraved_poly(d, [(cx, cy), (cx - s, cy + s), (cx - s, cy - s)], fill=rgba("#2b4b7a", 242), ink=ink, width=2, hatch_angle=90, hatch_spacing=8)
    # Palace walls & 4 cardinal torana gates
    d.rectangle([cx - s, cy - s, cx + s, cy + s], outline=rgba("#e8c258", 248), width=8)
    d.rectangle([cx - s - 8, cy - s - 8, cx + s + 8, cy + s + 8], outline=ink, width=2)
    for ang in (0, 90, 180, 270):
        gate = [rotate_pt((cx - 34, cy - s), cx, cy, ang),
                rotate_pt((cx - 34, cy - s - 28), cx, cy, ang),
                rotate_pt((cx - 56, cy - s - 28), cx, cy, ang),
                rotate_pt((cx - 56, cy - s - 52), cx, cy, ang),
                rotate_pt((cx + 56, cy - s - 52), cx, cy, ang),
                rotate_pt((cx + 56, cy - s - 28), cx, cy, ang),
                rotate_pt((cx + 34, cy - s - 28), cx, cy, ang),
                rotate_pt((cx + 34, cy - s), cx, cy, ang)]
        engraved_poly(d, gate, fill=rgba("#dfb042", 250), ink=ink, width=2, hatch_angle=ang, hatch_spacing=6)
    # Central 8-petal lotus holding the stylized Namchu Wangden (Tenfold Powerful) Kalachakra emblem
    for i in range(8):
        draw_lotus_petal(d, cx, cy, 110, 26, i * 45, rgba("#e88e88", 246), ink)
    engraved_ellipse(d, cx, cy, 74, 74, fill=rgba("#1e2e4a", 252), ink=rgba("#e8c258", 250), width=4, hatch_angle=None)
    # Stylized golden geometric Namchu Wangden monogram (interlocking sacred strokes + crescent + sun + nada flame)
    g = rgba("#f2ca58", 252)
    d.line([(cx - 34, cy + 36), (cx + 34, cy + 36)], fill=g, width=6)
    d.line([(cx - 26, cy + 36), (cx - 26, cy - 22), (cx + 26, cy - 22), (cx + 26, cy + 36)], fill=g, width=6)
    d.line([(cx, cy - 22), (cx, cy + 36)], fill=g, width=6)
    d.line([(cx - 26, cy + 8), (cx + 26, cy + 8)], fill=g, width=5)
    # Crescent moon, sun disk, and flame drop (nada) crowning the monogram
    d.arc([cx - 24, cy - 52, cx + 24, cy - 16], 0, 180, fill=g, width=5)
    d.ellipse([cx - 10, cy - 50, cx + 10, cy - 30], fill=rgba("#d83c26", 252), outline=g, width=2)
    d.polygon([(cx, cy - 68), (cx + 8, cy - 52), (cx - 8, cy - 52)], fill=g)
    # Top & bottom thangka cloud medallions
    draw_pahari_cloud(d, 230, 195, 76, rgba("#e4caa0", 210), ink)
    draw_pahari_cloud(d, 730, 195, 76, rgba("#e4caa0", 210), ink)
    draw_pahari_cloud(d, 230, 1085, 76, rgba("#e4caa0", 210), ink)
    draw_pahari_cloud(d, 730, 1085, 76, rgba("#e4caa0", 210), ink)
    return draw_hashiya_border(img, primary="#8e2420", gold="#dfb246")


def render_india_kalasha():
    """10. Engraved antique hammered-brass Purna Kalasha auspicious vessel with mango leaves, coconut & garlands."""
    img = make_wasli_substrate("india-kalasha", [
        (0.0, hex_rgb("#e5c898")), (0.5, hex_rgb("#f0dcb4")), (1.0, hex_rgb("#cfa874"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (38, 22, 12, 240)
    # Subtle scalloped stone sanctum arch behind vessel
    arch = ellipse_pts(480, 560, 320, 410, steps=44, start_deg=180, end_deg=360) + [(800, 1030), (160, 1030)]
    engraved_poly(d, arch, fill=rgba("#b83c2c", 165), ink=ink, width=3, hatch_angle=45, hatch_spacing=12,
                  hatch_color=(72, 18, 12, 75))
    draw_rays(d, 480, 560, 140, 320, 36, rgba("#f4d686", 130), width=2)
    # Carved stone pedestal base
    engraved_poly(d, [(250, 995), (710, 995), (745, 1075), (215, 1075)],
                  fill=rgba("#b88d5e", 250), ink=ink, width=3, hatch_angle=0, hatch_spacing=8)
    engraved_poly(d, [(295, 950), (665, 950), (695, 995), (265, 995)],
                  fill=rgba("#cfa674", 250), ink=ink, width=2, hatch_angle=30, hatch_spacing=8)
    # Radiating glossy green mango leaves (5 pairs) emerging from vessel rim
    leaf_angles = [-68, -46, -24, 24, 46, 68]
    for ang in leaf_angles:
        draw_lotus_petal(d, 480, 485, 225, 42, ang, rgba("#3c743c", 246), ink, hatch_color=(24, 52, 24, 100))
    # Textured brown husked coconut (nariyal) cradled in the mango leaves
    engraved_ellipse(d, 480, 395, 88, 106, fill=rgba("#7c4a26", 252), ink=ink, width=3,
                     hatch_angle=85, hatch_spacing=7, cross_angle=25, cross_spacing=14)
    # Sacred vermilion tilak & tuft atop coconut
    d.polygon([(466, 290), (480, 232), (494, 290)], fill=rgba("#9c6434", 248), outline=ink)
    d.ellipse([472, 372, 488, 398], fill=rgba("#c8281c", 248), outline=ink)
    # Hammered-brass Purna Kalasha neck & flared lip
    lip = [(365, 472), (595, 472), (568, 512), (392, 512)]
    engraved_poly(d, lip, fill=rgba("#e2b242", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=6)
    neck = [(392, 512), (568, 512), (552, 568), (408, 568)]
    engraved_poly(d, neck, fill=rgba("#c89028", 252), ink=ink, width=3, hatch_angle=90, hatch_spacing=7)
    # Bulbous ribbed hammered-brass vessel belly
    belly = ellipse_pts(480, 748, 206, 198, steps=48)
    engraved_poly(d, belly, fill=rgba("#dfa838", 252), ink=ink, width=3,
                  hatch_angle=35, hatch_spacing=9, cross_angle=-35, cross_spacing=18)
    # Repoussé lotus-petal chased frieze around shoulder & base of vessel
    for xoff in range(-155, 160, 44):
        draw_lotus_petal(d, 480 + xoff, 632, 62, 18, 180 + xoff * 0.14, rgba("#c68624", 230), ink)
        draw_lotus_petal(d, 480 + xoff, 875, 62, 18, xoff * 0.14, rgba("#c68624", 230), ink)
    # Auspicious red sacred thread (mauli) & marigold/jasmine garland draped across neck & belly
    d.line([(402, 538), (558, 538)], fill=rgba("#b8241a", 248), width=10)
    garland = bezier_cubic((365, 510), (355, 765), (605, 765), (595, 510), 22)
    for i, (gx, gy) in enumerate(garland):
        col = "#e89424" if i % 2 == 0 else "#f6ebd0"
        d.ellipse([gx - 15, gy - 15, gx + 15, gy + 15], fill=rgba(col, 248), outline=ink, width=2)
    # Central auspicious lotus rosette embossed on brass belly
    for a in range(0, 360, 45):
        draw_lotus_petal(d, 480, 765, 42, 11, a, rgba("#b83020", 235), ink)
    d.ellipse([468, 753, 492, 777], fill=rgba("#f4d468", 250), outline=ink, width=2)
    return draw_hashiya_border(img, primary="#8c261c", gold="#d8a63c")


def render_india_linga():
    """11. Engraved temple granite Shivalinga on carved yoni pedestal with tripundra, bilva leaves & oil-lamp glow."""
    img = make_wasli_substrate("india-linga", [
        (0.0, hex_rgb("#161218")), (0.45, hex_rgb("#2c2224")), (0.8, hex_rgb("#48362c")), (1.0, hex_rgb("#241812"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (18, 12, 8, 250)
    # Arched carved stone temple sanctum (garbhagriha) niche
    arch = ellipse_pts(480, 520, 320, 380, steps=48, start_deg=180, end_deg=360) + [(800, 1080), (160, 1080)]
    engraved_poly(d, arch, fill=rgba("#382e2a", 235), ink=ink, width=3, hatch_angle=0, hatch_spacing=10)
    # Warm golden oil-lamp aura illuminating the sanctum (soft Gaussian glow)
    img = add_soft_glow(img, [
        ([180, 260, 780, 860], rgba("#f6ca62", 215)),
        ([260, 360, 700, 780], rgba("#ffe69c", 185)),
        ([90, 790, 270, 970], rgba("#f8cc58", 165)),
        ([690, 790, 870, 970], rgba("#f8cc58", 165)),
    ], blur_radius=46)
    d = ImageDraw.Draw(img, "RGBA")
    # Stone floor plinth
    engraved_poly(d, [(72, 1020), (888, 1020), (888, 1210), (72, 1210)],
                  fill=rgba("#6e5c50", 248), ink=ink, width=2, hatch_angle=0, hatch_spacing=10)
    # Tiered carved granite Yoni / Pithika pedestal with drainage spout (somaskanda) extending right
    engraved_poly(d, [(250, 910), (710, 910), (745, 1025), (215, 1025)],
                  fill=rgba("#5a524e", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=8, cross_angle=45, cross_spacing=16)
    engraved_poly(d, [(285, 815), (675, 815), (705, 910), (255, 910)],
                  fill=rgba("#6e6662", 252), ink=ink, width=3, hatch_angle=25, hatch_spacing=8)
    # Top basin rim + projecting spout to right
    basin = [(240, 745), (710, 745), (845, 768), (845, 808), (695, 822), (265, 822)]
    engraved_poly(d, basin, fill=rgba("#7c746e", 252), ink=ink, width=3, hatch_angle=-20, hatch_spacing=8)
    # Polished dark granite Shivalinga pillar rising from center of yoni pedestal
    linga_pts = ellipse_pts(480, 415, 112, 122, steps=32, start_deg=180, end_deg=360) + [(592, 765), (368, 765)]
    engraved_poly(d, linga_pts, fill=rgba("#3b373a", 252), ink=ink, width=3,
                  hatch_angle=85, hatch_spacing=8, hatch_color=(18, 14, 16, 130), cross_angle=25, cross_spacing=16)
    # Subtle stone sheen highlight along left side
    d.line([(412, 360), (412, 735)], fill=rgba("#c4b6a4", 95), width=14)
    # Three horizontal white sandalwood/vibhuti Tripundra ash stripes + vermilion bindi
    for sy in (430, 462, 494):
        pts = bezier_quad((386, sy), (480, sy + 14), (574, sy), 18)
        d.line(pts, fill=rgba("#f2ead8", 240), width=12)
        d.line(pts, fill=rgba("#b8aa92", 180), width=2)
    d.ellipse([462, 448, 498, 488], fill=rgba("#c8261a", 250), outline=rgba("#f2c852", 230), width=2)
    # Trifoliate Bilva leaves draped atop the Shivalinga crown
    for ang, lx, ly in [(-45, 455, 302), (0, 480, 286), (45, 505, 302)]:
        draw_lotus_petal(d, lx, ly, 68, 22, ang, rgba("#447a42", 248), ink)
    # White jasmine blossom garland draped around base of linga
    for gx in range(365, 600, 26):
        gy = 742 + int(16 * math.sin((gx - 365) / 235.0 * math.pi))
        d.ellipse([gx - 12, gy - 12, gx + 12, gy + 12], fill=rgba("#f4ecd8", 248), outline=ink, width=2)
    # Twin brass temple standing oil-lamps (deepam) glowing on left & right
    for sx in (180, 780):
        engraved_poly(d, [(sx - 34, 1020), (sx + 34, 1020), (sx + 10, 920), (sx - 10, 920)],
                      fill=rgba("#c8922c", 250), ink=ink, width=2, hatch_angle=0, hatch_spacing=5)
        engraved_poly(d, [(sx - 44, 905), (sx + 44, 905), (sx + 26, 932), (sx - 26, 932)],
                      fill=rgba("#dfb042", 250), ink=ink, width=2, hatch_angle=0, hatch_spacing=5)
        d.polygon([(sx, 845), (sx + 14, 898), (sx, 908), (sx - 14, 898)], fill=rgba("#ffe278", 252), outline=rgba("#d45c18", 240))
    return draw_hashiya_border(img, primary="#52362a", gold="#d6a442")


def render_india_naga():
    """12. Intricate stone-relief engraving of a multi-hooded royal Naga cobra emerging from temple-tank waves."""
    img = make_wasli_substrate("india-naga", [
        (0.0, hex_rgb("#d9c6a0")), (0.52, hex_rgb("#e8d8b6")), (0.78, hex_rgb("#8ea6a8")), (1.0, hex_rgb("#2e5868"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (30, 22, 16, 242)
    # Overhanging sculpted lotus canopy at top
    for i in range(-4, 5):
        t = i / 4.0
        draw_lotus_petal(d, 480 + t * 260, 155 + abs(t) * 28, 130 - abs(t) * 22, 32, 180 - t * 28,
                         rgba("#df8888", 242), ink)
    # Five flared royal Naga cobra hoods arranged in fan behind central king hood
    # Connecting sculpted serpent necks rising from upper coil into all 5 hoods
    for nx, ny, tx, ty in [(335, 650, 265, 535), (625, 650, 695, 535),
                           (400, 640, 365, 485), (560, 640, 595, 485), (480, 635, 480, 475)]:
        neck = [(nx - 26, ny), (tx - 20, ty), (tx + 20, ty), (nx + 26, ny)]
        engraved_poly(d, neck, fill=rgba("#346052", 252), ink=ink, width=3, hatch_angle=35, hatch_spacing=7)
    hood_specs = [
        (250, 445, -34, 0.78, "#4d7868"),
        (710, 445, 34,  0.78, "#4d7868"),
        (355, 375, -18, 0.88, "#3c6858"),
        (605, 375, 18,  0.88, "#3c6858"),
        (480, 345, 0,   1.05, "#2f5c4e"),
    ]
    for hx, hy, ang, sc, col in hood_specs:
        # Flared hood contour
        pts = []
        for dx, dy in [(-24, 150), (-72, 75), (-82, -15), (-52, -88), (0, -112),
                       (52, -88), (82, -15), (72, 75), (24, 150)]:
            pts.append(rotate_pt((hx + dx * sc, hy + dy * sc), hx, hy, ang))
        engraved_poly(d, pts, fill=rgba(col, 250), ink=ink, width=3, hatch_angle=ang + 20, hatch_spacing=8,
                      cross_angle=ang - 35, cross_spacing=16)
        # Inner lighter ribbed chest scales
        inner = [rotate_pt((hx + dx * sc, hy + dy * sc), hx, hy, ang)
                 for dx, dy in [(-16, 140), (-36, 40), (-28, -55), (0, -76), (28, -55), (36, 40), (16, 140)]]
        engraved_poly(d, inner, fill=rgba("#d6ba7c", 242), ink=ink, width=2, hatch_angle=ang, hatch_spacing=7)
        # Golden Naga crown jewel (nagamani) atop each hood
        jp = rotate_pt((hx, hy - 118 * sc), hx, hy, ang)
        d.ellipse([jp[0] - 12 * sc, jp[1] - 14 * sc, jp[0] + 12 * sc, jp[1] + 14 * sc],
                  fill=rgba("#e4b43e", 252), outline=ink, width=2)
        d.ellipse([jp[0] - 5 * sc, jp[1] - 5 * sc, jp[0] + 5 * sc, jp[1] + 5 * sc], fill=rgba("#c4281c", 252))
        # Fierce cobra eyes & forked tongue on central hood
        for side in (-1, 1):
            ep = rotate_pt((hx + side * 22 * sc, hy - 42 * sc), hx, hy, ang)
            d.ellipse([ep[0] - 6 * sc, ep[1] - 5 * sc, ep[0] + 6 * sc, ep[1] + 5 * sc],
                      fill=rgba("#f4d054", 252), outline=ink, width=2)
    # Coiled finely scaled Naga serpent body emerging from temple-tank waves
    coils = [
        (480, 660, 175, 58, "#346052"),
        (480, 755, 225, 64, "#2c5448"),
        (480, 855, 275, 68, "#25483e"),
    ]
    for cx, cy, rx, ry, col in coils:
        engraved_ellipse(d, cx, cy, rx, ry, fill=rgba(col, 250), ink=ink, width=3,
                         hatch_angle=45, hatch_spacing=9, cross_angle=-45, cross_spacing=10)
        # Scale chevron highlights
        for sx in range(int(cx - rx + 36), int(cx + rx - 24), 34):
            d.arc([sx - 14, cy - 16, sx + 14, cy + 16], 180, 360, fill=rgba("#c8b478", 180), width=2)
    # Concentric swirling temple-tank waves in foreground
    for wy, col in [(900, "#3a6e7e"), (965, "#2f5e70"), (1035, "#244d5e"), (1110, "#1d3e4e")]:
        wave = [(68, 1210), (68, wy)]
        for x in range(68, 896, 22):
            wave.append((x, wy + 18 * math.sin(x * 0.035 + wy * 0.1)))
        wave.append((892, 1210))
        engraved_poly(d, wave, fill=rgba(col, 245), ink=rgba("#e4dcc2", 190), width=3, hatch_angle=0, hatch_spacing=9)
    return draw_hashiya_border(img, primary="#254c46", gold="#d6a844")


def render_india_trishula():
    """13. Finely engraved antique steel Trishula trident with tied damaru drum & billowing pennant against Himalayan mist."""
    img = make_wasli_substrate("india-trishula", [
        (0.0, hex_rgb("#1c2a42")), (0.38, hex_rgb("#48607c")), (0.68, hex_rgb("#e4dcc8")), (1.0, hex_rgb("#2a384a"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (22, 18, 16, 248)
    # Layered misty Himalayan mountain ridges in background
    for pts, col in [
        ([(68, 790), (230, 560), (410, 720), (620, 520), (800, 680), (892, 620), (892, 1210), (68, 1210)], "#cbd4dc"),
        ([(68, 890), (190, 740), (380, 860), (570, 710), (760, 850), (892, 780), (892, 1210), (68, 1210)], "#54687c"),
        ([(68, 1020), (310, 910), (540, 995), (780, 900), (892, 960), (892, 1210), (68, 1210)], "#283648"),
    ]:
        engraved_poly(d, pts, fill=rgba(col, 238), ink=ink, width=2, hatch_angle=-30, hatch_spacing=10)
    # Drifting horizontal Himalayan mist ribbons (soft Gaussian-blurred atmospheric mist)
    img = add_soft_glow(img, [
        ([70, 525, 890, 600], rgba("#f8f3e6", 200)),
        ([60, 675, 900, 750], rgba("#f2ecdc", 185)),
        ([80, 825, 880, 895], rgba("#ebe4d2", 165)),
    ], blur_radius=28)
    d = ImageDraw.Draw(img, "RGBA")
    # Billowing crimson-saffron silk pennant tied to Trishula shaft
    pen_top = bezier_cubic((494, 575), (610, 520), (710, 610), (820, 560), 22)
    pen_bot = bezier_cubic((805, 675), (695, 720), (600, 650), (494, 665), 22)
    engraved_poly(d, pen_top + [(755, 622)] + pen_bot, fill=rgba("#b83020", 242), ink=ink, width=3,
                  hatch_angle=12, hatch_spacing=8, hatch_color=(68, 14, 10, 95))
    d.line(pen_top, fill=rgba("#e8be52", 240), width=4)
    # Forged-steel Trishula shaft
    engraved_poly(d, [(468, 495), (492, 495), (494, 1130), (466, 1130)],
                  fill=rgba("#8c969e", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=7)
    # Ornate bronze lotus collar below prongs
    for a in (-50, -25, 0, 25, 50):
        draw_lotus_petal(d, 480, 515, 56, 16, 180 + a, rgba("#d4a03c", 250), ink)
    engraved_ellipse(d, 480, 505, 42, 18, fill=rgba("#e2b44c", 252), ink=ink, width=2, hatch_angle=0, hatch_spacing=5)
    # Central flame-edged steel spear blade
    center_blade = [(480, 162), (514, 295), (500, 350), (512, 425), (494, 495),
                    (466, 495), (448, 425), (460, 350), (446, 295)]
    engraved_poly(d, center_blade, fill=rgba("#cfd6dc", 252), ink=ink, width=3, hatch_angle=45, hatch_spacing=8)
    # Shaded right half of central blade for forged-steel bevel
    engraved_poly(d, [(480, 162), (514, 295), (500, 350), (512, 425), (494, 495), (480, 495)],
                  fill=rgba("#88949e", 230), ink=ink, width=2, hatch_angle=-45, hatch_spacing=7)
    # Curved outer steel prongs (left & right)
    for side in (-1, 1):
        outer = bezier_cubic((480 + side * 22, 492), (480 + side * 195, 485),
                             (480 + side * 220, 345), (480 + side * 145, 225), 22)
        inner = bezier_cubic((480 + side * 145, 225), (480 + side * 165, 340),
                             (480 + side * 135, 435), (480 + side * 22, 455), 22)
        engraved_poly(d, outer + inner, fill=rgba("#bcc6ce", 252), ink=ink, width=3,
                      hatch_angle=side * 35, hatch_spacing=8)
    # Laced Damaru hourglass drum tied to the shaft on the left
    dx, dy = 415, 655
    # Two opposing wooden drum cones
    cone_l = [rotate_pt((dx - 64, dy - 42), dx, dy, -22), rotate_pt((dx, dy - 14), dx, dy, -22),
              rotate_pt((dx, dy + 14), dx, dy, -22), rotate_pt((dx - 64, dy + 42), dx, dy, -22)]
    cone_r = [rotate_pt((dx + 64, dy - 42), dx, dy, -22), rotate_pt((dx, dy - 14), dx, dy, -22),
              rotate_pt((dx, dy + 14), dx, dy, -22), rotate_pt((dx + 64, dy + 42), dx, dy, -22)]
    engraved_poly(d, cone_l, fill=rgba("#a64828", 252), ink=ink, width=3, hatch_angle=35, hatch_spacing=6)
    engraved_poly(d, cone_r, fill=rgba("#923c20", 252), ink=ink, width=3, hatch_angle=-35, hatch_spacing=6)
    # Tension lacing cords & hanging striker beads
    for s in (-32, -16, 0, 16, 32):
        p0 = rotate_pt((dx - 60, dy + s), dx, dy, -22)
        p1 = rotate_pt((dx + 60, dy - s), dx, dy, -22)
        d.line([p0, p1], fill=rgba("#ebd6a4", 235), width=2)
    d.line([(dx, dy + 12), (dx - 38, dy + 88)], fill=rgba("#c8281c", 245), width=4)
    d.ellipse([dx - 48, dy + 78, dx - 28, dy + 98], fill=rgba("#e4b848", 252), outline=ink, width=2)
    # Crimson cord binding damaru to shaft
    for by in (585, 602, 619, 636):
        d.line([(458, by), (502, by + 6)], fill=rgba("#b4261c", 248), width=6)
    return draw_hashiya_border(img, primary="#34465a", gold="#d2a442")


# ===========================================================================
# POLYNESIA PLATES (7) — 19th-Century Ethnographic Copperplate & Tapa Woodblock
# ===========================================================================

def render_poly_ahu():
    """14. Engraved ethnographic plate of monumental volcanic-stone Ahu platform overlooking Pacific waves beneath southern stars."""
    img = make_tapa_substrate("poly-ahu", [
        (0.0, hex_rgb("#162234")), (0.38, hex_rgb("#2e4866")), (0.58, hex_rgb("#d6bf96")), (1.0, hex_rgb("#203a4e"))
    ])
    img = add_soft_glow(img, [([120, 440, 840, 740], rgba("#f4e2b8", 155))], blur_radius=55)
    d = ImageDraw.Draw(img, "RGBA")
    ink = (20, 14, 10, 248)
    rng = seed_rng("poly-ahu-stars")
    # Southern night sky copperplate hatching + Southern Cross (Crux) constellation
    for y in range(72, 480, 14):
        d.line([(72, y), (888, y)], fill=rgba("#121a26", 80), width=1)
    # Luminous crescent moon & southern stars
    engraved_ellipse(d, 740, 210, 56, 56, fill=rgba("#f6e6bc", 248), ink=ink, width=2, hatch_angle=None)
    d.ellipse([708, 162, 810, 256], fill=rgba("#1f3048", 245))
    for _ in range(70):
        sx, sy = rng.randint(90, 870), rng.randint(90, 470)
        r = rng.choice([2, 2, 3, 4])
        d.ellipse([sx - r, sy - r, sx + r, sy + r], fill=rgba("#f6e8c6", rng.randint(155, 245)))
    # Southern Cross constellation stars connected with fine celestial chart lines
    crux = [(480, 175), (480, 340), (412, 248), (546, 260), (522, 298)]
    d.line([crux[0], crux[1]], fill=rgba("#e4cc92", 140), width=2)
    d.line([crux[2], crux[3]], fill=rgba("#e4cc92", 140), width=2)
    for sx, sy in crux:
        draw_rays(d, sx, sy, 3, 18, 8, rgba("#f8e6b4", 220), width=2)
        d.ellipse([sx - 5, sy - 5, sx + 5, sy + 5], fill=rgba("#fff6d8", 252))
    # Rolling engraved Pacific ocean swells behind the coastal bluff
    for wy, col in [(620, "#2f4e64"), (670, "#264256"), (725, "#1d3548")]:
        pts = [(70, 820), (70, wy)]
        for x in range(70, 896, 24):
            pts.append((x, wy + 12 * math.sin(x * 0.025 + wy)))
        pts.append((890, 820))
        engraved_poly(d, pts, fill=rgba(col, 240), ink=rgba("#d6ccb4", 150), width=2, hatch_angle=0, hatch_spacing=8)
    # Coastal volcanic lava bluff & dry grass slope
    bluff = [(70, 1210), (70, 825), (210, 775), (760, 775), (890, 830), (890, 1210)]
    engraved_poly(d, bluff, fill=rgba("#6e5a44", 250), ink=ink, width=3, hatch_angle=-18, hatch_spacing=9)
    # Three weathered basalt ancestral stelae / moai silhouettes standing atop the Ahu
    for mx, mh, mw in [(310, 250, 56), (480, 295, 66), (650, 255, 56)]:
        top_y = 740 - mh
        moai = [(mx - mw * 0.65, 742), (mx - mw * 0.72, top_y + mh * 0.42),
                (mx - mw * 0.48, top_y + mh * 0.14), (mx - mw * 0.52, top_y),
                (mx + mw * 0.42, top_y), (mx + mw * 0.56, top_y + mh * 0.22),
                (mx + mw * 0.68, top_y + mh * 0.48), (mx + mw * 0.65, 742)]
        engraved_poly(d, moai, fill=rgba("#5a524c", 252), ink=ink, width=3, hatch_angle=75, hatch_spacing=7,
                      cross_angle=15, cross_spacing=15)
        # Deeply recessed brow ridge & nose plane
        d.line([(mx - mw * 0.42, top_y + mh * 0.2), (mx + mw * 0.4, top_y + mh * 0.2)], fill=ink, width=4)
        d.polygon([(mx - 6, top_y + mh * 0.2), (mx + 14, top_y + mh * 0.42), (mx - 8, top_y + mh * 0.44)],
                  fill=rgba("#3b3532", 240), outline=ink)
        # Red volcanic scoria pukao topknot on central figure
        if mx == 480:
            engraved_ellipse(d, mx, top_y - 16, 36, 22, fill=rgba("#8c3824", 250), ink=ink, width=2, hatch_angle=30, hatch_spacing=6)
    # Monumental cyclopean fitted volcanic basalt Ahu masonry wall (organic polygonal ashlar, NOT Lego bricks!)
    rows = [
        (736, 815, [(155, 295), (295, 445), (445, 590), (590, 718), (718, 805)]),
        (815, 912, [(125, 250), (250, 410), (410, 565), (565, 700), (700, 835)]),
        (912, 1020, [(95, 235), (235, 380), (380, 540), (540, 695), (695, 865)]),
    ]
    stone_cols = ["#988c7e", "#7c7266", "#aa9c8c", "#686058", "#8e8274"]
    for ri, (y0, y1, spans) in enumerate(rows):
        for si, (x0, x1) in enumerate(spans):
            # Organic irregular bevelled basalt block polygon
            jx0, jx1 = rng.randint(-8, 8), rng.randint(-8, 8)
            jy0, jy1 = rng.randint(-5, 5), rng.randint(-5, 5)
            blk = [(x0 + 4, y0 + 4 + jy0), (x1 - 4, y0 + 4 - jy0),
                   (x1 - 2 + jx1, y1 - 4 + jy1), (x0 + 2 + jx0, y1 - 4 - jy1)]
            col = stone_cols[(ri * 3 + si) % len(stone_cols)]
            engraved_poly(d, blk, fill=rgba(col, 252), ink=ink, width=3,
                          hatch_angle=25 if si % 2 == 0 else -25, hatch_spacing=8,
                          cross_angle=85, cross_spacing=18)
    # Ceremonial cobbled forecourt stones in foreground
    for _ in range(32):
        cx = rng.randint(110, 850)
        cy = rng.randint(1045, 1185)
        engraved_ellipse(d, cx, cy, rng.randint(24, 46), rng.randint(12, 22),
                         fill=rgba(rng.choice(stone_cols), 235), ink=ink, width=2, hatch_angle=0, hatch_spacing=7)
    return draw_kapa_border(img, dye="#7c2b1e", soot="#1c140e", ochre="#c28e42")


def render_poly_hina():
    """15. Tapa-cloth woodblock plate of moon goddess Hina's crescent moon, banyan tree & tapa beater over ocean swells."""
    img = make_tapa_substrate("poly-hina", [
        (0.0, hex_rgb("#233248")), (0.48, hex_rgb("#3d536c")), (0.76, hex_rgb("#c6a77d")), (1.0, hex_rgb("#2a465c"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (26, 18, 12, 245)
    # Radiant lunar halo & woodblock starlight stippling
    engraved_ellipse(d, 480, 420, 260, 260, fill=rgba("#ebd9b0", 62), ink=None, hatch_angle=None)
    rng = seed_rng("poly-hina-stars")
    for _ in range(60):
        sx, sy = rng.randint(90, 870), rng.randint(95, 680)
        d.ellipse([sx - 3, sy - 3, sx + 3, sy + 3], fill=rgba("#f4e6c4", rng.randint(130, 230)))
    # Luminous engraved crescent moon cradling the banyan tree
    outer_arc = ellipse_pts(480, 430, 235, 235, steps=44, start_deg=15, end_deg=250)
    inner_arc = list(reversed(ellipse_pts(535, 392, 185, 185, steps=44, start_deg=25, end_deg=235)))
    engraved_poly(d, outer_arc + inner_arc, fill=rgba("#f0deb2", 252), ink=ink, width=3,
                  hatch_angle=-25, hatch_spacing=10, hatch_color=(148, 118, 72, 95))
    # Spreading aerial-rooted Pacific Banyan tree (aoa) nestled inside the crescent curve
    trunk = [(458, 635), (465, 515), (455, 425), (498, 425), (492, 515), (508, 635)]
    engraved_poly(d, trunk, fill=rgba("#52341e", 250), ink=ink, width=3, hatch_angle=88, hatch_spacing=6)
    # Hanging aerial roots
    for rx in (390, 422, 540, 574):
        d.line(bezier_quad((rx, 435), (rx + rng.randint(-12, 12), 520), (rx + rng.randint(-8, 8), 618), 12),
               fill=rgba("#462c1a", 230), width=4)
    # Layered woodblock banyan foliage canopy
    for cx, cy, rx, ry, col in [
        (385, 395, 78, 56, "#2c4c38"), (575, 405, 74, 54, "#2c4c38"),
        (480, 340, 108, 72, "#395e42"), (435, 390, 82, 54, "#466e4a"), (528, 385, 80, 52, "#3c6244")
    ]:
        engraved_ellipse(d, cx, cy, rx, ry, fill=rgba(col, 248), ink=ink, width=3, hatch_angle=35, hatch_spacing=8)
    # Carved wooden i'e kuku tapa beater suspended diagonally below the moon
    bx, by = 480, 795
    beater = [rotate_pt((bx - 210, by - 26), bx, by, -16), rotate_pt((bx + 90, by - 36), bx, by, -16),
              rotate_pt((bx + 215, by - 16), bx, by, -16), rotate_pt((bx + 215, by + 16), bx, by, -16),
              rotate_pt((bx + 90, by + 36), bx, by, -16), rotate_pt((bx - 210, by + 26), bx, by, -16)]
    engraved_poly(d, beater, fill=rgba("#925632", 252), ink=ink, width=3, hatch_angle=-16, hatch_spacing=6)
    # Parallel incised beating grooves on the wide beater head
    for g in range(-22, 24, 7):
        p0 = rotate_pt((bx - 196, by + g), bx, by, -16)
        p1 = rotate_pt((bx + 76, by + g), bx, by, -16)
        d.line([p0, p1], fill=ink, width=2)
    # Shimmering Pacific ocean swells with moonlight reflections
    for idx, (wy, col) in enumerate([(920, "#2f5670"), (990, "#264860"), (1065, "#1e3a50"), (1140, "#172d40")]):
        wave = [(68, 1210), (68, wy)]
        for x in range(68, 896, 20):
            wave.append((x, wy + 16 * math.sin(x * 0.032 + idx * 1.4)))
        wave.append((892, 1210))
        engraved_poly(d, wave, fill=rgba(col, 248), ink=rgba("#e8d9b4", 205), width=3, hatch_angle=0, hatch_spacing=9)
        # Shimmering moonlight reflection bars on center of water
        w_bar = 140 - idx * 24
        d.line([(480 - w_bar, wy + 22), (480 + w_bar, wy + 22)], fill=rgba("#f4e4b8", 165), width=4)
    return draw_kapa_border(img, dye="#7c2c1e", soot="#1e1610", ochre="#c69848")


def render_poly_kanaloa():
    """16. Ethnographic woodblock engraving of Kanaloa's deep-ocean stylized octopus swirling through carved wave motifs."""
    img = make_tapa_substrate("poly-kanaloa", [
        (0.0, hex_rgb("#d4b484")), (0.5, hex_rgb("#c6a06e")), (1.0, hex_rgb("#a88052"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (24, 16, 12, 248)
    # Carved Polynesian background wave-scroll bands (nalu)
    for wy in range(150, 1150, 95):
        pts = [(70, wy + 28 * math.sin(x * 0.025 + wy * 0.03)) for x in range(70, 892, 14)]
        d.line(pts, fill=rgba("#264258", 145), width=6)
        pts2 = [(p[0], p[1] + 18) for p in pts]
        d.line(pts2, fill=rgba("#7c2c1c", 110), width=3)
    # Deep indigo circular ocean whirlpool medallion behind Kanaloa's he'e (octopus)
    engraved_ellipse(d, 480, 620, 345, 370, fill=rgba("#223e54", 225), ink=ink, width=3,
                     hatch_angle=30, hatch_spacing=10, hatch_color=(14, 24, 34, 110))
    # Eight sinuous curling tentacles with engraved sucker rows radiating from mantle
    tentacle_curves = [
        ((430, 520), (260, 480), (165, 365), (215, 255)),
        ((415, 565), (225, 610), (140, 745), (215, 835)),
        ((435, 605), (305, 760), (215, 920), (285, 1065)),
        ((462, 625), (415, 815), (370, 975), (425, 1110)),
        ((498, 625), (545, 815), (590, 975), (535, 1110)),
        ((525, 605), (655, 760), (745, 920), (675, 1065)),
        ((545, 565), (735, 610), (820, 745), (745, 835)),
        ((530, 520), (700, 480), (795, 365), (745, 255)),
    ]
    for p0, p1, p2, p3 in tentacle_curves:
        spine = bezier_cubic(p0, p1, p2, p3, 24)
        left_side, right_side = [], []
        for idx, pt in enumerate(spine):
            t = idx / (len(spine) - 1)
            thick = 28 * (1 - t * 0.78) + 4
            nxt = spine[min(idx + 1, len(spine) - 1)]
            prv = spine[max(idx - 1, 0)]
            dx, dy = nxt[0] - prv[0], nxt[1] - prv[1]
            ln = max(1e-5, math.hypot(dx, dy))
            nx, ny = -dy / ln, dx / ln
            left_side.append((pt[0] + nx * thick, pt[1] + ny * thick))
            right_side.append((pt[0] - nx * thick, pt[1] - ny * thick))
        poly = left_side + list(reversed(right_side))
        engraved_poly(d, poly, fill=rgba("#a63c24", 250), ink=ink, width=3, hatch_angle=45, hatch_spacing=8)
        # Engraved cream sucker disks along inner edge
        for idx in range(3, len(spine) - 2, 3):
            pt = spine[idx]
            r = max(4, int(10 * (1 - idx / len(spine))))
            d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r],
                      fill=rgba("#ebd4a4", 240), outline=ink, width=2)
    # Domed sacred octopus mantle (head) with kapa geometric diamond tattoos
    mantle = ellipse_pts(480, 380, 128, 178, steps=44)
    engraved_poly(d, mantle, fill=rgba("#b84428", 252), ink=ink, width=4,
                  hatch_angle=20, hatch_spacing=8, cross_angle=-35, cross_spacing=16)
    # Kapa chevron & diamond tattoo motifs on mantle
    for cy in (290, 365, 440):
        d.polygon([(480, cy - 28), (528, cy), (480, cy + 28), (432, cy)],
                  fill=rgba("#e8cfa0", 230), outline=ink, width=3)
        d.polygon([(480, cy - 12), (500, cy), (480, cy + 12), (460, cy)], fill=rgba("#201610", 240))
    # Expressive carved eyes
    for side in (-1, 1):
        ex = 480 + side * 56
        engraved_ellipse(d, ex, 520, 26, 18, fill=rgba("#f2e0b4", 252), ink=ink, width=3, hatch_angle=None)
        d.rectangle([ex - 12, 516, ex + 12, 524], fill=ink)
    return draw_kapa_border(img, dye="#7c281c", soot="#1c1410", ochre="#c69644")


def render_poly_kane():
    """17. Engraved tapa plate of Kane's rising sun rays, sacred mountain spring, and taro/bamboo fronds."""
    img = make_tapa_substrate("poly-kane", [
        (0.0, hex_rgb("#d8a454")), (0.42, hex_rgb("#e8c88a")), (0.72, hex_rgb("#c8a872")), (1.0, hex_rgb("#88724e"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (28, 18, 12, 245)
    # Rising solar disk & alternating hatched/serrated rays of Kane (asymmetric dawn composition)
    cx, cy = 335, 330
    for i in range(24):
        a0 = math.radians(i * 15 - 4)
        a1 = math.radians(i * 15 + 4)
        ro = 365 if i % 2 == 0 else 270
        ray = [(cx + 95 * math.cos(a0), cy + 95 * math.sin(a0)),
               (cx + ro * math.cos((a0 + a1) * 0.5), cy + ro * math.sin((a0 + a1) * 0.5)),
               (cx + 95 * math.cos(a1), cy + 95 * math.sin(a1))]
        engraved_poly(d, ray, fill=rgba("#b84422" if i % 2 == 0 else "#d68c28", 235), ink=ink, width=2,
                      hatch_angle=i * 15, hatch_spacing=7)
    engraved_ellipse(d, cx, cy, 102, 102, fill=rgba("#f0ca62", 252), ink=ink, width=3, hatch_angle=45, hatch_spacing=9)
    engraved_ellipse(d, cx, cy, 62, 62, fill=rgba("#d86424", 235), ink=ink, width=2, hatch_angle=-45, hatch_spacing=8)
    # Lush volcanic valley ridges (asymmetric fluted Ko'olau pali cliffs framing cascading waterfall)
    ridge_l = [(70, 880), (70, 620), (240, 560), (415, 650), (445, 700), (445, 920)]
    ridge_r = [(890, 880), (890, 420), (710, 355), (565, 540), (525, 660), (525, 920)]
    engraved_poly(d, ridge_l, fill=rgba("#3b5e3c", 248), ink=ink, width=3, hatch_angle=65, hatch_spacing=8)
    engraved_poly(d, ridge_r, fill=rgba("#325234", 248), ink=ink, width=3, hatch_angle=-65, hatch_spacing=8)
    # Sacred mountain freshwater spring (wai o Kane) cascading into a carved stone basin
    spring = [(432, 585), (528, 585), (558, 920), (402, 920)]
    engraved_poly(d, spring, fill=rgba("#52889c", 248), ink=ink, width=3, hatch_angle=90, hatch_spacing=7,
                  hatch_color=(235, 242, 236, 150))
    # Carved volcanic stone spring basin & pool
    engraved_ellipse(d, 480, 945, 225, 76, fill=rgba("#3a6e82", 248), ink=ink, width=3, hatch_angle=0, hatch_spacing=8)
    engraved_ellipse(d, 480, 945, 165, 48, fill=rgba("#669cad", 220), ink=rgba("#e8dfc4", 180), width=2, hatch_angle=0, hatch_spacing=9)
    # Segmented bamboo stalks framing left & right
    for bx in (138, 178, 782, 822):
        for seg_y in range(560, 1140, 110):
            engraved_poly(d, [(bx - 11, seg_y), (bx + 11, seg_y), (bx + 11, seg_y + 102), (bx - 11, seg_y + 102)],
                          fill=rgba("#6e8c48", 248), ink=ink, width=2, hatch_angle=88, hatch_spacing=5)
            d.line([(bx - 15, seg_y), (bx + 15, seg_y)], fill=ink, width=4)
    # Broad heart-shaped Kalo (taro) leaves with radiating veins in foreground
    for tx, ty, sc, ang in [(265, 1020, 1.05, -22), (695, 1020, 1.05, 22), (380, 1105, 0.85, -10), (580, 1105, 0.85, 10)]:
        rad = math.radians(ang)
        ca, sa = math.cos(rad), math.sin(rad)
        def tf(lx, ly):
            return (tx + lx * ca - ly * sa, ty + lx * sa + ly * ca)
        leaf = (
            bezier_cubic(tf(0, -68*sc), tf(-86*sc, -105*sc), tf(-112*sc, 18*sc), tf(0, 108*sc), 14) +
            bezier_cubic(tf(0, 108*sc), tf(112*sc, 18*sc), tf(86*sc, -105*sc), tf(0, -68*sc), 14)[1:]
        )
        engraved_poly(d, leaf, fill=rgba("#3f7240", 252), ink=ink, width=3, hatch_angle=ang + 35, hatch_spacing=9)
        d.line([tf(0, -58*sc), tf(0, 98*sc)], fill=rgba("#dfd0a4", 200), width=3)
        for vy in (-25, 12, 48):
            d.line([tf(0, vy*sc), tf(-62*sc, (vy - 18)*sc)], fill=rgba("#dfd0a4", 160), width=2)
            d.line([tf(0, vy*sc), tf(62*sc, (vy - 18)*sc)], fill=rgba("#dfd0a4", 160), width=2)
    return draw_kapa_border(img, dye="#8c321c", soot="#201610", ochre="#c6943c")


def render_poly_ku():
    """18. Carved volcanic-wood tiki war-emblem & ceremonial basalt adze (ko'i) in dramatic chiaroscuro engraving."""
    img = make_tapa_substrate("poly-ku", [
        (0.0, hex_rgb("#4e3626")), (0.48, hex_rgb("#7e583a")), (1.0, hex_rgb("#3e281c"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (20, 12, 8, 250)
    # Dramatic chiaroscuro copperplate radial cross-hatching backdrop
    engraved_ellipse(d, 480, 560, 345, 360, fill=rgba("#d6b482", 185), ink=ink, width=3,
                     hatch_angle=45, hatch_spacing=11, cross_angle=-45, cross_spacing=18)
    # Ceremonial black-basalt Ko'i adze angled behind the Ku tiki (lower-left to upper-right)
    # Curved wooden haft
    haft = [(195, 1075), (615, 395), (655, 422), (235, 1102)]
    engraved_poly(d, haft, fill=rgba("#7a4626", 252), ink=ink, width=3, hatch_angle=-58, hatch_spacing=6)
    # Polished dark volcanic basalt adze blade lashed at top
    blade = [(545, 355), (795, 250), (812, 305), (585, 435)]
    engraved_poly(d, blade, fill=rgba("#383638", 252), ink=ink, width=3, hatch_angle=-22, hatch_spacing=6,
                  cross_angle=65, cross_spacing=14)
    # Intricate braided sennit ('aha) diamond lashing binding blade to haft
    for i in range(-3, 4):
        d.line([(595 + i * 8, 365 + i * 6), (658 + i * 6, 430 - i * 5)], fill=rgba("#d8b272", 245), width=4)
        d.line([(655 - i * 8, 365 + i * 6), (595 - i * 6, 430 - i * 5)], fill=rgba("#b88e4c", 240), width=4)
    # Carved volcanic-wood Ku Tiki war-emblem (central heroic chiaroscuro portrait)
    # Notched feathered war-headdress crest (mahiole / temple-image crest)
    crest = [(335, 365), (370, 210), (425, 255), (480, 175), (535, 255), (590, 210), (625, 365)]
    engraved_poly(d, crest, fill=rgba("#64341e", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=7,
                  cross_angle=90, cross_spacing=16)
    # Sculpted Ku head block with dramatic wood-carving facets
    head = [(320, 360), (640, 360), (622, 875), (480, 965), (338, 875)]
    engraved_poly(d, head, fill=rgba("#522a18", 252), ink=ink, width=4, hatch_angle=86, hatch_spacing=7,
                  cross_angle=15, cross_spacing=18)
    # Highlighted carved left cheek & brow plane (chiaroscuro)
    engraved_poly(d, [(338, 375), (475, 375), (475, 935), (355, 860)],
                  fill=rgba("#7a4428", 230), ink=ink, width=2, hatch_angle=86, hatch_spacing=9)
    # Fierce overhanging brow ridge & swept-back Ku eyes
    brow = [(332, 415), (480, 468), (628, 415), (618, 472), (480, 520), (342, 472)]
    engraved_poly(d, brow, fill=rgba("#381c10", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=6)
    for side in (-1, 1):
        eye = [(480 + side * 32, 498), (480 + side * 126, 466), (480 + side * 116, 538), (480 + side * 36, 532)]
        engraved_poly(d, eye, fill=rgba("#ebd4a0", 250), ink=ink, width=3, hatch_angle=side * 30, hatch_spacing=7)
        d.ellipse([480 + side * 78 - 10, 496, 480 + side * 78 + 10, 516], fill=ink)
    # Flared carved nostrils & bridge of nose
    nose = [(460, 480), (500, 480), (528, 635), (480, 655), (432, 635)]
    engraved_poly(d, nose, fill=rgba("#8c5230", 252), ink=ink, width=3, hatch_angle=90, hatch_spacing=6)
    # Iconic Polynesian Ku figure-eight grimacing war mouth with carved teeth
    mouth_outer = ellipse_pts(415, 765, 86, 76, steps=28) + ellipse_pts(545, 765, 86, 76, steps=28)
    engraved_ellipse(d, 415, 765, 84, 72, fill=rgba("#24120c", 252), ink=ink, width=4, hatch_angle=None)
    engraved_ellipse(d, 545, 765, 84, 72, fill=rgba("#24120c", 252), ink=ink, width=4, hatch_angle=None)
    d.rectangle([415, 718, 545, 812], fill=rgba("#24120c", 252))
    # Carved triangular wooden teeth
    for tx in range(360, 600, 30):
        d.polygon([(tx, 718), (tx + 14, 756), (tx + 28, 718)], fill=rgba("#e8d4a6", 248), outline=ink)
        d.polygon([(tx, 812), (tx + 14, 774), (tx + 28, 812)], fill=rgba("#e8d4a6", 248), outline=ink)
    # Heavy carved chin & neck base
    engraved_poly(d, [(395, 920), (565, 920), (585, 1130), (375, 1130)],
                  fill=rgba("#462414", 252), ink=ink, width=3, hatch_angle=86, hatch_spacing=7)
    return draw_kapa_border(img, dye="#842418", soot="#18100c", ochre="#c28e3e")


def render_poly_lono():
    """19. Engraved Makahiki harvest standard (akua loa): tall carved pole draped with billowing white kapa, ferns & rain clouds."""
    img = make_tapa_substrate("poly-lono", [
        (0.0, hex_rgb("#3c5064")), (0.38, hex_rgb("#7e8e98")), (0.72, hex_rgb("#c8b490")), (1.0, hex_rgb("#6e5e46"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (26, 18, 12, 245)
    # Sweeping Makahiki rain clouds & diagonal copperplate rain-hatching across upper sky
    for rx in range(80, 880, 26):
        d.line([(rx, 240), (rx - 95, 620)], fill=rgba("#384c60", 110), width=2)
    for cx, cy, rx, ry in [(240, 210, 145, 64), (480, 175, 180, 74), (725, 215, 150, 66)]:
        engraved_ellipse(d, cx, cy, rx, ry, fill=rgba("#4c5e70", 235), ink=ink, width=2, hatch_angle=0, hatch_spacing=8)
    # Fertile terraced valley hills at bottom
    engraved_poly(d, [(70, 960), (320, 895), (620, 935), (890, 880), (890, 1210), (70, 1210)],
                  fill=rgba("#4e6a42", 245), ink=ink, width=3, hatch_angle=-20, hatch_spacing=9)
    # Tall slender carved wooden Akua Loa standard pole
    engraved_poly(d, [(468, 225), (492, 225), (496, 1145), (464, 1145)],
                  fill=rgba("#6e4426", 252), ink=ink, width=3, hatch_angle=88, hatch_spacing=5)
    # Carved wooden bird/akua head finial atop pole
    engraved_ellipse(d, 480, 195, 28, 34, fill=rgba("#5a361c", 252), ink=ink, width=3, hatch_angle=30, hatch_spacing=6)
    d.ellipse([468, 186, 476, 194], fill=rgba("#f0dfc0", 250))
    d.ellipse([484, 186, 492, 194], fill=rgba("#f0dfc0", 250))
    # Long horizontal crossbar (lā'au) lashed with sennit
    engraved_poly(d, [(185, 315), (775, 315), (775, 338), (185, 338)],
                  fill=rgba("#7c4e2c", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=5)
    # Billowing white-cream kapa barkcloth harvest banner hanging from crossbar
    kapa_l = bezier_cubic((235, 338), (210, 520), (265, 690), (225, 865), 22)
    kapa_r = bezier_cubic((725, 845), (760, 680), (705, 515), (725, 338), 22)
    kapa_b = bezier_cubic((225, 865), (385, 825), (565, 895), (725, 845), 20)
    engraved_poly(d, kapa_l + kapa_b[1:] + kapa_r, fill=rgba("#f0e4cc", 242), ink=ink, width=3,
                  hatch_angle=82, hatch_spacing=11, hatch_color=(142, 116, 82, 85))
    # Authentic geometric kapa dyed stripes across the billowing banner
    for sy in (445, 610, 765):
        pts = [(242 + i * 24, sy + 14 * math.sin(i * 0.45)) for i in range(21)]
        d.line(pts, fill=rgba("#8c321e", 210), width=6)
        d.line([(p[0], p[1] + 12) for p in pts], fill=rgba("#281c14", 180), width=3)
    # Hanging fern (palapalai) & feather garlands draped from crossbar tips
    for sx, side in [(195, -1), (765, 1)]:
        stem = bezier_cubic((sx, 338), (sx + side * 26, 510), (sx - side * 12, 670), (sx + side * 16, 825), 18)
        d.line(stem, fill=rgba("#3b6436", 248), width=5)
        for idx in range(2, len(stem), 2):
            fx, fy = stem[idx]
            for d_ang in (-55, 55):
                draw_lotus_petal(d, fx, fy, 42, 12, 180 + d_ang, rgba("#487840", 242), ink)
    # Braided fern lei draped across the crossbar
    for gx in range(245, 720, 32):
        gy = 338 + int(22 * math.sin((gx - 245) / 475.0 * math.pi))
        d.ellipse([gx - 14, gy - 12, gx + 14, gy + 12], fill=rgba("#46763e" if gx % 64 == 0 else "#d8a034", 248), outline=ink, width=2)
    return draw_kapa_border(img, dye="#7c321c", soot="#1e1610", ochre="#c69642")


def render_poly_rongo():
    """20. Engraved tapa-cloth plate of Rongo's peaceful harvest abundance: kumara/taro leaves, conch horn & sennit border."""
    img = make_tapa_substrate("poly-rongo", [
        (0.0, hex_rgb("#dfc292")), (0.5, hex_rgb("#e8cfa4")), (1.0, hex_rgb("#c29c68"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (28, 18, 12, 245)
    # Circular braided sennit ('aha) harvest wreath framing the composition
    engraved_ellipse(d, 480, 620, 338, 385, fill=rgba("#cfa872", 125), ink=ink, width=3, hatch_angle=45, hatch_spacing=12)
    for i in range(48):
        a = 2 * math.pi * i / 48.0
        wx, wy = 480 + 332 * math.cos(a), 620 + 378 * math.sin(a)
        engraved_ellipse(d, wx, wy, 18, 12, fill=rgba("#a6763c" if i % 2 == 0 else "#885a2a", 242),
                         ink=ink, width=2, hatch_angle=math.degrees(a), hatch_spacing=5, rot_deg=math.degrees(a))
    # Lush radiating Kalo (taro) and Kumara (sweet potato) harvest leaves behind the conch
    leaves = [
        (290, 415, 1.05, -42, "#3c6e3c"), (670, 415, 1.05, 42, "#3c6e3c"),
        (240, 665, 1.0, -78, "#4c7e44"), (720, 665, 1.0, 78, "#4c7e44"),
        (480, 310, 1.1, 0, "#325e34"),
    ]
    for lx, ly, sc, ang, col in leaves:
        rad = math.radians(ang)
        ca, sa = math.cos(rad), math.sin(rad)
        def tf(px, py):
            return (lx + px * ca - py * sa, ly + px * sa + py * ca)
        lpts = (
            bezier_cubic(tf(0, -82*sc), tf(-84*sc, -98*sc), tf(-98*sc, 16*sc), tf(0, 102*sc), 14) +
            bezier_cubic(tf(0, 102*sc), tf(98*sc, 16*sc), tf(84*sc, -98*sc), tf(0, -82*sc), 14)[1:]
        )
        engraved_poly(d, lpts, fill=rgba(col, 248), ink=ink, width=3, hatch_angle=ang + 30, hatch_spacing=9)
        d.line([tf(0, -68*sc), tf(0, 92*sc)], fill=rgba("#e4d6aa", 195), width=3)
    # Finely spiral-engraved Pū (Triton conch shell horn) angled heroically at center
    # Conch spire whorls (upper-left tapering spiral)
    whorls = [(310, 505, 38, 28), (355, 535, 56, 42), (415, 575, 82, 62), (495, 625, 128, 96)]
    for wx, wy, rx, ry in whorls:
        engraved_ellipse(d, wx, wy, rx, ry, fill=rgba("#e6cca0", 252), ink=ink, width=3,
                         hatch_angle=-28, hatch_spacing=7, rot_deg=30, cross_angle=48)
    # Flared rosy-ochre conch aperture lip (lower-right)
    lip = bezier_cubic((505, 540), (655, 545), (710, 695), (565, 745), 20) + \
          bezier_cubic((565, 745), (495, 735), (465, 655), (505, 540), 18)
    engraved_poly(d, lip, fill=rgba("#c86844", 252), ink=ink, width=3, hatch_angle=35, hatch_spacing=7)
    # Mottled brown triton-shell ribs across body
    for off in (-35, 0, 35, 70):
        p0 = (390 + off, 520 + off * 0.65)
        p1 = (355 + off, 615 + off * 0.65)
        d.line([p0, p1], fill=rgba("#7a4424", 220), width=7)
    # Braided sennit carrying cord tied around the conch
    d.line(bezier_quad((310, 505), (420, 460), (540, 545), 16), fill=rgba("#7c4e24", 245), width=6)
    # Clustered kumara (sweet potato) tubers & harvested gourds at the base
    for gx, gy, rx, ry, ang, col in [
        (345, 875, 74, 38, -18, "#a64c34"), (510, 905, 82, 42, 12, "#b85c3a"),
        (645, 855, 64, 46, 25, "#c8963c"), (435, 845, 68, 36, -8, "#9c442e")
    ]:
        engraved_ellipse(d, gx, gy, rx, ry, fill=rgba(col, 250), ink=ink, width=3,
                         hatch_angle=ang + 30, hatch_spacing=7, rot_deg=ang)
    return draw_kapa_border(img, dye="#842e1c", soot="#1e1610", ochre="#c69640")


# ===========================================================================
# EAST ASIA PLATES (6) — Authentic Edo Ukiyo-e / Ehon Woodblock Prints
# ===========================================================================

def render_ea_bishamonten():
    """21. Edo woodblock plate of Bishamonten's ornate treasure pagoda (hoto) & gleaming halberd amidst storm clouds."""
    img = make_washi_substrate("ea-bishamonten", [
        (0.0, hex_rgb("#162236")), (0.42, hex_rgb("#2b425e")), (0.76, hex_rgb("#c8bfa4")), (1.0, hex_rgb("#1e2a3a"))
    ])
    img = add_soft_glow(img, [([220, 260, 740, 880], rgba("#f4dc8c", 145))], blur_radius=55)
    d = ImageDraw.Draw(img, "RGBA")
    ink = (20, 16, 14, 248)
    # Dramatic billowing Edo sumi storm clouds & golden lightning bolts
    for cx, cy, sc in [(210, 255, 130), (745, 290, 135), (185, 845, 150), (770, 880, 145), (480, 1085, 190)]:
        draw_pahari_cloud(d, cx, cy, sc, rgba("#2c3a4c", 232), ink, accent=rgba("#d8c8a2", 140))
    # Stylized Japanese woodblock lightning arcs (inazuma)
    for bolt in [
        [(165, 165), (265, 295), (215, 315), (330, 465)],
        [(785, 175), (695, 310), (745, 330), (645, 470)],
    ]:
        d.line(bolt, fill=rgba("#f4d464", 245), width=6)
        d.line(bolt, fill=rgba("#fff4c4", 240), width=2)
    # Gleaming steel Hoko / Halberd angled behind the treasure pagoda (lower-left to upper-right)
    d.line([(235, 1110), (710, 210)], fill=rgba("#3a2216", 252), width=16)
    d.line([(235, 1110), (710, 210)], fill=rgba("#c89838", 235), width=4)
    # Curved crescent halberd blade & spear tip
    spear = [(692, 240), (768, 125), (728, 265)]
    engraved_poly(d, spear, fill=rgba("#dce2e6", 252), ink=ink, width=3, hatch_angle=-35, hatch_spacing=6)
    crescent = bezier_cubic((668, 285), (785, 255), (815, 355), (715, 410), 18) + \
               bezier_cubic((715, 410), (735, 350), (720, 315), (652, 315), 16)
    engraved_poly(d, crescent, fill=rgba("#cfd8de", 252), ink=ink, width=3, hatch_angle=25, hatch_spacing=6)
    # Crimson silk tassel hanging from halberd collar
    tassel = [(640, 335), (668, 345), (655, 445), (618, 435)]
    engraved_poly(d, tassel, fill=rgba("#b82820", 248), ink=ink, width=2, hatch_angle=85, hatch_spacing=5)
    # Ornate golden multi-tiered Hōtō (Miniature Treasure Pagoda) centered heroically
    # Carved vermilion-and-gold lotus base
    draw_lotus_throne(d, 480, 925, 175, 76, rgba("#b42e24", 248), rgba("#e2b042", 250), ink)
    # Three ornate pagoda tiers with upturned curved eaves & hanging bronze wind-bells (futaku)
    tiers = [
        (825, 148, 86, 208),  # y_base, body_half_w, body_h, eave_half_w
        (685, 116, 74, 174),
        (560, 88,  64, 140),
    ]
    for yb, bw, bh, ew in tiers:
        yt = yb - bh
        # Lacquered vermilion & gold pagoda wall with lattice doors
        engraved_poly(d, [(480 - bw, yt), (480 + bw, yt), (480 + bw, yb), (480 - bw, yb)],
                      fill=rgba("#b43222", 252), ink=ink, width=3, hatch_angle=90, hatch_spacing=8)
        # Central golden lattice shrine doors
        d.rectangle([480 - bw * 0.42, yt + 10, 480 + bw * 0.42, yb - 6],
                    fill=rgba("#e2b444", 250), outline=ink, width=2)
        for lx in range(int(480 - bw * 0.35), int(480 + bw * 0.36), 18):
            d.line([(lx, yt + 10), (lx, yb - 6)], fill=ink, width=1)
        # Sweeping upturned Edo pagoda roof eaves
        roof = (
            bezier_quad((480 - ew, yt + 18), (480 - bw * 0.8, yt + 6), (480 - bw * 0.72, yt - 38), 14) +
            [(480 + bw * 0.72, yt - 38)] +
            bezier_quad((480 + bw * 0.72, yt - 38), (480 + bw * 0.8, yt + 6), (480 + ew, yt + 18), 14) +
            [(480 + bw * 1.08, yt + 28), (480 - bw * 1.08, yt + 28)]
        )
        engraved_poly(d, roof, fill=rgba("#d8a234", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=6,
                      cross_angle=85, cross_spacing=18)
        # Tiny hanging bronze wind-bells at eave corners
        for side in (-1, 1):
            bx = 480 + side * (ew - 10)
            d.line([(bx, yt + 20), (bx, yt + 42)], fill=ink, width=2)
            d.polygon([(bx, yt + 36), (bx + 9, yt + 54), (bx - 9, yt + 54)], fill=rgba("#e8c254", 250), outline=ink)
    # Tall jeweled Sorin spire finial with nine sacred rings (kurin)
    engraved_poly(d, [(442, 462), (518, 462), (496, 422), (464, 422)], fill=rgba("#dfb042", 252), ink=ink, width=2, hatch_angle=0, hatch_spacing=5)
    d.line([(480, 422), (480, 232)], fill=rgba("#e8c256", 252), width=8)
    for ry in range(275, 412, 16):
        d.line([(460, ry), (500, ry)], fill=rgba("#f2d068", 252), width=4)
    # Flaming jewel (hoju) crowning spire
    d.polygon([(480, 198), (498, 235), (480, 248), (462, 235)], fill=rgba("#f8dc74", 252), outline=ink, width=2)
    return draw_ehon_border(img, ink="#181614", seal="#b82c22", accent="#2a4664")


def render_ea_ebisu():
    """22. Classical Edo woodblock of Ebisu's bamboo fishing rod & finely scaled red sea bream (tai) leaping from Hokusai waves."""
    img = make_washi_substrate("ea-ebisu", [
        (0.0, hex_rgb("#e8d8b6")), (0.38, hex_rgb("#f0e4c8")), (0.68, hex_rgb("#c8c6b4")), (1.0, hex_rgb("#264868"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (22, 20, 18, 248)
    # Pale ochre rising sun disk behind wave spray
    engraved_ellipse(d, 310, 320, 128, 128, fill=rgba("#d8563c", 205), ink=ink, width=2, hatch_angle=0, hatch_spacing=12,
                     hatch_color=(140, 38, 24, 65))
    # Arching segmented bamboo fishing rod sweeping from upper-left to upper-right
    rod_pts = bezier_cubic((105, 445), (340, 155), (620, 145), (795, 295), 28)
    d.line(rod_pts, fill=rgba("#523a1e", 252), width=14)
    d.line(rod_pts, fill=rgba("#b4944c", 245), width=8)
    for idx in range(4, len(rod_pts) - 2, 4):
        rx, ry = rod_pts[idx]
        d.ellipse([rx - 7, ry - 7, rx + 7, ry + 7], fill=rgba("#3b2814", 250))
    # Taut silk fishing line descending from rod tip to sea bream's mouth
    d.line(bezier_quad((795, 295), (725, 425), (625, 475), 18), fill=rgba("#282420", 220), width=3)
    # Finely cross-scaled Red Sea Bream (Tai) leaping dynamically in an arc
    # Body silhouette
    top_f = bezier_cubic((640, 472), (510, 395), (335, 485), (258, 635), 22)
    bot_f = bezier_cubic((258, 635), (380, 695), (555, 655), (640, 472), 22)
    fish_poly = top_f + bot_f[1:]
    # Spiny dorsal fin & pectoral/ventral fins
    dorsal = [(555, 435), (465, 365), (355, 415), (315, 515), (445, 475)]
    engraved_poly(d, dorsal, fill=rgba("#d8664e", 248), ink=ink, width=3, hatch_angle=60, hatch_spacing=7)
    tail = [(270, 625), (155, 595), (198, 685), (150, 775), (288, 685)]
    engraved_poly(d, tail, fill=rgba("#c84432", 250), ink=ink, width=3, hatch_angle=-25, hatch_spacing=7)
    ventral = [(485, 635), (445, 725), (545, 675)]
    engraved_poly(d, ventral, fill=rgba("#d86850", 248), ink=ink, width=2, hatch_angle=45, hatch_spacing=6)
    # Main tai body (coral-vermilion back fading to pale silver-cream belly)
    engraved_poly(d, fish_poly, fill=rgba("#d64c38", 252), ink=ink, width=4, hatch_angle=-28, hatch_spacing=9)
    belly = bezier_cubic((615, 515), (520, 620), (390, 660), (285, 635), 16) + \
            bezier_cubic((285, 635), (415, 610), (530, 560), (615, 515), 16)
    engraved_poly(d, belly, fill=rgba("#f2dfc2", 242), ink=rgba("#b8523e", 160), width=2, hatch_angle=25, hatch_spacing=8)
    # Fine scalloped woodblock fish scales across the body
    for sx in range(320, 540, 26):
        for sy in range(475, 615, 22):
            # Only inside approximate ellipse around body
            if ((sx - 455) / 145) ** 2 + ((sy - 548) / 86) ** 2 < 0.85:
                d.arc([sx - 13, sy - 11, sx + 13, sy + 11], 290, 70, fill=rgba("#7c2016", 205), width=2)
    # Gill cover curve & bright expressive woodblock fish eye
    d.line(bezier_quad((540, 448), (520, 520), (558, 578), 14), fill=ink, width=4)
    d.ellipse([562, 466, 594, 498], fill=rgba("#f6ebd2", 252), outline=ink, width=3)
    d.ellipse([572, 474, 586, 488], fill=ink)
    # Hokusai-style curling indigo waves (Great Wave claw-crests) surging across lower half
    for wy, col in [(775, "#3a6284"), (875, "#284c6e"), (995, "#1c3858"), (1110, "#152a44")]:
        wave = [(46, 1235), (46, wy)]
        for x in range(46, 918, 22):
            wave.append((x, wy + 26 * math.sin(x * 0.02 + wy * 0.05)))
        wave.append((914, 1235))
        engraved_poly(d, wave, fill=rgba(col, 248), ink=ink, width=3, hatch_angle=0, hatch_spacing=9,
                      hatch_color=(225, 232, 236, 95))
    # Iconic Hokusai curling foam claw-crests sweeping up around the leaping tai
    claw_l = bezier_cubic((75, 865), (155, 680), (315, 650), (385, 765), 20) + \
             bezier_cubic((385, 765), (295, 755), (225, 825), (265, 920), 18) + [(75, 920)]
    engraved_poly(d, claw_l, fill=rgba("#f2ead6", 248), ink=ink, width=3, hatch_angle=-35, hatch_spacing=8)
    claw_r = bezier_cubic((885, 845), (810, 635), (645, 610), (575, 735), 20) + \
             bezier_cubic((575, 735), (675, 720), (745, 795), (710, 895), 18) + [(885, 895)]
    engraved_poly(d, claw_r, fill=rgba("#f2ead6", 248), ink=ink, width=3, hatch_angle=35, hatch_spacing=8)
    # Flying foam spray droplets
    rng = seed_rng("ea-ebisu-spray")
    for _ in range(36):
        fx, fy = rng.randint(150, 820), rng.randint(580, 850)
        r = rng.randint(3, 8)
        d.ellipse([fx - r, fy - r, fx + r, fy + r], fill=rgba("#f6efe0", 235), outline=ink, width=1)
    return draw_ehon_border(img, ink="#181818", seal="#be2e22", accent="#264868")


def render_ea_hotei():
    """23. Warm Edo sumi-e & woodblock plate of Hotei's overflowing linen treasure sack, bamboo staff & fan beneath weeping willow."""
    img = make_washi_substrate("ea-hotei", [
        (0.0, hex_rgb("#e6d8b8")), (0.5, hex_rgb("#efe4ca")), (1.0, hex_rgb("#d4be92"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (28, 22, 18, 242)
    # Soft sumi-e ink-wash weeping willow boughs & drooping willow fronds cascading from top-left
    bough = bezier_cubic((48, 175), (265, 195), (520, 145), (795, 225), 22)
    d.line(bough, fill=rgba("#3c3228", 235), width=14)
    rng = seed_rng("ea-hotei-willow")
    for wx in range(110, 810, 58):
        wy0 = 175 + int(22 * math.sin(wx * 0.01))
        ln = rng.randint(240, 480)
        strand = bezier_quad((wx, wy0), (wx + rng.randint(-35, 35), wy0 + ln * 0.5),
                             (wx + rng.randint(-55, 55), wy0 + ln), 18)
        d.line(strand, fill=rgba("#4b6642", 185), width=3)
        for idx in range(2, len(strand), 2):
            lx, ly = strand[idx]
            for side in (-1, 1):
                d.line([(lx, ly), (lx + side * 14, ly + 22)], fill=rgba("#3b5a36", 205), width=3)
    # Ground hill wash
    engraved_poly(d, [(48, 965), (340, 935), (690, 955), (912, 930), (912, 1230), (48, 1230)],
                  fill=rgba("#bfa880", 225), ink=ink, width=2, hatch_angle=-10, hatch_spacing=11)
    # Gnarled bamboo staff leaning diagonally behind the treasure sack
    staff = bezier_cubic((215, 1085), (385, 760), (545, 520), (685, 285), 24)
    d.line(staff, fill=rgba("#4e3418", 252), width=18)
    d.line(staff, fill=rgba("#a67e3e", 242), width=10)
    for idx in range(3, len(staff) - 1, 4):
        sx, sy = staff[idx]
        d.line([(sx - 12, sy - 6), (sx + 12, sy + 6)], fill=ink, width=4)
    # Plump, tie-necked overflowing linen treasure sack (Nunobukuro)
    sack = bezier_cubic((215, 760), (175, 965), (335, 1065), (495, 1055), 20) + \
           bezier_cubic((495, 1055), (685, 1060), (775, 945), (710, 745), 20) + \
           bezier_cubic((710, 745), (645, 620), (545, 595), (515, 545), 14) + \
           [(425, 550)] + \
           bezier_cubic((425, 550), (395, 610), (275, 635), (215, 760), 14)
    engraved_poly(d, sack, fill=rgba("#dfd0ae", 252), ink=ink, width=4,
                  hatch_angle=25, hatch_spacing=10, cross_angle=-65, cross_spacing=16,
                  hatch_color=(110, 88, 58, 95))
    # Flared ruffled cloth mouth & crimson hemp tie-cord
    mouth = [(412, 555), (368, 455), (440, 488), (475, 445), (512, 492), (568, 458), (522, 555)]
    engraved_poly(d, mouth, fill=rgba("#e8dcc0", 252), ink=ink, width=3, hatch_angle=80, hatch_spacing=7)
    d.line([(410, 552), (528, 552)], fill=rgba("#b43222", 248), width=12)
    # Overflowing treasures spilling out the open side & mouth: gold koban coins, red coral & sacred tama jewel
    engraved_ellipse(d, 470, 478, 34, 34, fill=rgba("#d43828", 252), ink=ink, width=3, hatch_angle=35, hatch_spacing=6)
    for kx, ky, ang in [(365, 1045, -15), (435, 1072, 8), (510, 1068, -6), (578, 1048, 22), (465, 1030, 14)]:
        engraved_ellipse(d, kx, ky, 32, 18, fill=rgba("#e4b43c", 252), ink=ink, width=2, hatch_angle=0, hatch_spacing=5, rot_deg=ang)
    # Half-opened pleated Japanese folding fan (Sensu) resting against the right side of the sack
    fx, fy = 665, 935
    fan_pts = [(fx, fy)] + ellipse_pts(fx, fy, 175, 175, steps=22, start_deg=-135, end_deg=-25) + [(fx, fy)]
    engraved_poly(d, fan_pts, fill=rgba("#f4e8ce", 252), ink=ink, width=3, hatch_angle=None)
    # Vermilion rising sun painted on the folding fan + radial bamboo ribs
    engraved_ellipse(d, fx + 28, fy - 110, 36, 36, fill=rgba("#c43424", 235), ink=ink, width=2, hatch_angle=0, hatch_spacing=6)
    for a in range(-135, -20, 11):
        r = math.radians(a)
        d.line([(fx, fy), (fx + 175 * math.cos(r), fy + 175 * math.sin(r))], fill=rgba("#523a20", 210), width=2)
    return draw_ehon_border(img, ink="#1d1a16", seal="#b82c22", accent="#4b6642")


def render_ea_kusanagi():
    """24. Imperial woodblock plate of straight double-edged Kusanagi-no-Tsurugi sword on lacquered stand amidst wind-swept reeds."""
    img = make_washi_substrate("ea-kusanagi", [
        (0.0, hex_rgb("#1c2940")), (0.45, hex_rgb("#354c68")), (0.75, hex_rgb("#7c8b96")), (1.0, hex_rgb("#22303e"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (20, 18, 16, 248)
    # Luminous pale silver-ivory mist moon in upper sky
    engraved_ellipse(d, 480, 325, 148, 148, fill=rgba("#ede4cc", 238), ink=rgba("#b8ae96", 200), width=2,
                     hatch_angle=0, hatch_spacing=14, hatch_color=(165, 155, 132, 60))
    # Sweeping horizontal mist bands (kasumi) across moon & horizon (soft atmospheric blur)
    img = add_soft_glow(img, [
        ([90, 325, 870, 375], rgba("#ece4ce", 155)),
        ([50, 405, 910, 455], rgba("#e6dec6", 135)),
        ([70, 685, 890, 740], rgba("#e2dac2", 125)),
    ], blur_radius=24)
    d = ImageDraw.Draw(img, "RGBA")
    # Sweeping, wind-bent autumn susuki (pampas grass) reeds curving rightwards across background
    rng = seed_rng("ea-kusanagi-reeds")
    for i in range(42):
        rx = rng.randint(65, 875)
        ry0 = rng.randint(1060, 1225)
        h_reed = rng.randint(240, 560)
        lean = rng.randint(90, 210)
        pts = bezier_quad((rx, ry0), (rx + lean * 0.35, ry0 - h_reed * 0.6), (rx + lean, ry0 - h_reed), 16)
        col = "#465848" if i % 2 == 0 else "#6e7a62"
        d.line(pts, fill=rgba(col, 215), width=4)
        # Feathery silver susuki plume at tip
        tx, ty = pts[-1]
        for k in range(-3, 4):
            d.line([(tx, ty), (tx + 38 + k * 4, ty - 14 + k * 6)], fill=rgba("#e4dac0", 165), width=2)
    # Ornate black-and-vermilion lacquered Katana-kake (sword stand) in lower center
    # Base plinth
    engraved_poly(d, [(215, 955), (745, 955), (775, 1020), (185, 1020)],
                  fill=rgba("#261c1a", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=7)
    d.line([(205, 978), (755, 978)], fill=rgba("#c83824", 240), width=6)
    # Twin curved lacquered upright supports
    for sx in (315, 645):
        pillar = [(sx - 24, 955), (sx - 18, 635), (sx + 18, 635), (sx + 24, 955)]
        engraved_poly(d, pillar, fill=rgba("#2b1e1c", 252), ink=ink, width=3, hatch_angle=88, hatch_spacing=6)
        d.rectangle([sx - 12, 655, sx + 12, 935], outline=rgba("#d8a642", 215), width=2)
        # U-shaped cradle notch
        d.arc([sx - 34, 595, sx + 34, 655], 0, 180, fill=rgba("#c83824", 250), width=8)
    # Crossbar with Imperial Mitsudomoe / floral gold crest
    engraved_poly(d, [(332, 795), (628, 795), (628, 845), (332, 845)],
                  fill=rgba("#8c241c", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=6)
    engraved_ellipse(d, 480, 820, 26, 26, fill=rgba("#e2b446", 252), ink=ink, width=2, hatch_angle=None)
    # Straight double-edged Kusanagi-no-Tsurugi sacred sword resting across the stand
    cx, cy = 480, 622
    ang = -8
    def sw_pt(dx, dy):
        return rotate_pt((cx + dx, cy + dy), cx, cy, ang)
    # Leaf-shaped double-edged ancient Tsurugi blade (extending right to left)
    blade_pts = [sw_pt(x, y) for x, y in [
        (-155, -24), (210, -28), (305, -20), (378, 0), (305, 20), (210, 28), (-155, 24)
    ]]
    engraved_poly(d, blade_pts, fill=rgba("#e4ecee", 252), ink=ink, width=3, hatch_angle=35, hatch_spacing=9)
    # Shaded lower bevel plane of the double-edged blade
    lower_bevel = [sw_pt(x, y) for x, y in [(-155, 0), (378, 0), (305, 20), (210, 28), (-155, 24)]]
    engraved_poly(d, lower_bevel, fill=rgba("#8c9ea8", 232), ink=ink, width=2, hatch_angle=-35, hatch_spacing=7)
    # Central raised shinogi ridge
    d.line([sw_pt(-155, 0), sw_pt(375, 0)], fill=rgba("#ffffff", 240), width=3)
    # Ancient bronze handguard collar & wrapped hilt with sacred jade magatama bead
    guard = [sw_pt(x, y) for x, y in [(-178, -52), (-152, -52), (-152, 52), (-178, 52)]]
    engraved_poly(d, guard, fill=rgba("#d8a438", 252), ink=ink, width=3, hatch_angle=90, hatch_spacing=5)
    hilt = [sw_pt(x, y) for x, y in [(-342, -20), (-178, -22), (-178, 22), (-342, 20)]]
    engraved_poly(d, hilt, fill=rgba("#3b5c48", 252), ink=ink, width=3, hatch_angle=45, hatch_spacing=6, cross_angle=-45)
    pommel = sw_pt(-358, 0)
    engraved_ellipse(d, pommel[0], pommel[1], 24, 24, fill=rgba("#d8a438", 252), ink=ink, width=3, hatch_angle=None)
    # Jade magatama talisman hanging from hilt cord
    mp = sw_pt(-242, 62)
    d.line([sw_pt(-242, 20), mp], fill=rgba("#c83222", 240), width=4)
    engraved_ellipse(d, mp[0], mp[1], 18, 22, fill=rgba("#448e6c", 252), ink=ink, width=2, hatch_angle=30, hatch_spacing=5)
    return draw_ehon_border(img, ink="#181614", seal="#b82c22", accent="#354c68")


def render_ea_shikigami():
    """25. Atmospheric Edo woodblock of folded white washi hitogata spirit-dolls swirling around an onmyoji star seal."""
    img = make_washi_substrate("ea-shikigami", [
        (0.0, hex_rgb("#161f32")), (0.5, hex_rgb("#263652")), (1.0, hex_rgb("#141c2c"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (18, 16, 16, 250)
    cx, cy = 480, 625
    # Swirling sumi-wash night mist vortex rings
    for r in (360, 290, 220):
        pts = ellipse_pts(cx, cy, r, r * 1.15, steps=48)
        d.line(pts, fill=rgba("#8ea4ba", 85), width=8)
        d.line(pts, fill=rgba("#d8e2e8", 65), width=2)
    # Glowing vermilion & gold Seiman (Abe no Seimei) five-pointed onmyoji star seal at center
    engraved_ellipse(d, cx, cy, 205, 205, fill=rgba("#202d46", 230), ink=rgba("#e4b84c", 245), width=4,
                     hatch_angle=45, hatch_spacing=11, hatch_color=(14, 20, 32, 110))
    engraved_ellipse(d, cx, cy, 182, 182, fill=None, ink=rgba("#c83424", 235), width=3, hatch_angle=None)
    # Interlaced 5-pointed pentagram (Seiman)
    star_v = [(cx + 165 * math.cos(math.radians(-90 + i * 72)),
               cy + 165 * math.sin(math.radians(-90 + i * 72))) for i in range(5)]
    order = [0, 2, 4, 1, 3, 0]
    for k in range(5):
        p0, p1 = star_v[order[k]], star_v[order[k + 1]]
        d.line([p0, p1], fill=rgba("#c83424", 245), width=14)
        d.line([p0, p1], fill=rgba("#f2cc62", 252), width=5)
    # Three crisp, angular folded white washi paper Hitogata (traditional origami/cut-paper kimono talismans — NOT gingerbread men!)
    def draw_hitogata(hx, hy, sc, rot):
        def tf(px, py):
            return rotate_pt((hx + px * sc, hy + py * sc), hx, hy, rot)
        # Angular geometric paper-cut kimono-sleeved hitogata silhouette
        paper = [
            tf(-22, -112), tf(22, -112),   # flat paper head top
            tf(28, -68), tf(14, -56),      # angular neck notch
            tf(92, -32), tf(82, 26),       # sharp angled right kimono sleeve
            tf(34, 14), tf(46, 118),       # flared right robe hem
            tf(0, 108), tf(-46, 118),      # crisp folded bottom hem
            tf(-34, 14), tf(-82, 26),      # sharp angled left kimono sleeve
            tf(-92, -32), tf(-14, -56),
            tf(-28, -68),
        ]
        engraved_poly(d, paper, fill=rgba("#f4ece0", 252), ink=ink, width=3,
                      hatch_angle=rot + 20, hatch_spacing=11, hatch_color=(168, 152, 128, 85))
        # Crisp origami center crease & folded kimono collar lines (V-fold)
        d.line([tf(0, -112), tf(0, 108)], fill=rgba("#b8a890", 175), width=2)
        d.line([tf(-16, -54), tf(12, 10)], fill=ink, width=3)
        d.line([tf(16, -54), tf(-6, -6)], fill=ink, width=3)
        # Vermilion onmyodo seal brush-marks down the paper chest
        for sy in (-16, 18, 52, 82):
            d.line([tf(-10, sy), tf(10, sy - 4)], fill=rgba("#c42c20", 230), width=4)
            d.line([tf(0, sy - 6), tf(0, sy + 14)], fill=rgba("#c42c20", 230), width=3)

    draw_hitogata(255, 365, 1.05, -24)
    draw_hitogata(710, 445, 1.0, 28)
    draw_hitogata(465, 925, 1.12, -12)
    # Floating golden talisman sparks & drifting ofuda paper slips
    rng = seed_rng("ea-shikigami-sparks")
    for _ in range(32):
        sx, sy = rng.randint(95, 865), rng.randint(110, 1150)
        d.ellipse([sx - 4, sy - 4, sx + 4, sy + 4], fill=rgba("#f4d678", rng.randint(120, 225)))
    return draw_ehon_border(img, ink="#141416", seal="#c42c22", accent="#c83424")


def render_ea_taizanfukun():
    """26. Solemn Edo onmyodo woodblock plate of Taizan Fukun's celestial ledger scroll, balance scales & northern stars above Mount Tai clouds."""
    img = make_washi_substrate("ea-taizanfukun", [
        (0.0, hex_rgb("#182438")), (0.42, hex_rgb("#2c425e")), (0.76, hex_rgb("#8e8c82")), (1.0, hex_rgb("#243040"))
    ])
    d = ImageDraw.Draw(img, "RGBA")
    ink = (20, 16, 14, 248)
    # Seven-star Big Dipper (Hokuto Shichisei — Northern Dipper of Life & Death) linked by fine gold lines
    dipper = [(185, 225), (285, 200), (395, 232), (485, 275), (508, 358), (642, 345), (668, 255)]
    d.line(dipper, fill=rgba("#e8c45e", 185), width=3)
    for sx, sy in dipper:
        draw_rays(d, sx, sy, 4, 20, 8, rgba("#f4dc86", 220), width=2)
        d.ellipse([sx - 7, sy - 7, sx + 7, sy + 7], fill=rgba("#fff6d4", 252), outline=rgba("#c88e24", 220), width=2)
    # Rolling Mount Tai peaks & bokashi clouds at bottom
    mtn = [(48, 1230), (48, 985), (225, 875), (415, 955), (585, 855), (765, 945), (912, 890), (912, 1230)]
    engraved_poly(d, mtn, fill=rgba("#2b3d52", 248), ink=ink, width=3, hatch_angle=-30, hatch_spacing=9)
    for cx, cy, sc in [(210, 1080, 150), (490, 1110, 165), (760, 1075, 145)]:
        draw_pahari_cloud(d, cx, cy, sc, rgba("#d8ccb2", 225), ink)
    # Antique brass-and-ink Tenbin celestial balance scales centered above the scroll
    # Central vertical pillar & crossbeam
    engraved_poly(d, [(470, 395), (490, 395), (494, 710), (466, 710)],
                  fill=rgba("#c89634", 252), ink=ink, width=2, hatch_angle=90, hatch_spacing=5)
    engraved_poly(d, [(235, 438), (725, 438), (725, 456), (235, 456)],
                  fill=rgba("#dfb042", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=5)
    engraved_ellipse(d, 480, 447, 22, 22, fill=rgba("#e8c258", 252), ink=ink, width=2, hatch_angle=None)
    # Twin suspended brass scale pans (left holding luminous life-pearl, right holding stone weight)
    for sx, is_left in [(265, True), (695, False)]:
        d.line([(sx, 456), (sx - 68, 595)], fill=rgba("#d8b048", 230), width=3)
        d.line([(sx, 456), (sx + 68, 595)], fill=rgba("#d8b048", 230), width=3)
        d.line([(sx, 456), (sx, 595)], fill=rgba("#d8b048", 200), width=2)
        pan = [(sx - 76, 595), (sx + 76, 595), (sx + 54, 626), (sx - 54, 626)]
        engraved_poly(d, pan, fill=rgba("#cfa038", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=5)
        if is_left:
            engraved_ellipse(d, sx, 578, 22, 22, fill=rgba("#f4e4b2", 252), ink=ink, width=2, hatch_angle=None)
        else:
            engraved_poly(d, [(sx - 22, 595), (sx - 16, 560), (sx + 16, 560), (sx + 22, 595)],
                          fill=rgba("#46484e", 252), ink=ink, width=2, hatch_angle=45, hatch_spacing=5)
    # Unrolled Celestial Makimono Ledger Scroll of Life & Death across lower-middle foreground
    scroll = [(150, 715), (810, 715), (810, 935), (150, 935)]
    engraved_poly(d, scroll, fill=rgba("#efe2c2", 252), ink=ink, width=3, hatch_angle=0, hatch_spacing=14,
                  hatch_color=(160, 142, 110, 65))
    # Lacquered wooden scroll rollers with gold end-caps on left & right
    for rx in (128, 808):
        engraved_poly(d, [(rx, 695), (rx + 26, 695), (rx + 26, 955), (rx, 955)],
                      fill=rgba("#6e361c", 252), ink=ink, width=3, hatch_angle=88, hatch_spacing=5)
        engraved_ellipse(d, rx + 13, 695, 15, 10, fill=rgba("#dfb042", 252), ink=ink, width=2, hatch_angle=None)
        engraved_ellipse(d, rx + 13, 955, 15, 10, fill=rgba("#dfb042", 252), ink=ink, width=2, hatch_angle=None)
    # Ruled vertical ledger columns & calligraphic ink strokes + vermilion imperial seal on scroll
    for cx_col in range(215, 775, 56):
        d.line([(cx_col, 735), (cx_col, 915)], fill=rgba("#8c7656", 150), width=1)
        # Abstract vertical brush columns (celestial names)
        for row_y in range(752, 892, 24):
            d.line([(cx_col - 22, row_y), (cx_col - 8, row_y + 2)], fill=rgba("#282018", 215), width=3)
            d.line([(cx_col - 15, row_y - 3), (cx_col - 16, row_y + 12)], fill=rgba("#282018", 215), width=2)
    # Vermilion Taizan Fukun official seal square stamped on left of ledger
    d.rectangle([196, 845, 250, 899], fill=rgba("#b82c22", 225), outline=rgba("#881a14", 240), width=2)
    for k in range(3):
        d.line([(204 + k * 15, 853), (204 + k * 15, 891)], fill=rgba("#f4e8ce", 200), width=2)
        d.line([(204, 855 + k * 14), (242, 855 + k * 14)], fill=rgba("#f4e8ce", 200), width=2)
    return draw_ehon_border(img, ink="#181614", seal="#b82c22", accent="#2c425e")


# ===========================================================================
# Registry, Manifest Metadata, Adaptive WebP Encoder & Self-QA Gate
# ===========================================================================
PLATES = [
    # India & Tantric (13)
    ("india-ganesha",      "set-mantra",    render_india_ganesha,      "象头神（Gaṇeśa）帕哈里细密画与石雕图版",     "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-bodhi",        "set-mantra",    render_india_bodhi,        "菩提树（Bodhi vṛkṣa）金刚座佛教写本图版",    "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-brahma",       "set-mantra",    render_india_brahma,       "梵天（Brahmā）四面莲座写本图版",            "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-chakra-chart", "set-mantra",    render_india_chakra_chart, "脉轮图（Cakra）七轮中脉古卷图版",            "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-gandharva",    "set-mantra",    render_india_gandharva,    "乾达婆（Gandharva）维纳琴云纹细密画图版",    "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-ganges",       "set-mantra",    render_india_ganges,       "恒河（Gaṅgā）雪山河坛与莲灯版画图版",        "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-hanuman",      "set-mantra",    render_india_hanuman,      "哈奴曼（Hanumān）金杵与药山战旗图版",        "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-homa",         "set-mantra",    render_india_homa,         "火供（Homa）吠陀砖坛圣火版画图版",           "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-kalachakra",   "set-mantra",    render_india_kalachakra,   "时轮（Kālacakra）唐卡曼荼罗与十相自在图版",   "Batch 9 Archival Studio · Tibetan Thangka & Relief Plate"),
    ("india-kalasha",      "set-mantra",    render_india_kalasha,      "宝瓶（Kalaśa）锤铜满瓶与芒果叶图版",         "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-linga",        "set-mantra",    render_india_linga,        "林伽（Liṅga）神庙花岗岩圣座与油灯图版",       "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-naga",         "set-mantra",    render_india_naga,         "娜迦（Nāga）五首蛇王石雕浮雕图版",           "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    ("india-trishula",     "set-mantra",    render_india_trishula,     "三叉戟（Triśūla）精钢三叉与手鼓版画图版",     "Batch 9 Archival Studio · Pahari & Temple Relief Plate"),
    # Polynesia (7)
    ("poly-ahu",           "set-polynesia", render_poly_ahu,           "阿胡（Ahu）火山石祭坛与南十字星民族志铜版画", "Batch 9 Archival Studio · Ethnographic & Tapa Plate"),
    ("poly-hina",          "set-polynesia", render_poly_hina,          "希娜（Hina）新月榕树与树皮布木槌图版",       "Batch 9 Archival Studio · Ethnographic & Tapa Plate"),
    ("poly-kanaloa",       "set-polynesia", render_poly_kanaloa,       "卡纳洛阿（Kanaloa）深海章鱼与波纹树皮布图版", "Batch 9 Archival Studio · Ethnographic & Tapa Plate"),
    ("poly-kane",          "set-polynesia", render_poly_kane,          "卡内（Kāne）旭日山泉与芋叶树皮布图版",       "Batch 9 Archival Studio · Ethnographic & Tapa Plate"),
    ("poly-ku",            "set-polynesia", render_poly_ku,            "库（Kū）木雕提基战徽与玄武岩石锛铜版画",     "Batch 9 Archival Studio · Ethnographic & Tapa Plate"),
    ("poly-lono",          "set-polynesia", render_poly_lono,          "洛诺（Lono）马卡希基丰收旗杆树皮布图版",     "Batch 9 Archival Studio · Ethnographic & Tapa Plate"),
    ("poly-rongo",         "set-polynesia", render_poly_rongo,         "朗戈（Rongo）海螺号角与丰收芋叶树皮布图版",   "Batch 9 Archival Studio · Ethnographic & Tapa Plate"),
    # East Asia (6)
    ("ea-bishamonten",     "set-eastasia",  render_ea_bishamonten,     "毗沙门天（毘沙門天）宝塔与戟江户浮世绘版画", "Batch 9 Archival Studio · Edo Ukiyo-e Woodblock Plate"),
    ("ea-ebisu",           "set-eastasia",  render_ea_ebisu,           "惠比寿（恵比寿）竹竿红鲷与浮世绘怒涛图版",   "Batch 9 Archival Studio · Edo Ukiyo-e Woodblock Plate"),
    ("ea-hotei",           "set-eastasia",  render_ea_hotei,           "布袋（布袋）麻布宝囊垂柳江户水墨版画",       "Batch 9 Archival Studio · Edo Ukiyo-e Woodblock Plate"),
    ("ea-kusanagi",        "set-eastasia",  render_ea_kusanagi,        "草薙剑（草薙の剣）漆架秋芒江户木版画",       "Batch 9 Archival Studio · Edo Ukiyo-e Woodblock Plate"),
    ("ea-shikigami",       "set-eastasia",  render_ea_shikigami,       "式神（式神）和纸人形与晴明桔梗印木版画",     "Batch 9 Archival Studio · Edo Ukiyo-e Woodblock Plate"),
    ("ea-taizanfukun",     "set-eastasia",  render_ea_taizanfukun,     "泰山府君（泰山府君）生死簿天平北斗木版画",   "Batch 9 Archival Studio · Edo Ukiyo-e Woodblock Plate"),
]

def compute_dhash(gray_im):
    small = gray_im.resize((9, 8), Image.Resampling.LANCZOS)
    px = list(small.get_flattened_data() if hasattr(small, "get_flattened_data") else small.getdata())
    bits = 0
    for row in range(8):
        base = row * 9
        for col in range(8):
            bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
    return bits

def hamming64(a, b):
    return (a ^ b).bit_count()

def save_adaptive_webp(rgb_im, out_path, max_bytes=55 * 1024):
    """Save 480x640 WebP, stepping quality down from 84 if needed to guarantee <= 55 KB."""
    for q in (84, 80, 76, 72, 68, 62, 56, 50):
        rgb_im.save(out_path, format="WEBP", quality=q, method=6)
        sz = out_path.stat().st_size
        if sz <= max_bytes:
            return sz, q
    return out_path.stat().st_size, 50

def inspect_metrics(path):
    sz = path.stat().st_size
    with Image.open(path) as im:
        w, h = im.size
        g = im.convert("L")
        ent = g.entropy()
        std = ImageStat.Stat(g).stddev[0]
        edge = ImageStat.Stat(g.filter(ImageFilter.FIND_EDGES)).mean[0]
        hist = g.histogram()
        total = sum(hist) or 1
        def pct(q):
            acc = 0
            tgt = total * q
            for i, c in enumerate(hist):
                acc += c
                if acc >= tgt:
                    return i
            return 255
        spread = pct(0.95) - pct(0.05)
        dh = compute_dhash(g)
    return dict(w=w, h=h, bytes=sz, ent=ent, std=std, edge=edge, spread=spread, dhash=dh)

def make_contact_sheet(ids, out_path, cols=6, thumb_w=240, thumb_h=320):
    rows = math.ceil(len(ids) / cols)
    pad = 16
    label_h = 26
    cw = cols * (thumb_w + pad) + pad
    ch = rows * (thumb_h + label_h + pad) + pad
    sheet = Image.new("RGB", (cw, ch), (24, 22, 20))
    d = ImageDraw.Draw(sheet)
    for idx, cid in enumerate(ids):
        r, c = divmod(idx, cols)
        x = pad + c * (thumb_w + pad)
        y = pad + r * (thumb_h + label_h + pad)
        with Image.open(CARDS_DIR / f"{cid}.webp") as im:
            sheet.paste(im.resize((thumb_w, thumb_h), Image.Resampling.LANCZOS), (x, y))
        d.text((x + 4, y + thumb_h + 5), cid, fill=(235, 225, 205))
    sheet.save(out_path, format="PNG")

def main():
    CARDS_DIR.mkdir(parents=True, exist_ok=True)
    FIX_MANIFEST.parent.mkdir(parents=True, exist_ok=True)

    manifest_out = {}
    metrics = {}

    for cid, set_id, fn, title, artist in PLATES:
        im2x = fn()
        final = im2x.convert("RGB").resize((FINAL_W, FINAL_H), Image.Resampling.LANCZOS)
        out_path = CARDS_DIR / f"{cid}.webp"
        sz, q = save_adaptive_webp(final, out_path)
        m = inspect_metrics(out_path)
        m["q"] = q
        m["set"] = set_id
        metrics[cid] = m
        manifest_out[cid] = {
            "file": f"img/cards/{cid}.webp",
            "title": title,
            "license": "CC0 1.0 (Original archival museum-plate illustration)",
            "artist": artist,
            "page": "https://bing2572770813-cell.github.io/mysterygacha/sources.html",
            "thumb": f"img/thumbs/{cid}.webp",
            "v": 3,
        }
        print(f"  {cid:20s} {m['w']}x{m['h']} {m['bytes']/1024:5.1f}KB (q={q}) "
              f"ent={m['ent']:.2f} edge={m['edge']:.1f} std={m['std']:.1f} spread={m['spread']}")

    with open(FIX_MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest_out, f, ensure_ascii=False, indent=2)
        f.write("\n")

    # Full Self-QA Gate (size, dimensions, entropy, edge_density, stddev, spread, dHash vs all peers)
    failures = []
    for cid, m in metrics.items():
        if (m["w"], m["h"]) != (480, 640):
            failures.append(f"{cid}: dim {m['w']}x{m['h']} != 480x640")
        if m["bytes"] > 55 * 1024:
            failures.append(f"{cid}: {m['bytes']/1024:.1f}KB > 55KB")
        if m["ent"] < 4.4:
            failures.append(f"{cid}: entropy {m['ent']:.2f} < 4.4")
        if m["edge"] < 11.0:
            failures.append(f"{cid}: edge_density {m['edge']:.1f} < 11")
        if m["std"] < 38.0:
            failures.append(f"{cid}: stddev {m['std']:.1f} < 38")
        if m["spread"] < 90:
            failures.append(f"{cid}: spread {m['spread']} < 90")

    # Check dHash > 8 against all other batch-09 cards AND all existing peer cards in the 3 sets
    cards_json = ROOT / "data" / "cards.json"
    peer_dhashes = {}
    if cards_json.exists():
        all_cards = json.load(open(cards_json, encoding="utf-8"))["cards"]
        for c in all_cards:
            if c["set"] in ("set-mantra", "set-polynesia", "set-eastasia"):
                p = CARDS_DIR / f"{c['id']}.webp"
                if p.exists():
                    with Image.open(p) as im:
                        peer_dhashes[c["id"]] = (c["set"], compute_dhash(im.convert("L")))

    min_dist = 64
    min_pair = None
    for cid, m in metrics.items():
        for pid, (pset, pdh) in peer_dhashes.items():
            if pid == cid:
                continue
            # Check both within same set and across all 26 batch cards
            if pset == m["set"] or pid in metrics:
                dist = hamming64(m["dhash"], pdh)
                if dist < min_dist:
                    min_dist = dist
                    min_pair = (cid, pid, dist)
                if dist <= 8:
                    failures.append(f"dHash collision: {cid} <-> {pid} (dist={dist} <= 8)")

    # Render contact sheets for visual inspection
    all_ids = [p[0] for p in PLATES]
    make_contact_sheet(all_ids, Path("/tmp/batch-09-contact-sheet.png"), cols=6, thumb_w=240, thumb_h=320)
    make_contact_sheet(all_ids[:13], Path("/tmp/batch-09-india.png"), cols=5, thumb_w=260, thumb_h=346)
    make_contact_sheet(all_ids[13:20], Path("/tmp/batch-09-poly.png"), cols=4, thumb_w=280, thumb_h=373)
    make_contact_sheet(all_ids[20:], Path("/tmp/batch-09-ea.png"), cols=3, thumb_w=320, thumb_h=426)

    print(f"\nMin dHash distance across all peers: {min_dist} ({min_pair})")
    if failures:
        print("QA FAILURES:")
        for fl in failures:
            print("  FAIL:", fl)
        sys.exit(1)
    print("ALL 26 PLATES PASSED SELF-QA GATE!")

if __name__ == "__main__":
    main()



