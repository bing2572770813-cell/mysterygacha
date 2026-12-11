// 离线与二次访问自检：Service Worker 接管后，刷新走缓存，断网也能打开。
// 需要 playwright-core + 本机 chromium；缺浏览器就跳过。
// 用法：node tools/check-offline.mjs
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request as httpRequest } from 'node:http';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const DIST = join(ROOT, 'dist');
const PORT = 8891;

const CANDIDATES = [
  process.env.MYSTICA_CHROME,
  join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'),
  join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1243/chrome-win64/chrome.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const exe = CANDIDATES.find(p => existsSync(p));
if (!exe) { console.log('没有可用的浏览器，跳过离线自检'); process.exit(0); }

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.log('没有 playwright-core，跳过离线自检'); process.exit(0); }

if (!existsSync(DIST)) { console.error('没有 dist/，先跑 node tools/build-site.mjs'); process.exit(1); }

const waitHttp = base => new Promise((resolve, reject) => {
  let n = 0;
  const tick = () => {
    const req = httpRequest(base + '/index.html', { timeout: 2000 }, res => { res.resume(); resolve(true); });
    req.on('error', () => (++n > 40 ? reject(new Error('server timeout')) : setTimeout(tick, 120)));
    req.end();
  };
  tick();
});

const base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.env.MYSTICA_PY || 'python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: DIST, stdio: 'ignore' });
await waitHttp(base);

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`);
};

const browser = await chromium.launch({ executablePath: exe, headless: true });
const context = await browser.newContext({ viewport: { width: 430, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(String(e)));

try {
  // 第一次：注册 SW
  await page.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mystica, null, { timeout: 15000 });
  const reg = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const r = await navigator.serviceWorker.ready;
    return r.active ? 'active' : 'pending';
  });
  check('Service Worker 已激活', reg === 'active', reg);

  // 第二次：刷新，应当由 SW 接管
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__mystica, null, { timeout: 15000 });
  await page.waitForTimeout(800);
  const stats = await page.evaluate(() => {
    const res = performance.getEntriesByType('resource');
    const cached = res.filter(r => r.transferSize === 0 && r.decodedBodySize > 0).length;
    return {
      controlled: !!navigator.serviceWorker.controller,
      total: res.length,
      cached,
      pool: document.getElementById('poolCount').textContent,
    };
  });
  check('刷新后页面由 SW 控制', stats.controlled === true);
  check('静态资源命中缓存', stats.cached > 0, `${stats.cached}/${stats.total} 个请求来自缓存`);

  /* 失败响应不能进缓存：请求一张不存在的缩略图（404）、一张正常的（200），
     看缓存里是否只留下后者。用页面里的 fetch 走 SW，不依赖路由拦截。 */
  const cached = await page.evaluate(async () => {
    const name = (await caches.keys())[0];
    const c = await caches.open(name);
    const missing = '/img/thumbs/__nope__.webp';
    const real = '/img/thumbs/tarot-01.webp';
    const miss = await fetch(missing);
    const good = await fetch(real);
    await new Promise(r => setTimeout(r, 400));
    return {
      missStatus: miss.status, missCached: !!(await c.match(missing)),
      realStatus: good.status, realCached: !!(await c.match(real)),
    };
  }).catch(e => ({ err: e.message }));
  check('非成功响应不进缓存', cached.missCached === false, `状态 ${cached.missStatus}，缓存 ${cached.missCached}`);
  check('正常响应进了缓存', cached.realCached === true, `状态 ${cached.realStatus}，缓存 ${cached.realCached}`);

  // 第三次：断网刷新，仍应打开
  await context.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  const offline = await page.evaluate(async () => {
    try {
      window.__mystica = null;
      await new Promise(r => setTimeout(r, 10));
      return { title: document.title, pool: document.getElementById('poolCount').textContent };
    } catch (e) { return { err: String(e) }; }
  }).catch(e => ({ err: e.message }));
  await page.waitForTimeout(2500);
  const offlinePool = await page.evaluate(() => document.getElementById('poolCount').textContent).catch(() => '—');
  const offlineBooted = await page.evaluate(() => !!window.__mystica).catch(() => false);
  check('断网也能打开页面', offlinePool === '800' || offlineBooted, `poolCount=${offlinePool} boot=${offlineBooted}`);
  await context.setOffline(false);

  check('运行期没有报错', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('流程跑通', false, e.message);
} finally {
  await browser.close();
  server.kill();
}

const failed = results.filter(r => !r.ok).length;
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
