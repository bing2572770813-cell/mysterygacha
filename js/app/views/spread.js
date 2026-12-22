/* 三牌占阵（过去 / 现在 / 未来）：在素色档案垫布上铺设三枚图版，支持逐枚启封或全部启封，
   全部启封后提供克制的比较符号学结构映照（不作超自然预言）。 */
import { ctx } from '../ctx.js';
import { $, h, clear, buildPlateMedia, announce } from '../dom.js';
import { recordDiscovery, recordSpread } from '../store.js';
import { openCard } from '../card.js';
import { sfx } from '../sfx.js';

let spreadCards = [];
let revealed = [false, false, false];
let spreadRecorded = false;

export function dealNewSpread({ silent = false } = {}) {
  const Rel = window.MysticaReliquary;
  const cards = ctx.data && ctx.data.cards ? ctx.data.cards : [];
  if (!Rel || cards.length < 3) return [];
  spreadCards = Rel.drawSpread(cards, { count: 3 });
  revealed = [false, false, false];
  spreadRecorded = false;
  if (!silent) {
    sfx.turn();
    announce('已布设新的三牌占阵，请依次启封过去、现在、未来三枚图版');
  }
  renderSpread();
  return spreadCards;
}

export function revealSlot(index) {
  if (index < 0 || index >= spreadCards.length) return;
  if (revealed[index]) {
    openCard(spreadCards[index].id);
    return;
  }
  revealed[index] = true;
  const card = spreadCards[index];
  recordDiscovery(card.id, 'spread');
  sfx.unveil();

  if (revealed.every(Boolean) && !spreadRecorded) {
    spreadRecorded = true;
    recordSpread(spreadCards.map(c => c.id));
  }
  renderSpread();
  const pos = window.MysticaReliquary.SPREAD_POSITIONS[index];
  announce(`已启封${pos.label}位图版：${card.name_cn}`);
}

export function revealAllSlots() {
  if (!spreadCards.length) dealNewSpread({ silent: true });
  let newlyRevealed = 0;
  for (let i = 0; i < spreadCards.length; i++) {
    if (!revealed[i]) {
      revealed[i] = true;
      recordDiscovery(spreadCards[i].id, 'spread');
      newlyRevealed++;
    }
  }
  if (newlyRevealed > 0) {
    sfx.unveil();
    if (!spreadRecorded && spreadCards.length === 3) {
      spreadRecorded = true;
      recordSpread(spreadCards.map(c => c.id));
    }
    announce('三枚占阵图版已全部启封');
  }
  renderSpread();
}

function buildSlot(card, idx) {
  const pos = window.MysticaReliquary.SPREAD_POSITIONS[idx];
  const isOpen = revealed[idx];
  const catalogNo = ctx.catalog ? ctx.catalog.catalogNo(card.id) : 'No. 000';

  const header = h('div', { class: 'spread-slot-head' },
    h('span', { class: 'spread-pos-cn' }, pos.label),
    h('span', { class: 'spread-pos-en' }, pos.en),
  );

  if (!isOpen) {
    return h('div', { class: 'spread-slot is-sealed' },
      header,
      h('button', {
        class: 'spread-card-back',
        type: 'button',
        dataset: { slot: String(idx) },
        'aria-label': `启封${pos.label}位图版`,
        onClick: () => revealSlot(idx),
      },
        h('span', { class: 'spread-back-inner' },
          h('span', { class: 'spread-back-mark', 'aria-hidden': 'true' }, '◇'),
          h('span', { class: 'spread-back-label' }, `轻触启封 · ${pos.label}`),
          h('span', { class: 'spread-back-prompt' }, pos.prompt),
        ),
      ),
    );
  }

  return h('div', { class: 'spread-slot is-revealed' },
    header,
    h('button', {
      class: 'spread-card-face',
      type: 'button',
      dataset: { card: card.id, slot: String(idx) },
      'aria-label': `${pos.label}位：${card.name_cn}，点击查看完整档案`,
      onClick: () => openCard(card.id),
    },
      h('div', { class: 'plate-frame compact' },
        buildPlateMedia(card, { thumb: false, eager: true }),
      ),
      h('div', { class: 'spread-face-meta' },
        h('span', { class: 'spread-face-no' }, `${catalogNo} · ${card.tradition}`),
        h('strong', { class: 'spread-face-name' }, card.name_cn),
        card.name_orig && card.name_orig !== '—'
          ? h('span', { class: 'spread-face-orig' }, card.name_orig)
          : null,
        card.flavor && card.flavor !== '—'
          ? h('p', { class: 'spread-face-quote' }, `「${card.flavor}」`)
          : null,
      ),
    ),
  );
}

function renderSynthesis(cards) {
  const synth = window.MysticaReliquary.synthesizeSpread(cards);
  if (!synth) return null;

  return h('section', { class: 'spread-synthesis', 'aria-label': '三牌结构映照' },
    h('h2', { class: 'synthesis-title' }, '三牌结构映照'),
    h('p', { class: 'synthesis-lead' }, synth.reflection),
    h('div', { class: 'synthesis-notes' },
      h('p', null, synth.traditionNote),
      h('p', null, synth.elementNote),
      synth.eraNote ? h('p', { class: 'synthesis-era' }, synth.eraNote) : null,
    ),
    h('p', { class: 'synthesis-disclaimer' }, synth.disclaimer),
  );
}

export function renderSpread() {
  if (spreadCards.length !== 3 && ctx.data && ctx.data.cards && ctx.data.cards.length >= 3) {
    dealNewSpread({ silent: true });
    return;
  }

  const mat = $('spreadMat');
  const synthWrap = $('spreadSynthesis');
  const revealAllBtn = $('spreadRevealAll');
  if (!mat) return;

  clear(mat);
  for (let i = 0; i < spreadCards.length; i++) {
    mat.appendChild(buildSlot(spreadCards[i], i));
  }

  const allOpen = spreadCards.length === 3 && revealed.every(Boolean);
  if (revealAllBtn) {
    revealAllBtn.disabled = allOpen;
    revealAllBtn.textContent = allOpen ? '已全部启封' : '全部启封';
  }

  if (synthWrap) {
    clear(synthWrap);
    synthWrap.hidden = !allOpen;
    if (allOpen) {
      const panel = renderSynthesis(spreadCards);
      if (panel) synthWrap.appendChild(panel);
    }
  }
}

export function getSpreadState() {
  return { cards: spreadCards, revealed: [...revealed] };
}
