/* 图鉴：分册、档位、筛选、搜索、翻页。 */
import { ctx } from './../ctx.js';
import { $, esc, announce } from './../dom.js';
import { formatBinderAnnouncement } from './../shortcuts.js';
import { entryScore, hayOf, isLoreLoaded, ensureLore } from './../entries.js';
import { openCard } from './../card.js';
import { FEATURES } from './../features.js';

const Face = window.MysticaFace;
const pool = ctx.pool;
const data = ctx.data;

/* 筛选项集中在一个对象里，外部（自检钩子）改它再重画。 */
export const bstate = { tab: 'all', tier: '', volume: '', owned: '', sort: '', page: 0, sig: '' };
const PAGE_SIZE = 48;
const SEARCH_DEBOUNCE_MS = 100;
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

/* 按体系分组的展开状态：避免一次渲染全部 800 张卡，只展开首屏或用户点开的体系。 */
let sysExpanded = new Set();
let sysExpandedMore = new Set();
let sysFilterSig = '';
let searchTimer = 0;
let lastStatsSig = '';
let lastVolSig = '';
let lastTierSig = '';
let lastFilterAnnounceSig = '';
let lastFilterListSig = '';
let cachedFilteredList = [];
let cachedBinderIds = [];
let volumeMeta = null;

function getVolumeMeta() {
  if (volumeMeta) return volumeMeta;
  volumeMeta = new Map();
  for (const v of VOLUMES) {
    const cardIds = v.sets.flatMap(s => pool.set(s)?.ids || []);
    const title = v.sets.map(s => pool.set(s)?.name || s).join('、');
    volumeMeta.set(v.id, { setSet: new Set(v.sets), cardIds, title });
  }
  return volumeMeta;
}

function scheduleSearchRender() {
  const input = $('search');
  const val = input ? input.value : '';
  if (searchTimer) { clearTimeout(searchTimer); searchTimer = 0; }
  bstate.page = 0;
  if (!val) {
    renderBinder();
    return;
  }
  if (val.trim() && !isLoreLoaded()) {
    ensureLore().then(() => {
      if (isLoreLoaded() && ctx.view === 'binder') {
        bstate.sig = '';
        lastFilterListSig = '';
        renderBinder();
      }
    }).catch(() => {});
  }
  searchTimer = setTimeout(() => {
    searchTimer = 0;
    renderBinder();
  }, SEARCH_DEBOUNCE_MS);
}

function bindGridDelegation(grid) {
  if (!grid || grid.dataset.delegated) return;
  grid.dataset.delegated = '1';
  grid.addEventListener('click', e => {
    const t = e.target;
    const hit = t && t.closest ? t.closest('[data-card], [data-sys-toggle], [data-sys-more]') : null;
    if (!hit || (grid.contains && !grid.contains(hit))) return;
    if (hit.dataset.card) {
      openCard(hit.dataset.card);
    } else if (hit.dataset.sysToggle) {
      const sys = hit.dataset.sysToggle;
      if (sysExpanded.has(sys)) {
        sysExpanded.delete(sys);
        sysExpandedMore.delete(sys);
      } else {
        sysExpanded.add(sys);
      }
      bstate.sig = '';
      renderBinder();
    } else if (hit.dataset.sysMore) {
      sysExpandedMore.add(hit.dataset.sysMore);
      bstate.sig = '';
      renderBinder();
    }
  });
}

function bindPagerDelegation(nav) {
  if (!nav || nav.dataset.delegated) return;
  nav.dataset.delegated = '1';
  nav.addEventListener('click', e => {
    const t = e.target;
    const btn = t && t.closest ? t.closest('[data-page]') : null;
    if (!btn || btn.disabled || (nav.contains && !nav.contains(btn))) return;
    const dir = btn.dataset.page;
    if (dir === 'prev') bstate.page = Math.max(0, bstate.page - 1);
    else if (dir === 'next') bstate.page += 1;
    else {
      const p = Number(dir);
      if (Number.isInteger(p) && p >= 0) bstate.page = p;
    }
    renderBinder();
    if (typeof window.scrollTo === 'function') window.scrollTo({ top: 120, behavior: 'smooth' });
  });
}

function bindHorizontalKeys(container, selector) {
  if (!container || container.dataset.keysBound) return;
  container.dataset.keysBound = '1';
  container.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    const items = [...container.querySelectorAll(selector)].filter(el => !el.disabled && !el.hidden);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    items[next].focus();
  });
}

