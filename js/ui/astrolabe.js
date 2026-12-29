/* 星图 · 天球共时（按需懒加载模块）：
   800 枚古文明符号的交互式天球星盘画布、共鸣滤镜、跨文明共时连线与星辰档案。
   纯前端、零外部依赖，严格遵守静音与减弱动效偏好。 */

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
  N: '#7a6f5d',
  R: '#2563a8',
  SR: '#6d44b8',
  SSR: '#c28412',
  UR: '#b83276',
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
  return String(s == null ? '' : s).replace(
    /[&<>"']/g,
    (m) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[m]
  );
}

/* ── 纯逻辑引擎（可供单测直接调用） ── */

const PLANET_SYM = new Map(PLANETS.map((p) => [p.key, p.sym]));
const SYNC_INDEX_CACHE = new WeakMap();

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
    if (!arr) {
      arr = [];
      map.set(key, arr);
    }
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
  if (hasPlanet) {
    const a = idx.byPlanet.get(card.planet);
    if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]);
  }
  if (hasMetal) {
    const a = idx.byMetal.get(card.metal);
    if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]);
  }
  if (hasNumber) {
    const a = idx.byNumber.get(card.number);
    if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]);
  }
  if (hasElement) {
    const a = idx.byElement.get(card.element);
    if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]);
  }
  if (hasColor) {
    const a = idx.byColor.get(card.color);
    if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]);
  }
  if (hasDirection) {
    const a = idx.byDirection.get(card.direction);
    if (a) for (let i = 0; i < a.length; i++) candidates.add(a[i]);
  }

  const scored = [];
  for (const other of candidates) {
    if (!other || other.id === card.id) continue;
    const isRelated = Boolean(relatedSet?.has(other.id));
    if (crossOnly && other.system === card.system && !isRelated) continue;
    let score = 0;
    const reasons = [];
    if (isRelated) {
      score += 50;
      reasons.push('相关符号');
    }
    if (hasPlanet && other.planet === card.planet) {
      score += 24;
      reasons.push(planetReason);
    }
    if (hasMetal && other.metal === card.metal) {
      score += 20;
      reasons.push(`同属金属「${card.metal}」`);
    }
    if (hasNumber && other.number === card.number) {
      score += 14;
      reasons.push(`同属数字 ${card.number}`);
    }
    if (hasElement && other.element === card.element) {
      score += 10;
      reasons.push(`同属元素「${card.element}」`);
    }
    if (hasColor && other.color === card.color) {
      score += 8;
      reasons.push(`同属颜色「${card.color}」`);
    }
    if (hasDirection && other.direction === card.direction) {
      score += 9;
      reasons.push(`同属方位「${card.direction}」`);
    }
    if (score >= 18 || (isRelated && score > 0)) {
      if (other.tradition !== card.tradition) score += 6; // 鼓励跨越大洲与文明
      scored.push({ card: other, score, reasons, tie: hashStr(card.id + other.id) });
    }
  }
  scored.sort((a, b) => b.score - a.score || a.tie - b.tie);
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

export function formatStarAnnouncement(
  card,
  owned,
  { prefix = '', syncCount = null, index = null, total = null } = {}
) {
  if (!card) return '';
  const setLabel = SET_SHORT[card.set] || card.system || card.tradition || '';
  const ownedLabel = owned ? '已收录' : '未收录';
  const parts = [];
  if (prefix) parts.push(prefix);
  parts.push(`${card.name_cn || card.id}`);
  if (card.rarity) parts.push(`${card.rarity} 稀有度`);
  if (setLabel) parts.push(setLabel);
  parts.push(ownedLabel);
  if (typeof syncCount === 'number') parts.push(`${syncCount} 条跨体系关联`);
  if (typeof index === 'number' && typeof total === 'number' && total > 0) {
    parts.push(`第 ${index + 1}/${total} 颗`);
  }
  return parts.join('，');
}

