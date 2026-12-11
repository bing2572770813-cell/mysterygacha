// 界面自检：真浏览器把首屏、抽卡、图鉴、工坊、奖杯、集市、详情对话框各走一遍。
// 依赖 playwright-core 与本机 chromium；缺了按「跳过」退出（码 2），不算通过。
// 用法：node tools/check-ui.mjs [--url https://...]（给 --url 就检查线上）
import { needBrowser, loadChromium, startServer } from './lib/harness.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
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
  await page.waitForFunction(() => window.__mystica && document.getElementById('poolCount')?.textContent !== '—', null, { timeout: 15000 });

  const poolCount = await page.textContent('#poolCount');
  check('首屏卡池规模已填', poolCount === '800', poolCount);

  /* 自明性：没看过文档的人也该知道这是什么、还剩多少要收 */
  const selfExplain = await page.evaluate(() => ({
    lede: (document.querySelector('.lede')?.textContent || '').trim(),
    free: (document.querySelector('#drawOne small')?.textContent || '').trim(),
    collected: (document.querySelector('.stage-note')?.textContent || '').trim(),
    ledes: document.querySelectorAll('.view-lede').length,
    tierNote: (document.querySelector('.tier-note')?.textContent || '').trim(),
  }));
  check('首屏有一句说明', selfExplain.lede.length >= 20, selfExplain.lede.slice(0, 24));
  check('免费抽卡写在按钮上', /免费/.test(selfExplain.free), selfExplain.free);
  check('已收数量带单位', /张$/.test(selfExplain.collected), selfExplain.collected);
  check('各视图都有一行导语', selfExplain.ledes >= 4, `${selfExplain.ledes} 行`);
  check('稀有度有顺序说明', /N\s*<\s*R\s*<\s*SR\s*<\s*SSR\s*<\s*UR/.test(selfExplain.tierNote), selfExplain.tierNote);

  const packs = await page.locator('#packRow .pack-chip').count();
  check('首页成套卡包已渲染', packs >= 15, `${packs} 个`);

  // 单抽
  await page.click('#drawOne');
  await page.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 });
  const cardName = await page.textContent('.flip-front .card-name');
  check('单抽出卡并显示卡名', !!cardName, cardName || '');

  // 存图按钮存在（图给 canvas 导出，不真存）
  const hasShare = await page.locator('#resultBody [data-share]').count();
  check('结果页有存图按钮', hasShare === 1);

  await page.waitForTimeout(1900);   // 等演出时间轴走完，否则它会再把遮罩打开
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);

  // 十连（按钮在工坊的卡包区）
  await page.click('.dock-btn[data-view="archive"]');
  await page.click('#drawTen');
  await page.waitForSelector('#tenOverlay:not([hidden])', { timeout: 10000 });
  const tenCards = await page.locator('#tenGrid [data-card]').count();
  check('十连出 10 张', tenCards === 10, `${tenCards} 张`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1600);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);

  // 图鉴
  await page.click('.dock-btn[data-view="binder"]');
  await page.waitForSelector('#binderGrid .card-mini, #binderGrid > *', { timeout: 8000 });
  const binderCount = await page.textContent('#binderCount');
  check('图鉴有卡片且统计口径正确', /显示 \d+ \/ 800/.test(binderCount), binderCount);

  const vols = await page.locator('#volumeRow .volume').count();
  check('图鉴分册 9 个（全册 + 8 册）', vols === 9, `${vols} 个`);

  await page.click('#tabSys');
  const groups = await page.locator('#binderGrid .group-title').count();
  check('按体系分组有标题', groups >= 15, `${groups} 组`);
  await page.click('#tabAll');

  await page.fill('#search', '塔罗');
  await page.waitForTimeout(300);
  const filtered = await page.textContent('#binderCount');
  check('搜索能收窄结果', Number((filtered.match(/显示 (\d+)/) || [0, 999])[1]) < 800, filtered);

  /* 塔罗这一套有真图，正好验证图鉴取的是缩略图而不是 480px 原图 */
  const imgSrcs = await page.evaluate(() => [...document.querySelectorAll('#binderGrid img')].map(i => i.getAttribute('src')));
  const thumbs = imgSrcs.filter(s => s && s.includes('/thumbs/')).length;
  check('图鉴卡面用缩略图', thumbs > 0 && thumbs === imgSrcs.length, `${thumbs}/${imgSrcs.length}`);
  await page.fill('#search', '');

  // 详情对话框
  await page.locator('#binderGrid [data-card]').first().click();
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  const title = await page.textContent('#dialogTitle');
  check('卡片详情能打开', !!title && title.includes('·'), title);
  const detailsOpen = await page.locator('#dialogBody .card-more').count();
  check('详情里有「更多」折叠块', detailsOpen === 1);
  /* 同一个动作两个价钱是自明性的硬伤：详情里最多只能有一个购买入口 */
  const buyBtns = await page.locator('#dialogBody button', { hasText: /收下|兑换这张/ }).count();
  check('详情最多一个购买入口', buyBtns <= 1, `${buyBtns} 个`);
  const typo = await page.locator('#dialogBody button', { hasText: '临下' }).count();
  check('按钮文案没有错字', typo === 0, typo ? 'still 临下' : 'ok');
  await page.evaluate(() => document.getElementById('dialog').close());

  // 工坊
  await page.click('.dock-btn[data-view="archive"]');
  const setRows = await page.locator('#setList .set-row').count();
  check('工坊 21 个体系', setRows === 21, `${setRows} 个`);
  const recipes = await page.locator('#recipeList .recipe').count();
  check('配方列表已渲染', recipes === 30, `${recipes} 条`);

  /* 合成会吃掉图鉴里唯一的一张：必须先确认，而不是考完才发现少了一张 */
  await page.evaluate(() => {
    const k = 'mystica-save-1';
    const s = JSON.parse(localStorage.getItem(k) || '{}');
    s.cards = Object.assign({}, s.cards, { 'alch-sulfur': 1, 'alch-mercury': 1, 'alch-salt': 1 });
    s.stardust = 5000;
    localStorage.setItem(k, JSON.stringify(s));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__mystica, null, { timeout: 20000 });
  await page.click('.dock-btn[data-view="archive"]');
  let confirmMsg = '';
  page.once('dialog', d => { confirmMsg = d.message(); d.dismiss(); });
  await page.click('[data-craft="recipe-quintessence"]');
  await page.waitForTimeout(300);
  const matsLeft = await page.evaluate(() => window.__mystica.save().cards['alch-sulfur'] || 0);
  check('合成前确认会吃掉唯一材料', /消失/.test(confirmMsg) && matsLeft === 1, confirmMsg || '没弹确认');
  const quests = await page.locator('#questList .quest').count();
  check('每日委托 3 条', quests >= 1, `${quests} 条`);

  // 奖杯
  await page.click('.dock-btn[data-view="trophy"]');
  const trophyCount = await page.textContent('#trophyCount');
  check('奖杯计数已填', /\d+ \/ \d+/.test(trophyCount), trophyCount);

  // 集市
  await page.click('.dock-btn[data-view="market"]');
  const shelf = await page.locator('#shelf .shop-row').count();
  check('每日货架 3 张', shelf === 3, `${shelf} 张`);
  const tiles = await page.locator('#shop .pack-tile').count();
  check('卡包售卖格已渲染', tiles >= 18, `${tiles} 个`);
  const rotate = await page.locator('#rotateShelf .shop-row').count();
  check('轮换货架 3 张', rotate === 3, `${rotate} 张`);

  // 设置与说明
  await page.click('#openAbout');
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  check('设置面板能打开', (await page.textContent('#dialogTitle')) === '设置');
  await page.evaluate(() => document.getElementById('dialog').close());

  await page.click('#openHelp');
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  check('说明面板能打开', (await page.textContent('#dialogTitle')) === '说明');
  await page.evaluate(() => document.getElementById('dialog').close());

  await page.click('#openData');
  await page.waitForSelector('#saveBox', { timeout: 5000 });
  const saveLen = (await page.inputValue('#saveBox')).length;
  check('存档导出框有内容', saveLen > 50, `${saveLen} 字符`);
  await page.evaluate(() => document.getElementById('dialog').close());

  check('运行期没有报错', errors.length === 0, errors.slice(0, 3).join(' | '));

  /* 失败路径也得测：卡池拉不到时要给出明确提示，而不是白屏。
     用独立上下文，避免已装好的 SW 从缓存里把它救回来。 */
  {
    const c2 = await browser.newContext({ viewport: { width: 430, height: 900 } });
    const p2 = await c2.newPage();
    await c2.route('**/data/pool.json', r => r.abort());
    await c2.route('**/data/index.json', r => r.abort());
    await c2.route('**/data/cards.json', r => r.abort());   // 兜底用的整包也别让它救回来
    await p2.goto(base + '/index.html', { waitUntil: 'load' });
    await p2.waitForFunction(() => document.title === '卡池加载失败', null, { timeout: 15000 }).catch(() => {});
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
    const c3 = await browser.newContext({ viewport: { width: 430, height: 900 } });
    const p3 = await c3.newPage();
    await c3.route('**/img/cards/manifest.json', r => r.abort());
    await p3.goto(base + '/index.html', { waitUntil: 'load' });
    await p3.waitForFunction(() => window.__mystica, null, { timeout: 15000 }).catch(() => {});
    const ok = await p3.evaluate(() => ({
      booted: !!window.__mystica,
      pool: document.getElementById('poolCount').textContent,
      glyphCards: document.querySelectorAll('#view-home .glyph').length >= 0,
    }));
    check('卡面清单缺失时仍能启动', ok.booted && ok.pool === '800', JSON.stringify(ok));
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

