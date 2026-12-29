import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/* ── 1. 验证 share.js 在纯 Node / SSR 环境（无 window / document / location）下可安全导入 ── */
assert.equal(typeof globalThis.window, 'undefined', '本测试默认在无 window 的纯 Node 环境下启动');
assert.equal(typeof globalThis.document, 'undefined', '本测试默认在无 document 的纯 Node 环境下启动');

const Catalog = await import('../js/app/catalog.js');
const Share = await import('../js/app/share.js');
const { ctx } = await import('../js/app/ctx.js');

const {
  VOLUMES,
  RARITY_RANK,
  SEQ_SETS,
  volumeSetOf,
  cardCode,
  cardSearchHaystack,
  normalizeQueryTerms,
  filterAndSortCards,
} = Catalog;

const {
  formatCardShareUrl,
  buildCardSharePayload,
  buildTenSharePayload,
  buildCollectionSharePayload,
  copyShareText,
  sharePayload,
  renderCardImage,
  saveCardImage,
  renderTenImage,
  saveTenImage,
} = Share;

/* 读取真实卡池用于跨全池验证（只读，不依赖 DOM） */
const poolRaw = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url), 'utf8'));
const realCards = Array.isArray(poolRaw.cards) ? poolRaw.cards : [];
const realSetsMap = new Map((poolRaw.sets || []).map((s) => [s.id, s]));
const realCardsMap = new Map(realCards.map((c) => [c.id, c]));
const realPool = {
  size: realCards.length,
  card: (id) => realCardsMap.get(id) || null,
  set: (id) => realSetsMap.get(id) || null,
};

/* ═══════════════════════════════════════════════════════════════════════════
   A. catalog.js 单元测试
   ═══════════════════════════════════════════════════════════════════════════ */

test('catalog：公开导出完整，volumeSetOf 与 cardCode 兼容正常与畸形输入', () => {
  assert.equal(VOLUMES.length, 8);
  assert.deepEqual(RARITY_RANK, { N: 0, R: 1, SR: 2, SSR: 3, UR: 4 });
  assert.ok(SEQ_SETS.has('set-hexagrams') && SEQ_SETS.has('set-tarot'));

  assert.equal(volumeSetOf(''), null);
  assert.equal(volumeSetOf(null), null);
  assert.equal(volumeSetOf(123), null);
  assert.equal(volumeSetOf({}), null);
  assert.ok(volumeSetOf('cn').has('set-hexagrams'));

  assert.equal(cardCode(null, realPool), 'MY-001');
  assert.equal(cardCode('bad-card', realPool), 'MY-001');
  assert.equal(cardCode({ id: 'x', set: 42, number: {} }, realPool), 'MY-001');
  assert.equal(cardCode({ id: 'x', set: 'set-tarot', number: 19 }, realPool), 'TA-019');
  assert.equal(cardCode({ id: 'x', set: 'set-tarot', number: '07' }, realPool), 'TA-007');
  assert.equal(
    cardCode({ id: 'x', set: 'set-alchemy', number: 99 }, { set: () => ({ ids: ['a', 'x', 'b'] }) }),
    'AL-002'
  );
});

