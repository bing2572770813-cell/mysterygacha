/* 奖杯：达成条件与进度。 */
import { ctx } from './../ctx.js';
import { $ } from './../dom.js';
import { stats } from './../store.js';
import { OFF_TROPHIES } from './../features.js';

const Trophy = window.MysticaTrophy;
const OFF = new Set(OFF_TROPHIES);
const SHOWN = Trophy.TROPHIES.filter(t => !OFF.has(t.id));
const save = ctx.save;

export function renderTrophy() {
  const st = stats();
  const done = save.achieved.length;
  $('trophyCount').textContent = `${save.achieved.filter(id => SHOWN.some(t => t.id === id)).length} / ${SHOWN.length}`;
  $('trophyList').innerHTML = SHOWN.map(t => {
    const has = save.achieved.includes(t.id);
    const p = Trophy.progress(t, st);
    return `<div class="trophy${has ? ' done' : ''}">
      <span class="trophy-icon">${has ? '✓' : '·'}</span>
      <span class="trophy-main"><span class="trophy-name">${t.name}</span><span class="trophy-desc">${t.desc}</span></span>
      <span class="trophy-prog">${has ? '已获得' : p.cur + ' / ' + p.need}</span>
      <span class="trophy-bar" aria-hidden="true"><i style="width:${has ? 100 : Math.round((p.cur / p.need) * 100)}%"></i></span>
    </div>`;
  }).join('');
}

