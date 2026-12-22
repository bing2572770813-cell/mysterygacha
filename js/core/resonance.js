/* 跨传统共鸣纯逻辑：基于符号属性与文献释义意象，在「其他传统」中确定性地检索 2–4 张关联图版。
   不碰 DOM，node 与浏览器共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaResonance = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EMPTY = new Set(['', '—', '-', '无', '不详']);

  /* 学术意象词表：按比较符号学母题归类，用于从释义与铭文中提取跨文化共鸣点 */
  const MOTIFS = [
    { key: 'solar', label: '太阳与光明', terms: ['太阳', '日光', '光明', '白昼', '日轮', '朝阳', '烈日', '耀', '光照'] },
    { key: 'lunar', label: '月相与夜', terms: ['月亮', '月相', '满月', '新月', '银月', '黑夜', '夜空', '月神', '晦朔'] },
    { key: 'serpent', label: '蛇与龙象', terms: ['蛇', '巨蛇', '衔尾', '毒蛇', '龙', '蛟', '蟠', '蟒'] },
    { key: 'tree', label: '世界树与生机', terms: ['生命树', '世界树', '圣树', '枝干', '树根', '森林', '枝叶', '林木', '桦', '橡'] },
    { key: 'ward', label: '守护与界域', terms: ['守护', '庇护', '护符', '防御', '屏障', '结界', '边界', '门扉', '门户', '镇'] },
    { key: 'underworld', label: '冥界与再生', terms: ['冥界', '死神', '死亡', '重生', '再生', '复活', '亡灵', '彼岸', '幽冥', '轮回'] },
    { key: 'wisdom', label: '智慧与律法', terms: ['智慧', '知识', '律法', '秩序', '真理', '理性', '公正', '正义', '审判', '契约'] },
    { key: 'fertility', label: '丰饶与大地', terms: ['丰饶', '丰收', '收获', '大地', '土地', '农耕', '谷物', '繁衍', '母性', '财富'] },
    { key: 'storm', label: '雷霆与风暴', terms: ['雷', '电', '风暴', '狂风', '冰雹', '疾风', '雷霆', '震'] },
    { key: 'water', label: '水流与渊海', terms: ['海洋', '流水', '泉水', '河流', '深渊', '雨水', '潮汐', '江海', '渡'] },
    { key: 'flame', label: '火焰与炼化', terms: ['火焰', '烈火', '锻造', '熔炉', '炼化', '净化', '蜕变', '转化', '灰烬', '炉'] },
    { key: 'cosmos', label: '星辰与穹宇', terms: ['星辰', '星座', '天体', '宇宙', '穹苍', '天界', '星宿', '北斗', '黄道', '天球'] },
    { key: 'balance', label: '平衡与对偶', terms: ['平衡', '阴阳', '二元', '对称', '调和', '中庸', '双生', '对立'] },
    { key: 'bird', label: '羽翼与飞禽', terms: ['鹰', '隼', '鸦', '渡鸦', '朱雀', '凤凰', '鸟', '羽翼', '翼', '飞翔'] },
    { key: 'cycle', label: '时间与循环', terms: ['循环', '周期', '历法', '节气', '四季', '时间', '岁时', '永恒', '回归'] },
    { key: 'healing', label: '疗愈与生命力', terms: ['疗愈', '医', '生命', '呼吸', '气息', '灵魂', '精气', '元气', '活力'] },
  ];

  /* 元素同源归并（如「风／生命」归入风，「五元素」单独匹配） */
  function normToken(v) {
    const s = String(v ?? '').trim();
    if (!s || EMPTY.has(s)) return '';
    return s;
  }

  function normElement(v) {
    const s = normToken(v);
    if (!s) return '';
    return s.split(/[／/、\s]+/)[0] || s;
  }

  function extractMotifs(card) {
    const text = `${card.name_cn || ''} ${card.meaning || ''} ${card.flavor || ''}`;
    const found = [];
    for (const m of MOTIFS) {
      for (const t of m.terms) {
        if (text.includes(t)) {
          found.push(m);
          break;
        }
      }
    }
    return found;
  }

  const PROFILE_CACHE = new WeakMap();
  function profileOf(card) {
    let p = PROFILE_CACHE.get(card);
    if (p) return p;
    const motifs = extractMotifs(card);
    p = {
      tradition: normToken(card.tradition),
      element: normElement(card.element),
      planet: normToken(card.planet),
      metal: normToken(card.metal),
      color: normToken(card.color),
      motifKeys: new Set(motifs.map(m => m.key)),
      motifs,
    };
    PROFILE_CACHE.set(card, p);
    return p;
  }

  function stableHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h;
  }

  function scorePair(src, srcP, cand, candP) {
    let score = 0;
    const reasons = [];

    if (srcP.planet && candP.planet && srcP.planet === candP.planet) {
      score += 5;
      reasons.push(`同应天象「${srcP.planet}」`);
    }
    if (srcP.element && candP.element && srcP.element === candP.element) {
      score += 4;
      reasons.push(`共鸣元素「${srcP.element}」`);
    }
    if (srcP.metal && candP.metal && srcP.metal === candP.metal) {
      score += 3;
      reasons.push(`同属材质「${srcP.metal}」`);
    }
    if (srcP.color && candP.color && srcP.color === candP.color) {
      score += 2;
      reasons.push(`色象相通「${srcP.color}」`);
    }

    const sharedMotifs = [];
    for (const m of srcP.motifs) {
      if (candP.motifKeys.has(m.key)) {
        score += 3.5;
        sharedMotifs.push(m.label);
      }
    }
    if (sharedMotifs.length) {
      reasons.push(`意象「${sharedMotifs.slice(0, 2).join(' · ')}」`);
    }

    // 若原卡在 related 中显式提及跨传统卡片，给予高权重
    if (Array.isArray(src.related) && src.related.includes(cand.id)) {
      score += 6;
      if (!reasons.length) reasons.push('文献互参条目');
    }

    return { score, reasons };
  }

  /**
   * 检索 2–4 张来自不同文化传统的共鸣图版。
   * @param {object} card 当前检视的图版对象
   * @param {Array<object>} catalog 全量图版数组
   * @param {{ limit?: number }} [opts]
   * @returns {Array<{ card: object, score: number, reason: string, reasons: string[] }>}
   */
  function findResonant(card, catalog, opts = {}) {
    if (!card || !Array.isArray(catalog) || !catalog.length) return [];
    const limit = Math.max(2, Math.min(4, Number(opts.limit) || 3));
    const srcP = profileOf(card);
    const scored = [];
    const fallback = [];

    for (const cand of catalog) {
      if (!cand || cand.id === card.id) continue;
      const candP = profileOf(cand);
      // 严格跨传统：必须来自不同文化传统
      if (candP.tradition && srcP.tradition && candP.tradition === srcP.tradition) continue;

      const { score, reasons } = scorePair(card, srcP, cand, candP);
      const tie = stableHash(card.id + '|' + cand.id);
      if (score > 0) {
        scored.push({ card: cand, score, reasons, tie, tradition: candP.tradition });
      } else {
        fallback.push({ card: cand, score: 0, reasons: ['比较符号学对照'], tie, tradition: candP.tradition });
      }
    }

    scored.sort((a, b) => (b.score - a.score) || (a.tie - b.tie) || a.card.id.localeCompare(b.card.id));

    const picked = [];
    const usedTraditions = new Set();

    // 第一轮：优先不同传统各取 1 张，最大化跨文化视野
    for (const item of scored) {
      if (picked.length >= limit) break;
      if (item.tradition && usedTraditions.has(item.tradition)) continue;
      picked.push(item);
      if (item.tradition) usedTraditions.add(item.tradition);
    }

    // 第二轮：若不足 limit，放宽同传统限制补足高分项
    if (picked.length < limit) {
      const pickedIds = new Set(picked.map(x => x.card.id));
      for (const item of scored) {
        if (picked.length >= limit) break;
        if (pickedIds.has(item.card.id)) continue;
        picked.push(item);
        pickedIds.add(item.card.id);
      }
    }

    // 兜底：若极少数冷门条目无直接词法重叠，按稳定哈希补足至少 2 张跨传统对照
    if (picked.length < 2 && fallback.length) {
      fallback.sort((a, b) => (a.tie - b.tie) || a.card.id.localeCompare(b.card.id));
      const pickedIds = new Set(picked.map(x => x.card.id));
      for (const item of fallback) {
        if (picked.length >= 2) break;
        if (pickedIds.has(item.card.id)) continue;
        if (item.tradition && usedTraditions.has(item.tradition)) continue;
        picked.push(item);
        pickedIds.add(item.card.id);
        if (item.tradition) usedTraditions.add(item.tradition);
      }
    }

    return picked.map(item => ({
      card: item.card,
      score: item.score,
      reasons: item.reasons,
      reason: item.reasons.slice(0, 2).join(' · '),
    }));
  }

  return { findResonant, extractMotifs, MOTIFS };
});
