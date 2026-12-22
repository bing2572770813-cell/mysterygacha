// 交互边界：连点、弹层里的快捷键、结果层收尾，检查状态是否一致、有没有报错。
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
  return { pulls: s.pulls, fav: s.fav.length, stardust: s.stardust };
});

await page.goto(base + '/index.html', { waitUntil: 'load' });
await waitFor(page, () => window.__mystica, { timeout: 20000 });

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
  await p2.goto(base + '/index.html', { waitUntil: 'load' });
  await waitFor(p2, () => window.__mystica, { timeout: 20000 });
  await p2.evaluate(async () => {
    const { showResult } = await import('./js/app/pull.js');
    showResult({ id: 'alch-stone', isNew: true, dust: 0, tier: 4 });
  });
  await p2.waitForTimeout(150);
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
  await page.click('.dock-btn[data-view="market"]');
  await page.click('[data-buy="ten"]');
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
  await waitFor(p5, () => window.__mystica, { timeout: 20000 });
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
  await waitFor(p6, () => window.__mystica, { timeout: 20000 });
  await p6.waitForTimeout(500);
  const ok = await p6.evaluate(() => ({
    booted: !!window.__mystica,
    pool: document.getElementById('poolCount').textContent,
  }));
  check('SW 注册失败不影响启动', ok.booted && ok.pool === '800' && errs6.length === 0,
    `pool ${ok.pool}，错误 ${errs6.length}`);
  await p6.close();
}

const mainCsp = await page.evaluate(() => window.__cspViolations || []);
cspViolations.push(...mainCsp);
check('全程没有报错', errors.length === 0 && cspViolations.length === 0,
  [...errors, ...cspViolations.map(v => 'CSP: ' + v)].slice(0, 2).join(' | '));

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
  await waitFor(p3, () => window.__mystica, { timeout: 20000 });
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
  await waitFor(p4, () => window.__mystica, { timeout: 20000 });
  const before = await p4.evaluate(() => window.__mystica.save().pulls);
  await p4.click('#pouch');
  await p4.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 }).catch(() => {});
  const after = await p4.evaluate(() => window.__mystica.save().pulls);
  check('存储写满时仍能继续抽卡', after === before + 1 && errs4.length === 0,
    `pulls ${before}→${after}，错误 ${errs4.length}`);
  await p4.close();
}