test('catalog：多词搜索支持中英文标题、传统、体系、元素、引言与释义，且自动忽略多余空白', () => {
  const cards = [
    {
      id: 'c1',
      set: 'set-tarot',
      tradition: '欧洲神秘学',
      system: '塔罗大阿卡纳',
      element: '火',
      rarity: 'UR',
      name_cn: '太阳',
      name_orig: 'The Sun',
      flavor: '白昼之下万物无所遁形',
      meaning: '光明、觉醒与生机',
      source: '莱德-韦特塔罗',
      era: '1909',
    },
    {
      id: 'c2',
      set: 'set-hexagrams',
      tradition: '中华传统',
      system: '易经六十四卦',
      element: '火',
      rarity: 'SR',
      name_cn: '离为火',
      name_orig: 'Li',
      flavor: '明两作离，大人以继明照于四方',
      meaning: '光明附丽',
      source: '周易',
      era: '先秦',
    },
    {
      id: 'c3',
      set: 'set-runes',
      tradition: '北欧传统',
      system: '老弗萨克',
      element: '冰',
      rarity: 'R',
      name_cn: '伊萨',
      name_orig: 'Isa',
      flavor: '凝滞之冰封存锋芒',
      meaning: '静止与内省',
      source: '古北欧铭文',
      era: '公元 2–8 世纪',
    },
  ];

  assert.deepEqual(normalizeQueryTerms('  SUN \u3000  火  '), ['sun', '火']);
  assert.deepEqual(normalizeQueryTerms('   \t\n\u3000 '), []);
  assert.deepEqual(normalizeQueryTerms(null), []);
  assert.deepEqual(normalizeQueryTerms(Symbol('q')), []);

  // 跨字段多词组合（AND 语义）
  assert.deepEqual(
    filterAndSortCards(cards, { query: '  THE   sun  火 ' }).map((c) => c.id),
    ['c1']
  );
  assert.deepEqual(
    filterAndSortCards(cards, { query: '欧洲神秘学\u3000白昼' }).map((c) => c.id),
    ['c1']
  );
  assert.deepEqual(
    filterAndSortCards(cards, { query: '中华传统 光明' }).map((c) => c.id),
    ['c2']
  );
  assert.deepEqual(
    filterAndSortCards(cards, { query: '北欧 凝滞' }).map((c) => c.id),
    ['c3']
  );
  assert.deepEqual(
    filterAndSortCards(cards, { query: '1909 韦特' }).map((c) => c.id),
    ['c1']
  );
  assert.deepEqual(
    filterAndSortCards(cards, { query: '火 冰' }).map((c) => c.id),
    []
  );
});

test('catalog：WeakMap 搜索缓存与原地文案懒加载写回保持严格一致，且查询缓存有界', () => {
  const card = {
    id: 'lazy-1',
    set: 'set-egypt',
    tradition: '古埃及',
    system: '埃及圣书体',
    element: '光',
    rarity: 'SSR',
    name_cn: '安卡',
    name_orig: 'Ankh',
  };

  // 初始尚未加载 flavor/meaning
  assert.ok(cardSearchHaystack(card).includes('ankh'));
  assert.equal(filterAndSortCards([card], { query: '生命之钥' }).length, 0);

  // 模拟 ensureLore() 原地写回 meaning / flavor / source
  card.flavor = '尼罗河畔的生命之钥';
  card.meaning = '永恒生命';
  card.source = '亡灵书';

  // 缓存必须立即感知字段变化并重建
  assert.ok(cardSearchHaystack(card).includes('生命之钥'));
  assert.deepEqual(
    filterAndSortCards([card], { query: '古埃及 生命之钥 亡灵书' }).map((c) => c.id),
    ['lazy-1']
  );

  // 超过 MAX_QUERY_CACHE(64) 次不同查询后仍保持确定性
  for (let i = 0; i < 80; i++) {
    assert.deepEqual(normalizeQueryTerms(`term-${i}  ANKH`), [`term-${i}`, 'ankh']);
  }
  assert.deepEqual(
    filterAndSortCards([card], { query: '  Ankh  永恒生命 ' }).map((c) => c.id),
    ['lazy-1']
  );
});

