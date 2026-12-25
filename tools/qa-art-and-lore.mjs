// 双层自动质检门禁（T6）：图像/清单校验 + 考据文案/本体卫生/反模板/体积门禁。
// 用法：
//   node tools/qa-art-and-lore.mjs                  # 全卡池完整质检（默认模式：文案指标仅告警，不阻塞 main）
//   node tools/qa-art-and-lore.mjs --strict-copy    # 严格文案门禁（文案指标与 lore 压缩目标不达标即退出 1）
//   node tools/qa-art-and-lore.mjs --guild guild-0  # 仅针对指定公会范围验收
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { arg, fromRoot, hasFlag, readJSON } from './lib/common.mjs';

export const GZIP_BUDGETS = Object.freeze({
  baselinePoolGz: 27287,
  maxPoolGz: 32000,
  baselineLoreGz: 86770,
  maxLoreGz: 92000,
  strictLoreGz: 78000,
});

export const COPY_THRESHOLDS = Object.freeze({
  maxGlobalAvgFlavorLen: 13,
  maxCardFlavorLen: 22,
  maxGlobalCoupletRatio: 0.45,
  maxFileCoupletRatio: 0.5,
  minOverlapBigrams: 3,
  maxOverlapRatio: 0.45,
  minFlavorLenForTerminalPunct: 5,
  maxSystemNoteAvgLen: 55,
  maxSystemNoteLen: 65,
});

const MAX_NEW_WEBP_BYTES = 55 * 1024; // 55 KB
const ALLOWED_NEW_DIMS = new Set(['480x640', '480x480']);

const REDLINE_RE = /(教程|施法步骤|召唤流程|咒语发音|开光|灵验|招财|转运|改运|保平安)/;
const SLANG_RE = /(上班|书包|站队|报到|管饭|吵架)/;
const AI_SLOP_RE = /(值得注意的是|总而言之|综上所述|换句话说|不可否认|众所周知|由此可见|简而言之|不仅如此|归根结底)/;
const NON_METAL_RE = /[冰骨皮石木纸镜五]/;
const HTML_TAG_RE = /<[^>]+>/;
const PLACEHOLDER_RE = /\b(TODO|TBD|FIXME|XXX|placeholder|stub)\b/i;
const ARTIFACT_RE = /(Unknown authorUnknown author|^Template:)/i;
const COUPLET_RE = /^[^，；。]+[，；][^，；。]+[。！？]?$/;
const TERMINAL_PUNCT_RE = /[。！？…》」』”’]$/;
const TRAILING_CLAUSE_PUNCT_RE = /[，,；;、：:—-]$/;
const UNTERMINATED_DANGLING_RE = /[的之于在把被向从与和及或而但若将给以对为]$/;
const PRE_PUNCT_DANGLING_RE = /[于在把被从与或而但若将对][。！？]$/;
const SYSTEM_NOTE_BOILERPLATE_RE = /(收录|展示|系统|图鉴)/g;
const BRACKET_PAIRS = [
  ['「', '」'],
  ['『', '』'],
  ['《', '》'],
  ['（', '）'],
  ['(', ')'],
  ['“', '”'],
  ['‘', '’'],
  ['【', '】'],
  ['[', ']'],
];
const CN_SETS = new Set(['set-hexagrams', 'set-taoist']);
const CN_SYSTEMS = new Set(['易经六十四卦', '道教与中华信仰']);
export const nonWsLen = s => [...String(s || '')].filter(ch => !/\s/.test(ch)).length;
const isMissingOrPlaceholder = v => {
  if (v === undefined || v === null) return true;
  const s = String(v).trim();
  return !s || s === '—' || PLACEHOLDER_RE.test(s);
};

export function isCoupletFlavor(text) {
  const s = String(text || '').trim();
  return s.length > 0 && COUPLET_RE.test(s);
}

export function extractCjkBigrams(text) {
  const bigrams = new Set();
  for (const run of String(text || '').match(/[\u4e00-\u9fff]{2,}/g) || []) {
    for (let i = 0; i < run.length - 1; i++) {
      bigrams.add(run.slice(i, i + 2));
    }
  }
  return bigrams;
}

export function measureFlavorMeaningOverlap(flavor, meaning, thresholds = COPY_THRESHOLDS) {
  const flavorBigrams = extractCjkBigrams(flavor);
  const meaningBigrams = extractCjkBigrams(meaning);
  const shared = [];
  for (const bg of flavorBigrams) {
    if (meaningBigrams.has(bg)) shared.push(bg);
  }
  const overlapCount = shared.length;
  const overlapRatio = flavorBigrams.size > 0 ? overlapCount / flavorBigrams.size : 0;
  const flagged = overlapCount >= thresholds.minOverlapBigrams
    || (flavorBigrams.size >= 2 && overlapRatio > thresholds.maxOverlapRatio);
  return {
    overlapCount,
    flavorBigrams: flavorBigrams.size,
    overlapRatio,
    shared,
    flagged,
  };
}

