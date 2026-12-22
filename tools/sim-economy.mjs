// 经济实测：模拟 30 天日常，比较「无限免费抽」与「每日 5 次免费」两种规则的星辰收支。
// 用法：node tools/sim-economy.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Econ = require('../js/core/economy.js');

const DAYS = 30;
const FREE_PER_DAY = 5;
const DUST = { N: 1, R: 2, SR: 5, SSR: 20, UR: 100 };
// Lv1 概率（与游戏内一致）
const ODDS = { N: 0.51, R: 0.3, SR: 0.14, SSR: 0.04, UR: 0.01 };

function drawsPerDay(mode) {
  // 无限制模式：模拟玩家每天抽 30 次（实际可以更多）
  return mode === 'unlimited' ? 30 : FREE_PER_DAY;
}

function dayIncome(mode, owned) {
  const n = drawsPerDay(mode);
  let stardust = 0;
  let newCards = 0;
  for (let i = 0; i < n; i++) {
    const r = Math.random();
    let acc = 0,
      tier = 'N';
    for (const [t, p] of Object.entries(ODDS)) {
      acc += p;
      if (r <= acc) {
        tier = t;
        break;
      }
    }
    if (Math.random() < 400 / 800)
      newCards++; // 粗略：一半概率抽到新卡
    else stardust += DUST[tier];
  }
  stardust += newCards * 10; // 新卡收录 +10
  stardust += 120; // 委托（约三个全完成）
  return { stardust, newCards };
}

function run(mode) {
  let wallet = 0,
    owned = 0,
    days = [];
  for (let d = 0; d < DAYS; d++) {
    const { stardust, newCards } = dayIncome(mode, owned);
    wallet += stardust;
    owned += newCards;
    days.push(wallet);
  }
  return { wallet, owned, days };
}

console.log(`30 天模拟（每日免费抽 ${FREE_PER_DAY} 次 vs 当前无限，按每日 30 抽估计）`);
for (const mode of ['unlimited', 'capped']) {
  const r = run(mode);
  const avg = (r.wallet / DAYS).toFixed(1);
  console.log(
    `  ${mode.padEnd(10)} 30 天累计星辰 ${String(r.wallet).padStart(6)}  日均 ${avg.padStart(5)}  新卡约 ${r.owned} 张`,
  );
}

const bigPack = 200,
  tenPull = 100;
for (const mode of ['unlimited', 'capped']) {
  const r = run(mode);
  console.log(
    `  ${mode.padEnd(10)} 30 天可买：大套包 ${Math.floor(r.wallet / bigPack)} 个 / 十连 ${Math.floor(r.wallet / tenPull)} 次`,
  );
}
