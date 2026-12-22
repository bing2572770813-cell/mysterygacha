// 交互边界：连续启封、弹层键盘隔离、占阵幂等、无 SW/禁存储/写满存储、档案导出清空导入与 v1→v2 迁移。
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
    discovered: Object.keys(s.discovered || {}).length,
    history: (s.history || []).length,
    spreads: (s.spreads || []).length,
    fav: (s.fav || []).length,
  };
});

await page.goto(base + '/index.html', { waitUntil: 'load' });
await waitFor(page, () => window.__mystica, { timeout: 20000 });

/* 1. 静室启封与收藏：状态一致、无报错 */
{
  const before = await state();
  await page.click('#drawPlateBtn');
  await page.waitForSelector('#sanctuaryStage .specimen-sheet', { timeout: 8000 });
  const after = await state();
  check('静室启封记录发现与历史', after.discovered === before.discovered + 1 && after.history === before.history + 1,
    `discovered ${before.discovered}→${after.discovered}, history ${before.history}→${after.history}`);
}

/* 2. 对话框里按空格：不该触发抽签，也不该悄悄改收藏 */
{
  await page.click('.room-tab[data-view="archive"]');
  await page.waitForSelector('#archiveGroups .tradition-section', { timeout: 5000 });
  await page.locator('#archiveGroups [data-card], #archiveGroups [data-clue]').first().click();
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  const before = await state();
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  const after = await state();
  check('对话框里按空格不抽签、不改收藏', after.history === before.history && after.fav === before.fav,
    `history ${before.history}→${after.history}，收藏 ${before.fav}→${after.fav}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const closed = await page.evaluate(() => !document.getElementById('dialog').open);
  check('对话框按 Esc 正常关闭', closed === true, String(closed));
}

/* 3. 三牌占阵：全部启封幂等，不重复记录占阵历史 */
{
  await page.click('.room-tab[data-view="spread"]');
  await page.waitForSelector('#spreadMat .spread-slot', { timeout: 5000 });
  const before = await state();
  await page.click('#spreadRevealAll');
  await page.waitForSelector('#spreadSynthesis:not([hidden])', { timeout: 5000 });
  const mid = await state();
  const btnDisabled = await page.evaluate(() => document.getElementById('spreadRevealAll')?.disabled === true);
  check('三牌占阵全部启封仅记录一次且禁用重复点击',
    mid.spreads === before.spreads + 1 && btnDisabled,
    `spreads ${before.spreads}→${mid.spreads}, disabled=${btnDisabled}`);
}

/* 4. 没有 Service Worker（老浏览器 / 策略禁用）：照常运行 */
{
  const p5 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs5 = [];
  p5.on('pageerror', e => errs5.push(String(e)));
  await p5.addInitScript(() => {
    delete Navigator.prototype.serviceWorker;
  });
  await p5.goto(base + '/index.html?sw=1', { waitUntil: 'load' });
  await waitFor(p5, () => window.__mystica, { timeout: 20000 });
  const before = await p5.evaluate(() => window.__mystica.save().history.length);
  await p5.click('#drawPlateBtn');
  await p5.waitForSelector('#sanctuaryStage .specimen-sheet', { timeout: 8000 }).catch(() => {});
  const after = await p5.evaluate(() => ({
    history: window.__mystica.save().history.length,
    banner: [...document.querySelectorAll('body > pre')].some(p => p.textContent.includes('加载失败')),
    failShown: !document.getElementById('loadFail').hidden,
  }));
  check('没有 Service Worker 时照常运行', after.history === before + 1 && !after.banner && !after.failShown && errs5.length === 0,
    `history ${before}→${after.history}，错误横幅 ${after.banner}，错误 ${errs5.length}`);
  await p5.close();
}

/* 5. SW 注册被拒：不该影响启动 */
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

/* 6. 浏览器禁用存储（Safari 无痕、隐私拦截）：应当照常运行，只是不落盘 */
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
  const before = await p3.evaluate(() => window.__mystica.save().history.length);
  await p3.click('#drawPlateBtn');
  await p3.waitForSelector('#sanctuaryStage .specimen-sheet', { timeout: 8000 }).catch(() => {});
  const after = await p3.evaluate(() => ({
    history: window.__mystica.save().history.length,
    name: document.querySelector('#sanctuaryStage .specimen-name')?.textContent || '',
  }));
  check('禁用存储时仍能启动并启封图版', after.history === before + 1 && !!after.name && errs3.length === 0,
    `history ${before}→${after.history}，图版 ${after.name || '无'}，错误 ${errs3.length}`);
  await p3.close();
}

/* 7. 存储写满（QuotaExceededError）：不该影响继续浏览 */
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
  const before = await p4.evaluate(() => window.__mystica.save().history.length);
  await p4.click('#drawPlateBtn');
  await p4.waitForSelector('#sanctuaryStage .specimen-sheet', { timeout: 8000 }).catch(() => {});
  const after = await p4.evaluate(() => window.__mystica.save().history.length);
  check('存储写满时仍能继续启封图版', after === before + 1 && errs4.length === 0,
    `history ${before}→${after}，错误 ${errs4.length}`);
  await p4.close();
}

/* 8. 档案导出 → 二次确认重置 → 导入往返（含刷新持久性）与 v1→v2 旧档迁移 */
{
  const p7 = await browser.newPage({ viewport: { width: 430, height: 900 } });
  const errs7 = [];
  p7.on('pageerror', e => errs7.push(String(e)));
  p7.on('console', m => { if (m.type() === 'error') errs7.push('console: ' + m.text()); });

  await p7.goto(base + '/index.html', { waitUntil: 'load' });
  await waitFor(p7, () => window.__mystica, { timeout: 20000 });

  // 启封一张并收藏
  await p7.click('#drawPlateBtn');
  await p7.waitForSelector('#sanctuaryStage .specimen-sheet', { timeout: 8000 });
  await p7.locator('#sanctuaryStage .specimen-actions button', { hasText: '收藏至案头' }).click();

  const snapshot = () => p7.evaluate(() => {
    const s = window.__mystica.save();
    const sortedDisc = Object.fromEntries(Object.entries(s.discovered || {}).sort(([a], [b]) => a.localeCompare(b)));
    return {
      v: s.v,
      discovered: sortedDisc,
      unique: Object.keys(sortedDisc).length,
      fav: [...(s.fav || [])].sort(),
      sound: s.sound,
      hasLegacyStardust: 'stardust' in s,
      domCount: (document.getElementById('sanctuaryCount')?.textContent || '').trim(),
    };
  });

  const before = await snapshot();
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  const exportedRaw = await p7.inputValue('#saveBox');

  // 重置需两次点击确认：第一次仅进入确认态
  await p7.click('#clearSave');
  const armedText = await p7.textContent('#clearSave');
  const midUnique = await p7.evaluate(() => Object.keys(window.__mystica.save().discovered || {}).length);
  await p7.click('#clearSave');
  await waitFor(p7, () => !document.getElementById('dialog').open, { timeout: 5000 });
  const cleared = await snapshot();

  // 重新打开档案数据，粘贴导出的 JSON 并导入
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  await p7.fill('#saveBox', exportedRaw);
  await p7.click('#importSave');
  await waitFor(p7, () => !document.getElementById('dialog').open, { timeout: 5000 });
  const restored = await snapshot();

  // 刷新确认落盘
  await p7.reload({ waitUntil: 'load' });
  await waitFor(p7, () => window.__mystica, { timeout: 20000 });
  const afterReload = await snapshot();

  const sameState = (a, b) =>
    a.v === 2 && b.v === 2
    && JSON.stringify(a.discovered) === JSON.stringify(b.discovered)
    && JSON.stringify(a.fav) === JSON.stringify(b.fav);

  const clearedOk = armedText === '再点一次确认重置' && midUnique === before.unique
    && cleared.unique === 0 && cleared.fav.length === 0;
  const roundTripOk = before.unique > 0 && before.fav.length === 1
    && clearedOk && sameState(restored, before) && sameState(afterReload, before) && errs7.length === 0;

  check('档案导出/重置/导入往返还原已启藏品与收藏', roundTripOk,
    `原 ${before.unique}枚 → 重置 ${cleared.unique}枚 → 还原 ${restored.unique}枚（刷新后 ${afterReload.unique}枚），错误=${errs7.length}`);

  // 验证 v1 旧档无损迁移
  const legacyV1 = JSON.stringify({
    v: 1,
    cards: { 'tarot-01': 2, 'tarot-02': 1 },
    fav: ['tarot-01'],
    stardust: 999,
    pulls: 42,
    sound: false,
  });
  await p7.click('#openData');
  await p7.waitForSelector('#saveBox', { timeout: 5000 });
  await p7.fill('#saveBox', legacyV1);
  await p7.click('#importSave');
  await waitFor(p7, () => !document.getElementById('dialog').open, { timeout: 5000 });
  const migrated = await snapshot();
  const migrateOk = migrated.v === 2
    && migrated.discovered['tarot-01'] === 2
    && migrated.discovered['tarot-02'] === 1
    && migrated.fav.includes('tarot-01')
    && migrated.sound === false
    && !migrated.hasLegacyStardust
    && errs7.length === 0;
  check('旧版 v1 存档可无损迁移至 v2 且剥离抽卡字段', migrateOk,
    `v=${migrated.v} unique=${migrated.unique} fav=${migrated.fav.length} legacy=${migrated.hasLegacyStardust}`);

  await p7.close();
}

const mainCsp = await page.evaluate(() => window.__cspViolations || []);
cspViolations.push(...mainCsp);
check('全程没有报错', errors.length === 0 && cspViolations.length === 0,
  [...errors, ...cspViolations.map(v => 'CSP: ' + v)].slice(0, 2).join(' | '));

/* 9. 安全策略校验：5 个构建 HTML 页面均含有效 meta CSP（无 frame-ancestors）与 referrer，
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
