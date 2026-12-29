// 交互边界与异常恢复自检：连点、弹层快捷键、演出跳过、损坏/禁用/写满 localStorage、
// 无 SW / SW 注册被拒、分享图导出、存档往返与 5 页安全策略校验。
// 需要 playwright-core + 本机 chromium；缺了按「跳过」退出（码 2），不算通过。
import {
  STATIC_PAGES,
  VIEWPORTS,
  attachMonitors,
  dismissResultOverlay,
  dismissTenOverlay,
  loadChromium,
  needBrowser,
  startServer,
  waitFor,
  waitForAppReady,
} from './lib/harness.mjs';

const PORT = 8861;
const STORE_KEY = 'mystica-save-1';
const exe = needBrowser('交互边界自检');
const { chromium } = await loadChromium('交互边界自检');

const { base, stop } = await startServer({ dir: 'dist', port: PORT });

const browser = await chromium.launch({ executablePath: exe, headless: true });
const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`);
};

try {
  const page = await browser.newPage({ viewport: VIEWPORTS.mobile });
  const mon = await attachMonitors(page);

  const state = () =>
    page.evaluate(() => {
      const s = window.__mystica.save();
      return { pulls: s.pulls, fav: s.fav.length, stardust: s.stardust };
    });

  await page.goto(base + '/index.html', { waitUntil: 'load' });
  await waitForAppReady(page, { timeout: 20000 });

  /* 1. 连点卡包：只应该出一次 */
  {
    const before = await state();
    await Promise.all([page.click('#pouch'), page.click('#pouch'), page.click('#pouch')]);
    await page.waitForSelector('#resultOverlay:not([hidden])', { timeout: 10000 });
    const after = await state();
    check('连点三次只抽一次', after.pulls - before.pulls === 1, `pulls ${before.pulls} → ${after.pulls}`);
    await dismissResultOverlay(page);
  }

  /* 2. 卡片对话框里按空格：不该抽卡，也不该悄悄改收藏 */
  {
    await page.click('.dock-btn[data-view="binder"]');
    await page.waitForSelector('#binderGrid [data-card]', { timeout: 8000 });
    await page.locator('#binderGrid [data-card]').first().click();
    await page.waitForSelector('#dialog[open]', { timeout: 5000 });
    const before = await state();
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    const after = await state();
    check(
      '对话框里按空格不抽卡、不改收藏',
      after.pulls === before.pulls && after.fav === before.fav,
      `pulls ${before.pulls}→${after.pulls}，收藏 ${before.fav}→${after.fav}`
    );
    await page.keyboard.press('Escape');
    await waitFor(page, () => !document.getElementById('dialog')?.open, { timeout: 5000, label: 'dialog close' });
  }

  /* 3. 演出中按 Esc：应当先跳过演出并把结果亮出来，再按一次才关掉结果层 */
  {
    const p2 = await browser.newPage({ viewport: VIEWPORTS.mobile });
    const mon2 = await attachMonitors(p2);
    await p2.goto(base + '/index.html?act=ur', { waitUntil: 'load' });
    await waitForAppReady(p2, { timeout: 20000 });
    await waitFor(p2, () => !document.getElementById('cutin')?.hidden, { timeout: 5000, label: 'ur cutin' });
    const cutinShown = await p2.evaluate(() => !document.getElementById('cutin')?.hidden);
    await p2.keyboard.press('Escape');
    await waitFor(
      p2,
      () =>
        !document.getElementById('resultOverlay')?.hidden &&
        Boolean(document.querySelector('#resultBody .card-name')?.textContent),
      { timeout: 5000, label: 'skip to result' }
    );
    const afterSkip = await p2.evaluate(() => ({
      hidden: document.getElementById('resultOverlay')?.hidden,
      name: document.querySelector('#resultBody .card-name')?.textContent || '',
    }));
    await p2.keyboard.press('Escape');
    await waitFor(p2, () => document.getElementById('resultOverlay')?.hidden === true, {
      timeout: 5000,
      label: 'close result',
    });
    const closed = await p2.evaluate(() => document.getElementById('resultOverlay')?.hidden === true);
    const issues2 = await mon2.getIssues();
    check(
      '演出中按 Esc 先跳过演出',
      cutinShown && afterSkip.hidden === false && Boolean(afterSkip.name),
      `cutin ${cutinShown}，结果 ${afterSkip.name || '无'}`
    );
    check('再按一次才关掉结果层', closed && issues2.all.length === 0, `关闭 ${closed}，错误 ${issues2.all.length}`);
    await p2.close();
  }

  /* 4. 十连开着时按 Esc 关闭，且不重复计数 */
  {
    await page.click('.dock-btn[data-view="market"]');
    await page.click('[data-buy="ten"]');
    await page.waitForSelector('#tenOverlay:not([hidden])', { timeout: 10000 });
    const before = await page.evaluate(() => window.__mystica.save().pulls);
    await dismissTenOverlay(page);
    const after = await page.evaluate(() => ({
      pulls: window.__mystica.save().pulls,
      hidden: document.getElementById('tenOverlay')?.hidden,
    }));
    check('十连按 Esc 关闭且计数不变', after.hidden === true && after.pulls === before, JSON.stringify(after));
  }

  /* 5. 没有 Service Worker（老浏览器 / 策略禁用）：照常玩 */
  {
    const p5 = await browser.newPage({ viewport: VIEWPORTS.mobile });
    const mon5 = await attachMonitors(p5);
    await p5.addInitScript(() => {
      Reflect.deleteProperty(Navigator.prototype, 'serviceWorker');
    });
    await p5.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
    await waitForAppReady(p5, { timeout: 20000 });
    const before = await p5.evaluate(() => window.__mystica.save().pulls);
    await p5.click('#pouch');
    await p5.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 }).catch(() => {});
    const after = await p5.evaluate(() => ({
      pulls: window.__mystica.save().pulls,
      banner: [...document.querySelectorAll('body > pre')].some((p) => p.textContent.includes('加载失败')),
      failShown: !document.getElementById('loadFail')?.hidden,
    }));
    const issues5 = await mon5.getIssues();
    check(
      '没有 Service Worker 时照常能玩',
      after.pulls === before + 1 && !after.banner && !after.failShown && issues5.all.length === 0,
      `pulls ${before}→${after.pulls}，错误横幅 ${after.banner}，错误 ${issues5.all.length}`
    );
    await p5.close();
  }

  /* 6. SW 注册被拒：不该影响启动 */
  {
    const p6 = await browser.newPage({ viewport: VIEWPORTS.mobile });
    const mon6 = await attachMonitors(p6);
    await p6.addInitScript(() => {
      if (navigator.serviceWorker) {
        navigator.serviceWorker.register = () => Promise.reject(new Error('blocked by policy'));
      }
    });
    await p6.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
    await waitForAppReady(p6, { timeout: 20000 });
    const ok = await p6.evaluate(() => ({
      booted: !!window.__mystica,
      pool: document.getElementById('poolCount')?.textContent,
    }));
    const issues6 = await mon6.getIssues();
    check(
      'SW 注册失败不影响启动',
      ok.booted && ok.pool === '800' && issues6.all.length === 0,
      `pool ${ok.pool}，错误 ${issues6.all.length}`
    );
    await p6.close();
  }

  /* 7. 主流程零报错校验 */
  {
    const mainIssues = await mon.getIssues();
    check(
      '主流程 0 控制台/页面/网络/CSP 报错',
      mainIssues.all.length === 0,
      mainIssues.all.slice(0, 2).join(' | ') || '0 issues'
    );
    await page.close();
  }

  /* 8. 浏览器禁用存储（Safari 无痕、隐私拦截）：应当照常能玩，只是不落盘 */
  {
    const p3 = await browser.newPage({ viewport: VIEWPORTS.mobile });
    const mon3 = await attachMonitors(p3);
    await p3.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('storage disabled', 'SecurityError');
        },
      });
    });
    await p3.goto(base + '/index.html', { waitUntil: 'load' });
    await waitForAppReady(p3, { timeout: 20000 });
    const before = await p3.evaluate(() => window.__mystica.save().pulls);
    await p3.click('#pouch');
    await p3.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 }).catch(() => {});
    const after = await p3.evaluate(() => ({
      pulls: window.__mystica.save().pulls,
      name: document.querySelector('#resultBody .card-name')?.textContent || '',
    }));
    const issues3 = await mon3.getIssues();
    check(
      '禁用存储时仍能启动并抽卡',
      after.pulls === before + 1 && Boolean(after.name) && issues3.all.length === 0,
      `pulls ${before}→${after.pulls}，卡 ${after.name || '无'}，错误 ${issues3.all.length}`
    );
    await p3.close();
  }

  /* 9. 存储写满（QuotaExceededError）：不该影响继续玩 */
  {
    const p4 = await browser.newPage({ viewport: VIEWPORTS.mobile });
    const mon4 = await attachMonitors(p4);
    await p4.addInitScript(() => {
      const real = window.localStorage;
      const proxy = {
        getItem: (k) => real.getItem(k),
        removeItem: (k) => real.removeItem(k),
        clear: () => real.clear(),
        key: (i) => real.key(i),
        get length() {
          return real.length;
        },
        setItem() {
          throw new DOMException('quota', 'QuotaExceededError');
        },
      };
      Object.defineProperty(window, 'localStorage', { configurable: true, get: () => proxy });
    });
    await p4.goto(base + '/index.html', { waitUntil: 'load' });
    await waitForAppReady(p4, { timeout: 20000 });
    const before = await p4.evaluate(() => window.__mystica.save().pulls);
    await p4.click('#pouch');
    await p4.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 }).catch(() => {});
    const after = await p4.evaluate(() => window.__mystica.save().pulls);
    const issues4 = await mon4.getIssues();
    check(
      '存储写满时仍能继续抽卡',
      after === before + 1 && issues4.all.length === 0,
      `pulls ${before}→${after}，错误 ${issues4.all.length}`
    );
    await p4.close();
  }

  /* 10. 损坏的 localStorage 恢复（非法 JSON 与字段类型污染）：应当自愈并照常抽卡落盘 */
  for (const [label, payload] of [
    ['非法 JSON 存档自愈', '{corrupt json!!!'],
    [
      '字段污染存档自愈',
      JSON.stringify({ v: 999, pulls: 'NaN', stardust: -999, cards: null, fav: 123, pity: 'broken', quests: 'bad' }),
    ],
  ]) {
    const ctx = await browser.newContext({ viewport: VIEWPORTS.mobile });
    const pc = await ctx.newPage();
    const monC = await attachMonitors(pc);
    await pc.addInitScript(
      ({ k, v }) => {
        try {
          localStorage.setItem(k, v);
        } catch {}
      },
      { k: STORE_KEY, v: payload }
    );
    await pc.goto(base + '/index.html', { waitUntil: 'load' });
    await waitForAppReady(pc, { timeout: 20000 });
    const before = await pc.evaluate(() => {
      const s = window.__mystica.save();
      return { pulls: s.pulls, stardust: s.stardust, isObj: Boolean(s.cards && typeof s.cards === 'object') };
    });
    await pc.click('#pouch');
    await pc.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 });
    const after = await pc.evaluate((k) => {
      const s = window.__mystica.save();
      let persistedOk = false;
      try {
        persistedOk = JSON.parse(localStorage.getItem(k) || 'null')?.pulls === s.pulls;
      } catch {}
      return { pulls: s.pulls, stardust: s.stardust, persistedOk };
    }, STORE_KEY);
    const issuesC = await monC.getIssues();
    check(
      label,
      before.isObj &&
        before.pulls === 0 &&
        before.stardust >= 0 &&
        after.pulls === 1 &&
        after.persistedOk &&
        issuesC.all.length === 0,
      `pulls ${before.pulls}→${after.pulls} stardust=${after.stardust} persisted=${after.persistedOk} err=${issuesC.all.length}`
    );
    await ctx.close();
  }

  /* 11. 分享图（share.js）与存档导出/导入往返 */
  {
    const p7 = await browser.newPage({ viewport: VIEWPORTS.desktop });
    const mon7 = await attachMonitors(p7);

    await p7.addInitScript(() => {
      window.__shareCapture = null;
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function (...args) {
        if (this.download && typeof this.href === 'string' && this.href.startsWith('data:image/')) {
          window.__shareCapture = { download: this.download, href: this.href };
          return;
        }
        return origClick.apply(this, args);
      };
    });

    await p7.goto(base + '/index.html', { waitUntil: 'load' });
    await waitForAppReady(p7, { timeout: 20000 });

    const verifyPng = (expectedW, expectedH, minChars) =>
      p7.evaluate(
        async ({ expectedW, expectedH, minChars }) => {
          const cap = window.__shareCapture;
          if (!cap || typeof cap.href !== 'string') return { ok: false, reason: '未捕获到导出链接' };
          if (!cap.href.startsWith('data:image/png;base64,') || cap.href.length < minChars) {
            return { ok: false, reason: `data URL 异常（${cap.href.length} 字符）` };
          }
          const img = new Image();
          const loaded = await new Promise((resolve) => {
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
          const ok =
            img.naturalWidth === expectedW && img.naturalHeight === expectedH && nonZeroAlpha > 0 && colors.size >= 3;
          return {
            ok,
            download: cap.download,
            bytes: cap.href.length,
            w: img.naturalWidth,
            h: img.naturalHeight,
            colors: colors.size,
            toast: (document.getElementById('toast')?.textContent || '').trim(),
          };
        },
        { expectedW, expectedH, minChars }
      );

    // 11a. 单卡分享图
    await p7.click('#drawOne');
    await p7.waitForSelector('#resultOverlay:not([hidden])', { timeout: 10000 });
    await p7.waitForSelector('#resultBody [data-share]', { state: 'visible', timeout: 5000 });
    await p7.click('#resultBody [data-fav]');
    await p7.evaluate(() => {
      window.__shareCapture = null;
    });
    await p7.click('#resultBody [data-share]');
    await waitFor(p7, () => !!window.__shareCapture, { timeout: 10000, label: 'single share png' });
    const singleImg = await verifyPng(1040, 1640, 2000);
    const issues7a = await mon7.getIssues();
    check(
      '单卡分享图生成有效 PNG',
      singleImg.ok &&
        /^symbol-.+\.png$/.test(singleImg.download || '') &&
        singleImg.toast === '卡面已保存' &&
        issues7a.all.length === 0,
      `${singleImg.download || '无'} ${singleImg.w || 0}x${singleImg.h || 0} ${singleImg.bytes || 0}B toast=${singleImg.toast || ''} 错误=${issues7a.all.length}`
    );
    await dismissResultOverlay(p7);

    // 11b. 十连分享图
    await p7.click('.dock-btn[data-view="market"]');
    await p7.click('[data-buy="ten"]');
    await p7.waitForSelector('#tenOverlay:not([hidden])', { timeout: 10000 });
    await p7.evaluate(() => {
      window.__shareCapture = null;
    });
    await p7.click('#tenShare');
    await waitFor(p7, () => !!window.__shareCapture, { timeout: 10000, label: 'ten share png' });
    const tenImg = await verifyPng(2160, 1520, 5000);
    const issues7b = await mon7.getIssues();
    check(
      '十连分享图生成有效 PNG',
      tenImg.ok &&
        tenImg.download === 'symbols-ten.png' &&
        tenImg.toast === '十连图已保存' &&
        issues7b.all.length === 0,
      `${tenImg.download || '无'} ${tenImg.w || 0}x${tenImg.h || 0} ${tenImg.bytes || 0}B toast=${tenImg.toast || ''} 错误=${issues7b.all.length}`
    );
    await dismissTenOverlay(p7);

    // 11c. 存档导出 → 清空 → 导入往返（含刷新持久性校验）
    // renderHome 仅在激活主页视图时刷新 #uniqueCount，切回主页后再校验导出/清空/导入与刷新往返
    await p7.click('.dock-btn[data-view="home"]');
    await waitFor(p7, () => document.body.dataset.view === 'home', {
      timeout: 5000,
      label: 'home before save roundtrip',
    });
    const snapshot = () =>
      p7.evaluate(() => {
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

    await p7.click('#clearSave');
    const armedText = await p7.textContent('#clearSave');
    const midPulls = await p7.evaluate(() => window.__mystica.save().pulls);
    await p7.click('#clearSave');
    await waitFor(p7, () => !document.getElementById('dialog')?.open, { timeout: 5000, label: 'clear close' });
    const cleared = await snapshot();

    await p7.click('#openData');
    await p7.waitForSelector('#saveBox', { timeout: 5000 });
    await p7.fill('#saveBox', exportedRaw);
    await p7.click('#importSave');
    await waitFor(p7, () => !document.getElementById('dialog')?.open, { timeout: 5000, label: 'import close' });
    const restored = await snapshot();

    await p7.reload({ waitUntil: 'load' });
    await waitForAppReady(p7, { timeout: 20000 });
    const afterReload = await snapshot();
    const issues7c = await mon7.getIssues();

    const sameState = (a, b) =>
      a.pulls === b.pulls &&
      a.stardust === b.stardust &&
      a.exp === b.exp &&
      JSON.stringify(a.cards) === JSON.stringify(b.cards) &&
      JSON.stringify(a.fav) === JSON.stringify(b.fav) &&
      a.domUnique === String(a.unique) &&
      a.domDust === String(a.stardust);

    const clearedOk =
      armedText === '再点一次确认' &&
      midPulls === before.pulls &&
      cleared.pulls === 0 &&
      cleared.unique === 0 &&
      cleared.stardust === 220 &&
      cleared.fav.length === 0;
    const roundTripOk =
      before.unique > 0 &&
      before.fav.length === 1 &&
      clearedOk &&
      sameState(restored, before) &&
      sameState(afterReload, before) &&
      issues7c.all.length === 0;

    check(
      '存档导出/清空/导入往返还原收藏与星辰',
      roundTripOk,
      `原 ${before.unique}张/${before.stardust}星辰 → 清空 ${cleared.unique}张/${cleared.stardust}星辰 → 还原 ${restored.unique}张/${restored.stardust}星辰（刷新后 ${afterReload.unique}张/${afterReload.stardust}星辰），错误=${issues7c.all.length}`
    );
    await p7.close();
  }

  /* 12. 安全策略校验：5 个构建 HTML 页面均含有效 meta CSP（无 frame-ancestors）与 referrer，
         且无头浏览器加载所有页面 + 激活 Service Worker + 内联 poolIndex JSON 全程 0 违规 / 0 报错。 */
  {
    const p8 = await browser.newPage({ viewport: VIEWPORTS.desktop });
    const mon8 = await attachMonitors(p8);

    const allPages = [...STATIC_PAGES, '/index.html?sw=1'];
    const metaProblems = [];
    let swActive = false;
    let poolIndexOk = false;

    for (const path of allPages) {
      await p8.goto(base + path, { waitUntil: 'load' });
      if (path.startsWith('/index.html')) {
        await waitForAppReady(p8, { timeout: 20000 });
        const idxState = await p8.evaluate(async () => {
          const script = document.getElementById('poolIndex');
          let parsed = false;
          try {
            parsed = Boolean(script && script.type === 'application/json' && JSON.parse(script.textContent));
          } catch {}
          let active = false;
          if ('serviceWorker' in navigator) {
            const r = await navigator.serviceWorker.ready;
            active = Boolean(r?.active);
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
        };
      });
      if (!info.csp || /\bframe-ancestors\b/i.test(info.csp)) metaProblems.push(`${path}: meta CSP 异常`);
      if (info.ref !== 'strict-origin-when-cross-origin')
        metaProblems.push(`${path}: meta referrer=${info.ref || '无'}`);
    }

    const issues8 = await mon8.getIssues();
    check(
      '5 页 meta CSP/referrer 与 SW/poolIndex 零违规加载',
      metaProblems.length === 0 && poolIndexOk && swActive && issues8.all.length === 0,
      [...metaProblems, ...(poolIndexOk ? [] : ['poolIndex 异常']), ...(swActive ? [] : ['SW 未激活']), ...issues8.all]
        .slice(0, 3)
        .join(' | ') || '5/5 页 0 违规，SW active'
    );
    await p8.close();
  }
} finally {
  await browser.close();
  stop();
}

const failed = results.filter((x) => !x).length;
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
