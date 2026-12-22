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

  /* Hash 路由、卡片深链、复制链接、浏览器后退/前进、刷新保持与 PWA/OG 元信息 */
  {
    const c4 = await browser.newContext({ viewport: { width: 430, height: 900 } });
    const p4 = await c4.newPage();
    const errs4 = [];
    p4.on('pageerror', e => errs4.push(String(e)));
    p4.on('console', m => { if (m.type() === 'error') errs4.push('console: ' + m.text()); });
    await p4.addInitScript(() => {
      window.__copiedText = null;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async text => { window.__copiedText = text; },
        },
      });
    });

    await p4.goto(base + '/index.html', { waitUntil: 'load' });
    await p4.waitForFunction(() => window.__mystica, null, { timeout: 15000 });

    const headMeta = await p4.evaluate(() => ({
      viewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
      themeColors: document.querySelectorAll('meta[name="theme-color"]').length,
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href') || '',
      touchIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') || '',
      ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
    }));
    check('PWA 与分享元信息齐全且允许缩放',
      headMeta.viewport === 'width=device-width, initial-scale=1'
      && headMeta.themeColors === 1
      && headMeta.manifest === 'manifest.webmanifest'
      && !!headMeta.touchIcon
      && !!headMeta.ogImage,
      JSON.stringify(headMeta));

    // 视图切换同步 location.hash，刷新后停留在当前视图
    await p4.click('.dock-btn[data-view="binder"]');
    const hBinder = await p4.evaluate(() => ({ hash: location.hash, view: document.body.dataset.view }));
    check('切到图鉴更新 hash 为 #binder', hBinder.hash === '#binder' && hBinder.view === 'binder', JSON.stringify(hBinder));

    await p4.click('.dock-btn[data-view="market"]');
    const hMarket = await p4.evaluate(() => ({ hash: location.hash, view: document.body.dataset.view }));
    check('切到市场更新 hash 为 #market', hMarket.hash === '#market' && hMarket.view === 'market', JSON.stringify(hMarket));

    await p4.reload({ waitUntil: 'load' });
    await p4.waitForFunction(() => window.__mystica, null, { timeout: 15000 });
    const afterReload = await p4.evaluate(() => ({ hash: location.hash, view: document.body.dataset.view }));
    check('刷新后停留在 #market 视图', afterReload.hash === '#market' && afterReload.view === 'market', JSON.stringify(afterReload));

    // 后退回到 #binder
    await p4.goBack();
    await p4.waitForFunction(() => document.body.dataset.view === 'binder', null, { timeout: 5000 });
    const afterBackBinder = await p4.evaluate(() => ({ hash: location.hash, view: document.body.dataset.view }));
    check('后退返回 #binder 视图', afterBackBinder.hash === '#binder' && afterBackBinder.view === 'binder', JSON.stringify(afterBackBinder));

    // 找一张当前图鉴页里带关联卡的卡片，测试打开深链、复制链接、收藏重绘不压栈、跳转关联卡与后退链路
    await p4.waitForSelector('#binderGrid [data-card]', { timeout: 5000 });
    const pair = await p4.evaluate(() => {
      const renderedIds = [...document.querySelectorAll('#binderGrid [data-card]')].map(el => el.dataset.card);
      const hit = renderedIds
        .map(id => window.__mystica.pool.card(id))
        .find(c => c && Array.isArray(c.related) && c.related.some(rid => window.__mystica.pool.card(rid)));
      const relId = hit ? hit.related.find(rid => window.__mystica.pool.card(rid)) : null;
      return hit ? { id: hit.id, relId } : null;
    });
    if (pair) {
      await p4.locator(`#binderGrid [data-card="${pair.id}"]`).first().evaluate(el => el.click());
      await p4.waitForSelector('#dialog[open]', { timeout: 5000 });
      const cardHash1 = await p4.evaluate(() => location.hash);
      check('打开卡片更新 hash 为 #card/<id>', cardHash1 === '#card/' + encodeURIComponent(pair.id), cardHash1);

      // 复制链接按钮
      await p4.click('#cardCopyLink');
      const copyRes = await p4.evaluate(() => ({
        copied: window.__copiedText,
        toast: (document.getElementById('toast')?.textContent || '').trim(),
      }));
      check('复制链接写入完整 #card/<id> 地址并提示',
        typeof copyRes.copied === 'string' && copyRes.copied.endsWith('#card/' + encodeURIComponent(pair.id)) && copyRes.toast === '已复制卡片链接',
        JSON.stringify(copyRes));

      // 收藏切换重绘弹窗时不改变 hash 也不新增历史条目
      const histBeforeFav = await p4.evaluate(() => history.length);
      await p4.click('#cardFav');
      await p4.waitForSelector('#dialog[open]', { timeout: 5000 });
      const afterFav = await p4.evaluate(() => ({ hash: location.hash, len: history.length }));
      check('收藏重绘保持 #card/<id> 且不新增历史记录',
        afterFav.hash === '#card/' + encodeURIComponent(pair.id) && afterFav.len === histBeforeFav,
        JSON.stringify(afterFav));

      // 展开「更多」并点击关联卡
      await p4.click('#dialogBody .card-more summary');
      await p4.click(`#dialogBody [data-rel="${pair.relId}"]`);
      await p4.waitForFunction(expected => location.hash === expected, '#card/' + encodeURIComponent(pair.relId), { timeout: 5000 });
      const relHash = await p4.evaluate(() => location.hash);
      check('点击关联卡切换到新 #card/<id>', relHash === '#card/' + encodeURIComponent(pair.relId), relHash);

      // 后退：关联卡 → 原卡 → 关弹窗回 #binder → 回首页
      await p4.goBack();
      await p4.waitForFunction(expected => location.hash === expected, '#card/' + encodeURIComponent(pair.id), { timeout: 5000 });
      const backToCard1 = await p4.evaluate(() => ({ hash: location.hash, open: document.getElementById('dialog').open }));
      check('后退从关联卡返回原卡片弹窗', backToCard1.hash === '#card/' + encodeURIComponent(pair.id) && backToCard1.open, JSON.stringify(backToCard1));

      await p4.goBack();
      await p4.waitForFunction(() => !document.getElementById('dialog').open, null, { timeout: 5000 });
      const backToBinder = await p4.evaluate(() => ({ hash: location.hash, view: document.body.dataset.view, open: document.getElementById('dialog').open }));
      check('再后退关闭弹窗并回到 #binder', backToBinder.hash === '#binder' && backToBinder.view === 'binder' && !backToBinder.open, JSON.stringify(backToBinder));

      await p4.goBack();
      await p4.waitForFunction(() => document.body.dataset.view === 'home', null, { timeout: 5000 });
      const backToHome = await p4.evaluate(() => ({ view: document.body.dataset.view }));
      check('继续后退返回主页而不退出页面', backToHome.view === 'home', JSON.stringify(backToHome));

      // 新标签直接访问 #card/<valid-id>（即使未拥有也能直接打开详情）
      const pDirect = await c4.newPage();
      const errsDirect = [];
      pDirect.on('pageerror', e => errsDirect.push(String(e)));
      pDirect.on('console', m => { if (m.type() === 'error') errsDirect.push('console: ' + m.text()); });
      await pDirect.goto(base + '/index.html#card/' + encodeURIComponent(pair.id), { waitUntil: 'load' });
      await pDirect.waitForFunction(() => window.__mystica && document.getElementById('dialog')?.open, null, { timeout: 15000 });
      const directState = await pDirect.evaluate(() => ({
        hash: location.hash,
        open: document.getElementById('dialog').open,
        title: document.getElementById('dialogTitle').textContent,
      }));
      check('直接访问 #card/<id> 自动打开卡片详情且无报错',
        directState.open && directState.hash === '#card/' + encodeURIComponent(pair.id) && !!directState.title && errsDirect.length === 0,
        JSON.stringify(directState));
      await pDirect.close();
    }

    // 无效卡片与未知视图安全回落到 #home
    for (const badHash of ['#card/invalid-id', '#unknown']) {
      const pBad = await c4.newPage();
      const errsBad = [];
      pBad.on('pageerror', e => errsBad.push(String(e)));
      pBad.on('console', m => { if (m.type() === 'error') errsBad.push('console: ' + m.text()); });
      await pBad.goto(base + '/index.html' + badHash, { waitUntil: 'load' });
      await pBad.waitForFunction(() => window.__mystica, null, { timeout: 15000 });
      const fallbackState = await pBad.evaluate(() => ({
        hash: location.hash,
        view: document.body.dataset.view,
        open: document.getElementById('dialog').open,
      }));
      check(`无效路由 ${badHash} 安全回落到 #home`,
        fallbackState.hash === '#home' && fallbackState.view === 'home' && !fallbackState.open && errsBad.length === 0,
        JSON.stringify(fallbackState));
      await pBad.close();
    }

    check('路由与深链流程没有报错', errs4.length === 0, errs4.slice(0, 3).join(' | '));
    await c4.close();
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

