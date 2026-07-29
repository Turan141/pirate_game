// sound.js — процедурный звук на WebAudio: без единого внешнего файла.
// Разблокировка первым тапом (политика автоплея), мьют — клавиша M (localStorage).
// Все события приходят через bus (см. core.js): fired/hit/splash/damage/stateChanged...
import { bus } from './core.js';
import { Assets } from './assets.js';

let ctx = null;          // AudioContext, создаётся по первому жесту
let master = null;       // общий gain
let noiseBuf = null;     // кэш белого шума
let amb = null;          // узлы эмбиента (море/ветер/шторм)
let gullTimer = null;
let muted = localStorage.getItem('muted') === '1';
let playerRef = null;

// --- базовые кирпичики ---
function getNoise() {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

// шумовой всплеск через фильтр с огибающей
function noiseBurst({ dur = 0.4, type = 'lowpass', f0 = 800, f1 = 150, q = 0.8, gain = 0.5, at = 0, dest = null }) {
  const t0 = ctx.currentTime + at;
  const src = ctx.createBufferSource();
  src.buffer = getNoise();
  const flt = ctx.createBiquadFilter();
  flt.type = type; flt.Q.value = q;
  flt.frequency.setValueAtTime(f0, t0);
  flt.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  src.connect(flt).connect(g).connect(dest || master);
  src.start(t0); src.stop(t0 + dur + 0.05);
}

// тон с глиссандо и затуханием (удар/стинг/чайка/ноты)
function tone({ type = 'sine', f0 = 440, f1 = f0, dur = 0.3, gain = 0.3, at = 0, curve = 'exp', attack = 0.01, dest = null }) {
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  o.frequency[curve === 'exp' ? 'exponentialRampToValueAtTime' : 'linearRampToValueAtTime'](Math.max(f1, 20), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(dest || master);
  o.start(t0); o.stop(t0 + dur + 0.05);
}

// --- игровые звуки ---
function cannon(near = 1) { // near: 1 — свой залп, <1 — вражеский вдали
  tone({ type: 'sine', f0: 110, f1: 38, dur: 0.45, gain: 0.55 * near });          // подводный удар
  noiseBurst({ dur: 0.35, f0: 900, f1: 120, gain: 0.5 * near });                   // хлопок пороха
}

function explosion() {
  noiseBurst({ dur: 0.7, f0: 1400, f1: 90, gain: 0.5 });
  tone({ type: 'sine', f0: 90, f1: 34, dur: 0.5, gain: 0.4 });
  noiseBurst({ dur: 0.15, type: 'highpass', f0: 2500, f1: 4000, gain: 0.12 });     // щепки
}

function splash() {
  noiseBurst({ dur: 0.45, type: 'bandpass', f0: 1100, f1: 320, q: 1.2, gain: 0.16 });
}

function ramCrunch() {
  noiseBurst({ dur: 0.3, f0: 420, f1: 90, gain: 0.45 });
  tone({ type: 'sawtooth', f0: 70, f1: 45, dur: 0.28, gain: 0.2 });
}

function click() {
  tone({ type: 'square', f0: 660, f1: 520, dur: 0.06, gain: 0.07 });
}

function sting(kind) {
  const seq = {
    spotted:   [[220, 0.22, 0], [330, 0.3, 0.16]],
    surrender: [[392, 0.25, 0], [523, 0.4, 0.18]],
    won:       [[523, 0.18, 0], [659, 0.18, 0.14], [784, 0.45, 0.28]],
    lost:      [[330, 0.3, 0], [262, 0.55, 0.24]],
    boarding:  [[196, 0.15, 0], [196, 0.15, 0.2], [262, 0.35, 0.4]],
  }[kind] || [];
  seq.forEach(([f, dur, at]) => tone({ type: 'triangle', f0: f, dur, gain: 0.22, at }));
}

function thunder() {
  const delay = 0.25 + Math.random() * 0.8; // вспышка → гром с опозданием
  noiseBurst({ dur: 1.6 + Math.random(), f0: 220, f1: 45, q: 0.5, gain: 0.5, at: delay });
  tone({ type: 'sine', f0: 55, f1: 30, dur: 1.4, gain: 0.3, at: delay });
}

// --- эмбиент: шум моря (прибой) + ветер + слой шторма ---
function buildAmbient() {
  const mk = (type, freq, q) => {
    const src = ctx.createBufferSource();
    src.buffer = getNoise(); src.loop = true;
    const flt = ctx.createBiquadFilter();
    flt.type = type; flt.frequency.value = freq; flt.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(flt).connect(g).connect(master);
    src.start();
    return { flt, g };
  };
  const swell = mk('lowpass', 380, 0.6);   // прибой, дышит LFO
  const wind = mk('bandpass', 900, 0.4);   // ветер в снастях
  const storm = mk('lowpass', 180, 0.7);   // гул шторма

  // медленное дыхание прибоя
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.13;
  const lfoG = ctx.createGain(); lfoG.gain.value = 0.03;
  lfo.connect(lfoG).connect(swell.g.gain);
  lfo.start();

  amb = { swell, wind, storm };
}

function setAmbient(mode, stormOn) {
  if (!amb) return;
  const t0 = ctx.currentTime;
  const ramp = (param, v) => { param.cancelScheduledValues(t0); param.linearRampToValueAtTime(v, t0 + 1.6); };
  const stormK = stormOn ? 1 : 0;
  if (mode === 'port') {
    ramp(amb.swell.g.gain, 0.05); ramp(amb.wind.g.gain, 0.015); ramp(amb.storm.g.gain, 0);
    startGulls();
  } else {
    stopGulls();
    const base = mode === 'boarding' ? 0.05 : 0.09;
    ramp(amb.swell.g.gain, base + stormK * 0.05);
    ramp(amb.wind.g.gain, 0.03 + stormK * 0.05);
    ramp(amb.storm.g.gain, stormK * 0.12);
  }
}

// чайки в порту: редкие короткие крики
function gull() {
  const at = 0;
  const f = 900 + Math.random() * 500;
  tone({ type: 'sawtooth', f0: f, f1: f * 0.62, dur: 0.28, gain: 0.035, at });
  tone({ type: 'sawtooth', f0: f * 1.02, f1: f * 0.6, dur: 0.22, gain: 0.03, at: at + 0.3 });
}
function startGulls() {
  if (gullTimer) return;
  const tick = () => { if (!muted) gull(); gullTimer = setTimeout(tick, 3500 + Math.random() * 6000); };
  tick();
}
function stopGulls() { clearTimeout(gullTimer); gullTimer = null; }

// --- музыка: файлы из assets/audio (ElevenLabs, см. tools/generate_audio.py),
// иначе процедурный фолбэк — лёгкий секвенсор: пэд-аккорд на такт + мелодия ---
const MUSIC_THEMES = ['sea', 'port', 'battle', 'storm'];
// root — базовая нота (Гц), chords — полутона от root, mel — пентатоника для мелодии
const PROC_THEMES = {
  sea:    { bpm: 63,  root: 110.0, chords: [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-4, 0, 3]], mel: [0, 3, 5, 7, 10, 12], wave: 'triangle', drums: false },
  port:   { bpm: 76,  root: 130.8, chords: [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]],  mel: [0, 2, 4, 7, 9],     wave: 'triangle', drums: false },
  battle: { bpm: 116, root: 98.0,  chords: [[0, 3, 7], [0, 3, 7], [-2, 1, 5], [3, 6, 10]],  mel: [0, 3, 5, 6, 10],    wave: 'sawtooth', drums: true },
  storm:  { bpm: 72,  root: 87.3,  chords: [[0, 3, 6], [0, 3, 6], [-1, 2, 6], [1, 4, 8]],   mel: [0, 3, 6, 7],        wave: 'sawtooth', drums: false },
};
const semi = (root, n) => root * Math.pow(2, n / 12);

