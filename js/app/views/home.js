/* 首页：资源条、十连状态、保底提示、等级宝箱轻量同步。
   隐藏态的进度概览与最近收录缩略图延后到进入进度视图（archive.js）再渲染，避免首屏冷启动预拉缩略图。 */
import { ctx } from './../ctx.js';
import { $, fmt, toast } from './../dom.js';
import { persist, levelState } from './../store.js';
import { pityLine } from './../pull.js';

const Econ = window.MysticaEconomy;
const pool = ctx.pool;
const renderAll = () => ctx.renderAll();

let lastHomeSig = '';

export function renderHome() {
  const save = ctx.save;
  const ownedCount = Object.keys(save.cards).length;
  const sig = [
    ctx.rev, save.stardust, save.exp, save.chestReady, save.chestValue,
    ownedCount, save.pity?.sr, save.pity?.ssr, save.pity?.ur, save.pity?.urSeen ? 1 : 0,
  ].join('|');
  const poolCountEl = $('poolCount');
  if (sig === lastHomeSig && poolCountEl && poolCountEl.textContent) return;
  lastHomeSig = sig;

  const ls = levelState();
  $('stardust').textContent = fmt(save.stardust);
  $('levelNum').textContent = ls.level;
  $('uniqueCount').textContent = ownedCount;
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
}