/* 9. 分享图（share.js）与存档导出/导入往返：
      验证单卡存图与十连存图能产出非空有效 PNG（无报错），并验证导出→清空→导入能完整还原卡池与星辰。 */
{
  const p7 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs7 = [];
  p7.on('pageerror', e => errs7.push(String(e)));
  p7.on('console', m => { if (m.type() === 'error') errs7.push('console: ' + m.text()); });

  /* 拦截 <a download> 的 click，抓出 canvas 导出的 PNG data URL，同时避免触发真下载 */
  await p7.addInitScript(() => {
    window.__shareCapture = null;
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download && typeof this.href === 'string' && this.href.startsWith('data:image/')) {
        window.__shareCapture = { download: this.download, href: this.href };
        return;
      }
      return origClick.apply(this, arguments);
    };
  });

  await p7.goto(base + '/index.html', { waitUntil: 'load' });
  await waitFor(p7, () => window.__mystica, { timeout: 20000 });

  /* 辅助：在浏览器里真正解码 PNG，校验尺寸与非纯色像素 */
  const verifyPng = (expectedW, expectedH, minChars) => p7.evaluate(async ({ expectedW, expectedH, minChars }) => {
    const cap = window.__shareCapture;
    if (!cap || typeof cap.href !== 'string') return { ok: false, reason: '未捕获到导出链接' };
    if (!cap.href.startsWith('data:image/png;base64,') || cap.href.length < minChars) {
      return { ok: false, reason: `data URL 异常（${cap.href.length} 字符）` };
    }
    const img = new Image();
    const loaded = await new Promise(resolve => {
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = cap.href;
    });
    if (!loaded) return { ok: false, reason: 'PNG 解码失败' };
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth;
    cv.height = img.naturalHeight;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, cv.width, cv.height).data;
    const colors = new Set();
    let nonZeroAlpha = 0;
    const step = Math.max(4, Math.floor(data.length / 4000) * 4);
    for (let i = 0; i < data.length; i += step) {
      if (data[i + 3] > 0) nonZeroAlpha++;
      colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
      if (colors.size >= 8 && nonZeroAlpha > 0) break;
    }
    const ok = img.naturalWidth === expectedW && img.naturalHeight === expectedH && nonZeroAlpha > 0 && colors.size >= 3;
    return {
      ok,
      download: cap.download,
      bytes: cap.href.length,
      w: img.naturalWidth,
      h: img.naturalHeight,
      colors: colors.size,
      toast: (document.getElementById('toast')?.textContent || '').trim(),
    };
  }, { expectedW, expectedH, minChars });

  // 9a. 单卡分享图
  await p7.click('#drawOne');
  await p7.waitForSelector('#resultOverlay:not([hidden])', { timeout: 10000 });
  await p7.waitForSelector('#resultBody [data-share]', { state: 'visible', timeout: 5000 });
  await p7.click('#resultBody [data-fav]'); // 顺手收藏一张，供后面存档往返一并校验
  await p7.evaluate(() => { window.__shareCapture = null; });
  await p7.click('#resultBody [data-share]');
  await waitFor(p7, () => !!window.__shareCapture, { timeout: 10000 });
  const singleImg = await verifyPng(1040, 1640, 2000);
  check('单卡分享图生成有效 PNG',
    singleImg.ok && /^symbol-.+\.png$/.test(singleImg.download || '') && singleImg.toast === '卡面已保存' && errs7.length === 0,
    `${singleImg.download || '无'} ${singleImg.w || 0}x${singleImg.h || 0} ${singleImg.bytes || 0}B toast=${singleImg.toast || ''} 错误=${errs7.length}`);

  // 等演出时间轴收尾再关结果层
  await p7.waitForTimeout(1800);
  await p7.keyboard.press('Escape');
  await p7.waitForTimeout(150);

  // 9b. 十连分享图
  await p7.click('.dock-btn[data-view="market"]');
  await p7.click('[data-buy="ten"]');
  await p7.waitForSelector('#tenOverlay:not([hidden])', { timeout: 10000 });
  await p7.evaluate(() => { window.__shareCapture = null; });
  await p7.click('#tenShare');
  await waitFor(p7, () => !!window.__shareCapture, { timeout: 10000 });
  const tenImg = await verifyPng(2160, 1520, 5000);
  check('十连分享图生成有效 PNG',
    tenImg.ok && tenImg.download === 'symbols-ten.png' && tenImg.toast === '十连图已保存' && errs7.length === 0,
    `${tenImg.download || '无'} ${tenImg.w || 0}x${tenImg.h || 0} ${tenImg.bytes || 0}B toast=${tenImg.toast || ''} 错误=${errs7.length}`);

  await p7.keyboard.press('Escape');
  await p7.waitForTimeout(200);

  // 9c. 存档导出 → 清空 → 导入往返（含刷新持久性校验）
  const snapshot = () => p7.evaluate(() => {
    const s = window.__mystica.save();
    const sortedCards = Object.fromEntries(Object.entries(s.cards || {}).sort(([a], [b]) => a.localeCompare(b)));
    return {
      v: s.v,
      pulls: s.pulls,
      stardust: s.stardust,
      exp: s.exp,
      fav: [...(s.fav || [])].sort(),
      cards: sortedCards,
      unique: Object.keys(sortedCards).length,
      domUnique: (document.getElementById('uniqueCount')?.textContent || '').trim(),
      domDust: (document.getElementById('stardust')?.textContent || '').trim(),
    };
  });

  const before = await snapshot();
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  const exportedRaw = await p7.inputValue('#saveBox');

  // 清空需两次点击确认：第一次只进入确认态、不清空
  await p7.click('#clearSave');
  const armedText = await p7.textContent('#clearSave');
  const midPulls = await p7.evaluate(() => window.__mystica.save().pulls);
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
    a.pulls === b.pulls
    && a.stardust === b.stardust
    && a.exp === b.exp
    && JSON.stringify(a.cards) === JSON.stringify(b.cards)
    && JSON.stringify(a.fav) === JSON.stringify(b.fav)
    && a.domUnique === String(a.unique)
    && a.domDust === String(a.stardust);

  const clearedOk = armedText === '再点一次确认' && midPulls === before.pulls
    && cleared.pulls === 0 && cleared.unique === 0 && cleared.stardust === 220 && cleared.fav.length === 0;
  const roundTripOk = before.unique > 0 && before.fav.length === 1
    && clearedOk && sameState(restored, before) && sameState(afterReload, before) && errs7.length === 0;

  check('存档导出/清空/导入往返还原收藏与星辰', roundTripOk,
    `原 ${before.unique}张/${before.stardust}星辰 → 清空 ${cleared.unique}张/${cleared.stardust}星辰 → 还原 ${restored.unique}张/${restored.stardust}星辰（刷新后 ${afterReload.unique}张/${afterReload.stardust}星辰），错误=${errs7.length}`);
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
