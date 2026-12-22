/* 符印家族：按体系各自的书写传统生成几何图形，全部程序绘制、无外部素材。
   每个家族只借用该传统真实的构成方式（三段式符箓、圆盘与方位点、方柱框、结点树…），
   不编造符号含义。同一 id 永远得到同一枚符印。 */
(function (root) {
  'use strict';

  const S = 240,
    C = S / 2;

  function hash(text) {
    const s = String(text);
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code >= 128) {
        h = 0x811c9dc5;
        for (const ch of s.normalize('NFKC'))
          h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
        return h;
      }
      h = Math.imul(h ^ code, 0x01000193) >>> 0;
    }
    return h;
  }
  function rngFrom(seed) {
    let a = seed >>> 0 || 1;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const f = n => n.toFixed(1);
  const line = (x1, y1, x2, y2, w = 1, o = 0.75) =>
    `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" opacity="${o}"/>`;
  const circle = (cx, cy, r, w = 1, o = 0.7, fill = 'none') =>
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${fill}" stroke="currentColor" stroke-width="${w}" opacity="${o}"/>`;
  const dot = (cx, cy, r = 2.6, o = 0.8) =>
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="currentColor" opacity="${o}"/>`;
  const path = (d, w = 1.2, o = 0.8) =>
    `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" opacity="${o}"/>`;

  // 各家族静态底图常量：模块初始化时生成一次，避免每张卡重复拼接
  const SIGIL_RING = circle(C, C, 102, 1.2, 0.6);
  const SIGIL_TAIL = path(`M${C} 18 L${C - 9} 34 L${C + 9} 34 Z`, 1, 0.6) + dot(C, C, 3.4);

  const TAOFU_HEAD =
    line(C - 22, 30, C + 22, 30, 1.6, 0.8) +
    line(C - 29, 41, C + 29, 41, 1.6, 0.8) +
    line(C - 22, 52, C + 22, 52, 1.6, 0.8) +
    line(C, 64, C, 196, 1.5, 0.8);
  const TAOFU_HOOK = path(`M${C} 196 q-14 10 -6 20 q8 10 18 2`, 1.4, 0.75);

  const KNOT_R = 96;
  const KNOT_FRAME = path(
    `M${C} ${C - KNOT_R} L${C + KNOT_R} ${C} L${C} ${C + KNOT_R} L${C - KNOT_R} ${C} Z`,
    1.4,
    0.6,
  );
  const KNOT_DOTS = dot(C, C - KNOT_R, 3) + dot(C, C + KNOT_R, 3);

  const TAROT_FRAME =
    `<rect x="14" y="10" width="${S - 28}" height="${S - 20}" rx="8" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".6"/>` +
    `<rect x="22" y="18" width="${S - 44}" height="${S - 36}" rx="5" fill="none" stroke="currentColor" stroke-width="0.8" opacity=".35"/>`;
  const TAROT_TAIL =
    path(`M${C - 58} ${C + 62} q58 -34 116 0`, 1.2, 0.5) + circle(C, C, 12, 1, 0.7);

  const DISK_BASE = (() => {
    let s = circle(C, C, 100, 1.3, 0.6) + circle(C, C, 86, 0.9, 0.4);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      s += line(
        C + Math.cos(a) * 58,
        C + Math.sin(a) * 58,
        C + Math.cos(a) * 84,
        C + Math.sin(a) * 84,
        3,
        0.8,
      );
    }
    return s + dot(C, C, 11, 0.85) + dot(C, C, 4, 1);
  })();

  const CARTOUCHE_FRAME =
    `<rect x="78" y="18" width="84" height="188" rx="42" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".6"/>` +
    line(74, 212, 166, 212, 3, 0.7);

  const ALCHEMY_RING = circle(C, C, 74, 1.3, 0.65);
  const ALCHEMY_DOT = dot(C, C, 3.2);
  const ALCHEMY_SHAPES = [
    path(`M${C} ${C - 60} L${C + 52} ${C + 30} L${C - 52} ${C + 30} Z`, 1.2, 0.7),
    path(`M${C} ${C + 60} L${C + 52} ${C - 30} L${C - 52} ${C - 30} Z`, 1.2, 0.7),
    `<rect x="${f(C - 46)}" y="${f(C - 46)}" width="92" height="92" fill="none" stroke="currentColor" stroke-width="1.1" opacity=".55"/>`,
    line(C - 70, C, C + 70, C, 1.4, 0.6),
    line(C, C - 70, C, C + 70, 1.4, 0.6),
  ];

  const TREE_AXIS = line(C, 24, C, 216, 1.3, 0.65);
  const TREE_ROWS = [58, 104, 150, 196];
  const TREE_TAIL = circle(C, 24, 7, 1.1, 0.75) + dot(C, 216, 4);

  const LOTUS_CORE = circle(C, C, 34, 1.2, 0.65) + dot(C, C, 6, 0.85);
  const WEAVE_BORDERS = line(30, 34, 30, 206, 1, 0.3) + line(210, 34, 210, 206, 1, 0.3);

  const MASK_BASE =
    path(`M${C} 26 q56 10 56 74 q0 76 -56 114 q-56 -38 -56 -114 q0 -64 56 -74 Z`, 1.3, 0.65) +
    line(C, 40, C, 200, 0.8, 0.25) +
    path(`M${C - 34} 96 q10 -12 22 0`, 1.5, 0.75) +
    path(`M${C + 12} 96 q10 -12 22 0`, 1.5, 0.75);

  const OGHAM_STEM = line(C, 24, C, 216, 1.6, 0.8);
  const SEAL_SQUARE_FRAME = `<rect x="30" y="30" width="${S - 60}" height="${S - 60}" rx="6" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".65"/>`;

  /* 一、所罗门封印式：外环 + 内部折线符 + 结点 + 顶部小三角 */
  function sigil(rnd) {
    const n = 4 + Math.floor(rnd() * 3);
    let d = 'M';
    let dots = '';
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2,
        r = 30 + rnd() * 55;
      const x = C + Math.cos(a) * r,
        y = C + Math.sin(a) * r;
      if (i > 0) d += ' L';
      d += `${f(x)} ${f(y)}`;
      dots += dot(x, y, 2.6);
    }
    return SIGIL_RING + path(d, 1.4, 0.85) + dots + SIGIL_TAIL;
  }

  /* 二、道教符箓三段式：冠（叠横） + 腹（竖轴与侧笔） + 尾（钩） */
  function taofu(rnd) {
    let out = TAOFU_HEAD;
    const arms = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < arms; i++) {
      const y = 78 + i * (86 / arms),
        len = 26 + rnd() * 26,
        dir = i % 2 ? 1 : -1;
      out += path(
        `M${C} ${f(y)} q${f(dir * len * 0.6)} 6 ${f(dir * len)} ${f(10 + rnd() * 8)}`,
        1.2,
        0.7,
      );
    }
    out += TAOFU_HOOK;
    const boxes = 2 + Math.floor(rnd() * 2);
    const rx = f(C - 26);
    for (let i = 0; i < boxes; i++) {
      const y = 84 + i * 34;
      out += `<rect x="${rx}" y="${f(y)}" width="52" height="22" rx="4" fill="none" stroke="currentColor" stroke-width="1" opacity=".35"/>`;
    }
    return out;
  }

  /* 三、北欧结绳：菱形框内交织折线 */
  function knot(rnd) {
    let out = KNOT_FRAME;
    const r = KNOT_R;
    const passes = 3 + Math.floor(rnd() * 2);
    for (let i = 0; i < passes; i++) {
      const off = (i - (passes - 1) / 2) * 22;
      out += path(
        `M${f(C + off)} ${C - r + 12} q${f(-18 + rnd() * 36)} ${f(r * 0.55)} ${f(off * 0.4)} ${f(r * 1.1)}`,
        1.2,
        0.65,
      );
      out += path(
        `M${f(C - off)} ${C + r - 12} q${f(18 - rnd() * 36)} ${f(-r * 0.55)} ${f(-off * 0.4)} ${f(-r * 1.1)}`,
        1.2,
        0.5,
      );
    }
    return out + KNOT_DOTS;
  }

  /* 四、塔罗牌框：双线边框 + 点数 + 顶部弧光 */
  function tarot(rnd) {
    let out = TAROT_FRAME;
    const pips = 1 + Math.floor(rnd() * 6);
    for (let i = 0; i < pips; i++) {
      const a = -Math.PI / 2 + (i / pips) * Math.PI * 2;
      out += dot(C + Math.cos(a) * 34, C + Math.sin(a) * 34, 3.4, 0.75);
    }
    return out + TAROT_TAIL;
  }

  /* 五、中美洲历盘：同心环 + 四方位 + 横点数字 */
  function disk(rnd) {
    let out = DISK_BASE;
    const slots = 8 + Math.floor(rnd() * 5);
    for (let i = 0; i < slots; i++) {
      const a = (i / slots) * Math.PI * 2 + 0.2;
      const r = 68;
      const x = C + Math.cos(a) * r,
        y = C + Math.sin(a) * r;
      out += rnd() > 0.5 ? dot(x, y, 2.4) : line(x - 5, y, x + 5, y, 2.4, 0.75);
    }
    return out;
  }

  /* 六、埃及王名圈：立式椭圆框 + 基座 + 内部笔画 */
  function cartouche(rnd) {
    let out = CARTOUCHE_FRAME;
    const inner = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < inner; i++) {
      const y = 52 + i * 40;
      const kind = Math.floor(rnd() * 3);
      if (kind === 0) out += path(`M${C - 16} ${f(y)} q16 14 32 0`, 1.2, 0.7);
      else if (kind === 1) out += circle(C, y, 13, 1, 0.6) + dot(C, y, 3);
      else
        out += line(C, y - 10, C, y + 12, 1.4, 0.7) + line(C - 10, y + 4, C + 10, y + 4, 1.2, 0.6);
    }
    return out;
  }

  /* 七、炼金构图：基本几何按组合叠放 */
  function alchemy(rnd) {
    let out = ALCHEMY_RING;
    const picks = 1 + Math.floor(rnd() * 2);
    for (let i = 0; i < picks; i++)
      out += ALCHEMY_SHAPES[Math.floor(rnd() * ALCHEMY_SHAPES.length)];
    return out + ALCHEMY_DOT;
  }

  /* 八、生命树：中轴 + 三层结点 */
  function tree(rnd) {
    let out = TREE_AXIS;
    for (let i = 0; i < TREE_ROWS.length; i++) {
      const y = TREE_ROWS[i];
      const w = 26 + rnd() * 52;
      out +=
        line(C - w, y, C + w, y, 1.1, 0.55) +
        circle(C - w, y, 5, 1, 0.7) +
        circle(C + w, y, 5, 1, 0.7);
    }
    return out + TREE_TAIL;
  }

  /* 九、脉轮莲瓣：放射花瓣 */
  function lotus(rnd) {
    let out = LOTUS_CORE;
    const petals = 8 + Math.floor(rnd() * 5);
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      const x1 = C + ca * 36,
        y1 = C + sa * 36;
      const x2 = C + ca * 88,
        y2 = C + sa * 88;
      const mx = C + Math.cos(a + 0.22) * 66,
        my = C + Math.sin(a + 0.22) * 66;
      out += path(`M${f(x1)} ${f(y1)} Q${f(mx)} ${f(my)} ${f(x2)} ${f(y2)}`, 1.1, 0.55);
    }
    return out;
  }

  /* 十、织纹（凯尔特/斯拉夫/因纽特/波利尼西亚）：对称波浪 */
  function weave(rnd, variant = 0) {
    const phase = variant * 1.7;
    let out = '';
    const bands = 3 + Math.floor(rnd() * 3);
    const ampBase = 10 + ((variant * 7) % 13);
    for (let i = 0; i < bands; i++) {
      const y = 60 + i * (120 / bands);
      const amp = ampBase + rnd() * 12;
      out += path(
        `M34 ${f(y)} q${f(43)} ${f(-amp)} ${f(86)} 0 q${f(43 + Math.sin(phase + i) * 8)} ${f(amp)} ${f(86)} 0`,
        1.2,
        0.6,
      );
    }
    return out + WEAVE_BORDERS;
  }

  /* 十一、面具（非洲与加勒比）：对称五官 */
  function mask(rnd) {
    const mouth = 16 + rnd() * 14;
    return MASK_BASE + path(`M${C - mouth} 160 q${f(mouth)} 16 ${f(mouth * 2)} 0`, 1.4, 0.7);
  }

  /* 十二、欧甘刻痕：按字母定义绘制（右侧/左侧/贯穿/茎上），不是随机装饰。
     规则来自欧甘字母表传统：前五母音（右）、次五（左）、第三组（贯穿）、母音（茎上） */
  const OGHAM = {
    beith: [1, 'right'],
    luis: [2, 'right'],
    fearn: [3, 'right'],
    saille: [4, 'right'],
    nion: [5, 'right'],
    huath: [1, 'left'],
    duir: [2, 'left'],
    tinne: [3, 'left'],
    coll: [4, 'left'],
    muin: [5, 'left'],
    gort: [1, 'cross'],
    ngetal: [2, 'cross'],
    straif: [3, 'cross'],
    ruis: [4, 'cross'],
    ailm: [5, 'cross'],
    onn: [2, 'stem'],
    ur: [3, 'stem'],
    eadhadh: [4, 'stem'],
    iodhadh: [5, 'stem'],
    eabhadh: [1, 'stem'],
  };
  function ogham(rnd, card) {
    const key = String(card.id).replace('ogam-', '');
    const [n, side] = OGHAM[key] || [1, 'right'];
    let out = OGHAM_STEM;
    const step = Math.min(16, 150 / (n + 1));
    for (let i = 0; i < n; i++) {
      const y = C - ((n - 1) * step) / 2 + i * step;
      if (side === 'right') out += line(C, y, C + 30, y, 3, 0.85);
      else if (side === 'left') out += line(C - 30, y, C, y, 3, 0.85);
      else if (side === 'cross') out += line(C - 14, y, C + 14, y, 3, 0.85);
      else out += dot(C, y, 3.2, 0.9);
    }
    return out;
  }

  /* 十三、方印（东亚/两河）：方框 + 内格 + 竖笔 */
  function sealSquare(rnd) {
    let out = SEAL_SQUARE_FRAME;
    const rows = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < rows; i++) {
      const y = 62 + i * (112 / rows);
      out += line(52, y, 188, y, 1, 0.4);
      const segs = 1 + Math.floor(rnd() * 2);
      for (let k = 0; k < segs; k++)
        out += line(76 + k * 40 + rnd() * 10, y + 8, 76 + k * 40 + rnd() * 10, y + 34, 1.4, 0.6);
    }
    return out;
  }

  const FAMILIES = {
    七十二柱: sigil,
    道教符箓: taofu,
    北欧九界: knot,
    塔罗大阿卡纳: tarot,
    塔罗小阿卡纳: tarot,
    中美洲: disk,
    埃及圣书体: cartouche,
    炼金工序: alchemy,
    卡巴拉质点: tree,
    脉轮与种子字: lotus,
    欧甘字母: ogham,
    凯尔特神话: r => weave(r, 1),
    斯拉夫神话: r => weave(r, 2),
    因纽特: r => weave(r, 3),
    波利尼西亚: r => weave(r, 4),
    非洲与加勒比: mask,
    东亚信仰: sealSquare,
    美索不达米亚: sealSquare,
  };

  const BODY_CACHE = new Map();
  const SVG_CACHE = new Map();

  function render(card, opts = {}) {
    if (!card || !card.system) return null;
    const fn = FAMILIES[card.system];
    if (!fn) return null;
    const size = opts.size || S;
    const bodyKey = `${card.system}\0${card.id}`;
    const svgKey = `${bodyKey}\0${size}`;
    const hit = SVG_CACHE.get(svgKey);
    if (hit !== undefined) return hit;

    let body = BODY_CACHE.get(bodyKey);
    if (body === undefined) {
      body = fn(rngFrom(hash(card.id)), card);
      BODY_CACHE.set(bodyKey, body);
    }
    const svg = `<svg class="seal seal-${fn.name}" viewBox="0 0 ${S} ${S}" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`;
    SVG_CACHE.set(svgKey, svg);
    return svg;
  }

  root.MysticaGlyphs = { render, families: Object.keys(FAMILIES) };
})(typeof window !== 'undefined' ? window : globalThis);
