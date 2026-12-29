/* 奖杯：达成条件与进度。 */
import { ctx } from './../ctx.js';
import { $, esc } from './../dom.js';
import { stats } from './../store.js';
import { OFF_TROPHIES } from './../features.js';
import { loadStylesheet } from './../lazy-lib.js';

if (typeof window !== 'undefined' && typeof window.HTMLLinkElement === 'function') {
  await loadStylesheet('css/lazy/trophy.css');
}

const Trophy = window.MysticaTrophy;
const OFF = new Set(OFF_TROPHIES);
const SHOWN = Trophy.TROPHIES.filter(t => !OFF.has(t.id));
const SHOWN_IDS = new Set(SHOWN.map(t => t.id));
const save = ctx.save;

let lastTrophySig = '';

export function renderTrophy() {
  const listEl = $('trophyList');
  const sig = `${ctx.rev}|${save.achieved.length}|${save.pulls}|${save.fav.length}|${save.exp}|${Object.keys(save.cards || {}).length}`;
  if (sig === lastTrophySig && listEl && listEl.childElementCount) return;
  lastTrophySig = sig;

  const st = stats();
  const achievedSet = new Set(save.achieved);
  let shownDone = 0;
  for (const id of achievedSet) if (SHOWN_IDS.has(id)) shownDone++;
  $('trophyCount').textContent = `${shownDone} / ${SHOWN.length}`;
  listEl.innerHTML = SHOWN.map(t => {
    const has = achievedSet.has(t.id);
    const p = Trophy.progress(t, st);
    const cur = Number.isFinite(Number(p.cur)) ? Math.max(0, Number(p.cur)) : 0;
    const need = Number.isFinite(Number(p.need)) && Number(p.need) > 0 ? Number(p.need) : 1;
    const pct = has ? 100 : Math.max(0, Math.min(100, Math.round((cur / need) * 100)));
    return `<div class="trophy${has ? ' done' : ''}">
      <span class="trophy-icon">${has ? '✓' : '·'}</span>
      <span class="trophy-main"><span class="trophy-name">${esc(t.name)}</span><span class="trophy-desc">${esc(t.desc)}</span></span>
      <span class="trophy-prog">${has ? '已获得' : cur + ' / ' + need}</span>
      <span class="trophy-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
    </div>`;
  }).join('');
}

