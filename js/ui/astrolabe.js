/* 星图 · 共时秘境（按需懒加载模块）：
   1. 天球星图：800 枚古文明符号的交互式星盘画布与跨文明共时连线；
   2. 三仪织梦：任选三枚符号编织跨时代神话残章与星谕；
   3. 秘典残页：五道古符密文封印与古符转译器。
   纯前端、零外部依赖，严格遵守静音与减弱动效偏好。 */

const ASTRO_STORE = 'mystica-astrolabe-1';

const PLANETS = [
  { key: '太阳', sym: '☉', label: '太阳 ☉', freq: 528, lore: '王权、灼明与万物中心之火' },
  { key: '月亮', sym: '☽', label: '月亮 ☽', freq: 440, lore: '潮汐、梦境与银白隐秘之镜' },
  { key: '水星', sym: '☿', label: '水星 ☿', freq: 587.3, lore: '信使、文字与界限间的流银' },
  { key: '金星', sym: '♀', label: '金星 ♀', freq: 493.9, lore: '爱欲、美感与晨昏的铜光' },
  { key: '火星', sym: '♂', label: '火星 ♂', freq: 392, lore: '锋刃、誓约与淬火赤铁' },
  { key: '木星', sym: '♃', label: '木星 ♃', freq: 349.2, lore: '法度、雷霆与辽阔苍穹' },
  { key: '土星', sym: '♄', label: '土星 ♄', freq: 293.7, lore: '时间、边界与沉重铅印' },
];

const ELEMENTS = [
  { key: '火', sym: '🜂', label: '火 🜂', color: '#f59e56', freq: 523.3 },
  { key: '水', sym: '🜄', label: '水 🜄', color: '#6ec5ff', freq: 392.0 },
  { key: '土', sym: '🜃', label: '土 🜃', color: '#c8a96e', freq: 329.6 },
  { key: '风', sym: '🜁', label: '风 🜁', color: '#b7a6ff', freq: 587.3 },
  { key: '木', sym: '木', label: '木', color: '#7ad69c', freq: 440.0 },
  { key: '金', sym: '金', label: '金', color: '#f7d97e', freq: 659.3 },
];

const METALS = ['金', '银', '铁', '铜', '铅', '锡', '水银'];
const NUMBERS = ['1', '3', '4', '7', '8', '9', '12'];
const COLORS = ['金', '赤', '白', '黑', '青', '紫'];

const TIER_COLORS = {
  N: '#b7b0a0',
  R: '#72b4ff',
  SR: '#c094ff',
  SSR: '#f6cb67',
  UR: '#ff8cc6',
};

const TIER_RADIUS = { N: 2.0, R: 2.5, SR: 3.1, SSR: 3.9, UR: 4.9 };

const SET_SHORT = {
  'set-hexagrams': '六十四卦',
  'set-taoist': '道教符箓',
  'set-tarot': '塔罗',
  'set-goetia': '七十二柱',
  'set-kabbalah': '卡巴拉',
  'set-alchemy': '炼金术',
  'set-metals': '七金属',
  'set-runes': '卢恩',
  'set-norse': '北欧九界',
  'set-ogham': '欧甘',
  'set-celtic': '凯尔特',
  'set-egypt': '古埃及',
  'set-mesopotamia': '美索不达米亚',
  'set-slavic': '斯拉夫',
  'set-mantra': '印度密教',
  'set-eastasia': '东亚信仰',
  'set-mesoamerica': '中美洲',
  'set-polynesia': '波利尼西亚',
  'set-inuit': '因纽特',
  'set-africa': '非洲加勒比',
  'set-misc': '散见',
};

/* 秘典残页：五道真实锚定在 800 枚卡池中的跨文明密文封印 */
export const CIPHER_SEALS = [
  {
    id: 'seal-1',
    roman: 'Ⅰ',
    title: '第一印 · 灼明之冠',
    cipher: '𓇳 ☉ 🜂 Ⅰ',
    riddle: '「光照到的地方，都算它的领土。」寻那古埃及圣书体中属火、应太阳、铸黄金、居首数 1 的至高圆盘。',
    hint: '体系：埃及圣书体 · 稀有度 UR · 名称含「太阳」或原文 Aten',
    targetId: 'egypt-aten',
    accept: ['egypt-aten', '太阳圆盘', 'aten'],
    stanza: '第一残章启封：当尼罗河的烈日垂下无数托举生命之手，同一道光也在美索不达米亚的青铜盘与塔罗金冠间往复折射。光从未分属任何帝国，它只是借不同民族的瞳孔凝视大地。',
  },
  {
    id: 'seal-2',
    roman: 'Ⅱ',
    title: '第二印 · 六龙之首',
    cipher: '䷀ ♀ 金 Ⅰ',
    riddle: '「潜龙勿用，终见群龙无首。」寻那先秦六十四卦第一卦，以纯阳六画贯通天地，应金元素与金星之白光。',
    hint: '体系：易经六十四卦 · 第 1 卦 · 单字卦名',
    targetId: 'gua-01',
    accept: ['gua-01', '乾', '乾卦', 'qian'],
    stanza: '第二残章启封：六道不折之阳爻如天阶层叠。东方的先哲以「乾」记下无形之健行，遥远的西方炼金士则在同一刻把「一」刻作万物的第一质料——原初之力永远以最简的笔画现身。',
  },
  {
    id: 'seal-3',
    roman: 'Ⅲ',
    title: '第三印 · 流动金环',
    cipher: 'ᚠ 🜂 金 Ⅰ',
    riddle: '「牛群不停蹄，金环亦须易手。」寻那北欧老弗萨克卢恩首符，双斜枝如牛角昂扬，属火、色金、数为 1。',
    hint: '体系：老弗萨克 · 第 1 符文 · 名称「菲胡」或原文 Fehu',
    targetId: 'rune-fehu',
    accept: ['rune-fehu', '菲胡', 'fehu'],
    stanza: '第三残章启封：北方寒原上的游牧火种与古中原的潜龙竟同占「一」之秘数。真正的丰饶从不在铁匣里生锈，而在流动、馈赠与交换的火光中生生不息。',
  },
  {
    id: 'seal-4',
    roman: 'Ⅳ',
    title: '第四印 · 紫曜秘匣',
    cipher: '⛧ ♀ 🜄 29',
    riddle: '「秘密交给他，比锁起来安全。」寻那所罗门七十二柱第二十九位大公，属水、应金星、披紫辉，通晓过去与未来之隐秘。',
    hint: '体系：七十二柱 · 编号 29 · 稀有度 UR · 名称「阿斯塔罗特」或 Astaroth',
    targetId: 'goetia-astaroth',
    accept: ['goetia-astaroth', '阿斯塔罗特', 'astaroth'],
    stanza: '第四残章启封：从巴比伦的伊什塔尔到所罗门铜瓶中的大公，金星之名跨越三千年而变形不灭。凡被封存的秘密，终会沿着星辰的轨道寻到新的守门人。',
  },
  {
    id: 'seal-5',
    roman: 'Ⅴ',
    title: '第五印 · 载星之笔',
    cipher: '✦ 🜁 筆 墨',
    riddle: '「笔墨既成，星辰循书。」寻那玛雅与阿兹特克中美洲体系中的创世司书之神，属风、稀有度 UR，执掌历法与圣书。',
    hint: '体系：中美洲 · 稀有度 UR · 名称「伊察姆纳」或 Itzamná',
    targetId: 'meso-itzamna',
    accept: ['meso-itzamna', '伊察姆纳', 'itzamna', 'itzamná'],
    stanza: '第五残章启封 · 秘典终章：所有文明的符号原是同一部失落天书的八百枚碎页。当你以目光将它们重新缝合，沉睡的启明金环便在天穹苏醒——你已是这座星图仪的守望者。',
  },
];

const NUM_ARCHETYPES = {
  1: { name: '太一 · 本源', desc: '万象归于孤点，意味着开端、意志与无可替代的决断。' },
  2: { name: '两仪 · 镜照', desc: '对立与共生并存，真相往往藏在双面映照的缝隙之中。' },
  3: { name: '三才 · 创生', desc: '天地人三极成阵，静止的张力将在此刻化作破局的新生。' },
  4: { name: '四象 · 奠基', desc: '四方柱石落定，秩序、耐性与深沉的根基正在成形。' },
  5: { name: '五行 · 流变', desc: '旧轨松动而新风将至，变动本身便是命运递出的钥匙。' },
  6: { name: '六合 · 谐鸣', desc: '不同声部达成隐秘和弦，宜修补、契合与温柔守望。' },
  7: { name: '七曜 · 启悟', desc: '神秘之数降临，帷幕之后有超越表象的深层信号。' },
  8: { name: '八卦 · 循环', desc: '因果回环相扣，过往埋下的伏笔正沿着轨道归来。' },
  9: { name: '九宫 · 圆满', desc: '一轮大周期行至高处，告别冗余方能迎接下一次跃迁。' },
};

function isFilled(v) {
  return v != null && String(v).trim() !== '' && String(v).trim() !== '—';
}

function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[m]));
}

/* ── 纯逻辑引擎（可供单测直接调用） ── */

const PLANET_SYM = new Map(PLANETS.map(p => [p.key, p.sym]));
const SYNC_INDEX_CACHE = new WeakMap();
const GLYPH_INDEX_CACHE = new WeakMap();

function getSyncIndex(allCards) {
  let idx = SYNC_INDEX_CACHE.get(allCards);
  if (idx) return idx;
  const byId = new Map();
  const byPlanet = new Map();
  const byMetal = new Map();
  const byNumber = new Map();
  const byElement = new Map();
  const byColor = new Map();
  const byDirection = new Map();
  const push = (map, key, card) => {
    let arr = map.get(key);
    if (!arr) { arr = []; map.set(key, arr); }
    arr.push(card);
  };
  for (let i = 0; i < allCards.length; i++) {
    const c = allCards[i];
    if (!c || !c.id) continue;
    byId.set(c.id, c);
    if (isFilled(c.planet)) push(byPlanet, c.planet, c);
    if (isFilled(c.metal)) push(byMetal, c.metal, c);
    if (isFilled(c.number) && /^\d+$/.test(String(c.number))) push(byNumber, c.number, c);
    if (isFilled(c.element)) push(byElement, c.element, c);
    if (isFilled(c.color)) push(byColor, c.color, c);
    if (isFilled(c.direction)) push(byDirection, c.direction, c);
  }
  idx = { byId, byPlanet, byMetal, byNumber, byElement, byColor, byDirection };
  SYNC_INDEX_CACHE.set(allCards, idx);
  return idx;
}

/**
 * 为全部卡片计算跨文明共时连线（优先不同文明/体系间的深层共振）。
 * 使用 WeakMap 缓存倒排索引，仅对共享属性的候选卡打分，输出与全量扫描完全一致。
 */
