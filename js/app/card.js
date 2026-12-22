/* 单张卡：卡面标记、典藏详情检视器（3D 审视 / 著录 / 统计 / 快捷切换 / 分享 / 深链）、收藏、兑换。 */
import { ctx } from './ctx.js';
import { $, esc, fmt, toast, openDialog } from './dom.js';
import { sfx } from './sfx.js';
import { persist, questTrack, grantCard, levelState } from './store.js';
import { plateHtml, oddsOf, entryScore, hayOf } from './entries.js';
import { saveCardImage } from './share.js';

const Econ = window.MysticaEconomy;
const Face = window.MysticaFace;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

const SEQ_SETS = new Set(['set-goetia', 'set-hexagrams', 'set-runes', 'set-tarot']);
const RARITY_RANK = { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 };
const VOLUMES = {
  cn: ['set-hexagrams', 'set-taoist'],
  eu: ['set-alchemy', 'set-metals', 'set-tarot', 'set-kabbalah', 'set-goetia'],
  north: ['set-runes', 'set-norse', 'set-ogham', 'set-celtic'],
  med: ['set-egypt', 'set-mesopotamia', 'set-slavic'],
  asia: ['set-mantra', 'set-eastasia'],
  amer: ['set-mesoamerica', 'set-polynesia', 'set-inuit'],
  afr: ['set-africa'],
  misc: ['set-misc'],
};

let activeCardId = null;
let activeNavList = [];
let cleanupTilt = null;
let keyBound = false;
let dialogCloseBound = false;
let copyResetTimer = 0;

function isFilled(v) {
  return v != null && String(v).trim() !== '' && String(v).trim() !== '—';
}

function cardCode(c) {
  const setIds = pool.set(c.set)?.ids || [];
  // 卡号：只有「本身就有序列」的体系用体系序号（柱号、卦序、卢恩序），
  // 其余体系的 number 是象征数字（如五行之数），直接拿来当卡号会撞号
  const seq = (SEQ_SETS.has(c.set) && /^\d+$/.test(String(c.number)))
    ? String(c.number)
    : String(Math.max(1, setIds.indexOf(c.id) + 1));
  const no = seq.padStart(3, '0');
  const prefix = (c.set || '').replace('set-', '').slice(0, 2).toUpperCase() || 'MY';
  return `${prefix}-${no}`;
}

