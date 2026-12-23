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
.astro-badge{
  display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;
  font-size:11px;letter-spacing:.06em;color:#e7cf93;background:rgba(214,178,101,.11);
  border:1px solid rgba(214,178,101,.28);font-variant-numeric:tabular-nums;
}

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

@media (max-width:560px){
  .astro-stage{height:365px}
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

  const { ctx, openCard, isMuted } = deps;
  const isSoundOn = () => (typeof isMuted === 'function' ? !isMuted() : Boolean(ctx.save && ctx.save.sound));
  const allCards = ctx.data && Array.isArray(ctx.data.cards) ? ctx.data.cards : [];
  const sets = ctx.pool ? ctx.pool.sets : [];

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
    scope: 'all',              // 'all' | 'owned'
    lens: { type: 'planet', value: '太阳' }, // 默认点亮「太阳 ☉」跨文明共鸣，开场即惊艳！
    selectedId: 'egypt-aten',  // 默认聚焦「太阳圆盘」，立刻展示跨文明连线
    hoveredId: null,
    cam: { x: 0, y: 0, zoom: 1.02 },
    dragging: false,
    dragMoved: false,
    dragStart: { x: 0, y: 0, cx: 0, cy: 0 },
    rafId: 0,
    rot: 0,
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
    return Boolean(ctx.save && ctx.save.cards && ctx.save.cards[id]);
  }

  // ── 3. 初始 DOM 骨架 ──
  container.innerHTML = `
  <div class="astro-shell">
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
  </div>`;

  const canvas = container.querySelector('#astroCanvas');
  const stage = container.querySelector('#astroStage');
  const tooltip = container.querySelector('#astroTooltip');
  const banner = container.querySelector('#astroBanner');
  const dossier = container.querySelector('#astroDossier');
  const lensesEl = container.querySelector('#astroLenses');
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

  function ensureBgCache(w, h, dpr, m) {
    if (!bgCache || !bgCtx) return false;
    const key = `${w}|${h}|${dpr}|${m.cx.toFixed(1)}|${m.cy.toFixed(1)}|${m.scale.toFixed(2)}`;
    if (key === bgCacheKey) return true;
    bgCacheKey = key;
    bgCache.width = Math.round(w * dpr);
    bgCache.height = Math.round(h * dpr);
    bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    bgCtx.clearRect(0, 0, w, h);

    // 微弱星云辉光
    const neb = bgCtx.createRadialGradient(m.cx, m.cy, m.scale * 0.05, m.cx, m.cy, m.scale * 1.12);
    neb.addColorStop(0, 'rgba(130,96,214,0.12)');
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
    bgCtx.strokeStyle = 'rgba(214,178,101,0.32)';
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
    if (!g2d) return;
    const { w, h, dpr } = resizeCanvas();
    const m = viewMetrics();
    const t = state.rot;

    g2d.clearRect(0, 0, w, h);

    // 1. 静态天球背景（单次 drawImage）
    if (ensureBgCache(w, h, dpr, m)) {
      g2d.drawImage(bgCache, 0, 0, w, h);
    }

    // 2. 旋转元素（72 等分刻度合批为 2 次 stroke）
    g2d.save();
    g2d.translate(m.cx, m.cy);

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
      const isHov = s.id === state.hoveredId;
      if (isSel || isSync || isLens || isHov || s.card.rarity === 'UR') {
        specials.push({ s, sx, sy, owned, isSel, isSync, isLens, isHov });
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
      const { s, sx, sy, owned, isSel, isSync, isLens, isHov } = specials[i];
      const highlighted = isSel || isSync || isLens || isHov;
      const pulse = 0.86 + 0.14 * Math.sin(t * 2.2 + s.phase);
      const radius = (highlighted ? s.size * 1.45 : s.size) * (isSel ? 1.35 : 1) * pulse;
      const alpha = highlighted ? 1 : (owned ? 0.88 : dimAlpha);

      g2d.beginPath();
      g2d.arc(sx, sy, radius * (isSel ? 3.4 : 2.3), 0, Math.PI * 2);
      g2d.fillStyle = isSel
        ? 'rgba(255,222,132,0.30)'
        : (isSync || isLens ? 'rgba(242,202,112,0.20)' : 'rgba(190,175,255,0.11)');
      g2d.fill();

      g2d.beginPath();
      g2d.arc(sx, sy, Math.max(1.2, radius), 0, Math.PI * 2);
      g2d.globalAlpha = alpha;
      g2d.fillStyle = isSel ? '#fff8df' : s.color;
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

      if (isSel || (isSync && topSyncIds.has(s.id))) {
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
    updateBanner();
    renderDossier();
    requestDraw();
  }

  // ── 8. 事件绑定 ──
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
  let cachedStageRect = null;
  let lastTooltipId = null;
  canvas.addEventListener('pointerenter', () => { cachedStageRect = stage.getBoundingClientRect(); }, { passive: true });
  canvas.addEventListener('pointerleave', () => { cachedStageRect = null; }, { passive: true });
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', () => { cachedStageRect = null; }, { passive: true });
  }
  canvas.addEventListener('pointermove', e => {
    if (state.dragging) {
      const dx = e.clientX - state.dragStart.x;
      const dy = e.clientY - state.dragStart.y;
      if (Math.hypot(dx, dy) > 5) state.dragMoved = true;
      state.cam.x = state.dragStart.cx + dx;
      state.cam.y = state.dragStart.cy + dy;
      requestDraw();
      tooltip.hidden = true;
      lastTooltipId = null;
      return;
    }
    const hit = pickStar(e.clientX, e.clientY);
    const nextHoverId = hit ? hit.id : null;
    const hoverChanged = nextHoverId !== state.hoveredId;
    state.hoveredId = nextHoverId;
    if (hit) {
      const rect = cachedStageRect || (cachedStageRect = stage.getBoundingClientRect());
      tooltip.hidden = false;
      tooltip.style.left = `${Math.max(80, Math.min(rect.width - 80, e.clientX - rect.left))}px`;
      tooltip.style.top = `${Math.max(54, e.clientY - rect.top)}px`;
      if (lastTooltipId !== hit.id) {
        lastTooltipId = hit.id;
        tooltip.innerHTML = `<b>${esc(hit.card.name_cn)}</b> · ${esc(hit.card.rarity)}<span class="t-sub">${esc(hit.card.tradition)} · ${esc(hit.card.system)}</span>`;
      }
      if (hoverChanged) {
        canvas.style.cursor = 'pointer';
        requestDraw();
      }
    } else if (hoverChanged) {
      tooltip.hidden = true;
      lastTooltipId = null;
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

  // ── 9. 零空转动画生命周期（离屏、隐藏标签、减弱动效时完全停止 rAF） ──
  let lastTs = 0;
  function isSkyActive() {
    if (ctx.view !== 'astrolabe') return false;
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

  renderLenses();
  updateBanner();
  renderDossier();
  if (isSkyActive()) drawSky();
  syncLoop();

  controller = {
    container,
    refresh() {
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
      selectStar(id, true);
      syncLoop();
    },
  };
  return controller;
}
