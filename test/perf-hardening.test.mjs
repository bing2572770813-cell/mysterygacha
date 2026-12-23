import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { computeSynchronicities, transcribeGlyphs } from '../js/ui/astrolabe.js';

const poolData = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const cards = poolData.cards;

const PLANET_SYMS = { 太阳: '☉', 月亮: '☽', 水星: '☿', 金星: '♀', 火星: '♂', 木星: '♃', 土星: '♄' };
const isFilled = v => v != null && String(v).trim() !== '' && String(v).trim() !== '—';
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function refComputeSynchronicities(card, allCards, { limit = 10, crossOnly = true } = {}) {
  const relatedSet = new Set(Array.isArray(card.related) ? card.related : []);
  const scored = [];
  for (const other of allCards) {
    if (!other || other.id === card.id) continue;
    if (crossOnly && other.system === card.system && !relatedSet.has(other.id)) continue;
    let score = 0;
    const reasons = [];
    if (relatedSet.has(other.id)) { score += 50; reasons.push('典籍互证'); }
    if (isFilled(card.planet) && other.planet === card.planet) {
      score += 24;
      reasons.push(`同属${card.planet}${PLANET_SYMS[card.planet] ? ' ' + PLANET_SYMS[card.planet] : ''}`);
    }
    if (isFilled(card.metal) && other.metal === card.metal) { score += 20; reasons.push(`同铸圣金属「${card.metal}」`); }
    if (isFilled(card.number) && other.number === card.number && /^\d+$/.test(String(card.number))) {
      score += 14; reasons.push(`同应秘数 ${card.number}`);
    }
    if (isFilled(card.element) && other.element === card.element) { score += 10; reasons.push(`同脉「${card.element}」元素`); }
    if (isFilled(card.color) && other.color === card.color) { score += 8; reasons.push(`同辉「${card.color}」色`); }
    if (isFilled(card.direction) && other.direction === card.direction) { score += 9; reasons.push(`同指「${card.direction}」位`); }
    if (score >= 18 || (relatedSet.has(other.id) && score > 0)) {
      if (other.tradition !== card.tradition) score += 6;
      scored.push({ card: other, score, reasons });
    }
  }
  scored.sort((a, b) => (b.score - a.score) || (hashStr(card.id + a.card.id) - hashStr(card.id + b.card.id)));
  const out = [];
  const perSys = new Map();
  for (const item of scored) {
    const cnt = perSys.get(item.card.system) || 0;
    if (cnt >= 2 && scored.length > limit) continue;
    perSys.set(item.card.system, cnt + 1);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

test('computeSynchronicities inverted index matches brute-force 100% and runs fast', () => {
  // 100% parity across 80 representative cards spanning all 21 sets
  for (let i = 0; i < cards.length; i += 10) {
    const c = cards[i];
    const got = computeSynchronicities(c, cards, { limit: 9, crossOnly: true });
    const exp = refComputeSynchronicities(c, cards, { limit: 9, crossOnly: true });
    assert.deepEqual(
      got.map(x => ({ id: x.card.id, score: x.score, reasons: x.reasons })),
      exp.map(x => ({ id: x.card.id, score: x.score, reasons: x.reasons })),
      `parity mismatch on ${c.id}`,
    );
  }

  // Benchmark: 200 lookups across 800 cards should complete well under 150ms
  const t0 = performance.now();
  let count = 0;
  for (let i = 0; i < 200; i++) {
    count += computeSynchronicities(cards[i], cards).length;
  }
  const elapsed = performance.now() - t0;
  assert.ok(count > 500, `expected >500 synchronicities, got ${count}`);
  assert.ok(elapsed < 150, `computeSynchronicities(200x) too slow: ${elapsed.toFixed(1)}ms`);
});

test('transcribeGlyphs indexed lookup matches brute-force and runs fast', () => {
  const sample = '星辰共时太阳命运守望者炼金术';
  const unicodeCards = cards.filter(c => c && c.glyph && !String(c.glyph).startsWith('svg:'));
  const got = transcribeGlyphs(sample, cards);
  const chars = [...sample];
  assert.equal(got.length, chars.length);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const direct = unicodeCards.find(c => c.name_cn && c.name_cn.includes(ch));
    const expected = direct || unicodeCards[hashStr(ch + ':' + i) % unicodeCards.length];
    assert.equal(got[i].card.id, expected.id, `glyph mismatch at char ${ch}`);
  }

  const t0 = performance.now();
  for (let i = 0; i < 500; i++) transcribeGlyphs(sample, cards);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 40, `transcribeGlyphs(500x) too slow: ${elapsed.toFixed(1)}ms`);
});

test('hardening guards exist for astrolabe race, store quota, SW offline audio, and Dreamer 1 is completely removed', () => {
  const astroView = readFileSync(new URL('../js/app/views/astrolabe.js', import.meta.url), 'utf8');
  assert.match(astroView, /ctx\.view !== 'astrolabe'/, 'astrolabe async mount must pause if view switched away');
  assert.match(astroView, /loader = null/, 'astrolabe loader must reset on import failure for retry');

  const astroUi = readFileSync(new URL('../js/ui/astrolabe.js', import.meta.url), 'utf8');
  assert.match(astroUi, /spatialGrid/, 'astrolabe must use spatial grid for O(1) hit-testing');
  assert.match(astroUi, /ensureBgCache/, 'astrolabe must cache static sky layer offscreen');
  assert.match(astroUi, /suspendAstroAudio/, 'astrolabe must suspend AudioContext when paused/hidden');

  assert.equal(existsSync(new URL('../js/ui/instrument.js', import.meta.url)), false, 'js/ui/instrument.js must be removed');
  assert.equal(existsSync(new URL('../test/instrument.test.mjs', import.meta.url)), false, 'test/instrument.test.mjs must be removed');
  const htmlSrc = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(htmlSrc, /astralTrigger|astralOverlay|astral-seal/, 'index.html must not contain Dreamer 1 markup');
  const cssSrc = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(cssSrc, /\.astral-seal/, 'css/style.css must not contain dead .astral-seal rules');
  const wireSrc = readFileSync(new URL('../js/app/wire.js', import.meta.url), 'utf8');
  assert.doesNotMatch(wireSrc, /instrument|astralTrigger|initAstralSeal/, 'wire.js must not reference Dreamer 1');
  const pack3dSrc = readFileSync(new URL('../js/ui/pack3d.js', import.meta.url), 'utf8');
  assert.doesNotMatch(pack3dSrc, /astralOverlay/, 'pack3d.js must not reference astralOverlay');

  const storeSrc = readFileSync(new URL('../js/app/store.js', import.meta.url), 'utf8');
  assert.match(storeSrc, /QuotaExceededError/, 'store must surface quota-exceeded warning cleanly');
  assert.match(storeSrc, /lastSavedJson/, 'store must skip redundant identical localStorage writes');

  const swSrc = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.doesNotMatch(swSrc, /'js\/ui\/audio\.js'/, 'Service Worker SHELL must not precache removed legacy js/ui/audio.js');
  assert.match(swSrc, /'js\/ui\/sound\.js'/, 'Service Worker SHELL must precache js/ui/sound.js');
  assert.doesNotMatch(swSrc, /instrument\.js/, 'Service Worker SHELL must not reference removed instrument.js');

  const pullSrc = readFileSync(new URL('../js/app/pull.js', import.meta.url), 'utf8');
  assert.match(pullSrc, /pstate\.ceremony\.cancel\(\)/, 'showResult must cancel active ceremony before creating a new timeline');
  assert.match(pullSrc, /canFinishTear\(\)/, 'tearAndDraw completion must guard against navigation or overlay mid-tear');

  assert.doesNotMatch(wireSrc, /patchMiniCardA11y/, 'wire.js must not monkey-patch miniCard a11y');
  assert.match(wireSrc, /g\.globalAlpha\s*=/, 'startStars must use globalAlpha instead of per-frame rgba() strings');
  assert.match(wireSrc, /document\.hidden \|\| ctx\.view !== 'home'/, 'startStars must auto-pause when hidden or away from home');

  const faceSrc = readFileSync(new URL('../js/ui/face.js', import.meta.url), 'utf8');
  assert.match(faceSrc, /<span class="mini-face" aria-hidden="true">/, 'face.js must bake aria-hidden="true" onto .mini-face');

  const routerSrc = readFileSync(new URL('../js/app/router.js', import.meta.url), 'utf8');
  assert.match(routerSrc, /window\.scrollY \|\| 0\) > 0/, 'router.js must skip redundant scrollTo when scrollY === 0');
});
