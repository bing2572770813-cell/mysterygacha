"""旧版卡面档案级修复（Guild 0 / V5 + T4）：
扫描现有 img/cards/*.webp（严格排除 G2/G3/G4/G5/G8 负责全重绘的 35 张 ID），对以下三类退化进行无损质感修复：
  1. 刺眼纯白复印底（边缘 4px 平均亮度 > 238）：柔化正片叠底至暖档案棉纸 #f4ecd8，保留深色线条；
  2. 未裁切黑色博物馆边（边缘 4px 中亮度 < 18 的像素占比 > 75% 且可安全裁切）：自动裁净黑边；
  3. 严重灰雾低对比扫描（stddev < 35 或 p95-p05 < 90）：温和色阶/对比度修复（autocontrast + 暖纸微平衡），使 stddev >= 35。

修复产物以 quality=82, method=6 写回 img/cards/<id>.webp，
并将所有被修复 ID 附带 "v": 2 与清洗后无 HTML 的元数据登记到 tools/manifests/guild-0-restoration.json。
"""
import json
import os
import re
from PIL import Image, ImageEnhance, ImageOps, ImageStat

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
CARDS_DIR = os.path.join(ROOT, "img", "cards")
MANIFEST_PATH = os.path.join(CARDS_DIR, "manifest.json")
OUT_FRAGMENT = os.path.join(ROOT, "tools", "manifests", "guild-0-restoration.json")

# 严格排除 G2/G3/G4/G5/G8 负责全重绘的 35 张旧 ID（零文件重叠）
EXCLUDED_IDS = {
    "tao-zhongkui", "tao-hanzhongli", "tao-zaojun",
    "ea-susanoo", "ea-amaterasu", "ea-ebisu", "ea-oni", "ea-shichifukujin",
    "kab-binah", "kab-chesed", "kab-chokhmah", "kab-gevurah", "kab-hod",
    "kab-keter", "kab-malkuth", "kab-netzach", "kab-tiferet", "kab-yesod",
    "alch-fermentatio", "alch-mercury",
    "alloces", "marbas",
    "norse-fenrir", "norse-jormungandr", "norse-yggdrasil", "norse-valhalla",
    "norse-odin", "norse-freyr", "norse-baldr", "norse-loki", "norse-ratatoskr",
    "slav-alkonost",
    "afr-ogun",
    "meso-ahpuch", "meso-quetzalcoatl",
}

# 暖档案棉纸 #f4ecd8
PAPER_R, PAPER_G, PAPER_B = 244, 236, 216


def strip_html(val):
    if not isinstance(val, str):
        return val
    s = re.sub(r"<span[^>]*display\s*:\s*none[^>]*>[\s\S]*?</span>", "", val, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    return re.sub(r"\s+", " ", s).strip()


def border_stats(gray: Image.Image):
    w, h = gray.size
    b = 4
    strips = [
        gray.crop((0, 0, w, min(b, h))),
        gray.crop((0, max(0, h - b), w, h)),
        gray.crop((0, 0, min(b, w), h)),
        gray.crop((max(0, w - b), 0, w, h)),
    ]
    pixels = []
    for s in strips:
        pixels.extend(s.get_flattened_data() if hasattr(s, "get_flattened_data") else s.getdata())
    n = max(1, len(pixels))
    mean = sum(pixels) / n
    dark_frac = sum(1 for p in pixels if p < 18) / n
    return mean, dark_frac


def luminance_metrics(im: Image.Image):
    gray = im.convert("L")
    st = ImageStat.Stat(gray)
    std = st.stddev[0]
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

    p05, p95 = pct(0.05), pct(0.95)
    return std, p05, p95


def trim_black_border(im: Image.Image):
    gray = im.convert("L")
    w, h = gray.size
    px = gray.load()

    def is_dark_row(y):
        dark = sum(1 for x in range(w) if px[x, y] < 45)
        return dark / w >= 0.85

    def is_dark_col(x):
        dark = sum(1 for y in range(h) if px[x, y] < 45)
        return dark / h >= 0.85

    y0 = 0
    while y0 < h * 0.2 and is_dark_row(y0):
        y0 += 1
    y1 = h
    while y1 > h * 0.8 and is_dark_row(y1 - 1):
        y1 -= 1
    x0 = 0
    while x0 < w * 0.2 and is_dark_col(x0):
        x0 += 1
    x1 = w
    while x1 > w * 0.8 and is_dark_col(x1 - 1):
        x1 -= 1

    # 至少裁掉一边 4px 以上，且保留主体面积 >= 60%
    trimmed_any = (x0 >= 4) or (y0 >= 4) or (w - x1 >= 4) or (h - y1 >= 4)
    new_w, new_h = x1 - x0, y1 - y0
    if not trimmed_any or new_w < w * 0.6 or new_h < h * 0.6:
        return im, False
    return im.crop((x0, y0, x1, y1)), True


def multiply_warm_paper(im: Image.Image):
    r, g, b = im.split()
    r = r.point(lambda v: (v * PAPER_R) // 255)
    g = g.point(lambda v: (v * PAPER_G) // 255)
    b = b.point(lambda v: (v * PAPER_B) // 255)
    return Image.merge("RGB", (r, g, b))


def restore_low_contrast(im: Image.Image):
    # 在 YCbCr 空间仅对亮度通道 Y 做温和色阶拉伸，保持古画原有色相与饱和度，不产生偏色或过饱和
    y, cb, cr = im.convert("YCbCr").split()
    y_st = ImageOps.autocontrast(y, cutoff=1.5)
    # 与原亮度按 82/18 混合，避免极低对比度绢本古画被拉成生硬死黑/死白
    y_out = Image.blend(y, y_st, 0.82)
    out = Image.merge("YCbCr", (y_out, cb, cr)).convert("RGB")
    std, p05, p95 = luminance_metrics(out)
    if std < 36 or (p95 - p05) < 95:
        y_st2 = ImageOps.autocontrast(y, cutoff=2.0)
        out = Image.merge("YCbCr", (y_st2, cb, cr)).convert("RGB")
    return out


def main():
    with open(MANIFEST_PATH, encoding="utf-8") as f:
        manifest = json.load(f)

    restored_fragment = {}
    counts = {"white_bg": 0, "black_border": 0, "low_contrast": 0, "total": 0}

    for cid in sorted(manifest.keys()):
        if cid in EXCLUDED_IDS:
            continue
        src = os.path.join(CARDS_DIR, f"{cid}.webp")
        if not os.path.exists(src):
            continue

        with Image.open(src) as raw:
            im = raw.convert("RGB")

        gray = im.convert("L")
        b_mean, b_dark_frac = border_stats(gray)
        std, p05, p95 = luminance_metrics(im)

        actions = []

        # 1) 黑边裁切优先于亮度判定，防止黑边干扰后续统计
        if b_dark_frac > 0.75:
            cropped, did_crop = trim_black_border(im)
            if did_crop:
                im = cropped
                actions.append("black_border")
                counts["black_border"] += 1
                # 重算裁切后的统计
                gray = im.convert("L")
                b_mean, b_dark_frac = border_stats(gray)
                std, p05, p95 = luminance_metrics(im)

        # 2) 刺眼纯白底 → 柔化正片叠底至暖档案棉纸 #f4ecd8
        if b_mean > 238:
            im = multiply_warm_paper(im)
            actions.append("white_bg")
            counts["white_bg"] += 1
            std, p05, p95 = luminance_metrics(im)

        # 3) 严重低对比灰雾图 → 档案级色阶对比度修复
        if std < 35 or (p95 - p05) < 90:
            im = restore_low_contrast(im)
            actions.append("low_contrast")
            counts["low_contrast"] += 1

        if not actions:
            continue

        im.save(src, "WEBP", quality=82, method=6)
        entry = dict(manifest[cid])
        if "artist" in entry:
            entry["artist"] = strip_html(entry["artist"])
        if "title" in entry:
            entry["title"] = strip_html(entry["title"])
        entry["v"] = 2
        restored_fragment[cid] = entry
        counts["total"] += 1

    os.makedirs(os.path.dirname(OUT_FRAGMENT), exist_ok=True)
    with open(OUT_FRAGMENT, "w", encoding="utf-8") as f:
        json.dump(restored_fragment, f, ensure_ascii=False, indent=2)
        f.write("\n")

    print(
        f"✔ 旧版档案修复完成：共 {counts['total']} 张"
        f"（白底暖纸 {counts['white_bg']} · 黑边裁切 {counts['black_border']} · 低对比度恢复 {counts['low_contrast']}）"
    )
    print(f"✔ 已写入片段：{OUT_FRAGMENT}")


if __name__ == "__main__":
    main()
