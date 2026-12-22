/* 手札存档与 v1 -> v2 迁移：记录已研读图版、书签、手札批注（notes）、案头模式与最近阅览。
   视图只读这里写好的状态，不直接改 save 字段。 */
import { ctx, STORE, SAVE_VERSION } from './ctx.js';

const pool = ctx.pool;
const MAX_NOTE_LEN = 2000;
const MAX_RECENT = 12;

export function freshSave() {
  return {
    v: SAVE_VERSION,
    cards: {},
    fav: [],
    notes: {},
    spreadMode: 'three',
    recent: [],
    sound: true,
    seenHint: false,
  };
}

// 隐私模式或禁用存储时：让读写都抛错，验证应用仍能靠内存跑完一轮
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('nostore')) {
  try {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('storage disabled', 'SecurityError'); },
    });
  } catch {}
}

const isPlainObject = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isForbiddenKey = k => k === '__proto__' || k === 'constructor' || k === 'prototype';

function cleanNoteText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\u0000/g, '').trim().slice(0, MAX_NOTE_LEN);
}

/* 版本升级链：key 为旧版本号，值为 (save) => nextSave。
   - v0 -> v1: 早期无版本号存档补齐 v: 1
   - v1 -> v2: 抽卡旧档无损迁移至暗夜秘典手札 v2（完整保留 cards / fav / sound / seenHint，新增 notes 批注映射） */
export const MIGRATIONS = {
  0: s => ({ ...s, v: 1 }),
  1: s => ({
    v: 2,
    cards: isPlainObject(s.cards) ? { ...s.cards } : {},
    fav: Array.isArray(s.fav) ? [...s.fav] : [],
    notes: isPlainObject(s.notes) ? { ...s.notes } : {},
    spreadMode: s.spreadMode === 'single' ? 'single' : 'three',
    recent: Array.isArray(s.recent) ? [...s.recent] : [],
    sound: typeof s.sound === 'boolean' ? s.sound : true,
    seenHint: Boolean(s.seenHint),
  }),
};

/* 字段逐项修补：缺失项回填默认值，非法类型、原型污染键与已下架卡 id 安全清理。 */
export function sanitizeSave(raw, targetVersion = SAVE_VERSION) {
  const base = freshSave();
  const src = isPlainObject(raw) ? raw : {};
  const out = { ...base, v: targetVersion };

  out.sound = typeof src.sound === 'boolean' ? src.sound : true;
  out.seenHint = Boolean(src.seenHint);
  out.spreadMode = src.spreadMode === 'single' ? 'single' : 'three';

  const cards = {};
  if (isPlainObject(src.cards)) {
    for (const [id, count] of Object.entries(src.cards)) {
      if (isForbiddenKey(id)) continue;
      if (pool.cards.has(id) && typeof count === 'number' && Number.isFinite(count) && count >= 1) {
        cards[id] = Math.floor(count);
      }
    }
  }
  out.cards = cards;

  out.fav = Array.isArray(src.fav)
    ? [...new Set(src.fav.filter(id => typeof id === 'string' && pool.cards.has(id)))]
    : [];

  const notes = {};
  if (isPlainObject(src.notes)) {
    for (const [id, val] of Object.entries(src.notes)) {
      if (isForbiddenKey(id) || !pool.cards.has(id)) continue;
      const text = typeof val === 'string'
        ? cleanNoteText(val)
        : (isPlainObject(val) && typeof val.text === 'string' ? cleanNoteText(val.text) : '');
      if (text) notes[id] = text;
    }
  }
  out.notes = notes;

  out.recent = Array.isArray(src.recent)
    ? [...new Set(src.recent.filter(id => typeof id === 'string' && pool.cards.has(id)))].slice(0, MAX_RECENT)
    : [];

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
    const raw = localStorage.getItem(STORE);
    if (!raw) return freshSave();
    const parsed = JSON.parse(raw);
    const migrated = migrate(parsed);
    // 若从旧版本迁移而来，自动回写 v2 结构
    if (isPlainObject(parsed) && (parsed.v ?? 0) < SAVE_VERSION) {
      try { localStorage.setItem(STORE, JSON.stringify(migrated)); } catch {}
    }
    return migrated;
  } catch {
    return freshSave();
  }
}

let batchDepth = 0;
let persistDirty = false;

function writeSaveNow() {
  persistDirty = false;
  ctx.rev++;
  try { localStorage.setItem(STORE, JSON.stringify(ctx.save)); } catch {}
}

export function flushPersist() {
  if (!persistDirty) return;
  writeSaveNow();
}

export function beginBatch() { batchDepth++; }
export function endBatch() {
  if (batchDepth > 0) batchDepth--;
  if (batchDepth === 0 && persistDirty) writeSaveNow();
}

export function batch(fn) {
  beginBatch();
  try { return fn(); } finally { endBatch(); }
}

export const persist = () => {
  if (batchDepth > 0) { persistDirty = true; return; }
  writeSaveNow();
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', flushPersist);
}

/* 记录一次图版研读：写入 cards 计数与 recent 列表，返回是否首次启封。 */
export function discoverCard(id) {
  if (!pool.cards.has(id)) return { isNew: false, count: 0 };
  const isNew = !ctx.save.cards[id];
  ctx.save.cards[id] = (ctx.save.cards[id] || 0) + 1;
  ctx.save.recent = [id, ...ctx.save.recent.filter(x => x !== id)].slice(0, MAX_RECENT);
  persist();
  return { isNew, count: ctx.save.cards[id] };
}

/* 批注读写：始终以纯文本保存并持久化到 v2 存档 notes 映射中。 */
export function getNote(id) {
  if (!id || !ctx.save || !ctx.save.notes) return '';
  return typeof ctx.save.notes[id] === 'string' ? ctx.save.notes[id] : '';
}

export function setNote(id, rawText) {
  if (!pool.cards.has(id)) return '';
  const clean = cleanNoteText(rawText);
  if (!clean) {
    delete ctx.save.notes[id];
  } else {
    ctx.save.notes[id] = clean;
    if (!ctx.save.cards[id]) ctx.save.cards[id] = 1;
  }
  persist();
  return clean;
}

export function deleteNote(id) {
  if (!ctx.save || !ctx.save.notes || !(id in ctx.save.notes)) return false;
  delete ctx.save.notes[id];
  persist();
  return true;
}

export function annotatedIds() {
  return Object.keys(ctx.save.notes || {}).filter(id => Boolean(ctx.save.notes[id]));
}

export function toggleBookmark(id) {
  if (!pool.cards.has(id)) return false;
  const i = ctx.save.fav.indexOf(id);
  if (i >= 0) ctx.save.fav.splice(i, 1);
  else ctx.save.fav.push(id);
  persist();
  return ctx.save.fav.includes(id);
}

export function setSpreadMode(mode) {
  ctx.save.spreadMode = mode === 'single' ? 'single' : 'three';
  persist();
}

export function stats() {
  const discovered = Object.keys(ctx.save.cards).length;
  const annotated = annotatedIds().length;
  return {
    discovered,
    total: pool.size,
    annotated,
    bookmarks: ctx.save.fav.length,
  };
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
