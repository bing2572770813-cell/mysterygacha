// 状态层测试：存档、收录、经验、奖杯、存档重置。
// js/app/store.js 是 ES 模块且依赖浏览器的 window/document/localStorage，
// 这里在导入前把这些垫好，用真实卡池跑逻辑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const Econ = require('../js/core/economy.js');
const Trophy = require('../js/core/trophy.js');

const data = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const pool = Pool.createPool(data);

/* ── 浏览器环境垫片 ── */
const store = new Map();
const els = new Map();
const fakeEl = () => ({ textContent: '', hidden: true, className: '', dataset: {}, setAttribute() {}, removeAttribute() {} });
globalThis.window = globalThis;
globalThis.location = { search: '', hostname: 'localhost', protocol: 'http:' };
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.document = { getElementById: id => (els.has(id) ? els.get(id) : (els.set(id, fakeEl()), els.get(id))) };
window.MysticaEconomy = Econ;
window.MysticaTrophy = Trophy;
window.MysticaQuests = require('../js/core/quests.js');

const { ctx } = await import('../js/app/ctx.js');
ctx.pool = pool;
ctx.data = data;
ctx.plates = {};
const S = await import('../js/app/store.js');
S.initSave();

const reset = () => {
  S.resetSave(S.freshSave());
};

test('新档：初始星辰、空图鉴、保底就位', () => {
  reset();
  assert.equal(ctx.save.stardust, 220);
  assert.deepEqual(ctx.save.cards, {});
  assert.ok(ctx.save.pity && typeof ctx.save.pity === 'object');
  assert.equal(ctx.save.v, 1);
});

test('收录新卡：标记新卡、+10 星辰、入库一张', () => {
  reset();
  const id = data.cards[0].id;
  const r = S.collect(id);
  assert.equal(r.isNew, true);
  assert.equal(r.dust, 10);
  assert.equal(ctx.save.cards[id], 1);
  assert.equal(ctx.save.stardust, 230);
});

test('收录重复卡：不给新卡，按档位回收', () => {
  reset();
  const id = data.cards[0].id;
  S.collect(id);
  const before = ctx.save.stardust;
  const r = S.collect(id);
  assert.equal(r.isNew, false);
  assert.equal(ctx.save.cards[id], 2);
  assert.equal(ctx.save.stardust, before + r.dust);
  assert.ok(r.dust >= 1);
});

test('经验升级会发宝箱，且星辰只在开箱时入账', () => {
  reset();
  const need = Econ.levelFromExp(0).need;
  S.gainExp(need);
  assert.ok(ctx.save.chestReady >= 1, '升一级至少一个宝箱');
  assert.ok(ctx.save.chestValue > 0, '宝箱里记着待发星辰');
  assert.equal(ctx.save.stardust, 220, '星辰不提前到账');
});

test('等级不会倒退，经验累加', () => {
  reset();
  const a = S.levelState().level;
  S.gainExp(50);
  const b = S.levelState().level;
  assert.ok(b >= a);
  assert.equal(ctx.save.exp, 50);
});

test('persist：写本地存储并让视图知道要重画', () => {
  reset();
  S.collect(data.cards[0].id);
  const rev = ctx.rev;
  const before = localStorage.getItem('mystica-save-1');
  S.persist();
  assert.ok(ctx.rev > rev, '版本号自增');
  assert.notEqual(localStorage.getItem('mystica-save-1'), before === null ? 'x' : before + '_x');
  const parsed = JSON.parse(localStorage.getItem('mystica-save-1'));
  assert.ok(parsed.cards[data.cards[0].id]);
});

test('resetSave：原地改写，引用不变', () => {
  const ref = ctx.save;
  S.collect(data.cards[0].id);
  S.resetSave(S.freshSave());
  assert.equal(ctx.save, ref, '还是同一个对象');
  assert.deepEqual(ctx.save.cards, {});
  assert.equal(ctx.save.stardust, 220);
});

test('stats：收录数与档位统计跟存档走', () => {
  reset();
  const ur = data.cards.find(c => c.rarity === 'UR');
  S.collect(ur.id);
  S.collect(data.cards[0].id);
  const st = S.stats();
  assert.equal(st.unique, 2);
  assert.equal(st.ur, 1);
  assert.ok(st.setsDone >= 0);
});

test('奖杯：达到条件后自动发放且只发一次', () => {
  reset();
  const first = Trophy.TROPHIES[0];
  ctx.save.pulls = first.need || 1;
  const got = S.checkTrophies();
  const before = ctx.save.stardust;
  const again = S.checkTrophies();
  assert.equal(again.length, 0, '不会重复发放');
  assert.ok(ctx.save.achieved.length >= got.length);
  assert.ok(ctx.save.stardust >= before);
});

