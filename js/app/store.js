/* 田野档案存档与迁移链（v0 → v1 → v2）：
   无星辰/经验/保底/奖杯/委托字段；无缝保留 v1 存档中的已发现卡片与收藏。 */
import { ctx, STORE, SAVE_VERSION } from './ctx.js';

export function freshSave() {
  return {
    v: SAVE_VERSION,
    discovered: {},
    bookmarks: [],
    compare: [null, null],
    daily: { date: '', singleId: null, spreadIds: [] },
    sound: true,
  };
}

if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('nostore')) {
  try {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('storage disabled', 'SecurityError'); },
    });
  } catch {}
}

const isPlainObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isValidCardId = id => typeof id === 'string' && Boolean(ctx.pool && ctx.pool.cards && ctx.pool.cards.has(id));

/* 版本升级链：v0 → v1 → v2。
   v1 → v2 将旧版 cards（已收录卡片）完整迁移到 discovered，fav 迁移到 bookmarks，丢弃全部抽卡经济字段。 */
export const MIGRATIONS = {
  0: s => ({ ...s, v: 1 }),
  1: s => {
    const discovered = {};
    if (isPlainObject(s.cards)) {
      for (const [id, count] of Object.entries(s.cards)) {
        if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
        if (typeof count === 'number' && Number.isFinite(count) && count >= 1) {
          discovered[id] = Math.floor(count);
        }
      }
    }
    if (isPlainObject(s.discovered)) {
      for (const [id, count] of Object.entries(s.discovered)) {
        if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
        if (typeof count === 'number' && Number.isFinite(count) && count >= 1) {
          discovered[id] = Math.max(discovered[id] || 0, Math.floor(count));
        }
      }
    }
    const bookmarks = Array.isArray(s.fav)
      ? [...s.fav]
      : (Array.isArray(s.bookmarks) ? [...s.bookmarks] : []);

    return {
      v: 2,
      discovered,
      bookmarks,
      compare: Array.isArray(s.compare) ? s.compare.slice(0, 2) : [null, null],
      daily: isPlainObject(s.daily) ? s.daily : { date: '', singleId: null, spreadIds: [] },
      sound: typeof s.sound === 'boolean' ? s.sound : true,
    };
  },
};

export function sanitizeSave(raw, targetVersion = SAVE_VERSION) {
  const base = freshSave();
  const src = isPlainObject(raw) ? raw : {};
  const out = { ...base, v: targetVersion };

  const discovered = {};
  if (isPlainObject(src.discovered)) {
    for (const [id, count] of Object.entries(src.discovered)) {
      if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
      if (isValidCardId(id) && typeof count === 'number' && Number.isFinite(count) && count >= 1) {
        discovered[id] = Math.floor(count);
      }
    }
  }
  out.discovered = discovered;

  out.bookmarks = Array.isArray(src.bookmarks)
    ? [...new Set(src.bookmarks.filter(isValidCardId))]
    : [];

  const cmp = Array.isArray(src.compare) ? src.compare : [null, null];
  const slotA = isValidCardId(cmp[0]) ? cmp[0] : null;
  const slotB = isValidCardId(cmp[1]) && cmp[1] !== slotA ? cmp[1] : null;
  out.compare = [slotA, slotB];

  if (isPlainObject(src.daily)) {
    out.daily = {
      date: typeof src.daily.date === 'string' ? src.daily.date : '',
      singleId: isValidCardId(src.daily.singleId) ? src.daily.singleId : null,
      spreadIds: Array.isArray(src.daily.spreadIds)
        ? [...new Set(src.daily.spreadIds.filter(isValidCardId))].slice(0, 3)
        : [],
    };
  } else {
    out.daily = { date: '', singleId: null, spreadIds: [] };
  }

  out.sound = typeof src.sound === 'boolean' ? src.sound : true;
  return out;
}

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
    const raw = localStorage.getItem(STORE);
    if (!raw) return freshSave();
    const parsed = JSON.parse(raw);
    const upgraded = migrate(parsed);
    // 若读取到旧版 v0/v1 存档，立刻写回 v2 格式完成平滑落盘
    if (isPlainObject(parsed) && parsed.v !== SAVE_VERSION) {
      try { localStorage.setItem(STORE, JSON.stringify(upgraded)); } catch {}
    }
    return upgraded;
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
  for (const k of Object.keys(ctx.save)) delete ctx.save[k];
  Object.assign(ctx.save, clean);
  return ctx.save;
}

