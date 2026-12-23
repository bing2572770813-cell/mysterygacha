import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  LUNAR_PHASES,
  PLANETS,
  getCelestialState,
  normalizeElement,
  cardVoiceSpec,
  analyzeConjunction,
  pickOrbitCards,
} from '../js/ui/instrument.js';

const require = createRequire(import.meta.url);
const Pool = require('../js/core/pool.js');
const poolData = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const realPool = Pool.createPool(poolData);

test('pickOrbitCards returns 7 valid cards for both empty and populated saves', () => {
  const emptyOrbit = pickOrbitCards(realPool, { cards: {}, fav: [] }, 0);
  assert.equal(emptyOrbit.cards.length, 7);
  assert.equal(emptyOrbit.isArchetype, true);
  for (const c of emptyOrbit.cards) {
    assert.ok(c && typeof c.id === 'string' && c.id.length > 0);
    assert.ok(typeof c.name_cn === 'string' && c.name_cn.length > 0);
  }

  const ownedOrbit = pickOrbitCards(realPool, { cards: { 'rune-fehu': 1, 'egypt-ankh': 2 }, fav: ['egypt-ankh'] }, 0);
  assert.equal(ownedOrbit.cards.length, 7);
  assert.equal(ownedOrbit.isArchetype, false);
  assert.equal(ownedOrbit.cards[0].id, 'egypt-ankh');
});

test('getCelestialState computes valid lunar phase, illumination, and Chaldean planetary hour', () => {
  // Known new moon epoch (2000-01-06T18:14:00Z) should yield 朔月 and 0% illumination
  const newMoon = getCelestialState(new Date(Date.UTC(2000, 0, 6, 18, 14, 0)));
  assert.equal(newMoon.lunar.name, '朔月');
  assert.equal(newMoon.illumination, 0);
  assert.equal(newMoon.waxing, true);
  assert.ok(PLANETS.some(p => p.id === newMoon.planet.id));

  // Half synodic month later (~14.765 days) should yield 满月 and ~100% illumination
  const fullMoon = getCelestialState(new Date(Date.UTC(2000, 0, 6, 18, 14, 0) + 14.765294 * 86400000));
  assert.equal(fullMoon.lunar.name, '满月');
  assert.equal(fullMoon.illumination, 100);
  assert.equal(LUNAR_PHASES.length, 8);
});

test('normalizeElement maps compound and empty card elements cleanly', () => {
  assert.equal(normalizeElement('火'), '火');
  assert.equal(normalizeElement('风／生命'), '风');
  assert.equal(normalizeElement('阴阳'), '以太');
  assert.equal(normalizeElement('—'), '以太');
  assert.equal(normalizeElement(''), '以太');
});

test('cardVoiceSpec derives deterministic pitch and rarity harmonics from card metadata', () => {
  const nSpec = cardVoiceSpec({ id: 'rune-fehu', element: '火', number: '1', rarity: 'N' });
  const urSpec = cardVoiceSpec({ id: 'alch-stone', element: '以太', number: '7', rarity: 'UR' });
  assert.equal(nSpec.element, '火');
  assert.equal(nSpec.harmonics, 1);
  assert.equal(urSpec.element, '以太');
  assert.equal(urSpec.harmonics, 5);
  assert.ok(nSpec.freq > 100 && nSpec.freq < 1000);
  assert.deepEqual(nSpec, cardVoiceSpec({ id: 'rune-fehu', element: '火', number: '1', rarity: 'N' }));
});

test('analyzeConjunction synthesizes elemental relationships and boosts celestial alignment', () => {
  const celestial = getCelestialState(new Date(Date.UTC(2026, 11, 22, 12, 0, 0)));
  const sameEl = [
    { id: 'c1', name_cn: '菲胡', element: '火', flavor: '牛群不停蹄。' },
    { id: 'c2', name_cn: '苏里萨兹', element: '火', flavor: '向外为刺。' },
    { id: 'c3', name_cn: '肯纳兹', element: '火', flavor: '火炬照暗室。' },
  ];
  const r1 = analyzeConjunction(sameEl, { ...celestial, element: '火' });
  assert.equal(r1.relation, '同元共鸣');
  assert.equal(r1.celestialMatch, true);
  assert.ok(r1.harmony >= 95 && r1.harmony <= 99);
  assert.equal(r1.lines.length, 4);
  assert.ok(r1.title.includes('纯火星印'));

  const generative = [
    { id: 'g1', name_cn: '木印', element: '木', flavor: '生发。' },
    { id: 'g2', name_cn: '火印', element: '火', flavor: '炽烈。' },
    { id: 'g3', name_cn: '土印', element: '土', flavor: '厚载。' },
  ];
  const r2 = analyzeConjunction(generative, celestial);
  assert.equal(r2.relation, '相生流转');
  assert.ok(r2.harmony >= 86);
});

test('instrument overlay guards inert/focus-trap, cycle oracle reset, visibility pause, and pack3d pause', () => {
  const instSrc = readFileSync(new URL('../js/ui/instrument.js', import.meta.url), 'utf8');
  assert.match(instSrc, /setBackgroundInert\(true\)/, '开启星仪时应将背景地标置为 inert');
  assert.match(instSrc, /setBackgroundInert\(false\)/, '关闭星仪时应恢复背景地标');
  assert.match(instSrc, /e\.key === 'Tab'/, '星仪弹层应支持 Tab / Shift+Tab 焦点环路');
  assert.match(instSrc, /overlayEl\.classList\.remove\('has-oracle'\)/, '换仪时应移除 has-oracle 并重算画布尺寸');
  assert.match(instSrc, /visibilitychange/, '标签页隐藏时应暂停星仪 rAF 循环');

  const pack3dSrc = readFileSync(new URL('../js/ui/pack3d.js', import.meta.url), 'utf8');
  assert.match(pack3dSrc, /getElementById\('astralOverlay'\)/, '星仪开启时 pack3d 应暂停背景 rAF');
});
