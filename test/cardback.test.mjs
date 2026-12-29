import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const src = readFileSync(new URL('../js/ui/cardback.js', import.meta.url), 'utf8');

function loadCardBack() {
  const sandbox = { Math, Map, Object, String };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox, { filename: 'js/ui/cardback.js' });
  return sandbox.MysticaCardBack;
}

const KNOWN_TIERS = ['N', 'R', 'SR', 'SSR', 'UR'];

test('public API exports MysticaCardBack.cardBack as a function on window/globalThis', () => {
  const api = loadCardBack();
  assert.equal(typeof api, 'object');
  assert.equal(typeof api.cardBack, 'function');

  // Also works when window is undefined (Node/Worker globalThis fallback)
  const globalOnly = { Math, Map, Object, String };
  globalOnly.globalThis = globalOnly;
  vm.runInNewContext(src, globalOnly, { filename: 'js/ui/cardback.js' });
  assert.equal(typeof globalOnly.MysticaCardBack?.cardBack, 'function');
});

test('deterministic memoized output and distinct rarity styling across N/R/SR/SSR/UR', () => {
  const { cardBack } = loadCardBack();
  const outputs = new Map();

  for (const tier of KNOWN_TIERS) {
    const first = cardBack(tier);
    const second = cardBack(tier);
    assert.equal(typeof first, 'string');
    assert.equal(first, second, `cardBack(${tier}) must be deterministic`);
    assert.ok(first.includes(`>${tier}</text>`), `cardBack(${tier}) must render rarity label`);
    outputs.set(tier, first);
  }

  // Every rarity tier produces a distinct visual variant
  const uniqueOutputs = new Set(outputs.values());
  assert.equal(uniqueOutputs.size, KNOWN_TIERS.length, 'each rarity tier must have distinct SVG artwork');
});

test('SVG structure, viewBox, accessibility hooks, gradient integrity, and low DOM bloat', () => {
  const { cardBack } = loadCardBack();

  for (const tier of KNOWN_TIERS) {
    const svg = cardBack(tier);
    assert.match(svg, /^<svg\s[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, `${tier}: must include SVG xmlns`);
    assert.match(svg, /class="card-back-svg"/, `${tier}: must preserve .card-back-svg hook`);
    assert.match(svg, /viewBox="0 0 200 280"/, `${tier}: must declare portrait viewBox`);
    assert.match(svg, /width="100%"/, `${tier}: must keep width="100%"`);
    assert.match(svg, /height="100%"/, `${tier}: must keep height="100%"`);
    assert.match(svg, /aria-hidden="true"/, `${tier}: must remain decorative (aria-hidden)`);
    assert.ok(svg.endsWith('</svg>'), `${tier}: must close root <svg>`);
    assert.ok(svg.includes('<defs>') && svg.includes('</defs>'), `${tier}: must contain balanced <defs>`);

    // No heavy filters, scripts, or continuous SMIL/CSS animations (reduced-motion safe)
    assert.doesNotMatch(
      svg,
      /<script|<animate|<set\b|<style|<feTurbulence|<filter/i,
      `${tier}: must stay lightweight and motion-safe`
    );

    // Every url(#id) reference must match a defined id="..." in <defs>
    const definedIds = new Set([...svg.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const referencedIds = [...svg.matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]);
    assert.ok(referencedIds.length >= 3, `${tier}: expected layered gradient references`);
    for (const refId of referencedIds) {
      assert.ok(definedIds.has(refId), `${tier}: broken gradient reference url(#${refId})`);
    }

    // Keep SVG DOM node count compact (no per-tick DOM explosion)
    const shapeCount = (svg.match(/<(?:rect|circle|path|line|polygon|ellipse|text)\b/g) || []).length;
    assert.ok(
      shapeCount >= 12 && shapeCount <= 40,
      `${tier}: expected compact SVG node count (12..40), got ${shapeCount}`
    );
  }
});

test('edge and fallback inputs safely default to N palette and XML-escape labels', () => {
  const { cardBack } = loadCardBack();

  for (const raw of [undefined, null, '', 'MYTHIC', 42, 'toString', '__proto__', 'constructor']) {
    const svg = cardBack(raw);
    assert.ok(svg.startsWith('<svg '), `fallback for ${String(raw)} must return valid SVG`);
    assert.ok(svg.includes('cb-bg-n'), `fallback for ${String(raw)} must use N palette`);
    assert.ok(svg.includes('cb-gold-n'), `fallback for ${String(raw)} must use N gold gradient`);
    assert.ok(svg.endsWith('</svg>'));
  }

  const xss = '<script>"x"&\'y\'</script>';
  const escapedSvg = cardBack(xss);
  assert.doesNotMatch(escapedSvg, /<script>/, 'must never allow unescaped tags in label');
  assert.ok(
    escapedSvg.includes('&lt;script&gt;&quot;x&quot;&amp;&#39;y&#39;&lt;/script&gt;'),
    'must XML-escape all 5 special characters in fallback label'
  );
});

test('bounded cache handles >32 distinct keys without throwing or corrupting known tiers', () => {
  const { cardBack } = loadCardBack();
  const urBefore = cardBack('UR');

  for (let i = 0; i < 60; i++) {
    const out = cardBack(`CUSTOM_${i}`);
    assert.ok(out.includes(`>CUSTOM_${i}</text>`));
  }

  assert.equal(cardBack('UR'), urBefore, 'known tier output remains identical after cache saturation');
});
