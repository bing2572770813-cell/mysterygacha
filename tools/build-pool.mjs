// 把 tools/src/*.json 编译成 data/cards.json（卡池 + 套装 + 配方 + 卡包）
// 用法：node tools/build-pool.mjs
import { readFileSync } from 'node:fs';
import { fromRoot, readJSON, writeJSON } from './lib/common.mjs';

const read = (p) => readJSON(fromRoot(p));

const runes = read('tools/src/runes.json');
const hexagrams = read('tools/src/hexagrams.json');
const mt = read('tools/src/metals-tarot.json');
const egypt = read('tools/src/egypt.json');
const taoist = read('tools/src/taoist.json');
const kabbalah = read('tools/src/kabbalah.json');
const india = read('tools/src/india.json');
const goetia = read('tools/src/goetia.json');
const alchemy = read('tools/src/alchemy.json');
const norse = read('tools/src/norse.json');
const ogam = read('tools/src/ogam.json');
const mesopotamia = read('tools/src/mesopotamia.json');
const mesoamerica = read('tools/src/mesoamerica.json');
const eastasia = read('tools/src/eastasia.json');
const tarotMinor = read('tools/src/tarot-minor.json');
const slavic = read('tools/src/slavic.json');
const africa = read('tools/src/africa.json');
const celtic = read('tools/src/celtic.json');
const polynesia = read('tools/src/polynesia.json');
const inuit = read('tools/src/inuit.json');
const seed = read('tools/src/seed-cards.json'); // 早期样卡（炼金三原质、埃及、印度等），已随仓库内置

// 京房八宫：卦名 → 宫（用于推五行与方位）
const PALACE = {
  乾: ['乾', '姤', '遁', '否', '观', '剥', '晋', '大有'],
  兑: ['兑', '困', '萃', '咸', '蹇', '谦', '小过', '归妹'],
  离: ['离', '旅', '鼎', '未济', '蒙', '涣', '讼', '同人'],
  震: ['震', '豫', '解', '恒', '升', '井', '大过', '随'],
  巽: ['巽', '小畜', '家人', '益', '无妄', '噬嗑', '颐', '蛊'],
  坎: ['坎', '节', '屯', '既济', '革', '丰', '明夷', '师'],
  艮: ['艮', '贲', '大畜', '损', '睽', '履', '中孚', '渐'],
  坤: ['坤', '复', '临', '泰', '大壮', '夬', '需', '比'],
};
const TRIGRAM = {
  乾: { el: '金', dir: '西北', co: '白', num: '4', pl: '金星' },
  兑: { el: '金', dir: '西', co: '白', num: '4', pl: '金星' },
  离: { el: '火', dir: '南', co: '赤', num: '2', pl: '火星' },
  震: { el: '木', dir: '东', co: '青', num: '3', pl: '木星' },
  巽: { el: '木', dir: '东南', co: '青', num: '3', pl: '木星' },
  坎: { el: '水', dir: '北', co: '黑', num: '1', pl: '水星' },
  艮: { el: '土', dir: '东北', co: '黄', num: '5', pl: '土星' },
  坤: { el: '土', dir: '西南', co: '黄', num: '5', pl: '土星' },
};
const palaceOf = Object.fromEntries(Object.entries(PALACE).flatMap(([p, list]) => list.map((n) => [n, p])));

const GLYPH_MAP = read('tools/src/glyph-map.json');
const SYSTEM_NOTES = read('tools/src/system-notes.json');
const MANUAL_CITE = read('tools/src/citations.json');
const applyGlyphMap = (list) => {
  for (const c of list) if (GLYPH_MAP[c.id]) c.glyph = GLYPH_MAP[c.id];
};
const cards = [];
const push = (c) => cards.push(c);

// 卢恩
for (const c of runes.cards) {
  push({
    id: c.id,
    glyph: c.g,
    name_cn: c.n,
    name_orig: c.o,
    tradition: runes.tradition,
    system: runes.system,
    era: runes.era,
    element: c.el || '—',
    planet: c.pl || '—',
    metal: c.me || '—',
    color: c.co || '—',
    number: c.num || '—',
    direction: c.di || '—',
    meaning: c.m,
    flavor: c.f,
    source: runes.source,
    rarity: c.r,
    rarity_basis: c.rb || `${runes.system} · 第 ${c.num} 字`,
    related: [],
    set: runes.set.id,
  });
}

// 通用来源：字段名较短，逐条展开成统一卡片
function pushSource(src) {
  for (const c of src.cards) {
    push({
      id: c.id,
      glyph: c.g,
      name_cn: c.n,
      name_orig: c.o || '—',
      tradition: src.tradition,
      system: c.sy || src.system,
      era: c.era || src.era,
      element: c.el || '—',
      planet: c.pl || '—',
      metal: c.me || '—',
      color: c.co || '—',
      number: c.num || '—',
      direction: c.di || '—',
      meaning: c.m,
      flavor: c.f,
      source: c.src || src.source,
      rarity: c.r,
      rarity_basis: c.rb || `${c.sy || src.system} · ${c.n}`,
      related: [],
      set: src.set.id,
    });
  }
}
pushSource(egypt);
pushSource(taoist);
pushSource(kabbalah);
pushSource(india);
pushSource(goetia);
pushSource(alchemy);
pushSource(norse);
pushSource(ogam);
pushSource(mesopotamia);
pushSource(mesoamerica);
pushSource(eastasia);
pushSource(tarotMinor);
pushSource(slavic);
pushSource(africa);
pushSource(celtic);
pushSource(polynesia);
pushSource(inuit);

// 六十四卦（字形按 King Wen 顺序对应 U+4DC0..U+4DFF）
hexagrams.cards.forEach((c, i) => {
  const palace = palaceOf[c.n];
  const t = TRIGRAM[palace] || { el: '—', dir: '—', co: '—', num: '—', pl: '—' };
  push({
    id: c.id,
    glyph: String.fromCodePoint(0x4dc0 + i),
    name_cn: c.n,
    name_orig: `第 ${i + 1} 卦`,
    tradition: hexagrams.tradition,
    system: hexagrams.system,
    era: hexagrams.era,
    element: t.el,
    planet: t.pl,
    metal: '—',
    color: t.co,
    number: String(i + 1),
    direction: t.dir,
    meaning: c.m,
    flavor: c.f,
    source: hexagrams.source,
    rarity: c.r,
    rarity_basis: c.rb || `${hexagrams.system} · ${palace}宫`,
    related: [],
    set: hexagrams.set.id,
  });
});

