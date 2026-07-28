// core.js — конфиг, шина событий, машина состояний.
// Связность модулей живёт здесь, а не в перекрёстных импортах (см. AGENTS.md).

export const CONFIG = {
  colors: {
    hull: 0x6b4226, deck: 0xa97c50, trim: 0x3a2617,
    sail: 0xf2e3c6, sailEnemy: 0x8e2f32, mast: 0x4a2f1b,
    flagPlayer: 0x1a1a1a, flagEnemy: 0x7a1020,
    waterDeep: 0x0b3d5c, waterShallow: 0x2387a0,
  },
  ship: {
    maxSpeed: 14, turnRate: 0.55, accel: 3.2,
    broadsideRange: 62, ballSpeed: 30, ballGravity: 14,
    gunCount: 5, reloadTime: 2.6,
  },
  sea: { size: 1600, segs: 150 },
  world: { islandCount: 6, radius: 520 },
  camera: { dist: 11.5, height: 4.8, lookAhead: 7.5 },
  quality: { pixelRatioMax: 2, shadows: true },
};

// --- шина событий ---
const listeners = {};
export const bus = {
  on(evt, fn) { (listeners[evt] ||= []).push(fn); },
  emit(evt, data) { (listeners[evt] || []).forEach(fn => fn(data)); },
};

// --- машина состояний: МОРЕ / ПОРТ / АБОРДАЖ ---
// Каждый режим: { enter(payload), exit(), update(dt, t) }.
export class StateMachine {
  constructor() { this.modes = {}; this.current = null; this.name = null; }
  register(name, mode) { this.modes[name] = mode; }
  change(name, payload) {
    if (this.current?.exit) this.current.exit();
    this.current = this.modes[name];
    this.name = name;
    if (this.current?.enter) this.current.enter(payload);
    bus.emit('stateChanged', name);
  }
  update(dt, t) { if (this.current?.update) this.current.update(dt, t); }
}

// --- общие утилиты ---
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, k) => a + (b - a) * k;
// плавное приближение угла с учётом wrap-around
export function lerpAngle(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}
// простой seeded-random для детерминированных сценариев скринов
export function makeRng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
