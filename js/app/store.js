/* 存档与结算：星辰、经验、收录、委托、奖杯都在这里落地。
   视图只读这里写好的状态，不直接改 save 字段。 */
import { ctx, STORE, SAVE_VERSION } from './ctx.js';
import { OFF_QUESTS, OFF_TROPHIES } from './features.js';
import { toast } from './dom.js';
import { sfx } from './sfx.js';

const Econ = window.MysticaEconomy;
const Trophy = window.MysticaTrophy;
const pool = ctx.pool;

export const MAX_HISTORY = 1000;
export const HIGH_PITY_LIMIT = 24;

export function freshAnalytics() {
  return {
    trackedPulls: 0,
    stardustSpent: 0,
    tierCounts: [0, 0, 0, 0, 0],
    pitySums: { sr: 0, ssr: 0, ur: 0 },
    pityHits: { sr: 0, ssr: 0, ur: 0 },
    recentHighPity: [],
  };
}

export function freshSave() {
  return {
    v: SAVE_VERSION, stardust: 220, exp: 0, pulls: 0, synths: 0,
    cards: {}, fav: [], pity: Econ.newPity(), achieved: [], setsClaimed: [],
    shelf: { date: '', free: false }, chestReady: 0, chestValue: 0, opened: 0, sound: true,
    quests: { date: '', items: [] }, milestones: [], seenHint: false, free: { date: '', used: 0 },
    history: [],
    analytics: freshAnalytics(),
  };
}
// 隐私模式或禁用存储时：让读写都抛错，验证应用仍能靠内存跑完一轮
if (typeof location !== 'undefined' && location.search && new URLSearchParams(location.search).has('nostore')) {
  try {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('storage disabled', 'SecurityError'); },
    });
  } catch {}
}

const HAS_OWN = Object.prototype.hasOwnProperty;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const isBadKey = k => k === '__proto__' || k === 'constructor' || k === 'prototype';
const isPlainObject = v => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
const own = (obj, key) => (isPlainObject(obj) && HAS_OWN.call(obj, key) ? obj[key] : undefined);
const nonNegNum = (v, fallback) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  if (v <= 0) return 0;
  return v > MAX_SAFE ? MAX_SAFE : v;
};
const nonNegInt = (v, fallback) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  if (v <= 0) return 0;
  const n = Math.floor(v);
  return n > MAX_SAFE ? MAX_SAFE : n;
};
const copySafeOwn = obj => {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (isBadKey(k)) continue;
    out[k] = v;
  }
  return out;
};

/* 版本升级链：key 为旧版本号，值为 (save) => nextSave。
   升 SAVE_VERSION 时在此追加对应步骤即可，load() 与导入会自动按序执行。 */
export const MIGRATIONS = {
  0: s => ({ ...s, v: 1 }),
  1: s => ({ ...s, v: 2, history: Array.isArray(s.history) ? s.history : [] }),
};

