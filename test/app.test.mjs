// 静谧圣物匣应用层测试：v2 存档、v1 -> v2 无损迁移、三室路由、安全 DOM（零 XSS）与线索典藏筛选。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Reliquary = require('../js/core/reliquary.js');

const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);
const catalog = Reliquary.buildCatalog(data.cards);

/* ── 最小化浏览器 DOM 垫片 ── */
const store = new Map();
const els = new Map();
const makeClassList = () => {
  const set = new Set();
  return {
    contains: k => set.has(k),
    add: k => set.add(k),
    remove: k => set.delete(k),
    toggle: (k, force) => {
      const on = force === undefined ? !set.has(k) : !!force;
      if (on) set.add(k); else set.delete(k);
      return on;
    },
  };
};
const fakeEl = (tag = 'div', id = '') => {
  const listeners = new Map();
  const attrs = new Map();
  let ownText = '';
  const el = {
    tagName: String(tag).toUpperCase(),
    id,
    get textContent() {
      if (this.children.length) return this.children.map(c => c.textContent || '').join('');
      return ownText;
    },
    set textContent(v) {
      ownText = String(v ?? '');
      this.children = [];
    },
    value: '',
    hidden: false,
    disabled: false,
    open: false,
    className: '',
    style: {},
    dataset: {},
    children: [],
    files: [],
    classList: makeClassList(),
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type || ev) || []) fn(ev);
    },
    appendChild(child) {
      this.children.push(child);
      if (child && child.id) els.set(child.id, child);
      return child;
    },
    append(...nodes) {
      for (const n of nodes) this.appendChild(n);
    },
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    },
    showModal() { el.open = true; },
    close() {
      if (!el.open) return;
      el.open = false;
      el.dispatchEvent({ type: 'close' });
    },
    click() {
      this.clicked = true;
      el.dispatchEvent({ type: 'click', target: el });
    },
    get firstChild() { return this.children[0] || null; },
    removeChild(ch) {
      const i = this.children.indexOf(ch);
      if (i >= 0) this.children.splice(i, 1);
    },
    get childElementCount() { return this.children.length; },
  };
  return el;
};

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  let out = node.textContent || '';
  for (const ch of node.children || []) out += ' ' + collectText(ch);
  return out;
}

function findAll(node, pred, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (pred(node)) acc.push(node);
  for (const ch of node.children || []) findAll(ch, pred, acc);
  return acc;
}

const winListeners = new Map();
globalThis.window = globalThis;
globalThis.addEventListener = (ev, fn) => {
  if (!winListeners.has(ev)) winListeners.set(ev, []);
  winListeners.get(ev).push(fn);
};
const emitWindow = (type, event = {}) => {
  for (const fn of winListeners.get(type) || []) fn({ type, ...event });
};
globalThis.location = { pathname: '/index.html', search: '', hash: '', hostname: 'localhost', protocol: 'http:' };
const histLog = [];
globalThis.history = {
  state: null,
  pushState(state, _title, url) {
    this.state = state;
    const i = String(url || '').indexOf('#');
    globalThis.location.hash = i >= 0 ? String(url).slice(i) : '';
    histLog.push({ op: 'push', hash: globalThis.location.hash, state });
  },
  replaceState(state, _title, url) {
    this.state = state;
    const i = String(url || '').indexOf('#');
    globalThis.location.hash = i >= 0 ? String(url).slice(i) : '';
    histLog.push({ op: 'replace', hash: globalThis.location.hash, state });
  },
};
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.document = {
  body: fakeEl('body', 'body'),
  createElement: tag => fakeEl(tag),
  createTextNode: text => ({ nodeType: 3, textContent: String(text), children: [] }),
  getElementById: id => (els.has(id) ? els.get(id) : (els.set(id, fakeEl('div', id)), els.get(id))),
  querySelectorAll: () => [],
};

window.MysticaPool = Pool;
window.MysticaReliquary = Reliquary;

