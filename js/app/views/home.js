/* 首页与进度概览：资源条、等级宝箱、收集统计、最近收录。 */
import { ctx } from './../ctx.js';
import { OFF_TROPHIES } from './../features.js';
import { $, fmt, toast } from './../dom.js';
import { persist, levelState, stats } from './../store.js';
import { openCard } from './../card.js';

const Trophy = window.MysticaTrophy;
const Face = window.MysticaFace;
const OFF_T = new Set(OFF_TROPHIES);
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
  const levelBar = $('levelBar') || $('levelFill')?.parentElement;
  if (levelBar && typeof levelBar.setAttribute === 'function') {
    levelBar.setAttribute('aria-valuemin', '0');
    levelBar.setAttribute('aria-valuemax', String(ls.need));
    levelBar.setAttribute('aria-valuenow', String(Math.min(ls.need, Math.max(0, ls.exp))));
    levelBar.setAttribute('aria-label', `等级 ${ls.level} 经验进度`);
  }
  $('levelText').textContent = `经验 ${ls.exp} / ${ls.need}`;

  const chestBtn = $('chestBtn');
  chestBtn.hidden = save.chestReady <= 0;
  if (save.chestReady > 0) {
    chestBtn.textContent = `领取宝箱 ×${save.chestReady}（+${fmt(save.chestValue)} 星辰）`;
  }
  chestBtn.onclick = () => {
    const n = save.chestReady, v = save.chestValue;
    save.chestReady = 0; save.chestValue = 0;
    save.stardust += v;
    persist(); renderAll(); toast(`开启 ${n} 个宝箱 +${v} 星辰`);
  };

  // 进度概览
  const st = stats();
  const achievedShown = save.achieved.filter(id => !OFF_T.has(id)).length;
  const statItems = [
    ['收录', st.unique + '/' + pool.size],
    ['成套', st.setsDone + '/' + pool.sets.length],
    ['奖杯', achievedShown + '/' + (Trophy.TROPHIES.length - OFF_TROPHIES.length)],
  ];
  $('homeStats').replaceChildren(...statItems.map(([k, v]) => {
    const row = document.createElement('div');
    row.className = 'stat';
    const label = document.createElement('span');
    label.textContent = String(k);
    const val = document.createElement('b');
    val.textContent = String(v);
    row.append(label, val);
    return row;
  }));

  // 最近收录
  const owned = Object.keys(save.cards);
  const recent = owned.slice(-8).reverse().map(id => pool.card(id)).filter(Boolean);
  $('recentWrap').hidden = recent.length === 0;
  $('recentRow').innerHTML = recent.map(c => Face.miniCard(c, { owned: true, fav: save.fav.includes(c.id) })).join('');
  $('recentRow').querySelectorAll('[data-card]').forEach(b => { b.onclick = () => openCard(b.dataset.card); });
}

