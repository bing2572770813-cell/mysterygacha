/* 首页与进度概览：资源条、等级宝箱、收集统计、最近收录。 */
import { ctx } from './../ctx.js';
import { OFF_TROPHIES } from './../features.js';
import { $, fmt, toast } from './../dom.js';
import { persist, levelState, stats } from './../store.js';
import { openCard } from './../card.js';
import { pityLine } from './../pull.js';

const Econ = window.MysticaEconomy;
const Trophy = window.MysticaTrophy;
const Face = window.MysticaFace;
const OFF_T = new Set(OFF_TROPHIES);
const pool = ctx.pool;
const renderAll = () => ctx.renderAll();

let lastHomeSig = '';
let lastRecentSig = '';

export function renderHome() {
  const save = ctx.save;
  const owned = Object.keys(save.cards);
  const pity = save.pity || {};
  const sig = `${ctx.rev}|${save.stardust}|${save.exp}|${save.pulls}|${save.chestReady}|${save.chestValue}|${save.fav.length}|${owned.length}|${owned[owned.length - 1] || ''}|${save.achieved.length}|${pity.sr}|${pity.ssr}|${pity.ur}|${pity.urSeen ? 1 : 0}`;
  const recentRow = $('recentRow');
  if (recentRow && !recentRow.dataset.delegated) {
    recentRow.dataset.delegated = '1';
    recentRow.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-card]') : null;
      if (btn && btn.dataset.card && (!recentRow.contains || recentRow.contains(btn))) openCard(btn.dataset.card);
    });
  }
  const homeStatsEl = $('homeStats');
  if (sig === lastHomeSig && homeStatsEl && homeStatsEl.childElementCount) return;
  lastHomeSig = sig;

  const ls = levelState();
  $('stardust').textContent = fmt(save.stardust);
  $('levelNum').textContent = ls.level;
  $('uniqueCount').textContent = owned.length;
  $('poolCount').textContent = pool.size;
  $('levelFill').style.width = Math.min(100, (ls.exp / ls.need) * 100) + '%';
  $('levelText').textContent = `经验 ${ls.exp} / ${ls.need}`;

  const drawTen = $('drawTen');
  if (drawTen) {
    const cost = Econ.TEN_PULL_COST;
    const lack = Math.max(0, cost - save.stardust);
    const affordable = lack === 0;
    drawTen.classList.toggle('is-unaffordable', !affordable);
    if (affordable) {
      drawTen.removeAttribute('data-unaffordable');
      drawTen.removeAttribute('title');
    } else {
      drawTen.setAttribute('data-unaffordable', 'true');
      drawTen.setAttribute('title', `星辰不足，需要 ${cost} 星辰，还差 ${lack} 星辰`);
    }
    const costEl = $('drawTenCost');
    if (costEl) {
      costEl.textContent = affordable ? `${fmt(cost)} 星辰` : `${fmt(cost)} 星辰 · 缺 ${fmt(lack)}`;
    }
  }

  const homePity = $('homePityLine');
  if (homePity) homePity.innerHTML = pityLine();

  const chestBtn = $('chestBtn');
  chestBtn.hidden = save.chestReady <= 0;
  if (save.chestReady > 0) {
    chestBtn.textContent = `领取宝箱 ×${save.chestReady}（+${fmt(save.chestValue)} 星辰）`;
  }
  if (!chestBtn.dataset.bound) {
    chestBtn.dataset.bound = '1';
    chestBtn.onclick = () => {
      const s = ctx.save;
      const n = s.chestReady, v = s.chestValue;
      s.chestReady = 0; s.chestValue = 0;
      s.stardust += v;
      persist(); renderAll(); toast(`开启 ${n} 个宝箱 +${v} 星辰`);
    };
  }

  // 进度概览
  const st = stats();
  const achievedShown = save.achieved.filter(id => !OFF_T.has(id)).length;
  const statItems = [
    ['收录', st.unique + '/' + pool.size],
    ['成套', st.setsDone + '/' + pool.sets.length],
    ['奖杯', achievedShown + '/' + (Trophy.TROPHIES.length - OFF_TROPHIES.length)],
  ];
  homeStatsEl.replaceChildren(...statItems.map(([k, v]) => {
    const row = document.createElement('div');
    row.className = 'stat';
    const label = document.createElement('span');
    label.textContent = String(k);
    const val = document.createElement('b');
    val.textContent = String(v);
    row.append(label, val);
    return row;
  }));

  // 最近收录（仅在最近 8 张或收藏变化时重绘）
  const recentIds = owned.slice(-8).reverse();
  const recentSig = `${recentIds.join(',')}|${save.fav.length}`;
  if (recentSig !== lastRecentSig || (recentIds.length > 0 && recentRow && !recentRow.childElementCount)) {
    lastRecentSig = recentSig;
    const favSet = new Set(save.fav);
    const recent = recentIds.map(id => pool.card(id)).filter(Boolean);
    $('recentWrap').hidden = recent.length === 0;
    if (recentRow) {
      recentRow.innerHTML = recent
        .map(c => Face.miniCard(c, { owned: true, fav: favSet.has(c.id) }))
        .join('')
        .replaceAll('loading="lazy"', 'loading="eager"');
    }
  }
}

