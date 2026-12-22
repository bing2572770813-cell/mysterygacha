// 暗夜秘典手札（Prototype B）应用层测试：
// v1 -> v2 存档迁移、手札批注持久化与 XSS 免疫、案头展开与翻牌、跨传统共鸣、路由与安全头。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Resonance = require('../js/core/resonance.js');

const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);

/* ── 轻量浏览器 DOM 垫片 ── */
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
const fakeEl = (id = '', tagName = 'DIV') => {
  const listeners = new Map();
  const attrs = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tagName).toUpperCase(),
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    hidden: false,
    open: false,
    disabled: false,
    className: '',
    style: {},
    dataset: {},
    children: [],
    files: [],
    classList: makeClassList(),
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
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
      if (child && child.nodeType === 11 && Array.isArray(child.children)) {
        for (const sub of child.children) this.appendChild(sub);
        return child;
      }
      this.children.push(child);
      const reg = node => {
        if (!node || typeof node !== 'object') return;
        if (node.id) els.set(node.id, node);
        if (Array.isArray(node.children)) for (const c of node.children) reg(c);
      };
      reg(child);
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
      if (typeof this.onclick === 'function') this.onclick();
      this.dispatchEvent({ type: 'click' });
    },
    get childElementCount() { return this.children.length; },
  };
  return el;
};

const winListeners = new Map();
globalThis.window = globalThis;
globalThis.addEventListener = (ev, fn) => {
  if (!winListeners.has(ev)) winListeners.set(ev, []);
  winListeners.get(ev).push(fn);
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
  body: fakeEl('body', 'BODY'),
  createElement: tag => fakeEl('', tag),
  createTextNode: text => ({ nodeType: 3, textContent: String(text) }),
  createDocumentFragment: () => ({
    nodeType: 11,
    children: [],
    appendChild(child) {
      this.children.push(child);
      if (child && child.id) els.set(child.id, child);
      return child;
    },
  }),
  getElementById: id => (els.has(id) ? els.get(id) : (els.set(id, fakeEl(id)), els.get(id))),
  querySelectorAll: () => [],
};

window.MysticaPool = Pool;
window.MysticaResonance = Resonance;
window.MysticaCardBack = { cardBack: label => `<svg><text>${label}</text></svg>` };
require('../js/ui/face.js');

const { ctx, SAVE_VERSION, STORE } = await import('../js/app/ctx.js');
ctx.pool = pool;
ctx.data = data;
ctx.plates = {};

const S = await import('../js/app/store.js');
S.initSave();
const R = await import('../js/app/router.js');
const { openCard } = await import('../js/app/card.js');
const { dealSpread, flipSlot, revealAllSlots, summonCardToDesk, dstate } = await import('../js/app/views/desk.js');
const { renderBinder, bstate } = await import('../js/app/views/binder.js');
const { slimRuntimeManifests } = await import('../js/app/boot.js');
const { esc } = await import('../js/app/dom.js');

const sampleIdA = data.cards[0].id;
const sampleIdB = data.cards[1].id;

const reset = () => {
  store.clear();
  S.resetSave(S.freshSave());
};

test('v2 新档：无抽卡字段、自带 notes 映射与三牌默认模式', () => {
  reset();
  assert.equal(SAVE_VERSION, 2);
  assert.equal(ctx.save.v, 2);
  assert.deepEqual(ctx.save.cards, {});
  assert.deepEqual(ctx.save.notes, {});
  assert.deepEqual(ctx.save.fav, []);
  assert.equal(ctx.save.spreadMode, 'three');
  assert.equal('stardust' in ctx.save, false);
  assert.equal('pity' in ctx.save, false);
  assert.equal('quests' in ctx.save, false);
});

test('存档迁移 v1 -> v2：无损保留已收录卡牌与收藏，补齐 notes 并清理非法项', () => {
  reset();
  const legacyV1 = {
    v: 1,
    stardust: 980,
    exp: 420,
    pulls: 35,
    pity: { sr: 4, ssr: 12, ur: 20, urSeen: false },
    cards: { [sampleIdA]: 3, [sampleIdB]: 1, 'non-existent-card': 2, __proto__: 9 },
    fav: [sampleIdA, 'ghost-id'],
    sound: false,
    seenHint: true,
  };
  const migrated = S.migrate(legacyV1);
  assert.equal(migrated.v, 2);
  assert.deepEqual(migrated.cards, { [sampleIdA]: 3, [sampleIdB]: 1 });
  assert.deepEqual(migrated.fav, [sampleIdA]);
  assert.deepEqual(migrated.notes, {});
  assert.equal(migrated.sound, false);
  assert.equal(migrated.seenHint, true);
  assert.equal('stardust' in migrated, false);
  assert.equal('pity' in migrated, false);
});

test('importSave：导入 v1 旧档自动迁移为 v2 并拒绝未来 v3 存档', () => {
  reset();
  const ref = ctx.save;
  const v1Json = JSON.stringify({
    v: 1,
    stardust: 500,
    cards: { [sampleIdA]: 2 },
    fav: [sampleIdA],
  });
  S.importSave(v1Json);
  assert.equal(ctx.save, ref, '保持 ctx.save 对象引用不变');
  assert.equal(ctx.save.v, 2);
  assert.equal(ctx.save.cards[sampleIdA], 2);
  assert.deepEqual(ctx.save.notes, {});
  const persisted = JSON.parse(localStorage.getItem(STORE));
  assert.equal(persisted.v, 2);
  assert.equal(persisted.cards[sampleIdA], 2);

  assert.throws(() => S.importSave(JSON.stringify({ v: 3, cards: {} })), /版本过新/);
  assert.throws(() => S.importSave('{bad-json'), /无法解析/);
  assert.equal(ctx.save.cards[sampleIdA], 2, '导入失败不破坏现有手札');
});

