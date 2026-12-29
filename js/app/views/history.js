/* 抽卡记录弹窗：保底概览、来源/多选稀有度/新收录/卡名搜索、列头排序、分页、看卡、清空记录与导出 CSV / JSON。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt, toast, openDialog } from './../dom.js';
import { openCard } from './../card.js';
import { MAX_HISTORY, persist } from './../store.js';

const Econ = window.MysticaEconomy;
const pool = ctx.pool;

const PAGE_SIZE = 10;
const RARITIES = ['all', 'N', 'R', 'SR', 'SSR', 'UR'];
const TIER_NAMES = ['N', 'R', 'SR', 'SSR', 'UR'];
const SORT_COLS = [
  { key: 'ts', label: '时间', defaultDir: 'desc' },
  { key: 'name', label: '符号卡', defaultDir: 'asc' },
  { key: 'tier', label: '稀有度', defaultDir: 'desc' },
  { key: 'source', label: '来源', defaultDir: 'asc' },
  { key: 'status', label: '状态', defaultDir: 'desc' },
  { key: 'pity', label: '保底', defaultDir: 'desc', cls: 'history-pity' },
];

export const hstate = {
  source: 'all',
  rarities: new Set(),
  query: '',
  newOnly: false,
  sortKey: 'ts',
  sortDir: 'desc',
  page: 0,
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatHistoryTime(ts, full = false) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return '—';
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return '—';
  const md = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (!full) return `${md} ${hm}`;
  return `${d.getFullYear()}-${md} ${hm}:${pad2(d.getSeconds())}`;
}

export function sourceLabel(kind, activePool = pool) {
  if (!kind || kind === 'base') return '基础卡包';
  if (kind === 'rare') return '稀有卡包';
  if (typeof kind === 'string' && kind.startsWith('set:')) {
    const setId = kind.slice(4);
    const set = activePool && typeof activePool.set === 'function' ? activePool.set(setId) : null;
    return set && set.name ? set.name : setId;
  }
  return String(kind);
}

function tierIndexOf(entry, activePool = pool) {
  if (typeof entry?.tier === 'number' && entry.tier >= 0 && entry.tier < TIER_NAMES.length) return entry.tier;
  const card = activePool && typeof activePool.card === 'function' ? activePool.card(entry?.id) : null;
  const idx = card ? TIER_NAMES.indexOf(card.rarity) : -1;
  return idx >= 0 ? idx : 0;
}

function tierNameOf(entry, activePool = pool) {
  return TIER_NAMES[tierIndexOf(entry, activePool)] || 'N';
}

function pityValueForRow(entry, rarity) {
  const p = entry && entry.pity ? entry.pity : { sr: 0, ssr: 0, ur: 0 };
  if (rarity === 'UR') return Number(p.ur) || 0;
  if (rarity === 'SSR') return Number(p.ssr) || 0;
  return Number(p.sr) || 0;
}

function normalizeRaritySet(opts = {}) {
  if (opts.rarities instanceof Set) return opts.rarities;
  if (Array.isArray(opts.rarities) && opts.rarities.length > 0) return new Set(opts.rarities);
  if (typeof opts.rarity === 'string' && opts.rarity && opts.rarity !== 'all') return new Set([opts.rarity]);
  return null;
}

/* 过滤并排序抽卡记录（默认按时间倒序，最新在前）。兼容旧单选 rarity 参数与新多选 rarities 集合。 */
export function filterHistory(history, opts = {}, activePool = pool) {
  const list = Array.isArray(history) ? history : [];
  const source = opts.source || 'all';
  const raritySet = normalizeRaritySet(opts);
  const query = String(opts.query || '').trim().toLowerCase();
  const newOnly = Boolean(opts.newOnly);
  const sortKey = opts.sortKey || 'ts';
  const sortDir = opts.sortDir === 'asc' ? 'asc' : 'desc';

  const rows = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const entry = list[i];
    if (!entry) continue;
    if (source !== 'all' && entry.kind !== source) continue;
    const rName = tierNameOf(entry, activePool);
    if (raritySet && raritySet.size > 0 && !raritySet.has(rName)) continue;
    if (newOnly && !entry.isNew) continue;
    const card = activePool && typeof activePool.card === 'function' ? activePool.card(entry.id) : null;
    if (query) {
      const hay = `${card ? card.name_cn : ''} ${card ? card.name_orig : ''} ${entry.id || ''}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }
    rows.push({ entry, idx: i, card, rName });
  }

  if (sortKey === 'ts' && sortDir === 'desc') {
    return rows.map(r => r.entry);
  }

  const mul = sortDir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    let cmp = 0;
    if (sortKey === 'ts') {
      cmp = ((Number(a.entry.ts) || 0) - (Number(b.entry.ts) || 0)) || (a.idx - b.idx);
    } else if (sortKey === 'name') {
      const na = (a.card && a.card.name_cn) || a.entry.id || '';
      const nb = (b.card && b.card.name_cn) || b.entry.id || '';
      cmp = na.localeCompare(nb, 'zh-CN');
    } else if (sortKey === 'tier') {
      cmp = tierIndexOf(a.entry, activePool) - tierIndexOf(b.entry, activePool);
    } else if (sortKey === 'source') {
      cmp = sourceLabel(a.entry.kind, activePool).localeCompare(sourceLabel(b.entry.kind, activePool), 'zh-CN');
    } else if (sortKey === 'status') {
      cmp = (a.entry.isNew ? 1 : 0) - (b.entry.isNew ? 1 : 0);
    } else if (sortKey === 'pity') {
      cmp = pityValueForRow(a.entry, a.rName) - pityValueForRow(b.entry, b.rName);
    }
    return cmp !== 0 ? cmp * mul : (b.idx - a.idx);
  });
  return rows.map(r => r.entry);
}

export function paginateHistory(list, page = 0, pageSize = PAGE_SIZE) {
  const total = Array.isArray(list) ? list.length : 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const start = safePage * pageSize;
  return {
    items: (list || []).slice(start, start + pageSize),
    page: safePage,
    totalPages,
    total,
  };
}

export function clearPullHistory() {
  if (!ctx.save) return 0;
  const prevLen = Array.isArray(ctx.save.history) ? ctx.save.history.length : 0;
  ctx.save.history = [];
  persist();
  if (typeof ctx.renderAll === 'function') ctx.renderAll();
  return prevLen;
}

function csvCell(val) {
  const s = String(val ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function formatHistoryCsv(entries, activePool = pool) {
  const headers = ['时间', '符号卡', '稀有度', '来源', '状态', '星辰', 'SR保底', 'SSR保底', 'UR保底'];
  const lines = [headers.map(csvCell).join(',')];
  for (const entry of entries || []) {
    const card = activePool && typeof activePool.card === 'function' ? activePool.card(entry.id) : null;
    const name = card ? card.name_cn : entry.id;
    const rarity = tierNameOf(entry, activePool);
    const src = sourceLabel(entry.kind, activePool);
    const status = entry.isNew ? (entry.pityHit ? '新收录（成套保底）' : '新收录') : '重复';
    const p = entry.pity || { sr: 0, ssr: 0, ur: 0 };
    lines.push([
      formatHistoryTime(entry.ts, true),
      name,
      rarity,
      src,
      status,
      Number(entry.dust) || 0,
      Number(p.sr) || 0,
      Number(p.ssr) || 0,
      Number(p.ur) || 0,
    ].map(csvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function formatHistoryJson(entries, activePool = pool) {
  const rows = (entries || []).map(entry => {
    const card = activePool && typeof activePool.card === 'function' ? activePool.card(entry.id) : null;
    const rarity = tierNameOf(entry, activePool);
    const p = entry.pity || { sr: 0, ssr: 0, ur: 0 };
    return {
      ts: entry.ts,
      time: formatHistoryTime(entry.ts, true),
      id: entry.id,
      name: card ? card.name_cn : entry.id,
      rarity,
      kind: entry.kind,
      source: sourceLabel(entry.kind, activePool),
      isNew: Boolean(entry.isNew),
      dust: Number(entry.dust) || 0,
      pityHit: Boolean(entry.pityHit),
      pity: { sr: Number(p.sr) || 0, ssr: Number(p.ssr) || 0, ur: Number(p.ur) || 0 },
    };
  });
  return JSON.stringify(rows, null, 2);
}

function downloadBlob(content, mime, ext) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  const d = new Date();
  const stamp = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `symbol-gacha-history-${stamp}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function collectSources(history) {
  const seen = new Set(['base']);
  for (const entry of history || []) {
    if (entry && typeof entry.kind === 'string' && entry.kind) seen.add(entry.kind);
  }
  const opts = [{ value: 'all', label: '全部来源' }];
  if (seen.has('base')) opts.push({ value: 'base', label: sourceLabel('base') });
  if (seen.has('rare')) opts.push({ value: 'rare', label: sourceLabel('rare') });
  for (const s of pool.sets || []) {
    const k = 'set:' + s.id;
    if (seen.has(k)) opts.push({ value: k, label: s.name });
  }
  for (const k of seen) {
    if (k !== 'base' && k !== 'rare' && !opts.some(o => o.value === k)) {
      opts.push({ value: k, label: sourceLabel(k) });
    }
  }
  return opts;
}

function buildSummaryHtml(history, total) {
  const pity = ctx.save.pity || Econ.newPity();
  const srCur = Number(pity.sr) || 0;
  const ssrCur = Number(pity.ssr) || 0;
  const urCur = Number(pity.ur) || 0;
  const urCap = Econ.urLimit(pity);
  return `SR 保底 <b>${srCur}/${Econ.PITY.sr}</b>
    <span class="history-sep" aria-hidden="true">·</span>
    SSR 保底 <b>${ssrCur}/${Econ.PITY.ssr}</b>
    <span class="history-sep" aria-hidden="true">·</span>
    UR 保底 <b class="history-ur-val">${urCur}/${urCap}</b>
    <span class="history-sep" aria-hidden="true">·</span>
    已记录 <b>${fmt(history.length)}</b> 抽${total !== history.length ? `（筛选 ${fmt(total)} 条）` : ''}`;
}

function buildTableHeadHtml() {
  return `<tr>${SORT_COLS.map(col => {
    const active = hstate.sortKey === col.key;
    const ariaSort = active ? (hstate.sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
    const arrow = active ? (hstate.sortDir === 'asc' ? ' ↑' : ' ↓') : '';
    return `<th${col.cls ? ` class="${col.cls}"` : ''} aria-sort="${ariaSort}"><button class="history-sort-btn${active ? ' is-on' : ''}" type="button" data-history-sort="${col.key}">${esc(col.label)}${arrow}</button></th>`;
  }).join('')}</tr>`;
}

function buildTableBodyHtml(history, items) {
  if (!items.length) {
    const msg = history.length
      ? '当前筛选条件下暂无记录，可调整搜索词、来源或稀有度。'
      : '暂无抽卡记录，在主页撕开卡包后会自动记录在这里。';
    return `<tr><td colspan="6" class="history-empty">${esc(msg)}</td></tr>`;
  }
  return items.map(entry => {
    const card = pool.card(entry.id);
    const name = card ? card.name_cn : entry.id;
    const rarity = tierNameOf(entry, pool);
    const src = sourceLabel(entry.kind, pool);
    const statusText = entry.isNew
      ? (entry.pityHit ? '新收录 · 保底' : '新收录')
      : `重复 +${fmt(Number(entry.dust) || 0)} 星辰`;
    const p = entry.pity || { sr: 0, ssr: 0, ur: 0 };
    const pityVal = pityValueForRow(entry, rarity);
    const pityTip = `SR ${p.sr} / SSR ${p.ssr} / UR ${p.ur}`;
    return `<tr>
      <td class="history-time" title="${esc(formatHistoryTime(entry.ts, true))}">${esc(formatHistoryTime(entry.ts, false))}</td>
      <td><button class="history-card-btn" type="button" data-history-card="${esc(entry.id)}">${esc(name)}</button></td>
      <td><span class="history-badge" data-tier="${esc(rarity)}">${esc(rarity)}</span></td>
      <td class="history-source">${esc(src)}</td>
      <td class="history-status ${entry.isNew ? 'is-new' : 'is-dup'}">${esc(statusText)}</td>
      <td class="history-pity" title="${esc(pityTip)}">${pityVal}</td>
    </tr>`;
  }).join('');
}

function buildHistoryHtml() {
  const save = ctx.save;
  const history = Array.isArray(save.history) ? save.history : [];
  const sources = collectSources(history);
  if (!sources.some(o => o.value === hstate.source)) hstate.source = 'all';

  const filtered = filterHistory(history, hstate, pool);
  const { items, page, totalPages, total } = paginateHistory(filtered, hstate.page, PAGE_SIZE);
  hstate.page = page;

  const sourceOptionsHtml = sources
    .map(o => `<option value="${esc(o.value)}"${o.value === hstate.source ? ' selected' : ''}>${esc(o.label)}</option>`)
    .join('');

  const allOn = hstate.rarities.size === 0;
  const pillsHtml = RARITIES.map(r => {
    const label = r === 'all' ? '全部' : r;
    const on = r === 'all' ? allOn : hstate.rarities.has(r);
    return `<button class="history-pill${on ? ' is-on' : ''}" type="button" data-history-rarity="${esc(r)}" aria-pressed="${on ? 'true' : 'false'}">${esc(label)}</button>`;
  }).join('');

  return `
    <div class="history-top">
      <span class="history-cap">保留最近 ${fmt(MAX_HISTORY)} 条记录</span>
      <div class="history-exports">
        <button class="btn tiny history-export-btn" id="historyExportCsv" type="button">导出 CSV</button>
        <button class="btn tiny history-export-btn" id="historyExportJson" type="button">导出 JSON</button>
        <button class="btn tiny history-clear-btn" id="historyClearBtn" type="button"${history.length ? '' : ' disabled'}>清空记录</button>
      </div>
    </div>
    <div class="history-summary" id="historySummary">${buildSummaryHtml(history, total)}</div>
    <div class="history-filters">
      <input type="search" class="history-search" id="historySearch" value="${esc(hstate.query)}" placeholder="搜索符号卡名称" aria-label="按卡名搜索抽卡记录" autocomplete="off">
      <select class="history-select" id="historySource" aria-label="卡包来源筛选">${sourceOptionsHtml}</select>
      <button class="history-pill${hstate.newOnly ? ' is-on' : ''}" id="historyNewOnly" type="button" aria-pressed="${hstate.newOnly ? 'true' : 'false'}">仅看新收录</button>
      <div class="history-pills" id="historyRarityPills" role="group" aria-label="稀有度多选筛选">${pillsHtml}</div>
    </div>
    <div class="history-table-wrap">
      <table class="history-table" id="historyTable">
        <thead id="historyThead">${buildTableHeadHtml()}</thead>
        <tbody id="historyTbody">${buildTableBodyHtml(history, items)}</tbody>
      </table>
    </div>
    <div class="history-pager" id="historyPager">
      <button class="btn tiny history-page-btn" id="historyPrev" type="button"${page <= 0 ? ' disabled' : ''}>上一页</button>
      <span class="history-page-info" id="historyPageInfo">第 ${page + 1} / ${totalPages} 页</span>
      <button class="btn tiny history-page-btn" id="historyNext" type="button"${page >= totalPages - 1 ? ' disabled' : ''}>下一页</button>
    </div>`;
}

function updateHistoryResults() {
  const save = ctx.save;
  const history = Array.isArray(save.history) ? save.history : [];
  const filtered = filterHistory(history, hstate, pool);
  const { items, page, totalPages, total } = paginateHistory(filtered, hstate.page, PAGE_SIZE);
  hstate.page = page;

  const summaryEl = $('historySummary');
  if (summaryEl) summaryEl.innerHTML = buildSummaryHtml(history, total);
  const theadEl = $('historyThead');
  if (theadEl) theadEl.innerHTML = buildTableHeadHtml();
  const tbodyEl = $('historyTbody');
  if (tbodyEl) tbodyEl.innerHTML = buildTableBodyHtml(history, items);
  const prev = $('historyPrev');
  if (prev) prev.disabled = page <= 0;
  const next = $('historyNext');
  if (next) next.disabled = page >= totalPages - 1;
  const pageInfo = $('historyPageInfo');
  if (pageInfo) pageInfo.textContent = `第 ${page + 1} / ${totalPages} 页`;
  const clearBtn = $('historyClearBtn');
  if (clearBtn) {
    clearBtn.disabled = history.length === 0;
    delete clearBtn.dataset.armed;
    clearBtn.textContent = '清空记录';
  }

  const pillsWrap = $('historyRarityPills');
  if (pillsWrap && typeof pillsWrap.querySelectorAll === 'function') {
    const allOn = hstate.rarities.size === 0;
    pillsWrap.querySelectorAll('[data-history-rarity]').forEach(btn => {
      const r = btn.dataset.historyRarity || 'all';
      const on = r === 'all' ? allOn : hstate.rarities.has(r);
      if (btn.classList) btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  const newBtn = $('historyNewOnly');
  if (newBtn) {
    if (newBtn.classList) newBtn.classList.toggle('is-on', hstate.newOnly);
    newBtn.setAttribute('aria-pressed', hstate.newOnly ? 'true' : 'false');
  }
  bindTableClicks();
}

function bindTableClicks() {
  const thead = $('historyThead');
  if (thead && typeof thead.querySelectorAll === 'function') {
    thead.querySelectorAll('[data-history-sort]').forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.historySort;
        if (!key) return;
        const col = SORT_COLS.find(c => c.key === key);
        if (hstate.sortKey === key) {
          hstate.sortDir = hstate.sortDir === 'desc' ? 'asc' : 'desc';
        } else {
          hstate.sortKey = key;
          hstate.sortDir = col ? col.defaultDir : 'desc';
        }
        hstate.page = 0;
        updateHistoryResults();
      };
    });
  }

  const tbody = $('historyTbody');
  if (tbody && typeof tbody.querySelectorAll === 'function') {
    tbody.querySelectorAll('[data-history-card]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.historyCard;
        if (id) openCard(id);
      };
    });
  }
}

