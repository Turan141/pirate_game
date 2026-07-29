// combat.js — бортовые залпы: ядра с баллистикой и АВТОДОВОДКОЙ в конусе борта
// (ручное прицеливание на таче убивает fun — скилл в позиционировании, не в наведении),
// брызги, вспышки попаданий, дым повреждений, урон по корпус/паруса/команда.
import * as THREE from 'three';
import { CONFIG, bus, clamp } from './core.js';

const BALL_R = 0.28;

// Типы снарядов — тактика трёх полос: ядро грызёт корпус,
// книппель рвёт паруса (обездвижить → абордаж), картечь косит команду.
export const AMMO = {
  ball:  { label: 'ЯДРО',     icon: '●', dmg: { hull: [2, 5],  sails: [0, 0],  crew: [0, 0]  }, ballsPerGun: 1, spread: 0,   scale: 1 },
  chain: { label: 'КНИППЕЛЬ', icon: '⛓', dmg: { hull: [1, 2],  sails: [4, 8],  crew: [0, 0]  }, ballsPerGun: 1, spread: 0,   scale: 0.85 },
  grape: { label: 'КАРТЕЧЬ',  icon: '⁂', dmg: { hull: [0, 1],  sails: [1, 2],  crew: [3, 6]  }, ballsPerGun: 3, spread: 2.4, scale: 0.55 },
};
const roll = ([a, b]) => a + Math.random() * (b - a);

export class Combat {
  constructor(scene) {
    this.scene = scene;
    this.balls = [];
    this.effects = [];

    this.ballGeo = new THREE.SphereGeometry(BALL_R, 6, 5);
    this.ballMat = new THREE.MeshBasicMaterial({ color: 0x14100c });

    const ringGeo = new THREE.RingGeometry(0.5, 1, 14);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringGeo = ringGeo;

    // текстура дыма — радиальный градиент на canvas (без внешних ассетов)
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const ctx = cv.getContext('2d');
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(200,200,200,0.85)');
    grad.addColorStop(1, 'rgba(200,200,200,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    this.smokeTex = new THREE.CanvasTexture(cv);
  }

  // залп бортом. target (Ship|null) — автодоводка; side: +1/-1; ammoType из AMMO
  broadside(ship, side, target, ammoType = 'ball') {
    const ammo = AMMO[ammoType] || AMMO.ball;
    const ports = ship.gunPorts(side);
    const errBase = target ? (this.aimError ?? 3.2) : 0;
    ports.forEach((p, i) => {
      for (let k = 0; k < ammo.ballsPerGun; k++) {
        let vel;
        if (target) {
          // упреждение: точка с учётом скорости цели, время полёта фиксированное
          const tFly = 1.15 + i * 0.02;
          const aim = this.interceptPoint(ship, target, tFly);
          aim.x += (Math.random() - 0.5) * (errBase + ammo.spread);
          aim.z += (Math.random() - 0.5) * (errBase + ammo.spread);
          vel = new THREE.Vector3(
            (aim.x - p.x) / tFly,
            (0.5 * CONFIG.ship.ballGravity * tFly * tFly + 0.4) / tFly,
            (aim.z - p.z) / tFly,
          );
        } else {
          const a = ship.heading + side * Math.PI / 2 + (Math.random() - 0.5) * 0.05 * ammo.ballsPerGun;
          vel = new THREE.Vector3(Math.sin(a) * CONFIG.ship.ballSpeed, 4.5, Math.cos(a) * CONFIG.ship.ballSpeed);
        }
        this.spawnBall(p, vel, ship, i * 0.07 + k * 0.03, ammoType, ammo.scale);
      }
    });
    bus.emit('fired', { ship, side });
  }

  // точка упреждения по цели — общая для залпа и индикатора в HUD
  interceptPoint(ship, target, tFly = 1.15) {
    return target.position.clone()
      .add(target.forward.clone().multiplyScalar(target.speed * tFly * 0.8));
  }

  spawnBall(pos, vel, owner, delay = 0, ammoType = 'ball', scale = 1) {
    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    mesh.scale.setScalar(scale);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.balls.push({ mesh, vel: vel.clone(), owner, life: 6, delay, ammoType });
  }

  splash(pos) {
    bus.emit('splash', { pos });
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({
      color: 0xeaf6f4, transparent: true, opacity: 0.85, depthWrite: false,
    }));
    m.position.set(pos.x, 0.08, pos.z);
    this.scene.add(m);
    this.effects.push({ mesh: m, t: 0, dur: 0.7, kind: 'splash' });
    // столб брызг
    const sp = new THREE.Mesh(
      new THREE.ConeGeometry(0.5, 1.3, 6),
      new THREE.MeshBasicMaterial({ color: 0xdff2f0, transparent: true, opacity: 0.55, depthWrite: false })
    );
    sp.position.set(pos.x, 0.3, pos.z);
    this.scene.add(sp);
    this.effects.push({ mesh: sp, t: 0, dur: 0.55, kind: 'spray' });
  }

