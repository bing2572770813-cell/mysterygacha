/* 首页：资源条、宝箱、进度概览、最近收录、成套卡包。 */
import { ctx } from './../ctx.js';
import { $, el, fmt, toast } from './../dom.js';
import { persist, levelState, stats } from './../store.js';
import { openCard } from './../card.js';
import { drawAndShow } from './../pull.js';

const Econ = window.MysticaEconomy;
const Trophy = window.MysticaTrophy;
const Face = window.MysticaFace;
const pool = ctx.pool;
const save = ctx.save;
const renderAll = () => ctx.renderAll();

export function renderHome() {
  const ls = levelState();
  $('stardust').textContent = fmt(save.stardust);
  $('levelNum').textContent = ls.level;
  $('uniqueCount').textContent = Object.keys(save.cards).length;
  $('poolCount').textContent = pool.size;
  $('levelFill').style.width = Math.min(100, (ls.exp / ls.need) * 100) + '%';
  $('levelText').textContent = `经验 ${ls.exp} / ${ls.need}`;
  $('chestBtn').hidden = save.chestReady <= 0;
  $('chestBtn').onclick = () => {
    const n = save.chestReady, v = save.chestValue;
    save.chestReady = 0; save.chestValue = 0;
    save.stardust += v;
    persist(); renderAll(); toast(`开启 ${n} 个宝箱 +${v} 星辰`);
  };
  // 套装包
  // 进度概览
  const st = stats();
  $('homeStats').innerHTML = [
    ['收录', st.unique + '/' + pool.size],
    ['成套', st.setsDone + '/' + pool.sets.length],
    ['合成', st.synths],
    ['奖杯', save.achieved.length + '/' + Trophy.TROPHIES.length],
  ].map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');

  // 最近收录
  const owned = Object.keys(save.cards);
  const recent = owned.slice(-8).reverse().map(id => pool.card(id)).filter(Boolean);
  $('recentWrap').hidden = recent.length === 0;
  $('recentRow').innerHTML = recent.map(c => Face.miniCard(c, { owned: true, fav: save.fav.includes(c.id) })).join('');
  $('recentRow').querySelectorAll('[data-card]').forEach(b => { b.onclick = () => openCard(b.dataset.card); });

  const row = $('packRow');
  row.innerHTML = '';
  for (const s of pool.sets.filter(s => s.ids.length >= 4)) {
    const cost = Econ.setPackCost(s.ids.length);
    const b = el('button', 'pack-chip', `${s.name} <b>${cost}</b> 星辰`);
    b.type = 'button';
    b.onclick = () => drawAndShow('set:' + s.id, cost);
    row.appendChild(b);
  }
}

