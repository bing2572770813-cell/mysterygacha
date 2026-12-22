/* 典藏图版研读窗：全幅图版、文献著录、手札批注（Margin Notes，零 innerHTML）、跨传统共鸣（2–4 张异传统关联图版）。 */
import { ctx } from './ctx.js';
import { $, h, toast, openDialog, announce } from './dom.js';
import { sfx } from './sfx.js';
import { discoverCard, getNote, setNote, deleteNote, toggleBookmark } from './store.js';
import { isFilled, folioCode, plateElement } from './entries.js';

const Face = window.MysticaFace;
const Resonance = window.MysticaResonance;
const pool = ctx.pool;

let activeCardId = null;
let activeNavList = [];
let keyBound = false;
let dialogCloseBound = false;
let copyResetTimer = 0;

async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
  }
  if (typeof document === 'undefined' || !document.body || typeof document.execCommand !== 'function') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none';
  document.body.appendChild(ta);
  try {
    ta.select();
    return Boolean(document.execCommand('copy'));
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

function bindGlobalInspectorEvents() {
  if (!keyBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    keyBound = true;
    document.addEventListener('keydown', e => {
      if (!activeCardId) return;
      const dlg = $('dialog');
      if (!dlg || !dlg.open) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const idx = activeNavList.indexOf(activeCardId);
      if (idx < 0) return;
      const nextIdx = e.key === 'ArrowLeft' ? idx - 1 : idx + 1;
      if (nextIdx < 0 || nextIdx >= activeNavList.length) return;
      e.preventDefault();
      openCard(activeNavList[nextIdx], { history: 'replace', inPlace: true, list: activeNavList });
    });
  }
  const dlg = typeof document !== 'undefined' ? $('dialog') : null;
  if (!dialogCloseBound && dlg && typeof dlg.addEventListener === 'function') {
    dialogCloseBound = true;
    dlg.addEventListener('close', () => {
      activeCardId = null;
      clearTimeout(copyResetTimer);
      if (dlg.dataset) delete dlg.dataset.inspCard;
    });
  }
}

function resolveNavList(id, opts) {
  if (Array.isArray(opts.list) && opts.list.includes(id)) return opts.list;
  const catalog = ctx.data && Array.isArray(ctx.data.cards) ? ctx.data.cards.map(c => c.id) : [];
  return catalog.includes(id) ? catalog : [id];
}

function buildNavBar(c, navList) {
  const idx = navList.indexOf(c.id);
  const total = navList.length;
  const prevId = idx > 0 ? navList[idx - 1] : null;
  const nextId = idx >= 0 && idx < total - 1 ? navList[idx + 1] : null;
  const prevCard = prevId ? pool.card(prevId) : null;
  const nextCard = nextId ? pool.card(nextId) : null;

  return h('nav', { class: 'folio-nav', 'aria-label': '图版切换' },
    h('button', {
      class: 'folio-nav-btn',
      id: 'cardPrev',
      type: 'button',
      disabled: !prevCard,
      'aria-label': prevCard ? `上一版：${prevCard.name_cn}` : '已是首版',
      onClick: () => prevId && openCard(prevId, { history: 'replace', inPlace: true, list: navList }),
    }, h('span', { 'aria-hidden': 'true', text: '‹' }), h('span', { class: 'folio-nav-label', text: prevCard ? prevCard.name_cn : '首版' })),
    h('span', { class: 'folio-nav-pos', text: `FOLIO ${folioCode(c)} · ${idx >= 0 ? idx + 1 : 1} / ${Math.max(1, total)}` }),
    h('button', {
      class: 'folio-nav-btn',
      id: 'cardNext',
      type: 'button',
      disabled: !nextCard,
      'aria-label': nextCard ? `下一版：${nextCard.name_cn}` : '已是末版',
      onClick: () => nextId && openCard(nextId, { history: 'replace', inPlace: true, list: navList }),
    }, h('span', { class: 'folio-nav-label', text: nextCard ? nextCard.name_cn : '末版' }), h('span', { 'aria-hidden': 'true', text: '›' })),
  );
}

function buildPlateSection(c) {
  const code = folioCode(c);
  const chips = [
    ['传统', c.tradition],
    ['体系', c.system],
    ['时代', c.era],
    ['元素', c.element],
    ['天象', c.planet],
    ['材质', c.metal],
    ['色象', c.color],
    ['象数', c.number],
    ['方位', c.direction],
  ].filter(([, v]) => isFilled(v));

  const faceNode = Face && typeof Face.faceElement === 'function'
    ? Face.faceElement(c, { size: 240, eager: true })
    : h('div', { class: 'glyph glyph-text', text: c.glyph || '' });

  const isFav = ctx.save.fav.includes(c.id);
  const favBtn = h('button', {
    class: isFav ? 'btn is-active' : 'btn',
    id: 'cardFav',
    type: 'button',
    'aria-pressed': isFav ? 'true' : 'false',
    text: isFav ? '★ 已加书签' : '☆ 加入书签',
    onClick: () => {
      const nowFav = toggleBookmark(c.id);
      sfx.bookmark();
      favBtn.textContent = nowFav ? '★ 已加书签' : '☆ 加入书签';
      favBtn.classList.toggle('is-active', nowFav);
      favBtn.setAttribute('aria-pressed', nowFav ? 'true' : 'false');
      ctx.renderAll();
      toast(nowFav ? '已夹入书签' : '已移出书签');
    },
  });

  const copyBtn = h('button', {
    class: 'btn',
    id: 'cardCopyLink',
    type: 'button',
    text: '复制图版链接',
    onClick: async () => {
      const url = typeof ctx.cardUrl === 'function' ? ctx.cardUrl(c.id) : '#card/' + encodeURIComponent(c.id);
      const ok = await copyText(url);
      if (ok) {
        copyBtn.textContent = '已复制 ✓';
        copyBtn.classList.add('is-copied');
        announce(`已复制「${c.name_cn}」链接`);
        toast('图版链接已复制');
        clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          copyBtn.textContent = '复制图版链接';
          copyBtn.classList.remove('is-copied');
        }, 1800);
      } else {
        toast('复制失败，请手动复制地址栏');
      }
    },
  });

  const citeParts = [];
  if (c.cite && typeof c.cite === 'object') {
    if (isFilled(c.cite.work)) citeParts.push(c.cite.work);
    if (isFilled(c.cite.part)) citeParts.push(c.cite.part);
    if (isFilled(c.cite.version)) citeParts.push(c.cite.version);
    if (isFilled(c.cite.locator)) citeParts.push(c.cite.locator);
  }
  const sourceText = citeParts.length
    ? `典籍著录：${citeParts.join(' · ')}`
    : (isFilled(c.source) ? `文献来源：${c.source}` : '');

  const plateFig = plateElement(c);

  return h('article', { class: 'folio-plate' },
    h('div', { class: 'folio-plate-visual' },
      h('div', { class: 'folio-plate-head' },
        h('span', { class: 'folio-meta-trad', text: `${c.tradition} · ${c.system}` }),
        h('span', { class: 'folio-code', text: `NO. ${code}` }),
      ),
      h('div', { class: 'folio-art-frame' }, faceNode),
      h('div', { class: 'folio-actions' }, favBtn, copyBtn),
    ),
    h('div', { class: 'folio-plate-body' },
      h('h3', { class: 'folio-title', text: c.name_cn }),
      isFilled(c.name_orig) ? h('p', { class: 'folio-orig', text: c.name_orig }) : null,
      isFilled(c.flavor) ? h('blockquote', { class: 'folio-epigraph', text: c.flavor }) : null,
      isFilled(c.meaning) ? h('p', { class: 'folio-meaning', text: c.meaning }) : null,
      chips.length
        ? h('dl', { class: 'folio-attrs' },
            chips.map(([k, v]) => h('div', { class: 'folio-attr' },
              h('dt', { text: k }),
              h('dd', { text: String(v) }),
            )),
          )
        : null,
      sourceText ? h('p', { class: 'folio-source', text: sourceText }) : null,
      plateFig,
    ),
  );
}

