#!/usr/bin/env python3
"""M0' 盘点：把 Unicode 里与神秘学相关的符号区块全量导出为可用的卡池底表。

用法：
    python tools/build-symbol-inventory.py
    python tools/build-symbol-inventory.py --out data/unicode-inventory.json

输出：每个区块的码位、字符、Unicode 名称、通用类别，以及按传统/体系的人工标注。
只用标准库，无需 Pillow。字体覆盖数据见 FONT_COVERAGE（由 tools/check-font-coverage.py 实测填入）。
"""

import argparse
import json
import unicodedata
from pathlib import Path

# 区块 → (起, 止, 传统, 体系)
BLOCKS = {
    "alchemical": (0x1F700, 0x1F77F, "欧洲炼金术", "炼金符号"),
    "runic": (0x16A0, 0x16FF, "北欧", "卢恩字母"),
    "ogham": (0x1680, 0x169F, "凯尔特", "欧甘文"),
    "yijing": (0x4DC0, 0x4DFF, "中国", "易经六十四卦"),
    "taixuanjing": (0x1D300, 0x1D35F, "中国", "太玄经符号"),
    "misc_symbols": (0x2600, 0x26FF, "跨传统", "杂项符号"),
    "misc_arrows": (0x2B00, 0x2BFF, "跨传统", "杂项符号与箭头"),
    "geometric": (0x25A0, 0x25FF, "跨传统", "几何图形"),
    "playing_cards": (0x1F0A0, 0x1F0FF, "欧洲", "扑克牌"),
    "mahjong": (0x1F000, 0x1F02F, "中国", "麻将牌"),
    "domino": (0x1F030, 0x1F09F, "跨传统", "多米诺骨牌"),
    "egyptian": (0x13000, 0x1342F, "埃及", "圣书体"),
}

# 实测的字体覆盖（tools/check-font-coverage.py 输出，见报告表格）
FONT_COVERAGE = {
    "NotoSansSymbols-Regular.ttf": {"alchemical": "116/124", "misc_symbols": "135/256"},
    "NotoSansSymbols2-Regular.ttf": {
        "yijing": "64/64",
        "taixuanjing": "87/87",
        "geometric": "96/96",
        "misc_symbols": "121/256",
        "misc_arrows": "219/253",
    },
    "NotoSansRunic-Regular.ttf": {"runic": "89/89"},
}


def build():
    out = {"generatedBy": "tools/build-symbol-inventory.py", "blocks": {}, "summary": {}}
    total = 0
    for key, (start, end, tradition, system) in BLOCKS.items():
        rows = []
        for cp in range(start, end + 1):
            ch = chr(cp)
            if unicodedata.category(ch) == "Cn":  # 未分配
                continue
            rows.append({"cp": f"U+{cp:04X}", "char": ch, "name": unicodedata.name(ch, "?")})
        out["blocks"][key] = {
            "range": f"U+{start:04X}-U+{end:04X}",
            "tradition": tradition,
            "system": system,
            "count": len(rows),
            "items": rows,
        }
        out["summary"][key] = len(rows)
        total += len(rows)
    out["summary"]["total"] = total
    out["fontCoverage"] = FONT_COVERAGE
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="data/unicode-inventory.json")
    args = ap.parse_args()
    data = build()
    path = Path(args.out)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    for key, n in data["summary"].items():
        if key != "total":
            print(f"{key:15s} {n:5d}")
    print(f"{'total':15s} {data['summary']['total']:5d}")
    print(f"写入 {path}")


if __name__ == "__main__":
    main()
