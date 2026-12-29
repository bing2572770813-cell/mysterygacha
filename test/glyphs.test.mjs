import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const prngSrc = readFileSync(new URL('../js/core/prng.js', import.meta.url), 'utf8');
const glyphsSrc = readFileSync(new URL('../js/ui/glyphs.js', import.meta.url), 'utf8');

function loadGlyphs() {
  const sandbox = { Math, Number, String, Object, Map };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(prngSrc, sandbox);
  vm.runInNewContext(glyphsSrc, sandbox);
  return sandbox.MysticaGlyphs;
}

const EXPECTED_FAMILIES = [
  '七十二柱',
  '道教符箓',
  '北欧九界',
  '塔罗大阿卡纳',
  '塔罗小阿卡纳',
  '中美洲',
  '埃及圣书体',
  '炼金工序',
  '卡巴拉质点',
  '脉轮与种子字',
  '欧甘字母',
  '凯尔特神话',
  '斯拉夫神话',
  '因纽特',
  '波利尼西亚',
  '非洲与加勒比',
  '东亚信仰',
  '美索不达米亚',
];

function assertValidGlyphSvg(svg, label) {
  assert.equal(typeof svg, 'string', `${label}: expected string`);
  assert.ok(svg.startsWith('<svg '), `${label}: must start with <svg`);
  assert.ok(svg.endsWith('</svg>'), `${label}: must end with </svg>`);
  assert.match(svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, `${label}: must include SVG xmlns`);
  assert.match(svg, /viewBox="0 0 240 240"/, `${label}: must use consistent 240x240 viewBox`);
  assert.match(svg, /aria-hidden="true"/, `${label}: must include aria-hidden="true"`);
  assert.match(svg, /focusable="false"/, `${label}: must include focusable="false"`);
  assert.match(svg, /stroke="currentColor"/, `${label}: must preserve currentColor stroke inheritance`);
  assert.match(svg, /stroke-linecap="round"/, `${label}: must include round linecap`);
  assert.match(svg, /stroke-linejoin="round"/, `${label}: must include round linejoin`);
  assert.doesNotMatch(svg, /\bNaN\b|\bundefined\b/, `${label}: must not contain NaN or undefined`);
  const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  assert.ok(inner.length > 40, `${label}: SVG body should contain meaningful geometry`);
}

test('MysticaGlyphs preserves backward-compatible API surface and all 18 family keys', () => {
  const G = loadGlyphs();
  assert.ok(G, 'window.MysticaGlyphs must be defined');
  assert.equal(typeof G.render, 'function', 'MysticaGlyphs.render must be a function');
  assert.ok(Array.isArray(G.families), 'MysticaGlyphs.families must be an array');
  assert.deepEqual(G.families, EXPECTED_FAMILIES);
});

test('all registered glyph families render valid, accessible, deterministic SVG markup', () => {
  const G = loadGlyphs();
  for (const family of G.families) {
    const svgA = G.render({ id: `card-${family}-1`, system: family });
    const svgB = G.render({ id: `card-${family}-2`, system: family }, { size: 96 });
    assertValidGlyphSvg(svgA, family);
    assertValidGlyphSvg(svgB, `${family}@96`);
    assert.match(svgA, /width="240" height="240"/, `${family}: default size should be 240`);
    assert.match(svgB, /width="96" height="96"/, `${family}: custom size should be applied`);
    assert.doesNotMatch(svgA, /class="seal seal-fallback"/, `${family}: registered family must not hit fallback`);

    // String family key invocation also resolves cleanly
    const byKey = G.render(family, { size: 120 });
    assertValidGlyphSvg(byKey, `${family}(string)`);
    assert.match(byKey, /width="120" height="120"/);
  }
});

test('Ogham family renders all 20 traditional Ogham letters deterministically', () => {
  const G = loadGlyphs();
  const letters = [
    'beith', 'luis', 'fearn', 'saille', 'nion',
    'huath', 'duir', 'tinne', 'coll', 'muin',
    'gort', 'ngetal', 'straif', 'ruis', 'ailm',
    'onn', 'ur', 'eadhadh', 'iodhadh', 'eabhadh',
  ];
  const outputs = new Set();
  for (const letter of letters) {
    const svg = G.render({ id: `ogam-${letter}`, system: '欧甘字母' });
    assertValidGlyphSvg(svg, `ogam-${letter}`);
    assert.match(svg, /class="seal seal-ogham"/);
    outputs.add(svg);
  }
  assert.equal(outputs.size, 20, 'all 20 Ogham letters should produce distinct inscriptions');
});

test('unknown, empty, non-string, and prototype-polluting inputs fall back safely without throwing', () => {
  const G = loadGlyphs();
  const badInputs = [
    null,
    undefined,
    '',
    '   ',
    0,
    42,
    true,
    {},
    [],
    Symbol('glyph'),
    { id: 'x', system: '未知体系' },
    { id: 'x', system: 'constructor' },
    { id: 'x', system: 'toString' },
    { id: 'x', system: '__proto__' },
    { id: 'ogam-constructor', system: '欧甘字母' },
  ];

  for (const input of badInputs) {
    const svg = G.render(input);
    assertValidGlyphSvg(svg, `badInput(${typeof input})`);
    if (!input || input.system !== '欧甘字母') {
      assert.match(svg, /class="seal seal-fallback"/, 'unknown input should use deterministic fallback class');
    }
  }

  // Fallback determinism
  assert.equal(
    G.render({ id: 'unknown-42', system: '不存在' }),
    G.render({ id: 'unknown-42', system: '不存在' }),
    'fallback rendering must be deterministic',
  );

  // Invalid opts are sanitized without throwing or injecting invalid dimensions
  for (const badOpts of [null, undefined, 123, 'bad', { size: -10 }, { size: 0 }, { size: NaN }, { size: Infinity }, { size: '"><script>' }]) {
    const svg = G.render({ id: 'bael', system: '七十二柱' }, badOpts);
    assertValidGlyphSvg(svg, `badOpts(${String(badOpts)})`);
    assert.match(svg, /width="240" height="240"/);
  }
});

test('memoization caches repeated renders and enforces bounded capacity', () => {
  const G = loadGlyphs();
  G.clearCache();

  const card = { id: 'goetia-bael', system: '七十二柱' };
  const first = G.render(card, { size: 220 });
  const stats1 = G.cacheStats();
  assert.equal(stats1.misses, 1);
  assert.equal(stats1.hits, 0);
  assert.equal(stats1.size, 1);

  const second = G.render(card, { size: 220 });
  const stats2 = G.cacheStats();
  assert.equal(second, first, 'cached SVG must be identical');
  assert.equal(stats2.hits, 1, 'repeated render must hit memoization cache');
  assert.equal(stats2.misses, 1);

  // Different size reuses body cache without duplicating body entry
  const thumb = G.render(card, { size: 96 });
  assert.notEqual(thumb, first);
  const stats3 = G.cacheStats();
  assert.equal(stats3.bodySize, 1, 'body cache should be shared across sizes');
  assert.equal(stats3.size, 2, 'SVG cache should store both sizes');

  // Bounded eviction: rendering more unique entries than maxSize stays bounded
  const max = stats3.maxSize;
  for (let i = 0; i < max + 64; i++) {
    G.render({ id: `stress-${i}`, system: '道教符箓' }, { size: 120 });
  }
  const statsAfter = G.cacheStats();
  assert.ok(statsAfter.size <= max, `SVG cache size (${statsAfter.size}) must stay <= ${max}`);
  assert.ok(statsAfter.bodySize <= max, `body cache size (${statsAfter.bodySize}) must stay <= ${max}`);
});
