/* 奖杯纯逻辑：条件表 + 判定。stats 由上层算好传进来。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MysticaTrophy = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // need(stat) 返回当前值与目标的比较结果；stat 取 stats 里同名字段
  const TROPHIES = [
    {
      id: 'first',
      name: '第一张',
      desc: '抽出你的第一张符号卡',
      stat: 'pulls',
      need: 1,
      reward: 30,
    },
    { id: 'ten', name: '十连的人', desc: '累计抽 10 次', stat: 'pulls', need: 10, reward: 60 },
    {
      id: 'hundred',
      name: '档案馆常客',
      desc: '累计抽 100 次',
      stat: 'pulls',
      need: 100,
      reward: 200,
    },
    {
      id: 'pulls500',
      name: '百包之后',
      desc: '累计抽 500 次',
      stat: 'pulls',
      need: 500,
      reward: 400,
    },
    {
      id: 'pulls1500',
      name: '千抽秘仪',
      desc: '累计抽 1500 次',
      stat: 'pulls',
      need: 1500,
      reward: 700,
    },
    {
      id: 'pulls3000',
      name: '无尽解封',
      desc: '累计抽 3000 次',
      stat: 'pulls',
      need: 3000,
      reward: 1000,
    },
    {
      id: 'collect10',
      name: '初具规模',
      desc: '图鉴收录 10 张',
      stat: 'unique',
      need: 10,
      reward: 60,
    },
    {
      id: 'collect40',
      name: '半个柜子',
      desc: '图鉴收录 40 张',
      stat: 'unique',
      need: 40,
      reward: 160,
    },
    {
      id: 'collect80',
      name: '通览者',
      desc: '图鉴收录 80 张',
      stat: 'unique',
      need: 80,
      reward: 320,
    },
    {
      id: 'collect200',
      name: '典藏室',
      desc: '图鉴收录 200 张',
      stat: 'unique',
      need: 200,
      reward: 500,
    },
    {
      id: 'collect400',
      name: '半壁符号',
      desc: '图鉴收录 400 张',
      stat: 'unique',
      need: 400,
      reward: 800,
    },
    {
      id: 'collect600',
      name: '大典编纂者',
      desc: '图鉴收录 600 张',
      stat: 'unique',
      need: 600,
      reward: 1200,
    },
    {
      id: 'collect800',
      name: '全图鉴',
      desc: '图鉴收录全部 800 张',
      stat: 'unique',
      need: 800,
      reward: 2000,
    },
    { id: 'ur1', name: '至臻', desc: '抽到第一张 UR', stat: 'ur', need: 1, reward: 120 },
    { id: 'ur3', name: '三至高', desc: '抽到 3 张 UR', stat: 'ur', need: 3, reward: 300 },
    { id: 'ur10', name: '十曜齐辉', desc: '抽到 10 张 UR', stat: 'ur', need: 10, reward: 600 },
    { id: 'ur28', name: '全至臻', desc: '收齐全部 28 张 UR', stat: 'ur', need: 28, reward: 1500 },
    { id: 'set1', name: '成套', desc: '集齐任意一套', stat: 'setsDone', need: 1, reward: 200 },
    { id: 'set3', name: '体系学者', desc: '集齐三套', stat: 'setsDone', need: 3, reward: 500 },
    { id: 'set7', name: '七脉贯通', desc: '集齐七套', stat: 'setsDone', need: 7, reward: 800 },
    { id: 'set14', name: '万象宗师', desc: '集齐十四套', stat: 'setsDone', need: 14, reward: 1200 },
    {
      id: 'set21',
      name: '全套归位',
      desc: '集齐全部二十一套',
      stat: 'setsDone',
      need: 21,
      reward: 2000,
    },
    { id: 'synth1', name: '第一次转化', desc: '完成一次合成', stat: 'synths', need: 1, reward: 80 },
    { id: 'synth5', name: '作坊主', desc: '完成五次合成', stat: 'synths', need: 5, reward: 240 },
    { id: 'level5', name: '五级祭坛', desc: '等级到达 5', stat: 'level', need: 5, reward: 100 },
    {
      id: 'level12',
      name: '十二级馆长',
      desc: '等级到达 12',
      stat: 'level',
      need: 12,
      reward: 300,
    },
    { id: 'level25', name: '秘典长老', desc: '等级到达 25', stat: 'level', need: 25, reward: 500 },
    {
      id: 'level40',
      name: '大档案馆主',
      desc: '等级到达 40',
      stat: 'level',
      need: 40,
      reward: 800,
    },
    {
      id: 'favorite',
      name: '偏爱',
      desc: '收藏任意一张卡',
      stat: 'favorites',
      need: 1,
      reward: 40,
    },
  ];

  /* 返回本次新达成（尚未在 achieved 里）的奖杯。 */
  function evaluate(stats, achieved, exclude) {
    const got = new Set(achieved);
    const skip = new Set(exclude || []);
    return TROPHIES.filter(
      t => !got.has(t.id) && !skip.has(t.id) && (stats[t.stat] || 0) >= t.need,
    );
  }

  function progress(trophy, stats) {
    const cur = stats[trophy.stat] || 0;
    return { cur: Math.min(cur, trophy.need), need: trophy.need, done: cur >= trophy.need };
  }

  return { TROPHIES, evaluate, progress };
});