test('catalog：筛选与排序确定性、稳定平局保持原序、scoreOf 仅 O(n) 调用', () => {
  const cards = [
    { id: 'a', set: 'set-tarot', system: '塔罗大阿卡纳', element: '火', rarity: 'R', name_cn: '一' },
    { id: 'b', set: 'set-tarot', system: '塔罗大阿卡纳', element: '火', rarity: 'UR', name_cn: '二' },
    { id: 'c', set: 'set-tarot', system: '塔罗大阿卡纳', element: '火', rarity: 'R', name_cn: '三' },
    { id: 'd', set: 'set-tarot', system: '塔罗大阿卡纳', element: '火', rarity: 'SR', name_cn: '四' },
    { id: 'e', set: 'set-tarot', system: '塔罗大阿卡纳', element: '火', rarity: 'SR', name_cn: '五' },
  ];
  const ownedCards = { a: 2, b: 1, c: 2, e: 2 };

  // 稀有度降序/升序：同稀有度保持原始顺序
  assert.deepEqual(
    filterAndSortCards(cards, { sort: 'rarity-desc' }).map((c) => c.id),
    ['b', 'd', 'e', 'a', 'c']
  );
  assert.deepEqual(
    filterAndSortCards(cards, { sort: 'rarity-asc' }).map((c) => c.id),
    ['a', 'c', 'd', 'e', 'b']
  );

  // 持有数降序：同持有数按稀有度降序，再按原序
  assert.deepEqual(
    filterAndSortCards(cards, { sort: 'count-desc', ownedCards }).map((c) => c.id),
    ['e', 'a', 'c', 'b', 'd']
  );

  // 未收录优先：保持各自相对顺序
  assert.deepEqual(
    filterAndSortCards(cards, { sort: 'unowned-first', ownedCards }).map((c) => c.id),
    ['d', 'a', 'b', 'c', 'e']
  );

  // score-desc / queue：Schwartzian transform 保证 scoreOf 每张卡只调用 1 次（O(n)）
  let calls = 0;
  const scores = { a: 4, b: 8, c: 4, d: 2, e: 8 };
  const scoreOf = (c) => {
    calls++;
    return { total: scores[c.id] };
  };
  assert.deepEqual(
    filterAndSortCards(cards, { sort: 'score-desc', scoreOf }).map((c) => c.id),
    ['b', 'e', 'a', 'c', 'd']
  );
  assert.equal(calls, cards.length, 'scoreOf 应对每张卡仅调用一次');

  calls = 0;
  assert.deepEqual(
    filterAndSortCards(cards, { sort: 'queue', scoreOf }).map((c) => c.id),
    ['d', 'a', 'c', 'b', 'e']
  );
  assert.equal(calls, cards.length);
});

test('catalog：畸形卡片、缺失字段、非字符串字段与异常回调绝不抛错', () => {
  const sym = Symbol('bad');
  const malformed = [
    null,
    undefined,
    42,
    'not-a-card',
    { id: 'toString', set: 'set-tarot', name_cn: null, name_orig: { nested: 1 }, flavor: sym, rarity: 'UNKNOWN' },
    {
      id: 'ok-1',
      set: 'set-tarot',
      system: '塔罗大阿卡纳',
      element: '水',
      rarity: 'R',
      name_cn: '月亮',
      name_orig: 'Moon',
      flavor: 12345,
    },
  ];

  // null opts / 非对象 opts 不抛错
  assert.equal(filterAndSortCards(malformed, null).length, 2);
  assert.equal(filterAndSortCards(null, {}).length, 0);

  // 原型链键名（如 id === 'toString'）不会被误判为已收录
  assert.deepEqual(
    filterAndSortCards(malformed, { owned: 'owned', ownedCards: {} }).map((c) => c.id),
    []
  );
  assert.deepEqual(
    filterAndSortCards(malformed, { owned: 'unowned', ownedCards: {} }).map((c) => c.id),
    ['toString', 'ok-1']
  );

  // 非法 favIds 不抛错
  assert.deepEqual(
    filterAndSortCards(malformed, { favOnly: true, favIds: null }).map((c) => c.id),
    []
  );
  assert.deepEqual(
    filterAndSortCards(malformed, { favOnly: true, favIds: 'ok-1' }).map((c) => c.id),
    []
  );

  // 搜索非字符串字段不抛错，且对象不会匹配 "[object Object]"
  assert.deepEqual(
    filterAndSortCards(malformed, { query: 'object' }).map((c) => c.id),
    []
  );
  assert.deepEqual(
    filterAndSortCards(malformed, { query: 'moon 12345' }).map((c) => c.id),
    ['ok-1']
  );

  // 抛错的自定义 hayOf / scoreOf 不崩溃
  assert.deepEqual(
    filterAndSortCards(malformed, {
      query: 'moon',
      hayOf: () => {
        throw new Error('boom');
      },
    }),
    []
  );
  assert.doesNotThrow(() => {
    filterAndSortCards(malformed, {
      sort: 'score-desc',
      scoreOf: () => {
        throw new Error('score-boom');
      },
    });
  });
});

test('catalog：真实 800 卡池重复查询与筛选性能与一致性', () => {
  assert.ok(realCards.length >= 100, '应加载真实卡池');
  const first = filterAndSortCards(realCards, { volume: 'eu', query: '太阳' });
  const second = filterAndSortCards(realCards, { volume: 'eu', query: '  太阳  ' });
  assert.deepEqual(
    first.map((c) => c.id),
    second.map((c) => c.id)
  );
});

/* ═══════════════════════════════════════════════════════════════════════════
   B. share.js 单元测试
   ═══════════════════════════════════════════════════════════════════════════ */

