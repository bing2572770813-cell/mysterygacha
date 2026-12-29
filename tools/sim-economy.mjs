// 经济蒙特卡洛模拟：使用真实 js/core 引擎（卡池、保底、等级曲线、重复回收、每日委托、奖杯），
// 确定性模拟 N 名玩家 30 天日常，比较「无限免费抽」与「每日 5 次免费」的星辰收支与商店购买力。
// 用法：node tools/sim-economy.mjs [--runs 200] [--days 30] [--seed 2026]
import { createRequire } from 'node:module';
import { arg, fromRoot, readJSON } from './lib/common.mjs';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Econ = require('../js/core/economy.js');
const Draw = require('../js/core/draw.js');
const Quests = require('../js/core/quests.js');
const Trophy = require('../js/core/trophy.js');
const { rngFrom } = require('../js/core/prng.js');

const RUNS = Math.max(1, Math.floor(Number(arg('--runs', '200')) || 200));
const DAYS = Math.max(1, Math.floor(Number(arg('--days', '30')) || 30));
const BASE_SEED = Math.floor(Number(arg('--seed', '2026')) || 2026);
const FREE_PER_DAY = 5;
const UNLIMITED_PER_DAY = 30;
const OFF_QUESTS = ['synth1', 'synth2', 'synth3'];
const OFF_TROPHIES = ['synth1', 'synth5'];

const data = readJSON(fromRoot('data/cards.json'));
const pool = Pool.createPool(data);

const setIndexById = new Map(pool.sets.map((s, idx) => [s.id, idx]));
const setSizes = pool.sets.map((s) => s.ids.length);
const cardSetIdx = new Map();
for (const [id, c] of pool.cards) cardSetIdx.set(id, setIndexById.get(c.set) ?? -1);

// 预生成每日委托模板（按日期键确定性）
const DAILY_DATE_KEYS = Array.from({ length: DAYS }, (_, d) => {
  const dt = new Date(Date.UTC(2026, 0, 1 + d));
  return dt.toISOString().slice(0, 10);
});

function playEconomy(mode, seed) {
  const drawsPerDay = mode === 'unlimited' ? UNLIMITED_PER_DAY : FREE_PER_DAY;
  const runner = Draw.createRunner(pool, Econ, { kind: 'base', rng: rngFrom(seed) });
  let stardust = 220;
  let exp = 0;
  let level = 1;
  let nextLevelExp = Econ.expToNext(1);
  let expInLevel = 0;
  let pulls = 0;
  let unique = 0;
  let urCount = 0;
  let setsDone = 0;
  const setsLeft = setSizes.slice();
  const achieved = [];
  const phaseDust = [0, 0, 0]; // early / mid / late (1/3 each)
  const phaseNew = [0, 0, 0];
  let negativeLeak = false;

  for (let d = 0; d < DAYS; d++) {
    const phase = Math.min(2, Math.floor((d * 3) / DAYS));
    const dayStartDust = stardust;
    const dayStartUnique = unique;
    const items = Quests.pickDaily(DAILY_DATE_KEYS[d], null, OFF_QUESTS);

    for (let i = 0; i < drawsPerDay; i++) {
      const p = runner.pullOne(level, 0);
      const ti = p.tierIndex;
      pulls += 1;
      Quests.progress(items, 'draw', 1);
      if (ti >= 3) Quests.progress(items, 'ssr', 1);
      if (ti === 4) Quests.progress(items, 'ur', 1);

      if (p.isNew) {
        unique += 1;
        stardust += 10;
        Quests.progress(items, 'collect', 1);
        if (ti === 4) urCount += 1;
        const si = cardSetIdx.get(p.id);
        if (si >= 0) {
          setsLeft[si] -= 1;
          if (setsLeft[si] === 0) setsDone += 1;
        }
      } else {
        stardust += Econ.stardustFor(ti);
      }

      const gain = Econ.expFor(ti);
      exp += gain;
      expInLevel += gain;
      while (level < Econ.MAX_LEVEL && expInLevel >= nextLevelExp) {
        expInLevel -= nextLevelExp;
        level += 1;
        nextLevelExp = Econ.expToNext(level);
        stardust += Econ.chestFor(level).stardust;
      }
    }

    // 结算可领委托与全清奖励
    for (const it of items) {
      if (Quests.isDone(it) && !it.claimed) {
        it.claimed = true;
        stardust += Quests.def(it.id).reward;
      }
    }
    if (Quests.summary(items, OFF_QUESTS).allClaimed) {
      stardust += Quests.DAILY_BONUS;
    }

    // 结算新达成奖杯
    const newly = Trophy.evaluate(
      { pulls, unique, ur: urCount, setsDone, level, favorites: 0, synths: 0 },
      achieved,
      OFF_TROPHIES
    );
    for (const t of newly) {
      achieved.push(t.id);
      stardust += t.reward;
    }

    if (!Number.isFinite(stardust) || stardust < 0) negativeLeak = true;
    phaseDust[phase] += stardust - dayStartDust;
    phaseNew[phase] += unique - dayStartUnique;
  }

  return {
    wallet: stardust,
    earned: stardust - 220,
    unique,
    level,
    setsDone,
    trophies: achieved.length,
    phaseDust,
    phaseNew,
    negativeLeak,
  };
}

