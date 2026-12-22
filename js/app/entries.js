/* 著录派生数据：搜索索引、图版卷号、未启封线索与体系图版节点（零 innerHTML）。 */
import { ctx } from './ctx.js';
import { h } from './dom.js';

const pool = ctx.pool;
const plates = ctx.plates;

const SEQ_SETS = new Set(['set-goetia', 'set-hexagrams', 'set-runes', 'set-tarot']);

export function isFilled(v) {
  return v != null && String(v).trim() !== '' && String(v).trim() !== '—';
}

export function folioCode(c) {
  const setIds = pool.set(c.set)?.ids || [];
  const seq = (SEQ_SETS.has(c.set) && /^\d+$/.test(String(c.number)))
    ? String(c.number)
    : String(Math.max(1, setIds.indexOf(c.id) + 1));
  const no = seq.padStart(3, '0');
  const prefix = (c.set || '').replace('set-', '').slice(0, 2).toUpperCase() || 'NG';
  return `${prefix}-${no}`;
}

/* 未启封图版的学术线索：不直接剧透名称，而以传统、时代与象数属性引导学者主动探寻。 */
export function clueOf(c) {
  const parts = [];
  if (isFilled(c.tradition)) parts.push(c.tradition);
  if (isFilled(c.era)) parts.push(c.era);
  if (isFilled(c.element)) parts.push(`${c.element}象`);
  else if (isFilled(c.planet)) parts.push(`应${c.planet}`);
  else if (isFilled(c.system)) parts.push(c.system);
  return parts.join(' · ') || '古籍散见线索';
}

const HAY = new Map();
export function hayOf(c) {
  let hay = HAY.get(c.id);
  if (hay === undefined) {
    hay = [c.name_cn, c.name_orig, c.meaning, c.flavor, c.tradition, c.system, c.source, c.element, c.planet]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    HAY.set(c.id, hay);
  }
  return hay;
}

/* 体系图版：公有领域原图，使用安全 DOM 构造，绝不拼接 HTML。 */
export function plateElement(c) {
  const p = plates[c.set];
  if (!p || !p.file) return null;
  const set = pool.set(c.set);
  const label = set ? set.name : c.system;
  return h('figure', { class: 'plate' },
    h('a', { class: 'plate-shot', href: p.file, target: '_blank', rel: 'noopener noreferrer' },
      h('img', { src: p.file, alt: `${label}体系图版`, loading: 'lazy', decoding: 'async' }),
    ),
    h('figcaption', { class: 'plate-cap', text: `${label} · 公共领域体系图版` }),
  );
}
