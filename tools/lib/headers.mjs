// 解析 deploy/_headers 的 /* 全局安全头，并派生 HTML <meta> 回退标签。
// 保持 deploy/_headers 为单一事实来源：构建脚本（build-site.mjs）与本地服务（serve.mjs）共用。
import { existsSync, readFileSync } from 'node:fs';

/* W3C CSP3 规定在 <meta http-equiv="Content-Security-Policy"> 中无效的指令，
   注入 HTML 时必须剔除，避免浏览器控制台报 ignored directive 告警。 */
const META_UNSUPPORTED_CSP_DIRECTIVES = new Set([
  'frame-ancestors',
  'report-uri',
  'sandbox',
]);

/* 解析 Cloudflare Pages / Netlify _headers 文本，返回 Map<route, Map<headerName, value>> */
export function parseHeadersFile(text) {
  const sections = new Map();
  let current = null;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (/^\s/.test(rawLine)) {
      if (!current) continue;
      const idx = trimmed.indexOf(':');
      if (idx <= 0) continue;
      const name = trimmed.slice(0, idx).trim();
      const value = trimmed.slice(idx + 1).trim();
      if (name) current.set(name, value);
    } else {
      current = sections.get(trimmed) || new Map();
      sections.set(trimmed, current);
    }
  }
  return sections;
}

/* 读取 _headers 文件中 /* 段的全局安全头，返回普通对象（保留原头名大小写） */
export function readGlobalHeaders(filePath) {
  if (!filePath || !existsSync(filePath)) return {};
  const sections = parseHeadersFile(readFileSync(filePath, 'utf8'));
  const globalMap = sections.get('/*');
  return globalMap ? Object.fromEntries(globalMap.entries()) : {};
}

/* 转为全小写键名对象，同时兼容 Node HTTP/1.1 与 HTTP/2 响应头要求 */
export function toHttpHeaders(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k && v !== undefined && v !== null) out[k.toLowerCase()] = String(v);
  }
  return out;
}

/* 从完整 HTTP CSP 派生可放入 <meta http-equiv="Content-Security-Policy"> 的策略串 */
export function deriveMetaCsp(csp) {
  if (!csp || typeof csp !== 'string') return '';
  return csp
    .split(';')
    .map(part => part.trim())
    .filter(Boolean)
    .filter(directive => {
      const name = directive.split(/\s+/)[0].toLowerCase();
      return !META_UNSUPPORTED_CSP_DIRECTIVES.has(name);
    })
    .join('; ');
}

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const HAS_META_CSP = /<meta\b[^>]*http-equiv\s*=\s*['"]?content-security-policy['"]?[^>]*>/i;
const HAS_META_REFERRER = /<meta\b[^>]*name\s*=\s*['"]?referrer['"]?[^>]*>/i;

/* 向 HTML <head> 注入 CSP 与 referrer <meta> 标签（若页面已存在对应标签则跳过，避免重复注入）。
   紧跟 <meta charset="..."> 之后插入，确保浏览器在解析后续样式、图标、脚本前即生效。 */
export function injectSecurityMeta(html, { csp = '', referrerPolicy = '' } = {}) {
  const tags = [];
  if (csp && !HAS_META_CSP.test(html)) {
    tags.push(`<meta http-equiv="Content-Security-Policy" content="${escapeAttr(csp)}">`);
  }
  if (referrerPolicy && !HAS_META_REFERRER.test(html)) {
    tags.push(`<meta name="referrer" content="${escapeAttr(referrerPolicy)}">`);
  }
  if (!tags.length) return html;

  const block = '\n' + tags.join('\n');
  if (/<meta\b[^>]*charset\s*=/i.test(html)) {
    return html.replace(/(<meta\b[^>]*charset\s*=\s*[^>]*>)/i, `$1${block}`);
  }
  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/(<head\b[^>]*>)/i, `$1${block}`);
  }
  return html;
}
