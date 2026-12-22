// Prototype C（博物学田野档案）应用与迁移单测：
// 覆盖 800 卡分面检索、线索签解锁、每日沉思引题与三牌展阅、双版对照、v1 → v2 存档迁移、路由及零 XSS 静态审计。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Prng = require('../js/core/prng.js');
const Catalog = require('../js/core/catalog.js');

const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);
const catalog = Catalog.buildCatalog(data.cards);

/* ── 最小浏览器 DOM 垫片 ── */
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
const fakeEl = (id = '', tag = 'div') => {
  const listeners = new Map();
  const attrs = new Map();
  const el = {
    id,
    tagName: tag.toUpperCase(),
    textContent: '',
    value: '',
    hidden: false,
    open: false,
    className: '',
    style: {},
    dataset: {},
    children: [],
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
  };
  return el;
};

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
  createElement: tag => fakeEl('', tag),
  createTextNode: text => ({ nodeType: 3, textContent: String(text) }),
  createDocumentFragment: () => fakeEl('', 'fragment'),
  getElementById: id => (els.has(id) ? els.get(id) : (els.set(id, fakeEl(id)), els.get(id))),
  querySelectorAll: () => [],
};

window.MysticaPool = Pool;
window.MysticaPrng = Prng;
window.MysticaCatalog = Catalog;

const { ctx, SAVE_VERSION } = await import('../js/app/ctx.js');
ctx.pool = pool;
ctx.catalog = catalog;
ctx.data = data;

const S = await import('../js/app/store.js');
S.initSave();
const R = await import('../js/app/router.js');
const { openCardDetail } = await import('../js/app/views/detail.js');
const { safeImgUrl, resolveArtUrl } = await import('../js/app/plate.js');
const { h } = await import('../js/app/dom.js');

const reset = () => {
  S.resetSave(S.freshSave());
};

test('Catalog：800 张档案编号完整且具备 19 个传统与多维母题分面', () => {
  assert.equal(catalog.size, 800);
  assert.equal(catalog.entries[0].catNo, 'CAT.001');
  assert.equal(catalog.entries[799].catNo, 'CAT.800');
  assert.ok(catalog.facets.traditions.length >= 15);
  assert.ok(catalog.facets.motifs.length >= 8);
  for (const e of catalog.entries) {
    assert.ok(e.motifs.length >= 1, `${e.id} 至少应归入一个母题`);
  }
});

test('Catalog：实时多维分面检索（关键词 / 传统 / 母题 / 建档状态）', () => {
  const id0 = catalog.entries[0].id;
  const discovered = { [id0]: 1 };

  const all = catalog.search({ discovered });
  assert.equal(all.length, 800);

  const byCatNo = catalog.search({ query: 'CAT.001', discovered });
  assert.equal(byCatNo.length, 1);
  assert.equal(byCatNo[0].id, id0);

  const byTrad = catalog.search({ tradition: '北欧', discovered });
  assert.ok(byTrad.length > 0 && byTrad.every(e => e.tradition === '北欧'));

  const byMotif = catalog.search({ motif: 'celestial', discovered });
  assert.ok(byMotif.length > 0 && byMotif.every(e => e.motifs.includes('celestial')));

  const onlyDisc = catalog.search({ status: 'discovered', discovered });
  assert.deepEqual(onlyDisc.map(e => e.id), [id0]);

  const onlyClue = catalog.search({ status: 'clue', discovered });
  assert.equal(onlyClue.length, 799);
});

test('Catalog：每日沉思引题按日期确定性生成，三牌展阅返回 3 张互异图版', () => {
  const p1 = Catalog.getDailyPrompt('2026-12-22');
  const p2 = Catalog.getDailyPrompt('2026-12-22');
  const p3 = Catalog.getDailyPrompt('2026-12-23');
  assert.deepEqual(p1, p2);
  assert.ok(p1.title && p1.question && p1.motifLabel);
  assert.notEqual(p1.date, p3.date);

  const spread = catalog.drawSpread(Prng.rngFrom(20261222));
  assert.equal(spread.length, 3);
  const ids = new Set(spread.map(s => s.card.id));
  assert.equal(ids.size, 3);
  assert.deepEqual(spread.map(s => s.role.key), ['past', 'present', 'future']);
});

