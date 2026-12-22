/* 每日沉思引题（确定性按日生成）+ 静观抽阅面板（单张抽取 / 三牌展阅：过去·现在·未来）。
   严格遵循符号学史与比较图像学语境，无稀有度、无保底、无货币消耗。 */
import { ctx } from '../ctx.js';
import { $, h, clearEl, toast, announce } from '../dom.js';
import { renderPlateMedia } from '../plate.js';
import { todayKey, discoverCard, discoverMany, pinToCompare, setComparePair, persist } from '../store.js';

let drawerOpen = false;
let activeMode = 'spread'; // 'single' | 'spread'
let currentSingleId = null;
let currentSpreadIds = [];

function getCatalogApi() {
  return window.MysticaCatalog;
}

function syncDailyFromSave() {
  const today = todayKey();
  const daily = ctx.save && ctx.save.daily;
  if (daily && daily.date === today) {
    if (!currentSingleId && daily.singleId) currentSingleId = daily.singleId;
    if (!currentSpreadIds.length && Array.isArray(daily.spreadIds) && daily.spreadIds.length) {
      currentSpreadIds = [...daily.spreadIds];
    }
  }
}

export function performSingleDraw(rng = Math.random) {
  const picked = ctx.catalog.drawSingle(rng, { exclude: currentSingleId ? [currentSingleId] : [] });
  if (!picked) return null;
  currentSingleId = picked.id;
  activeMode = 'single';
  drawerOpen = true;
  const today = todayKey();
  ctx.save.daily = {
    date: today,
    singleId: picked.id,
    spreadIds: ctx.save.daily && ctx.save.daily.date === today ? ctx.save.daily.spreadIds : [],
  };
  const isNew = discoverCard(picked.id, { silent: true });
  persist();
  ctx.renderAll();
  toast(isNew ? `静观抽取并解锁：${picked.catNo} ${picked.name_cn}` : `静观抽取：${picked.catNo} ${picked.name_cn}`);
  announce(`已抽取 ${picked.catNo} ${picked.name_cn}`);
  return picked;
}

export function performSpreadDraw(rng = Math.random) {
  const spread = ctx.catalog.drawSpread(rng);
  if (!spread.length) return [];
  currentSpreadIds = spread.map(s => s.card.id);
  activeMode = 'spread';
  drawerOpen = true;
  const today = todayKey();
  ctx.save.daily = {
    date: today,
    singleId: ctx.save.daily && ctx.save.daily.date === today ? ctx.save.daily.singleId : null,
    spreadIds: [...currentSpreadIds],
  };
  const newly = discoverMany(currentSpreadIds);
  toast(newly > 0 ? `三牌展阅完成，新解锁 ${newly} 张图版` : '三牌展阅已更新');
  announce('三牌展阅已完成：过去、现在、未来');
  return spread;
}

export function toggleSpreadDrawer(force) {
  drawerOpen = force === undefined ? !drawerOpen : Boolean(force);
  renderDaily();
}

