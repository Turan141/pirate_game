// ship.js — ЛОГИКА корабля: физика плавания, качка, крен, паруса, урон.
// Визуал приходит через Assets.buildShip(classId) по ShipView-контракту
// (см. js/assets.js) — примитивы сейчас, GLB потом, этот файл не меняется.
import * as THREE from 'three';
import { CONFIG, bus, clamp, lerp } from './core.js';
import { Assets } from './assets.js';

export class Ship {
  constructor(scene, water, opts = {}) {
    this.scene = scene;
    this.water = water;
    this.isEnemy = !!opts.enemy;
    this.classId = opts.classId || (this.isEnemy ? 'brig' : 'player');
    this.name = opts.name || 'Корабль';

    this.heading = opts.heading ?? 0;
    this.speed = 0;
    this.speedMul = opts.speedMul ?? 1;
    this.sailSetting = opts.sailSetting ?? 0.6;
    this.rudder = 0;
    this.heel = 0;

    this.maxHull = opts.maxHull ?? 100;
    this.hull = this.maxHull; this.sails = 100; this.crew = 100;
    this.alive = true;
    this.surrendered = false;
    this.sinking = 0;

    // --- вид по контракту ---
    const view = Assets.buildShip(this.classId, opts);
    this.view = view;
    this.group = view.group;
    this.sailMeshes = view.sailMeshes;
    this.flagMat = view.flagMat;
    this.flag = view.flag;
    this.jib = view.jib;
    this.deckY = view.deckY;
    this.length = view.length;
    this.beam = view.beam;
    this.gunLocal = view.gunLocal;

    this.group.position.copy(opts.position || new THREE.Vector3());
    this.group.rotation.y = this.heading;
    scene.add(this.group);

    // кильватерные пены (пул)
    this.wakePool = [];
    this.wakeTimer = 0;
    const wakeGeo = new THREE.CircleGeometry(1, 10);
    wakeGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(wakeGeo, new THREE.MeshBasicMaterial({
        color: 0xeaf6f4, transparent: true, opacity: 0, depthWrite: false,
      }));
      m.position.y = 0.06;
      scene.add(m);
      this.wakePool.push({ mesh: m, life: 0 });
    }

    this.applySailShape();
  }

  get forward() { return new THREE.Vector3(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  get position() { return this.group.position; }

  applySailShape() {
    const bend = 0.35 + this.sailSetting * 1.15;
    const spread = 0.15 + this.sailSetting * 0.85;
    for (const s of this.sailMeshes) {
      const pos = s.geometry.attributes.position;
      const w = s.userData.baseW;
      const baseZ = s.userData.baseZ; // GLB: исходное брюхо; у примитива нет — 0
      const mul = s.userData.bendMul ?? 1;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setZ(i, (baseZ ? baseZ[i] : 0) + Math.sin((x / w + 0.5) * Math.PI) * bend * mul);
      }
      pos.needsUpdate = true;
      s.scale.set(spread, 0.25 + this.sailSetting * 0.75, 1);
      s.visible = this.sailSetting > 0.02;
    }
    if (this.jib) this.jib.visible = this.sailSetting > 0.02;
  }

  setSail(v) {
    this.sailSetting = clamp(v, 0, 1);
    this.applySailShape();
  }

  // мировые позиции пушечных портов борта (side: +1 правый, -1 левый)
  gunPorts(side) {
    const ports = [];
    const cos = Math.cos(this.heading), sin = Math.sin(this.heading);
    const { y, beam, zList } = this.gunLocal;
    for (const lz of zList) {
      const lx = side * beam;
      ports.push(new THREE.Vector3(
        this.position.x + lx * cos + lz * sin,
        y + this.position.y,
        this.position.z - lx * sin + lz * cos,
      ));
    }
    return ports;
  }

  applyDamage(d) {
    if (!this.alive) return;
    this.hull = clamp(this.hull - (d.hull || 0), 0, this.maxHull);
    this.sails = clamp(this.sails - (d.sails || 0), 0, 100);
    // ветка «Каюты» у игрока снижает урон по команде
    this.crew = clamp(this.crew - (d.crew || 0) * (this.crewArmor || 1), 0, 100);
    if (this.hull <= 0) this.alive = false;
  }

  surrender() {
    this.surrendered = true;
    this.setSail(0);
    this.flagMat.color.setHex(0xffffff);
    if (this.flagMat.map) { this.flagMat.map = null; this.flagMat.needsUpdate = true; }
  }

  maxSpeedNow() {
    return CONFIG.ship.maxSpeed * (this.speedMul || 1) * (0.35 + 0.65 * (this.sails / 100));
  }

  update(dt, t) {
    if (!this.alive) { // затопление
      this.sinking += dt;
      this.group.position.y = -this.sinking * 2.2;
      this.group.rotation.x += dt * 0.12;
      if (this.sinking > 5) this.group.visible = false;
      return;
    }

    const maxSp = this.maxSpeedNow();
    const target = this.surrendered ? 0 : this.sailSetting * maxSp;
    this.speed = lerp(this.speed, target, clamp(dt * CONFIG.ship.accel / 4, 0, 1));

    const turnEff = 0.35 + 0.65 * clamp(this.speed / maxSp, 0, 1);
    this.heading += this.rudder * CONFIG.ship.turnRate * turnEff * dt;

    const f = this.forward;
    this.position.x += f.x * this.speed * dt;
    this.position.z += f.z * this.speed * dt;

    // качка: замеры волны по носу/корме/бортам
    const w = this.water, p = this.position;
    const cos = Math.cos(this.heading), sin = Math.sin(this.heading);
    const halfL = this.length * 0.41, halfB = this.beam * 0.65;
    const at = (lx, lz) => w.heightAt(p.x + lx * cos + lz * sin, p.z - lx * sin + lz * cos, t);
    const hB = at(0, halfL), hS = at(0, -halfL), hP = at(-halfB, 0), hR = at(halfB, 0);
    p.y = (hB + hS) * 0.5 * 0.75;
    const pitch = Math.atan2(hS - hB, this.length * 0.82) * 0.8;
    const heelTarget = -this.rudder * 0.10 * clamp(this.speed / maxSp, 0, 1);
    this.heel = lerp(this.heel, heelTarget, dt * 3);
    const roll = Math.atan2(hP - hR, this.beam * 1.3) * 0.7 + this.heel;

    this.group.rotation.set(pitch, this.heading, roll);

    // флаг: волнение по вершинам
    if (this.flag) {
      const fp = this.flag.geometry.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        const x = fp.getX(i);
        fp.setZ(i, Math.sin(x * 3.2 + t * 7) * 0.14 * (x / 1.6));
      }
      fp.needsUpdate = true;
    }

    // кильватер
    if (this.speed > 3) {
      this.wakeTimer -= dt;
      if (this.wakeTimer <= 0) {
        this.wakeTimer = 0.38;
        const slot = this.wakePool.find(s => s.life <= 0);
        if (slot) {
          slot.life = 1.6;
          const stern = this.forward.multiplyScalar(-this.length / 2).add(p);
          slot.mesh.position.set(stern.x + (Math.random() - 0.5) * 0.8, 0.06, stern.z + (Math.random() - 0.5) * 0.8);
          slot.mesh.scale.setScalar(0.5);
        }
      }
    }
    for (const s of this.wakePool) {
      if (s.life > 0) {
        s.life -= dt;
        s.mesh.scale.addScalar(dt * 1.3);
        s.mesh.material.opacity = clamp(s.life / 1.6, 0, 1) * 0.14;
      }
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.wakePool.forEach(s => this.scene.remove(s.mesh));
  }
}

