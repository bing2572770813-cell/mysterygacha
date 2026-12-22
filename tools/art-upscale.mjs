// 卡面图升级：把宽度不足 480 的 webp 按 Commons 640px 缩略图重取一遍，
// 落到 _tmp/art/<id>.png，再由 tools/art-to-webp.py 统一转成 480 宽 webp。
// Commons 对连续请求会 429，所以单线程 + 可调间隔 + 长退避。
// 用法：node tools/art-upscale.mjs [--delay=1500] [--only=id1,id2]
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fromRoot, readJSON } from './lib/common.mjs';
import { downloadFile, fetchImageInfo, sleep } from './lib/wikimedia.mjs';

const OUT = fromRoot('_tmp/art');
const UA = { 'user-agent': 'symbol-gacha/1.2 (static symbol card game)' };
const TARGET_W = 640;

const arg = k => (process.argv.find(a => a.startsWith(`--${k}=`)) || '').split('=')[1];
const DELAY = Number(arg('delay') || 1500);
const ONLY = arg('only') ? new Set(arg('only').split(',')) : null;
const PY = process.env.MYSTICA_PY || 'python';

/* 当前宽度。node 解不了 webp 尺寸，借 python 报一遍。 */
function widths() {
  const out = execFileSync(PY, [fromRoot('tools/img-sizes.py')], { encoding: 'utf8' });
  const map = {};
  for (const line of out.split(/\r?\n/)) {
    const [id, w] = line.trim().split(/\s+/);
    if (id && w) map[id] = Number(w);
  }
  return map;
}

const manifest = readJSON(fromRoot('img/cards/manifest.json'));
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
  if (existsSync(dest)) { ok++; continue; }
  try {
    const ii = await fetchImageInfo(title, { width: TARGET_W, props: 'url', tries: 4, handle429: true, ua: UA });
    if (!ii || !ii.thumburl) throw new Error('无缩略图');
    await downloadFile(ii.thumburl, dest, { tries: 4, handle429: true, ua: UA });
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