  hitFlash(pos) {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffc04d, transparent: true, opacity: 0.95 })
    );
    m.position.copy(pos);
    this.scene.add(m);
    this.effects.push({ mesh: m, t: 0, dur: 0.3, kind: 'flash' });
    bus.emit('hit', { pos });
  }

  // дымок повреждений (вызывается периодически сильно битым кораблём)
  smokePuff(pos, dark = false) {
    const mat = new THREE.SpriteMaterial({
      map: this.smokeTex, color: dark ? 0x50453c : 0x9a938a, transparent: true, opacity: 0.75, depthWrite: false,
    });
    const s = new THREE.Sprite(mat);
    s.position.copy(pos);
    s.scale.setScalar(1.2);
    this.scene.add(s);
    this.effects.push({ mesh: s, t: 0, dur: 2.2, kind: 'smoke' });
  }

  update(dt, ships) {
    // ядра
    for (const b of this.balls) {
      if (b.delay > 0) { b.delay -= dt; b.mesh.visible = false; continue; }
      b.mesh.visible = true;
      b.vel.y -= CONFIG.ship.ballGravity * dt;
      b.mesh.position.addScaledVector(b.vel, dt);
      b.life -= dt;

      const p = b.mesh.position;
      if (p.y <= 0.05) { this.splash(p); b.life = 0; continue; }

      for (const s of ships) {
        if (s === b.owner || !s.alive) continue;
        const d = p.distanceTo(s.position) / (s.beam / 3.4 || 1); // крупный корабль — крупная цель
        if (d < 3.6 && p.y < 6) {
          this.hitFlash(p.clone());
          const ammo = AMMO[b.ammoType] || AMMO.ball;
          const mul = b.owner.dmgMul || 1; // ветка «Орудия» у игрока
          const dmg = {
            hull: roll(ammo.dmg.hull) * mul,
            sails: roll(ammo.dmg.sails) * mul,
            crew: roll(ammo.dmg.crew) * mul,
          };
          s.applyDamage(dmg);
          bus.emit('damage', { target: s, pos: p.clone(), dmg });
          b.life = 0;
          break;
        }
      }
    }
    this.balls = this.balls.filter(b => {
      if (b.life <= 0) { this.scene.remove(b.mesh); return false; }
      return true;
    });

    // эффекты
    for (const e of this.effects) {
      e.t += dt;
      const k = clamp(e.t / e.dur, 0, 1);
      if (e.kind === 'splash') {
        e.mesh.scale.setScalar(0.5 + k * 3.2);
        e.mesh.material.opacity = 0.85 * (1 - k);
      } else if (e.kind === 'spray') {
        e.mesh.scale.set(1 + k * 0.8, 1 + k * 1.2, 1 + k * 0.8);
        e.mesh.position.y = 0.3 + k * 0.9;
        e.mesh.material.opacity = 0.55 * (1 - k);
      } else if (e.kind === 'flash') {
        e.mesh.scale.setScalar(1 + k * 1.3);
        e.mesh.material.opacity = 0.95 * (1 - k);
      } else if (e.kind === 'smoke') {
        e.mesh.position.y += dt * 1.1;
        e.mesh.scale.addScalar(dt * 1.6);
        e.mesh.material.opacity = 0.75 * (1 - k);
      }
    }
    this.effects = this.effects.filter(e => {
      if (e.t >= e.dur) { this.scene.remove(e.mesh); return false; }
      return true;
    });
  }
}
