// 安全头解析与 HTML <meta> 回退注入测试：确保 deploy/_headers 为单一事实来源。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fromRoot } from '../tools/lib/common.mjs';
import {
  deriveMetaCsp,
  injectSecurityMeta,
  parseHeadersFile,
  readGlobalHeaders,
  toHttpHeaders,
} from '../tools/lib/headers.mjs';

const HTML_PAGES = ['index.html', 'about.html', 'privacy.html', 'sources.html', '404.html'];
const EXPECTED_META_DIRECTIVES = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "worker-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
];

test('parseHeadersFile 与 readGlobalHeaders 解析 deploy/_headers 的 /* 全局安全头', () => {
  const headersPath = fromRoot('deploy/_headers');
  const sections = parseHeadersFile(readFileSync(headersPath, 'utf8'));
  assert.ok(sections.has('/*'), '应包含 /* 全局段');

  const globalHeaders = readGlobalHeaders(headersPath);
  assert.equal(globalHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(globalHeaders['X-Frame-Options'], 'DENY');
  assert.equal(globalHeaders['X-Content-Type-Options'], 'nosniff');
  assert.ok(globalHeaders['Content-Security-Policy']?.includes("frame-ancestors 'none'"));

  const httpHeaders = toHttpHeaders(globalHeaders);
  assert.equal(httpHeaders['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.equal(httpHeaders['x-frame-options'], 'DENY');
  assert.equal(httpHeaders['x-content-type-options'], 'nosniff');
  assert.ok(httpHeaders['content-security-policy']);
  for (const key of Object.keys(httpHeaders)) {
    assert.equal(key, key.toLowerCase(), 'HTTP/2 要求响应头键名全小写');
  }
});

test('deriveMetaCsp 剔除 meta 不支持的指令并保留所有受支持指令', () => {
  const globalHeaders = readGlobalHeaders(fromRoot('deploy/_headers'));
  const metaCsp = deriveMetaCsp(globalHeaders['Content-Security-Policy']);

  assert.ok(!/\bframe-ancestors\b/i.test(metaCsp), 'meta CSP 不应包含 frame-ancestors');
  assert.ok(!/\breport-uri\b/i.test(metaCsp), 'meta CSP 不应包含 report-uri');
  for (const dir of EXPECTED_META_DIRECTIVES) {
    assert.ok(metaCsp.includes(dir), `meta CSP 应保留指令：${dir}`);
  }

  const withExtraUnsupported = `${globalHeaders['Content-Security-Policy']}; report-uri /csp-report; sandbox allow-scripts`;
  const cleaned = deriveMetaCsp(withExtraUnsupported);
  assert.equal(cleaned, metaCsp, 'report-uri 与 sandbox 也应被剔除');
});

test('injectSecurityMeta 注入 <head> 且避免重复注入', () => {
  const globalHeaders = readGlobalHeaders(fromRoot('deploy/_headers'));
  const metaCsp = deriveMetaCsp(globalHeaders['Content-Security-Policy']);
  const referrerPolicy = globalHeaders['Referrer-Policy'];

  for (const page of HTML_PAGES) {
    const src = readFileSync(fromRoot(page), 'utf8');
    const once = injectSecurityMeta(src, { csp: metaCsp, referrerPolicy });
    assert.match(once, /<meta http-equiv="Content-Security-Policy" content="[^"]+">/i, `${page} 应注入 CSP meta`);
    assert.match(once, /<meta name="referrer" content="strict-origin-when-cross-origin">/i, `${page} 应注入 referrer meta`);
    assert.ok(!/<meta http-equiv="Content-Security-Policy"[^>]*frame-ancestors/i.test(once), `${page} meta CSP 不应含 frame-ancestors`);

    const headEnd = once.indexOf('</head>');
    const cspPos = once.indexOf('http-equiv="Content-Security-Policy"');
    const refPos = once.indexOf('name="referrer"');
    assert.ok(cspPos > 0 && cspPos < headEnd, `${page} CSP meta 应位于 </head> 之前`);
    assert.ok(refPos > 0 && refPos < headEnd, `${page} referrer meta 应位于 </head> 之前`);

    const twice = injectSecurityMeta(once, { csp: metaCsp, referrerPolicy });
    assert.equal(twice, once, `${page} 重复调用不应重复注入`);
  }
});

test('若 dist/ 已生成，5 个构建产物 HTML 均包含预期 meta CSP 与 referrer', () => {
  const distDir = fromRoot('dist');
  if (!existsSync(distDir)) return;

  for (const page of HTML_PAGES) {
    const html = readFileSync(join(distDir, page), 'utf8');
    const cspMatch = html.match(/<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*content\s*=\s*"([^"]+)"[^>]*>/i);
    assert.ok(cspMatch, `dist/${page} 缺少 meta Content-Security-Policy`);
    assert.ok(!/\bframe-ancestors\b/i.test(cspMatch[1]), `dist/${page} meta CSP 不应包含 frame-ancestors`);
    for (const dir of EXPECTED_META_DIRECTIVES) {
      assert.ok(cspMatch[1].includes(dir), `dist/${page} meta CSP 缺少指令：${dir}`);
    }
    assert.match(
      html,
      /<meta\b[^>]*name\s*=\s*["']referrer["'][^>]*content\s*=\s*["']strict-origin-when-cross-origin["'][^>]*>/i,
      `dist/${page} 缺少 meta referrer`,
    );
  }
});
