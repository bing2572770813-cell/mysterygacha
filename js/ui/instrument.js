/* 浑天星盘 · 秘仪共鸣器（按需懒加载）：
   实时天象月相 + 可拨动黄铜星盘 + 持牌程序化 WebAudio 炼金乐器 + 三元共鸣仪式。
   零外部资产，遵循静音开关与弱化动效（prefers-reduced-motion / body.reduce-motion）。 */

const SYNODIC_DAYS = 29.53058867;
const NEW_MOON_EPOCH_MS = Date.UTC(2000, 0, 6, 18, 14, 0);

export const LUNAR_PHASES = [
  { key: 'new', name: '朔月', omen: '万象归寂，宜启新契', angle: 0 },
  { key: 'waxing-crescent', name: '蛾眉月', omen: '微芒初萌，宜蓄星念', angle: 45 },
  { key: 'first-quarter', name: '上弦月', omen: '半壁明暗，宜决疑途', angle: 90 },
  { key: 'waxing-gibbous', name: '盈凸月', omen: '光华渐满，宜聚灵韵', angle: 135 },
  { key: 'full', name: '满月', omen: '银盘圆满，共鸣至极', angle: 180 },
  { key: 'waning-gibbous', name: '亏凸月', omen: '余晖沉淀，宜悟旧符', angle: 225 },
  { key: 'last-quarter', name: '下弦月', omen: '澄明内省，宜析本源', angle: 270 },
  { key: 'waning-crescent', name: '残月', omen: '星霜将尽，宜藏秘印', angle: 315 },
];

// 迦勒底行星序（古典占星行星时）
export const PLANETS = [
  { id: 'saturn', name: '土星', sigil: '♄', element: '土', freq: 147.85, color: '#8ab89a' },
  { id: 'jupiter', name: '木星', sigil: '♃', element: '木', freq: 183.58, color: '#6ec4a7' },
  { id: 'mars', name: '火星', sigil: '♂', element: '火', freq: 144.72, color: '#e57a5c' },
  { id: 'sun', name: '太阳', sigil: '☉', element: '金', freq: 126.22, color: '#e8c166' },
  { id: 'venus', name: '金星', sigil: '♀', element: '风', freq: 221.23, color: '#b497ff' },
  { id: 'mercury', name: '水星', sigil: '☿', element: '以太', freq: 141.27, color: '#d7a2ff' },
  { id: 'moon', name: '月亮', sigil: '☽', element: '水', freq: 210.42, color: '#7cc4f5' },
];

// 星期日(0)..星期六(6) 对应的主星在 PLANETS 中的下标
const DAY_RULER_IDX = [3, 6, 2, 5, 1, 4, 0];

const ELEMENT_PROFILES = {
  火: { key: '火', wave: 'sawtooth', cutoff: 1450, color: '#f07d56', ratios: [1, 1.067, 1.25, 1.333, 1.5, 1.6, 1.875] },
  水: { key: '水', wave: 'sine', cutoff: 2600, color: '#74c0f7', ratios: [1, 1.125, 1.25, 1.406, 1.5, 1.688, 1.875] },
  风: { key: '风', wave: 'triangle', cutoff: 2100, color: '#b99cff', ratios: [1, 1.125, 1.2, 1.333, 1.5, 1.6, 1.8] },
  土: { key: '土', wave: 'triangle', cutoff: 980, color: '#8cc08e', ratios: [1, 1.125, 1.2, 1.333, 1.5, 1.667, 1.8] },
  木: { key: '木', wave: 'sine', cutoff: 1900, color: '#64c79f', ratios: [1, 1.125, 1.25, 1.5, 1.667, 2.0, 2.25] },
  金: { key: '金', wave: 'triangle', cutoff: 3200, color: '#ebd07a', ratios: [1, 1.125, 1.26, 1.414, 1.587, 1.782, 2.0] },
  以太: { key: '以太', wave: 'sine', cutoff: 3600, color: '#df9cff', ratios: [1, 1.125, 1.25, 1.406, 1.587, 1.782, 2.0] },
};

const RARITY_HARMONICS = { N: 1, R: 2, SR: 3, SSR: 4, UR: 5 };
const GENERATIVE_PAIRS = new Set(['木火', '火土', '土金', '金水', '水木', '风火', '水风', '火以太', '金以太', '水以太']);
const TENSION_PAIRS = new Set(['水火', '火水', '金木', '木金', '土水', '水土', '风土', '土风']);

function hashStr(s) {
  let h = 2166136261;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function normalizeElement(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '—') return '以太';
  for (const k of ['火', '水', '风', '土', '木', '金', '以太']) {
    if (s.includes(k)) return k;
  }
  if (s.includes('阴阳') || s.includes('五元素')) return '以太';
  return '以太';
}

export function getCelestialState(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const ms = Number.isFinite(d.getTime()) ? d.getTime() : Date.now();
  const daysSince = (ms - NEW_MOON_EPOCH_MS) / 86400000;
  const cycle = ((daysSince % SYNODIC_DAYS) + SYNODIC_DAYS) % SYNODIC_DAYS;
  const phase = cycle / SYNODIC_DAYS; // 0..1
  const illumination = Math.round(((1 - Math.cos(phase * Math.PI * 2)) / 2) * 100);
  const idx = Math.floor(((phase + 1 / 16) % 1) * 8);
  const lunar = LUNAR_PHASES[idx] || LUNAR_PHASES[0];

  const dow = d.getDay();
  const hour = d.getHours();
  const startIdx = DAY_RULER_IDX[dow] ?? 3;
  // 自日出(约 6 时)起算行星时，避免午夜跳变感
  const offset = (hour - 6 + 24) % 24;
  const planet = PLANETS[(startIdx + offset) % PLANETS.length];

  return {
    phase,
    lunarAge: Number(cycle.toFixed(2)),
    illumination,
    waxing: phase < 0.5,
    lunar,
    planet,
    element: planet.element,
    hour,
    siderealAngle: (phase * Math.PI * 2) + ((hour / 24) * Math.PI * 2),
  };
}

export function cardVoiceSpec(card) {
  const c = card || {};
  const element = normalizeElement(c.element);
  const profile = ELEMENT_PROFILES[element] || ELEMENT_PROFILES['以太'];
  const h = hashStr(c.id || c.name_cn || 'mystica');
  const num = Number.parseInt(String(c.number || ''), 10);
  const degree = Number.isFinite(num) ? Math.abs(num) % profile.ratios.length : h % profile.ratios.length;
  const octaveBase = 220 * Math.pow(2, ((h % 5) - 2) / 12);
  const freq = Number((octaveBase * profile.ratios[degree]).toFixed(2));
  const harmonics = RARITY_HARMONICS[String(c.rarity || 'N').toUpperCase()] || 1;
  return {
    element,
    freq,
    wave: profile.wave,
    cutoff: profile.cutoff,
    color: profile.color,
    harmonics,
    degree,
  };
}