function ensureInspectorStyle() {
  if (typeof document === 'undefined' || !document.head || typeof document.head.appendChild !== 'function') return;
  if (document.getElementById('mystica-inspector-style')) return;
  const st = document.createElement('style');
  st.id = 'mystica-inspector-style';
  st.textContent = `
.insp-nav{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 10px}
.insp-nav-btn{min-height:36px;padding:6px 11px;border-radius:999px;background:#fffdf8;border:1px solid #e3d9c5;font-size:12px;color:var(--ink-soft);display:inline-flex;align-items:center;gap:4px;max-width:42%;transition:background .15s var(--ease),border-color .15s var(--ease)}
.insp-nav-btn:hover:not(:disabled){background:#fff;border-color:var(--gold-2)}
.insp-nav-btn:disabled{opacity:.42;cursor:not-allowed}
.insp-nav-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.insp-nav-pos{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.insp-stage{perspective:960px}
.insp-stage .card{transform-style:preserve-3d;transition:transform .26s var(--ease);touch-action:pan-y}
.insp-stage .card.is-tilting{transition:transform .06s linear;will-change:transform}
.insp-sheen{position:absolute;inset:0;pointer-events:none;border-radius:inherit;z-index:3;opacity:var(--sheen-o,0);transition:opacity .24s var(--ease);background:radial-gradient(circle 220px at var(--sheen-x,50%) var(--sheen-y,50%),rgba(255,255,255,.52),rgba(255,248,225,.16) 44%,transparent 72%);mix-blend-mode:soft-light}
@media (prefers-reduced-motion:reduce){.insp-stage .card{transform:none!important;transition:none!important}.insp-sheen{display:none!important}}
body.reduce-motion .insp-stage .card{transform:none!important;transition:none!important}
body.reduce-motion .insp-sheen{display:none!important}
.insp-telemetry{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:12px 0 0}
.insp-stat{padding:8px 8px 7px;border-radius:10px;background:rgba(255,253,248,.86);border:1px solid #e6decb;text-align:center;min-width:0}
.insp-stat-k{display:block;font-size:10px;color:var(--faint);letter-spacing:.06em}
.insp-stat-v{display:block;margin-top:2px;font-size:12.5px;font-weight:700;color:var(--ink);font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.insp-stat-s{display:block;margin-top:1px;font-size:10px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.insp-lore{margin:12px 0 0;padding:11px 12px;border-radius:12px;background:rgba(255,253,248,.82);border:1px solid #e6decb}
.insp-lore-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px}
.insp-lore-title{font-size:11px;font-weight:700;letter-spacing:.12em;color:var(--gold);margin:0}
.insp-lore-series{font-size:10.5px;color:var(--muted);padding:1px 8px;border-radius:999px;background:#fff;border:1px solid #e6decb;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.insp-dl{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 10px;margin:0;font-size:11.5px}
.insp-dl-item{min-width:0}
.insp-dl-item dt{font-size:10px;color:var(--faint);letter-spacing:.06em;margin:0}
.insp-dl-item dd{margin:1px 0 0;color:var(--ink-soft);font-weight:500;overflow-wrap:anywhere}
.insp-cite{margin:9px 0 0;padding-top:8px;border-top:1px solid #c9bda640;font-size:11.5px;line-height:1.6;color:var(--muted)}
.insp-cite b{color:var(--ink-soft);font-weight:600}
.insp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.insp-actions .btn{flex:1 1 92px;min-height:40px;padding:8px 10px;font-size:12.5px}
.insp-actions .btn.is-copied{border-color:var(--gold-2);color:var(--gold);background:#fffaf0}
.insp-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
`;
  document.head.appendChild(st);
}

export function cardMarkup(id, extra = '', moreExtra = '') {
  const c = pool.card(id);
  const chips = [
    ['体系', c.system], ['元素', c.element], ['行星', c.planet], ['金属', c.metal],
    ['颜色', c.color], ['数字', c.number], ['方位', c.direction], ['时代', c.era],
  ].filter(([, v]) => isFilled(v));
  const code = cardCode(c);
  const chipHtml = ([k, v]) => `<span class="chip">${esc(k)} <b>${esc(v)}</b></span>`;
  const restChips = chips.slice(3).map(chipHtml).join('');
  const rarity = esc(c.rarity);
  const seal = esc(String(c.system || '').slice(0, 2));
  const origHtml = isFilled(c.name_orig) ? `<p class="card-orig">${esc(c.name_orig)}</p>` : '';
  const flavorHtml = isFilled(c.flavor) ? `<p class="card-flavor">${esc(c.flavor)}</p>` : '';
  const meaningHtml = isFilled(c.meaning) ? `<p class="card-meaning">${esc(c.meaning)}</p>` : '';
  return `<article class="card r-${rarity}">
    <span class="card-frame" aria-hidden="true"></span>
    <span class="insp-sheen" aria-hidden="true"></span>
    <div class="card-top"><span>${esc(c.tradition)} · ${esc(c.system)}</span><span class="card-meta"><span class="card-no">${esc(code)}</span><span class="tier-badge">${rarity}</span></span></div>
    <div class="card-face"><span class="card-seal" aria-hidden="true">${seal}</span>${Face.face(c, { size: 240 })}</div>
    <h2 class="card-name">${esc(c.name_cn)}</h2>
    ${origHtml}
    ${flavorHtml}
    ${meaningHtml}
    <div class="chips">${chips.slice(0, 3).map(chipHtml).join('')}</div>
    ${(restChips || moreExtra) ? `<details class="card-more"><summary>更多</summary>${restChips ? `<div class="chips">${restChips}</div>` : ''}${moreExtra}</details>` : ''}
    ${extra}
  </article>`;
}