function bindVolumeDelegation(el) {
  if (!el || el.dataset.delegated) return;
  el.dataset.delegated = '1';
  bindHorizontalKeys(el, '[data-vol]');
  el.addEventListener('click', e => {
    const t = e.target;
    const btn = t && t.closest ? t.closest('[data-vol]') : null;
    if (!btn || (el.contains && !el.contains(btn))) return;
    bstate.volume = btn.dataset.vol;
    bstate.page = 0;
    renderBinder();
  });
}

function bindTierDelegation(el) {
  if (!el || el.dataset.delegated) return;
  el.dataset.delegated = '1';
  bindHorizontalKeys(el, '[data-tier]');
  el.addEventListener('click', e => {
    const t = e.target;
    const btn = t && t.closest ? t.closest('[data-tier]') : null;
    if (!btn || (el.contains && !el.contains(btn))) return;
    bstate.tier = btn.dataset.tier;
    bstate.page = 0;
    renderBinder();
  });
}

function syncFilterBadge() {
  const activeCount = [
    $('filterSystem')?.value || '',
    $('filterElement')?.value || '',
    bstate.owned || '',
    bstate.sort || '',
  ].filter(Boolean).length;
  const badge = $('filterBadge');
  if (badge) {
    badge.textContent = String(activeCount);
    badge.hidden = activeCount === 0;
  }
  const toggle = $('filterToggle');
  if (toggle && toggle.classList) {
    toggle.classList.toggle('has-active', activeCount > 0);
  }
  const foot = $('filterPanelFoot');
  if (foot) foot.hidden = activeCount === 0;
}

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
  } else if (fo && !fo.dataset.ready && !fo.childElementCount && !fo.innerHTML) {
    fo.innerHTML = OWNED_OPTIONS.map(([v, label]) => `<option value="${v}">${label}</option>`).join('');
  }
  if (fo) {
    fo.dataset.ready = '1';
    fo.value = bstate.owned;
    if (!fo.dataset.bound) {
      fo.dataset.bound = '1';
      fo.onchange = () => { bstate.owned = fo.value; bstate.page = 0; renderBinder(); };
    }
  }
  const toggle = $('filterToggle');
  const panel = $('binderFilterPanel');
  if (toggle && panel && !toggle.dataset.bound) {
    toggle.dataset.bound = '1';
    const setOpen = opening => {
      panel.hidden = !opening;
      toggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
      if (toggle.classList) toggle.classList.toggle('is-open', opening);
    };
    toggle.onclick = () => setOpen(panel.hidden);
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !panel.hidden) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        toggle.focus();
      }
    });
  }
  const tabsRow = $('tabAll')?.parentElement;
  if (tabsRow) bindHorizontalKeys(tabsRow, '.tab');
  const dock = typeof document !== 'undefined' && typeof document.querySelector === 'function'
    ? document.querySelector('.dock')
    : null;
  if (dock) bindHorizontalKeys(dock, '.dock-btn');
  const resetBtn = $('filterReset');
  if (resetBtn && !resetBtn.dataset.bound) {
    resetBtn.dataset.bound = '1';
    resetBtn.onclick = () => {
      const fs = $('filterSystem');
      const fe = $('filterElement');
      const foEl = $('filterOwned');
      const sbEl = $('sortBy');
      if (fs) fs.value = '';
      if (fe) fe.value = '';
      if (foEl) foEl.value = '';
      if (sbEl) sbEl.value = '';
      bstate.owned = '';
      bstate.sort = '';
      bstate.page = 0;
      renderBinder();
    };
  }
  syncFilterBadge();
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

function renderPager(pages, totalCount = 0) {
  const nav = $('binderPager');
  if (!nav) return;
  bindPagerDelegation(nav);
  if (pages <= 1) { nav.hidden = true; return; }
  nav.hidden = false;
  const start = bstate.page * PAGE_SIZE + 1;
  const end = Math.min(totalCount, (bstate.page + 1) * PAGE_SIZE);
  const rangeText = totalCount ? ` · ${start}–${end}` : '';
  nav.innerHTML = `<button class="pager-btn" data-page="prev" type="button" aria-label="上一页"${bstate.page === 0 ? ' disabled' : ''}>上一页</button>
    <span class="pager-info" aria-live="polite">${bstate.page + 1} / ${pages}${rangeText}</span>
    <button class="pager-btn" data-page="next" type="button" aria-label="下一页"${bstate.page >= pages - 1 ? ' disabled' : ''}>下一页</button>`;
}