function buildMarginNoteSection(c) {
  const existing = getNote(c.id);
  const statusEl = h('span', {
    class: 'margin-status',
    id: 'marginNoteStatus',
    role: 'status',
    'aria-live': 'polite',
    text: existing ? '已保存至本地手札' : '尚未落笔',
  });
  const countEl = h('span', {
    class: 'margin-count',
    text: `${existing.length} / 2000`,
  });
  const previewEl = h('p', {
    class: 'margin-preview',
    id: 'marginNotePreview',
    hidden: !existing,
    text: existing,
  });

  const ta = h('textarea', {
    class: 'margin-input',
    id: 'marginNoteInput',
    rows: 4,
    maxlength: 2000,
    placeholder: '记下你的比较符号学观察、文献校勘或个人读后随笔（纯文本本地存储）…',
    'aria-label': `为「${c.name_cn}」撰写手札批注`,
    value: existing,
    onInput: () => {
      countEl.textContent = `${ta.value.length} / 2000`;
      statusEl.textContent = '有未保存的改动';
    },
  });

  const saveBtn = h('button', {
    class: 'btn primary',
    id: 'marginNoteSave',
    type: 'button',
    text: '保存批注',
    onClick: () => {
      const saved = setNote(c.id, ta.value);
      ta.value = saved;
      countEl.textContent = `${saved.length} / 2000`;
      previewEl.textContent = saved;
      previewEl.hidden = !saved;
      statusEl.textContent = saved ? '批注已保存 ✓' : '批注已清空';
      sfx.note();
      ctx.renderAll();
      toast(saved ? '手札批注已保存' : '已清除批注');
    },
  });

  const clearBtn = h('button', {
    class: 'btn',
    id: 'marginNoteClear',
    type: 'button',
    text: '清除',
    onClick: () => {
      deleteNote(c.id);
      ta.value = '';
      countEl.textContent = '0 / 2000';
      previewEl.textContent = '';
      previewEl.hidden = true;
      statusEl.textContent = '批注已清除';
      ctx.renderAll();
      toast('已清除该条批注');
    },
  });

  return h('section', { class: 'folio-section margin-section', 'aria-label': '手札批注' },
    h('div', { class: 'section-head' },
      h('h4', { class: 'section-title', text: '手札批注 · MARGINALIA' }),
      statusEl,
    ),
    previewEl,
    ta,
    h('div', { class: 'margin-bar' },
      countEl,
      h('div', { class: 'margin-btns' }, clearBtn, saveBtn),
    ),
  );
}

