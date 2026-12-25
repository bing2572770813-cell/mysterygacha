import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { computeSynchronicities, formatStarAnnouncement } from '../js/ui/astrolabe.js';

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

test('hardening guards exist for astrolabe race, store quota, SW offline audio, and removed sub-features', () => {
  const astroView = readFileSync(new URL('../js/app/views/astrolabe.js', import.meta.url), 'utf8');
  assert.match(astroView, /ctx\.view !== 'astrolabe'/, 'astrolabe async mount must pause if view switched away');
  assert.match(astroView, /loader = null/, 'astrolabe loader must reset on import failure for retry');

  const astroUi = readFileSync(new URL('../js/ui/astrolabe.js', import.meta.url), 'utf8');
  assert.match(astroUi, /spatialGrid/, 'astrolabe must use spatial grid for O(1) hit-testing');
  assert.match(astroUi, /ensureBgCache/, 'astrolabe must cache static sky layer offscreen');
  assert.match(astroUi, /suspendAstroAudio/, 'astrolabe must suspend AudioContext when paused/hidden');
  assert.doesNotMatch(
    astroUi,
    /weaveProphecy|CIPHER_SEALS|transcribeGlyphs|renderOracleScrollCanvas|wrapCanvasText|GLYPH_INDEX_CACHE|ASTRO_STORE|astroPanelLoom|astroPanelManuscript|astroSendLoom|astroStatusBadge|astro-mode-btn|triangleIds|triSet|msTransInput|loom-grid|ms-seal/,
    'js/ui/astrolabe.js must not contain Oracle Loom, Forbidden Manuscript, or Arcane Glyph Transcriber code/CSS',
  );

  assert.equal(existsSync(new URL('../js/ui/audio.js', import.meta.url)), false, 'js/ui/audio.js must be removed');
  assert.equal(existsSync(new URL('../js/ui/instrument.js', import.meta.url)), false, 'js/ui/instrument.js must be removed');
  assert.equal(existsSync(new URL('../test/instrument.test.mjs', import.meta.url)), false, 'test/instrument.test.mjs must be removed');
  const htmlSrc = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(htmlSrc, /astralTrigger|astralOverlay|astral-seal/, 'index.html must not contain Dreamer 1 markup');
  assert.doesNotMatch(htmlSrc, /三仪织梦|秘典封印/, 'index.html must not mention removed Star Map sub-features');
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
  assert.doesNotMatch(swSrc, /instrument\.js/, 'Service Worker SHELL must not reference removed instrument.js');
  assert.match(swSrc, /isAsset\s*=\s*p\s*=>\s*\/\\\/\(js\|css\|data\|fonts\|img\)\\\//, 'Service Worker runtime SWR must cache js/css/data/fonts/img assets on demand');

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

test('astrolabe Star Map: performance caching, WCAG 2.2 accessibility, owned-only empty state, and layout guards', () => {
  const astroUi = readFileSync(new URL('../js/ui/astrolabe.js', import.meta.url), 'utf8');

  // 1. Performance: offscreen static star cache, zero pointermove/render layout reads, no 60fps idle rAF
  assert.match(astroUi, /ensureStarCache/, 'astrolabe must pre-render static star layer offscreen');
  const pickStarBlock = astroUi.slice(astroUi.indexOf('function pickStar('), astroUi.indexOf('// ── 5.'));
  assert.doesNotMatch(pickStarBlock, /getBoundingClientRect/, 'pickStar must not call getBoundingClientRect during pointermove');
  const resizeBlock = astroUi.slice(astroUi.indexOf('function resizeCanvas('), astroUi.indexOf('function drawSky('));
  assert.doesNotMatch(resizeBlock, /clientWidth|clientHeight|getBoundingClientRect|syncStageGeometry/, 'resizeCanvas must not read layout every frame');
  const pointerMoveBlock = astroUi.slice(astroUi.indexOf("addEventListener('pointermove'"), astroUi.indexOf('const endDrag'));
  assert.doesNotMatch(pointerMoveBlock, /getBoundingClientRect/, 'pointermove must not call getBoundingClientRect');
  const tickBlock = astroUi.slice(astroUi.indexOf('function tick('), astroUi.indexOf('function syncLoop('));
  assert.doesNotMatch(tickBlock, /requestAnimationFrame/, 'dirty-flag tick must not re-queue idle 60fps rAF');

  // 2. WCAG 2.2 Accessibility: keyboard focusable canvas, live region, ARIA states, non-drag controls
  assert.match(astroUi, /id="astroCanvas"[^>]*tabindex="0"/, 'astroCanvas must be keyboard focusable');
  assert.match(astroUi, /id="astroLive"[^>]*aria-live="polite"/, 'astrolabe must expose aria-live="polite" status region');
  assert.match(astroUi, /aria-pressed="/, 'scope and lens toggle buttons must expose aria-pressed');
  for (const id of ['astroPrevStar', 'astroNextStar', 'astroPanLeft', 'astroPanUp', 'astroPanDown', 'astroPanRight']) {
    assert.match(astroUi, new RegExp(`id="${id}"`), `non-drag accessible control #${id} must exist`);
  }

  // Screen-reader announcement formatting parity
  const aten = cards.find(c => c.id === 'egypt-aten') || cards[0];
  const msgUnowned = formatStarAnnouncement(aten, false, { prefix: '聚焦星辰', index: 0, total: 800 });
  assert.ok(msgUnowned.includes(aten.name_cn), 'announcement must include star name');
  assert.ok(msgUnowned.includes(aten.rarity), 'announcement must include rarity');
  assert.ok(msgUnowned.includes('未收藏'), 'announcement must include unowned status');
  const msgOwned = formatStarAnnouncement(aten, true, { prefix: '已锁定星辰', syncCount: 5 });
  assert.ok(msgOwned.includes('已收藏'), 'announcement must include owned status');
  assert.ok(msgOwned.includes('5 条跨文明共时连线'), 'announcement must include sync count');

  // 3. Owned-only empty state & non-overlapping responsive layout
  assert.match(astroUi, /id="astroEmpty"/, 'astrolabe must provide owned-only empty state');
  assert.match(astroUi, /if \(ownedOnly && getOwnedCount\(\) === 0\)/, 'drawSky must not render unowned arcs/stars in owned-only empty state');
  assert.match(astroUi, /class="astro-hud-bar"/, 'astro-banner must sit in dedicated flow bar outside astro-stage');
  assert.match(astroUi, /\.astro-stage\{[^}]*height:clamp\(/, 'astro-stage must use responsive clamp() height');
  assert.match(astroUi, /height:clamp\(260px,\s*calc\(100dvh\s*-\s*var\(--astro-stage-top/, 'astro-stage must subtract top offset and dock clearance clamped between 260px and 450px');
  assert.match(astroUi, /--astro-stage-top/, 'syncStageGeometry must update --astro-stage-top for viewport-aware stage height');
  assert.match(astroUi, /id="astroDossierBackAll"[^>]*>切回全知视界</, 'dossier empty state must offer 切回全知视界 button');
  assert.match(astroUi, /id="astroDossierGoHome"[^>]*>前往主页抽卡</, 'dossier empty state must offer 前往主页抽卡 button');
  assert.match(astroUi, /未在已藏星辰中找到/, 'search must report no-match status in owned scope');
  assert.match(astroUi, /padY\s*=\s*24[\s\S]*?\/\s*1\.07/, 'viewMetrics must reserve >=24px label padding for outer 1.07 ring');
});

test('SW registration deferral, SHELL exclusions, and upgrade-only no-cache install', async () => {
  const { runInNewContext } = await import('node:vm');

  // 1. boot.js defers navigator.serviceWorker.register('sw.js') until window load + idle/timer
  const bootSrc = readFileSync(new URL('../js/app/boot.js', import.meta.url), 'utf8');
  assert.match(bootSrc, /document\.readyState === 'complete'/, 'boot.js must check document.readyState === complete');
  assert.match(bootSrc, /window\.addEventListener\('load'/, 'boot.js must wait for window load event when not yet complete');
  assert.match(bootSrc, /requestIdleCallback/, 'boot.js must schedule SW registration with requestIdleCallback');
  assert.match(bootSrc, /setTimeout\(/, 'boot.js must include setTimeout fallback for SW registration');
  assert.match(bootSrc, /q\.has\('sw'\)/, 'boot.js must preserve ?sw query parameter');
  assert.match(bootSrc, /!q\.has\('nosw'\)/, 'boot.js must preserve ?nosw query parameter');

  // 2. sw.js SHELL excludes duplicate './' and non-boot / lazy assets
  const swSrc = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const shellMatch = swSrc.match(/const SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellMatch, 'sw.js must define SHELL');
  const shellItems = [...shellMatch[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  assert.equal(shellItems.length, new Set(shellItems).size, 'SHELL must not contain duplicate entries');
  for (const forbidden of [
    './',
    'data/index.json',
    'js/app/share.js',
    'js/ui/astrolabe.js',
    'img/icon-192.png',
    'img/icon-512.png',
    'css/page.css',
    'about.html',
    'privacy.html',
    'sources.html',
    '404.html',
  ]) {
    assert.ok(!shellItems.includes(forbidden), `SHELL must exclude non-boot or duplicate entry: ${forbidden}`);
  }

  // 3. Behavioral install test: clean install uses default fetch(url); upgrade uses { cache: 'no-cache' }
  async function runInstall(existingCacheNames) {
    const listeners = new Map();
    const fetchCalls = [];
    const putUrls = [];
    const cacheNames = [...existingCacheNames];
    const sandbox = {
      location: { origin: 'https://example.test' },
      URL,
      Response,
      caches: {
        async keys() { return [...cacheNames]; },
        async open(name) {
          if (!cacheNames.includes(name)) cacheNames.push(name);
          return {
            async put(url) { putUrls.push(url); },
            async keys() { return []; },
          };
        },
        async delete() { return true; },
      },
      async fetch(url, opts) {
        fetchCalls.push({ url, opts });
        return { ok: true, clone() { return this; } };
      },
      self: null,
    };
    sandbox.self = {
      addEventListener(type, fn) { listeners.set(type, fn); },
      async skipWaiting() {},
      clients: { async claim() {} },
    };
    runInNewContext(swSrc, sandbox);
    const onInstall = listeners.get('install');
    assert.ok(typeof onInstall === 'function', 'sw.js must register an install listener');
    let pending = null;
    onInstall({ waitUntil(p) { pending = p; } });
    await pending;
    return { fetchCalls, putUrls };
  }

  const fresh = await runInstall([]);
  assert.equal(fresh.fetchCalls.length, shellItems.length, 'clean install should fetch each SHELL entry once');
  assert.ok(
    fresh.fetchCalls.every(c => c.opts === undefined),
    `clean install must use default fetch(url) without no-cache, got: ${JSON.stringify(fresh.fetchCalls)}`,
  );
  assert.deepEqual(fresh.putUrls, shellItems, 'clean install should cache all SHELL entries');

  const upgrade = await runInstall(['mystica-prev-hash']);
  assert.equal(upgrade.fetchCalls.length, shellItems.length, 'upgrade install should fetch each SHELL entry once');
  assert.ok(
    upgrade.fetchCalls.every(c => c.opts && c.opts.cache === 'no-cache'),
    `upgrade install must use { cache: 'no-cache' } for all SHELL entries, got: ${JSON.stringify(upgrade.fetchCalls)}`,
  );
  assert.deepEqual(upgrade.putUrls, shellItems, 'upgrade install should cache all SHELL entries');
});

test('cold-boot payload regression: no non-home modulepreloads, no eager plates.json fetch, slim plates.json, no #poolIndex.recipes, monotonic router token', () => {
  // 1. Source guards: game.js must not eagerly fetch plates.json; router.js must lazy-load card.js with navToken
  const gameSrc = readFileSync(new URL('../js/game.js', import.meta.url), 'utf8');
  assert.doesNotMatch(gameSrc, /fetch\(['"]img\/plates\/plates\.json['"]\)/, 'js/game.js must not eagerly fetch img/plates/plates.json');

  const routerSrc = readFileSync(new URL('../js/app/router.js', import.meta.url), 'utf8');
  assert.doesNotMatch(routerSrc, /^import\s+\{[^}]*openCard[^}]*\}\s+from\s+['"]\.\/card\.js['"]/m, 'router.js must not statically import card.js');
  assert.match(routerSrc, /import\(['"]\.\/card\.js['"]\)/, 'router.js must dynamically import card.js');
  assert.match(routerSrc, /\bnavToken\b/, 'router.js must guard async view/card transitions with a monotonic navToken');

  const pullSrc = readFileSync(new URL('../js/app/pull.js', import.meta.url), 'utf8');
  assert.doesNotMatch(pullSrc, /^import\s+.*from\s+['"]\.\/(?:card|entries)\.js['"]/m, 'pull.js must not statically import card.js or entries.js');

  const wireSrc = readFileSync(new URL('../js/app/wire.js', import.meta.url), 'utf8');
  assert.doesNotMatch(wireSrc, /^import\s+.*from\s+['"]\.\/(?:card|entries|views\/settings)\.js['"]/m, 'wire.js must not statically import card.js, entries.js, or settings.js');

  // 2. Built dist/ guards (when dist/ is present)
  const distIndexUrl = new URL('../dist/index.html', import.meta.url);
  if (!existsSync(distIndexUrl)) return;

  const distHtml = readFileSync(distIndexUrl, 'utf8');
  const lazyModules = [
    'js/app/card.js',
    'js/app/catalog.js',
    'js/app/entries.js',
    'js/app/share.js',
    'js/app/views/archive.js',
    'js/app/views/astrolabe.js',
    'js/app/views/binder.js',
    'js/app/views/market.js',
    'js/app/views/settings.js',
    'js/app/views/trophy.js',
  ];
  for (const mod of lazyModules) {
    assert.ok(
      !distHtml.includes(`href="${mod}"`),
      `dist/index.html must not emit modulepreload for lazy module ${mod}`,
    );
  }

  // #poolIndex must not embed disabled recipes
  const poolIndexMatch = distHtml.match(/<script id="poolIndex" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(poolIndexMatch, 'dist/index.html must inline #poolIndex');
  const poolIndex = JSON.parse(poolIndexMatch[1]);
  assert.equal('recipes' in poolIndex, false, '#poolIndex must omit disabled recipes');

  // dist/img/plates/plates.json must be slim ({ file } only, ~1.1 KB raw vs 8 KB full) and plates-full.json must exist
  const slimPlatesRaw = readFileSync(new URL('../dist/img/plates/plates.json', import.meta.url), 'utf8');
  assert.ok(Buffer.byteLength(slimPlatesRaw, 'utf8') < 1200, `dist/img/plates/plates.json should be < 1200 B raw, got ${Buffer.byteLength(slimPlatesRaw, 'utf8')} B`);
  const slimPlates = JSON.parse(slimPlatesRaw);
  const setIds = Object.keys(slimPlates);
  assert.ok(setIds.length > 0, 'dist/img/plates/plates.json must contain set entries');
  for (const [setId, entry] of Object.entries(slimPlates)) {
    assert.deepEqual(Object.keys(entry), ['file'], `dist/img/plates/plates.json[${setId}] must contain only { file }`);
  }
  const fullPlatesUrl = new URL('../dist/img/plates/plates-full.json', import.meta.url);
  assert.equal(existsSync(fullPlatesUrl), true, 'dist/img/plates/plates-full.json must exist for loadAttribution()');
  const fullPlates = JSON.parse(readFileSync(fullPlatesUrl, 'utf8'));
  assert.equal(Object.keys(fullPlates).length, setIds.length, 'plates-full.json must match slim plates.json set count');
});

