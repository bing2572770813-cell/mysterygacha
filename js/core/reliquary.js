/* 静谧圣物匣 · 纯逻辑模块：无稀有度、无货币、无保底。
   提供静室单抽、三牌占阵（过去 / 现在 / 未来）、线索笺生成、传统分册与克制的比较符号学映照。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaReliquary = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SPREAD_POSITIONS = [
    { key: 'past', label: '过去', en: 'Past', prompt: '回望先前的脉络与积淀' },
    { key: 'present', label: '现在', en: 'Present', prompt: '观照当下的结构与重心' },
    { key: 'future', label: '未来', en: 'Future', prompt: '延展将至的倾向与余韵' },
  ];

  function formatCatalogNo(index) {
    const n = Math.max(1, (index | 0) + 1);
    return 'No. ' + String(n).padStart(3, '0');
  }

  /* 建立 800 枚藏品的编目索引与按传统分组目录 */
  function buildCatalog(cards) {
    const list = Array.isArray(cards) ? cards : [];
    const indexById = new Map();
    const byTradition = new Map();
    for (let i = 0; i < list.length; i++) {
      const card = list[i];
      indexById.set(card.id, i);
      const trad = card.tradition || '跨传统';
      if (!byTradition.has(trad)) byTradition.set(trad, []);
      byTradition.get(trad).push(card);
    }
    const traditions = [...byTradition.entries()]
      .map(([name, items]) => ({ name, count: items.length, ids: items.map(c => c.id) }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
    return {
      total: list.length,
      indexById,
      byTradition,
      traditions,
      catalogNo: id => {
        const idx = indexById.get(id);
        return idx === undefined ? 'No. 000' : formatCatalogNo(idx);
      },
    };
  }

  /* 均匀静室抽签：无任何稀有度权重或保底，可选排除刚刚抽到的同一张以保持观照流动感 */
  function drawSingle(cards, { rng = Math.random, excludeId = null } = {}) {
    const list = Array.isArray(cards) ? cards : [];
    if (!list.length) return null;
    if (list.length === 1) return list[0];
    const pool = excludeId ? list.filter(c => c.id !== excludeId) : list;
    const target = pool.length ? pool : list;
    const idx = Math.floor(rng() * target.length);
    return target[Math.min(target.length - 1, Math.max(0, idx))];
  }

  /* 三牌占阵：不放回均匀抽取 3 枚互异藏品 */
  function drawSpread(cards, { rng = Math.random, count = 3 } = {}) {
    const list = Array.isArray(cards) ? cards : [];
    const k = Math.min(count, list.length);
    const chosen = [];
    const used = new Set();
    let guard = 0;
    while (chosen.length < k && guard < k * 40 + 100) {
      guard++;
      const idx = Math.floor(rng() * list.length);
      const card = list[Math.min(list.length - 1, Math.max(0, idx))];
      if (card && !used.has(card.id)) {
        used.add(card.id);
        chosen.push(card);
      }
    }
    if (chosen.length < k) {
      for (const card of list) {
        if (!used.has(card.id)) {
          used.add(card.id);
          chosen.push(card);
          if (chosen.length >= k) break;
        }
      }
    }
    return chosen;
  }

  function cleanMeta(val) {
    const s = String(val ?? '').trim();
    return s && s !== '—' && s !== '-' ? s : '';
  }

  /* 为尚未遇见的藏品生成不剧透图版与名称的档案线索笺 */
  function clueForCard(card, catalogIndex = 0) {
    if (!card) return null;
    const no = formatCatalogNo(catalogIndex);
    const tradition = cleanMeta(card.tradition) || '跨传统';
    const system = cleanMeta(card.system);
    const era = cleanMeta(card.era);
    const element = cleanMeta(card.element);
    const color = cleanMeta(card.color);
    const metal = cleanMeta(card.metal);
    const direction = cleanMeta(card.direction);

    const motifParts = [];
    if (system) motifParts.push(system);
    if (era) motifParts.push(era);
    if (element) motifParts.push(`元素·${element}`);
    else if (color) motifParts.push(`色相·${color}`);
    else if (metal) motifParts.push(`金石·${metal}`);
    else if (direction) motifParts.push(`方位·${direction}`);

    const hintLine = motifParts.length
      ? motifParts.join(' · ')
      : `${tradition}典藏条目`;

    return {
      id: card.id,
      catalogNo: no,
      tradition,
      system,
      era,
      motif: element || color || metal || direction || '',
      hintLine,
    };
  }

  /* 三牌结构映照：严格保持博物馆比较符号学与静观反思口吻，不作任何超自然断言或吉凶预言 */
  function synthesizeSpread(cards) {
    if (!Array.isArray(cards) || cards.length !== 3) return null;
    const [past, present, future] = cards;
    const traditions = [...new Set(cards.map(c => cleanMeta(c.tradition)).filter(Boolean))];
    const eras = [...new Set(cards.map(c => cleanMeta(c.era)).filter(Boolean))];
    const elements = [...new Set(cards.map(c => cleanMeta(c.element)).filter(Boolean))];

    const traditionNote = traditions.length === 1
      ? `三枚图版同出于「${traditions[0]}」脉络，呈现同一文化体系内部不同符号意象的对照。`
      : `三枚图版跨越 ${traditions.join('、')} ${traditions.length} 个传统，在比较符号学视野下形成跨地域的意象并置。`;

    const elementNote = elements.length === 0
      ? '此组图版偏重典籍与器物铭文结构，未拘泥于单一自然元素归类。'
      : elements.length === 1
        ? `三者在传统归类中皆与「${elements[0]}」相涉，构成连续而集中的象征基调。`
        : `在传统对应谱系中依次浮现「${elements.join(' → ')}」等要素，可借此观察张力与转折。`;

    const eraNote = eras.length
      ? `文献与铭文年代覆盖 ${eras.join(' / ')}。`
      : '';

    const reflection = `静观路径：由「${past.name_cn}」（过去）所代表的起点与背景，过渡至「${present.name_cn}」（现在）所呈现的核心议题，再延展向「${future.name_cn}」（未来）所提示的开放余韵。`;

    const disclaimer = '注：以上仅据三枚历史符号的文献出处与比较图像学特征作结构化映照，供静思与文化欣赏之用，不构成任何超自然功效或运势断言。';

    return {
      traditions,
      eras,
      elements,
      traditionNote,
      elementNote,
      eraNote,
      reflection,
      disclaimer,
    };
  }

  return {
    SPREAD_POSITIONS,
    formatCatalogNo,
    buildCatalog,
    drawSingle,
    drawSpread,
    clueForCard,
    synthesizeSpread,
  };
});
