/* 图鉴分册、筛选排序与卡号格式化共享工具：
   供 js/app/views/binder.js、js/app/card.js、js/app/share.js 共用，纯逻辑无 DOM 依赖。 */

export const VOLUMES = [
  { id: 'cn', name: '中国册', sets: ['set-hexagrams', 'set-taoist'] },
  { id: 'eu', name: '欧洲册', sets: ['set-alchemy', 'set-metals', 'set-tarot', 'set-kabbalah', 'set-goetia'] },
  { id: 'north', name: '北陆册', sets: ['set-runes', 'set-norse', 'set-ogham', 'set-celtic'] },
  { id: 'med', name: '地中海册', sets: ['set-egypt', 'set-mesopotamia', 'set-slavic'] },
  { id: 'asia', name: '亚洲册', sets: ['set-mantra', 'set-eastasia'] },
  { id: 'amer', name: '新大陆册', sets: ['set-mesoamerica', 'set-polynesia', 'set-inuit'] },
  { id: 'afr', name: '非洲册', sets: ['set-africa'] },
  { id: 'misc', name: '散见册', sets: ['set-misc'] },
];

const VOLUME_SETS = new Map(VOLUMES.map((v) => [v.id, new Set(v.sets)]));

export const RARITY_RANK = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };

export const SEQ_SETS = new Set(['set-goetia', 'set-hexagrams', 'set-runes', 'set-tarot']);

export function volumeSetOf(volumeId) {
  return typeof volumeId === 'string' && volumeId ? VOLUME_SETS.get(volumeId) || null : null;
}

function safeText(v) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

/* 卡号：只有「本身就有序列」的体系用体系序号（柱号、卦序、卢恩序、塔罗序），
   其余体系的 number 是象征数字（如五行之数），直接拿来当卡号会撞号。 */
export function cardCode(card, pool) {
  if (!card || typeof card !== 'object') return 'MY-001';
  const setId = typeof card.set === 'string' ? card.set : '';
  const numStr = safeText(card.number);
  const setIds = (pool && typeof pool.set === 'function' ? pool.set(setId)?.ids : null) || [];
  const seq =
    SEQ_SETS.has(setId) && /^\d+$/.test(numStr)
      ? numStr
      : String(Math.max(1, Array.isArray(setIds) ? setIds.indexOf(card.id) + 1 : 1));
  const prefix = setId.replace(/^set-/, '').slice(0, 2).toUpperCase() || 'MY';
  return `${prefix}-${seq.padStart(3, '0')}`;
}

/* 搜索索引缓存：以卡片对象为键的 WeakMap 缓存预归一化搜索串，
   通过字段引用比对保证文案懒加载原地写回后自动失效重建，零内存泄漏。 */
const HAY_CACHE = new WeakMap();
const QUERY_CACHE = new Map();
const MAX_QUERY_CACHE = 64;

export function cardSearchHaystack(c) {
  if (!c || typeof c !== 'object') return '';
  const nameCn = c.name_cn;
  const nameOrig = c.name_orig;
  const tradition = c.tradition;
  const system = c.system;
  const element = c.element;
  const meaning = c.meaning;
  const flavor = c.flavor;
  const source = c.source;
  const era = c.era;

  const hit = HAY_CACHE.get(c);
  if (
    hit &&
    hit.nameCn === nameCn &&
    hit.nameOrig === nameOrig &&
    hit.tradition === tradition &&
    hit.system === system &&
    hit.element === element &&
    hit.meaning === meaning &&
    hit.flavor === flavor &&
    hit.source === source &&
    hit.era === era
  ) {
    return hit.hay;
  }

  const hay = [
    safeText(nameCn),
    safeText(nameOrig),
    safeText(tradition),
    safeText(system),
    safeText(element),
    safeText(meaning),
    safeText(flavor),
    safeText(source),
    safeText(era),
  ]
    .join(' ')
    .toLowerCase();

  HAY_CACHE.set(c, { nameCn, nameOrig, tradition, system, element, meaning, flavor, source, era, hay });
  return hay;
}

export function normalizeQueryTerms(query) {
  const raw = safeText(query);
  if (!raw) return [];
  const cached = QUERY_CACHE.get(raw);
  if (cached) return cached;

  const trimmed = raw.trim().toLowerCase();
  const terms = trimmed ? trimmed.split(/[\s\u3000]+/).filter(Boolean) : [];
  if (QUERY_CACHE.size >= MAX_QUERY_CACHE) {
    const oldestKey = QUERY_CACHE.keys().next().value;
    if (oldestKey !== undefined) QUERY_CACHE.delete(oldestKey);
  }
  QUERY_CACHE.set(raw, terms);
  return terms;
}