export function toggleFav(id) {
  const i = save.fav.indexOf(id);
  if (i >= 0) save.fav.splice(i, 1); else { save.fav.push(id); questTrack('fav'); }
  persist(); renderAll();
  if (!$('resultOverlay').hidden) {
    const btn = $('resultBody').querySelector('[data-fav]');
    if (btn) btn.textContent = save.fav.includes(id) ? '取消收藏' : '收藏';
  }
  toast(save.fav.includes(id) ? '已收藏' : '已取消');
}

function isReducedMotion() {
  const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  const bodyReduced = typeof document !== 'undefined' && document.body && document.body.classList
    ? document.body.classList.contains('reduce-motion')
    : false;
  return Boolean((mq && mq.matches) || bodyReduced);
}

function bindCardTilt(cardEl) {
  if (!cardEl || typeof cardEl.addEventListener !== 'function' || isReducedMotion()) return () => {};
  let rafId = 0;
  let tiltX = 0;
  let tiltY = 0;
  let sheenX = 50;
  let sheenY = 50;
  let active = false;

  const applyFrame = () => {
    rafId = 0;
    if (!active) return;
    cardEl.style.transform = `rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) translateZ(0)`;
    cardEl.style.setProperty('--sheen-x', `${sheenX.toFixed(1)}%`);
    cardEl.style.setProperty('--sheen-y', `${sheenY.toFixed(1)}%`);
    cardEl.style.setProperty('--sheen-o', '1');
  };

  const onMove = e => {
    if (isReducedMotion()) return;
    const rect = typeof cardEl.getBoundingClientRect === 'function' ? cardEl.getBoundingClientRect() : null;
    if (!rect || !rect.width || !rect.height) return;
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    tiltX = (0.5 - py) * 14;
    tiltY = (px - 0.5) * 16;
    sheenX = px * 100;
    sheenY = py * 100;
    if (!active) {
      active = true;
      cardEl.classList.add('is-tilting');
    }
    if (!rafId && typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(applyFrame);
    }
  };

  const onLeave = () => {
    active = false;
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    cardEl.classList.remove('is-tilting');
    cardEl.style.transform = '';
    cardEl.style.setProperty('--sheen-o', '0');
  };

  cardEl.addEventListener('pointermove', onMove, { passive: true });
  cardEl.addEventListener('pointerleave', onLeave);
  cardEl.addEventListener('pointercancel', onLeave);

  return () => {
    onLeave();
    cardEl.removeEventListener('pointermove', onMove);
    cardEl.removeEventListener('pointerleave', onLeave);
    cardEl.removeEventListener('pointercancel', onLeave);
  };
}