// 七金属
for (const c of mt.metals.cards) {
  push({
    id: c.id,
    glyph: c.g,
    name_cn: c.n,
    name_orig: c.o,
    tradition: mt.metals.tradition,
    system: mt.metals.system,
    era: mt.metals.era,
    element: c.el,
    planet: c.pl,
    metal: c.me,
    color: c.co,
    number: c.num,
    direction: c.di,
    meaning: c.m,
    flavor: c.f,
    source: mt.metals.source,
    rarity: c.r,
    rarity_basis: `${mt.metals.system} · ${c.pl}对应`,
    related: [],
    set: mt.metals.set.id,
  });
}

// 二十二大阿卡纳（无字形，走自绘符印）
for (const c of mt.tarot.cards) {
  push({
    id: c.id,
    glyph: `svg:${c.id}`,
    name_cn: c.n,
    name_orig: c.o,
    tradition: mt.tarot.tradition,
    system: mt.tarot.system,
    era: mt.tarot.era,
    element: c.el || '—',
    planet: c.pl || '—',
    metal: '—',
    color: c.co || '—',
    number: c.num,
    direction: '—',
    meaning: c.m,
    flavor: c.f,
    source: mt.tarot.source,
    rarity: c.r,
    rarity_basis: `${mt.tarot.system} · ${c.num} 号牌`,
    related: [],
    set: mt.tarot.set.id,
  });
}

// 早期样卡：保留未被上面覆盖的（炼金三原质、第五原质、埃及、印度、卡巴拉、所罗门、五芒星）
const taken = new Set(cards.map((c) => c.id));
const setName = (c) => {
  if (c.system.includes('三原质') || c.system === '四元素' || c.system === '贤者之石') return 'set-alchemy';
  if (c.system === '十质点') return 'set-kabbalah';
  if (c.system === '七十二柱') return 'set-goetia';
  if (c.system === '象形文字') return 'set-egypt';
  if (c.system === '种子字') return 'set-mantra';
  return 'set-misc';
};
const DROP = new Set(['yijing-qian', 'yijing-kun', 'kabbalah-tree', 'kabbalah-keter']); // 已被 gua-01/gua-02 取代
let skipped = 0;
for (const c of seed.cards) {
  if (taken.has(c.id) || DROP.has(c.id)) {
    skipped++;
    continue;
  }
  push({ ...c, set: setName(c), related: c.related || [] });
}

// 统一体系命名：早期样卡遗留的旧体系名并入现行体系
const SYSTEM_ALIAS = {
  象形文字: '埃及圣书体',
  种子字: '脉轮与种子字',
  三原质: '炼金工序',
  四元素: '炼金工序',
  贤者之石: '炼金工序',
  阴阳: '中国图式',
  护符: '跨传统护符',
};
for (const c of cards) if (SYSTEM_ALIAS[c.system]) c.system = SYSTEM_ALIAS[c.system];

// 套装简介（学术向一句话导读，约 35–45 字）
const SET_INTRO = {
  'set-runes': '2至8世纪日耳曼老弗萨克二十四符文，分三埃特刻于石木金器，兼作表音与占卜象征。',
  'set-hexagrams': '《周易》六十四卦由八卦重演而成，以阴阳爻象推演天道人事之变，分属京房八宫。',
  'set-metals': '古典至帕拉塞尔苏斯炼金传统，以日月五星配属金银汞铜铁锡铅七金属，贯通天体与物质。',
  'set-tarot': '15世纪意大利起源、1909年韦特版普及的七十八张塔罗牌，合二十二大与五十六小阿卡纳。',
  'set-alchemy': '自《翠玉录》至中世纪大工作传统，囊括十二炼金工序、三原质与贤者之石的嬗变象征。',
  'set-kabbalah': '源自《创造之书》与《光辉之书》，以十质点、二十二希伯来字母与四界构筑生命之树。',
  'set-goetia': '《所罗门的小钥匙》第一部《阿尔斯·哥耶提亚》所载七十二柱灵，各具阶位、司职与封印。',
  'set-egypt': '古埃及圣书体与《亡灵书》护符谱系，承载王权、重生、称心审判与宇宙秩序玛阿特。',
  'set-taoist': '《正统道藏》符箓法印与中华神谱，涵盖五雷镇宅、河洛八卦及三清玉皇诸科仪象征。',
  'set-norse': '《诗体埃达》与《散文埃达》勾勒的北欧宇宙志，以世界树贯通九界神祇、神器与末日宿命。',
  'set-ogham': '爱尔兰与不列颠早期碑铭所见欧甘二十树字母，分四组刻于石棱，中世纪抄本附以树木释义。',
  'set-mesopotamia': '苏美尔至巴比伦楔形文字泥板神谱，收录《埃努玛·埃利什》诸神、天文星盘与护佑巨兽。',
  'set-mesoamerica': '古典玛雅碑铭、《波波尔·乌》与阿兹特克历法神系，呈现羽蛇、太阳石与周期宇宙观。',
  'set-eastasia': '《古事记》神道诸神、日本阴阳道咒符与朝鲜巫俗器物，折射东亚本土祭祀与辟邪传统。',
  'set-slavic': '《往年纪事》与东斯拉夫民俗志所载古罗斯神系，以雷神佩伦、伏神韦莱斯与岁时灵物为核心。',
  'set-africa': '西非约鲁巴伊法占卜与加勒比伏都仪式传统，收录奥里沙、洛阿神灵与圣洁符绘维韦。',
  'set-celtic': '中世纪爱尔兰神话循环与威尔士《马比诺吉昂》神族谱系，交织达努神族、圣器与德鲁伊仪俗。',
  'set-polynesia': '毛利与夏威夷口传创世谱系，囊括天地诸神、半神毛伊、圣力玛纳与远洋纹饰仪礼。',
  'set-inuit': '北极圈因纽特与尤皮克口传神话志，围绕海兽主宰塞德娜、万物内灵、极光与石堆路标展开。',
  'set-mantra': '奥义书、往世书与印度密续传统，汇聚七脉轮、梵文种子字、诸尊法器与坛城宇宙图式。',
  'set-misc': '跨越单一文献脉络的经典几何与宇宙图式，收录宋代太极图说与古典毕达哥拉斯五芒星。',
};

