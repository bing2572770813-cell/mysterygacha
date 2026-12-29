/* 符印家族：按体系各自的书写传统生成几何图形，全部程序绘制、无外部素材。
   每个家族只借用该传统真实的构成方式（三段式符箓、圆盘与方位点、方柱框、结点树…），
   不编造符号含义。同一 id 永远得到同一枚符印。
   几何笔触针对暖白雪花石膏与暗金双底面校准，全程继承 currentColor。 */
((root) => {
  const S = 240;
  const C = S / 2;
  const MAX_BODY_CACHE = 512;
  const MAX_SVG_CACHE = 512;
  const hasOwn = Object.prototype.hasOwnProperty;

  function safeStr(val, fallback = '') {
    if (val == null) return fallback;
    if (typeof val === 'string') return val;
    if (typeof val === 'symbol') return val.description || fallback;
    if (typeof val === 'number' || typeof val === 'boolean' || typeof val === 'bigint') return String(val);
    return fallback;
  }

  function hash(text) {
    const s = safeStr(text, 'default');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      const code = s.charCodeAt(i);
      if (code >= 128) {
        h = 0x811c9dc5;
        for (const ch of s.normalize('NFKC')) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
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

  const f = (n) => Number(n).toFixed(1);
  const line = (x1, y1, x2, y2, w = 1.2, o = 0.78) =>
    `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke-width="${w}" opacity="${o}"/>`;
  const circle = (cx, cy, r, w = 1.2, o = 0.72) =>
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" stroke-width="${w}" opacity="${o}"/>`;
  const dot = (cx, cy, r = 2.6, o = 0.85) =>
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="currentColor" stroke="none" opacity="${o}"/>`;
  const node = (cx, cy, r = 4.5, dr = 1.9, o = 0.82) =>
    circle(cx, cy, r, 0.9, +(o * 0.65).toFixed(2)) + dot(cx, cy, dr, o);
  const path = (d, w = 1.3, o = 0.82) => `<path d="${d}" stroke-width="${w}" opacity="${o}"/>`;
  const rect = (x, y, w, h, rx = 0, sw = 1.2, o = 0.7) =>
    `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${rx ? ` rx="${rx}"` : ''} stroke-width="${sw}" opacity="${o}"/>`;

  function ringTicks(r1, r2, count, w = 0.9, o = 0.45, offset = -Math.PI / 2) {
    let s = '';
    for (let i = 0; i < count; i++) {
      const a = offset + (i / count) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      s += line(C + ca * r1, C + sa * r1, C + ca * r2, C + sa * r2, w, o);
    }
    return s;
  }

  // 各家族静态底图常量：模块初始化时生成一次，避免每张卡重复拼接
  const SIGIL_RING = circle(C, C, 104, 1.5, 0.72) + circle(C, C, 96, 0.8, 0.36) + ringTicks(96, 104, 8, 0.9, 0.45);
  const SIGIL_TAIL = path(`M${C} 15 L${C - 8} 30 L${C + 8} 30 Z`, 1.15, 0.74) + node(C, C, 6.2, 2.8, 0.88);

  const TAOFU_HEAD =
    dot(C - 11, 20, 2.1, 0.72) +
    dot(C + 11, 20, 2.1, 0.72) +
    line(C - 22, 30, C + 22, 30, 1.7, 0.86) +
    line(C - 31, 41, C + 31, 41, 1.7, 0.88) +
    line(C - 22, 52, C + 22, 52, 1.5, 0.8) +
    line(C, 60, C, 194, 1.6, 0.86);
  const TAOFU_HOOK = path(`M${C} 194 q-15 11 -6 22 q9 10 20 1`, 1.5, 0.82) + dot(C + 14, 217, 2.0, 0.7);

  const KNOT_R = 96;
  const KNOT_IN = 85;
  const KNOT_FRAME =
    path(`M${C} ${C - KNOT_R} L${C + KNOT_R} ${C} L${C} ${C + KNOT_R} L${C - KNOT_R} ${C} Z`, 1.5, 0.74) +
    path(`M${C} ${C - KNOT_IN} L${C + KNOT_IN} ${C} L${C} ${C + KNOT_IN} L${C - KNOT_IN} ${C} Z`, 0.8, 0.36);
  const KNOT_DOTS =
    node(C, C - KNOT_R, 4.4, 2.1, 0.85) +
    node(C, C + KNOT_R, 4.4, 2.1, 0.85) +
    dot(C - KNOT_R, C, 2.4, 0.65) +
    dot(C + KNOT_R, C, 2.4, 0.65);

  const TAROT_FRAME =
    rect(16, 12, S - 32, S - 24, 9, 1.5, 0.72) +
    rect(24, 20, S - 48, S - 40, 5, 0.8, 0.38) +
    dot(32, 28, 2.1, 0.6) +
    dot(S - 32, 28, 2.1, 0.6) +
    dot(32, S - 28, 2.1, 0.6) +
    dot(S - 32, S - 28, 2.1, 0.6);
  const TAROT_TAIL =
    path(`M${C - 56} ${C + 62} q56 -32 112 0`, 1.25, 0.58) +
    path(`M${C - 42} ${C - 68} q42 18 84 0`, 0.9, 0.4) +
    circle(C, C, 14, 1.15, 0.72) +
    dot(C, C, 3.2, 0.86);

  const DISK_BASE = (() => {
    let s = circle(C, C, 102, 1.5, 0.74) + circle(C, C, 92, 0.85, 0.4) + circle(C, C, 52, 0.85, 0.38);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      s += line(C + ca * 56, C + sa * 56, C + ca * 86, C + sa * 86, 2.8, 0.84);
      const aL = a - 0.12;
      const aR = a + 0.12;
      s += line(
        C + Math.cos(aL) * 92,
        C + Math.sin(aL) * 92,
        C + Math.cos(aL) * 100,
        C + Math.sin(aL) * 100,
        0.85,
        0.45
      );
      s += line(
        C + Math.cos(aR) * 92,
        C + Math.sin(aR) * 92,
        C + Math.cos(aR) * 100,
        C + Math.sin(aR) * 100,
        0.85,
        0.45
      );
    }
    return s + circle(C, C, 14, 1.1, 0.75) + dot(C, C, 5.2, 0.9);
  })();

  const CARTOUCHE_FRAME =
    rect(76, 18, 88, 184, 44, 1.55, 0.76) +
    rect(83, 25, 74, 170, 37, 0.8, 0.38) +
    line(70, 210, 170, 210, 2.8, 0.82) +
    line(80, 216, 160, 216, 0.9, 0.42) +
    dot(70, 210, 2.4, 0.75) +
    dot(170, 210, 2.4, 0.75);

  const ALCHEMY_RING = circle(C, C, 96, 0.85, 0.38) + circle(C, C, 76, 1.45, 0.74) + ringTicks(76, 86, 4, 1.0, 0.52);
  const ALCHEMY_DOT = node(C, C, 6.0, 2.8, 0.88);
  const ALCHEMY_SHAPES = [
    path(`M${C} ${C - 62} L${C + 54} ${C + 31} L${C - 54} ${C + 31} Z`, 1.35, 0.78),
    path(`M${C} ${C + 62} L${C + 54} ${C - 31} L${C - 54} ${C - 31} Z`, 1.35, 0.78),
    rect(C - 46, C - 46, 92, 92, 2, 1.2, 0.65),
    line(C - 72, C, C + 72, C, 1.35, 0.68),
    line(C, C - 72, C, C + 72, 1.35, 0.68),
  ];

  const TREE_AXIS =
    line(C, 26, C, 214, 1.45, 0.76) +
    line(C - 56, 52, C - 56, 198, 0.75, 0.25) +
    line(C + 56, 52, C + 56, 198, 0.75, 0.25);
  const TREE_ROWS = [58, 102, 146, 190];
  const TREE_TAIL = node(C, 24, 7.5, 2.6, 0.86) + node(C, 216, 6.0, 3.0, 0.86);

  const LOTUS_CORE =
    circle(C, C, 96, 0.8, 0.34) + circle(C, C, 34, 1.35, 0.74) + circle(C, C, 24, 0.8, 0.42) + dot(C, C, 5.8, 0.9);
  const WEAVE_BORDERS =
    line(28, 32, 28, 208, 1.3, 0.48) +
    line(33, 38, 33, 202, 0.75, 0.28) +
    line(212, 32, 212, 208, 1.3, 0.48) +
    line(207, 38, 207, 202, 0.75, 0.28) +
    dot(28, 32, 2.2, 0.6) +
    dot(28, 208, 2.2, 0.6) +
    dot(212, 32, 2.2, 0.6) +
    dot(212, 208, 2.2, 0.6);

  const MASK_BASE =
    path(`M${C} 24 q58 10 58 76 q0 76 -58 116 q-58 -40 -58 -116 q0 -66 58 -76 Z`, 1.5, 0.76) +
    path(`M${C} 34 q49 9 49 66 q0 66 -49 102 q-49 -36 -49 -102 q0 -57 49 -66 Z`, 0.8, 0.35) +
    line(C, 42, C, 196, 0.85, 0.32) +
    path(`M${C - 35} 96 q11 -13 23 0`, 1.6, 0.82) +
    path(`M${C + 12} 96 q11 -13 23 0`, 1.6, 0.82) +
    dot(C - 23.5, 97, 2.4, 0.78) +
    dot(C + 23.5, 97, 2.4, 0.78) +
    node(C, 54, 4.5, 2.0, 0.74);

  const OGHAM_STEM =
    line(C, 22, C, 218, 1.8, 0.88) +
    path(`M${C - 5} 30 L${C} 20 L${C + 5} 30`, 1.1, 0.65) +
    path(`M${C - 5} 210 L${C} 220 L${C + 5} 210`, 1.1, 0.65) +
    line(C - 52, 28, C + 52, 28, 0.75, 0.28) +
    line(C - 52, 212, C + 52, 212, 0.75, 0.28);

  const SEAL_SQUARE_FRAME =
    rect(26, 26, S - 52, S - 52, 7, 1.7, 0.78) +
    rect(35, 35, S - 70, S - 70, 4, 0.85, 0.38) +
    dot(42, 42, 2.0, 0.55) +
    dot(S - 42, 42, 2.0, 0.55) +
    dot(42, S - 42, 2.0, 0.55) +
    dot(S - 42, S - 42, 2.0, 0.55);

  const FALLBACK_FRAME =
    circle(C, C, 98, 1.45, 0.72) +
    circle(C, C, 86, 0.8, 0.38) +
    ringTicks(86, 98, 8, 0.9, 0.46) +
    node(C, C, 7.5, 3.0, 0.88);

  /* 一、所罗门封印式：双环刻度 + 内部折线符 + 环结点 + 顶部三角 */
  function sigil(rnd) {
    const n = 4 + Math.floor(rnd() * 3);
    let d = 'M';
    let nodes = '';
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 28 + rnd() * 54;
      const x = C + Math.cos(a) * r;
      const y = C + Math.sin(a) * r;
      if (i > 0) d += ' L';
      d += `${f(x)} ${f(y)}`;
      nodes += node(x, y, 4.4, 2.2, 0.86);
    }
    return SIGIL_RING + path(d, 1.5, 0.88) + nodes + SIGIL_TAIL;
  }

  /* 二、道教符箓三段式：冠（叠横与双珠） + 腹（竖轴、侧笔与方格） + 尾（钩） */
  function taofu(rnd) {
    let out = TAOFU_HEAD;
    const arms = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < arms; i++) {
      const y = 76 + i * (86 / arms);
      const len = 26 + rnd() * 26;
      const dir = i % 2 ? 1 : -1;
      const dx = dir * len;
      const dy = 10 + rnd() * 8;
      out += path(`M${C} ${f(y)} q${f(dx * 0.6)} 6 ${f(dx)} ${f(dy)}`, 1.3, 0.76);
      out += dot(C + dx, y + dy, 1.8, 0.68);
    }
    out += TAOFU_HOOK;
    const boxes = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < boxes; i++) {
      const y = 84 + i * 34;
      out += rect(C - 26, y, 52, 22, 4, 1.0, 0.42);
    }
    return out;
  }

  /* 三、北欧结绳：双菱形框内交织折线 + 四方结点 */
  function knot(rnd) {
    let out = KNOT_FRAME;
    const r = KNOT_R;
    const passes = 3 + Math.floor(rnd() * 2);
    for (let i = 0; i < passes; i++) {
      const off = (i - (passes - 1) / 2) * 21;
      out += path(
        `M${f(C + off)} ${C - r + 14} q${f(-18 + rnd() * 36)} ${f(r * 0.55)} ${f(off * 0.4)} ${f(r * 1.08)}`,
        1.35,
        0.76
      );
      out += path(
        `M${f(C - off)} ${C + r - 14} q${f(18 - rnd() * 36)} ${f(-r * 0.55)} ${f(-off * 0.4)} ${f(-r * 1.08)}`,
        1.15,
        0.52
      );
    }
    return out + KNOT_DOTS;
  }

  /* 四、塔罗牌框：双线圆角边框 + 放射星点 + 上下弧光 */
  function tarot(rnd) {
    let out = TAROT_FRAME;
    const pips = 1 + Math.floor(rnd() * 6);
    for (let i = 0; i < pips; i++) {
      const a = -Math.PI / 2 + (i / pips) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      out += line(C + ca * 18, C + sa * 18, C + ca * 30, C + sa * 30, 0.85, 0.4);
      out += node(C + ca * 36, C + sa * 36, 4.6, 2.4, 0.82);
    }
    return out + TAROT_TAIL;
  }

  /* 五、中美洲历盘：同心环 + 四方位 + 切向横点数字 */
  function disk(rnd) {
    let out = DISK_BASE;
    const slots = 8 + Math.floor(rnd() * 5);
    for (let i = 0; i < slots; i++) {
      const a = (i / slots) * Math.PI * 2 + 0.2;
      const r = 68;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = C + ca * r;
      const y = C + sa * r;
      if (rnd() > 0.5) {
        out += dot(x, y, 2.6, 0.82);
      } else {
        const tx = -sa * 5.2;
        const ty = ca * 5.2;
        out += line(x - tx, y - ty, x + tx, y + ty, 2.3, 0.78);
      }
    }
    return out;
  }

  /* 六、埃及王名圈：双线立式椭圆框 + 绳结基座 + 内部笔画 */
  function cartouche(rnd) {
    let out = CARTOUCHE_FRAME;
    const inner = 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < inner; i++) {
      const y = 56 + i * 40;
      const kind = Math.floor(rnd() * 3);
      if (kind === 0) out += path(`M${C - 17} ${f(y)} q17 15 34 0`, 1.35, 0.78);
      else if (kind === 1) out += circle(C, y, 13, 1.15, 0.7) + dot(C, y, 3.2, 0.86);
      else out += line(C, y - 11, C, y + 13, 1.45, 0.78) + line(C - 11, y + 3, C + 11, y + 3, 1.25, 0.7);
    }
    return out;
  }

  /* 七、炼金构图：双环刻度 + 基本几何按组合叠放 */
  function alchemy(rnd) {
    let out = ALCHEMY_RING;
    const picks = 1 + Math.floor(rnd() * 2);
    for (let i = 0; i < picks; i++) out += ALCHEMY_SHAPES[Math.floor(rnd() * ALCHEMY_SHAPES.length)];
    return out + ALCHEMY_DOT;
  }

  /* 八、生命树：三柱中轴 + 四层环结点 */
  function tree(rnd) {
    let out = TREE_AXIS;
    for (let i = 0; i < TREE_ROWS.length; i++) {
      const y = TREE_ROWS[i];
      const w = 26 + rnd() * 50;
      out += line(C - w, y, C + w, y, 1.15, 0.6) + node(C - w, y, 5.2, 2.1, 0.82) + node(C + w, y, 5.2, 2.1, 0.82);
    }
    return out + TREE_TAIL;
  }

  /* 九、脉轮莲瓣：对称双弧尖瓣 + 内外光环 */
  function lotus(rnd) {
    let out = LOTUS_CORE;
    const petals = 8 + Math.floor(rnd() * 5);
    const halfSpread = Math.min(0.26, (Math.PI / petals) * 0.78);
    for (let i = 0; i < petals; i++) {
      const a = -Math.PI / 2 + (i / petals) * Math.PI * 2;
      const x1 = C + Math.cos(a) * 35;
      const y1 = C + Math.sin(a) * 35;
      const x2 = C + Math.cos(a) * 89;
      const y2 = C + Math.sin(a) * 89;
      const lx = C + Math.cos(a - halfSpread) * 64;
      const ly = C + Math.sin(a - halfSpread) * 64;
      const rx = C + Math.cos(a + halfSpread) * 64;
      const ry = C + Math.sin(a + halfSpread) * 64;
      out += path(
        `M${f(x1)} ${f(y1)} Q${f(lx)} ${f(ly)} ${f(x2)} ${f(y2)} Q${f(rx)} ${f(ry)} ${f(x1)} ${f(y1)}`,
        1.15,
        0.64
      );
    }
    return out;
  }

  /* 十、织纹（凯尔特/斯拉夫/因纽特/波利尼西亚）：双边经纬框 + 双相位对称波浪 */
  function weave(rnd, variant = 0) {
    const phase = variant * 1.7;
    let out = '';
    const bands = 3 + Math.floor(rnd() * 3);
    const ampBase = 10 + ((variant * 7) % 13);
    for (let i = 0; i < bands; i++) {
      const y = 60 + i * (120 / bands);
      const amp = ampBase + rnd() * 11;
      const shift = Math.sin(phase + i) * 7;
      out += path(`M36 ${f(y)} q42 ${f(-amp)} 84 0 q${f(42 + shift)} ${f(amp)} 84 0`, 1.35, 0.74);
      out += path(`M36 ${f(y)} q42 ${f(amp * 0.55)} 84 0 q${f(42 - shift)} ${f(-amp * 0.55)} 84 0`, 0.8, 0.36);
    }
    return out + WEAVE_BORDERS;
  }

  /* 十一、面具（非洲与加勒比）：双廓面形 + 对称五官 */
  function mask(rnd) {
    const mouth = 16 + rnd() * 14;
    return (
      MASK_BASE + path(`M${f(C - mouth)} 158 q${f(mouth)} 16 ${f(mouth * 2)} 0`, 1.5, 0.8) + dot(C, 178, 2.2, 0.65)
    );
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
    const key = safeStr(card?.id).replace(/^ogam-/, '');
    const [n, side] = hasOwn.call(OGHAM, key) ? OGHAM[key] : [1, 'right'];
    let out = OGHAM_STEM;
    const step = Math.min(16, 146 / (n + 1));
    for (let i = 0; i < n; i++) {
      const y = C - ((n - 1) * step) / 2 + i * step;
      if (side === 'right') out += line(C, y, C + 32, y, 2.9, 0.88);
      else if (side === 'left') out += line(C - 32, y, C, y, 2.9, 0.88);
      else if (side === 'cross') out += line(C - 16, y, C + 16, y, 2.9, 0.88);
      else out += node(C, y, 5.2, 2.6, 0.9);
    }
    return out;
  }

  /* 十三、方印（东亚/两河）：双层方框 + 内格 + 竖笔 */
  function sealSquare(rnd) {
    let out = SEAL_SQUARE_FRAME;
    const rows = 2 + Math.floor(rnd() * 3);
    for (let i = 0; i < rows; i++) {
      const y = 60 + i * (112 / rows);
      out += line(50, y, 190, y, 1.0, 0.44);
      const segs = 1 + Math.floor(rnd() * 2);
      for (let k = 0; k < segs; k++) {
        const x = 74 + k * 42 + rnd() * 10;
        out += line(x, y + 8, x, y + 32, 1.55, 0.74);
      }
    }
    return out;
  }

  /* 十四、兜底几何纹章：面对未知/空/非法输入时，安全返回确定性的星盘几何印记 */
  function fallback(rnd) {
    const sides = 4 + Math.floor(rnd() * 4);
    const rot = -Math.PI / 2 + rnd() * (Math.PI / sides);
    let poly = 'M';
    let nodes = '';
    for (let i = 0; i < sides; i++) {
      const a = rot + (i / sides) * Math.PI * 2;
      const x = C + Math.cos(a) * 62;
      const y = C + Math.sin(a) * 62;
      if (i > 0) poly += ' L';
      poly += `${f(x)} ${f(y)}`;
      nodes += dot(x, y, 2.5, 0.8);
    }
    poly += ' Z';
    return FALLBACK_FRAME + path(poly, 1.35, 0.78) + nodes;
  }

  const FAMILIES = {
    七十二柱: { name: 'sigil', fn: sigil },
    道教符箓: { name: 'taofu', fn: taofu },
    北欧九界: { name: 'knot', fn: knot },
    塔罗大阿卡纳: { name: 'tarot', fn: tarot },
    塔罗小阿卡纳: { name: 'tarot', fn: tarot },
    中美洲: { name: 'disk', fn: disk },
    埃及圣书体: { name: 'cartouche', fn: cartouche },
    炼金工序: { name: 'alchemy', fn: alchemy },
    卡巴拉质点: { name: 'tree', fn: tree },
    脉轮与种子字: { name: 'lotus', fn: lotus },
    欧甘字母: { name: 'ogham', fn: ogham },
    凯尔特神话: { name: 'weave', fn: (r) => weave(r, 1) },
    斯拉夫神话: { name: 'weave', fn: (r) => weave(r, 2) },
    因纽特: { name: 'weave', fn: (r) => weave(r, 3) },
    波利尼西亚: { name: 'weave', fn: (r) => weave(r, 4) },
    非洲与加勒比: { name: 'mask', fn: mask },
    东亚信仰: { name: 'sealSquare', fn: sealSquare },
    美索不达米亚: { name: 'sealSquare', fn: sealSquare },
  };
  const FALLBACK_SPEC = { name: 'fallback', fn: fallback };

  const BODY_CACHE = new Map();
  const SVG_CACHE = new Map();
  let cacheHits = 0;
  let cacheMisses = 0;

  function lruGet(cache, key) {
    if (!cache.has(key)) return undefined;
    const val = cache.get(key);
    cache.delete(key);
    cache.set(key, val);
    return val;
  }

  function lruSet(cache, key, val, limit) {
    if (cache.has(key)) cache.delete(key);
    else if (cache.size >= limit) cache.delete(cache.keys().next().value);
    cache.set(key, val);
  }

  function normalizeSize(opts) {
    if (!opts || typeof opts !== 'object') return S;
    const n = Number(opts.size);
    if (!Number.isFinite(n) || n <= 0) return S;
    return Math.min(4096, Math.round(n * 100) / 100);
  }

  function resolveInput(card) {
    if (typeof card === 'string') {
      const trimmed = card.trim();
      if (trimmed && hasOwn.call(FAMILIES, trimmed)) {
        return { system: trimmed, id: trimmed, spec: FAMILIES[trimmed], cardObj: { id: trimmed, system: trimmed } };
      }
      return {
        system: '__fallback__',
        id: trimmed || 'fallback',
        spec: FALLBACK_SPEC,
        cardObj: { id: trimmed || 'fallback', system: '' },
      };
    }
    if (card && typeof card === 'object') {
      const sys = safeStr(card.system).trim();
      const rawId = safeStr(card.id).trim();
      if (sys && hasOwn.call(FAMILIES, sys)) {
        const id = rawId || sys;
        return { system: sys, id, spec: FAMILIES[sys], cardObj: rawId ? card : { id, system: sys } };
      }
      const id = rawId || sys || 'fallback';
      return { system: '__fallback__', id, spec: FALLBACK_SPEC, cardObj: { id, system: sys } };
    }
    const id = safeStr(card, 'fallback').trim() || 'fallback';
    return { system: '__fallback__', id, spec: FALLBACK_SPEC, cardObj: { id, system: '' } };
  }

  function render(card, opts = {}) {
    const { system, id, spec, cardObj } = resolveInput(card);
    const size = normalizeSize(opts);
    const bodyKey = `${system}\0${id}`;
    const svgKey = `${bodyKey}\0${size}`;

    const hit = lruGet(SVG_CACHE, svgKey);
    if (hit !== undefined) {
      cacheHits++;
      return hit;
    }
    cacheMisses++;

    let body = lruGet(BODY_CACHE, bodyKey);
    if (body === undefined) {
      body = spec.fn(rngFrom(hash(id)), cardObj);
      lruSet(BODY_CACHE, bodyKey, body, MAX_BODY_CACHE);
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" class="seal seal-${spec.name}" viewBox="0 0 ${S} ${S}" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
    lruSet(SVG_CACHE, svgKey, svg, MAX_SVG_CACHE);
    return svg;
  }

  function clearCache() {
    BODY_CACHE.clear();
    SVG_CACHE.clear();
    cacheHits = 0;
    cacheMisses = 0;
  }

  function cacheStats() {
    return {
      hits: cacheHits,
      misses: cacheMisses,
      size: SVG_CACHE.size,
      bodySize: BODY_CACHE.size,
      maxSize: MAX_SVG_CACHE,
    };
  }

  root.MysticaGlyphs = {
    render,
    families: Object.keys(FAMILIES),
    clearCache,
    cacheStats,
  };
})(typeof window !== 'undefined' ? window : globalThis);
