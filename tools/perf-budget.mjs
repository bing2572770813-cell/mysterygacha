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
  coldMs: Math.round(2200 * SLACK),     // 150ms 延迟、1.25MB/s 下「可交互」时间
  warmMs: Math.round(600 * SLACK),      // Service Worker 接管后的刷新
  coldReq: Math.round(40 * SLACK),      // 冷启动请求数
  cls: 0.05,                            // 布局抖动（good 的门槛是 0.1，这里收紧）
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
const server = spawn(process.env.MYSTICA_PY || 'python', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: DIST, stdio: 'ignore' });
await waitHttp();

const browser = await chromium.launch({ executablePath: exe, headless: true });

async function cold() {
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 430, height: 900 } });
    // 记布局抖动：启动时把内容撑开会让下面的东西整体位移
    await context.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver(list => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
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
    const { count, cls } = await page.evaluate(() => ({
      count: performance.getEntriesByType('resource').length,
      cls: window.__cls || 0,
    }));
    runs.push({ ms, count, cls });
    await context.close();
  }
  const avg = Math.round(runs.reduce((a, r) => a + r.ms, 0) / runs.length);
  const req = Math.round(runs.reduce((a, r) => a + r.count, 0) / runs.length);
  const cls = Math.max(...runs.map(r => r.cls));
  return { ms: avg, req, cls, runs };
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

const results = [];
const check = (name, ok, detail) => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${name}  — ${detail}`); };

try {
  const c = await cold();
  check('冷启动（限速）', c.ms <= BUDGET.coldMs, `${c.ms}ms / 预算 ${BUDGET.coldMs}ms　${c.runs.map(r => r.ms + 'ms').join(' / ')}`);
  check('冷启动请求数', c.req <= BUDGET.coldReq, `${c.req} / 预算 ${BUDGET.coldReq}`);
  check('布局抖动 CLS', c.cls <= BUDGET.cls, `${c.cls.toFixed(4)} / 预算 ${BUDGET.cls}`);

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