/* 字段逐项修补：缺失项回填默认值，非法类型、污染键与已下架卡 id 安全清理。 */
function sanitizeSave(raw, targetVersion = SAVE_VERSION) {
  const base = freshSave();
  const src = isPlainObject(raw) ? raw : {};
  const out = { ...base };
  for (const [k, v] of Object.entries(src)) {
    if (isBadKey(k)) continue;
    out[k] = v;
  }
  out.v = targetVersion;

  out.stardust = nonNegNum(own(src, 'stardust'), 220);
  out.exp = nonNegNum(own(src, 'exp'), 0);
  out.pulls = nonNegInt(own(src, 'pulls'), 0);
  out.synths = nonNegInt(own(src, 'synths'), 0);
  out.chestReady = nonNegInt(own(src, 'chestReady'), 0);
  out.chestValue = nonNegNum(own(src, 'chestValue'), 0);
  out.opened = nonNegInt(own(src, 'opened'), 0);
  const rawSound = own(src, 'sound');
  out.sound = typeof rawSound === 'boolean' ? rawSound : true;
  out.seenHint = Boolean(own(src, 'seenHint'));

  const cards = {};
  const rawCards = own(src, 'cards');
  if (isPlainObject(rawCards)) {
    // 卡池换版本后可能有不存在的 id：静默丢弃，避免后续按档位取值时炸掉
    for (const [id, count] of Object.entries(rawCards)) {
      if (isBadKey(id)) continue;
      const n = nonNegInt(count, 0);
      if (pool.cards.has(id) && n >= 1) {
        cards[id] = n;
      }
    }
  }
  out.cards = cards;

  const rawFav = own(src, 'fav');
  out.fav = Array.isArray(rawFav)
    ? [...new Set(rawFav.filter(id => typeof id === 'string' && !isBadKey(id) && pool.cards.has(id)))]
    : [];
  const rawAchieved = own(src, 'achieved');
  out.achieved = Array.isArray(rawAchieved)
    ? [...new Set(rawAchieved.filter(id => typeof id === 'string' && id.length > 0 && !isBadKey(id)))]
    : [];
  const rawSetsClaimed = own(src, 'setsClaimed');
  out.setsClaimed = Array.isArray(rawSetsClaimed)
    ? [...new Set(rawSetsClaimed.filter(id => typeof id === 'string' && id.length > 0 && !isBadKey(id)))]
    : [];
  const rawMilestones = own(src, 'milestones');
  out.milestones = Array.isArray(rawMilestones)
    ? [...new Set(rawMilestones.filter(n => typeof n === 'number' && Number.isFinite(n) && n >= 0).map(n => (n === 0 ? 0 : n)))]
    : [];

  const basePity = Econ.newPity();
  const rawPity = own(src, 'pity');
  const pitySrc = isPlainObject(rawPity) ? rawPity : {};
  const rawUrSeen = own(pitySrc, 'urSeen');
  out.pity = {
    ...basePity,
    sr: nonNegInt(own(pitySrc, 'sr'), basePity.sr),
    ssr: nonNegInt(own(pitySrc, 'ssr'), basePity.ssr),
    ur: nonNegInt(own(pitySrc, 'ur'), basePity.ur),
    urSeen: typeof rawUrSeen === 'boolean' ? rawUrSeen : basePity.urSeen,
  };

  const rawShelf = own(src, 'shelf');
  out.shelf = isPlainObject(rawShelf)
    ? {
      date: typeof own(rawShelf, 'date') === 'string' ? own(rawShelf, 'date') : '',
      free: Boolean(own(rawShelf, 'free')),
    }
    : { date: '', free: false };

  const rawQuests = own(src, 'quests');
  const rawQuestItems = isPlainObject(rawQuests) ? own(rawQuests, 'items') : null;
  if (isPlainObject(rawQuests) && Array.isArray(rawQuestItems)) {
    const seenQuests = new Set();
    const items = [];
    for (const item of rawQuestItems) {
      if (!isPlainObject(item)) continue;
      const qid = own(item, 'id');
      if (typeof qid !== 'string' || !qid.length || isBadKey(qid) || seenQuests.has(qid)) continue;
      seenQuests.add(qid);
      items.push({ id: qid, progress: nonNegInt(own(item, 'progress'), 0), claimed: Boolean(own(item, 'claimed')) });
    }
    out.quests = {
      date: typeof own(rawQuests, 'date') === 'string' ? own(rawQuests, 'date') : '',
      items,
    };
  } else {
    out.quests = { date: '', items: [] };
  }

  const rawFree = own(src, 'free');
  out.free = isPlainObject(rawFree)
    ? {
      date: typeof own(rawFree, 'date') === 'string' ? own(rawFree, 'date') : '',
      used: nonNegInt(own(rawFree, 'used'), 0),
    }
    : { date: '', used: 0 };

  const rawHistory = own(src, 'history');
  if (Array.isArray(rawHistory)) {
    const history = [];
    for (const item of rawHistory) {
      if (!isPlainObject(item)) continue;
      const hid = own(item, 'id');
      if (typeof hid !== 'string' || isBadKey(hid) || !pool.cards.has(hid)) continue;
      const itemTier = own(item, 'tier');
      const rawTier = typeof itemTier === 'number' && Number.isInteger(itemTier) && itemTier >= 0 && itemTier <= 4
        ? itemTier
        : pool.tierIndex(hid);
      const itemPity = own(item, 'pity');
      const rawP = isPlainObject(itemPity) ? itemPity : {};
      const itemKind = own(item, 'kind');
      history.push({
        ts: nonNegInt(own(item, 'ts'), 0),
        id: hid,
        kind: typeof itemKind === 'string' && itemKind.length > 0 ? itemKind : 'base',
        tier: rawTier,
        isNew: Boolean(own(item, 'isNew')),
        dust: nonNegInt(own(item, 'dust'), 0),
        pityHit: Boolean(own(item, 'pityHit')),
        pity: {
          sr: nonNegInt(own(rawP, 'sr'), 0),
          ssr: nonNegInt(own(rawP, 'ssr'), 0),
          ur: nonNegInt(own(rawP, 'ur'), 0),
        },
      });
    }
    out.history = history.length > MAX_HISTORY ? history.slice(-MAX_HISTORY) : history;
  } else {
    out.history = [];
  }

  const rawAnSrc = own(src, 'analytics');
  const rawAn = isPlainObject(rawAnSrc) ? rawAnSrc : {};
  const rawTiersSrc = own(rawAn, 'tierCounts');
  const rawTiers = Array.isArray(rawTiersSrc) ? rawTiersSrc : [];
  const tierCounts = [0, 1, 2, 3, 4].map(i => nonNegInt(rawTiers[i], 0));
  const tierSum = nonNegInt(tierCounts[0] + tierCounts[1] + tierCounts[2] + tierCounts[3] + tierCounts[4], 0);
  const rawSumsSrc = own(rawAn, 'pitySums');
  const rawSums = isPlainObject(rawSumsSrc) ? rawSumsSrc : {};
  const rawHitsSrc = own(rawAn, 'pityHits');
  const rawHits = isPlainObject(rawHitsSrc) ? rawHitsSrc : {};
  const recentHighPity = [];
  const rawRecent = own(rawAn, 'recentHighPity');
  if (Array.isArray(rawRecent)) {
    for (const item of rawRecent) {
      if (!isPlainObject(item)) continue;
      const rid = own(item, 'id');
      const rtier = own(item, 'tier');
      if (typeof rid !== 'string' || isBadKey(rid) || !pool.cards.has(rid)) continue;
      if (rtier !== 'SSR' && rtier !== 'UR') continue;
      const pityVal = nonNegInt(own(item, 'pity'), 0);
      if (pityVal < 1) continue;
      recentHighPity.push({ id: rid, tier: rtier, pity: pityVal });
    }
  }
  out.analytics = {
    trackedPulls: Math.max(nonNegInt(own(rawAn, 'trackedPulls'), 0), tierSum),
    stardustSpent: nonNegInt(own(rawAn, 'stardustSpent'), 0),
    tierCounts,
    pitySums: {
      sr: nonNegInt(own(rawSums, 'sr'), 0),
      ssr: nonNegInt(own(rawSums, 'ssr'), 0),
      ur: nonNegInt(own(rawSums, 'ur'), 0),
    },
    pityHits: {
      sr: nonNegInt(own(rawHits, 'sr'), 0),
      ssr: nonNegInt(own(rawHits, 'ssr'), 0),
      ur: nonNegInt(own(rawHits, 'ur'), 0),
    },
    recentHighPity: recentHighPity.slice(-HIGH_PITY_LIMIT),
  };

  return out;
}