export function analyzeConjunction(cards, celestial = getCelestialState()) {
  const list = (Array.isArray(cards) ? cards : []).filter(Boolean).slice(0, 3);
  if (!list.length) {
    return {
      title: `${celestial.lunar.name} · 静默星盘`,
      relation: '待启',
      harmony: 60,
      lines: [celestial.lunar.omen],
      elements: [],
      celestialMatch: false,
    };
  }
  const elements = list.map(c => normalizeElement(c.element));
  const uniqEl = [...new Set(elements)];
  const celestialMatch = list.some(c =>
    normalizeElement(c.element) === celestial.element
    || String(c.planet || '').includes(celestial.planet.name));

  let relation = '万象汇流';
  let harmony = 74;
  if (uniqEl.length === 1) {
    relation = '同元共鸣';
    harmony = 91;
  } else {
    let gen = 0;
    let ten = 0;
    for (let i = 0; i < elements.length; i++) {
      for (let j = i + 1; j < elements.length; j++) {
        const pair = elements[i] + elements[j];
        const rev = elements[j] + elements[i];
        if (GENERATIVE_PAIRS.has(pair) || GENERATIVE_PAIRS.has(rev)) gen++;
        if (TENSION_PAIRS.has(pair) || TENSION_PAIRS.has(rev)) ten++;
      }
    }
    if (gen > ten) { relation = '相生流转'; harmony = 86; }
    else if (ten > 0) { relation = '阴阳激荡'; harmony = 82; }
  }
  if (celestialMatch) harmony = Math.min(99, harmony + 7);
  if (celestial.illumination >= 85) harmony = Math.min(99, harmony + 2);

  const elPhrase = uniqEl.length === 1
    ? `纯${uniqEl[0]}星印`
    : `${uniqEl.slice(0, 2).join('与')}之合`;
  const title = `${celestial.lunar.name} · ${celestial.planet.name}时刻 · ${elPhrase}`;

  const lines = list.map((c, i) => {
    const role = ['启印', '承脉', '归元'][i] || '星印';
    const frag = String(c.flavor || c.meaning || '').trim().replace(/[。！!]+$/, '');
    const snippet = frag.length > 36 ? frag.slice(0, 36) + '…' : frag;
    return `${role}【${c.name_cn}】${snippet ? '——' + snippet : ''}`;
  });
  const tail = celestialMatch
    ? `此刻正值${celestial.planet.name}（${celestial.planet.sigil}）当值，星盘与你手中的${celestial.element}脉同频共振。`
    : `${celestial.lunar.omen}；三枚符号在${celestial.planet.name}光晕下结成「${relation}」之象。`;
  lines.push(tail);

  return { title, relation, harmony, lines, elements, celestialMatch };
}

/* ── 以下为浏览器交互层（样式注入 + WebAudio 炼金合成器 + Retina 星盘画布） ── */

let overlayEl = null;
let openState = null;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function isReducedMotion() {
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
  } catch {}
  return Boolean(document.body && document.body.classList.contains('reduce-motion'));
}

function shortGlyph(card) {
  const g = String(card?.glyph || '').trim();
  if (g && !g.startsWith('svg:') && g.length <= 4) return g;
  return String(card?.name_cn || '✧').slice(0, 1);
}

export function pickOrbitCards(pool, save, pageOffset = 0) {
  const ownedIds = Object.keys(save?.cards || {});
  const favSet = new Set(save?.fav || []);
  const rank = { UR: 4, SSR: 3, SR: 2, R: 1, N: 0 };
  let source = ownedIds
    .map(id => pool.card(id))
    .filter(c => c && c.id && c.name_cn)
    .sort((a, b) => {
      const fa = favSet.has(a.id) ? 1 : 0;
      const fb = favSet.has(b.id) ? 1 : 0;
      if (fb !== fa) return fb - fa;
      const ra = rank[a.rarity] || 0;
      const rb = rank[b.rarity] || 0;
      if (rb !== ra) return rb - ra;
      return a.id.localeCompare(b.id);
    });

  let isArchetype = false;
  if (source.length < 7) {
    isArchetype = ownedIds.length === 0;
    const seen = new Set(source.map(c => c.id));
    const archetypes = ['rune-fehu', 'egypt-ankh', 'alch-quint', 'metal-gold', 'tao-hetu', 'egypt-eye-ra', 'rune-dagaz'];
    for (const id of archetypes) {
      const c = pool.card(id);
      if (c && c.id && c.name_cn && !seen.has(c.id)) { source.push(c); seen.add(c.id); }
    }
    const allCards = Array.isArray(pool.raw?.cards)
      ? pool.raw.cards
      : (pool.cards instanceof Map ? [...pool.cards.values()] : []);
    for (const c of allCards) {
      if (source.length >= 7) break;
      if (c && c.id && c.name_cn && !seen.has(c.id)) { source.push(c); seen.add(c.id); }
    }
  }
  const n = source.length;
  const start = ((pageOffset * 7) % Math.max(1, n));
  const picked = [];
  for (let i = 0; i < Math.min(7, n); i++) {
    picked.push(source[(start + i) % n]);
  }
  return { cards: picked, totalOwned: ownedIds.length, isArchetype };
}