export function renderDaily() {
  const banner = $('dailyBanner');
  const drawer = $('ritualDrawer');
  if (!banner || !drawer || !ctx.catalog) return;

  syncDailyFromSave();
  const CatalogApi = getCatalogApi();
  const today = todayKey();
  const prompt = CatalogApi.getDailyPrompt(today);

  clearEl(banner);
  banner.appendChild(
    h('div', { class: 'daily-inner' },
      h('div', { class: 'daily-copy' },
        h('div', { class: 'daily-kicker' },
          h('span', { class: 'mono-code' }, today),
          h('span', { class: 'kicker-sep', 'aria-hidden': 'true' }, '·'),
          h('span', { class: 'kicker-label' }, '每日沉思引题'),
          h('button', {
            class: 'motif-chip motif-chip-sm',
            type: 'button',
            title: '按今日主题母题筛选目录',
            onclick: () => ctx.applyMotifFilter(prompt.motif),
          }, `母题：${prompt.motifLabel}`),
        ),
        h('h2', { class: 'daily-title' }, prompt.title),
        h('p', { class: 'daily-question' }, prompt.question),
      ),
      h('div', { class: 'daily-controls' },
        h('button', {
          id: 'btnDrawSingle',
          class: 'btn btn-accent',
          type: 'button',
          onclick: () => performSingleDraw(),
        }, '单张静观抽取'),
        h('button', {
          id: 'btnDrawSpread',
          class: 'btn btn-vermilion',
          type: 'button',
          onclick: () => performSpreadDraw(),
        }, '三牌展阅（过去/现在/未来）'),
        (currentSingleId || currentSpreadIds.length)
          ? h('button', {
            id: 'btnToggleDrawer',
            class: 'btn btn-outline',
            type: 'button',
            'aria-expanded': String(drawerOpen),
            onclick: () => toggleSpreadDrawer(),
          }, drawerOpen ? '收起展阅台' : '展开今日展阅')
          : null,
      ),
    ),
  );

  clearEl(drawer);
  drawer.hidden = !drawerOpen;
  if (!drawerOpen) return;

  const header = h('div', { class: 'drawer-head' },
    h('div', { class: 'drawer-tabs', role: 'tablist', 'aria-label': '静观展阅模式' },
      h('button', {
        class: `drawer-tab${activeMode === 'single' ? ' is-active' : ''}`,
        type: 'button',
        role: 'tab',
        'aria-selected': String(activeMode === 'single'),
        onclick: () => {
          activeMode = 'single';
          if (!currentSingleId) performSingleDraw();
          else renderDaily();
        },
      }, '单张静观'),
      h('button', {
        class: `drawer-tab${activeMode === 'spread' ? ' is-active' : ''}`,
        type: 'button',
        role: 'tab',
        'aria-selected': String(activeMode === 'spread'),
        onclick: () => {
          activeMode = 'spread';
          if (!currentSpreadIds.length) performSpreadDraw();
          else renderDaily();
        },
      }, '三牌展阅（过去 · 现在 · 未来）'),
    ),
    h('div', { class: 'drawer-head-actions' },
      h('button', {
        class: 'btn btn-tiny btn-outline',
        type: 'button',
        onclick: () => (activeMode === 'single' ? performSingleDraw() : performSpreadDraw()),
      }, activeMode === 'single' ? '另抽一张' : '重新展阅三牌'),
      h('button', {
        id: 'btnCloseDrawer',
        class: 'btn btn-tiny',
        type: 'button',
        onclick: () => toggleSpreadDrawer(false),
      }, '收起 ×'),
    ),
  );

  const body = h('div', { class: 'drawer-body' });

  if (activeMode === 'single') {
    const card = currentSingleId ? ctx.catalog.byId.get(currentSingleId) : null;
    if (card) {
      body.appendChild(
        h('article', { class: 'single-draw-card', dataset: { card: card.id } },
          renderPlateMedia(card, { variant: 'full', eager: true, className: 'plate-media single-draw-plate' }),
          h('div', { class: 'single-draw-info' },
            h('div', { class: 'card-meta-line' },
              h('span', { class: 'mono-code' }, card.catNo),
              h('span', { class: 'tradition-pill' }, card.tradition),
              h('span', { class: 'muted' }, card.system),
            ),
            h('h3', { class: 'single-draw-title' },
              card.name_cn,
              card.name_orig && card.name_orig !== '—' ? h('small', { class: 'orig-inline' }, ` ${card.name_orig}`) : null,
            ),
            h('p', { class: 'single-draw-meaning' }, card.meaning),
            card.flavor ? h('p', { class: 'single-draw-flavor' }, `「${card.flavor}」`) : null,
            h('div', { class: 'motif-tags' },
              card.motifLabels.map(lbl => h('span', { class: 'motif-tag-static' }, lbl)),
            ),
            h('div', { class: 'card-btn-row' },
              h('button', {
                class: 'btn btn-tiny btn-accent',
                type: 'button',
                onclick: () => ctx.openCard(card.id),
              }, '研读完整档案'),
              h('button', {
                class: 'btn btn-tiny btn-outline',
                type: 'button',
                onclick: () => {
                  pinToCompare(card.id);
                  toast(`已钉入对照台：${card.name_cn}`);
                  ctx.navigate('compare');
                },
              }, '钉入双版对照台'),
            ),
          ),
        ),
      );
    }
  } else {
    const roles = CatalogApi.SPREAD_ROLES;
    const cards = currentSpreadIds.map(id => ctx.catalog.byId.get(id)).filter(Boolean);
    const grid = h('div', { class: 'spread-grid' },
      cards.map((card, i) => {
        const role = roles[i] || { key: 'slot', label: `第 ${i + 1} 席`, hint: '' };
        return h('article', { class: 'spread-card', dataset: { card: card.id, role: role.key } },
          h('header', { class: 'spread-card-head' },
            h('span', { class: 'spread-role' }, role.label),
            h('span', { class: 'mono-code' }, card.catNo),
          ),
          h('p', { class: 'spread-role-hint' }, role.hint),
          renderPlateMedia(card, { variant: 'full', eager: true, className: 'plate-media spread-plate' }),
          h('div', { class: 'spread-card-body' },
            h('h3', { class: 'spread-card-title' }, card.name_cn),
            h('p', { class: 'spread-card-sub' }, `${card.tradition} · ${card.system}`),
            h('p', { class: 'spread-card-excerpt' }, card.meaning),
            h('div', { class: 'card-btn-row' },
              h('button', {
                class: 'btn btn-tiny btn-accent',
                type: 'button',
                onclick: () => ctx.openCard(card.id),
              }, '查阅详签'),
              h('button', {
                class: 'btn btn-tiny btn-outline',
                type: 'button',
                onclick: () => {
                  pinToCompare(card.id);
                  toast(`已钉入对照台：${card.name_cn}`);
                },
              }, '钉入对照'),
            ),
          ),
        );
      }),
    );
    body.appendChild(grid);
    if (cards.length >= 2) {
      body.appendChild(
        h('div', { class: 'spread-footer' },
          h('span', { class: 'muted' }, '注：三牌展阅仅供比较图像学与个人沉思参照，不作占卜或功效断言。'),
          h('button', {
            class: 'btn btn-tiny btn-vermilion',
            type: 'button',
            onclick: () => {
              setComparePair(cards[0].id, cards[2] ? cards[2].id : cards[1].id);
              ctx.navigate('compare');
            },
          }, '将「过去 × 未来」送入双版对照台 →'),
        ),
      );
    }
  }

  drawer.appendChild(h('div', { class: 'drawer-frame' }, header, body));
}
