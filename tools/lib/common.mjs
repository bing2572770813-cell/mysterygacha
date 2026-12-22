// 工具脚本公共模块：项目根路径、JSON 读写、递归目录遍历与 CLI 参数解析。
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
export const fromRoot = (...parts) => join(ROOT, ...parts);

export function readJSON(filePath, fallback) {
  if (!existsSync(filePath)) {
    if (arguments.length >= 2) return fallback;
    throw new Error(`文件不存在：${filePath}`);
  }
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

export function writeJSON(filePath, data, indent = 0) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, indent ? JSON.stringify(data, null, indent) : JSON.stringify(data));
}

/* 递归遍历目录下的文件。
   opts.ext: 字符串或字符串数组（按后缀过滤，如 '.js' 或 ['.js', '.mjs']）
   opts.filter: (fullPath, name) => boolean
   opts.sort: 是否按文件名排序（默认 false） */
export function walkFiles(dir, { ext = null, filter = null, sort = false } = {}) {
  const out = [];
  if (!existsSync(dir)) return out;
  const exts = ext ? (Array.isArray(ext) ? ext : [ext]) : null;
  (function walk(d) {
    const names = readdirSync(d);
    if (sort) names.sort();
    for (const name of names) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        walk(p);
      } else {
        if (exts && !exts.some(e => name.endsWith(e))) continue;
        if (filter && !filter(p, name)) continue;
        out.push(p);
      }
    }
  })(dir);
  return out;
}

/* 统计目录下文件总数与总字节数。 */
export function dirStats(dir) {
  let files = 0;
  let bytes = 0;
  for (const p of walkFiles(dir)) {
    files += 1;
    bytes += statSync(p).size;
  }
  return { files, bytes };
}

/* 解析 `--name value` 或 `--name=value` 形式的 CLI 参数；未提供时返回 fallback。 */
export function arg(name, fallback = '', argv = process.argv) {
  const prefix = `${name}=`;
  const eq = argv.find(a => a.startsWith(prefix));
  if (eq !== undefined) return eq.slice(prefix.length);
  const i = argv.indexOf(name);
  return i > 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
}

export function hasFlag(name, argv = process.argv) {
  const prefix = `${name}=`;
  return argv.some(a => a === name || a.startsWith(prefix));
}

export function isTruthyEnv(name, env = process.env) {
  const v = env[name];
  return Boolean(v && v !== '0' && v !== 'false');
}
