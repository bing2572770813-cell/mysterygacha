/* 存档与结算：星辰、经验、收录、委托、奖杯都在这里落地。
   视图只读这里写好的状态，不直接改 save 字段。 */
import { ctx, STORE, BACKUP_STORE, SAVE_VERSION } from './ctx.js';
import { OFF_QUESTS, OFF_TROPHIES } from './features.js';
import { toast } from './dom.js';
import { sfx } from './sfx.js';

const Econ = window.MysticaEconomy;
const Trophy = window.MysticaTrophy;
const pool = ctx.pool;

export function freshSave() {
  return {
    v: SAVE_VERSION, stardust: 220, exp: 0, pulls: 0, synths: 0,
    cards: {}, fav: [], pity: Econ.newPity(), achieved: [], setsClaimed: [],
    shelf: { date: '', free: false }, chestReady: 0, chestValue: 0, opened: 0, sound: true,
    quests: { date: '', items: [] }, milestones: [], seenHint: false, free: { date: '', used: 0 },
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
};

/* 字段逐项修补：缺失项回填默认值，非法类型与已下架卡 id 安全清理。 */
export function sanitizeSave(raw, targetVersion = SAVE_VERSION) {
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
    ? [...new Set(src.achieved.filter(id => typeof id === 'string'))]
    : [];
  out.setsClaimed = Array.isArray(src.setsClaimed)
    ? [...new Set(src.setsClaimed.filter(id => typeof id === 'string'))]
    : [];
  out.milestones = Array.isArray(src.milestones)
    ? [...new Set(src.milestones.filter(n => typeof n === 'number' && Number.isFinite(n)))]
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
    out.quests = {
      date: typeof src.quests.date === 'string' ? src.quests.date : '',
      items: src.quests.items
        .filter(item => isPlainObject(item) && typeof item.id === 'string' && item.id.length > 0)
        .map(item => ({ id: item.id, progress: nonNegInt(item.progress, 0), claimed: Boolean(item.claimed) })),
    };
  } else {
    out.quests = { date: '', items: [] };
  }

  out.free = isPlainObject(src.free)
    ? { date: typeof src.free.date === 'string' ? src.free.date : '', used: nonNegInt(src.free.used, 0) }
    : { date: '', used: 0 };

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

export function migrateAndSanitizeSave(raw, opts = {}) {
  return migrate(raw, { strict: true, ...opts });
}

function load() {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return freshSave();
    return migrateAndSanitizeSave(JSON.parse(raw));
  } catch { return freshSave(); }
}

export const persist = () => { ctx.rev++; try { localStorage.setItem(STORE, JSON.stringify(ctx.save)); } catch {} };

export function levelState() {
  const ls = Econ.levelFromExp(ctx.save.exp);
  return ls;
}

export function stats() {
  const owned = Object.keys(ctx.save.cards);
  const setsDone = pool.sets.filter(s => s.ids.every(id => ctx.save.cards[id])).length;
  return {
    pulls: ctx.save.pulls,
    unique: owned.length,
    ur: owned.filter(id => pool.tier(id) === 'UR').length,
    setsDone,
    synths: ctx.save.synths,
    level: levelState().level,
    favorites: ctx.save.fav.length,
  };
}

export function gainExp(amount) {
  if (!amount) return;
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
  const res = collect(id);
  if (res.isNew) questTrack('collect');
  checkTrophies();
  persist(); ctx.renderAll();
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
  if (Quests.progress(ctx.save.quests.items, type, n)) persist();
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
  ctx.save = load();
  return ctx.save;
}

/* 原地改写 ctx.save，不换对象引用。 */
function applySave(clean) {
  for (const k of Object.keys(ctx.save)) delete ctx.save[k];
  Object.assign(ctx.save, clean);
  return ctx.save;
}

/* 导入或清空：经迁移与修补后原地改写，不换对象。 */
export function resetSave(next) {
  return applySave(migrate(next));
}

function writeBackup(snapshot) {
  try {
    localStorage.setItem(BACKUP_STORE, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

/* 检查是否存在可恢复的导入前备份。 */
export function hasBackup() {
  try {
    const raw = localStorage.getItem(BACKUP_STORE);
    if (!raw) return false;
    migrateAndSanitizeSave(JSON.parse(raw));
    return true;
  } catch {
    return false;
  }
}

/* 导入存档：先解析、校验版本、迁移并修补，通过后再把当前存档写入备份槽，
   最后原地写入并持久化；格式无效或版本号高于当前支持版本时抛出明确错误，
   既不破坏现有存档，也不覆盖上一次有效备份。 */
export function importSave(raw, opts = {}) {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('存档格式无效，无法解析 JSON');
    }
  }
  const migrated = migrateAndSanitizeSave(parsed, opts);
  if (ctx.save) writeBackup(ctx.save);
  applySave(migrated);
  persist();
  return ctx.save;
}

/* 从备份槽恢复导入前的存档：走迁移与字段修补后原地写入并持久化。 */
export function restoreBackup(opts = {}) {
  let raw;
  try {
    raw = localStorage.getItem(BACKUP_STORE);
  } catch {
    throw new Error('无法读取备份存档');
  }
  if (!raw) throw new Error('没有可恢复的备份存档');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('备份存档已损坏');
  }
  const restored = migrateAndSanitizeSave(parsed, opts);
  applySave(restored);
  persist();
  return ctx.save;
}