// 套装
const sets = [
  runes.set,
  hexagrams.set,
  mt.metals.set,
  mt.tarot.set,
  { id: 'set-alchemy', name: '炼金术基础', reward: { stardust: 300, unlock: 'recipe-quintessence' } },
  { id: 'set-kabbalah', name: '卡巴拉质点', reward: { stardust: 200, unlock: null } },
  { id: 'set-goetia', name: '所罗门七十二柱', reward: { stardust: 200, unlock: null } },
  { id: 'set-egypt', name: '埃及圣书体', reward: { stardust: 500, unlock: 'recipe-weighing' } },
  { id: 'set-taoist', name: '道教与中华信仰', reward: { stardust: 600, unlock: 'recipe-thunder' } },
  { id: 'set-norse', name: '北欧九界', reward: { stardust: 400, unlock: null } },
  { id: 'set-ogham', name: '欧甘字母', reward: { stardust: 400, unlock: null } },
  { id: 'set-mesopotamia', name: '美索不达米亚', reward: { stardust: 500, unlock: null } },
  { id: 'set-mesoamerica', name: '中美洲', reward: { stardust: 500, unlock: null } },
  { id: 'set-eastasia', name: '东亚信仰', reward: { stardust: 500, unlock: null } },
  { id: 'set-slavic', name: '斯拉夫神话', reward: { stardust: 500, unlock: null } },
  { id: 'set-africa', name: '非洲与加勒比', reward: { stardust: 500, unlock: null } },
  { id: 'set-celtic', name: '凯尔特神话', reward: { stardust: 500, unlock: null } },
  { id: 'set-polynesia', name: '波利尼西亚', reward: { stardust: 500, unlock: null } },
  { id: 'set-inuit', name: '因纽特', reward: { stardust: 500, unlock: null } },
  { id: 'set-mantra', name: '印度与密教', reward: { stardust: 200, unlock: null } },
  { id: 'set-misc', name: '散见符号', reward: { stardust: 100, unlock: null } },
]
  .map((s) => {
    const ids = cards.filter((c) => c.set === s.id).map((c) => c.id);
    return { ...s, intro: SET_INTRO[s.id] || '', cards: ids, count: ids.length };
  })
  .filter((s) => s.count > 0);

// 配方
const recipes = [
  {
    id: 'recipe-quintessence',
    name: '三原质归一',
    inputs: ['alch-sulfur', 'alch-mercury', 'alch-salt'],
    output: 'alch-stone',
    cost: 0,
    desc: '硫、汞、盐合而为一，得第五原质。',
  },
  {
    id: 'recipe-taiji',
    name: '乾坤合德',
    inputs: ['gua-01', 'gua-02'],
    output: 'cn-taiji',
    cost: 0,
    desc: '纯阳与纯阴互抱，太极成图。',
  },
  {
    id: 'recipe-gold',
    name: '铅中生金',
    inputs: ['metal-lead', 'metal-quicksilver'],
    output: 'metal-gold',
    cost: 0,
    desc: '最卑下的金属，遇上穿行万物的灵。',
  },
  {
    id: 'recipe-world',
    name: '轮转之钥',
    inputs: ['tarot-10', 'tarot-19', 'tarot-18'],
    output: 'tarot-21',
    cost: 200,
    desc: '轮、日、月同时在场，花环才会合上。',
  },
  {
    id: 'recipe-weighing',
    name: '称心',
    inputs: ['egypt-maat-feather', 'egypt-heart'],
    output: 'egypt-scales',
    cost: 150,
    desc: '一根羽毛，一颗心，天平自有分晓。',
  },
  // —— 二级合成：产物可再作材料，形成链条 ——
  {
    id: 'recipe-gold-liquid',
    name: '金液',
    inputs: ['alch-stone', 'metal-gold'],
    output: 'alch-potable-gold',
    cost: 200,
    desc: '把金子溶成可以喝下去的东西，炼金术最古老的执念。',
  },
  {
    id: 'recipe-albedo',
    name: '白化',
    inputs: ['alch-raven', 'alch-solutio'],
    output: 'alch-white-eagle',
    cost: 120,
    desc: '黑到尽头，洗净之后才见白。',
  },
  {
    id: 'recipe-egg',
    name: '哲人蛋',
    inputs: ['alch-putrefactio', 'alch-congelatio'],
    output: 'alch-egg',
    cost: 150,
    desc: '腐坏与凝固同处一壳，胚变才开始。',
  },
  {
    id: 'recipe-caduceus',
    name: '双蛇合杖',
    inputs: ['alch-mercury', 'alch-sulfur'],
    output: 'alch-caduceus',
    cost: 150,
    desc: '硫与汞缠上同一根杖，对立开始调和。',
  },
  {
    id: 'recipe-stages',
    name: '四阶段流转',
    inputs: ['alch-calcinatio', 'alch-solutio', 'alch-distillatio'],
    output: 'alch-stages',
    cost: 200,
    desc: '烧、溶、蒸，一次完整的死与生。',
  },
  {
    id: 'recipe-aquaregia',
    name: '王水',
    inputs: ['alch-saltpeter', 'alch-alum'],
    output: 'alch-aqua-regia',
    cost: 140,
    desc: '只溶王的那种水，配方写在两个盐里。',
  },
  {
    id: 'recipe-einsof',
    name: '归于无限',
    inputs: ['kab-keter', 'kab-binah'],
    output: 'kab-ein-sof',
    cost: 300,
    desc: '最高的质点与理解相合，退回到「无终」。',
  },
  {
    id: 'recipe-adamkadmon',
    name: '原人成形',
    inputs: ['kab-tiferet', 'kab-yesod', 'kab-malkuth'],
    output: 'kab-adam-kadmon',
    cost: 250,
    desc: '美、基础、王国三者立住，人才有了形状。',
  },
  {
    id: 'recipe-pillars',
    name: '三柱鼎立',
    inputs: ['kab-chesed', 'kab-gevurah'],
    output: 'kab-pillars',
    cost: 180,
    desc: '慈悲与严厉各站一边，中柱自然出现。',
  },
  {
    id: 'recipe-shekhinah',
    name: '临在',
    inputs: ['kab-yesod', 'kab-malkuth'],
    output: 'kab-shekhinah',
    cost: 200,
    desc: '基础落进王国，神性于是有了住处。',
  },
  {
    id: 'recipe-heluo',
    name: '河洛成图',
    inputs: ['tao-hetu', 'tao-luoshu'],
    output: 'cn-taiji',
    cost: 250,
    desc: '数图相合，阴阳自转。',
  },
  {
    id: 'recipe-leiyin',
    name: '雷部合印',
    inputs: ['tao-wulei', 'tao-leizu'],
    output: 'tao-leizu-yin',
    cost: 160,
    desc: '符与符相验，雷部才发印。',
  },
  {
    id: 'recipe-huasha',
    name: '镜盘定煞',
    inputs: ['tao-bagua-jing', 'tao-luopan'],
    output: 'tao-huasha',
    cost: 140,
    desc: '先照见，再定向，煞才有处可化。',
  },
  {
    id: 'recipe-sanqing',
    name: '三清合符',
    inputs: ['tao-sanqing-yin', 'tao-yuhuang-yin'],
    output: 'tao-sanqing-fu',
    cost: 220,
    desc: '两印相合，才够格称「三清」。',
  },
  {
    id: 'recipe-weighing2',
    name: '称心（密仪）',
    inputs: ['egypt-anubis', 'egypt-maat-feather'],
    output: 'egypt-scales',
    cost: 220,
    desc: '由引路者执秤，羽毛才有对手。',
  },
  {
    id: 'recipe-yggdrasil',
    name: '世界树',
    inputs: ['rune-eihwaz', 'norse-urdarbrunnr'],
    output: 'norse-yggdrasil',
    cost: 300,
    desc: '紫杉立于命运之泉旁，九界由此贯通。',
  },
  {
    id: 'recipe-sun',
    name: '星月成日',
    inputs: ['tarot-17', 'tarot-18'],
    output: 'tarot-19',
    cost: 150,
    desc: '星星与月亮退场，太阳才出来。',
  },
  {
    id: 'recipe-judgement',
    name: '塔后审判',
    inputs: ['tarot-13', 'tarot-16'],
    output: 'tarot-20',
    cost: 200,
    desc: '先死后塌，号角才有意义。',
  },
  {
    id: 'recipe-amaterasu',
    name: '三神器归位',
    inputs: ['ea-yatakagami', 'ea-kusanagi', 'ea-yasakani'],
    output: 'ea-amaterasu',
    cost: 500,
    desc: '镜、剑、玉同处一室，她才肯出来。',
  },
  {
    id: 'recipe-astrolabe',
    name: '天象成板',
    inputs: ['mes-cuneiform', 'mes-tablet'],
    output: 'mes-astrolabe',
    cost: 180,
    desc: '字写在板上，天就有了档案。',
  },
  {
    id: 'recipe-quetzalcoatl',
    name: '羽蛇归来',
    inputs: ['meso-sunstone', 'meso-kukulkan'],
    output: 'meso-quetzalcoatl',
    cost: 250,
    desc: '历法与羽蛇相合，回来的那天才算数。',
  },
  {
    id: 'recipe-thor',
    name: '雷神整装',
    inputs: ['norse-mjolnir', 'norse-jarngreipr'],
    output: 'norse-thor',
    cost: 300,
    desc: '锤与手套齐了，他才握得住那一击。',
  },
  {
    id: 'recipe-ashe',
    name: '阿谢之言',
    inputs: ['afr-eshu', 'afr-ori'],
    output: 'afr-ashe',
    cost: 200,
    desc: '路口之神与个人的头商定，话才生效。',
  },
  {
    id: 'recipe-mandala',
    name: '坛城现前',
    inputs: ['india-vajra', 'india-dharma-wheel'],
    output: 'india-mandala',
    cost: 200,
    desc: '杵与轮同时在场，圆心才立得住。',
  },
  {
    id: 'recipe-thunder',
    name: '五雷合符',
    inputs: ['tao-wulei', 'tao-leizu-yin'],
    output: 'tao-leizu',
    cost: 150,
    desc: '符与印相合，雷部的文书才算办妥。',
  },
];