test('Catalog：双版对照分析与随机跨传统配对', () => {
  const pair = catalog.pickCrossTraditionPair(Prng.rngFrom(42));
  assert.equal(pair.length, 2);
  assert.notEqual(pair[0], pair[1]);
  const a = catalog.byId.get(pair[0]);
  const b = catalog.byId.get(pair[1]);
  assert.notEqual(a.tradition, b.tradition, '随机跨传统对照应来自不同文化传统');

  const cmp = catalog.compare(pair[0], pair[1]);
  assert.ok(cmp);
  assert.equal(cmp.sameTradition, false);
  assert.ok(cmp.rows.length >= 8);
  assert.ok(typeof cmp.sharedSummary === 'string' && cmp.sharedSummary.length > 0);
});

test('Store：v2 新档不含任何抽卡经济字段', () => {
  reset();
  assert.equal(SAVE_VERSION, 2);
  assert.equal(ctx.save.v, 2);
  assert.deepEqual(ctx.save.discovered, {});
  assert.deepEqual(ctx.save.bookmarks, []);
  assert.deepEqual(ctx.save.compare, [null, null]);
  assert.equal('stardust' in ctx.save, false);
  assert.equal('pity' in ctx.save, false);
  assert.equal('exp' in ctx.save, false);
  assert.equal('achieved' in ctx.save, false);
  assert.equal('quests' in ctx.save, false);
});

test('Store：v1 → v2 存档无缝迁移，完整保留已发现卡片与收藏并丢弃旧版抽卡字段', () => {
  const id0 = data.cards[0].id;
  const id1 = data.cards[10].id;
  const v1Save = {
    v: 1,
    stardust: 980,
    exp: 420,
    pulls: 35,
    cards: { [id0]: 3, [id1]: 1, 'obsolete-card-id': 2 },
    fav: [id0, 'obsolete-card-id', id0],
    pity: { sr: 4, ssr: 12, ur: 12, urSeen: true },
    achieved: ['first'],
    quests: { date: '2026-12-22', items: [] },
    sound: false,
  };
  const snapshot = JSON.stringify(v1Save);
  const migrated = S.migrate(v1Save);

  assert.equal(JSON.stringify(v1Save), snapshot, '迁移不得修改原入参');
  assert.equal(migrated.v, 2);
  assert.deepEqual(migrated.discovered, { [id0]: 3, [id1]: 1 });
  assert.deepEqual(migrated.bookmarks, [id0]);
  assert.equal(migrated.sound, false);
  assert.equal('stardust' in migrated, false);
  assert.equal('pity' in migrated, false);
  assert.equal('cards' in migrated, false);
});

