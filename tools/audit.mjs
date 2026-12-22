// 内容审计：扫描 data/cards.json，报告可疑条目；有 error 或 warn 时退非零。
// 用法：node tools/audit.mjs [--json out.json]
import { fromRoot, hasFlag, readJSON, writeJSON } from './lib/common.mjs';

const data = readJSON(fromRoot('data/cards.json'));
const cards = data.cards;
const findings = [];
const add = (level, id, msg) => findings.push({ level, id, msg });

const byName = new Map();
const byFlavor = new Map();
const bySetNum = new Map();

for (const c of cards) {
  // 1) 文案过短
  if (c.meaning.length < 12) add('warn', c.id, `释义过短（${c.meaning.length} 字）`);
  if (c.flavor.length < 4) add('warn', c.id, `台词过短（${c.flavor.length} 字）`);
  if (c.meaning.length > 90) add('info', c.id, `释义偏长（${c.meaning.length} 字）`);

  // 2) 元数据过空
  const empty = ['element', 'planet', 'metal', 'color', 'number', 'direction'].filter(f => c[f] === '—').length;
  if (empty >= 5) add('info', c.id, `六项对应有 ${empty} 项为空`);

  // 3) 同一体系内编号重复（number 多为主题编号，重复本身不算错，只提示）
  if (c.number && c.number !== '—') {
    const k = c.system + '|' + c.number;
    if (bySetNum.has(k)) add('info', c.id, `体系内编号 ${c.number} 与 ${bySetNum.get(k)} 相同`);
    else bySetNum.set(k, c.id);
  }

  // 4) 跨体系同名（可能是同一实体的重复收录）
  const norm = c.name_cn.replace(/[（）()·\s]/g, '');
  const prev = byName.get(norm);
  if (prev && prev !== c.id) add('warn', c.id, `与 ${prev} 同名（跨体系）`);
  else byName.set(norm, c.id);

  // 5) 台词重复
  const fl = c.flavor.trim();
  if (byFlavor.has(fl)) add('warn', c.id, `台词与 ${byFlavor.get(fl)} 重复`);
  else byFlavor.set(fl, c.id);

  // 6) 出处缺失或过短
  if (!c.source || c.source.length < 4) add('error', c.id, '出处缺失');
}

// 7) 套装覆盖
for (const s of data.sets) {
  const tiers = new Set(s.cards.map(id => cards.find(c => c.id === id)?.rarity));
  if (!tiers.has('UR') && !tiers.has('SSR')) add('info', s.id, `套装 ${s.name} 没有 SSR 以上稀有度`);
}

// 8) 体系规模
const bySystem = new Map();
for (const c of cards) bySystem.set(c.system, (bySystem.get(c.system) || 0) + 1);
for (const [sys, n] of bySystem) if (n < 5) add('info', sys, `体系「${sys}」只有 ${n} 张`);

const order = { error: 0, warn: 1, info: 2 };
findings.sort((a, b) => order[a.level] - order[b.level]);
const count = k => findings.filter(f => f.level === k).length;
const errors = count('error');
const warns = count('warn');
console.log(`审计 ${cards.length} 张：error ${errors} / warn ${warns} / info ${count('info')}`);
for (const f of findings) if (f.level !== 'info') console.log(`[${f.level}] ${f.id}: ${f.msg}`);
if (hasFlag('--json')) {
  const idx = process.argv.indexOf('--json');
  const next = process.argv[idx + 1];
  const out = next && !next.startsWith('--') ? next : 'data/audit.json';
  writeJSON(out, { at: new Date().toISOString(), total: cards.length, findings }, 1);
  console.log('写入', out);
}
if (errors > 0 || warns > 0) process.exit(1);
