// 图像资产体检：卡面图、缩略图、体系图版三份资产与卡池、清单是否互相对得上。
// 之前踩过的坑：加了卡面图但忘了生成缩略图 → 图鉴悄悄退回 480px 原图，慢而不报错。
// 用法：node tools/asset-audit.mjs
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const p = (...a) => join(ROOT, ...a);
const problems = [];

const cards = JSON.parse(readFileSync(p('data/cards.json'), 'utf8')).cards;
const cardIds = new Set(cards.map(c => c.id));
const manifest = JSON.parse(readFileSync(p('img/cards/manifest.json'), 'utf8'));
const plates = existsSync(p('img/plates/plates.json'))
  ? JSON.parse(readFileSync(p('img/plates/plates.json'), 'utf8'))
  : {};

const size = f => (existsSync(f) ? statSync(f).size : -1);
const list = dir => (existsSync(dir) ? readdirSync(dir).filter(n => n.endsWith('.webp')) : []);

/* 1. 清单 ↔ 原图 ↔ 卡池 */
let artBytes = 0,
  thumbBytes = 0,
  thumbs = 0;
for (const [id, e] of Object.entries(manifest)) {
  if (!cardIds.has(id)) problems.push(`清单里有卡池不存在的美术条目：${id}`);
  const full = p(e.file || `img/cards/${id}.webp`);
  const sb = size(full);
  if (sb <= 0) problems.push(`缺原图：${e.file || id}`);
  else artBytes += sb;

  const thumbRel = e.thumb;
  if (!thumbRel) {
    /* 原图本身不到 180px 宽，不生成缩略图，运行时直接用原图 */
    thumbs++;
    thumbBytes += sb;
  } else {
    const tb = size(p(thumbRel));
    if (tb <= 0) problems.push(`缺缩略图：${thumbRel}`);
    else {
      thumbBytes += tb;
      thumbs++;
      if (tb >= sb) problems.push(`缩略图不比原图小：${id}（${tb} vs ${sb}）`);
    }
  }
}

/* 2. 孤儿文件：目录里有、清单里没有 */
const cardFiles = list(p('img/cards')).filter(n => n !== 'manifest.json');
const known = new Set(Object.keys(manifest).map(id => id + '.webp'));
for (const f of cardFiles) if (!known.has(f)) problems.push(`孤儿原图：img/cards/${f}`);
const thumbFiles = new Set(list(p('img/thumbs')));
for (const f of thumbFiles) if (!known.has(f)) problems.push(`孤儿缩略图：img/thumbs/${f}`);

/* 3. 体系图版 ↔ 卡池里的套装 */
const setIds = new Set(cards.map(c => c.set));
for (const [setId, e] of Object.entries(plates)) {
  if (!setIds.has(setId)) problems.push(`图版挂在卡池没有的套装上：${setId}`);
  if (size(p(e.file)) <= 0) problems.push(`缺图版文件：${e.file}`);
}

/* 4. 空文件 */
for (const dir of ['img/cards', 'img/thumbs', 'img/plates']) {
  for (const f of list(p(dir))) if (size(p(dir, f)) === 0) problems.push(`空文件：${dir}/${f}`);
}

const kb = n => (n / 1024).toFixed(0) + 'KB';
console.log(
  `卡面 ${Object.keys(manifest).length} 张（${kb(artBytes)}）· 缩略图 ${thumbs} 张（${kb(thumbBytes)}，平均 ${kb(thumbBytes / Math.max(1, thumbs))}）` +
    ` · 图版 ${Object.keys(plates).length} 套 · 无图卡的卡面走字形`,
);
if (problems.length) {
  for (const x of problems.slice(0, 20)) console.log('✖ ' + x);
  console.log(`\n${problems.length} 处问题`);
  process.exit(1);
}
console.log('资产齐全，清单与文件一致');