export function computeSynchronicities(card, allCards, { limit = 10, crossOnly = true } = {}) {
  if (!card || !Array.isArray(allCards)) return [];
  const idx = getSyncIndex(allCards);
  const relatedArr = Array.isArray(card.related) ? card.related : [];
  const relatedSet = relatedArr.length ? new Set(relatedArr) : null;

  const hasPlanet = isFilled(card.planet);
  const hasMetal = isFilled(card.metal);
  const hasNumber = isFilled(card.number) && /^\d+$/.test(String(card.number));
  const hasElement = isFilled(card.element);
  const hasColor = isFilled(card.color);
  const hasDirection = isFilled(card.direction);
  const planetReason = hasPlanet
    ? `同属${card.planet}${PLANET_SYM.has(card.planet) ? ' ' + PLANET_SYM.get(card.planet) : ''}`
    : '';

  const candidates = new Set();
  if (relatedSet) {
    for (const rid of relatedSet) {
      const target = idx.byId.get(rid);
      if (target) candidates.add(target);
    }
  }
  if (hasPlanet) { const a = idx.byPlanet.get(card.planet); if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]); }
  if (hasMetal) { const a = idx.byMetal.get(card.metal); if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]); }
  if (hasNumber) { const a = idx.byNumber.get(card.number); if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]); }
  if (hasElement) { const a = idx.byElement.get(card.element); if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]); }
  if (hasColor) { const a = idx.byColor.get(card.color); if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]); }
  if (hasDirection) { const a = idx.byDirection.get(card.direction); if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]); }

  const scored = [];
  for (const other of candidates) {
    if (!other || other.id === card.id) continue;
    const isRelated = Boolean(relatedSet && relatedSet.has(other.id));
    if (crossOnly && other.system === card.system && !isRelated) continue;
    let score = 0;
    const reasons = [];
    if (isRelated) { score += 50; reasons.push('典籍互证'); }
    if (hasPlanet && other.planet === card.planet) { score += 24; reasons.push(planetReason); }
    if (hasMetal && other.metal === card.metal) { score += 20; reasons.push(`同铸圣金属「${card.metal}」`); }
    if (hasNumber && other.number === card.number) { score += 14; reasons.push(`同应秘数 ${card.number}`); }
    if (hasElement && other.element === card.element) { score += 10; reasons.push(`同脉「${card.element}」元素`); }
    if (hasColor && other.color === card.color) { score += 8; reasons.push(`同辉「${card.color}」色`); }
    if (hasDirection && other.direction === card.direction) { score += 9; reasons.push(`同指「${card.direction}」位`); }
    if (score >= 18 || (isRelated && score > 0)) {
      if (other.tradition !== card.tradition) score += 6; // 鼓励跨越大洲与文明
      scored.push({ card: other, score, reasons, tie: hashStr(card.id + other.id) });
    }
  }
  scored.sort((a, b) => (b.score - a.score) || (a.tie - b.tie));
  // 尽量覆盖不同体系，让连线星图跨越更广阔的文明
  const out = [];
  const perSys = new Map();
  for (let i = 0; i < scored.length; i++) {
    const item = scored[i];
    const cnt = perSys.get(item.card.system) || 0;
    if (cnt >= 2 && scored.length > limit) continue;
    perSys.set(item.card.system, cnt + 1);
    out.push({ card: item.card, score: item.score, reasons: item.reasons });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 三仪织梦：根据三枚真实符号的元数据，生成跨文明共时神话残章。
 */
export function weaveProphecy(cards) {
  if (!Array.isArray(cards) || cards.length !== 3 || cards.some(c => !c)) return null;
  const [c1, c2, c3] = cards;
  const traditions = [...new Set(cards.map(c => c.tradition).filter(isFilled))];
  const elements = cards.map(c => c.element).filter(isFilled);
  const planets = cards.map(c => c.planet).filter(isFilled);
  const metals = cards.map(c => c.metal).filter(isFilled);
  const colors = cards.map(c => c.color).filter(isFilled);
  const nums = cards.map(c => parseInt(String(c.number || ''), 10)).filter(n => Number.isFinite(n) && n > 0);

  // 计算毕达哥拉斯/洛书归约秘数 (1-9)
  const rawSum = nums.length
    ? nums.reduce((a, b) => a + b, 0)
    : (hashStr(c1.id + c2.id + c3.id) % 9) + 1;
  let rootNum = rawSum;
  while (rootNum > 9) rootNum = String(rootNum).split('').reduce((a, d) => a + Number(d), 0);
  const archetype = NUM_ARCHETYPES[rootNum] || NUM_ARCHETYPES[7];

  // 计算共振度与隐藏线索
  let resonance = 58 + traditions.length * 6;
  const threads = [];

  const elCounts = new Map();
  for (const e of elements) elCounts.set(e, (elCounts.get(e) || 0) + 1);
  const sharedEl = [...elCounts.entries()].find(([, n]) => n >= 2);
  if (sharedEl) {
    resonance += sharedEl[1] === 3 ? 22 : 12;
    threads.push(sharedEl[1] === 3 ? `三重「${sharedEl[0]}」元素同频合鸣` : `双星共持「${sharedEl[0]}」之气`);
  } else if (elements.length === 3) {
    resonance += 9;
    threads.push(`${elements.join(' · ')} 三元相生流转`);
  }

  const plCounts = new Map();
  for (const p of planets) plCounts.set(p, (plCounts.get(p) || 0) + 1);
  const sharedPl = [...plCounts.entries()].find(([, n]) => n >= 2);
  if (sharedPl) {
    resonance += 16;
    threads.push(`行星合相：同应「${sharedPl[0]}」轨迹`);
  } else if (planets.length >= 2) {
    resonance += 8;
    threads.push(`星轨交辉：${[...new Set(planets)].join(' × ')}`);
  }

  if (metals.length) {
    resonance += 6;
    threads.push(`秘金淬炼：${[...new Set(metals)].join(' / ')}`);
  }
  if (traditions.length === 3) {
    threads.push(`横跨三大古文明：${traditions.join(' · ')}`);
  } else if (traditions.length === 2) {
    threads.push(`双文明对话：${traditions.join(' × ')}`);
  }
  resonance = Math.min(99, resonance);

  const title = `《${c1.name_cn}·${c2.name_cn}·${c3.name_cn} 共时残章》`;
  const quote = c => (isFilled(c.flavor) ? `「${c.flavor}」` : `「${c.name_cn}沉静现形。」`);
  const eraOf = c => (isFilled(c.era) ? c.era : '远古时代');

  const stanzas = [
    `【Ⅰ · 溯源之宫】始于${c1.tradition}（${eraOf(c1)}）的「${c1.name_cn}」${isFilled(c1.name_orig) ? `（${c1.name_orig}）` : ''}率先在星盘边缘亮起——${quote(c1)}它以${isFilled(c1.element) ? `「${c1.element}」` : '隐秘'}为底色，为你唤回一段尚未完结的旧约。`,
    `【Ⅱ · 交汇之宫】星轨骤然折向${c2.tradition}的「${c2.name_cn}」${isFilled(c2.name_orig) ? `（${c2.name_orig}）` : ''}——${quote(c2)}${sharedEl ? `两枚远隔重洋的符号因同脉「${sharedEl[0]}」而瞬间接通，` : `异域的灵光在此交错碰撞，`}${colors.length ? `在${[...new Set(colors)].slice(0, 2).join('与')}的辉光中` : '在深蓝穹顶之下'}显露当下真正的枢纽。`,
    `【Ⅲ · 启示之宫】最终落印于${c3.tradition}的「${c3.name_cn}」${isFilled(c3.name_orig) ? `（${c3.name_orig}）` : ''}——${quote(c3)}三仪合数归于「${rootNum} · ${archetype.name}」：${archetype.desc}`,
  ];

  const omen = `星谕：以「${c1.name_cn}」为火种，借「${c2.name_cn}」渡迷津，终在「${c3.name_cn}」处见真章。`;

  return {
    title,
    resonance,
    rootNum,
    archetype,
    threads,
    stanzas,
    omen,
    plainText: `${title}\n共时度 ${resonance}% · 秘数 ${rootNum}（${archetype.name}）\n${threads.join(' / ')}\n\n${stanzas.join('\n\n')}\n\n${omen}`,
  };
}

/**
 * 古符转译器：把任意短句或符号名映射为来自 800 枚卡池的真实 Unicode 古符串。
 */
export function transcribeGlyphs(text, allCards) {
  const str = String(text || '').trim();
  if (!str || !Array.isArray(allCards)) return [];
  let gIdx = GLYPH_INDEX_CACHE.get(allCards);
  if (!gIdx) {
    const unicodeCards = [];
    const byChar = new Map();
    for (let i = 0; i < allCards.length; i++) {
      const c = allCards[i];
      if (!c || !c.glyph || String(c.glyph).startsWith('svg:')) continue;
      unicodeCards.push(c);
      if (c.name_cn) {
        for (const ch of c.name_cn) {
          if (!byChar.has(ch)) byChar.set(ch, c);
        }
      }
    }
    gIdx = { unicodeCards, byChar };
    GLYPH_INDEX_CACHE.set(allCards, gIdx);
  }
  const { unicodeCards, byChar } = gIdx;
  if (!unicodeCards.length) return [];
  const out = [];
  const chars = [...str].slice(0, 18);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (/\s/.test(ch)) continue;
    const chosen = byChar.get(ch) || unicodeCards[hashStr(ch + ':' + i) % unicodeCards.length];
    out.push({ ch, card: chosen });
  }
  return out;
}

/**
 * 画布中英文混排自动换行工具（供星谕卷轴 PNG 导出与单测复用）。
 */