export function resetSave(next) {
  applySave(migrate(next));
  persist();
  return ctx.save;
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

export function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isDiscovered(id) {
  return Boolean(ctx.save && ctx.save.discovered && ctx.save.discovered[id]);
}

export function discoverCard(id, { silent = false } = {}) {
  if (!isValidCardId(id)) return false;
  const isNew = !ctx.save.discovered[id];
  ctx.save.discovered[id] = (ctx.save.discovered[id] || 0) + 1;
  persist();
  if (!silent) ctx.renderAll();
  return isNew;
}

export function discoverMany(ids) {
  let newly = 0;
  for (const id of ids) {
    if (!isValidCardId(id)) continue;
    if (!ctx.save.discovered[id]) newly++;
    ctx.save.discovered[id] = (ctx.save.discovered[id] || 0) + 1;
  }
  persist();
  ctx.renderAll();
  return newly;
}

export function toggleBookmark(id) {
  if (!isValidCardId(id)) return false;
  const idx = ctx.save.bookmarks.indexOf(id);
  let on;
  if (idx >= 0) {
    ctx.save.bookmarks.splice(idx, 1);
    on = false;
  } else {
    ctx.save.bookmarks.push(id);
    on = true;
  }
  persist();
  ctx.renderAll();
  return on;
}

export function pinToCompare(id, slot = null) {
  if (!isValidCardId(id)) return -1;
  // 钉入对照台自动解锁该图版，方便直接开展比较研究
  if (!ctx.save.discovered[id]) ctx.save.discovered[id] = 1;
  const [a, b] = ctx.save.compare;
  let target = slot;
  if (target !== 0 && target !== 1) {
    if (a === id) target = 0;
    else if (b === id) target = 1;
    else if (!a) target = 0;
    else if (!b) target = 1;
    else target = 1;
  }
  const other = target === 0 ? 1 : 0;
  if (ctx.save.compare[other] === id) {
    ctx.save.compare[other] = ctx.save.compare[target];
  }
  ctx.save.compare[target] = id;
  persist();
  ctx.renderAll();
  return target;
}

export function setComparePair(idA, idB) {
  const validA = isValidCardId(idA) ? idA : null;
  const validB = isValidCardId(idB) && idB !== validA ? idB : null;
  if (validA && !ctx.save.discovered[validA]) ctx.save.discovered[validA] = 1;
  if (validB && !ctx.save.discovered[validB]) ctx.save.discovered[validB] = 1;
  ctx.save.compare = [validA, validB];
  persist();
  ctx.renderAll();
}

export function swapCompare() {
  ctx.save.compare = [ctx.save.compare[1], ctx.save.compare[0]];
  persist();
  ctx.renderAll();
}

export function clearCompareSlot(slot) {
  if (slot === 0 || slot === 1) {
    ctx.save.compare[slot] = null;
    persist();
    ctx.renderAll();
  }
}

export function stats() {
  const discoveredIds = Object.keys(ctx.save.discovered || {});
  const total = ctx.catalog ? ctx.catalog.size : (ctx.pool ? ctx.pool.size : 800);
  const traditionsCovered = new Set();
  if (ctx.catalog) {
    for (const id of discoveredIds) {
      const e = ctx.catalog.byId.get(id);
      if (e) traditionsCovered.add(e.tradition);
    }
  }
  return {
    discovered: discoveredIds.length,
    clues: Math.max(0, total - discoveredIds.length),
    total,
    bookmarks: (ctx.save.bookmarks || []).length,
    traditionsCovered: traditionsCovered.size,
  };
}
