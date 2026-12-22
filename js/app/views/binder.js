/* 图鉴：分册、档位、筛选、搜索、翻页。 */
import { ctx } from './../ctx.js';
import { $, esc } from './../dom.js';
import { entryScore, hayOf } from './../entries.js';
import { openCard } from './../card.js';
import { FEATURES } from './../features.js';

const Face = window.MysticaFace;
const pool = ctx.pool;
const data = ctx.data;

/* 筛选项集中在一个对象里，外部（自检钩子）改它再重画。 */
export const bstate = { tab: 'all', tier: '', volume: '', owned: '', sort: '', page: 0, sig: '' };
const PAGE_SIZE = 60;
const RARITY_RANK = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };
const SORT_OPTIONS = [
  ['', '默认顺序'],
  ['rarity-desc', '稀有度从高到低'],
  ['rarity-asc', '稀有度从低到高'],
  ['count-desc', '持有数从多到少'],
  ['unowned-first', '优先显示未收录'],
];
const OWNED_OPTIONS = [
  ['', '全部状态'],
  ['owned', '已收录'],
  ['unowned', '未收录'],
];

const showCompletenessSort = () => !!(FEATURES.craftSort || FEATURES.sortCompleteness);

function ensureFilterControls() {
  const sb = $('sortBy');
  if (sb && !sb.dataset.ready) {
    const showQueue = showCompletenessSort();
    sb.innerHTML = SORT_OPTIONS.map(([v, label]) => `<option value="${v}">${label}</option>`).join('')
      + `<option value="queue" id="sortQueue"${showQueue ? '' : ' hidden'}>按资料完整度</option>`;
    sb.dataset.ready = '1';
  }
  let fo = $('filterOwned');
  if (!fo && sb && sb.parentElement) {
    fo = document.createElement('select');
    fo.id = 'filterOwned';
    fo.setAttribute('aria-label', '按收录状态筛选');
    fo.innerHTML = OWNED_OPTIONS.map(([v, label]) => `<option value="${v}">${label}</option>`).join('');
    sb.parentElement.appendChild(fo);
  }
  if (fo) {
    fo.value = bstate.owned;
    fo.onchange = () => { bstate.owned = fo.value; bstate.page = 0; renderBinder(); };
  }
}

const VOLUMES = [
  { id: 'cn', name: '中国册', sets: ['set-hexagrams', 'set-taoist'] },
  { id: 'eu', name: '欧洲册', sets: ['set-alchemy', 'set-metals', 'set-tarot', 'set-kabbalah', 'set-goetia'] },
  { id: 'north', name: '北陆册', sets: ['set-runes', 'set-norse', 'set-ogham', 'set-celtic'] },
  { id: 'med', name: '地中海册', sets: ['set-egypt', 'set-mesopotamia', 'set-slavic'] },
  { id: 'asia', name: '亚洲册', sets: ['set-mantra', 'set-eastasia'] },
  { id: 'amer', name: '新大陆册', sets: ['set-mesoamerica', 'set-polynesia', 'set-inuit'] },
  { id: 'afr', name: '非洲册', sets: ['set-africa'] },
  { id: 'misc', name: '散见册', sets: ['set-misc'] },
];

function renderPager(pages) {
  const nav = $('binderPager');
  if (pages <= 1) { nav.hidden = true; return; }
  nav.hidden = false;
  nav.innerHTML = `<button class="pager-btn" data-page="prev" type="button" ${bstate.page === 0 ? 'disabled' : ''}>上一页</button>
    <span class="pager-info">${bstate.page + 1} / ${pages}</span>
    <button class="pager-btn" data-page="next" type="button" ${bstate.page >= pages - 1 ? 'disabled' : ''}>下一页</button>`;
  nav.querySelectorAll('[data-page]').forEach(b => {
    b.onclick = () => {
      bstate.page += b.dataset.page === 'next' ? 1 : -1;
      if (bstate.page < 0) bstate.page = 0;
      renderBinder();
      window.scrollTo({ top: 120, behavior: 'smooth' });
    };
  });
}

