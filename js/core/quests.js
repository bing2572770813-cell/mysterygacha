/* 每日委托的纯逻辑：池子、按日期分槽稳定挑三个（同日不同类）、进度累加与完成统计。不碰 DOM 与存档。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaQuests = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAILY_BONUS = 100;

  const POOL = Object.freeze([
    /* ── 抽卡类（每日必出一条，保证短线即开即玩） ── */
    {
      id: 'draw3',
      type: 'draw',
      slot: 'draw',
      category: '抽卡',
      target: 3,
      name: '撕开三包',
      desc: '在主页或市场累计抽 3 次',
      reward: 45,
    },
    {
      id: 'draw5',
      type: 'draw',
      slot: 'draw',
      category: '抽卡',
      target: 5,
      name: '撕开五包',
      desc: '在主页或市场累计抽 5 次',
      reward: 65,
    },
    {
      id: 'draw10',
      type: 'draw',
      slot: 'draw',
      category: '抽卡',
      target: 10,
      name: '十抽巡礼',
      desc: '累计抽 10 次（十连一次即可完成）',
      reward: 110,
    },
    {
      id: 'draw12',
      type: 'draw',
      slot: 'draw',
      category: '抽卡',
      target: 12,
      name: '撕开十二包',
      desc: '累计抽 12 次',
      reward: 135,
    },

    /* ── 发现与整理类（收录新符号或收藏偏爱） ── */
    {
      id: 'new3',
      type: 'collect',
      slot: 'discover',
      category: '发现',
      target: 3,
      name: '收录三张新卡',
      desc: '发现 3 张图鉴尚未收录的符号',
      reward: 70,
    },
    {
      id: 'new5',
      type: 'collect',
      slot: 'discover',
      category: '发现',
      target: 5,
      name: '收录五张新卡',
      desc: '发现 5 张图鉴尚未收录的符号',
      reward: 100,
    },
    {
      id: 'new8',
      type: 'collect',
      slot: 'discover',
      category: '发现',
      target: 8,
      name: '收录八张新卡',
      desc: '发现 8 张图鉴尚未收录的符号',
      reward: 150,
    },
    {
      id: 'new10',
      type: 'collect',
      slot: 'discover',
      category: '发现',
      target: 10,
      name: '收录十张新卡',
      desc: '发现 10 张图鉴尚未收录的符号',
      reward: 190,
    },
    {
      id: 'fav1',
      type: 'fav',
      slot: 'discover',
      category: '整理',
      target: 1,
      name: '收藏一张卡',
      desc: '在结果页或图鉴详情中收藏任意符号',
      reward: 45,
    },
    {
      id: 'fav2',
      type: 'fav',
      slot: 'discover',
      category: '整理',
      target: 2,
      name: '收藏两张卡',
      desc: '标记 2 张喜爱的符号卡',
      reward: 75,
    },

    /* ── 市场与稀有度目标类（串联集市、成套包与高阶稀有度） ── */
    {
      id: 'pack1',
      type: 'pack',
      slot: 'goal',
      category: '集市',
      target: 1,
      name: '买一次成套包',
      desc: '在市场任选一套体系卡包购买 1 次',
      reward: 90,
    },
    {
      id: 'exchange1',
      type: 'exchange',
      slot: 'goal',
      category: '集市',
      target: 1,
      name: '完成一次星辰兑换',
      desc: '在市场货架兑换、回收重复卡或图鉴定向兑换 1 次',
      reward: 100,
    },
    {
      id: 'ssr1',
      type: 'ssr',
      slot: 'goal',
      category: '稀有',
      target: 1,
      name: '抽到一张 SSR 及以上',
      desc: '抽出 1 张 SSR 或 UR 品质符号',
      reward: 160,
    },
    {
      id: 'ur1',
      type: 'ur',
      slot: 'goal',
      category: '稀有',
      target: 1,
      name: '抽到一张 UR',
      desc: '抽出 1 张至臻 UR 符号',
      reward: 300,
      heavy: true,
    },

    /* ── 历史兼容项（由 OFF_QUESTS 过滤，保留定义避免旧存档报错） ── */
    {
      id: 'synth1',
      type: 'synth',
      slot: 'goal',
      category: '工坊',
      target: 1,
      name: '完成一次合成',
      desc: '完成 1 次符号合成',
      reward: 80,
    },
    {
      id: 'synth2',
      type: 'synth',
      slot: 'goal',
      category: '工坊',
      target: 2,
      name: '完成两次合成',
      desc: '完成 2 次符号合成',
      reward: 150,
    },
    {
      id: 'synth3',
      type: 'synth',
      slot: 'goal',
      category: '工坊',
      target: 3,
      name: '合成三次',
      desc: '完成 3 次符号合成',
      reward: 180,
    },
  ]);

  const BY_ID = new Map(POOL.map(q => [q.id, q]));
  const def = id => BY_ID.get(id);

  function seededRandom(dateKey) {
    let seed = 0;
    for (const ch of String(dateKey)) seed = (Math.imul(seed ^ ch.charCodeAt(0), 131) + 7) >>> 0;
    let a = seed || 1;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickOne(list, random) {
    if (!list.length) return null;
    const idx = Math.floor(random() * list.length);
    return list[Math.min(list.length - 1, Math.max(0, idx))];
  }

  /* 用日期做种子，按「抽卡 / 发现整理 / 集市或稀有」三个槽位稳定挑 3 条，
     同一天不重复同类型，保证每天既有随手可完成目标，也有集市/进阶目标。 */
  function pickDaily(dateKey, rng, exclude) {
    const skip = new Set(exclude || []);
    const usable = POOL.filter(q => !skip.has(q.id) && !q.heavy);
    const random = rng || seededRandom(dateKey);

    const picked = [];
    const usedTypes = new Set();
    const takeFrom = candidates => {
      const fresh = candidates.filter(
        q => !usedTypes.has(q.type) && !picked.some(p => p.id === q.id),
      );
      const chosen = pickOne(fresh, random);
      if (chosen) {
        picked.push(chosen);
        usedTypes.add(chosen.type);
      }
      return chosen;
    };

    // 槽位 1：必选抽卡类
    takeFrom(usable.filter(q => q.type === 'draw'));
    // 槽位 2：优先发现/整理类（收录新卡或收藏）
    takeFrom(usable.filter(q => q.slot === 'discover'));
    // 槽位 3：优先集市/稀有类（成套包、兑换、SSR）
    takeFrom(usable.filter(q => q.slot === 'goal'));

    // 兜底补齐 3 条（若外部 exclude 较多）：先选未用类型，再选剩余可用项
    while (picked.length < 3) {
      if (takeFrom(usable)) continue;
      const rest = usable.filter(q => !picked.some(p => p.id === q.id));
      const fallback = pickOne(rest, random);
      if (!fallback) break;
      picked.push(fallback);
    }

    return picked.map(q => ({ id: q.id, progress: 0, claimed: false }));
  }

  /* 把某类行为推进 n 格，返回是否有变化。已领取或已满的不动。 */
  function progress(items, type, n = 1) {
    if (!Array.isArray(items) || !Number.isFinite(n) || n <= 0) return false;
    let changed = false;
    for (const item of items) {
      if (!item) continue;
      const d = def(item.id);
      if (!d || d.type !== type || item.claimed || item.progress >= d.target) continue;
      item.progress = Math.min(d.target, (Number(item.progress) || 0) + n);
      changed = true;
    }
    return changed;
  }

  const isDone = item => {
    if (!item) return false;
    const d = def(item.id);
    return !!d && (Number(item.progress) || 0) >= d.target;
  };

  /* 汇总当前每日委托进度，供视图展示完成数、可领数与全清奖励资格。 */
  function summary(items, exclude) {
    const skip = new Set(exclude || []);
    const active = Array.isArray(items)
      ? items.filter(it => it && def(it.id) && !skip.has(it.id))
      : [];
    let done = 0;
    let claimed = 0;
    let claimable = 0;
    for (const it of active) {
      const complete = isDone(it);
      if (complete) done += 1;
      if (it.claimed) claimed += 1;
      else if (complete) claimable += 1;
    }
    return {
      total: active.length,
      done,
      claimed,
      claimable,
      allDone: active.length > 0 && done === active.length,
      allClaimed: active.length > 0 && claimed === active.length,
    };
  }

  return { POOL, DAILY_BONUS, def, pickDaily, progress, isDone, summary };
});
