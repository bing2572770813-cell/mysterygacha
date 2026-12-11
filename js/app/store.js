/* 存档与结算：星辰、经验、收录、委托、奖杯都在这里落地。
   视图只读这里写好的状态，不直接改 save 字段。 */
import { ctx, STORE, SAVE_VERSION } from './ctx.js';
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

function load() {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return freshSave();
    const s = JSON.parse(raw);
    if (!s || s.v !== SAVE_VERSION) return freshSave();
    s.pity = Object.assign(Econ.newPity(), s.pity || {});
    s.cards = s.cards || {}; s.fav = s.fav || []; s.achieved = s.achieved || [];
    // 卡池换版本后可能有不存在的 id：静默丢弃，避免后续按档位取值时炸掉
    for (const id of Object.keys(s.cards)) if (!pool.cards.has(id)) delete s.cards[id];
    s.fav = s.fav.filter(id => pool.cards.has(id));
    s.stardust = Number.isFinite(s.stardust) ? Math.max(0, s.stardust) : 220;
    s.exp = Number.isFinite(s.exp) ? Math.max(0, s.exp) : 0;
    s.setsClaimed = s.setsClaimed || []; s.shelf = s.shelf || { date: '', free: false };
    s.chestReady = s.chestReady || 0;
    s.chestValue = Number.isFinite(s.chestValue) ? s.chestValue : 0;
    if (typeof s.sound !== 'boolean') s.sound = true;
    s.quests = s.quests && Array.isArray(s.quests.items) ? s.quests : { date: '', items: [] };
    s.milestones = Array.isArray(s.milestones) ? s.milestones : [];
    s.free = s.free && typeof s.free.used === 'number' ? s.free : { date: '', used: 0 };
    return s;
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

/* 导入或清空：原地改写，不换对象。 */
export function resetSave(next) {
  for (const k of Object.keys(ctx.save)) delete ctx.save[k];
  Object.assign(ctx.save, next);
  ctx.save.pity = Object.assign(Econ.newPity(), next.pity || {});
}

