/* 奖杯：达成条件与进度。 */
import { ctx } from './../ctx.js';
import { $ } from './../dom.js';
import { stats } from './../store.js';

const Trophy = window.MysticaTrophy;
const save = ctx.save;

export function renderTrophy() {
  const st = stats();
  const done = save.achieved.length;
  $('trophyCount').textContent = `${done} / ${Trophy.TROPHIES.length}`;
  $('trophyList').innerHTML = Trophy.TROPHIES.map(t => {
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

