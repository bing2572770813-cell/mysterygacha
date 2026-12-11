// 性能预算：限速冷启动 + Service Worker 二次加载，超预算就退非零。
// 和 size-audit 互补：那个管字节，这个管时间，防止后续改动把启动悄悄拖慢。
// 需要 playwright-core + 本机 chromium；缺浏览器就跳过。
// 用法：node tools/perf-budget.mjs
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request as httpRequest } from 'node:http';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const DIST = join(ROOT, 'dist');
const PORT = 8893;

/* CI 机器抖动大，允许用倍数放宽（默认 1.0） */
const SLACK = Number(process.env.MYSTICA_PERF_SLACK || 1);
const BUDGET = {
  coldMs: Math.round(1600 * SLACK),     // 150ms 延迟、1.25MB/s 下「可交互」时间
  warmMs: Math.round(500 * SLACK),      // Service Worker 接管后的刷新
  coldReq: Math.round(40 * SLACK),      // 冷启动请求数
  cls: 0.05,                            // 布局抖动（good 的门槛是 0.1，这里收紧）
  lcpMs: Math.round(1600 * SLACK),      // 最大内容渲染（good 的门槛 2.5s）
  inpMs: Math.round(200 * SLACK) /* Core Web Vital 的 good 线；实测 120-220ms 之间波动 */,       // 交互延迟（抽卡 / 切视图 / 开卡片里最慢的一次）
};

const exe = [
  process.env.MYSTICA_CHROME,
  join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'),
  join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1243/chrome-win64/chrome.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean).find(p => existsSync(p));
if (!exe) { console.log('没有可用的浏览器，跳过性能预算'); process.exit(0); }
if (!existsSync(DIST)) { console.error('没有 dist/，先跑 node tools/build-site.mjs'); process.exit(1); }

let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { console.log('没有 playwright-core，跳过性能预算'); process.exit(0); }

const base = `http://127.0.0.1:${PORT}`;
const waitHttp = () => new Promise((resolve, reject) => {
  let n = 0;
  const tick = () => {
    const req = httpRequest(base + '/index.html', { timeout: 2000 }, res => { res.resume(); resolve(true); });
    req.on('error', () => (++n > 40 ? reject(new Error('server timeout')) : setTimeout(tick, 120)));
    req.end();
  };
  tick();
});
/* 用带 gzip 的本地服务器，和线上传输一致；python 的 http.server 不压缩，量出来会比真实差一倍 */
const server = spawn(process.execPath, [join(ROOT, 'tools/serve.mjs'), '--port', String(PORT)], { stdio: 'ignore' });
await waitHttp();

const browser = await chromium.launch({ executablePath: exe, headless: true });

async function cold() {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 430, height: 900 } });
    // 记布局抖动与最大内容渲染：启动时把内容撑开会让下面的东西整体位移
    await context.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
      window.__lcp = 0;
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) window.__lcp = Math.round(e.startTime);
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 150, downloadThroughput: 1.25 * 1024 * 1024, uploadThroughput: 512 * 1024,
    });
    const t0 = Date.now();
    await page.goto(base + '/index.html', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__mystica, null, { timeout: 60000 });
    const ms = Date.now() - t0;
    await page.waitForTimeout(400);
    const { count, cls, lcp } = await page.evaluate(() => ({
      count: performance.getEntriesByType('resource').length,
      cls: window.__cls || 0,
      lcp: window.__lcp || 0,
    }));
    runs.push({ ms, count, cls, lcp });
    await context.close();
  }
  const avg = Math.round(runs.reduce((a, r) => a + r.ms, 0) / runs.length);
  const req = Math.round(runs.reduce((a, r) => a + r.count, 0) / runs.length);
  const cls = Math.max(...runs.map(r => r.cls));
  const lcp = Math.max(...runs.map(r => r.lcp));
  return { ms: avg, req, cls, lcp, runs };
}