function createSynth(isMutedFn) {
  let ac = null;
  let master = null;
  let analyser = null;
  let droneNodes = null;
  let droneOn = false;
  let droneStopTimer = 0;

  const ensure = () => {
    if (isMutedFn && isMutedFn()) return null;
    if (ac) {
      if (ac.state === 'suspended') ac.resume().catch(() => {});
      return ac;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      ac = new Ctor();
      master = ac.createGain();
      master.gain.value = 0.72;
      analyser = ac.createAnalyser();
      analyser.fftSize = 128;
      master.connect(analyser);
      analyser.connect(ac.destination);
    } catch {
      ac = null;
    }
    return ac;
  };

  const playNote = (freq, { wave = 'sine', cutoff = 2000, dur = 0.75, gain = 0.08, delay = 0, detune = 0 } = {}) => {
    const ctx = ensure();
    if (!ctx || !master) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const flt = ctx.createBiquadFilter();
    const env = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(Math.max(40, freq), now);
    if (detune) osc.detune.setValueAtTime(detune, now);
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(cutoff, now);
    flt.frequency.exponentialRampToValueAtTime(Math.max(220, cutoff * 0.32), now + dur);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gain, now + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(flt);
    flt.connect(env);
    env.connect(master);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  };

  const pluckCard = card => {
    const spec = cardVoiceSpec(card);
    playNote(spec.freq, { wave: spec.wave, cutoff: spec.cutoff, dur: 0.95, gain: 0.095 });
    if (spec.harmonics >= 2) {
      playNote(spec.freq * 1.5, { wave: 'sine', cutoff: spec.cutoff * 1.1, dur: 0.85, gain: 0.048, delay: 0.035 });
    }
    if (spec.harmonics >= 3) {
      playNote(spec.freq * 2, { wave: 'triangle', cutoff: 3400, dur: 0.9, gain: 0.034, delay: 0.075, detune: 5 });
    }
    if (spec.harmonics >= 4) {
      playNote(spec.freq * 2.5, { wave: 'sine', cutoff: 4200, dur: 1.05, gain: 0.025, delay: 0.12 });
    }
    if (spec.harmonics >= 5) {
      playNote(spec.freq * 3, { wave: 'sine', cutoff: 4800, dur: 1.25, gain: 0.02, delay: 0.17, detune: -6 });
    }
    return spec;
  };

  const gearTick = () => {
    playNote(1320 + Math.random() * 180, { wave: 'triangle', cutoff: 2600, dur: 0.035, gain: 0.018 });
  };

  const alignChime = baseFreq => {
    playNote(baseFreq * 2, { wave: 'sine', cutoff: 3000, dur: 0.48, gain: 0.05 });
    playNote(baseFreq * 3, { wave: 'sine', cutoff: 3800, dur: 0.56, gain: 0.032, delay: 0.06 });
  };

  const ritualChord = cards => {
    const specs = cards.map(cardVoiceSpec);
    specs.forEach((sp, i) => {
      playNote(sp.freq * 0.5, { wave: 'sine', cutoff: 900, dur: 1.8, gain: 0.06, delay: i * 0.14 });
      playNote(sp.freq, { wave: sp.wave, cutoff: sp.cutoff, dur: 1.5, gain: 0.075, delay: i * 0.14 + 0.06 });
      playNote(sp.freq * 1.5, { wave: 'sine', cutoff: 3200, dur: 1.4, gain: 0.04, delay: i * 0.14 + 0.14 });
      playNote(sp.freq * 2, { wave: 'triangle', cutoff: 4000, dur: 1.3, gain: 0.026, delay: 0.6 + i * 0.08 });
    });
  };

  const stopDrone = () => {
    droneOn = false;
    if (droneStopTimer) { clearTimeout(droneStopTimer); droneStopTimer = 0; }
    if (!droneNodes) return;
    try {
      const now = ac ? ac.currentTime : 0;
      droneNodes.gain.gain.cancelScheduledValues(now);
      droneNodes.gain.gain.linearRampToValueAtTime(0.0001, now + 0.25);
      const old = droneNodes;
      droneStopTimer = setTimeout(() => {
        droneStopTimer = 0;
        for (const o of old.oscs) { try { o.stop(); } catch {} }
        try { old.gain.disconnect(); } catch {}
      }, 300);
    } catch {}
    droneNodes = null;
  };

  const toggleDrone = celestial => {
    if (droneOn) { stopDrone(); return false; }
    const ctx = ensure();
    if (!ctx || !master) return false;
    const base = celestial.planet.freq;
    const gain = ctx.createGain();
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 540;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.045, ctx.currentTime + 0.8);

    const oscs = [
      [base, 'sine', 0],
      [base * 1.5, 'sine', 4],
      [base * 2, 'triangle', -5],
    ].map(([f, type, detune]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = detune;
      o.connect(flt);
      o.start();
      return o;
    });
    flt.connect(gain);
    gain.connect(master);
    droneNodes = { oscs, gain, flt };
    droneOn = true;
    return true;
  };

  const sampleWave = out => {
    if (!analyser) return false;
    analyser.getByteTimeDomainData(out);
    return true;
  };

  const suspend = () => {
    if (ac && ac.state === 'running' && typeof ac.suspend === 'function') {
      ac.suspend().catch(() => {});
    }
  };

  const resume = () => {
    if (ac && ac.state === 'suspended' && (!isMutedFn || !isMutedFn()) && typeof ac.resume === 'function') {
      ac.resume().catch(() => {});
    }
  };

  const destroy = () => {
    stopDrone();
    if (droneStopTimer) { clearTimeout(droneStopTimer); droneStopTimer = 0; }
    if (ac && typeof ac.close === 'function') {
      try { ac.close(); } catch {}
    }
    ac = null;
    master = null;
    analyser = null;
  };

  return { pluckCard, gearTick, alignChime, ritualChord, toggleDrone, stopDrone, isDroneOn: () => droneOn, sampleWave, suspend, resume, destroy };
}

