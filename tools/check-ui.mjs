// 界面自检：真浏览器把田野目录、每日沉思引题、单抽/三牌展阅、分面检索、线索签解锁、双版对照台与错误态各走一遍。
// 依赖 playwright-core 与本机 chromium；缺了按「跳过」退出（码 2），不算通过。
// 用法：node tools/check-ui.mjs [--url https://...]（给 --url 就检查线上）
import { arg } from './lib/common.mjs';
import { needBrowser, loadChromium, startServer } from './lib/harness.mjs';

const PORT = 8898;

const exe = needBrowser('界面自检');
const { chromium } = await loadChromium('界面自检');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`);
};

let base = arg('--url', '');
let server = null;
if (!base) {
  server = await startServer({ dir: '.', port: PORT });
  base = server.base;
}

const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage({ viewport: { width: 430, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

try {
  await page.goto(base + '/index.html', { waitUntil: 'load' });
  await page.waitForFunction(
    () => window.__mystica && (document.getElementById('headerProgress')?.textContent || '').includes('/ 800'),
    null,
    { timeout: 15000 },
  );

  const headerProgress = (await page.textContent('#headerProgress'))?.trim() || '';
  check('首屏档案规模已填', headerProgress.includes('/ 800'), headerProgress);

  /* 自明性与零抽卡净度 */
  const selfExplain = await page.evaluate(() => ({
    sub: (document.querySelector('.masthead-sub')?.textContent || '').trim(),
    dailyTitle: (document.querySelector('#dailyBanner .daily-title')?.textContent || '').trim(),
    dailyQ: (document.querySelector('#dailyBanner .daily-question')?.textContent || '').trim(),
    bodyText: document.body.innerText || '',
  }));
  check('首屏有博物学副标题说明', selfExplain.sub.length >= 16, selfExplain.sub.slice(0, 28));
  check('每日沉思引题已渲染', selfExplain.dailyTitle.length > 0 && selfExplain.dailyQ.length >= 10, selfExplain.dailyTitle);
  const gachaLeak = /(十连|保底|星辰|奖杯|\bSSR\b|\bUR\b)/.test(selfExplain.bodyText);
  check('界面不含抽卡/稀有度词条', !gachaLeak, gachaLeak ? '检测到抽卡术语' : 'clean');

  // 单张静观抽取
  await page.click('#btnDrawSingle');
  await page.waitForSelector('#ritualDrawer:not([hidden]) .single-draw-card', { timeout: 8000 });
  const singleTitle = (await page.textContent('.single-draw-title'))?.trim() || '';
  check('单张静观抽取并显示图版名', !!singleTitle, singleTitle);

  // 三牌展阅（过去 / 现在 / 未来）
  await page.click('#btnDrawSpread');
  await page.waitForSelector('#ritualDrawer:not([hidden]) .spread-grid .spread-card', { timeout: 8000 });
  const spreadCards = await page.locator('#ritualDrawer .spread-card').count();
  check('三牌展阅出 3 张图版', spreadCards === 3, `${spreadCards} 张`);
  await page.click('#btnCloseDrawer');
  await page.waitForFunction(() => Boolean(document.getElementById('ritualDrawer')?.hidden), null, { timeout: 5000 });

  // 田野目录与实时分面检索
  const catalogCount = (await page.textContent('#catalogCount'))?.trim() || '';
  check('田野目录显示 800 条档案', /检出 800 \/ 800 条田野档案/.test(catalogCount), catalogCount);

  const tradTabs = await page.locator('#traditionTabs .index-tab').count();
  check('文化传统分栏已渲染', tradTabs >= 20, `${tradTabs} 栏`);

  const motifChips = await page.locator('#motifFacets .motif-chip').count();
  check('比较图像母题标签已渲染', motifChips >= 11, `${motifChips} 项`);

  const statusPills = await page.locator('#statusFacets .status-pill').count();
  check('建档状态筛选 4 项', statusPills === 4, `${statusPills} 项`);

  await page.fill('#catalogSearch', '塔罗');
  await page.waitForTimeout(200);
  const filteredCount = (await page.textContent('#catalogCount'))?.trim() || '';
  const matchNum = Number((filteredCount.match(/检出 (\d+)/) || [0, 999])[1]);
  check('实时搜索能收窄结果', matchNum > 0 && matchNum < 800, filteredCount);

  await page.click('#catalogClearBtn');
  await page.waitForTimeout(150);

  // 线索签点击解锁 + 详签弹窗
  const clueCard = page.locator('#catalogGrid .index-card.is-clue').first();
  await clueCard.locator('button').first().click();
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  const dialogTitle = (await page.textContent('#dialogTitle'))?.trim() || '';
  check('线索签可解锁并打开详签', /^CAT\.\d{3}\s*·/.test(dialogTitle), dialogTitle);
  const metaItems = await page.locator('#dialogBody .detail-meta-item').count();
  check('详签包含完整元数据网格', metaItems === 8, `${metaItems} 项`);
  await page.click('#dialogClose');
  await page.waitForFunction(() => !document.getElementById('dialog')?.open, null, { timeout: 5000 });

  // 验证已建档目录卡片使用缩略图而非原图
  await page.click('#statusFacets .status-pill[data-status="discovered"]');
  await page.waitForTimeout(150);
  const imgSrcs = await page.evaluate(() => [...document.querySelectorAll('#catalogGrid img')].map(i => i.getAttribute('src')));
  const thumbs = imgSrcs.filter(s => s && s.includes('/thumbs/')).length;
  check('目录已建档卡面用缩略图', thumbs > 0 && thumbs === imgSrcs.length, `${thumbs}/${imgSrcs.length}`);
  await page.click('#statusFacets .status-pill[data-status="all"]');

  // 双版对照台
  await page.click('.nav-tab[data-view="compare"]');
  await page.waitForSelector('#btnRandomPair', { timeout: 5000 });
  await page.click('#btnRandomPair');
  await page.waitForSelector('#compareDesk .compare-analysis', { timeout: 8000 });
  const filledSlots = await page.locator('#compareDesk .compare-slot.is-filled').count();
  const tableRows = await page.locator('#compareDesk .compare-table tbody tr').count();
  check('随机跨传统对照渲染双版与对照表', filledSlots === 2 && tableRows >= 8, `${filledSlots} 栏 / ${tableRows} 行`);

  const beforeSwap = await page.evaluate(() => [...document.querySelectorAll('#compareDesk .compare-slot')].map(el => el.dataset.card));
  await page.click('#btnSwapPair');
  const afterSwap = await page.evaluate(() => [...document.querySelectorAll('#compareDesk .compare-slot')].map(el => el.dataset.card));
  check('双版对照台支持左右交换', beforeSwap[0] === afterSwap[1] && beforeSwap[1] === afterSwap[0], `${beforeSwap.join('×')} → ${afterSwap.join('×')}`);

  // 编目说明与档案数据弹窗
  await page.click('#openHelp');
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  check('编目说明面板能打开', (await page.textContent('#dialogTitle')) === '档案编目说明');
  await page.click('#dialogClose');

  await page.click('#openData');
  await page.waitForSelector('#saveBox', { timeout: 5000 });
  const saveRaw = await page.inputValue('#saveBox');
  let saveV = 0;
  try { saveV = JSON.parse(saveRaw).v; } catch {}
  check('档案导出框有 v2 JSON 内容', saveRaw.length > 50 && saveV === 2, `v${saveV} / ${saveRaw.length} 字符`);
  await page.click('#dialogClose');

  check('运行期没有报错', errors.length === 0, errors.slice(0, 3).join(' | '));

  /* 失败路径：卡池拉不到时要给出明确提示，而不是白屏。 */
  {
    const c2 = await browser.newContext({ viewport: { width: 430, height: 900 } });
    const p2 = await c2.newPage();
    await c2.route('**/data/pool.json', r => r.abort());
    await c2.route('**/data/index.json', r => r.abort());
    await c2.route('**/data/cards.json', r => r.abort());
    await p2.goto(base + '/index.html', { waitUntil: 'load' });
    await p2.waitForFunction(() => document.title === '档案目录加载失败', null, { timeout: 15000 }).catch(() => {});
    const fail = await p2.evaluate(() => ({
      title: document.title,
      shown: !document.getElementById('loadFail')?.hidden,
      retry: !!document.getElementById('loadRetry'),
    }));
    check('卡池拉不到时给出错误提示', fail.title === '档案目录加载失败' && fail.shown && fail.retry, JSON.stringify(fail));
    await c2.close();
  }

  /* 卡面清单缺失时应当安静退回字形，不影响启动与查阅 */
  {
    const c3 = await browser.newContext({ viewport: { width: 430, height: 900 } });
    const p3 = await c3.newPage();
    await c3.route('**/img/cards/manifest.json', r => r.abort());
    await p3.goto(base + '/index.html', { waitUntil: 'load' });
    await p3.waitForFunction(() => window.__mystica, null, { timeout: 15000 }).catch(() => {});
    const ok = await p3.evaluate(() => ({
      booted: !!window.__mystica,
      size: window.__mystica?.catalog?.size || 0,
      progress: document.getElementById('headerProgress')?.textContent || '',
    }));
    check('卡面清单缺失时仍能启动', ok.booted && ok.size === 800, JSON.stringify(ok));
    await c3.close();
  }
} catch (e) {
  check('流程跑通', false, e.message);
} finally {
  await browser.close();
  if (server) server.stop();
}

const failed = results.filter(r => !r.ok).length;
console.log(failed ? `\n${failed} 项失败` : `\n全部通过（${results.length} 项）`);
process.exit(failed ? 1 : 0);