/* 版本迁移流水线：从旧版本逐步升级到目标版本，并做字段修补。
   - 非严格模式（默认，供 load 使用）：非对象或坏版本号安全回落到新档；
   - 严格模式（供导入使用）：非对象、坏版本号均抛明确错误；
   - 高于目标版本的未来存档一律抛明确错误，防止静默清空玩家进度。 */
export function migrate(raw, { targetVersion = SAVE_VERSION, migrations = MIGRATIONS, strict = false } = {}) {
  if (!isPlainObject(raw)) {
    if (strict) throw new Error('存档格式无效，需要 JSON 对象');
    return freshSave();
  }

  const rawV = own(raw, 'v');
  let ver;
  if (rawV === undefined || rawV === null) {
    ver = 0;
  } else if (typeof rawV !== 'number' || !Number.isInteger(rawV) || rawV < 0) {
    if (strict) throw new Error('存档版本号无效');
    return freshSave();
  } else {
    ver = rawV;
  }

  if (ver > targetVersion) {
    throw new Error(`存档版本过新（v${ver}），当前最高支持 v${targetVersion}，请更新页面后再试`);
  }

  let cur = copySafeOwn(raw);
  cur.v = ver;
  while (ver < targetVersion) {
    const step = migrations && HAS_OWN.call(migrations, ver) ? migrations[ver] : null;
    if (typeof step !== 'function') {
      throw new Error(`缺少从 v${ver} 升级的迁移步骤`);
    }
    const next = step(cur);
    if (!isPlainObject(next)) {
      throw new Error(`迁移步骤 v${ver} 返回了无效存档`);
    }
    const nextRawV = own(next, 'v');
    const nextVer = typeof nextRawV === 'number' && Number.isInteger(nextRawV) && nextRawV > ver
      ? nextRawV
      : ver + 1;
    ver = nextVer;
    cur = copySafeOwn(next);
    cur.v = ver;
  }

  return sanitizeSave(cur, targetVersion);
}

