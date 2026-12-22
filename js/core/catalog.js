/* 田野档案纯逻辑：馆藏编号、母题归类、多维分面检索、每日沉思引题、静观抽阅、线索签与双版对照分析。
   零 DOM 依赖，Node 单测与浏览器共用。 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaCatalog = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const MOTIF_DEFS = [
    { id: 'celestial', label: '天象与历法', re: /日|月|星|天|辰|历|太阳|月亮|行星|北极|太极|星宿|光|晨|昏|曜/ },
    { id: 'protection', label: '护佑与界碑', re: /护|盾|界|守|镇|符|门|城|碑|辟|安|结界|御|卫/ },
    { id: 'transformation', label: '转化与炼化', re: /火|炼|化|蜕|盐|硫|汞|金|铅|炉|熔|锻|变|质|升华|溶解|煅/ },
    { id: 'water_life', label: '水与生命', re: /水|海|河|泉|雨|潮|树|林|木|根|花|叶|种|生机|生命|孕|丰饶|滋/ },
    { id: 'creature', label: '灵兽与自然', re: /蛇|龙|鸟|鹰|鸦|狼|熊|牛|马|狮|鱼|龟|鹿|羽|翼|兽|虎|猫|犬|羊|鹤|蛙|蛛/ },
    { id: 'script', label: '书契与铭文', re: /字|文|铭|书|卦|爻|言|声|名|刻|音|诗|语|字母|楔形|圣书|符文|种子/ },
    { id: 'order', label: '秩序与衡度', re: /轮|序|衡|秤|法|道|柱|轴|正|圆|环|周|律|度|数|王|冠|权|公正|真理/ },
    { id: 'threshold', label: '渡越与彼岸', re: /死|冥|舟|渡|夜|影|梦|路|桥|魂|渊|墓|引|归|彼岸|幽|重生/ },
    { id: 'geometry', label: '几何与图式', re: /圆|方|三角|星芒|曼陀罗|坛城|结|网|螺旋|十字|对称|图|盘|阵|印|纹|几何/ },
    { id: 'vessel', label: '器物与仪轨', re: /杖|剑|杯|镜|锤|矛|鼎|炉|钟|鼓|铃|琴|钥|器|斧|弓|杯|轮|杵/ },
  ];

  const MOTIF_BY_ID = Object.fromEntries(MOTIF_DEFS.map(m => [m.id, m]));

  /* 每日沉思引题：严格遵循博物馆符号学史与比较图像学语境，不做超自然功效承诺。 */
  const DAILY_PROMPTS = [
    { id: 'p01', motif: 'celestial', title: '天象作为时间的刻度', question: '相隔万里的古文明为何不约而同以日月星辰校准历法与秩序？试抽一牌，观察其中是否藏着时间的隐喻。' },
    { id: 'p02', motif: 'protection', title: '边界、门扉与守护意象', question: '从城门浮雕到家宅铭文，人类如何用几何与神兽标定「内外之界」？今日静观可留意符号的边界感。' },
    { id: 'p03', motif: 'transformation', title: '器物与物质的蜕变隐喻', question: '冶金、焙烧与蒸馏曾是人类最早的化学经验；它们如何演化为关于耐心、提纯与转变的象征语言？' },
    { id: 'p04', motif: 'water_life', title: '河流、世界树与生息循环', question: '水脉与草木在图像史中常承载延续与滋养。对照两张不同传统的图版，看看它们如何描绘生长的节律。' },
    { id: 'p05', motif: 'creature', title: '动物形态里的自然观察', question: '蛇蜕皮、鸦报晓、牛耕作——古人借动物习性凝练记忆。今日所见之象，映照了哪一种自然节律？' },
    { id: 'p06', motif: 'script', title: '从刻痕到书契的凝练', question: '文字既记录语音，也保留物象的轮廓。观察一张铭文或卦象图版，细看笔画如何压缩一整段历史经验。' },
    { id: 'p07', motif: 'order', title: '天平、轮辐与平衡之道', question: '在多变的自然环境中，人们如何用对称、天平与同心圆表达「恰如其分」的秩序？' },
    { id: 'p08', motif: 'threshold', title: '舟楫、桥梁与过渡时刻', question: '跨越季节、海域或人生阶段时，古人常以舟、门、桥作比。今日展阅可留意「过渡与承接」的意象。' },
    { id: 'p09', motif: 'geometry', title: '最简线条中的空间结构', question: '圆、方、螺旋与交织结反复出现在不同大陆的器物上。它们如何在极简构图中容纳丰富的层次？' },
    { id: 'p10', motif: 'vessel', title: '手持之器与礼制记忆', question: '镜以照形、杖以量步、杯以承水。当日常器物进入图谱，它如何转化为关于专注与节制的视觉提醒？' },
    { id: 'p11', motif: 'celestial', title: '昼夜交替与阴阳对照', question: '光明与阴影并非单纯对立，而是互为参照。试在双版对照台中并置两张图版，寻找它们的互补之处。' },
    { id: 'p12', motif: 'water_life', title: '根系与枝干的双向延展', question: '向下扎根与向上舒展构成古典宇宙图的常见纵轴。今日静观不妨思考：哪些根基支撑着眼前的行动？' },
    { id: 'p13', motif: 'order', title: '数理比例与传统序列', question: '七金属、十二宫、二十四符文、六十四卦——古人为何偏爱以有限序列穷举万象的组合？' },
    { id: 'p14', motif: 'script', title: '命名与归档的博物精神', question: '给一座山、一颗星或一种纹样命名，是理解世界的起点。今日翻阅田野目录，试着解锁一张未曾谋面的线索签。' },
    { id: 'p15', motif: 'transformation', title: '淬火与沉淀的两种节奏', question: '剧烈的锻打与静置的结晶同属转化过程。对照不同文化对「火」与「土」的描绘，体察快与慢的张力。' },
    { id: 'p16', motif: 'creature', title: '飞羽、游鳞与跨界使者', question: '能穿行水陆空三界的生灵，常被图像传统赋予「信使」角色。留意图版中连接上下空间的视觉线索。' },
    { id: 'p17', motif: 'geometry', title: '中心与四方的方位意识', question: '罗盘、坛城与八宫皆以确立中心为始。今日面对纷繁事务，哪一个坐标最值得先被标定？' },
    { id: 'p18', motif: 'vessel', title: '明镜与灯火的观照意味', question: '古籍常以镜喻心、以灯喻识，重在「映照」而非「干预」。以平静的好奇心审视今日抽得的图版。' },
  ];

  const SPREAD_ROLES = [
    { key: 'past', label: '过去 · 溯源', hint: '既已沉淀的脉络与起点' },
    { key: 'present', label: '现在 · 观照', hint: '当下显影的核心意象' },
    { key: 'future', label: '未来 · 延展', hint: '值得留意的演变方向' },
  ];

  function hashKey(text, salt) {
    if (root.MysticaPrng && typeof root.MysticaPrng.hashKey === 'function') {
      return root.MysticaPrng.hashKey(text, salt);
    }
    let seed = 0;
    const add = salt | 0;
    for (const ch of String(text)) {
      seed = (Math.imul(seed ^ ch.charCodeAt(0), 131) + add) >>> 0;
    }
    return seed || 1;
  }

  function rngFrom(seed) {
    if (root.MysticaPrng && typeof root.MysticaPrng.rngFrom === 'function') {
      return root.MysticaPrng.rngFrom(seed);
    }
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function formatCatNo(index) {
    return 'CAT.' + String(index + 1).padStart(3, '0');
  }

  function extractMotifs(card) {
    const text = [
      card.name_cn,
      card.system,
      card.element,
      card.planet,
      card.metal,
      card.meaning,
      card.flavor,
    ].filter(Boolean).join(' ');
    const found = [];
    for (const def of MOTIF_DEFS) {
      if (def.re.test(text)) found.push(def.id);
    }
    if (!found.length) {
      found.push(String(card.glyph || '').startsWith('svg:') ? 'geometry' : 'script');
    }
    return found.slice(0, 4);
  }

  function motifLabel(id) {
    return (MOTIF_BY_ID[id] && MOTIF_BY_ID[id].label) || id;
  }

  function getDailyPrompt(dateKey) {
    const key = String(dateKey || '2026-01-01');
    const idx = hashKey('daily-prompt:' + key, 17) % DAILY_PROMPTS.length;
    const p = DAILY_PROMPTS[idx];
    return { ...p, date: key, motifLabel: motifLabel(p.motif) };
  }

  function hasValue(v) {
    return typeof v === 'string' && v.trim() !== '' && v.trim() !== '—';
  }

  function buildCatalog(cards) {
    const list = Array.isArray(cards) ? cards : [];
    const entries = [];
    const byId = new Map();
    const traditionCounts = new Map();
    const motifCounts = new Map();
    const elementCounts = new Map();
    const systemCounts = new Map();

    list.forEach((card, i) => {
      const catNo = formatCatNo(i);
      const motifs = extractMotifs(card);
      const motifLabels = motifs.map(motifLabel);
      const searchText = [
        catNo,
        card.id,
        card.name_cn,
        card.name_orig,
        card.tradition,
        card.system,
        card.era,
        card.element,
        card.planet,
        card.metal,
        card.color,
        card.direction,
        card.meaning,
        card.flavor,
        card.source,
        motifLabels.join(' '),
      ].filter(Boolean).join(' ').toLowerCase();

      const entry = {
        ...card,
        index: i,
        catNo,
        motifs,
        motifLabels,
        searchText,
      };
      entries.push(entry);
      byId.set(entry.id, entry);

      traditionCounts.set(entry.tradition, (traditionCounts.get(entry.tradition) || 0) + 1);
      systemCounts.set(entry.system, (systemCounts.get(entry.system) || 0) + 1);
      if (hasValue(entry.element)) {
        elementCounts.set(entry.element, (elementCounts.get(entry.element) || 0) + 1);
      }
      for (const m of motifs) {
        motifCounts.set(m, (motifCounts.get(m) || 0) + 1);
      }
    });

    const traditions = [...traditionCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([name, count]) => ({ name, count }));

    const motifs = MOTIF_DEFS
      .map(m => ({ id: m.id, label: m.label, count: motifCounts.get(m.id) || 0 }))
      .filter(m => m.count > 0)
      .sort((a, b) => b.count - a.count);

    const elements = [...elementCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([name, count]) => ({ name, count }));

    const systems = [...systemCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([name, count]) => ({ name, count }));

    function search(opts = {}) {
      const q = String(opts.query || '').trim().toLowerCase();
      const terms = q ? q.split(/\s+/).filter(Boolean) : [];
      const tradition = opts.tradition || '';
      const motif = opts.motif || '';
      const element = opts.element || '';
      const status = opts.status || 'all'; // 'all' | 'discovered' | 'clue' | 'bookmarked'
      const discovered = opts.discovered || {};
      const bookmarks = opts.bookmarks instanceof Set ? opts.bookmarks : new Set(opts.bookmarks || []);

      const out = [];
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        if (tradition && e.tradition !== tradition) continue;
        if (motif && !e.motifs.includes(motif)) continue;
        if (element && e.element !== element) continue;
        const isDisc = Boolean(discovered[e.id]);
        if (status === 'discovered' && !isDisc) continue;
        if (status === 'clue' && isDisc) continue;
        if (status === 'bookmarked' && !bookmarks.has(e.id)) continue;
        if (terms.length) {
          let ok = true;
          for (let t = 0; t < terms.length; t++) {
            if (!e.searchText.includes(terms[t])) { ok = false; break; }
          }
          if (!ok) continue;
        }
        out.push(e);
      }
      return out;
    }

    function getClue(id) {
      const e = byId.get(id);
      if (!e) return null;
      const hints = [];
      if (hasValue(e.element)) hints.push(`元素：${e.element}`);
      if (e.motifLabels.length) hints.push(`母题：${e.motifLabels.slice(0, 2).join(' · ')}`);
      if (hasValue(e.era)) hints.push(`时代：${e.era}`);
      return {
        id: e.id,
        catNo: e.catNo,
        tradition: e.tradition,
        system: e.system,
        hintLine: hints.join(' / '),
        motifs: e.motifLabels.slice(0, 2),
      };
    }

    function compare(idA, idB) {
      const a = byId.get(idA);
      const b = byId.get(idB);
      if (!a || !b) return null;

      const setB = new Set(b.motifs);
      const sharedMotifs = a.motifs.filter(m => setB.has(m)).map(m => ({ id: m, label: motifLabel(m) }));
      const onlyA = a.motifs.filter(m => !setB.has(m)).map(m => ({ id: m, label: motifLabel(m) }));
      const setA = new Set(a.motifs);
      const onlyB = b.motifs.filter(m => !setA.has(m)).map(m => ({ id: m, label: motifLabel(m) }));

      const sameTradition = a.tradition === b.tradition;
      const sameSystem = a.system === b.system;
      const sameElement = hasValue(a.element) && a.element === b.element;
      const sameColor = hasValue(a.color) && a.color === b.color;
      const samePlanet = hasValue(a.planet) && a.planet === b.planet;

      const rows = [
        { key: 'catNo', label: '馆藏编号', a: a.catNo, b: b.catNo, match: false },
        { key: 'tradition', label: '文化传统', a: a.tradition, b: b.tradition, match: sameTradition },
        { key: 'system', label: '所属体系', a: a.system, b: b.system, match: sameSystem },
        { key: 'era', label: '时代源流', a: a.era || '—', b: b.era || '—', match: hasValue(a.era) && a.era === b.era },
        { key: 'element', label: '元素归类', a: a.element || '—', b: b.element || '—', match: sameElement },
        { key: 'planet', label: '星体对应', a: a.planet || '—', b: b.planet || '—', match: samePlanet },
        { key: 'metal', label: '金属对应', a: a.metal || '—', b: b.metal || '—', match: hasValue(a.metal) && a.metal === b.metal },
        { key: 'color', label: '色彩象征', a: a.color || '—', b: b.color || '—', match: sameColor },
        { key: 'direction', label: '方位指向', a: a.direction || '—', b: b.direction || '—', match: hasValue(a.direction) && a.direction === b.direction },
        { key: 'source', label: '文献出处', a: a.source || '—', b: b.source || '—', match: hasValue(a.source) && a.source === b.source },
      ];

      const contrasts = [];
      if (!sameTradition) contrasts.push(`跨传统对照：${a.tradition} × ${b.tradition}`);
      else contrasts.push(`同传统并观：均属「${a.tradition}」`);
      if (!sameSystem) contrasts.push(`体系差异：${a.system} / ${b.system}`);
      if (hasValue(a.element) && hasValue(b.element) && a.element !== b.element) {
        contrasts.push(`元素张力：${a.element} 对照 ${b.element}`);
      }
      if (hasValue(a.era) && hasValue(b.era) && a.era !== b.era) {
        contrasts.push(`年代跨度：${a.era} 对照 ${b.era}`);
      }

      const sharedSummary = sharedMotifs.length
        ? `两版共享「${sharedMotifs.map(m => m.label).join('、')}」母题${sameElement ? `，且同归「${a.element}」元素` : ''}。`
        : (sameElement
          ? `两版虽无直接重叠母题，但在元素分类上同归「${a.element}」。`
          : '两版分属不同母题谱系，适合从构图、器物原型与文化语境作反向比照。');

      return {
        a,
        b,
        sameTradition,
        sameElement,
        sharedMotifs,
        onlyA,
        onlyB,
        contrasts,
        sharedSummary,
        rows,
      };
    }

    function pickCrossTraditionPair(rng, excludeIds = []) {
      const rand = typeof rng === 'function' ? rng : Math.random;
      if (entries.length < 2) return [entries[0] ? entries[0].id : null, null];
      const excl = new Set(excludeIds.filter(Boolean));

      // 先随机选第一张，再优先从不同传统且有共同母题的候选里选第二张
      let a = entries[Math.floor(rand() * entries.length)];
      for (let tries = 0; tries < 8 && excl.has(a.id); tries++) {
        a = entries[Math.floor(rand() * entries.length)];
      }
      const motifSet = new Set(a.motifs);
      const crossShared = entries.filter(e =>
        e.id !== a.id && e.tradition !== a.tradition && e.motifs.some(m => motifSet.has(m))
      );
      const poolB = crossShared.length
        ? crossShared
        : entries.filter(e => e.id !== a.id && e.tradition !== a.tradition);
      const finalPool = poolB.length ? poolB : entries.filter(e => e.id !== a.id);
      const b = finalPool[Math.floor(rand() * finalPool.length)];
      return [a.id, b.id];
    }

    /* 无稀有度、无保底的纯粹等概率静观抽取；优先兼顾探索感，但完全公平。 */
    function drawSingle(rng, opts = {}) {
      const rand = typeof rng === 'function' ? rng : Math.random;
      if (!entries.length) return null;
      const exclude = new Set(opts.exclude || []);
      const candidates = exclude.size && exclude.size < entries.length
        ? entries.filter(e => !exclude.has(e.id))
        : entries;
      return candidates[Math.floor(rand() * candidates.length)];
    }

    /* 三牌展阅（过去 / 现在 / 未来）：抽取 3 张互不相同的图版，尽量覆盖不同传统以增强比较视野。 */
    function drawSpread(rng) {
      const rand = typeof rng === 'function' ? rng : Math.random;
      const chosen = [];
      const usedIds = new Set();
      const usedTraditions = new Set();

      for (let i = 0; i < 3 && usedIds.size < entries.length; i++) {
        let pool = entries.filter(e => !usedIds.has(e.id) && !usedTraditions.has(e.tradition));
        if (!pool.length) pool = entries.filter(e => !usedIds.has(e.id));
        const pick = pool[Math.floor(rand() * pool.length)];
        usedIds.add(pick.id);
        usedTraditions.add(pick.tradition);
        chosen.push({ role: SPREAD_ROLES[i], card: pick });
      }
      return chosen;
    }

    function relatedByMotif(id, limit = 6) {
      const base = byId.get(id);
      if (!base) return [];
      const set = new Set(base.motifs);
      const scored = [];
      for (const e of entries) {
        if (e.id === id) continue;
        let overlap = 0;
        for (const m of e.motifs) if (set.has(m)) overlap++;
        if (!overlap) continue;
        // 跨传统同母题排前面，突出比较图像学视角
        const score = overlap * 10 + (e.tradition !== base.tradition ? 5 : 0) + (hasValue(base.element) && e.element === base.element ? 3 : 0);
        scored.push({ entry: e, score });
      }
      scored.sort((x, y) => y.score - x.score || x.entry.index - y.entry.index);
      return scored.slice(0, limit).map(x => x.entry);
    }

    return {
      size: entries.length,
      entries,
      byId,
      facets: { traditions, motifs, elements, systems },
      search,
      getClue,
      compare,
      pickCrossTraditionPair,
      drawSingle,
      drawSpread,
      relatedByMotif,
    };
  }

  return {
    MOTIF_DEFS,
    DAILY_PROMPTS,
    SPREAD_ROLES,
    motifLabel,
    formatCatNo,
    extractMotifs,
    getDailyPrompt,
    buildCatalog,
    rngFrom,
    hashKey,
  };
});
