/* 符号抽卡 · 视图与状态。纯逻辑在 js/core/*，卡面渲染在 js/ui/face.js。 */
(async function () {
  'use strict';

  const STORE = 'mystica-save-1';
  const SAVE_VERSION = 1;
  const Econ = window.MysticaEconomy;
  const Synth = window.MysticaSynth;
  const Trophy = window.MysticaTrophy;
  const Face = window.MysticaFace;
  const Pool = window.MysticaPool;

  // 分片加载：先取索引（约 6KB），再并行取各套分片；索引缺失时退回整包
  async function loadPoolData() {
    document.body.dataset.loading = '1';
    try {
      const idxRes = await fetch('data/index.json');
      if (!idxRes.ok) throw new Error('no-index');
      const index = await idxRes.json();
      const urls = Object.values(index.shards || {});
      const parts = await Promise.all(urls.map(u => fetch(u).then(r => {
        if (!r.ok) throw new Error('分片加载失败 ' + u);
        return r.json();
      })));
      return { ...index, cards: parts.flat() };
    } catch (e) {
      const r = await fetch('data/cards.json');
      if (!r.ok) throw new Error('卡池加载失败 ' + r.status);
      return r.json();
    } finally {
      document.body.dataset.loading = '';
    }
  }
  let data;
  try {
    data = await loadPoolData();
  } catch (err) {
    const el = $('loadFail');
    if (el) el.hidden = false;
    const retry = $('loadRetry');
    if (retry) retry.onclick = () => location.reload();
    document.title = '卡池加载失败';
    return;
  }
  const pool = Pool.createPool(data);

  /* 体系图版：可选资源。取不到就整段不渲染，卡池与抽卡不受影响。 */
  let plates = {};
  try {
    const pr = await fetch('img/plates/plates.json');
    if (pr.ok) plates = (await pr.json()) || {};
  } catch { plates = {}; }

  /* 卡面真图：有的卡用原版图，没有的回落字形。 */
  window.__cardArt = {};
  try {
    const ar = await fetch('img/cards/manifest.json');
    if (ar.ok) window.__cardArt = (await ar.json()) || {};
  } catch { window.__cardArt = {}; }
  const $ = id => document.getElementById(id);
  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  const fmt = n => n.toLocaleString('zh-CN');

  /* 极简音效：WebAudio 合成，不加载任何音频文件。 */
  let audioCtx = null, audioPending = false;
  /* 音频上下文创建要几十毫秒，放到空闲时做；第一次发声若还没就绪就静默，不拖慢交互 */
  function ensureAudio() {
    if (audioCtx || audioPending) return audioCtx;
    audioPending = true;
    const make = () => {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { audioCtx = null; }
      audioPending = false;
    };
    if (window.requestIdleCallback) requestIdleCallback(make, { timeout: 2000 });
    else setTimeout(make, 400);
    return audioCtx;
  }
  function tone(freq, dur = 0.12, type = 'sine', gain = 0.05, slideTo = null) {
    if (!save.sound) return;
    const ctx = audioCtx || ensureAudio();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume();
      const o = ctx.createOscillator();
      const v = ctx.createGain();
      o.type = type; o.frequency.value = freq;
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
      v.gain.value = gain;
      v.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
      o.connect(v); v.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + dur);
    } catch {}
  }
  const sfx = {
    tear: () => { tone(220, 0.18, 'triangle', 0.05, 90); },
    reveal: tier => {
      const idx = pool.TIERS.indexOf(tier);
      const base = [330, 392, 494, 587, 698][Math.max(0, idx)];
      tone(base, 0.16, 'sine', 0.045);
      if (idx >= 3) setTimeout(() => tone(base * 1.5, 0.22, 'sine', 0.04), 90);
      if (idx >= 4) setTimeout(() => tone(base * 2, 0.3, 'triangle', 0.035), 200);
    },
    coin: () => tone(880, 0.08, 'square', 0.03),
    buy: () => { tone(660, 0.08, 'triangle', 0.04); setTimeout(() => tone(880, 0.1, 'triangle', 0.035), 70); },
    trophy: () => { tone(523, 0.1, 'sine', 0.05); setTimeout(() => tone(784, 0.16, 'sine', 0.045), 90); },
    complete: () => { [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.16, 'sine', 0.045), i * 110)); },
  };

  // ── 存档 ──
  function freshSave() {
    return {
      v: SAVE_VERSION, stardust: 220, exp: 0, pulls: 0, synths: 0,
      cards: {}, fav: [], pity: Econ.newPity(), achieved: [], setsClaimed: [],
      shelf: { date: '', free: false }, chestReady: 0, chestValue: 0, opened: 0, sound: true,
      quests: { date: '', items: [] }, milestones: [], seenHint: false, free: { date: '', used: 0 },
    };
  }
  // 隐私模式或禁用存储时：让读写都抛错，验证应用仍能靠内存跑完一轮
  if (new URLSearchParams(location.search).has('nostore')) {
    try {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() { throw new DOMException('storage disabled', 'SecurityError'); },
      });
    } catch {}
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORE);
      if (!raw) return freshSave();
      const s = JSON.parse(raw);
      if (!s || s.v !== SAVE_VERSION) return freshSave();
      s.pity = Object.assign(Econ.newPity(), s.pity || {});
      s.cards = s.cards || {}; s.fav = s.fav || []; s.achieved = s.achieved || [];
      // 卡池换版本后可能有不存在的 id：静默丢弃，避免后续按档位取值时炸掉
      for (const id of Object.keys(s.cards)) if (!pool.cards.has(id)) delete s.cards[id];
      s.fav = s.fav.filter(id => pool.cards.has(id));
      s.stardust = Number.isFinite(s.stardust) ? Math.max(0, s.stardust) : 220;
      s.exp = Number.isFinite(s.exp) ? Math.max(0, s.exp) : 0;
      s.setsClaimed = s.setsClaimed || []; s.shelf = s.shelf || { date: '', free: false };
      s.chestReady = s.chestReady || 0;
      s.chestValue = Number.isFinite(s.chestValue) ? s.chestValue : 0;
      if (typeof s.sound !== 'boolean') s.sound = true;
      s.quests = s.quests && Array.isArray(s.quests.items) ? s.quests : { date: '', items: [] };
      s.milestones = Array.isArray(s.milestones) ? s.milestones : [];
      s.free = s.free && typeof s.free.used === 'number' ? s.free : { date: '', used: 0 };
      return s;
    } catch { return freshSave(); }
  }
  let save = load();
  let dataRev = 0;
  const persist = () => { dataRev++; try { localStorage.setItem(STORE, JSON.stringify(save)); } catch {} };

  function levelState() {
    const ls = Econ.levelFromExp(save.exp);
    return ls;
  }

  function stats() {
    const owned = Object.keys(save.cards);
    const setsDone = pool.sets.filter(s => s.ids.every(id => save.cards[id])).length;
    return {
      pulls: save.pulls,
      unique: owned.length,
      ur: owned.filter(id => pool.tier(id) === 'UR').length,
      setsDone,
      synths: save.synths,
      level: levelState().level,
      favorites: save.fav.length,
    };
  }

  // ── 反馈 ──
  let toastTimer = 0;
  function toast(text) {
    const t = $('toast');
    t.setAttribute('role', 'status');
    t.setAttribute('aria-live', 'polite');
    t.textContent = text; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
  }

  function gainExp(amount) {
    if (!amount) return;
    const before = levelState().level;
    save.exp += amount;
    const after = levelState().level;
    if (after > before) {
      let value = 0;
      for (let lv = before + 1; lv <= after; lv++) {
        value += Econ.chestFor(lv).stardust;
        save.chestReady += 1;
      }
      save.chestValue += value;   // 宝箱里的星辰等开箱时再入账，口径与「开启 N 个」一致
      toast(`升到 ${after} 级 · 宝箱 ×${after - before}（+${value} 星辰）`);
    }
  }

  /* 收录一张卡：返回是否新卡与回收的星辰。 */
  function collect(id) {
    const tier = pool.tierIndex(id);
    const isNew = !save.cards[id];
    if (isNew) { save.cards[id] = 1; save.stardust += 10; return { isNew, dust: 10, tier }; }
    save.cards[id] += 1;
    const dust = Econ.stardustFor(tier);
    save.stardust += dust;
    return { isNew, dust, tier };
  }

  /* 一切「获得一张卡」的统一出口：收录、收录委托、奖杯、存档一次到位。
     抽卡另有经验与保底结算，用 collect 后再自行收尾。 */
  function grantCard(id) {
    const res = collect(id);
    if (res.isNew) questTrack('collect');
    checkTrophies();
    persist(); renderAll();
    return res;
  }

  function checkTrophies() {
    const got = Trophy.evaluate(stats(), save.achieved);
    for (const t of got) {
      save.achieved.push(t.id);
      save.stardust += t.reward;
    }
    if (got.length) {
      sfx.trophy();
      toast(`奖杯：${got.map(t => t.name).join('、')} +${got.reduce((a, b) => a + b.reward, 0)} 星辰`);
    }
    return got;
  }

  // ── 每日委托（纯逻辑在 js/core/quests.js） ──
  const Quests = window.MysticaQuests;

  function ensureQuests() {
    const today = todayKey();
    if (save.quests.date === today && save.quests.items.length) return;
    save.quests = { date: today, items: Quests.pickDaily(today) };
    persist();
  }

  function questTrack(type, n = 1) {
    if (Quests.progress(save.quests.items, type, n)) persist();
  }

  function claimQuest(id) {
    const item = save.quests.items.find(i => i.id === id);
    const def = Quests.def(id);
    if (!item || !def || item.claimed || !Quests.isDone(item)) return;
    item.claimed = true;
    save.stardust += def.reward;
    sfx.coin();
    persist(); renderAll();
    toast(`委托完成：${def.name} +${def.reward} 星辰`);
  }

  // ── 抽卡 ──
  // WebGL 糖纸：不可用时返回 { ok:false }，自动退回 CSS 卡包
  const pack3d = (function initPack() {
    try {
      const cv = $('pack3d');
      if (new URLSearchParams(location.search).has('nogl')) return { ok: false }; // 便于验证兜底
      if (!cv || !window.MysticaPack3D) return { ok: false };
      const p = window.MysticaPack3D.create(cv);
      if (p.ok) {
        $('pouch').classList.add('has-3d');
        $('pouch').dataset.gl = 'ok';
      }
      return p;
    } catch (e) { return { ok: false }; }
  })();

  const rng = Math.random;
  // 低端机：内存与核心数偏低时跳过多段演出，只保留结果
  const lowPower = (navigator.deviceMemory && navigator.deviceMemory < 4)
    || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
  let tearing = false;
  let fxBurst = null;

  /* 撕包：封口飞走 → 包体收缩 → 出卡。动画时长与 CSS 对齐（0.52s）。 */
  function tearAndDraw() {
    if (tearing || revealing) return;
    if (!$('resultOverlay').hidden || !$('tenOverlay').hidden) return;
    const stage = document.querySelector('.stage');
    if (!stage) { drawAndShow('base', 0); return; }
    tearing = true;
    sfx.tear();
    if (fxBurst) fxBurst();
    if (pack3d.ok) {
      // WebGL：由着色器演撕开，结束后复位卡包
      pack3d.tear(() => {
        tearing = false;
        drawAndShow('base', 0);
        setTimeout(() => pack3d.reset(), 260);
      });
      return;
    }
    stage.classList.add('is-tearing');
    setTimeout(() => {
      stage.classList.remove('is-tearing');
      tearing = false;
      drawAndShow('base', 0);
    }, 520);
  }

  /* ── 抽卡引擎 ── 纯逻辑在 js/core/draw.js（保底推进、按包出卡、成套保底、十连末位保底）。
     这里只负责：结账 → 落到图鉴 → 反馈。单抽与十连共用同一条结算路径。 */
  const Draw = window.MysticaDraw;

  function applyDraw(kind, count) {
    const res = Draw.run(pool, Econ, {
      kind, count, level: levelState().level, pity: save.pity, rng, owned: save.cards,
    });
    save.pity = res.pity;
    const out = [];
    for (const p of res.pulls) {
      const r = collect(p.id);
      questTrack('draw');
      if (r.isNew) questTrack('collect');
      if (p.tierIndex >= 3) questTrack('ssr');
      if (p.tierIndex === 4) questTrack('ur');
      save.pulls += 1;
      save.opened += 1;
      gainExp(Econ.expFor(p.tierIndex));
      if (p.pityHit) toast('成套保底：这张是你缺的');
      out.push({ id: p.id, ...r });
    }
    return out;
  }

  function setMissing(set) {
    return set.ids.filter(id => !save.cards[id]).length;
  }

  function pityLine() {
    const left = Draw.pityLeft(Econ, save.pity);
    return `距 SR <b>${left.sr}</b> 抽 · 距 SSR <b>${left.ssr}</b> 抽 · 距 UR <b>${left.ur}</b> 抽`;
  }

  function drawAndShow(kind, cost) {
    // 免费抽不限次数：不做运营式节流
    if (cost > save.stardust) { toast('星辰不够'); return false; }
    save.stardust -= cost;
    if (String(kind).startsWith('set:') && cost > 0) questTrack('pack');
    const [res] = applyDraw(kind, 1);
    checkTrophies();
    persist(); renderAll(); showResult(res);
    return true;
  }

  function tenPull(cost) {
    if (cost > save.stardust) { toast('星辰不够'); return false; }
    save.stardust -= cost;
    const out = applyDraw('base', Econ.TEN);
    checkTrophies();
    persist(); renderAll(); showTen(out);
    return true;
  }

  /* 把一张卡画成 PNG：纸上排版，字形用当前字体栈，供下载或分享。 */
  async function renderCardImage(id) {
    const c = pool.card(id);
    const W = 520, H = 820;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    // 底：纸 + 细格
    x.fillStyle = '#f7f5ef'; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(74,66,48,0.10)'; x.lineWidth = 1;
    for (let i = 26; i < W; i += 26) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
    for (let j = 26; j < H; j += 26) { x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); }
    // 卡纸
    x.fillStyle = '#fffdf8';
    x.strokeStyle = '#ece2cf'; x.lineWidth = 2;
    const m = 28, top = 40;
    const r = 18;
    x.beginPath();
    x.moveTo(m + r, top); x.arcTo(W - m, top, W - m, H - top, r);
    x.arcTo(W - m, H - top, m, H - top, r); x.arcTo(m, H - top, m, top, r);
    x.arcTo(m, top, W - m, top, r); x.closePath(); x.fill(); x.stroke();
    // 顶行
    x.fillStyle = '#7a7069'; x.font = '13px "PingFang SC","Microsoft YaHei",sans-serif';
    x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    x.fillText(`${c.tradition} · ${c.system}`, m + 24, top + 40);
    x.textAlign = 'right'; x.fillStyle = '#a89e95';
    x.fillText(c.rarity, W - m - 24, top + 40);
    // 字形
    x.textAlign = 'center'; x.textBaseline = 'middle';
    const gx = W / 2, gy = top + 250;
    if (String(c.glyph).startsWith('svg:')) {
      x.strokeStyle = '#c9bda6'; x.lineWidth = 1.4;
      for (let k = 1; k <= 3; k++) { x.beginPath(); x.arc(gx, gy, 30 * k, 0, Math.PI * 2); x.stroke(); }
      x.fillStyle = '#8a7a5c'; x.font = '28px sans-serif';
      x.fillText(c.number !== '—' ? c.number : '✧', gx, gy);
    } else {
      x.fillStyle = '#241d2a';
      x.font = '150px "Mystica Runic","Mystica Sym2","Mystica Sym1","Mystica Hebrew","Mystica Deva","Songti SC",serif';
      x.fillText(c.glyph, gx, gy + 6);
    }
    // 名字与文案
    x.fillStyle = '#241d2a'; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
    x.font = '700 34px "PingFang SC","Microsoft YaHei",sans-serif';
    x.fillText(c.name_cn, m + 24, top + 400);
    x.fillStyle = '#a89e95'; x.font = '13px "PingFang SC",sans-serif';
    x.fillText(c.name_orig, m + 24, top + 424);
    x.fillStyle = '#4a3d55'; x.font = 'italic 17px "Songti SC",serif';
    wrapText(x, '「' + c.flavor + '」', m + 24, top + 470, W - 2 * m - 48, 28);
    x.fillStyle = '#574c60'; x.font = '14px "PingFang SC",sans-serif';
    wrapText(x, c.meaning, m + 24, top + 530, W - 2 * m - 48, 24, 4);
    // 底部来源
    x.fillStyle = '#a89e95'; x.font = '11px "PingFang SC",sans-serif';
    wrapText(x, '出处：' + c.source, m + 24, H - 96, W - 2 * m - 48, 18, 2);
    x.fillStyle = '#b8ab93'; x.font = '11px "PingFang SC",sans-serif';
    x.fillText('符号抽卡 · mystica', m + 24, H - 46);
    return cv.toDataURL('image/png');
  }

  function wrapText(ctx, text, x0, y0, maxW, lineH, maxLines = 99) {
    const chars = [...String(text)];
    let line = '', lines = 0, y = y0;
    for (const ch of chars) {
      if (ctx.measureText(line + ch).width > maxW && line) {
        ctx.fillText(line, x0, y); line = ch; y += lineH; lines++;
        if (lines >= maxLines) return;
      } else line += ch;
    }
    if (line) ctx.fillText(line, x0, y);
  }

  async function saveCardImage(id) {
    const url = await renderCardImage(id);
    const a = document.createElement('a');
    a.href = url;
    a.download = `symbol-${id}.png`;
    a.click();
    toast('卡面已保存');
  }

  // ── 结果层 ──
  /* 著录完备度：只统计可核查的字段覆盖与经典序列归属，不代表「重要性」。 */
  const CANON_SIZE = {
    '易经六十四卦': 64, '老弗萨克': 24, '塔罗大阿卡纳': 22,
    '塔罗小阿卡纳': 56, '欧甘字母': 20, '七金属': 7, '七十二柱': 72, '所罗门七十二柱': 72,
  };
  const ATTR_KEYS = ['element','planet','metal','color','number','direction','era'];
  /* 这些符号在其传统里本就没有元素/行星一类的对应表，
     低著录不是资料缺失——留白是有意的。 */
  const NO_TABLE = new Set([
    'ea-mudang', 'meso-longcount', 'celt-knot', 'kab-adam-kadmon', 'kab-ein-sof',
    'poly-tapu', 'mes-qingu', 'india-hrih', 'india-hum', 'india-kalachakra',
    'afr-veve', 'ea-abe-seimei',
  ]);

  // 著录评分与系统卡数只算一次：原来每张卡都要遍历全池，800 张时会退化成 O(n²)
  const SYS_COUNT = new Map();
  const SCORE_CACHE = new Map();
  function systemCount(system) {
    let n = SYS_COUNT.get(system);
    if (n === undefined) {
      n = 0;
      for (const x of data.cards) if (x.system === system) n++;
      SYS_COUNT.set(system, n);
    }
    return n;
  }
  function entryScore(c) {
    let hit = SCORE_CACHE.get(c.id);
    if (hit) return hit;
    const filled = ATTR_KEYS.filter(k => c[k] && c[k] !== '—').length;
    const canon = (systemCount(c.system) === CANON_SIZE[c.system]) ? 1 : 0;
    hit = { filled, canon, total: filled + canon };
    SCORE_CACHE.set(c.id, hit);
    return hit;
  }

  // 搜索用的拼接串也只建一次
  const HAY = new Map();
  function hayOf(c) {
    let h = HAY.get(c.id);
    if (h === undefined) {
      h = (c.name_cn + ' ' + c.name_orig + ' ' + c.meaning + ' ' + c.system + ' ' + c.source).toLowerCase();
      HAY.set(c.id, h);
    }
    return h;
  }

  /* 一次撕开遇到这张卡的概率：本档概率 ÷ 本档张数（基础包）。随等级浮动。 */
  function oddsOf(c) {
    const t = pool.TIERS.indexOf(c.rarity);
    const p = Econ.levelOdds(levelState().level)[t] / 100;
    const n = (pool.byTier[t] || []).length || 1;
    return { p, oneIn: Math.max(1, Math.round(1 / (p / n))) };
  }

  /* 卡面图署名：CC BY / CC BY-SA 的图必须在使用处署名 */
  function artCredit(c) {
    const p = window.__cardArt && window.__cardArt[c.id];
    if (!p) return '';
    const by = p.artist ? ' · ' + p.artist : '';
    const page = p.page ? ` · <a href="${p.page}" target="_blank" rel="noopener">来源</a>` : '';
    return `<p class="art-credit">卡面图 · ${p.license || '见来源'}${by}${page}</p>`;
  }

  /* 体系图版：卡详情里的一张公有领域原图，只标来源与许可，不做解释性编排。 */
  function plateHtml(c) {
    const p = plates[c.set];
    if (!p) return '';
    const set = pool.set(c.set);
    const label = set ? set.name : c.system;
    return `<figure class="plate">
      <a class="plate-shot" href="${p.file}" target="_blank" rel="noopener">
        <img src="${p.file}" alt="${label}体系图版" decoding="async">
      </a>
      <figcaption>体系图版 · ${p.label || p.title}<br><span class="muted">${p.license}${p.artist ? ' · ' + p.artist : ''} · <a href="${p.page}" target="_blank" rel="noopener">Wikimedia Commons</a></span></figcaption>
    </figure>`;
  }

  function cardMarkup(id, extra = '', moreExtra = '') {
    const c = pool.card(id);
    const chips = [
      ['体系', c.system], ['元素', c.element], ['行星', c.planet], ['金属', c.metal],
      ['颜色', c.color], ['数字', c.number], ['方位', c.direction], ['时代', c.era],
    ].filter(([, v]) => v && v !== '—');
    const setIds = pool.set(c.set)?.ids || [];
    // 卡号：只有「本身就有序列」的体系用体系序号（柱号、卦序、卢恩序），
    // 其余体系的 number 是象征数字（如五行之数），直接拿来当卡号会撞号
    const SEQ_SETS = new Set(['set-goetia', 'set-hexagrams', 'set-runes', 'set-tarot']);
    const seq = (SEQ_SETS.has(c.set) && /^\d+$/.test(String(c.number)))
      ? String(c.number)
      : String(setIds.indexOf(c.id) + 1);
    const no = seq.padStart(3, '0');
    const prefix = (c.set || '').replace('set-', '').slice(0, 2).toUpperCase();
    const score = entryScore(c);
    const chipHtml = ([k, v]) => `<span class="chip">${k} <b>${v}</b></span>`;
    const citeLv = ({ entry: '<span class="cite-lv is-entry">条目级</span>', volume: '<span class="cite-lv is-volume">卷级</span>', book: '<span class="cite-lv is-book">仅书名</span>' })[c.citeLevel] || '';
    const source = `<p class="source">${citeLv}出处：${c.cite ? `${c.cite.work} · ${c.cite.part} · ${c.cite.locator} · ${c.cite.version}` : c.source} · 稀有度依据：${c.rarity_basis}</p>`;
    const restChips = chips.slice(3).map(chipHtml).join('');
    const moreHtml = `${source}${restChips ? `<div class="chips">${restChips}</div>` : ''}${moreExtra}`;
    return `<article class="card r-${c.rarity}">
      <span class="card-frame" aria-hidden="true"></span>
      <div class="card-top"><span>${c.tradition} · ${c.system}</span><span class="card-meta"><span class="card-no">${prefix}-${no}</span><span class="tier-badge">${c.rarity}</span></span></div>
      <div class="card-face"><span class="card-seal" aria-hidden="true">${String(c.system).slice(0, 2)}</span>${Face.face(c, { size: 240 })}</div>
      <h2 class="card-name">${c.name_cn}</h2>
      <p class="card-orig">${c.name_orig}</p>
      <p class="card-flavor">${c.flavor}</p>
      <p class="card-meaning">${c.meaning}</p>
      <div class="chips">${chips.slice(0, 3).map(chipHtml).join('')}<span class="chip chip-score">著录 <b>${score.filled}/7</b></span></div>
      ${(NO_TABLE.has(c.id) || score.canon) ? `<div class="chips chips-flags">${NO_TABLE.has(c.id) ? '<span class="chip chip-untab">本传统无对应表</span>' : ''}${score.canon ? '<span class="chip chip-canon">经典序列</span>' : ''}</div>` : ''}
      <details class="card-more"><summary>出处与全部属性</summary>${moreHtml}</details>
      ${extra}
    </article>`;
  }

  /* SSR / UR 的全屏演出：光带 + 档位大字 + 画面轻震 */
  let cutTimer = 0;
  let revealTimer = 0;
  let revealing = false;
  function celebrate(tier) {
    const idx = pool.TIERS.indexOf(tier);
    if (idx < 3) return;
    const c = $('cutin');
    c.className = 'cutin' + (tier === 'UR' ? ' ur' : '');
    $('cutinTier').textContent = tier;
    c.hidden = false;
    c.classList.remove('show'); void c.offsetWidth; c.classList.add('show');
    if (tier === 'UR') {
      document.body.classList.remove('shake-ur'); void document.body.offsetWidth; document.body.classList.add('shake-ur');
    }
    clearTimeout(cutTimer);
    cutTimer = setTimeout(() => { c.hidden = true; document.body.classList.remove('shake-ur'); }, 1600);
  }

  function bindResultActions(res) {
    const again = $('resultAgain');
    if (again) again.onclick = () => { $('resultOverlay').hidden = true; tearAndDraw(); };
    const fav = $('resultBody').querySelector('[data-fav]');
    if (fav) fav.onclick = e => toggleFav(e.currentTarget.dataset.fav);
    const shareBtn = $('resultBody').querySelector('[data-share]');
    if (shareBtn) shareBtn.onclick = () => saveCardImage(shareBtn.dataset.share).catch(() => toast('存图失败'));
  }

  function showResult(res) {
    const c = pool.card(res.id);
    const od = oddsOf(c);
    const report = `<p class="result-report">一次撕开遇到它 <b>1/${od.oneIn}</b></p>`;
    const extra = `<div class="result-actions">
      <button class="btn" data-fav="${res.id}" type="button">${save.fav.includes(res.id) ? '取消收藏' : '收藏'}</button>
      <button class="btn" type="button" data-share="${res.id}">存图</button>
      <button class="btn primary" id="resultAgain" type="button">下一包<small>免费</small></button>
    </div>
    <p class="muted" style="text-align:center;margin:8px 0 0">${res.isNew ? '新收录' : '重复 · 拆解为 ' + res.dust + ' 星辰'}</p>${report}`;
    const back = window.MysticaCardBack ? window.MysticaCardBack.cardBack(c.rarity) : '';
    $('resultBody').innerHTML = `<div class="flip" id="flipWrap">
      <div class="flip-back r-${c.rarity}">${back}</div>
      <div class="flip-front">${cardMarkup(res.id, extra, artCredit(pool.card(res.id)))}</div>
    </div>`;
    bindResultActions(res);

    const ov = $('resultOverlay');
    ov.className = 'overlay tier-' + c.rarity;
    const idx = pool.TIERS.indexOf(c.rarity);
    const slow = (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) || lowPower;
    const big = idx >= 3 && !slow;
    const flip = () => { const w = $('flipWrap'); if (w) w.classList.add('is-front'); };

    if (big) {
      ov.hidden = true;
      $('skipCeremony').hidden = slow;
      revealing = true;
    } else {
      ov.hidden = false;
      revealing = false;
    }

    // 时间轴：演出一段 → 翻牌一段 → 音效一段；可整体跳过
    const tl = window.MysticaTimeline.create();
    if (big) {
      tl.at(0, () => celebrate(c.rarity))
        .at(640, () => { ov.hidden = false; })
        .at(700, flip)
        .at(1180, () => sfx.reveal(c.rarity))
        .at(1700, () => { $('cutin').hidden = true; $('skipCeremony').hidden = true; });
    } else {
      tl.at(120, flip).at(360, () => sfx.reveal(c.rarity));
    }
    tl.onEnd(() => {
      revealing = false;
      ov.hidden = false;
      $('skipCeremony').hidden = true;
      const w = $('flipWrap');
      if (w && !w.classList.contains('is-front')) w.classList.add('is-front');
    });
    ceremony = tl;
    tl.run();
    if (!big) $('skipCeremony').hidden = true;
  }

  /* 十连分享图：5×2 网格 + 站点水印，画在 canvas 上导出 PNG */
  async function renderTenImage(list) {
    const W = 1080, H = 760;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    x.fillStyle = '#f7f5ef'; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(74,66,48,0.08)'; x.lineWidth = 1;
    for (let i = 26; i < W; i += 26) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
    for (let j = 26; j < H; j += 26) { x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); }
    x.fillStyle = '#241d2a';
    x.font = '700 34px "PingFang SC","Microsoft YaHei",sans-serif';
    x.fillText('十连', 48, 66);
    x.font = '15px "PingFang SC",sans-serif'; x.fillStyle = '#7a7069';
    x.fillText(`新收录 ${list.filter(r => r.isNew).length} 张`, 130, 64);

    const cols = 5, rows = 2, gap = 14;
    const cw = (W - 48 * 2 - gap * (cols - 1)) / cols;
    const ch = cw * 1.42;
    const top = 100;
    list.forEach((r, i) => {
      const c = pool.card(r.id);
      const cx = 48 + (i % cols) * (cw + gap);
      const cy = top + Math.floor(i / cols) * (ch + gap);
      // 卡片底
      x.fillStyle = '#fffdf8';
      x.strokeStyle = '#e7dcc6'; x.lineWidth = 2;
      const rad = 12;
      x.beginPath();
      x.moveTo(cx + rad, cy); x.arcTo(cx + cw, cy, cx + cw, cy + ch, rad);
      x.arcTo(cx + cw, cy + ch, cx, cy + ch, rad); x.arcTo(cx, cy + ch, cx, cy, rad);
      x.arcTo(cx, cy, cx + cw, cy, rad); x.closePath(); x.fill(); x.stroke();
      // 稀有度描边
      const tierColor = { N: '#c9bda6', R: '#8fb0e2', SR: '#b09ae6', SSR: '#dcb45e', UR: '#d9a9ce' }[c.rarity];
      x.strokeStyle = tierColor; x.lineWidth = 3; x.stroke();
      // 字形
      x.textAlign = 'center'; x.textBaseline = 'middle';
      const gx = cx + cw / 2, gy = cy + ch * 0.42;
      if (String(c.glyph).startsWith('svg:')) {
        x.strokeStyle = tierColor; x.lineWidth = 1.6;
        for (let k = 1; k <= 2; k++) { x.beginPath(); x.arc(gx, gy, 12 * k + 6, 0, Math.PI * 2); x.stroke(); }
      } else {
        x.fillStyle = '#241d2a';
        x.font = `${Math.round(cw * 0.42)}px "Mystica Runic","Mystica Sym2","Mystica Sym1","Mystica Hebrew","Mystica Deva","Songti SC",serif`;
        x.fillText(c.glyph, gx, gy);
      }
      // 名字与稀有度
      x.fillStyle = '#241d2a'; x.textAlign = 'center';
      x.font = '600 20px "PingFang SC",sans-serif';
      const name = c.name_cn.length > 6 ? c.name_cn.slice(0, 6) + '…' : c.name_cn;
      x.fillText(name, cx + cw / 2, cy + ch - 46);
      x.fillStyle = tierColor; x.font = '600 13px "PingFang SC",sans-serif';
      x.fillText(c.rarity, cx + cw / 2, cy + ch - 22);
    });
    x.textAlign = 'left'; x.fillStyle = '#b8ab93'; x.font = '13px "PingFang SC",sans-serif';
    x.fillText('符号抽卡 · mystica', 48, H - 34);
    return cv.toDataURL('image/png');
  }

  async function saveTenImage(list) {
    const url = await renderTenImage(list);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'symbols-ten.png';
    a.click();
    toast('十连图已保存');
  }

  function showTen(list) {
    const news = list.filter(r => r.isNew).length;
    const dust = list.reduce((a, r) => a + (r.isNew ? 0 : r.dust), 0);
    $('tenTitle').textContent = `十连 · 新收录 ${news} 张`;
    const sum = $('tenSummary');
    if (sum) {
      sum.innerHTML = `新收 <b>${news}</b> · 重复 <b>${10 - news}</b> · 回尘 <b>${dust}</b> 星辰`;
    }
    $('tenGrid').innerHTML = list.map(r => Face.miniCard(pool.card(r.id), { owned: true, fresh: r.isNew })).join('');
    $('tenOverlay').hidden = false;
    $('tenShare').onclick = () => saveTenImage(list).catch(() => toast('存图失败'));
    $('tenGrid').querySelectorAll('[data-card]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.card;
        $('tenOverlay').hidden = true;
        showResult({ id, isNew: false, dust: 0, tier: pool.tierIndex(id) });
      };
    });
  }

  function toggleFav(id) {
    const i = save.fav.indexOf(id);
    if (i >= 0) save.fav.splice(i, 1); else { save.fav.push(id); questTrack('fav'); }
    persist(); renderAll();
    if (!$('resultOverlay').hidden) {
      const btn = $('resultBody').querySelector('[data-fav]');
      if (btn) btn.textContent = save.fav.includes(id) ? '取消收藏' : '收藏';
    }
    toast(save.fav.includes(id) ? '已收藏' : '已取消');
  }

  // ── 视图 ──
  let view = 'home';
  function go(next) {
    view = next;
    document.body.dataset.view = next;
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + next));
    document.querySelectorAll('.dock-btn').forEach(b => {
      const on = b.dataset.view === next;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    renderAll();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderHome() {
    const ls = levelState();
    $('stardust').textContent = fmt(save.stardust);
    $('levelNum').textContent = ls.level;
    $('uniqueCount').textContent = Object.keys(save.cards).length;
    $('poolCount').textContent = pool.size;
    $('levelFill').style.width = Math.min(100, (ls.exp / ls.need) * 100) + '%';
    $('levelText').textContent = `${ls.exp} / ${ls.need}`;
    $('chestBtn').hidden = save.chestReady <= 0;
    $('chestBtn').onclick = () => {
      const n = save.chestReady, v = save.chestValue;
      save.chestReady = 0; save.chestValue = 0;
      save.stardust += v;
      persist(); renderAll(); toast(`开启 ${n} 个宝箱 +${v} 星辰`);
    };
    // 套装包
    // 进度概览
    const st = stats();
    $('homeStats').innerHTML = [
      ['收录', st.unique + '/' + pool.size],
      ['成套', st.setsDone + '/' + pool.sets.length],
      ['合成', st.synths],
      ['奖杯', save.achieved.length + '/' + Trophy.TROPHIES.length],
    ].map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');

    // 最近收录
    const owned = Object.keys(save.cards);
    const recent = owned.slice(-8).reverse().map(id => pool.card(id)).filter(Boolean);
    $('recentWrap').hidden = recent.length === 0;
    $('recentRow').innerHTML = recent.map(c => Face.miniCard(c, { owned: true, fav: save.fav.includes(c.id) })).join('');
    $('recentRow').querySelectorAll('[data-card]').forEach(b => { b.onclick = () => openCard(b.dataset.card); });

    const row = $('packRow');
    row.innerHTML = '';
    for (const s of pool.sets.filter(s => s.ids.length >= 4)) {
      const cost = Econ.setPackCost(s.ids.length);
      const b = el('button', 'pack-chip', `${s.name} <b>${cost}</b>`);
      b.type = 'button';
      b.onclick = () => drawAndShow('set:' + s.id, cost);
      row.appendChild(b);
    }
  }

  let bindTab = 'all';
  let tierFilter = '';
  let binderVolume = '';
  let binderSort = '';
  let binderCite = '';
  let rotateTimer = 0;
  let ceremony = null;

  // 分册：21 套按地域与传统归成八册
  const VOLUMES = [
    { id: 'cn', name: '中国册', sets: ['set-hexagrams', 'set-taoist'] },
    { id: 'eu', name: '欧洲册', sets: ['set-alchemy', 'set-metals', 'set-tarot', 'set-kabbalah', 'set-goetia'] },
    { id: 'north', name: '北陆册', sets: ['set-runes', 'set-norse', 'set-ogham', 'set-celtic'] },
    { id: 'med', name: '地中海册', sets: ['set-egypt', 'set-mesopotamia', 'set-slavic'] },
    { id: 'asia', name: '亚洲册', sets: ['set-mantra', 'set-eastasia'] },
    { id: 'amer', name: '新大陆册', sets: ['set-mesoamerica', 'set-polynesia', 'set-inuit'] },
    { id: 'afr', name: '非洲册', sets: ['set-africa'] },
    { id: 'misc', name: '散见册', sets: ['set-misc'] },
  ];
  let binderPage = 0;
  const PAGE_SIZE = 60;

  function renderPager(pages) {
    const nav = $('binderPager');
    if (pages <= 1) { nav.hidden = true; return; }
    nav.hidden = false;
    nav.innerHTML = `<button class="pager-btn" data-page="prev" type="button" ${binderPage === 0 ? 'disabled' : ''}>上一页</button>
      <span class="pager-info">${binderPage + 1} / ${pages}</span>
      <button class="pager-btn" data-page="next" type="button" ${binderPage >= pages - 1 ? 'disabled' : ''}>下一页</button>`;
    nav.querySelectorAll('[data-page]').forEach(b => {
      b.onclick = () => {
        binderPage += b.dataset.page === 'next' ? 1 : -1;
        if (binderPage < 0) binderPage = 0;
        renderBinder();
        window.scrollTo({ top: 120, behavior: 'smooth' });
      };
    });
  }

  function renderVolumes() {
    const el3 = $('volumeRow');
    if (!el3) return;
    const count = id => {
      if (!id) return [Object.keys(save.cards).length, pool.size];
      const v = VOLUMES.find(x => x.id === id);
      const ids = v.sets.flatMap(s => pool.set(s)?.ids || []);
      return [ids.filter(x => save.cards[x]).length, ids.length];
    };
    el3.innerHTML = [['', '全册'], ...VOLUMES.map(v => [v.id, v.name])].map(([id, name]) => {
      const [a, b] = count(id);
      return `<button class="volume${binderVolume === id ? ' is-on' : ''}" data-vol="${id}" type="button">
        <span class="volume-name">${name}</span><span class="volume-count">${a}/${b}</span></button>`;
    }).join('');
    el3.querySelectorAll('[data-vol]').forEach(b => {
      b.onclick = () => { binderVolume = b.dataset.vol; binderPage = 0; renderBinder(); };
    });
  }

  function renderTierPills() {
    const fc = $('filterCite');
    if (fc) { fc.value = binderCite; fc.onchange = () => { binderCite = fc.value; binderPage = 0; renderBinder(); }; }
    const sb = $('sortBy');
    if (sb) { sb.value = binderSort; sb.onchange = () => { binderSort = sb.value; binderPage = 0; renderBinder(); }; }
    const items = [['', '全档'], ['N', 'N'], ['R', 'R'], ['SR', 'SR'], ['SSR', 'SSR'], ['UR', 'UR']];
    $('tierPills').innerHTML = items
      .map(([v, label]) => `<button class="rarity-pill r-${v || 'all'}${tierFilter === v ? ' is-on' : ''}" data-tier="${v}" type="button"><i></i>${label}</button>`)
      .join('');
    $('tierPills').querySelectorAll('[data-tier]').forEach(b => {
      b.onclick = () => { tierFilter = b.dataset.tier; binderPage = 0; renderBinder(); };
    });
  }

  function renderBinderStats() {
    const el = $('binderStats');
    if (!el) return;
    const owned = Object.keys(save.cards).length;
    const total = pool.size;
    const pct = Math.floor((owned / total) * 100);
    const nextMs = [25, 50, 75, 100].find(m => owned < Math.ceil(total * m / 100));
    const need = nextMs ? Math.ceil(total * nextMs / 100) - owned : 0;
    // 最接近集齐的一套
    let best = null;
    for (const s of pool.sets) {
      if (s.ids.length < 4) continue;  // 少于 4 张的不算成套，不进推荐（避免「差 2 张」这种劣质建议）
      const miss = s.ids.filter(id => !save.cards[id]).length;
      if (!best || miss < best.miss) best = { name: s.name, miss };
    }
    const parts = [
      `已收录 <b>${owned}</b> / ${total}（${pct}%）`,
      nextMs ? `距 ${nextMs}% 里程碑还差 <b>${need}</b> 张` : '已全收集',
      best && best.miss <= 5 ? `最接近集齐：<b>${best.name}</b> 差 ${best.miss} 张` : '',
    ].filter(Boolean);
    el.innerHTML = parts.join('　·　');
  }

  let binderSig = '';
  function renderBinder() {
    renderBinderStats();
    const sig = [bindTab, tierFilter, binderVolume, binderSort, binderCite, binderPage,
      $('filterSystem').value, $('filterElement').value, $('search').value,
      save.fav.length, Object.keys(save.cards).length, dataRev].join('|');
    if (sig === binderSig && $('binderGrid') && $('binderGrid').childElementCount) return;
    binderSig = sig;
    const system = $('filterSystem').value;
    const element = $('filterElement').value;
    const q = $('search').value.trim().toLowerCase();
    const vol = VOLUMES.find(v => v.id === binderVolume);
    const volSets = vol ? new Set(vol.sets) : null;
    const list = data.cards.filter(c => {
      if (volSets && !volSets.has(c.set)) return false;
      if (binderCite && c.citeLevel !== binderCite) return false;
      if (bindTab === 'fav' && !save.fav.includes(c.id)) return false;
      if (system && c.system !== system) return false;
      if (element && c.element !== element) return false;
      if (tierFilter && c.rarity !== tierFilter) return false;
      if (q && !hayOf(c).includes(q)) return false;
      return true;
    })
    if (binderSort) {
      const dir = binderSort === 'score-desc' ? -1 : 1;
      const key = c => {
        const base = entryScore(c).total;
        if (binderSort === 'queue' && NO_TABLE.has(c.id)) return base + 999;
        return base;
      };
      const scored = list.map(c => ({ c, s: key(c) }));
      scored.sort((a, b) => (a.s - b.s) * dir);
      list.splice(0, list.length, ...scored.map(x => x.c));
    }
;
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (binderPage >= pages) binderPage = pages - 1;
    const pageList = list.slice(binderPage * PAGE_SIZE, (binderPage + 1) * PAGE_SIZE);
    renderVolumes();
    renderTierPills();
    $('tabAll').classList.toggle('is-on', bindTab === 'all');
    $('tabFav').classList.toggle('is-on', bindTab === 'fav');
    $('tabSys').classList.toggle('is-on', bindTab === 'sys');
    $('binderCount').textContent = `显示 ${list.length} / ${pool.size} · 已收录 ${Object.keys(save.cards).length} · 收藏 ${save.fav.length}`;
    const grid = $('binderGrid');
    const cardHtml = c => Face.miniCard(c, { owned: !!save.cards[c.id], fav: save.fav.includes(c.id) });
    if (bindTab === 'sys') {
      const groups = new Map();
      for (const c of list) {
        if (!groups.has(c.system)) groups.set(c.system, []);
        groups.get(c.system).push(c);
      }
      grid.innerHTML = [...groups.entries()].map(([sys, arr]) => `
        <h3 class="group-title">${sys}<span>${arr.filter(x => save.cards[x.id]).length}/${arr.length}</span></h3>
        <div class="group-grid">${arr.map(cardHtml).join('')}</div>`).join('');
    } else {
      grid.innerHTML = pageList.map(cardHtml).join('');
    }
    grid.querySelectorAll('[data-card]').forEach(b => { b.onclick = () => openCard(b.dataset.card); });
    $('binderEmpty').hidden = list.length > 0;
    $('binderEmpty').textContent = bindTab === 'fav' ? '还没有收藏 · 点开一张卡按「收藏」' : '暂无卡片';
    renderPager(bindTab === 'sys' ? 1 : pages);
  }

  function fillFilters() {
    const systems = [...new Set(data.cards.map(c => c.system))];
    const elements = [...new Set(data.cards.map(c => c.element).filter(e => e && e !== '—'))];
    $('filterSystem').innerHTML = '<option value="">全部体系</option>' + systems.map(s => `<option>${s}</option>`).join('');
    $('filterElement').innerHTML = '<option value="">全部元素</option>' + elements.map(s => `<option>${s}</option>`).join('');
    renderTierPills();
  }

  function openCard(id) {
    const c = pool.card(id);
    const owned = !!save.cards[id];
    const related = (c.related || []).map(rid => pool.card(rid)).filter(Boolean);
    const relatedHtml = related.length
      ? `<p class="muted card-related">关联：${related.map(r => r.name_cn).join('、')}</p>` : '';
    const moreHtml = artCredit(c) + plateHtml(c) + basisHtml(c) + relatedHtml;
    const body = cardMarkup(id, `<div class="result-actions">
      <button class="btn" type="button" id="cardFav">${save.fav.includes(id) ? '取消收藏' : '收藏'}</button>
      ${owned ? '' : '<button class="btn primary" type="button" id="cardBuy">兑换这张</button>'}
    </div>`, moreHtml);
    const unowned = !save.cards[c.id];
    const price = Econ.cardPrice(pool.tierIndex(c.id)) * 3;
    const buyHtml = unowned
      ? `<div class="basis-box" style="background:#f4f0fb;border-color:#e2d8f2">
           <p class="basis-title">定向兑换</p>
           <p>用 <b>${price} 星辰</b> 直接收下这张卡（市场随机价的三倍）。</p>
           <p><button class="btn" type="button" id="targetBuy">临下</button></p>
         </div>`
      : '';
    openDialog(`${c.tradition} · ${c.name_cn}`, body + buyHtml);
    const tbuy = $('targetBuy');
    if (tbuy) tbuy.onclick = () => { targetedBuy(c.id, price); $('dialog').close(); };
    $('cardFav').onclick = () => { toggleFav(id); $('dialog').close(); openCard(id); };
    const buy = $('cardBuy');
    if (buy) buy.onclick = () => { buyCard(id); $('dialog').close(); };
  }

  function buyCard(id) {
    const c = pool.card(id);
    const price = Econ.cardPrice(pool.tierIndex(id));
    if (save.cards[id]) { toast('已经有了这张'); return; }
    if (save.stardust < price) { toast('星辰不够'); return; }
    save.stardust -= price;
    save.cards[id] = 1;
    checkTrophies();
    persist(); renderAll(); toast(`兑换到「${c.name_cn}」`);
  }

  function renderQuests() {
    ensureQuests();
    const el2 = $('questList');
    if (!el2) return;
    el2.innerHTML = save.quests.items.map(item => {
      const def = Quests.def(item.id);
      if (!def) return '';
      const done = item.progress >= def.target;
      const pct = Math.round((item.progress / def.target) * 100);
      return `<div class="quest${item.claimed ? ' is-claimed' : ''}">
        <div class="quest-head"><span class="quest-name">${def.name}</span><span class="quest-count">${item.progress}/${def.target}</span></div>
        <div class="quest-bar"><i style="width:${pct}%"></i></div>
        <div class="quest-foot">
          <span class="quest-reward">+${def.reward} 星辰</span>
          <button class="btn" type="button" data-quest="${def.id}" ${done && !item.claimed ? '' : 'disabled'}>${item.claimed ? '已领取' : '领取'}</button>
        </div>
      </div>`;
    }).join('');
    el2.querySelectorAll('[data-quest]').forEach(b => {
      b.onclick = () => claimQuest(b.dataset.quest);
    });
  }

  const MILESTONES = [
    { at: 0.25, reward: 200, name: '四分之一' },
    { at: 0.5, reward: 400, name: '过半' },
    { at: 0.75, reward: 800, name: '四分之三' },
    { at: 1, reward: 2000, name: '全收集' },
  ];

  function renderMilestones() {
    const el2 = $('milestoneList');
    if (!el2) return;
    const owned = Object.keys(save.cards).length;
    const total = pool.size;
    el2.innerHTML = MILESTONES.map(m => {
      const need = Math.ceil(total * m.at);
      const done = owned >= need;
      const claimed = save.milestones.includes(m.at);
      return `<div class="milestone${claimed ? ' is-claimed' : ''}">
        <div class="ms-head"><span>${m.name}</span><b>${Math.round(m.at * 100)}%</b></div>
        <div class="ms-bar"><i style="width:${Math.min(100, Math.round((owned / need) * 100))}%"></i></div>
        <div class="ms-foot">
          <span class="ms-count">${owned}/${need}</span>
          <button class="btn" type="button" data-ms="${m.at}" ${done && !claimed ? '' : 'disabled'}>${claimed ? '已领取' : '+' + m.reward}</button>
        </div>
      </div>`;
    }).join('');
    el2.querySelectorAll('[data-ms]').forEach(b => {
      b.onclick = () => {
        const at = Number(b.dataset.ms);
        const m = MILESTONES.find(x => x.at === at);
        if (!m || save.milestones.includes(at)) return;
        if (Object.keys(save.cards).length < Math.ceil(pool.size * at)) return;
        save.milestones.push(at);
        save.stardust += m.reward;
        sfx.coin(); persist(); renderAll();
        toast(`里程碑：${m.name} +${m.reward} 星辰`);
      };
    });
  }

  function renderArchive() {
    renderMilestones();
    renderQuests();
    const setList = $('setList');
    setList.innerHTML = pool.sets.map(s => {
      const owned = s.ids.filter(id => save.cards[id]).length;
      const done = owned === s.ids.length;
      const claimed = save.setsClaimed.includes(s.id);
      const pct = Math.round((owned / s.ids.length) * 100);
      const reward = s.reward || {};
      return `<div class="set-row">
        <div class="set-head"><span class="set-name">${s.name}</span><span class="set-count">${owned} / ${s.ids.length}</span></div>
        <div class="set-bar"><i style="width:${pct}%"></i></div>
        <div class="set-foot">
          <span>${done ? (claimed ? '奖励已领取' : `成套奖励：${reward.stardust || 0} 星辰`) : `${pct}% · 还差 ${s.ids.length - owned} 张`}</span>
          <button class="btn" type="button" data-claim="${s.id}" ${done && !claimed ? '' : 'disabled'}>${claimed ? '已领取' : '领取'}</button>
        </div>
      </div>`;
    }).join('');
    setList.querySelectorAll('[data-claim]').forEach(b => {
      b.onclick = () => {
        const s = pool.set(b.dataset.claim);
        if (!s || save.setsClaimed.includes(s.id)) return;
        save.setsClaimed.push(s.id);
        save.stardust += s.reward?.stardust || 0;
        checkTrophies(); sfx.complete(); persist(); renderAll();
        toast(`「${s.name}」成套 · +${s.reward?.stardust || 0} 星辰`);
      };
    });

    const recipeList = $('recipeList');
    const inv = save.cards;
    const craftable = pool.recipes.filter(r => Synth.check(inv, r, save.stardust).ok).length;
    const note = $('craftNote');
    if (note) note.textContent = `配方 ${pool.recipes.length} 条，当前可合成 ${craftable} 条 · 需要材料卡都在图鉴里，抽到即算持有`;
    recipeList.innerHTML = pool.recipes.map(r => {
      const out = pool.card(r.output);
      const mats = r.inputs.map(id => {
        const c = pool.card(id);
        const have = inv[id] || 0;
        return `<span class="mat${have ? '' : ' lack is-link'}" data-card="${id}">${c ? c.name_cn : id}${have > 1 ? ' ×' + have : ''}</span>`;
      }).join('<span class="arrow">+</span>');
      const ok = Synth.check(inv, r, save.stardust).ok;
      return `<div class="recipe">
        <div class="recipe-head"><span class="recipe-name">${r.name}</span><span class="recipe-cost">${r.cost ? r.cost + ' 星辰' : '免费'}</span></div>
        <div class="recipe-body">${mats}<span class="arrow">→</span><span class="mat">${out.name_cn} (${out.rarity})</span></div>
        <div class="recipe-foot"><span class="muted">${r.desc}${
          ok ? '' : `　<b class="lack-hint">缺 ${r.inputs.filter(id => !inv[id]).map(id => (pool.card(id) || {}).name_cn || id).join('、') || '星辰不足'}</b>`
        }</span><button class="btn" type="button" data-craft="${r.id}" ${ok ? '' : 'disabled'}>合成</button></div>
      </div>`;
    }).join('');
    recipeList.querySelectorAll('[data-craft]').forEach(b => {
      b.onclick = () => craft(b.dataset.craft);
    });
    recipeList.querySelectorAll('.mat.is-link').forEach(el => {
      el.onclick = () => openCard(el.dataset.card);
      el.setAttribute('role', 'button');
      el.tabIndex = 0;
      el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(el.dataset.card); } };
    });
  }

  function craft(recipeId) {
    const r = pool.recipes.find(x => x.id === recipeId);
    const chk = Synth.check(save.cards, r, save.stardust);
    if (!chk.ok) { toast(chk.reason); return; }
    save.stardust -= r.cost || 0;
    Synth.apply(save.cards, r);
    const out = pool.card(r.output);
    save.cards[r.output] = (save.cards[r.output] || 0) + 1;
    save.synths += 1;
    questTrack('synth');
    gainExp(30);
    checkTrophies();
    persist(); renderAll();
    showResult({ id: r.output, isNew: true, dust: 0, tier: pool.tierIndex(r.output) });
    toast(`合成出「${out.name_cn}」`);
  }

  function renderTrophy() {
    const st = stats();
    const done = save.achieved.length;
    $('trophyCount').textContent = `${done} / ${Trophy.TROPHIES.length}`;
    $('trophyList').innerHTML = Trophy.TROPHIES.map(t => {
      const has = save.achieved.includes(t.id);
      const p = Trophy.progress(t, st);
      return `<div class="trophy${has ? ' done' : ''}">
        <span class="trophy-icon">${has ? '✓' : '·'}</span>
        <span class="trophy-main"><span class="trophy-name">${t.name}</span><span class="trophy-desc">${t.desc}</span></span>
        <span class="trophy-prog">${has ? '已获得' : p.cur + ' / ' + p.need}</span>
        <span class="trophy-bar" aria-hidden="true"><i style="width:${has ? 100 : Math.round((p.cur / p.need) * 100)}%"></i></span>
      </div>`;
    }).join('');
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function shelfCards() {
    // 每天的货架固定：用日期做种子，从 R+ 卡里取三张
    let seed = 0;
    for (const ch of todayKey()) seed = Math.imul(seed ^ ch.charCodeAt(0), 131) >>> 0;
    const rnd = Pool.rngFrom(seed || 1);
    const poolIds = pool.byTier.slice(1).flat();
    const picked = [];
    while (picked.length < 3 && picked.length < poolIds.length) {
      const id = poolIds[Math.floor(rnd() * poolIds.length)];
      if (!picked.includes(id)) picked.push(id);
    }
    return picked;
  }

  function rotateCards() {
    const slot = Math.floor(Date.now() / (6 * 3600 * 1000));
    const rnd = Pool.rngFrom(slot || 1);
    const ids = pool.byTier.slice(2).flat();
    const picked = [];
    while (picked.length < 3 && picked.length < ids.length) {
      const id = ids[Math.floor(rnd() * ids.length)];
      if (!picked.includes(id)) picked.push(id);
    }
    return picked;
  }

  function renderRotateShelf() {
    const el4 = $('rotateShelf');
    if (!el4) return;
    const ids = rotateCards();
    el4.innerHTML = ids.map(id => {
      const c = pool.card(id);
      const price = Econ.cardPrice(pool.tierIndex(id));
      const owned = !!save.cards[id];
      return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:8px">
        <div style="display:flex;justify-content:space-between"><b>${c.name_cn}</b><span class="muted">${c.rarity}</span></div>
        <div style="display:flex;gap:6px;align-items:center">${Face.face(c, { size: 64 })}<span class="muted">${c.system}</span></div>
        <button class="btn" type="button" data-rot="${id}" ${owned ? 'disabled' : ''}>${owned ? '已拥有' : price + ' 星辰'}</button>
      </div>`;
    }).join('');
    el4.querySelectorAll('[data-rot]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.rot;
        const price = Econ.cardPrice(pool.tierIndex(id));
        if (save.stardust < price) { toast('星辰不够'); return; }
        save.stardust -= price;
        grantCard(id);
        toast(`入手「${pool.card(id).name_cn}」`);
      };
    });
    const left = 6 * 3600 * 1000 - (Date.now() % (6 * 3600 * 1000));
    const hh = Math.floor(left / 3600000), mm = Math.floor((left % 3600000) / 60000);
    const t = $('rotateTimer');
    if (t) t.textContent = `· ${hh} 小时 ${mm} 分后更换`;
    clearTimeout(rotateTimer);
    rotateTimer = setTimeout(renderRotateShelf, 60000);
  }

  function renderMarket() {
    if (save.shelf.date !== todayKey()) {
      save.shelf = { date: todayKey(), free: false };
      persist();
    }
    const ids = shelfCards();
    $('shelfNote').textContent = `每天更换 · 第一张可免费领取（${save.shelf.free ? '今日已领' : '今日未领'}）`;
    $('shelf').innerHTML = ids.map((id, i) => {
      const c = pool.card(id);
      const price = i === 0 ? 0 : Econ.cardPrice(pool.tierIndex(id));
      const owned = !!save.cards[id];
      return `<div class="shop-row" style="flex-direction:column;align-items:stretch;gap:8px">
        <div style="display:flex;justify-content:space-between"><b>${c.name_cn}</b><span class="muted">${c.rarity}</span></div>
        <div style="display:flex;gap:6px;align-items:center">${Face.face(c, { size: 64 })}<span class="muted">${c.system}</span></div>
        <button class="btn" type="button" data-shelf="${id}" ${owned ? 'disabled' : ''}>${owned ? '已拥有' : price ? `用 ${price} 星辰兑换` : '免费领取'}</button>
      </div>`;
    }).join('');
    $('shelf').querySelectorAll('[data-shelf]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.shelf;
        const i = ids.indexOf(id);
        const price = i === 0 ? 0 : Econ.cardPrice(pool.tierIndex(id));
        if (i === 0 && save.shelf.free) { toast('今天的免费已经领过'); return; }
        if (save.stardust < price) { toast('星辰不够'); return; }
        save.stardust -= price;
        if (i === 0) save.shelf.free = true;
        grantCard(id);
        sfx.buy();
        toast(`入手「${pool.card(id).name_cn}」`);
      };
    });

    renderRotateShelf();

    const tiles = [
      { key: 'ten', name: '十连', sub: '第 10 抽保 SR', cost: Econ.TEN_PULL_COST },
      { key: 'rare', name: '稀有包', sub: '只出 R 及以上', cost: Econ.SHOP.rare },
      ...pool.sets.filter(s => s.ids.length >= 4).map(s => {
      const miss = setMissing(s);
      const tag = miss === 0 ? '已齐' : (miss <= 2 ? `差 ${miss} 张 · 保底` : `差 ${miss} 张`);
      return { key: 'set:' + s.id, name: s.name, sub: `${s.ids.length} 张 · ${tag}`, cost: Econ.setPackCost(s.ids.length) };
    }),
    ];
    $('shop').innerHTML = tiles.map(t => `
      <div class="pack-tile">
        <div class="tile-mark">✧</div>
        <p class="tile-name">${t.name}</p>
        <p class="tile-sub">${t.sub}</p>
        <button class="btn tile-btn" data-buy="${t.key}" type="button">${t.cost} 星辰</button>
      </div>`).join('');
    $('shop').querySelectorAll('[data-buy]').forEach(b => {
      b.onclick = () => {
        const key = b.dataset.buy;
        if (key === 'ten') tenPull(Econ.TEN_PULL_COST);
        else if (key === 'rare') drawAndShow('rare', Econ.SHOP.rare);
        else {
          const s = pool.set(key.slice(4));
          drawAndShow(key, s ? Econ.setPackCost(s.ids.length) : Econ.setPackCost(1));
        }
      };
    });

    const pl = $('pityLine');
    if (pl) pl.innerHTML = pityLine();
  }

  function renderAll() {
    renderHome();
    if (view === 'binder') renderBinder();
    if (view === 'archive') renderArchive();
    if (view === 'trophy') renderTrophy();
    if (view === 'market') renderMarket();
  }

  // ── 对话框 ──
  function targetedBuy(id, price) {
    if (save.cards[id]) { toast('已经拥有了'); return; }
    if (save.stardust < price) { toast(`还差 ${price - save.stardust} 星辰`); return; }
    save.stardust -= price;
    sfx.buy(); questTrack('exchange');
    grantCard(id);
    toast(`收下「${pool.card(id).name_cn}」`);
  }

  function basisHtml(c) {
    const n = data.notes && data.notes[c.system];
    if (!n) return '';
    const lv = { entry: '条目级', volume: '卷级', book: '仅书名' }[n.level] || n.level;
    return `<div class="basis-box"><p class="basis-title">本体系依据 · ${lv}</p><p><b>${n.work}</b></p><p class="muted">${n.version} · ${n.note}</p></div>`;
  }

  function openDialog(title, html) {
    $('dialogTitle').textContent = title;
    $('dialogBody').innerHTML = html;
    $('dialog').showModal();
  }
  $('dialogClose').onclick = () => $('dialog').close();

  $('openData').onclick = () => {
    openDialog('存档数据', `
      <p class="muted">存档只存在这台设备的浏览器里。换设备时导出这段文本或文件，再到新设备导入。</p>
      <textarea id="saveBox" spellcheck="false"></textarea>
      <div class="row">
        <button class="btn" id="exportCopy" type="button">导出并复制</button>
        <button class="btn" id="exportFile" type="button">下载文件</button>
        <button class="btn" id="importSave" type="button">导入这份数据</button>
        <button class="btn" id="clearSave" type="button">清除数据</button>
      </div>`);
    $('saveBox').value = JSON.stringify(save);
    $('exportCopy').onclick = async () => {
      const text = JSON.stringify(save);
      $('saveBox').value = text;
      try { await navigator.clipboard.writeText(text); toast('已复制'); } catch { toast('复制失败，请手动全选'); }
    };
    $('exportFile').onclick = () => {
      const blob = new Blob([JSON.stringify(save, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      a.href = URL.createObjectURL(blob);
      a.download = `symbol-gacha-save-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    };
    $('importSave').onclick = () => {
      try {
        const next = JSON.parse($('saveBox').value);
        if (!next || next.v !== SAVE_VERSION) throw new Error('版本不符');
        save = Object.assign(freshSave(), next);
        save.pity = Object.assign(Econ.newPity(), next.pity || {});
        persist(); renderAll(); $('dialog').close(); toast('已导入');
      } catch (e) { toast('存档无法识别'); }
    };
    $('clearSave').onclick = () => {
      if ($('clearSave').dataset.armed) {
        save = freshSave(); persist(); renderAll(); $('dialog').close(); toast('已清空');
      } else {
        $('clearSave').dataset.armed = '1';
        $('clearSave').textContent = '再点一次确认';
      }
    };
  };

  function renderHint() {
    const el = $('firstHint');
    if (!el) return;
    el.hidden = !!save.seenHint;
    const close = $('hintClose');
    if (close) close.onclick = () => { save.seenHint = true; persist(); el.hidden = true; };
  }

  function renderSound() {
    const b = $('soundToggle');
    b.textContent = save.sound ? '音效 开' : '音效 关';
    b.setAttribute('aria-pressed', save.sound ? 'true' : 'false');
  }
  $('soundToggle').onclick = () => {
    save.sound = !save.sound;
    persist(); renderSound();
    if (save.sound) sfx.coin();
    toast(save.sound ? '音效已开启' : '音效已关闭');
  };

  function openSettings() {
    openDialog('设置', `
      <div class="set-row"><span>音效</span><button class="btn tiny" id="setSound" type="button">${save.sound ? '开' : '关'}</button></div>
      <div class="set-row"><span>动效降级</span><button class="btn tiny" id="setMotion" type="button">${document.body.classList.contains('reduce-motion') ? '开' : '关'}</button></div>
      <div class="set-row"><span>进度存档</span><span><button class="btn tiny" id="setExport" type="button">导出</button> <button class="btn tiny" id="setImport" type="button">导入</button></span></div>
      <div class="set-row"><span>清空进度</span><button class="btn tiny" id="setReset" type="button">清空</button></div>
      <p class="muted" style="margin-top:10px">进度只存在这台设备的浏览器里；换设备请先导出。</p>`);
    $('setSound').onclick = () => { save.sound = !save.sound; persist(); renderSound(); $('setSound').textContent = save.sound ? '开' : '关'; };
    $('setMotion').onclick = () => {
      const on = document.body.classList.toggle('reduce-motion');
      $('setMotion').textContent = on ? '开' : '关';
    };
    $('setExport').onclick = () => exportSave();
    $('setImport').onclick = () => importSave();
    $('setReset').onclick = () => {
      if (!confirm('清空本机进度？导出的存档不受影响。')) return;
      localStorage.removeItem(STORE);
      location.reload();
    };
  }

  // 「说明」改成设置面板；玩法与概率说明放在里面的一节
  const OPENABOUT_SRC = null;
  function openHelp() {
    openDialog('说明', `
      <p><b>怎么玩</b></p>
      <dl class="detail-grid">
        <dt>抽卡</dt><dd>撕开一包（免费、可无限）或买十连 / 稀有包 / 成套包；稀有度 N→R→SR→SSR→UR</dd>
        <dt>收录</dt><dd>抽到的卡进图鉴，按体系分组；重复卡自动拆成星辰，新卡额外 +10</dd>
        <dt>差一张</dt><dd>某套只剩 1–2 张时，买该套卡包<b>必出缺的那张</b>（成套保底）</dd>
        <dt>定向兑换</dt><dd>任意未拥有的卡可在详情里直接兑换，价格为随机价的三倍（兜底手段）</dd>
        <dt>目标</dt><dd>每日三个委托、四档收集里程碑、21 套各自奖励，合成 30 条配方含二级链条</dd>
      </dl>
      <p style="margin-top:12px"><b>数值</b></p>
      <dl class="detail-grid">
        <dt>概率</dt><dd>Lv1：N 51% / R 30% / SR 14% / SSR 4% / UR 1%，随等级移向上限（N 39 / SR 20 / SSR 8 / UR 3）</dd>
        <dt>保底</dt><dd>10 抽内 SR+，50 抽内 SSR+；首张 UR 前 50 抽、之后 80 抽</dd>
        <dt>回收</dt><dd>N 1 / R 2 / SR 5 / SSR 20 / UR 100 星辰</dd>
        <dt>定价</dt><dd>市场随机 20–1200；定向兑换为三倍；十连 100</dd>
      </dl>
      <p style="margin-top:12px"><b>依据</b></p>
      <p>每张卡的出处标着「条目级 / 卷级 / 仅书名」，卡详情里能看到该体系的文献与版本。逐套说明见<a href="sources.html">数据来源</a>。</p>
      <p class="muted">个人非商业项目，仅作符号学与文化史的娱乐化呈现，不含任何仪式操作指导。</p>`);
  }

  $('openAbout').onclick = () => openSettings();
  const helpBtn = document.getElementById('openHelp');
  if (helpBtn) helpBtn.onclick = openHelp;

  // ── 事件 ──
  if (pack3d.ok) {
    const stage = document.querySelector('.stage');
    stage.addEventListener('pointermove', e => {
      const r = stage.getBoundingClientRect();
      pack3d.setTilt(((e.clientY - r.top) / r.height - 0.5) * -2, ((e.clientX - r.left) / r.width - 0.5) * 2);
    });
    stage.addEventListener('pointerleave', () => pack3d.setTilt(0, 0));
  }
  $('pouch').onclick = () => tearAndDraw();
  $('drawOne').onclick = () => tearAndDraw();
  $('drawTen').onclick = () => tenPull(Econ.TEN_PULL_COST);
  $('drawRare').onclick = () => drawAndShow('rare', Econ.SHOP.rare);
  $('tenClose').onclick = () => { $('tenOverlay').hidden = true; renderAll(); };
  $('tenOverlay').onclick = e => { if (e.target === $('tenOverlay')) { $('tenOverlay').hidden = true; renderAll(); } };
  $('tenAgain').onclick = () => { $('tenOverlay').hidden = true; tenPull(Econ.TEN_PULL_COST); };
  document.querySelectorAll('.dock-btn').forEach(b => { b.onclick = () => go(b.dataset.view); });
  ['filterSystem', 'filterElement'].forEach(id => { $(id).onchange = () => { binderPage = 0; renderBinder(); }; });
  $('tabAll').onclick = () => { bindTab = 'all'; binderPage = 0; renderBinder(); };
  $('tabFav').onclick = () => { bindTab = 'fav'; binderPage = 0; renderBinder(); };
  $('tabSys').onclick = () => { bindTab = 'sys'; binderPage = 0; renderBinder(); };
  $('binderEmpty').hidden = true;
  $('search').oninput = () => { binderPage = 0; renderBinder(); };
  $('skipCeremony').onclick = e => { e.stopPropagation(); if (ceremony) ceremony.skip(); };
  $('resultOverlay').onclick = e => {
    if (e.target !== $('resultOverlay')) return;
    if (revealing && ceremony) { ceremony.skip(); return; }
    $('resultOverlay').hidden = true;
  };

  // 键盘：空格撕包
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (!$('tenOverlay').hidden) { $('tenOverlay').hidden = true; renderAll(); }
      else if (!$('resultOverlay').hidden) { $('resultOverlay').hidden = true; renderAll(); }
    }
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
    if (e.code === 'Space' && !typing && !$('dialog').open && $('resultOverlay').hidden && $('tenOverlay').hidden && view === 'home') {
      e.preventDefault();
      tearAndDraw();
    }
  });

  // 首屏粒子背景
  (function stars() {
    const cv = $('fx');
    if (!cv) return;
    const ctx = cv.getContext('2d');
    let w = 0, h = 0, dots = [];
    const resize = () => {
      const r = cv.getBoundingClientRect();
      w = cv.width = r.width * devicePixelRatio;
      h = cv.height = r.height * devicePixelRatio;
      dots = Array.from({ length: 40 }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        r: (Math.random() * 1.4 + 0.4) * devicePixelRatio,
        a: Math.random(), s: 0.002 + Math.random() * 0.004,
      }));
    };
    const parts = [];
    fxBurst = () => {
      const cx = w / 2, cy = h * 0.44;
      for (let i = 0; i < 30; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
        const sp = (2 + Math.random() * 6) * devicePixelRatio;
        parts.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, r: (1 + Math.random() * 2) * devicePixelRatio });
      }
    };
    const loop = () => {
      ctx.clearRect(0, 0, w, h);
      for (const d of dots) {
        d.a += d.s;
        const o = 0.25 + Math.sin(d.a) * 0.22;
        ctx.beginPath();
        ctx.fillStyle = `rgba(217,180,90,${Math.max(0, o)})`;
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.x += p.vx; p.y += p.vy; p.vy += 0.16 * devicePixelRatio; p.vx *= 0.99; p.life -= 0.016;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        ctx.beginPath();
        ctx.fillStyle = `rgba(214,178,96,${(p.life * 0.9).toFixed(3)})`;
        ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(loop);
    };
    resize();
    addEventListener('resize', resize);
    loop();
  })();

  document.body.dataset.view = 'home';
  renderSound();
  renderHint();
  ensureQuests(); // 委托必须在首抽之前就位，否则第一次抽卡不会计数
  fillFilters();
  renderAll();

  // 自检钩子（无头浏览器用）：?smoke=phone 把布局压到 430px，&act=draw|ten|binder|archive 触发对应分流
  window.addEventListener('error', e => { document.title = 'ERR:' + (e.message || 'unknown'); });
  const sp = new URLSearchParams(location.search);
  // 自检钩子只在本地生效：线上访问不会因为带了 ?act= 就白拿卡（act=quests 会真的抽卡入库）
  const localHost = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(location.hostname)
    || location.protocol === 'file:';
  if (localHost) {
  if (sp.get('smoke') === 'phone') { // 仅为无头截图：让内容与固定层宽度等于截图宽度
    document.body.style.width = (innerWidth - 62) + 'px';
    const st = document.createElement('style');
    st.textContent = '.overlay,.dock{width:calc(100vw - 62px)!important}.wallet-mini{right:78px!important}.toast{left:calc(50% - 31px)!important}.view{animation:none!important}';
    document.head.appendChild(st);
  }
  const act = sp.get('act');
  if (sp.get('smoke') === 'audit') {
    const w = Number(sp.get('w') || 360);
    document.body.style.width = w + 'px';
    document.documentElement.style.overflowX = 'hidden';
    setTimeout(() => {
      const over = [...document.querySelectorAll('body *')]
        .filter(e => e.getBoundingClientRect().right > w + 1 && getComputedStyle(e).position !== 'fixed')
        .slice(0, 6)
        .map(e => (e.id || e.className || e.tagName).toString().slice(0, 24) + '@' + Math.round(e.getBoundingClientRect().right));
      document.title = 'W' + w + ' B' + Math.round(document.body.scrollWidth) + ' >> ' + (over.join(' | ') || 'clean');
    }, 600);
  } else if (sp.get('smoke') === 'measure') {
    setTimeout(() => {
      const over = [...document.querySelectorAll('body *')]
        .filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 8)
        .map(e => (e.id || e.className || e.tagName) + '@' + Math.round(e.getBoundingClientRect().right));
      document.title = 'W' + innerWidth + ' S' + document.documentElement.scrollWidth + ' >> ' + over.join(' | ');
    }, 300);
  } else if (act) {
    setTimeout(() => {
      if (act === 'draw') drawAndShow('base', 0);
      else if (act === 'perf') {
        const out = {};
        const nav = performance.getEntriesByType('navigation')[0] || {};
        out.dcl = Math.round(nav.domContentLoadedEventEnd || 0);
        out.load = Math.round(nav.loadEventEnd || 0);
        bindTab = 'all'; tierFilter = ''; binderVolume = ''; binderSort = ''; binderCite = ''; binderPage = 0;
        const t0 = performance.now();
        renderBinder();
        out.binder = Math.round(performance.now() - t0);
        const t1 = performance.now();
        for (let i = 0; i < 3; i++) renderBinder();
        out.binder3 = Math.round(performance.now() - t1);
        const t2 = performance.now();
        for (let i = 0; i < 20; i++) openCard(data.cards[i].id);
        out.card20 = Math.round(performance.now() - t2);
        $('dialog').close();
        const t3 = performance.now();
        showResult({ id: data.cards[0].id, isNew: true, dust: 0, tier: 1 });
        out.result = Math.round(performance.now() - t3);
        const t4 = performance.now();
        binderSort = 'score-desc'; renderBinder();
        out.sortBinder = Math.round(performance.now() - t4);
        binderSort = '';
        const t5 = performance.now();
        tenPull(0); $('tenOverlay').hidden = true;
        out.ten = Math.round(performance.now() - t5);
        { const a = performance.now(); applyDraw('base', 10); out.tenApply = Math.round(performance.now() - a); }
        { const a = performance.now(); persist(); out.persist1 = Math.round(performance.now() - a); }
        { const a = performance.now(); renderHome(); out.home1 = Math.round(performance.now() - a); }
        { const a = performance.now(); renderBinder(); out.binder1 = Math.round(performance.now() - a); }
        { const a = performance.now(); const list = data.cards.slice(0, 10).map(c => Face.miniCard(c, { owned: true })); $('tenGrid').innerHTML = list.join(''); out.grid10 = Math.round(performance.now() - a); }
        const t6 = performance.now();
        for (let i = 0; i < 5; i++) { go('binder'); go('home'); }
        out.viewSwitch5 = Math.round(performance.now() - t6);
        document.title = 'PERF ' + JSON.stringify(out);
        try { fetch('/perf', { method: 'POST', body: JSON.stringify(out) }); } catch {}
      }
      else if (act === 'view') go(sp.get('v') || 'binder');
      else if (act === 'card') {
        const want = sp.get('set') || 'set-egypt';
        const wantId = sp.get('id');
        const c = wantId ? data.cards.find(x => x.id === wantId) : data.cards.find(x => x.set === want);
        if (c) openCard(c.id);
        document.title = 'CARD ' + (c ? c.name_cn : 'none');
      }
      else if (act === 'tear') tearAndDraw();
      else if (act === 'ten') tenPull(0);
      else if (act === 'ur') {
        showResult({ id: 'alch-stone', isNew: true, dust: 0, tier: 4 });
      } else if (act === 'glyphs') {
        const seen = new Set(); const picks = [];
        for (const c of data.cards) { if (seen.has(c.system)) continue; seen.add(c.system); picks.push(c); }
        const box = document.createElement('div');
        box.id = 'glyphSheet';
        box.style.cssText = 'position:fixed;inset:0;z-index:99;background:#f7f5ef;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;padding:10px;overflow:auto';
        box.innerHTML = picks.map(c => `<div style="text-align:center;font-size:10px;color:#6b6058">${Face.face(c, { size: 96 })}<div>${c.system}</div></div>`).join('');
        document.body.appendChild(box);
      } else if (act === 'tenshare') {
        const list = [...Array(10)].map(() => { const id = pool.draw('base', Econ.levelOdds(1), 0, rng); return { id, isNew: true, dust: 0 }; });
        renderTenImage(list).then(u => { document.title = 'TENSHARE ' + u.length + ' chars'; }).catch(e => { document.title = 'TENSHARE-ERR ' + e.message; });
      } else if (act === 'share') {
        renderCardImage('alch-stone').then(u => { document.title = 'SHARE ' + u.length + ' chars'; }).catch(e => { document.title = 'SHARE-ERR ' + e.message; });
      } else if (act === 'urshot') {
        showResult({ id: 'alch-stone', isNew: true, dust: 0, tier: 4 });
        const c = $('cutin'); if (c) { clearTimeout(cutTimer); c.hidden = false; c.style.animation = 'none'; c.style.opacity = 1; } // 仅用于截图定格
      } else if (act === 'data') {
        $('openData').click();
        document.title = 'DATA ' + ($('saveBox') ? $('saveBox').value.length : -1) + ' chars';
      } else if (act === 'buy') {
        go('market');
        setTimeout(() => {
          const btn = $('shop').querySelector('[data-buy="set:set-runes"]');
          const set = pool.set('set-runes');
          const before = save.stardust;
          if (btn) btn.click();
          document.title = `BUY before=${before} after=${save.stardust} ids=${set ? set.ids.length : -1} pulled=${save.pulls}`;
        }, 150);
      } else if (act === 'export') {
        const raw = localStorage.getItem(STORE);
        document.title = 'SAVE ' + (raw ? raw.length : 0) + 'B u=' + (raw ? (JSON.parse(raw).cards ? Object.keys(JSON.parse(raw).cards).length : 0) : 0);
      } else if (act === 'flow') {
        drawAndShow('base', 0);
        setTimeout(() => {
          $('resultOverlay').hidden = true;
          tenPull(Econ.TEN_PULL_COST);
          setTimeout(() => {
            const s = save;
            document.title = 'FLOW u=' + Object.keys(s.cards).length + ' d=' + s.stardust + ' lv=' + levelState().level + ' pulls=' + s.pulls;
          }, 300);
        }, 400);
      }
      else if (act === 'ten') tenPull(Econ.TEN_PULL_COST);
      else if (act === 'help') { openHelp(); }
      else if (act === 'pity') {
        const sid = 'set-metals';
        const set = pool.set(sid);
        set.ids.forEach((id, i) => { if (i > 1) save.cards[id] = 1; });   // 只剩前 2 张未拥有
        const missing = set.ids.filter(id => !save.cards[id]);
        const got = [];
        for (let i = 0; i < 3; i++) { const pid = pitySetDraw('set:' + sid); got.push(pid); }
        document.title = 'PITY ' + (got.every(x => missing.includes(x)) ? 'OK' : 'FAIL') + ' ' + got.join(',');
      }
      else if (act === 'dialog') { openCard(sp.get('id') || data.cards[0].id); }
      else if (act === 'binder') { if (sp.get('sort')) binderSort = sp.get('sort'); if (sp.get('cite')) binderCite = sp.get('cite'); go('binder'); }
      else if (act === 'binder-sys') { go('binder'); bindTab = 'sys'; renderBinder(); }
      else if (act === 'archive') go('archive');
      else if (act === 'quests') {
        for (let i = 0; i < 5; i++) { const id = pool.draw('base', Econ.levelOdds(1), 0, rng); const t = pool.tierIndex(id); collect(id); questTrack('draw'); if (t === 4) questTrack('ur'); }
        go('archive');
        document.title = 'QUESTS ' + save.quests.items.map(i => i.id + ':' + i.progress).join(',');
      }
      else if (act === 'trophy') go('trophy');
      else if (act === 'market') go('market');
    }, 200);
  }

  }

  window.__mystica = { pool, save: () => save, stats }; // 便于本地调试
})().catch(err => {
  document.body.insertAdjacentHTML('afterbegin', `<pre style="color:#f88;padding:16px">加载失败：${err.message}</pre>`);
});