function renderVolumes() {
  const save = ctx.save;
  const el3 = $('volumeRow');
  if (!el3) return;
  const count = id => {
    if (!id) return [Object.keys(save.cards).length, pool.size];
    const v = VOLUMES.find(x => x.id === id);
    const ids = v.sets.flatMap(s => pool.set(s)?.ids || []);
    return [ids.filter(x => save.cards[x]).length, ids.length];
  };
  const titleOf = id => (VOLUMES.find(x => x.id === id)?.sets || [])
    .map(s => pool.set(s)?.name || s).join('、');
  el3.innerHTML = [['', '全册'], ...VOLUMES.map(v => [v.id, v.name])].map(([id, name]) => {
    const [a, b] = count(id);
    const title = titleOf(id);
    return `<button class="volume${bstate.volume === id ? ' is-on' : ''}" data-vol="${esc(id)}" type="button"${title ? ` title="${esc(title)}"` : ''}>
      <span class="volume-name">${esc(name)}</span><span class="volume-count">${a}/${b}</span></button>`;
  }).join('');
  el3.querySelectorAll('[data-vol]').forEach(b => {
    b.onclick = () => { bstate.volume = b.dataset.vol; bstate.page = 0; renderBinder(); };
  });
}

function renderTierPills() {
  ensureFilterControls();
  const sb = $('sortBy');
  const sq = $('sortQueue');
  if (sq) sq.hidden = !showCompletenessSort();
  if (sb) { sb.value = bstate.sort; sb.onchange = () => { bstate.sort = sb.value; bstate.page = 0; renderBinder(); }; }
  const items = [['', '全档'], ['N', 'N'], ['R', 'R'], ['SR', 'SR'], ['SSR', 'SSR'], ['UR', 'UR']];
  $('tierPills').innerHTML = items
    .map(([v, label]) => `<button class="rarity-pill r-${esc(v || 'all')}${bstate.tier === v ? ' is-on' : ''}" data-tier="${esc(v)}" type="button"><i></i>${esc(label)}</button>`)
    .join('');
  $('tierPills').querySelectorAll('[data-tier]').forEach(b => {
    b.onclick = () => { bstate.tier = b.dataset.tier; bstate.page = 0; renderBinder(); };
  });
}

let lastStatsSig = '';
let lastSysFilterKey = '';
const sysOpen = new Map();
let lastSysGroups = new Map();

function cardHtmlFor(c, save, favSet) {
  return Face.miniCard(c, { owned: !!save.cards[c.id], fav: favSet.has(c.id) });
}

function toggleSysGroup(btn) {
  const sys = btn.dataset.groupSys;
  if (!sys) return;
  const nextOpen = btn.getAttribute('aria-expanded') !== 'true';
  sysOpen.set(sys, nextOpen);
  btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
  const ctrlId = btn.getAttribute('aria-controls');
  const panel = ctrlId ? $(ctrlId) : null;
  if (!panel) return;
  if (nextOpen) {
    if (!panel.dataset.loaded) {
      const save = ctx.save;
      const favSet = new Set(save.fav);
      const arr = lastSysGroups.get(sys) || [];
      panel.innerHTML = arr.map(c => cardHtmlFor(c, save, favSet)).join('');
      panel.dataset.loaded = '1';
    }
    panel.hidden = false;
  } else {
    panel.hidden = true;
  }
}

function ensureGridDelegation(grid) {
  if (!grid || grid.dataset.delegated) return;
  grid.dataset.delegated = '1';
  grid.addEventListener('click', e => {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;
    const cardBtn = target.closest('[data-card]');
    if (cardBtn && (!grid.contains || grid.contains(cardBtn))) {
      openCard(cardBtn.dataset.card);
      return;
    }
    const groupBtn = target.closest('[data-group-sys]');
    if (groupBtn && (!grid.contains || grid.contains(groupBtn))) {
      toggleSysGroup(groupBtn);
    }
  });
}