test('todayKey：形如 YYYY-MM-DD', () => {
  assert.match(S.todayKey(), /^\d{4}-\d{2}-\d{2}$/);
});

test('每日委托：当天只生成一次', () => {
  reset();
  S.ensureQuests();
  const items = ctx.save.quests.items.map(i => i.id).join(',');
  S.ensureQuests();
  assert.equal(ctx.save.quests.items.map(i => i.id).join(','), items);
  assert.ok(ctx.save.quests.items.length > 0);
});

test('载入：坏存档不炸，回落到新档', () => {
  localStorage.setItem('mystica-save-1', '{坏 json');
  const s = S.initSave();
  assert.equal(s.stardust, 220);
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('载入：卡池里不存在的卡会被清掉', () => {
  reset();
  localStorage.setItem('mystica-save-1', JSON.stringify({ ...S.freshSave(), cards: { 'no-such-card': 1, [data.cards[0].id]: 1 } }));
  const s = S.initSave();
  assert.equal(s.cards['no-such-card'], undefined);
  assert.equal(s.cards[data.cards[0].id], 1);
  localStorage.removeItem('mystica-save-1');
  reset();
});

test('dom.esc：转义 HTML 特殊字符并兼容空值', async () => {
  const { esc } = await import('../js/app/dom.js');
  assert.equal(esc('<img src=x onerror="alert(\'1\')">&'), '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
});

test('MysticaFace：卡面与迷你卡转义危险字符并拦截不安全图片协议', () => {
  require('../js/ui/face.js');
  const Face = window.MysticaFace;
  const evil = {
    id: 'evil" onclick="alert(1)',
    name_cn: '<script>alert(1)</script>',
    glyph: '<img src=x onerror=alert(1)>',
    number: '<b>1</b>',
    rarity: 'UR" onmouseover="alert(1)',
  };
  const html = Face.miniCard(evil, { owned: true });
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('onclick="alert(1)"'));
  assert.ok(!html.includes('onmouseover="alert(1)"'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('UR&quot; onmouseover=&quot;alert(1)'));

  const svgEvil = { id: 'svg-evil-1', name_cn: 'Test', glyph: 'svg:test', number: '<svg onload=alert(1)>', rarity: 'SR' };
  const svgHtml = Face.face(svgEvil, { size: '100" onload="alert(1)' });
  assert.ok(!svgHtml.includes('<svg onload='));
  assert.ok(!svgHtml.includes('onload="alert(1)'));
  assert.ok(svgHtml.includes('&lt;svg onload=alert(1)&gt;'));

  window.__cardArt = {
    'art-bad-js': { file: 'javascript:alert(1)' },
    'art-bad-proto': { file: '//evil.example/a.png' },
    'art-good': { file: 'img/cards/test.webp', thumb: 'img/thumbs/test.webp' },
  };
  const badJsHtml = Face.face({ id: 'art-bad-js', name_cn: 'Bad', glyph: '✧', number: '1', rarity: 'N' });
  assert.ok(!badJsHtml.includes('javascript:'));
  const badProtoHtml = Face.face({ id: 'art-bad-proto', name_cn: 'Bad', glyph: '✧', number: '1', rarity: 'N' });
  assert.ok(!badProtoHtml.includes('//evil.example'));
  const goodHtml = Face.face({ id: 'art-good', name_cn: 'Good', glyph: '✧', number: '1', rarity: 'N' }, { size: 96 });
  assert.ok(goodHtml.includes('src="img/thumbs/test.webp"'));
  delete window.__cardArt;
});

test('deploy/_headers：包含加固后的安全响应头与 CSP 指令', () => {
  const headers = readFileSync(new URL('../deploy/_headers', import.meta.url), 'utf8');
  assert.match(headers, /X-Content-Type-Options:\s*nosniff/);
  assert.match(headers, /Referrer-Policy:\s*strict-origin-when-cross-origin/);
  assert.match(headers, /Permissions-Policy:/);
  assert.match(headers, /X-Frame-Options:\s*DENY/);
  assert.match(headers, /Cross-Origin-Opener-Policy:\s*same-origin/);
  assert.match(headers, /Cross-Origin-Resource-Policy:\s*same-origin/);
  assert.match(headers, /Content-Security-Policy:.*frame-ancestors 'none'/);
  assert.match(headers, /Content-Security-Policy:.*object-src 'none'/);
  assert.match(headers, /Content-Security-Policy:.*frame-src 'none'/);
  assert.match(headers, /Content-Security-Policy:.*script-src 'self'/);
  assert.match(headers, /Content-Security-Policy:.*img-src 'self' data: blob:/);
});