let musicGain = null;
let musicTimer = null;
let fileTracks = null;    // { theme: HTMLAudioElement } | null — null = процедурный режим
let themeNow = null;
let nextBeat = 0, beatIdx = 0;
let combatUntil = 0;      // бой держит тему battle ещё N мс после последнего залпа

function pickTheme() {
  if (modeNow === 'port') return 'port';
  if (modeNow === 'boarding' || performance.now() < combatUntil) return 'battle';
  if (stormActive) return 'storm';
  return 'sea';
}

// плавный кроссфейд файловых треков
function fadeTrack(a, target, done) {
  const steps = 24, dv = (target - a.volume) / steps;
  let i = 0;
  const iv = setInterval(() => {
    a.volume = Math.min(1, Math.max(0, a.volume + dv));
    if (++i >= steps) { clearInterval(iv); done?.(); }
  }, 50);
}

function setTheme(name) {
  if (name === themeNow) return;
  themeNow = name;
  beatIdx = 0;
  if (!fileTracks) return; // процедурный режим: секвенсор сам прочтёт themeNow
  for (const [th, a] of Object.entries(fileTracks)) {
    if (th === name) { a.play().catch(() => {}); fadeTrack(a, 0.55); }
    else if (!a.paused) fadeTrack(a, 0, () => a.pause());
  }
}