function ensureAstrolabeStyle() {
  if (document.getElementById('mystica-instrument-style')) return;
  const st = document.createElement('style');
  st.id = 'mystica-instrument-style';
  st.textContent = `
.astral-ov{position:fixed;inset:0;z-index:60;display:flex;flex-direction:column;background:radial-gradient(120% 80% at 50% 18%,#241d38 0%,#120f1c 58%,#0a0811 100%);color:#f4ecdb;overflow:auto;animation:ast-in .28s cubic-bezier(.2,.8,.2,1)}
.astral-ov[hidden]{display:none}
@keyframes ast-in{from{opacity:0;transform:scale(.985)}to{opacity:1;transform:none}}
.astral-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px 8px;max-width:860px;width:100%;margin:0 auto}
.astral-sky{display:flex;align-items:center;gap:10px;min-width:0}
.astral-moon{width:28px;height:28px;flex:0 0 28px;border-radius:50%;box-shadow:0 0 18px rgba(232,193,102,.35)}
.astral-meta{min-width:0}
.astral-meta b{display:block;font-family:var(--serif);font-size:15px;letter-spacing:.08em;color:#f5deb0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.astral-meta span{display:block;font-size:11.5px;color:#b8ae9f;letter-spacing:.04em}
.astral-top-btns{display:flex;align-items:center;gap:8px;flex:0 0 auto}
.astral-pill{min-height:34px;padding:5px 12px;border-radius:999px;border:1px solid rgba(217,180,90,.36);background:rgba(255,248,230,.07);color:#f2e4c4;font-size:12px;letter-spacing:.04em;transition:background .16s,border-color .16s,box-shadow .16s}
.astral-pill:hover{background:rgba(217,180,90,.18);border-color:rgba(232,193,102,.7)}
.astral-pill.is-on{background:rgba(217,180,90,.24);border-color:#e8c166;color:#fff4d4;box-shadow:0 0 18px rgba(232,193,102,.28)}
.astral-close{width:36px;height:36px;border-radius:50%;border:1px solid rgba(217,180,90,.32);background:rgba(255,255,255,.06);color:#f2e4c4;font-size:20px;line-height:1;display:grid;place-items:center}
.astral-close:hover{background:rgba(255,255,255,.14);border-color:#e8c166}
.astral-body{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:4px 16px 20px;max-width:860px;width:100%;margin:0 auto;gap:12px}
.astral-stage{position:relative;width:min(350px,84vw);aspect-ratio:1/1;touch-action:none;user-select:none;cursor:grab;transition:width .24s ease}
.astral-ov.has-oracle .astral-stage{width:min(270px,74vw)}
.astral-stage.is-dragging{cursor:grabbing}
.astral-canvas{width:100%;height:100%;display:block}
.astral-whisper{min-height:22px;font-family:var(--serif);font-size:13px;color:#e8d7b2;text-align:center;letter-spacing:.04em;max-width:46ch;margin:0}
.astral-whisper em{font-style:normal;color:#e8c166}
.astral-altar{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;width:min(460px,100%)}
.astral-slot{min-height:54px;padding:7px 10px;border-radius:12px;border:1px dashed rgba(217,180,90,.34);background:rgba(255,250,238,.04);color:#c7bba8;display:flex;align-items:center;gap:8px;text-align:left;transition:border-color .18s,background .18s,transform .18s}
.astral-slot.is-filled{border-style:solid;border-color:rgba(232,193,102,.65);background:rgba(217,180,90,.12);color:#fbf3e1}
.astral-slot:hover{border-color:#e8c166;background:rgba(217,180,90,.16)}
.astral-slot-g{width:30px;height:30px;flex:0 0 30px;border-radius:50%;display:grid;place-items:center;background:rgba(217,180,90,.16);border:1px solid rgba(232,193,102,.45);font-family:var(--serif);font-size:15px;color:#f7e2ad}
.astral-slot-t{min-width:0}
.astral-slot-t b{display:block;font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.astral-slot-t small{display:block;font-size:10.5px;color:#b8ae9f}
.astral-controls{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;width:min(480px,100%)}
.astral-btn{min-height:38px;padding:7px 14px;border-radius:999px;border:1px solid rgba(217,180,90,.38);background:rgba(255,250,240,.06);color:#f3e7ce;font-size:12.5px;letter-spacing:.04em;transition:all .16s}
.astral-btn:hover{background:rgba(217,180,90,.18);border-color:#e8c166}
.astral-btn.primary{background:linear-gradient(135deg,#b58934,#e2be68 55%,#a87c2a);color:#1d1508;border-color:#f3d98d;font-weight:700;box-shadow:0 8px 24px -10px rgba(232,193,102,.7)}
.astral-btn.primary:hover{filter:brightness(1.06)}
.astral-tip{margin:0;font-size:11px;color:#9d9284;text-align:center;letter-spacing:.03em}
.astral-oracle{width:min(520px,100%);padding:14px 16px;border-radius:16px;border:1px solid rgba(232,193,102,.52);background:linear-gradient(180deg,rgba(36,28,54,.92),rgba(20,16,32,.95));box-shadow:0 18px 42px -18px rgba(0,0,0,.75),inset 0 1px 0 rgba(255,244,212,.14);animation:ast-in .32s ease}
.astral-oracle[hidden]{display:none}
.astral-oracle-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.astral-oracle-head h3{margin:0;font-family:var(--serif);font-size:15.5px;color:#f6dfa5;letter-spacing:.05em}
.astral-badge{font-size:11px;padding:2px 9px;border-radius:999px;background:rgba(232,193,102,.18);border:1px solid rgba(232,193,102,.48);color:#f7e2ad}
.astral-oracle-lines{margin:0;padding:0;list-style:none;display:grid;gap:5px;font-size:12.5px;line-height:1.65;color:#e6dcc9}
.astral-oracle-lines li:last-child{margin-top:4px;padding-top:6px;border-top:1px solid rgba(217,180,90,.22);color:#d7c7a6;font-style:italic}
.astral-oracle-act{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.astral-oracle-act .astral-btn{flex:1 1 140px}
@media (max-width:480px){
  .astral-head{padding:10px 12px 4px}
  .astral-stage{width:min(330px,86vw)}
  .astral-altar{gap:6px}
  .astral-slot{padding:6px 7px;min-height:48px}
  .astral-slot-g{width:26px;height:26px;flex-basis:26px;font-size:13px}
}
@media (prefers-reduced-motion:reduce){.astral-ov,.astral-oracle{animation:none!important}}
body.reduce-motion .astral-ov,body.reduce-motion .astral-oracle{animation:none!important}
`;
  document.head.appendChild(st);
}

function lunarSvg(phase) {
  // phase: 0=new, 0.5=full
  const illum = (1 - Math.cos(phase * Math.PI * 2)) / 2;
  const rx = Math.abs(1 - 2 * illum) * 11;
  const waxing = phase < 0.5;
  const sweep1 = waxing ? 1 : 0;
  const sweep2 = (illum > 0.5) ? (waxing ? 1 : 0) : (waxing ? 0 : 1);
  return `<svg viewBox="0 0 28 28" aria-hidden="true">
    <circle cx="14" cy="14" r="11.5" fill="#181426" stroke="#d9b45a" stroke-width="1.2"/>
    <path d="M14 2.5 A11.5 11.5 0 0 ${sweep1} 14 25.5 A${rx.toFixed(2)} 11.5 0 0 ${sweep2} 14 2.5 Z" fill="#f5deb0"/>
  </svg>`;
}

const BG_LANDMARK_SEL = '.top-bar, header.hero, main#main, nav.dock, footer.foot';
const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

function setBackgroundInert(inert) {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
  if (!inert) {
    const resOv = document.getElementById('resultOverlay');
    const tenOv = document.getElementById('tenOverlay');
    if ((resOv && !resOv.hidden) || (tenOv && !tenOv.hidden)) return;
  }
  document.querySelectorAll(BG_LANDMARK_SEL).forEach(el => {
    if (inert) {
      el.setAttribute('aria-hidden', 'true');
      el.inert = true;
    } else {
      el.removeAttribute('aria-hidden');
      el.inert = false;
    }
  });
}

function getModalFocusables(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  return [...root.querySelectorAll(FOCUSABLE_SEL)].filter(el => {
    if (el.hidden || el.disabled) return false;
    if (el.closest && el.closest('[hidden], [aria-hidden="true"]')) return false;
    if (typeof el.getClientRects === 'function') return el.getClientRects().length > 0;
    return true;
  });
}

export function isAstrolabeOpen() {
  return Boolean(openState && overlayEl && !overlayEl.hidden);
}

