/* 抽卡记录弹窗：保底概览、来源与稀有度筛选、分页列表、点击看卡、导出 CSV / JSON。 */
import { ctx } from './../ctx.js';
import { $, esc, fmt, toast, openDialog, clearDialogReturnStack } from './../dom.js';
import { openCard } from './../card.js';
import { MAX_HISTORY } from './../store.js';

const Econ = window.MysticaEconomy;
const pool = ctx.pool;

const PAGE_SIZE = 10;
const RARITIES = ['all', 'N', 'R', 'SR', 'SSR', 'UR'];
const TIER_NAMES = ['N', 'R', 'SR', 'SSR', 'UR'];

const hstate = {
  source: 'all',
  rarity: 'all',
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

function tierNameOf(entry, activePool = pool) {
  if (typeof entry?.tier === 'number' && TIER_NAMES[entry.tier]) return TIER_NAMES[entry.tier];
  const card = activePool && typeof activePool.card === 'function' ? activePool.card(entry?.id) : null;
  return (card && card.rarity) || 'N';
}

function pityValueForRow(entry, rarity) {
  const p = entry && entry.pity ? entry.pity : { sr: 0, ssr: 0, ur: 0 };
  if (rarity === 'UR') return Number(p.ur) || 0;
  if (rarity === 'SSR') return Number(p.ssr) || 0;
  return Number(p.sr) || 0;
}

/* 按倒序（最新在前）过滤抽卡记录。 */
export function filterHistory(history, { source = 'all', rarity = 'all' } = {}, activePool = pool) {
  const list = Array.isArray(history) ? history : [];
  const out = [];
  for (let i = list.length - 1; i >= 0; i--) {
    const entry = list[i];
    if (!entry) continue;
    if (source !== 'all' && entry.kind !== source) continue;
    const rName = tierNameOf(entry, activePool);
    if (rarity !== 'all' && rName !== rarity) continue;
    out.push(entry);
  }
  return out;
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

function buildHistoryHtml() {
  const save = ctx.save;
  const history = Array.isArray(save.history) ? save.history : [];
  const sources = collectSources(history);
  if (!sources.some(o => o.value === hstate.source)) hstate.source = 'all';

  const filtered = filterHistory(history, hstate, pool);
  const { items, page, totalPages, total } = paginateHistory(filtered, hstate.page, PAGE_SIZE);
  hstate.page = page;

  const pity = save.pity || Econ.newPity();
  const srCur = Number(pity.sr) || 0;
  const ssrCur = Number(pity.ssr) || 0;
  const urCur = Number(pity.ur) || 0;
  const urCap = Econ.urLimit(pity);

  const sourceOptionsHtml = sources
    .map(o => `<option value="${esc(o.value)}"${o.value === hstate.source ? ' selected' : ''}>${esc(o.label)}</option>`)
    .join('');

  const pillsHtml = RARITIES.map(r => {
    const label = r === 'all' ? '全部' : r;
    const on = hstate.rarity === r;
    return `<button class="history-pill${on ? ' is-on' : ''}" type="button" data-history-rarity="${esc(r)}" aria-pressed="${on ? 'true' : 'false'}">${esc(label)}</button>`;
  }).join('');

  let tableBodyHtml;
  if (!items.length) {
    const msg = history.length
      ? '当前筛选条件下暂无记录，可切换来源或稀有度查看。'
      : '暂无抽卡记录，在主页撕开卡包后会自动记录在这里。';
    tableBodyHtml = `<tr><td colspan="6" class="history-empty">${esc(msg)}</td></tr>`;
  } else {
    tableBodyHtml = items.map(entry => {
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

  return `
    <div class="history-top">
      <span class="history-cap">保留最近 ${fmt(MAX_HISTORY)} 条记录</span>
      <div class="history-exports">
        <button class="btn tiny history-export-btn" id="historyExportCsv" type="button">导出 CSV</button>
        <button class="btn tiny history-export-btn" id="historyExportJson" type="button">导出 JSON</button>
      </div>
    </div>
    <div class="history-summary">
      SR 保底 <b>${srCur}/${Econ.PITY.sr}</b>
      <span class="history-sep" aria-hidden="true">·</span>
      SSR 保底 <b>${ssrCur}/${Econ.PITY.ssr}</b>
      <span class="history-sep" aria-hidden="true">·</span>
      UR 保底 <b class="history-ur-val">${urCur}/${urCap}</b>
      <span class="history-sep" aria-hidden="true">·</span>
      已记录 <b>${fmt(history.length)}</b> 抽${total !== history.length ? `（筛选 ${fmt(total)} 条）` : ''}
    </div>
    <div class="history-filters">
      <select class="history-select" id="historySource" aria-label="卡包来源筛选">${sourceOptionsHtml}</select>
      <div class="history-pills" role="group" aria-label="稀有度筛选">${pillsHtml}</div>
    </div>
    <div class="history-table-wrap">
      <table class="history-table" id="historyTable">
        <thead>
          <tr>
            <th>时间</th>
            <th>符号卡</th>
            <th>稀有度</th>
            <th>来源</th>
            <th>状态</th>
            <th class="history-pity">保底</th>
          </tr>
        </thead>
        <tbody>${tableBodyHtml}</tbody>
      </table>
    </div>
    <div class="history-pager">
      <button class="btn tiny history-page-btn" id="historyPrev" type="button"${page <= 0 ? ' disabled' : ''}>上一页</button>
      <span class="history-page-info">第 ${page + 1} / ${totalPages} 页</span>
      <button class="btn tiny history-page-btn" id="historyNext" type="button"${page >= totalPages - 1 ? ' disabled' : ''}>下一页</button>
    </div>`;
}

function bindHistoryModal() {
  const body = $('dialogBody');
  if (!body) return;

  const sourceEl = $('historySource');
  if (sourceEl) {
    sourceEl.onchange = () => {
      hstate.source = sourceEl.value || 'all';
      hstate.page = 0;
      renderHistoryModal();
    };
  }

  body.querySelectorAll('[data-history-rarity]').forEach(btn => {
    btn.onclick = () => {
      hstate.rarity = btn.dataset.historyRarity || 'all';
      hstate.page = 0;
      renderHistoryModal();
    };
  });

  body.querySelectorAll('[data-history-card]').forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.historyCard;
      if (!id) return;
      const filtered = filterHistory(ctx.save.history, hstate, pool);
      const seen = new Set();
      const scopedIds = [];
      for (const entry of filtered) {
        if (entry && entry.id && !seen.has(entry.id)) {
          seen.add(entry.id);
          scopedIds.push(entry.id);
        }
      }
      const savedPage = hstate.page;
      const savedSource = hstate.source;
      const savedRarity = hstate.rarity;
      openCard(id, {
        list: scopedIds.includes(id) ? scopedIds : [id],
        inPlace: true,
        history: 'none',
        returnTo: {
          label: '返回抽卡记录',
          restore: () => openHistory({
            preserveState: true,
            page: savedPage,
            source: savedSource,
            rarity: savedRarity,
            focusCard: id,
            restoring: true,
          }),
        },
      });
    };
  });

  const prev = $('historyPrev');
  if (prev) {
    prev.onclick = () => {
      if (hstate.page > 0) { hstate.page -= 1; renderHistoryModal(); }
    };
  }
  const next = $('historyNext');
  if (next) {
    next.onclick = () => {
      hstate.page += 1;
      renderHistoryModal();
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
}

function renderHistoryModal() {
  const body = $('dialogBody');
  if (!body) return;
  body.innerHTML = buildHistoryHtml();
  bindHistoryModal();
}

export function openHistory(opts = {}) {
  if (!opts.restoring) clearDialogReturnStack();
  if (opts.preserveState) {
    if (typeof opts.source === 'string') hstate.source = opts.source;
    if (typeof opts.rarity === 'string') hstate.rarity = opts.rarity;
    if (typeof opts.page === 'number' && Number.isFinite(opts.page) && opts.page >= 0) {
      hstate.page = Math.floor(opts.page);
    }
  } else {
    hstate.page = 0;
  }
  const dlg = $('dialog');
  if (dlg && dlg.dataset) {
    delete dlg.dataset.inspCard;
    delete dlg.dataset.shortcutsDialog;
  }
  openDialog('抽卡记录', buildHistoryHtml());
  if (dlg && dlg.classList) dlg.classList.add('is-history');
  bindHistoryModal();
  if (opts.focusCard) {
    const body = $('dialogBody');
    if (body && typeof body.querySelector === 'function') {
      const escCss = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape
        : s => String(s).replace(/["\\]/g, '\\$&');
      const target = body.querySelector(`[data-history-card="${escCss(opts.focusCard)}"]`);
      if (target && typeof target.focus === 'function') {
        try { target.focus({ preventScroll: true }); } catch {}
      }
    }
  }
}