function activeBinderIds() {
  if (typeof document === 'undefined' || ctx.view !== 'binder') return null;
  const allCards = ctx.data && Array.isArray(ctx.data.cards) ? ctx.data.cards : [];
  if (!allCards.length) return null;

  const favOnly = Boolean($('tabFav')?.classList?.contains('is-on'));
  const volBtn = $('volumeRow')?.querySelector?.('.volume.is-on');
  const volId = volBtn?.dataset?.vol || '';
  const volSets = volId && VOLUMES[volId] ? new Set(VOLUMES[volId]) : null;
  const tierBtn = $('tierPills')?.querySelector?.('.rarity-pill.is-on');
  const tier = tierBtn?.dataset?.tier || '';
  const system = $('filterSystem')?.value || '';
  const element = $('filterElement')?.value || '';
  const owned = $('filterOwned')?.value || '';
  const sort = $('sortBy')?.value || '';
  const q = String($('search')?.value || '').trim().toLowerCase();

  const list = allCards.filter(c => {
    if (volSets && !volSets.has(c.set)) return false;
    if (favOnly && !save.fav.includes(c.id)) return false;
    if (owned === 'owned' && !save.cards[c.id]) return false;
    if (owned === 'unowned' && save.cards[c.id]) return false;
    if (system && c.system !== system) return false;
    if (element && c.element !== element) return false;
    if (tier && c.rarity !== tier) return false;
    if (q && !hayOf(c).includes(q)) return false;
    return true;
  });

  if (sort) {
    const indexed = list.map((c, i) => ({ c, i }));
    if (sort === 'rarity-desc' || sort === 'rarity-asc') {
      const dir = sort === 'rarity-desc' ? -1 : 1;
      indexed.sort((a, b) => (((RARITY_RANK[a.c.rarity] ?? 0) - (RARITY_RANK[b.c.rarity] ?? 0)) * dir) || (a.i - b.i));
    } else if (sort === 'count-desc') {
      indexed.sort((a, b) => ((save.cards[b.c.id] || 0) - (save.cards[a.c.id] || 0))
        || ((RARITY_RANK[b.c.rarity] ?? 0) - (RARITY_RANK[a.c.rarity] ?? 0))
        || (a.i - b.i));
    } else if (sort === 'unowned-first') {
      indexed.sort((a, b) => ((save.cards[a.c.id] ? 1 : 0) - (save.cards[b.c.id] ? 1 : 0)) || (a.i - b.i));
    } else if (sort === 'score-desc' || sort === 'queue') {
      const dir = sort === 'score-desc' ? -1 : 1;
      indexed.sort((a, b) => ((entryScore(a.c).total - entryScore(b.c).total) * dir) || (a.i - b.i));
    }
    return indexed.map(x => x.c.id);
  }
  return list.map(c => c.id);
}

function resolveNavList(id, opts) {
  if (Array.isArray(opts.list) && opts.list.includes(id)) return opts.list;
  const binderIds = activeBinderIds();
  if (binderIds && binderIds.includes(id)) return binderIds;
  const catalog = ctx.data && Array.isArray(ctx.data.cards) ? ctx.data.cards.map(c => c.id) : [];
  return catalog.includes(id) ? catalog : [id];
}

function formatDropPct(p) {
  const pct = p * 100;
  if (pct >= 1) return `${pct.toFixed(2)}%`;
  if (pct >= 0.1) return `${pct.toFixed(3)}%`;
  return `${pct.toFixed(4)}%`;
}

function buildTelemetryHtml(c) {
  const od = oddsOf(c);
  const lv = levelState().level;
  const tierN = (pool.byTier[pool.tierIndex(c.id)] || []).length || 1;
  const cardProb = od.p / tierN;
  const count = save.cards[c.id] || 0;
  const dupes = Math.max(0, count - 1);
  const isFav = save.fav.includes(c.id);

  const setObj = pool.set(c.set);
  const setIds = setObj?.ids || [];
  const setOwned = setIds.filter(x => save.cards[x]).length;
  const setPct = setIds.length ? Math.round((setOwned / setIds.length) * 100) : 0;
  const totalOwned = Object.keys(save.cards).length;
  const nextMs = [25, 50, 75, 100].find(m => totalOwned < Math.ceil(pool.size * m / 100));
  const msHint = setOwned === setIds.length && setIds.length > 0
    ? '套装已集齐'
    : (nextMs ? `距 ${nextMs}% 差 ${Math.ceil(pool.size * nextMs / 100) - totalOwned} 张` : '全图鉴达成');

  return `<section class="insp-telemetry" aria-label="收藏统计">
    <div class="insp-stat">
      <span class="insp-stat-k">单抽概率 · Lv.${lv}</span>
      <span class="insp-stat-v">1 / ${od.oneIn}</span>
      <span class="insp-stat-s">${esc(c.rarity)} · ${formatDropPct(cardProb)}</span>
    </div>
    <div class="insp-stat">
      <span class="insp-stat-k">持有与收录</span>
      <span class="insp-stat-v">${count > 0 ? `已收录 ×${count}` : '未收录'}</span>
      <span class="insp-stat-s">${count > 0 ? (dupes > 0 ? `重复 ${dupes} 张` : '首张珍藏') : '抽卡或兑换可得'}${isFav ? ' · ★' : ''}</span>
    </div>
    <div class="insp-stat">
      <span class="insp-stat-k">套装进度</span>
      <span class="insp-stat-v">${setOwned} / ${setIds.length}（${setPct}%）</span>
      <span class="insp-stat-s">${esc(msHint)}</span>
    </div>
  </section>`;
}

