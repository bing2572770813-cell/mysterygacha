/* 案头展开（Interactive Horizontal Spread Table）：支持「单版研读」与「三牌展开（溯源 · 观照 · 远象）」，
   黄铜蚀刻卡背 3D 翻牌（鼠标与键盘均可达），翻开即自动录入 v2 手札。零 innerHTML。 */
import { ctx } from '../ctx.js';
import { $, h, svgNode, toast, announce } from '../dom.js';
import { sfx } from '../sfx.js';
import { discoverCard, getNote, setSpreadMode, stats } from '../store.js';
import { folioCode, isFilled } from '../entries.js';
import { openCard } from '../card.js';

const Face = window.MysticaFace;
const CardBack = window.MysticaCardBack;
const data = ctx.data;
const pool = ctx.pool;

const THREE_SLOTS = [
  { key: 'past', roman: 'I', label: '溯源', sub: 'Origin · 文献源流' },
  { key: 'present', roman: 'II', label: '观照', sub: 'Presence · 象数核心' },
  { key: 'future', roman: 'III', label: '远象', sub: 'Horizon · 跨世流变' },
];
const SINGLE_SLOTS = [
  { key: 'single', roman: 'FOLIO', label: '单版精研', sub: 'Single Plate Study' },
];

export const dstate = {
  tradition: '',
  slots: [], // [{ id, slotMeta, flipped, isNew }]
};

function pickDistinctCards(count, tradition = '') {
  const source = tradition
    ? data.cards.filter(c => c.tradition === tradition)
    : data.cards;
  const list = source.length >= count ? source : data.cards;
  // 适度优先未启封的图版，让每次展开都有新发现，同时完全无保底/概率数值负担
  const undiscovered = list.filter(c => !ctx.save.cards[c.id]);
  const poolA = undiscovered.length ? [...undiscovered] : [...list];
  const poolB = [...list];
  const chosen = [];
  const used = new Set();

  const takeRandom = arr => {
    while (arr.length) {
      const idx = Math.floor(Math.random() * arr.length);
      const [c] = arr.splice(idx, 1);
      if (!used.has(c.id)) {
        used.add(c.id);
        return c;
      }
    }
    return null;
  };

  while (chosen.length < count) {
    const next = takeRandom(poolA) || takeRandom(poolB);
    if (!next) break;
    chosen.push(next);
  }
  return chosen;
}

export function dealSpread({ mode, tradition } = {}) {
  if (mode) setSpreadMode(mode);
  if (typeof tradition === 'string') dstate.tradition = tradition;
  const activeMode = ctx.save.spreadMode === 'single' ? 'single' : 'three';
  const defs = activeMode === 'single' ? SINGLE_SLOTS : THREE_SLOTS;
  const cards = pickDistinctCards(defs.length, dstate.tradition);
  dstate.slots = cards.map((card, i) => ({
    id: card.id,
    slotMeta: defs[i],
    flipped: false,
    isNew: false,
  }));
  sfx.deal();
  renderDesk();
  announce(activeMode === 'single' ? '已置于案头一版，点击或按回车翻开研读' : '已于案头展开三版，点击或按回车依次翻开');
}

export function summonCardToDesk(id) {
  const card = pool.card(id);
  if (!card) return false;
  setSpreadMode('single');
  dstate.slots = [{
    id: card.id,
    slotMeta: { key: 'summon', roman: folioCode(card), label: '线索启封', sub: 'Clue Investigation' },
    flipped: false,
    isNew: false,
  }];
  sfx.deal();
  renderDesk();
  toast('已取至案头，点击黄铜图版即可启封');
  return true;
}

export function flipSlot(index) {
  const slot = dstate.slots[index];
  if (!slot || slot.flipped) return false;
  slot.flipped = true;
  const res = discoverCard(slot.id);
  slot.isNew = res.isNew;
  sfx.flip();
  const card = pool.card(slot.id);
  renderDesk();
  if (card) {
    announce(`已翻开「${card.name_cn}」，${card.tradition}，${card.system}`);
  }
  return true;
}

export function revealAllSlots() {
  let flippedAny = false;
  for (let i = 0; i < dstate.slots.length; i++) {
    const slot = dstate.slots[i];
    if (!slot.flipped) {
      slot.flipped = true;
      const res = discoverCard(slot.id);
      slot.isNew = res.isNew;
      flippedAny = true;
    }
  }
  if (flippedAny) {
    sfx.flip();
    renderDesk();
    announce('已全部翻开案头图版');
  }
}

export function fillDeskTraditions() {
  const sel = $('deskTradition');
  if (!sel) return;
  const traditions = [...new Set(data.cards.map(c => c.tradition).filter(Boolean))];
  const opts = [h('option', { value: '', text: '全典 19 传统随机' })];
  for (const t of traditions) opts.push(h('option', { value: t, text: t }));
  sel.replaceChildren(...opts);
  sel.value = dstate.tradition;
  if (!sel.dataset.bound) {
    sel.dataset.bound = '1';
    sel.addEventListener('change', () => {
      dstate.tradition = sel.value;
      dealSpread({ tradition: sel.value });
    });
  }
}

