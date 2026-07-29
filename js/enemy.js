// enemy.js — вражеский корабль: AI-состояния патруль/погоня/сдача,
// ведёт огонь когда игрок в секторе борта, при истощении спускает паруса
// и поднимает белый флаг (фирменная механика жанра, кормит абордаж и доли).
import * as THREE from 'three';
import { Ship } from './ship.js';
import { Assets } from './assets.js';
import { CONFIG, bus, clamp, lerpAngle } from './core.js';

// Классы вражеских кораблей: размер/живучесть/орудия/меткость/награда.
// Шлюп — быстрая добыча, бриг — равный бой, галеон Дозорных — босс-давилка.
// hunter — фрегат Дозора: спавнится директором при большой награде, агрится сразу.
export const ENEMY_CLASSES = {
  sloop:   { classId: 'sloop',   name: 'Шлюп «Чайка»',        cls: 'класс I',   maxHull: 90,  dmgMul: 0.7, speedMul: 1.18, aim: 0.55, aggro: 110, bounty: 600,  hullColor: 0x4a3c2a, sailColor: 0xd8c9a8 },
  brig:    { classId: 'brig',    name: 'Бриг «Алая Месть»',   cls: 'класс II',  maxHull: 230, dmgMul: 0.75, speedMul: 1.0,  aim: 0.75, aggro: 130, bounty: 1600, hullColor: 0x3a3230, sailColor: 0x8e2f32 },
  galleon: { classId: 'galleon', name: 'Галеон «Гром Дозора»', cls: 'класс III', maxHull: 440, dmgMul: 1.25, speedMul: 0.78, aim: 0.9, aggro: 150, bounty: 4000, hullColor: 0x2a3440, sailColor: 0x5a6478 },
  hunter:  { classId: 'galleon', name: 'Фрегат «Неминуемый»', cls: 'ДОЗОР',     maxHull: 500, dmgMul: 1.15, speedMul: 0.92, aim: 0.95, aggro: 1e9, bounty: 6000, hullColor: 0x2a3440, sailColor: 0xe8e4da },
};

export class EnemyShip extends Ship {
  constructor(scene, water, opts = {}) {
    const cls = ENEMY_CLASSES[opts.classId || 'brig'];
    super(scene, water, {
      ...opts,
      enemy: true,
      classId: cls.classId,
      hullColor: cls.hullColor,
      sailColor: cls.sailColor,
      flagColor: CONFIG.colors.flagEnemy,
      name: cls.name,
      maxHull: cls.maxHull,
      speedMul: cls.speedMul,
    });
    this.cls = cls;
    this.aiState = 'patrol';
    this.aggroRange = opts.aggroRange ?? cls.aggro;
    this.fireRange = CONFIG.ship.broadsideRange;
    this.reload = 2;
    this.smokeTimer = 0;
    this.patrolCenter = this.position.clone();
    this.patrolAngle = Math.random() * Math.PI * 2;
    this.aimSkill = opts.aimSkill ?? cls.aim;
    this.dmgMul = cls.dmgMul ?? 1; // сила залпа по классу (combat.js читает owner.dmgMul)
  }

  updateAI(dt, t, player, combat) {
    if (!this.alive) return;
    const dist = this.position.distanceTo(player.position);

    if (this.surrendered) { this.aiState = 'surrendered'; }
    else if (this.hull < this.maxHull * 0.22 || this.crew < 18) {
      this.surrender();
      this.aiState = 'surrendered';
      bus.emit('enemySurrender', this);
    } else if (dist < this.aggroRange) {
      if (this.aiState !== 'chase') bus.emit('enemySpotted', this);
      this.aiState = 'chase';
    } else {
      this.aiState = 'patrol';
    }

    switch (this.aiState) {
      case 'patrol': {
        this.patrolAngle += dt * 0.12;
        const tx = this.patrolCenter.x + Math.sin(this.patrolAngle) * 40;
        const tz = this.patrolCenter.z + Math.cos(this.patrolAngle) * 40;
        this.steerTo(tx, tz, dt);
        this.setSail(0.4);
        break;
      }
      case 'chase': {
        // держим дистанцию залпа и разворачиваемся бортом
        const bearing = Math.atan2(player.position.x - this.position.x, player.position.z - this.position.z);
        let want = bearing;
        if (dist < this.fireRange * 0.8) want = bearing + Math.PI / 2; // встать бортом
        this.steerHeading(want, dt);
        this.setSail(dist > this.fireRange ? 1 : 0.55);

        this.reload -= dt;
        if (this.reload <= 0 && dist < this.fireRange && player.alive) {
          const side = this.sideToward(player.position);
          if (side !== 0) {
            combat.aimError = 6.5 * (1.2 - this.aimSkill);
            combat.broadside(this, side, player);
            this.reload = CONFIG.ship.reloadTime * (1.1 + Math.random() * 0.5);
          }
        }
        break;
      }
      case 'surrendered': {
        this.rudder = 0;
        break;
      }
    }

    // дым при сильных повреждениях
    if (this.hull < this.maxHull * 0.55 && this.alive) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = this.hull < this.maxHull * 0.25 ? 0.25 : 0.6;
        const p = this.position.clone();
        p.y += 1.6;
        p.x += (Math.random() - 0.5) * 2;
        p.z += (Math.random() - 0.5) * 3;
        combat.smokePuff(p, this.hull < 25);
      }
    }
  }

  sideToward(worldPos) {
    // +1 если цель по правому борту, -1 по левому, 0 если вне секторов
    const dx = worldPos.x - this.position.x, dz = worldPos.z - this.position.z;
    const rel = Math.atan2(dx, dz) - this.heading;
    const a = Math.atan2(Math.sin(rel), Math.cos(rel));
    if (Math.abs(a - Math.PI / 2) < 0.9) return 1;
    if (Math.abs(a + Math.PI / 2) < 0.9) return -1;
    return 0;
  }

  steerTo(x, z, dt) {
    this.steerHeading(Math.atan2(x - this.position.x, z - this.position.z), dt);
  }

  // пересборка под новый класс (волны/охотники): новый вид + статы,
  // объект тот же — ссылки в main/combat/ui не рвутся
  reset(classId, position) {
    const cls = ENEMY_CLASSES[classId];
    this.scene.remove(this.group);
    const view = Assets.buildShip(cls.classId, {
      enemy: true, hullColor: cls.hullColor, sailColor: cls.sailColor,
      flagColor: CONFIG.colors.flagEnemy,
    });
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
    this.group.position.copy(position);
    this.scene.add(this.group);

    this.cls = cls;
    this.name = cls.name;
    this.maxHull = cls.maxHull; this.hull = cls.maxHull;
    this.sails = 100; this.crew = 100;
    this.speedMul = cls.speedMul;
    this.alive = true; this.surrendered = false; this.sinking = 0;
    this.group.visible = true;
    this.group.rotation.set(0, this.heading, 0);
    this.aiState = 'patrol';
    this.aggroRange = cls.aggro;
    this.aimSkill = cls.aim;
    this.dmgMul = cls.dmgMul ?? 1;
    this.reload = 3;
    this.patrolCenter = position.clone();
    this.patrolAngle = Math.random() * Math.PI * 2;
    for (const s of this.wakePool) { s.life = 0; s.mesh.material.opacity = 0; }
    this.setSail(0.4);
  }

  steerHeading(want, dt) {
    const before = this.heading;
    this.heading = lerpAngle(this.heading, want, clamp(dt * 1.4, 0, 1));
    let d = (want - before) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    this.rudder = clamp(d * 2.5, -1, 1);
  }
}
