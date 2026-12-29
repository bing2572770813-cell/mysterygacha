// 界面与无障碍自检：真浏览器在桌面（1280x800）与移动（390x844）双视口下
// 覆盖全部主视图、静态页、键盘导航、焦点可见性、语义地标、字体加载与失败兜底路径。
// 依赖 playwright-core 与本机 chromium；缺了按「跳过」退出（码 2），不算通过。
// 用法：node tools/check-ui.mjs [--url https://...]（给 --url 就检查线上）
import { existsSync, readFileSync as readSrc } from 'node:fs';
import { arg, fromRoot } from './lib/common.mjs';
import {
  STATIC_PAGES,
  VIEWPORTS,
  attachMonitors,
  auditA11y,
  checkFocusVisible,
  dismissResultOverlay,
  dismissTenOverlay,
  loadChromium,
  needBrowser,
  startServer,
  waitFor,
  waitForAppReady,
} from './lib/harness.mjs';

/* 自检跟着发布开关走：功能关着就断言它确实隐藏，开着再跑它自己的用例 */
const FLAGS = readSrc(fromRoot('js/app/features.js'), 'utf8');
const ON = (k) => new RegExp(k + '\\s*:\\s*true').test(FLAGS);

const PORT = 8898;

const exe = needBrowser('界面自检');
const { chromium } = await loadChromium('界面自检');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`);
};

let base = arg('--url', '');
let server = null;
const usingBuiltDist = Boolean(base) || existsSync(fromRoot('dist'));
if (!base) {
  server = await startServer({ dir: usingBuiltDist ? 'dist' : '.', port: PORT });
  base = server.base;
}

const browser = await chromium.launch({ executablePath: exe, headless: true });

async function runViewportSuite(vpName, viewport) {
  const tag = `[${vpName} ${viewport.width}px]`;
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const mon = await attachMonitors(page);

  try {
    await page.goto(base + '/index.html', { waitUntil: 'load' });
    await waitForAppReady(page, { timeout: 15000 });

    const poolCount = await page.textContent('#poolCount');
    check(`${tag} 首屏卡池规模已填`, poolCount === '800', poolCount);

    // 字体加载校验（6 支子集 WOFF2 无加载失败）
    const fontStatus = await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded = [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family);
      return { total: document.fonts.size, failed: loaded };
    });
    check(
      `${tag} 字体无加载错误`,
      fontStatus.failed.length === 0,
      fontStatus.failed.length ? fontStatus.failed.join(', ') : `${fontStatus.total} faces ok`
    );

    // 首页无障碍地标、跳链、标题层级、横向溢出
    const homeA11y = await auditA11y(page);
    check(
      `${tag} 首页语义地标/层级/零溢出`,
      homeA11y.ok,
      homeA11y.ok ? `overflow=${homeA11y.metrics.overflow}px` : homeA11y.issues.join('；')
    );

    // 首页首屏（scrollY 0）：页脚全部 7 个工具链接与说明文案均在底部导航栏上方，不被 .dock 遮挡
    const footClearance = await page.evaluate(() => {
      const dock = document.querySelector('.dock');
      const links = [...document.querySelectorAll('.foot .link')];
      const note = document.querySelector('.foot-note');
      if (!dock || links.length === 0) return { ok: false, detail: 'missing dock or foot links' };
      const dockTop = dock.getBoundingClientRect().top;
      const overlapped = links
        .map((el) => ({ text: (el.textContent || '').trim(), bottom: el.getBoundingClientRect().bottom }))
        .filter((item) => item.bottom >= dockTop);
      const maxLinkBottom = Math.max(...links.map((el) => el.getBoundingClientRect().bottom));
      const noteBottom = note ? note.getBoundingClientRect().bottom : maxLinkBottom;
      const ok = window.scrollY === 0 && overlapped.length === 0 && noteBottom < dockTop;
      const gap = Math.round(dockTop - Math.max(maxLinkBottom, noteBottom));
      return {
        ok,
        detail: ok
          ? `${links.length} links + note clear dock by ${gap}px (dockTop=${Math.round(dockTop)})`
          : `scrollY=${window.scrollY} dockTop=${Math.round(dockTop)} noteBottom=${Math.round(noteBottom)} overlapped=${overlapped.map((i) => `${i.text}@${Math.round(i.bottom)}`).join(',')}`,
      };
    });
    check(`${tag} 首页页脚工具链与注脚不被底部导航遮挡`, footClearance.ok, footClearance.detail);

    /* 键盘导航：Tab 到跳链（可见焦点）→ Enter 进 #main → 键盘切换底部导航 → 键盘开/关弹窗 */
    await page.keyboard.press('Tab');
    const skipFocus = await checkFocusVisible(page);
    const onSkip = await page.evaluate(() => document.activeElement?.classList?.contains('skip-link') === true);
    await page.keyboard.press('Enter');
    const landedMain = await page.evaluate(() => document.activeElement?.id === 'main');
    check(
      `${tag} 键盘跳链与焦点可见`,
      onSkip && skipFocus.ok && landedMain,
      `skip=${onSkip} focus=${skipFocus.outline}/${skipFocus.boxShadow} main=${landedMain}`
    );

    await page.focus('.dock-btn[data-view="binder"]');
    await page.keyboard.press('Tab');
    const dockFocus = await checkFocusVisible(page);
    const nextDockView = await page.evaluate(() => document.activeElement?.dataset?.view || '');
    await page.keyboard.press('Enter');
    const switchedByKey = await page.evaluate(() => document.body.dataset.view === 'archive');
    check(
      `${tag} 键盘 Tab+Enter 切换视图`,
      nextDockView === 'archive' && dockFocus.ok && switchedByKey,
      `next=${nextDockView} focus=${dockFocus.ok} view=${switchedByKey}`
    );

    await page.focus('#openAbout');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#dialog[open]', { timeout: 5000 });
    const dialogTitle = await page.textContent('#dialogTitle');
    await page.keyboard.press('Escape');
    await waitFor(page, () => !document.getElementById('dialog')?.open, { timeout: 5000, label: 'dialog close' });
    check(`${tag} 键盘打开并 Esc 关闭弹窗`, dialogTitle === '设置', dialogTitle || '');

    // 回到主页跑全视图交互检查
    await page.click('.dock-btn[data-view="home"]');
    await waitFor(page, () => document.body.dataset.view === 'home', { timeout: 5000, label: 'home view' });

    if (vpName === 'mobile') {
      /* 自明性：没看过文档的人也该知道这是什么、还剩多少要收 */
      const selfExplain = await page.evaluate(() => ({
        lede: (document.querySelector('.lede')?.textContent || '').trim(),
        free: (document.querySelector('#drawOne small')?.textContent || '').trim(),
        collected: (document.querySelector('.stage-note')?.textContent || '').trim(),
        ledes: document.querySelectorAll('.view-lede').length,
        tierNote: (document.querySelector('.tier-note')?.textContent || '').trim(),
      }));
      check(`${tag} 首屏有一句说明`, selfExplain.lede.length >= 20, selfExplain.lede.slice(0, 24));
      check(`${tag} 免费抽卡写在按钮上`, /免费/.test(selfExplain.free), selfExplain.free);
      check(`${tag} 已收数量带单位`, /张$/.test(selfExplain.collected), selfExplain.collected);
      check(`${tag} 各视图都有一行导语`, selfExplain.ledes >= 4, `${selfExplain.ledes} 行`);
      check(
        `${tag} 稀有度有顺序说明`,
        /N\s*<\s*R\s*<\s*SR\s*<\s*SSR\s*<\s*UR/.test(selfExplain.tierNote),
        selfExplain.tierNote
      );

      const packsInWorkshop = await page.locator('#view-archive .pack-chip').count();
      check(`${tag} 工坊不再卖卡包（统一到市场）`, packsInWorkshop === 0, `${packsInWorkshop} 个`);
    }

    // 单抽
    await page.click('#drawOne');
    await page.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 });
    const cardName = await page.textContent('.flip-front .card-name');
    const hasShare = await page.locator('#resultBody [data-share]').count();
    check(
      `${tag} 单抽出卡并显示卡名与存图按钮`,
      Boolean(cardName) && hasShare === 1,
      `${cardName || '无'} / share=${hasShare}`
    );
    await dismissResultOverlay(page);

    // 十连（市场里的卡包格）
    await page.click('.dock-btn[data-view="market"]');
    await page.click('[data-buy="ten"]');
    await page.waitForSelector('#tenOverlay:not([hidden])', { timeout: 10000 });
    const tenCards = await page.locator('#tenGrid [data-card]').count();
    check(`${tag} 十连出 10 张`, tenCards === 10, `${tenCards} 张`);
    await dismissTenOverlay(page);

    // 图鉴
    await page.click('.dock-btn[data-view="binder"]');
    await page.waitForSelector('#binderGrid .card-mini, #binderGrid > *', { timeout: 8000 });
    await waitFor(
      page,
      () => {
        const imgs = [...document.querySelectorAll('#binderGrid img')];
        return imgs.length === 0 || imgs.every((i) => i.complete && i.naturalWidth > 0);
      },
      { timeout: 10000, label: 'binder thumbs loaded' }
    );
    const binderCount = await page.textContent('#binderCount');
    check(`${tag} 图鉴有卡片且统计口径正确`, /显示 \d+ \/ 800/.test(binderCount || ''), binderCount || '');

    const binderA11y = await auditA11y(page);
    check(
      `${tag} 图鉴视图零溢出与图片完整`,
      binderA11y.ok,
      binderA11y.ok
        ? `${binderA11y.metrics.totalImgs} imgs, overflow=${binderA11y.metrics.overflow}px`
        : binderA11y.issues.join('；')
    );

    const vols = await page.locator('#volumeRow .volume').count();
    check(`${tag} 图鉴分册 9 个（全册 + 8 册）`, vols === 9, `${vols} 个`);

    await page.click('#tabSys');
    const groups = await page.locator('#binderGrid .group-title').count();
    check(`${tag} 按体系分组有标题`, groups >= 15, `${groups} 组`);
    await page.click('#tabAll');

    await page.fill('#search', '塔罗');
    await waitFor(
      page,
      () => {
        const t = document.getElementById('binderCount')?.textContent || '';
        const m = t.match(/显示 (\d+)/);
        return m && Number(m[1]) < 800;
      },
      { timeout: 5000, label: 'search filter' }
    );
    const filtered = await page.textContent('#binderCount');
    check(`${tag} 搜索能收窄结果`, Number((filtered?.match(/显示 (\d+)/) || [0, 999])[1]) < 800, filtered || '');

    const imgSrcs = await page.evaluate(() =>
      [...document.querySelectorAll('#binderGrid img')].map((i) => i.getAttribute('src'))
    );
    const thumbs = imgSrcs.filter((s) => s?.includes('/thumbs/')).length;
    check(`${tag} 图鉴卡面用缩略图`, thumbs > 0 && thumbs === imgSrcs.length, `${thumbs}/${imgSrcs.length}`);
    await page.fill('#search', '');
    await waitFor(page, () => /显示 800 \/ 800/.test(document.getElementById('binderCount')?.textContent || ''), {
      timeout: 5000,
      label: 'search reset',
    });

    // 详情对话框
    await page.locator('#binderGrid [data-card]').first().click();
    await page.waitForSelector('#dialog[open]', { timeout: 5000 });
    const title = await page.textContent('#dialogTitle');
    const detailsOpen = await page.locator('#dialogBody .card-more').count();
    const buyBtns = await page.locator('#dialogBody button', { hasText: /收下|兑换这张/ }).count();
    const typo = await page.locator('#dialogBody button', { hasText: '临下' }).count();
    check(
      `${tag} 卡片详情结构与文案正确`,
      Boolean(title?.includes('·')) && detailsOpen === 1 && buyBtns <= 1 && typo === 0,
      `${title || '无'} more=${detailsOpen} buy=${buyBtns} typo=${typo}`
    );
    await page.keyboard.press('Escape');
    await waitFor(page, () => !document.getElementById('dialog')?.open, { timeout: 5000, label: 'card dialog close' });

    // 进度
    await page.click('.dock-btn[data-view="archive"]');
    await page.waitForSelector('#setList .set-row', { timeout: 5000 });
    const setRows = await page.locator('#setList .set-row').count();
    const synthRemoved = await page.evaluate(
      () => !document.getElementById('synthBlock') && !document.getElementById('recipeList')
    );
    const quests = await page.locator('#questList .quest').count();
    const questNames = await page.locator('#questList .quest-name').allTextContents();
    const archiveA11y = await auditA11y(page);
    check(
      `${tag} 进度页 21 体系/委托/无合成/地标/零溢出`,
      setRows === 21 &&
        synthRemoved &&
        quests >= 1 &&
        (ON('synth') || !questNames.some((n) => n.includes('合成'))) &&
        archiveA11y.ok,
      `sets=${setRows} quests=${quests} overflow=${archiveA11y.metrics.overflow}px`
    );

    // 奖杯
    await page.click('.dock-btn[data-view="trophy"]');
    await page.waitForSelector('#trophyList .trophy', { timeout: 5000 });
    const trophyCount = await page.textContent('#trophyCount');
    const trophyRows = await page.locator('#trophyList .trophy').count();
    const trophyNames = await page.locator('#trophyList .trophy-name').allTextContents();
    const trophySynthOk = ON('synth')
      ? trophyNames.some((n) => n.includes('转化') || n.includes('作坊'))
      : !trophyNames.some((n) => n.includes('转化') || n.includes('作坊'));
    const trophyA11y = await auditA11y(page);
    check(
      `${tag} 奖杯页计数/过滤/零溢出`,
      /\d+ \/ \d+/.test(trophyCount || '') && trophySynthOk && trophyA11y.ok,
      `${trophyCount} (${trophyRows} 个) overflow=${trophyA11y.metrics.overflow}px`
    );

    // 市场
    await page.click('.dock-btn[data-view="market"]');
    await page.waitForSelector('#shelf .shop-row', { timeout: 5000 });
    const shelf = await page.locator('#shelf .shop-row').count();
    const tiles = await page.locator('#shop .pack-tile').count();
    const rareTiles = await page.locator('#shop .pack-tile', { hasText: '稀有包' }).count();
    const rotateRemoved = await page.evaluate(
      () => !document.getElementById('rotateBlock') && !document.getElementById('rotateShelf')
    );
    const rareBtnExists = await page.evaluate(() => !!document.getElementById('drawRare'));
    const sortOk = await page.evaluate(() => {
      const sb = document.getElementById('sortBy');
      const fo = document.getElementById('filterOwned');
      const sq = document.getElementById('sortQueue');
      const visibleOpts = sb ? [...sb.options].filter((o) => !o.hidden).map((o) => o.value) : [];
      return Boolean(sb && fo && visibleOpts.includes('rarity-desc') && (!sq || sq.hidden));
    });
    const marketA11y = await auditA11y(page);
    check(
      `${tag} 市场页货架/卡包/筛选/零溢出`,
      shelf === 3 &&
        tiles >= 18 &&
        (ON('rarePack') ? rareTiles === 1 : rareTiles === 0) &&
        rotateRemoved &&
        !rareBtnExists &&
        sortOk &&
        marketA11y.ok,
      `shelf=${shelf} tiles=${tiles} rare=${rareTiles} overflow=${marketA11y.metrics.overflow}px`
    );

    // 说明与存档弹窗
    await page.click('#openHelp');
    await page.waitForSelector('#dialog[open]', { timeout: 5000 });
    const helpTitle = await page.textContent('#dialogTitle');
    await page.keyboard.press('Escape');
    await waitFor(page, () => !document.getElementById('dialog')?.open, { timeout: 5000, label: 'help dialog close' });

    await page.click('#openData');
    await page.waitForSelector('#saveBox', { timeout: 5000 });
    const saveLen = (await page.inputValue('#saveBox')).length;
    await page.keyboard.press('Escape');
    await waitFor(page, () => !document.getElementById('dialog')?.open, { timeout: 5000, label: 'data dialog close' });
    check(`${tag} 说明与存档导出弹窗正常`, helpTitle === '说明' && saveLen > 50, `help=${helpTitle} save=${saveLen}B`);

    // 静态页（about / privacy / sources / 404）双视口无障碍、零溢出、动态统计与导航校验
    const staticIssues = [];
    for (const path of STATIC_PAGES) {
      await page.goto(base + path, { waitUntil: 'load' });
      const a11y = await auditA11y(page);
      if (!a11y.ok) staticIssues.push(`${path}: ${a11y.issues.join(',')}`);

      // 键盘跳链焦点可见
      await page.keyboard.press('Tab');
      const kf = await checkFocusVisible(page);
      const isSkip = await page.evaluate(() => document.activeElement?.classList?.contains('skip-link') === true);
      if (!isSkip || !kf.ok) staticIssues.push(`${path}: skip-link 焦点异常`);

      if (usingBuiltDist) {
        const bodyText = await page.evaluate(() => document.body.innerText || '');
        if (/\{\{[a-zA-Z0-9_]+\}\}/.test(bodyText)) staticIssues.push(`${path}: 残留占位符`);
        if (path === '/about.html' && !bodyText.includes('800 张卡')) staticIssues.push(`${path}: 缺 800 张卡统计`);
        if (path === '/sources.html' && (!bodyText.includes('800 / 800') || !bodyText.includes('6 支字体'))) {
          staticIssues.push(`${path}: 缺动态 800/800 或 6 支字体统计`);
        }
      }
    }
    check(
      `${tag} 4 个静态页地标/跳链/统计/零溢出`,
      staticIssues.length === 0,
      staticIssues.length ? staticIssues.slice(0, 3).join(' | ') : '4/4 ok'
    );

    const issues = await mon.getIssues();
    check(
      `${tag} 全程 0 控制台/页面/网络/CSP 报错`,
      issues.all.length === 0,
      issues.all.slice(0, 3).join(' | ') || '0 issues'
    );
  } finally {
    await context.close();
  }
}

try {
  await runViewportSuite('desktop', VIEWPORTS.desktop);
  await runViewportSuite('mobile', VIEWPORTS.mobile);

  /* 失败路径：卡池拉不到时要给出明确提示，而不是白屏。
     用独立上下文，避免已装好的 SW 从缓存里把它救回来。 */
  {
    const c2 = await browser.newContext({ viewport: VIEWPORTS.mobile });
    const p2 = await c2.newPage();
    await c2.route('**/data/pool.json', (r) => r.abort());
    await c2.route('**/data/index.json', (r) => r.abort());
    await c2.route('**/data/cards.json', (r) => r.abort());
    await p2.goto(base + '/index.html', { waitUntil: 'load' });
    await waitFor(p2, () => document.title === '卡池加载失败', { timeout: 15000, label: 'loadFail title' }).catch(
      () => {}
    );
    const fail = await p2.evaluate(() => ({
      title: document.title,
      shown: !document.getElementById('loadFail')?.hidden,
      retry: !!document.getElementById('loadRetry'),
    }));
    check('卡池拉不到时给出错误提示', fail.title === '卡池加载失败' && fail.shown && fail.retry, JSON.stringify(fail));
    await c2.close();
  }

  /* 卡面清单缺失时应当安静退回字形，不影响抽卡 */
  {
    const c3 = await browser.newContext({ viewport: VIEWPORTS.mobile });
    const p3 = await c3.newPage();
    const mon3 = await attachMonitors(p3, {
      ignoreFailedUrl: (url) => url.includes('/img/cards/manifest.json'),
    });
    await c3.route('**/img/cards/manifest.json', (r) => r.abort());
    await p3.goto(base + '/index.html', { waitUntil: 'load' });
    await waitForAppReady(p3, { timeout: 15000 }).catch(() => {});
    const ok = await p3.evaluate(() => ({
      booted: !!window.__mystica,
      pool: document.getElementById('poolCount')?.textContent,
    }));
    const issues3 = await mon3.getIssues();
    check(
      '卡面清单缺失时仍能启动',
      ok.booted && ok.pool === '800' && issues3.pageErrors.length === 0,
      `${JSON.stringify(ok)} pageErr=${issues3.pageErrors.length}`
    );
    await c3.close();
  }
} catch (e) {
  check('流程跑通', false, e.message);
} finally {
  await browser.close();
  if (server) server.stop();
}

const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
