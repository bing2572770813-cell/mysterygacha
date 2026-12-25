import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  COPY_THRESHOLDS,
  GZIP_BUDGETS,
  analyzeFlavorByFiles,
  analyzeFlavorQuality,
  analyzeSystemNotes,
  checkTruncatedFlavor,
  evaluateCopyGates,
  evaluateGzipBudgets,
  extractCjkBigrams,
  isCoupletFlavor,
  loadSourceCardFiles,
  measureFlavorMeaningOverlap,
} from '../tools/qa-art-and-lore.mjs';

const QA_SCRIPT = fileURLToPath(new URL('../tools/qa-art-and-lore.mjs', import.meta.url));
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

test('isCoupletFlavor distinguishes single-clause aphorisms from 2-clause couplets', () => {
  // Single-clause aphorisms should NOT be classified as couplets
  assert.equal(isCoupletFlavor('黑夜本身也是答案。'), false);
  assert.equal(isCoupletFlavor('火候未到莫揭炉盖！'), false);
  assert.equal(isCoupletFlavor('无言自明。'), false);
  assert.equal(isCoupletFlavor('沉默。'), false);

  // 2-clause comma or semicolon couplets MUST be detected
  assert.equal(isCoupletFlavor('风起荒原，雪落古碑。'), true);
  assert.equal(isCoupletFlavor('白昼执剑；永夜司灯。'), true);
  assert.equal(isCoupletFlavor('一念成灰，一念生春！'), true);
  assert.equal(isCoupletFlavor('山高水长，云淡风轻'), true);

  // 3-clause sentences are NOT 2-clause couplets
  assert.equal(isCoupletFlavor('起于微尘，成于烈火，归于沉寂。'), false);
});

test('measureFlavorMeaningOverlap flags definition-parroting flavors and passes evocative ones', () => {
  const meaning = '双刃雷斧与红白珠串象征奥约古王的雷霆威权与刚正裁断。';

  // Definition-parroting flavor (>= 3 overlapping 2-grams / high ratio)
  const parroting = '双刃雷斧映红白珠串，化作雷霆与刚正裁断。';
  const bad = measureFlavorMeaningOverlap(parroting, meaning);
  assert.equal(bad.flagged, true, 'expected parroting flavor to be flagged');
  assert.ok(bad.overlapCount >= COPY_THRESHOLDS.minOverlapBigrams);

  // Short high-ratio parroting (> 45% overlap even with < 3 bigrams)
  const shortParrot = '雷斧裁断。';
  const badShort = measureFlavorMeaningOverlap(shortParrot, meaning);
  assert.equal(badShort.flagged, true, 'expected >45% bigram overlap to be flagged');
  assert.ok(badShort.overlapRatio > COPY_THRESHOLDS.maxOverlapRatio);

  // Evocative non-repeating flavor
  const evocative = '暴雨前檐下铁铃先响。';
  const good = measureFlavorMeaningOverlap(evocative, meaning);
  assert.equal(good.flagged, false, 'expected evocative flavor to pass');
  assert.equal(good.overlapCount, 0);

  // Bigram extraction ignores non-CJK punctuation
  assert.deepEqual([...extractCjkBigrams('风，火。雷电')], ['雷电']);
});

test('checkTruncatedFlavor catches dangling particles, missing punctuation, and malformed brackets', () => {
  // Missing terminal punctuation (> 4 non-ws chars)
  const noPunct = checkTruncatedFlavor('霜雪覆满石阶');
  assert.equal(noPunct.flagged, true);
  assert.ok(noPunct.reasons.includes('missing-terminal-punct'));

  // Dangling particle / preposition
  const danglingEnd = checkTruncatedFlavor('风过荒原的');
  assert.equal(danglingEnd.flagged, true);
  assert.ok(danglingEnd.reasons.includes('dangling-particle'));

  const danglingPrePunct = checkTruncatedFlavor('将火把递与。');
  assert.equal(danglingPrePunct.flagged, true);
  assert.ok(danglingPrePunct.reasons.includes('dangling-particle'));

  // Trailing comma / clause punctuation
  const trailingComma = checkTruncatedFlavor('月落乌啼，');
  assert.equal(trailingComma.flagged, true);
  assert.ok(trailingComma.reasons.includes('trailing-clause-punct'));

  // Unbalanced quotes / brackets
  const badBracket = checkTruncatedFlavor('「无极而太极。');
  assert.equal(badBracket.flagged, true);
  assert.ok(badBracket.reasons.includes('unbalanced-「」'));

  const badAsciiQuote = checkTruncatedFlavor('名为"无名。');
  assert.equal(badAsciiQuote.flagged, true);
  assert.ok(badAsciiQuote.reasons.includes('unbalanced-quote'));

  // Valid flavors pass (including <= 4 char epigram without terminal punctuation and valid endings)
  assert.equal(checkTruncatedFlavor('无言自明').flagged, false);
  assert.equal(checkTruncatedFlavor('黑夜本身也是答案。').flagged, false);
  assert.equal(checkTruncatedFlavor('说清楚，也是一种修为。').flagged, false);
  assert.equal(checkTruncatedFlavor('规矩是他定的，钥匙也是他拿的。').flagged, false);
  assert.equal(checkTruncatedFlavor('「无极」之外再无边界。').flagged, false);
});

test('analyzeFlavorQuality & analyzeFlavorByFiles enforce length and per-file/global couplet thresholds', () => {
  const cleanCards = [
    { id: 'c1', m: '象征晨光与初生之火的古老太阳徽记。', f: '灰烬里仍有余温。' },
    { id: 'c2', m: '北欧海员辨认潮汐与暗礁的航标刻痕。', f: '盐雾吞没了旧船桅。' },
    { id: 'c3', m: '古埃及神庙记录尼罗河泛滥周期的石柱。', f: '苇草低头时，河水就涨了。' },
    { id: 'c4', m: '中世纪炼金手稿中代表蒸馏提纯的曲颈瓶。', f: '慢火才见真色。' },
  ];
  const cleanReport = analyzeFlavorByFiles([{ file: 'clean.json', cards: cleanCards }]);
  assert.equal(cleanReport.global.total, 4);
  assert.ok(cleanReport.global.avgLen <= COPY_THRESHOLDS.maxGlobalAvgFlavorLen);
  assert.ok(cleanReport.global.coupletRatio <= COPY_THRESHOLDS.maxGlobalCoupletRatio);
  assert.equal(cleanReport.violations.length, 0);

  // Bloated + templated couplet batch should trigger violations
  const bloatedCards = [
    {
      id: 'b1',
      m: '双刃雷斧与红白珠串象征奥约古王的雷霆威权与刚正裁断。',
      f: '双刃雷斧映红白珠串，奥约古王余威化作苍穹雷霆与刚正裁断。',
    },
    {
      id: 'b2',
      m: '以世界树贯通九界神祇与末日宿命的北欧宇宙图景。',
      f: '世界树贯通九界神祇，根脉深处早已写就末日宿命与轮回。',
    },
  ];
  const badReport = analyzeFlavorByFiles([{ file: 'bloated.json', cards: bloatedCards }]);
  const codes = new Set(badReport.violations.map(v => v.code));
  assert.ok(codes.has('flavor-avg-len'));
  assert.ok(codes.has('flavor-max-len'));
  assert.ok(codes.has('flavor-couplet-ratio'));
  assert.ok(codes.has('flavor-meaning-overlap'));
});

test('analyzeSystemNotes catches bloated paragraphs and curatorial boilerplate while passing concise notes', () => {
  const cleanNotes = {
    _note: 'metadata should be ignored',
    老弗萨克: {
      note: '铁器至迁徙时代的二十四符文，分三组八字，刻于石木金器，兼作表音与占卜象征。',
    },
    七金属: {
      note: '以日月五星配金银汞铜铁锡铅七金属，将天穹运行与地底矿脉视作同构镜像。',
    },
  };
  const clean = analyzeSystemNotes(cleanNotes);
  assert.equal(clean.count, 2);
  assert.ok(clean.avgLen >= 30 && clean.avgLen <= COPY_THRESHOLDS.maxSystemNoteAvgLen);
  assert.ok(clean.maxLen <= COPY_THRESHOLDS.maxSystemNoteLen);
  assert.equal(clean.boilerplateFlags.length, 0);
  assert.equal(clean.violations.length, 0);

  const bloatedNotes = {
    跨传统护符: {
      note: '本图鉴系统收录并展示跨越地中海、中世纪欧洲与文艺复兴的几何护符母题，以五芒星黄金比例与五元素对应彰显古典图式，全套条目均已逐条核录至原著卷章。',
    },
  };
  const bad = analyzeSystemNotes(bloatedNotes);
  assert.equal(bad.overMaxLen.length, 1);
  assert.equal(bad.boilerplateFlags.length, 1);
  assert.deepEqual(
    bad.boilerplateFlags[0].matches.sort(),
    ['图鉴', '展示', '收录', '系统'].sort(),
  );
  const codes = new Set(bad.violations.map(v => v.code));
  assert.ok(codes.has('system-notes-avg-len'));
  assert.ok(codes.has('system-notes-max-len'));
  assert.ok(codes.has('system-notes-boilerplate'));
});

test('evaluateGzipBudgets and evaluateCopyGates enforce strict vs default mode semantics', () => {
  // Current main baseline passes in default mode, fails in strict mode (lore > strictLoreGz)
  const mainDefaultGzip = evaluateGzipBudgets({
    poolGz: GZIP_BUDGETS.baselinePoolGz,
    loreGz: GZIP_BUDGETS.baselineLoreGz,
    strictCopy: false,
  });
  assert.equal(mainDefaultGzip.passed, true);
  assert.equal(mainDefaultGzip.errors.length, 0);
  assert.equal(mainDefaultGzip.warnings.length, 1);

  const mainStrictGzip = evaluateGzipBudgets({
    poolGz: GZIP_BUDGETS.baselinePoolGz,
    loreGz: GZIP_BUDGETS.baselineLoreGz,
    strictCopy: true,
  });
  assert.equal(mainStrictGzip.passed, false);
  assert.equal(mainStrictGzip.errors.length, 1);

  // Hard cap regression fails even in default mode
  const overPool = evaluateGzipBudgets({
    poolGz: GZIP_BUDGETS.maxPoolGz + 1,
    loreGz: GZIP_BUDGETS.strictLoreGz - 100,
    strictCopy: false,
  });
  assert.equal(overPool.passed, false);
  assert.ok(overPool.errors.some(e => e.includes('[pool-budget]')));

  const overLore = evaluateGzipBudgets({
    poolGz: GZIP_BUDGETS.baselinePoolGz,
    loreGz: GZIP_BUDGETS.maxLoreGz + 1,
    strictCopy: false,
  });
  assert.equal(overLore.passed, false);
  assert.ok(overLore.errors.some(e => e.includes('[lore-budget]')));

  // Copy violations warn in default mode, fail in strict mode
  const badFlavor = analyzeFlavorByFiles([{
    file: 'sample.json',
    cards: [{ id: 'x1', m: '太阳与月亮的古典对应。', f: '太阳照耀大地，月亮映照深海。' }],
  }]);
  const badNotes = analyzeSystemNotes({
    测试体系: { note: '本图鉴系统收录此条注记。' },
  });

  const defaultGate = evaluateCopyGates({
    flavorReport: badFlavor,
    systemNotesReport: badNotes,
    gzipReport: mainDefaultGzip,
    strictCopy: false,
  });
  assert.equal(defaultGate.passed, true, 'default mode must not fail on copy-quality warnings');
  assert.equal(defaultGate.errors.length, 0);
  assert.ok(defaultGate.warnings.length >= 3);

  const strictGate = evaluateCopyGates({
    flavorReport: badFlavor,
    systemNotesReport: badNotes,
    gzipReport: mainStrictGzip,
    strictCopy: true,
  });
  assert.equal(strictGate.passed, false, '--strict-copy mode must fail on copy-quality violations');
  assert.ok(strictGate.errors.length >= 3);
});

test('CLI default mode exits 0 and --strict-copy matches live copy gate evaluation', () => {
  // Use --guild guild-0 to skip Pillow pixel scan of 800 WebP images while running full gzip + copy analysis
  const defaultOut = execFileSync(process.execPath, [QA_SCRIPT, '--guild', 'guild-0'], {
    encoding: 'utf8',
  });
  assert.match(defaultOut, /dist\/data\/pool\.json gzip:/);
  assert.match(defaultOut, /dist\/data\/lore\.json gzip:/);
  assert.match(defaultOut, /文案反模板扫描/);
  assert.match(defaultOut, /✔ 双层质检/);

  // Compute expected --strict-copy outcome from the live repo state so this test
  // remains deterministic both before and after copy-tightening PRs (#158, #159) merge.
  const sourceCardFiles = loadSourceCardFiles(join(REPO_ROOT, 'tools/src'));
  const flavorReport = analyzeFlavorByFiles(sourceCardFiles);
  const systemNotes = JSON.parse(readFileSync(join(REPO_ROOT, 'tools/src/system-notes.json'), 'utf8'));
  const systemNotesReport = analyzeSystemNotes(systemNotes);
  const poolGz = gzipSync(readFileSync(join(REPO_ROOT, 'dist/data/pool.json')), { level: 9 }).length;
  const loreGz = gzipSync(readFileSync(join(REPO_ROOT, 'dist/data/lore.json')), { level: 9 }).length;
  const gzipReport = evaluateGzipBudgets({ poolGz, loreGz, strictCopy: true });
  const expectedStrict = evaluateCopyGates({
    flavorReport,
    systemNotesReport,
    gzipReport,
    strictCopy: true,
  });
  const expectedStrictFail = !expectedStrict.passed;

  let strictExitCode = 0;
  let strictOut = '';
  try {
    strictOut = execFileSync(process.execPath, [QA_SCRIPT, '--guild', 'guild-0', '--strict-copy'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    strictExitCode = err.status ?? 1;
    strictOut = String(err.stdout || '');
  }
  assert.equal(
    strictExitCode,
    expectedStrictFail ? 1 : 0,
    `expected --strict-copy to exit ${expectedStrictFail ? 1 : 0} matching live evaluateCopyGates()`,
  );
  assert.match(strictOut, /严格文案门禁/);
  if (expectedStrictFail) {
    assert.match(strictOut, /✖ 质检未通过/);
  } else {
    assert.match(strictOut, /✔ 双层质检/);
  }
});
