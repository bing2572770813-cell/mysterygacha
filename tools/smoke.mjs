// 部署形态检查：对 dist/ 起的静态服务做 HTTP 层校验（不依赖浏览器）。
// 用法：node tools/smoke.mjs [--url https://...]（给 --url 就检查线上，不起本地服务）
// 浏览器层的交互检查见 deploy/README.md 的「交互冒烟」小节。
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { startServer } from './lib/harness.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const DIST = join(ROOT, 'dist');
const PORT = 8897;

const arg = (name, def) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : def;
};
const EXTERNAL = arg('--url', '');

if (!existsSync(DIST)) {
  console.error('没有 dist/，先跑 node tools/build-site.mjs');
  process.exit(1);
}

const checks = [];
const log = m => console.log(m);
const check = (name, ok, detail = '') => { checks.push({ name, ok, detail }); log(`${ok ? '✔' : '✖'} ${name}${detail ? '  — ' + detail : ''}`); };

/* 用 node:http 而非 fetch：对静态服务做字节级校验（长度、原文）时，
   undici 会在某些响应上做自己的解码，原生 request 拿到的是磁盘上那份。 */
function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = (url.startsWith('https:') ? httpsRequest : httpRequest)(url, { timeout: 8000 }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, buf: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.end();
  });
}

async function main() {
  let server = null;
  let base = EXTERNAL;
  if (!base) {
    server = await startServer({ dir: 'dist', port: PORT });
    base = server.base;
  }
  const get = async p => {
    const r = await httpGet(base + p);
    return { status: r.status, text: r.buf.toString('utf8'), len: r.buf.length };
  };

  const home = await get('/');
  check('首页 200 且含标题', home.status === 200 && home.text.includes('符号抽卡'), `${home.text.length}B`);

  /* 首屏加速靠两处注入，注错了不报错、只是悄悄变慢，所以在这里盯一眼 */
  const preloads = (home.text.match(/<link rel="modulepreload"/g) || []).length;
  const inlineIdx = home.text.includes('<script id="poolIndex"');
  check('预载与内联索引已注入', preloads >= 15 && inlineIdx, `${preloads} 个预载${inlineIdx ? '' : '，没有内联索引'}`);

  const idx = await get('/data/index.json');
  let index = null;
  try { index = JSON.parse(idx.text); } catch {}
  const shards = index ? Object.values(index.shards || {}) : [];
  const poolFile = index && index.poolFile ? [index.poolFile] : [];
  check('索引可解析', !!index && (shards.length === 21 || poolFile.length === 1), poolFile.length ? '单文件卡池' : `${shards.length} 个分片`);

  let bad = [];
  for (const u of [...shards, ...poolFile]) {
    const r = await httpGet(`${base}/${u}`);
    if (r.status !== 200) bad.push(u);
  }
  check('卡池文件全部 200', bad.length === 0, bad.slice(0, 3).join(',') || 'ok');

  /* 发布态卡池是列式的，这里按同样规则数一遍张数，防止格式漂移 */
  if (poolFile.length) {
    const raw = await get('/' + poolFile[0]);
    let n = -1;
    try {
      const d = JSON.parse(raw.text);
      n = Array.isArray(d) ? d.length : (d.col ? d.col[d.keys[0]].length : -1);
    } catch { n = -1; }
    check('卡池数据可解析且有 800 张', n === 800, `${n} 张`);
  }

  // 本地 serve.mjs 只回 404 状态码，不会拿 404.html 渲染缺失路径；
  // Cloudflare Pages / GitHub Pages 才会。这里只验状态码 + 那页本身可访问。
  const notFound = await get('/no-such-page');
  const custom404 = await get('/404.html');
  check('404 语义与自定义页', notFound.status === 404 && custom404.status === 200 && custom404.text.includes('这里没有档案'));

  for (const [p, hint] of [['/css/style.css', 'body'], ['/css/page.css', 'main'], ['/js/game.js', 'MysticaPool'], ['/js/lib.js', 'MysticaPool'], ['/about.html', '关于'], ['/sources.html', '数据来源'], ['/privacy.html', '隐私说明'], ['/fonts/OFL.txt', 'SIL Open Font License']]) {
    const r = await get(p);
    check(`${p} 200`, r.status === 200 && r.text.includes(hint), `${r.text.length}B`);
  }

  /* 精简图源清单：确认发布态已剔除署名字段且条目完整 */
  const STRIPPED = ['title', 'license', 'licenseUrl', 'artist', 'page', 'label'];
  const artRes = await get('/img/cards/manifest.json');
  let artOk = false, artDetail = '';
  try {
    const art = JSON.parse(artRes.text);
    const hasStripped = STRIPPED.some(k => artRes.text.includes(`"${k}"`));
    const count = (Array.isArray(art.ids) ? art.ids.length : 0) + Object.keys(art.ex || {}).length;
    artOk = artRes.status === 200 && art.v === 1 && Array.isArray(art.ids) && count >= 300 && !hasStripped;
    artDetail = `${count} 条，${artRes.len}B`;
  } catch { artDetail = '无法解析'; }
  check('卡面清单已精简', artOk, artDetail);

  const plateRes = await get('/img/plates/plates.json');
  let plateOk = false, plateDetail = '';
  try {
    const plates = JSON.parse(plateRes.text);
    const vals = Object.values(plates);
    const hasStripped = STRIPPED.some(k => plateRes.text.includes(`"${k}"`));
    plateOk = plateRes.status === 200 && vals.length === 21 && vals.every(v => typeof v === 'string') && !hasStripped;
    plateDetail = `${vals.length} 套，${plateRes.len}B`;
  } catch { plateDetail = '无法解析'; }
  check('图版表已精简', plateOk, plateDetail);

  const robots = await get('/robots.txt');
  check('robots.txt 存在', robots.status === 200 && robots.text.includes('User-agent'));

  const headers = await get('/_headers');
  check('_headers 随 dist 分发', headers.status === 200 && headers.text.includes('Content-Security-Policy'));

  const font = await httpGet(base + '/fonts/sub/NotoSansRunic-Regular.woff2');
  check('子集字体可下载', font.status === 200, `${font.buf.length}B`);

  const sw = await get('/sw.js');
  const swVersion = /const V = '([0-9a-f]{6,})'/.exec(sw.text);
  check('sw.js 已注入版本号', sw.status === 200 && !!swVersion, swVersion ? 'v' + swVersion[1] : '没有版本');

  // 产物清单
  const files = [];
  (function walk(d) {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p); else files.push(p);
    }
  })(DIST);
  check('dist 文件数在预期范围', files.length >= 40 && files.length <= 900, `${files.length} 个文件`);

  if (server) server.stop();
  const failed = checks.filter(c => !c.ok).length;
  log(failed ? `\n${failed} 项失败` : `\n全部通过（${checks.length} 项）`);
  process.exit(failed ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });



