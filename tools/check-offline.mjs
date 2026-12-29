// 离线与二次访问自检：Service Worker 接管后，刷新走缓存，断网也能完整启动与交互。
// 需要 playwright-core + 本机 chromium；缺了按「跳过」退出（码 2），不算通过。
// 用法：node tools/check-offline.mjs
import { existsSync } from 'node:fs';
import { fromRoot } from './lib/common.mjs';
import {
  VIEWPORTS,
  attachMonitors,
  dismissResultOverlay,
  loadChromium,
  needBrowser,
  startServer,
  waitFor,
  waitForAppReady,
} from './lib/harness.mjs';

const DIST = fromRoot('dist');
const PORT = 8891;

const exe = needBrowser('离线自检');
const { chromium } = await loadChromium('离线自检');

if (!existsSync(DIST)) {
  console.error('没有 dist/，先跑 node tools/build-site.mjs');
  process.exit(1);
}

const { base, stop } = await startServer({ dir: 'dist', port: PORT });

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`);
};

const browser = await chromium.launch({ executablePath: exe, headless: true });
const context = await browser.newContext({ viewport: VIEWPORTS.mobile });
const page = await context.newPage();
// 故意请求的 /img/thumbs/__nope__.webp 404 不计入意外错误
const mon = await attachMonitors(page, {
  ignoreHttpStatus: (url, status) => status === 404 && url.includes('__nope__'),
});

try {
  // 第一次：注册并激活 SW
  await page.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await waitForAppReady(page, { timeout: 15000 });
  const reg = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const r = await navigator.serviceWorker.ready;
    return r.active ? 'active' : 'pending';
  });
  check('Service Worker 已激活', reg === 'active', reg);
  const precacheCount = await page.evaluate(async () => {
    const names = await caches.keys();
    if (!names.length) return -1;
    const c = await caches.open(names[0]);
    return (await c.keys()).length;
  });
  check('SW 首次安装仅预缓存最小核心壳（<= 8 项）', precacheCount > 0 && precacheCount <= 8, `${precacheCount} 项`);

  // 第二次：刷新，应当由 SW 接管并命中缓存
  await page.reload({ waitUntil: 'load' });
  await waitForAppReady(page, { timeout: 15000 });
  await waitFor(
    page,
    () => {
      const res = performance.getEntriesByType('resource');
      return res.some((r) => r.transferSize === 0 && r.decodedBodySize > 0);
    },
    { timeout: 10000, label: 'sw cache hit' }
  );
  const stats = await page.evaluate(() => {
    const res = performance.getEntriesByType('resource');
    const cached = res.filter((r) => r.transferSize === 0 && r.decodedBodySize > 0).length;
    return {
      controlled: !!navigator.serviceWorker.controller,
      total: res.length,
      cached,
      pool: document.getElementById('poolCount')?.textContent,
    };
  });
  check('刷新后页面由 SW 控制', stats.controlled === true);
  check('静态资源命中缓存', stats.cached > 0, `${stats.cached}/${stats.total} 个请求来自缓存`);

  /* 失败响应不能进缓存：请求一张不存在的缩略图（404）、一张正常的（200），
     看缓存里是否只留下后者。用页面里的 fetch 走 SW，不依赖路由拦截。 */
  const cacheCheck = await page.evaluate(async () => {
    const name = (await caches.keys())[0];
    const c = await caches.open(name);
    const missing = '/img/thumbs/__nope__.webp';
    const real = '/img/thumbs/tarot-01.webp';
    const miss = await fetch(missing);
    const good = await fetch(real);
    // 等待 SW 异步 cache.put 完成
    const deadline = Date.now() + 3000;
    let realCached = false;
    while (Date.now() < deadline) {
      if (await c.match(real)) {
        realCached = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    const missCached = !!(await c.match(missing));
    return {
      missStatus: miss.status,
      missCached,
      realStatus: good.status,
      realCached,
    };
  });
  check(
    '非成功响应不进缓存',
    cacheCheck.missStatus === 404 && cacheCheck.missCached === false,
    `状态 ${cacheCheck.missStatus}，缓存 ${cacheCheck.missCached}`
  );
  check(
    '正常响应进了缓存',
    cacheCheck.realStatus === 200 && cacheCheck.realCached === true,
    `状态 ${cacheCheck.realStatus}，缓存 ${cacheCheck.realCached}`
  );

  // 第三次：断网刷新，真正验证 JS 完整启动与离线交互（抽卡 + 切视图）
  await context.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await waitForAppReady(page, { timeout: 15000 });
  const offlineState = await page.evaluate(() => ({
    booted: !!window.__mystica,
    controlled: !!navigator.serviceWorker.controller,
    pool: document.getElementById('poolCount')?.textContent || '',
    pulls: window.__mystica?.save()?.pulls ?? -1,
  }));
  check(
    '断网刷新后完整启动（SW 接管且卡池 800）',
    offlineState.booted && offlineState.controlled && offlineState.pool === '800',
    JSON.stringify(offlineState)
  );

  // 离线状态下能抽卡并切到图鉴
  await page.click('#drawOne');
  await page.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 });
  const offlineCard = await page.textContent('.flip-front .card-name');
  await dismissResultOverlay(page);
  await page.click('.dock-btn[data-view="binder"]');
  await page.waitForSelector('#binderGrid [data-card]', { timeout: 8000 });
  const offlineAfter = await page.evaluate(() => ({
    pulls: window.__mystica.save().pulls,
    view: document.body.dataset.view,
    cardsRendered: document.querySelectorAll('#binderGrid [data-card]').length,
  }));
  check(
    '断网状态下可正常抽卡并切图鉴',
    Boolean(offlineCard) &&
      offlineAfter.pulls === offlineState.pulls + 1 &&
      offlineAfter.view === 'binder' &&
      offlineAfter.cardsRendered > 0,
    `卡=${offlineCard || '无'} pulls=${offlineAfter.pulls} binder=${offlineAfter.cardsRendered}`
  );

  await context.setOffline(false);

  const issues = await mon.getIssues();
  // 故意请求的 /img/thumbs/__nope__.webp 404 以及离线图鉴未缓存缩略图的网络错误不计入意外错误，
  // 严格要求 0 pageerror、0 意外 console.error、0 CSP 违规、0 核心脚本/数据请求失败。
  const criticalIssues = [
    ...issues.pageErrors,
    ...issues.consoleErrors.filter((m) => !m.includes('status of 404') && !m.includes('ERR_INTERNET_DISCONNECTED')),
    ...issues.cspViolations,
    ...issues.httpErrors,
    ...issues.failedRequests.filter((r) => !/\/img\/(thumbs|cards|plates)\//.test(r)),
  ];
  check(
    '离线全流程 0 控制台/页面/CSP/核心资源报错',
    criticalIssues.length === 0,
    criticalIssues.slice(0, 3).join(' | ') || '0 issues'
  );
} catch (e) {
  check('流程跑通', false, e.message);
} finally {
  await browser.close();
  stop();
}

const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
