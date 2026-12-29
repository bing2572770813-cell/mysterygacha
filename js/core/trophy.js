/* 奖杯纯逻辑：分阶条件表 + 判定 + 分类进度汇总。stats 由上层算好传进来。 */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaTrophy = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const TIERS = Object.freeze({
    bronze: '铜牌',
    silver: '银牌',
    gold: '金牌',
    prism: '钻石',
  });

  const CATEGORIES = Object.freeze({
    pulls: '抽卡次数',
    unique: '图鉴收录',
    ur: 'UR 收录',
    setsDone: '套系集齐',
    level: '等级进度',
    favorites: '个人收藏',
    synths: '卡片合成',
  });

  // need(stat) 返回当前值与目标的比较结果；stat 取 stats 里同名字段
  // 保留所有既有 id 与首条 first，确保旧存档 achieved 100% 兼容。
  const TROPHIES = Object.freeze(
    [
      /* ── 抽卡次数（pulls） ── */
      {
        id: 'first',
        category: 'pulls',
        tier: 'bronze',
        name: '第一张',
        desc: '抽出你的第一张符号卡 · +30 星辰',
        stat: 'pulls',
        need: 1,
        reward: 30,
      },
      {
        id: 'ten',
        category: 'pulls',
        tier: 'bronze',
        name: '十抽',
        desc: '累计抽 10 次 · +60 星辰',
        stat: 'pulls',
        need: 10,
        reward: 60,
      },
      {
        id: 'pulls50',
        category: 'pulls',
        tier: 'bronze',
        name: '五十抽',
        desc: '累计抽 50 次 · +90 星辰',
        stat: 'pulls',
        need: 50,
        reward: 90,
      },
      {
        id: 'hundred',
        category: 'pulls',
        tier: 'silver',
        name: '一百抽',
        desc: '累计抽 100 次 · +160 星辰',
        stat: 'pulls',
        need: 100,
        reward: 160,
      },
      {
        id: 'pulls250',
        category: 'pulls',
        tier: 'silver',
        name: '二百五十抽',
        desc: '累计抽 250 次 · +220 星辰',
        stat: 'pulls',
        need: 250,
        reward: 220,
      },
      {
        id: 'pulls500',
        category: 'pulls',
        tier: 'gold',
        name: '五百抽',
        desc: '累计抽 500 次 · +360 星辰',
        stat: 'pulls',
        need: 500,
        reward: 360,
      },
      {
        id: 'pulls1500',
        category: 'pulls',
        tier: 'gold',
        name: '一千五百抽',
        desc: '累计抽 1500 次 · +600 星辰',
        stat: 'pulls',
        need: 1500,
        reward: 600,
      },
      {
        id: 'pulls3000',
        category: 'pulls',
        tier: 'prism',
        name: '三千抽',
        desc: '累计抽 3000 次 · +1000 星辰',
        stat: 'pulls',
        need: 3000,
        reward: 1000,
      },

      /* ── 图鉴收录（unique） ── */
      {
        id: 'collect10',
        category: 'unique',
        tier: 'bronze',
        name: '收录 10 张',
        desc: '图鉴收录 10 张 · +50 星辰',
        stat: 'unique',
        need: 10,
        reward: 50,
      },
      {
        id: 'collect20',
        category: 'unique',
        tier: 'bronze',
        name: '收录 20 张',
        desc: '图鉴收录 20 张 · +75 星辰',
        stat: 'unique',
        need: 20,
        reward: 75,
      },
      {
        id: 'collect40',
        category: 'unique',
        tier: 'bronze',
        name: '收录 40 张',
        desc: '图鉴收录 40 张 · +140 星辰',
        stat: 'unique',
        need: 40,
        reward: 140,
      },
      {
        id: 'collect80',
        category: 'unique',
        tier: 'silver',
        name: '收录 80 张',
        desc: '图鉴收录 80 张 · +240 星辰',
        stat: 'unique',
        need: 80,
        reward: 240,
      },
      {
        id: 'collect120',
        category: 'unique',
        tier: 'silver',
        name: '收录 120 张',
        desc: '图鉴收录 120 张 · +280 星辰',
        stat: 'unique',
        need: 120,
        reward: 280,
      },
      {
        id: 'collect200',
        category: 'unique',
        tier: 'silver',
        name: '收录 200 张',
        desc: '图鉴收录 200 张 · +420 星辰',
        stat: 'unique',
        need: 200,
        reward: 420,
      },
      {
        id: 'collect400',
        category: 'unique',
        tier: 'gold',
        name: '收录过半',
        desc: '图鉴收录 400 张 · +720 星辰',
        stat: 'unique',
        need: 400,
        reward: 720,
      },
      {
        id: 'collect600',
        category: 'unique',
        tier: 'gold',
        name: '收录 600 张',
        desc: '图鉴收录 600 张 · +1100 星辰',
        stat: 'unique',
        need: 600,
        reward: 1100,
      },
      {
        id: 'collect800',
        category: 'unique',
        tier: 'prism',
        name: '全图鉴',
        desc: '图鉴收录 800 张 · +2000 星辰',
        stat: 'unique',
        need: 800,
        reward: 2000,
      },

      /* ── UR 收录（ur） ── */
      {
        id: 'ur1',
        category: 'ur',
        tier: 'bronze',
        name: '首张 UR',
        desc: '抽到第一张 UR · +120 星辰',
        stat: 'ur',
        need: 1,
        reward: 120,
      },
      {
        id: 'ur3',
        category: 'ur',
        tier: 'silver',
        name: '三张 UR',
        desc: '收录 3 张 UR · +220 星辰',
        stat: 'ur',
        need: 3,
        reward: 220,
      },
      {
        id: 'ur6',
        category: 'ur',
        tier: 'silver',
        name: '六张 UR',
        desc: '收录 6 张 UR · +320 星辰',
        stat: 'ur',
        need: 6,
        reward: 320,
      },
      {
        id: 'ur10',
        category: 'ur',
        tier: 'gold',
        name: '十张 UR',
        desc: '收录 10 张 UR · +480 星辰',
        stat: 'ur',
        need: 10,
        reward: 480,
      },
      {
        id: 'ur18',
        category: 'ur',
        tier: 'gold',
        name: '十八张 UR',
        desc: '收录 18 张 UR · +700 星辰',
        stat: 'ur',
        need: 18,
        reward: 700,
      },
      {
        id: 'ur28',
        category: 'ur',
        tier: 'prism',
        name: 'UR 全收录',
        desc: '收录 28 张 UR · +1200 星辰',
        stat: 'ur',
        need: 28,
        reward: 1200,
      },

      /* ── 套系集齐（setsDone） ── */
      {
        id: 'set1',
        category: 'setsDone',
        tier: 'bronze',
        name: '首套集齐',
        desc: '集齐任意 1 套 · +150 星辰',
        stat: 'setsDone',
        need: 1,
        reward: 150,
      },
      {
        id: 'set2',
        category: 'setsDone',
        tier: 'bronze',
        name: '两套集齐',
        desc: '集齐任意 2 套 · +200 星辰',
        stat: 'setsDone',
        need: 2,
        reward: 200,
      },
      {
        id: 'set3',
        category: 'setsDone',
        tier: 'silver',
        name: '三套集齐',
        desc: '集齐 3 套 · +320 星辰',
        stat: 'setsDone',
        need: 3,
        reward: 320,
      },
      {
        id: 'set5',
        category: 'setsDone',
        tier: 'silver',
        name: '五套集齐',
        desc: '集齐 5 套 · +440 星辰',
        stat: 'setsDone',
        need: 5,
        reward: 440,
      },
      {
        id: 'set7',
        category: 'setsDone',
        tier: 'gold',
        name: '七套集齐',
        desc: '集齐 7 套 · +600 星辰',
        stat: 'setsDone',
        need: 7,
        reward: 600,
      },
      {
        id: 'set10',
        category: 'setsDone',
        tier: 'gold',
        name: '十套集齐',
        desc: '集齐 10 套 · +750 星辰',
        stat: 'setsDone',
        need: 10,
        reward: 750,
      },
      {
        id: 'set14',
        category: 'setsDone',
        tier: 'gold',
        name: '十四套集齐',
        desc: '集齐 14 套 · +950 星辰',
        stat: 'setsDone',
        need: 14,
        reward: 950,
      },
      {
        id: 'set21',
        category: 'setsDone',
        tier: 'prism',
        name: '全套集齐',
        desc: '集齐 21 套 · +1600 星辰',
        stat: 'setsDone',
        need: 21,
        reward: 1600,
      },

      /* ── 历史兼容（由 OFF_TROPHIES 过滤） ── */
      {
        id: 'synth1',
        category: 'synths',
        tier: 'bronze',
        name: '首次合成',
        desc: '完成一次合成 · +80 星辰',
        stat: 'synths',
        need: 1,
        reward: 80,
      },
      {
        id: 'synth5',
        category: 'synths',
        tier: 'silver',
        name: '五次合成',
        desc: '完成五次合成 · +240 星辰',
        stat: 'synths',
        need: 5,
        reward: 240,
      },

      /* ── 等级进度（level） ── */
      {
        id: 'level3',
        category: 'level',
        tier: 'bronze',
        name: '等级 3',
        desc: '等级到达 3 级 · +50 星辰',
        stat: 'level',
        need: 3,
        reward: 50,
      },
      {
        id: 'level5',
        category: 'level',
        tier: 'bronze',
        name: '等级 5',
        desc: '等级到达 5 级 · +90 星辰',
        stat: 'level',
        need: 5,
        reward: 90,
      },
      {
        id: 'level8',
        category: 'level',
        tier: 'silver',
        name: '等级 8',
        desc: '等级到达 8 级 · +150 星辰',
        stat: 'level',
        need: 8,
        reward: 150,
      },
      {
        id: 'level12',
        category: 'level',
        tier: 'silver',
        name: '等级 12',
        desc: '等级到达 12 级 · +240 星辰',
        stat: 'level',
        need: 12,
        reward: 240,
      },
      {
        id: 'level18',
        category: 'level',
        tier: 'gold',
        name: '等级 18',
        desc: '等级到达 18 级 · +320 星辰',
        stat: 'level',
        need: 18,
        reward: 320,
      },
      {
        id: 'level25',
        category: 'level',
        tier: 'gold',
        name: '等级 25',
        desc: '等级到达 25 级 · +450 星辰',
        stat: 'level',
        need: 25,
        reward: 450,
      },
      {
        id: 'level40',
        category: 'level',
        tier: 'prism',
        name: '等级 40',
        desc: '等级到达 40 级 · +700 星辰',
        stat: 'level',
        need: 40,
        reward: 700,
      },

      /* ── 个人收藏（favorites） ── */
      {
        id: 'favorite',
        category: 'favorites',
        tier: 'bronze',
        name: '首张收藏',
        desc: '收藏任意 1 张卡 · +40 星辰',
        stat: 'favorites',
        need: 1,
        reward: 40,
      },
      {
        id: 'fav5',
        category: 'favorites',
        tier: 'bronze',
        name: '收藏 5 张',
        desc: '收藏 5 张卡 · +60 星辰',
        stat: 'favorites',
        need: 5,
        reward: 60,
      },
      {
        id: 'fav15',
        category: 'favorites',
        tier: 'silver',
        name: '收藏 15 张',
        desc: '收藏 15 张卡 · +120 星辰',
        stat: 'favorites',
        need: 15,
        reward: 120,
      },
    ].map((t) => Object.freeze(t))
  );

  /* 预构建只读索引：O(1) ID 查表、按统计项升序分桶（供 evaluate 剪枝与 nextInCategory 零分配查询）与总计缓存。 */
  const BY_ID = new Map();
  const BY_STAT = new Map();
  let TOTAL_REWARD = 0;
  for (let i = 0; i < TROPHIES.length; i++) {
    const t = TROPHIES[i];
    BY_ID.set(t.id, t);
    TOTAL_REWARD += t.reward;
    let bucket = BY_STAT.get(t.stat);
    if (!bucket) {
      bucket = [];
      BY_STAT.set(t.stat, bucket);
    }
    bucket.push(t);
  }
  const STAT_BUCKETS = [];
  for (const [stat, list] of BY_STAT) {
    list.sort((a, b) => a.need - b.need);
    Object.freeze(list);
    STAT_BUCKETS.push([stat, list]);
  }
  const TOTAL_COUNT = TROPHIES.length;

  const EMPTY_SET = new Set();
  function toIdSet(src) {
    if (!src) return EMPTY_SET;
    if (src instanceof Set) return src;
    if (Array.isArray(src)) {
      if (src.length === 0) return EMPTY_SET;
      const out = new Set();
      for (let i = 0; i < src.length; i++) {
        if (typeof src[i] === 'string' && src[i].length > 0) out.add(src[i]);
      }
      return out;
    }
    if (typeof src !== 'string' && typeof src[Symbol.iterator] === 'function') {
      const out = new Set();
      for (const v of src) {
        if (typeof v === 'string' && v.length > 0) out.add(v);
      }
      return out;
    }
    return EMPTY_SET;
  }

  const def = (id) => (typeof id === 'string' ? BY_ID.get(id) : undefined);

  /* 返回本次新达成（尚未在 achieved 里）的奖杯；按统计项分桶 + 升序阈值提前剪枝。 */
  function evaluate(stats, achieved, exclude) {
    if (!stats || typeof stats !== 'object') return [];
    const got = toIdSet(achieved);
    const skip = toIdSet(exclude);
    const hasGot = got.size > 0;
    const hasSkip = skip.size > 0;
    const out = [];
    for (let i = 0; i < STAT_BUCKETS.length; i++) {
      const stat = STAT_BUCKETS[i][0];
      const list = STAT_BUCKETS[i][1];
      const v = Number(stats[stat]);
      if (!Number.isFinite(v) || v < list[0].need) continue;
      for (let j = 0; j < list.length; j++) {
        const t = list[j];
        if (v < t.need) break;
        if ((!hasGot || !got.has(t.id)) && (!hasSkip || !skip.has(t.id))) {
          out.push(t);
        }
      }
    }
    return out;
  }

  /* 幂等解锁：把新达成的奖杯写入 achieved（若为数组）并返回本次解锁列表与星辰总奖励，绝不重复发放。 */
  function unlock(stats, achieved, exclude) {
    const unlocked = evaluate(stats, achieved, exclude);
    if (unlocked.length === 0) return { unlocked, reward: 0 };
    const mutable = Array.isArray(achieved);
    let reward = 0;
    for (let i = 0; i < unlocked.length; i++) {
      const t = unlocked[i];
      if (mutable) achieved.push(t.id);
      reward += t.reward;
    }
    return { unlocked, reward };
  }

  function progress(trophy, stats) {
    const t = typeof trophy === 'string' ? BY_ID.get(trophy) : trophy;
    if (!t || typeof t !== 'object') return { cur: 0, need: 0, done: false };
    const needRaw = Number(t.need);
    const need = Number.isFinite(needRaw) && needRaw > 0 ? needRaw : 0;
    const raw = stats && typeof stats === 'object' ? Number(stats[t.stat]) : 0;
    const cur = Number.isFinite(raw) && raw > 0 ? raw : 0;
    return { cur: Math.min(cur, need), need, done: need > 0 ? cur >= need : false };
  }

  /* 查找某一统计项下尚未达成的下一个奖杯，供进度页展示下一阶段目标。 */
  function nextInCategory(stat, curValue, achieved, exclude) {
    if (typeof stat !== 'string') return null;
    const list = BY_STAT.get(stat);
    if (!list) return null;
    const got = toIdSet(achieved);
    const skip = toIdSet(exclude);
    const hasGot = got.size > 0;
    const hasSkip = skip.size > 0;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if ((!hasSkip || !skip.has(t.id)) && (!hasGot || !got.has(t.id))) return t;
    }
    return null;
  }

  function summary(achieved, exclude) {
    const got = toIdSet(achieved);
    const skip = toIdSet(exclude);
    let total = TOTAL_COUNT;
    let rewardTotal = TOTAL_REWARD;
    for (const id of skip) {
      const t = BY_ID.get(id);
      if (t) {
        total -= 1;
        rewardTotal -= t.reward;
      }
    }
    let earned = 0;
    let rewardEarned = 0;
    for (const id of got) {
      if (skip.has(id)) continue;
      const t = BY_ID.get(id);
      if (t) {
        earned += 1;
        rewardEarned += t.reward;
      }
    }
    return { earned, total, rewardEarned, rewardTotal };
  }

  return { TROPHIES, TIERS, CATEGORIES, def, evaluate, unlock, progress, nextInCategory, summary };
});