export function checkTruncatedFlavor(text, thresholds = COPY_THRESHOLDS) {
  const s = String(text || '').trim();
  const reasons = [];
  if (!s) return { flagged: true, reasons: ['empty'] };

  const len = nonWsLen(s);
  if (TRAILING_CLAUSE_PUNCT_RE.test(s)) {
    reasons.push('trailing-clause-punct');
  }
  if (UNTERMINATED_DANGLING_RE.test(s) || PRE_PUNCT_DANGLING_RE.test(s)) {
    reasons.push('dangling-particle');
  }
  if (len >= thresholds.minFlavorLenForTerminalPunct && !TERMINAL_PUNCT_RE.test(s)) {
    reasons.push('missing-terminal-punct');
  }

  for (const [open, close] of BRACKET_PAIRS) {
    let depth = 0;
    let unbalanced = false;
    for (const ch of s) {
      if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth < 0) { unbalanced = true; break; }
      }
    }
    if (unbalanced || depth !== 0) {
      reasons.push(`unbalanced-${open}${close}`);
    }
  }
  const asciiQuotes = (s.match(/"/g) || []).length;
  if (asciiQuotes % 2 !== 0) {
    reasons.push('unbalanced-quote');
  }

  return { flagged: reasons.length > 0, reasons };
}

export function analyzeFlavorQuality(cards, options = {}) {
  const thresholds = { ...COPY_THRESHOLDS, ...(options.thresholds || {}) };
  const coupletLimit = options.maxCoupletRatio ?? thresholds.maxGlobalCoupletRatio;
  const label = options.label || 'global';
  const list = Array.isArray(cards) ? cards : [];

  let totalLen = 0;
  let maxLen = 0;
  let coupletCount = 0;
  const overMaxLen = [];
  const overlapFlags = [];
  const truncatedFlags = [];

  for (const c of list) {
    const id = c?.id || '(unknown)';
    const flavor = String(c?.f ?? c?.flavor ?? '').trim();
    const meaning = String(c?.m ?? c?.meaning ?? '').trim();
    const len = nonWsLen(flavor);
    totalLen += len;
    if (len > maxLen) maxLen = len;
    if (len > thresholds.maxCardFlavorLen) {
      overMaxLen.push({ id, len, flavor });
    }
    if (isCoupletFlavor(flavor)) coupletCount++;

    if (meaning) {
      const overlap = measureFlavorMeaningOverlap(flavor, meaning, thresholds);
      if (overlap.flagged) {
        overlapFlags.push({ id, ...overlap, flavor });
      }
    }

    const trunc = checkTruncatedFlavor(flavor, thresholds);
    if (trunc.flagged) {
      truncatedFlags.push({ id, reasons: trunc.reasons, flavor });
    }
  }

  const total = list.length;
  const avgLen = total > 0 ? totalLen / total : 0;
  const coupletRatio = total > 0 ? coupletCount / total : 0;
  const violations = [];

  if (options.checkAvgLen !== false && total > 0 && avgLen > thresholds.maxGlobalAvgFlavorLen) {
    violations.push({
      code: 'flavor-avg-len',
      scope: label,
      message: `[copy-flavor-avg] ${label} 平均 flavor 字数 ${avgLen.toFixed(2)} > ${thresholds.maxGlobalAvgFlavorLen}`,
    });
  }
  if (overMaxLen.length > 0) {
    violations.push({
      code: 'flavor-max-len',
      scope: label,
      count: overMaxLen.length,
      message: `[copy-flavor-len] ${label} 有 ${overMaxLen.length} 张卡 flavor 超过 ${thresholds.maxCardFlavorLen} 字（最长 ${maxLen} 字，例：${overMaxLen.slice(0, 3).map(x => `${x.id}:${x.len}`).join(', ')}）`,
    });
  }
  if (total > 0 && coupletRatio > coupletLimit) {
    violations.push({
      code: 'flavor-couplet-ratio',
      scope: label,
      message: `[copy-couplet] ${label} 对偶双句占比 ${(coupletRatio * 100).toFixed(1)}%（${coupletCount}/${total}）> ${(coupletLimit * 100).toFixed(0)}%`,
    });
  }
  if (overlapFlags.length > 0) {
    violations.push({
      code: 'flavor-meaning-overlap',
      scope: label,
      count: overlapFlags.length,
      message: `[copy-overlap] ${label} 有 ${overlapFlags.length} 张卡 flavor 与 meaning 2-gram 过度复用（例：${overlapFlags.slice(0, 3).map(x => `${x.id}:${x.overlapCount}/${x.flavorBigrams}`).join(', ')}）`,
    });
  }
  if (truncatedFlags.length > 0) {
    violations.push({
      code: 'flavor-truncated',
      scope: label,
      count: truncatedFlags.length,
      message: `[copy-truncated] ${label} 有 ${truncatedFlags.length} 张卡 flavor 疑似残句或标点配对异常（例：${truncatedFlags.slice(0, 3).map(x => `${x.id}:${x.reasons.join('+')}`).join(', ')}）`,
    });
  }

  return {
    label,
    total,
    avgLen,
    maxLen,
    overMaxLen,
    coupletCount,
    coupletRatio,
    overlapFlags,
    truncatedFlags,
    violations,
  };
}

export function analyzeFlavorByFiles(fileEntries, options = {}) {
  const thresholds = { ...COPY_THRESHOLDS, ...(options.thresholds || {}) };
  const files = [];
  const allCards = [];

  for (const entry of fileEntries) {
    const cards = Array.isArray(entry.cards) ? entry.cards : [];
    const report = analyzeFlavorQuality(cards, {
      thresholds,
      maxCoupletRatio: thresholds.maxFileCoupletRatio,
      label: entry.file,
      checkAvgLen: false,
    });
    files.push(report);
    for (const c of cards) allCards.push(c);
  }

  const global = analyzeFlavorQuality(allCards, {
    thresholds,
    maxCoupletRatio: thresholds.maxGlobalCoupletRatio,
    label: 'global',
    checkAvgLen: true,
  });

  const fileCoupletViolations = files
    .flatMap(f => f.violations.filter(v => v.code === 'flavor-couplet-ratio'));

  return {
    global,
    files,
    violations: [...global.violations, ...fileCoupletViolations],
  };
}

export function loadSourceCardFiles(srcDir = fromRoot('tools/src')) {
  if (!existsSync(srcDir)) return [];
  const names = readdirSync(srcDir).filter(n => n.endsWith('.json')).sort();
  const entries = [];
  for (const name of names) {
    const data = readJSON(join(srcDir, name));
    let cards = null;
    if (Array.isArray(data?.cards)) {
      cards = data.cards;
    } else if (Array.isArray(data?.metals?.cards) || Array.isArray(data?.tarot?.cards)) {
      cards = [...(data.metals?.cards || []), ...(data.tarot?.cards || [])];
    }
    if (cards && cards.length > 0) {
      entries.push({ file: name, cards });
    }
  }
  return entries;
}

export function analyzeSystemNotes(notes, options = {}) {
  const thresholds = { ...COPY_THRESHOLDS, ...(options.thresholds || {}) };
  const entries = Object.entries(notes || {}).filter(([k]) => !k.startsWith('_'));
  let totalLen = 0;
  let maxLen = 0;
  const overMaxLen = [];
  const boilerplateFlags = [];

  for (const [system, entry] of entries) {
    const note = String(entry?.note || '').trim();
    const len = nonWsLen(note);
    totalLen += len;
    if (len > maxLen) maxLen = len;
    if (len > thresholds.maxSystemNoteLen) {
      overMaxLen.push({ system, len, note });
    }
    const matches = [...new Set(note.match(SYSTEM_NOTE_BOILERPLATE_RE) || [])];
    if (matches.length > 0) {
      boilerplateFlags.push({ system, matches, note });
    }
  }

  const count = entries.length;
  const avgLen = count > 0 ? totalLen / count : 0;
  const violations = [];

  if (count > 0 && avgLen > thresholds.maxSystemNoteAvgLen) {
    violations.push({
      code: 'system-notes-avg-len',
      message: `[copy-system-notes] system-notes 平均字数 ${avgLen.toFixed(1)} > ${thresholds.maxSystemNoteAvgLen}`,
    });
  }
  if (overMaxLen.length > 0) {
    violations.push({
      code: 'system-notes-max-len',
      count: overMaxLen.length,
      message: `[copy-system-notes] 有 ${overMaxLen.length} 条体系注记超过 ${thresholds.maxSystemNoteLen} 字（最长 ${maxLen} 字，例：${overMaxLen.slice(0, 3).map(x => `${x.system}:${x.len}`).join(', ')}）`,
    });
  }
  if (boilerplateFlags.length > 0) {
    violations.push({
      code: 'system-notes-boilerplate',
      count: boilerplateFlags.length,
      message: `[copy-system-notes] 有 ${boilerplateFlags.length} 条体系注记含策展套话词（例：${boilerplateFlags.slice(0, 3).map(x => `${x.system}[${x.matches.join('/')}]`).join(', ')}）`,
    });
  }

  return {
    count,
    avgLen,
    maxLen,
    overMaxLen,
    boilerplateFlags,
    violations,
  };
}

export function evaluateGzipBudgets({ poolGz, loreGz, strictCopy = false, budgets = GZIP_BUDGETS }) {
  const errors = [];
  const warnings = [];
  const info = [];

  if (typeof poolGz === 'number') {
    const delta = poolGz - budgets.baselinePoolGz;
    const sign = delta >= 0 ? '+' : '';
    info.push(`dist/data/pool.json gzip: ${poolGz.toLocaleString()} B（基线 ${budgets.baselinePoolGz.toLocaleString()} B，差值 ${sign}${delta} B，硬上限 ${budgets.maxPoolGz.toLocaleString()} B）`);
    if (poolGz > budgets.maxPoolGz) {
      errors.push(`[pool-budget] dist/data/pool.json gzip 超出硬上限（${poolGz.toLocaleString()} B > ${budgets.maxPoolGz.toLocaleString()} B）`);
    }
  }

  if (typeof loreGz === 'number') {
    const delta = loreGz - budgets.baselineLoreGz;
    const sign = delta >= 0 ? '+' : '';
    info.push(`dist/data/lore.json gzip: ${loreGz.toLocaleString()} B（基线 ${budgets.baselineLoreGz.toLocaleString()} B，差值 ${sign}${delta} B，硬上限 ${budgets.maxLoreGz.toLocaleString()} B，strict 目标 <= ${budgets.strictLoreGz.toLocaleString()} B）`);
    if (loreGz > budgets.maxLoreGz) {
      errors.push(`[lore-budget] dist/data/lore.json gzip 超出硬上限（${loreGz.toLocaleString()} B > ${budgets.maxLoreGz.toLocaleString()} B）`);
    } else if (loreGz > budgets.strictLoreGz) {
      const msg = `[lore-budget-strict] dist/data/lore.json gzip 超过 strict 目标（${loreGz.toLocaleString()} B > ${budgets.strictLoreGz.toLocaleString()} B）`;
      if (strictCopy) errors.push(msg);
      else warnings.push(msg);
    }
  }

  return { errors, warnings, info, passed: errors.length === 0 };
}

export function evaluateCopyGates({ flavorReport, systemNotesReport, gzipReport = null, strictCopy = false }) {
  const errors = [];
  const warnings = [];
  const info = [];

  if (gzipReport) {
    errors.push(...gzipReport.errors);
    warnings.push(...gzipReport.warnings);
    info.push(...gzipReport.info);
  }

  if (flavorReport?.global) {
    const g = flavorReport.global;
    info.push(
      `文案反模板扫描（${flavorReport.files?.length || 0} 文件 / ${g.total} 张卡）：平均 flavor ${g.avgLen.toFixed(2)} 字（目标 <= ${COPY_THRESHOLDS.maxGlobalAvgFlavorLen}）· 对偶占比 ${(g.coupletRatio * 100).toFixed(1)}%（目标 <= ${(COPY_THRESHOLDS.maxGlobalCoupletRatio * 100).toFixed(0)}%）· 超长 ${g.overMaxLen.length} · 复用 ${g.overlapFlags.length} · 残句 ${g.truncatedFlags.length}`,
    );
    const dest = strictCopy ? errors : warnings;
    for (const v of flavorReport.violations || []) {
      dest.push(v.message);
    }
  }

  if (systemNotesReport) {
    info.push(
      `体系注记质量（${systemNotesReport.count} 条）：平均 ${systemNotesReport.avgLen.toFixed(1)} 字（目标 <= ${COPY_THRESHOLDS.maxSystemNoteAvgLen}）· 最长 ${systemNotesReport.maxLen} 字（目标 <= ${COPY_THRESHOLDS.maxSystemNoteLen}）· 套话 ${systemNotesReport.boilerplateFlags.length} 条`,
    );
    const dest = strictCopy ? errors : warnings;
    for (const v of systemNotesReport.violations || []) {
      dest.push(v.message);
    }
  }

  return { errors, warnings, info, passed: errors.length === 0 };
}

function runCli() {
const strictCopy = hasFlag('--strict-copy');
const rawGuild = arg('--guild', '').trim();
const guildFilter = rawGuild
  ? (/^\d+$/.test(rawGuild) ? `guild-${rawGuild}` : rawGuild.toLowerCase())
  : '';
const isGuild0 = guildFilter === 'guild-0';

const cardsData = readJSON(fromRoot('data/cards.json'));
const cards = cardsData.cards;
const cardById = new Map(cards.map(c => [c.id, c]));
const manifest = readJSON(fromRoot('img/cards/manifest.json'));
const manifestsDir = fromRoot('tools/manifests');

const errors = [];
const warnings = [];
const info = [];

// 收集公会清单片段
const fragmentFiles = existsSync(manifestsDir)
  ? readdirSync(manifestsDir).filter(n => n.endsWith('.json')).sort()
  : [];

const targetFragments = guildFilter
  ? fragmentFiles.filter(f => f.toLowerCase().startsWith(guildFilter))
  : fragmentFiles;

const newRedesignIds = new Set(); // guild-[1-8]-*.json 中的新制/重绘图
const scopedImageIds = new Set(); // 本次需要做像素/对比度/dHash 检查的卡面 ID

for (const f of targetFragments) {
  const frag = readJSON(join(manifestsDir, f));
  const isProductionGuild = /^guild-[1-8]-/i.test(f);
  for (const id of Object.keys(frag)) {
    scopedImageIds.add(id);
    if (isProductionGuild) newRedesignIds.add(id);
  }
}

// 全量模式：检查清单中所有 310+ 张卡面；公会模式：检查该公会片段覆盖的卡面
const imageIdsToScan = guildFilter ? [...scopedImageIds].sort() : Object.keys(manifest).sort();

/* ── Layer 1: 图像像素指标 + 64-bit dHash（通过 python3 + Pillow 批量计算） ── */
function inspectImagesWithPython(ids) {
  if (!ids.length) return {};
  const pyCode = `
import json, os, sys
from PIL import Image, ImageStat

root = sys.argv[1]
ids = json.loads(sys.stdin.read())
out = {}

for cid in ids:
    path = os.path.join(root, 'img', 'cards', cid + '.webp')
    if not os.path.exists(path):
        out[cid] = {'missing': True}
        continue
    size_bytes = os.path.getsize(path)
    with Image.open(path) as im:
        w, h = im.size
        gray = im.convert('L')
        st = ImageStat.Stat(gray)
        std = round(st.stddev[0], 2)
        hist = gray.histogram()
        total = sum(hist) or 1
        def pct(q):
            acc = 0
            target = total * q
            for i, c in enumerate(hist):
                acc += c
                if acc >= target:
                    return i
            return 255
        p05, p95 = pct(0.05), pct(0.95)
        small = gray.resize((9, 8), Image.Resampling.LANCZOS)
        px = list(small.get_flattened_data() if hasattr(small, 'get_flattened_data') else small.getdata())
        bits = 0
        for row in range(8):
            base = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if px[base + col] > px[base + col + 1] else 0)
        out[cid] = {
            'w': w, 'h': h, 'bytes': size_bytes,
            'std': std, 'p05': p05, 'p95': p95, 'spread': p95 - p05,
            'dhash': f'{bits:016x}',
        }
print(json.dumps(out))
`;
  const raw = execFileSync('python3', ['-c', pyCode, fromRoot()], {
    input: JSON.stringify(ids),
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  return JSON.parse(raw);
}

function hammingHex64(a, b) {
  let x = BigInt('0x' + a) ^ BigInt('0x' + b);
  let d = 0;
  while (x > 0n) {
    x &= x - 1n;
    d++;
  }
  return d;
}

const imgMetrics = inspectImagesWithPython(imageIdsToScan);

// 1.1 尺寸、体积、对比度底线检查
for (const id of imageIdsToScan) {
  const m = imgMetrics[id];
  if (!m || m.missing) {
    errors.push(`[img] 缺少卡面文件：img/cards/${id}.webp`);
    continue;
  }
  if (newRedesignIds.has(id)) {
    const dim = `${m.w}x${m.h}`;
    if (!ALLOWED_NEW_DIMS.has(dim)) {
      errors.push(`[img-dim] ${id}: 尺寸为 ${dim}，新制/重绘卡面必须为 480x640 或 480x480`);
    }
    if (m.bytes > MAX_NEW_WEBP_BYTES) {
      errors.push(`[img-size] ${id}: ${(m.bytes / 1024).toFixed(1)} KB > 55 KB 上限`);
    }
  }
  if (m.spread < 90 || m.std < 22) {
    errors.push(`[img-contrast] ${id}: 对比度不足（p95-p05=${m.spread}, stddev=${m.std}，要求 >=90 且 >=22）`);
  }
}

// 1.2 同套装内 64-bit dHash 汉明距离 > 6 检查
const bySetImages = new Map();
for (const id of imageIdsToScan) {
  const m = imgMetrics[id];
  const card = cardById.get(id);
  if (!m || m.missing || !card) continue;
  if (!bySetImages.has(card.set)) bySetImages.set(card.set, []);
  bySetImages.get(card.set).push({ id, dhash: m.dhash });
}
let legacyDhashPairs = 0;
for (const [setId, list] of bySetImages) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const dist = hammingHex64(list[i].dhash, list[j].dhash);
      if (dist <= 6) {
        const msg = `[img-dhash] 套装 ${setId} 内高度近似重复：${list[i].id} ↔ ${list[j].id}（dHash 距离 ${dist} <= 6）`;
        if (newRedesignIds.has(list[i].id) || newRedesignIds.has(list[j].id)) {
          errors.push(msg);
        } else {
          legacyDhashPairs++;
        }
      }
    }
  }
}
if (legacyDhashPairs > 0) {
  info.push(`历史旧图近似对：${legacyDhashPairs} 对（非本次重绘范围，仅记录不告警）`);
}

// 1.3 清单零 HTML 标签检查（全量 img/cards/manifest.json）
for (const [id, entry] of Object.entries(manifest)) {
  for (const field of ['artist', 'title']) {
    const val = entry?.[field];
    if (typeof val === 'string' && HTML_TAG_RE.test(val)) {
      errors.push(`[manifest-html] ${id}.${field} 含未清洗 HTML 标签：${val.slice(0, 80)}`);
    }
  }
}

/* ── Layer 2: 文案红线、俚语/套话、本体卫生、反模板与体积增量 ── */
// 确定本次文案检查范围：
// - 全量模式：全部 800 张卡；
// - guild-0：全量检查红线 + build-pool.mjs 考据修复（卦象 metal / 老弗萨克出处），其余公会拥有的 src 文案问题仅记 info；
// - guild-1..8：检查该公会清单涉及的卡及其所在套装。
const guildOwnedSets = new Set();
if (guildFilter && !isGuild0) {
  for (const id of scopedImageIds) {
    const c = cardById.get(id);
    if (c) guildOwnedSets.add(c.set);
  }
}
const inLoreScope = c => {
  if (!guildFilter) return true;
  if (isGuild0) return false;
  return scopedImageIds.has(c.id) || guildOwnedSets.has(c.set);
};

// 2.1 ROADMAP §VI 红线（始终全量强制，任何情况不得出现）
for (const c of cards) {
  if (REDLINE_RE.test(c.meaning)) {
    errors.push(`[redline] ${c.id}.meaning 命中 ROADMAP §VI 红线词`);
  }
  if (REDLINE_RE.test(c.flavor)) {
    errors.push(`[redline] ${c.id}.flavor 命中 ROADMAP §VI 红线词`);
  }
}

// 2.2 Guild 0 考据修复校验（S2 + S4）
for (const c of cards) {
  if (c.set === 'set-hexagrams' && c.metal !== '—') {
    errors.push(`[philology-s2] ${c.id}: 六十四卦 metal 应为 '—'，当前为 '${c.metal}'`);
  }
  if (c.system === '老弗萨克' && c.cite) {
    const citeText = `${c.cite.work || ''} ${c.cite.part || ''}`;
    if (!citeText.includes('古英语卢恩诗') || !citeText.includes('原始日耳曼')) {
      errors.push(`[philology-s4] ${c.id}: 老弗萨克出处未准确标注原始日耳曼语构拟名与《古英语卢恩诗》`);
    }
  }
}

// 2.3 现代俚语 / AI 套话 / 本体卫生 / 反模板
const templateBuckets = new Map();
let deferredLoreCount = 0;

for (const c of cards) {
  const enforce = inLoreScope(c);
  const record = msg => {
    if (enforce) errors.push(msg);
    else deferredLoreCount++;
  };

  if (SLANG_RE.test(c.flavor)) {
    record(`[slang] ${c.id}.flavor 含禁用现代口语：${c.flavor}`);
  }
  if (AI_SLOP_RE.test(c.meaning)) {
    record(`[ai-slop] ${c.id}.meaning 含套话模板词`);
  }
  if ((CN_SETS.has(c.set) || CN_SYSTEMS.has(c.system)) && c.element === '风') {
    record(`[ontology-cn] ${c.id}: 中华体系不应使用西方元素 '风'`);
  }
  if (c.metal && c.metal !== '—' && NON_METAL_RE.test(c.metal)) {
    record(`[ontology-metal] ${c.id}: metal 字段含非金属材质 '${c.metal}'`);
  }

  const compactMeaning = String(c.meaning || '').replace(/\s+/g, '');
  if (!compactMeaning.startsWith('《周易》第')) {
    const prefix = compactMeaning.slice(0, 10);
    if (prefix.length >= 6) {
      const key = `${c.set}|${prefix}`;
      if (!templateBuckets.has(key)) templateBuckets.set(key, []);
      templateBuckets.get(key).push(c);
    }
  }
}

for (const [key, list] of templateBuckets) {
  if (list.length > 3) {
    const enforce = list.some(c => inLoreScope(c));
    const msg = `[anti-template] ${key} 重复 ${list.length} 次（上限 3）：${list.slice(0, 4).map(c => c.id).join(', ')}`;
    if (enforce) errors.push(msg);
    else deferredLoreCount++;
  }
}

if (isGuild0 && deferredLoreCount > 0) {
  info.push(`其余生产公会待合并的 tools/src/*.json 文案/本体项 ${deferredLoreCount} 条（guild-0 模式下不拦截）`);
}

// 2.4 dist/data/pool.json 与 dist/data/lore.json gzip 体积门禁
const poolDistPath = fromRoot('dist/data/pool.json');
const loreDistPath = fromRoot('dist/data/lore.json');
let poolGz = null;
let loreGz = null;
if (!existsSync(poolDistPath)) {
  errors.push('[pool-budget] 缺少 dist/data/pool.json，请先运行 npm run build');
} else {
  poolGz = gzipSync(readFileSync(poolDistPath), { level: 9 }).length;
}
if (!existsSync(loreDistPath)) {
  errors.push('[lore-budget] 缺少 dist/data/lore.json，请先运行 npm run build');
} else {
  loreGz = gzipSync(readFileSync(loreDistPath), { level: 9 }).length;
}
const gzipReport = evaluateGzipBudgets({ poolGz, loreGz, strictCopy });

// 2.5 800/800 考据完整度、零占位与全局唯一性校验
let scholarlyOk = 0;
const CORE_REQUIRED = ['id', 'glyph', 'name_cn', 'name_orig', 'tradition', 'system', 'era', 'meaning', 'flavor', 'source', 'rarity', 'rarity_basis', 'set'];
const CITE_REQUIRED = ['work', 'part', 'version', 'locator'];
const seenUnique = {
  id: new Map(),
  name_cn: new Map(),
  name_orig: new Map(),
  flavor: new Map(),
  meaning: new Map(),
};

for (const c of cards) {
  let cardOk = true;
  for (const f of CORE_REQUIRED) {
    if (isMissingOrPlaceholder(c[f])) {
      cardOk = false;
      if (inLoreScope(c)) errors.push(`[completeness] ${c.id}.${f} 为空或含占位符`);
    }
  }
  if (!c.cite || typeof c.cite !== 'object') {
    cardOk = false;
    if (inLoreScope(c)) errors.push(`[cite] ${c.id} 缺少结构化出处 cite`);
  } else {
    for (const cf of CITE_REQUIRED) {
      if (isMissingOrPlaceholder(c.cite[cf])) {
        cardOk = false;
        if (inLoreScope(c)) errors.push(`[cite] ${c.id}.cite.${cf} 为空或含占位符`);
      }
    }
  }
  if (nonWsLen(c.meaning) < 35) {
    cardOk = false;
    if (inLoreScope(c)) errors.push(`[meaning-len] ${c.id}.meaning 非空白字数 ${nonWsLen(c.meaning)} < 35`);
  }
  if (nonWsLen(c.flavor) < 4) {
    cardOk = false;
    if (inLoreScope(c)) errors.push(`[flavor-len] ${c.id}.flavor 非空白字数 ${nonWsLen(c.flavor)} < 4`);
  }
  for (const uf of Object.keys(seenUnique)) {
    const val = String(c[uf] || '').trim();
    if (seenUnique[uf].has(val)) {
      cardOk = false;
      if (inLoreScope(c)) errors.push(`[dup-${uf}] ${c.id} 与 ${seenUnique[uf].get(val)} 的 ${uf} 重复`);
    } else {
      seenUnique[uf].set(val, c.id);
    }
  }
  if (cardOk) scholarlyOk++;
}

const recipeIds = new Set();
for (const r of (cardsData.recipes || [])) {
  if (recipeIds.has(r.id)) errors.push(`[recipe-dup] 配方 id 重复：${r.id}`);
  recipeIds.add(r.id);
}

// 2.6 跨体系注记（system-notes.json）、人工出处（citations.json）与图版（img/plates/plates.json）双向核验
const systemNotes = readJSON(fromRoot('tools/src/system-notes.json'));
const actualSystems = new Set(cards.map(c => c.system));
const noteKeys = Object.keys(systemNotes).filter(k => !k.startsWith('_'));
const noteKeySet = new Set(noteKeys);
for (const sys of actualSystems) {
  if (!noteKeySet.has(sys)) errors.push(`[system-notes] 缺少体系注记：${sys}`);
}
for (const k of noteKeys) {
  if (!actualSystems.has(k)) errors.push(`[system-notes] 存在孤立体系注记：${k}`);
  const entry = systemNotes[k];
  for (const nf of ['work', 'version', 'level', 'note']) {
    if (isMissingOrPlaceholder(entry?.[nf])) errors.push(`[system-notes] ${k}.${nf} 为空或含占位符`);
  }
}

const manualCitations = readJSON(fromRoot('tools/src/citations.json'));
for (const [cid, entry] of Object.entries(manualCitations)) {
  if (cid.startsWith('_')) continue;
  if (!cardById.has(cid)) errors.push(`[citations] 存在孤立卡片引用：${cid}`);
  for (const cf of ['work', 'part', 'version', 'locator', 'level']) {
    if (isMissingOrPlaceholder(entry?.[cf])) errors.push(`[citations] ${cid}.${cf} 为空或含占位符`);
  }
}

const plates = readJSON(fromRoot('img/plates/plates.json'));
const actualSets = new Set((cardsData.sets || []).map(s => s.id));
const plateKeys = Object.keys(plates);
const plateKeySet = new Set(plateKeys);
for (const sid of actualSets) {
  if (!plateKeySet.has(sid)) errors.push(`[plates] 套装缺少图版登记：${sid}`);
}
for (const [sid, p] of Object.entries(plates)) {
  if (!actualSets.has(sid)) errors.push(`[plates] 存在孤立图版登记：${sid}`);
  if (!p?.file || !existsSync(fromRoot(p.file))) {
    errors.push(`[plates] 缺少图版文件：${p?.file || sid}`);
  }
  for (const pf of ['title', 'label', 'license', 'page']) {
    if (isMissingOrPlaceholder(p?.[pf])) errors.push(`[plates] ${sid}.${pf} 为空或含占位符`);
  }
  for (const pf of ['artist', 'title', 'label']) {
    const val = p?.[pf];
    if (typeof val === 'string' && (HTML_TAG_RE.test(val) || ARTIFACT_RE.test(val))) {
      errors.push(`[plates] ${sid}.${pf} 含未清洗抓取残余：${val}`);
    }
  }
  if (/^CC BY/i.test(String(p?.license || '')) && !/^https?:\/\//.test(String(p?.licenseUrl || ''))) {
    errors.push(`[plates] ${sid} 的 CC 许可缺少有效 licenseUrl`);
  }
}

// 2.7 反模板文案与体系注记质量分析（默认模式仅输出诊断/警告，--strict-copy 启用严格退出 1 门禁）
const sourceCardFiles = loadSourceCardFiles(fromRoot('tools/src'));
const flavorReport = analyzeFlavorByFiles(sourceCardFiles);
const systemNotesReport = analyzeSystemNotes(systemNotes);
const copyGates = evaluateCopyGates({ flavorReport, systemNotesReport, gzipReport, strictCopy });
info.push(...copyGates.info);
warnings.push(...copyGates.warnings);
errors.push(...copyGates.errors);

/* ── 输出报告 ── */
const scopeLabel = [
  guildFilter ? `公会模式 (${guildFilter})` : '全卡池模式',
  strictCopy ? '严格文案门禁 (--strict-copy)' : '默认模式',
].join(' · ');
console.log(`=== 双层质检门禁 · ${scopeLabel} ===`);
console.log(`扫描卡面：${imageIdsToScan.length} 张（其中新制/重绘 ${newRedesignIds.size} 张）· 清单总条目：${Object.keys(manifest).length} 条 · 卡池：${cards.length} 张`);
console.log(`考据完整度：${scholarlyOk}/${cards.length} · 体系注记 ${noteKeys.length}/${actualSystems.size} · 图版 ${plateKeys.length}/${actualSets.size} · 错误 ${errors.length} · 警告 ${warnings.length}`);
for (const line of info) console.log(`ℹ ${line}`);
for (const w of warnings.slice(0, 40)) console.log(`⚠ ${w}`);
if (warnings.length > 40) console.log(`... 另有 ${warnings.length - 40} 条警告`);
for (const e of errors.slice(0, 40)) console.log(`✖ ${e}`);
if (errors.length > 40) console.log(`... 另有 ${errors.length - 40} 条错误`);

if (errors.length) {
  console.log(`\n✖ 质检未通过：${errors.length} 项错误，${warnings.length} 项警告`);
  process.exit(1);
}
if (warnings.length) {
  console.log(`\n✔ 双层质检通过（含 ${warnings.length} 项文案质量诊断提示；加 --strict-copy 启用严格门禁）`);
} else {
  console.log('\n✔ 双层质检全部通过');
}
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) runCli();