function evalCustomHay(fn, c) {
  try {
    const val = fn(c);
    return typeof val === 'string' ? val.toLowerCase() : safeText(val).toLowerCase();
  } catch {
    return '';
  }
}

function matchesTerms(hay, terms) {
  if (!hay) return false;
  for (let i = 0; i < terms.length; i++) {
    if (!hay.includes(terms[i])) return false;
  }
  return true;
}

function ownedCountOf(ownedCards, id) {
  if (!ownedCards || typeof ownedCards !== 'object' || id == null) return 0;
  if (!Object.prototype.hasOwnProperty.call(ownedCards, id)) return 0;
  const n = Number(ownedCards[id]);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function safeScoreTotal(scoreOf, c) {
  if (typeof scoreOf !== 'function') return 0;
  try {
    const res = scoreOf(c);
    const total = res && typeof res === 'object' ? Number(res.total) : Number(res);
    return Number.isFinite(total) ? total : 0;
  } catch {
    return 0;
  }
}

function toFavSet(favIds) {
  if (favIds instanceof Set) return favIds;
  if (Array.isArray(favIds)) return new Set(favIds);
  if (favIds && typeof favIds !== 'string' && typeof favIds[Symbol.iterator] === 'function') {
    return new Set(favIds);
  }
  return new Set();
}

export function filterAndSortCards(cards, opts = {}) {
  if (!Array.isArray(cards) || !cards.length) return [];
  const o = opts && typeof opts === 'object' ? opts : {};
  const {
    volume = '',
    favOnly = false,
    owned = '',
    system = '',
    element = '',
    tier = '',
    query = '',
    sort = '',
    ownedCards = {},
    favIds = [],
    hayOf,
    scoreOf,
  } = o;

  const volSets = volumeSetOf(volume);
  const favSet = favOnly ? toFavSet(favIds) : null;
  const terms = normalizeQueryTerms(query);
  const useCustomHay = typeof hayOf === 'function';
  const sysFilter = safeText(system);
  const elemFilter = safeText(element);
  const tierFilter = safeText(tier);

  const list = [];
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    if (!c || typeof c !== 'object') continue;
    if (volSets && !volSets.has(c.set)) continue;
    if (favSet && !favSet.has(c.id)) continue;
    if (owned === 'owned' && !ownedCountOf(ownedCards, c.id)) continue;
    if (owned === 'unowned' && ownedCountOf(ownedCards, c.id)) continue;
    if (sysFilter && c.system !== sysFilter) continue;
    if (elemFilter && c.element !== elemFilter) continue;
    if (tierFilter && c.rarity !== tierFilter) continue;
    if (terms.length) {
      const hay = useCustomHay ? evalCustomHay(hayOf, c) : cardSearchHaystack(c);
      if (!matchesTerms(hay, terms)) continue;
    }
    list.push(c);
  }

  if (!sort || list.length <= 1) return list;

  if (sort === 'rarity-desc' || sort === 'rarity-asc') {
    const dir = sort === 'rarity-desc' ? -1 : 1;
    const indexed = list.map((c, i) => ({ c, i, k: RARITY_RANK[c.rarity] ?? 0 }));
    indexed.sort((a, b) => (a.k - b.k) * dir || a.i - b.i);
    return indexed.map((x) => x.c);
  }
  if (sort === 'count-desc') {
    const indexed = list.map((c, i) => ({
      c,
      i,
      cnt: ownedCountOf(ownedCards, c.id),
      rk: RARITY_RANK[c.rarity] ?? 0,
    }));
    indexed.sort((a, b) => b.cnt - a.cnt || b.rk - a.rk || a.i - b.i);
    return indexed.map((x) => x.c);
  }
  if (sort === 'unowned-first') {
    const indexed = list.map((c, i) => ({ c, i, own: ownedCountOf(ownedCards, c.id) ? 1 : 0 }));
    indexed.sort((a, b) => a.own - b.own || a.i - b.i);
    return indexed.map((x) => x.c);
  }
  if (sort === 'score-desc' || sort === 'queue') {
    const dir = sort === 'score-desc' ? -1 : 1;
    const indexed = list.map((c, i) => ({ c, i, s: safeScoreTotal(scoreOf, c) }));
    indexed.sort((a, b) => (a.s - b.s) * dir || a.i - b.i);
    return indexed.map((x) => x.c);
  }
  return list;
}