// --- столкновение корпусов ---
// Каждый корабль — капсула вдоль киля (нос/корма), радиус по полуширине.
// Ближайшие точки двух отрезков: если дистанция < суммы радиусов — раздвигаем
// корабли и гасим скорость; при быстром сближении — ТАРАН: урон обоим
// (тяжёлый корпус страдает меньше), кулдаун 1 с на пару.
const _capsA = {}, _capsB = {};

function hullCapsule(s, out) {
  const hl = s.length * 0.38;
  const fx = Math.sin(s.heading), fz = Math.cos(s.heading);
  out.ax = s.position.x + fx * hl; out.az = s.position.z + fz * hl;
  out.bx = s.position.x - fx * hl; out.bz = s.position.z - fz * hl;
  out.r = s.beam * 0.55;
  return out;
}

function segClosest(A, B) {
  const d1x = A.bx - A.ax, d1z = A.bz - A.az;
  const d2x = B.bx - B.ax, d2z = B.bz - B.az;
  const rx = A.ax - B.ax, rz = A.az - B.az;
  const a = d1x * d1x + d1z * d1z, e = d2x * d2x + d2z * d2z;
  const b = d1x * d2x + d1z * d2z;
  const c = d1x * rx + d1z * rz, f = d2x * rx + d2z * rz;
  const denom = a * e - b * b;
  let s = denom > 1e-6 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
  let t = e > 1e-6 ? clamp((b * s + f) / e, 0, 1) : 0;
  s = a > 1e-6 ? clamp((b * t - c) / a, 0, 1) : 0;
  return {
    x1: A.ax + d1x * s, z1: A.az + d1z * s,
    x2: B.ax + d2x * t, z2: B.az + d2z * t,
  };
}

export function collideShips(a, b, dt) {
  a._ramCd = Math.max(0, (a._ramCd || 0) - dt);
  if (!a.alive || !b.alive) return;
  const A = hullCapsule(a, _capsA), B = hullCapsule(b, _capsB);
  const p = segClosest(A, B);
  const dx = p.x1 - p.x2, dz = p.z1 - p.z2;
  const dist = Math.hypot(dx, dz);
  const minDist = A.r + B.r;
  if (dist >= minDist) return;

  const nx = dx / (dist || 1), nz = dz / (dist || 1);
  const push = (minDist - dist) * 0.5;
  a.position.x += nx * push; a.position.z += nz * push;
  b.position.x -= nx * push; b.position.z -= nz * push;

  // скорость сближения вдоль нормали (>0 = летят друг в друга)
  const rvx = a.forward.x * a.speed - b.forward.x * b.speed;
  const rvz = a.forward.z * a.speed - b.forward.z * b.speed;
  const closing = -(rvx * nx + rvz * nz);
  a.speed = Math.max(0, a.speed * 0.82);
  b.speed = Math.max(0, b.speed * 0.82);

  if (closing > 2.2 && a._ramCd <= 0) {
    a._ramCd = 1.0;
    const base = Math.min(18, closing * 2.0);
    const dmgA = Math.round(base * clamp(b.length / a.length, 0.6, 1.6));
    const dmgB = Math.round(base * clamp(a.length / b.length, 0.6, 1.6));
    const mid = new THREE.Vector3((p.x1 + p.x2) / 2, 1.4, (p.z1 + p.z2) / 2);
    a.applyDamage({ hull: dmgA });
    b.applyDamage({ hull: dmgB });
    bus.emit('damage', { target: a, pos: mid.clone(), dmg: { hull: dmgA, sails: 0, crew: 0 } });
    bus.emit('damage', { target: b, pos: mid, dmg: { hull: dmgB, sails: 0, crew: 0 } });
  }
}
