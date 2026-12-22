// 进度模拟：一个只靠免费单抽的玩家，要抽多少次才能收齐 800 张、收齐某一档。
// 用来回答玩法的两个问题：内容有多长、长尾卡在哪一档。数字都是实测，不是估算。
// 用法：node tools/sim-progress.mjs [--runs 20] [--cap 20000]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Econ = require('../js/core/economy.js');
const Draw = require('../js/core/draw.js');

const arg = (n, d) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const RUNS = arg('--runs', 20);
const CAP = arg('--cap', 20000);

const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);

/* 固定种子的 RNG：同一次运行可复现，便于比较改动前后的曲线 */
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TIERS = pool.TIERS;
const tierTotal = Object.fromEntries(TIERS.map(t => [t, pool.byTier[TIERS.indexOf(t)].length]));

function playOne(seed) {
  const rng = mulberry32(seed);
  const owned = {};
  let pity = Econ.newPity();
  let exp = 0;
  let stardust = 220;
  let pulls = 0;
  let unique = 0;
  const mark = { unique: {}, tierDone: {}, setsDone: 0, stardustAt: {} };
  const tierOwned = Object.fromEntries(TIERS.map(t => [t, 0]));
  const setsLeft = new Map(pool.sets.map(s => [s.id, s.ids.length]));

  while (pulls < CAP && unique < pool.size) {
    const level = Econ.levelFromExp(exp).level;
    const res = Draw.run(pool, Econ, { kind: 'base', count: 1, level, pity, rng, owned });
    pity = res.pity;
    const p = res.pulls[0];
    const t = TIERS[p.tierIndex];
    if (!owned[p.id]) {
      owned[p.id] = 1;
      unique += 1;
      tierOwned[t] += 1;
      stardust += 10;
      const left = setsLeft.get(pool.card(p.id).set);
      setsLeft.set(pool.card(p.id).set, left - 1);
      if (left === 1) mark.setsDone += 1;
    } else {
      owned[p.id] += 1;
      stardust += Econ.stardustFor(p.tierIndex);
    }
    exp += Econ.expFor(p.tierIndex);
    pulls += 1;
    for (const step of [100, 200, 300, 400, 500, 600, 700, 800]) {
      if (unique === step && !mark.unique[step]) {
        mark.unique[step] = pulls;
        mark.stardustAt[step] = stardust;
      }
    }
    for (const tt of TIERS) {
      if (tierOwned[tt] === tierTotal[tt] && !mark.tierDone[tt]) mark.tierDone[tt] = pulls;
    }
  }
  return { pulls, unique, mark, level: Econ.levelFromExp(exp).level, stardust };
}

const med = a => {
  const s = a.slice().sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};
const results = [];
for (let i = 0; i < RUNS; i++) results.push(playOne(1000 + i * 7919));

console.log(`免费单抽模拟（${RUNS} 次运行，上限 ${CAP} 抽）\n`);
const steps = [100, 200, 300, 400, 500, 600, 700, 800];
console.log('\n图鉴收录里程碑（中位抽数 / 累计星辰）：');
for (const s of steps) {
  const vals = results.map(r => r.mark.unique[s]).filter(Boolean);
  if (!vals.length) {
    console.log(`  ${String(s).padStart(3)} 张  未达到`);
    continue;
  }
  const dust = med(results.map(r => r.mark.stardustAt[s]).filter(Boolean));
  console.log(
    `  ${String(s).padStart(3)} 张  ${String(med(vals)).padStart(5)} 抽  ${(med(vals) / 20).toFixed(1)} 分钟  ${String(dust).padStart(6)} 星辰`,
  );
}
console.log('\n各档收齐（中位抽数）：');
for (const t of TIERS) {
  const vals = results.map(r => r.mark.tierDone[t]).filter(Boolean);
  const done = vals.length;
  console.log(
    `  ${t.padEnd(3)}（${String(tierTotal[t]).padStart(3)} 张）  ${done === RUNS ? med(vals) + ' 抽' : `${done}/${RUNS} 达到上限`}`,
  );
}
console.log('\n统计：');
console.log(
  `  收齐 800 张（中位）      ${med(results.map(r => r.unique))} / 800 张，用时中位 ${med(results.map(r => r.pulls))} 抽`,
);
console.log(
  `  收齐全部所需（中位）      ${med(results.map(r => r.pulls))} 抽 ≈ ${((med(results.map(r => r.pulls)) * 3) / 60).toFixed(0)} 分钟（3 秒一抽）`,
);
console.log(`  结束时等级            Lv${med(results.map(r => r.level))}`);
console.log(
  `  结束时星辰（从未花）      ${med(results.map(r => r.stardust))}（够买 ${Math.floor(med(results.map(r => r.stardust)) / Econ.TEN_PULL_COST)} 次十连）`,
);