// ── 稀有度重排 ──
// 手工标注的稀有度只当「声望提示」，最终按系统轮转 + 配额生成金字塔，
// 避免某个体系一口气吃掉所有 UR，也避免 N 段没有卡可抽。
const RANK = { UR: 0, SSR: 1, SR: 2, R: 3, N: 4 };
const QUOTA = {
  SSR: Math.max(10, Math.round((cards.length + 1) * 0.12)),
  SR: Math.max(20, Math.round((cards.length + 1) * 0.24)),
  R: Math.max(30, Math.round((cards.length + 1) * 0.3)),
};

for (const c of cards) c.rarityHint = c.rarity;

// UR 上限：按体系轮流取「源数据标 UR」的卡，保证每套都有终点但不至于泛滥
const UR_CAP = Math.max(10, Math.round((cards.length + 1) * 0.035));
const urPool = new Map();
for (const c of cards) {
  if (c.rarity !== 'UR') continue;
  if (!urPool.has(c.system)) urPool.set(c.system, []);
  urPool.get(c.system).push(c);
}
const urKeep = new Set();
for (let round = 0; urKeep.size < UR_CAP; round++) {
  let moved = false;
  for (const list of urPool.values()) {
    if (round < list.length && urKeep.size < UR_CAP) {
      urKeep.add(list[round]);
      moved = true;
    }
  }
  if (!moved) break;
}
for (const c of cards) c.rarity = urKeep.has(c) ? 'UR' : 'SR';

const bySystem = new Map();
for (const c of cards) {
  if (c.rarity === 'UR') continue;
  if (!bySystem.has(c.system)) bySystem.set(c.system, []);
  bySystem.get(c.system).push(c);
}
for (const list of bySystem.values()) {
  list.sort((a, b) => RANK[a.rarityHint] - RANK[b.rarityHint] || a.id.localeCompare(b.id));
}
// 系统轮转：每一轮从每个体系各取一张，依次灌进 SSR → SR → R，剩下的给 N
const sysOrder = [...bySystem.keys()];
const queue = [];
for (let i = 0; ; i++) {
  let moved = false;
  for (const s of sysOrder) {
    const list = bySystem.get(s);
    if (i < list.length) {
      queue.push(list[i]);
      moved = true;
    }
  }
  if (!moved) break;
}
let cursor = 0;
for (const [tier, n] of Object.entries(QUOTA)) {
  for (let k = 0; k < n && cursor < queue.length; k++, cursor++) queue[cursor].rarity = tier;
}
for (; cursor < queue.length; cursor++) queue[cursor].rarity = 'N';
applyGlyphMap(cards);
// 结构化出处试点：七十二柱的灵号即文献序号，逐条可核对
function structuredCite(list) {
  const goetia = list.filter((c) => c.system === '七十二柱');
  goetia.forEach((c, i) => {
    c.cite = {
      work: 'Ars Goetia',
      part: '《所罗门的小钥匙》第一部',
      version: '17 世纪抄本',
      locator: `第 ${Number(c.number) || i + 1} 号灵`,
    };
    c.source = 'Ars Goetia（《所罗门的小钥匙》第一部，17 世纪抄本）；封印按文献描述自绘';
  });
}
structuredCite(cards);