export function wrapCanvasText(g, text, maxWidth) {
  const str = String(text || '').trim();
  if (!str) return [];
  const noStart = /^[，。、；：！？》」』）】,.!?;:)]$/;
  const lines = [];
  let line = '';
  for (const ch of [...str]) {
    if (ch === '\n') {
      lines.push(line);
      line = '';
      continue;
    }
    const test = line + ch;
    if (line && !noStart.test(ch) && g.measureText(test).width > maxWidth) {
      lines.push(line);
      line = ch === ' ' ? '' : ch;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundedRect(g, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

/**
 * 三仪织梦 · 导出高 DPI 黑曜石烫金「星谕卷轴」Canvas。
 */
export function renderOracleScrollCanvas(cards, prophecy, { width = 960, dpr = 2, illuminated = false, canvas } = {}) {
  if (!Array.isArray(cards) || cards.length !== 3 || !prophecy) return null;
  const cv = canvas || (typeof document !== 'undefined' ? document.createElement('canvas') : null);
  if (!cv || typeof cv.getContext !== 'function') return null;
  const g = cv.getContext('2d');
  if (!g) return null;

  const W = width;
  const PAD = 68;
  const CONTENT_W = W - PAD * 2;
  const SERIF = '"Songti SC","Noto Serif SC","STSong",Georgia,serif';
  const SANS = '"PingFang SC","Noto Sans SC","Helvetica Neue",sans-serif';
  const GLYPH_FONT = '"Mystica Egypt","Mystica Hebrew","Mystica Deva","Mystica Runic","Mystica Sym1","Mystica Sym2","Songti SC","Noto Serif SC",serif';
  const gTxt = c => ((c && c.glyph && !String(c.glyph).startsWith('svg:')) ? c.glyph : '✦');

  // Pass 1: 精确测量排版高度
  g.font = `700 28px ${SERIF}`;
  const titleLines = wrapCanvasText(g, prophecy.title, CONTENT_W - 24);

  const chipTexts = [
    `共时度 ${prophecy.resonance}%`,
    `秘数 ${prophecy.rootNum} · ${prophecy.archetype.name}`,
    ...(prophecy.threads || []),
  ];
  g.font = `500 13.5px ${SANS}`;
  const chipRows = [];
  let curRow = [];
  let curRowW = 0;
  const chipGap = 10;
  for (const txt of chipTexts) {
    const cw = Math.ceil(g.measureText(txt).width) + 26;
    if (curRow.length && curRowW + chipGap + cw > CONTENT_W) {
      chipRows.push({ items: curRow, width: curRowW });
      curRow = [{ txt, w: cw }];
      curRowW = cw;
    } else {
      curRowW = curRow.length ? curRowW + chipGap + cw : cw;
      curRow.push({ txt, w: cw });
    }
  }
  if (curRow.length) chipRows.push({ items: curRow, width: curRowW });

  g.font = `400 18px ${SERIF}`;
  const stanzaBlocks = (prophecy.stanzas || []).map(raw => {
    const m = /^(【[^】]+】)\s*(.*)$/.exec(raw);
    const head = m ? m[1] : '';
    const body = m ? m[2] : raw;
    const lines = wrapCanvasText(g, body, CONTENT_W - 28);
    return { head, lines };
  });

  g.font = `600 19px ${SERIF}`;
  const omenLines = wrapCanvasText(g, prophecy.omen, CONTENT_W - 64);

  const headerH = 104 + titleLines.length * 40;
  const sigilBlockH = 384;
  const chipsH = chipRows.length * 38 + 20;
  const dividerH = 38;
  const stanzasH = stanzaBlocks.reduce((sum, blk) => sum + (blk.head ? 28 : 0) + blk.lines.length * 31 + 22, 0);
  const omenBoxH = Math.max(66, omenLines.length * 32 + 34);
  const footerH = 84;
  const H = Math.ceil(headerH + sigilBlockH + chipsH + dividerH + stanzasH + omenBoxH + footerH + 36);

  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. 黑曜石深空底色与星尘
  const bg = g.createRadialGradient(W * 0.5, headerH + 150, 20, W * 0.5, H * 0.45, Math.max(W, H) * 0.82);
  bg.addColorStop(0, '#221a42');
  bg.addColorStop(0.45, '#110d24');
  bg.addColorStop(1, '#070511');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // 微弱烫金星尘
  const seed = hashStr(prophecy.title || 'mystica');
  for (let i = 0; i < 85; i++) {
    const h1 = hashStr(`${seed}:x:${i}`);
    const h2 = hashStr(`${seed}:y:${i}`);
    const sx = 38 + ((h1 % 1000) / 1000) * (W - 76);
    const sy = 38 + ((h2 % 1000) / 1000) * (H - 76);
    const r = 0.6 + ((h1 >>> 12) % 100) / 85;
    const a = 0.10 + ((h2 >>> 12) % 35) / 100;
    g.fillStyle = i % 5 === 0 ? `rgba(246,214,132,${a})` : `rgba(232,222,205,${a * 0.75})`;
    g.beginPath();
    g.arc(sx, sy, r, 0, Math.PI * 2);
    g.fill();
  }

  // 2. 双层档案烫金画框与四角星纹
  g.strokeStyle = 'rgba(235,196,104,0.52)';
  g.lineWidth = 1.5;
  drawRoundedRect(g, 20, 20, W - 40, H - 40, 18);
  g.stroke();

  g.strokeStyle = 'rgba(214,178,101,0.22)';
  g.lineWidth = 1;
  drawRoundedRect(g, 30, 30, W - 60, H - 60, 12);
  g.stroke();

  const corners = [[38, 38], [W - 38, 38], [38, H - 38], [W - 38, H - 38]];
  g.fillStyle = 'rgba(242,207,120,0.72)';
  for (const [cx0, cy0] of corners) {
    g.beginPath();
    g.moveTo(cx0, cy0 - 6);
    g.lineTo(cx0 + 6, cy0);
    g.lineTo(cx0, cy0 + 6);
    g.lineTo(cx0 - 6, cy0);
    g.closePath();
    g.fill();
  }

  // 3. 顶部题签与残章标题
  let y = 66;
  g.font = `600 12px ${SANS}`;
  g.fillStyle = 'rgba(227,196,120,0.85)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const kicker = '✦   MYSTICA · 星图共时秘境 · 三仪织梦   ✦';
  g.fillText(kicker, W / 2, y);

  g.strokeStyle = 'rgba(214,178,101,0.28)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(PAD, y);
  g.lineTo(W / 2 - 155, y);
  g.moveTo(W / 2 + 155, y);
  g.lineTo(W - PAD, y);
  g.stroke();

  y += 42;
  g.font = `700 28px ${SERIF}`;
  g.fillStyle = '#fce4a2';
  for (const tl of titleLines) {
    g.fillText(tl, W / 2, y);
    y += 40;
  }

  // 4. 中央烫金三仪星阵图腾
  const scx = W / 2;
  const scy = y + 194;
  const R = 104;

  // 星阵背后的柔金光晕
  const aura = g.createRadialGradient(scx, scy, 8, scx, scy, R * 1.48);
  aura.addColorStop(0, illuminated ? 'rgba(248,214,120,0.22)' : 'rgba(235,196,104,0.14)');
  aura.addColorStop(0.6, 'rgba(130,96,214,0.06)');
  aura.addColorStop(1, 'rgba(7,5,17,0)');
  g.fillStyle = aura;
  g.beginPath();
  g.arc(scx, scy, R * 1.48, 0, Math.PI * 2);
  g.fill();

  // 外环刻度圈与虚线轨道
  g.strokeStyle = 'rgba(214,178,101,0.24)';
  g.lineWidth = 1;
  g.beginPath();
  g.arc(scx, scy, R + 18, 0, Math.PI * 2);
  g.stroke();

  for (let i = 0; i < 36; i++) {
    const ang = (i * Math.PI * 2) / 36;
    const r1 = R + (i % 3 === 0 ? 11 : 14);
    const r2 = R + 18;
    g.beginPath();
    g.moveTo(scx + Math.cos(ang) * r1, scy + Math.sin(ang) * r1);
    g.lineTo(scx + Math.cos(ang) * r2, scy + Math.sin(ang) * r2);
    g.strokeStyle = i % 3 === 0 ? 'rgba(242,207,120,0.45)' : 'rgba(214,178,101,0.18)';
    g.stroke();
  }

  g.save();
  g.setLineDash([4, 5]);
  g.strokeStyle = 'rgba(235,196,104,0.34)';
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(scx, scy, R, 0, Math.PI * 2);
  g.stroke();
  g.restore();

  const verts = [
    { x: scx, y: scy - R, house: 'Ⅰ · 溯源', align: 'center', lx: scx, ly: scy - R - 76 },
    { x: scx - R * 0.866, y: scy + R * 0.5, house: 'Ⅱ · 交汇', align: 'right', lx: scx - R * 0.866 - 38, ly: scy + R * 0.5 - 18 },
    { x: scx + R * 0.866, y: scy + R * 0.5, house: 'Ⅲ · 启示', align: 'left', lx: scx + R * 0.866 + 38, ly: scy + R * 0.5 - 18 },
  ];

  // 启明金环：若五印全破，叠加淡金倒三角形成六芒圣阵
  if (illuminated) {
    g.beginPath();
    g.moveTo(scx, scy + R);
    g.lineTo(scx - R * 0.866, scy - R * 0.5);
    g.lineTo(scx + R * 0.866, scy - R * 0.5);
    g.closePath();
    g.strokeStyle = 'rgba(248,214,120,0.28)';
    g.lineWidth = 1.2;
    g.stroke();
  }

  // 主三仪三角阵
  g.beginPath();
  g.moveTo(verts[0].x, verts[0].y);
  g.lineTo(verts[1].x, verts[1].y);
  g.lineTo(verts[2].x, verts[2].y);
  g.closePath();
  g.fillStyle = 'rgba(235,196,104,0.09)';
  g.fill();
  g.strokeStyle = '#f2cf78';
  g.lineWidth = 2;
  g.stroke();

  // 中央共时度
  g.textAlign = 'center';
  g.font = `700 32px ${SERIF}`;
  g.fillStyle = '#fae09b';
  g.fillText(`${prophecy.resonance}%`, scx, scy + 4);
  g.font = `500 12.5px ${SANS}`;
  g.fillStyle = '#bfb3d1';
  g.fillText('共时共振', scx, scy + 28);

  // 三个宫位星徽与铭文
  verts.forEach((v, idx) => {
    const c = cards[idx];
    g.beginPath();
    g.arc(v.x, v.y, 26, 0, Math.PI * 2);
    g.fillStyle = '#17112e';
    g.fill();
    g.strokeStyle = '#f4d482';
    g.lineWidth = 1.8;
    g.stroke();

    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `400 22px ${GLYPH_FONT}`;
    g.fillStyle = '#fce4a2';
    g.fillText(gTxt(c), v.x, v.y + 1);

    g.textAlign = v.align;
    g.font = `600 13px ${SANS}`;
    g.fillStyle = '#d9b96f';
    g.fillText(v.house, v.lx, v.ly);
    g.font = `700 16px ${SERIF}`;
    g.fillStyle = '#fff5dc';
    g.fillText(c.name_cn || '', v.lx, v.ly + 20);
    g.font = `400 12px ${SANS}`;
    g.fillStyle = '#aba0bf';
    g.fillText(`${c.tradition || ''} · ${c.rarity || ''}`, v.lx, v.ly + 38);
  });

  // 5. 共鸣徽章行
  y = scy + R + 76;
  g.font = `500 13.5px ${SANS}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const row of chipRows) {
    let cx = (W - row.width) / 2;
    for (const item of row.items) {
      drawRoundedRect(g, cx, y - 14, item.w, 28, 14);
      g.fillStyle = 'rgba(214,178,101,0.14)';
      g.fill();
      g.strokeStyle = 'rgba(214,178,101,0.38)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#f5dc9c';
      g.fillText(item.txt, cx + item.w / 2, y);
      cx += item.w + chipGap;
    }
    y += 38;
  }

  // 6. 分隔星纹
  y += 8;
  g.strokeStyle = 'rgba(214,178,101,0.28)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(PAD, y);
  g.lineTo(W / 2 - 22, y);
  g.moveTo(W / 2 + 22, y);
  g.lineTo(W - PAD, y);
  g.stroke();
  g.font = `400 14px ${SERIF}`;
  g.fillStyle = '#f2cf78';
  g.textAlign = 'center';
  g.fillText('✦', W / 2, y + 1);
  y += 34;

  // 7. 三宫神话残章
  g.textAlign = 'left';
  g.textBaseline = 'top';
  for (const blk of stanzaBlocks) {
    const startY = y;
    const blockH = (blk.head ? 28 : 0) + blk.lines.length * 31;
    // 左侧细金竖线
    g.fillStyle = 'rgba(235,196,104,0.45)';
    g.fillRect(PAD, startY + 3, 2.5, Math.max(24, blockH - 6));

    if (blk.head) {
      g.font = `700 15.5px ${SERIF}`;
      g.fillStyle = '#f3d17a';
      g.fillText(blk.head, PAD + 18, y);
      y += 28;
    }
    g.font = `400 18px ${SERIF}`;
    g.fillStyle = '#eee6d4';
    for (const ln of blk.lines) {
      g.fillText(ln, PAD + 18, y);
      y += 31;
    }
    y += 22;
  }

  // 8. 终章星谕框
  y += 4;
  drawRoundedRect(g, PAD, y, CONTENT_W, omenBoxH, 13);
  g.fillStyle = 'rgba(235,196,104,0.11)';
  g.fill();
  g.strokeStyle = 'rgba(235,196,104,0.42)';
  g.lineWidth = 1.2;
  g.stroke();

  g.font = `600 19px ${SERIF}`;
  g.fillStyle = '#ffeab2';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const omenStartY = y + (omenBoxH - (omenLines.length - 1) * 32) / 2;
  omenLines.forEach((ln, idx) => {
    g.fillText(ln, W / 2, omenStartY + idx * 32);
  });

  // 9. 底部档案落款
  const footY = H - 56;
  g.strokeStyle = 'rgba(214,178,101,0.22)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(PAD, footY - 22);
  g.lineTo(W - PAD, footY - 22);
  g.stroke();

  const now = new Date();
  const stamp = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;
  g.font = `500 12px ${SANS}`;
  g.fillStyle = '#9e92b2';
  g.textAlign = 'left';
  g.fillText('MYSTICA ASTROLABE · 800 ANCIENT SYMBOLS', PAD, footY);
  g.textAlign = 'right';
  g.fillText(`${stamp} · 秘数 ${prophecy.rootNum}（${prophecy.archetype.name}）${illuminated ? ' · ✦ 启明金环' : ''}`, W - PAD, footY);

  return cv;
}

/* ── 持久化（独立于主存档，不破坏现有存档测试） ── */
function loadAstroState() {
  try {
    const raw = localStorage.getItem(ASTRO_STORE);
    if (raw) {
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') {
        return {
          solved: Array.isArray(p.solved) ? p.solved.filter(x => typeof x === 'string') : [],
        };
      }
    }
  } catch {}
  return { solved: [] };
}

function saveAstroState(st) {
  try { localStorage.setItem(ASTRO_STORE, JSON.stringify(st)); } catch {}
}

/* ── 轻灵星盘音效（尊重静音与减弱动效） ── */
let astroAc = null;
function suspendAstroAudio() {
  if (astroAc && astroAc.state === 'running' && typeof astroAc.suspend === 'function') {
    astroAc.suspend().catch(() => {});
  }
}
function playChime(freqs, soundEnabled) {
  if (!soundEnabled) return;
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    if (!astroAc) astroAc = new Ctor();
    if (astroAc.state === 'suspended') astroAc.resume();
    const now = astroAc.currentTime;
    const arr = Array.isArray(freqs) ? freqs : [freqs];
    arr.forEach((f, idx) => {
      const o = astroAc.createOscillator();
      const g = astroAc.createGain();
      o.type = idx % 2 === 0 ? 'sine' : 'triangle';
      o.frequency.value = f;
      const t0 = now + idx * 0.085;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.042, t0 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55);
      o.connect(g);
      g.connect(astroAc.destination);
      o.start(t0);
      o.stop(t0 + 0.58);
    });
  } catch {}
}

function isReducedMotion() {
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
    if (document.body && document.body.classList.contains('reduce-motion')) return true;
  } catch {}
  return false;
}

/* ── 动态注入星图仪专属样式（首屏零开销） ── */
function ensureStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById('mystica-astrolabe-style')) return;
  const st = document.createElement('style');
  st.id = 'mystica-astrolabe-style';
  st.textContent = `
.astro-shell{
  position:relative;border-radius:22px;overflow:hidden;
  background:radial-gradient(120% 80% at 50% 0%,#1d1738 0%,#0f0c20 55%,#090714 100%);
  color:#f3ebd8;border:1px solid rgba(214,178,101,.34);
  box-shadow:0 26px 60px -28px rgba(15,10,36,.85),inset 0 1px 0 rgba(255,236,184,.18);
  padding:14px 14px 18px;
}
.astro-shell::before{
  content:"";position:absolute;inset:6px;border-radius:17px;pointer-events:none;
  border:1px solid rgba(214,178,101,.14);
}
.astro-top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;position:relative;z-index:2;margin-bottom:12px}
.astro-modes{display:flex;gap:6px;flex-wrap:wrap}
.astro-mode-btn{
  min-height:38px;padding:7px 13px;border-radius:999px;font-size:12.5px;font-weight:600;letter-spacing:.05em;
  background:rgba(255,255,255,.05);color:#cbc1ac;border:1px solid rgba(214,178,101,.22);
  transition:all .18s var(--ease);
}
.astro-mode-btn:hover{background:rgba(214,178,101,.14);color:#fff7e3;border-color:rgba(214,178,101,.5)}
.astro-mode-btn.is-on{
  background:linear-gradient(135deg,#c9a24b,#8f6722);color:#140e06;border-color:#f2d78c;
  box-shadow:0 6px 20px -8px rgba(235,194,102,.7);
}
.astro-badge{
  display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;
  font-size:11px;letter-spacing:.06em;color:#e7cf93;background:rgba(214,178,101,.11);
  border:1px solid rgba(214,178,101,.28);font-variant-numeric:tabular-nums;
}
.astro-badge.is-gold{background:linear-gradient(90deg,rgba(240,198,98,.28),rgba(195,126,255,.22));border-color:#f5d57e;color:#fff4ce}
.astro-panel[hidden]{display:none}

/* 星盘画布与控制 */
.astro-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;position:relative;z-index:2}
.astro-search{
  flex:1 1 160px;min-height:36px;padding:6px 12px;border-radius:999px;
  background:rgba(12,9,24,.75);border:1px solid rgba(214,178,101,.3);color:#f7f1e1;font-size:12.5px;
}
.astro-search::placeholder{color:#8f859e}
.astro-seg{display:inline-flex;border-radius:999px;padding:2px;background:rgba(255,255,255,.06);border:1px solid rgba(214,178,101,.2)}
.astro-seg button{min-height:30px;padding:3px 10px;border-radius:999px;border:0;background:none;color:#bfb5a4;font-size:11.5px}
.astro-seg button.is-on{background:rgba(214,178,101,.25);color:#fff4d2;font-weight:600}
.astro-zbtns{display:inline-flex;gap:4px}
.astro-zbtn{
  min-width:34px;min-height:34px;border-radius:999px;border:1px solid rgba(214,178,101,.26);
  background:rgba(255,255,255,.05);color:#e5d8bc;font-size:13px;display:grid;place-items:center;
}
.astro-zbtn:hover{background:rgba(214,178,101,.18);color:#fff}

.astro-lenses{display:flex;flex-direction:column;gap:6px;margin-bottom:10px;position:relative;z-index:2}
.astro-lens-row{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
.astro-lens-k{font-size:10.5px;letter-spacing:.1em;color:#9f93b0;min-width:44px}
.astro-pill{
  min-height:28px;padding:3px 9px;border-radius:999px;font-size:11.5px;
  background:rgba(255,255,255,.045);border:1px solid rgba(214,178,101,.18);color:#d7ccb7;
  transition:all .15s var(--ease);
}
.astro-pill:hover{border-color:rgba(245,212,126,.55);color:#fff6dc}
.astro-pill.is-on{background:rgba(235,191,92,.24);border-color:#f4d37c;color:#fff6d6;box-shadow:0 0 12px rgba(244,211,124,.28)}

.astro-stage{
  position:relative;border-radius:16px;overflow:hidden;
  background:radial-gradient(circle at 50% 50%,#181333 0%,#0b0818 72%,#06040f 100%);
  border:1px solid rgba(214,178,101,.26);
  height:450px;touch-action:none;cursor:grab;
}
.astro-stage:active{cursor:grabbing}
.astro-canvas{display:block;width:100%;height:100%}
.astro-hud-top{
  position:absolute;left:10px;top:10px;right:10px;display:flex;justify-content:space-between;align-items:flex-start;
  pointer-events:none;gap:8px;
}
.astro-banner{
  padding:5px 11px;border-radius:999px;font-size:11.5px;color:#f7e6b8;
  background:rgba(10,8,22,.74);border:1px solid rgba(214,178,101,.32);backdrop-filter:blur(6px);
  max-width:80%;
}
.astro-tooltip{
  position:absolute;pointer-events:none;z-index:5;padding:7px 10px;border-radius:10px;
  background:rgba(13,10,28,.92);border:1px solid rgba(235,196,104,.55);
  color:#f7eed9;font-size:11.5px;line-height:1.45;box-shadow:0 12px 28px rgba(0,0,0,.6);
  max-width:210px;transform:translate(-50%,-115%);
}
.astro-tooltip b{color:#f7d782;font-size:12.5px}
.astro-tooltip .t-sub{display:block;color:#b8adca;font-size:10.5px}

/* 星辰共鸣档案 */
.astro-dossier{
  margin-top:12px;padding:14px;border-radius:16px;position:relative;z-index:2;
  background:linear-gradient(155deg,rgba(31,24,56,.88),rgba(15,12,30,.92));
  border:1px solid rgba(214,178,101,.28);
}
.astro-dos-head{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.astro-glyph-orb{
  width:58px;height:58px;border-radius:50%;flex:0 0 auto;display:grid;place-items:center;
  background:radial-gradient(circle at 35% 30%,rgba(244,210,122,.28),rgba(20,15,40,.9));
  border:1px solid rgba(244,210,122,.5);font-size:28px;color:#fce4a2;
  font-family:"Mystica Egypt","Mystica Hebrew","Mystica Deva","Mystica Runic","Mystica Sym1","Mystica Sym2",var(--serif);
  box-shadow:0 0 24px -6px rgba(244,210,122,.45);
}
.astro-dos-meta{flex:1 1 200px;min-width:0}
.astro-dos-title{font-family:var(--serif);font-size:19px;font-weight:700;color:#fff6de;margin:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.astro-dos-orig{font-size:12px;color:#b5a8c9;margin:2px 0 0}
.astro-dos-flavor{font-family:var(--serif);font-style:italic;font-size:13px;color:#ebd39b;margin:8px 0 6px;padding-left:10px;border-left:2px solid rgba(235,196,104,.55)}
.astro-dos-meaning{font-size:12px;line-height:1.65;color:#cbc2d8;margin:0 0 10px}
.astro-dos-actions{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}
.astro-btn{
  min-height:36px;padding:6px 12px;border-radius:999px;font-size:12px;font-weight:600;
  background:rgba(255,255,255,.07);color:#f0e6d0;border:1px solid rgba(214,178,101,.32);
  transition:all .15s var(--ease);
}
.astro-btn:hover{background:rgba(214,178,101,.2);border-color:#f3d27d;color:#fff}
.astro-btn.primary{background:linear-gradient(135deg,#d6ae55,#9a6f24);color:#140e06;border-color:#f7df99}
.astro-btn.primary:hover{filter:brightness(1.08)}
.astro-sync-title{font-size:11px;letter-spacing:.12em;color:#d9b96f;margin:0 0 8px;text-transform:uppercase}
.astro-sync-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:7px}
.astro-sync-item{
  text-align:left;padding:8px 10px;border-radius:11px;
  background:rgba(255,255,255,.045);border:1px solid rgba(214,178,101,.18);
  color:#efe6d4;transition:all .15s var(--ease);
}
.astro-sync-item:hover{background:rgba(214,178,101,.14);border-color:rgba(244,211,124,.55);transform:translateY(-1px)}
.astro-sync-top{display:flex;justify-content:space-between;align-items:baseline;gap:6px}
.astro-sync-name{font-weight:700;font-size:12.5px;color:#fff4d4}
.astro-sync-trad{font-size:10.5px;color:#a99cc0}
.astro-sync-why{font-size:11px;color:#e3c57b;margin-top:3px}

/* 三仪织梦 */
.loom-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:12px}
.loom-slot{
  padding:12px 10px;border-radius:14px;text-align:center;
  background:linear-gradient(165deg,rgba(35,28,64,.82),rgba(16,13,32,.9));
  border:1px solid rgba(214,178,101,.28);position:relative;
}
.loom-house{font-size:10.5px;letter-spacing:.14em;color:#d6b66b;margin:0 0 6px}
.loom-glyph{
  width:46px;height:46px;margin:0 auto 6px;border-radius:50%;display:grid;place-items:center;
  background:rgba(214,178,101,.12);border:1px solid rgba(214,178,101,.4);
  font-size:22px;color:#fbe3a0;
  font-family:"Mystica Egypt","Mystica Hebrew","Mystica Deva","Mystica Runic","Mystica Sym1","Mystica Sym2",var(--serif);
}
.loom-name{font-size:13.5px;font-weight:700;color:#fff6df;margin:0}
.loom-sub{font-size:11px;color:#aba0bf;margin:2px 0 8px}
.loom-slot-actions{display:flex;justify-content:center;gap:5px;flex-wrap:wrap}
.loom-mini-btn{
  padding:4px 9px;border-radius:999px;font-size:11px;background:rgba(255,255,255,.06);
  border:1px solid rgba(214,178,101,.24);color:#dfd5c2;
}
.loom-mini-btn:hover{border-color:#f2d17a;color:#fff}
.loom-controls{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-bottom:14px}
.loom-scroll{
  padding:18px 16px;border-radius:16px;position:relative;
  background:radial-gradient(100% 100% at 50% 0%,rgba(44,34,76,.82),rgba(14,11,28,.96));
  border:1px solid rgba(235,196,104,.4);
  box-shadow:inset 0 0 40px rgba(214,178,101,.08);
}
.loom-sigil-wrap{display:flex;justify-content:center;margin-bottom:10px}
.loom-sigil{width:170px;height:140px;overflow:visible}
.loom-scroll h3{font-family:var(--serif);text-align:center;font-size:18px;color:#fce4a2;margin:0 0 8px;letter-spacing:.06em}
.loom-metrics{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-bottom:12px}
.loom-chip{padding:3px 10px;border-radius:999px;font-size:11px;background:rgba(214,178,101,.14);border:1px solid rgba(214,178,101,.32);color:#f3db9e}
.loom-stanza{font-family:var(--serif);font-size:13.5px;line-height:1.85;color:#e9e1cf;margin:0 0 10px;text-indent:0}
.loom-omen{
  margin:12px 0 0;padding:10px 12px;border-radius:11px;text-align:center;
  background:rgba(235,196,104,.12);border:1px solid rgba(235,196,104,.35);
  font-family:var(--serif);font-size:13.5px;color:#ffeab2;font-weight:600;
}

/* 秘典残页 */
.ms-intro{font-size:12.5px;line-height:1.7;color:#c9bfd8;margin:0 0 12px}
.ms-seals{display:grid;gap:10px;margin-bottom:16px}
.ms-seal{
  padding:13px 14px;border-radius:14px;
  background:rgba(255,255,255,.04);border:1px solid rgba(214,178,101,.24);
  transition:border-color .2s var(--ease);
}
.ms-seal.is-open{
  background:linear-gradient(145deg,rgba(45,35,70,.72),rgba(20,15,36,.9));
  border-color:rgba(244,210,122,.55);
}
.ms-seal-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.ms-seal-title{font-family:var(--serif);font-size:15px;font-weight:700;color:#fae2a0;margin:0}
.ms-cipher{
  font-size:15px;letter-spacing:.22em;color:#e7c56e;padding:2px 10px;border-radius:999px;
  background:rgba(214,178,101,.12);border:1px solid rgba(214,178,101,.26);
  font-family:"Mystica Egypt","Mystica Hebrew","Mystica Deva","Mystica Runic","Mystica Sym1","Mystica Sym2",var(--serif);
}
.ms-riddle{font-size:12.5px;line-height:1.7;color:#ded5c4;margin:8px 0}
.ms-hint{font-size:11.5px;color:#b2a4c8;margin:4px 0 8px}
.ms-decode-row{display:flex;gap:7px;flex-wrap:wrap;margin-top:8px}
.ms-input{
  flex:1 1 160px;min-height:36px;padding:6px 12px;border-radius:999px;
  background:rgba(10,8,20,.82);border:1px solid rgba(214,178,101,.32);color:#fff6df;font-size:12.5px;
}
.ms-stanza{
  margin:10px 0 0;padding:10px 12px;border-radius:10px;
  background:rgba(244,210,122,.09);border-left:2px solid #f2cf78;
  font-family:var(--serif);font-size:13px;line-height:1.8;color:#f6e8c3;
}
.ms-transcriber{
  padding:14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(214,178,101,.26);
}
.ms-transcriber h3{font-family:var(--serif);font-size:14.5px;color:#f5da93;margin:0 0 6px}
.ms-glyph-out{
  display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;min-height:48px;align-items:center;
}
.ms-glyph-chip{
  display:inline-flex;flex-direction:column;align-items:center;padding:6px 9px;border-radius:10px;
  background:rgba(214,178,101,.11);border:1px solid rgba(214,178,101,.3);color:#fce4a2;
  cursor:pointer;transition:transform .15s var(--ease);
}
.ms-glyph-chip:hover{transform:translateY(-2px);border-color:#fce4a2}
.ms-glyph-sym{
  font-size:21px;line-height:1.2;
  font-family:"Mystica Egypt","Mystica Hebrew","Mystica Deva","Mystica Runic","Mystica Sym1","Mystica Sym2",var(--serif);
}
.ms-glyph-lbl{font-size:9.5px;color:#bfb4cf;margin-top:2px}

@media (max-width:560px){
  .astro-stage{height:365px}
  .loom-grid{grid-template-columns:1fr}
  .astro-sync-list{grid-template-columns:1fr}
}
`;
  document.head.appendChild(st);
}

/* ── 主控制器（单例挂载到 #astrolabeRoot） ── */
let controller = null;

export function mountAstrolabe(container, deps) {
  ensureStyle();
  if (controller && controller.container === container) {
    controller.refresh();
    return controller;
  }

  const { ctx, openCard, toast, isMuted } = deps;
  const isSoundOn = () => (typeof isMuted === 'function' ? !isMuted() : Boolean(ctx.save && ctx.save.sound));
  const allCards = ctx.data && Array.isArray(ctx.data.cards) ? ctx.data.cards : [];
  const sets = ctx.pool ? ctx.pool.sets : [];
  const astroSave = loadAstroState();

  // ── 1. 构建 800 颗星辰的确定性天球坐标（世界坐标系 [-1, 1] × [-1, 1]） ──
  const setOrder = sets.map(s => s.id);
  const sectorCount = Math.max(1, setOrder.length);
  const sectorArc = (Math.PI * 2) / sectorCount;
  const sectorMeta = sets.map((s, idx) => ({
    id: s.id,
    name: SET_SHORT[s.id] || s.name,
    fullName: s.name,
    angle: idx * sectorArc - Math.PI / 2,
    count: (s.ids || []).length,
  }));

  const stars = [];
  const starById = new Map();
  const tierRing = { UR: 0.24, SSR: 0.40, SR: 0.56, R: 0.72, N: 0.86 };

  sets.forEach((s, sIdx) => {
    const baseAngle = sIdx * sectorArc - Math.PI / 2;
    const ids = s.ids || [];
    ids.forEach((id, i) => {
      const c = ctx.pool.card(id);
      if (!c) return;
      const h = hashStr(c.id);
      const jitterA = (((h % 1000) / 1000) - 0.5) * sectorArc * 0.78;
      const jitterR = ((((h >>> 10) % 1000) / 1000) - 0.5) * 0.13;
      const r = Math.max(0.14, Math.min(0.92, (tierRing[c.rarity] || 0.7) + jitterR));
      const a = baseAngle + jitterA;
      const star = {
        id: c.id,
        card: c,
        x: Math.cos(a) * r,
        y: Math.sin(a) * r,
        r,
        a,
        phase: ((h >>> 20) % 628) / 100,
        size: TIER_RADIUS[c.rarity] || 2.2,
        color: TIER_COLORS[c.rarity] || '#d6ccb8',
      };
      stars.push(star);
      starById.set(c.id, star);
    });
  });

  // 背景微尘星点（纯装饰）
  const bgDust = Array.from({ length: 140 }, (_, i) => {
    const h = hashStr('dust-' + i);
    return {
      x: ((h % 1000) / 500) - 1,
      y: (((h >>> 10) % 1000) / 500) - 1,
      s: 0.5 + ((h >>> 20) % 100) / 100,
      a: 0.12 + ((h >>> 24) % 40) / 100,
    };
  });

  // ── 2. 交互状态 ──
  const state = {
    mode: 'sky',               // 'sky' | 'loom' | 'manuscript'
    scope: 'all',              // 'all' | 'owned'
    lens: { type: 'planet', value: '太阳' }, // 默认点亮「太阳 ☉」跨文明共鸣，开场即惊艳！
    selectedId: 'egypt-aten',  // 默认聚焦「太阳圆盘」，立刻展示跨文明连线
    hoveredId: null,
    triangleIds: null,         // 三仪织梦在星图上点亮的三角阵
    cam: { x: 0, y: 0, zoom: 1.02 },
    dragging: false,
    dragMoved: false,
    dragStart: { x: 0, y: 0, cx: 0, cy: 0 },
    loomSlots: ['egypt-aten', 'gua-01', 'rune-fehu'].filter(id => starById.has(id)),
    loomResult: null,
    rafId: 0,
    rot: 0,
    needsDraw: true,
    syncCache: new Map(),
  };

  if (state.loomSlots.length < 3 && allCards.length >= 3) {
    state.loomSlots = [allCards[0].id, allCards[Math.floor(allCards.length / 3)].id, allCards[Math.floor(allCards.length * 2 / 3)].id];
  }
  state.loomResult = weaveProphecy(state.loomSlots.map(id => ctx.pool.card(id)));

  function getSyncs(id) {
    if (!id) return [];
    if (state.syncCache.has(id)) return state.syncCache.get(id);
    const c = ctx.pool.card(id);
    const list = computeSynchronicities(c, allCards, { limit: 9, crossOnly: true });
    state.syncCache.set(id, list);
    return list;
  }

  function isOwned(id) {
    return Boolean(ctx.save && ctx.save.cards && ctx.save.cards[id]);
  }

  function matchesLens(card) {
    if (!state.lens) return false;
    const { type, value } = state.lens;
    return card[type] === value;
  }

  function allSealsSolved() {
    return CIPHER_SEALS.every(s => astroSave.solved.includes(s.id));
  }

  // ── 3. 初始 DOM 骨架 ──
  container.innerHTML = `
  <div class="astro-shell">
    <div class="astro-top">
      <div class="astro-modes" role="tablist" aria-label="星图秘境模式">
        <button class="astro-mode-btn is-on" data-mode="sky" role="tab" aria-selected="true" type="button">✦ 天球星图</button>
        <button class="astro-mode-btn" data-mode="loom" role="tab" aria-selected="false" type="button">⟁ 三仪织梦</button>
        <button class="astro-mode-btn" data-mode="manuscript" role="tab" aria-selected="false" type="button">☥ 秘典残页</button>
      </div>
      <span class="astro-badge" id="astroStatusBadge">秘典封印 0 / 5</span>
    </div>

    <!-- 模式一：天球星图 -->
    <div class="astro-panel" id="astroPanelSky" role="tabpanel">
      <div class="astro-toolbar">
        <input class="astro-search" id="astroSearch" type="search" placeholder="定位星辰：输入卡名 / 原文 / 文明…" aria-label="在星图中搜索并定位符号" autocomplete="off">
        <div class="astro-seg" role="group" aria-label="视界切换">
          <button type="button" data-scope="all" class="is-on">全知视界 800</button>
          <button type="button" data-scope="owned">已藏星辰</button>
        </div>
        <div class="astro-zbtns">
          <button class="astro-zbtn" id="astroZoomIn" type="button" aria-label="放大星图">＋</button>
          <button class="astro-zbtn" id="astroZoomOut" type="button" aria-label="缩小星图">－</button>
          <button class="astro-zbtn" id="astroReset" type="button" aria-label="重置视角">⌖</button>
        </div>
      </div>

      <div class="astro-lenses" id="astroLenses" aria-label="跨文明共鸣滤镜"></div>

      <div class="astro-stage" id="astroStage">
        <canvas class="astro-canvas" id="astroCanvas" aria-label="800 枚古文明符号交互式天球星图"></canvas>
        <div class="astro-hud-top">
          <div class="astro-banner" id="astroBanner">正在观测天球共时连线…</div>
        </div>
        <div class="astro-tooltip" id="astroTooltip" hidden></div>
      </div>

      <div class="astro-dossier" id="astroDossier"></div>
    </div>

    <!-- 模式二：三仪织梦 -->
    <div class="astro-panel" id="astroPanelLoom" role="tabpanel" hidden>
      <div class="loom-grid" id="loomGrid"></div>
      <div class="loom-controls">
        <button class="astro-btn primary" id="loomWeave" type="button">⟁ 编织共时预言</button>
        <button class="astro-btn" id="loomRandom" type="button">✧ 随机抽三仪</button>
        <button class="astro-btn" id="loomFromOwned" type="button">★ 从已藏卡抽三仪</button>
        <button class="astro-btn" id="loomProject" type="button">✦ 在星图点亮三角阵</button>
        <button class="astro-btn" id="loomExportPng" type="button">❖ 导出星谕卷轴 PNG</button>
        <button class="astro-btn" id="loomCopy" type="button">抄录手稿</button>
      </div>
      <div class="loom-scroll" id="loomScroll"></div>
    </div>

    <!-- 模式三：秘典残页 -->
    <div class="astro-panel" id="astroPanelManuscript" role="tabpanel" hidden>
      <p class="ms-intro">八百枚古符号之间藏有五道跨越千年的禁忌密文。你可以在下方输入对应符号名破译，或在「天球星图」中直接点击对应星辰。破除全部五印后，星图仪将永久觉醒<strong>「启明金环」</strong>。</p>
      <div class="ms-seals" id="msSeals"></div>
      <div class="ms-transcriber">
        <h3>☥ 古符转译器 · Arcane Glyph Transcriber</h3>
        <p class="ms-hint">输入任意词句或名字，以 800 枚古文明真实字形为你铭刻专属密文签（点击任意古符可跳转星图）：</p>
        <input class="ms-input" id="msTransInput" type="text" maxlength="18" value="星辰共时" placeholder="输入词句，如：太阳、命运、守望者…" aria-label="古符转译输入">
        <div class="ms-glyph-out" id="msGlyphOut"></div>
      </div>
    </div>
  </div>`;

  const canvas = container.querySelector('#astroCanvas');
  const stage = container.querySelector('#astroStage');
  const tooltip = container.querySelector('#astroTooltip');
  const banner = container.querySelector('#astroBanner');
  const dossier = container.querySelector('#astroDossier');
  const lensesEl = container.querySelector('#astroLenses');
  const badgeEl = container.querySelector('#astroStatusBadge');
  const g2d = canvas.getContext('2d');

  // ── 4. 空间网格索引 + 缓存布局与滤镜（O(1) 命中测试与零每帧分配） ──
  const GRID_N = 16;
  const spatialGrid = Array.from({ length: GRID_N * GRID_N }, () => []);
  const cellOf = v => Math.max(0, Math.min(GRID_N - 1, Math.floor((v + 1) * 0.5 * GRID_N)));
  const lensIndex = {
    planet: new Map(),
    element: new Map(),
    metal: new Map(),
    number: new Map(),
    color: new Map(),
  };
  for (let i = 0; i < stars.length; i++) {
    const s = stars[i];
    spatialGrid[cellOf(s.y) * GRID_N + cellOf(s.x)].push(s);
    const c = s.card;
    for (const k of ['planet', 'element', 'metal', 'number', 'color']) {
      const val = c[k];
      if (!isFilled(val)) continue;
      let bucket = lensIndex[k].get(val);
      if (!bucket) { bucket = []; lensIndex[k].set(val, bucket); }
      bucket.push(s);
    }
  }

  // 72 等分刻度三角函数查找表（零每帧 cos/sin）
  const TICK_COS = new Float64Array(72);
  const TICK_SIN = new Float64Array(72);
  for (let i = 0; i < 72; i++) {
    const ang = (i * Math.PI * 2) / 72;
    TICK_COS[i] = Math.cos(ang);
    TICK_SIN[i] = Math.sin(ang);
  }

  let cachedW = stage.clientWidth || 680;
  let cachedH = stage.clientHeight || 450;
  function syncStageSize() {
    const w = stage.clientWidth || 680;
    const h = stage.clientHeight || 450;
    if (w !== cachedW || h !== cachedH) {
      cachedW = w;
      cachedH = h;
      bgCacheKey = '';
    }
  }
  if (typeof ResizeObserver === 'function') {
    try {
      new ResizeObserver(() => {
        syncStageSize();
        if (isSkyActive()) requestDraw();
      }).observe(stage);
    } catch {}
  }

  let lensCacheKey = '';
  let cachedLensStars = [];
  let cachedLensSet = new Set();
  function getLensData() {
    const key = `${state.lens ? state.lens.type + ':' + state.lens.value : ''}|${state.scope}|${ctx.rev || 0}`;
    if (key === lensCacheKey) return { lensStars: cachedLensStars, lensSet: cachedLensSet };
    lensCacheKey = key;
    if (!state.lens) {
      cachedLensStars = [];
      cachedLensSet = new Set();
      return { lensStars: cachedLensStars, lensSet: cachedLensSet };
    }
    const bucket = lensIndex[state.lens.type]?.get(state.lens.value) || [];
    cachedLensStars = state.scope === 'all' ? bucket : bucket.filter(s => isOwned(s.id));
    cachedLensSet = new Set(cachedLensStars.map(s => s.id));
    return { lensStars: cachedLensStars, lensSet: cachedLensSet };
  }

  let selCacheKey = '';
  let cachedSyncIdSet = new Set();
  let cachedTopSyncIds = new Set();
  let cachedSelSyncs = [];
  function getSelSyncData(selId) {
    if (!selId) return { selSyncs: [], syncIdSet: new Set(), topSyncIds: new Set() };
    if (selId === selCacheKey) return { selSyncs: cachedSelSyncs, syncIdSet: cachedSyncIdSet, topSyncIds: cachedTopSyncIds };
    selCacheKey = selId;
    cachedSelSyncs = getSyncs(selId);
    cachedSyncIdSet = new Set(cachedSelSyncs.map(x => x.card.id));
    cachedTopSyncIds = new Set(cachedSelSyncs.slice(0, 4).map(x => x.card.id));
    return { selSyncs: cachedSelSyncs, syncIdSet: cachedSyncIdSet, topSyncIds: cachedTopSyncIds };
  }

  function viewMetrics() {
    const w = cachedW;
    const h = cachedH;
    const fit = w < 460 ? 0.39 : 0.415;
    const scale = Math.min(w, h) * fit * state.cam.zoom;
    return { w, h, cx: w / 2 + state.cam.x, cy: h / 2 + state.cam.y, scale };
  }

  function worldToScreen(wx, wy, m) {
    return { x: m.cx + wx * m.scale, y: m.cy + wy * m.scale };
  }

  function pickStar(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const m = viewMetrics();
    const invScale = m.scale > 0 ? 1 / m.scale : 1;
    const wx = (px - m.cx) * invScale;
    const wy = (py - m.cy) * invScale;
    const wr = 18 * invScale;
    const x0 = cellOf(wx - wr);
    const x1 = cellOf(wx + wr);
    const y0 = cellOf(wy - wr);
    const y1 = cellOf(wy + wr);
    let best = null;
    let bestD2 = 18 * 18;
    const ownedOnly = state.scope === 'owned';
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * GRID_N;
      for (let gx = x0; gx <= x1; gx++) {
        const bucket = spatialGrid[row + gx];
        for (let i = 0; i < bucket.length; i++) {
          const s = bucket[i];
          if (ownedOnly && !isOwned(s.id)) continue;
          const dx = m.cx + s.x * m.scale - px;
          const dy = m.cy + s.y * m.scale - py;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) { bestD2 = d2; best = s; }
        }
      }
    }
    return best;
  }

  // ── 5. 画布渲染（离屏静态缓存 + 批量路径合批 + 星辰光晕） ──
  let bgCache = null;
  let bgCtx = null;
  let bgCacheKey = '';
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    bgCache = document.createElement('canvas');
    bgCtx = bgCache.getContext('2d');
  }

  function ensureBgCache(w, h, dpr, m, illuminated) {
    if (!bgCache || !bgCtx) return false;
    const key = `${w}|${h}|${dpr}|${m.cx.toFixed(1)}|${m.cy.toFixed(1)}|${m.scale.toFixed(2)}|${illuminated ? 1 : 0}`;
    if (key === bgCacheKey) return true;
    bgCacheKey = key;
    bgCache.width = Math.round(w * dpr);
    bgCache.height = Math.round(h * dpr);
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bgCtx.clearRect(0, 0, w, h);

    // 微弱星云辉光
    const neb = bgCtx.createRadialGradient(m.cx, m.cy, m.scale * 0.05, m.cx, m.cy, m.scale * 1.12);
    neb.addColorStop(0, illuminated ? 'rgba(246,204,104,0.14)' : 'rgba(130,96,214,0.12)');
    neb.addColorStop(0.55, 'rgba(34,26,74,0.12)');
    neb.addColorStop(1, 'rgba(6,4,15,0)');
    bgCtx.fillStyle = neb;
    bgCtx.fillRect(0, 0, w, h);

    // 远景微尘（离屏缓存，稳态 0 开销）
    for (let i = 0; i < bgDust.length; i++) {
      const d = bgDust[i];
      const sx = w * 0.5 + d.x * w * 0.52;
      const sy = h * 0.5 + d.y * h * 0.52;
      bgCtx.fillStyle = `rgba(240,228,200,${d.a})`;
      bgCtx.beginPath();
      bgCtx.arc(sx, sy, d.s, 0, Math.PI * 2);
      bgCtx.fill();
    }

    bgCtx.save();
    bgCtx.translate(m.cx, m.cy);

    // 同心轨道圈（内 4 圈合批，外圈独立描边）
    bgCtx.beginPath();
    for (const rr of [0.24, 0.44, 0.66, 0.90]) {
      bgCtx.moveTo(m.scale * rr, 0);
      bgCtx.arc(0, 0, m.scale * rr, 0, Math.PI * 2);
    }
    bgCtx.strokeStyle = 'rgba(214,178,101,0.11)';
    bgCtx.lineWidth = 0.8;
    bgCtx.stroke();

    bgCtx.beginPath();
    bgCtx.arc(0, 0, m.scale * 0.99, 0, Math.PI * 2);
    bgCtx.strokeStyle = illuminated ? 'rgba(248,214,120,0.52)' : 'rgba(214,178,101,0.32)';
    bgCtx.lineWidth = 1.4;
    bgCtx.stroke();

    // 21 文明扇区分割线合批为单次 stroke
    bgCtx.beginPath();
    for (let i = 0; i < sectorMeta.length; i++) {
      const divA = sectorMeta[i].angle - sectorArc / 2;
      const ca = Math.cos(divA);
      const sa = Math.sin(divA);
      bgCtx.moveTo(ca * m.scale * 0.16, sa * m.scale * 0.16);
      bgCtx.lineTo(ca * m.scale * 0.92, sa * m.scale * 0.92);
    }
    bgCtx.strokeStyle = 'rgba(214,178,101,0.06)';
    bgCtx.lineWidth = 0.7;
    bgCtx.stroke();

    // 21 文明外环铭文
    bgCtx.font = `${Math.max(9, Math.min(11, m.scale * 0.048))}px "PingFang SC","Noto Sans SC",sans-serif`;
    bgCtx.textAlign = 'center';
    bgCtx.textBaseline = 'middle';
    bgCtx.fillStyle = 'rgba(226,204,158,0.68)';
    for (let i = 0; i < sectorMeta.length; i++) {
      const sec = sectorMeta[i];
      bgCtx.fillText(sec.name, Math.cos(sec.angle) * m.scale * 1.07, Math.sin(sec.angle) * m.scale * 1.07);
    }
    bgCtx.restore();
    return true;
  }

  function resizeCanvas() {
    syncStageSize();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = cachedW;
    const h = cachedH;
    const rw = Math.round(w * dpr);
    const rh = Math.round(h * dpr);
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw;
      canvas.height = rh;
    }
    g2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { w, h, dpr };
  }

  function drawSky() {
    if (!g2d || state.mode !== 'sky') return;
    const { w, h, dpr } = resizeCanvas();
    const m = viewMetrics();
    const t = state.rot;
    const illuminated = allSealsSolved();

    g2d.clearRect(0, 0, w, h);

    // 1. 静态天球背景（单次 drawImage）
    if (ensureBgCache(w, h, dpr, m, illuminated)) {
      g2d.drawImage(bgCache, 0, 0, w, h);
    }

    // 2. 旋转元素（启明金环 + 72 等分刻度合批为 2 次 stroke）
    g2d.save();
    g2d.translate(m.cx, m.cy);

    if (illuminated) {
      g2d.save();
      g2d.rotate(t * 0.16);
      g2d.strokeStyle = 'rgba(248,214,120,0.24)';
      g2d.lineWidth = 1;
      g2d.beginPath();
      for (let k = 0; k < 2; k++) {
        for (let i = 0; i < 3; i++) {
          const ang = (i * Math.PI * 2) / 3 + (k * Math.PI) / 3;
          const px = Math.cos(ang) * m.scale * 0.95;
          const py = Math.sin(ang) * m.scale * 0.95;
          if (i === 0) g2d.moveTo(px, py); else g2d.lineTo(px, py);
        }
        g2d.closePath();
      }
      g2d.stroke();
      g2d.restore();
    }

    g2d.save();
    g2d.rotate(t * 0.06);
    const rMaj = m.scale * 0.93;
    const rMin = m.scale * 0.96;
    const rOut = m.scale * 0.99;
    g2d.beginPath();
    for (let i = 0; i < 72; i += 6) {
      g2d.moveTo(TICK_COS[i] * rMaj, TICK_SIN[i] * rMaj);
      g2d.lineTo(TICK_COS[i] * rOut, TICK_SIN[i] * rOut);
    }
    g2d.strokeStyle = 'rgba(235,196,104,0.38)';
    g2d.lineWidth = 1.2;
    g2d.stroke();

    g2d.beginPath();
    for (let i = 0; i < 72; i++) {
      if (i % 6 === 0) continue;
      g2d.moveTo(TICK_COS[i] * rMin, TICK_SIN[i] * rMin);
      g2d.lineTo(TICK_COS[i] * rOut, TICK_SIN[i] * rOut);
    }
    g2d.strokeStyle = 'rgba(214,178,101,0.16)';
    g2d.lineWidth = 0.7;
    g2d.stroke();
    g2d.restore();
    g2d.restore();

    // ── 共振连线（滤镜星网：合批为单次 stroke） ──
    const { lensStars, lensSet } = getLensData();
    if (lensStars.length >= 2) {
      const maxArcs = Math.min(lensStars.length, 46);
      g2d.beginPath();
      for (let i = 0; i < maxArcs; i++) {
        const a = lensStars[i];
        const b = lensStars[(i + 1) % maxArcs];
        if (a.card.system === b.card.system && maxArcs > 6) continue;
        g2d.moveTo(m.cx + a.x * m.scale, m.cy + a.y * m.scale);
        g2d.quadraticCurveTo(m.cx, m.cy, m.cx + b.x * m.scale, m.cy + b.y * m.scale);
      }
      g2d.strokeStyle = 'rgba(244,205,110,0.20)';
      g2d.lineWidth = 0.9;
      g2d.stroke();
    }

    // ── 锁定星辰的跨文明共时连线（亮金高光弧线） ──
    const selStar = state.selectedId ? starById.get(state.selectedId) : null;
    const { selSyncs, syncIdSet, topSyncIds } = getSelSyncData(selStar ? selStar.id : null);

    if (selStar) {
      const p0x = m.cx + selStar.x * m.scale;
      const p0y = m.cy + selStar.y * m.scale;
      for (let idx = 0; idx < selSyncs.length; idx++) {
        const target = starById.get(selSyncs[idx].card.id);
        if (!target) continue;
        const p1x = m.cx + target.x * m.scale;
        const p1y = m.cy + target.y * m.scale;
        const grad = g2d.createLinearGradient(p0x, p0y, p1x, p1y);
        grad.addColorStop(0, 'rgba(255,226,138,0.88)');
        grad.addColorStop(0.5, 'rgba(196,154,255,0.62)');
        grad.addColorStop(1, 'rgba(255,212,112,0.85)');
        g2d.beginPath();
        g2d.moveTo(p0x, p0y);
        const ctrlX = (p0x + p1x) * 0.35 + m.cx * 0.30;
        const ctrlY = (p0y + p1y) * 0.35 + m.cy * 0.30;
        g2d.quadraticCurveTo(ctrlX, ctrlY, p1x, p1y);
        g2d.strokeStyle = grad;
        g2d.lineWidth = idx < 3 ? 1.8 : 1.15;
        g2d.stroke();
      }
    }

    // ── 三仪织梦三角阵投影 ──
    const triSet = Array.isArray(state.triangleIds) && state.triangleIds.length ? new Set(state.triangleIds) : null;
    if (Array.isArray(state.triangleIds) && state.triangleIds.length === 3) {
      const s0 = starById.get(state.triangleIds[0]);
      const s1 = starById.get(state.triangleIds[1]);
      const s2 = starById.get(state.triangleIds[2]);
      if (s0 && s1 && s2) {
        g2d.save();
        g2d.beginPath();
        g2d.moveTo(m.cx + s0.x * m.scale, m.cy + s0.y * m.scale);
        g2d.lineTo(m.cx + s1.x * m.scale, m.cy + s1.y * m.scale);
        g2d.lineTo(m.cx + s2.x * m.scale, m.cy + s2.y * m.scale);
        g2d.closePath();
        g2d.fillStyle = 'rgba(246,204,104,0.10)';
        g2d.fill();
        g2d.strokeStyle = 'rgba(255,222,128,0.92)';
        g2d.lineWidth = 2;
        g2d.setLineDash([5, 4]);
        g2d.stroke();
        g2d.restore();
      }
    }

    // ── 绘制 800 颗星辰（背景普通星按稀有度合批绘制，高光星单独绘制光晕与标牌） ──
    const ownedOnly = state.scope === 'owned';
    const dimAlpha = state.lens ? 0.24 : 0.48;
    const dimBatches = { N: [], R: [], SR: [], SSR: [], UR: [] };
    const ownedBatches = { N: [], R: [], SR: [], SSR: [], UR: [] };
    const ownedGlows = [];
    const specials = [];

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const owned = isOwned(s.id);
      if (ownedOnly && !owned) continue;
      const sx = m.cx + s.x * m.scale;
      const sy = m.cy + s.y * m.scale;
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;

      const isSel = s.id === state.selectedId;
      const isSync = syncIdSet.has(s.id);
      const isLens = lensSet.has(s.id);
      const isTri = Boolean(triSet && triSet.has(s.id));
      const isHov = s.id === state.hoveredId;
      if (isSel || isSync || isLens || isTri || isHov || s.card.rarity === 'UR') {
        specials.push({ s, sx, sy, owned, isSel, isSync, isLens, isTri, isHov });
        continue;
      }
      const bucket = owned ? ownedBatches : dimBatches;
      (bucket[s.card.rarity] || bucket.N).push(sx, sy, s.size);
      if (owned) ownedGlows.push(sx, sy, s.size * 2.3);
    }

    // 已藏普通星外晕合批（单次 fill）
    if (ownedGlows.length) {
      g2d.beginPath();
      for (let i = 0; i < ownedGlows.length; i += 3) {
        const x = ownedGlows[i], y = ownedGlows[i + 1], r = ownedGlows[i + 2];
        g2d.moveTo(x + r, y);
        g2d.arc(x, y, r, 0, Math.PI * 2);
      }
      g2d.fillStyle = 'rgba(190,175,255,0.11)';
      g2d.fill();
    }

    // 普通星本体按稀有度合批（最多 10 次 fill 替代 ~750 次 draw call）
    const drawBatch = (batches, alpha) => {
      g2d.globalAlpha = alpha;
      for (const tier of ['N', 'R', 'SR', 'SSR', 'UR']) {
        const arr = batches[tier];
        if (!arr.length) continue;
        g2d.beginPath();
        for (let i = 0; i < arr.length; i += 3) {
          const x = arr[i], y = arr[i + 1], r = arr[i + 2];
          g2d.moveTo(x + r, y);
          g2d.arc(x, y, r, 0, Math.PI * 2);
        }
        g2d.fillStyle = TIER_COLORS[tier];
        g2d.fill();
      }
      g2d.globalAlpha = 1;
    };
    drawBatch(dimBatches, dimAlpha);
    drawBatch(ownedBatches, 0.88);

    // 高光/选中/UR 星辰（仅 ~10-50 颗，带呼吸脉冲、星芒十字与标牌）
    for (let i = 0; i < specials.length; i++) {
      const { s, sx, sy, owned, isSel, isSync, isLens, isTri, isHov } = specials[i];
      const highlighted = isSel || isSync || isLens || isTri || isHov;
      const pulse = 0.86 + 0.14 * Math.sin(t * 2.2 + s.phase);
      const radius = (highlighted ? s.size * 1.45 : s.size) * (isSel ? 1.35 : 1) * pulse;
      const alpha = highlighted ? 1 : (owned ? 0.88 : dimAlpha);

      g2d.beginPath();
      g2d.arc(sx, sy, radius * (isSel ? 3.4 : 2.3), 0, Math.PI * 2);
      g2d.fillStyle = isSel
        ? 'rgba(255,222,132,0.30)'
        : (isTri ? 'rgba(255,204,96,0.28)' : (isSync || isLens ? 'rgba(242,202,112,0.20)' : 'rgba(190,175,255,0.11)'));
      g2d.fill();

      g2d.beginPath();
      g2d.arc(sx, sy, Math.max(1.2, radius), 0, Math.PI * 2);
      g2d.globalAlpha = alpha;
      g2d.fillStyle = isSel ? '#fff8df' : (isTri ? '#ffe082' : s.color);
      g2d.fill();
      g2d.globalAlpha = 1;

      if (isSel || (s.card.rarity === 'UR' && (highlighted || owned))) {
        const arm = radius * (isSel ? 3.2 : 2.1);
        g2d.strokeStyle = isSel ? 'rgba(255,244,200,0.92)' : 'rgba(255,180,224,0.55)';
        g2d.lineWidth = isSel ? 1.2 : 0.7;
        g2d.beginPath();
        g2d.moveTo(sx - arm, sy); g2d.lineTo(sx + arm, sy);
        g2d.moveTo(sx, sy - arm); g2d.lineTo(sx, sy + arm);
        g2d.stroke();
      }

      if (isSel || isTri || (isSync && topSyncIds.has(s.id))) {
        g2d.font = isSel
          ? '600 12px "Songti SC","Noto Serif SC",serif'
          : '10.5px "PingFang SC","Noto Sans SC",sans-serif';
        g2d.fillStyle = isSel ? '#fff4cf' : 'rgba(244,225,176,0.88)';
        g2d.textAlign = 'center';
        g2d.fillText(s.card.name_cn, sx, sy - radius - 7);
      }
    }

    // 锁定星辰的动态黄铜准星
    if (selStar && (state.scope === 'all' || isOwned(selStar.id))) {
      const p0x = m.cx + selStar.x * m.scale;
      const p0y = m.cy + selStar.y * m.scale;
      g2d.save();
      g2d.translate(p0x, p0y);
      g2d.rotate(-t * 0.6);
      g2d.strokeStyle = 'rgba(255,224,132,0.82)';
      g2d.lineWidth = 1.2;
      g2d.setLineDash([4, 4]);
      g2d.beginPath();
      g2d.arc(0, 0, 15, 0, Math.PI * 2);
      g2d.stroke();
      g2d.restore();
    }
  }

  // ── 6. 渲染共鸣滤镜栏 ──
  function renderLenses() {
    const pill = (type, value, label) => {
      const on = state.lens && state.lens.type === type && state.lens.value === value;
      return `<button class="astro-pill${on ? ' is-on' : ''}" type="button" data-lens-type="${esc(type)}" data-lens-val="${esc(value)}">${esc(label)}</button>`;
    };
    lensesEl.innerHTML = `
      <div class="astro-lens-row"><span class="astro-lens-k">七曜</span>${PLANETS.map(p => pill('planet', p.key, p.label)).join('')}</div>
      <div class="astro-lens-row"><span class="astro-lens-k">元素</span>${ELEMENTS.map(e => pill('element', e.key, e.label)).join('')}<span class="astro-lens-k" style="margin-left:6px">圣金</span>${METALS.slice(0, 5).map(m => pill('metal', m, m)).join('')}</div>
      <div class="astro-lens-row"><span class="astro-lens-k">秘数</span>${NUMBERS.map(n => pill('number', n, '数 ' + n)).join('')}<span class="astro-lens-k" style="margin-left:6px">圣色</span>${COLORS.slice(0, 4).map(c => pill('color', c, c)).join('')}</div>
    `;
    lensesEl.querySelectorAll('.astro-pill').forEach(btn => {
      btn.onclick = () => {
        const type = btn.dataset.lensType;
        const value = btn.dataset.lensVal;
        if (state.lens && state.lens.type === type && state.lens.value === value) {
          state.lens = null;
        } else {
          state.lens = { type, value };
          const pl = PLANETS.find(p => p.key === value);
          const el = ELEMENTS.find(e => e.key === value);
          playChime(pl ? pl.freq : (el ? el.freq : 493.9), isSoundOn());
        }
        renderLenses();
        updateBanner();
        requestDraw();
      };
    });
  }

  function updateBanner() {
    if (Array.isArray(state.triangleIds) && state.triangleIds.length === 3) {
      const names = state.triangleIds.map(id => ctx.pool.card(id)?.name_cn || '').filter(Boolean);
      banner.textContent = `⟁ 三仪星阵点亮：${names.join(' × ')}`;
      return;
    }
    if (state.lens) {
      const matched = getLensData().lensStars;
      const trads = new Set(matched.map(s => s.card.tradition));
      banner.textContent = `✦ 共鸣滤镜「${state.lens.value}」：跨越 ${trads.size} 个古文明 · ${matched.length} 枚星辰同频`;
    } else if (state.selectedId) {
      const c = ctx.pool.card(state.selectedId);
      const syncs = getSyncs(state.selectedId);
      banner.textContent = c ? `⌖ 锁定「${c.name_cn}」· 发现 ${syncs.length} 条跨文明共时连线` : '点击任意星辰探索跨文明共时连线';
    } else {
      const ownedN = Object.keys(ctx.save.cards || {}).length;
      banner.textContent = `全天 ${stars.length} 枚古符号 · 已点亮 ${ownedN} 枚`;
    }
  }

  // ── 7. 渲染星辰共鸣档案 ──
  function renderDossier() {
    const c = state.selectedId ? ctx.pool.card(state.selectedId) : null;
    if (!c) {
      dossier.innerHTML = `<p class="muted" style="color:#bfb4cf;margin:0">在上方星盘点击任意一颗星辰，揭示它跨越文明与千年的隐秘共时连线。</p>`;
      return;
    }
    const syncs = getSyncs(c.id);
    const owned = isOwned(c.id);
    const glyphTxt = (c.glyph && !String(c.glyph).startsWith('svg:')) ? c.glyph : '✦';
    const metaBits = [c.tradition, c.system, c.era, isFilled(c.element) ? '元素·' + c.element : '', isFilled(c.planet) ? '行星·' + c.planet : '', isFilled(c.number) ? '数·' + c.number : ''].filter(Boolean);

    dossier.innerHTML = `
      <div class="astro-dos-head">
        <div class="astro-glyph-orb" aria-hidden="true">${esc(glyphTxt)}</div>
        <div class="astro-dos-meta">
          <h3 class="astro-dos-title">${esc(c.name_cn)} <span class="astro-badge" style="font-size:10px;padding:2px 8px">${esc(c.rarity)} · ${owned ? '已点亮' : '未收录星影'}</span></h3>
          <p class="astro-dos-orig">${esc(isFilled(c.name_orig) ? c.name_orig + ' · ' : '')}${esc(metaBits.join(' · '))}</p>
        </div>
      </div>
      ${isFilled(c.flavor) ? `<p class="astro-dos-flavor">「${esc(c.flavor)}」</p>` : ''}
      ${isFilled(c.meaning) ? `<p class="astro-dos-meaning">${esc(c.meaning)}</p>` : ''}
      <div class="astro-dos-actions">
        <button class="astro-btn primary" type="button" id="astroOpenCard">检视卡面</button>
        <button class="astro-btn" type="button" id="astroSendLoom">⟁ 送入三仪织梦</button>
        ${syncs.length ? `<button class="astro-btn" type="button" id="astroHopSync">✦ 沿星轨漫游</button>` : ''}
      </div>
      <p class="astro-sync-title">跨文明共时连线（${syncs.length} 处隐秘共振）</p>
      <div class="astro-sync-list">
        ${syncs.length ? syncs.map(syn => `
          <button class="astro-sync-item" type="button" data-jump="${esc(syn.card.id)}">
            <div class="astro-sync-top">
              <span class="astro-sync-name">${esc(syn.card.name_cn)}</span>
              <span class="astro-sync-trad">${esc(syn.card.tradition)} · ${esc(syn.card.rarity)}</span>
            </div>
            <div class="astro-sync-why">${esc(syn.reasons.slice(0, 3).join(' · '))}</div>
          </button>
        `).join('') : `<p style="font-size:12px;color:#a99ec0;margin:0">这枚符号独守孤星之位，试着开启上方「七曜 / 元素」滤镜发现更宏大的星网。</p>`}
      </div>
    `;

    const openBtn = dossier.querySelector('#astroOpenCard');
    if (openBtn) openBtn.onclick = () => openCard(c.id);
    const loomBtn = dossier.querySelector('#astroSendLoom');
    if (loomBtn) loomBtn.onclick = () => {
      if (!state.loomSlots.includes(c.id)) {
        state.loomSlots = [c.id, state.loomSlots[0], state.loomSlots[1]].filter(Boolean);
      }
      state.loomResult = weaveProphecy(state.loomSlots.map(id => ctx.pool.card(id)));
      setMode('loom');
      toast(`已将「${c.name_cn}」置入溯源之宫`);
    };
    const hopBtn = dossier.querySelector('#astroHopSync');
    if (hopBtn && syncs.length) {
      hopBtn.onclick = () => {
        const pick = syncs[Math.floor(Math.random() * Math.min(syncs.length, 4))];
        selectStar(pick.card.id, true);
      };
    }
    dossier.querySelectorAll('[data-jump]').forEach(b => {
      b.onclick = () => selectStar(b.dataset.jump, true);
    });
  }

  // ── 8. 检查秘典残页破译（在星图点到答案星辰自动破印！） ──
  function tryUnlockSealByCard(cardId) {
    const seal = CIPHER_SEALS.find(s => s.targetId === cardId && !astroSave.solved.includes(s.id));
    if (!seal) return false;
    astroSave.solved.push(seal.id);
    saveAstroState(astroSave);
    updateBadge();
    renderManuscript();
    playChime([392, 493.9, 587.3, 784], isSoundOn());
    toast(allSealsSolved() ? '☥ 五印尽破！星图仪「启明金环」已觉醒！' : `☥ 破译秘典封印：${seal.title}`);
    return true;
  }

  function selectStar(id, panTo = false) {
    if (!starById.has(id)) return;
    state.selectedId = id;
    const star = starById.get(id);
    if (panTo) {
      const m = viewMetrics();
      state.cam.x = -star.x * m.scale * 0.32;
      state.cam.y = -star.y * m.scale * 0.32;
    }
    const el = ELEMENTS.find(e => e.key === star.card.element);
    playChime(el ? el.freq : 523.3, isSoundOn());
    tryUnlockSealByCard(id);
    updateBanner();
    renderDossier();
    requestDraw();
  }

  // ── 9. 渲染三仪织梦 ──
  function renderLoom() {
    const grid = container.querySelector('#loomGrid');
    const scroll = container.querySelector('#loomScroll');
    const houses = ['Ⅰ · 溯源之宫', 'Ⅱ · 交汇之宫', 'Ⅲ · 启示之宫'];

    grid.innerHTML = state.loomSlots.map((id, idx) => {
      const c = ctx.pool.card(id);
      if (!c) return '';
      const glyphTxt = (c.glyph && !String(c.glyph).startsWith('svg:')) ? c.glyph : '✦';
      return `
        <div class="loom-slot">
          <p class="loom-house">${houses[idx]}</p>
          <div class="loom-glyph" aria-hidden="true">${esc(glyphTxt)}</div>
          <p class="loom-name">${esc(c.name_cn)}</p>
          <p class="loom-sub">${esc(c.tradition)} · ${esc(c.rarity)}</p>
          <div class="loom-slot-actions">
            <button class="loom-mini-btn" type="button" data-reroll="${idx}">换一星</button>
            <button class="loom-mini-btn" type="button" data-inspect="${esc(c.id)}">卡面</button>
          </div>
        </div>`;
    }).join('');

    grid.querySelectorAll('[data-reroll]').forEach(b => {
      b.onclick = () => {
        const idx = Number(b.dataset.reroll);
        const poolIds = stars.map(s => s.id).filter(id => !state.loomSlots.includes(id));
        if (poolIds.length) {
          state.loomSlots[idx] = poolIds[Math.floor(Math.random() * poolIds.length)];
          state.loomResult = weaveProphecy(state.loomSlots.map(id => ctx.pool.card(id)));
          playChime([392, 523.3, 659.3], isSoundOn());
          renderLoom();
        }
      };
    });
    grid.querySelectorAll('[data-inspect]').forEach(b => {
      b.onclick = () => openCard(b.dataset.inspect);
    });

    const res = state.loomResult;
    if (!res) { scroll.innerHTML = ''; return; }
    const cards = state.loomSlots.map(id => ctx.pool.card(id));
    const gTxt = c => ((c && c.glyph && !String(c.glyph).startsWith('svg:')) ? c.glyph : '✦');

    scroll.innerHTML = `
      <div class="loom-sigil-wrap" aria-hidden="true">
        <svg class="loom-sigil" viewBox="0 0 180 145">
          <circle cx="90" cy="76" r="56" fill="none" stroke="rgba(235,196,104,0.28)" stroke-width="1" stroke-dasharray="3 4"/>
          <polygon points="90,18 32,118 148,118" fill="rgba(235,196,104,0.08)" stroke="#f2cf78" stroke-width="1.4"/>
          <circle cx="90" cy="18" r="13" fill="#181230" stroke="#f2cf78" stroke-width="1.2"/>
          <circle cx="32" cy="118" r="13" fill="#181230" stroke="#f2cf78" stroke-width="1.2"/>
          <circle cx="148" cy="118" r="13" fill="#181230" stroke="#f2cf78" stroke-width="1.2"/>
          <text x="90" y="23" text-anchor="middle" fill="#fce4a2" font-size="13" font-family="'Mystica Egypt','Mystica Hebrew','Mystica Deva','Mystica Runic','Mystica Sym1','Mystica Sym2',serif">${esc(gTxt(cards[0]))}</text>
          <text x="32" y="123" text-anchor="middle" fill="#fce4a2" font-size="13" font-family="'Mystica Egypt','Mystica Hebrew','Mystica Deva','Mystica Runic','Mystica Sym1','Mystica Sym2',serif">${esc(gTxt(cards[1]))}</text>
          <text x="148" y="123" text-anchor="middle" fill="#fce4a2" font-size="13" font-family="'Mystica Egypt','Mystica Hebrew','Mystica Deva','Mystica Runic','Mystica Sym1','Mystica Sym2',serif">${esc(gTxt(cards[2]))}</text>
          <text x="90" y="84" text-anchor="middle" fill="#f5d47e" font-size="15" font-weight="700">${res.resonance}%</text>
          <text x="90" y="99" text-anchor="middle" fill="#b7aac9" font-size="9">共时共振</text>
        </svg>
      </div>
      <h3>${esc(res.title)}</h3>
      <div class="loom-metrics">
        <span class="loom-chip">共时度 ${res.resonance}%</span>
        <span class="loom-chip">秘数 ${res.rootNum} · ${esc(res.archetype.name)}</span>
        ${res.threads.map(th => `<span class="loom-chip">${esc(th)}</span>`).join('')}
      </div>
      ${res.stanzas.map(st => `<p class="loom-stanza">${esc(st)}</p>`).join('')}
      <p class="loom-omen">${esc(res.omen)}</p>
    `;
  }

  // ── 10. 渲染秘典残页 ──
  function renderManuscript() {
    const sealsEl = container.querySelector('#msSeals');
    sealsEl.innerHTML = CIPHER_SEALS.map(s => {
      const open = astroSave.solved.includes(s.id);
      return `
        <article class="ms-seal${open ? ' is-open' : ''}">
          <div class="ms-seal-head">
            <h3 class="ms-seal-title">${esc(s.title)} ${open ? '· 已启封 ✓' : '· 封印中'}</h3>
            <span class="ms-cipher" aria-hidden="true">${esc(s.cipher)}</span>
          </div>
          <p class="ms-riddle">${esc(s.riddle)}</p>
          ${open
            ? `<p class="ms-stanza">${esc(s.stanza)}</p>
               <div class="ms-decode-row"><button class="astro-btn" type="button" data-locate="${esc(s.targetId)}">✦ 在星图瞻仰此星</button></div>`
            : `<p class="ms-hint" data-hint-box="${esc(s.id)}" hidden>星象线索：${esc(s.hint)}</p>
               <div class="ms-decode-row">
                 <input class="ms-input" type="text" data-seal-input="${esc(s.id)}" placeholder="输入对应的符号中文名或原文…" aria-label="破译 ${esc(s.title)}">
                 <button class="astro-btn primary" type="button" data-seal-try="${esc(s.id)}">破印</button>
                 <button class="astro-btn" type="button" data-seal-hint="${esc(s.id)}">偷窥线索</button>
               </div>`
          }
        </article>`;
    }).join('');

    sealsEl.querySelectorAll('[data-seal-hint]').forEach(b => {
      b.onclick = () => {
        const box = sealsEl.querySelector(`[data-hint-box="${b.dataset.sealHint}"]`);
        if (box) box.hidden = !box.hidden;
      };
    });
    sealsEl.querySelectorAll('[data-seal-try]').forEach(b => {
      const attempt = () => {
        const seal = CIPHER_SEALS.find(x => x.id === b.dataset.sealTry);
        const inp = sealsEl.querySelector(`[data-seal-input="${b.dataset.sealTry}"]`);
        const val = String(inp?.value || '').trim().toLowerCase();
        if (!seal || !val) return;
        const ok = seal.accept.some(a => val === a.toLowerCase() || val.includes(a.toLowerCase()));
        if (ok) {
          tryUnlockSealByCard(seal.targetId);
        } else {
          toast('密文未应，不妨点击「偷窥线索」或去星图里寻找');
        }
      };
      b.onclick = attempt;
      const inp = sealsEl.querySelector(`[data-seal-input="${b.dataset.sealTry}"]`);
      if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter') attempt(); });
    });
    sealsEl.querySelectorAll('[data-locate]').forEach(b => {
      b.onclick = () => {
        setMode('sky');
        selectStar(b.dataset.locate, true);
      };
    });

    renderTranscriber();
  }

  function renderTranscriber() {
    const inp = container.querySelector('#msTransInput');
    const out = container.querySelector('#msGlyphOut');
    if (!inp || !out) return;
    const list = transcribeGlyphs(inp.value, allCards);
    out.innerHTML = list.length
      ? list.map(item => `
          <button class="ms-glyph-chip" type="button" data-tg="${esc(item.card.id)}" title="${esc(item.card.name_cn)} · ${esc(item.card.tradition)}">
            <span class="ms-glyph-sym">${esc(item.card.glyph)}</span>
            <span class="ms-glyph-lbl">${esc(item.ch)} → ${esc(item.card.name_cn)}</span>
          </button>`).join('')
      : `<span class="ms-hint">在上方输入文字，即刻转译为古文明圣符序列…</span>`;
    out.querySelectorAll('[data-tg]').forEach(b => {
      b.onclick = () => {
        setMode('sky');
        selectStar(b.dataset.tg, true);
      };
    });
  }

  function updateBadge() {
    const n = astroSave.solved.length;
    const done = allSealsSolved();
    badgeEl.textContent = done ? '✦ 启明金环已觉醒 (5/5)' : `秘典封印 ${n} / ${CIPHER_SEALS.length}`;
    badgeEl.classList.toggle('is-gold', done);
  }

  // ── 11. 模式切换与事件绑定 ──
  function setMode(mode) {
    state.mode = mode;
    container.querySelectorAll('.astro-mode-btn').forEach(b => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    container.querySelector('#astroPanelSky').hidden = mode !== 'sky';
    container.querySelector('#astroPanelLoom').hidden = mode !== 'loom';
    container.querySelector('#astroPanelManuscript').hidden = mode !== 'manuscript';
    if (mode === 'sky') {
      syncLoop();
      requestDraw();
    } else {
      stopLoop();
    }
    if (mode === 'loom') renderLoom();
    if (mode === 'manuscript') renderManuscript();
  }

  container.querySelectorAll('.astro-mode-btn').forEach(b => {
    b.onclick = () => setMode(b.dataset.mode);
  });

  container.querySelectorAll('[data-scope]').forEach(b => {
    b.onclick = () => {
      state.scope = b.dataset.scope;
      container.querySelectorAll('[data-scope]').forEach(x => x.classList.toggle('is-on', x === b));
      updateBanner();
      requestDraw();
    };
  });

  container.querySelector('#astroZoomIn').onclick = () => {
    state.cam.zoom = Math.min(3.4, state.cam.zoom * 1.25);
    requestDraw();
  };
  container.querySelector('#astroZoomOut').onclick = () => {
    state.cam.zoom = Math.max(0.72, state.cam.zoom / 1.25);
    requestDraw();
  };
  container.querySelector('#astroReset').onclick = () => {
    state.cam = { x: 0, y: 0, zoom: 1.02 };
    state.triangleIds = null;
    updateBanner();
    requestDraw();
  };

  const searchEl = container.querySelector('#astroSearch');
  searchEl.addEventListener('input', () => {
    const q = searchEl.value.trim().toLowerCase();
    if (!q) return;
    const hit = stars.find(s =>
      (s.card.name_cn && s.card.name_cn.toLowerCase().includes(q))
      || (s.card.name_orig && s.card.name_orig.toLowerCase().includes(q))
      || (s.card.tradition && s.card.tradition.toLowerCase().includes(q))
    );
    if (hit) {
      state.selectedId = hit.id;
      const m = viewMetrics();
      state.cam.x = -hit.x * m.scale * 0.25;
      state.cam.y = -hit.y * m.scale * 0.25;
      updateBanner();
      renderDossier();
      requestDraw();
    }
  });

  // 画布指针交互（悬停提示、点击锁定、拖拽平移、滚轮缩放）
  canvas.addEventListener('pointerdown', e => {
    state.dragging = true;
    state.dragMoved = false;
    state.dragStart = { x: e.clientX, y: e.clientY, cx: state.cam.x, cy: state.cam.y };
    if (canvas.setPointerCapture) try { canvas.setPointerCapture(e.pointerId); } catch {}
  });
  canvas.addEventListener('pointermove', e => {
    if (state.dragging) {
      const dx = e.clientX - state.dragStart.x;
      const dy = e.clientY - state.dragStart.y;
      if (Math.hypot(dx, dy) > 5) state.dragMoved = true;
      state.cam.x = state.dragStart.cx + dx;
      state.cam.y = state.dragStart.cy + dy;
      requestDraw();
      tooltip.hidden = true;
      return;
    }
    const hit = pickStar(e.clientX, e.clientY);
    const nextHoverId = hit ? hit.id : null;
    const hoverChanged = nextHoverId !== state.hoveredId;
    state.hoveredId = nextHoverId;
    if (hit) {
      const rect = stage.getBoundingClientRect();
      tooltip.hidden = false;
      tooltip.style.left = `${Math.max(80, Math.min(rect.width - 80, e.clientX - rect.left))}px`;
      tooltip.style.top = `${Math.max(54, e.clientY - rect.top)}px`;
      if (hoverChanged) {
        tooltip.innerHTML = `<b>${esc(hit.card.name_cn)}</b> · ${esc(hit.card.rarity)}<span class="t-sub">${esc(hit.card.tradition)} · ${esc(hit.card.system)}</span>`;
        canvas.style.cursor = 'pointer';
        requestDraw();
      }
    } else if (hoverChanged) {
      tooltip.hidden = true;
      canvas.style.cursor = 'grab';
      requestDraw();
    }
  });
  const endDrag = e => {
    if (!state.dragging) return;
    state.dragging = false;
    if (!state.dragMoved) {
      const hit = pickStar(e.clientX, e.clientY);
      if (hit) selectStar(hit.id, false);
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', () => { state.dragging = false; });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    state.cam.zoom = Math.max(0.72, Math.min(3.5, state.cam.zoom * factor));
    requestDraw();
  }, { passive: false });

  // 三仪织梦按钮
  container.querySelector('#loomWeave').onclick = () => {
    state.loomResult = weaveProphecy(state.loomSlots.map(id => ctx.pool.card(id)));
    playChime([392, 493.9, 587.3], isSoundOn());
    renderLoom();
  };
  container.querySelector('#loomRandom').onclick = () => {
    const picked = [];
    const copy = stars.map(s => s.id);
    while (picked.length < 3 && copy.length) {
      const idx = Math.floor(Math.random() * copy.length);
      picked.push(copy.splice(idx, 1)[0]);
    }
    state.loomSlots = picked;
    state.loomResult = weaveProphecy(picked.map(id => ctx.pool.card(id)));
    playChime([440, 554.4, 659.3], isSoundOn());
    renderLoom();
  };
  container.querySelector('#loomFromOwned').onclick = () => {
    const ownedIds = Object.keys(ctx.save.cards || {}).filter(id => starById.has(id));
    if (ownedIds.length < 3) {
      toast('已收录卡片不足 3 张，先去撕几包卡吧！');
      return;
    }
    const picked = [];
    const copy = [...ownedIds];
    while (picked.length < 3 && copy.length) {
      const idx = Math.floor(Math.random() * copy.length);
      picked.push(copy.splice(idx, 1)[0]);
    }
    state.loomSlots = picked;
    state.loomResult = weaveProphecy(picked.map(id => ctx.pool.card(id)));
    playChime([440, 554.4, 659.3], isSoundOn());
    renderLoom();
  };
  container.querySelector('#loomProject').onclick = () => {
    state.triangleIds = [...state.loomSlots];
    state.lens = null;
    state.selectedId = state.loomSlots[0];
    state.cam = { x: 0, y: 0, zoom: 1.02 };
    renderLenses();
    setMode('sky');
    updateBanner();
    renderDossier();
    playChime([392, 523.3, 659.3, 784], isSoundOn());
    toast('已在天球星图点亮三仪星阵');
  };
  container.querySelector('#loomExportPng').onclick = () => {
    if (!state.loomResult) return;
    const cards = state.loomSlots.map(id => ctx.pool.card(id));
    const scrollCanvas = renderOracleScrollCanvas(cards, state.loomResult, {
      width: 960,
      dpr: 2,
      illuminated: allSealsSolved(),
    });
    if (!scrollCanvas) {
      toast('当前环境不支持导出画布');
      return;
    }
    const slug = cards.map(c => (c && c.id) || 'star').join('-').slice(0, 48);
    const filename = `mystica-oracle-${slug}.png`;
    const triggerDownload = href => {
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    };
    playChime([523.3, 659.3, 784], isSoundOn());
    if (typeof scrollCanvas.toBlob === 'function') {
      scrollCanvas.toBlob(blob => {
        if (!blob) {
          try {
            triggerDownload(scrollCanvas.toDataURL('image/png'));
            toast('已导出星谕卷轴 PNG');
          } catch {
            toast('导出星谕卷轴失败');
          }
          return;
        }
        const url = URL.createObjectURL(blob);
        triggerDownload(url);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        toast('已导出星谕卷轴 PNG');
      }, 'image/png');
    } else {
      try {
        triggerDownload(scrollCanvas.toDataURL('image/png'));
        toast('已导出星谕卷轴 PNG');
      } catch {
        toast('导出星谕卷轴失败');
      }
    }
  };
  container.querySelector('#loomCopy').onclick = async () => {
    if (!state.loomResult) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(state.loomResult.plainText);
        toast('已抄录共时残章到剪贴板');
        return;
      }
    } catch {}
    toast('请手动选中残章文字复制');
  };

  container.querySelector('#msTransInput').addEventListener('input', renderTranscriber);

  // ── 12. 零空转动画生命周期（离屏、隐藏标签、非天球模式、减弱动效时完全停止 rAF） ──
  let lastTs = 0;
  function isSkyActive() {
    if (ctx.view !== 'astrolabe' || state.mode !== 'sky') return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return true;
  }
  function shouldAnimate() {
    return isSkyActive() && !isReducedMotion();
  }
  function stopLoop() {
    if (state.rafId) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
    lastTs = 0;
  }
  function tick(ts) {
    state.rafId = 0;
    if (!isSkyActive()) {
      lastTs = 0;
      return;
    }
    if (isReducedMotion()) {
      lastTs = 0;
      if (state.needsDraw) {
        state.needsDraw = false;
        drawSky();
      }
      return; // 减弱动效：单次重绘后绝不继续排队 rAF
    }
    const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
    lastTs = ts;
    state.rot += dt;
    state.needsDraw = false;
    drawSky();
    if (shouldAnimate() && typeof requestAnimationFrame === 'function') {
      state.rafId = requestAnimationFrame(tick);
    }
  }
  function startLoop() {
    if (state.rafId || typeof requestAnimationFrame !== 'function') return;
    if (!shouldAnimate()) return;
    lastTs = 0;
    state.rafId = requestAnimationFrame(tick);
  }
  function syncLoop() {
    if (shouldAnimate()) {
      startLoop();
    } else {
      stopLoop();
      if (typeof document !== 'undefined' && document.hidden) suspendAstroAudio();
      if (isSkyActive() && state.needsDraw) {
        state.needsDraw = false;
        drawSky();
      }
    }
  }
  function requestDraw() {
    state.needsDraw = true;
    if (!isSkyActive()) return;
    if (shouldAnimate()) {
      startLoop();
    } else if (!state.rafId && typeof requestAnimationFrame === 'function') {
      // 减弱动效下合并到单帧重绘，绘完即停，零空转
      state.rafId = requestAnimationFrame(tick);
    } else if (typeof requestAnimationFrame !== 'function') {
      state.needsDraw = false;
      drawSky();
    }
  }

  // 监听标签页显隐、系统减弱动效与设置面板 reduce-motion 切换
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', syncLoop);
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', syncLoop);
      else if (mq && typeof mq.addListener === 'function') mq.addListener(syncLoop);
    } catch {}
  }
  if (typeof MutationObserver === 'function' && typeof document !== 'undefined' && document.body) {
    try {
      const mo = new MutationObserver(syncLoop);
      mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    } catch {}
  }

  updateBadge();
  renderLenses();
  updateBanner();
  renderDossier();
  renderLoom();
  renderManuscript();
  if (isSkyActive()) drawSky();
  syncLoop();

  controller = {
    container,
    refresh() {
      updateBadge();
      updateBanner();
      renderDossier();
      syncLoop();
      if (isSkyActive()) requestDraw();
    },
    pause() {
      stopLoop();
      suspendAstroAudio();
    },
    isLoopRunning() {
      return state.rafId !== 0;
    },
    focusCard(id) {
      if (!starById.has(id)) return;
      state.triangleIds = null;
      setMode('sky');
      selectStar(id, true);
      syncLoop();
    },
  };
  return controller;
}