function bindHistoryModal() {
  const body = $('dialogBody');
  if (!body) return;

  const searchEl = $('historySearch');
  if (searchEl) {
    searchEl.oninput = () => {
      hstate.query = searchEl.value || '';
      hstate.page = 0;
      updateHistoryResults();
    };
  }

  const sourceEl = $('historySource');
  if (sourceEl) {
    sourceEl.onchange = () => {
      hstate.source = sourceEl.value || 'all';
      hstate.page = 0;
      updateHistoryResults();
    };
  }

  const newBtn = $('historyNewOnly');
  if (newBtn) {
    newBtn.onclick = () => {
      hstate.newOnly = !hstate.newOnly;
      hstate.page = 0;
      updateHistoryResults();
    };
  }

  body.querySelectorAll('[data-history-rarity]').forEach(btn => {
    btn.onclick = () => {
      const r = btn.dataset.historyRarity || 'all';
      if (r === 'all') {
        hstate.rarities.clear();
      } else {
        if (hstate.rarities.has(r)) hstate.rarities.delete(r);
        else hstate.rarities.add(r);
        if (hstate.rarities.size >= TIER_NAMES.length) hstate.rarities.clear();
      }
      hstate.page = 0;
      updateHistoryResults();
    };
  });

  bindTableClicks();

  const prev = $('historyPrev');
  if (prev) {
    prev.onclick = () => {
      if (hstate.page > 0) { hstate.page -= 1; updateHistoryResults(); }
    };
  }
  const next = $('historyNext');
  if (next) {
    next.onclick = () => {
      hstate.page += 1;
      updateHistoryResults();
    };
  }

  const csvBtn = $('historyExportCsv');
  if (csvBtn) {
    csvBtn.onclick = () => {
      const list = filterHistory(ctx.save.history, hstate, pool);
      if (!list.length) { toast('当前筛选条件下暂无可导出的抽卡记录，请先抽卡或调整筛选条件'); return; }
      downloadBlob(formatHistoryCsv(list, pool), 'text/csv;charset=utf-8', 'csv');
      toast(`已导出 ${list.length} 条 CSV 记录`);
    };
  }

  const jsonBtn = $('historyExportJson');
  if (jsonBtn) {
    jsonBtn.onclick = () => {
      const list = filterHistory(ctx.save.history, hstate, pool);
      if (!list.length) { toast('当前筛选条件下暂无可导出的抽卡记录，请先抽卡或调整筛选条件'); return; }
      downloadBlob(formatHistoryJson(list, pool), 'application/json;charset=utf-8', 'json');
      toast(`已导出 ${list.length} 条 JSON 记录`);
    };
  }

  const clearBtn = $('historyClearBtn');
  if (clearBtn) {
    clearBtn.onclick = () => {
      if (!ctx.save.history || !ctx.save.history.length) return;
      if (clearBtn.dataset.armed) {
        clearPullHistory();
        hstate.page = 0;
        updateHistoryResults();
        toast('抽卡记录已清空（图鉴与保底已保留）');
      } else {
        clearBtn.dataset.armed = '1';
        clearBtn.textContent = '再点一次确认清空';
      }
    };
  }
}

export function openHistory() {
  hstate.page = 0;
  openDialog('抽卡记录', buildHistoryHtml());
  const dlg = $('dialog');
  if (dlg && dlg.classList) dlg.classList.add('is-history');
  bindHistoryModal();
}