/* ── 轻灵星盘音效（尊重静音与减弱动效） ── */
function isReducedMotion() {
  if (typeof window === 'undefined') return false;
  if (window.MysticaMotion && typeof window.MysticaMotion.prefersReducedMotion === 'function') {
    return Boolean(window.MysticaMotion.prefersReducedMotion());
  }
  return Boolean(
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
let astroAc = null;
function suspendAstroAudio() {
  if (astroAc && astroAc.state === 'running' && typeof astroAc.suspend === 'function') {
    astroAc.suspend().catch(() => {});
  }
}
function playChime(freqs, soundEnabled) {
  if (!soundEnabled) return;
  try {
    const Ctor = typeof AudioContext !== 'undefined' ? AudioContext : null;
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

/* ── 动态注入星图仪专属样式（首屏零开销） ── */
function ensureStyle() {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById('mystica-astrolabe-style')) return;
  const st = document.createElement('style');
  st.id = 'mystica-astrolabe-style';
  st.textContent = `
.astro-shell{
  position:relative;border-radius:18px;overflow:hidden;
  background:linear-gradient(168deg,#ffffff 0%,#fcf9f2 62%,#f7f1e3 100%);
  color:#1f1912;border:1px solid rgba(176,130,44,.38);
  box-shadow:0 20px 44px -22px rgba(120,88,32,.20),inset 0 1px 0 rgba(255,255,255,.96);
  padding:12px 14px 16px;
  margin-bottom:calc(76px + env(safe-area-inset-bottom, 0px));
}
.astro-shell::before{
  content:"";position:absolute;inset:6px;border-radius:13px;pointer-events:none;
  border:1px solid rgba(184,140,56,.18);
}
.astro-badge{
  display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;
  font-size:11px;letter-spacing:.06em;color:#734c0b;background:rgba(246,210,118,.24);
  border:1px solid rgba(196,148,52,.42);font-variant-numeric:tabular-nums;
}

/* 星盘画布与控制 */
.astro-toolbar{display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;margin-bottom:8px;position:relative;z-index:2}
.astro-search{
  flex:1 1 150px;min-height:36px;padding:5px 12px;border-radius:999px;
  background:#ffffff;border:1px solid var(--line-control,#966f26);color:#1f1912;font-size:12.5px;
  box-shadow:inset 0 1px 4px rgba(120,88,32,.08);
}
.astro-search::placeholder{color:#675a4a}
.astro-seg{display:inline-flex;border-radius:999px;padding:2px;background:#f4eedf;border:1px solid var(--line-control,#966f26)}
.astro-seg button{min-height:32px;padding:3px 11px;border-radius:999px;border:0;background:none;color:#3f3529;font-size:11.5px;cursor:pointer}
.astro-seg button.is-on{background:linear-gradient(155deg,#fbe292,#e3b142);color:#241a0a;font-weight:700;box-shadow:inset 0 1px 0 rgba(255,253,240,.85)}
.astro-zbtns{display:inline-flex;gap:4px;flex-wrap:wrap;align-items:center}
.astro-zbtn{
  min-width:32px;min-height:32px;padding:0 6px;border-radius:999px;border:1px solid var(--line-control,#966f26);
  background:linear-gradient(180deg,#ffffff,#f7f1e3);color:#734c0b;font-size:13px;display:grid;place-items:center;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.95);cursor:pointer;
}
.astro-zbtn:hover{background:#fbf2da;color:#1f1912;border-color:var(--gold-accent,#9e6d12)}
.astro-zbtn:disabled{opacity:.42;cursor:not-allowed}
.astro-dir-toggle{
  min-height:32px;padding:4px 13px;border-radius:999px;font-size:12px;font-weight:600;
  background:linear-gradient(180deg,#ffffff,#f7f1e3);color:#3f3529;
  border:1px solid rgba(176,130,44,.36);box-shadow:inset 0 1px 0 rgba(255,255,255,.95);
  cursor:pointer;transition:all .15s var(--ease);
}
.astro-dir-toggle:hover{background:#fbf2da;border-color:#d4a23e;color:#1f1912}
.astro-dir-toggle.is-on{
  background:linear-gradient(155deg,#fbe292,#e3b142);color:#241a0a;
  border-color:#c99226;font-weight:700;
  box-shadow:0 2px 8px rgba(202,152,56,.22),inset 0 1px 0 rgba(255,253,240,.85);
}

.astro-lenses{display:flex;flex-direction:column;gap:5px;margin-bottom:8px;position:relative;z-index:2}
.astro-lens-row{display:flex;flex-wrap:wrap;gap:5px;align-items:center}
.astro-lens-k{font-size:10.5px;letter-spacing:.1em;color:#675a4a;min-width:36px;flex:0 0 auto}
.astro-pill{
  min-height:28px;padding:3px 9px;border-radius:999px;font-size:11.5px;flex:0 0 auto;
  background:#ffffff;border:1px solid var(--line-control,#966f26);color:#3f3529;cursor:pointer;
  transition:all .15s var(--ease);
}
.astro-pill:hover{border-color:var(--gold-accent,#9e6d12);color:#1f1912;background:#fdf8ea}
.astro-pill.is-on{background:linear-gradient(155deg,#fdf0c4,#f4d889);border-color:var(--gold-accent,#9e6d12);color:#2e2008;font-weight:700;box-shadow:0 2px 8px rgba(202,152,56,.22),inset 0 1px 0 rgba(255,253,242,.88)}

/* 状态横幅置于画布上方独立文档流，绝不遮挡星盘或文明铭文 */
.astro-hud-bar{
  display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px;
  margin-bottom:8px;padding:6px 10px;border-radius:12px;position:relative;z-index:2;
  background:rgba(248,242,228,.88);border:1px solid rgba(202,152,56,.44);
  box-shadow:0 4px 12px -8px rgba(120,88,32,.16),inset 0 1px 0 rgba(255,254,248,.9);
}
.astro-banner{
  font-size:11.5px;line-height:1.45;color:#5c3c08;font-weight:600;
}
.astro-nav-bar{display:inline-flex;gap:4px;align-items:center;flex-wrap:wrap}

.astro-stage-wrap{
  position:relative;display:flex;align-items:stretch;
  border-radius:14px;overflow:hidden;
  border:1px solid rgba(196,148,52,.46);
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.9),0 10px 24px -14px rgba(120,88,32,.20);
  background:#f8f2e2;
}
.astro-stage{
  position:relative;flex:1 1 auto;min-width:0;overflow:hidden;
  background:radial-gradient(circle at 50% 48%,#ffffff 0%,#fdfaf2 56%,#f5eedc 100%);
  height:clamp(260px, calc(100dvh - var(--astro-stage-top, 340px) - 84px - env(safe-area-inset-bottom, 0px)), 450px);
  touch-action:none;cursor:grab;
}
.astro-stage:active{cursor:grabbing}
.astro-canvas{display:block;width:100%;height:100%}
.astro-canvas:focus-visible{outline:3px solid #2b4c7e;outline-offset:-3px;border-radius:12px}
.astro-pan-pad{
  position:absolute;right:14px;bottom:14px;z-index:4;
  display:grid;grid-template-columns:repeat(3,30px);grid-template-rows:repeat(3,30px);
  gap:3px;align-items:center;justify-items:center;
}
.astro-pan-pad .astro-zbtn{
  width:30px;height:30px;min-width:30px;min-height:30px;padding:0;font-size:12px;font-weight:700;
  background:rgba(255,254,250,.94);
}
.astro-pan-center{
  width:24px;height:24px;border-radius:50%;
  border:1px solid rgba(176,130,44,.28);background:rgba(244,238,223,.55);
  pointer-events:none;
}
.astro-empty{
  position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;
  text-align:center;padding:20px;gap:8px;
  background:radial-gradient(circle at 50% 48%,rgba(255,253,247,.94) 0%,rgba(249,242,226,.92) 100%);
}
.astro-empty[hidden]{display:none}
.astro-empty-title{margin:0;font-family:var(--serif);font-size:16px;font-weight:700;color:#2c2214}
.astro-empty-desc{margin:0;max-width:320px;font-size:12px;line-height:1.6;color:#594d3e}
.astro-empty-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin-top:4px}
.astro-tooltip{
  position:absolute;left:0;top:0;pointer-events:auto;z-index:6;padding:7px 10px;border-radius:10px;
  background:rgba(255,254,250,.98);border:1px solid rgba(202,152,56,.65);
  color:#1f1912;font-size:11.5px;line-height:1.45;box-shadow:0 12px 24px rgba(100,72,24,.18);
  max-width:220px;transform:translate(-50%,calc(-100% - 8px));will-change:transform;
}
.astro-tooltip b{color:#734c0b;font-size:12.5px}
.astro-tooltip .t-sub{display:block;color:#594d3e;font-size:10.5px}

/* 星辰名录侧栏抽屉 */
.astro-dir{
  flex:0 0 33.333%;min-width:250px;max-width:340px;
  height:clamp(320px, 48dvh, 460px);
  border-left:1px solid rgba(196,148,52,.38);
  background:rgba(250,244,228,.96);
  display:flex;flex-direction:column;overflow:hidden;
  z-index:7;transition:opacity .15s var(--ease);
}
.astro-dir[hidden]{display:none}
.astro-dir-head{
  padding:10px 12px;border-bottom:1px solid rgba(196,148,52,.32);
  display:flex;align-items:center;justify-content:space-between;gap:8px;flex:0 0 auto;
}
.astro-dir-title{margin:0;font-size:12px;font-weight:700;color:#2c2214;letter-spacing:.03em}
.astro-dir-close{
  width:26px;height:26px;min-width:26px;min-height:26px;border-radius:50%;
  border:1px solid rgba(176,130,44,.36);background:#fdfbf5;color:#594d3e;
  font-size:15px;line-height:1;display:grid;place-items:center;cursor:pointer;flex:0 0 auto;
}
.astro-dir-close:hover{background:#fbf2da;color:#1f1912;border-color:#d4a23e}
.astro-dir-body{
  flex:1 1 auto;overflow-y:auto;padding:10px 12px;display:flex;flex-direction:column;gap:10px;
  scrollbar-width:thin;scrollbar-color:#decfa9 transparent;
}
.astro-dir-group{border:0;margin:0;padding:0}
.astro-dir-summary{
  list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:6px;
  padding:3px 2px;margin-bottom:5px;color:#594d3e;font-size:11px;font-weight:600;user-select:none;
}
.astro-dir-summary::-webkit-details-marker{display:none}
.astro-dir-summary::before{
  content:"▸";display:inline-block;margin-right:4px;font-size:10px;color:#8f6212;
  transition:transform .15s var(--ease);
}
.astro-dir-group[open] > .astro-dir-summary::before{transform:rotate(90deg)}
.astro-dir-civ{margin:0;font-size:11px;font-weight:600;color:#594d3e;display:inline;flex:1 1 auto}
.astro-dir-cnt{font-size:10.5px;color:#7a6b56;font-variant-numeric:tabular-nums}
.astro-dir-list{display:flex;flex-direction:column;gap:5px;padding-left:2px}
.astro-dir-item{
  width:100%;text-align:left;padding:8px 10px;border-radius:11px;
  background:#fdfbf5;border:1px solid rgba(176,130,44,.28);color:#1f1912;
  font-size:12px;font-weight:500;cursor:pointer;
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  transition:background .12s var(--ease),border-color .12s var(--ease);
}
.astro-dir-item:hover{background:#f6eedb;border-color:#d4a23e}
.astro-dir-item.is-selected{
  background:rgba(245,223,150,.48);border-color:#b88b28;font-weight:700;
  box-shadow:0 0 0 2px rgba(223,182,71,.36);
}
.astro-dir-dot{width:7px;height:7px;border-radius:50%;background:#b88b28;flex:0 0 auto}
.astro-dir-empty{margin:12px 2px;font-size:12px;color:#594d3e;line-height:1.6}

/* 星辰共鸣档案 */
.astro-dossier{
  margin-top:12px;padding:14px;border-radius:14px;position:relative;z-index:2;
  background:linear-gradient(160deg,#ffffff,#faf5e8);
  border:1px solid rgba(176,130,44,.32);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.95),0 8px 18px -12px rgba(120,88,32,.14);
}
.astro-dos-head{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.astro-glyph-orb{
  width:58px;height:58px;border-radius:50%;flex:0 0 auto;display:grid;place-items:center;
  background:radial-gradient(circle at 35% 30%,#ffffff,#f8ecd0);
  border:1px solid rgba(202,152,56,.58);font-size:28px;color:#734c0b;
  font-family:"Mystica Egypt","Mystica Hebrew","Mystica Deva","Mystica Runic","Mystica Sym1","Mystica Sym2",var(--serif);
  box-shadow:0 6px 14px -6px rgba(168,124,42,.24),inset 0 1px 0 rgba(255,255,255,.96);
}
.astro-dos-meta{flex:1 1 200px;min-width:0}
.astro-dos-title{font-family:var(--serif);font-size:19px;font-weight:700;color:#1f1912;margin:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.astro-dos-orig{font-size:12px;color:#594d3e;margin:2px 0 0}
.astro-dos-flavor{font-family:var(--serif);font-style:italic;font-size:13px;color:#734c0b;margin:8px 0 6px;padding-left:10px;border-left:2px solid rgba(212,162,62,.68)}
.astro-dos-meaning{font-size:12px;line-height:1.65;color:#3f3529;margin:0 0 10px}
.astro-dos-actions{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}
.astro-btn{
  min-height:36px;padding:6px 12px;border-radius:999px;font-size:12px;font-weight:600;
  background:linear-gradient(180deg,#ffffff,#f7f1e3);color:#1f1912;border:1px solid rgba(176,130,44,.36);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.95);
  transition:all .15s var(--ease);
}
.astro-btn:hover{background:#fbf2da;border-color:#d4a23e;color:#5c3c08}
.astro-btn.primary{background:linear-gradient(155deg,#fbe292,#e3b142);color:#241a0a;border-color:#c99226;font-weight:700;box-shadow:inset 0 1px 0 rgba(255,253,240,.85)}
.astro-btn.primary:hover{filter:brightness(1.04)}
.astro-sync-title{font-size:11px;letter-spacing:.12em;color:#8f6212;margin:0 0 8px;text-transform:uppercase;font-weight:700}
.astro-sync-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:7px}
.astro-sync-item{
  text-align:left;padding:8px 10px;border-radius:11px;
  background:#ffffff;border:1px solid rgba(176,130,44,.24);
  color:#1f1912;transition:all .15s var(--ease);
}
.astro-sync-item:hover{background:#fdf8ea;border-color:#d4a23e;transform:translateY(-1px)}
.astro-sync-top{display:flex;justify-content:space-between;align-items:baseline;gap:6px}
.astro-sync-name{font-weight:700;font-size:12.5px;color:#1f1912}
.astro-sync-trad{font-size:10.5px;color:#594d3e}
.astro-sync-why{font-size:11px;color:#8f6212;margin-top:3px}

@media (max-width:859px){
  .astro-dir{
    position:absolute;top:0;right:0;bottom:0;height:auto;
    width:min(86%,320px);max-width:320px;min-width:220px;
    background:#faf4e4;
    box-shadow:-10px 0 28px rgba(45,35,24,.18);
  }
}
@media (max-width:560px){
  .astro-shell{padding:10px 10px 14px}
  .astro-lens-row{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:2px}
  .astro-lens-row::-webkit-scrollbar{display:none}
  .astro-sync-list{grid-template-columns:1fr}
}
@media (pointer:coarse),(max-width:768px){
  .astro-zbtn{min-width:36px;min-height:36px}
  .astro-pan-pad{grid-template-columns:repeat(3,34px);grid-template-rows:repeat(3,34px);right:10px;bottom:10px}
  .astro-pan-pad .astro-zbtn{width:34px;height:34px;min-width:34px;min-height:34px}
}
@media (prefers-reduced-motion:reduce){
  .astro-dir,.astro-dir-item,.astro-dir-toggle,.astro-dir-summary::before,.astro-pill,.astro-btn,.astro-sync-item{transition:none!important}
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

  const { ctx, openCard, isMuted, goHome, announce: sharedAnnounce } = deps;
  const isSoundOn = () => (typeof isMuted === 'function' ? !isMuted() : Boolean(ctx.save?.sound));
  function navigateHome() {
    if (typeof goHome === 'function') {
      goHome();
      return;
    }
    if (typeof document !== 'undefined') {
      const homeBtn = document.querySelector('.dock-btn[data-view="home"]');
      if (homeBtn && typeof homeBtn.click === 'function') {
        homeBtn.click();
        return;
      }
    }
    if (typeof location !== 'undefined') location.hash = '#home';
  }
  const allCards = ctx.data && Array.isArray(ctx.data.cards) ? ctx.data.cards : [];
  const sets = ctx.pool ? ctx.pool.sets : [];

  // ── 1. 构建 800 颗星辰的确定性天球坐标（世界坐标系 [-1, 1] × [-1, 1]） ──
  const setOrder = sets.map((s) => s.id);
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
  const tierRing = { UR: 0.24, SSR: 0.4, SR: 0.56, R: 0.72, N: 0.86 };

  sets.forEach((s, sIdx) => {
    const baseAngle = sIdx * sectorArc - Math.PI / 2;
    const ids = s.ids || [];
    ids.forEach((id, i) => {
      const c = ctx.pool.card(id);
      if (!c) return;
      const h = hashStr(c.id);
      const jitterA = ((h % 1000) / 1000 - 0.5) * sectorArc * 0.78;
      const jitterR = (((h >>> 10) % 1000) / 1000 - 0.5) * 0.13;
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
      x: (h % 1000) / 500 - 1,
      y: ((h >>> 10) % 1000) / 500 - 1,
      s: 0.5 + ((h >>> 20) % 100) / 100,
      a: 0.12 + ((h >>> 24) % 40) / 100,
    };
  });

  // ── 2. 交互状态 ──
  const DIR_SESSION_KEY = 'mystica_astro_dir_open';
  let initialDirOpen = false;
  try {
    if (typeof sessionStorage !== 'undefined') {
      initialDirOpen = sessionStorage.getItem(DIR_SESSION_KEY) === '1';
    }
  } catch {}

  const state = {
    scope: 'all', // 'all' | 'owned'
    lens: { type: 'planet', value: '太阳' }, // 默认点亮「太阳 ☉」跨文明共鸣，开场即惊艳！
    searchQuery: '',
    directoryOpen: initialDirOpen,
    selectedId: 'egypt-aten', // 默认聚焦「太阳圆盘」，立刻展示跨文明连线
    focusedId: null, // 键盘聚焦星辰（独立于悬停，支持无鼠完整操作）
    hoveredId: null,
    cam: { x: 0, y: 0, zoom: 1 },
    dragging: false,
    dragMoved: false,
    dragStart: { x: 0, y: 0, cx: 0, cy: 0 },
    rafId: 0,
    pointerRafId: 0,
    pendingPointer: null,
    needsDraw: true,
    syncCache: new Map(),
  };

  function getSyncs(id) {
    if (!id) return [];
    if (state.syncCache.has(id)) return state.syncCache.get(id);
    const c = ctx.pool.card(id);
    const list = computeSynchronicities(c, allCards, { limit: 9, crossOnly: true });
    state.syncCache.set(id, list);
    return list;
  }

  function isOwned(id) {
    return Boolean(ctx.save?.cards?.[id]);
  }

  function isStarVisible(id) {
    return state.scope === 'all' || isOwned(id);
  }

  function getVisibleStars() {
    if (state.scope === 'all') return stars;
    return stars.filter((s) => isOwned(s.id));
  }

  function getOwnedCount() {
    let n = 0;
    for (let i = 0; i < stars.length; i++) {
      if (isOwned(stars[i].id)) n++;
    }
    return n;
  }

  function getEffectiveSelectedId() {
    if (!state.selectedId || !starById.has(state.selectedId)) return null;
    if (!isStarVisible(state.selectedId)) return null;
    return state.selectedId;
  }

  // ── 3. 初始 DOM 骨架 ──
  container.innerHTML = `
  <div class="astro-shell">
    <h2 class="sr-only">星图画布与控制</h2>
    <div class="astro-toolbar" role="toolbar" aria-label="星图控制栏">
      <input class="astro-search" id="astroSearch" type="search" placeholder="搜索符号：输入名称 / 原文 / 体系…" aria-label="在星图中搜索并定位符号" autocomplete="off">
      <div class="astro-seg" role="group" aria-label="显示范围">
        <button type="button" data-scope="all" class="is-on" aria-pressed="true">全部符号 ${stars.length}</button>
        <button type="button" data-scope="owned" aria-pressed="false">已收录</button>
      </div>
      <div class="astro-zbtns" role="group" aria-label="缩放与重置">
        <button class="astro-zbtn" id="astroZoomIn" type="button" aria-label="放大星图">＋</button>
        <button class="astro-zbtn" id="astroZoomOut" type="button" aria-label="缩小星图">－</button>
        <button class="astro-zbtn" id="astroReset" type="button" aria-label="重置视角">⌖</button>
      </div>
      <button class="astro-dir-toggle${state.directoryOpen ? ' is-on' : ''}" id="astroDirToggle" type="button" aria-expanded="${state.directoryOpen ? 'true' : 'false'}" aria-controls="astroDirectory">符号索引</button>
    </div>

    <div class="astro-lenses" id="astroLenses" role="region" aria-label="跨体系关联筛选"></div>

    <div class="astro-hud-bar">
      <div class="astro-banner" id="astroBanner" role="status" aria-live="polite" aria-atomic="true">正在计算关联连线…</div>
      <div class="astro-nav-bar" role="group" aria-label="符号切换">
        <button class="astro-zbtn" id="astroPrevStar" type="button" aria-label="上一个符号">‹</button>
        <button class="astro-zbtn" id="astroNextStar" type="button" aria-label="下一个符号">›</button>
      </div>
    </div>

    <p class="sr-only" id="astroKeyHint">星图键盘操作：方向键平移星图，加号放大，减号缩小，0 或 Home 重置视角，左中括号与右中括号切换上一个或下一个可见符号，Enter 打开当前选中符号的卡面，Escape 关闭悬停提示。</p>
    <div class="sr-only" id="astroLive" role="status" aria-live="polite" aria-atomic="true"></div>

    <div class="astro-stage-wrap" id="astroStageWrap">
      <div class="astro-stage" id="astroStage">
        <canvas class="astro-canvas" id="astroCanvas" tabindex="0" role="region" aria-roledescription="交互式星图画布" aria-label="古今符号跨体系交互式星图" aria-describedby="astroKeyHint"></canvas>
        <div class="astro-pan-pad" role="group" aria-label="星图平移控制">
          <span aria-hidden="true"></span>
          <button class="astro-zbtn" id="astroPanUp" type="button" aria-label="上移" title="上移">↑</button>
          <span aria-hidden="true"></span>
          <button class="astro-zbtn" id="astroPanLeft" type="button" aria-label="左移" title="左移">←</button>
          <span class="astro-pan-center" aria-hidden="true"></span>
          <button class="astro-zbtn" id="astroPanRight" type="button" aria-label="右移" title="右移">→</button>
          <span aria-hidden="true"></span>
          <button class="astro-zbtn" id="astroPanDown" type="button" aria-label="下移" title="下移">↓</button>
          <span aria-hidden="true"></span>
        </div>
        <div class="astro-empty" id="astroEmpty" hidden>
          <p class="astro-empty-title">暂无已收录符号</p>
          <p class="astro-empty-desc">当前「已收录」范围暂无符号。前往主页抽卡后，已收录符号将在此显示并生成跨体系关联。</p>
          <div class="astro-empty-actions">
            <button class="astro-btn primary" type="button" id="astroBackAll">切回全部符号</button>
            <button class="astro-btn" type="button" id="astroEmptyGoHome">前往主页抽卡</button>
          </div>
        </div>
        <div class="astro-tooltip" id="astroTooltip" hidden></div>
      </div>

      <aside class="astro-dir" id="astroDirectory" aria-label="符号索引"${state.directoryOpen ? '' : ' hidden'}>
        <div class="astro-dir-head">
          <h2 class="astro-dir-title" id="astroDirTitle">符号索引</h2>
          <button class="astro-dir-close" id="astroDirClose" type="button" aria-label="关闭符号索引">×</button>
        </div>
        <div class="astro-dir-body" id="astroDirBody"></div>
      </aside>
    </div>

    <div class="astro-dossier" id="astroDossier"></div>
  </div>`;

  const canvas = container.querySelector('#astroCanvas');
  const stage = container.querySelector('#astroStage');
  const tooltip = container.querySelector('#astroTooltip');
  const banner = container.querySelector('#astroBanner');
  const dossier = container.querySelector('#astroDossier');
  const lensesEl = container.querySelector('#astroLenses');
  const emptyEl = container.querySelector('#astroEmpty');
  const liveEl = container.querySelector('#astroLive');
  const dirEl = container.querySelector('#astroDirectory');
  const dirToggleBtn = container.querySelector('#astroDirToggle');
  const dirCloseBtn = container.querySelector('#astroDirClose');
  const dirTitleEl = container.querySelector('#astroDirTitle');
  const dirBodyEl = container.querySelector('#astroDirBody');
  const g2d = canvas.getContext('2d');

  function announce(text) {
    if (!text) return;
    if (typeof sharedAnnounce === 'function') {
      sharedAnnounce(text);
      return;
    }
    if (liveEl) liveEl.textContent = text;
  }

  // ── 4. 空间网格索引 + 缓存布局与滤镜（O(1) 命中测试与零每帧布局读取） ──
  const GRID_N = 16;
  const spatialGrid = Array.from({ length: GRID_N * GRID_N }, () => []);
  const cellOf = (v) => Math.max(0, Math.min(GRID_N - 1, Math.floor((v + 1) * 0.5 * GRID_N)));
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
      if (!bucket) {
        bucket = [];
        lensIndex[k].set(val, bucket);
      }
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

  let cachedW = 680;
  let cachedH = 340;
  let cachedLeft = 0;
  let cachedTop = 0;
  let lastStageTop = 0;
  let canvasLeft = 0;
  let canvasTop = 0;
  let geomDirty = false;
  let bgCacheKey = '';
  let starCacheKey = '';
  function syncStageGeometry() {
    let w = 0;
    let h = 0;
    if (typeof stage.getBoundingClientRect === 'function') {
      let rect = stage.getBoundingClientRect();
      if (rect && rect.width > 0 && rect.height > 0) {
        const scrollY = typeof window !== 'undefined' && window.scrollY ? window.scrollY : 0;
        const docTop = Math.round(rect.top + scrollY);
        if (
          docTop > 0 &&
          Math.abs(docTop - lastStageTop) > 1 &&
          stage.style &&
          typeof stage.style.setProperty === 'function'
        ) {
          lastStageTop = docTop;
          stage.style.setProperty('--astro-stage-top', `${docTop}px`);
          rect = stage.getBoundingClientRect();
        }
        w = Math.round(rect.width);
        h = Math.round(rect.height);
        cachedLeft = rect.left;
        cachedTop = rect.top;
      }
    }
    if (typeof canvas.getBoundingClientRect === 'function') {
      const cRect = canvas.getBoundingClientRect();
      if (cRect && (cRect.width > 0 || cRect.height > 0)) {
        canvasLeft = cRect.left;
        canvasTop = cRect.top;
      } else {
        canvasLeft = cachedLeft;
        canvasTop = cachedTop;
      }
    } else {
      canvasLeft = cachedLeft;
      canvasTop = cachedTop;
    }
    if (!w || !h) {
      w = stage.clientWidth || cachedW;
      h = stage.clientHeight || cachedH;
    }
    if (w !== cachedW || h !== cachedH) {
      cachedW = w;
      cachedH = h;
      bgCacheKey = '';
      starCacheKey = '';
    }
    geomDirty = false;
  }
  syncStageGeometry();

  if (typeof ResizeObserver === 'function') {
    try {
      new ResizeObserver(() => {
        syncStageGeometry();
        if (isSkyActive()) requestDraw();
      }).observe(stage);
    } catch {}
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener(
      'resize',
      () => {
        geomDirty = true;
        syncStageGeometry();
        if (isSkyActive()) requestDraw();
      },
      { passive: true }
    );
    window.addEventListener(
      'scroll',
      () => {
        geomDirty = true;
      },
      { passive: true }
    );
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
    cachedLensStars = state.scope === 'all' ? bucket : bucket.filter((s) => isOwned(s.id));
    cachedLensSet = new Set(cachedLensStars.map((s) => s.id));
    return { lensStars: cachedLensStars, lensSet: cachedLensSet };
  }

  let selCacheKey = '';
  let cachedSyncIdSet = new Set();
  let cachedTopSyncIds = new Set();
  let cachedSelSyncs = [];
  function getSelSyncData(selId) {
    if (!selId || !isStarVisible(selId)) {
      return { selSyncs: [], syncIdSet: new Set(), topSyncIds: new Set() };
    }
    const key = `${selId}|${state.scope}|${ctx.rev || 0}`;
    if (key === selCacheKey)
      return { selSyncs: cachedSelSyncs, syncIdSet: cachedSyncIdSet, topSyncIds: cachedTopSyncIds };
    selCacheKey = key;
    const raw = getSyncs(selId);
    cachedSelSyncs = state.scope === 'owned' ? raw.filter((x) => isOwned(x.card.id)) : raw;
    cachedSyncIdSet = new Set(cachedSelSyncs.map((x) => x.card.id));
    cachedTopSyncIds = new Set(cachedSelSyncs.slice(0, 4).map((x) => x.card.id));
    return { selSyncs: cachedSelSyncs, syncIdSet: cachedSyncIdSet, topSyncIds: cachedTopSyncIds };
  }

  function viewMetrics() {
    const w = cachedW;
    const h = cachedH;
    const padY = 24;
    const padX = Math.max(24, w < 520 ? 36 : 42);
    const safeRadius = Math.max(60, Math.min((w * 0.5 - padX) / 1.07, (h * 0.5 - padY) / 1.07));
    const scale = safeRadius * state.cam.zoom;
    return { w, h, cx: w / 2 + state.cam.x, cy: h / 2 + state.cam.y, scale };
  }

  function pickStar(clientX, clientY) {
    const px = clientX - canvasLeft;
    const py = clientY - canvasTop;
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
          if (d2 < bestD2) {
            bestD2 = d2;
            best = s;
          }
        }
      }
    }
    return best;
  }

  // ── 5. 画布渲染（双离屏静态缓存：天球背景 + 复合静态星景底图，按需脏标重绘） ──
  let bgCache = null;
  let bgCtx = null;
  let starCache = null;
  let starCtx = null;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      bgCache = document.createElement('canvas');
      bgCtx = bgCache && typeof bgCache.getContext === 'function' ? bgCache.getContext('2d') : null;
      starCache = document.createElement('canvas');
      starCtx = starCache && typeof starCache.getContext === 'function' ? starCache.getContext('2d') : null;
    } catch {
      bgCache = null;
      bgCtx = null;
      starCache = null;
      starCtx = null;
    }
  }

  function renderBgLayer(targetCtx, w, h, m) {
    // 日光鎏金穹顶辉光（明亮雪花石膏古星图底韵）
    const neb = targetCtx.createRadialGradient(m.cx, m.cy, m.scale * 0.04, m.cx, m.cy, m.scale * 1.12);
    neb.addColorStop(0, 'rgba(250,222,140,0.28)');
    neb.addColorStop(0.55, 'rgba(244,216,142,0.10)');
    neb.addColorStop(1, 'rgba(252,248,236,0)');
    targetCtx.fillStyle = neb;
    targetCtx.fillRect(0, 0, w, h);

    // 远景鎏金微尘（离屏缓存，稳态 0 开销）
    for (let i = 0; i < bgDust.length; i++) {
      const d = bgDust[i];
      const sx = w * 0.5 + d.x * w * 0.52;
      const sy = h * 0.5 + d.y * h * 0.52;
      targetCtx.fillStyle = `rgba(196,150,52,${(d.a * 0.55).toFixed(3)})`;
      targetCtx.beginPath();
      targetCtx.arc(sx, sy, d.s, 0, Math.PI * 2);
      targetCtx.fill();
    }

    targetCtx.save();
    targetCtx.translate(m.cx, m.cy);

    // 同心轨道圈（内 4 圈合批，外圈鎏金独立描边）
    targetCtx.beginPath();
    for (const rr of [0.24, 0.44, 0.66, 0.9]) {
      targetCtx.moveTo(m.scale * rr, 0);
      targetCtx.arc(0, 0, m.scale * rr, 0, Math.PI * 2);
    }
    targetCtx.strokeStyle = 'rgba(186,140,46,0.24)';
    targetCtx.lineWidth = 0.85;
    targetCtx.stroke();

    targetCtx.beginPath();
    targetCtx.arc(0, 0, m.scale * 0.99, 0, Math.PI * 2);
    targetCtx.strokeStyle = 'rgba(182,132,38,0.52)';
    targetCtx.lineWidth = 1.4;
    targetCtx.stroke();

    // 72 等分刻度（合批进入离屏静态背景层，避免闲置重绘）
    const rMaj = m.scale * 0.93;
    const rMin = m.scale * 0.96;
    const rOut = m.scale * 0.99;
    targetCtx.beginPath();
    for (let i = 0; i < 72; i += 6) {
      targetCtx.moveTo(TICK_COS[i] * rMaj, TICK_SIN[i] * rMaj);
      targetCtx.lineTo(TICK_COS[i] * rOut, TICK_SIN[i] * rOut);
    }
    targetCtx.strokeStyle = 'rgba(182,130,32,0.56)';
    targetCtx.lineWidth = 1.25;
    targetCtx.stroke();

    targetCtx.beginPath();
    for (let i = 0; i < 72; i++) {
      if (i % 6 === 0) continue;
      targetCtx.moveTo(TICK_COS[i] * rMin, TICK_SIN[i] * rMin);
      targetCtx.lineTo(TICK_COS[i] * rOut, TICK_SIN[i] * rOut);
    }
    targetCtx.strokeStyle = 'rgba(192,146,52,0.28)';
    targetCtx.lineWidth = 0.7;
    targetCtx.stroke();

    // 21 文明扇区分割线合批为单次 stroke
    targetCtx.beginPath();
    for (let i = 0; i < sectorMeta.length; i++) {
      const divA = sectorMeta[i].angle - sectorArc / 2;
      const ca = Math.cos(divA);
      const sa = Math.sin(divA);
      targetCtx.moveTo(ca * m.scale * 0.16, sa * m.scale * 0.16);
      targetCtx.lineTo(ca * m.scale * 0.92, sa * m.scale * 0.92);
    }
    targetCtx.strokeStyle = 'rgba(186,140,46,0.14)';
    targetCtx.lineWidth = 0.7;
    targetCtx.stroke();

    // 21 文明外环铭文（高对比乌墨刻字）
    targetCtx.font = `600 ${Math.max(9, Math.min(11, m.scale * 0.048))}px "PingFang SC","Noto Sans SC",sans-serif`;
    targetCtx.textAlign = 'center';
    targetCtx.textBaseline = 'middle';
    targetCtx.fillStyle = '#4a3b26';
    for (let i = 0; i < sectorMeta.length; i++) {
      const sec = sectorMeta[i];
      targetCtx.fillText(sec.name, Math.cos(sec.angle) * m.scale * 1.07, Math.sin(sec.angle) * m.scale * 1.07);
    }
    targetCtx.restore();
  }

  function ensureBgCache(w, h, dpr, m) {
    if (!bgCache || !bgCtx) return false;
    const key = `${w}|${h}|${dpr}|${m.cx.toFixed(1)}|${m.cy.toFixed(1)}|${m.scale.toFixed(2)}`;
    if (key === bgCacheKey) return true;
    bgCacheKey = key;
    bgCache.width = Math.round(w * dpr);
    bgCache.height = Math.round(h * dpr);
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bgCtx.clearRect(0, 0, w, h);
    renderBgLayer(bgCtx, w, h, m);
    return true;
  }

  let cachedStaticSpecials = [];

  function renderStarLayer(targetCtx, w, h, m, ownedOnly, dimAlpha, effectiveSelId) {
    const dimBatches = { N: [], R: [], SR: [], SSR: [], UR: [] };
    const ownedBatches = { N: [], R: [], SR: [], SSR: [], UR: [] };
    const ownedGlows = [];

    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      const owned = isOwned(s.id);
      if (ownedOnly && !owned) continue;
      const sx = m.cx + s.x * m.scale;
      const sy = m.cy + s.y * m.scale;
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;
      const bucket = owned ? ownedBatches : dimBatches;
      (bucket[s.card.rarity] || bucket.N).push(sx, sy, s.size);
      if (owned) ownedGlows.push(sx, sy, s.size * 2.3);
    }

    if (ownedGlows.length) {
      targetCtx.beginPath();
      for (let i = 0; i < ownedGlows.length; i += 3) {
        const x = ownedGlows[i];
        const y = ownedGlows[i + 1];
        const r = ownedGlows[i + 2];
        targetCtx.moveTo(x + r, y);
        targetCtx.arc(x, y, r, 0, Math.PI * 2);
      }
      targetCtx.fillStyle = 'rgba(218,168,54,0.18)';
      targetCtx.fill();
    }

    const drawBatch = (batches, alpha) => {
      targetCtx.globalAlpha = alpha;
      for (const tier of ['N', 'R', 'SR', 'SSR', 'UR']) {
        const arr = batches[tier];
        if (!arr.length) continue;
        targetCtx.beginPath();
        for (let i = 0; i < arr.length; i += 3) {
          const x = arr[i];
          const y = arr[i + 1];
          const r = arr[i + 2];
          targetCtx.moveTo(x + r, y);
          targetCtx.arc(x, y, r, 0, Math.PI * 2);
        }
        targetCtx.fillStyle = TIER_COLORS[tier];
        targetCtx.fill();
      }
      targetCtx.globalAlpha = 1;
    };
    drawBatch(dimBatches, dimAlpha);
    drawBatch(ownedBatches, 0.9);

    // ── 共振连线（滤镜星网：合批进入离屏静态星景层） ──
    const { lensStars, lensSet } = getLensData();
    if (lensStars.length >= 2) {
      const maxArcs = Math.min(lensStars.length, 46);
      targetCtx.beginPath();
      for (let i = 0; i < maxArcs; i++) {
        const a = lensStars[i];
        const b = lensStars[(i + 1) % maxArcs];
        if (a.card.system === b.card.system && maxArcs > 6) continue;
        targetCtx.moveTo(m.cx + a.x * m.scale, m.cy + a.y * m.scale);
        targetCtx.quadraticCurveTo(m.cx, m.cy, m.cx + b.x * m.scale, m.cy + b.y * m.scale);
      }
      targetCtx.strokeStyle = 'rgba(202,146,34,0.34)';
      targetCtx.lineWidth = 0.95;
      targetCtx.stroke();
    }

    // ── 锁定星辰的跨文明共时连线（预渲染至离屏静态星景层，稳态零渐变分配） ──
    const selStar = effectiveSelId ? starById.get(effectiveSelId) : null;
    const { selSyncs, syncIdSet } = getSelSyncData(selStar ? selStar.id : null);

    if (selStar) {
      const p0x = m.cx + selStar.x * m.scale;
      const p0y = m.cy + selStar.y * m.scale;
      for (let idx = 0; idx < selSyncs.length; idx++) {
        const target = starById.get(selSyncs[idx].card.id);
        if (!target || (ownedOnly && !isOwned(target.id))) continue;
        const p1x = m.cx + target.x * m.scale;
        const p1y = m.cy + target.y * m.scale;
        const grad = targetCtx.createLinearGradient(p0x, p0y, p1x, p1y);
        grad.addColorStop(0, 'rgba(210,140,18,0.92)');
        grad.addColorStop(0.5, 'rgba(116,70,194,0.62)');
        grad.addColorStop(1, 'rgba(210,140,18,0.88)');
        targetCtx.beginPath();
        targetCtx.moveTo(p0x, p0y);
        const ctrlX = (p0x + p1x) * 0.35 + m.cx * 0.3;
        const ctrlY = (p0y + p1y) * 0.35 + m.cy * 0.3;
        targetCtx.quadraticCurveTo(ctrlX, ctrlY, p1x, p1y);
        targetCtx.strokeStyle = grad;
        targetCtx.lineWidth = idx < 3 ? 1.85 : 1.2;
        targetCtx.stroke();
      }
    }

    const staticIds = new Set();
    if (selStar) staticIds.add(selStar.id);
    for (const id of syncIdSet) staticIds.add(id);
    for (const id of lensSet) staticIds.add(id);
    const specials = [];
    for (const id of staticIds) {
      const s = starById.get(id);
      if (!s) continue;
      if (ownedOnly && !isOwned(s.id)) continue;
      const sx = m.cx + s.x * m.scale;
      const sy = m.cy + s.y * m.scale;
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;
      specials.push(s);
    }
    cachedStaticSpecials = specials;
  }

  function ensureStarCache(w, h, dpr, m, ownedOnly, dimAlpha, effectiveSelId) {
    if (!starCache || !starCtx) return false;
    const lensKey = state.lens ? `${state.lens.type}:${state.lens.value}` : '';
    const key = `${w}|${h}|${dpr}|${m.cx.toFixed(1)}|${m.cy.toFixed(1)}|${m.scale.toFixed(2)}|${state.scope}|${lensKey}|${effectiveSelId || ''}|${dimAlpha}|${ctx.rev || 0}`;
    if (key === starCacheKey) return true;
    starCacheKey = key;
    starCache.width = Math.round(w * dpr);
    starCache.height = Math.round(h * dpr);
    starCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    starCtx.clearRect(0, 0, w, h);
    if (ensureBgCache(w, h, dpr, m)) {
      starCtx.drawImage(bgCache, 0, 0, w, h);
    } else {
      renderBgLayer(starCtx, w, h, m);
    }
    renderStarLayer(starCtx, w, h, m, ownedOnly, dimAlpha, effectiveSelId);
    return true;
  }

  let lastCanvasW = 0;
  let lastCanvasH = 0;
  let lastCanvasDpr = 0;
  function resizeCanvas() {
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    const w = cachedW;
    const h = cachedH;
    const rw = Math.round(w * dpr);
    const rh = Math.round(h * dpr);
    if (
      w !== lastCanvasW ||
      h !== lastCanvasH ||
      dpr !== lastCanvasDpr ||
      canvas.width !== rw ||
      canvas.height !== rh
    ) {
      if (canvas.width !== rw || canvas.height !== rh) {
        canvas.width = rw;
        canvas.height = rh;
      }
      g2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastCanvasW = w;
      lastCanvasH = h;
      lastCanvasDpr = dpr;
    }
    return { w, h, dpr };
  }

  function drawSky() {
    if (!g2d) return;
    const { w, h, dpr } = resizeCanvas();
    const m = viewMetrics();

    g2d.clearRect(0, 0, w, h);

    const ownedOnly = state.scope === 'owned';
    if (ownedOnly && getOwnedCount() === 0) {
      if (ensureBgCache(w, h, dpr, m)) {
        g2d.drawImage(bgCache, 0, 0, w, h);
      } else {
        renderBgLayer(g2d, w, h, m);
      }
      return; // 已藏视界 0 卡：不绘制任何未收录星辰或共鸣连线
    }

    // 1. 复合离屏静态星景（天球穹顶 + 刻度 + 800 星辰 + 共鸣星网 + 共时渐变连线：单次 drawImage）
    const dimAlpha = state.lens ? 0.24 : 0.48;
    const effectiveSelId = getEffectiveSelectedId();
    if (ensureStarCache(w, h, dpr, m, ownedOnly, dimAlpha, effectiveSelId)) {
      g2d.drawImage(starCache, 0, 0, w, h);
    } else {
      renderBgLayer(g2d, w, h, m);
      renderStarLayer(g2d, w, h, m, ownedOnly, dimAlpha, effectiveSelId);
    }

    const { lensSet } = getLensData();
    const selStar = effectiveSelId ? starById.get(effectiveSelId) : null;
    const { syncIdSet, topSyncIds } = getSelSyncData(selStar ? selStar.id : null);

    // 2. 仅绘制高光/选中/聚焦/悬停/共鸣星辰动态层（复用餐存 specials 列表，零全量扫描）
    const drawSpecialStar = (s) => {
      const owned = isOwned(s.id);
      if (ownedOnly && !owned) return;
      const sx = m.cx + s.x * m.scale;
      const sy = m.cy + s.y * m.scale;
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) return;

      const isSel = s.id === effectiveSelId;
      const isFoc = s.id === state.focusedId;
      const isSync = syncIdSet.has(s.id);
      const isLens = lensSet.has(s.id);
      const isHov = s.id === state.hoveredId;
      const highlighted = isSel || isFoc || isSync || isLens || isHov;
      const radius = (highlighted ? s.size * 1.45 : s.size) * (isSel ? 1.35 : 1);

      g2d.beginPath();
      g2d.arc(sx, sy, radius * (isSel ? 3.4 : 2.3), 0, Math.PI * 2);
      g2d.fillStyle = isSel ? 'rgba(246,194,68,0.42)' : isFoc ? 'rgba(43,76,126,0.28)' : 'rgba(232,180,62,0.26)';
      g2d.fill();

      g2d.beginPath();
      g2d.arc(sx, sy, Math.max(1.3, radius), 0, Math.PI * 2);
      g2d.fillStyle = isSel ? '#b8760a' : s.color;
      g2d.fill();
      if (isSel) {
        g2d.beginPath();
        g2d.arc(sx, sy, Math.max(1.2, radius * 0.45), 0, Math.PI * 2);
        g2d.fillStyle = '#fffdf4';
        g2d.fill();
      }

      if (isSel || (s.card.rarity === 'UR' && (highlighted || owned))) {
        const arm = radius * (isSel ? 3.2 : 2.1);
        g2d.strokeStyle = isSel ? 'rgba(176,118,12,0.92)' : 'rgba(184,50,118,0.62)';
        g2d.lineWidth = isSel ? 1.25 : 0.75;
        g2d.beginPath();
        g2d.moveTo(sx - arm, sy);
        g2d.lineTo(sx + arm, sy);
        g2d.moveTo(sx, sy - arm);
        g2d.lineTo(sx, sy + arm);
        g2d.stroke();
      }

      if (isFoc) {
        g2d.save();
        g2d.strokeStyle = '#2b4c7e';
        g2d.lineWidth = 2;
        g2d.beginPath();
        g2d.arc(sx, sy, Math.max(11, radius + 6), 0, Math.PI * 2);
        g2d.stroke();
        g2d.restore();
      }

      if (isSel || isFoc || (isSync && topSyncIds.has(s.id))) {
        g2d.font = isSel
          ? '700 12px "Songti SC","Noto Serif SC",serif'
          : '600 10.5px "PingFang SC","Noto Sans SC",sans-serif';
        g2d.textAlign = 'center';
        g2d.lineWidth = 3;
        g2d.strokeStyle = 'rgba(255,253,246,0.92)';
        g2d.strokeText(s.card.name_cn, sx, sy - radius - 7);
        g2d.fillStyle = isSel ? '#24190a' : '#523c1a';
        g2d.fillText(s.card.name_cn, sx, sy - radius - 7);
      }
    };

    const drawnIds = new Set();
    for (let i = 0; i < cachedStaticSpecials.length; i++) {
      const s = cachedStaticSpecials[i];
      drawnIds.add(s.id);
      drawSpecialStar(s);
    }
    if (state.focusedId && !drawnIds.has(state.focusedId) && isStarVisible(state.focusedId)) {
      const s = starById.get(state.focusedId);
      if (s) {
        drawnIds.add(s.id);
        drawSpecialStar(s);
      }
    }
    if (state.hoveredId && !drawnIds.has(state.hoveredId) && isStarVisible(state.hoveredId)) {
      const s = starById.get(state.hoveredId);
      if (s) drawSpecialStar(s);
    }

    // 锁定星辰的鎏金准星
    if (selStar) {
      const p0x = m.cx + selStar.x * m.scale;
      const p0y = m.cy + selStar.y * m.scale;
      g2d.save();
      g2d.translate(p0x, p0y);
      g2d.strokeStyle = 'rgba(184,124,18,0.86)';
      g2d.lineWidth = 1.25;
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
      return `<button class="astro-pill${on ? ' is-on' : ''}" type="button" aria-pressed="${on ? 'true' : 'false'}" data-lens-type="${esc(type)}" data-lens-val="${esc(value)}">${esc(label)}</button>`;
    };
    lensesEl.innerHTML = `
      <div class="astro-lens-row"><span class="astro-lens-k">行星</span>${PLANETS.map((p) => pill('planet', p.key, p.label)).join('')}</div>
      <div class="astro-lens-row"><span class="astro-lens-k">元素</span>${ELEMENTS.map((e) => pill('element', e.key, e.label)).join('')}<span class="astro-lens-k" style="margin-left:6px">金属</span>${METALS.slice(
        0,
        5
      )
        .map((m) => pill('metal', m, m))
        .join('')}</div>
      <div class="astro-lens-row"><span class="astro-lens-k">数字</span>${NUMBERS.map((n) => pill('number', n, '数 ' + n)).join('')}<span class="astro-lens-k" style="margin-left:6px">颜色</span>${COLORS.slice(
        0,
        4
      )
        .map((c) => pill('color', c, c))
        .join('')}</div>
    `;
    for (const btn of lensesEl.querySelectorAll('.astro-pill')) {
      btn.onclick = () => {
        const type = btn.dataset.lensType;
        const value = btn.dataset.lensVal;
        if (state.lens && state.lens.type === type && state.lens.value === value) {
          state.lens = null;
          announce('已关闭关联筛选');
        } else {
          state.lens = { type, value };
          const pl = PLANETS.find((p) => p.key === value);
          const el = ELEMENTS.find((e) => e.key === value);
          playChime(pl ? pl.freq : el ? el.freq : 493.9, isSoundOn());
          const matched = getLensData().lensStars;
          announce(`已开启筛选「${value}」，共 ${matched.length} 个关联符号`);
        }
        renderLenses();
        updateBanner();
        renderDirectory({ announceCount: state.directoryOpen });
        requestDraw();
      };
    }
  }

  // ── 6b. 星辰名录抽屉（按 21 文明分组，未筛选全量时折叠并惰性挂载子节点） ──
  function matchesSearch(star, q) {
    if (!q) return true;
    const c = star.card;
    const setShort = SET_SHORT[c.set] || '';
    return Boolean(
      c.name_cn?.toLowerCase().includes(q) ||
        c.name_orig?.toLowerCase().includes(q) ||
        c.tradition?.toLowerCase().includes(q) ||
        c.system?.toLowerCase().includes(q) ||
        setShort?.toLowerCase().includes(q)
    );
  }

  function getDirectoryStars() {
    const base = state.lens ? getLensData().lensStars : getVisibleStars();
    const q = state.searchQuery;
    if (!q) return base;
    return base.filter((s) => matchesSearch(s, q));
  }

  function buildDirButton(star, secName, effectiveSelId) {
    const c = star.card;
    const owned = isOwned(star.id);
    const isSel = star.id === effectiveSelId;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isSel ? 'astro-dir-item is-selected' : 'astro-dir-item';
    btn.dataset.starId = star.id;
    if (isSel) btn.setAttribute('aria-current', 'true');
    const statusText = owned ? '已收录' : '未收录';
    btn.innerHTML = `<span>${esc(c.name_cn)} · ${esc(c.rarity)} · ${statusText}<span class="sr-only">（${esc(secName)}）</span></span>${isSel ? '<span class="astro-dir-dot" aria-hidden="true"></span>' : ''}`;
    btn.onclick = () => {
      selectStar(star.id, true);
    };
    return btn;
  }

  function syncDirectorySelection() {
    if (!state.directoryOpen || !dirBodyEl) return;
    const effectiveSelId = getEffectiveSelectedId();
    for (const btn of dirBodyEl.querySelectorAll('.astro-dir-item')) {
      const isSel = btn.dataset.starId === effectiveSelId;
      btn.classList.toggle('is-selected', isSel);
      if (isSel) {
        btn.setAttribute('aria-current', 'true');
        if (!btn.querySelector('.astro-dir-dot')) {
          const dot = document.createElement('span');
          dot.className = 'astro-dir-dot';
          dot.setAttribute('aria-hidden', 'true');
          btn.appendChild(dot);
        }
      } else {
        btn.removeAttribute('aria-current');
        const dot = btn.querySelector('.astro-dir-dot');
        if (dot) dot.remove();
      }
    }
  }

  function renderDirectory({ announceCount = false } = {}) {
    if (!dirEl || !dirBodyEl) return;
    if (!state.directoryOpen) {
      dirBodyEl.innerHTML = '';
      return;
    }
    const matched = getDirectoryStars();
    const effectiveSelId = getEffectiveSelectedId();
    if (dirTitleEl) {
      const suffix = state.searchQuery
        ? `${matched.length} 个匹配符号`
        : state.lens
          ? `${matched.length} 个关联符号`
          : `${matched.length} 个符号`;
      dirTitleEl.textContent = `符号索引 · ${suffix}`;
    }
    dirBodyEl.innerHTML = '';
    if (!matched.length) {
      const p = document.createElement('p');
      p.className = 'astro-dir-empty';
      p.textContent =
        state.scope === 'owned' && getOwnedCount() === 0
          ? `当前「已收录」范围暂无符号，可切回「全部符号」浏览全部 ${stars.length} 个符号。`
          : '当前筛选条件下暂无匹配符号，可清空搜索词或切换属性筛选。';
      dirBodyEl.appendChild(p);
      if (announceCount) announce('符号索引：当前筛选条件下暂无匹配符号');
      return;
    }

    const bySet = new Map();
    for (let i = 0; i < matched.length; i++) {
      const s = matched[i];
      const sid = s.card.set || 'set-misc';
      let arr = bySet.get(sid);
      if (!arr) {
        arr = [];
        bySet.set(sid, arr);
      }
      arr.push(s);
    }

    const autoExpand = Boolean(state.lens || state.searchQuery || matched.length <= 80);
    const frag = document.createDocumentFragment();
    for (let i = 0; i < sectorMeta.length; i++) {
      const sec = sectorMeta[i];
      const groupStars = bySet.get(sec.id);
      if (!groupStars || !groupStars.length) continue;

      const details = document.createElement('details');
      details.className = 'astro-dir-group';
      details.dataset.sector = sec.id;

      const summary = document.createElement('summary');
      summary.className = 'astro-dir-summary';
      summary.innerHTML = `<h3 class="astro-dir-civ">${esc(sec.name)}</h3><span class="astro-dir-cnt">${groupStars.length}</span>`;
      details.appendChild(summary);

      const listEl = document.createElement('div');
      listEl.className = 'astro-dir-list';
      details.appendChild(listEl);

      let populated = false;
      const populate = () => {
        if (populated) return;
        populated = true;
        const selId = getEffectiveSelectedId();
        const lf = document.createDocumentFragment();
        for (let j = 0; j < groupStars.length; j++) {
          lf.appendChild(buildDirButton(groupStars[j], sec.name, selId));
        }
        listEl.appendChild(lf);
      };

      const hasSelected = Boolean(effectiveSelId && groupStars.some((s) => s.id === effectiveSelId));
      if (autoExpand || hasSelected) {
        details.open = true;
        populate();
      } else {
        details.addEventListener('toggle', () => {
          if (details.open) populate();
        });
      }

      frag.appendChild(details);
    }
    dirBodyEl.appendChild(frag);
    if (announceCount) {
      announce(`符号索引已更新，共 ${matched.length} 个符号`);
    }
  }

  function setDirectoryOpen(nextOpen, { restoreFocus = false, announceState = true } = {}) {
    state.directoryOpen = Boolean(nextOpen);
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(DIR_SESSION_KEY, state.directoryOpen ? '1' : '0');
      }
    } catch {}
    if (dirEl) dirEl.hidden = !state.directoryOpen;
    if (dirToggleBtn) {
      dirToggleBtn.classList.toggle('is-on', state.directoryOpen);
      dirToggleBtn.setAttribute('aria-expanded', state.directoryOpen ? 'true' : 'false');
    }
    renderDirectory({ announceCount: false });
    if (announceState) {
      const matched = state.directoryOpen ? getDirectoryStars().length : 0;
      announce(state.directoryOpen ? `已展开符号索引，共 ${matched} 个符号` : '已收起符号索引');
    }
    if (!state.directoryOpen && restoreFocus && dirToggleBtn && typeof dirToggleBtn.focus === 'function') {
      try {
        dirToggleBtn.focus({ preventScroll: true });
      } catch {}
    }
    if (typeof requestAnimationFrame === 'function' && !isReducedMotion()) {
      requestAnimationFrame(() => {
        syncStageGeometry();
        if (isSkyActive()) requestDraw();
      });
    } else {
      syncStageGeometry();
      if (isSkyActive()) requestDraw();
    }
  }

  function updateEmptyState() {
    const isEmpty = state.scope === 'owned' && getOwnedCount() === 0;
    if (emptyEl) emptyEl.hidden = !isEmpty;
    if (isEmpty) {
      hideStarTooltip();
      state.hoveredId = null;
      state.focusedId = null;
    }
    const prevBtn = container.querySelector('#astroPrevStar');
    const nextBtn = container.querySelector('#astroNextStar');
    if (prevBtn) prevBtn.disabled = isEmpty;
    if (nextBtn) nextBtn.disabled = isEmpty;
  }

  function updateBanner() {
    updateEmptyState();
    const ownedN = getOwnedCount();
    if (state.scope === 'owned' && ownedN === 0) {
      banner.textContent = `已收录范围：暂无已收录符号（0 / ${stars.length}），抽卡收录后即可查看关联`;
      return;
    }
    if (state.lens) {
      const matched = getLensData().lensStars;
      const trads = new Set(matched.map((s) => s.card.tradition));
      banner.textContent = `筛选「${state.lens.value}」：跨越 ${trads.size} 个文化传统 · 共 ${matched.length} 个符号`;
    } else {
      const effectiveSelId = getEffectiveSelectedId();
      if (effectiveSelId) {
        const c = ctx.pool.card(effectiveSelId);
        const { selSyncs } = getSelSyncData(effectiveSelId);
        banner.textContent = c
          ? `已选「${c.name_cn}」· 共 ${selSyncs.length} 条跨体系关联`
          : '点击任意节点查看跨体系关联';
      } else {
        banner.textContent = `共 ${stars.length} 个符号 · 已收录 ${ownedN} 个`;
      }
    }
  }

  // ── 7. 渲染符号关联档案 ──
  function renderDossier() {
    const ownedN = getOwnedCount();
    if (state.scope === 'owned' && ownedN === 0) {
      dossier.innerHTML = `
        <p class="muted" style="color:#594d3e;margin:0 0 10px">当前暂无已收录符号。前往主页抽卡后，即可在此查看关联。</p>
        <div class="astro-dos-actions" style="margin-bottom:0">
          <button class="astro-btn primary" type="button" id="astroDossierBackAll">切回全部符号</button>
          <button class="astro-btn" type="button" id="astroDossierGoHome">前往主页抽卡</button>
        </div>
      `;
      const backBtn = dossier.querySelector('#astroDossierBackAll');
      if (backBtn) backBtn.onclick = () => setScope('all');
      const homeBtn = dossier.querySelector('#astroDossierGoHome');
      if (homeBtn) homeBtn.onclick = () => navigateHome();
      return;
    }

    const effectiveSelId = getEffectiveSelectedId();
    const c = effectiveSelId ? ctx.pool.card(effectiveSelId) : null;
    if (!c) {
      dossier.innerHTML = `<p class="muted" style="color:#594d3e;margin:0">点击上方星图节点或使用方向键选择，查看与其他符号的属性关联。</p>`;
      return;
    }
    const { selSyncs: syncs } = getSelSyncData(c.id);
    const owned = isOwned(c.id);
    const glyphTxt = c.glyph && !String(c.glyph).startsWith('svg:') ? c.glyph : '✦';
    const metaBits = [
      c.tradition,
      c.system,
      c.era,
      isFilled(c.element) ? '元素·' + c.element : '',
      isFilled(c.planet) ? '行星·' + c.planet : '',
      isFilled(c.number) ? '数·' + c.number : '',
    ].filter(Boolean);

    dossier.innerHTML = `
      <div class="astro-dos-head">
        <div class="astro-glyph-orb" aria-hidden="true">${esc(glyphTxt)}</div>
        <div class="astro-dos-meta">
          <h2 class="astro-dos-title">${esc(c.name_cn)} <span class="astro-badge" style="font-size:10px;padding:2px 8px">${esc(c.rarity)} · ${owned ? '已收录' : '未收录'}</span></h2>
          <p class="astro-dos-orig">${esc(isFilled(c.name_orig) ? c.name_orig + ' · ' : '')}${esc(metaBits.join(' · '))}</p>
        </div>
      </div>
      ${isFilled(c.flavor) ? `<p class="astro-dos-flavor">「${esc(c.flavor)}」</p>` : ''}
      ${isFilled(c.meaning) ? `<p class="astro-dos-meaning">${esc(c.meaning)}</p>` : ''}
      <div class="astro-dos-actions">
        <button class="astro-btn primary" type="button" id="astroOpenCard">查看卡片</button>
        ${syncs.length ? `<button class="astro-btn" type="button" id="astroHopSync">查看关联符号</button>` : ''}
      </div>
      <h3 class="astro-sync-title">关联符号（共 ${syncs.length} 个）</h3>
      <div class="astro-sync-list">
        ${
          syncs.length
            ? syncs
                .map(
                  (syn) => `
          <button class="astro-sync-item" type="button" data-jump="${esc(syn.card.id)}">
            <div class="astro-sync-top">
              <span class="astro-sync-name">${esc(syn.card.name_cn)}</span>
              <span class="astro-sync-trad">${esc(syn.card.tradition)} · ${esc(syn.card.rarity)}</span>
            </div>
            <div class="astro-sync-why">${esc(syn.reasons.slice(0, 3).join(' · '))}</div>
          </button>
        `
                )
                .join('')
            : `<p style="font-size:12px;color:#594d3e;margin:0">${state.scope === 'owned' ? '当前已收录符号中暂无与之关联的条目，可切回「全部符号」查看完整关联。' : '当前筛选条件下暂无相关符号，可切换上方行星或元素筛选。'}</p>`
        }
      </div>
    `;

    const openBtn = dossier.querySelector('#astroOpenCard');
    if (openBtn) openBtn.onclick = () => openCard(c.id);
    const hopBtn = dossier.querySelector('#astroHopSync');
    if (hopBtn && syncs.length) {
      hopBtn.onclick = () => {
        const pick = syncs[Math.floor(Math.random() * Math.min(syncs.length, 4))];
        selectStar(pick.card.id, true);
      };
    }
    for (const b of dossier.querySelectorAll('[data-jump]')) {
      b.onclick = () => selectStar(b.dataset.jump, true);
    }
  }

  let lastTooltipKey = '';
  let tooltipHover = false;
  let tooltipHideTimer = 0;

  function clearTooltipTimer() {
    if (tooltipHideTimer) {
      clearTimeout(tooltipHideTimer);
      tooltipHideTimer = 0;
    }
  }

  function hideTooltipNow() {
    clearTooltipTimer();
    tooltipHover = false;
    tooltip.hidden = true;
    lastTooltipKey = '';
    if (state.hoveredId) {
      state.hoveredId = null;
      canvas.style.cursor = 'grab';
      requestDraw();
    }
  }

  function hideStarTooltip() {
    hideTooltipNow();
  }

  function scheduleHideTooltip() {
    clearTooltipTimer();
    tooltipHideTimer = setTimeout(() => {
      tooltipHideTimer = 0;
      if (!tooltipHover && !state.hoveredId) {
        tooltip.hidden = true;
        lastTooltipKey = '';
      }
    }, 150);
  }

  function showStarTooltip(star, localX, localY) {
    if (!star) {
      scheduleHideTooltip();
      return;
    }
    clearTooltipTimer();
    const owned = isOwned(star.id);
    const tx = Math.round(Math.max(88, Math.min(cachedW - 88, localX)));
    const ty = Math.round(Math.max(58, Math.min(cachedH - 12, localY)));
    const key = `${star.id}|${owned ? 1 : 0}`;
    if (key !== lastTooltipKey) {
      lastTooltipKey = key;
      tooltip.innerHTML = `<b>${esc(star.card.name_cn)}</b> · ${esc(star.card.rarity)}<span class="t-sub">${esc(star.card.tradition)} · ${esc(star.card.system)} · ${owned ? '已收录' : '未收录'}</span>`;
    }
    tooltip.style.transform = `translate3d(${tx}px,${ty}px,0) translate(-50%,calc(-100% - 8px))`;
    tooltip.hidden = false;
  }

  tooltip.addEventListener('pointerenter', () => {
    tooltipHover = true;
    clearTooltipTimer();
  });
  tooltip.addEventListener('pointerleave', () => {
    tooltipHover = false;
    scheduleHideTooltip();
  });

  function focusStar(id, { panTo = false, announceFocus = true } = {}) {
    if (!id || !starById.has(id) || !isStarVisible(id)) return;
    state.focusedId = id;
    const star = starById.get(id);
    if (panTo) {
      const m = viewMetrics();
      state.cam.x = -star.x * m.scale * 0.32;
      state.cam.y = -star.y * m.scale * 0.32;
    }
    const m = viewMetrics();
    showStarTooltip(star, m.cx + star.x * m.scale, m.cy + star.y * m.scale);
    if (announceFocus) {
      const visible = getVisibleStars();
      const idx = visible.indexOf(star);
      announce(
        formatStarAnnouncement(star.card, isOwned(star.id), {
          prefix: '聚焦符号',
          index: idx >= 0 ? idx : null,
          total: visible.length,
        })
      );
    }
    requestDraw();
  }

  function selectStar(id, panTo = false) {
    if (!starById.has(id) || !isStarVisible(id)) return;
    state.selectedId = id;
    state.focusedId = id;
    const star = starById.get(id);
    if (panTo) {
      const m = viewMetrics();
      state.cam.x = -star.x * m.scale * 0.32;
      state.cam.y = -star.y * m.scale * 0.32;
    }
    const el = ELEMENTS.find((e) => e.key === star.card.element);
    playChime(el ? el.freq : 523.3, isSoundOn());
    const { selSyncs } = getSelSyncData(id);
    announce(
      formatStarAnnouncement(star.card, isOwned(id), {
        prefix: '已选中符号',
        syncCount: selSyncs.length,
      })
    );
    updateBanner();
    renderDossier();
    syncDirectorySelection();
    requestDraw();
  }

  function stepStarLinear(delta) {
    const visible = getVisibleStars();
    if (!visible.length) {
      announce('当前范围暂无可定位的符号，可切换范围或清除筛选');
      return;
    }
    const curId = state.focusedId || getEffectiveSelectedId();
    const curIdx = curId ? visible.findIndex((s) => s.id === curId) : -1;
    const nextIdx =
      curIdx < 0 ? (delta >= 0 ? 0 : visible.length - 1) : (curIdx + delta + visible.length) % visible.length;
    selectStar(visible[nextIdx].id, false);
  }

  function stepStarDirection(dx, dy) {
    const visible = getVisibleStars();
    if (!visible.length) {
      announce('当前范围暂无可定位的符号，可切换范围或清除筛选');
      return;
    }
    const curId = state.focusedId || getEffectiveSelectedId();
    const cur = curId ? starById.get(curId) : null;
    if (!cur || !isStarVisible(cur.id)) {
      focusStar(visible[0].id, { panTo: false, announceFocus: true });
      return;
    }
    let best = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let i = 0; i < visible.length; i++) {
      const s = visible[i];
      if (s.id === cur.id) continue;
      const vx = s.x - cur.x;
      const vy = s.y - cur.y;
      const proj = vx * dx + vy * dy;
      if (proj <= 0.0001) continue;
      const perp = Math.abs(vx * dy - vy * dx);
      const score = proj + perp * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (best) {
      focusStar(best.id, { panTo: false, announceFocus: true });
    } else {
      stepStarLinear(dx + dy >= 0 ? 1 : -1);
    }
  }

  function panCamera(dx, dy, label) {
    state.cam.x += dx;
    state.cam.y += dy;
    hideTooltipNow();
    if (label) announce(label);
    requestDraw();
  }

  function zoomBy(factor) {
    state.cam.zoom = Math.max(0.72, Math.min(3.5, state.cam.zoom * factor));
    announce(`星图缩放 ${Math.round(state.cam.zoom * 100)}%`);
    requestDraw();
  }

  function resetView() {
    state.cam = { x: 0, y: 0, zoom: 1 };
    hideTooltipNow();
    announce('已重置星图视角');
    updateBanner();
    requestDraw();
  }

  function setScope(nextScope) {
    state.scope = nextScope === 'owned' ? 'owned' : 'all';
    for (const x of container.querySelectorAll('[data-scope]')) {
      const active = x.dataset.scope === state.scope;
      x.classList.toggle('is-on', active);
      x.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    if (state.scope === 'owned') {
      const visible = getVisibleStars();
      if (!visible.length) {
        state.selectedId = null;
        state.focusedId = null;
        state.hoveredId = null;
        announce('已切换至已收录范围，当前暂无已收录符号');
      } else {
        if (!getEffectiveSelectedId()) state.selectedId = visible[0].id;
        announce(`已切换至已收录范围，共 ${visible.length} 个已收录符号`);
      }
    } else {
      if (!state.selectedId || !starById.has(state.selectedId)) {
        state.selectedId = starById.has('egypt-aten') ? 'egypt-aten' : stars[0] ? stars[0].id : null;
      }
      announce(`已切换至全部符号，共 ${stars.length} 个符号`);
    }
    updateBanner();
    renderDossier();
    renderDirectory({ announceCount: state.directoryOpen });
    requestDraw();
  }

  // ── 8. 事件绑定 ──
  for (const b of container.querySelectorAll('[data-scope]')) {
    b.onclick = () => setScope(b.dataset.scope);
  }
  const emptyBackBtn = container.querySelector('#astroBackAll');
  if (emptyBackBtn) emptyBackBtn.onclick = () => setScope('all');
  const emptyHomeBtn = container.querySelector('#astroEmptyGoHome');
  if (emptyHomeBtn) emptyHomeBtn.onclick = () => navigateHome();

  if (dirToggleBtn) dirToggleBtn.onclick = () => setDirectoryOpen(!state.directoryOpen);
  if (dirCloseBtn) dirCloseBtn.onclick = () => setDirectoryOpen(false, { restoreFocus: true });

  container.querySelector('#astroZoomIn').onclick = () => zoomBy(1.25);
  container.querySelector('#astroZoomOut').onclick = () => zoomBy(1 / 1.25);
  container.querySelector('#astroReset').onclick = () => resetView();
  container.querySelector('#astroPrevStar').onclick = () => stepStarLinear(-1);
  container.querySelector('#astroNextStar').onclick = () => stepStarLinear(1);
  container.querySelector('#astroPanLeft').onclick = () => panCamera(48, 0, '星图已向左平移');
  container.querySelector('#astroPanRight').onclick = () => panCamera(-48, 0, '星图已向右平移');
  container.querySelector('#astroPanUp').onclick = () => panCamera(0, 48, '星图已向上平移');
  container.querySelector('#astroPanDown').onclick = () => panCamera(0, -48, '星图已向下平移');

  const searchEl = container.querySelector('#astroSearch');
  searchEl.addEventListener('input', () => {
    const raw = searchEl.value.trim();
    const q = raw.toLowerCase();
    state.searchQuery = q;
    if (state.directoryOpen) {
      renderDirectory({ announceCount: true });
    }
    if (!q) {
      updateBanner();
      return;
    }
    const poolList = getVisibleStars();
    const hit = poolList.find((s) => matchesSearch(s, q));
    if (hit) {
      selectStar(hit.id, true);
    } else {
      const msg = state.scope === 'owned' ? `未在已收录符号中找到「${raw}」` : `未找到匹配「${raw}」的符号`;
      banner.textContent = msg;
      announce(msg);
    }
  });

  // 键盘无障碍导航（无需鼠标或拖拽即可完整操作星图）
  canvas.addEventListener('focus', () => {
    const visible = getVisibleStars();
    if (!visible.length) {
      announce('已收录范围暂无符号，可切回全部符号浏览');
      return;
    }
    const targetId =
      state.focusedId && isStarVisible(state.focusedId) ? state.focusedId : getEffectiveSelectedId() || visible[0].id;
    focusStar(targetId, { panTo: false, announceFocus: true });
  });
  canvas.addEventListener('blur', () => {
    scheduleHideTooltip();
    requestDraw();
  });
  canvas.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
      e.preventDefault();
      if (k === 'ArrowLeft') panCamera(48, 0, '星图已向左平移');
      else if (k === 'ArrowRight') panCamera(-48, 0, '星图已向右平移');
      else if (k === 'ArrowUp') panCamera(0, 48, '星图已向上平移');
      else panCamera(0, -48, '星图已向下平移');
      return;
    }
    if (k === 'Enter' || k === ' ') {
      e.preventDefault();
      const targetId =
        getEffectiveSelectedId() || (state.focusedId && isStarVisible(state.focusedId) ? state.focusedId : null);
      if (targetId && typeof openCard === 'function') openCard(targetId);
      return;
    }
    if (k === '+' || k === '=') {
      e.preventDefault();
      zoomBy(1.25);
      return;
    }
    if (k === '-' || k === '_') {
      e.preventDefault();
      zoomBy(1 / 1.25);
      return;
    }
    if (k === '0' || k === 'Home' || k === 'r' || k === 'R') {
      e.preventDefault();
      resetView();
      return;
    }
    if (k === '[' || k === 'PageUp') {
      e.preventDefault();
      stepStarLinear(-1);
      return;
    }
    if (k === ']' || k === 'PageDown') {
      e.preventDefault();
      stepStarLinear(1);
      return;
    }
    if (k === 'Escape') {
      if (!tooltip.hidden) {
        e.preventDefault();
        hideTooltipNow();
      }
    }
  });

  // 画布指针交互（合帧 pointermove 悬停管线、点击锁定、拖拽平移、滚轮缩放；零 pointermove 布局读取）
  function cancelPendingPointer() {
    if (state.pointerRafId) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.pointerRafId);
      state.pointerRafId = 0;
    }
    state.pendingPointer = null;
  }

  function flushPointerHover() {
    state.pointerRafId = 0;
    const pt = state.pendingPointer;
    state.pendingPointer = null;
    if (!pt || state.dragging || !isSkyActive()) return;
    const hit = pickStar(pt.clientX, pt.clientY);
    const nextHoverId = hit ? hit.id : null;
    const hoverChanged = nextHoverId !== state.hoveredId;
    state.hoveredId = nextHoverId;
    if (hit) {
      showStarTooltip(hit, pt.clientX - cachedLeft, pt.clientY - cachedTop);
      if (hoverChanged) {
        canvas.style.cursor = 'pointer';
        requestDraw();
      }
    } else if (hoverChanged) {
      scheduleHideTooltip();
      canvas.style.cursor = 'grab';
      requestDraw();
    }
  }

  canvas.addEventListener('pointerenter', () => {
    if (geomDirty || cachedW <= 0 || cachedH <= 0) syncStageGeometry();
  });
  canvas.addEventListener('pointerleave', () => {
    cancelPendingPointer();
    if (!state.dragging && state.hoveredId !== null) {
      state.hoveredId = null;
      canvas.style.cursor = 'grab';
      requestDraw();
    }
    scheduleHideTooltip();
  });
  canvas.addEventListener('pointerdown', (e) => {
    cancelPendingPointer();
    if (geomDirty || cachedW <= 0 || cachedH <= 0) syncStageGeometry();
    hideTooltipNow();
    state.dragging = true;
    state.dragMoved = false;
    state.dragStart = { x: e.clientX, y: e.clientY, cx: state.cam.x, cy: state.cam.y };
    if (canvas.setPointerCapture)
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
  });
  canvas.addEventListener('pointermove', (e) => {
    if (state.dragging) {
      cancelPendingPointer();
      const dx = e.clientX - state.dragStart.x;
      const dy = e.clientY - state.dragStart.y;
      if (Math.hypot(dx, dy) > 5) state.dragMoved = true;
      state.cam.x = state.dragStart.cx + dx;
      state.cam.y = state.dragStart.cy + dy;
      requestDraw();
      hideTooltipNow();
      return;
    }
    state.pendingPointer = { clientX: e.clientX, clientY: e.clientY };
    if (!state.pointerRafId) {
      if (typeof requestAnimationFrame === 'function') {
        state.pointerRafId = requestAnimationFrame(flushPointerHover);
      } else {
        flushPointerHover();
      }
    }
  });
  const endDrag = (e) => {
    if (!state.dragging) return;
    state.dragging = false;
    if (!state.dragMoved) {
      const hit = pickStar(e.clientX, e.clientY);
      if (hit) selectStar(hit.id, false);
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', () => {
    cancelPendingPointer();
    state.dragging = false;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      state.cam.zoom = Math.max(0.72, Math.min(3.5, state.cam.zoom * factor));
      requestDraw();
    },
    { passive: false }
  );

  // ── 9. 按需脏标重绘生命周期（闲置零 rAF 空转，离屏/隐藏自动暂停） ──
  function isSkyActive() {
    if (ctx.view !== 'astrolabe') return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    return true;
  }
  function stopLoop() {
    cancelPendingPointer();
    if (state.rafId) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }
  }
  function tick() {
    state.rafId = 0;
    if (!isSkyActive() || !state.needsDraw) return;
    state.needsDraw = false;
    drawSky();
  }
  function syncLoop() {
    if (!isSkyActive()) {
      stopLoop();
      if (typeof document !== 'undefined' && document.hidden) suspendAstroAudio();
      return;
    }
    if (state.needsDraw) requestDraw();
  }
  function requestDraw() {
    state.needsDraw = true;
    if (!isSkyActive()) return;
    if (!state.rafId && typeof requestAnimationFrame === 'function') {
      state.rafId = requestAnimationFrame(tick);
    } else if (typeof requestAnimationFrame !== 'function') {
      state.needsDraw = false;
      drawSky();
    }
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', syncLoop);
  }

  renderLenses();
  updateBanner();
  renderDossier();
  renderDirectory({ announceCount: false });
  if (isSkyActive()) {
    state.needsDraw = false;
    drawSky();
  }

  controller = {
    container,
    refresh() {
      syncStageGeometry();
      starCacheKey = '';
      if (state.scope === 'owned' && !getEffectiveSelectedId()) {
        const visible = getVisibleStars();
        state.selectedId = visible.length ? visible[0].id : null;
        if (!visible.length) {
          state.focusedId = null;
          state.hoveredId = null;
        }
      }
      updateBanner();
      renderDossier();
      renderDirectory({ announceCount: false });
      if (isSkyActive()) requestDraw();
    },
    pause() {
      hideTooltipNow();
      stopLoop();
      suspendAstroAudio();
    },
    requestDraw() {
      requestDraw();
    },
    dismissTooltip() {
      hideTooltipNow();
    },
    isLoopRunning() {
      return state.rafId !== 0;
    },
    focusCard(id) {
      if (!starById.has(id)) return;
      if (!isStarVisible(id)) setScope('all');
      selectStar(id, true);
    },
  };
  return controller;
}
