/* 本地开发与自动化自检钩子：仅在 localhost / 127.0.0.1 / file: 且携带 ?smoke= 或 ?act= 时按需载入，
   不随首屏冷启动下发。 */
import { ctx, STORE } from './ctx.js';
import { $ } from './dom.js';
import { persist, collect, questTrack, levelState } from './store.js';
import { applyDraw, drawAndShow, tenPull, showResult, tearAndDraw, rng } from './pull.js';
import { go } from './router.js';
import { renderHome } from './views/home.js';
import { ensureFace, ensureRevealLib } from './lazy-lib.js';

const Econ = window.MysticaEconomy;
const pool = ctx.pool;
const data = ctx.data;

function runSmokeMode(sp) {
  const mode = sp.get('smoke');
  if (mode === 'phone') { // 仅为无头截图：让内容与固定层宽度等于截图宽度
    document.body.style.width = (innerWidth - 62) + 'px';
    const st = document.createElement('style');
    st.textContent = '.overlay,.dock{width:calc(100vw - 62px)!important}.wallet-mini{right:78px!important}.toast{left:calc(50% - 31px)!important}.view{animation:none!important}';
    document.head.appendChild(st);
    return false;
  }
  if (mode === 'audit') {
    const w = Number(sp.get('w') || 360);
    document.body.style.width = w + 'px';
    document.documentElement.style.overflowX = 'hidden';
    setTimeout(() => {
      const over = [...document.querySelectorAll('body *')]
        .filter(e => e.getBoundingClientRect().right > w + 1 && getComputedStyle(e).position !== 'fixed')
        .slice(0, 6)
        .map(e => (e.id || e.className || e.tagName).toString().slice(0, 24) + '@' + Math.round(e.getBoundingClientRect().right));
      document.title = 'W' + w + ' B' + Math.round(document.body.scrollWidth) + ' >> ' + (over.join(' | ') || 'clean');
    }, 600);
    return true;
  }
  if (mode === 'measure') {
    setTimeout(() => {
      const over = [...document.querySelectorAll('body *')]
        .filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 8)
        .map(e => (e.id || e.className || e.tagName) + '@' + Math.round(e.getBoundingClientRect().right));
      document.title = 'W' + innerWidth + ' S' + document.documentElement.scrollWidth + ' >> ' + over.join(' | ');
    }, 300);
    return true;
  }
  return false;
}

async function runPerfProbe() {
  const [{ bstate, fillFilters, renderBinder }, { openCard }] = await Promise.all([
    import('./views/binder.js'),
    import('./card.js'),
    ensureRevealLib(),
  ]);
  const Face = window.MysticaFace;
  fillFilters();
  const out = {};
  const nav = performance.getEntriesByType('navigation')[0] || {};
  out.dcl = Math.round(nav.domContentLoadedEventEnd || 0);
  out.load = Math.round(nav.loadEventEnd || 0);
  out.ttfb = Math.round(nav.responseStart || 0);
  /* 启动分段：game.js 与 boot 打的 mark 相邻相减 */
  const marks = performance.getEntriesByType('mark')
    .filter(m => m.name.startsWith('mystica:'))
    .map(m => [m.name.slice(8), Math.round(m.startTime)]);
  const phase = {};
  let prev = 0;
  for (const [k, v] of marks) { phase[k] = v - prev; prev = v; }
  out.phase = phase;
  bstate.tab = 'all'; bstate.tier = ''; bstate.volume = ''; bstate.sort = ''; bstate.page = 0;
  const measure = fn => { const t = performance.now(); fn(); return Math.round(performance.now() - t); };
  out.binder = measure(() => renderBinder());
  out.binder3 = measure(() => { for (let i = 0; i < 3; i++) renderBinder(); });
  out.card20 = measure(() => { for (let i = 0; i < 20; i++) openCard(data.cards[i].id); });
  const dlg = $('dialog');
  if (dlg && dlg.open) dlg.close();
  out.result = measure(() => showResult({ id: data.cards[0].id, isNew: true, dust: 0, tier: 1 }));
  out.sortBinder = measure(() => { bstate.sort = 'score-desc'; renderBinder(); });
  bstate.sort = '';
  out.ten = measure(() => { tenPull(0); if ($('tenOverlay')) $('tenOverlay').hidden = true; });
  out.tenApply = measure(() => applyDraw('base', 10));
  out.persist1 = measure(() => persist());
  out.home1 = measure(() => renderHome());
  out.binder1 = measure(() => renderBinder());
  out.grid10 = measure(() => {
    const list = data.cards.slice(0, 10).map(c => Face.miniCard(c, { owned: true }));
    if ($('tenGrid')) $('tenGrid').innerHTML = list.join('');
  });
  out.viewSwitch5 = measure(() => { for (let i = 0; i < 5; i++) { go('binder'); go('home'); } });
  document.title = 'PERF ' + JSON.stringify(out);
  if (typeof fetch === 'function') {
    fetch('/perf', { method: 'POST', body: JSON.stringify(out) }).catch(() => {});
  }
}