const { ctx, SAVE_VERSION } = await import('../js/app/ctx.js');
ctx.pool = pool;
ctx.data = data;
ctx.catalog = catalog;
ctx.plates = {};

const S = await import('../js/app/store.js');
S.initSave();
const R = await import('../js/app/router.js');
const { openCard } = await import('../js/app/card.js');
const { h, esc, safeImgUrl } = await import('../js/app/dom.js');
const Archive = await import('../js/app/views/clueArchive.js');
const Spread = await import('../js/app/views/spread.js');

const sampleCardId = data.cards[0].id;
const secondCardId = data.cards[1].id;

const reset = () => {
  S.resetSave(S.freshSave());
};

test('新档：v2 圣物匣结构干净，无旧版货币/保底/奖杯字段', () => {
  reset();
  assert.equal(ctx.save.v, SAVE_VERSION);
  assert.equal(ctx.save.v, 2);
  assert.deepEqual(ctx.save.discovered, {});
  assert.deepEqual(ctx.save.fav, []);
  assert.deepEqual(ctx.save.history, []);
  assert.deepEqual(ctx.save.spreads, []);
  assert.equal(ctx.save.sound, true);
  assert.equal('stardust' in ctx.save, false);
  assert.equal('pity' in ctx.save, false);
  assert.equal('quests' in ctx.save, false);
  assert.equal('achieved' in ctx.save, false);
});

test('v1 -> v2 无损迁移：保留已发现卡牌 ID、计数、收藏与音效偏好，并生成记录', () => {
  const v1 = {
    v: 1,
    stardust: 980,
    exp: 350,
    pulls: 24,
    cards: { [sampleCardId]: 3, [secondCardId]: 1, 'removed-ghost-id': 4 },
    fav: [sampleCardId, 'removed-ghost-id', sampleCardId],
    pity: { sr: 4, ssr: 12, ur: 12, urSeen: true },
    achieved: ['first'],
    sound: false,
  };
  const snapshot = JSON.stringify(v1);
  const migrated = S.migrate(v1);
  assert.equal(JSON.stringify(v1), snapshot, '迁移不改写原入参');
  assert.equal(migrated.v, 2);
  assert.deepEqual(migrated.discovered, { [sampleCardId]: 3, [secondCardId]: 1 });
  assert.deepEqual(migrated.fav, [sampleCardId]);
  assert.equal(migrated.sound, false);
  assert.equal(migrated.history.length, 2);
  assert.equal('stardust' in migrated, false);
  assert.equal('pity' in migrated, false);
});