function sortedCopy(arr) {
  return arr.slice().sort((a, b) => a - b);
}

function pct(sorted, q) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * q)));
  return sorted[idx];
}

const t0 = performance.now();
console.log(
  `${DAYS} 天经济蒙特卡洛模拟（${RUNS.toLocaleString()} 次运行，种子 ${BASE_SEED}；每日免费 ${FREE_PER_DAY} 抽 vs 无限模式 ${UNLIMITED_PER_DAY} 抽/日）`
);

const bigPack = Econ.setPackCost(200);
const tenPull = Econ.TEN_PULL_COST;
const rarePack = Econ.SHOP.rare;
const ssrCard = Econ.cardPrice(3);
const urCard = Econ.cardPrice(4);

let totalLeaks = 0;
for (const mode of ['unlimited', 'capped']) {
  const runs = new Array(RUNS);
  for (let i = 0; i < RUNS; i++) {
    runs[i] = playEconomy(mode, BASE_SEED + i * 65537 + (mode === 'capped' ? 17 : 0));
    if (runs[i].negativeLeak) totalLeaks += 1;
  }

  const wallets = sortedCopy(runs.map((r) => r.wallet));
  const earned = sortedCopy(runs.map((r) => r.earned));
  const uniques = sortedCopy(runs.map((r) => r.unique));
  const levels = sortedCopy(runs.map((r) => r.level));
  const p0 = sortedCopy(runs.map((r) => r.phaseDust[0]));
  const p1 = sortedCopy(runs.map((r) => r.phaseDust[1]));
  const p2 = sortedCopy(runs.map((r) => r.phaseDust[2]));

  const medWallet = pct(wallets, 0.5);
  const medEarned = pct(earned, 0.5);
  const dailyAvg = (medEarned / DAYS).toFixed(1);

  console.log(`\n[${mode}]`);
  console.log(
    `  累计星辰（含初始220）  p10=${pct(wallets, 0.1)}  p50=${medWallet}  p90=${pct(wallets, 0.9)}  p99=${pct(wallets, 0.99)}  （日均净入 ${dailyAvg}）`
  );
  console.log(
    `  收录新卡               p10=${pct(uniques, 0.1)}  p50=${pct(uniques, 0.5)}  p90=${pct(uniques, 0.9)}  p99=${pct(uniques, 0.99)}  （中位 Lv${pct(levels, 0.5)}）`
  );
  console.log(`  前/中/后期净星辰(p50)  前10天=${pct(p0, 0.5)}  中10天=${pct(p1, 0.5)}  后10天=${pct(p2, 0.5)}`);
  console.log(
    `  商店购买力(p50)        十连 ${Math.floor(medWallet / tenPull)} 次 | 大套包 ${Math.floor(medWallet / bigPack)} 个 | 稀有包 ${Math.floor(medWallet / rarePack)} 个 | 定向SSR ${Math.floor(medWallet / ssrCard)} 张 | 定向UR ${Math.floor(medWallet / urCard)} 张`
  );
}

const elapsedMs = performance.now() - t0;
console.log(`\n耗时 ${elapsedMs.toFixed(1)} ms · 异常/负余额泄漏：${totalLeaks}`);
if (totalLeaks > 0) process.exit(1);
