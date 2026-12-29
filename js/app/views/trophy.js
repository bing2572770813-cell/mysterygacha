/* 奖杯：分类统计、名称搜索、状态筛选、阶位徽章与未完成优先排序。 */
import { ctx } from './../ctx.js';
import { $, esc } from './../dom.js';
import { stats } from './../store.js';
import { OFF_TROPHIES } from './../features.js';

const Trophy = window.MysticaTrophy;
const OFF = new Set(OFF_TROPHIES);
const SHOWN = Trophy.TROPHIES.filter(t => !OFF.has(t.id));
const SHOWN_IDS = new Set(SHOWN.map(t => t.id));
const TIER_RANK = { bronze: 0, silver: 1, gold: 2, prism: 3 };
const ACTIVE_CATEGORIES = Object.keys(Trophy.CATEGORIES || {}).filter(k => SHOWN.some(t => t.category === k));

export const tstate = {
  category: 'all',
  status: 'all',
  sort: 'unfinished-first',
  query: '',
};

let lastTrophySig = '';

export function categoryTotals(trophies = SHOWN, achievedSet = new Set()) {
  const counts = new Map();
  let allDone = 0;
  for (const t of trophies) {
    const done = achievedSet.has(t.id);
    if (done) allDone++;
    const cur = counts.get(t.category) || { key: t.category, label: (Trophy.CATEGORIES && Trophy.CATEGORIES[t.category]) || t.category, done: 0, total: 0 };
    cur.total += 1;
    if (done) cur.done += 1;
    counts.set(t.category, cur);
  }
  const list = [{ key: 'all', label: '全部', done: allDone, total: trophies.length }];
  for (const key of ACTIVE_CATEGORIES) {
    if (counts.has(key)) list.push(counts.get(key));
  }
  for (const [key, item] of counts) {
    if (!ACTIVE_CATEGORIES.includes(key)) list.push(item);
  }
  return list;
}

