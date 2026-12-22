#!/usr/bin/env python3
"""将 fonts/*.ttf 按卡池实际使用的码位裁剪并压缩为最小 woff2（产物放 fonts/sub/*.woff2）。

用法：
  python3 tools/fonts-to-woff2.py           # 重新裁剪、压缩并校验覆盖率
  python3 tools/fonts-to-woff2.py --verify  # 仅校验现有 fonts/sub/*.woff2 覆盖率（不改写）

依赖：fontTools + brotli。
优化策略：
- 覆盖 data/cards.json 中所有非 svg: 卡片 glyph 的全部 Unicode 码位（含多码位字形）
- 可变字体（含 fvar 表）先固化到默认轴（Regular），移除 fvar/gvar/HVAR/STAT/avar
- 去除冗余 hinting、多余 name 记录、垂直度量表（vhea/vmtx）、DSIG、gasp 与未使用 OpenType 布局特性
- 先写临时 TTF 再经 woff2.compress 启用 WOFF2 glyf/loca 变换，最大化压缩比
- 生成后重读全部 woff2 校验：0 缺失码位、0 多余码位
"""
import argparse
import json
import os
import sys
import tempfile
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.ttLib.woff2 import compress
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
FONTS_DIR = ROOT / "fonts"
SUB_DIR = FONTS_DIR / "sub"
CARDS_JSON = ROOT / "data" / "cards.json"


def collect_required_codepoints() -> set[int]:
    if not CARDS_JSON.exists():
        raise FileNotFoundError(
            f"缺少 {CARDS_JSON}，请先运行 node tools/build-pool.mjs 生成卡池数据"
        )
    data = json.loads(CARDS_JSON.read_text(encoding="utf-8"))
    cps: set[int] = set()
    for card in data.get("cards", []):
        g = card.get("glyph")
        if isinstance(g, str) and g and not g.startswith("svg:"):
            for ch in g:
                cps.add(ord(ch))
    return cps


def build_subset_woff2(src_ttf: Path, codepoints: set[int], dst_woff2: Path) -> tuple[int, int]:
    font = TTFont(str(src_ttf))
    if "fvar" in font:
        axes = {axis.axisTag: axis.defaultValue for axis in font["fvar"].axes}
        font = instancer.instantiateVariableFont(font, axes)

    cmap = font.getBestCmap() or {}
    keep = sorted(cp for cp in codepoints if cp in cmap)
    if not keep:
        return 0, 0

    options = subset.Options()
    options.hinting = False
    options.name_IDs = [1, 2]
    options.name_legacy = False
    options.layout_features = []
    options.notdef_outline = False
    options.recalc_bounds = True
    options.drop_tables += ["DSIG", "vhea", "vmtx", "gasp"]

    subsetter = subset.Subsetter(options=options)
    subsetter.populate(unicodes=keep)
    subsetter.subset(font)

    dst_woff2.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_ttf = Path(tmpdir) / f"{src_ttf.stem}.ttf"
        font.save(str(tmp_ttf))
        compress(str(tmp_ttf), str(dst_woff2))

    return len(keep), len(font.getGlyphOrder())


def verify_subsets(required: set[int]) -> tuple[bool, int]:
    if not SUB_DIR.is_dir():
        print(f"✖ 缺少目录：{SUB_DIR}", file=sys.stderr)
        return False, 0

    woff2_files = sorted(SUB_DIR.glob("*.woff2"))
    if not woff2_files:
        print(f"✖ {SUB_DIR} 下没有 .woff2 文件", file=sys.stderr)
        return False, 0

    covered: set[int] = set()
    total_bytes = 0
    for path in woff2_files:
        f = TTFont(str(path))
        cmap = set((f.getBestCmap() or {}).keys())
        covered |= cmap
        sz = path.stat().st_size
        total_bytes += sz
        print(
            f"  [verify] {path.name:42s} {len(cmap):3d} 码位 / {len(f.getGlyphOrder()):3d} 字形  {sz:6d} B ({sz/1024:4.1f} KB)"
        )

    missing = sorted(required - covered)
    extra = sorted(covered - required)
    print(
        f"校验结果：需要 {len(required)} 码位，已覆盖 {len(required - set(missing))} 码位，"
        f"缺失 {len(missing)}，多余 {len(extra)}，合计 {total_bytes} B ({total_bytes/1024:.1f} KB)"
    )
    if missing:
        sample = ", ".join(f"U+{cp:04X}" for cp in missing[:20])
        print(f"✖ 存在缺失码位：{sample}", file=sys.stderr)
        return False, total_bytes
    if extra:
        sample = ", ".join(f"U+{cp:04X}" for cp in extra[:20])
        print(f"✖ 存在多余码位：{sample}", file=sys.stderr)
        return False, total_bytes
    return True, total_bytes


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="裁剪并压缩卡池子集字体为最小 WOFF2")
    parser.add_argument("--verify", action="store_true", help="仅校验现有 fonts/sub/*.woff2，不重写")
    args = parser.parse_args(argv)

    required = collect_required_codepoints()
    print(f"卡池非 SVG 字形码位：{len(required)} 个")

    if args.verify:
        ok, _ = verify_subsets(required)
        return 0 if ok else 1

    ttf_sources = sorted(FONTS_DIR.glob("*.ttf"))
    if not ttf_sources:
        print(f"✖ {FONTS_DIR} 下没有源 .ttf 字体", file=sys.stderr)
        return 1

    before_sub = 0
    after_sub = 0
    for src in ttf_sources:
        dst = SUB_DIR / f"{src.stem}.woff2"
        old_size = dst.stat().st_size if dst.exists() else 0
        before_sub += old_size
        kept_cps, glyph_count = build_subset_woff2(src, required, dst)
        if kept_cps == 0:
            continue
        new_size = dst.stat().st_size
        after_sub += new_size
        delta = f"{(new_size - old_size) / old_size * 100:+.1f}%" if old_size else "new"
        print(
            f"  {dst.name:42s} {kept_cps:3d} 码位 / {glyph_count:3d} 字形  "
            f"{old_size:6d} B → {new_size:6d} B ({delta})"
        )

    # 清理遗留的中间 .ttf
    for leftover in sorted(SUB_DIR.glob("*.ttf")):
        os.remove(leftover)

    if before_sub:
        saved = before_sub - after_sub
        print(
            f"子集 WOFF2 合计：{before_sub} B ({before_sub/1024:.1f} KB) → "
            f"{after_sub} B ({after_sub/1024:.1f} KB)，"
            f"节省 {saved} B ({saved * 100 / before_sub:.1f}%)"
        )

    ok, _ = verify_subsets(required)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