async function warm() {
  const context = await browser.newContext({ viewport: { width: 430, height: 900 } });
  const page = await context.newPage();
  await page.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mystica, null, { timeout: 30000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__mystica, null, { timeout: 30000 });
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const t0 = Date.now();
    await page.reload({ waitUntil: 'commit' });
    await page.evaluate(() => new Promise(r => {
      if (window.__mystica) return r();
      const tick = () => (window.__mystica ? r() : setTimeout(tick, 5));
      tick();
    }));
    runs.push(Date.now() - t0);
  }
  const ms = Math.round(runs.reduce((a, b) => a + b, 0) / runs.length);
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  await context.close();
  return { ms, runs, controlled };
}

/* 交互延迟：按 Event Timing 取每次交互（同一 interactionId）的最长耗时，取其最大值。
   网络不限速，这里量的是 CPU 与渲染成本。 */
async function interactions() {
  const context = await browser.newContext({ viewport: { width: 430, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__ev = [];
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) if (e.interactionId) window.__ev.push({ id: e.interactionId, d: e.duration });
    }).observe({ type: 'event', buffered: true, durationThreshold: 8 });
  });
  await page.goto(base + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__mystica, null, { timeout: 30000 });
  await page.waitForTimeout(400);

  const worstOf = async fn => {
    const before = await page.evaluate(() => window.__ev.length);
    await fn();
    await page.waitForTimeout(500);
    const ev = await page.evaluate(n => window.__ev.slice(n), before);
    const byId = new Map();
    for (const e of ev) byId.set(e.id, Math.max(byId.get(e.id) || 0, Math.round(e.d)));
    return Math.max(0, ...byId.values());
  };

  const draw = await worstOf(async () => {
    await page.click('#pouch');
    await page.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 });
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1800);
  await page.keyboard.press('Escape');

  const binder = await worstOf(() => page.click('.dock-btn[data-view="binder"]'));
  // 等图鉴首屏图片就位，免得把「图片还在下载」算成交互处理耗时
  await page.waitForFunction(() => {
    const imgs = [...document.querySelectorAll('#binderGrid img')];
    return imgs.length > 0 && imgs.every(i => i.complete);
  }, null, { timeout: 5000 }).catch(() => {});
  const card = await worstOf(async () => {
    await page.locator('#binderGrid [data-card]').first().click();
    await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  });
  await page.evaluate(() => document.getElementById('dialog').close());
  const ten = await worstOf(async () => {
    await page.click('.dock-btn[data-view="archive"]');
    await page.click('#drawTen');
    await page.waitForSelector('#tenOverlay:not([hidden])', { timeout: 8000 });
  });

  const heap = await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576));
  await context.close();
  return { draw, binder, card, ten, max: Math.max(draw, binder, card, ten), heap };
}

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${name}  — ${detail}`); };

try {
  const c = await cold();
  check('冷启动（限速）', c.ms <= BUDGET.coldMs, `${c.ms}ms / 预算 ${BUDGET.coldMs}ms　${c.runs.map(r => r.ms + 'ms').join(' / ')}`);
  check('冷启动请求数', c.req <= BUDGET.coldReq, `${c.req} / 预算 ${BUDGET.coldReq}`);
  check('布局抖动 CLS', c.cls <= BUDGET.cls, `${c.cls.toFixed(4)} / 预算 ${BUDGET.cls}`);
  check('最大内容渲染 LCP', c.lcp <= BUDGET.lcpMs, `${c.lcp}ms / 预算 ${BUDGET.lcpMs}ms`);

  const i = await interactions();
  check('交互延迟（最慢一次）', i.max <= BUDGET.inpMs,
    `${i.max}ms / 预算 ${BUDGET.inpMs}ms　抽卡 ${i.draw} · 图鉴 ${i.binder} · 详情 ${i.card} · 十连 ${i.ten} · 堆 ${i.heap}MB`);

  const w = await warm();
  check('Service Worker 已接管', w.controlled === true, String(w.controlled));
  check('二次加载（缓存）', w.ms <= BUDGET.warmMs, `${w.ms}ms / 预算 ${BUDGET.warmMs}ms　${w.runs.join(' / ')}`);
} finally {
  await browser.close();
  server.kill();
}

const failed = results.filter(x => !x).length;
console.log(failed ? `\n${failed} 项超预算` : `\n全部在预算内（${results.length} 项）`);
process.exit(failed ? 1 : 0);