test('share：Node/SSR 环境下 formatCardShareUrl、payload 构造与画布导出守卫安全可靠', async () => {
  // URL 构造与非法协议拦截
  assert.equal(formatCardShareUrl('egypt-aten'), '#card/egypt-aten');
  assert.equal(
    formatCardShareUrl({ id: 'egypt-aten' }, { baseUrl: 'https://mystica.example/index.html#old' }),
    'https://mystica.example/index.html#card/egypt-aten'
  );
  assert.equal(
    formatCardShareUrl('a b/c', { baseUrl: 'https://mystica.example/' }),
    'https://mystica.example/#card/a%20b%2Fc'
  );
  assert.equal(
    formatCardShareUrl('egypt-aten', { baseUrl: 'javascript:alert(1)' }),
    '#card/egypt-aten',
    '必须拒绝 javascript: 等不安全协议'
  );
  assert.equal(formatCardShareUrl('', { baseUrl: 'https://mystica.example/' }), 'https://mystica.example/');

  // 单卡典藏分享文案（完整字段）
  const sampleCard = {
    id: 'tarot-sun',
    set: 'set-tarot',
    number: 19,
    tradition: '欧洲神秘学',
    system: '塔罗大阿卡纳',
    rarity: 'UR',
    name_cn: '太阳',
    name_orig: 'The Sun',
    era: '1909',
    flavor: '白昼之下万物无所遁形',
    meaning: '光明与觉醒',
  };
  const mockSave = { cards: { 'tarot-sun': 2, 'egypt-aten': 1 }, fav: ['tarot-sun'] };
  const payload = buildCardSharePayload(sampleCard, {
    pool: { size: 800, set: () => ({ ids: ['tarot-sun'] }), card: () => sampleCard },
    save: mockSave,
    baseUrl: 'https://mystica.example/',
  });

  assert.equal(payload.code, 'TA-019');
  assert.equal(payload.filename, 'symbol-tarot-sun.png');
  assert.equal(payload.title, '欧洲神秘学 · 太阳');
  assert.equal(payload.url, 'https://mystica.example/#card/tarot-sun');
  assert.match(payload.text, /【TA-019 · UR】太阳（The Sun）/);
  assert.match(payload.text, /欧洲神秘学 · 塔罗大阿卡纳 · 1909/);
  assert.match(payload.text, /「白昼之下万物无所遁形」/);
  assert.match(payload.text, /已收录 ×2 · ★ · 2\/800/);
  assert.ok(payload.summary.endsWith(payload.url));

  // 缺失卡片兜底不抛错
  const fallbackPayload = buildCardSharePayload('nonexistent-id', { pool: null, save: null });
  assert.equal(fallbackPayload.code, 'MY-001');
  assert.equal(fallbackPayload.filename, 'symbol-nonexistent-id.png');
  assert.equal(fallbackPayload.title, '符号抽卡 · 图鉴');

  // 十连分享文案（含 UR/SSR 亮点与畸形项容错）
  const tenPool = {
    size: 800,
    card: (id) =>
      ({
        'c-ur': { id: 'c-ur', name_cn: '太阳', rarity: 'UR' },
        'c-ssr': { id: 'c-ssr', name_cn: '安卡', rarity: 'SSR' },
        'c-r': { id: 'c-r', name_cn: '伊萨', rarity: 'R' },
      })[id] || null,
  };
  const tenPayload = buildTenSharePayload(
    [{ id: 'c-ur', isNew: true }, { id: 'c-ssr', isNew: false }, { id: 'c-r', isNew: true }, null, { id: 'missing' }],
    { pool: tenPool, save: mockSave, baseUrl: 'https://mystica.example/' }
  );
  assert.equal(tenPayload.filename, 'symbols-ten.png');
  assert.match(tenPayload.text, /十连结果 · 新收录 2 张 · UR ×1 · SSR ×1/);
  assert.match(tenPayload.text, /高稀有收获：太阳（UR）、安卡（SSR）/);
  assert.match(tenPayload.text, /图鉴进度 2\/800/);

  // 典藏总览分享文案
  const colPayload = buildCollectionSharePayload(
    { cards: { 'c-ur': 1, 'c-ssr': 2, 'c-r': 1, zero: 0 }, fav: ['c-ur', 'c-ssr'] },
    { pool: tenPool, baseUrl: 'https://mystica.example/' }
  );
  assert.equal(colPayload.stats.unique, 3);
  assert.equal(colPayload.stats.urCount, 1);
  assert.equal(colPayload.stats.ssrCount, 1);
  assert.equal(colPayload.stats.favCount, 2);
  assert.match(colPayload.text, /已收录 3 \/ 800（0\.4%）/);
  assert.match(colPayload.text, /已收藏 2 · UR ×1 · SSR ×1/);

  // 空存档容错
  const emptyCol = buildCollectionSharePayload(null, { pool: null });
  assert.equal(emptyCol.stats.unique, 0);
  assert.match(emptyCol.text, /已收录 0 枚符号/);

  // 纯 Node 下调用 renderCardImage / renderTenImage 应给出清晰错误而非 ReferenceError
  const prevPool = ctx.pool;
  ctx.pool = tenPool;
  try {
    await assert.rejects(() => renderCardImage('c-ur'), /不支持画布导出/);
    await assert.rejects(() => renderTenImage([{ id: 'c-ur', isNew: true }]), /不支持画布导出/);
  } finally {
    ctx.pool = prevPool;
  }
});