// 编号即定位：适用于文献本身就有固定序号的成套体系
function numberedCite(list) {
  const RULES = {
    易经六十四卦: { work: '《周易》', part: '卦辞与象传', version: '通行本', loc: (c) => `第 ${Number(c.number)} 卦` },
    老弗萨克: {
      work: '原始日耳曼语构拟名与《古英语卢恩诗》',
      part: '24 符文同源对应（非 16 符文挪威/冰岛幼弗萨克诗）',
      version: '2–8 世纪铭文构拟；约 8–9 世纪古英语诗',
      loc: (c) => `第 ${Number(c.number)} 符文`,
    },
  };
  for (const c of list) {
    const r = RULES[c.system];
    if (!r) continue;
    c.cite = { work: r.work, part: r.part, version: r.version, locator: r.loc(c) };
  }
}
numberedCite(cards);
// 塔罗与欧甘：牌名即定位
function namedCite(list) {
  for (const c of list) {
    if (c.system === '塔罗大阿卡纳') {
      c.cite = {
        work: '马赛塔罗 · 韦特塔罗图像传统',
        part: '大阿卡纳',
        version: '15 世纪意大利起源；1909 年韦特版普及',
        locator: `第 ${Number(c.number)} 号「${c.name_orig}」`,
      };
    } else if (c.system === '塔罗小阿卡纳') {
      c.cite = {
        work: '马赛塔罗 · 韦特塔罗图像传统',
        part: '小阿卡纳',
        version: '15 世纪意大利起源；1909 年韦特版普及',
        locator: c.name_orig,
      };
    } else if (c.system === '欧甘字母') {
      c.cite = {
        work: '《欧甘字母表》（Auraicept na n-Éces）',
        part: 'aicme 字母组',
        version: '中世纪抄本传统',
        locator: `第 ${Number(c.number)} 字母「${c.name_orig}」`,
      };
    }
  }
}
namedCite(cards);
// 体系级结构化出处：覆盖其余 17 个体系，确保 800/800 张卡均有完整四段 cite（work/part/version/locator）
function systemCite(list) {
  const SYS_CITE = {
    七金属: {
      work: '炼金术七行星—金属对应传统',
      part: '行星与金属配属表',
      version: '古希腊至帕拉塞尔苏斯通行体系',
      loc: (c) => `${c.planet}—${c.metal}（${c.name_orig}）`,
    },
    埃及圣书体: {
      work: '加德纳圣书体符号表与《亡灵书》传统',
      part: '神圣象形与护符文献',
      version: 'Unicode Egyptian Hieroglyphs / 新王国阿尼纸草等抄本',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    道教符箓: {
      work: '《正统道藏》与道教神仙符箓谱系',
      part: (c) => (String(c.source || '').includes('搜神') ? '《三教源流搜神大全》《云笈七签》神谱' : '符箓与法印部'),
      version: '明《正统道藏》通行本',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    卡巴拉质点: {
      work: '《创造之书》（Sefer Yetzirah）与《光辉之书》（Zohar）',
      part: '十质点与生命之树体系',
      version: '中世纪希伯来抄本传统',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    脉轮与种子字: {
      work: '《曼都基亚奥义书》、往世书与印度密续文献',
      part: '印度诸神、脉轮与种子字（Bīja）传统',
      version: '4–12 世纪梵文文献传统',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    炼金工序: {
      work: '《翠玉录》与中世纪炼金工序文献',
      part: '大工作（Magnum Opus）工序与象征体系',
      version: '拉丁炼金抄本与帕拉塞尔苏斯学派',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    北欧九界: {
      work: '《诗体埃达》与《散文埃达》',
      part: '神话与宇宙志篇',
      version: 'Codex Regius（13 世纪）；Snorri Sturluson（13 世纪）',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    美索不达米亚: {
      work: '《埃努玛·埃利什》与《吉尔伽美什史诗》等楔形文字泥板',
      part: '两河神话与天文占卜泥板',
      version: '尼尼微亚述巴尼拔图书馆泥板传统',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    中美洲: {
      work: '《波波尔·乌》、玛雅抄本与阿兹特克历法文献',
      part: '古典玛雅碑铭与中美洲历法神谱',
      version: '古典期碑铭至 16 世纪《德累斯顿》《门多萨》等抄本',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    东亚信仰: {
      work: '《古事记》《日本书纪》与东亚神道阴阳文献',
      part: '神代卷、阴阳道与民俗信仰',
      version: '8 世纪成书系统及近世民俗记录',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    斯拉夫神话: {
      work: '《往年纪事》与东斯拉夫民俗志',
      part: '古罗斯神系与壮歌民俗传统',
      version: '12 世纪编年史与 19 世纪民族志采集',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    非洲与加勒比: {
      work: '约鲁巴 Ifá 占卜口传与 Vodun 仪式传统',
      part: '奥里沙（Orisha）与洛阿（Loa）谱系',
      version: '口传传统，19–20 世纪民族志著录',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    凯尔特神话: {
      work: '爱尔兰神话循环、《劫牛记》与《马比诺吉昂》',
      part: '神族谱系与德鲁伊仪俗文献',
      version: '中世纪爱尔兰与威尔士抄本传统',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    波利尼西亚: {
      work: '毛利与夏威夷口传创世谱系（Whakapapa / Kumulipo）',
      part: '诸神谱系与纹饰仪礼',
      version: '口传传统，19 世纪起文字记录',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    因纽特: {
      work: '因纽特与尤皮克极地口传神话志',
      part: '海兽主宰、内灵（Inua）与冬祭仪俗',
      version: '口传传统，19–20 世纪极地民族志采集',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    中国图式: {
      work: '《周易》与宋代太极图说传统',
      part: '阴阳图式与河洛象数',
      version: '宋代以来通行图式传统',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
    跨传统护符: {
      work: '阿格里帕《神秘哲学》与跨文化几何护符传统',
      part: '五芒星与毕达哥拉斯几何象征',
      version: '古典至 16 世纪文艺复兴文献',
      loc: (c) => `「${c.name_cn}」（${c.name_orig}）`,
    },
  };
  for (const c of list) {
    if (c.cite) continue;
    const r = SYS_CITE[c.system];
    if (!r) continue;
    c.cite = {
      work: r.work,
      part: typeof r.part === 'function' ? r.part(c) : r.part,
      version: r.version,
      locator: r.loc(c),
    };
  }
}
systemCite(cards);
// 人工核对的出处优先级最高：覆盖自动生成的定位
function manualCite(list) {
  for (const c of list) {
    const m = MANUAL_CITE[c.id];
    if (m) c.cite = { work: m.work, part: m.part, locator: m.locator, version: m.version };
  }
}
manualCite(cards);
// 出处分级：entry=定位到条目，volume=只到篇/卷，book=仅书名
const ENTRY_SYSTEMS = new Set(['七十二柱', '易经六十四卦', '老弗萨克', '塔罗大阿卡纳', '塔罗小阿卡纳', '欧甘字母']);
function gradeCite(list) {
  for (const c of list) {
    if (MANUAL_CITE[c.id]?.level) c.citeLevel = MANUAL_CITE[c.id].level;
    else if (c.cite && ENTRY_SYSTEMS.has(c.system)) c.citeLevel = 'entry';
    else if (c.cite) c.citeLevel = 'volume';
    else c.citeLevel = 'book';
  }
}
gradeCite(cards); // 用真实 Unicode 覆盖可考证的符印

// ── 确定性跨传统关联图谱（related） ──
// 保留全部手工策划关联（并修正早期样卡已废弃的 ID），为每张卡补齐 2–3 条高信号结构/跨传统互证链接。
function enrichRelated(list, recipeList) {
  const byId = new Map(list.map((c) => [c.id, c]));
  const indexById = new Map(list.map((c, i) => [c.id, i]));
  const LEGACY_REMAP = {
    'yijing-qian': 'gua-01',
    'yijing-kun': 'gua-02',
    'kabbalah-keter': 'kab-keter',
  };
  const MAX_REL = 3;

  // 初始化：清洗并保留手工策划的 related
  const relMap = new Map();
  for (const c of list) {
    const init = [];
    const seen = new Set([c.id]);
    for (const raw of Array.isArray(c.related) ? c.related : []) {
      const id = LEGACY_REMAP[raw] || raw;
      if (!byId.has(id) || seen.has(id)) continue;
      seen.add(id);
      init.push(id);
    }
    relMap.set(c.id, init);
  }

  // 收集结构化/主题候选边（按优先级依次加入，单卡上限 MAX_REL）
  const structCand = new Map(list.map((c) => [c.id, []]));
  const pushEdge = (a, b) => {
    if (!a || !b || a === b || !byId.has(a) || !byId.has(b)) return;
    const arr = structCand.get(a);
    if (!arr.includes(b)) arr.push(b);
  };
  const pair = (a, b) => {
    pushEdge(a, b);
    pushEdge(b, a);
  };
  const chain = (ids) => {
    for (let i = 0; i < ids.length - 1; i++) pair(ids[i], ids[i + 1]);
  };

  // 1) 经典结构化对照表：
  // 1a) 塔罗大阿卡纳（22）↔ 卡巴拉希伯来字母（22）赫尔墨斯卡巴拉经典路径对应
  const TAROT_KAB_PATHS = [
    ['tarot-00', 'kab-aleph'],
    ['tarot-01', 'kab-bet'],
    ['tarot-02', 'kab-gimel'],
    ['tarot-03', 'kab-dalet'],
    ['tarot-04', 'kab-he'],
    ['tarot-05', 'kab-vav'],
    ['tarot-06', 'kab-zayin'],
    ['tarot-07', 'kab-chet'],
    ['tarot-08', 'kab-tet'],
    ['tarot-09', 'kab-yod'],
    ['tarot-10', 'kab-kaf'],
    ['tarot-11', 'kab-lamed'],
    ['tarot-12', 'kab-mem'],
    ['tarot-13', 'kab-nun'],
    ['tarot-14', 'kab-samekh'],
    ['tarot-15', 'kab-ayin'],
    ['tarot-16', 'kab-peh'],
    ['tarot-17', 'kab-tsadi'],
    ['tarot-18', 'kab-qof'],
    ['tarot-19', 'kab-resh'],
    ['tarot-20', 'kab-shin'],
    ['tarot-21', 'kab-tav'],
  ];
  for (const [t, k] of TAROT_KAB_PATHS) pair(t, k);

  // 1b) 七行星金属 ↔ 炼金/塔罗/卡巴拉对应
  const METAL_LINKS = [
    ['metal-gold', 'tarot-19'],
    ['metal-gold', 'alch-potable-gold'],
    ['metal-silver', 'tarot-18'],
    ['metal-silver', 'alch-luna-corona'],
    ['metal-quicksilver', 'alch-mercury'],
    ['metal-quicksilver', 'tarot-01'],
    ['metal-copper', 'tarot-03'],
    ['metal-copper', 'alch-green-lion'],
    ['metal-iron', 'tarot-16'],
    ['metal-iron', 'kab-gevurah'],
    ['metal-tin', 'tarot-10'],
    ['metal-tin', 'kab-chesed'],
    ['metal-lead', 'tarot-21'],
    ['metal-lead', 'kab-binah'],
  ];
  for (const [m, target] of METAL_LINKS) pair(m, target);

  // 1c) 易经六十四卦：文王卦序两两综卦/错卦（1↔2, 3↔4, ..., 63↔64）+ 京房八宫同宫递进
  for (let i = 1; i <= 64; i += 2) {
    pair(`gua-${String(i).padStart(2, '0')}`, `gua-${String(i + 1).padStart(2, '0')}`);
  }
  const guaByName = new Map(list.filter((c) => c.set === 'set-hexagrams').map((c) => [c.name_cn, c.id]));
  for (const members of Object.values(PALACE)) {
    const head = guaByName.get(members[0]);
    for (let i = 1; i < members.length; i++) {
      const cur = guaByName.get(members[i]);
      const prev = guaByName.get(members[i - 1]);
      if (cur && prev) pushEdge(cur, prev);
      if (cur && head && head !== prev) pushEdge(cur, head);
    }
  }

  // 1d) 炼金术十二工序链 + 经典炼金对偶
  chain([
    'alch-calcinatio',
    'alch-solutio',
    'alch-separatio',
    'alch-coniunctio',
    'alch-putrefactio',
    'alch-coagulatio',
    'alch-sublimatio',
    'alch-fermentatio',
    'alch-distillatio',
    'alch-congelatio',
    'alch-projectio',
    'alch-circulatio',
  ]);
  for (const [a, b] of [
    ['alch-crucible', 'alch-alembic'],
    ['alch-raven', 'alch-white-eagle'],
    ['alch-aqua-vitae', 'alch-aqua-regia'],
    ['alch-green-lion', 'alch-salamander'],
    ['alch-two-trees', 'alch-wedding'],
    ['alch-three-serpents', 'alch-ouroboros'],
    ['alch-antimony', 'alch-arsenic'],
    ['alch-saltpeter', 'alch-alum'],
    ['alch-borax', 'alch-salt'],
    ['alch-egg', 'alch-stone'],
  ])
    pair(a, b);

  // 1e) 卡巴拉十质点（闪电路径）与四界链
  const SEPHIROTH = [
    'kab-keter',
    'kab-chokhmah',
    'kab-binah',
    'kab-chesed',
    'kab-gevurah',
    'kab-tiferet',
    'kab-netzach',
    'kab-hod',
    'kab-yesod',
    'kab-malkuth',
  ];
  chain(SEPHIROTH);
  chain(['kab-atziluth', 'kab-beriah', 'kab-yetzirah', 'kab-assiah']);

  // 1f) 塔罗大阿卡纳相邻牌 + 小阿卡纳（牌序、十质点对应、首牌与宫廷对偶）
  chain(Array.from({ length: 22 }, (_, i) => `tarot-${String(i).padStart(2, '0')}`));
  const SUITS = ['wands', 'cups', 'swords', 'pentacles'];
  const COMP_SUIT = { wands: 'cups', cups: 'wands', swords: 'pentacles', pentacles: 'swords' };
  for (const suit of SUITS) {
    for (let n = 1; n <= 10; n++) {
      const id = `tarot-${suit}-${String(n).padStart(2, '0')}`;
      pushEdge(id, SEPHIROTH[n - 1]); // 小阿卡纳 1–10 ↔ 卡巴拉十质点
      if (n === 1) pushEdge(id, `tarot-${COMP_SUIT[suit]}-01`);
      if (n < 10) pushEdge(id, `tarot-${suit}-${String(n + 1).padStart(2, '0')}`);
      else pushEdge(id, `tarot-${suit}-09`);
    }
    pair(`tarot-${suit}-11`, `tarot-${suit}-12`); // 侍从 ↔ 骑士
    pair(`tarot-${suit}-13`, `tarot-${suit}-14`); // 王后 ↔ 国王
    for (const rank of ['11', '12', '13', '14']) {
      pushEdge(`tarot-${suit}-${rank}`, `tarot-${COMP_SUIT[suit]}-${rank}`);
    }
  }

  // 1g) 二十四卢恩（三埃特，每组 8 符文）与欧甘二十字母（四组，每组 5 字母）
  const runeIds = list.filter((c) => c.set === 'set-runes').map((c) => c.id);
  for (let g = 0; g < runeIds.length; g += 8) chain(runeIds.slice(g, g + 8));
  const oghamIds = list.filter((c) => c.set === 'set-ogham').map((c) => c.id);
  for (let g = 0; g < oghamIds.length; g += 5) chain(oghamIds.slice(g, g + 5));

  // 1h) 印度七脉轮升起序列 + 北欧九界与世界树
  const CHAKRAS = [
    'india-muladhara',
    'india-svadhisthana',
    'india-manipura',
    'india-anahata',
    'india-vishuddha',
    'india-ajna',
    'india-sahasrara',
  ];
  chain(CHAKRAS);
  for (const ch of CHAKRAS) pushEdge(ch, 'india-chakra-chart');
  const REALMS = [
    'norse-asgard',
    'norse-vanaheim',
    'norse-alfheim',
    'norse-midgard',
    'norse-jotunheim',
    'norse-svartalfheim',
    'norse-helheim',
    'norse-muspellheim',
    'norse-niflheim',
  ];
  chain(REALMS);
  for (const rm of REALMS) pushEdge(rm, 'norse-yggdrasil');

  // 1i) 配方图谱：材料 ↔ 产物（天然典籍互证）
  for (const r of recipeList) {
    for (const inp of r.inputs) pair(inp, r.output);
    for (let i = 0; i < r.inputs.length; i++) {
      for (let j = i + 1; j < r.inputs.length; j++) pair(r.inputs[i], r.inputs[j]);
    }
  }

  // 2) 建立跨传统符号属性索引（metal > planet > element）
  const splitTokens = (v) => {
    if (!v || v === '—') return [];
    return String(v)
      .split(/[／/]/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '—');
  };
  const byAttr = { metal: new Map(), planet: new Map(), element: new Map() };
  for (const c of list) {
    for (const field of ['metal', 'planet', 'element']) {
      for (const tok of splitTokens(c[field])) {
        if (!byAttr[field].has(tok)) byAttr[field].set(tok, []);
        byAttr[field].get(tok).push(c.id);
      }
    }
  }

  const pickCrossTradition = (c, existingSet, salt = 0) => {
    const idx = indexById.get(c.id) || 0;
    for (const field of ['metal', 'planet', 'element']) {
      for (const tok of splitTokens(c[field])) {
        const poolIds = byAttr[field].get(tok);
        if (!poolIds || poolIds.length < 2) continue;
        const diff = poolIds.filter((id) => !existingSet.has(id) && byId.get(id).tradition !== c.tradition);
        if (diff.length) {
          return diff[(idx * 7 + salt * 13) % diff.length];
        }
      }
    }
    return null;
  };

  // 3) 按套装建立组内近邻回退索引
  const bySet = new Map();
  for (const c of list) {
    if (!bySet.has(c.set)) bySet.set(c.set, []);
    bySet.get(c.set).push(c.id);
  }

  // 4) 组装每张卡的最终 related（目标 2–3 条：优先手工 + 结构 + 至少 1 条跨传统互证）
  for (const c of list) {
    const rel = relMap.get(c.id);
    const seen = new Set([c.id, ...rel]);
    const addRel = (id) => {
      if (!id || seen.has(id) || !byId.has(id) || rel.length >= MAX_REL) return false;
      seen.add(id);
      rel.push(id);
      return true;
    };

    const hasCross = () => rel.some((id) => byId.get(id).tradition !== c.tradition);
    const cands = structCand.get(c.id) || [];

    // 先填入 1–2 条结构/主题关联（若尚未有跨传统链接，预留 1 槽给跨传统互证）
    const reserveCross = hasCross() ? 0 : 1;
    for (const cid of cands) {
      if (rel.length >= MAX_REL - reserveCross) break;
      addRel(cid);
    }

    // 补充基于金属/行星/元素的跨传统互证（优先不同传统，直到达到上限或无候选）
    for (let salt = 0; rel.length < MAX_REL && salt < 4; salt++) {
      const nextCross = pickCrossTradition(c, seen, salt);
      if (!nextCross) break;
      addRel(nextCross);
      // 若已有结构候选待填，先保留空间给剩余结构关联
      if (salt === 0 && cands.some((cid) => !seen.has(cid))) {
        for (const cid of cands) {
          if (rel.length >= MAX_REL) break;
          addRel(cid);
        }
      }
    }

    // 若仍有空位，补剩余结构关联
    for (const cid of cands) {
      if (rel.length >= MAX_REL) break;
      addRel(cid);
    }

    // 若仍不足 2 条（例如无跨传统属性匹配），再尝试同套装同属性近邻或相邻卡
    if (rel.length < 2) {
      const setList = bySet.get(c.set) || [];
      const pos = setList.indexOf(c.id);
      const sameAttr = setList.find((id) => {
        if (seen.has(id)) return false;
        const o = byId.get(id);
        return (
          (c.planet !== '—' && o.planet === c.planet) ||
          (c.element !== '—' && o.element === c.element) ||
          (c.direction !== '—' && o.direction === c.direction)
        );
      });
      if (sameAttr) addRel(sameAttr);
      if (rel.length < 2 && setList.length > 1) {
        addRel(setList[(pos + 1) % setList.length]);
      }
      if (rel.length < 2 && setList.length > 2) {
        addRel(setList[(pos + setList.length - 1) % setList.length]);
      }
    }

    c.related = rel;
  }
}
enrichRelated(cards, recipes);

// ── 构建期校验：任何一条不达标都让构建失败 ──
function validate() {
  const errors = [];
  const ids = new Set();
  const nameBySystem = new Map();
  const setIds = new Set(sets.map((s) => s.id));
  const cardIds = new Set(cards.map((c) => c.id));
  const REQ = [
    'id',
    'glyph',
    'name_cn',
    'name_orig',
    'tradition',
    'system',
    'era',
    'element',
    'planet',
    'metal',
    'color',
    'number',
    'direction',
    'meaning',
    'flavor',
    'source',
    'rarity',
    'set',
  ];

  for (const c of cards) {
    for (const f of REQ) {
      if (c[f] === undefined || c[f] === null || c[f] === '') errors.push(`${c.id}: 缺字段 ${f}`);
    }
    if (ids.has(c.id)) errors.push(`${c.id}: id 重复`);
    ids.add(c.id);
    if (!['N', 'R', 'SR', 'SSR', 'UR'].includes(c.rarity)) errors.push(`${c.id}: 非法稀有度 ${c.rarity}`);
    if (!setIds.has(c.set)) errors.push(`${c.id}: 套装 ${c.set} 不存在`);
    const key = c.system + '|' + c.name_cn;
    if (nameBySystem.has(key)) errors.push(`${key}: 与 ${nameBySystem.get(key)} 重名`);
    nameBySystem.set(key, c.id);
    if (String(c.glyph).startsWith('svg:') && String(c.glyph).length <= 4) errors.push(`${c.id}: svg 字形为空`);
    if (!String(c.glyph).startsWith('svg:') && [...String(c.glyph)].length !== 1)
      errors.push(`${c.id}: 字形应为单字符或 svg:`);
    if (!Array.isArray(c.related) || c.related.length < 2) {
      errors.push(`${c.id}: related 少于 2 条`);
    } else {
      const seenRel = new Set();
      for (const rid of c.related) {
        if (rid === c.id) errors.push(`${c.id}: related 自引用`);
        if (!cardIds.has(rid)) errors.push(`${c.id}: related 指向不存在的卡 ${rid}`);
        if (seenRel.has(rid)) errors.push(`${c.id}: related 重复 ${rid}`);
        seenRel.add(rid);
      }
    }
  }
  for (const s of sets) {
    if (!s.cards || !s.cards.length) errors.push(`套装 ${s.id} 没有卡`);
    if (!s.intro || typeof s.intro !== 'string' || !s.intro.trim()) errors.push(`套装 ${s.id} 缺少 intro`);
  }
  const recipeIds = new Set();
  for (const r of recipes) {
    if (recipeIds.has(r.id)) errors.push(`配方 ${r.id}: id 重复`);
    recipeIds.add(r.id);
    for (const i of r.inputs) if (!cardIds.has(i)) errors.push(`配方 ${r.id}: 材料 ${i} 不存在`);
    if (!cardIds.has(r.output)) errors.push(`配方 ${r.id}: 产物 ${r.output} 不存在`);
    if (!r.inputs.length) errors.push(`配方 ${r.id}: 没有材料`);
  }
  if (errors.length) {
    console.error(`校验失败 ${errors.length} 条：`);
    for (const e of errors.slice(0, 30)) console.error('  - ' + e);
    process.exit(1);
  }
  console.log(`校验通过：${cards.length} 张 / ${sets.length} 套 / ${recipes.length} 配方`);
}

// 稀有度统计
const tierCount = {};
for (const c of cards) tierCount[c.rarity] = (tierCount[c.rarity] || 0) + 1;

const out = {
  pool: 'v1',
  tiers: ['N', 'R', 'SR', 'SSR', 'UR'],
  arts: {
    fonts: [
      'fonts/NotoSansRunic-Regular.ttf',
      'fonts/NotoSansSymbols-Regular.ttf',
      'fonts/NotoSansSymbols2-Regular.ttf',
    ],
  },
  notes: Object.fromEntries(Object.entries(SYSTEM_NOTES).filter(([k]) => !k.startsWith('_'))),
  stats: { total: cards.length, tiers: tierCount, sets: sets.length, recipes: recipes.length },
  sets,
  recipes,
  cards,
};

// 开发用整包（单测与审计读这个）
writeJSON(fromRoot('data/cards.json'), out, 1);

// 部署用分片：index 只放元数据 + 套装索引，每套一张分片
// 运行时渲染（face.js / share.js）对程序符印仅判断 glyph.startsWith('svg:') 并用 card.id 渲染，
// 因此在部署分片中将 svg:<id> 折叠为 svg:1，避免 645 张卡重复携带 id 字符串（整包 data/cards.json 保持原值）。
const RUNTIME_SRC_TRIM = /（图案为本站自绘，非翻印）|；封印按文献描述自绘|；符式为本项目按文献描述自绘，非翻印/g;
const slimForRuntime = (c) => {
  const o = { ...c };
  if (String(o.glyph).startsWith('svg:')) o.glyph = 'svg:1';
  if (typeof o.source === 'string') o.source = o.source.replace(RUNTIME_SRC_TRIM, '');
  return o;
};
const shards = {};
const runtimeCards = [];
for (const s of sets) {
  const file = `data/sets/${s.id}.json`;
  const cardsOfSet = cards.filter((c) => c.set === s.id).map(slimForRuntime);
  runtimeCards.push(...cardsOfSet);
  writeJSON(fromRoot(file), cardsOfSet);
  shards[s.id] = file;
}
/* 卡片深度文案（meaning / flavor / source）拆到独立 data/lore.json，按需懒加载，
   避免首屏冷启动白白下载 ~60 KB gzip 的长文本。 */
const loreCols = {
  id: runtimeCards.map((c) => c.id),
  meaning: runtimeCards.map((c) => c.meaning ?? ''),
  flavor: runtimeCards.map((c) => c.flavor ?? ''),
  source: runtimeCards.map((c) => c.source ?? ''),
};
writeJSON(fromRoot('data/lore.json'), { v: 1, keys: ['id', 'meaning', 'flavor', 'source'], col: loreCols });
const index = {
  pool: out.pool,
  tiers: out.tiers,
  stats: out.stats,
  arts: out.arts,
  notes: out.notes,
  sets: sets.map((s) => ({ ...s, cards: undefined })),
  recipes,
  shards,
  loreFile: 'data/lore.json',
};
writeJSON(fromRoot('data/index.json'), index, 1);
const idxSize = readFileSync(fromRoot('data/index.json')).length;
const loreSize = readFileSync(fromRoot('data/lore.json')).length;
const shardSize = Object.values(shards).reduce((n, f) => n + readFileSync(fromRoot(f)).length, 0);
console.log(
  `分片：index ${(idxSize / 1024).toFixed(0)}KB + lore ${(loreSize / 1024).toFixed(0)}KB + ${Object.keys(shards).length} 个分片 ${(shardSize / 1024).toFixed(0)}KB`
);
validate();

console.log(`卡池 ${cards.length} 张（跳过重复 ${skipped} 张）`);
console.log('稀有度：', tierCount);
console.log('套装：', sets.map((s) => `${s.name}(${s.count})`).join(' · '));
console.log('配方：', recipes.length, '条');
