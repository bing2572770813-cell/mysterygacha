// 卡表产线：把 800 张卡按「有图 / 有文献级出处」两轴分成已完成与待办，
// 生成两份看板，平时只需要盯待办那一份。
//
//   完成  = 有卡面图（img/cards/manifest.json 里登记且文件在） + 出处到条目（citeLevel = entry）
//   缺出处 = 有图，但出处只到书名/篇（补 tools/src/citations.json 一条即可）
//   缺图   = 出处到条目，但没有卡面图（找公有领域图 或 用自绘符印撑住）
//   都缺   = 两样都没有
//
// 用法：
//   node tools/card-status.mjs              生成 docs/卡表完成度.md 与 docs/待办卡表.md
//   node tools/card-status.mjs --print      只在终端打汇总（regression 用来盯趋势）
//   node tools/card-status.mjs --set set-norse      只看一套
//   node tools/card-status.mjs --queue cite|art|both 只打某条队列
//   node tools/card-status.mjs --json       机器可读
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)) + '/..';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? (process.argv[i + 1] || true) : d; };
const FLAG = n => process.argv.includes(n);

const data = JSON.parse(readFileSync(join(ROOT, 'data/cards.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(ROOT, 'img/cards/manifest.json'), 'utf8'));
const sets = data.sets || [];
const setById = new Map(sets.map(s => [s.id, s]));

const wantSet = arg('--set', '');
const wantQueue = arg('--queue', '');

function artOf(card) {
  const m = manifest[card.id];
  if (!m || !m.file) return null;
  if (!existsSync(join(ROOT, m.file))) return null;
  return m;
}

const cards = data.cards.map(c => {
  const art = artOf(c);
  const citeOk = c.citeLevel === 'entry';
  const seal = String(c.glyph || '').startsWith('svg:');
  const state = art && citeOk ? 'done' : art ? 'cite' : citeOk ? 'art' : 'both';
  return {
    id: c.id,
    name: c.name_cn,
    orig: c.name_orig,
    system: c.system,
    set: c.set,
    rarity: c.rarity,
    glyph: seal ? '自绘' : '字形',
    seal,
    source: c.source || '',
    citeLevel: c.citeLevel || 'book',
    art: !!art,
    state,
  };
});

const scoped = wantSet ? cards.filter(c => c.set === wantSet) : cards;
const count = (list, s) => list.filter(c => c.state === s).length;
const stats = {
  total: scoped.length,
  done: count(scoped, 'done'),
  cite: count(scoped, 'cite'),
  art: count(scoped, 'art'),
  both: count(scoped, 'both'),
  // 放宽标准：自绘符印也算有卡面（这些套的符号本来就是图形）
  doneLoose: scoped.filter(c => (c.art || c.seal) && c.citeLevel === 'entry').length,
};
stats.pct = Math.round((stats.done / stats.total) * 100);
stats.pctLoose = Math.round((stats.doneLoose / stats.total) * 100);

const bySet = new Map();
for (const c of scoped) {
  const k = c.set;
  if (!bySet.has(k)) bySet.set(k, { total: 0, done: 0, cite: 0, art: 0, both: 0 });
  const b = bySet.get(k);
  b.total += 1;
  b[c.state] += 1;
}

const queue = {
  cite: scoped.filter(c => c.state === 'cite'),
  art: scoped.filter(c => c.state === 'art'),
  both: scoped.filter(c => c.state === 'both'),
};

if (FLAG('--json')) {
  console.log(JSON.stringify({ stats, bySet: Object.fromEntries(bySet), queue }, null, 2));
  process.exit(0);
}

if (FLAG('--queue')) {
  const which = typeof wantQueue === 'string' ? wantQueue : 'cite';
  const list = queue[which] || [];
  for (const c of list) console.log(`${c.id}\t${c.name}\t${c.system}\t${which === 'cite' ? c.source : c.glyph}`);
  console.log(`\n${which} 队列 ${list.length} 张`);
  process.exit(0);
}

const line = `卡表：完成 ${stats.done}/${stats.total}（${stats.pct}%）· 放宽 ${stats.doneLoose}（${stats.pctLoose}%，自绘符印算卡面）· 缺出处 ${stats.cite} · 缺图 ${stats.art} · 都缺 ${stats.both}`;

if (FLAG('--print') || FLAG('--set')) {
  console.log(line);
  const rows = [...bySet.entries()]
    .sort((a, b) => (b[1].total - b[1].done) - (a[1].total - a[1].done));
  for (const [id, s] of rows) {
    const name = (setById.get(id) || {}).name || id;
    console.log(`  ${name.padEnd(10, '　')} 完成 ${String(s.done).padStart(3)}/${String(s.total).padStart(3)}　缺出处 ${String(s.cite).padStart(3)}　缺图 ${String(s.art).padStart(3)}　都缺 ${String(s.both).padStart(3)}`);
  }
  if (!FLAG('--print')) process.exit(0);
}

/* ── 看板一：概览 ── */
const now = new Date();
const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

const overview = [
  '# 卡表完成度',
  '',
  `生成：${stamp}　卡池：${data.cards.length} 张 / ${sets.length} 套`,
  '',
  '一张卡算「完成」需要两样：**有卡面图**（`img/cards/manifest.json` 登记且文件在）与**出处到条目**（`citeLevel = entry`）。缺哪样就进哪条队列，逐条列在 [待办卡表](待办卡表.md)。',
  '',
  '| 状态 | 张数 | 含义 | 怎么补 |',
  '| --- | --- | --- | --- |',
  `| 完成 | ${stats.done} | 有图 + 出处到条目 | — |`,
  `| 缺出处 | ${stats.cite} | 有图，出处只到书名或篇 | 在 \`tools/src/citations.json\` 加一条 work / part / locator / level |`,
  `| 缺图 | ${stats.art} | 出处到条目，没有卡面图 | 找公有领域图；或确认用自绘符印（该套本来就是符号图形） |`,
  `| 都缺 | ${stats.both} | 两样都没有 | 先补出处（便宜），再补图 |`,
  '',
  `完成率 **${stats.done} / ${stats.total} = ${stats.pct}%**。如果承认「自绘符印」也算卡面（卢恩、卦象、欧甘这类符号本来就是图形），完成率是 **${stats.doneLoose} / ${stats.total} = ${stats.pctLoose}%**——两个数都记着，别拿宽松的那套当已完成。`,
  '',
  '## 按套',
  '',
  '| 套 | 总数 | 完成 | 缺出处 | 缺图 | 都缺 |',
  '| --- | --- | --- | --- | --- | --- |',
];

const setRows = [...bySet.entries()]
  .sort((a, b) => (b[1].total - b[1].done) - (a[1].total - a[1].done));
for (const [id, s] of setRows) {
  const name = (setById.get(id) || {}).name || id;
  overview.push(`| ${name} | ${s.total} | ${s.done} | ${s.cite} | ${s.art} | ${s.both} |`);
}

overview.push(
  '',
  '## 怎么补',
  '',
  '**补出处**（每条一行的活）：`tools/src/citations.json` 里加一条，键是卡 id，`level: "entry"` 表示定位到条目；然后 `node tools/build-pool.mjs`。写不出具体节次就写篇名并标 `level: "volume"`，别硬凑。',
  '',
  '```json',
  '{',
  '  "card-id": {',
  '    "work": "《书名》",',
  '    "part": "篇名",',
  '    "locator": "第 N 节（能确证到哪就写到哪）",',
  '    "version": "版本 / 抄本",',
  '    "level": "entry"',
  '  }',
  '}',
  '```',
  '',
  '**补图**：在 `img/cards/` 放 480px 宽的 webp，`img/cards/manifest.json` 登记 `file / thumb / title / license / artist / page`，跑 `python tools/make-thumbs.py` 生成缩略图；`node tools/asset-audit.mjs` 会双向核对。找不到合适公有领域图的，就让它保持自绘符印——那也是一种完成形态，见下。',
  '',
  '**自绘符印按套的性质**：卢恩、六十四卦、欧甘、七金属、埃及圣书体、散见这几套的符号本身就是字形或几何图形，卡面用自绘符印是设计选择，不必强塞照片。判断标准是这一套的符号在文献里本来就是「图形」还是「实物」。',
  '',
  '## 盯盘方式',
  '',
  '```bash',
  'npm run status                 # 重新生成两份看板，终端给汇总',
  'npm run status -- --set set-norse   # 只看一套',
  'npm run status -- --queue cite      # 只打「缺出处」队列，一条一行，方便照着补',
  '```',
  '',
  '`npm run check` 每次都会打印这一行完成度，倒退一眼就能看见。',
  '',
);
writeFileSync(join(ROOT, 'docs/卡表完成度.md'), overview.join('\n'));

/* ── 看板二：待办逐条 ── */
const todo = [
  '# 待办卡表',
  '',
  `生成：${stamp}　完成 ${stats.done} / ${stats.total}　待办 ${stats.cite + stats.art + stats.both} 张`,
  '',
  '按队列分组，补完一张就从这里消失（重新跑 `npm run status` 会重算）。',
  '',
  `## 缺出处：${queue.cite.length} 张`,
  '',
  '有图，出处只到书名。补 `tools/src/citations.json` 后重跑构建即可。',
  '',
  '| id | 名称 | 体系 | 现有出处 |',
  '| --- | --- | --- | --- |',
  ...queue.cite.map(c => `| \`${c.id}\` | ${c.name} | ${c.system} | ${c.source.replace(/\|/g, '／')} |`),
  '',
  `## 缺图：${queue.art.length} 张`,
  '',
  '出处已到条目，缺卡面图。列里给了原名的检索词，可直接拿去 Commons 搜。',
  '',
  '| id | 名称 | 体系 | 原名（检索） | 现用符印 |',
  '| --- | --- | --- | --- | --- |',
  ...queue.art.map(c => `| \`${c.id}\` | ${c.name} | ${c.system} | ${c.orig} | ${c.glyph} |`),
  '',
  `## 都缺：${queue.both.length} 张`,
  '',
  '两样都没有。建议先补出处（到条目），图按套的性质决定找图还是自绘。',
  '',
  '| id | 名称 | 体系 | 原名（检索） | 现有出处 |',
  '| --- | --- | --- | --- | --- |',
  ...queue.both.map(c => `| \`${c.id}\` | ${c.name} | ${c.system} | ${c.orig} | ${c.source.replace(/\|/g, '／')} |`),
  '',
];
writeFileSync(join(ROOT, 'docs/待办卡表.md'), todo.join('\n'));

console.log(line);
console.log('已写 docs/卡表完成度.md、docs/待办卡表.md');