export function closeAstrolabe() {
  if (!openState) return;
  const st = openState;
  openState = null;
  if (st.rafId) cancelAnimationFrame(st.rafId);
  if (st.timerId) clearTimeout(st.timerId);
  if (st.onKey) document.removeEventListener('keydown', st.onKey);
  if (st.onResize) window.removeEventListener('resize', st.onResize);
  if (st.onVis) document.removeEventListener('visibilitychange', st.onVis);
  st.synth.destroy();
  if (overlayEl) {
    overlayEl.hidden = true;
    overlayEl.classList.remove('has-oracle');
  }
  setBackgroundInert(false);
  if (st.restoreEl && typeof st.restoreEl.focus === 'function') {
    try { st.restoreEl.focus({ preventScroll: true }); } catch {}
  }
}

export function openAstrolabe({ pool, save, isMuted, onOpenCard, onDrawWithOmen, restoreEl } = {}) {
  if (!pool) return;
  if (isAstrolabeOpen()) return;
  ensureAstrolabeStyle();

  const celestial = getCelestialState();
  const synth = createSynth(isMuted);

  if (!overlayEl) {
    overlayEl = document.createElement('div');
    overlayEl.id = 'astralOverlay';
    overlayEl.className = 'astral-ov';
    overlayEl.setAttribute('role', 'dialog');
    overlayEl.setAttribute('aria-modal', 'true');
    overlayEl.setAttribute('aria-label', '浑天星盘 · 秘仪共鸣器');
    overlayEl.hidden = true;
    document.body.appendChild(overlayEl);
  }

  let pageOffset = 0;
  let orbit = pickOrbitCards(pool, save, pageOffset);
  let orbitSpecs = orbit.cards.map(cardVoiceSpec);
  let ringAngle = 0;
  let ringVel = 0;
  let outerAngle = celestial.siderealAngle * 0.2;
  let lastTickStep = 0;
  let ritualPulse = 0;
  let alignedIdx = -1;
  let lastAlignedIdx = -1;
  let selected = []; // up to 3 cards
  let selectedSet = new Set();
  const syncSelectedSet = () => { selectedSet = new Set(selected.map(s => s.id)); };
  const ripples = []; // { x, y, r, maxR, color, alpha }
  const chords = []; // { fromIdx, toIdx, color, alpha }
  let lastPluckedIdx = -1;
  const waveData = new Uint8Array(64);

  // 72 刻度与 64 点声波查找表（消除每帧 272 次三角函数运算）
  const DIAL_COS = new Float64Array(72);
  const DIAL_SIN = new Float64Array(72);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    DIAL_COS[i] = Math.cos(a);
    DIAL_SIN[i] = Math.sin(a);
  }
  const WAVE_COS = new Float64Array(64);
  const WAVE_SIN = new Float64Array(64);
  const WAVE_ANG = new Float64Array(64);
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    WAVE_ANG[i] = a;
    WAVE_COS[i] = Math.cos(a);
    WAVE_SIN[i] = Math.sin(a);
  }
  const PLANET_BASE_IDX = Math.max(0, PLANETS.findIndex(p => p.id === celestial.planet.id));

  overlayEl.innerHTML = `
    <header class="astral-head">
      <div class="astral-sky">
        <span class="astral-moon">${lunarSvg(celestial.phase)}</span>
        <div class="astral-meta">
          <b>浑天星盘 · ${esc(celestial.lunar.name)}（${celestial.illumination}%）</b>
          <span>${esc(celestial.planet.sigil)} ${esc(celestial.planet.name)}当值 · 共鸣元素「${esc(celestial.element)}」</span>
        </div>
      </div>
      <div class="astral-top-btns">
        <button class="astral-pill" id="astralDrone" type="button" aria-pressed="false">共鸣长音</button>
        <button class="astral-close" id="astralClose" type="button" aria-label="关闭浑天星盘">×</button>
      </div>
    </header>
    <div class="astral-body">
      <div class="astral-stage" id="astralStage">
        <canvas class="astral-canvas" id="astralCanvas" aria-label="可拨动的黄铜星盘画布"></canvas>
      </div>
      <p class="astral-whisper" id="astralWhisper">拖动星环对齐天顶，或点按任意符印<em>奏响牌音</em>（键盘 1–7 亦可拨弦）</p>
      <div class="astral-altar" id="astralAltar" aria-label="三元祭坛"></div>
      <div class="astral-controls">
        <button class="astral-btn" id="astralAttune" type="button">调谐星轨</button>
        <button class="astral-btn" id="astralCycle" type="button">换一组牌</button>
        <button class="astral-btn primary" id="astralInvoke" type="button">起阵共鸣</button>
      </div>
      <section class="astral-oracle" id="astralOracle" hidden aria-live="polite"></section>
      <p class="astral-tip" id="astralTip">${orbit.isArchetype ? '尚无藏牌，已借七枚太初原典符印供试奏；抽卡后将自动载入你的真牌。' : `已载入你的 ${orbit.totalOwned} 张藏牌星轨 · 拨弦即成和声`}</p>
    </div>
  `;
  overlayEl.hidden = false;
  setBackgroundInert(true);

  const canvas = overlayEl.querySelector('#astralCanvas');
  const stage = overlayEl.querySelector('#astralStage');
  const whisperEl = overlayEl.querySelector('#astralWhisper');
  const altarEl = overlayEl.querySelector('#astralAltar');
  const oracleEl = overlayEl.querySelector('#astralOracle');
  const droneBtn = overlayEl.querySelector('#astralDrone');
  const closeBtn = overlayEl.querySelector('#astralClose');
  const attuneBtn = overlayEl.querySelector('#astralAttune');
  const cycleBtn = overlayEl.querySelector('#astralCycle');
  const invokeBtn = overlayEl.querySelector('#astralInvoke');

  const g = canvas.getContext('2d');
  let size = 360;
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  let canvasRect = null;

  const resize = () => {
    const r = stage.getBoundingClientRect();
    canvasRect = canvas.getBoundingClientRect();
    size = Math.max(240, Math.round(r.width || 360));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    if (openState && !openState.rafId && !openState.timerId) draw();
  };
  resize();

  const nodePos = i => {
    const n = Math.max(1, orbit.cards.length);
    const ang = ringAngle - Math.PI / 2 + (i / n) * Math.PI * 2;
    const rad = size * 0.305;
    return { x: size / 2 + Math.cos(ang) * rad, y: size / 2 + Math.sin(ang) * rad, ang };
  };

  const renderAltar = () => {
    syncSelectedSet();
    const roles = ['启印', '承脉', '归元'];
    altarEl.innerHTML = [0, 1, 2].map(i => {
      const c = selected[i];
      if (!c) {
        return `<button class="astral-slot" data-slot="${i}" type="button">
          <span class="astral-slot-g">${i + 1}</span>
          <span class="astral-slot-t"><b>${roles[i]} · 空位</b><small>点按星盘符印入阵</small></span>
        </button>`;
      }
      const el = normalizeElement(c.element);
      return `<button class="astral-slot is-filled" data-slot="${i}" type="button" title="点击移出祭坛">
        <span class="astral-slot-g">${esc(shortGlyph(c))}</span>
        <span class="astral-slot-t"><b>${esc(c.name_cn)}</b><small>${esc(el)} · ${esc(c.rarity)}</small></span>
      </button>`;
    }).join('');
    altarEl.querySelectorAll('[data-slot]').forEach(btn => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.slot);
        if (selected[idx]) {
          selected.splice(idx, 1);
          oracleEl.hidden = true;
          overlayEl.classList.remove('has-oracle');
          resize();
          renderAltar();
        }
      };
    });
    invokeBtn.textContent = selected.length === 3 ? '起阵共鸣 ✧' : `起阵共鸣（${selected.length}/3）`;
  };
  renderAltar();

  const pluckIndex = (idx, addToAltar = true) => {
    const c = orbit.cards[idx];
    if (!c) return;
    const spec = synth.pluckCard(c);
    const pos = nodePos(idx);
    ripples.push({ x: pos.x, y: pos.y, r: 16, maxR: size * 0.42, color: spec.color, alpha: 0.92 });
    if (lastPluckedIdx >= 0 && lastPluckedIdx !== idx) {
      chords.push({ fromIdx: lastPluckedIdx, toIdx: idx, color: spec.color, alpha: 0.95 });
      if (chords.length > 8) chords.shift();
    }
    lastPluckedIdx = idx;
    const flavor = String(c.flavor || c.meaning || '').trim().slice(0, 32);
    whisperEl.innerHTML = `<em>${esc(shortGlyph(c))} ${esc(c.name_cn)}</em>（${esc(spec.element)} · ${Math.round(spec.freq)}Hz）${flavor ? ' · ' + esc(flavor) : ''}`;

    if (addToAltar) {
      const exists = selected.findIndex(s => s.id === c.id);
      if (exists >= 0) {
        selected.splice(exists, 1);
      } else {
        if (selected.length >= 3) selected.shift();
        selected.push(c);
      }
      renderAltar();
    }
    kickDraw();
  };

  const invokeRitual = () => {
    while (selected.length < 3) {
      const next = orbit.cards.find(c => !selected.some(s => s.id === c.id));
      if (!next) break;
      selected.push(next);
    }
    renderAltar();
    ritualPulse = 1;
    ringVel += 0.14;
    synth.ritualChord(selected);
    const cx = size / 2;
    const cy = size / 2;
    ripples.push({ x: cx, y: cy, r: 18, maxR: size * 0.49, color: '#f4d37c', alpha: 1 });
    const reading = analyzeConjunction(selected, celestial);
    oracleEl.innerHTML = `
      <div class="astral-oracle-head">
        <h3>${esc(reading.title)}</h3>
        <span class="astral-badge">${esc(reading.relation)} · 共鸣 ${reading.harmony}%</span>
      </div>
      <ul class="astral-oracle-lines">${reading.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
      <div class="astral-oracle-act">
        <button class="astral-btn primary" id="astralOmenDraw" type="button">承此星象 · 撕开卡包</button>
        <button class="astral-btn" id="astralResetTriad" type="button">再起星阵</button>
      </div>
    `;
    oracleEl.hidden = false;
    overlayEl.classList.add('has-oracle');
    kickDraw();
    setTimeout(resize, 260);
    const drawBtn = oracleEl.querySelector('#astralOmenDraw');
    if (drawBtn) {
      drawBtn.onclick = () => {
        closeAstrolabe();
        if (typeof onDrawWithOmen === 'function') onDrawWithOmen(reading);
      };
    }
    const resetBtn = oracleEl.querySelector('#astralResetTriad');
    if (resetBtn) {
      resetBtn.onclick = () => {
        selected = [];
        oracleEl.hidden = true;
        overlayEl.classList.remove('has-oracle');
        setTimeout(resize, 260);
        renderAltar();
      };
    }
    if (typeof onOpenCard === 'function') {
      oracleEl.querySelectorAll('li').forEach((li, i) => {
        if (selected[i]) {
          li.style.cursor = 'pointer';
          li.title = '点击查看卡牌详情';
          li.onclick = () => {
            const id = selected[i].id;
            closeAstrolabe();
            onOpenCard(id);
          };
        }
      });
    }
  };

  /* ── 指针交互：拖动拨环 vs 点按奏符 ── */
  let drag = null;
  const pointerAngle = e => {
    const r = canvasRect || canvas.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  };
  const localPos = e => {
    const r = canvasRect || canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  stage.onpointerdown = e => {
    canvasRect = canvas.getBoundingClientRect();
    const p = localPos(e);
    const ang = pointerAngle(e);
    drag = { startX: p.x, startY: p.y, lastAng: ang, moved: 0, id: e.pointerId };
    stage.classList.add('is-dragging');
    try { stage.setPointerCapture(e.pointerId); } catch {}
  };
  stage.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId) return;
    const p = localPos(e);
    const ang = pointerAngle(e);
    let delta = ang - drag.lastAng;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    drag.moved += Math.hypot(p.x - drag.startX, p.y - drag.startY) > 6 ? Math.abs(delta) + 0.02 : 0;
    drag.lastAng = ang;
    ringAngle += delta;
    ringVel = delta * 0.55;
    const step = Math.floor(ringAngle / (Math.PI / 18));
    if (step !== lastTickStep) {
      lastTickStep = step;
      synth.gearTick();
    }
    kickDraw();
  };
  const endDrag = e => {
    if (!drag || (e.pointerId !== undefined && drag.id !== e.pointerId)) return;
    const wasTap = drag.moved < 0.08;
    const p = localPos(e);
    drag = null;
    stage.classList.remove('is-dragging');
    if (wasTap) {
      // 检查是否点中某枚符印节点
      let hit = -1;
      let best = 30;
      for (let i = 0; i < orbit.cards.length; i++) {
        const np = nodePos(i);
        const dist = Math.hypot(p.x - np.x, p.y - np.y);
        if (dist < best) { best = dist; hit = i; }
      }
      if (hit >= 0) {
        pluckIndex(hit, true);
      } else {
        // 点中中心法阵：轻奏当前行星主音
        synth.alignChime(celestial.planet.freq);
        ripples.push({ x: size / 2, y: size / 2, r: 10, maxR: size * 0.34, color: celestial.planet.color, alpha: 0.78 });
        kickDraw();
      }
    }
  };
  stage.onpointerup = endDrag;
  stage.onpointercancel = endDrag;

  stage.onwheel = e => {
    e.preventDefault();
    const step = (e.deltaY > 0 ? 1 : -1) * 0.11;
    ringVel += step * 0.35;
    synth.gearTick();
    kickDraw();
  };

  droneBtn.onclick = () => {
    const on = synth.toggleDrone(celestial);
    droneBtn.classList.toggle('is-on', on);
    droneBtn.setAttribute('aria-pressed', String(on));
    droneBtn.textContent = on ? '长音共鸣中' : '共鸣长音';
    kickDraw();
  };
  closeBtn.onclick = closeAstrolabe;
  attuneBtn.onclick = () => {
    // 旋至与当值元素或高稀有度卡对齐天顶
    const targetIdx = Math.max(0, orbit.cards.findIndex(c => normalizeElement(c.element) === celestial.element));
    const n = Math.max(1, orbit.cards.length);
    const targetAngle = -((targetIdx / n) * Math.PI * 2);
    let diff = ((targetAngle - ringAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    ringVel = diff * 0.16;
    synth.alignChime(celestial.planet.freq);
    kickDraw();
    setTimeout(() => { if (isAstrolabeOpen()) pluckIndex(targetIdx, true); }, 280);
  };
  cycleBtn.onclick = () => {
    pageOffset += 1;
    orbit = pickOrbitCards(pool, save, pageOffset);
    orbitSpecs = orbit.cards.map(cardVoiceSpec);
    selected = [];
    chords.length = 0;
    lastPluckedIdx = -1;
    oracleEl.hidden = true;
    overlayEl.classList.remove('has-oracle');
    resize();
    ringVel += 0.08;
    synth.gearTick();
    renderAltar();
    whisperEl.innerHTML = '已切换星轨持牌 · 点按任意符印<em>奏响牌音</em>';
    kickDraw();
  };
  invokeBtn.onclick = invokeRitual;

  const onKey = e => {
    if (!isAstrolabeOpen()) return;
    if (e.key === 'Tab') {
      const list = getModalFocusables(overlayEl);
      if (!list.length) {
        e.preventDefault();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const cur = document.activeElement;
      if (!overlayEl.contains(cur)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
      } else if (e.shiftKey && cur === first) {
        e.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!e.shiftKey && cur === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); closeAstrolabe(); return; }
    if (e.key >= '1' && e.key <= '7') {
      const idx = Number(e.key) - 1;
      if (idx < orbit.cards.length) { e.preventDefault(); pluckIndex(idx, true); }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault(); ringVel -= 0.06; synth.gearTick(); kickDraw();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault(); ringVel += 0.06; synth.gearTick(); kickDraw();
    } else if (e.key === 'Enter' && selected.length === 3) {
      e.preventDefault(); invokeRitual();
    }
  };
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', resize);

  /* ── 渲染循环：黄铜刻度 + 七曜外环 + 持牌中环 + 声波内阵 ── */
  const reduced = isReducedMotion();
  let t = 0;

  const draw = () => {
    if (!openState) return;
    openState.rafId = 0;
    openState.timerId = 0;
    if (typeof document !== 'undefined' && document.hidden) return;
    t += 0.016;
    if (!reduced) {
      outerAngle += 0.0007;
      if (!drag) {
        ringAngle += ringVel;
        ringVel *= 0.92;
        if (Math.abs(ringVel) < 0.0004) ringVel = 0;
      }
    } else if (!drag && Math.abs(ringVel) > 0.001) {
      ringAngle += ringVel;
      ringVel *= 0.7;
    }
    if (ritualPulse > 0) ritualPulse = Math.max(0, ritualPulse - 0.018);

    // 检测最接近天顶(-PI/2)的持牌节点
    alignedIdx = -1;
    let bestZenith = 0.24;
    for (let i = 0; i < orbit.cards.length; i++) {
      const np = nodePos(i);
      let d = Math.abs((((np.ang + Math.PI / 2) + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (d < bestZenith) { bestZenith = d; alignedIdx = i; }
    }
    if (alignedIdx >= 0 && alignedIdx !== lastAlignedIdx && Math.abs(ringVel) > 0.004) {
      lastAlignedIdx = alignedIdx;
      const c = orbit.cards[alignedIdx];
      if (c && normalizeElement(c.element) === celestial.element) {
        synth.alignChime(celestial.planet.freq);
      }
    }

    g.save();
    g.scale(dpr, dpr);
    g.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const rOuter = size * 0.455;
    const rMid = size * 0.305;
    const rInner = size * 0.165;

    // 1. 中心星云辉光
    const glow = g.createRadialGradient(cx, cy, 4, cx, cy, rOuter * 1.05);
    glow.addColorStop(0, ritualPulse > 0 ? `rgba(244,211,124,${(0.24 + ritualPulse * 0.32).toFixed(2)})` : 'rgba(217,180,90,0.14)');
    glow.addColorStop(0.55, 'rgba(91,63,194,0.08)');
    glow.addColorStop(1, 'rgba(10,8,17,0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(cx, cy, rOuter * 1.05, 0, Math.PI * 2);
    g.fill();

    // 2. 黄铜外环刻度（72 等分 + 12 宫主刻，合批为 2 次 stroke）
    g.strokeStyle = 'rgba(217,180,90,0.42)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(cx, cy, rOuter, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = 'rgba(217,180,90,0.22)';
    g.beginPath();
    g.arc(cx, cy, rOuter - 16, 0, Math.PI * 2);
    g.stroke();

    g.save();
    g.translate(cx, cy);
    g.rotate(outerAngle);
    g.beginPath();
    for (let i = 0; i < 72; i += 6) {
      g.moveTo(DIAL_COS[i] * (rOuter - 10), DIAL_SIN[i] * (rOuter - 10));
      g.lineTo(DIAL_COS[i] * rOuter, DIAL_SIN[i] * rOuter);
    }
    g.strokeStyle = 'rgba(232,193,102,0.72)';
    g.lineWidth = 1.4;
    g.stroke();

    g.beginPath();
    for (let i = 0; i < 72; i++) {
      if (i % 6 === 0) continue;
      g.moveTo(DIAL_COS[i] * (rOuter - 4.5), DIAL_SIN[i] * (rOuter - 4.5));
      g.lineTo(DIAL_COS[i] * rOuter, DIAL_SIN[i] * rOuter);
    }
    g.strokeStyle = 'rgba(217,180,90,0.26)';
    g.lineWidth = 0.8;
    g.stroke();
    g.restore();

    // 3. 七曜星印（当前当值行星置于天顶发光）
    g.font = '13px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < PLANETS.length; i++) {
      const p = PLANETS[(PLANET_BASE_IDX + i) % PLANETS.length];
      const a = -Math.PI / 2 + (i / PLANETS.length) * Math.PI * 2;
      const px = cx + Math.cos(a) * (rOuter - 26);
      const py = cy + Math.sin(a) * (rOuter - 26);
      g.fillStyle = i === 0 ? '#ffe599' : 'rgba(217,180,90,0.52)';
      g.fillText(p.sigil, px, py);
    }

    // 天顶校准三角标
    g.fillStyle = '#f4d37c';
    g.beginPath();
    g.moveTo(cx, cy - rOuter + 1);
    g.lineTo(cx - 5, cy - rOuter - 8);
    g.lineTo(cx + 5, cy - rOuter - 8);
    g.closePath();
    g.fill();

    // 4. 中环轨道线 + 内环圣几何（六芒星 / 七芒星）
    g.strokeStyle = 'rgba(217,180,90,0.34)';
    g.lineWidth = 1;
    g.setLineDash([3, 4]);
    g.beginPath();
    g.arc(cx, cy, rMid, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);

    // 内环圣几何（双三角交叠）
    g.save();
    g.translate(cx, cy);
    g.rotate(ringAngle * 0.5);
    g.strokeStyle = `rgba(217,180,90,${(0.24 + ritualPulse * 0.5).toFixed(2)})`;
    g.lineWidth = 1;
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + (k * Math.PI / 3);
        const x = Math.cos(a) * rInner;
        const y = Math.sin(a) * rInner;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath();
      g.stroke();
    }
    g.restore();

    // 5. 实时声波 / 克拉尼驻波环（查表消除每帧 128 次 trig）
    const hasWave = synth.sampleWave(waveData);
    g.beginPath();
    const baseR = rInner * 0.68;
    const breathAmp = reduced ? 0 : (1.8 + ritualPulse * 6);
    for (let i = 0; i <= 64; i++) {
      const idx = i & 63;
      const amp = hasWave ? ((waveData[idx] - 128) / 128) * 18 : 0;
      const breath = reduced ? 0 : Math.sin(WAVE_ANG[idx] * 6 + t * 2.4) * breathAmp;
      const rr = baseR + amp + breath;
      const x = cx + WAVE_COS[idx] * rr;
      const y = cy + WAVE_SIN[idx] * rr;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
    g.strokeStyle = celestial.planet.color;
    g.lineWidth = 1.6;
    g.stroke();

    // 6. 拨弦连线与三元共鸣三角
    for (let i = chords.length - 1; i >= 0; i--) {
      const ch = chords[i];
      const p1 = nodePos(ch.fromIdx);
      const p2 = nodePos(ch.toIdx);
      g.strokeStyle = ch.color;
      g.globalAlpha = ch.alpha * 0.55;
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(p1.x, p1.y);
      g.lineTo(p2.x, p2.y);
      g.stroke();
      if (!reduced) ch.alpha -= 0.008;
      if (ch.alpha <= 0.02) chords.splice(i, 1);
    }
    g.globalAlpha = 1;

    if (selected.length >= 2) {
      const selPts = selected
        .map(sc => orbit.cards.findIndex(c => c.id === sc.id))
        .filter(i => i >= 0)
        .map(nodePos);
      if (selPts.length >= 2) {
        g.strokeStyle = 'rgba(244,211,124,0.72)';
        g.lineWidth = 1.8;
        g.beginPath();
        selPts.forEach((p, i) => { if (i === 0) g.moveTo(p.x, p.y); else g.lineTo(p.x, p.y); });
        if (selPts.length === 3) g.closePath();
        g.stroke();
      }
    }

    // 7. 声波涟漪
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      g.strokeStyle = rp.color;
      g.globalAlpha = rp.alpha;
      g.lineWidth = 1.6;
      g.beginPath();
      g.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      g.stroke();
      rp.r += reduced ? 6 : 2.6;
      rp.alpha -= reduced ? 0.12 : 0.022;
      if (rp.alpha <= 0 || rp.r >= rp.maxR) ripples.splice(i, 1);
    }
    g.globalAlpha = 1;

    // 8. 天顶对齐光束
    if (alignedIdx >= 0) {
      const ap = nodePos(alignedIdx);
      g.strokeStyle = 'rgba(244,211,124,0.45)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(cx, cy - rOuter + 12);
      g.lineTo(ap.x, ap.y);
      g.stroke();
    }

    // 9. 七枚持牌星印节点（复用缓存 orbitSpecs 与 selectedSet）
    for (let i = 0; i < orbit.cards.length; i++) {
      const c = orbit.cards[i];
      const np = nodePos(i);
      const spec = orbitSpecs[i] || cardVoiceSpec(c);
      const isSel = selectedSet.has(c.id);
      const isZen = i === alignedIdx;
      const rad = isSel ? 23 : 20;

      g.beginPath();
      g.arc(np.x, np.y, rad + (isSel ? 4 : 0), 0, Math.PI * 2);
      g.fillStyle = isSel ? 'rgba(244,211,124,0.18)' : 'rgba(18,14,30,0.88)';
      g.fill();

      g.beginPath();
      g.arc(np.x, np.y, rad, 0, Math.PI * 2);
      g.fillStyle = '#1b162a';
      g.fill();
      g.lineWidth = isSel ? 2.2 : (isZen ? 1.8 : 1.2);
      g.strokeStyle = isSel ? '#ffe599' : spec.color;
      g.stroke();

      g.fillStyle = '#fbf0d4';
      g.font = '600 15px "Songti SC", Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(shortGlyph(c), np.x, np.y - 1);

      g.fillStyle = isSel ? '#ffe599' : '#c7bba8';
      g.font = '10px system-ui, sans-serif';
      const label = String(c.name_cn || '').slice(0, 4);
      g.fillText(label, np.x, np.y + rad + 11);
    }

    // 10. 中心当值行星印章
    g.fillStyle = '#f5deb0';
    g.font = '20px Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(celestial.planet.sigil, cx, cy);

    g.restore();

    if (typeof document !== 'undefined' && document.hidden) return;
    if (!reduced) {
      openState.rafId = requestAnimationFrame(draw);
    } else if (drag || Math.abs(ringVel) > 0.001 || ritualPulse > 0 || ripples.length > 0 || synth.isDroneOn()) {
      openState.timerId = setTimeout(() => { if (openState) draw(); }, 180);
    }
  };

  function kickDraw() {
    if (!openState || (typeof document !== 'undefined' && document.hidden)) return;
    if (!openState.rafId && !openState.timerId) draw();
  }

  const onVis = () => {
    if (!openState) return;
    if (document.hidden) {
      if (openState.rafId) { cancelAnimationFrame(openState.rafId); openState.rafId = 0; }
      if (openState.timerId) { clearTimeout(openState.timerId); openState.timerId = 0; }
      synth.suspend();
    } else {
      synth.resume();
      if (!openState.rafId && !openState.timerId) draw();
    }
  };
  document.addEventListener('visibilitychange', onVis);

  openState = { rafId: 0, timerId: 0, onKey, onResize: resize, onVis, synth, restoreEl };
  draw();
  try { closeBtn.focus({ preventScroll: true }); } catch {}
}