let storageError = null;
let quotaWarned = false;
let lastSavedJson = null;
let saveMutationSeq = 0;
let cachedStatsKey = '';
let cachedStatsVal = null;

export function storageStatus() {
  return { ok: storageError === null, error: storageError };
}

function isQuotaError(err, name) {
  return name === 'QuotaExceededError'
    || name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || Boolean(err && (err.code === 22 || err.code === 1014));
}

function getStorage() {
  try {
    const s = typeof localStorage !== 'undefined' ? localStorage : null;
    if (!s || typeof s.getItem !== 'function' || typeof s.setItem !== 'function') {
      storageError = 'StorageUnavailable';
      return null;
    }
    return s;
  } catch (err) {
    storageError = (err && err.name) ? err.name : 'SecurityError';
    return null;
  }
}

function safeSetItem(key, value) {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    storageError = null;
    quotaWarned = false;
    if (key === STORE) lastSavedJson = value;
    return true;
  } catch (err) {
    const name = (err && err.name) ? err.name : 'StorageError';
    storageError = name;
    if (!quotaWarned && isQuotaError(err, name)) {
      quotaWarned = true;
      toast('本地存储空间已满，进度暂存内存，请及时在「存档数据」中导出备份');
    }
    return false;
  }
}

function load() {
  const storage = getStorage();
  if (!storage) return freshSave();
  let raw;
  try {
    raw = storage.getItem(STORE);
    storageError = null;
  } catch (err) {
    storageError = (err && err.name) ? err.name : 'SecurityError';
    return freshSave();
  }
  if (typeof raw !== 'string' || !raw) {
    lastSavedJson = null;
    return freshSave();
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // 损坏 JSON：自愈为新档并尝试回写，避免每次刷新重复报错
    const healed = freshSave();
    safeSetItem(STORE, JSON.stringify(healed));
    return healed;
  }

  try {
    const clean = migrate(parsed);
    const serialized = JSON.stringify(clean);
    if (serialized !== raw) safeSetItem(STORE, serialized);
    else lastSavedJson = serialized;
    return clean;
  } catch {
    // 高于当前版本的未来存档或异常迁移：仅内存回落新档，不覆盖本地存储中的未来存档
    return freshSave();
  }
}

let batchDepth = 0;
let persistDirty = false;
let microtaskScheduled = false;