test('手札批注 CRUD：写入、持久化、检索与清除', () => {
  reset();
  assert.equal(S.getNote(sampleIdA), '');
  const saved = S.setNote(sampleIdA, '  与古埃及圣书体存在日轮意象呼应  ');
  assert.equal(saved, '与古埃及圣书体存在日轮意象呼应');
  assert.equal(S.getNote(sampleIdA), '与古埃及圣书体存在日轮意象呼应');
  assert.ok(ctx.save.cards[sampleIdA] >= 1, '批注会自动记入已启封');
  assert.deepEqual(S.annotatedIds(), [sampleIdA]);

  const raw = JSON.parse(localStorage.getItem(STORE));
  assert.equal(raw.notes[sampleIdA], '与古埃及圣书体存在日轮意象呼应');

  assert.equal(S.deleteNote(sampleIdA), true);
  assert.equal(S.getNote(sampleIdA), '');
  assert.deepEqual(S.annotatedIds(), []);
});

test('XSS 免疫：恶意脚本批注与卡片渲染均不进入 innerHTML', () => {
  reset();
  const payload = '<img src=x onerror="window.__xss=1"><script>alert(1)</script>';
  S.setNote(sampleIdA, payload);
  openCard(sampleIdA, { history: 'none' });
  const body = document.getElementById('dialogBody');
  assert.equal(body.innerHTML, '', 'dialogBody 必须通过 DOM 节点构造，不使用 innerHTML');
  const input = document.getElementById('marginNoteInput');
  assert.equal(input.value, payload);
  const preview = document.getElementById('marginNotePreview');
  assert.equal(preview.textContent, payload);
});

test('案头展开：三牌/单版切换、翻牌收录与线索取至案头', () => {
  reset();
  dealSpread({ mode: 'three' });
  assert.equal(dstate.slots.length, 3);
  assert.equal(dstate.slots.every(s => !s.flipped), true);

  assert.equal(flipSlot(0), true);
  assert.equal(dstate.slots[0].flipped, true);
  assert.ok(ctx.save.cards[dstate.slots[0].id] >= 1);

  revealAllSlots();
  assert.equal(dstate.slots.every(s => s.flipped), true);

  assert.equal(summonCardToDesk(sampleIdB), true);
  assert.equal(dstate.slots.length, 1);
  assert.equal(dstate.slots[0].id, sampleIdB);
  assert.equal(dstate.slots[0].flipped, false);
});

test('索引与线索录：已批注筛选与线索过滤正确工作', () => {
  reset();
  S.discoverCard(sampleIdA);
  S.setNote(sampleIdA, '测试批注');
  bstate.tab = 'noted';
  renderBinder();
  const grid = document.getElementById('binderGrid');
  assert.equal(grid.children.length, 1);
  assert.equal(grid.children[0].dataset.card, sampleIdA);

  bstate.tab = 'clues';
  renderBinder();
  assert.ok(grid.children.length > 0);
  assert.equal(grid.children.some(el => el.dataset.card === sampleIdA), false, '已启封图版不出现在线索录');
});

test('路由解析：案头/索引视图、兼容别名、卡片深链与兜底', () => {
  assert.equal(R.resolveView('desk'), 'desk');
  assert.equal(R.resolveView('home'), 'desk');
  assert.equal(R.resolveView('index'), 'index');
  assert.equal(R.resolveView('binder'), 'index');
  assert.equal(R.resolveView('market'), null, '已移除市场路由');
  assert.equal(R.resolveView('trophy'), null, '已移除奖杯路由');

  const cardRoute = R.parseHash('#card/' + sampleIdA);
  assert.equal(cardRoute.kind, 'card');
  assert.equal(cardRoute.card, sampleIdA);
});

test('dom.esc 与 MysticaFace：转义危险字符并拦截不安全图片协议', () => {
  assert.equal(esc('<script>"&\''), '&lt;script&gt;&quot;&amp;&#39;');
  window.__cardArt = { 'xss-card': { file: 'javascript:alert(1)', thumb: 'javascript:alert(2)' } };
  const html = window.MysticaFace.face({ id: 'xss-card', name_cn: '<b>X</b>', glyph: '<svg>', rarity: 'N' });
  assert.equal(html.includes('javascript:'), false);
  assert.equal(html.includes('<svg>'), false);
  window.__cardArt = {};
});

test('boot.slimRuntimeManifests：解码紧凑清单 (_c: 1)', () => {
  window.__cardArt = { _c: 1, ids: [sampleIdA], noThumb: [], v2: [sampleIdA] };
  slimRuntimeManifests();
  assert.equal(window.__cardArt[sampleIdA].file, `img/cards/${sampleIdA}.webp`);
  assert.equal(window.__cardArt[sampleIdA].thumb, `img/thumbs/${sampleIdA}.webp`);
  assert.equal(window.__cardArt[sampleIdA].v, 2);
});

test('deploy/_headers：包含加固后的安全响应头与 CSP 指令', () => {
  const headers = readFileSync(new URL('../deploy/_headers', import.meta.url), 'utf8');
  assert.ok(headers.includes('Content-Security-Policy'));
  assert.ok(headers.includes('X-Content-Type-Options'));
});
