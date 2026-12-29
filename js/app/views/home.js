/* 首页：卡池计数、十连状态、保底提示。
   全局星辰余额由 router.js:renderWallet 同步，进度概览与宝箱延后到 archive.js 渲染。 */
import { ctx } from './../ctx.js';
import { $, fmt } from './../dom.js';
import { pityLine } from './../pull.js';

const Econ = window.MysticaEconomy;
const pool = ctx.pool;

let lastHomeSig = '';

export function renderHome() {
  const save = ctx.save;
  const ownedCount = Object.keys(save.cards).length;
  const sig = [
    ctx.rev,
    save.stardust,
    ownedCount,
    save.pity?.sr,
    save.pity?.ssr,
    save.pity?.ur,
    save.pity?.urSeen ? 1 : 0,
  ].join('|');
  const poolCountEl = $('poolCount');
  if (sig === lastHomeSig && poolCountEl && poolCountEl.textContent) return;
  lastHomeSig = sig;

  const uniqueEl = $('uniqueCount');
  if (uniqueEl) uniqueEl.textContent = ownedCount;
  if (poolCountEl) poolCountEl.textContent = pool.size;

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
}
