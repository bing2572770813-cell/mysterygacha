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
if (new URLSearchParams(location.search).has('nostore')) {
  try {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('storage disabled', 'SecurityError'); },
    });
  } catch {}
}

const isPlainObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const nonNegNum = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : fallback);
const nonNegInt = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : fallback);

/* 版本升级链：key 为旧版本号，值为 (save) => nextSave。
   升 SAVE_VERSION 时在此追加对应步骤即可，load() 与导入会自动按序执行。 */
export const MIGRATIONS = {
  0: s => ({ ...s, v: 1 }),
  1: s => ({ ...s, v: 2, history: Array.isArray(s.history) ? s.history : [] }),
};

/* 字段逐项修补：缺失项回填默认值，非法类型与已下架卡 id 安全清理。 */
function sanitizeSave(raw, targetVersion = SAVE_VERSION) {
  const base = freshSave();
  const src = isPlainObject(raw) ? raw : {};
  const out = { ...base };
  for (const [k, v] of Object.entries(src)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    out[k] = v;
  }
  out.v = targetVersion;

  out.stardust = nonNegNum(src.stardust, 220);
  out.exp = nonNegNum(src.exp, 0);
  out.pulls = nonNegInt(src.pulls, 0);
  out.synths = nonNegInt(src.synths, 0);
  out.chestReady = nonNegInt(src.chestReady, 0);
  out.chestValue = nonNegNum(src.chestValue, 0);
  out.opened = nonNegInt(src.opened, 0);
  out.sound = typeof src.sound === 'boolean' ? src.sound : true;
  out.seenHint = Boolean(src.seenHint);

  const cards = {};
  if (isPlainObject(src.cards)) {
    // 卡池换版本后可能有不存在的 id：静默丢弃，避免后续按档位取值时炸掉
    for (const [id, count] of Object.entries(src.cards)) {
      if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
      if (pool.cards.has(id) && typeof count === 'number' && Number.isFinite(count) && count >= 1) {
        cards[id] = Math.floor(count);
      }
    }
  }
  out.cards = cards;

  out.fav = Array.isArray(src.fav)
    ? [...new Set(src.fav.filter(id => typeof id === 'string' && pool.cards.has(id)))]
    : [];
  out.achieved = Array.isArray(src.achieved)
    ? [...new Set(src.achieved.filter(id => typeof id === 'string' && id.length > 0))]
    : [];
  out.setsClaimed = Array.isArray(src.setsClaimed)
    ? [...new Set(src.setsClaimed.filter(id => typeof id === 'string' && id.length > 0))]
    : [];
  out.milestones = Array.isArray(src.milestones)
    ? [...new Set(src.milestones.filter(n => typeof n === 'number' && Number.isFinite(n) && n >= 0))]
    : [];

  const basePity = Econ.newPity();
  const rawPity = isPlainObject(src.pity) ? src.pity : {};
  out.pity = {
    ...basePity,
    sr: nonNegInt(rawPity.sr, basePity.sr),
    ssr: nonNegInt(rawPity.ssr, basePity.ssr),
    ur: nonNegInt(rawPity.ur, basePity.ur),
    urSeen: typeof rawPity.urSeen === 'boolean' ? rawPity.urSeen : basePity.urSeen,
  };

  out.shelf = isPlainObject(src.shelf)
    ? { date: typeof src.shelf.date === 'string' ? src.shelf.date : '', free: Boolean(src.shelf.free) }
    : { date: '', free: false };

  if (isPlainObject(src.quests) && Array.isArray(src.quests.items)) {
    const seenQuests = new Set();
    const items = [];
    for (const item of src.quests.items) {
      if (!isPlainObject(item) || typeof item.id !== 'string' || !item.id.length || seenQuests.has(item.id)) continue;
      seenQuests.add(item.id);
      items.push({ id: item.id, progress: nonNegInt(item.progress, 0), claimed: Boolean(item.claimed) });
    }
    out.quests = {
      date: typeof src.quests.date === 'string' ? src.quests.date : '',
      items,
    };
  } else {
    out.quests = { date: '', items: [] };
  }

  out.free = isPlainObject(src.free)
    ? { date: typeof src.free.date === 'string' ? src.free.date : '', used: nonNegInt(src.free.used, 0) }
    : { date: '', used: 0 };

  if (Array.isArray(src.history)) {
    const history = [];
    for (const item of src.history) {
      if (!isPlainObject(item) || typeof item.id !== 'string' || !pool.cards.has(item.id)) continue;
      const rawTier = typeof item.tier === 'number' && Number.isInteger(item.tier) && item.tier >= 0 && item.tier <= 4
        ? item.tier
        : pool.tierIndex(item.id);
      const rawP = isPlainObject(item.pity) ? item.pity : {};
      history.push({
        ts: nonNegInt(item.ts, 0),
        id: item.id,
        kind: typeof item.kind === 'string' && item.kind.length > 0 ? item.kind : 'base',
        tier: rawTier,
        isNew: Boolean(item.isNew),
        dust: nonNegInt(item.dust, 0),
        pityHit: Boolean(item.pityHit),
        pity: {
          sr: nonNegInt(rawP.sr, 0),
          ssr: nonNegInt(rawP.ssr, 0),
          ur: nonNegInt(rawP.ur, 0),
        },
      });
    }
    out.history = history.length > MAX_HISTORY ? history.slice(-MAX_HISTORY) : history;
  } else {
    out.history = [];
  }

  const rawAn = isPlainObject(src.analytics) ? src.analytics : {};
  const rawTiers = Array.isArray(rawAn.tierCounts) ? rawAn.tierCounts : [];
  const tierCounts = [0, 1, 2, 3, 4].map(i => nonNegInt(rawTiers[i], 0));
  const tierSum = tierCounts[0] + tierCounts[1] + tierCounts[2] + tierCounts[3] + tierCounts[4];
  const rawSums = isPlainObject(rawAn.pitySums) ? rawAn.pitySums : {};
  const rawHits = isPlainObject(rawAn.pityHits) ? rawAn.pityHits : {};
  const recentHighPity = [];
  if (Array.isArray(rawAn.recentHighPity)) {
    for (const item of rawAn.recentHighPity) {
      if (!isPlainObject(item)) continue;
      if (typeof item.id !== 'string' || !pool.cards.has(item.id)) continue;
      if (item.tier !== 'SSR' && item.tier !== 'UR') continue;
      const pityVal = nonNegInt(item.pity, 0);
      if (pityVal < 1) continue;
      recentHighPity.push({ id: item.id, tier: item.tier, pity: pityVal });
    }
  }
  out.analytics = {
    trackedPulls: Math.max(nonNegInt(rawAn.trackedPulls, 0), tierSum),
    stardustSpent: nonNegInt(rawAn.stardustSpent, 0),
    tierCounts,
    pitySums: {
      sr: nonNegInt(rawSums.sr, 0),
      ssr: nonNegInt(rawSums.ssr, 0),
      ur: nonNegInt(rawSums.ur, 0),
    },
    pityHits: {
      sr: nonNegInt(rawHits.sr, 0),
      ssr: nonNegInt(rawHits.ssr, 0),
      ur: nonNegInt(rawHits.ur, 0),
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

  let ver;
  if (raw.v === undefined || raw.v === null) {
    ver = 0;
  } else if (typeof raw.v !== 'number' || !Number.isInteger(raw.v) || raw.v < 0) {
    if (strict) throw new Error('存档版本号无效');
    return freshSave();
  } else {
    ver = raw.v;
  }

  if (ver > targetVersion) {
    throw new Error(`存档版本过新（v${ver}），当前最高支持 v${targetVersion}，请更新页面后再试`);
  }

  let cur = { ...raw, v: ver };
  while (ver < targetVersion) {
    const step = migrations && migrations[ver];
    if (typeof step !== 'function') {
      throw new Error(`缺少从 v${ver} 升级的迁移步骤`);
    }
    const next = step(cur);
    if (!isPlainObject(next)) {
      throw new Error(`迁移步骤 v${ver} 返回了无效存档`);
    }
    const nextVer = typeof next.v === 'number' && Number.isInteger(next.v) && next.v > ver
      ? next.v
      : ver + 1;
    ver = nextVer;
    cur = { ...next, v: ver };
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

function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
    storageError = null;
    if (key === STORE) lastSavedJson = value;
    return true;
  } catch (err) {
    storageError = (err && err.name) ? err.name : 'StorageError';
    if (!quotaWarned && (storageError === 'QuotaExceededError' || storageError === 'NS_ERROR_DOM_QUOTA_REACHED')) {
      quotaWarned = true;
      toast('本地存储空间已满，进度暂存内存，请及时在「存档数据」中导出备份');
    }
    return false;
  }
}

function load() {
  let raw;
  try {
    raw = localStorage.getItem(STORE);
    storageError = null;
  } catch (err) {
    storageError = (err && err.name) ? err.name : 'SecurityError';
    return freshSave();
  }
  if (!raw) return freshSave();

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

function ensureFastSaveInvariants(s) {
  s.v = SAVE_VERSION;
  s.stardust = nonNegNum(s.stardust, 220);
  s.exp = nonNegNum(s.exp, 0);
  s.pulls = nonNegInt(s.pulls, 0);
  s.synths = nonNegInt(s.synths, 0);
  s.chestReady = nonNegInt(s.chestReady, 0);
  s.chestValue = nonNegNum(s.chestValue, 0);
  s.opened = nonNegInt(s.opened, 0);
  if (Array.isArray(s.history) && s.history.length > MAX_HISTORY) {
    s.history.splice(0, s.history.length - MAX_HISTORY);
  }
  if (s.analytics && Array.isArray(s.analytics.recentHighPity) && s.analytics.recentHighPity.length > HIGH_PITY_LIMIT) {
    s.analytics.recentHighPity.splice(0, s.analytics.recentHighPity.length - HIGH_PITY_LIMIT);
  }
}

function writeSaveNow() {
  persistDirty = false;
  ctx.rev++;
  saveMutationSeq++;
  if (!isPlainObject(ctx.save)) {
    applySave(sanitizeSave(ctx.save, SAVE_VERSION));
  } else {
    ensureFastSaveInvariants(ctx.save);
  }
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
  const ls = Econ.levelFromExp(ctx.save.exp);
  return ls;
}

export function stats() {
  const s = ctx.save;
  const owned = Object.keys(s.cards);
  const key = `${saveMutationSeq}|${ctx.rev}|${s.pulls}|${s.exp}|${s.synths}|${s.fav.length}|${owned.length}|${owned[owned.length - 1] || ''}`;
  if (key === cachedStatsKey && cachedStatsVal) return { ...cachedStatsVal };
  let ur = 0;
  for (let i = 0; i < owned.length; i++) if (pool.tier(owned[i]) === 'UR') ur++;
  let setsDone = 0;
  for (let i = 0; i < pool.sets.length; i++) {
    const ids = pool.sets[i].ids;
    let ok = true;
    for (let j = 0; j < ids.length; j++) {
      if (!s.cards[ids[j]]) { ok = false; break; }
    }
    if (ok) setsDone++;
  }
  cachedStatsKey = key;
  cachedStatsVal = {
    pulls: s.pulls,
    unique: owned.length,
    ur,
    setsDone,
    synths: s.synths,
    level: levelState().level,
    favorites: s.fav.length,
  };
  return { ...cachedStatsVal };
}

export function gainExp(amount) {
  if (!amount) return;
  saveMutationSeq++;
  const before = levelState().level;
  ctx.save.exp += amount;
  const after = levelState().level;
  if (after > before) {
    let value = 0;
    for (let lv = before + 1; lv <= after; lv++) {
      value += Econ.chestFor(lv).stardust;
      ctx.save.chestReady += 1;
    }
    ctx.save.chestValue += value;   // 宝箱里的星辰等开箱时再入账，口径与「开启 N 个」一致
    toast(`升到 ${after} 级 · 宝箱 ×${after - before}（+${value} 星辰）`);
  }
}

/* 收录一张卡：返回是否新卡与回收的星辰。 */
export function collect(id) {
  saveMutationSeq++;
  const tier = pool.tierIndex(id);
  const isNew = !ctx.save.cards[id];
  if (isNew) { ctx.save.cards[id] = 1; ctx.save.stardust += 10; return { isNew, dust: 10, tier }; }
  ctx.save.cards[id] += 1;
  const dust = Econ.stardustFor(tier);
  ctx.save.stardust += dust;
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
  for (const t of got) {
    ctx.save.achieved.push(t.id);
    ctx.save.stardust += t.reward;
  }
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
  ctx.save.stardust += def.reward;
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
  for (const k of Object.keys(ctx.save)) delete ctx.save[k];
  Object.assign(ctx.save, clean);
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
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('存档格式无效，无法解析 JSON');
    }
  }
  const migrated = migrate(parsed, { ...opts, strict: true });
  applySave(migrated);
  persist();
  return ctx.save;
}

