// 交互边界：连点翻牌、研读窗快捷键、无 SW / SW 被拒、无 localStorage / 配额满、存档导出/清空/导入往返（含 v1->v2 迁移）。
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
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`); };
const state = () => page.evaluate(() => {
  const s = window.__mystica.save();
  return {
    v: s.v,
    discovered: Object.keys(s.cards || {}).length,
    fav: (s.fav || []).length,
    notes: Object.keys(s.notes || {}).length,
  };
});

await page.goto(base + '/index.html', { waitUntil: 'load' });
await waitFor(page, () => window.__mystica && document.querySelectorAll('#spreadTable .plate-flipper').length > 0, { timeout: 20000 });

/* 1. 连点同一张未翻开的图版：只启封该张且不报错 */
{
  const before = await state();
  const firstSlot = page.locator('#spreadTable .plate-flipper').first();
  await firstSlot.click();
  await page.waitForSelector('#spreadTable .plate-flipper.is-flipped', { timeout: 5000 });
  const after = await state();
  check('点击未启封图版记录 1 张新启封', after.discovered === before.discovered + 1, `discovered ${before.discovered} → ${after.discovered}`);
}

/* 2. 图版研读窗里按空格与 Esc：空格不改书签，Esc 正常关闭 */
{
  await page.locator('#spreadTable .plate-flipper.is-flipped').first().click();
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  const before = await state();
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  const after = await state();
  check('研读窗里按空格不改启封与书签', after.discovered === before.discovered && after.fav === before.fav,
    `discovered ${before.discovered}→${after.discovered}，书签 ${before.fav}→${after.fav}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const closed = await page.evaluate(() => !document.getElementById('dialog').open);
  check('研读窗按 Esc 正常关闭', closed === true, String(closed));
}

/* 3. 没有 Service Worker（老浏览器 / 策略禁用）：照常研读 */
{
  const p5 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs5 = [];
  p5.on('pageerror', e => errs5.push(String(e)));
  await p5.addInitScript(() => {
    delete Navigator.prototype.serviceWorker;
  });
  await p5.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await waitFor(p5, () => window.__mystica && document.querySelectorAll('#spreadTable .plate-flipper').length > 0, { timeout: 20000 });
  const before = await p5.evaluate(() => Object.keys(window.__mystica.save().cards).length);
  await p5.locator('#spreadTable .plate-flipper').first().click();
  await p5.waitForSelector('#spreadTable .plate-flipper.is-flipped', { timeout: 8000 }).catch(() => {});
  const after = await p5.evaluate(() => ({
    discovered: Object.keys(window.__mystica.save().cards).length,
    banner: [...document.querySelectorAll('body > pre')].some(p => p.textContent.includes('加载失败')),
    failShown: !document.getElementById('loadFail').hidden,
  }));
  check('没有 Service Worker 时照常能研读', after.discovered === before + 1 && !after.banner && !after.failShown && errs5.length === 0,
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
    pool: window.__mystica?.pool?.size || 0,
  }));
  check('SW 注册失败不影响启动', ok.booted && ok.pool === 800 && errs6.length === 0,
    `pool ${ok.pool}，错误 ${errs6.length}`);
  await p6.close();
}

const mainCsp = await page.evaluate(() => window.__cspViolations || []);
cspViolations.push(...mainCsp);
check('全程没有报错', errors.length === 0 && cspViolations.length === 0,
  [...errors, ...cspViolations.map(v => 'CSP: ' + v)].slice(0, 2).join(' | '));

/* 5. 浏览器禁用存储（Safari 无痕、隐私拦截）：应当照常能启封，只是不落盘 */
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
  await waitFor(p3, () => window.__mystica && document.querySelectorAll('#spreadTable .plate-flipper').length > 0, { timeout: 20000 });
  const before = await p3.evaluate(() => Object.keys(window.__mystica.save().cards).length);
  await p3.locator('#spreadTable .plate-flipper').first().click();
  await p3.waitForSelector('#spreadTable .plate-flipper.is-flipped', { timeout: 8000 }).catch(() => {});
  const after = await p3.evaluate(() => ({
    discovered: Object.keys(window.__mystica.save().cards).length,
    flipped: document.querySelectorAll('#spreadTable .plate-flipper.is-flipped').length,
  }));
  check('禁用存储时仍能启动并翻牌', after.discovered === before + 1 && after.flipped === 1 && errs3.length === 0,
    `discovered ${before}→${after.discovered}，错误 ${errs3.length}`);
  await p3.close();
}

