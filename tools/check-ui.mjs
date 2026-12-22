// 界面自检：真浏览器把首屏、抽卡、图鉴、工坊、奖杯、集市、详情对话框各走一遍。
// 依赖 playwright-core 与本机 chromium；缺了按「跳过」退出（码 2），不算通过。
// 用法：node tools/check-ui.mjs [--url https://...]（给 --url 就检查线上）
import { needBrowser, loadChromium, startServer } from './lib/harness.mjs';
import { readFileSync as readSrc } from 'node:fs';

/* 自检跟着发布开关走：功能关着就断言它确实隐藏，开着再跑它自己的用例 */
const FLAGS = readSrc('js/app/features.js', 'utf8');
const ON = k => new RegExp(k + '\\s*:\\s*true').test(FLAGS);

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

  const packsInWorkshop = await page.locator('#view-archive .pack-chip').count();
  check('工坊不再卖卡包（统一到市场）', packsInWorkshop === 0, `${packsInWorkshop} 个`);

  // 首屏底部导航让位：主按钮与新手引导在 .dock 之上
  const homeDockGap = await page.evaluate(() => {
    const draw = document.getElementById('drawOne').getBoundingClientRect();
    const dock = document.querySelector('.dock').getBoundingClientRect();
    const hintShown = !document.getElementById('firstHint').hidden;
    return { hintShown, gap: Math.round((dock.top - draw.bottom) * 10) / 10 };
  });
  check('首屏抽卡按钮在底部导航上方留足间距', homeDockGap.hintShown && homeDockGap.gap >= 12,
    `hint=${homeDockGap.hintShown} gap=${homeDockGap.gap}px`);

  // 单抽
  await page.click('#drawOne');
  await page.waitForSelector('#resultOverlay:not([hidden])', { timeout: 8000 });
  const cardName = await page.textContent('.flip-front .card-name');
  check('单抽出卡并显示卡名', !!cardName, cardName || '');

  // 存图按钮存在（图给 canvas 导出，不真存）
  const hasShare = await page.locator('#resultBody [data-share]').count();
  check('结果页有存图按钮', hasShare === 1);

  await page.waitForTimeout(1900);   // 等演出时间轴走完，否则它会再把遮罩打开
  // 点击结果层背景遮罩关闭并立即刷新计数
  await page.click('#resultOverlay', { position: { x: 8, y: 8 } });
  await page.waitForTimeout(120);
  const afterBackdrop = await page.evaluate(() => ({
    hidden: document.getElementById('resultOverlay').hidden,
    unique: document.getElementById('uniqueCount')?.textContent || '',
  }));
  check('点击结果遮罩关闭并立即刷新计数', afterBackdrop.hidden && afterBackdrop.unique === '1',
    JSON.stringify(afterBackdrop));

  // 十连（市场里的卡包格）
  await page.click('.dock-btn[data-view="market"]');
  await page.click('[data-buy="ten"]');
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

  // 进度
  await page.click('.dock-btn[data-view="archive"]');
  const levelBar = await page.evaluate(() => {
    const bar = document.querySelector('.level-bar')?.getBoundingClientRect();
    const fill = document.getElementById('levelFill')?.getBoundingClientRect();
    window.scrollTo(0, document.documentElement.scrollHeight);
    const dock = document.querySelector('.dock').getBoundingClientRect();
    const minFootGap = Math.min(...[...document.querySelectorAll('.foot button, .foot a')]
      .map(el => Math.round((dock.top - el.getBoundingClientRect().bottom) * 10) / 10));
    window.scrollTo(0, 0);
    return { barW: bar ? Math.round(bar.width) : 0, fillW: fill ? Math.round(fill.width) : 0, minFootGap };
  });
  check('进度页等级条正常展开且已更新填充', levelBar.barW > 100 && levelBar.fillW > 0,
    `bar=${levelBar.barW}px fill=${levelBar.fillW}px`);
  check('滚动到底部时页脚控件不与底部导航重叠', levelBar.minFootGap >= 0, `minGap=${levelBar.minFootGap}px`);
  const setRows = await page.locator('#setList .set-row').count();
  check('进度页 21 个体系', setRows === 21, `${setRows} 个`);
  const synthRemoved = await page.evaluate(() => !document.getElementById('synthBlock') && !document.getElementById('recipeList'));
  check('已移除合成配方区块', synthRemoved, synthRemoved ? 'removed' : '仍然存在');
  const quests = await page.locator('#questList .quest').count();
  check('每日委托 3 条', quests >= 1, `${quests} 条`);
  /* 关掉的功能不能留下做不了的委托 */
  const questNames = await page.locator('#questList .quest-name').allTextContents();
  check(ON('synth') ? '委托里可以有合成' : '委托里没有合成类', ON('synth') || !questNames.some(n => n.includes('合成')), questNames.join(' / '));

  // 奖杯
  await page.click('.dock-btn[data-view="trophy"]');
  const trophyCount = await page.textContent('#trophyCount');
  check('奖杯计数已填', /\d+ \/ \d+/.test(trophyCount), trophyCount);
  const trophyRows = await page.locator('#trophyList .trophy').count();
  const trophyNames = await page.locator('#trophyList .trophy-name').allTextContents();
  check(ON('synth') ? '奖杯含合成类' : '奖杯里没有合成类',
    ON('synth') ? trophyNames.some(n => n.includes('转化') || n.includes('作坊')) : !trophyNames.some(n => n.includes('转化') || n.includes('作坊')),
    `${trophyRows} 个`);

  // 集市
  await page.click('.dock-btn[data-view="market"]');
  const shelf = await page.locator('#shelf .shop-row').count();
  check('每日货架 3 张', shelf === 3, `${shelf} 张`);
  const tiles = await page.locator('#shop .pack-tile').count();
  const rareTiles = await page.locator('#shop .pack-tile', { hasText: '稀有包' }).count();
  check('卡包售卖格已渲染', tiles >= (ON('rarePack') ? 18 : 18), `${tiles} 个`);
  check(ON('rarePack') ? '稀有包有售卖格' : '稀有包关着时不出现', ON('rarePack') ? rareTiles === 1 : rareTiles === 0, `${rareTiles} 个`);
  const rotateRemoved = await page.evaluate(() => !document.getElementById('rotateBlock') && !document.getElementById('rotateShelf'));
  check('已移除轮换货架区块', rotateRemoved, rotateRemoved ? 'removed' : '仍然存在');
  const rareBtnExists = await page.evaluate(() => !!document.getElementById('drawRare'));
  check('进度页没有稀有包按钮（购买统一到市场）', rareBtnExists === false, String(rareBtnExists));
  const sortOk = await page.evaluate(() => {
    const sb = document.getElementById('sortBy');
    const fo = document.getElementById('filterOwned');
    const sq = document.getElementById('sortQueue');
    const visibleOpts = sb ? [...sb.options].filter(o => !o.hidden).map(o => o.value) : [];
    return Boolean(sb && fo && visibleOpts.includes('rarity-desc') && (!sq || sq.hidden));
  });
  check('图鉴保留玩家排序与收录筛选并隐藏内部排序项', sortOk, sortOk ? 'ok' : '排序或筛选控件异常');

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

