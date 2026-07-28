// hunters.js — директор волн врагов и охотников Дозорных.
// Архитектура игры — один враг, поэтому «волна» = тот же объект,
// пересобранный reset() под новый класс после гибели/плена предыдущего.
// Награда за голову решает, кто придёт следующим: до 20k — пираты,
// 20–35k — шанс фрегата Дозора, 35k+ — Дозор охотится всегда.
import * as THREE from 'three';
import { bus } from './core.js';

const RESPAWN_SUNK = 22;    // сек после потопления
const RESPAWN_BOARDED = 30; // сек после абордажа
const SPAWN_DIST = 300;

export class HunterDirector {
  constructor(enemy, gameState, ui) {
    this.enemy = enemy;
    this.gs = gameState;
    this.ui = ui;
    this.timer = -1;
    this.boarded = false;
    bus.on('boardingWon', () => { this.boarded = true; });
  }

  pickClass() {
    const b = this.gs.bounty;
    if (b >= 35000) return 'hunter';
    if (b >= 20000) return Math.random() < 0.5 ? 'hunter' : 'galleon';
    const r = Math.random();
    return r < 0.5 ? 'sloop' : r < 0.85 ? 'brig' : 'galleon';
  }

  update(dt, playerPos, seaActive) {
    if (!seaActive) return; // в порту/абордаже волны не спавнятся
    const e = this.enemy;
    const inactive = !e.alive || (e.surrendered && this.boarded);
    if (!inactive) { this.timer = -1; return; }
    if (this.timer < 0) this.timer = e.alive ? RESPAWN_BOARDED : RESPAWN_SUNK;
    this.timer -= dt;
    if (this.timer > 0) return;

    const cls = this.pickClass();
    const ang = Math.random() * Math.PI * 2;
    const pos = new THREE.Vector3(
      playerPos.x + Math.sin(ang) * SPAWN_DIST, 0, playerPos.z + Math.cos(ang) * SPAWN_DIST,
    );
    e.reset(cls, pos);
    this.boarded = false;
    this.timer = -1;
    if (cls === 'hunter') {
      this.ui.toast('Слухи докатились до Дозора. За твоей головой вышел охотник.');
    }
  }
}
