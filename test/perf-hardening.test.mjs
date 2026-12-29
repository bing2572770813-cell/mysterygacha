import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { computeSynchronicities, formatStarAnnouncement, mountAstrolabe } from '../js/ui/astrolabe.js';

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
    if (relatedSet.has(other.id)) { score += 50; reasons.push('相关符号'); }
    if (isFilled(card.planet) && other.planet === card.planet) {
      score += 24;
      reasons.push(`同属${card.planet}${PLANET_SYMS[card.planet] ? ' ' + PLANET_SYMS[card.planet] : ''}`);
    }
    if (isFilled(card.metal) && other.metal === card.metal) { score += 20; reasons.push(`同属金属「${card.metal}」`); }
    if (isFilled(card.number) && other.number === card.number && /^\d+$/.test(String(card.number))) {
      score += 14; reasons.push(`同属数字 ${card.number}`);
    }
    if (isFilled(card.element) && other.element === card.element) { score += 10; reasons.push(`同属元素「${card.element}」`); }
    if (isFilled(card.color) && other.color === card.color) { score += 8; reasons.push(`同属颜色「${card.color}」`); }
    if (isFilled(card.direction) && other.direction === card.direction) { score += 9; reasons.push(`同属方位「${card.direction}」`); }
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

  // 2. WCAG 2.2 Accessibility: keyboard focusable canvas, live region, ARIA states, non-drag controls, Star Directory drawer, hoverable tooltip, heading hierarchy
  assert.match(astroUi, /id="astroCanvas"[^>]*tabindex="0"/, 'astroCanvas must be keyboard focusable');
  assert.match(astroUi, /id="astroCanvas"[^>]*role="region"[^>]*aria-roledescription="交互式星图画布"/, 'astroCanvas must expose region role and aria-roledescription');
  assert.match(astroUi, /id="astroBanner"[^>]*role="status"[^>]*aria-live="polite"/, 'astroBanner must expose polite status live region');
  assert.match(astroUi, /id="astroLive"[^>]*aria-live="polite"/, 'astrolabe must expose aria-live="polite" status region');
  assert.match(astroUi, /id="astroDirToggle"[^>]*aria-expanded="[^"]*"[^>]*aria-controls="astroDirectory"/, 'Star Directory toggle must expose aria-expanded and aria-controls');
  assert.match(astroUi, /id="astroDirectory"/, 'Star Directory drawer must exist');
  assert.match(astroUi, /class="astro-pan-pad"/, '4-way directional pan pad must exist inside stage');
  assert.match(astroUi, /<h2 class="sr-only">星图画布与控制<\/h2>/, 'astrolabe must include sr-only h2 heading');
  assert.match(astroUi, /<h2 class="astro-dos-title">/, 'dossier title must use h2 to avoid skipped heading levels');
  assert.match(astroUi, /<h3 class="astro-sync-title">/, 'synchronicity section heading must use h3');
  assert.doesNotMatch(astroUi, /\.astro-tooltip\{[^}]*pointer-events:\s*none/, 'astro-tooltip must not disable pointer-events so users can hover it');
  assert.match(astroUi, /aria-pressed="/, 'scope and lens toggle buttons must expose aria-pressed');
  for (const id of ['astroPrevStar', 'astroNextStar', 'astroPanLeft', 'astroPanUp', 'astroPanDown', 'astroPanRight']) {
    assert.match(astroUi, new RegExp(`id="${id}"`), `non-drag accessible control #${id} must exist`);
  }

  const astroView = readFileSync(new URL('../js/app/views/astrolabe.js', import.meta.url), 'utf8');
  assert.match(astroView, /announce/, 'views/astrolabe.js must pass shared announce helper to mountAstrolabe');

  // Screen-reader announcement formatting parity
  const aten = cards.find(c => c.id === 'egypt-aten') || cards[0];
  const msgUnowned = formatStarAnnouncement(aten, false, { prefix: '聚焦符号', index: 0, total: 800 });
  assert.ok(msgUnowned.includes(aten.name_cn), 'announcement must include star name');
  assert.ok(msgUnowned.includes(aten.rarity), 'announcement must include rarity');
  assert.ok(msgUnowned.includes('未收录'), 'announcement must include unowned status');
  const msgOwned = formatStarAnnouncement(aten, true, { prefix: '已选中符号', syncCount: 5 });
  assert.ok(msgOwned.includes('已收录'), 'announcement must include owned status');
  assert.ok(msgOwned.includes('5 条跨体系关联'), 'announcement must include sync count');

  // 3. Owned-only empty state & non-overlapping responsive layout
  assert.match(astroUi, /id="astroEmpty"/, 'astrolabe must provide owned-only empty state');
  assert.match(astroUi, /if \(ownedOnly && getOwnedCount\(\) === 0\)/, 'drawSky must not render unowned arcs/stars in owned-only empty state');
  assert.match(astroUi, /class="astro-hud-bar"/, 'astro-banner must sit in dedicated flow bar outside astro-stage');
  assert.match(astroUi, /\.astro-stage\{[^}]*height:clamp\(/, 'astro-stage must use responsive clamp() height');
  assert.match(astroUi, /height:clamp\(260px,\s*calc\(100dvh\s*-\s*var\(--astro-stage-top/, 'astro-stage must subtract top offset and dock clearance clamped between 260px and 450px');
  assert.match(astroUi, /--astro-stage-top/, 'syncStageGeometry must update --astro-stage-top for viewport-aware stage height');
  assert.match(astroUi, /id="astroDossierBackAll"[^>]*>切回全部符号</, 'dossier empty state must offer 切回全部符号 button');
  assert.match(astroUi, /id="astroDossierGoHome"[^>]*>前往主页抽卡</, 'dossier empty state must offer 前往主页抽卡 button');
  assert.match(astroUi, /未在已收录符号中找到/, 'search must report no-match status in owned scope');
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

  // 3. Cold-boot payload & bundle optimizations (Insights 1-5)
  // Insight 1: pool.json omits related; lore.json includes related
  const distPool = JSON.parse(readFileSync(new URL('../dist/data/pool.json', import.meta.url), 'utf8'));
  assert.equal(distPool.keys.includes('related'), false, 'dist/data/pool.json must omit related column');
  const distLore = JSON.parse(readFileSync(new URL('../dist/data/lore.json', import.meta.url), 'utf8'));
  assert.equal(distLore.keys.includes('related'), true, 'dist/data/lore.json must include related column');
  assert.equal(distLore.col.related.length, 800, 'dist/data/lore.json related column must cover all 800 cards');

  // Insight 2: pool.json embeds compact art metadata; index.html does not preload manifest.json
  assert.ok(distPool.art && Array.isArray(distPool.art.v), 'dist/data/pool.json must embed compact art.v array');
  assert.equal(distPool.art.v.length, 800, 'dist/data/pool.json art.v must cover all 800 cards');
  assert.equal(distHtml.includes('href="img/cards/manifest.json"'), false, 'dist/index.html must not preload manifest.json');

  // Insight 3: 5 lazy classic scripts split out of dist/js/lib.js
  const distLib = readFileSync(new URL('../dist/js/lib.js', import.meta.url), 'utf8');
  for (const [relPath, globalName] of [
    ['../dist/js/core/odds-report.js', 'MysticaOddsReport'],
    ['../dist/js/ui/glyphs.js', 'MysticaGlyphs'],
    ['../dist/js/ui/face.js', 'MysticaFace'],
    ['../dist/js/ui/timeline.js', 'MysticaTimeline'],
    ['../dist/js/ui/cardback.js', 'MysticaCardBack'],
  ]) {
    assert.equal(existsSync(new URL(relPath, import.meta.url)), true, `${relPath} must exist as lazy script`);
    assert.equal(distLib.includes(globalName), false, `dist/js/lib.js must not eagerly bundle ${globalName}`);
  }

  // Insight 4: lazy view/modal CSS extracted into dist/css/lazy/*.css
  for (const lazyCss of [
    'binder.css', 'archive.css', 'trophy.css', 'market.css',
    'history.css', 'pack-details.css', 'card-inspector.css', 'settings.css',
  ]) {
    assert.equal(existsSync(new URL(`../dist/css/lazy/${lazyCss}`, import.meta.url)), true, `dist/css/lazy/${lazyCss} must exist`);
  }
  const distStyleCss = readFileSync(new URL('../dist/css/style.css', import.meta.url), 'utf8');
  assert.equal(distStyleCss.includes('dialog.is-history'), false, 'dist/css/style.css must not bundle lazy history modal CSS');
  assert.equal(distStyleCss.includes('dialog.is-pack-details'), false, 'dist/css/style.css must not bundle lazy pack-details modal CSS');

  // Insight 5: cold-boot ES modules bundled into dist/js/game.js and dev hooks extracted
  const modulePreloads = distHtml.match(/<link rel="modulepreload"/g) || [];
  assert.equal(modulePreloads.length, 1, 'dist/index.html should emit a single modulepreload for bundled js/game.js');
  assert.equal(existsSync(new URL('../dist/js/app/wire.js', import.meta.url)), false, 'cold-boot wire.js should be bundled into dist/js/game.js');
  assert.equal(existsSync(new URL('../dist/js/app/dev-hooks.js', import.meta.url)), true, 'dev-hooks.js must remain lazy on disk');
  const distGameJs = readFileSync(new URL('../dist/js/game.js', import.meta.url), 'utf8');
  assert.equal(distGameJs.includes('DEV_ACTIONS'), false, 'dist/js/game.js must not bundle localhost DEV_ACTIONS');
});

function createMockCtx() {
  const counts = {
    setTransform: 0,
    clearRect: 0,
    drawImage: 0,
    createLinearGradient: 0,
    createRadialGradient: 0,
    arc: 0,
    fillText: 0,
  };
  const grad = { addColorStop() {} };
  const ctx = {
    counts,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    setTransform() { counts.setTransform++; },
    clearRect() { counts.clearRect++; },
    drawImage() { counts.drawImage++; },
    createLinearGradient() { counts.createLinearGradient++; return grad; },
    createRadialGradient() { counts.createRadialGradient++; return grad; },
    fillRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() { counts.arc++; },
    quadraticCurveTo() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    setLineDash() {},
    strokeText() {},
    fillText() { counts.fillText++; },
  };
  return ctx;
}

function createMockElement(tag = 'div') {
  const listeners = new Map();
  let _innerHTML = '';
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    dataset: {},
    style: {},
    classList: {
      _set: new Set(),
      toggle(name, force) {
        if (force === undefined) {
          if (this._set.has(name)) this._set.delete(name); else this._set.add(name);
        } else if (force) {
          this._set.add(name);
        } else {
          this._set.delete(name);
        }
      },
    },
    attributes: {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    addEventListener(type, fn) {
      let arr = listeners.get(type);
      if (!arr) { arr = []; listeners.set(type, arr); }
      arr.push(fn);
    },
    dispatch(type, evt = {}) {
      const arr = listeners.get(type) || [];
      for (const fn of arr) fn(evt);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    get innerHTML() { return _innerHTML; },
    set innerHTML(v) {
      _innerHTML = String(v);
      el.innerHtmlWrites = (el.innerHtmlWrites || 0) + 1;
    },
    innerHtmlWrites: 0,
  };
  return el;
}

function createAstrolabeTestEnv({ offscreen2d = true, width = 680, height = 340 } = {}) {
  const savedGlobals = {
    document: globalThis.document,
    window: globalThis.window,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };

  let curW = width;
  let curH = height;
  const metrics = {
    clientWidthReads: 0,
    clientHeightReads: 0,
    stageRectCalls: 0,
    canvasRectCalls: 0,
    rafScheduled: 0,
    rafCancelled: 0,
  };

  const mainCtx = createMockCtx();
  const offscreenCtxs = [];

  const canvas = createMockElement('canvas');
  canvas.width = 0;
  canvas.height = 0;
  canvas.getContext = (type) => (type === '2d' ? mainCtx : null);
  canvas.getBoundingClientRect = () => {
    metrics.canvasRectCalls++;
    return { left: 10, top: 20, width: curW, height: curH };
  };

  const stage = createMockElement('div');
  Object.defineProperty(stage, 'clientWidth', {
    get() { metrics.clientWidthReads++; return curW; },
  });
  Object.defineProperty(stage, 'clientHeight', {
    get() { metrics.clientHeightReads++; return curH; },
  });
  stage.getBoundingClientRect = () => {
    metrics.stageRectCalls++;
    return { left: 10, top: 20, width: curW, height: curH };
  };

  const tooltip = createMockElement('div');
  const banner = createMockElement('div');
  const dossier = createMockElement('div');
  const lensesEl = createMockElement('div');
  const emptyEl = createMockElement('div');
  const liveEl = createMockElement('div');
  const searchEl = createMockElement('input');

  const lensButtons = [];
  lensesEl.querySelectorAll = (sel) => {
    if (sel !== '.astro-pill') return [];
    lensButtons.length = 0;
    const re = /data-lens-type="([^"]+)"\s+data-lens-val="([^"]+)"/g;
    let m;
    while ((m = re.exec(lensesEl.innerHTML)) !== null) {
      const btn = createMockElement('button');
      btn.dataset = { lensType: m[1], lensVal: m[2] };
      lensButtons.push(btn);
    }
    return lensButtons;
  };

  const buttons = new Map();
  for (const id of [
    '#astroBackAll', '#astroZoomIn', '#astroZoomOut', '#astroReset',
    '#astroPrevStar', '#astroNextStar', '#astroPanLeft', '#astroPanRight',
    '#astroPanUp', '#astroPanDown',
  ]) {
    buttons.set(id, createMockElement('button'));
  }
  const scopeAllBtn = createMockElement('button');
  scopeAllBtn.dataset = { scope: 'all' };
  const scopeOwnedBtn = createMockElement('button');
  scopeOwnedBtn.dataset = { scope: 'owned' };

  const idMap = new Map([
    ['#astroCanvas', canvas],
    ['#astroStage', stage],
    ['#astroTooltip', tooltip],
    ['#astroBanner', banner],
    ['#astroDossier', dossier],
    ['#astroLenses', lensesEl],
    ['#astroEmpty', emptyEl],
    ['#astroLive', liveEl],
    ['#astroSearch', searchEl],
    ...buttons.entries(),
  ]);

  const container = createMockElement('div');
  container.querySelector = (sel) => idMap.get(sel) || null;
  container.querySelectorAll = (sel) => (sel === '[data-scope]' ? [scopeAllBtn, scopeOwnedBtn] : []);

  let nextRafId = 1;
  const rafQueue = new Map();
  const winListeners = new Map();
  const docListeners = new Map();
  let resizeCb = null;

  globalThis.requestAnimationFrame = (cb) => {
    metrics.rafScheduled++;
    const id = nextRafId++;
    rafQueue.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    if (rafQueue.delete(id)) metrics.rafCancelled++;
  };
  globalThis.ResizeObserver = class {
    constructor(cb) { resizeCb = cb; }
    observe() {}
  };
  globalThis.window = {
    devicePixelRatio: 1,
    addEventListener(type, fn) {
      let arr = winListeners.get(type);
      if (!arr) { arr = []; winListeners.set(type, arr); }
      arr.push(fn);
    },
  };
  globalThis.document = {
    hidden: false,
    head: { appendChild() {} },
    getElementById() { return null; },
    createElement(tag) {
      if (tag === 'canvas') {
        const c = { width: 0, height: 0 };
        if (offscreen2d) {
          const ctx2d = createMockCtx();
          offscreenCtxs.push(ctx2d);
          c.getContext = (t) => (t === '2d' ? ctx2d : null);
        } else {
          c.getContext = () => null;
        }
        return c;
      }
      return createMockElement(tag);
    },
    addEventListener(type, fn) {
      let arr = docListeners.get(type);
      if (!arr) { arr = []; docListeners.set(type, arr); }
      arr.push(fn);
    },
  };

  const cardById = new Map(cards.map(c => [c.id, c]));
  const idsBySet = new Map();
  for (const c of cards) {
    let arr = idsBySet.get(c.set);
    if (!arr) { arr = []; idsBySet.set(c.set, arr); }
    arr.push(c.id);
  }
  const sets = (poolData.sets || []).map(s => ({
    ...s,
    ids: Array.isArray(s.ids) ? s.ids : (idsBySet.get(s.id) || []),
  }));
  const ctx = {
    view: 'astrolabe',
    rev: 1,
    data: { cards },
    pool: {
      sets,
      card: (id) => cardById.get(id) || null,
    },
    save: {
      sound: false,
      cards: { 'egypt-aten': 1, [cards[0].id]: 1 },
    },
  };

  const flushRafs = () => {
    const entries = [...rafQueue.entries()];
    rafQueue.clear();
    for (const [, cb] of entries) cb(performance.now());
  };

  const triggerResize = (newW, newH) => {
    curW = newW;
    curH = newH;
    if (resizeCb) resizeCb();
  };

  const resetCounters = () => {
    metrics.clientWidthReads = 0;
    metrics.clientHeightReads = 0;
    metrics.stageRectCalls = 0;
    metrics.canvasRectCalls = 0;
    metrics.rafScheduled = 0;
    metrics.rafCancelled = 0;
    for (const k of Object.keys(mainCtx.counts)) mainCtx.counts[k] = 0;
    for (const oc of offscreenCtxs) {
      for (const k of Object.keys(oc.counts)) oc.counts[k] = 0;
    }
    tooltip.innerHtmlWrites = 0;
  };

  const restore = () => {
    globalThis.document = savedGlobals.document;
    globalThis.window = savedGlobals.window;
    globalThis.ResizeObserver = savedGlobals.ResizeObserver;
    globalThis.requestAnimationFrame = savedGlobals.requestAnimationFrame;
    globalThis.cancelAnimationFrame = savedGlobals.cancelAnimationFrame;
  };

  return {
    container,
    canvas,
    stage,
    tooltip,
    ctx,
    mainCtx,
    offscreenCtxs,
    metrics,
    buttons,
    lensButtons,
    scopeAllBtn,
    scopeOwnedBtn,
    flushRafs,
    triggerResize,
    resetCounters,
    restore,
    pendingRafCount: () => rafQueue.size,
  };
}

test('astrolabe steady-state 120 frames: zero layout reads, zero gradients, zero 800-star rescans, and proper cache invalidation', () => {
  const env = createAstrolabeTestEnv({ offscreen2d: true, width: 680, height: 340 });
  try {
    const ctrl = mountAstrolabe(env.container, { ctx: env.ctx, openCard() {}, isMuted: () => true });
    assert.equal(env.offscreenCtxs.length, 2, 'must allocate bgCache and starCache offscreen contexts');
    const [bgCtx, starCtx] = env.offscreenCtxs;

    // Initial mount should build both caches once and blit once onto main canvas
    assert.equal(bgCtx.counts.clearRect, 1, 'initial mount builds bgCache once');
    assert.equal(starCtx.counts.clearRect, 1, 'initial mount builds starCache once');
    assert.equal(env.mainCtx.counts.drawImage, 1, 'initial mount blits composite static scene once');
    assert.equal(env.mainCtx.counts.createLinearGradient, 0, 'synchronicity gradients render offscreen, not on mainCtx');

    env.resetCounters();

    // 120 consecutive steady-state frames (static camera, scope, lens, selection, rev)
    for (let i = 0; i < 120; i++) {
      ctrl.requestDraw();
      env.flushRafs();
    }

    assert.equal(env.metrics.clientWidthReads, 0, 'steady-state frames must have 0 stage.clientWidth reads');
    assert.equal(env.metrics.clientHeightReads, 0, 'steady-state frames must have 0 stage.clientHeight reads');
    assert.equal(env.metrics.stageRectCalls, 0, 'steady-state frames must have 0 stage.getBoundingClientRect calls');
    assert.equal(env.metrics.canvasRectCalls, 0, 'steady-state frames must have 0 canvas.getBoundingClientRect calls');
    assert.equal(env.mainCtx.counts.setTransform, 0, 'steady-state frames must not call g2d.setTransform when size/DPR unchanged');
    assert.equal(env.mainCtx.counts.createLinearGradient, 0, 'steady-state frames must allocate 0 gradients on mainCtx');
    assert.equal(starCtx.counts.createLinearGradient, 0, 'steady-state frames must allocate 0 gradients on starCtx');
    assert.equal(starCtx.counts.clearRect, 0, 'steady-state frames must not rebuild starCache or rescan 800 stars');
    assert.equal(bgCtx.counts.clearRect, 0, 'steady-state frames must not rebuild bgCache');
    assert.equal(env.mainCtx.counts.drawImage, 120, 'each steady-state frame blits cached static scene in one drawImage call');

    // Cache invalidation: zoom
    env.buttons.get('#astroZoomIn').onclick();
    env.flushRafs();
    assert.equal(starCtx.counts.clearRect, 1, 'zoom must invalidate starCache');

    // Cache invalidation: pan
    env.buttons.get('#astroPanLeft').onclick();
    env.flushRafs();
    assert.equal(starCtx.counts.clearRect, 2, 'pan must invalidate starCache');

    // Cache invalidation: scope toggle (owned -> all)
    env.scopeOwnedBtn.onclick();
    env.flushRafs();
    assert.equal(starCtx.counts.clearRect, 3, 'scope toggle to owned must invalidate starCache');
    env.scopeAllBtn.onclick();
    env.flushRafs();
    assert.equal(starCtx.counts.clearRect, 4, 'scope toggle to all must invalidate starCache');

    // Cache invalidation: lens switch
    const altLens = env.lensButtons.find(b => b.dataset.lensType === 'element');
    assert.ok(altLens, 'element lens button must exist');
    altLens.onclick();
    env.flushRafs();
    assert.equal(starCtx.counts.clearRect, 5, 'lens switch must invalidate starCache');

    // Cache invalidation: selecting another star
    const otherCard = cards.find(c => c.id !== 'egypt-aten');
    ctrl.focusCard(otherCard.id);
    env.flushRafs();
    assert.equal(starCtx.counts.clearRect, 6, 'selecting another star must invalidate starCache');

    // Cache invalidation: collection rev change + refresh
    env.ctx.rev++;
    ctrl.refresh();
    env.flushRafs();
    assert.equal(starCtx.counts.clearRect, 7, 'ctx.rev change + refresh must invalidate starCache');

    // Cache invalidation: viewport resize updates canvas transform once
    const prevSetTransform = env.mainCtx.counts.setTransform;
    env.triggerResize(800, 400);
    env.flushRafs();
    assert.equal(starCtx.counts.clearRect, 8, 'viewport resize must invalidate starCache');
    assert.equal(env.mainCtx.counts.setTransform, prevSetTransform + 1, 'viewport resize must call setTransform once');
  } finally {
    env.restore();
  }
});

test('astrolabe coalesced pointermove pipeline: 50 bursts -> 1 frame update, GPU translate3d tooltip, pause & drag cancel', () => {
  const env = createAstrolabeTestEnv({ offscreen2d: true, width: 680, height: 340 });
  try {
    const ctrl = mountAstrolabe(env.container, { ctx: env.ctx, openCard() {}, isMuted: () => true });
    env.resetCounters();

    // Compute exact screen coordinates of egypt-aten (default selected star)
    const sets = env.ctx.pool.sets;
    const setIdx = sets.findIndex(s => s.ids.includes('egypt-aten'));
    const sectorArc = (Math.PI * 2) / sets.length;
    const baseAngle = setIdx * sectorArc - Math.PI / 2;
    const h = hashStr('egypt-aten');
    const jitterA = (((h % 1000) / 1000) - 0.5) * sectorArc * 0.78;
    const jitterR = ((((h >>> 10) % 1000) / 1000) - 0.5) * 0.13;
    const tierRing = { UR: 0.24, SSR: 0.40, SR: 0.56, R: 0.72, N: 0.86 };
    const card = cards.find(c => c.id === 'egypt-aten');
    const r = Math.max(0.14, Math.min(0.92, (tierRing[card.rarity] || 0.7) + jitterR));
    const a = baseAngle + jitterA;
    const scale = Math.min(680, 340) * 0.415 * 1.02;
    const starClientX = 10 + 340 + Math.cos(a) * r * scale;
    const starClientY = 20 + 170 + Math.sin(a) * r * scale;

    // Dispatch 50 synchronous pointermove events ending over egypt-aten
    for (let i = 0; i < 49; i++) {
      env.canvas.dispatch('pointermove', { clientX: 15 + i, clientY: 25 + i });
    }
    env.canvas.dispatch('pointermove', { clientX: starClientX, clientY: starClientY });

    assert.equal(env.metrics.rafScheduled, 1, '50 synchronous pointermove events must schedule at most 1 rAF');
    assert.equal(env.tooltip.innerHtmlWrites, 0, 'tooltip DOM must not mutate synchronously inside pointermove');
    assert.equal(env.metrics.stageRectCalls, 0, 'pointermove must not call stage.getBoundingClientRect');
    assert.equal(env.metrics.canvasRectCalls, 0, 'pointermove must not call canvas.getBoundingClientRect');

    // Execute the single scheduled animation frame
    env.flushRafs();
    assert.equal(env.tooltip.innerHtmlWrites, 1, 'coalesced frame writes tooltip.innerHTML once');
    assert.equal(env.tooltip.hidden, false, 'tooltip must be visible over hovered star');
    assert.match(env.tooltip.style.transform || '', /^translate3d\(/, 'tooltip must use GPU-composited translate3d positioning');
    assert.equal(env.tooltip.style.left, undefined, 'tooltip must not mutate style.left');
    assert.equal(env.tooltip.style.top, undefined, 'tooltip must not mutate style.top');
    assert.equal(env.metrics.stageRectCalls, 0, 'coalesced hover frame must not call stage.getBoundingClientRect');
    assert.equal(env.metrics.canvasRectCalls, 0, 'coalesced hover frame must not call canvas.getBoundingClientRect');

    // Moving 1px over the SAME star must update transform without rewriting innerHTML
    env.canvas.dispatch('pointermove', { clientX: starClientX + 1, clientY: starClientY + 1 });
    env.flushRafs();
    assert.equal(env.tooltip.innerHtmlWrites, 1, 'tooltip.innerHTML must not rewrite when hovered star ID is unchanged');

    // Pending pointer rAF must be cancelled on controller.pause()
    env.canvas.dispatch('pointermove', { clientX: starClientX, clientY: starClientY });
    assert.equal(env.pendingRafCount(), 1, 'pointermove queues pending rAF');
    ctrl.pause();
    assert.equal(env.pendingRafCount(), 0, 'controller.pause() must cancel pending pointer rAF');
    assert.ok(env.metrics.rafCancelled >= 1, 'cancelAnimationFrame must be called on pause');

    // Pending pointer rAF must be cancelled when dragging starts (pointerdown)
    const prevCancelled = env.metrics.rafCancelled;
    env.canvas.dispatch('pointermove', { clientX: starClientX, clientY: starClientY });
    env.canvas.dispatch('pointerdown', { clientX: starClientX, clientY: starClientY, pointerId: 1 });
    assert.equal(env.pendingRafCount(), 0, 'pointerdown drag start must cancel pending pointer rAF');
    assert.equal(env.metrics.rafCancelled, prevCancelled + 1, 'cancelAnimationFrame must be called on pointerdown');
  } finally {
    env.restore();
  }
});

test('astrolabe headless fallback: renders cleanly when offscreen 2D context is unavailable', () => {
  const env = createAstrolabeTestEnv({ offscreen2d: false, width: 680, height: 340 });
  try {
    assert.doesNotThrow(() => {
      mountAstrolabe(env.container, { ctx: env.ctx, openCard() {}, isMuted: () => true });
    }, 'mountAstrolabe must not throw when offscreen getContext("2d") returns null');
    assert.ok(env.mainCtx.counts.createRadialGradient >= 1, 'fallback must render dome background directly onto mainCtx');
    assert.ok(env.mainCtx.counts.arc > 100, 'fallback must render stars directly onto mainCtx');
  } finally {
    env.restore();
  }
});