test('Store：localStorage 载入旧版 v1 存档时自动升级落盘为 v2', () => {
  const id0 = data.cards[0].id;
  const id1 = data.cards[25].id;
  localStorage.setItem('mystica-save-1', JSON.stringify({
    v: 1,
    stardust: 500,
    cards: { [id0]: 2, [id1]: 1 },
    fav: [id1],
  }));
  const loaded = S.initSave();
  assert.equal(loaded.v, 2);
  assert.deepEqual(loaded.discovered, { [id0]: 2, [id1]: 1 });
  assert.deepEqual(loaded.bookmarks, [id1]);

  const persisted = JSON.parse(localStorage.getItem('mystica-save-1'));
  assert.equal(persisted.v, 2);
  assert.deepEqual(persisted.discovered, { [id0]: 2, [id1]: 1 });
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('Store：v0 无版本号存档升级链（v0 → v1 → v2）与 importSave 校验', () => {
  reset();
  const id0 = data.cards[0].id;
  S.importSave(JSON.stringify({ cards: { [id0]: 4 }, fav: [id0] }));
  assert.equal(ctx.save.v, 2);
  assert.deepEqual(ctx.save.discovered, { [id0]: 4 });
  assert.deepEqual(ctx.save.bookmarks, [id0]);

  assert.throws(() => S.importSave(JSON.stringify({ v: 99 })), /存档版本过新（v99）/);
  assert.throws(() => S.importSave('{bad json'), /无法解析 JSON/);
  assert.equal(ctx.save.discovered[id0], 4, '导入失败不得破坏当前存档');
  reset();
});

test('Store：线索签解锁、摘录与双版对照槽位操作', () => {
  reset();
  const id0 = data.cards[0].id;
  const id1 = data.cards[50].id;

  assert.equal(S.isDiscovered(id0), false);
  assert.equal(S.discoverCard(id0, { silent: true }), true);
  assert.equal(S.isDiscovered(id0), true);

  assert.equal(S.toggleBookmark(id0), true);
  assert.deepEqual(ctx.save.bookmarks, [id0]);
  assert.equal(S.toggleBookmark(id0), false);
  assert.deepEqual(ctx.save.bookmarks, []);

  S.pinToCompare(id0, 0);
  S.pinToCompare(id1, 1);
  assert.deepEqual(ctx.save.compare, [id0, id1]);
  assert.equal(S.isDiscovered(id1), true, '钉入对照台应自动解锁图版');

  S.swapCompare();
  assert.deepEqual(ctx.save.compare, [id1, id0]);
  reset();
});

test('Router：支持 #catalog、#compare、#card/<id> 与旧别名回落', () => {
  reset();
  const sampleId = data.cards[0].id;
  assert.equal(R.parseHash('').view, 'catalog');
  assert.equal(R.parseHash('#binder').view, 'catalog');
  assert.equal(R.parseHash('#compare').view, 'compare');
  assert.equal(R.parseHash('#card/' + sampleId).kind, 'card');
  assert.equal(R.parseHash('#no-such-view').kind, 'fallback');

  histLog.length = 0;
  location.hash = '#catalog';
  R.initRouter();
  assert.equal(ctx.view, 'catalog');

  R.go('compare');
  assert.equal(ctx.view, 'compare');
  assert.equal(location.hash, '#compare');

  assert.equal(openCardDetail(sampleId), true);
  assert.equal(S.isDiscovered(sampleId), true, '打开线索签详签应自动解锁');
  assert.equal(document.getElementById('dialog').open, true);

  location.hash = '#compare';
  emitWindow('popstate');
  assert.equal(document.getElementById('dialog').open, false);
  reset();
});

test('安全防线：零 innerHTML / outerHTML / insertAdjacentHTML 源码审计', () => {
  const roots = [
    new URL('../js/app', import.meta.url).pathname,
    new URL('../js/core/catalog.js', import.meta.url).pathname,
    new URL('../js/game.js', import.meta.url).pathname,
  ];
  const files = [];
  const walk = p => {
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const name of readdirSync(p)) walk(join(p, name));
    } else if (p.endsWith('.js')) {
      files.push(p);
    }
  };
  for (const r of roots) walk(r);
  assert.ok(files.length >= 10);

  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!/\.\s*(?:innerHTML|outerHTML)\b/.test(src), `${f} 不得使用 innerHTML/outerHTML`);
    assert.ok(!/\binsertAdjacentHTML\s*\(/.test(src), `${f} 不得使用 insertAdjacentHTML`);
  }
});

test('Plate & DOM：拦截不安全图片协议并保留 ?v=2 查询参数', () => {
  assert.equal(safeImgUrl('javascript:alert(1)'), '');
  assert.equal(safeImgUrl('//evil.example/x.png'), '');
  assert.equal(safeImgUrl('img/cards/rune-fehu.webp'), 'img/cards/rune-fehu.webp');

  window.__cardArt = {
    'art-v2': { file: 'img/cards/art-v2.webp', thumb: 'img/thumbs/art-v2.webp', v: 2 },
  };
  assert.equal(resolveArtUrl('art-v2', 'thumb'), 'img/thumbs/art-v2.webp?v=2');
  assert.equal(resolveArtUrl('art-v2', 'full'), 'img/cards/art-v2.webp?v=2');
  delete window.__cardArt;

  const node = h('div', { class: 'test' }, '<script>alert(1)</script>');
  assert.equal(node.children[0].textContent, '<script>alert(1)</script>');
});

test('boot.slimRuntimeManifests：解码紧凑清单 (_c: 1) 并兼容对象清单', async () => {
  const { slimRuntimeManifests } = await import('../js/app/boot.js');
  window.__cardArt = { _c: 1, ids: ['a', 'b'], noThumb: ['b'], v2: ['b'] };
  slimRuntimeManifests();
  assert.deepEqual(window.__cardArt.a, { file: 'img/cards/a.webp', thumb: 'img/thumbs/a.webp', v: undefined });
  assert.deepEqual(window.__cardArt.b, { file: 'img/cards/b.webp', thumb: '', v: 2 });
  delete window.__cardArt;
});

test('deploy/_headers：包含加固后的安全响应头与 CSP 指令', () => {
  const headers = readFileSync(new URL('../deploy/_headers', import.meta.url), 'utf8');
  assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
  assert.match(headers, /X-Frame-Options:\s*DENY/);
  assert.match(headers, /Content-Security-Policy:.*script-src 'self'/);
});