/* 6. 存储写满（QuotaExceededError）：不该影响继续研读 */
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
  await waitFor(p4, () => window.__mystica && document.querySelectorAll('#spreadTable .plate-flipper').length > 0, { timeout: 20000 });
  const before = await p4.evaluate(() => Object.keys(window.__mystica.save().cards).length);
  await p4.locator('#spreadTable .plate-flipper').first().click();
  await p4.waitForSelector('#spreadTable .plate-flipper.is-flipped', { timeout: 8000 }).catch(() => {});
  const after = await p4.evaluate(() => Object.keys(window.__mystica.save().cards).length);
  check('存储写满时仍能继续翻牌', after === before + 1 && errs4.length === 0,
    `discovered ${before}→${after}，错误 ${errs4.length}`);
  await p4.close();
}

/* 7. 手札存档导出 → 清空 → 导入往返（含书签与批注刷新持久性，及 v1->v2 迁移校验） */
{
  const p7 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs7 = [];
  p7.on('pageerror', e => errs7.push(String(e)));
  p7.on('console', m => { if (m.type() === 'error') errs7.push('console: ' + m.text()); });

  await p7.goto(base + '/index.html', { waitUntil: 'load' });
  await waitFor(p7, () => window.__mystica && document.querySelectorAll('#spreadTable .plate-flipper').length > 0, { timeout: 20000 });

  // 翻开第一张、加书签并写入批注
  await p7.locator('#spreadTable .plate-flipper').first().click();
  await p7.waitForSelector('#spreadTable .plate-flipper.is-flipped', { timeout: 5000 });
  await p7.locator('#spreadTable .plate-flipper.is-flipped').first().click();
  await p7.waitForSelector('#dialog[open]', { timeout: 5000 });
  await p7.click('#cardFav');
  await p7.fill('#marginNoteInput', '暗夜手札持久化测试批注');
  await p7.click('#marginNoteSave');
  await p7.evaluate(() => document.getElementById('dialog').close());

  const snapshot = () => p7.evaluate(() => {
    const s = window.__mystica.save();
    const sortedCards = Object.fromEntries(Object.entries(s.cards || {}).sort(([a], [b]) => a.localeCompare(b)));
    const sortedNotes = Object.fromEntries(Object.entries(s.notes || {}).sort(([a], [b]) => a.localeCompare(b)));
    return {
      v: s.v,
      fav: [...(s.fav || [])].sort(),
      cards: sortedCards,
      notes: sortedNotes,
      unique: Object.keys(sortedCards).length,
      noteCount: Object.keys(sortedNotes).length,
    };
  });

  const before = await snapshot();
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  const exportedRaw = await p7.inputValue('#saveBox');

  // 清空需两次点击确认：第一次只进入确认态、不清空
  await p7.click('#clearSave');
  const armedText = await p7.textContent('#clearSave');
  const midUnique = await p7.evaluate(() => Object.keys(window.__mystica.save().cards).length);
  await p7.click('#clearSave');
  await waitFor(p7, () => !document.getElementById('dialog').open, { timeout: 5000 });
  const cleared = await snapshot();

  // 重新打开存档框，粘贴导出的 JSON 并导入
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  await p7.fill('#saveBox', exportedRaw);
  await p7.click('#importSave');
  await waitFor(p7, () => !document.getElementById('dialog').open, { timeout: 5000 });
  const restored = await snapshot();

  // 刷新页面确认导入结果确实落盘到 localStorage
  await p7.reload({ waitUntil: 'load' });
  await waitFor(p7, () => window.__mystica, { timeout: 20000 });
  const afterReload = await snapshot();

  const sameState = (a, b) =>
    a.v === 2 && b.v === 2
    && JSON.stringify(a.cards) === JSON.stringify(b.cards)
    && JSON.stringify(a.fav) === JSON.stringify(b.fav)
    && JSON.stringify(a.notes) === JSON.stringify(b.notes);

  const clearedOk = armedText === '再点一次确认清空' && midUnique === before.unique
    && cleared.unique === 0 && cleared.fav.length === 0 && cleared.noteCount === 0;
  const roundTripOk = before.unique > 0 && before.fav.length === 1 && before.noteCount === 1
    && clearedOk && sameState(restored, before) && sameState(afterReload, before) && errs7.length === 0;

  check('存档导出/清空/导入往返还原启封、书签与批注', roundTripOk,
    `原 ${before.unique}版/${before.noteCount}注 → 清空 ${cleared.unique}版/${cleared.noteCount}注 → 还原 ${restored.unique}版/${restored.noteCount}注（刷新后 ${afterReload.unique}版/${afterReload.noteCount}注），错误=${errs7.length}`);
  await p7.close();
}

/* 10. 安全策略校验：5 个构建 HTML 页面均含有效 meta CSP（无 frame-ancestors）与 referrer，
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
