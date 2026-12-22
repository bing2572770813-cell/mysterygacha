/* 档案详签弹窗：展示完整图版、馆藏编号、多维元数据、符号学释义、文献出处与跨传统同母题关联。
   打开未建档的线索签时自动解锁入档。全部采用零 innerHTML 安全 DOM 构建。 */
import { ctx } from '../ctx.js';
import { h, openDialog, closeDialog, toast, announce } from '../dom.js';
import { renderPlateMedia } from '../plate.js';
import { isDiscovered, discoverCard, toggleBookmark, pinToCompare } from '../store.js';

function metaRow(label, value) {
  return h('div', { class: 'detail-meta-item' },
    h('dt', null, label),
    h('dd', null, value && value !== '—' ? value : '—'),
  );
}

export function openCardDetail(id, { syncHistory = true } = {}) {
  const entry = ctx.catalog && ctx.catalog.byId.get(id);
  if (!entry) return false;

  const wasDiscovered = isDiscovered(id);
  if (!wasDiscovered) {
    discoverCard(id, { silent: false });
    toast(`已解锁档案：${entry.catNo} ${entry.name_cn}`);
    announce(`已解锁并打开档案 ${entry.catNo} ${entry.name_cn}`);
  }

  const bookmarked = (ctx.save.bookmarks || []).includes(id);
  const [slotA, slotB] = ctx.save.compare || [null, null];
  const inSlotA = slotA === id;
  const inSlotB = slotB === id;

  const bmBtn = h('button', {
    class: `btn btn-outline${bookmarked ? ' is-active' : ''}`,
    type: 'button',
    'aria-pressed': String(bookmarked),
    onclick: () => {
      const on = toggleBookmark(id);
      bmBtn.classList.toggle('is-active', on);
      bmBtn.setAttribute('aria-pressed', String(on));
      bmBtn.textContent = on ? '已摘录' : '摘录档案';
      toast(on ? `已摘录「${entry.name_cn}」` : `已取消摘录「${entry.name_cn}」`);
    },
  }, bookmarked ? '已摘录' : '摘录档案');

  const pinABtn = h('button', {
    class: `btn btn-accent${inSlotA ? ' is-active' : ''}`,
    type: 'button',
    onclick: () => {
      pinToCompare(id, 0);
      toast(`已钉入对照台 A 栏：${entry.name_cn}`);
      closeDialog();
      ctx.navigate('compare');
    },
  }, inSlotA ? '已在对照 A 栏' : '钉入对照 A 栏');

  const pinBBtn = h('button', {
    class: `btn btn-vermilion${inSlotB ? ' is-active' : ''}`,
    type: 'button',
    onclick: () => {
      pinToCompare(id, 1);
      toast(`已钉入对照台 B 栏：${entry.name_cn}`);
      closeDialog();
      ctx.navigate('compare');
    },
  }, inSlotB ? '已在对照 B 栏' : '钉入对照 B 栏');

  const motifRow = h('div', { class: 'motif-tags' },
    entry.motifs.map((mId, idx) => h('button', {
      class: 'motif-chip',
      type: 'button',
      onclick: () => {
        closeDialog();
        ctx.applyMotifFilter(mId);
      },
    }, entry.motifLabels[idx])),
  );

  const related = ctx.catalog.relatedByMotif(id, 4);
  const relatedBlock = related.length
    ? h('section', { class: 'detail-related' },
      h('h3', { class: 'detail-sec-title' }, '跨传统同母题参照'),
      h('div', { class: 'related-list' },
        related.map(rel => h('div', { class: 'related-item' },
          h('div', { class: 'related-info' },
            h('span', { class: 'mono-code' }, rel.catNo),
            h('strong', null, isDiscovered(rel.id) ? rel.name_cn : '未建档线索签'),
            h('span', { class: 'muted' }, `${rel.tradition} · ${rel.system}`),
          ),
          h('div', { class: 'related-actions' },
            h('button', {
              class: 'btn btn-tiny',
              type: 'button',
              onclick: () => openCardDetail(rel.id),
            }, isDiscovered(rel.id) ? '查阅' : '解锁'),
            h('button', {
              class: 'btn btn-tiny btn-outline',
              type: 'button',
              onclick: () => {
                pinToCompare(id, 0);
                pinToCompare(rel.id, 1);
                closeDialog();
                ctx.navigate('compare');
              },
            }, '双版对照'),
          ),
        )),
      ),
    )
    : null;

  const content = h('div', { class: 'detail-sheet' },
    h('div', { class: 'detail-top' },
      h('div', { class: 'detail-plate-col' },
        renderPlateMedia(entry, { variant: 'full', eager: true, className: 'plate-media detail-plate' }),
        h('div', { class: 'detail-cat-strip' },
          h('span', { class: 'mono-code' }, entry.catNo),
          h('span', { class: 'stamp-badge' }, wasDiscovered ? '已建档图版' : '新解锁建档'),
        ),
      ),
      h('div', { class: 'detail-body-col' },
        h('div', { class: 'detail-heading' },
          h('h3', { class: 'detail-name' }, entry.name_cn),
          entry.name_orig && entry.name_orig !== '—'
            ? h('p', { class: 'detail-orig' }, entry.name_orig)
            : null,
        ),
        motifRow,
        h('dl', { class: 'detail-meta-grid' },
          metaRow('文化传统', entry.tradition),
          metaRow('所属体系', entry.system),
          metaRow('时代源流', entry.era),
          metaRow('元素归类', entry.element),
          metaRow('星体对应', entry.planet),
          metaRow('金属对应', entry.metal),
          metaRow('色彩象征', entry.color),
          metaRow('方位指向', entry.direction),
        ),
        h('div', { class: 'detail-notes' },
          h('h4', { class: 'detail-sec-title' }, '符号学释义'),
          h('p', { class: 'detail-meaning' }, entry.meaning),
          entry.flavor ? h('blockquote', { class: 'detail-flavor' }, entry.flavor) : null,
          h('p', { class: 'detail-source' },
            h('span', { class: 'source-label' }, '文献出处：'),
            entry.source,
          ),
        ),
        h('div', { class: 'detail-actions' }, bmBtn, pinABtn, pinBBtn),
      ),
    ),
    relatedBlock,
  );

  openDialog(`${entry.catNo} · ${entry.name_cn}`, content);
  if (syncHistory && typeof history !== 'undefined' && typeof history.replaceState === 'function') {
    const hash = '#card/' + encodeURIComponent(id);
    if (location.hash !== hash) {
      history.pushState({ view: ctx.view, card: id }, '', hash);
    }
  }
  return true;
}
