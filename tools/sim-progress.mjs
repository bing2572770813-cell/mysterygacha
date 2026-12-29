// 进度蒙特卡洛模拟：确定性模拟大量玩家从 0 到收齐 800 张的全历程，
// 输出 p10/p50/p90/p99 分位数、前/中/后期分段、SSR vs UR 收齐对称性与吞吐耗时。
// 用法：node tools/sim-progress.mjs [--runs 200] [--cap 20000] [--seed 1000]
import { createRequire } from 'node:module';
import { arg, fromRoot, readJSON } from './lib/common.mjs';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Econ = require('../js/core/economy.js');
const Draw = require('../js/core/draw.js');
const { rngFrom } = require('../js/core/prng.js');

const RUNS = Math.max(1, Math.floor(Number(arg('--runs', '200')) || 200));
const CAP = Math.max(1, Math.floor(Number(arg('--cap', '20000')) || 20000));
const BASE_SEED = Math.floor(Number(arg('--seed', '1000')) || 1000);

const data = readJSON(fromRoot('data/cards.json'));
const pool = Pool.createPool(data);

const TIERS = pool.TIERS;
const TIER_TOTAL = TIERS.map((_, i) => pool.byTier[i].length);
const STEPS = [100, 200, 300, 400, 500, 600, 700, 800];

// 预索引每张卡所属套装索引，避免循环内 Map.get
const setIndexById = new Map(pool.sets.map((s, idx) => [s.id, idx]));
const setSizes = pool.sets.map((s) => s.ids.length);
const cardSetIdx = new Map();
for (const [id, c] of pool.cards) cardSetIdx.set(id, setIndexById.get(c.set) ?? -1);