test('载入 localStorage 中的旧版 v1 存档自动迁移为 v2 并写回存储', () => {
  localStorage.setItem('mystica-save-1', JSON.stringify({
    v: 1,
    stardust: 500,
    cards: { [sampleCardId]: 2 },
    fav: [sampleCardId],
    sound: false,
  }));
  const loaded = S.initSave();
  assert.equal(loaded.v, 2);
  assert.deepEqual(loaded.discovered, { [sampleCardId]: 2 });
  assert.deepEqual(loaded.fav, [sampleCardId]);
  assert.equal(loaded.sound, false);
  const persisted = JSON.parse(localStorage.getItem('mystica-save-1'));
  assert.equal(persisted.v, 2);
  assert.deepEqual(persisted.discovered, { [sampleCardId]: 2 });
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('migrate：无版本号 v0 存档经 v0 -> v1 -> v2 迁移并清理非法字段', () => {
  const legacy = {
    cards: { [sampleCardId]: 2.8, 'no-such': 5, [secondCardId]: 0 },
    fav: [sampleCardId, 123, 'bad'],
    sound: 'loud',
  };
  const out = S.migrate(legacy);
  assert.equal(out.v, 2);
  assert.deepEqual(out.discovered, { [sampleCardId]: 2 });
  assert.deepEqual(out.fav, [sampleCardId]);
  assert.equal(out.sound, true);
});

test('migrate：非严格模式下损坏输入安全回落新档；未来版本抛明确错误', () => {
  for (const bad of [null, undefined, 42, 'corrupt', [], { v: -1 }, { v: 'v2' }]) {
    const out = S.migrate(bad);
    assert.equal(out.v, 2);
    assert.deepEqual(out.discovered, {});
  }
  assert.throws(() => S.migrate({ v: 99 }), /存档版本过新（v99）/);
});

test('importSave：支持 v1 与 v2 导出导入往返，并拒绝未来版本与坏 JSON', () => {
  reset();
  const ref = ctx.save;
  S.recordDiscovery(sampleCardId, 'single');
  S.toggleFav(sampleCardId);
  const exported = JSON.stringify(ctx.save);

  reset();
  assert.deepEqual(ctx.save.discovered, {});
  const imported = S.importSave(exported);
  assert.equal(imported, ref, '原地写入，对象引用不变');
  assert.equal(ctx.save.discovered[sampleCardId], 1);
  assert.deepEqual(ctx.save.fav, [sampleCardId]);

  // 直接导入旧版 v1 备份
  S.importSave(JSON.stringify({ v: 1, cards: { [secondCardId]: 4 }, fav: [secondCardId] }));
  assert.equal(ctx.save.v, 2);
  assert.deepEqual(ctx.save.discovered, { [secondCardId]: 4 });
  assert.deepEqual(ctx.save.fav, [secondCardId]);

  assert.throws(() => S.importSave('{bad json'), /无法解析 JSON/);
  assert.throws(() => S.importSave(JSON.stringify({ v: 99 })), /存档版本过新/);
  assert.equal(ctx.save.discovered[secondCardId], 4, '导入失败时不破坏当前存档');
  reset();
});

test('三室路由：顶层视图、旧版别名、卡片深链与前进后退同步', () => {
  assert.deepEqual(R.parseHash(''), { kind: 'view', view: 'sanctuary', card: null, canonical: '', valid: true });
  assert.deepEqual(R.parseHash('#sanctuary'), { kind: 'view', view: 'sanctuary', card: null, canonical: '#sanctuary', valid: true });
  assert.deepEqual(R.parseHash('#spread'), { kind: 'view', view: 'spread', card: null, canonical: '#spread', valid: true });
  assert.deepEqual(R.parseHash('#archive'), { kind: 'view', view: 'archive', card: null, canonical: '#archive', valid: true });
  assert.deepEqual(R.parseHash('#home'), { kind: 'view', view: 'sanctuary', card: null, canonical: '#sanctuary', valid: true });
  assert.deepEqual(R.parseHash('#binder'), { kind: 'view', view: 'archive', card: null, canonical: '#archive', valid: true });
  assert.deepEqual(R.parseHash('#main'), { kind: 'anchor', anchor: 'main', view: null, card: null, canonical: '#main', valid: true });
  assert.equal(R.parseHash('#card/' + sampleCardId).kind, 'card');
  assert.equal(R.parseHash('#market').kind, 'fallback');
  assert.equal(R.parseHash('#card/no-such-card').kind, 'fallback');

  reset();
  histLog.length = 0;
  location.hash = '#spread';
  R.initRouter();
  assert.equal(ctx.view, 'spread');
  R.go('archive');
  assert.equal(ctx.view, 'archive');
  assert.equal(location.hash, '#archive');

  assert.equal(openCard(sampleCardId), true);
  assert.equal(document.getElementById('dialog').open, true);
  assert.equal(location.hash, '#card/' + sampleCardId);

  location.hash = '#archive';
  emitWindow('popstate', { state: { view: 'archive', card: null } });
  assert.equal(document.getElementById('dialog').open, false);
  assert.equal(ctx.view, 'archive');
});

test('三牌占阵：逐枚启封与全部启封后记录发现并呈现结构映照', () => {
  reset();
  const dealt = Spread.dealNewSpread({ silent: true });
  assert.equal(dealt.length, 3);
  assert.deepEqual(Spread.getSpreadState().revealed, [false, false, false]);
  assert.equal(els.get('spreadSynthesis').hidden, true);

  Spread.revealSlot(0);
  assert.equal(S.isDiscovered(dealt[0].id), true);
  assert.equal(els.get('spreadSynthesis').hidden, true);

  Spread.revealAllSlots();
  assert.deepEqual(Spread.getSpreadState().revealed, [true, true, true]);
  assert.equal(S.isDiscovered(dealt[1].id), true);
  assert.equal(S.isDiscovered(dealt[2].id), true);
  assert.equal(els.get('spreadSynthesis').hidden, false);
  assert.match(collectText(els.get('spreadSynthesis')), /三牌结构映照/);
  assert.equal(ctx.save.spreads.length, 1);
  reset();
});

test('线索典藏：未遇逢呈线索笺、遇逢后亮起为图版，支持状态筛选', () => {
  reset();
  S.recordDiscovery(sampleCardId, 'single');
  Archive.archiveState.filter = 'all';
  Archive.archiveState.tradition = '';
  Archive.archiveState.query = '';
  Archive.archiveState.page = 0;
  Archive.renderClueArchive();

  const allNodes = findAll(els.get('archiveGroups'), n => n.dataset && (n.dataset.state === 'discovered' || n.dataset.state === 'clue'));
  assert.equal(allNodes.length, 60, '首屏分页 60 条');
  assert.equal(allNodes.filter(n => n.dataset.state === 'discovered').length, 1);
  assert.equal(allNodes.filter(n => n.dataset.state === 'clue').length, 59);

  Archive.archiveState.filter = 'discovered';
  Archive.renderClueArchive();
  const discNodes = findAll(els.get('archiveGroups'), n => n.dataset && n.dataset.state === 'discovered');
  assert.equal(discNodes.length, 1);
  assert.equal(discNodes[0].dataset.card, sampleCardId);

  Archive.archiveState.filter = 'all';
  reset();
});

test('安全 DOM 与图片 URL 校验：拒绝危险协议并纯文本转义', () => {
  assert.equal(esc('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(safeImgUrl('javascript:alert(1)'), '');
  assert.equal(safeImgUrl('//evil.example/a.webp'), '');
  assert.equal(safeImgUrl('img/cards/rune-fehu.webp'), 'img/cards/rune-fehu.webp');
  const node = h('p', null, '<script>alert(1)</script>');
  assert.equal(node.children[0].textContent, '<script>alert(1)</script>');
});

test('设置：弱化动效从 localStorage 恢复并在切换时持久化', async () => {
  localStorage.setItem('mystica-reduce-motion', '1');
  const Settings = await import('../js/app/views/settings.js');
  assert.equal(document.body.classList.contains('reduce-motion'), true);
  Settings.openSettings();
  const btn = els.get('setMotion');
  assert.equal(btn.textContent, '开');
  btn.click();
  assert.equal(document.body.classList.contains('reduce-motion'), false);
  assert.equal(localStorage.getItem('mystica-reduce-motion'), '0');
  localStorage.removeItem('mystica-reduce-motion');
});

test('boot.slimRuntimeManifests：解码紧凑清单 (_c: 1) 并兼容开发态对象清单', async () => {
  const { slimRuntimeManifests } = await import('../js/app/boot.js');
  window.__cardArt = { _c: 1, ids: ['a', 'b', 'c'], noThumb: ['b'], v2: ['b', 'c'] };
  slimRuntimeManifests();
  assert.deepEqual(window.__cardArt.a, { file: 'img/cards/a.webp', thumb: 'img/thumbs/a.webp', v: undefined });
  assert.deepEqual(window.__cardArt.b, { file: 'img/cards/b.webp', thumb: '', v: 2 });
  assert.deepEqual(window.__cardArt.c, { file: 'img/cards/c.webp', thumb: 'img/thumbs/c.webp', v: 2 });
  delete window.__cardArt;
});