export function filterAndSortTrophies(trophies = SHOWN, st = {}, achievedSet = new Set(), state = tstate) {
  const cat = state.category || 'all';
  const status = state.status || 'all';
  const sort = state.sort || 'unfinished-first';
  const q = String(state.query || '').trim().toLowerCase();

  const items = [];
  for (let i = 0; i < trophies.length; i++) {
    const t = trophies[i];
    if (cat !== 'all' && t.category !== cat) continue;
    const has = achievedSet.has(t.id);
    if (status === 'unfinished' && has) continue;
    if (status === 'completed' && !has) continue;
    if (q) {
      const catName = (Trophy.CATEGORIES && Trophy.CATEGORIES[t.category]) || '';
      const tierName = (Trophy.TIERS && Trophy.TIERS[t.tier]) || '';
      const hay = `${t.name} ${t.desc} ${catName} ${tierName}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const p = Trophy.progress(t, st);
    const cur = Number.isFinite(Number(p.cur)) ? Math.max(0, Number(p.cur)) : 0;
    const need = Number.isFinite(Number(p.need)) && Number(p.need) > 0 ? Number(p.need) : 1;
    const pct = has ? 100 : Math.max(0, Math.min(100, Math.round((cur / need) * 100)));
    const ratio = has ? 1 : Math.max(0, Math.min(1, cur / need));
    items.push({ t, idx: i, has, cur, need, pct, ratio });
  }

  if (sort === 'unfinished-first') {
    items.sort((a, b) => {
      if (a.has !== b.has) return a.has ? 1 : -1;
      if (!a.has && b.ratio !== a.ratio) return b.ratio - a.ratio;
      return a.idx - b.idx;
    });
  } else if (sort === 'progress-desc') {
    items.sort((a, b) => {
      if (b.ratio !== a.ratio) return b.ratio - a.ratio;
      if (a.has !== b.has) return a.has ? 1 : -1;
      return a.idx - b.idx;
    });
  } else if (sort === 'tier-asc') {
    items.sort((a, b) => ((TIER_RANK[a.t.tier] ?? 0) - (TIER_RANK[b.t.tier] ?? 0)) || (a.idx - b.idx));
  } else if (sort === 'tier-desc') {
    items.sort((a, b) => ((TIER_RANK[b.t.tier] ?? 0) - (TIER_RANK[a.t.tier] ?? 0)) || (a.idx - b.idx));
  }
  return items;
}

function bindTrophyControls() {
  const catsEl = $('trophyCats');
  if (catsEl && !catsEl.dataset.bound) {
    catsEl.dataset.bound = '1';
    catsEl.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-trophy-cat]') : null;
      if (!btn) return;
      tstate.category = btn.dataset.trophyCat || 'all';
      renderTrophy();
    });
  }

  const searchEl = $('trophySearch');
  if (searchEl && !searchEl.dataset.bound) {
    searchEl.dataset.bound = '1';
    searchEl.addEventListener('input', () => {
      tstate.query = searchEl.value || '';
      renderTrophy();
    });
  }

  const statusEl = $('trophyStatus');
  if (statusEl && !statusEl.dataset.bound) {
    statusEl.dataset.bound = '1';
    statusEl.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-trophy-status]') : null;
      if (!btn) return;
      tstate.status = btn.dataset.trophyStatus || 'all';
      renderTrophy();
    });
  }

  const sortEl = $('trophySort');
  if (sortEl && !sortEl.dataset.bound) {
    sortEl.dataset.bound = '1';
    sortEl.addEventListener('change', () => {
      tstate.sort = sortEl.value || 'unfinished-first';
      renderTrophy();
    });
  }
}

export function renderTrophy() {
  bindTrophyControls();
  const save = ctx.save;
  const listEl = $('trophyList');
  const sig = [
    ctx.rev,
    save.achieved.length,
    save.pulls,
    save.fav.length,
    save.exp,
    Object.keys(save.cards || {}).length,
    tstate.category,
    tstate.status,
    tstate.sort,
    tstate.query,
  ].join('|');
  if (sig === lastTrophySig && listEl && listEl.childElementCount) return;
  lastTrophySig = sig;

  const st = stats();
  const achievedSet = new Set(save.achieved);
  let shownDone = 0;
  for (const id of achievedSet) if (SHOWN_IDS.has(id)) shownDone++;
  const countEl = $('trophyCount');
  if (countEl) countEl.textContent = `${shownDone} / ${SHOWN.length}`;

  const catsEl = $('trophyCats');
  if (catsEl) {
    const totals = categoryTotals(SHOWN, achievedSet);
    catsEl.innerHTML = totals.map(c => {
      const on = tstate.category === c.key;
      const doneAll = c.total > 0 && c.done >= c.total;
      return `<button class="tab trophy-cat-tab${on ? ' is-on' : ''}${doneAll ? ' is-complete' : ''}" type="button" role="tab" aria-selected="${on ? 'true' : 'false'}" data-trophy-cat="${esc(c.key)}">${esc(c.label)} <span class="trophy-cat-num">${c.done}/${c.total}</span></button>`;
    }).join('');
  }

  const statusEl = $('trophyStatus');
  if (statusEl && typeof statusEl.querySelectorAll === 'function') {
    statusEl.querySelectorAll('[data-trophy-status]').forEach(btn => {
      const on = (btn.dataset.trophyStatus || 'all') === tstate.status;
      if (btn.classList) btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  const sortEl = $('trophySort');
  if (sortEl && sortEl.value !== tstate.sort) sortEl.value = tstate.sort;
  const searchEl = $('trophySearch');
  if (searchEl && searchEl.value !== tstate.query) searchEl.value = tstate.query;

  if (!listEl) return;
  const visible = filterAndSortTrophies(SHOWN, st, achievedSet, tstate);
  if (!visible.length) {
    listEl.innerHTML = '<div class="empty trophy-empty">当前筛选条件下暂无匹配的奖杯，可调整搜索词或切换分类。</div>';
    return;
  }

  listEl.innerHTML = visible.map(({ t, has, cur, need, pct }) => {
    const tierLabel = (Trophy.TIERS && Trophy.TIERS[t.tier]) || t.tier || '';
    const catLabel = (Trophy.CATEGORIES && Trophy.CATEGORIES[t.category]) || '';
    return `<div class="trophy${has ? ' done' : ''}">
      <span class="trophy-icon">${has ? '✓' : '·'}</span>
      <span class="trophy-main">
        <span class="trophy-head">
          <span class="trophy-name">${esc(t.name)}</span>
          ${tierLabel ? `<span class="trophy-tier" data-tier="${esc(t.tier)}">${esc(tierLabel)}</span>` : ''}
          ${catLabel ? `<span class="trophy-cat-tag">${esc(catLabel)}</span>` : ''}
        </span>
        <span class="trophy-desc">${esc(t.desc)}</span>
      </span>
      <span class="trophy-prog">${has ? '已获得' : `${cur} / ${need}`}</span>
      <span class="trophy-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
    </div>`;
  }).join('');
}