// процедурный фолбэк: такт = 4 доли, пэд на первой доле, мелодия случайным блужданием
let melDeg = 3;
function scheduleBeat(t, th) {
  const beatLen = 60 / th.bpm;
  const bar = Math.floor(beatIdx / 4) % th.chords.length;
  const inBar = beatIdx % 4;
  const at = t - ctx.currentTime;
  if (inBar === 0) {
    for (const s of th.chords[bar]) {
      tone({ type: th.wave, f0: semi(th.root, s), dur: beatLen * 4, gain: 0.05, at, attack: beatLen, dest: musicGain });
    }
  }
  if (Math.random() < (th.drums ? 0.85 : 0.55)) {
    melDeg = Math.max(0, Math.min(th.mel.length - 1, melDeg + (Math.random() < 0.5 ? -1 : 1)));
    tone({ type: 'square', f0: semi(th.root * 2, th.mel[melDeg]), dur: beatLen * 0.85, gain: 0.035, at, dest: musicGain });
  }
  if (th.drums) {
    tone({ type: 'sine', f0: 120, f1: 45, dur: 0.12, gain: inBar === 0 ? 0.3 : 0.18, at, dest: musicGain });
    if (inBar % 2 === 1) noiseBurst({ dur: 0.05, type: 'highpass', f0: 6000, f1: 8000, gain: 0.05, at, dest: musicGain });
  }
}

async function initMusic() {
  musicGain = ctx.createGain();
  musicGain.gain.value = 1;
  musicGain.connect(master);

  // файловый режим — только если ВСЕ темы прописаны в манифесте
  // (manifest.json правит tools/generate_audio.py после генерации)
  const urls = {};
  for (const th of MUSIC_THEMES) urls[th] = Assets.audioURL('music_' + th);
  if (Object.values(urls).every(Boolean)) {
    fileTracks = {};
    for (const [th, u] of Object.entries(urls)) {
      const a = new Audio(u);
      a.loop = true; a.preload = 'auto'; a.volume = 0;
      fileTracks[th] = a;
    }
  }

  nextBeat = ctx.currentTime + 0.2;
  musicTimer = setInterval(() => {
    if (!ctx || muted) { nextBeat = Math.max(nextBeat, ctx.currentTime + 0.2); return; }
    setTheme(pickTheme());
    if (fileTracks) return; // файлы — без секвенсора
    const th = PROC_THEMES[themeNow] || PROC_THEMES.sea;
    while (nextBeat < ctx.currentTime + 0.7) {
      scheduleBeat(nextBeat, th);
      nextBeat += 60 / th.bpm;
      beatIdx++;
    }
  }, 250);
}

// --- инициализация ---
let stormActive = false;
let modeNow = 'sea';

function unlock() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(ctx.destination);
  buildAmbient();
  setAmbient(modeNow, stormActive);
  initMusic();
}

function toggleMute() {
  muted = !muted;
  localStorage.setItem('muted', muted ? '1' : '0');
  if (master) master.gain.linearRampToValueAtTime(muted ? 0 : 1, ctx.currentTime + 0.1);
  bus.emit('muteToggled', muted);
}

export const Sound = {
  get ctx() { return ctx; }, // дебаг: состояние AudioContext из консоли
  get theme() { return themeNow; },   // дебаг: текущая музыкальная тема
  get fileMode() { return !!fileTracks; }, // дебаг: файлы ElevenLabs или процедурный фолбэк
  init({ player }) {
    playerRef = player;
    // разблокировка первым жестом
    const onGesture = () => unlock();
    addEventListener('pointerdown', onGesture);
    addEventListener('keydown', e => { onGesture(); if (e.code === 'KeyM') toggleMute(); });

    // UI-клики — делегированно, без правок ui.js
    document.addEventListener('click', e => { if (ctx && e.target.closest('button')) click(); });

    bus.on('fired', ({ ship }) => {
      if (!ctx) return;
      combatUntil = performance.now() + 12000; // музыка боя ещё 12 с после залпа
      const near = ship === playerRef ? 1 : 0.45;
      cannon(near);
    });
    bus.on('hit', () => ctx && explosion());
    bus.on('splash', () => ctx && splash());
    bus.on('damage', ({ dmg }) => { // таран: урон только в корпус (см. ship.js collideShips)
      if (ctx && dmg.sails === 0 && dmg.crew === 0) ramCrunch();
    });
    bus.on('enemySpotted', () => ctx && sting('spotted'));
    bus.on('enemySurrender', () => ctx && sting('surrender'));
    bus.on('boardingStarted', () => ctx && sting('boarding'));
    bus.on('boardingWon', () => ctx && sting('won'));
    bus.on('boardingLost', () => ctx && sting('lost'));
    bus.on('lightning', () => ctx && thunder());
    bus.on('stateChanged', name => { modeNow = name; if (ctx) setAmbient(name, stormActive); });
    bus.on('anomaly', v => { stormActive = !!v; if (ctx) setAmbient(modeNow, stormActive); });
  },
};
