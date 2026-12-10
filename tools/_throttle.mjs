// 限速测量：模拟广域网（150ms 延迟、1.25MB/s），量「从打开到能抽卡」的墙钟时间。
import { spawn } from 'node:child_process';
import { join } from 'node:path';
const PY = process.env.MYSTICA_PY || 'python';
const PORT = 8882;
const srv = spawn(PY, ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: 'dist', stdio: 'ignore' });
await new Promise(r => setTimeout(r, 1200));
const { chromium } = await import('playwright-core');
const b = await chromium.launch({ executablePath: join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'), headless: true });

const runs = [];
for (let i = 0; i < 3; i++) {
  const ctx = await b.newContext({ viewport: { width: 430, height: 900 } });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150, downloadThroughput: 1.25 * 1024 * 1024, uploadThroughput: 512 * 1024,
  });
  const t0 = Date.now();
  await p.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'commit' });
  await p.waitForFunction(() => window.__mystica, null, { timeout: 60000 });
  const ms = Date.now() - t0;
  const nav = await p.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    return {
      dcl: Math.round(n.domContentLoadedEventEnd),
      lastRes: Math.round(Math.max(...res.map(r => r.responseEnd), 0)),
      count: res.length,
    };
  });
  runs.push({ ms, ...nav });
  await ctx.close();
}
const avg = k => Math.round(runs.reduce((a, r) => a + r[k], 0) / runs.length);
console.log(`限速冷启动：可交互 ${avg('ms')}ms · DCL ${avg('dcl')}ms · 最后资源 ${avg('lastRes')}ms · ${avg('count')} 个请求`);
console.log(runs.map(r => `${r.ms}ms`).join(' / '));
await b.close();
srv.kill();