test('share：copyShareText 与 sharePayload 覆盖 Web Share、AbortError、剪贴板与 execCommand 全路径兜底', async () => {
  // 1. 纯 Node / 无 API 环境
  assert.deepEqual(await copyShareText('', { navigator: null, document: null }), { ok: false, method: 'empty' });
  assert.deepEqual(await copyShareText('hello', { navigator: null, document: null }), {
    ok: false,
    method: 'unsupported',
  });
  assert.deepEqual(await sharePayload({}, { navigator: null, document: null }), { ok: false, method: 'empty' });
  assert.deepEqual(await sharePayload({ text: 'hi' }, { navigator: null, document: null }), {
    ok: false,
    method: 'unsupported',
  });

  // 2. Web Share 成功
  let sharedData = null;
  const okShareRes = await sharePayload(
    { title: '太阳', text: '典藏卡面', url: 'https://mystica.example/#card/sun' },
    {
      navigator: {
        canShare: () => true,
        share: async (data) => {
          sharedData = data;
        },
      },
      document: null,
      notify: false,
    }
  );
  assert.deepEqual(okShareRes, { ok: true, method: 'share' });
  assert.equal(sharedData.title, '太阳');
  assert.equal(sharedData.url, 'https://mystica.example/#card/sun');

  // 3. Web Share 用户取消（AbortError）：不得回退覆盖剪贴板
  let clipboardTouched = false;
  const abortErr = Object.assign(new Error('Share canceled'), { name: 'AbortError' });
  const abortRes = await sharePayload(
    { title: '太阳', text: '典藏卡面' },
    {
      navigator: {
        share: async () => {
          throw abortErr;
        },
        clipboard: {
          writeText: async () => {
            clipboardTouched = true;
          },
        },
      },
      document: null,
      notify: false,
    }
  );
  assert.deepEqual(abortRes, { ok: false, method: 'abort', aborted: true });
  assert.equal(clipboardTouched, false, 'AbortError 不应回退写入剪贴板');

  // 4. Web Share 非取消异常（NotAllowedError）→ 回退至 navigator.clipboard
  let copied = '';
  const fallbackClipRes = await sharePayload(
    { title: '太阳', text: '典藏卡面', url: 'https://mystica.example/#card/sun' },
    {
      navigator: {
        share: async () => {
          throw Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
        },
        clipboard: {
          writeText: async (s) => {
            copied = s;
          },
        },
      },
      document: null,
      notify: false,
    }
  );
  assert.deepEqual(fallbackClipRes, { ok: true, method: 'clipboard' });
  assert.equal(copied, '典藏卡面\nhttps://mystica.example/#card/sun');

  // 5. canShare 返回 false → 直接跳过 share 回退至 clipboard
  let shareCalled = false;
  const canShareFalseRes = await sharePayload(
    { text: '直接复制' },
    {
      navigator: {
        canShare: () => false,
        share: async () => {
          shareCalled = true;
        },
        clipboard: {
          writeText: async (s) => {
            copied = s;
          },
        },
      },
      document: null,
      notify: false,
    }
  );
  assert.equal(shareCalled, false);
  assert.deepEqual(canShareFalseRes, { ok: true, method: 'clipboard' });
  assert.equal(copied, '直接复制');

  // 6. clipboard.writeText 拒绝 → 回退至 document.execCommand('copy') 并清理 textarea
  let removed = false;
  let appended = false;
  const mockDoc = {
    body: {
      appendChild() {
        appended = true;
      },
      removeChild() {
        removed = true;
      },
    },
    createElement: () => ({
      value: '',
      style: {},
      setAttribute() {},
      select() {},
      setSelectionRange() {},
      remove() {
        removed = true;
      },
    }),
    execCommand: (cmd) => cmd === 'copy',
  };
  const execRes = await copyShareText('降级复制', {
    navigator: {
      clipboard: {
        writeText: async () => {
          throw new Error('blocked');
        },
      },
    },
    document: mockDoc,
  });
  assert.deepEqual(execRes, { ok: true, method: 'execCommand' });
  assert.equal(appended, true);
  assert.equal(removed, true, '临时 textarea 必须在 finally 中移除');
});