function renderBinderStats(ownedCount) {
  const save = ctx.save;
  const el = $('binderStats');
  if (!el) return;
  const statsSig = `${ownedCount}|${ctx.rev}`;
  if (statsSig === lastStatsSig && el.innerHTML) return;
  lastStatsSig = statsSig;
  const owned = ownedCount;
  const total = pool.size;
  const pct = Math.floor((owned / total) * 100);
  const nextMs = [25, 50, 75, 100].find(m => owned < Math.ceil(total * m / 100));
  const need = nextMs ? Math.ceil(total * nextMs / 100) - owned : 0;
  // 最接近集齐的一套
  let best = null;
  for (const s of pool.sets) {
    if (s.ids.length < 4) continue;  // 少于 4 张的不算成套，不进推荐（避免「差 2 张」这种劣质建议）
    const miss = s.ids.filter(id => !save.cards[id]).length;
    if (!best || miss < best.miss) best = { name: s.name, miss };
  }
  const parts = [
    `已收录 <b>${owned}</b> / ${total}（${pct}%）`,
    nextMs ? `距 ${nextMs}% 里程碑还差 <b>${need}</b> 张` : '已全收集',
    best && best.miss <= 5 ? `最接近集齐：<b>${esc(best.name)}</b> 差 ${best.miss} 张` : '',
  ].filter(Boolean);
  el.innerHTML = parts.join('　·　');
}

