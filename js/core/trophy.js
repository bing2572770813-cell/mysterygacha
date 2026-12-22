/* 奖杯纯逻辑：分阶条件表 + 判定 + 分类进度汇总。stats 由上层算好传进来。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaTrophy = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TIERS = Object.freeze({
    bronze: '铜阶',
    silver: '银阶',
    gold: '金阶',
    prism: '曜阶',
  });

  const CATEGORIES = Object.freeze({
    pulls: '解封历程',
    unique: '图鉴收录',
    ur: '至臻珍藏',
    setsDone: '体系成套',
    level: '祭坛等级',
    favorites: '偏爱收藏',
    synths: '工坊转化',
  });

  // need(stat) 返回当前值与目标的比较结果；stat 取 stats 里同名字段
  // 保留所有既有 id 与首条 first，确保旧存档 achieved 100% 兼容。
  const TROPHIES = [
    /* ── 解封历程（pulls） ── */
    {
      id: 'first',
      category: 'pulls',
      tier: 'bronze',
      name: '第一张',
      desc: '抽出你的第一张符号卡 · +30 星辰',
      stat: 'pulls',
      need: 1,
      reward: 30,
    },
    {
      id: 'ten',
      category: 'pulls',
      tier: 'bronze',
      name: '十连的人',
      desc: '累计抽 10 次 · +60 星辰',
      stat: 'pulls',
      need: 10,
      reward: 60,
    },
    {
      id: 'pulls50',
      category: 'pulls',
      tier: 'bronze',
      name: '常驻书案',
      desc: '累计抽 50 次 · +90 星辰',
      stat: 'pulls',
      need: 50,
      reward: 90,
    },
    {
      id: 'hundred',
      category: 'pulls',
      tier: 'silver',
      name: '档案馆常客',
      desc: '累计抽 100 次 · +160 星辰',
      stat: 'pulls',
      need: 100,
      reward: 160,
    },
    {
      id: 'pulls250',
      category: 'pulls',
      tier: 'silver',
      name: '卷帙日增',
      desc: '累计抽 250 次 · +220 星辰',
      stat: 'pulls',
      need: 250,
      reward: 220,
    },
    {
      id: 'pulls500',
      category: 'pulls',
      tier: 'gold',
      name: '百包之后',
      desc: '累计抽 500 次 · +360 星辰',
      stat: 'pulls',
      need: 500,
      reward: 360,
    },
    {
      id: 'pulls1500',
      category: 'pulls',
      tier: 'gold',
      name: '千抽秘仪',
      desc: '累计抽 1500 次 · +600 星辰',
      stat: 'pulls',
      need: 1500,
      reward: 600,
    },
    {
      id: 'pulls3000',
      category: 'pulls',
      tier: 'prism',
      name: '无尽解封',
      desc: '累计抽 3000 次 · +1000 星辰',
      stat: 'pulls',
      need: 3000,
      reward: 1000,
    },

    /* ── 图鉴收录（unique） ── */
    {
      id: 'collect10',
      category: 'unique',
      tier: 'bronze',
      name: '初具规模',
      desc: '图鉴收录 10 张 · +50 星辰',
      stat: 'unique',
      need: 10,
      reward: 50,
    },
    {
      id: 'collect20',
      category: 'unique',
      tier: 'bronze',
      name: '启封索引',
      desc: '图鉴收录 20 张 · +75 星辰',
      stat: 'unique',
      need: 20,
      reward: 75,
    },
    {
      id: 'collect40',
      category: 'unique',
      tier: 'bronze',
      name: '半个柜子',
      desc: '图鉴收录 40 张 · +140 星辰',
      stat: 'unique',
      need: 40,
      reward: 140,
    },
    {
      id: 'collect80',
      category: 'unique',
      tier: 'silver',
      name: '通览者',
      desc: '图鉴收录 80 张 · +240 星辰',
      stat: 'unique',
      need: 80,
      reward: 240,
    },
    {
      id: 'collect120',
      category: 'unique',
      tier: 'silver',
      name: '百符目录',
      desc: '图鉴收录 120 张 · +280 星辰',
      stat: 'unique',
      need: 120,
      reward: 280,
    },
    {
      id: 'collect200',
      category: 'unique',
      tier: 'silver',
      name: '典藏室',
      desc: '图鉴收录 200 张 · +420 星辰',
      stat: 'unique',
      need: 200,
      reward: 420,
    },
    {
      id: 'collect400',
      category: 'unique',
      tier: 'gold',
      name: '半壁符号',
      desc: '图鉴收录 400 张 · +720 星辰',
      stat: 'unique',
      need: 400,
      reward: 720,
    },
    {
      id: 'collect600',
      category: 'unique',
      tier: 'gold',
      name: '大典编纂者',
      desc: '图鉴收录 600 张 · +1100 星辰',
      stat: 'unique',
      need: 600,
      reward: 1100,
    },
    {
      id: 'collect800',
      category: 'unique',
      tier: 'prism',
      name: '全图鉴',
      desc: '图鉴收录全部 800 张 · +2000 星辰',
      stat: 'unique',
      need: 800,
      reward: 2000,
    },

    /* ── 至臻珍藏（ur） ── */
    {
      id: 'ur1',
      category: 'ur',
      tier: 'bronze',
      name: '至臻',
      desc: '抽到第一张 UR · +120 星辰',
      stat: 'ur',
      need: 1,
      reward: 120,
    },
    {
      id: 'ur3',
      category: 'ur',
      tier: 'silver',
      name: '三至高',
      desc: '收录 3 张 UR · +220 星辰',
      stat: 'ur',
      need: 3,
      reward: 220,
    },
    {
      id: 'ur6',
      category: 'ur',
      tier: 'silver',
      name: '六星拱辰',
      desc: '收录 6 张 UR · +320 星辰',
      stat: 'ur',
      need: 6,
      reward: 320,
    },
    {
      id: 'ur10',
      category: 'ur',
      tier: 'gold',
      name: '十曜齐辉',
      desc: '收录 10 张 UR · +480 星辰',
      stat: 'ur',
      need: 10,
      reward: 480,
    },
    {
      id: 'ur18',
      category: 'ur',
      tier: 'gold',
      name: '穹顶星图',
      desc: '收录 18 张 UR · +700 星辰',
      stat: 'ur',
      need: 18,
      reward: 700,
    },
    {
      id: 'ur28',
      category: 'ur',
      tier: 'prism',
      name: '全至臻',
      desc: '收齐全部 28 张 UR · +1200 星辰',
      stat: 'ur',
      need: 28,
      reward: 1200,
    },

    /* ── 体系成套（setsDone） ── */
    {
      id: 'set1',
      category: 'setsDone',
      tier: 'bronze',
      name: '成套',
      desc: '集齐任意 1 套体系 · +150 星辰',
      stat: 'setsDone',
      need: 1,
      reward: 150,
    },
    {
      id: 'set2',
      category: 'setsDone',
      tier: 'bronze',
      name: '双脉初成',
      desc: '集齐任意 2 套体系 · +200 星辰',
      stat: 'setsDone',
      need: 2,
      reward: 200,
    },
    {
      id: 'set3',
      category: 'setsDone',
      tier: 'silver',
      name: '体系学者',
      desc: '集齐 3 套体系 · +320 星辰',
      stat: 'setsDone',
      need: 3,
      reward: 320,
    },
    {
      id: 'set5',
      category: 'setsDone',
      tier: 'silver',
      name: '五卷兼修',
      desc: '集齐 5 套体系 · +440 星辰',
      stat: 'setsDone',
      need: 5,
      reward: 440,
    },
    {
      id: 'set7',
      category: 'setsDone',
      tier: 'gold',
      name: '七脉贯通',
      desc: '集齐 7 套体系 · +600 星辰',
      stat: 'setsDone',
      need: 7,
      reward: 600,
    },
    {
      id: 'set10',
      category: 'setsDone',
      tier: 'gold',
      name: '十典通晓',
      desc: '集齐 10 套体系 · +750 星辰',
      stat: 'setsDone',
      need: 10,
      reward: 750,
    },
    {
      id: 'set14',
      category: 'setsDone',
      tier: 'gold',
      name: '万象宗师',
      desc: '集齐 14 套体系 · +950 星辰',
      stat: 'setsDone',
      need: 14,
      reward: 950,
    },
    {
      id: 'set21',
      category: 'setsDone',
      tier: 'prism',
      name: '全套归位',
      desc: '集齐全部 21 套体系 · +1600 星辰',
      stat: 'setsDone',
      need: 21,
      reward: 1600,
    },

    /* ── 历史兼容（由 OFF_TROPHIES 过滤） ── */
    {
      id: 'synth1',
      category: 'synths',
      tier: 'bronze',
      name: '第一次转化',
      desc: '完成一次合成 · +80 星辰',
      stat: 'synths',
      need: 1,
      reward: 80,
    },
    {
      id: 'synth5',
      category: 'synths',
      tier: 'silver',
      name: '作坊主',
      desc: '完成五次合成 · +240 星辰',
      stat: 'synths',
      need: 5,
      reward: 240,
    },

    /* ── 祭坛等级（level） ── */
    {
      id: 'level3',
      category: 'level',
      tier: 'bronze',
      name: '初阶司仪',
      desc: '等级到达 3 级 · +50 星辰',
      stat: 'level',
      need: 3,
      reward: 50,
    },
    {
      id: 'level5',
      category: 'level',
      tier: 'bronze',
      name: '五级祭坛',
      desc: '等级到达 5 级 · +90 星辰',
      stat: 'level',
      need: 5,
      reward: 90,
    },
    {
      id: 'level8',
      category: 'level',
      tier: 'silver',
      name: '八级典藏官',
      desc: '等级到达 8 级 · +150 星辰',
      stat: 'level',
      need: 8,
      reward: 150,
    },
    {
      id: 'level12',
      category: 'level',
      tier: 'silver',
      name: '十二级馆长',
      desc: '等级到达 12 级 · +240 星辰',
      stat: 'level',
      need: 12,
      reward: 240,
    },
    {
      id: 'level18',
      category: 'level',
      tier: 'gold',
      name: '秘仪司书',
      desc: '等级到达 18 级 · +320 星辰',
      stat: 'level',
      need: 18,
      reward: 320,
    },
    {
      id: 'level25',
      category: 'level',
      tier: 'gold',
      name: '秘典长老',
      desc: '等级到达 25 级 · +450 星辰',
      stat: 'level',
      need: 25,
      reward: 450,
    },
    {
      id: 'level40',
      category: 'level',
      tier: 'prism',
      name: '大档案馆主',
      desc: '等级到达 40 级 · +700 星辰',
      stat: 'level',
      need: 40,
      reward: 700,
    },

    /* ── 偏爱收藏（favorites） ── */
    {
      id: 'favorite',
      category: 'favorites',
      tier: 'bronze',
      name: '偏爱',
      desc: '收藏任意 1 张卡 · +40 星辰',
      stat: 'favorites',
      need: 1,
      reward: 40,
    },
    {
      id: 'fav5',
      category: 'favorites',
      tier: 'bronze',
      name: '案头五签',
      desc: '收藏 5 张卡 · +60 星辰',
      stat: 'favorites',
      need: 5,
      reward: 60,
    },
    {
      id: 'fav15',
      category: 'favorites',
      tier: 'silver',
      name: '私人藏书票',
      desc: '收藏 15 张卡 · +120 星辰',
      stat: 'favorites',
      need: 15,
      reward: 120,
    },
  ];

  /* 返回本次新达成（尚未在 achieved 里）的奖杯。 */
  function evaluate(stats, achieved, exclude) {
    const got = new Set(achieved || []);
    const skip = new Set(exclude || []);
    const st = stats || {};
    return TROPHIES.filter(t => !got.has(t.id) && !skip.has(t.id) && (st[t.stat] || 0) >= t.need);
  }

  function progress(trophy, stats) {
    const cur = (stats && stats[trophy.stat]) || 0;
    return { cur: Math.min(cur, trophy.need), need: trophy.need, done: cur >= trophy.need };
  }

  /* 查找某一统计项下尚未达成的下一个奖杯，供进度页展示下一阶段目标。 */
  function nextInCategory(stat, curValue, achieved, exclude) {
    const got = new Set(achieved || []);
    const skip = new Set(exclude || []);
    const val = Number(curValue) || 0;
    return (
      TROPHIES.filter(t => t.stat === stat && !skip.has(t.id) && !got.has(t.id))
        .sort((a, b) => a.need - b.need)
        .find(t => t.need > val || !got.has(t.id)) || null
    );
  }

  function summary(achieved, exclude) {
    const got = new Set(achieved || []);
    const skip = new Set(exclude || []);
    const active = TROPHIES.filter(t => !skip.has(t.id));
    let earned = 0;
    let rewardEarned = 0;
    let rewardTotal = 0;
    for (const t of active) {
      rewardTotal += t.reward;
      if (got.has(t.id)) {
        earned += 1;
        rewardEarned += t.reward;
      }
    }
    return { earned, total: active.length, rewardEarned, rewardTotal };
  }

  return { TROPHIES, TIERS, CATEGORIES, evaluate, progress, nextInCategory, summary };
});
