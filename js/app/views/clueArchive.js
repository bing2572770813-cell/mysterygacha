/* 线索典藏（Clue-Based Discovery Archive）：按文化传统浏览 800 枚藏品。
   未遇逢条目显示为档案线索笺（目录号、传统、年代/体系线索），遇逢后亮起为完整博物馆图版。 */
import { ctx } from '../ctx.js';
import { $, h, clear, buildPlateMedia } from '../dom.js';
import { isDiscovered, isFav, reliquaryStats } from '../store.js';
import { openCard } from '../card.js';

const PAGE_SIZE = 60;

export const archiveState = {
  filter: 'all', // 'all' | 'discovered' | 'fav'
  tradition: '',
  query: '',
  page: 0,
};

export function initArchiveFilters() {
  const sel = $('archiveTradition');
  if (!sel || !ctx.catalog) return;
  clear(sel);
  sel.appendChild(h('option', { value: '' }, `全部传统（${ctx.catalog.traditions.length}）`));
  for (const t of ctx.catalog.traditions) {
    sel.appendChild(h('option', { value: t.name }, `${t.name}（${t.count}）`));
  }
  sel.value = archiveState.tradition;
}

function matchesQuery(card, discovered, clue, q) {
  if (!q) return true;
  if (discovered) {
    const hay = [card.id, clue.catalogNo, card.name_cn, card.name_orig, card.tradition, card.system, card.era, card.meaning, card.source]
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  }
  const clueHay = [card.id, clue.catalogNo, clue.tradition, clue.system, clue.era, clue.hintLine]
    .join(' ')
    .toLowerCase();
  return clueHay.includes(q);
}

function filteredCards() {
  const Rel = window.MysticaReliquary;
  const cards = ctx.data && ctx.data.cards ? ctx.data.cards : [];
  const q = archiveState.query.trim().toLowerCase();
  const out = [];

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    if (archiveState.tradition && card.tradition !== archiveState.tradition) continue;
    const disc = isDiscovered(card.id);
    if (archiveState.filter === 'discovered' && !disc) continue;
    if (archiveState.filter === 'fav' && !isFav(card.id)) continue;
    const clue = Rel.clueForCard(card, i);
    if (!matchesQuery(card, disc, clue, q)) continue;
    out.push({ card, index: i, discovered: disc, fav: isFav(card.id), clue });
  }
  return out;
}

function buildDiscoveredPlate(entry) {
  const { card, clue, fav } = entry;
  return h('button', {
    class: 'archive-plate' + (fav ? ' is-fav' : ''),
    type: 'button',
    dataset: { card: card.id, state: 'discovered' },
    'aria-label': `${card.name_cn}（${clue.catalogNo}，${card.tradition}）`,
    onClick: () => openCard(card.id),
  },
    h('div', { class: 'archive-plate-media' },
      buildPlateMedia(card, { thumb: true }),
      fav ? h('span', { class: 'fav-mark', 'aria-label': '案头收藏' }, '★') : null,
    ),
    h('div', { class: 'archive-plate-meta' },
      h('span', { class: 'archive-plate-no' }, clue.catalogNo),
      h('strong', { class: 'archive-plate-name' }, card.name_cn),
      card.name_orig && card.name_orig !== '—'
        ? h('span', { class: 'archive-plate-orig' }, card.name_orig)
        : null,
    ),
  );
}

function buildClueSlip(entry) {
  const { card, clue } = entry;
  return h('button', {
    class: 'clue-slip',
    type: 'button',
    dataset: { clue: card.id, state: 'clue' },
    'aria-label': `未遇逢线索笺 ${clue.catalogNo}，${clue.tradition}，${clue.hintLine}`,
    onClick: () => openCard(card.id),
  },
    h('div', { class: 'clue-slip-head' },
      h('span', { class: 'clue-slip-no' }, clue.catalogNo),
      h('span', { class: 'clue-slip-trad' }, clue.tradition),
    ),
    h('div', { class: 'clue-slip-ornament', 'aria-hidden': 'true' }, '◇'),
    h('p', { class: 'clue-slip-hint' }, clue.hintLine),
    h('span', { class: 'clue-slip-foot' }, '待静室遇逢'),
  );
}

function renderPager(totalItems, totalPages) {
  const pager = $('archivePager');
  if (!pager) return;
  clear(pager);
  if (totalPages <= 1) {
    pager.hidden = true;
    return;
  }
  pager.hidden = false;
  const cur = archiveState.page;

  const prev = h('button', {
    class: 'btn subtle tiny',
    type: 'button',
    disabled: cur <= 0,
    onClick: () => { archiveState.page = Math.max(0, cur - 1); renderClueArchive(); },
  }, '上一页');

  const info = h('span', { class: 'pager-info' }, `第 ${cur + 1} / ${totalPages} 页 · 共 ${totalItems} 条`);

  const next = h('button', {
    class: 'btn subtle tiny',
    type: 'button',
    disabled: cur >= totalPages - 1,
    onClick: () => { archiveState.page = Math.min(totalPages - 1, cur + 1); renderClueArchive(); },
  }, '下一页');

  pager.append(prev, info, next);
}

export function renderClueArchive() {
  const st = reliquaryStats();
  const statsEl = $('archiveStats');
  if (statsEl && ctx.catalog) {
    statsEl.textContent = `已启藏品 ${st.discovered} / ${st.total} · 案头收藏 ${st.favorites} · 共 ${ctx.catalog.traditions.length} 个文化传统`;
  }

  // 同步筛选按钮状态
  for (const [id, mode] of [['filterAllClues', 'all'], ['filterDiscovered', 'discovered'], ['filterFav', 'fav']]) {
    const btn = $(id);
    if (!btn) continue;
    const on = archiveState.filter === mode;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  const list = filteredCards();
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (archiveState.page >= totalPages) archiveState.page = 0;

  const countEl = $('archiveCount');
  if (countEl) {
    countEl.textContent = `当前检索 ${list.length} / ${st.total} 枚`;
  }

  const gridWrap = $('archiveGroups');
  const emptyEl = $('archiveEmpty');
  if (!gridWrap) return;
  clear(gridWrap);

  if (!list.length) {
    if (emptyEl) emptyEl.hidden = false;
    renderPager(0, 1);
    return;
  }
  if (emptyEl) emptyEl.hidden = true;

  const start = archiveState.page * PAGE_SIZE;
  const pageItems = list.slice(start, start + PAGE_SIZE);

  // 按当前页内的文化传统分组呈现
  const grouped = new Map();
  for (const entry of pageItems) {
    const trad = entry.card.tradition || '跨传统';
    if (!grouped.has(trad)) grouped.set(trad, []);
    grouped.get(trad).push(entry);
  }

  for (const [trad, entries] of grouped) {
    const tradInfo = ctx.catalog && ctx.catalog.byTradition.get(trad);
    const tradTotal = tradInfo ? tradInfo.length : entries.length;
    const tradDisc = tradInfo ? tradInfo.filter(c => isDiscovered(c.id)).length : entries.filter(e => e.discovered).length;

    const section = h('section', { class: 'tradition-section', dataset: { tradition: trad } },
      h('header', { class: 'tradition-head' },
        h('h2', { class: 'tradition-title' }, trad),
        h('span', { class: 'tradition-progress' }, `已启 ${tradDisc} / ${tradTotal}`),
      ),
      h('div', { class: 'archive-grid' },
        entries.map(e => (e.discovered ? buildDiscoveredPlate(e) : buildClueSlip(e))),
      ),
    );
    gridWrap.appendChild(section);
  }

  renderPager(list.length, totalPages);
}
