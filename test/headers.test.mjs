import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// 安全头解析与 HTML <meta> 回退注入测试：确保 deploy/_headers 为单一事实来源。
import { test } from 'node:test';
import { fromRoot } from '../tools/lib/common.mjs';
import {
  deriveMetaCsp,
  injectSecurityMeta,
  parseCsp,
  parseHeadersFile,
  readGlobalHeaders,
  resolveHeadersForPath,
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

const EXPECTED_IMMUTABLE_ROUTES = [
  '/fonts/sub/*',
  '/img/thumbs/*',
  '/img/cards/*.webp',
  '/img/plates/*.webp',
  '/img/*.png',
];
const EXPECTED_SHORT_CACHE_ROUTES = ['/css/*', '/js/*', '/data/pool.json'];
const EXPECTED_REVALIDATE_ROUTES = [
  '/manifest.webmanifest',
  '/data/index.json',
  '/img/cards/manifest.json',
  '/img/plates/plates.json',
  '/',
  '/index.html',
  '/about.html',
  '/sources.html',
  '/privacy.html',
  '/404.html',
];

test('parseHeadersFile 与 readGlobalHeaders 解析 deploy/_headers 的 /* 全局安全头', () => {
  const headersPath = fromRoot('deploy/_headers');
  const sections = parseHeadersFile(readFileSync(headersPath, 'utf8'));
  assert.ok(sections.has('/*'), '应包含 /* 全局段');

  const globalHeaders = readGlobalHeaders(headersPath);
  assert.equal(globalHeaders['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(globalHeaders['X-Frame-Options'], 'DENY');
  assert.equal(globalHeaders['X-Content-Type-Options'], 'nosniff');
  assert.equal(globalHeaders['Cross-Origin-Opener-Policy'], 'same-origin');
  assert.equal(globalHeaders['Cross-Origin-Resource-Policy'], 'same-origin');
  assert.ok(globalHeaders['Content-Security-Policy']?.includes("frame-ancestors 'none'"));

  const permissions = globalHeaders['Permissions-Policy'] || '';
  for (const feature of [
    'geolocation=()',
    'microphone=()',
    'camera=()',
    'payment=()',
    'usb=()',
    'browsing-topics=()',
    'interest-cohort=()',
  ]) {
    assert.ok(permissions.includes(feature), `Permissions-Policy 应禁用 ${feature}`);
  }

  const httpHeaders = toHttpHeaders(globalHeaders);
  assert.equal(httpHeaders['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.equal(httpHeaders['x-frame-options'], 'DENY');
  assert.equal(httpHeaders['x-content-type-options'], 'nosniff');
  assert.equal(httpHeaders['cross-origin-opener-policy'], 'same-origin');
  assert.equal(httpHeaders['cross-origin-resource-policy'], 'same-origin');
  assert.ok(httpHeaders['permissions-policy']);
  assert.ok(httpHeaders['content-security-policy']);
  for (const key of Object.keys(httpHeaders)) {
    assert.equal(key, key.toLowerCase(), 'HTTP/2 要求响应头键名全小写');
  }
});

test('CSP 严格不变量：禁止 unsafe-eval、禁止通配符来源、锁定关键指令', () => {
  const globalHeaders = readGlobalHeaders(fromRoot('deploy/_headers'));
  const csp = globalHeaders['Content-Security-Policy'] || '';
  const directives = parseCsp(csp);

  assert.ok(!/unsafe-eval/i.test(csp), 'CSP 不得包含 unsafe-eval');
  assert.ok(
    !/unsafe-inline/i.test((directives.get('script-src') || []).join(' ')),
    'script-src 不得包含 unsafe-inline'
  );

  for (const dir of [
    'default-src',
    'script-src',
    'connect-src',
    'worker-src',
    'font-src',
    'object-src',
    'frame-src',
    'frame-ancestors',
  ]) {
    const tokens = directives.get(dir);
    assert.ok(tokens && tokens.length > 0, `CSP 缺少必要指令：${dir}`);
    assert.ok(!tokens.includes('*'), `${dir} 不得包含通配符 *`);
    assert.ok(!tokens.some((t) => /^https?:\/\//i.test(t)), `${dir} 不得允许外部 http(s) 源`);
  }

  assert.deepEqual(directives.get('default-src'), ["'self'"]);
  assert.deepEqual(directives.get('script-src'), ["'self'"]);
  assert.deepEqual(directives.get('object-src'), ["'none'"]);
  assert.deepEqual(directives.get('frame-src'), ["'none'"]);
  assert.deepEqual(directives.get('frame-ancestors'), ["'none'"]);
  assert.ok(["'none'", "'self'"].includes((directives.get('base-uri') || [])[0]), 'base-uri 必须为 none 或 self');
  assert.ok(["'none'", "'self'"].includes((directives.get('form-action') || [])[0]), 'form-action 必须为 none 或 self');
});

test('deploy/_headers 所有缓存路由段完整且符合预期策略', () => {
  const sections = parseHeadersFile(readFileSync(fromRoot('deploy/_headers'), 'utf8'));

  for (const route of EXPECTED_IMMUTABLE_ROUTES) {
    assert.equal(
      sections.get(route)?.get('Cache-Control'),
      'public, max-age=31536000, immutable',
      `${route} 应为 1 年 immutable 缓存`
    );
  }
  for (const route of EXPECTED_SHORT_CACHE_ROUTES) {
    assert.equal(
      sections.get(route)?.get('Cache-Control'),
      'public, max-age=300, stale-while-revalidate=86400',
      `${route} 应为短缓存 + SWR`
    );
  }
  for (const route of EXPECTED_REVALIDATE_ROUTES) {
    assert.equal(
      sections.get(route)?.get('Cache-Control'),
      'public, max-age=0, must-revalidate',
      `${route} 应每次回源校验`
    );
  }
  assert.equal(
    sections.get('/sw.js')?.get('Cache-Control'),
    'no-cache, no-store, must-revalidate',
    '/sw.js 应禁止缓存'
  );
});

test('resolveHeadersForPath 正确匹配嵌套路径、尾随斜杠、查询串与全局回退', () => {
  const sections = parseHeadersFile(readFileSync(fromRoot('deploy/_headers'), 'utf8'));

  const fontHdrs = resolveHeadersForPath(sections, '/fonts/sub/NotoSansRunic-Regular.woff2');
  assert.equal(fontHdrs['Cache-Control'], 'public, max-age=31536000, immutable');
  assert.equal(fontHdrs['X-Content-Type-Options'], 'nosniff');

  const nestedJs = resolveHeadersForPath(sections, '/js/app/views/home.js?v=123');
  assert.equal(nestedJs['Cache-Control'], 'public, max-age=300, stale-while-revalidate=86400');
  assert.equal(nestedJs['X-Frame-Options'], 'DENY');

  const trailingSlashHtml = resolveHeadersForPath(sections, '/about.html/');
  assert.equal(trailingSlashHtml['Cache-Control'], 'public, max-age=0, must-revalidate');
  assert.equal(trailingSlashHtml['Referrer-Policy'], 'strict-origin-when-cross-origin');

  const swHdrs = resolveHeadersForPath(sections, '/sw.js');
  assert.equal(swHdrs['Cache-Control'], 'no-cache, no-store, must-revalidate');
  assert.ok(swHdrs['Content-Security-Policy']);

  const unknownNested = resolveHeadersForPath(sections, '/unknown/nested/path');
  assert.equal(unknownNested['Cache-Control'], undefined);
  assert.equal(unknownNested['X-Content-Type-Options'], 'nosniff');
  assert.equal(unknownNested['X-Frame-Options'], 'DENY');
});

test('边界与非法输入处理：空路径、缺失文件、非字符串参数不抛错', () => {
  assert.deepEqual(readGlobalHeaders(''), {});
  assert.deepEqual(readGlobalHeaders('/nonexistent/path/_headers'), {});
  assert.equal(parseHeadersFile(null).size, 0);
  assert.equal(parseHeadersFile('  orphan-header: val\n# comment\ninvalid-line').size, 1);
  assert.equal(parseCsp(null).size, 0);
  assert.equal(parseCsp('').size, 0);
  assert.equal(deriveMetaCsp(null), '');
  assert.equal(deriveMetaCsp(''), '');
  assert.deepEqual(toHttpHeaders(undefined), {});
  assert.deepEqual(toHttpHeaders({ 'X-Test': 'ok', Empty: undefined, Nil: null }), { 'x-test': 'ok' });
  assert.deepEqual(resolveHeadersForPath(null, '/'), {});
  assert.deepEqual(resolveHeadersForPath(new Map(), ''), {});
});

test('deriveMetaCsp 剔除 meta 不支持的指令并保留所有受支持指令', () => {
  const globalHeaders = readGlobalHeaders(fromRoot('deploy/_headers'));
  const metaCsp = deriveMetaCsp(globalHeaders['Content-Security-Policy']);

  assert.ok(!/\bframe-ancestors\b/i.test(metaCsp), 'meta CSP 不应包含 frame-ancestors');
  assert.ok(!/\breport-uri\b/i.test(metaCsp), 'meta CSP 不应包含 report-uri');
  assert.ok(!/\bsandbox\b/i.test(metaCsp), 'meta CSP 不应包含 sandbox');
  for (const dir of EXPECTED_META_DIRECTIVES) {
    assert.ok(metaCsp.includes(dir), `meta CSP 应保留指令：${dir}`);
  }

  const withExtraUnsupported = `${globalHeaders['Content-Security-Policy']}; report-uri /csp-report; sandbox allow-scripts`;
  const cleaned = deriveMetaCsp(withExtraUnsupported);
  assert.equal(cleaned, metaCsp, 'report-uri 与 sandbox 也应被剔除');
});

test('injectSecurityMeta 注入 <head>、转义属性、支持无 charset/无 head 边界且避免重复注入', () => {
  const globalHeaders = readGlobalHeaders(fromRoot('deploy/_headers'));
  const metaCsp = deriveMetaCsp(globalHeaders['Content-Security-Policy']);
  const referrerPolicy = globalHeaders['Referrer-Policy'];

  for (const page of HTML_PAGES) {
    const src = readFileSync(fromRoot(page), 'utf8');
    const once = injectSecurityMeta(src, { csp: metaCsp, referrerPolicy });
    assert.match(once, /<meta http-equiv="Content-Security-Policy" content="[^"]+">/i, `${page} 应注入 CSP meta`);
    assert.match(
      once,
      /<meta name="referrer" content="strict-origin-when-cross-origin">/i,
      `${page} 应注入 referrer meta`
    );
    assert.ok(
      !/<meta http-equiv="Content-Security-Policy"[^>]*frame-ancestors/i.test(once),
      `${page} meta CSP 不应含 frame-ancestors`
    );

    const headEnd = once.indexOf('</head>');
    const cspPos = once.indexOf('http-equiv="Content-Security-Policy"');
    const refPos = once.indexOf('name="referrer"');
    assert.ok(cspPos > 0 && cspPos < headEnd, `${page} CSP meta 应位于 </head> 之前`);
    assert.ok(refPos > 0 && refPos < headEnd, `${page} referrer meta 应位于 </head> 之前`);

    const twice = injectSecurityMeta(once, { csp: metaCsp, referrerPolicy });
    assert.equal(twice, once, `${page} 重复调用不应重复注入`);
  }

  const noCharset = '<html><head><title>x</title></head><body></body></html>';
  const injectedNoCharset = injectSecurityMeta(noCharset, { csp: "default-src 'self'", referrerPolicy: 'no-referrer' });
  assert.ok(injectedNoCharset.includes('<head>\n<meta http-equiv="Content-Security-Policy"'));
  assert.ok(injectedNoCharset.includes('<meta name="referrer" content="no-referrer">'));

  const noHead = '<body>plain</body>';
  assert.equal(injectSecurityMeta(noHead, { csp: "default-src 'self'" }), noHead);

  const escaped = injectSecurityMeta('<head></head>', { csp: 'default-src "self" & <test>' });
  assert.ok(escaped.includes('&quot;self&quot; &amp; &lt;test&gt;'), '应转义 HTML 属性特殊字符');
});

test('若 dist/ 已生成，5 个构建产物 HTML 均包含预期 meta CSP 与 referrer', () => {
  const distDir = fromRoot('dist');
  if (!existsSync(distDir)) return;

  for (const page of HTML_PAGES) {
    const html = readFileSync(join(distDir, page), 'utf8');
    const cspMatch = html.match(
      /<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*content\s*=\s*"([^"]+)"[^>]*>/i
    );
    assert.ok(cspMatch, `dist/${page} 缺少 meta Content-Security-Policy`);
    assert.ok(!/\bframe-ancestors\b/i.test(cspMatch[1]), `dist/${page} meta CSP 不应包含 frame-ancestors`);
    for (const dir of EXPECTED_META_DIRECTIVES) {
      assert.ok(cspMatch[1].includes(dir), `dist/${page} meta CSP 缺少指令：${dir}`);
    }
    assert.match(
      html,
      /<meta\b[^>]*name\s*=\s*["']referrer["'][^>]*content\s*=\s*["']strict-origin-when-cross-origin["'][^>]*>/i,
      `dist/${page} 缺少 meta referrer`
    );
  }
});
