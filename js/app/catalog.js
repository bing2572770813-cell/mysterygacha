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

const VOLUME_SETS = new Map(VOLUMES.map(v => [v.id, new Set(v.sets)]));

export const RARITY_RANK = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };

export const SEQ_SETS = new Set(['set-goetia', 'set-hexagrams', 'set-runes', 'set-tarot']);

export function volumeSetOf(volumeId) {
  return volumeId ? (VOLUME_SETS.get(volumeId) || null) : null;
}

/* 卡号：只有「本身就有序列」的体系用体系序号（柱号、卦序、卢恩序、塔罗序），
   其余体系的 number 是象征数字（如五行之数），直接拿来当卡号会撞号。 */
export function cardCode(card, pool) {
  if (!card) return 'MY-001';
  const setIds = (pool && typeof pool.set === 'function' ? pool.set(card.set)?.ids : null) || [];
  const seq = (SEQ_SETS.has(card.set) && /^\d+$/.test(String(card.number)))
    ? String(card.number)
    : String(Math.max(1, setIds.indexOf(card.id) + 1));
  const prefix = (card.set || '').replace('set-', '').slice(0, 2).toUpperCase() || 'MY';
  return `${prefix}-${seq.padStart(3, '0')}`;
}

function defaultHayOf(c) {
  return `${c.name_cn || ''} ${c.name_orig || ''} ${c.meaning || ''} ${c.system || ''} ${c.source || ''}`.toLowerCase();
}

function defaultScoreOf() {
  return { total: 0 };
}

export function filterAndSortCards(cards, opts = {}) {
  if (!Array.isArray(cards) || !cards.length) return [];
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
    hayOf = defaultHayOf,
    scoreOf = defaultScoreOf,
  } = opts;

  const volSets = volumeSetOf(volume);
  const favSet = favOnly ? (favIds instanceof Set ? favIds : new Set(favIds)) : null;
  const q = String(query || '').trim().toLowerCase();

  const list = cards.filter(c => {
    if (volSets && !volSets.has(c.set)) return false;
    if (favSet && !favSet.has(c.id)) return false;
    if (owned === 'owned' && !ownedCards[c.id]) return false;
    if (owned === 'unowned' && ownedCards[c.id]) return false;
    if (system && c.system !== system) return false;
    if (element && c.element !== element) return false;
    if (tier && c.rarity !== tier) return false;
    if (q && !hayOf(c).includes(q)) return false;
    return true;
  });

  if (!sort) return list;

  const indexed = list.map((c, i) => ({ c, i }));
  if (sort === 'rarity-desc' || sort === 'rarity-asc') {
    const dir = sort === 'rarity-desc' ? -1 : 1;
    indexed.sort((a, b) => (((RARITY_RANK[a.c.rarity] ?? 0) - (RARITY_RANK[b.c.rarity] ?? 0)) * dir) || (a.i - b.i));
  } else if (sort === 'count-desc') {
    indexed.sort((a, b) => ((ownedCards[b.c.id] || 0) - (ownedCards[a.c.id] || 0))
      || ((RARITY_RANK[b.c.rarity] ?? 0) - (RARITY_RANK[a.c.rarity] ?? 0))
      || (a.i - b.i));
  } else if (sort === 'unowned-first') {
    indexed.sort((a, b) => ((ownedCards[a.c.id] ? 1 : 0) - (ownedCards[b.c.id] ? 1 : 0)) || (a.i - b.i));
  } else if (sort === 'score-desc' || sort === 'queue') {
    const dir = sort === 'score-desc' ? -1 : 1;
    indexed.sort((a, b) => ((scoreOf(a.c).total - scoreOf(b.c).total) * dir) || (a.i - b.i));
  }
  return indexed.map(x => x.c);
}
