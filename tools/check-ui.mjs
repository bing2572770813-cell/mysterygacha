// 界面自检：真浏览器把暗夜秘典手札的案头展开、3D 翻牌、研读与批注、跨传统共鸣、索引与线索录、设置/存档及错误态各走一遍。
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
  await page.waitForFunction(() => window.__mystica && document.querySelectorAll('#spreadTable .plate-flipper').length > 0, null, { timeout: 15000 });

  const poolSize = await page.evaluate(() => window.__mystica.pool.size);
  check('首屏图版目录规模已载入', poolSize === 800, String(poolSize));

  /* 零抽卡形态自明性检查 */
  const selfExplain = await page.evaluate(() => ({
    tag: (document.querySelector('.hero .tag')?.textContent || '').trim(),
    summary: (document.getElementById('deskSummary')?.textContent || '').trim(),
    hasGachaDom: Boolean(document.getElementById('stardust') || document.getElementById('drawOne') || document.getElementById('pouch')),
    dockCount: document.querySelectorAll('.dock-btn').length,
    slots: document.querySelectorAll('#spreadTable .plate-flipper').length,
  }));
  check('首屏有明确导语', selfExplain.tag.length >= 16, selfExplain.tag.slice(0, 28));
  check('案头计数含 800 版', selfExplain.summary.includes('/ 800 版'), selfExplain.summary);
  check('无旧抽卡货币与卡包 DOM', !selfExplain.hasGachaDom, selfExplain.hasGachaDom ? 'found legacy gacha DOM' : 'clean');
  check('主导航聚焦两视图（案头/索引）', selfExplain.dockCount === 2, `${selfExplain.dockCount} 个`);
  check('默认三牌展开 3 个卡位', selfExplain.slots === 3, `${selfExplain.slots} 版`);

  // 翻开第一张图版
  await page.locator('#spreadTable .plate-flipper').first().click();
  await page.waitForSelector('#spreadTable .plate-flipper.is-flipped', { timeout: 5000 });
  const flippedCount1 = await page.locator('#spreadTable .plate-flipper.is-flipped').count();
  check('点击黄铜卡背可翻开图版', flippedCount1 === 1, `${flippedCount1} 版已翻开`);

  // 全部翻开
  await page.click('#revealAll');
  const flippedCount3 = await page.locator('#spreadTable .plate-flipper.is-flipped').count();
  check('全部翻开按钮展开全部卡位', flippedCount3 === 3, `${flippedCount3} 版已翻开`);

  // 点击已翻开图版打开研读与批注窗
  await page.locator('#spreadTable .plate-flipper.is-flipped').first().click();
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  const title = await page.textContent('#dialogTitle');
  check('图版研读窗能打开', !!title && title.includes('·'), title);

  // 手札批注 + XSS 惰性校验
  const xssPayload = '比较符号学批注 <img src=x onerror="window.__xssTriggered=1">';
  await page.fill('#marginNoteInput', xssPayload);
  await page.click('#marginNoteSave');
  const noteCheck = await page.evaluate(() => ({
    preview: document.getElementById('marginNotePreview')?.textContent || '',
    xss: Boolean(window.__xssTriggered),
    imgInjected: document.querySelectorAll('#marginNotePreview img').length,
  }));
  check('手札批注保存且纯文本防 XSS', noteCheck.preview.includes('比较符号学批注') && !noteCheck.xss && noteCheck.imgInjected === 0,
    `xss=${noteCheck.xss}, injected=${noteCheck.imgInjected}`);

  // 跨传统共鸣（2–4 张异传统图版）
  const resInfo = await page.evaluate(() => {
    const activeTitle = document.getElementById('dialogTitle')?.textContent || '';
    const activeTrad = activeTitle.split('·')[0].trim();
    const cards = [...document.querySelectorAll('#resonanceSection .resonance-card')];
    const trads = cards.map(c => c.dataset.resonanceTradition || '');
    return { count: cards.length, allOther: trads.every(t => t && t !== activeTrad), trads };
  });
  check('跨传统共鸣展示 2–4 张异传统图版', resInfo.count >= 2 && resInfo.count <= 4 && resInfo.allOther,
    `${resInfo.count} 张 (${resInfo.trads.join(' / ')})`);

  // 点击共鸣卡片跳转
  await page.locator('#resonanceSection .resonance-card').first().click();
  const nextTitle = await page.textContent('#dialogTitle');
  check('点击共鸣图版可切换研读', !!nextTitle && nextTitle !== title, `${title} → ${nextTitle}`);
  await page.evaluate(() => document.getElementById('dialog').close());

  // 切换单版研读与另起一局
  await page.click('#modeSingle');
  const singleSlots = await page.locator('#spreadTable .plate-flipper').count();
  check('单版研读模式展示 1 个卡位', singleSlots === 1, `${singleSlots} 版`);
  await page.click('#modeThree');
  await page.click('#dealSpread');
  const threeSlots = await page.locator('#spreadTable .plate-flipper').count();
  check('另起一局重新展开 3 个卡位', threeSlots === 3, `${threeSlots} 版`);

  // 秘典索引与线索录
  await page.click('.dock-btn[data-view="index"]');
  await page.waitForSelector('#binderGrid .idx-card', { timeout: 8000 });
  const binderCount = await page.textContent('#binderCount');
  check('索引统计口径正确', /当前检索 \d+ \/ 800 版/.test(binderCount), binderCount);

  const vols = await page.locator('#volumeRow .volume').count();
  check('索引分册 9 个（全册 + 8 册）', vols === 9, `${vols} 个`);

  // 已批注页签
  await page.click('#tabNoted');
  const notedCards = await page.locator('#binderGrid .idx-card.is-discovered').count();
  check('已批注页签筛选出含批注图版', notedCards >= 1, `${notedCards} 版`);

  // 线索录页签
  await page.click('#tabClues');
  const clueCards = await page.locator('#binderGrid .idx-card.is-clue').count();
  check('线索录展示未启封线索卡', clueCards > 0, `${clueCards} 条`);

  await page.click('#tabAll');
  await page.fill('#search', '塔罗');
  await page.waitForTimeout(300);
  const filtered = await page.textContent('#binderCount');
  check('搜索能收窄结果', Number((filtered.match(/当前检索 (\d+)/) || [0, 999])[1]) < 800, filtered);

  // 已启封图版缩略图检查
  await page.fill('#search', '');
  await page.click('#tabNoted');
  const imgSrcs = await page.evaluate(() => [...document.querySelectorAll('#binderGrid img')].map(i => i.getAttribute('src')));
  const thumbs = imgSrcs.filter(s => s && s.includes('/thumbs/')).length;
  check('索引已启封卡面用缩略图', imgSrcs.length === 0 || thumbs === imgSrcs.length, `${thumbs}/${imgSrcs.length}`);

  // 设置、凡例与手札存档
  await page.click('#openAbout');
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  check('书房设置面板能打开', (await page.textContent('#dialogTitle')) === '书房设置');
  await page.evaluate(() => document.getElementById('dialog').close());

  await page.click('#openHelp');
  await page.waitForSelector('#dialog[open]', { timeout: 5000 });
  check('凡例与说明面板能打开', (await page.textContent('#dialogTitle')) === '凡例与说明');
  await page.evaluate(() => document.getElementById('dialog').close());

  await page.click('#openData');
  await page.waitForSelector('#saveBox', { timeout: 5000 });
  const saveLen = (await page.inputValue('#saveBox')).length;
  check('手札存档导出框有内容', saveLen > 40, `${saveLen} 字符`);
  await page.evaluate(() => document.getElementById('dialog').close());

  check('运行期没有报错', errors.length === 0, errors.slice(0, 3).join(' | '));

  /* 失败路径：图版目录拉不到时给出明确提示，而不是白屏 */
  {
    const c2 = await browser.newContext({ viewport: { width: 430, height: 900 } });
    const p2 = await c2.newPage();
    await c2.route('**/data/pool.json', r => r.abort());
    await c2.route('**/data/index.json', r => r.abort());
    await c2.route('**/data/cards.json', r => r.abort());
    await p2.goto(base + '/index.html', { waitUntil: 'load' });
    await p2.waitForFunction(() => document.title === '卡池加载失败', null, { timeout: 15000 }).catch(() => {});
    const fail = await p2.evaluate(() => ({
      title: document.title,
      shown: !document.getElementById('loadFail')?.hidden,
      retry: !!document.getElementById('loadRetry'),
    }));
    check('目录拉不到时给出错误提示', fail.title === '卡池加载失败' && fail.shown && fail.retry, JSON.stringify(fail));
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
      slots: document.querySelectorAll('#spreadTable .plate-flipper').length,
    }));
    check('卡面清单缺失时仍能启动', ok.booted && ok.pool === 800 && ok.slots > 0, JSON.stringify(ok));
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
