// 交互边界：连点、弹层里的快捷键、结果层收尾，检查状态是否一致、有没有报错。
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request as httpRequest } from 'node:http';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const PORT = 8861;
const exe = [process.env.MYSTICA_CHROME,
  join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'),
  '/usr/bin/google-chrome', '/usr/bin/chromium']
  .filter(Boolean).find(p => existsSync(p));
if (!exe) { console.log('没有浏览器，跳过交互边界自检'); process.exit(0); }
const { chromium } = await import('playwright-core');

const base = `http://127.0.0.1:${PORT}`;
const waitHttp = () => new Promise((resolve, reject) => {
  let n = 0;
  const tick = () => {
    const req = httpRequest(base + '/index.html', { timeout: 2000 }, r => { r.resume(); resolve(); });
    req.on('error', () => (++n > 40 ? reject(new Error('server timeout')) : setTimeout(tick, 120)));
    req.end();
  };
  tick();
});
const server = spawn(process.env.MYSTICA_PY || 'python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: join(ROOT, 'dist'), stdio: 'ignore' });
await waitHttp();

const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage({ viewport: { width: 430, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`); };
const state = () => page.evaluate(() => {
  const s = window.__mystica.save();
  return { pulls: s.pulls, fav: s.fav.length, stardust: s.stardust };
});

await page.goto(base + '/index.html', { waitUntil: 'load' });
await page.waitForFunction(() => window.__mystica, null, { timeout: 20000 });

/* 1. 连点卡包：只应该出一次 */
{
  const before = await state();
  await Promise.all([page.click('#pouch'), page.click('#pouch'), page.click('#pouch')]);
  await page.waitForTimeout(1200);
  const after = await state();
  check('连点三次只抽一次', after.pulls - before.pulls === 1, `pulls ${before.pulls} → ${after.pulls}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1800);
  await page.keyboard.press('Escape');
}

/* 2. 卡片对话框里按空格：不该抽卡，也不该悄悄改收藏 */
{
  await page.click('.dock-btn[data-view="binder"]');
  await page.waitForTimeout(500);
  await page.locator('#binderGrid [data-card]').first().click();
  await page.waitForSelector('#dialog[open]');
  const before = await state();
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  const after = await state();
  check('对话框里按空格不抽卡、不改收藏', after.pulls === before.pulls && after.fav === before.fav,
    `pulls ${before.pulls}→${after.pulls}，收藏 ${before.fav}→${after.fav}`);
  await page.evaluate(() => document.getElementById('dialog').close());
}

/* 3. 演出中按 Esc：应当先跳过演出并把结果亮出来，而不是被演出结束再弹回来 */
{
  const p2 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs2 = [];
  p2.on('pageerror', e => errs2.push(String(e)));
  await p2.goto(base + '/index.html?act=ur', { waitUntil: 'load' });   // 强制 UR 演出（本地钩子）
  await p2.waitForFunction(() => window.__mystica, null, { timeout: 20000 });
  await p2.waitForTimeout(300);
  const cutinShown = await p2.evaluate(() => !document.getElementById('cutin').hidden);
  await p2.keyboard.press('Escape');
  await p2.waitForTimeout(900);
  const afterSkip = await p2.evaluate(() => ({
    hidden: document.getElementById('resultOverlay').hidden,
    name: document.querySelector('#resultBody .card-name')?.textContent || '',
  }));
  await p2.keyboard.press('Escape');
  await p2.waitForTimeout(300);
  const closed = await p2.evaluate(() => document.getElementById('resultOverlay').hidden);
  check('演出中按 Esc 先跳过演出', cutinShown && afterSkip.hidden === false && !!afterSkip.name,
    `cutin ${cutinShown}，结果 ${afterSkip.name || '无'}`);
  check('再按一次才关掉结果层', closed === true && errs2.length === 0, `关闭 ${closed}，错误 ${errs2.length}`);
  await p2.close();
}

/* 4. 十连开着时按 Esc 关闭，且不重复计数 */
{
  await page.evaluate(() => { document.getElementById('resultOverlay').hidden = true; });
  await page.click('.dock-btn[data-view="archive"]');
  await page.click('#drawTen');
  await page.waitForSelector('#tenOverlay:not([hidden])');
  const before = await page.evaluate(() => window.__mystica.save().pulls);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const after = await page.evaluate(() => ({
    pulls: window.__mystica.save().pulls,
    hidden: document.getElementById('tenOverlay').hidden,
  }));
  check('十连按 Esc 关闭且计数不变', after.hidden === true && after.pulls === before, JSON.stringify(after));
}

/* 7. 没有 Service Worker（老浏览器 / 策略禁用）：照常玩 */
{
  const p5 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs5 = [];
  p5.on('pageerror', e => errs5.push(String(e)));
  await p5.addInitScript(() => {
    /* 老浏览器里根本没有 ServiceWorkerContainer：直接删掉原型上的访问器，
       'serviceWorker' in navigator 才会真的是 false */
    delete Navigator.prototype.serviceWorker;
  });
  await p5.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await p5.waitForFunction(() => window.__mystica, null, { timeout: 20000 });
  const before = await p5.evaluate(() => window.__mystica.save().pulls);
  await p5.click('#pouch');
  await p5.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 }).catch(() => {});
  const after = await p5.evaluate(() => ({
    pulls: window.__mystica.save().pulls,
    banner: [...document.querySelectorAll('body > pre')].some(p => p.textContent.includes('加载失败')),
    failShown: !document.getElementById('loadFail').hidden,
  }));
  check('没有 Service Worker 时照常能玩', after.pulls === before + 1 && !after.banner && !after.failShown && errs5.length === 0,
    `pulls ${before}→${after.pulls}，错误横幅 ${after.banner}，错误 ${errs5.length}`);
  await p5.close();
}