function renderVolumes(ownedCount) {
  const save = ctx.save;
  const el3 = $('volumeRow');
  if (!el3) return;
  bindVolumeDelegation(el3);
  const volSig = `${bstate.volume}|${ownedCount}|${ctx.rev}`;
  if (volSig === lastVolSig && el3.childElementCount) return;
  lastVolSig = volSig;
  const vMeta = getVolumeMeta();
  const count = id => {
    if (!id) return [ownedCount, pool.size];
    const meta = vMeta.get(id);
    const ids = meta ? meta.cardIds : [];
    let hit = 0;
    for (let i = 0; i < ids.length; i++) if (save.cards[ids[i]]) hit++;
    return [hit, ids.length];
  };
  const titleOf = id => (vMeta.get(id)?.title || '');
  el3.innerHTML = [['', '全册'], ...VOLUMES.map(v => [v.id, v.name])].map(([id, name]) => {
    const [a, b] = count(id);
    const title = titleOf(id);
    const on = bstate.volume === id;
    return `<button class="volume${on ? ' is-on' : ''}" data-vol="${esc(id)}" type="button" aria-pressed="${on ? 'true' : 'false'}"${title ? ` title="${esc(title)}"` : ''}>
      <span class="volume-name">${esc(name)}</span><span class="volume-count">${a}/${b}</span></button>`;
  }).join('');
}