function writeSaveNow() {
  persistDirty = false;
  ctx.rev++;
  const clean = sanitizeSave(ctx.save, SAVE_VERSION);
  applySave(clean);
  const json = JSON.stringify(ctx.save);
  if (json !== lastSavedJson) {
    safeSetItem(STORE, json);
  }
}

function flushPersist() {
  if (!persistDirty) return;
  writeSaveNow();
}

function schedulePersist() {
  persistDirty = true;
  if (batchDepth > 0 || microtaskScheduled) return;
  microtaskScheduled = true;
  const run = () => {
    microtaskScheduled = false;
    if (batchDepth === 0 && persistDirty) writeSaveNow();
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(run);
  else Promise.resolve().then(run);
}

function beginBatch() {
  batchDepth++;
}

function endBatch() {
  if (batchDepth > 0) batchDepth--;
  if (batchDepth === 0 && persistDirty) writeSaveNow();
}

export function batch(fn) {
  beginBatch();
  try {
    return fn();
  } finally {
    endBatch();
  }
}

export const persist = () => {
  if (batchDepth > 0) {
    persistDirty = true;
    return;
  }
  writeSaveNow();
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', flushPersist);
}

export function levelState() {
  return Econ.levelFromExp(nonNegNum(ctx.save && ctx.save.exp, 0));
}

export function stats() {
  const s = ctx.save;
  const cards = isPlainObject(s && s.cards) ? s.cards : {};
  const fav = Array.isArray(s && s.fav) ? s.fav : [];
  const pulls = nonNegInt(s && s.pulls, 0);
  const exp = nonNegNum(s && s.exp, 0);
  const synths = nonNegInt(s && s.synths, 0);
  const owned = Object.keys(cards);
  const key = `${saveMutationSeq}|${ctx.rev}|${pulls}|${exp}|${synths}|${fav.length}|${owned.length}|${owned[owned.length - 1] || ''}`;
  if (key === cachedStatsKey && cachedStatsVal) return { ...cachedStatsVal };
  let ur = 0;
  for (let i = 0; i < owned.length; i++) if (pool.tier(owned[i]) === 'UR') ur++;
  let setsDone = 0;
  for (let i = 0; i < pool.sets.length; i++) {
    const ids = pool.sets[i].ids;
    let ok = true;
    for (let j = 0; j < ids.length; j++) {
      if (!HAS_OWN.call(cards, ids[j]) || !(cards[ids[j]] > 0)) { ok = false; break; }
    }
    if (ok) setsDone++;
  }
  cachedStatsKey = key;
  cachedStatsVal = {
    pulls,
    unique: owned.length,
    ur,
    setsDone,
    synths,
    level: levelState().level,
    favorites: fav.length,
  };
  return { ...cachedStatsVal };
}

export function gainExp(amount) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) return;
  saveMutationSeq++;
  const curExp = nonNegNum(ctx.save.exp, 0);
  ctx.save.exp = curExp;
  const before = levelState().level;
  ctx.save.exp = nonNegNum(curExp + amount, curExp);
  const after = levelState().level;
  if (after > before) {
    let value = 0;
    let ready = nonNegInt(ctx.save.chestReady, 0);
    for (let lv = before + 1; lv <= after; lv++) {
      value += Econ.chestFor(lv).stardust;
      ready += 1;
    }
    ctx.save.chestReady = nonNegInt(ready, ready);
    ctx.save.chestValue = nonNegNum(nonNegNum(ctx.save.chestValue, 0) + value, 0); // 宝箱里的星辰等开箱时再入账，口径与「开启 N 个」一致
    toast(`升到 ${after} 级 · 宝箱 ×${after - before}（+${value} 星辰）`);
  }
}

