/* 每日委托的纯逻辑：池子、按日期分槽稳定挑三个（同日不同类）、进度累加与完成统计。不碰 DOM 与存档。 */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaQuests = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const DAILY_BONUS = 100;

  const POOL = Object.freeze([
    /* ── 抽卡类（每日必出一条，保证短线即开即玩） ── */
    Object.freeze({
      id: 'draw3',
      type: 'draw',
      slot: 'draw',
      category: '抽卡',
      target: 3,
      name: '撕开三包',
      desc: '在主页或市场累计抽 3 次',
      reward: 45,
    }),
    Object.freeze({
      id: 'draw5',
      type: 'draw',
      slot: 'draw',
      category: '抽卡',
      target: 5,
      name: '撕开五包',
      desc: '在主页或市场累计抽 5 次',
      reward: 65,
    }),
    Object.freeze({
      id: 'draw10',
      type: 'draw',
      slot: 'draw',
      category: '抽卡',
      target: 10,
      name: '抽卡十次',
      desc: '累计抽 10 次（十连一次即可完成）',
      reward: 110,
    }),
    Object.freeze({
      id: 'draw12',
      type: 'draw',
      slot: 'draw',
      category: '抽卡',
      target: 12,
      name: '撕开十二包',
      desc: '累计抽 12 次',
      reward: 135,
    }),

    /* ── 发现与整理类（收录新符号或收藏偏爱） ── */
    Object.freeze({
      id: 'new3',
      type: 'collect',
      slot: 'discover',
      category: '发现',
      target: 3,
      name: '收录三张新卡',
      desc: '发现 3 张图鉴尚未收录的符号',
      reward: 70,
    }),
    Object.freeze({
      id: 'new5',
      type: 'collect',
      slot: 'discover',
      category: '发现',
      target: 5,
      name: '收录五张新卡',
      desc: '发现 5 张图鉴尚未收录的符号',
      reward: 100,
    }),
    Object.freeze({
      id: 'new8',
      type: 'collect',
      slot: 'discover',
      category: '发现',
      target: 8,
      name: '收录八张新卡',
      desc: '发现 8 张图鉴尚未收录的符号',
      reward: 150,
    }),
    Object.freeze({
      id: 'new10',
      type: 'collect',
      slot: 'discover',
      category: '发现',
      target: 10,
      name: '收录十张新卡',
      desc: '发现 10 张图鉴尚未收录的符号',
      reward: 190,
    }),
    Object.freeze({
      id: 'fav1',
      type: 'fav',
      slot: 'discover',
      category: '整理',
      target: 1,
      name: '收藏一张卡',
      desc: '在结果页或图鉴详情中收藏任意符号',
      reward: 45,
    }),
    Object.freeze({
      id: 'fav2',
      type: 'fav',
      slot: 'discover',
      category: '整理',
      target: 2,
      name: '收藏两张卡',
      desc: '标记 2 张喜爱的符号卡',
      reward: 75,
    }),

    /* ── 市场与稀有度目标类（串联集市、成套包与高阶稀有度） ── */
    Object.freeze({
      id: 'pack1',
      type: 'pack',
      slot: 'goal',
      category: '市场',
      target: 1,
      name: '购买套系卡包',
      desc: '在市场购买任意 1 个套系卡包',
      reward: 90,
    }),
    Object.freeze({
      id: 'exchange1',
      type: 'exchange',
      slot: 'goal',
      category: '市场',
      target: 1,
      name: '完成一次星辰兑换',
      desc: '在市场货架兑换、回收重复卡或图鉴定向兑换 1 次',
      reward: 100,
    }),
    Object.freeze({
      id: 'ssr1',
      type: 'ssr',
      slot: 'goal',
      category: '稀有',
      target: 1,
      name: '抽到一张 SSR 及以上',
      desc: '抽出 1 张 SSR 或 UR 品质符号',
      reward: 160,
    }),
    Object.freeze({
      id: 'ur1',
      type: 'ur',
      slot: 'goal',
      category: '稀有',
      target: 1,
      name: '抽到一张 UR',
      desc: '抽出 1 张 UR 符号',
      reward: 300,
      heavy: true,
    }),

    /* ── 历史兼容项（由 OFF_QUESTS 过滤，保留定义避免旧存档报错） ── */
    Object.freeze({
      id: 'synth1',
      type: 'synth',
      slot: 'goal',
      category: '工坊',
      target: 1,
      name: '完成一次合成',
      desc: '完成 1 次符号合成',
      reward: 80,
    }),
    Object.freeze({
      id: 'synth2',
      type: 'synth',
      slot: 'goal',
      category: '工坊',
      target: 2,
      name: '完成两次合成',
      desc: '完成 2 次符号合成',
      reward: 150,
    }),
    Object.freeze({
      id: 'synth3',
      type: 'synth',
      slot: 'goal',
      category: '工坊',
      target: 3,
      name: '合成三次',
      desc: '完成 3 次符号合成',
      reward: 180,
    }),
  ]);

  /* 预构建只读索引：O(1) 定义查询、类型存在性检查与按槽位分桶。 */
  const BY_ID = new Map();
  const KNOWN_TYPES = new Set();
  const USABLE_POOL = [];
  const USABLE_DRAW = [];
  const USABLE_DISCOVER = [];
  const USABLE_GOAL = [];
  for (let i = 0; i < POOL.length; i++) {
    const q = POOL[i];
    BY_ID.set(q.id, q);
    KNOWN_TYPES.add(q.type);
    if (!q.heavy) {
      USABLE_POOL.push(q);
      if (q.type === 'draw') USABLE_DRAW.push(q);
      if (q.slot === 'discover') USABLE_DISCOVER.push(q);
      if (q.slot === 'goal') USABLE_GOAL.push(q);
    }
  }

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

  function seededRandom(dateKey) {
    let seed = 0;
    const str = dateKey == null ? '' : String(dateKey);
    for (let i = 0; i < str.length; i++) seed = (Math.imul(seed ^ str.charCodeAt(i), 131) + 7) >>> 0;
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
    const r = Number(random());
    const idx = Number.isFinite(r) ? Math.floor(r * list.length) : 0;
    return list[Math.min(list.length - 1, Math.max(0, idx))];
  }

  /* 用日期做种子，按「抽卡 / 发现整理 / 集市或稀有」三个槽位稳定挑 3 条，
     同一天不重复同类型，保证每天既有随手可完成目标，也有集市/进阶目标。 */
  function pickDaily(dateKey, rng, exclude) {
    const skip = toIdSet(exclude);
    const hasSkip = skip.size > 0;
    const random = typeof rng === 'function' ? rng : seededRandom(dateKey);

    const picked = [];
    const pickedIds = new Set();
    const usedTypes = new Set();
    const takeFrom = (candidates) => {
      const fresh = [];
      for (let i = 0; i < candidates.length; i++) {
        const q = candidates[i];
        if ((!hasSkip || !skip.has(q.id)) && !usedTypes.has(q.type) && !pickedIds.has(q.id)) {
          fresh.push(q);
        }
      }
      const chosen = pickOne(fresh, random);
      if (chosen) {
        picked.push(chosen);
        pickedIds.add(chosen.id);
        usedTypes.add(chosen.type);
      }
      return chosen;
    };

    // 槽位 1：必选抽卡类
    takeFrom(USABLE_DRAW);
    // 槽位 2：优先发现/整理类（收录新卡或收藏）
    takeFrom(USABLE_DISCOVER);
    // 槽位 3：优先集市/稀有类（成套包、兑换、SSR）
    takeFrom(USABLE_GOAL);

    // 兜底补齐 3 条（若外部 exclude 较多）：先选未用类型，再选剩余可用项
    while (picked.length < 3) {
      if (takeFrom(USABLE_POOL)) continue;
      const rest = [];
      for (let i = 0; i < USABLE_POOL.length; i++) {
        const q = USABLE_POOL[i];
        if ((!hasSkip || !skip.has(q.id)) && !pickedIds.has(q.id)) rest.push(q);
      }
      const fallback = pickOne(rest, random);
      if (!fallback) break;
      picked.push(fallback);
      pickedIds.add(fallback.id);
    }

    return picked.map((q) => ({ id: q.id, progress: 0, claimed: false }));
  }

  /* 把某类行为推进 n 格，返回是否有变化。已领取或已满的不动。 */
  function progress(items, type, n = 1) {
    if (!Array.isArray(items) || typeof type !== 'string' || !KNOWN_TYPES.has(type)) return false;
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return false;
    let changed = false;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || typeof item !== 'object') continue;
      const d = def(item.id);
      if (!d || d.type !== type || item.claimed) continue;
      const cur =
        typeof item.progress === 'number' && Number.isFinite(item.progress) && item.progress > 0 ? item.progress : 0;
      if (cur >= d.target) continue;
      item.progress = Math.min(d.target, cur + n);
      changed = true;
    }
    return changed;
  }

  const isDone = (item) => {
    if (!item || typeof item !== 'object') return false;
    const d = def(item.id);
    if (!d) return false;
    const cur =
      typeof item.progress === 'number' && Number.isFinite(item.progress) && item.progress > 0 ? item.progress : 0;
    return cur >= d.target;
  };

  /* 幂等领取单条委托奖励：未完成、已领取、被排除或坏条目均不重复发放。 */
  function claim(items, id, exclude) {
    const d = def(id);
    const skip = toIdSet(exclude);
    if (!Array.isArray(items) || !d || skip.has(d.id)) {
      return { ok: false, reward: 0, def: d || null, item: null };
    }
    let target = null;
    const matches = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it || typeof it !== 'object' || it.id !== d.id) continue;
      if (it.claimed) return { ok: false, reward: 0, def: d, item: null };
      matches.push(it);
      if (!target && isDone(it)) target = it;
    }
    if (!target) return { ok: false, reward: 0, def: d, item: null };
    for (let i = 0; i < matches.length; i++) matches[i].claimed = true;
    return { ok: true, reward: d.reward, def: d, item: target };
  }

  /* 汇总当前每日委托进度，供视图展示完成数、可领数与全清奖励资格。 */
  function summary(items, exclude) {
    if (!Array.isArray(items) || items.length === 0) {
      return { total: 0, done: 0, claimed: 0, claimable: 0, allDone: false, allClaimed: false };
    }
    const skip = toIdSet(exclude);
    const hasSkip = skip.size > 0;
    const seen = new Set();
    let total = 0;
    let done = 0;
    let claimed = 0;
    let claimable = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it || typeof it !== 'object' || typeof it.id !== 'string') continue;
      if ((hasSkip && skip.has(it.id)) || seen.has(it.id)) continue;
      const d = BY_ID.get(it.id);
      if (!d) continue;
      seen.add(it.id);
      total += 1;
      const cur = typeof it.progress === 'number' && Number.isFinite(it.progress) && it.progress > 0 ? it.progress : 0;
      const complete = cur >= d.target;
      if (complete) done += 1;
      if (it.claimed) claimed += 1;
      else if (complete) claimable += 1;
    }
    return {
      total,
      done,
      claimed,
      claimable,
      allDone: total > 0 && done === total,
      allClaimed: total > 0 && claimed === total,
    };
  }

  return { POOL, DAILY_BONUS, def, pickDaily, progress, isDone, claim, summary };
});