function renderTierPills() {
  ensureFilterControls();
  const sb = $('sortBy');
  const sq = $('sortQueue');
  if (sq) sq.hidden = !showCompletenessSort();
  if (sb) {
    sb.value = bstate.sort;
    if (!sb.dataset.bound) {
      sb.dataset.bound = '1';
      sb.onchange = () => { bstate.sort = sb.value; bstate.page = 0; renderBinder(); };
    }
  }
  const tp = $('tierPills');
  if (!tp) return;
  bindTierDelegation(tp);
  const tierSig = bstate.tier;
  if (tierSig === lastTierSig && tp.childElementCount) return;
  lastTierSig = tierSig;
  const items = [['', '全档'], ['N', 'N'], ['R', 'R'], ['SR', 'SR'], ['SSR', 'SSR'], ['UR', 'UR']];
  tp.innerHTML = items
    .map(([v, label]) => {
      const on = bstate.tier === v;
      return `<button class="rarity-pill r-${esc(v || 'all')}${on ? ' is-on' : ''}" data-tier="${esc(v)}" type="button" aria-pressed="${on ? 'true' : 'false'}"><i></i>${esc(label)}</button>`;
    })
    .join('');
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
    let miss = 0;
    for (const id of s.ids) if (!save.cards[id]) miss++;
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
  const tabMap = { all: 'tabAll', fav: 'tabFav', sys: 'tabSys' };
  for (const [k, id] of Object.entries(tabMap)) {
    const el = $(id);
    if (el && typeof el.setAttribute === 'function') {
      el.setAttribute('aria-pressed', bstate.tab === k ? 'true' : 'false');
    }
  }
  const ownedCount = Object.keys(save.cards).length;
  renderBinderStats(ownedCount);
  const system = $('filterSystem').value;
  const element = $('filterElement').value;
  const rawQuery = $('search').value;
  const sig = [bstate.tab, bstate.tier, bstate.volume, bstate.owned, bstate.sort, bstate.page,
    system, element, rawQuery, save.fav.length, ownedCount, ctx.rev].join('|');
  const grid = $('binderGrid');
  bindGridDelegation(grid);
  if (sig === bstate.sig && grid && grid.childElementCount) return;
  bstate.sig = sig;

  const q = rawQuery.trim().toLowerCase();
  if (q && !isLoreLoaded()) {
    ensureLore().then(() => {
      if (isLoreLoaded() && ctx.view === 'binder') {
        bstate.sig = '';
        lastFilterListSig = '';
        renderBinder();
      }
    }).catch(() => {});
  }
  const favSet = new Set(save.fav);
  const filterListSig = [bstate.tab === 'fav' ? 'fav' : 'all', bstate.tier, bstate.volume, bstate.owned, bstate.sort,
    system, element, q, save.fav.length, ownedCount, ctx.rev].join('|');
  let list;
  if (filterListSig === lastFilterListSig) {
    list = cachedFilteredList;
  } else {
    lastFilterListSig = filterListSig;
    const volMetaEntry = bstate.volume ? getVolumeMeta().get(bstate.volume) : null;
    const volSets = volMetaEntry ? volMetaEntry.setSet : null;
    list = data.cards.filter(c => {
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
    cachedFilteredList = list;
    cachedBinderIds = list.map(c => c.id);
  }
  ctx.binderIds = cachedBinderIds;
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (bstate.page >= pages) bstate.page = pages - 1;
  const pageList = list.slice(bstate.page * PAGE_SIZE, (bstate.page + 1) * PAGE_SIZE);
  renderVolumes(ownedCount);
  renderTierPills();
  syncFilterBadge();
  $('tabAll').classList.toggle('is-on', bstate.tab === 'all');
  $('tabFav').classList.toggle('is-on', bstate.tab === 'fav');
  $('tabSys').classList.toggle('is-on', bstate.tab === 'sys');
  $('binderCount').textContent = `显示 ${list.length} / ${pool.size} · 已收录 ${ownedCount} · 收藏 ${save.fav.length}`;
  const filterAnnounceSig = [bstate.tab, bstate.tier, bstate.volume, bstate.owned, system, element, q].join('|');
  if (lastFilterAnnounceSig && filterAnnounceSig !== lastFilterAnnounceSig && ctx.view === 'binder') {
    announce(formatBinderAnnouncement(list.length, pool.size));
  }
  lastFilterAnnounceSig = filterAnnounceSig;
  const cardHtml = c => Face.miniCard(c, { owned: !!save.cards[c.id], fav: favSet.has(c.id) });
  if (bstate.tab === 'sys') {
    const groups = new Map();
    for (const c of list) {
      let arr = groups.get(c.system);
      if (!arr) { arr = []; groups.set(c.system, arr); }
      arr.push(c);
    }
    const filterKey = [bstate.tier, bstate.volume, bstate.owned, system, element, q].join('|');
    if (filterKey !== sysFilterSig) {
      sysFilterSig = filterKey;
      sysExpanded = new Set();
      sysExpandedMore = new Set();
      if (list.length <= PAGE_SIZE) {
        for (const sys of groups.keys()) sysExpanded.add(sys);
      } else {
        let budget = 0;
        for (const [sys, arr] of groups.entries()) {
          if (budget > 0 && budget + arr.length > PAGE_SIZE) break;
          sysExpanded.add(sys);
          budget += Math.min(arr.length, PAGE_SIZE);
        }
      }
    }
    grid.innerHTML = [...groups.entries()].map(([sys, arr]) => {
      let ownedInGroup = 0;
      for (const x of arr) if (save.cards[x.id]) ownedInGroup++;
      const isOpen = sysExpanded.has(sys);
      const showAll = sysExpandedMore.has(sys) || arr.length <= PAGE_SIZE;
      const visible = isOpen ? (showAll ? arr : arr.slice(0, PAGE_SIZE)) : [];
      const moreBtn = isOpen && !showAll
        ? `<div class="pager sys-more-pager"><button class="pager-btn" type="button" data-sys-more="${esc(sys)}">展开剩余 ${arr.length - visible.length} 张</button></div>`
        : '';
      return `<h3 class="group-title">
        <button class="link-inline sys-toggle-btn" type="button" data-sys-toggle="${esc(sys)}" aria-expanded="${isOpen ? 'true' : 'false'}">
          <span aria-hidden="true">${isOpen ? '▾' : '▸'}</span>${esc(sys)}
        </button>
        <span>${ownedInGroup}/${arr.length}${isOpen ? '' : ' · 展开'}</span>
      </h3>${isOpen ? `<div class="group-grid">${visible.map(cardHtml).join('')}</div>${moreBtn}` : ''}`;
    }).join('');
  } else {
    grid.innerHTML = pageList.map(cardHtml).join('');
  }
  $('binderEmpty').hidden = list.length > 0;
  $('binderEmpty').textContent = bstate.tab === 'fav'
    ? '还没有收藏 · 点开一张卡按「收藏」'
    : bstate.owned === 'owned' ? '暂无已收录卡片'
    : bstate.owned === 'unowned' ? '当前筛选下已全部收录'
    : '暂无卡片';
  renderPager(bstate.tab === 'sys' ? 1 : pages, list.length);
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
  const fs = $('filterSystem');
  const fe = $('filterElement');
  if (fs) {
    fs.replaceChildren(makeOpt('', '全部体系'), ...systems.map(s => makeOpt(s, s)));
    fs.onchange = () => { bstate.page = 0; renderBinder(); };
  }
  if (fe) {
    fe.replaceChildren(makeOpt('', '全部元素'), ...elements.map(e => makeOpt(e, e)));
    fe.onchange = () => { bstate.page = 0; renderBinder(); };
  }
  const tabAll = $('tabAll');
  const tabFav = $('tabFav');
  const tabSys = $('tabSys');
  if (tabAll) tabAll.onclick = () => { bstate.tab = 'all'; bstate.page = 0; renderBinder(); };
  if (tabFav) tabFav.onclick = () => { bstate.tab = 'fav'; bstate.page = 0; renderBinder(); };
  if (tabSys) tabSys.onclick = () => { bstate.tab = 'sys'; bstate.page = 0; renderBinder(); };
  const searchEl = $('search');
  if (searchEl) searchEl.oninput = scheduleSearchRender;
  renderTierPills();
}

