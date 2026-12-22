/* 只读目录遍历与统计：供构建、审计与冒烟脚本共用，避免各自手写递归。 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

export function walkFiles(dir, { exts = null, sort = false } = {}) {
  const out = [];
  if (!existsSync(dir)) return out;
  const allow = exts ? new Set([...exts].map(e => e.toLowerCase())) : null;
  (function visit(cur) {
    const names = readdirSync(cur);
    if (sort) names.sort();
    for (const name of names) {
      const p = join(cur, name);
      if (statSync(p).isDirectory()) visit(p);
      else if (!allow || allow.has(extname(name).toLowerCase())) out.push(p);
    }
  })(dir);
  return out;
}

export function dirTotals(dir, opts) {
  let files = 0, bytes = 0;
  for (const p of walkFiles(dir, opts)) {
    files++;
    bytes += statSync(p).size;
  }
  return { files, bytes };
}