function buildLoreHtml(c) {
  const setObj = pool.set(c.set);
  const seriesName = setObj ? setObj.name : c.system;
  const facts = [
    ['文化传统', c.tradition],
    ['符号体系', c.system],
    ['所属时代', c.era],
    ['定档依据', c.rarity_basis],
  ].filter(([, v]) => isFilled(v));

  const citeParts = [];
  if (c.cite && typeof c.cite === 'object') {
    if (isFilled(c.cite.work)) citeParts.push(`<b>${esc(c.cite.work)}</b>`);
    if (isFilled(c.cite.part)) citeParts.push(esc(c.cite.part));
    if (isFilled(c.cite.version)) citeParts.push(esc(c.cite.version));
    if (isFilled(c.cite.locator)) citeParts.push(esc(c.cite.locator));
  }
  const sourceLine = citeParts.length
    ? `典籍著录：${citeParts.join(' · ')}`
    : (isFilled(c.source) ? `文献来源：${esc(c.source)}` : '');

  if (!facts.length && !sourceLine) return '';
  return `<section class="insp-lore" aria-label="渊源与著录">
    <div class="insp-lore-head">
      <h3 class="insp-lore-title">渊源与著录</h3>
      ${isFilled(seriesName) ? `<span class="insp-lore-series">${esc(seriesName)}</span>` : ''}
    </div>
    ${facts.length ? `<dl class="insp-dl">${facts.map(([k, v]) => `<div class="insp-dl-item"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
    ${sourceLine ? `<p class="insp-cite">${sourceLine}</p>` : ''}
  </section>`;
}

function buildNavHtml(id, navList) {
  const idx = navList.indexOf(id);
  const total = navList.length;
  const prevId = idx > 0 ? navList[idx - 1] : null;
  const nextId = idx >= 0 && idx < total - 1 ? navList[idx + 1] : null;
  const prevCard = prevId ? pool.card(prevId) : null;
  const nextCard = nextId ? pool.card(nextId) : null;
  return `<nav class="insp-nav" aria-label="卡片切换">
    <button class="insp-nav-btn" id="cardPrev" type="button" ${prevCard ? '' : 'disabled'} aria-label="${prevCard ? `上一张：${esc(prevCard.name_cn)}` : '首张，已是第一张'}">
      <span aria-hidden="true">‹</span><span class="insp-nav-label">${prevCard ? esc(prevCard.name_cn) : '首张'}</span>
    </button>
    <span class="insp-nav-pos" aria-label="当前位置">${idx >= 0 ? idx + 1 : 1} / ${Math.max(1, total)}</span>
    <button class="insp-nav-btn" id="cardNext" type="button" ${nextCard ? '' : 'disabled'} aria-label="${nextCard ? `下一张：${esc(nextCard.name_cn)}` : '末张，已是最后一张'}">
      <span class="insp-nav-label">${nextCard ? esc(nextCard.name_cn) : '末张'}</span><span aria-hidden="true">›</span>
    </button>
  </nav>`;
}

async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  if (typeof document === 'undefined' || !document.body || typeof document.execCommand !== 'function') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
  document.body.appendChild(ta);
  try {
    ta.select();
    return Boolean(document.execCommand('copy'));
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

function bindGlobalInspectorEvents() {
  if (!keyBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    keyBound = true;
    document.addEventListener('keydown', e => {
      if (!activeCardId) return;
      const dlg = $('dialog');
      if (!dlg || !dlg.open) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const idx = activeNavList.indexOf(activeCardId);
      if (idx < 0) return;
      const nextIdx = e.key === 'ArrowLeft' ? idx - 1 : idx + 1;
      if (nextIdx < 0 || nextIdx >= activeNavList.length) return;
      e.preventDefault();
      openCard(activeNavList[nextIdx], { history: 'replace', inPlace: true, list: activeNavList });
    });
  }
  const dlg = typeof document !== 'undefined' ? $('dialog') : null;
  if (!dialogCloseBound && dlg && typeof dlg.addEventListener === 'function') {
    dialogCloseBound = true;
    dlg.addEventListener('close', () => {
      if (cleanupTilt) { cleanupTilt(); cleanupTilt = null; }
      activeCardId = null;
      clearTimeout(copyResetTimer);
      if (dlg.dataset) delete dlg.dataset.inspCard;
    });
  }
}

export function openCard(id, opts = {}) {
  const c = pool.card(id);
  if (!c) return false;
  ensureInspectorStyle();
  bindGlobalInspectorEvents();

  if (cleanupTilt) { cleanupTilt(); cleanupTilt = null; }
  clearTimeout(copyResetTimer);

  const navList = resolveNavList(c.id, opts);
  activeCardId = c.id;
  activeNavList = navList;

  const related = (c.related || []).map(rid => pool.card(rid)).filter(Boolean);
  const relatedHtml = related.length
    ? `<p class="muted card-related">关联：${related.map(r => `<button class="link-inline" type="button" data-rel="${esc(r.id)}">${esc(r.name_cn)}</button>`).join('、')}</p>`
    : '';
  const archiveNote = `<p class="source">卡号 ${esc(cardCode(c))} · ${esc(c.tradition)} · ${esc(c.system)}</p>`;
  const moreHtml = plateHtml(c) + relatedHtml + archiveNote;

  const actionsHtml = `<div class="result-actions insp-actions">
    <button class="btn" type="button" id="cardFav">${save.fav.includes(id) ? '取消收藏' : '收藏'}</button>
    <button class="btn" type="button" id="cardShare">分享卡面</button>
    <button class="btn" type="button" id="cardCopyLink">复制链接</button>
  </div>
  <span class="insp-sr" id="inspCopyStatus" role="status" aria-live="polite"></span>`;

  const cardBlock = `<div class="insp-stage">${cardMarkup(id, actionsHtml, moreHtml)}</div>`;
  const telemetryHtml = buildTelemetryHtml(c);
  const loreHtml = buildLoreHtml(c);
  const navHtml = buildNavHtml(c.id, navList);

  /* 未拥有的卡只留一条「定向兑换」：市场里买现成卡是随机价，这里花三倍价买任意一张。
     以前这里还有一个原价按钮，等于同一个结果两个价钱，用户没法判断该按哪个。 */
  const unowned = !save.cards[c.id];
  const price = Econ.cardPrice(pool.tierIndex(c.id)) * 3;
  const dust = save.stardust;
  const lack = Math.max(0, price - dust);
  const canAfford = lack === 0;
  const buyTip = canAfford ? '' : ` title="${esc(`需要 ${fmt(price)} 星辰，还差 ${fmt(lack)} 星辰`)}"`;
  const buyLabel = canAfford
    ? `用 ${fmt(price)} 星辰收下`
    : `星辰不足（还差 ${fmt(lack)}）`;
  const buyHtml = unowned
    ? `<div class="basis-box target-exchange">
         <p class="basis-title">定向兑换</p>
         <p class="target-exchange-meta">
           <span>需要 <b>${esc(fmt(price))} 星辰</b></span>
           <span class="target-exchange-balance">当前 <b>${esc(fmt(dust))} 星辰</b></span>
           ${canAfford ? '' : `<span class="target-exchange-shortfall">还差 ${esc(fmt(lack))} 星辰</span>`}
         </p>
         <p class="muted">市场货架上的卡是这个价的三分之一，但只能买到当天刷出来的那几张。</p>
         <p class="target-exchange-actions"><button class="btn${canAfford ? ' primary' : ''}" type="button" id="targetBuy"${buyTip}${canAfford ? '' : ' disabled aria-disabled="true"'}>${esc(buyLabel)}</button></p>
       </div>`
    : '';

  const dlg = $('dialog');
  const titleText = `${c.tradition} · ${c.name_cn}`;
  const fullHtml = navHtml + cardBlock + telemetryHtml + loreHtml + buyHtml;
  const updateInPlace = Boolean(dlg && dlg.open && (opts.inPlace || (dlg.dataset && dlg.dataset.inspCard)));

  if (updateInPlace) {
    $('dialogTitle').textContent = titleText;
    $('dialogBody').innerHTML = fullHtml;
  } else {
    if (dlg && dlg.open) {
      if (ctx.closeCardSilently) ctx.closeCardSilently();
      else dlg.close();
    }
    openDialog(titleText, fullHtml);
  }
  if (dlg && dlg.dataset) dlg.dataset.inspCard = c.id;
  if (ctx.onCardOpen) ctx.onCardOpen(c.id, opts);

  const cardEl = $('dialogBody')?.querySelector?.('.card');
  if (cardEl) cleanupTilt = bindCardTilt(cardEl);

  const prevBtn = $('cardPrev');
  const nextBtn = $('cardNext');
  const idx = navList.indexOf(c.id);
  if (prevBtn && idx > 0) {
    prevBtn.onclick = () => openCard(navList[idx - 1], { history: 'replace', inPlace: true, list: navList });
  }
  if (nextBtn && idx >= 0 && idx < navList.length - 1) {
    nextBtn.onclick = () => openCard(navList[idx + 1], { history: 'replace', inPlace: true, list: navList });
  }

  const tbuy = $('targetBuy');
  if (tbuy) tbuy.onclick = () => { if (targetedBuy(c.id, price)) $('dialog').close(); };
  $('cardFav').onclick = () => { toggleFav(id); openCard(id, { history: 'none', inPlace: true, list: navList }); };

  const shareBtn = $('cardShare');
  if (shareBtn) {
    shareBtn.onclick = () => {
      if (shareBtn.disabled) return;
      shareBtn.disabled = true;
      const origLabel = shareBtn.textContent;
      shareBtn.textContent = '生成中…';
      saveCardImage(c.id)
        .catch(() => toast('存图失败'))
        .finally(() => {
          shareBtn.disabled = false;
          shareBtn.textContent = origLabel;
        });
    };
  }

  const copyBtn = $('cardCopyLink');
  if (copyBtn) {
    copyBtn.onclick = async () => {
      const url = typeof ctx.cardUrl === 'function' ? ctx.cardUrl(c.id) : '#card/' + encodeURIComponent(c.id);
      const ok = await copyText(url);
      const statusEl = $('inspCopyStatus');
      if (ok) {
        copyBtn.textContent = '已复制 ✓';
        copyBtn.classList.add('is-copied');
        if (statusEl) statusEl.textContent = `已复制「${c.name_cn}」链接`;
        toast('链接已复制');
        clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          copyBtn.textContent = '复制链接';
          copyBtn.classList.remove('is-copied');
        }, 1800);
      } else {
        if (statusEl) statusEl.textContent = '复制失败，请手动复制地址栏链接';
        toast('复制失败，请手动复制地址栏');
      }
    };
  }

  document.querySelectorAll('#dialogBody [data-rel]').forEach(b => {
    b.onclick = () => openCard(b.dataset.rel);
  });
  return true;
}

// ── 对话框 ──
function targetedBuy(id, price) {
  if (save.cards[id]) { toast('已经拥有了'); return false; }
  if (save.stardust < price) { toast(`还差 ${price - save.stardust} 星辰`); return false; }
  save.stardust -= price;
  sfx.buy(); questTrack('exchange');
  grantCard(id);
  toast(`收下「${pool.card(id).name_cn}」`);
  return true;
}
