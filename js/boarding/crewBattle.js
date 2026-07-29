// crewBattle.js — мини-игра «Битва команд»: тактика по плиткам на сцепленных
// палубах. Общая сетка 5×4: ряды 0–1 — палуба игрока, 2–3 — врага, колонки
// вдоль киля. Группы (~12 человек) двигаются по тапу, соседние дерутся сами,
// офицеры усиливают свою группу. Логика живёт здесь, оркестровка — boarding.js.
import * as THREE from 'three';
import { clamp } from '../core.js';

export const COLS = 5, ROWS = 4;
const CELL = 1.6;            // шаг сетки вдоль киля
const ROW_X = [-4.0, -2.6, 2.6, 4.0]; // боковые смещения рядов (игрок слева)
const MEN_PER_GROUP = 20;
const TICK = 0.5;            // боевой тик, сек
const MOVE_TIME = 0.55;      // перебежка на клетку, сек
const DMG_COEF = 0.0035;     // доля людей группы = урон за тик
const ROUT_PLAYER = 0.3;     // наши бегут ниже 30% (остальное — офицеры держат)
const OFFICER_MUL = 0.35;    // усиление группы за сердце офицера
const MAX_ATTACKERS = 2;     // больше двух групп в одну не бьют (толпа мешается)

const M = (color, extra = {}) => new THREE.MeshStandardMaterial({
  color, roughness: 0.85, flatShading: true, ...extra,
});

let _gid = 0;

class Group {
  constructor(side, men, col, row, mesh, label) {
    this.id = ++_gid;
    this.side = side;          // 0 — игрок, 1 — враг
    this.men = men;
    this.maxMen = men;
    this.col = col; this.row = row;
    this.mesh = mesh;
    this.label = label;        // спрайт с числом людей
    this.officerHearts = 0;    // усиление офицера на группе
    this.moveT = -1;           // >=0 — идёт перебежка
    this.from = null; this.to = null;
    this.routed = false;
    this.dead = false;
  }
  get atkMul() { return this.side === 0 ? 1 + OFFICER_MUL * this.officerHearts : (this.battle?.enemyMul ?? 1); }
  get defMul() { return this.side === 0 ? 1 / (1 + 0.3 * this.officerHearts) : 1; } // офицеры держат строй
  get active() { return !this.dead && !this.routed; }
}

export class CrewBattle {
  // parent — THREE.Group (уже повёрнут по курсу кораблей, центр — mid)
  constructor(parent) {
    this.parent = parent;
    this.groups = [];
    this.over = null;          // null | 'player' | 'enemy'
    this.losses = { player: 0, enemy: 0 };
    this.tickT = 0;
    this.selected = null;
    this.duration = 0;
    this.onChange = null;      // колбэк для UI (выделение/конец)
  }

  // worldPos в ЛОКАЛЬНЫХ координатах parent → клетка {col,row} или null
  cellAt(lx, lz) {
    const c = Math.round(lz / CELL + (COLS - 1) / 2);
    let bestRow = -1, bestD = 1e9;
    for (let r = 0; r < ROWS; r++) {
      const d = Math.abs(lx - ROW_X[r]);
      if (d < bestD) { bestD = d; bestRow = r; }
    }
    if (c < 0 || c >= COLS || bestD > 0.9) return null;
    return { col: c, row: bestRow };
  }

  cellPos(col, row, out = new THREE.Vector3()) {
    out.set(ROW_X[row], 1.35, (col - (COLS - 1) / 2) * CELL);
    return out;
  }

  groupAt(col, row) {
    return this.groups.find(g => g.active && g.col === col && g.row === row) || null;
  }

