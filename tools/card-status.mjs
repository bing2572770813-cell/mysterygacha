// 卡表产线：按「有卡面图 / 描述够不够」两轴把 800 张分成已完成与待办。
// 出处暂不计入完成度（`citeLevel` 只作为附录信息）。
//
//   有图   = img/cards/manifest.json 登记了、文件也在（自绘符印不算图）
//   描述   = meaning（释义）字数分四档：薄 <20 / 短 20–34 / 中 35–49 / 长 ≥50
//   完成   = 有图 且 描述 ≥ 35 字（约两句：语源或结构 + 在传统里怎么用）
//
// 用法：
//   node tools/card-status.mjs                     生成 docs/卡表完成度.md 与 docs/待办卡表.md
//   node tools/card-status.mjs --print             终端只打汇总（regression 用它盯趋势）
//   node tools/card-status.mjs --set set-norse     只看一套
//   node tools/card-status.mjs --queue desc|art|both   只打某条队列
//   node tools/card-status.mjs --json              机器可读
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const arg = (n, d) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] || true : d;
};
const FLAG = n => process.argv.includes(n);

const DESC_OK = 35; // 「描述够用」的字数下限
const data = JSON.parse(readFileSync(join(ROOT, 'data/cards.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(ROOT, 'img/cards/manifest.json'), 'utf8'));
const setById = new Map((data.sets || []).map(s => [s.id, s]));

const wantSet = arg('--set', '');
const wantQueue = arg('--queue', '');

const len = s => [...String(s || '')].filter(ch => !/\s/.test(ch)).length;
const tierOf = n => (n < 20 ? '薄' : n < DESC_OK ? '短' : n < 50 ? '中' : '长');

function artOf(card) {
  const m = manifest[card.id];
  if (!m || !m.file || !existsSync(join(ROOT, m.file))) return null;
  return m;
}

const cards = data.cards.map(c => {
  const art = artOf(c);
  const n = len(c.meaning);
  const tier = tierOf(n);
  const artOk = !!art;
  const descOk = n >= DESC_OK;
  const state = artOk && descOk ? 'done' : artOk ? 'desc' : descOk ? 'art' : 'both';
  return {
    id: c.id,
    name: c.name_cn,
    orig: c.name_orig,
    system: c.system,
    rarity: c.rarity,
    set: c.set,
    art: artOk,
    artPage: (art && art.page) || '',
    meaningLen: n,
    flavorLen: len(c.flavor),
    tier,
    meaning: c.meaning,
    source: c.source || '',
    citeLevel: c.citeLevel || 'book',
    glyph: String(c.glyph || '').startsWith('svg:') ? '自绘' : '字形',
    state,
  };
});

const scoped = wantSet ? cards.filter(c => c.set === wantSet) : cards;
const count = s => scoped.filter(c => c.state === s).length;
const tiers = { 薄: 0, 短: 0, 中: 0, 长: 0 };
for (const c of scoped) tiers[c.tier] += 1;

const stats = {
  total: scoped.length,
  done: count('done'),
  desc: count('desc'), // 有图，描述不够
  art: count('art'), // 描述够，缺图
  both: count('both'), // 两样都缺
  noArt: scoped.filter(c => !c.art).length,
  shortDesc: scoped.filter(c => c.meaningLen < DESC_OK).length,
  tiers,
};
stats.pct = Math.round((stats.done / stats.total) * 100);

const bySet = new Map();
for (const c of scoped) {
  if (!bySet.has(c.set))
    bySet.set(c.set, { total: 0, done: 0, desc: 0, art: 0, both: 0, noArt: 0, shortDesc: 0 });
  const b = bySet.get(c.set);
  b.total += 1;
  b[c.state] += 1;
  if (!c.art) b.noArt += 1;
  if (c.meaningLen < DESC_OK) b.shortDesc += 1;
}

const queue = {
  desc: scoped.filter(c => c.state === 'desc').sort((a, b) => a.meaningLen - b.meaningLen),
  art: scoped.filter(c => c.state === 'art').sort((a, b) => a.id.localeCompare(b.id)),
  both: scoped.filter(c => c.state === 'both').sort((a, b) => a.meaningLen - b.meaningLen),
};

if (FLAG('--json')) {
  console.log(JSON.stringify({ stats, bySet: Object.fromEntries(bySet), queue }, null, 2));
  process.exit(0);
}

if (FLAG('--queue')) {
  const which = typeof wantQueue === 'string' ? wantQueue : 'desc';
  const list = queue[which] || [];
  for (const c of list) {
    console.log(
      `${c.id}\t${c.name}\t${c.system}\t${c.meaningLen} 字\t${which === 'desc' ? c.meaning : c.orig}`,
    );
  }
  console.log(`\n${which} 队列 ${list.length} 张`);
  process.exit(0);
}

const line = `卡表：完成 ${stats.done}/${stats.total}（${stats.pct}%）· 缺图 ${stats.noArt} · 描述不足 ${stats.shortDesc} · 都缺 ${stats.both}`;

if (FLAG('--print') || FLAG('--set')) {
  console.log(line);
  const rows = [...bySet.entries()].sort(
    (a, b) => b[1].total - b[1].done - (a[1].total - a[1].done),
  );
  for (const [id, s] of rows) {
    const name = (setById.get(id) || {}).name || id;
    console.log(
      `  ${name.padEnd(10, '　')} 完成 ${String(s.done).padStart(3)}/${String(s.total).padStart(3)}　缺图 ${String(s.noArt).padStart(3)}　描述不足 ${String(s.shortDesc).padStart(3)}`,
    );
  }
  if (!FLAG('--print')) process.exit(0);
}

const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/* ── 看板一：概览 ── */
const overview = [
  '# 卡表完成度',
  '',
  `生成：${stamp}　卡池：${data.cards.length} 张 / ${(data.sets || []).length} 套`,
  '',
  '一张卡算「完成」需要两样：**有卡面图**（`img/cards/manifest.json` 登记且文件在，自绘符印不算）与**描述够用**（释义 ≥ ' +
    DESC_OK +
    ' 字，约两句：语源或结构 + 在传统里怎么用）。出处暂不计入，只在待办表里当参考。逐条清单在 [待办卡表](待办卡表.md)。',
  '',
  '| 状态 | 张数 | 含义 |',
  '| --- | --- | --- |',
  `| 完成 | ${stats.done} | 有图 + 描述够 |`,
  `| 只缺图 | ${stats.art} | 描述够，没有卡面图 |`,
  `| 只缺描述 | ${stats.desc} | 有图，释义还不足 ${DESC_OK} 字 |`,
  `| 都缺 | ${stats.both} | 两样都没有 |`,
  '',
  `完成率 **${stats.done} / ${stats.total} = ${stats.pct}%**。`,
  '',
  '## 描述分档',
  '',
  `| 档 | 字数 | 张数 |`,
  '| --- | --- | --- |',
  `| 薄 | <20 | ${tiers.薄} |`,
  `| 短 | 20–34 | ${tiers.短} |`,
  `| 中 | 35–49 | ${tiers.中} |`,
  `| 长 | ≥50 | ${tiers.长} |`,
  '',
  `现状是「一句话」形态：中位 26 字、九成在 33 字以内。所以这一轴基本等于从零开始，` +
    `${stats.shortDesc} 张需要扩写。`,
  '',
  '## 按套',
  '',
  '| 套 | 总数 | 完成 | 缺图 | 描述不足 | 都缺 |',
  '| --- | --- | --- | --- | --- | --- |',
];
for (const [id, s] of [...bySet.entries()].sort(
  (a, b) => b[1].total - b[1].done - (a[1].total - a[1].done),
)) {
  const name = (setById.get(id) || {}).name || id;
  overview.push(`| ${name} | ${s.total} | ${s.done} | ${s.noArt} | ${s.shortDesc} | ${s.both} |`);
}

overview.push(
  '',
  '## 怎么补',
  '',
  '**补描述**（最便宜，一条几十秒）：改 `tools/src/<体系>.json` 里那张卡的 `"m"` 字段，写到 40–80 字，包含三件事就够——这个符号在原文里叫什么、它在哪个文献/图像传统里出现、一个可核对的具体细节。然后 `node tools/build-pool.mjs`。',
  '',
  '**补图**：在 `img/cards/` 放 480px 宽的 webp，`img/cards/manifest.json` 登记 `file / thumb / title / license / artist / page`，跑 `python tools/make-thumbs.py` 生成缩略图；`node tools/asset-audit.mjs` 会双向核对原图、缩略图与卡池清单。',
  '',
  '**顺序**：先扫「只缺描述」那 300 张左右——有图、只差文字，最容易推。再处理「都缺」，最后收「只缺图」。',
  '',
  '## 盯盘方式',
  '',
  '```bash',
  'npm run status                        # 重新生成两份看板，终端给汇总',
  'npm run status -- --set set-norse     # 只看一套',
  'npm run status -- --queue desc        # 只打「缺描述」队列，一条一行，按字数升序',
  'npm run status -- --queue art         # 只打「缺图」队列',
  '```',
  '',
  '`npm run check` 每次都会打印这一行完成度，倒退一眼就能看见。',
  '',
);
writeFileSync(join(ROOT, 'docs/卡表完成度.md'), overview.join('\n'));

/* ── 看板二：待办逐条 ── */
const cell = s => String(s || '').replace(/\|/g, '／');
const todo = [
  '# 待办卡表',
  '',
  `生成：${stamp}　完成 ${stats.done} / ${stats.total}　待办 ${stats.total - stats.done} 张`,
  '',
  '三条队列，补完一张就少一行（重跑 `npm run status` 重算）。出处列只作参考，不计入完成度。',
  '',
  `## 只缺描述：${queue.desc.length} 张`,
  '',
  '有图，释义不足 ' + DESC_OK + ' 字。按字数升序，最薄的排前面。',
  '',
  '| id | 名称 | 体系 | 字数 | 现有释义 |',
  '| --- | --- | --- | --- | --- |',
  ...queue.desc.map(
    c => `| \`${c.id}\` | ${c.name} | ${c.system} | ${c.meaningLen} | ${cell(c.meaning)} |`,
  ),
  '',
  `## 只缺图：${queue.art.length} 张`,
  '',
  '描述够用，缺卡面图。',
  '',
  '| id | 名称 | 体系 | 原名（检索） | 现有出处 |',
  '| --- | --- | --- | --- | --- |',
  ...queue.art.map(
    c => `| \`${c.id}\` | ${c.name} | ${c.system} | ${c.orig} | ${cell(c.source)} |`,
  ),
  '',
  `## 都缺：${queue.both.length} 张`,
  '',
  '两样都没有。先写释义（成本低），再找图。',
  '',
  '| id | 名称 | 体系 | 字数 | 原名（检索） |',
  '| --- | --- | --- | --- | --- |',
  ...queue.both.map(c => `| \`${c.id}\` | ${c.name} | ${c.system} | ${c.meaningLen} | ${c.orig} |`),
  '',
];
writeFileSync(join(ROOT, 'docs/待办卡表.md'), todo.join('\n'));

console.log(line);
console.log('已写 docs/卡表完成度.md、docs/待办卡表.md');