const DEV_ACTIONS = {
  draw: () => drawAndShow('base', 0),
  perf: () => runPerfProbe(),
  view: sp => go(sp.get('v') || 'binder'),
  card: sp => {
    const want = sp.get('set') || 'set-egypt';
    const wantId = sp.get('id');
    const c = wantId ? data.cards.find(x => x.id === wantId) : data.cards.find(x => x.set === want);
    if (c) import('./card.js').then(({ openCard }) => openCard(c.id)).catch(() => {});
    document.title = 'CARD ' + (c ? c.name_cn : 'none');
  },
  tear: () => tearAndDraw(),
  ten: () => tenPull(0),
  ur: () => ensureRevealLib().then(() => showResult({ id: 'alch-stone', isNew: true, dust: 0, tier: 4 })),
  glyphs: () => ensureFace().then(() => {
    const Face = window.MysticaFace;
    const seen = new Set();
    const picks = [];
    for (const c of data.cards) { if (!seen.has(c.system)) { seen.add(c.system); picks.push(c); } }
    const box = document.createElement('div');
    box.id = 'glyphSheet';
    box.style.cssText = 'position:fixed;inset:0;z-index:99;background:#f7f5ef;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:10px;overflow:auto';
    box.innerHTML = picks.map(c => `<div style="text-align:center;font-size:10px;color:#6b6058">${Face.face(c, { size: 96 })}<div>${c.system}</div></div>`).join('');
    document.body.appendChild(box);
  }),
  data: () => {
    const btn = $('openData');
    if (btn) btn.click();
    document.title = 'DATA ' + ($('saveBox') ? $('saveBox').value.length : -1) + ' chars';
  },
  buy: () => {
    go('market');
    setTimeout(() => {
      const btn = $('shop')?.querySelector('[data-buy="set:set-runes"]');
      const set = pool.set('set-runes');
      const before = ctx.save.stardust;
      if (btn) btn.click();
      document.title = `BUY before=${before} after=${ctx.save.stardust} ids=${set ? set.ids.length : -1} pulled=${ctx.save.pulls}`;
    }, 150);
  },
  export: () => {
    let raw = null;
    try { raw = localStorage.getItem(STORE); } catch {}
    let unique = 0;
    try {
      const parsed = raw ? JSON.parse(raw) : null;
      unique = parsed && parsed.cards ? Object.keys(parsed.cards).length : 0;
    } catch {}
    document.title = 'SAVE ' + (raw ? raw.length : 0) + 'B u=' + unique;
  },
  flow: () => {
    drawAndShow('base', 0);
    setTimeout(() => {
      if ($('resultOverlay')) $('resultOverlay').hidden = true;
      tenPull(Econ.TEN_PULL_COST);
      setTimeout(() => {
        const s = ctx.save;
        document.title = 'FLOW u=' + Object.keys(s.cards).length + ' d=' + s.stardust + ' lv=' + levelState().level + ' pulls=' + s.pulls;
      }, 300);
    }, 400);
  },
  help: () => import('./views/settings.js').then(m => m.openHelp()).catch(() => {}),
  history: () => import('./views/history.js').then(m => m.openHistory()).catch(() => {}),
  details: sp => import('./pack-details.js').then(m => m.openPackDetails(sp.get('kind') || 'base', { tab: sp.get('tab') || 'odds' })).catch(() => {}),
  binder: sp => import('./views/binder.js').then(({ bstate }) => { if (sp.get('sort')) bstate.sort = sp.get('sort'); go('binder'); }),
  'binder-sys': () => import('./views/binder.js').then(({ bstate, renderBinder }) => { go('binder'); bstate.tab = 'sys'; renderBinder(); }),
  archive: () => go('archive'),
  quests: () => {
    for (let i = 0; i < 5; i++) {
      const id = pool.draw('base', Econ.levelOdds(1), 0, rng);
      const t = pool.tierIndex(id);
      collect(id);
      questTrack('draw');
      if (t === 4) questTrack('ur');
    }
    go('archive');
    document.title = 'QUESTS ' + ctx.save.quests.items.map(i => i.id + ':' + i.progress).join(',');
  },
  trophy: () => go('trophy'),
  market: () => go('market'),
  astrolabe: () => go('astrolabe'),
};

export function runDevHooks(sp) {
  if (runSmokeMode(sp)) return;
  const act = sp.get('act');
  const handler = act ? DEV_ACTIONS[act] : null;
  if (handler) setTimeout(() => handler(sp), 200);
}
