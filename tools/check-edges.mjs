// 交互边界：连点静观抽取、弹窗快捷键、SW 缺失/被拒、存储禁用/写满、v2 存档往返与 v1→v2 迁移。
// 需要 playwright-core + 本机 chromium；缺了按「跳过」退出（码 2），不算通过。
import { needBrowser, loadChromium, startServer, waitFor } from './lib/harness.mjs';

const PORT = 8861;
const exe = needBrowser('交互边界自检');
const { chromium } = await loadChromium('交互边界自检');

const { base, stop } = await startServer({ dir: 'dist', port: PORT });

const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage({ viewport: { width: 430, height: 900 } });
const errors = [];
const cspViolations = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.addInitScript(() => {
  window.__cspViolations = [];
  document.addEventListener('securitypolicyviolation', e => {
    window.__cspViolations.push(`${e.violatedDirective}:${e.blockedURI || 'inline'}`);
  });
});

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`);
};
const state = () => page.evaluate(() => {
  const s = window.__mystica.save();
  return {
    v: s.v,
    discovered: Object.keys(s.discovered || {}).length,
    bookmarks: (s.bookmarks || []).length,
    compare: s.compare || [null, null],
  };
});

await page.goto(base + '/index.html', { waitUntil: 'load' });
await waitFor(page, () => window.__mystica, { timeout: 20000 });

/* 1. 连点单张静观抽取：状态一致、无报错 */
{
  const before = await state();
  await Promise.all([page.click('#btnDrawSingle'), page.click('#btnDrawSingle'), page.click('#btnDrawSingle')]);
  await page.waitForSelector('#ritualDrawer:not([hidden]) .single-draw-card', { timeout: 8000 });
  const after = await state();
  check('连点静观抽取状态一致且无报错', after.discovered > before.discovered && errors.length === 0,
    `discovered ${before.discovered} → ${after.discovered}`);
  await page.click('#btnCloseDrawer');
}

/* 2. 卡片详签弹窗里按空格与 Esc：不误改摘录，Esc 正常关闭 */
{
  await page.locator('#catalogGrid .index-card button').first().click();
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  const before = await state();
  await page.keyboard.press('Space');
  await page.waitForTimeout(250);
  const afterSpace = await state();
  await page.keyboard.press('Escape');
  await waitFor(page, () => !document.getElementById('dialog')?.open, { timeout: 5000 });
  check('详签弹窗按空格不改摘录、按 Esc 正常关闭', afterSpace.bookmarks === before.bookmarks,
    `bookmarks ${before.bookmarks}→${afterSpace.bookmarks}`);
}

/* 3. 没有 Service Worker（老浏览器 / 策略禁用）：照常使用 */
{
  const p5 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs5 = [];
  p5.on('pageerror', e => errs5.push(String(e)));
  await p5.addInitScript(() => {
    delete Navigator.prototype.serviceWorker;
  });
  await p5.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await waitFor(p5, () => window.__mystica, { timeout: 20000 });
  const before = await p5.evaluate(() => Object.keys(window.__mystica.save().discovered || {}).length);
  await p5.click('#btnDrawSingle');
  await p5.waitForSelector('#ritualDrawer:not([hidden]) .single-draw-card', { timeout: 8000 }).catch(() => {});
  const after = await p5.evaluate(() => ({
    discovered: Object.keys(window.__mystica.save().discovered || {}).length,
    banner: [...document.querySelectorAll('body > pre')].some(p => p.textContent.includes('加载失败')),
    failShown: !document.getElementById('loadFail')?.hidden,
  }));
  check('没有 Service Worker 时照常能用', after.discovered === before + 1 && !after.banner && !after.failShown && errs5.length === 0,
    `discovered ${before}→${after.discovered}，错误横幅 ${after.banner}，错误 ${errs5.length}`);
  await p5.close();
}

/* 4. SW 注册被拒：不该影响启动 */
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
  await waitFor(p6, () => window.__mystica, { timeout: 20000 });
  await p6.waitForTimeout(400);
  const ok = await p6.evaluate(() => ({
    booted: !!window.__mystica,
    size: window.__mystica?.catalog?.size || 0,
  }));
  check('SW 注册失败不影响启动', ok.booted && ok.size === 800 && errs6.length === 0,
    `size ${ok.size}，错误 ${errs6.length}`);
  await p6.close();
}

/* 5. 浏览器禁用存储（Safari 无痕、隐私拦截）：应当照常能用，只是不落盘 */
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
  await waitFor(p3, () => window.__mystica, { timeout: 20000 });
  const before = await p3.evaluate(() => Object.keys(window.__mystica.save().discovered || {}).length);
  await p3.click('#btnDrawSingle');
  await p3.waitForSelector('#ritualDrawer:not([hidden]) .single-draw-card', { timeout: 8000 }).catch(() => {});
  const after = await p3.evaluate(() => ({
    discovered: Object.keys(window.__mystica.save().discovered || {}).length,
    name: document.querySelector('.single-draw-title')?.textContent?.trim() || '',
  }));
  check('禁用存储时仍能启动并抽取', after.discovered === before + 1 && !!after.name && errs3.length === 0,
    `discovered ${before}→${after.discovered}，图版 ${after.name || '无'}，错误 ${errs3.length}`);
  await p3.close();
}

/* 6. 存储写满（QuotaExceededError）：不该影响继续使用 */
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
  await waitFor(p4, () => window.__mystica, { timeout: 20000 });
  const before = await p4.evaluate(() => Object.keys(window.__mystica.save().discovered || {}).length);
  await p4.click('#btnDrawSingle');
  await p4.waitForSelector('#ritualDrawer:not([hidden]) .single-draw-card', { timeout: 8000 }).catch(() => {});
  const after = await p4.evaluate(() => Object.keys(window.__mystica.save().discovered || {}).length);
  check('存储写满时仍能继续抽取', after === before + 1 && errs4.length === 0,
    `discovered ${before}→${after}，错误 ${errs4.length}`);
  await p4.close();
}

/* 7. 存档导出 → 二次确认清空 → 导入往返 + v1→v2 迁移校验 */
{
  const p7 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs7 = [];
  p7.on('pageerror', e => errs7.push(String(e)));
  p7.on('console', m => { if (m.type() === 'error') errs7.push('console: ' + m.text()); });

  await p7.goto(base + '/index.html', { waitUntil: 'load' });
  await waitFor(p7, () => window.__mystica, { timeout: 20000 });

  // 解锁并摘录一张档案
  await p7.locator('#catalogGrid .index-card button').first().click();
  await p7.waitForSelector('#dialog[open]', { timeout: 5000 });
  await p7.locator('#dialogBody .detail-actions button', { hasText: '摘录档案' }).click();
  await p7.click('#dialogClose');
  await waitFor(p7, () => !document.getElementById('dialog')?.open, { timeout: 5000 });

  const snapshot = () => p7.evaluate(() => {
    const s = window.__mystica.save();
    const sortedDisc = Object.fromEntries(Object.entries(s.discovered || {}).sort(([a], [b]) => a.localeCompare(b)));
    return {
      v: s.v,
      discovered: sortedDisc,
      discoveredCount: Object.keys(sortedDisc).length,
      bookmarks: [...(s.bookmarks || [])].sort(),
      header: (document.getElementById('headerProgress')?.textContent || '').trim(),
    };
  });

  const before = await snapshot();
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  const exportedRaw = await p7.inputValue('#saveBox');

  // 清空需两次点击确认
  await p7.click('#resetSaveBtn');
  const armedText = (await p7.textContent('#resetSaveBtn'))?.trim() || '';
  const midCount = await p7.evaluate(() => Object.keys(window.__mystica.save().discovered || {}).length);
  await p7.click('#resetSaveBtn');
  await waitFor(p7, () => !document.getElementById('dialog')?.open, { timeout: 5000 });
  const cleared = await snapshot();

  // 重新打开并导入导出的 v2 JSON
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  await p7.fill('#saveBox', exportedRaw);
  await p7.click('#importTextBtn');
  await waitFor(p7, () => !document.getElementById('dialog')?.open, { timeout: 5000 });
  const restored = await snapshot();

  // 刷新确认落盘
  await p7.reload({ waitUntil: 'load' });
  await waitFor(p7, () => window.__mystica, { timeout: 20000 });
  const afterReload = await snapshot();

  const sameState = (a, b) =>
    a.v === 2 && b.v === 2
    && JSON.stringify(a.discovered) === JSON.stringify(b.discovered)
    && JSON.stringify(a.bookmarks) === JSON.stringify(b.bookmarks);

  const clearedOk = armedText === '再次点击确认清空' && midCount === before.discoveredCount
    && cleared.discoveredCount === 0 && cleared.bookmarks.length === 0;
  const roundTripOk = before.discoveredCount > 0 && before.bookmarks.length === 1
    && clearedOk && sameState(restored, before) && sameState(afterReload, before) && errs7.length === 0;

  check('存档导出/清空/导入往返还原建档与摘录', roundTripOk,
    `原 ${before.discoveredCount}条/${before.bookmarks.length}摘录 → 清空 ${cleared.discoveredCount}条 → 还原 ${restored.discoveredCount}条（刷新后 ${afterReload.discoveredCount}条），错误=${errs7.length}`);

  // 导入旧版 v1 存档自动迁移至 v2
  const sampleIds = await p7.evaluate(() => window.__mystica.catalog.entries.slice(0, 2).map(e => e.id));
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  const legacyV1 = JSON.stringify({
    v: 1,
    cards: { [sampleIds[0]]: 2, [sampleIds[1]]: 1 },
    fav: [sampleIds[0]],
    stardust: 999,
    pulls: 50,
  });
  await p7.fill('#saveBox', legacyV1);
  await p7.click('#importTextBtn');
  await waitFor(p7, () => !document.getElementById('dialog')?.open, { timeout: 5000 });
  const migrated = await p7.evaluate(([id0, id1]) => {
    const s = window.__mystica.save();
    return {
      v: s.v,
      hasFirst: Boolean(s.discovered && s.discovered[id0]),
      hasSecond: Boolean(s.discovered && s.discovered[id1]),
      hasBookmark: Array.isArray(s.bookmarks) && s.bookmarks.includes(id0),
      noGachaFields: s.stardust === undefined && s.pulls === undefined,
    };
  }, sampleIds);
  check('旧版 v1 存档导入自动迁移到 v2', migrated.v === 2 && migrated.hasFirst && migrated.hasSecond && migrated.hasBookmark && migrated.noGachaFields && errs7.length === 0,
    JSON.stringify(migrated));
  await p7.close();
}

const mainCsp = await page.evaluate(() => window.__cspViolations || []);
cspViolations.push(...mainCsp);
check('全程没有报错', errors.length === 0 && cspViolations.length === 0,
  [...errors, ...cspViolations.map(v => 'CSP: ' + v)].slice(0, 2).join(' | '));

/* 8. 安全策略校验：5 个构建 HTML 页面均含有效 meta CSP（无 frame-ancestors）与 referrer，
       且无头浏览器加载所有页面 + 激活 Service Worker + 内联 poolIndex JSON 全程 0 CSP 违规 / 0 控制台报错。 */
{
  const p8 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs8 = [];
  const csp8 = [];
  p8.on('pageerror', e => errs8.push(String(e)));
  p8.on('console', m => { if (m.type() === 'error') errs8.push('console: ' + m.text()); });
  await p8.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', e => {
      window.__cspViolations.push(`${location.pathname}:${e.violatedDirective}:${e.blockedURI || 'inline'}`);
    });
  });

  const staticPages = ['/about.html', '/privacy.html', '/sources.html', '/404.html', '/index.html?sw=1'];
  const metaProblems = [];
  let swActive = false;
  let poolIndexOk = false;

  for (const path of staticPages) {
    await p8.goto(base + path, { waitUntil: 'load' });
    if (path.startsWith('/index.html')) {
      await waitFor(p8, () => window.__mystica, { timeout: 20000 });
      const idxState = await p8.evaluate(async () => {
        const script = document.getElementById('poolIndex');
        let parsed = false;
        try { parsed = Boolean(script && script.type === 'application/json' && JSON.parse(script.textContent)); } catch {}
        let active = false;
        if ('serviceWorker' in navigator) {
          const r = await navigator.serviceWorker.ready;
          active = Boolean(r && r.active);
        }
        return { parsed, active };
      });
      poolIndexOk = idxState.parsed;
      swActive = idxState.active;
    }
    const info = await p8.evaluate(() => {
      const cspEl = document.querySelector('meta[http-equiv="Content-Security-Policy" i]');
      const refEl = document.querySelector('meta[name="referrer" i]');
      return {
        csp: cspEl?.getAttribute('content') || '',
        ref: refEl?.getAttribute('content') || '',
        violations: window.__cspViolations || [],
      };
    });
    if (!info.csp || /\bframe-ancestors\b/i.test(info.csp)) metaProblems.push(`${path}: meta CSP 异常`);
    if (info.ref !== 'strict-origin-when-cross-origin') metaProblems.push(`${path}: meta referrer=${info.ref || '无'}`);
    csp8.push(...info.violations);
  }

  check('5 页 meta CSP/referrer 与 SW/poolIndex 零违规加载',
    metaProblems.length === 0 && poolIndexOk && swActive && csp8.length === 0 && errs8.length === 0,
    [...metaProblems, ...(poolIndexOk ? [] : ['poolIndex 异常']), ...(swActive ? [] : ['SW 未激活']), ...csp8, ...errs8].slice(0, 3).join(' | ') || '5/5 页 0 违规，SW active');
  await p8.close();
}

await browser.close();
stop();
const failed = results.filter(x => !x).length;
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
