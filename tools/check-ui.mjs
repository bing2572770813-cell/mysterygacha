// 界面自检：真浏览器把静室抽签、三牌占阵、线索典藏、藏品/线索详情、设置与错误态各走一遍。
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
  await page.waitForFunction(() => window.__mystica && /800/.test(document.getElementById('sanctuaryCount')?.textContent || ''), null, { timeout: 15000 });

  const poolSize = await page.evaluate(() => window.__mystica.pool.size);
  check('首屏藏品目录规模为 800', poolSize === 800, String(poolSize));

  /* 自明性与零抽卡（Route B）检查 */
  const selfExplain = await page.evaluate(() => ({
    title: (document.querySelector('.brand-title')?.textContent || '').trim(),
    sub: (document.querySelector('.brand-sub')?.textContent || '').trim(),
    tabs: document.querySelectorAll('.room-tab').length,
    intros: document.querySelectorAll('.room-intro').length,
    count: (document.getElementById('sanctuaryCount')?.textContent || '').trim(),
    hasGachaDom: Boolean(document.getElementById('stardust') || document.getElementById('shop') || document.getElementById('trophyList')),
  }));
  check('首屏标题与导语完整', selfExplain.title === '静谧圣物匣' && selfExplain.sub.length >= 10, selfExplain.title);
  check('三室导航齐全', selfExplain.tabs === 3 && selfExplain.intros === 3, `${selfExplain.tabs} 室`);
  check('静室计数口径正确', /已启藏品 0 \/ 800/.test(selfExplain.count), selfExplain.count);
  check('已彻底剥离旧版抽卡与货币控件', selfExplain.hasGachaDom === false, String(selfExplain.hasGachaDom));

  // 一 · 静室抽签
  await page.click('#drawPlateBtn');
  await page.waitForSelector('#sanctuaryStage .specimen-sheet', { timeout: 8000 });
  const firstDraw = await page.evaluate(() => ({
    name: (document.querySelector('#sanctuaryStage .specimen-name')?.textContent || '').trim(),
    meaning: (document.querySelector('#sanctuaryStage .specimen-meaning')?.textContent || '').trim(),
    count: (document.getElementById('sanctuaryCount')?.textContent || '').trim(),
  }));
  check('静室抽签启封图版并更新计数', !!firstDraw.name && firstDraw.meaning.length > 0 && /已启藏品 1 \/ 800/.test(firstDraw.count),
    `${firstDraw.name} · ${firstDraw.count}`);

  // 收藏至案头
  const favBtn = page.locator('#sanctuaryStage .specimen-actions button', { hasText: '收藏至案头' });
  await favBtn.click();
  const favAfter = await page.locator('#sanctuaryStage .specimen-actions button', { hasText: '已藏于案头' }).count();
  check('静室图版可收藏至案头', favAfter === 1);

  // 再启一签
  await page.click('#drawPlateBtn');
  await page.waitForFunction(() => /已启藏品 2 \/ 800/.test(document.getElementById('sanctuaryCount')?.textContent || ''), null, { timeout: 5000 });
  const secondCount = await page.textContent('#sanctuaryCount');
  check('再启一签不重复抽到同一张', /已启藏品 2 \/ 800/.test(secondCount || ''), secondCount || '');

  // 二 · 三牌占阵
  await page.click('.room-tab[data-view="spread"]');
  await page.waitForSelector('#spreadMat .spread-slot', { timeout: 5000 });
  const sealedSlots = await page.locator('#spreadMat .spread-slot.is-sealed').count();
  check('三牌占阵初始铺设 3 枚未启封图版', sealedSlots === 3, `${sealedSlots} 枚`);

  await page.click('#spreadMat .spread-card-back[data-slot="0"]');
  const revealedOne = await page.locator('#spreadMat .spread-slot.is-revealed').count();
  check('可逐枚启封占阵图版', revealedOne === 1, `${revealedOne} 枚`);

  await page.click('#spreadRevealAll');
  await page.waitForSelector('#spreadSynthesis:not([hidden])', { timeout: 5000 });
  const spreadDone = await page.evaluate(() => ({
    revealed: document.querySelectorAll('#spreadMat .spread-slot.is-revealed').length,
    synthTitle: (document.querySelector('#spreadSynthesis .synthesis-title')?.textContent || '').trim(),
    disclaimer: (document.querySelector('#spreadSynthesis .synthesis-disclaimer')?.textContent || '').trim(),
  }));
  check('全部启封后呈示三牌结构映照',
    spreadDone.revealed === 3 && spreadDone.synthTitle === '三牌结构映照' && spreadDone.disclaimer.length > 0,
    `${spreadDone.revealed} 枚 · ${spreadDone.synthTitle}`);

  await page.click('#spreadDeal');
  const redealtSealed = await page.locator('#spreadMat .spread-slot.is-sealed').count();
  const synthHidden = await page.evaluate(() => document.getElementById('spreadSynthesis')?.hidden === true);
  check('布设新阵重置三枚图版并收起映照', redealtSealed === 3 && synthHidden, `sealed=${redealtSealed}`);

  // 三 · 线索典藏
  await page.click('.room-tab[data-view="archive"]');
  await page.waitForSelector('#archiveGroups .tradition-section', { timeout: 8000 });
  const archiveCount = await page.textContent('#archiveCount');
  check('线索典藏统计口径正确', /当前检索 800 \/ 800 枚/.test(archiveCount || ''), archiveCount || '');

  const tradOptions = await page.locator('#archiveTradition option').count();
  check('文化传统下拉涵盖全部传统', tradOptions >= 20, `${tradOptions} 项`);

  // 切换到「已启藏品」
  await page.click('#filterDiscovered');
  await page.waitForSelector('#archiveGroups .archive-plate', { timeout: 5000 });
  const discInfo = await page.evaluate(() => {
    const plates = document.querySelectorAll('#archiveGroups .archive-plate').length;
    const imgs = [...document.querySelectorAll('#archiveGroups .archive-plate img')].map(i => i.getAttribute('src') || '');
    const thumbs = imgs.filter(s => s.includes('/thumbs/')).length;
    return { plates, imgCount: imgs.length, thumbs };
  });
  check('已启藏品筛选亮起博物馆图版并使用缩略图',
    discInfo.plates >= 2 && (discInfo.imgCount === 0 || discInfo.thumbs === discInfo.imgCount),
    `${discInfo.plates} 枚，缩略图 ${discInfo.thumbs}/${discInfo.imgCount}`);

  // 详情对话框（已启藏品）
  await page.locator('#archiveGroups .archive-plate').first().click();
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  const plateDialog = await page.evaluate(() => ({
    title: (document.getElementById('dialogTitle')?.textContent || '').trim(),
    hasSpecimen: Boolean(document.querySelector('#dialogBody .specimen-dialog')),
    hasBuy: [...document.querySelectorAll('#dialogBody button')].some(b => /收下|兑换/.test(b.textContent || '')),
  }));
  check('已启藏品详情弹窗正常且无购买入口',
    plateDialog.title.includes('·') && plateDialog.hasSpecimen && !plateDialog.hasBuy,
    plateDialog.title);
  await page.evaluate(() => document.getElementById('dialog').close());

  // 切换到「案头收藏」
  await page.click('#filterFav');
  const favPlates = await page.locator('#archiveGroups .archive-plate').count();
  check('案头收藏筛选准确', favPlates === 1, `${favPlates} 枚`);

  // 切回全部线索并测试搜索 + 未遇逢线索笺弹窗
  await page.click('#filterAllClues');
  await page.fill('#archiveSearch', '塔罗');
  await page.waitForTimeout(250);
  const filtered = await page.textContent('#archiveCount');
  const filteredNum = Number((filtered?.match(/当前检索 (\d+)/) || [0, 999])[1]);
  check('检索能收窄藏品与线索结果', filteredNum > 0 && filteredNum < 800, filtered || '');
  await page.fill('#archiveSearch', '');
  await page.waitForTimeout(250);

  await page.locator('#archiveGroups .clue-slip').first().click();
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  const clueTitle = (await page.textContent('#dialogTitle')) || '';
  check('未遇逢线索笺可打开档案线索弹窗', clueTitle.startsWith('档案线索 ·'), clueTitle);
  await page.evaluate(() => document.getElementById('dialog').close());

  // 页脚面板：设置、馆藏说明、档案数据
  await page.click('#openSettings');
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  check('设置面板能打开', (await page.textContent('#dialogTitle')) === '设置');
  await page.evaluate(() => document.getElementById('dialog').close());

  await page.click('#openHelp');
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  check('馆藏说明面板能打开', (await page.textContent('#dialogTitle')) === '馆藏说明');
  await page.evaluate(() => document.getElementById('dialog').close());

  await page.click('#openData');
  await page.waitForSelector('#saveBox', { timeout: 5000 });
  const saveRaw = await page.inputValue('#saveBox');
  check('档案数据导出框包含 v2 存档', saveRaw.length > 50 && saveRaw.includes('"v":2'), `${saveRaw.length} 字符`);
  await page.evaluate(() => document.getElementById('dialog').close());

  check('运行期没有报错', errors.length === 0, errors.slice(0, 3).join(' | '));

  /* 失败路径：目录拉不到时要给出明确提示，而不是白屏。
     用独立上下文，避免已装好的 SW 从缓存里把它救回来。 */
  {
    const c2 = await browser.newContext({ viewport: { width: 430, height: 900 } });
    const p2 = await c2.newPage();
    await c2.route('**/data/pool.json', r => r.abort());
    await c2.route('**/data/index.json', r => r.abort());
    await c2.route('**/data/cards.json', r => r.abort());
    await p2.goto(base + '/index.html', { waitUntil: 'load' });
    await p2.waitForFunction(() => document.title.includes('目录加载失败'), null, { timeout: 15000 }).catch(() => {});
    const fail = await p2.evaluate(() => ({
      title: document.title,
      shown: !document.getElementById('loadFail')?.hidden,
      retry: !!document.getElementById('loadRetry'),
    }));
    check('目录拉不到时给出错误提示', fail.title.includes('目录加载失败') && fail.shown && fail.retry, JSON.stringify(fail));
    await c2.close();
  }

  /* 卡面清单缺失时应当安静退回字形，不影响启动 */
  {
    const c3 = await browser.newContext({ viewport: { width: 430, height: 900 } });
    const p3 = await c3.newPage();
    await c3.route('**/img/cards/manifest.json', r => r.abort());
    await p3.goto(base + '/index.html', { waitUntil: 'load' });
    await p3.waitForFunction(() => window.__mystica, null, { timeout: 15000 }).catch(() => {});
    const ok = await p3.evaluate(() => ({
      booted: !!window.__mystica,
      pool: window.__mystica?.pool?.size || 0,
    }));
    check('图版清单缺失时仍能启动', ok.booted && ok.pool === 800, JSON.stringify(ok));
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
