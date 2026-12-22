// 项目质量体检：把「质量」拆成可测量的几项，输出当前值与总分。
// 用法：node tools/quality.mjs
import fs from 'node:fs';
import { dirStats, fromRoot, readJSON, walkFiles } from './lib/common.mjs';

const read = p => fs.readFileSync(fromRoot(p), 'utf8');
const exists = p => fs.existsSync(fromRoot(p));

const data = readJSON(fromRoot('data/cards.json'));
const cards = data.cards;
const sets = data.sets;
const art = readJSON(fromRoot('img/cards/manifest.json'), {});
const plates = readJSON(fromRoot('img/plates/plates.json'), {});

const pct = (a, b) => (b ? (a / b) * 100 : 0);
const round = n => Math.round(n * 10) / 10;

/* 1. 内容完整性 */
const REQUIRED = [
  'id',
  'glyph',
  'name_cn',
  'name_orig',
  'tradition',
  'system',
  'era',
  'meaning',
  'flavor',
  'source',
  'rarity',
  'set',
];
let missing = 0;
for (const c of cards) for (const k of REQUIRED) if (c[k] === undefined || c[k] === '') missing++;
const meanings = cards.map(c => (c.meaning || '').length);
const flavors = cards.map(c => (c.flavor || '').length);

/* 2. 图像 */
const artIds = Object.keys(art);
const artMissingFile = artIds.filter(id => !exists(`img/cards/${id}.webp`));
const orphanFiles = fs
  .readdirSync(fromRoot('img/cards'))
  .filter(n => n.endsWith('.webp'))
  .map(n => n.replace(/\.webp$/, ''))
  .filter(id => !art[id]);
const plateMissingFile = Object.keys(plates).filter(k => !exists(`img/plates/${k}.webp`));

/* 3. 数据一致性 */
const ids = new Set(cards.map(c => c.id));
const dupIds = cards.length - ids.size;
const setIds = new Set(sets.map(s => s.id));
const badSet = cards.filter(c => !setIds.has(c.set)).length;
const dupName = cards.length - new Set(cards.map(c => c.set + '|' + c.name_cn)).size;

/* 4. 代码 */
const jsFiles = [
  ...(exists('js/game.js') ? [fromRoot('js/game.js')] : []),
  ...walkFiles(fromRoot('js/core'), { ext: '.js' }),
  ...walkFiles(fromRoot('js/ui'), { ext: '.js' }),
  ...walkFiles(fromRoot('js/app'), { ext: '.js' }),
];
const jsLines = jsFiles.reduce((n, f) => n + fs.readFileSync(f, 'utf8').split('\n').length, 0);
const biggest = jsFiles
  .map(f => [
    f.slice(fromRoot().length + 1).replace(/\\/g, '/'),
    fs.readFileSync(f, 'utf8').split('\n').length,
  ])
  .sort((a, b) => b[1] - a[1])[0];
const testCount = ['test/core.test.mjs', 'test/app.test.mjs']
  .filter(exists)
  .reduce((n, f) => n + (read(f).match(/^test\(/gm) || []).length, 0);

/* 5. 产物：只看首屏必须加载的东西（图片是懒加载，不算进首屏成本） */
const firstLoad = ['index.html', 'css/style.css', 'js/game.js', 'js/lib.js', 'data/pool.json']
  .map(p => fromRoot('dist', p))
  .filter(p => fs.existsSync(p))
  .map(p => fs.statSync(p).size);
for (const d of ['js/core', 'js/ui', 'js/app', 'fonts/sub', 'data/sets']) {
  for (const p of walkFiles(fromRoot('dist', d))) firstLoad.push(fs.statSync(p).size);
}
const firstBytes = firstLoad.reduce((a, b) => a + b, 0);
const { files: distFiles, bytes: distBytes } = dirStats(fromRoot('dist'));

/* 评分：每项 0–100，加权 */
const metrics = [
  {
    key: '内容完整性',
    value: round(pct(cards.length * REQUIRED.length - missing, cards.length * REQUIRED.length)),
    weight: 0.2,
  },
  { key: '卡面图覆盖', value: round(pct(artIds.length, cards.length)), weight: 0.25 },
  { key: '体系图版覆盖', value: round(pct(Object.keys(plates).length, sets.length)), weight: 0.1 },
  {
    key: '图像引用一致性',
    value: round(
      100 -
        pct(
          artMissingFile.length + orphanFiles.length + plateMissingFile.length,
          Math.max(1, artIds.length + Object.keys(plates).length),
        ) *
          100,
    ),
    weight: 0.1,
  },
  {
    key: '数据一致性',
    value: round(100 - pct(dupIds + badSet + dupName, cards.length) * 100),
    weight: 0.15,
  },
  { key: '测试覆盖（条数）', value: Math.min(100, round((testCount / 25) * 100)), weight: 0.1 },
  {
    key: '首屏加载量',
    value: Math.max(0, round(100 - (firstBytes / 1024 / 1024) * 100)),
    weight: 0.1,
  },
];
const score = round(metrics.reduce((s, m) => s + m.value * m.weight, 0));

console.log('=== 项目质量体检 ===');
console.log(
  `卡池 ${cards.length} 张 / ${sets.length} 套 · 卡面图 ${artIds.length} 张 · 图版 ${Object.keys(plates).length} 套`,
);
console.log(
  `字段缺失 ${missing} · 释义最短 ${Math.min(...meanings)} 字 · 风味最短 ${Math.min(...flavors)} 字`,
);
console.log(`重复 id ${dupIds} · 错挂套装 ${badSet} · 同名卡 ${dupName}`);
console.log(
  `图像文件缺失 ${artMissingFile.length} · 孤儿图 ${orphanFiles.length} · 图版缺失 ${plateMissingFile.length}`,
);
console.log(`JS ${jsLines} 行（最大 ${biggest[0]} ${biggest[1]} 行）· 单测 ${testCount} 条`);
console.log(
  `首屏 ${(firstBytes / 1024).toFixed(0)} KB · dist ${distFiles} 个文件 ${(distBytes / 1024 / 1024).toFixed(2)} MB`,
);
console.log('--- 分项 ---');
for (const m of metrics)
  console.log(`${m.key.padEnd(12, ' ')} ${String(m.value).padStart(5)} / 100  ×${m.weight}`);
console.log(`=== 总分 ${score} / 100 ===`);
if (artMissingFile.length || orphanFiles.length) {
  console.log('待清理：', [...artMissingFile.slice(0, 5), ...orphanFiles.slice(0, 5)].join(' '));
}
