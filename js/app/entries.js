/* 著录派生数据：体系卡数、著录分、搜索串、单抽概率、体系图版。只读卡池与存档。 */
import { ctx } from './ctx.js';
import { levelState } from './store.js';

const Econ = window.MysticaEconomy;
const pool = ctx.pool;
const data = ctx.data;
const plates = ctx.plates;
const save = ctx.save;

/* 著录完备度：只统计可核查的字段覆盖与经典序列归属，不代表「重要性」。 */
const CANON_SIZE = {
  易经六十四卦: 64,
  老弗萨克: 24,
  塔罗大阿卡纳: 22,
  塔罗小阿卡纳: 56,
  欧甘字母: 20,
  七金属: 7,
  七十二柱: 72,
  所罗门七十二柱: 72,
};
const ATTR_KEYS = ['element', 'planet', 'metal', 'color', 'number', 'direction', 'era'];
/* 这些符号在其传统里本就没有元素/行星一类的对应表，
   低著录不是资料缺失——留白是有意的。 */
const NO_TABLE = new Set([
  'ea-mudang',
  'meso-longcount',
  'celt-knot',
  'kab-adam-kadmon',
  'kab-ein-sof',
  'poly-tapu',
  'mes-qingu',
  'india-hrih',
  'india-hum',
  'india-kalachakra',
  'afr-veve',
  'ea-abe-seimei',
]);

// 著录评分与系统卡数只算一次：原来每张卡都要遍历全池，800 张时会退化成 O(n²)
const SYS_COUNT = new Map();
const SCORE_CACHE = new Map();
function systemCount(system) {
  let n = SYS_COUNT.get(system);
  if (n === undefined) {
    n = 0;
    for (const x of data.cards) if (x.system === system) n++;
    SYS_COUNT.set(system, n);
  }
  return n;
}
export function entryScore(c) {
  let hit = SCORE_CACHE.get(c.id);
  if (hit) return hit;
  const filled = ATTR_KEYS.filter(k => c[k] && c[k] !== '—').length;
  const canon = systemCount(c.system) === CANON_SIZE[c.system] ? 1 : 0;
  hit = { filled, canon, total: filled + canon };
  SCORE_CACHE.set(c.id, hit);
  return hit;
}

// 搜索用的拼接串也只建一次
const HAY = new Map();
export function hayOf(c) {
  let h = HAY.get(c.id);
  if (h === undefined) {
    h = (
      c.name_cn +
      ' ' +
      c.name_orig +
      ' ' +
      c.meaning +
      ' ' +
      c.system +
      ' ' +
      c.source
    ).toLowerCase();
    HAY.set(c.id, h);
  }
  return h;
}

/* 一次撕开遇到这张卡的概率：本档概率 ÷ 本档张数（基础包）。随等级浮动。 */
export function oddsOf(c) {
  const t = pool.TIERS.indexOf(c.rarity);
  const p = Econ.levelOdds(levelState().level)[t] / 100;
  const n = (pool.byTier[t] || []).length || 1;
  return { p, oneIn: Math.max(1, Math.round(1 / (p / n))) };
}

/* 体系图版：卡详情里的一张公有领域原图，只标来源与许可，不做解释性编排。 */
export function plateHtml(c) {
  const p = plates[c.set];
  if (!p) return '';
  const set = pool.set(c.set);
  const label = set ? set.name : c.system;
  return `<figure class="plate">
    <a class="plate-shot" href="${p.file}" target="_blank" rel="noopener">
      <img src="${p.file}" alt="${label}体系图版" loading="lazy" decoding="async">
    </a>
  </figure>`;
}
