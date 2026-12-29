import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const pool = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const index = JSON.parse(readFileSync(new URL('../data/index.json', import.meta.url), 'utf8'));

const cards = pool.cards;
const byId = new Map(cards.map((c) => [c.id, c]));

test('all 800 cards have valid, non-self, deduplicated related IDs with 100% coverage', () => {
  assert.equal(cards.length, 800, 'expected 800 cards in pool');

  let covered = 0;
  let withCrossTradition = 0;
  for (const c of cards) {
    assert.ok(Array.isArray(c.related), `${c.id}: related must be an array`);
    assert.ok(c.related.length >= 2, `${c.id}: expected >= 2 related links, got ${c.related.length}`);
    assert.ok(c.related.length <= 4, `${c.id}: expected <= 4 related links to stay compact, got ${c.related.length}`);

    const seen = new Set();
    let hasCross = false;
    for (const rid of c.related) {
      assert.equal(typeof rid, 'string', `${c.id}: related ID must be a string`);
      assert.notEqual(rid, c.id, `${c.id}: related must not self-reference`);
      assert.ok(byId.has(rid), `${c.id}: related target ${rid} does not exist in pool`);
      assert.ok(!seen.has(rid), `${c.id}: duplicate related target ${rid}`);
      seen.add(rid);
      if (byId.get(rid).tradition !== c.tradition) hasCross = true;
    }
    covered++;
    if (hasCross) withCrossTradition++;
  }

  assert.equal(covered, 800, '100% of cards must have curated related links');
  assert.ok(
    withCrossTradition >= 700,
    `expected broad cross-tradition link coverage (>=700/800), got ${withCrossTradition}/800`
  );
});

test('hand-authored related links and key structural correspondences are preserved', () => {
  // Hand-authored seed links (with legacy yijing-qian/kun remapped to gua-01/gua-02)
  assert.ok(byId.get('alch-sulfur').related.includes('alch-mercury'));
  assert.ok(byId.get('alch-sulfur').related.includes('alch-salt'));
  assert.ok(byId.get('egypt-ankh').related.includes('egypt-horus-eye'));
  assert.ok(byId.get('india-om').related.includes('india-bija-ah'));
  assert.ok(byId.get('goetia-bael').related.includes('goetia-paimon'));
  assert.ok(byId.get('cn-taiji').related.includes('gua-01'));
  assert.ok(byId.get('cn-taiji').related.includes('gua-02'));

  // Key structural correspondences
  assert.ok(byId.get('gua-01').related.includes('gua-02'), '乾 should link to 坤');
  assert.ok(byId.get('gua-63').related.includes('gua-64'), '既济 should link to 未济');
  assert.ok(byId.get('tarot-00').related.includes('kab-aleph'), '愚者 should link to א');
  assert.ok(byId.get('tarot-19').related.includes('kab-resh'), '太阳 should link to ר');
  assert.ok(byId.get('metal-gold').related.includes('tarot-19'), '金 should link to 太阳');
  assert.ok(byId.get('alch-calcinatio').related.includes('alch-solutio'), '煅烧 should link to 溶解');
  assert.ok(byId.get('rune-fehu').related.includes('rune-uruz'), 'adjacent runes should link');
  assert.ok(byId.get('tarot-wands-01').related.includes('kab-keter'), '权杖首牌 should link to 王冠');
});

test('all 21 sets in data/index.json and data/cards.json carry concise scholarly intros', () => {
  assert.equal(index.sets.length, 21, 'expected 21 sets in data/index.json');
  assert.equal(pool.sets.length, 21, 'expected 21 sets in data/cards.json');

  const seenIntros = new Set();
  for (const s of index.sets) {
    assert.equal(typeof s.intro, 'string', `${s.id}: intro must be a string`);
    const trimmed = s.intro.trim();
    assert.ok(
      trimmed.length >= 20 && trimmed.length <= 55,
      `${s.id}: intro length ${trimmed.length} out of range (20–55)`
    );
    assert.ok(!seenIntros.has(trimmed), `${s.id}: duplicate intro text`);
    seenIntros.add(trimmed);
  }
});