function buildResonanceSection(c) {
  const catalog = ctx.data && Array.isArray(ctx.data.cards) ? ctx.data.cards : [];
  const items = Resonance && typeof Resonance.findResonant === 'function'
    ? Resonance.findResonant(c, catalog, { limit: 3 })
    : [];
  if (!items.length) return null;

  return h('section', { class: 'folio-section resonance-section', id: 'resonanceSection', 'aria-label': '跨传统共鸣' },
    h('div', { class: 'section-head' },
      h('h4', { class: 'section-title', text: '跨传统共鸣 · CROSS-TRADITION RESONANCE' }),
      h('span', { class: 'section-sub', text: `异文化对照 · ${items.length} 版` }),
    ),
    h('div', { class: 'resonance-grid' },
      items.map(item => {
        const rc = item.card;
        const thumb = Face && typeof Face.faceElement === 'function'
          ? Face.faceElement(rc, { size: 96 })
          : h('div', { class: 'glyph glyph-text', text: rc.glyph || '' });
        return h('button', {
          class: 'resonance-card',
          type: 'button',
          dataset: { resonanceId: rc.id, resonanceTradition: rc.tradition || '' },
          onClick: () => {
            discoverCard(rc.id);
            sfx.flip();
            openCard(rc.id, { history: 'push', inPlace: true });
          },
        },
          h('span', { class: 'resonance-thumb', 'aria-hidden': 'true' }, thumb),
          h('span', { class: 'resonance-info' },
            h('span', { class: 'resonance-trad', text: `${rc.tradition} · ${rc.system}` }),
            h('strong', { class: 'resonance-name', text: rc.name_cn }),
            h('span', { class: 'resonance-reason', text: item.reason }),
          ),
        );
      }),
    ),
  );
}

export function openCard(id, opts = {}) {
  const c = pool.card(id);
  if (!c) return false;
  bindGlobalInspectorEvents();
  clearTimeout(copyResetTimer);

  // 打开研读窗即自动记入已启封手札
  if (opts.discover !== false && !ctx.save.cards[c.id]) {
    discoverCard(c.id);
    ctx.renderAll();
  }

  const navList = resolveNavList(c.id, opts);
  activeCardId = c.id;
  activeNavList = navList;

  const frag = document.createDocumentFragment();
  frag.appendChild(buildNavBar(c, navList));
  frag.appendChild(buildPlateSection(c));
  frag.appendChild(buildMarginNoteSection(c));
  const resEl = buildResonanceSection(c);
  if (resEl) frag.appendChild(resEl);

  const dlg = $('dialog');
  const titleText = `${c.tradition} · ${c.name_cn}`;
  const updateInPlace = Boolean(dlg && dlg.open && (opts.inPlace || (dlg.dataset && dlg.dataset.inspCard)));

  if (updateInPlace) {
    $('dialogTitle').textContent = titleText;
    $('dialogBody').replaceChildren(frag);
  } else {
    if (dlg && dlg.open) {
      if (ctx.closeCardSilently) ctx.closeCardSilently();
      else dlg.close();
    }
    openDialog(titleText, frag);
  }
  if (dlg && dlg.dataset) dlg.dataset.inspCard = c.id;
  if (ctx.onCardOpen) ctx.onCardOpen(c.id, opts);
  return true;
}
