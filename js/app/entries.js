/* 著录派生数据：体系卡数、著录分、搜索串、单抽概率、体系图版、按需文案。 */
import { ctx } from './ctx.js';
import { levelState } from './store.js';

const Econ = window.MysticaEconomy;
const pool = ctx.pool;
const data = ctx.data;
const plates = ctx.plates;

/* 著录完备度：只统计可核查的字段覆盖与经典序列归属，不代表「重要性」。 */
const CANON_SIZE = {
  '易经六十四卦': 64, '老弗萨克': 24, '塔罗大阿卡纳': 22,
  '塔罗小阿卡纳': 56, '欧甘字母': 20, '七金属': 7, '七十二柱': 72, '所罗门七十二柱': 72,
};
const ATTR_KEYS = ['element','planet','metal','color','number','direction','era'];

// 著录评分与系统卡数只算一次：原来每张卡都要遍历全池，800 张时会退化成 O(n²)
const SYS_COUNT = new Map();
const SCORE_CACHE = new Map();
function systemCount(system) {
  let n = SYS_COUNT.get(system);
  if (n === undefined) {
    n = 0;
    for (const x of data.cards) if (x.system === system) n++;
    SYS_COUNT.set(system, n);
  }
  return n;
}
export function entryScore(c) {
  let hit = SCORE_CACHE.get(c.id);
  if (hit) return hit;
  const filled = ATTR_KEYS.filter(k => c[k] && c[k] !== '—').length;
  const canon = (systemCount(c.system) === CANON_SIZE[c.system]) ? 1 : 0;
  hit = { filled, canon, total: filled + canon };
  SCORE_CACHE.set(c.id, hit);
  return hit;
}

// 搜索用的拼接串也只建一次；文案按需加载后会清空重建
const HAY = new Map();
export function hayOf(c) {
  let h = HAY.get(c.id);
  if (h === undefined) {
    h = ((c.name_cn || '') + ' ' + (c.name_orig || '') + ' ' + (c.meaning || '') + ' ' + (c.system || '') + ' ' + (c.source || '')).toLowerCase();
    HAY.set(c.id, h);
  }
  return h;
}

/* ── 按需懒加载卡片深度文案（meaning / flavor / source）与体系图版（plates.json）── */
let loreLoaded = false;
let lorePromise = null;
const loreCache = new Map();

function hasEmbeddedLore() {
  const list = ctx.data && Array.isArray(ctx.data.cards) ? ctx.data.cards : [];
  if (!list.length) return false;
  const sample = list[0];
  return Boolean(sample && (sample.meaning !== undefined || sample.flavor !== undefined));
}

function applyLorePayload(raw) {
  if (!raw || typeof raw !== 'object') return false;
  if (raw.col && Array.isArray(raw.col.id)) {
    const ids = raw.col.id;
    const meanings = Array.isArray(raw.col.meaning) ? raw.col.meaning : [];
    const flavors = Array.isArray(raw.col.flavor) ? raw.col.flavor : [];
    const sources = Array.isArray(raw.col.source) ? raw.col.source : [];
    const relateds = Array.isArray(raw.col.related) ? raw.col.related : null;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (!id) continue;
      const entry = {
        meaning: meanings[i] ?? '',
        flavor: flavors[i] ?? '',
        source: sources[i] ?? '',
      };
      if (relateds && Array.isArray(relateds[i])) entry.related = relateds[i];
      loreCache.set(id, entry);
      const card = ctx.pool && typeof ctx.pool.card === 'function' ? ctx.pool.card(id) : null;
      if (card) {
        if (entry.meaning) card.meaning = entry.meaning;
        if (entry.flavor) card.flavor = entry.flavor;
        if (entry.source) card.source = entry.source;
        if (Array.isArray(entry.related)) card.related = entry.related;
      }
    }
    return true;
  }
  let applied = false;
  for (const [id, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    loreCache.set(id, entry);
    const card = ctx.pool && typeof ctx.pool.card === 'function' ? ctx.pool.card(id) : null;
    if (card) {
      if (entry.meaning) card.meaning = entry.meaning;
      if (entry.flavor) card.flavor = entry.flavor;
      if (entry.source) card.source = entry.source;
      if (Array.isArray(entry.related)) card.related = entry.related;
    }
    applied = true;
  }
  return applied;
}

async function readJsonFromCacheOrFetch(url) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (typeof caches !== 'undefined' && typeof caches.match === 'function') {
      try {
        const hit = await caches.match(url);
        if (hit && hit.ok) return await hit.json();
      } catch {}
    }
    return null;
  }
  if (typeof fetch !== 'function') return null;
  const res = await fetch(url);
  if (!res || !res.ok) throw new Error('fetch-failed:' + url);
  return res.json();
}

export function isLoreLoaded() {
  if (loreLoaded) return true;
  if (hasEmbeddedLore()) {
    loreLoaded = true;
    return true;
  }
  return false;
}

export function ensureLore() {
  if (isLoreLoaded()) return Promise.resolve(loreCache);
  if (lorePromise) return lorePromise;
  const url = (ctx.data && ctx.data.loreFile) || 'data/lore.json';
  lorePromise = readJsonFromCacheOrFetch(url)
    .then(raw => {
      if (raw && applyLorePayload(raw)) {
        loreLoaded = true;
        HAY.clear();
      } else {
        lorePromise = null;
      }
      return loreCache;
    })
    .catch(() => {
      lorePromise = null;
      return loreCache;
    });
  return lorePromise;
}

let platesLoaded = false;
let platesPromise = null;

export function isPlatesLoaded() {
  if (platesLoaded) return true;
  const map = ctx.plates || plates;
  if (map && Object.keys(map).length > 0) {
    platesLoaded = true;
    return true;
  }
  return false;
}

export function ensurePlates() {
  if (isPlatesLoaded()) return Promise.resolve(ctx.plates || plates);
  if (platesPromise) return platesPromise;
  platesPromise = readJsonFromCacheOrFetch('img/plates/plates.json')
    .then(raw => {
      const target = ctx.plates || plates;
      if (raw && typeof raw === 'object') {
        for (const [setId, entry] of Object.entries(raw)) {
          if (entry && typeof entry === 'object' && entry.file) {
            target[setId] = { file: entry.file };
          }
        }
        platesLoaded = true;
      } else {
        platesPromise = null;
      }
      return target;
    })
    .catch(() => {
      platesPromise = null;
      return ctx.plates || plates;
    });
  return platesPromise;
}

/* 一次撕开遇到这张卡的概率：本档概率 ÷ 本档张数（基础包）。随等级浮动。 */
export function oddsOf(c) {
  const t = pool.TIERS.indexOf(c.rarity);
  const p = Econ.levelOdds(levelState().level)[t] / 100;
  const n = (pool.byTier[t] || []).length || 1;
  return { p, oneIn: Math.max(1, Math.round(1 / (p / n))) };
}

/* 体系图版：卡详情里的一张公有领域原图，只标来源与许可，不做解释性编排。 */
export function plateHtml(c) {
  const map = ctx.plates || plates;
  const p = map && map[c.set];
  if (!p) return '';
  const set = pool.set(c.set);
  const label = set ? set.name : c.system;
  return `<figure class="plate">
    <a class="plate-shot" href="${p.file}" target="_blank" rel="noopener">
      <img src="${p.file}" alt="${label}体系图版" loading="lazy" decoding="async">
    </a>
  </figure>`;
}


