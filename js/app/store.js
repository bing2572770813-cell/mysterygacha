/* 静谧圣物匣 · v2 存档层：支持 v0 -> v1 -> v2 无损迁移。
   保留旧版已发现卡牌 ID、遇见次数、收藏列表与音效偏好，彻底剥离旧版星辰/保底/任务/奖杯字段。 */
import { ctx, STORE, SAVE_VERSION } from './ctx.js';

const MAX_HISTORY = 120;
const MAX_SPREADS = 24;

export function freshSave() {
  return {
    v: SAVE_VERSION,
    discovered: {},
    fav: [],
    history: [],
    spreads: [],
    sound: true,
  };
}

// 隐私模式或禁用存储模拟（?nostore）：验证无 localStorage 时仍可平稳运行
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('nostore')) {
  try {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('storage disabled', 'SecurityError'); },
    });
  } catch {}
}

const isPlainObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function poolHas(id) {
  return Boolean(ctx.pool && ctx.pool.cards && ctx.pool.cards.has(id));
}

/* 版本升级链：
   - v0 -> v1：补全版本号
   - v1 -> v2：迁移 cards -> discovered，保留 fav / sound，并用已发现卡牌初始化静观记录 */
export const MIGRATIONS = {
  0: s => ({ ...s, v: 1 }),
  1: s => {
    const discovered = {};
    const srcCards = isPlainObject(s.cards) ? s.cards : (isPlainObject(s.discovered) ? s.discovered : {});
    for (const [id, count] of Object.entries(srcCards)) {
      if (FORBIDDEN_KEYS.has(id)) continue;
      if (typeof count === 'number' && Number.isFinite(count) && count >= 1) {
        discovered[id] = Math.floor(count);
      }
    }
    const existingHistory = Array.isArray(s.history) ? s.history : [];
    const now = Date.now();
    const migratedHistory = existingHistory.length
      ? existingHistory
      : Object.keys(discovered).slice(0, MAX_HISTORY).map(id => ({ id, at: now, mode: 'migrated' }));

    return {
      v: 2,
      discovered,
      fav: Array.isArray(s.fav) ? [...s.fav] : [],
      history: migratedHistory,
      spreads: Array.isArray(s.spreads) ? [...s.spreads] : [],
      sound: typeof s.sound === 'boolean' ? s.sound : true,
    };
  },
};

/* 字段逐项修补：缺失项回填默认值，过滤非法类型与卡池中不存在的条目 ID */
export function sanitizeSave(raw, targetVersion = SAVE_VERSION) {
  const base = freshSave();
  const src = isPlainObject(raw) ? raw : {};
  const out = { ...base, v: targetVersion };

  // 兼容直接传入但未经过迁移的 cards 字段
  const discovered = {};
  const rawDisc = isPlainObject(src.discovered) ? src.discovered : (isPlainObject(src.cards) ? src.cards : {});
  for (const [id, count] of Object.entries(rawDisc)) {
    if (FORBIDDEN_KEYS.has(id)) continue;
    if (poolHas(id) && typeof count === 'number' && Number.isFinite(count) && count >= 1) {
      discovered[id] = Math.floor(count);
    }
  }
  out.discovered = discovered;

  out.fav = Array.isArray(src.fav)
    ? [...new Set(src.fav.filter(id => typeof id === 'string' && poolHas(id)))]
    : [];

  out.history = Array.isArray(src.history)
    ? src.history
        .filter(item => isPlainObject(item) && typeof item.id === 'string' && poolHas(item.id))
        .slice(0, MAX_HISTORY)
        .map(item => ({
          id: item.id,
          at: typeof item.at === 'number' && Number.isFinite(item.at) ? Math.floor(item.at) : 0,
          mode: typeof item.mode === 'string' && item.mode.length <= 24 ? item.mode : 'single',
        }))
    : [];

  out.spreads = Array.isArray(src.spreads)
    ? src.spreads
        .filter(item => isPlainObject(item) && Array.isArray(item.ids) && item.ids.length === 3 && item.ids.every(id => typeof id === 'string' && poolHas(id)))
        .slice(0, MAX_SPREADS)
        .map(item => ({
          ids: [...item.ids],
          at: typeof item.at === 'number' && Number.isFinite(item.at) ? Math.floor(item.at) : 0,
        }))
    : [];

  out.sound = typeof src.sound === 'boolean' ? src.sound : true;

  // 保留迁移测试扩展字段（若有自定义更高版本迁移），同时跳过原型链键
  if (targetVersion > SAVE_VERSION) {
    for (const [k, v] of Object.entries(src)) {
      if (FORBIDDEN_KEYS.has(k) || k in out) continue;
      out[k] = v;
    }
  }

  return out;
}