test('share：saveCardImage / saveTenImage 处理 AbortError、Web Share 失败回退下载与未知卡容错', async () => {
  const prevDoc = globalThis.document;
  const prevNav = globalThis.navigator;
  const prevFile = globalThis.File;
  const prevPool = ctx.pool;
  const prevSave = ctx.save;

  const sample = {
    id: 'tarot-sun',
    set: 'set-tarot',
    number: 19,
    tradition: '欧洲神秘学',
    system: '塔罗大阿卡纳',
    rarity: 'UR',
    glyph: '☉',
    name_cn: '太阳',
    name_orig: 'The Sun',
    flavor: '白昼之下',
    meaning: '光明',
    era: '1909',
  };

  let clickedDownload = null;
  const makeMockCanvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      save() {},
      restore() {},
      scale() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      arcTo() {},
      clip() {},
      fill() {},
      stroke() {},
      fillRect() {},
      fillText() {},
      drawImage() {},
      measureText: (t) => ({ width: String(t || '').length * 8 }),
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
    }),
    toDataURL: () =>
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  });

  ctx.pool = {
    size: 800,
    card: (id) => (id === 'tarot-sun' ? sample : null),
    set: () => ({ ids: ['tarot-sun'] }),
  };
  ctx.save = { cards: { 'tarot-sun': 1 }, fav: [] };

  globalThis.document = {
    getElementById: () => null,
    createElement: (tag) => {
      if (tag === 'canvas') return makeMockCanvas();
      return {
        href: '',
        download: '',
        click() {
          clickedDownload = this.download;
        },
      };
    },
  };
  globalThis.File = class MockFile {
    constructor(parts, name, opts) {
      this.parts = parts;
      this.name = name;
      this.type = opts?.type;
    }
  };

  try {
    // 1. AbortError：返回 abort 且不触发 <a> 下载
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        canShare: () => true,
        share: async () => {
          throw Object.assign(new Error('canceled'), { name: 'AbortError' });
        },
      },
    });
    const abortRes = await saveCardImage('tarot-sun');
    assert.equal(abortRes.method, 'abort');
    assert.equal(clickedDownload, null);

    // 2. 非 AbortError 拒绝：回退 <a> 下载
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        canShare: () => true,
        share: async () => {
          throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
        },
      },
    });
    const dlRes = await saveCardImage('tarot-sun');
    assert.equal(dlRes.method, 'download');
    assert.equal(clickedDownload, 'symbol-tarot-sun.png');

    // 3. saveTenImage 对混入 null/未知卡的列表不抛错并正常导出
    clickedDownload = null;
    const tenRes = await saveTenImage([{ id: 'tarot-sun', isNew: true }, null, { id: 'unknown-card', isNew: false }]);
    assert.equal(tenRes.method, 'download');
    assert.equal(clickedDownload, 'symbols-ten.png');
  } finally {
    ctx.pool = prevPool;
    ctx.save = prevSave;
    if (prevDoc === undefined) Reflect.deleteProperty(globalThis, 'document');
    else globalThis.document = prevDoc;
    if (prevNav === undefined) Reflect.deleteProperty(globalThis, 'navigator');
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
    if (prevFile === undefined) Reflect.deleteProperty(globalThis, 'File');
    else globalThis.File = prevFile;
  }
});