/* 收录一张卡：返回是否新卡与回收的星辰。 */
export function collect(id) {
  if (typeof id !== 'string' || isBadKey(id) || !pool.cards.has(id)) {
    return { isNew: false, dust: 0, tier: 0 };
  }
  saveMutationSeq++;
  const tier = pool.tierIndex(id);
  const curDust = nonNegNum(ctx.save.stardust, 0);
  const prevCount = HAS_OWN.call(ctx.save.cards, id) ? nonNegInt(ctx.save.cards[id], 0) : 0;
  const isNew = prevCount < 1;
  if (isNew) {
    ctx.save.cards[id] = 1;
    ctx.save.stardust = nonNegNum(curDust + 10, curDust);
    return { isNew, dust: 10, tier };
  }
  ctx.save.cards[id] = nonNegInt(prevCount + 1, prevCount);
  const dust = Econ.stardustFor(tier);
  ctx.save.stardust = nonNegNum(curDust + dust, curDust);
  return { isNew, dust, tier };
}

/* 一切「获得一张卡」的统一出口：收录、收录委托、奖杯、存档一次到位。
   抽卡另有经验与保底结算，用 collect 后再自行收尾。 */
export function grantCard(id) {
  let res;
  batch(() => {
    res = collect(id);
    if (res.isNew) questTrack('collect');
    checkTrophies();
    persist();
  });
  ctx.renderAll();
  return res;
}

export function checkTrophies() {
  const got = Trophy.evaluate(stats(), ctx.save.achieved, OFF_TROPHIES);
  let curDust = nonNegNum(ctx.save.stardust, 0);
  for (const t of got) {
    ctx.save.achieved.push(t.id);
    curDust = nonNegNum(curDust + nonNegNum(t.reward, 0), curDust);
  }
  ctx.save.stardust = curDust;
  if (got.length) {
    sfx.trophy();
    toast(`奖杯：${got.map(t => t.name).join('、')} +${got.reduce((a, b) => a + b.reward, 0)} 星辰`);
  }
  return got;
}

// ── 每日委托（纯逻辑在 js/core/quests.js） ──
const Quests = window.MysticaQuests;

export function ensureQuests() {
  const today = todayKey();
  if (ctx.save.quests.date === today && ctx.save.quests.items.length) return;
  ctx.save.quests = { date: today, items: Quests.pickDaily(today, undefined, OFF_QUESTS) };
  persist();
}

export function questTrack(type, n = 1) {
  if (Quests.progress(ctx.save.quests.items, type, n)) schedulePersist();
}

export function claimQuest(id) {
  const item = ctx.save.quests.items.find(i => i.id === id);
  const def = Quests.def(id);
  if (!item || !def || item.claimed || !Quests.isDone(item)) return;
  item.claimed = true;
  const curDust = nonNegNum(ctx.save.stardust, 0);
  ctx.save.stardust = nonNegNum(curDust + nonNegNum(def.reward, 0), curDust);
  sfx.coin();
  persist(); ctx.renderAll();
  toast(`委托完成：${def.name} +${def.reward} 星辰`);
}

export function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* 首屏：卡池就位后建存档，并把引用放进 ctx。 */
export function initSave() {
  saveMutationSeq++;
  ctx.save = load();
  return ctx.save;
}

/* 原地改写 ctx.save，不换对象引用。 */
function applySave(clean) {
  saveMutationSeq++;
  if (!isPlainObject(ctx.save)) ctx.save = {};
  for (const k of Object.keys(ctx.save)) delete ctx.save[k];
  for (const [k, v] of Object.entries(clean)) {
    if (isBadKey(k)) continue;
    ctx.save[k] = v;
  }
  return ctx.save;
}

/* 导入或清空：经迁移与修补后原地改写，不换对象。 */
export function resetSave(next) {
  return applySave(migrate(next));
}

/* 导入存档：解析、校验版本、迁移并修补后原地写入并持久化；
   格式无效或版本号高于当前支持版本时抛出明确错误，且不破坏现有存档。 */
export function importSave(raw, opts = {}) {
  let parsed = raw;
  if (typeof raw === 'string') {
    const text = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error('存档格式无效，无法解析 JSON');
    }
  }
  const migrated = migrate(parsed, { ...opts, strict: true });
  applySave(migrated);
  persist();
  return ctx.save;
}