/* 8. SW 注册被拒：不该影响启动 */
{
  const p6 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs6 = [];
  p6.on('pageerror', e => errs6.push(String(e)));
  await p6.addInitScript(() => {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.register = () => Promise.reject(new Error('blocked by policy'));
    }
  });
  await p6.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await p6.waitForFunction(() => window.__mystica, null, { timeout: 20000 });
  await p6.waitForTimeout(500);
  const ok = await p6.evaluate(() => ({
    booted: !!window.__mystica,
    pool: document.getElementById('poolCount').textContent,
  }));
  check('SW 注册失败不影响启动', ok.booted && ok.pool === '800' && errs6.length === 0,
    `pool ${ok.pool}，错误 ${errs6.length}`);
  await p6.close();
}

check('全程没有报错', errors.length === 0, errors.slice(0, 2).join(' | '));

/* 5. 浏览器禁用存储（Safari 无痕、隐私拦截）：应当照常能玩，只是不落盘 */
{
  const p3 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs3 = [];
  p3.on('pageerror', e => errs3.push(String(e)));
  await p3.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('storage disabled', 'SecurityError'); },
    });
  });
  await p3.goto(base + '/index.html', { waitUntil: 'load' });
  await p3.waitForFunction(() => window.__mystica, null, { timeout: 20000 });
  const before = await p3.evaluate(() => window.__mystica.save().pulls);
  await p3.click('#pouch');
  await p3.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 }).catch(() => {});
  const after = await p3.evaluate(() => ({
    pulls: window.__mystica.save().pulls,
    name: document.querySelector('#resultBody .card-name')?.textContent || '',
  }));
  check('禁用存储时仍能启动并抽卡', after.pulls === before + 1 && !!after.name && errs3.length === 0,
    `pulls ${before}→${after.pulls}，卡 ${after.name || '无'}，错误 ${errs3.length}`);
  await p3.close();
}

/* 6. 存储写满（QuotaExceededError）：不该影响继续玩 */
{
  const p4 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs4 = [];
  p4.on('pageerror', e => errs4.push(String(e)));
  await p4.addInitScript(() => {
    const real = window.localStorage;
    const proxy = {
      getItem: k => real.getItem(k),
      removeItem: k => real.removeItem(k),
      clear: () => real.clear(),
      key: i => real.key(i),
      get length() { return real.length; },
      setItem() { throw new DOMException('quota', 'QuotaExceededError'); },
    };
    Object.defineProperty(window, 'localStorage', { configurable: true, get: () => proxy });
  });
  await p4.goto(base + '/index.html', { waitUntil: 'load' });
  await p4.waitForFunction(() => window.__mystica, null, { timeout: 20000 });
  const before = await p4.evaluate(() => window.__mystica.save().pulls);
  await p4.click('#pouch');
  await p4.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 }).catch(() => {});
  const after = await p4.evaluate(() => window.__mystica.save().pulls);
  check('存储写满时仍能继续抽卡', after === before + 1 && errs4.length === 0,
    `pulls ${before}→${after}，错误 ${errs4.length}`);
  await p4.close();
}

await browser.close();
server.kill();
const failed = results.filter(x => !x).length;
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