export function renderBinder() {
  const save = ctx.save;
  const ownedCount = Object.keys(save.cards).length;
  const sig = [bstate.tab, bstate.tier, bstate.volume, bstate.owned, bstate.sort, bstate.page,
    $('filterSystem').value, $('filterElement').value, $('search').value,
    save.fav.length, ownedCount, ctx.rev].join('|');
  if (sig === bstate.sig && $('binderGrid') && $('binderGrid').childElementCount) return;
  bstate.sig = sig;
  renderBinderStats(ownedCount);
  const system = $('filterSystem').value;
  const element = $('filterElement').value;
  const q = $('search').value.trim().toLowerCase();
  const vol = VOLUMES.find(v => v.id === bstate.volume);
  const volSets = vol ? new Set(vol.sets) : null;
  const favSet = new Set(save.fav);
  const list = data.cards.filter(c => {
    if (volSets && !volSets.has(c.set)) return false;
    if (bstate.tab === 'fav' && !favSet.has(c.id)) return false;
    if (bstate.owned === 'owned' && !save.cards[c.id]) return false;
    if (bstate.owned === 'unowned' && save.cards[c.id]) return false;
    if (system && c.system !== system) return false;
    if (element && c.element !== element) return false;
    if (bstate.tier && c.rarity !== bstate.tier) return false;
    if (q && !hayOf(c).includes(q)) return false;
    return true;
  });
  if (bstate.sort) {
    const indexed = list.map((c, i) => ({ c, i }));
    if (bstate.sort === 'rarity-desc' || bstate.sort === 'rarity-asc') {
      const dir = bstate.sort === 'rarity-desc' ? -1 : 1;
      indexed.sort((a, b) => (((RARITY_RANK[a.c.rarity] ?? 0) - (RARITY_RANK[b.c.rarity] ?? 0)) * dir) || (a.i - b.i));
    } else if (bstate.sort === 'count-desc') {
      indexed.sort((a, b) => ((save.cards[b.c.id] || 0) - (save.cards[a.c.id] || 0))
        || ((RARITY_RANK[b.c.rarity] ?? 0) - (RARITY_RANK[a.c.rarity] ?? 0))
        || (a.i - b.i));
    } else if (bstate.sort === 'unowned-first') {
      indexed.sort((a, b) => ((save.cards[a.c.id] ? 1 : 0) - (save.cards[b.c.id] ? 1 : 0)) || (a.i - b.i));
    } else if (bstate.sort === 'score-desc' || bstate.sort === 'queue') {
      const dir = bstate.sort === 'score-desc' ? -1 : 1;
      indexed.sort((a, b) => ((entryScore(a.c).total - entryScore(b.c).total) * dir) || (a.i - b.i));
    }
    list.splice(0, list.length, ...indexed.map(x => x.c));
  }
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (bstate.page >= pages) bstate.page = pages - 1;
  const pageList = list.slice(bstate.page * PAGE_SIZE, (bstate.page + 1) * PAGE_SIZE);
  renderVolumes();
  renderTierPills();
  $('tabAll').classList.toggle('is-on', bstate.tab === 'all');
  $('tabFav').classList.toggle('is-on', bstate.tab === 'fav');
  $('tabSys').classList.toggle('is-on', bstate.tab === 'sys');
  $('binderCount').textContent = `显示 ${list.length} / ${pool.size} · 已收录 ${ownedCount} · 收藏 ${save.fav.length}`;
  const grid = $('binderGrid');
  ensureGridDelegation(grid);
  const cardHtml = c => cardHtmlFor(c, save, favSet);
  if (bstate.tab === 'sys') {
    const groups = new Map();
    for (const c of list) {
      if (!groups.has(c.system)) groups.set(c.system, []);
      groups.get(c.system).push(c);
    }
    lastSysGroups = groups;
    const filterKey = [bstate.tier, bstate.volume, bstate.owned, system, element, q].join('|');
    if (filterKey !== lastSysFilterKey) {
      sysOpen.clear();
      lastSysFilterKey = filterKey;
    }
    const hasNarrowFilter = Boolean(q || system || element || bstate.tier || bstate.volume || bstate.owned);
    const autoExpand = hasNarrowFilter && list.length <= PAGE_SIZE;
    grid.innerHTML = [...groups.entries()].map(([sys, arr], idx) => {
      const open = sysOpen.has(sys) ? sysOpen.get(sys) : (autoExpand || idx === 0);
      const panelId = `binder-grp-${idx}`;
      let ownedInGroup = 0;
      for (const x of arr) if (save.cards[x.id]) ownedInGroup++;
      return `
      <h3 class="group-title"><button class="group-toggle" type="button" data-group-sys="${esc(sys)}" aria-expanded="${open ? 'true' : 'false'}" aria-controls="${panelId}"><span class="group-name"><i class="group-chevron" aria-hidden="true"></i>${esc(sys)}</span><span class="group-count">${ownedInGroup}/${arr.length}</span></button></h3>
      <div class="group-grid" id="${panelId}"${open ? ' data-loaded="1"' : ' hidden'}>${open ? arr.map(cardHtml).join('') : ''}</div>`;
    }).join('');
  } else {
    lastSysGroups = new Map();
    grid.innerHTML = pageList.map(cardHtml).join('');
  }
  $('binderEmpty').hidden = list.length > 0;
  $('binderEmpty').textContent = bstate.tab === 'fav'
    ? '还没有收藏 · 点开一张卡按「收藏」'
    : bstate.owned === 'owned' ? '暂无已收录卡片'
    : bstate.owned === 'unowned' ? '当前筛选下已全部收录'
    : '暂无卡片';
  renderPager(bstate.tab === 'sys' ? 1 : pages);
}

export function fillFilters() {
  const systems = [...new Set(data.cards.map(c => c.system))];
  const elements = [...new Set(data.cards.map(c => c.element).filter(e => e && e !== '—'))];
  const makeOpt = (value, text) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = text;
    return o;
  };
  $('filterSystem').replaceChildren(makeOpt('', '全部体系'), ...systems.map(s => makeOpt(s, s)));
  $('filterElement').replaceChildren(makeOpt('', '全部元素'), ...elements.map(e => makeOpt(e, e)));
  renderTierPills();
}