function buildSpreadSlot(slot, index) {
  const c = pool.card(slot.id);
  if (!c) return null;
  const note = getNote(c.id);
  const code = folioCode(c);
  const backSvg = CardBack && typeof CardBack.cardBack === 'function'
    ? svgNode(CardBack.cardBack(slot.slotMeta.roman))
    : null;
  const faceNode = Face && typeof Face.faceElement === 'function'
    ? Face.faceElement(c, { size: 240, eager: true })
    : h('div', { class: 'glyph glyph-text', text: c.glyph || '' });

  const flipper = h('div', {
    class: slot.flipped ? 'plate-flipper is-flipped' : 'plate-flipper',
    role: 'button',
    tabindex: '0',
    dataset: { slot: String(index), card: c.id },
    'aria-pressed': slot.flipped ? 'true' : 'false',
    'aria-label': slot.flipped
      ? `${slot.slotMeta.label}：${c.name_cn}，点击打开手札详情与批注`
      : `${slot.slotMeta.label}（未翻开），点击或按回车翻开图版`,
    onClick: () => {
      if (!slot.flipped) flipSlot(index);
      else openCard(c.id, { list: dstate.slots.filter(s => s.flipped).map(s => s.id) });
    },
    onKeydown: e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!slot.flipped) flipSlot(index);
        else openCard(c.id, { list: dstate.slots.filter(s => s.flipped).map(s => s.id) });
      }
    },
  },
    h('div', { class: 'plate-face plate-back', 'aria-hidden': slot.flipped ? 'true' : 'false' },
      backSvg || h('span', { class: 'plate-back-fallback', text: slot.slotMeta.roman }),
      h('span', { class: 'plate-back-hint', text: '点击启封' }),
    ),
    h('div', { class: 'plate-face plate-front', 'aria-hidden': slot.flipped ? 'false' : 'true' },
      h('div', { class: 'plate-front-top' },
        h('span', { class: 'plate-trad', text: c.tradition }),
        h('span', { class: 'plate-folio', text: code }),
      ),
      h('div', { class: 'plate-front-art' }, faceNode),
      h('div', { class: 'plate-front-info' },
        h('h3', { class: 'plate-front-name', text: c.name_cn }),
        isFilled(c.name_orig) ? h('p', { class: 'plate-front-orig', text: c.name_orig }) : null,
        h('p', { class: 'plate-front-gloss', text: isFilled(c.flavor) ? c.flavor : (c.meaning || '') }),
      ),
      h('div', { class: 'plate-front-foot' },
        slot.isNew ? h('span', { class: 'tag-brass', text: '初识' }) : null,
        note ? h('span', { class: 'tag-ink', text: '有批注' }) : null,
        h('span', { class: 'plate-open-cue', text: '细读与批注 ›' }),
      ),
    ),
  );

  return h('div', { class: 'spread-slot' },
    h('div', { class: 'slot-caption' },
      h('span', { class: 'slot-roman', text: slot.slotMeta.roman }),
      h('span', { class: 'slot-label', text: slot.slotMeta.label }),
      h('span', { class: 'slot-sub', text: slot.slotMeta.sub }),
    ),
    flipper,
  );
}

export function renderDesk() {
  const mode = ctx.save.spreadMode === 'single' ? 'single' : 'three';
  if (!dstate.slots.length) {
    const defs = mode === 'single' ? SINGLE_SLOTS : THREE_SLOTS;
    const cards = pickDistinctCards(defs.length, dstate.tradition);
    dstate.slots = cards.map((card, i) => ({
      id: card.id,
      slotMeta: defs[i],
      flipped: false,
      isNew: false,
    }));
  }

  const singleBtn = $('modeSingle');
  const threeBtn = $('modeThree');
  if (singleBtn) {
    singleBtn.classList.toggle('is-on', mode === 'single');
    singleBtn.setAttribute('aria-pressed', mode === 'single' ? 'true' : 'false');
  }
  if (threeBtn) {
    threeBtn.classList.toggle('is-on', mode === 'three');
    threeBtn.setAttribute('aria-pressed', mode === 'three' ? 'true' : 'false');
  }

  const revealBtn = $('revealAll');
  const hasFaceDown = dstate.slots.some(s => !s.flipped);
  if (revealBtn) {
    revealBtn.hidden = !hasFaceDown || dstate.slots.length <= 1;
  }

  const table = $('spreadTable');
  if (table) {
    table.dataset.mode = mode;
    const nodes = dstate.slots.map((slot, i) => buildSpreadSlot(slot, i)).filter(Boolean);
    table.replaceChildren(...nodes);
  }

  const st = stats();
  const sumEl = $('deskSummary');
  if (sumEl) {
    sumEl.textContent = `已启封 ${st.discovered} / ${st.total} 版 · 手札批注 ${st.annotated} 条 · 书签 ${st.bookmarks} 枚`;
  }
}