  setup(playerCrew, enemyCrew, officers = [], { enemyRout = 0.5, enemyMul = 1, dmgCoef = DMG_COEF } = {}) {
    this.routAt = { 0: ROUT_PLAYER, 1: enemyRout }; // мораль: своя и по классу врага
    this.enemyMul = enemyMul;                       // боевой дух команды врага по классу
    this.dmgCoef = dmgCoef;                         // темп боя по классу (галеону — быстрее)
    const mk = (side, men, col, row) => {
      const mesh = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.3, 0.7, 2, 6),
        M(side === 0 ? 0x3a6ea5 : 0xa33327));
      mesh.castShadow = true;
      this.cellPos(col, row, mesh.position);
      this.parent.add(mesh);
      const label = this._mkLabel(men);
      label.position.copy(mesh.position).add(new THREE.Vector3(0, 1.1, 0));
      this.parent.add(label);
      const g = new Group(side, men, col, row, mesh, label);
      g.battle = this;
      this.groups.push(g);
      return g;
    };
    // игрок — ряды 0–1, враг — ряды 2–3; расстановка веером
    const nP = Math.max(2, Math.round(playerCrew / MEN_PER_GROUP));
    const nE = Math.max(2, Math.round(enemyCrew / MEN_PER_GROUP));
    for (let i = 0; i < nP; i++) mk(0, MEN_PER_GROUP, i % COLS, i < COLS ? 1 : 0);
    for (let i = 0; i < nE; i++) mk(1, MEN_PER_GROUP, i % COLS, i < COLS ? 2 : 3);
    // офицеры — на сильнейшие группы игрока (сердца = усиление)
    const mine = this.groups.filter(g => g.side === 0);
    officers.slice(0, mine.length).forEach((o, i) => {
      mine[i].officerHearts = o.hearts || 1;
      mine[i].mesh.material.color.setHex(0x5a9ed5); // подсветка «с офицером»
    });
    // излишки людей сверх групп учитываем в первой группе
    mine[0].men += Math.max(0, playerCrew - nP * MEN_PER_GROUP);
    mine[0].maxMen = mine[0].men;
    const foes = this.groups.filter(g => g.side === 1);
    foes[0].men += Math.max(0, enemyCrew - nE * MEN_PER_GROUP);
    foes[0].maxMen = foes[0].men;
    this._syncVisuals();
  }

  _mkLabel(men) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const tex = new THREE.CanvasTexture(cv);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
    sp.scale.setScalar(1.1);
    sp.userData.cv = cv; sp.userData.tex = tex;
    this._drawLabel(sp, men);
    return sp;
  }

  _drawLabel(sp, men) {
    const ctx = sp.userData.cv.getContext('2d');
    ctx.clearRect(0, 0, 64, 64);
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(10,8,6,0.9)'; ctx.lineWidth = 6;
    ctx.strokeText(String(Math.max(0, Math.round(men))), 32, 32);
    ctx.fillStyle = '#f2e3c6';
    ctx.fillText(String(Math.max(0, Math.round(men))), 32, 32);
    sp.userData.tex.needsUpdate = true;
  }

  // приказ группе: соседняя свободная клетка
  orderMove(g, col, row) {
    if (!g || !g.active || g.moveT >= 0) return false;
    if (Math.abs(col - g.col) + Math.abs(row - g.row) !== 1) return false;
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return false;
    if (this.groupAt(col, row)) return false;
    g.from = new THREE.Vector2(g.col, g.row);
    g.to = new THREE.Vector2(col, row);
    g.moveT = 0;
    g.col = col; g.row = row; // клетка занята сразу — анти-гонки
    return true;
  }

  // тап игрока: по своей группе — выделить, по клетке — приказ выделенной
  tap(lx, lz) {
    const cell = this.cellAt(lx, lz);
    if (!cell) return;
    const g = this.groupAt(cell.col, cell.row);
    if (g && g.side === 0) {
      this.selected = g;
      this.onChange?.('select', g);
    } else if (this.selected) {
      if (this.orderMove(this.selected, cell.col, cell.row)) this.onChange?.('move', this.selected);
    }
  }

  _combatTick() {
    const act = this.groups.filter(g => g.active && g.moveT < 0);
    const attackersOf = new Map(); // жертва → сколько групп её бьют в этот тик
    for (const g of act) {
      const foes = act.filter(o =>
        o.side !== g.side && Math.abs(o.col - g.col) + Math.abs(o.row - g.row) === 1);
      if (!foes.length) continue;
      // делим урон между соседями; рандом ±30%; толпа мешается (см. MAX_ATTACKERS)
      const per = (g.men * this.dmgCoef * g.atkMul) / foes.length;
      for (const f of foes) {
        const n = (attackersOf.get(f) || 0) + 1;
        attackersOf.set(f, n);
        const crowd = n > MAX_ATTACKERS ? MAX_ATTACKERS / n : 1;
        this._hurt(f, per * crowd * (0.7 + Math.random() * 0.6), g.side);
      }
    }
  }

  _hurt(g, dmg, bySide) {
    const lost = Math.min(g.men, dmg * g.defMul);
    g.men -= lost;
    if (bySide === 0) this.losses.enemy += lost; else this.losses.player += lost;
    this._drawLabel(g.label, g.men);
    if (g.men <= 0.5) {
      g.dead = true;
      this.parent.remove(g.mesh); this.parent.remove(g.label);
    } else if (!g.routed && g.men < g.maxMen * this.routAt[g.side]) {
      g.routed = true; // бежит к своей кромке и сходит с поля боя
      this.losses[g.side === 0 ? 'player' : 'enemy'] += 0; // люди сохраняются
    }
  }

  _syncVisuals() {
    for (const g of this.groups) {
      if (g.dead) continue;
      const k = 0.8 + 0.35 * clamp(g.men / MEN_PER_GROUP, 0, 2);
      g.mesh.scale.set(k, 1, k);
    }
  }

  update(dt) {
    if (this.over) return;
    this.duration += dt;
    // перебежки
    for (const g of this.groups) {
      if (g.moveT < 0 || g.dead) continue;
      g.moveT += dt;
      const k = clamp(g.moveT / MOVE_TIME, 0, 1);
      const a = this.cellPos(g.from.x, g.from.y, new THREE.Vector3());
      const b = this.cellPos(g.to.x, g.to.y, new THREE.Vector3());
      g.mesh.position.lerpVectors(a, b, k);
      g.mesh.position.y = 1.35 + Math.sin(k * Math.PI) * 0.35; // перебежка вприпрыжку
      g.label.position.copy(g.mesh.position).add(new THREE.Vector3(0, 1.1, 0));
      if (k >= 1) g.moveT = -1;
    }
    // боевые тики
    this.tickT += dt;
    if (this.tickT >= TICK) {
      this.tickT -= TICK;
      this._combatTick();
      this._syncVisuals();
      this.onChange?.('tick');
    }
    // бегущие группы сходят с поля боя (люди не считаются потерями)
    for (const g of this.groups) {
      if (!g.routed || g.dead) continue;
      const dir = g.side === 0 ? -1 : 1;
      g.mesh.position.x += dir * dt * 2.2;
      g.label.position.copy(g.mesh.position).add(new THREE.Vector3(0, 1.1, 0));
      if (Math.abs(g.mesh.position.x) > 4.5) {
        g.dead = true;
        this.parent.remove(g.mesh); this.parent.remove(g.label);
      }
    }
    // конец боя: у кого-то не осталось активных групп
    const pAlive = this.groups.some(g => g.side === 0 && g.active);
    const eAlive = this.groups.some(g => g.side === 1 && g.active);
    if (!pAlive) this.over = 'enemy';
    else if (!eAlive) this.over = 'player';
    if (this.over) this.onChange?.('over', this.over);
  }

  dispose() {
    for (const g of this.groups) {
      if (!g.dead) { this.parent.remove(g.mesh); this.parent.remove(g.label); }
    }
    this.groups = [];
  }
}
