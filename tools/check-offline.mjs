// 离线与二次访问自检：Service Worker 接管后，刷新走缓存，断网也能打开。
// 需要 playwright-core + 本机 chromium；缺了按「跳过」退出（码 2），不算通过。
// 用法：node tools/check-offline.mjs
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { needBrowser, loadChromium, startServer } from './lib/harness.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const DIST = join(ROOT, 'dist');
const PORT = 8891;

const exe = needBrowser('离线自检');
const { chromium } = await loadChromium('离线自检');

if (!existsSync(DIST)) { console.error('没有 dist/，先跑 node tools/build-site.mjs'); process.exit(1); }

const { base, stop, requests, clearRequests } = await startServer({ dir: 'dist', port: PORT, logRequests: true });
const ASSET_RE = /\/(js|css|data|fonts|img)\//;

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
  // 第一次：注册 SW（不做额外的在线刷新，直接测首次访问后的离线启动）
  await page.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mystica, null, { timeout: 15000 });
  const reg = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const r = await navigator.serviceWorker.ready;
    return r.active ? 'active' : 'pending';
  });
  check('Service Worker 已激活', reg === 'active', reg);

  // 直接断网刷新：验证仅凭首次访问 install 预缓存即可离线完整启动
  await context.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__mystica, null, { timeout: 15000 }).catch(() => {});
  const offline = await page.evaluate(() => ({
    controlled: !!navigator.serviceWorker.controller,
    pool: document.getElementById('poolCount')?.textContent || '—',
    booted: !!window.__mystica,
  })).catch(e => ({ err: e.message }));
  check('首次访问后直接断网可打开页面', offline.pool === '800' && offline.booted === true, `poolCount=${offline.pool} boot=${offline.booted}`);
  await context.setOffline(false);

  // 恢复网络后的二次刷新：应当由 SW 控制、静态资源命中缓存且零回源
  clearRequests();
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
  const warmAssetHits = requests.filter(u => ASSET_RE.test(u));
  check('刷新后页面由 SW 控制', stats.controlled === true);
  check('静态资源命中缓存', stats.cached > 0, `${stats.cached}/${stats.total} 个请求来自缓存`);
  check('二次刷新静态资源零回源', warmAssetHits.length === 0, warmAssetHits.length ? warmAssetHits.slice(0, 5).join(', ') : '0 次回源');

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

  check('运行期没有报错', errors.length === 0, errors.slice(0, 2).join(' | '));
} catch (e) {
  check('流程跑通', false, e.message);
} finally {
  await browser.close();
  stop();
}

const failed = results.filter(r => !r.ok).length;
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
