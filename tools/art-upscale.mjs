// 卡面图升级：把宽度不足 480 的 webp 按 Commons 640px 缩略图重取一遍，
// 落到 _tmp/art/<id>.png，再由 tools/art-to-webp.py 统一转成 480 宽 webp。
// Commons 对连续请求会 429，所以单线程 + 可调间隔 + 长退避。
// 用法：node tools/art-upscale.mjs [--delay=1500] [--only=id1,id2]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import dns from 'node:dns';

dns.setDefaultResultOrder('ipv4first');

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const OUT = join(ROOT, '_tmp/art');
const API = 'https://commons.wikimedia.org/w/api.php';
const UA = { 'user-agent': 'symbol-gacha/1.2 (static symbol card game)' };
const TARGET_W = 640;

const arg = k => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=')[1];
const DELAY = Number(arg('delay') || 1500);
const ONLY = arg('only') ? new Set(arg('only').split(',')) : null;
const PY = process.env.MYSTICA_PY || 'python';

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 当前宽度。node 解不了 webp 尺寸，借 python 报一遍。 */
function widths() {
  const out = execFileSync(PY, [join(ROOT, 'tools/img-sizes.py')], { encoding: 'utf8' });
  const map = {};
  for (const line of out.split(/\r?\n/)) {
    const [id, w] = line.trim().split(/\s+/);
    if (id && w) map[id] = Number(w);
  }
  return map;
}

async function getJSON(url, tries = 4) {
  let wait = 5000;
  for (let i = 1; i <= tries; i++) {
    const r = await fetch(url, { headers: UA });
    if (r.status === 429) {
      await sleep(wait);
      wait *= 2;
      continue;
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  }
  throw new Error('HTTP 429');
}

async function grab(url, dest, tries = 4) {
  let wait = 5000;
  for (let i = 1; i <= tries; i++) {
    const r = await fetch(url, { headers: UA });
    if (r.status === 429) {
      await sleep(wait);
      wait *= 2;
      continue;
    }
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    writeFileSync(dest, buf);
    return buf.length;
  }
  throw new Error('HTTP 429');
}

const manifest = JSON.parse(readFileSync(join(ROOT, 'img/cards/manifest.json'), 'utf8'));
const w = widths();
const todo = [];
for (const [id, v] of Object.entries(manifest)) {
  if (ONLY && !ONLY.has(id)) continue;
  const cur = w[id];
  if (cur == null) continue;
  if (cur >= 480) continue;
  todo.push([id, v.title]);
}

mkdirSync(OUT, { recursive: true });
console.log(`待升级 ${todo.length} 张（间隔 ${DELAY}ms）`);

let ok = 0;
const failed = [];
for (const [id, title] of todo) {
  const dest = join(OUT, id + '.png');
  if (existsSync(dest)) {
    ok++;
    continue;
  }
  try {
    const meta = await getJSON(
      `${API}?action=query&format=json&titles=${encodeURIComponent('File:' + title)}&prop=imageinfo&iiprop=url&iiurlwidth=${TARGET_W}`,
    );
    const page = Object.values(meta.query.pages)[0];
    const ii = page && page.imageinfo && page.imageinfo[0];
    if (!ii || !ii.thumburl) throw new Error('无缩略图');
    await grab(ii.thumburl, dest);
    ok++;
    if (ok % 20 === 0) console.log(`  ${ok}/${todo.length}`);
  } catch (e) {
    failed.push(`${id}: ${e.message}`);
  }
  await sleep(DELAY);
}
console.log(`下载 ${ok} 张，失败 ${failed.length}`);
for (const f of failed.slice(0, 15)) console.log('  ✗ ' + f);
if (failed.length) writeFileSync(join(OUT, '_failed.txt'), failed.join('\n'), 'utf8');
