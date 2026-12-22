#!/usr/bin/env python3
"""把五支 OFL 字体裁剪成「卡池实际用到的码位」，产物放 fonts/sub/。

用法：python tools/subset-fonts.py
转换：python tools/fonts-to-woff2.py（把产物转成 woff2，运行时只加载 woff2）
依赖：fonttools（pip install fonttools）

只保留：
- 卡池里作为 glyph 出现的字符
- 每个字体自身的 cmap 交集
不保留 ASCII（UI 文本走系统中文字体）。
"""

import json
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "fonts"
OUT = FONTS / "sub"


def used_codepoints():
    data = json.loads((ROOT / "data" / "cards.json").read_text(encoding="utf-8"))
    cps = set()
    for card in data["cards"]:
        g = card["glyph"]
        if isinstance(g, str) and not g.startswith("svg:") and len(g) == 1:
            cps.add(ord(g))
    return cps


def subset_font(path, codepoints, out_path):
    font = TTFont(str(path))
    cmap = font.getBestCmap() or {}
    keep = sorted(cp for cp in codepoints if cp in cmap)
    if not keep:
        return 0, font
    options = subset.Options()
    options.name_IDs = ["*"]
    options.layout_features = ["*"]
    options.notdef_outline = True
    options.recalc_bounds = True
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=keep)
    subsetter.subset(font)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    font.save(str(out_path))
    return len(keep), font


def main():
    if not (ROOT / "data" / "cards.json").exists():
        print("先运行 node tools/build-pool.mjs 生成 data/cards.json")
        return 1
    cps = used_codepoints()
    print(f"卡池用到的码位：{len(cps)} 个")
    total_before = total_after = 0
    for path in sorted(FONTS.glob("*.ttf")):
        before = path.stat().st_size
        kept, _ = subset_font(path, cps, OUT / path.name)
        after = (OUT / path.name).stat().st_size if (OUT / path.name).exists() else before
        total_before += before
        total_after += after
        print(
            f"{path.name:34s} 覆盖 {kept:3d} 码位  {before / 1024:7.1f} KB → {after / 1024:6.1f} KB"
        )
    print(f"合计 {total_before / 1024:.0f} KB → {total_after / 1024:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
