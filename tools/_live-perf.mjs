import { existsSync } from 'node:fs';
import { join } from 'node:path';
const URL_ = process.argv[2] || 'https://bing2572770813-cell.github.io/mysterygacha';
const { chromium } = await import('playwright-core');
const exe = [process.env.MYSTICA_CHROME, join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1255/chrome-win64/chrome.exe')].filter(Boolean).find(p => existsSync(p));
const b = await chromium.launch({ executablePath: exe, headless: true });
const ctx = await b.newContext({ viewport: { width: 430, height: 900 } });
const p = await ctx.newPage();
await p.goto(URL_ + '/index.html', { waitUntil: 'load' });
await p.waitForFunction(() => window.__mystica, null, { timeout: 40000 });
const r = await p.evaluate(() => {
  const res = performance.getEntriesByType('resource').map(x => ({
    n: x.name.split('/').slice(-2).join('/'), s: Math.round(x.startTime), e: Math.round(x.responseEnd), d: Math.round(x.duration), q: Math.round(x.encodedBodySize/1024),
  })).sort((a,b)=>a.s-b.s);
  const nav = performance.getEntriesByType('navigation')[0];
  return {
    first: res[0], last: res[res.length-1],
    slowest: [...res].sort((a,b)=>b.d-a.d).slice(0,6),
    afterLoadEventStart: res.filter(x => x.s > nav.loadEventEnd).length,
    ttfb: Math.round(nav.responseStart), dcl: Math.round(nav.domContentLoadedEventEnd), load: Math.round(nav.loadEventEnd),
  };
});
console.log(JSON.stringify(r, null, 1));
await b.close();