function playOne(seed) {
  const runner = Draw.createRunner(pool, Econ, { kind: 'base', rng: rngFrom(seed) });
  let exp = 0;
  let level = 1;
  let nextLevelExp = Econ.expToNext(1);
  let expInLevel = 0;
  let stardust = 220;
  let pulls = 0;
  let unique = 0;
  let setsDone = 0;
  const tierOwned = [0, 0, 0, 0, 0];
  const tierDone = [0, 0, 0, 0, 0];
  const stepPulls = new Array(STEPS.length).fill(0);
  const stepDust = new Array(STEPS.length).fill(0);
  let nextStepIdx = 0;
  const setsLeft = setSizes.slice();

  while (pulls < CAP && unique < pool.size) {
    const p = runner.pullOne(level, 0);
    const ti = p.tierIndex;
    pulls += 1;

    if (p.isNew) {
      unique += 1;
      tierOwned[ti] += 1;
      stardust += 10;
      const si = cardSetIdx.get(p.id);
      if (si >= 0) {
        setsLeft[si] -= 1;
        if (setsLeft[si] === 0) setsDone += 1;
      }
      if (tierOwned[ti] === TIER_TOTAL[ti]) tierDone[ti] = pulls;
      if (nextStepIdx < STEPS.length && unique === STEPS[nextStepIdx]) {
        stepPulls[nextStepIdx] = pulls;
        stepDust[nextStepIdx] = stardust;
        nextStepIdx += 1;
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
    }
  }

  return { pulls, unique, level, stardust, setsDone, tierDone, stepPulls, stepDust };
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
const results = new Array(RUNS);
let totalPulls = 0;
for (let i = 0; i < RUNS; i++) {
  const r = playOne(BASE_SEED + i * 7919);
  results[i] = r;
  totalPulls += r.pulls;
}
const elapsedMs = performance.now() - t0;
const pullsPerSec = Math.round(totalPulls / (elapsedMs / 1000));

console.log(`免费单抽蒙特卡洛模拟（${RUNS.toLocaleString()} 次运行，上限 ${CAP} 抽，种子 ${BASE_SEED}）`);
console.log(
  `总计模拟 ${totalPulls.toLocaleString()} 抽，耗时 ${elapsedMs.toFixed(1)} ms（${pullsPerSec.toLocaleString()} 抽/秒）`
);

console.log('\n图鉴收录里程碑（抽数 p10 / p50 / p90 / p99 · 中位累计星辰）：');
for (let si = 0; si < STEPS.length; si++) {
  const step = STEPS[si];
  const vals = sortedCopy(results.map((r) => r.stepPulls[si]).filter((v) => v > 0));
  if (!vals.length) {
    console.log(`  ${String(step).padStart(3)} 张  未达到`);
    continue;
  }
  const dust = sortedCopy(results.map((r) => r.stepDust[si]).filter((v) => v > 0));
  const p10 = pct(vals, 0.1);
  const p50 = pct(vals, 0.5);
  const p90 = pct(vals, 0.9);
  const p99 = pct(vals, 0.99);
  console.log(
    `  ${String(step).padStart(3)} 张  p10=${String(p10).padStart(4)}  p50=${String(p50).padStart(4)}  p90=${String(p90).padStart(4)}  p99=${String(p99).padStart(4)}  (${(p50 / 20).toFixed(1).padStart(5)} 分钟 · 星辰 ${String(pct(dust, 0.5)).padStart(6)})`
  );
}

console.log('\n各档收齐（抽数 p10 / p50 / p90 / p99）：');
for (let ti = 0; ti < TIERS.length; ti++) {
  const t = TIERS[ti];
  const vals = sortedCopy(results.map((r) => r.tierDone[ti]).filter((v) => v > 0));
  const done = vals.length;
  if (done === RUNS) {
    console.log(
      `  ${t.padEnd(3)}（${String(TIER_TOTAL[ti]).padStart(3)} 张）  p10=${String(pct(vals, 0.1)).padStart(4)}  p50=${String(pct(vals, 0.5)).padStart(4)}  p90=${String(pct(vals, 0.9)).padStart(4)}  p99=${String(pct(vals, 0.99)).padStart(4)}`
    );
  } else {
    console.log(
      `  ${t.padEnd(3)}（${String(TIER_TOTAL[ti]).padStart(3)} 张）  ${done}/${RUNS} 完成（p50=${pct(vals, 0.5)} 抽）`
    );
  }
}

// 前 / 中 / 后期节奏拆解（早期 0→200、中期 200→600、后期 600→800）
const earlyPulls = sortedCopy(results.map((r) => r.stepPulls[1]).filter((v) => v > 0));
const midPulls = sortedCopy(
  results.map((r) => (r.stepPulls[5] && r.stepPulls[1] ? r.stepPulls[5] - r.stepPulls[1] : 0)).filter((v) => v > 0)
);
const latePulls = sortedCopy(
  results.map((r) => (r.stepPulls[7] && r.stepPulls[5] ? r.stepPulls[7] - r.stepPulls[5] : 0)).filter((v) => v > 0)
);
console.log('\n前/中/后期节奏拆解（中位抽数 / 平均每张新卡抽数）：');
console.log(
  `  前期（  1→200 张）  p50=${String(pct(earlyPulls, 0.5)).padStart(4)} 抽  （${(pct(earlyPulls, 0.5) / 200).toFixed(2)} 抽/新卡）`
);
console.log(
  `  中期（201→600 张）  p50=${String(pct(midPulls, 0.5)).padStart(4)} 抽  （${(pct(midPulls, 0.5) / 400).toFixed(2)} 抽/新卡）`
);
console.log(
  `  后期（601→800 张）  p50=${String(pct(latePulls, 0.5)).padStart(4)} 抽  （${(pct(latePulls, 0.5) / 200).toFixed(2)} 抽/新卡）`
);

// SSR vs UR 收齐对称性
const bothDone = results.filter((r) => r.tierDone[3] > 0 && r.tierDone[4] > 0);
const ssrBeforeUr = bothDone.filter((r) => r.tierDone[3] <= r.tierDone[4]).length;
const urMinusSsr = sortedCopy(bothDone.map((r) => r.tierDone[4] - r.tierDone[3]));
const completed800 = results.filter((r) => r.unique === pool.size).length;
const pullsAll = sortedCopy(results.map((r) => r.pulls));
const dustAll = sortedCopy(results.map((r) => r.stardust));
const levelAll = sortedCopy(results.map((r) => r.level));

console.log('\n统计与平衡检查：');
console.log(`  800/800 收齐率           ${completed800}/${RUNS}（${((completed800 / RUNS) * 100).toFixed(2)}%）`);
console.log(
  `  全图鉴抽数               p10=${pct(pullsAll, 0.1)}  p50=${pct(pullsAll, 0.5)}  p90=${pct(pullsAll, 0.9)}  p99=${pct(pullsAll, 0.99)}`
);
console.log(
  `  SSR ≤ UR 收齐占比        ${ssrBeforeUr}/${bothDone.length}（${bothDone.length ? ((ssrBeforeUr / bothDone.length) * 100).toFixed(1) : '0.0'}%，UR-SSR 中位差 ${pct(urMinusSsr, 0.5)} 抽）`
);
console.log(
  `  结束时等级               Lv${pct(levelAll, 0.5)}（p10=Lv${pct(levelAll, 0.1)} / p90=Lv${pct(levelAll, 0.9)}）`
);
console.log(
  `  结束时星辰（从未花）     p50=${pct(dustAll, 0.5)}（p10=${pct(dustAll, 0.1)} / p90=${pct(dustAll, 0.9)}，够买 ${Math.floor(pct(dustAll, 0.5) / Econ.TEN_PULL_COST)} 次十连）`
);