/* 版本迁移流水线：从旧版本逐步升级到目标版本，并做字段修补。 */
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

function load() {
  try {
    const rawText = localStorage.getItem(STORE);
    if (!rawText) return freshSave();
    const parsed = JSON.parse(rawText);
    const migrated = migrate(parsed);
    // 若读取到旧版本存档，立即将迁移后的 v2 结果写回本地存储
    if (isPlainObject(parsed) && parsed.v !== SAVE_VERSION) {
      try { localStorage.setItem(STORE, JSON.stringify(migrated)); } catch {}
    }
    return migrated;
  } catch {
    return freshSave();
  }
}

export function persist() {
  ctx.rev++;
  try { localStorage.setItem(STORE, JSON.stringify(ctx.save)); } catch {}
}

export function initSave() {
  ctx.save = load();
  return ctx.save;
}

function applySave(clean) {
  if (!ctx.save) {
    ctx.save = clean;
    return ctx.save;
  }
  for (const k of Object.keys(ctx.save)) delete ctx.save[k];
  Object.assign(ctx.save, clean);
  return ctx.save;
}

export function resetSave(next) {
  return applySave(migrate(next));
}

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

export function isDiscovered(id) {
  return Boolean(ctx.save && ctx.save.discovered && ctx.save.discovered[id]);
}

export function isFav(id) {
  return Boolean(ctx.save && Array.isArray(ctx.save.fav) && ctx.save.fav.includes(id));
}

export function recordDiscovery(id, mode = 'single') {
  if (!poolHas(id) || !ctx.save) return { isNew: false, count: 0 };
  const isNew = !ctx.save.discovered[id];
  ctx.save.discovered[id] = (ctx.save.discovered[id] || 0) + 1;
  ctx.save.history.unshift({ id, at: Date.now(), mode });
  if (ctx.save.history.length > MAX_HISTORY) ctx.save.history.length = MAX_HISTORY;
  persist();
  return { isNew, count: ctx.save.discovered[id] };
}

export function recordSpread(ids) {
  if (!ctx.save || !Array.isArray(ids) || ids.length !== 3) return;
  if (!ids.every(poolHas)) return;
  ctx.save.spreads.unshift({ ids: [...ids], at: Date.now() });
  if (ctx.save.spreads.length > MAX_SPREADS) ctx.save.spreads.length = MAX_SPREADS;
  persist();
}

export function toggleFav(id) {
  if (!ctx.save || !poolHas(id)) return false;
  const idx = ctx.save.fav.indexOf(id);
  if (idx >= 0) {
    ctx.save.fav.splice(idx, 1);
    persist();
    return false;
  }
  ctx.save.fav.push(id);
  persist();
  return true;
}

export function reliquaryStats() {
  const discoveredIds = ctx.save && ctx.save.discovered ? Object.keys(ctx.save.discovered) : [];
  const total = ctx.pool ? ctx.pool.size : 0;
  return {
    discovered: discoveredIds.length,
    total,
    favorites: ctx.save && Array.isArray(ctx.save.fav) ? ctx.save.fav.length : 0,
    encounters: ctx.save && Array.isArray(ctx.save.history) ? ctx.save.history.length : 0,
  };
}
