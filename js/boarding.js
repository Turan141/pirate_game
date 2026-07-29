// boarding.js — режим АБОРДАЖ: оркестратор двух мини-игр.
// «Битва команд» (js/boarding/crewBattle.js) — тактика по плиткам палубы,
// «Битва капитанов» (js/boarding/duel.js) — тайминг-дуэль, вызов в любой момент.
// Связь с игрой — через bus: boardingStarted/boardingWon/boardingLost.
import * as THREE from 'three';
import { bus, clamp } from './core.js';
import { OFFICERS } from './ui.js';
import { CrewBattle } from './boarding/crewBattle.js';
import { Duel } from './boarding/duel.js';

const M = (color, extra = {}) => new THREE.MeshStandardMaterial({
  color, roughness: 0.85, flatShading: true, ...extra,
});

export class BoardingMode {
  constructor(scene, camera, ui) {
    this.scene = scene;
    this.camera = camera;
    this.ui = ui;
    this.props = null;
    this.crew = null;
    this.duelGame = null;
    this.duelCd = 0;
    this.over = false;
  }

  enter({ player, enemy }) {
    this.player = player;
    this.enemy = enemy;
    this.over = false;
    this.duelCd = 0;
    this.result = null;

    // ставим корабли бортами друг к другу (зазор под трапы и крючья)
    const mid = player.position.clone().add(enemy.position).multiplyScalar(0.5);
    const h = player.heading;
    player.position.set(mid.x - Math.cos(h) * 3.5, 0, mid.z + Math.sin(h) * 3.5);
    enemy.position.set(mid.x + Math.cos(h) * 3.5, 0, mid.z - Math.sin(h) * 3.5);
    enemy.heading = h;
    enemy.group.rotation.y = h;
    player.speed = enemy.speed = 0;
    player.rudder = enemy.rudder = 0;
    player.setSail(0);
    this.mid = mid;

    // крючья и трапы (косметика)
    this.props = new THREE.Group();
    const dir = new THREE.Vector3(Math.cos(h), 0, -Math.sin(h)); // от игрока к врагу
    for (const dz of [-3, 0, 3]) {
      const side = new THREE.Vector3(Math.sin(h), 0, Math.cos(h)).multiplyScalar(dz);
      const a = player.position.clone().add(side).add(dir.clone().multiplyScalar(1.7));
      const b = enemy.position.clone().add(side).add(dir.clone().multiplyScalar(-1.7));
      a.y = b.y = 1.0;
      const len = a.distanceTo(b);
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, len, 4), M(0x4a3626));
      rope.position.copy(a).lerp(b, 0.5);
      rope.lookAt(b);
      rope.rotateX(Math.PI / 2);
      this.props.add(rope);
    }
    for (const dz of [-1.5, 1.5]) {
      const side = new THREE.Vector3(Math.sin(h), 0, Math.cos(h)).multiplyScalar(dz);
      const plank = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.12, 0.7), M(0x9a7a4a));
      plank.position.copy(mid).add(side);
      plank.position.y = 1.05;
      plank.rotation.y = h;
      this.props.add(plank);
    }
    this.scene.add(this.props);

    // сетка боя — отдельная группа в локальных координатах (x — борта, z — киль)
    this.gridGroup = new THREE.Group();
    this.gridGroup.position.copy(mid);
    this.gridGroup.rotation.y = h;
    this.scene.add(this.gridGroup);
    const grid = new THREE.GridHelper(8, 4, 0xe9d8ac, 0xe9d8ac);
    grid.material.transparent = true;
    grid.material.opacity = 0.14;
    grid.position.y = 1.02;
    grid.scale.set(1.1, 1, 0.85); // ряды ±4 по x, колонки ±3.2 по z
    this.gridGroup.add(grid);

    // --- Битва команд ---
    this.crew = new CrewBattle(this.gridGroup);
    const clsId = this.enemy.cls?.classId;
    const enemyRout = BoardingMode.CREW_ROUT[clsId] ?? 0.45;
    const enemyMul = BoardingMode.CREW_MUL[clsId] ?? 0.85;
    const dmgCoef = BoardingMode.CREW_COEF[clsId] ?? 0.0035;
    this.crew.setup(Math.round(player.crew), Math.round(enemy.crew), OFFICERS, { enemyRout, enemyMul, dmgCoef });
    this.crew.onChange = (kind, payload) => {
      if (kind === 'over') this._crewOver(payload);
      else if (kind === 'select') this.ui.boardLog('Группа выбрана — тапни клетку для перебежки.');
    };

    // --- Дуэль (по вызову) ---
    this.duelGame = new Duel({
      root: document.getElementById('duelUI'),
      fill: document.getElementById('duelFill'),
      msg: document.getElementById('duelMsg'),
      hpP: document.getElementById('duelHpP'),
      hpE: document.getElementById('duelHpE'),
      foe: document.getElementById('duelFoe'),
    });
    document.getElementById('duelAttack').onclick = () => this.duelGame.press('attack');
    document.getElementById('duelParry').onclick = () => this.duelGame.press('parry');
    document.getElementById('duelFeint').onclick = () => this.duelGame.press('feint');

    // тапы по палубе (мимо UI) — raycast в плоскость палубы
    this._ray = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._onTap = e => {
      if (this.over || this.duelGame.active) return;
      if (e.target.tagName !== 'CANVAS') return;
      this._ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      this._ray.setFromCamera(this._ndc, this.camera);
      const t = (1.35 - this._ray.ray.origin.y) / this._ray.ray.direction.y;
      if (t < 0) return;
      const p = this._ray.ray.origin.clone().addScaledVector(this._ray.ray.direction, t);
      const local = this.gridGroup.worldToLocal(p);
      this.crew.tap(local.x, local.z);
    };
    addEventListener('pointerdown', this._onTap);

    this.ui.showBoardingUI(true, enemy);
    this.ui.showTitle('АБОРДАЖ!', 'тап: группа → клетка. Решают офицеры и шпага');
    bus.emit('boardingStarted');
    window.__boarding = { result: null, crewDur: 0, duelDur: 0, losses: null };
  }

  // «Общий натиск» (кнопка actAttack): все группы — к ближайшему врагу
  attackRound() {
    if (this.over || !this.crew) return;
    for (const g of this.crew.groups) {
      if (g.side !== 0 || !g.active || g.moveT >= 0) continue;
      const foe = this.crew.groups
        .filter(f => f.side === 1 && f.active)
        .sort((a, b) => (Math.abs(a.col - g.col) + Math.abs(a.row - g.row)) - (Math.abs(b.col - g.col) + Math.abs(b.row - g.row)))[0];
      if (!foe) continue;
      // шаг к врагу по самой длинной оси
      const dc = Math.sign(foe.col - g.col), dr = Math.sign(foe.row - g.row);
      const tries = Math.abs(foe.col - g.col) >= Math.abs(foe.row - g.row)
        ? [[g.col + dc, g.row], [g.col, g.row + dr]]
        : [[g.col, g.row + dr], [g.col + dc, g.row]];
      for (const [c, r] of tries) if (this.crew.orderMove(g, c, r)) break;
    }
    this.ui.boardLog('<b>Общий натиск!</b> Все группы пошли вперёд.');
  }

  // «Вызвать на дуэль» (кнопка actDuel; main.js зовёт states.current.duel?.())
  // Сила капитана — по классу корабля: галеонский дуэлянт жёстче.
  static DUEL_FOES = {
    sloop:   { hp: 190, parry: 0.22, telMul: 1.1,  win: 0.35, dmg: 10 },
    brig:    { hp: 200, parry: 0.28, telMul: 1.0,  win: 0.3,  dmg: 10 },
    galleon: { hp: 220, parry: 0.4,  telMul: 0.65, win: 0.18, dmg: 10 },
  };
  static CREW_ROUT = { sloop: 0.45, brig: 0.45, galleon: 0.3 }; // мораль команды врага
  static CREW_MUL = { sloop: 0.7, brig: 0.85, galleon: 2.9 };  // боевой дух команды
  static CREW_COEF = { sloop: 0.0035, brig: 0.0035, galleon: 0.006 }; // темп боя

  duel() {
    if (this.over || this.duelGame.active || this.duelCd > 0) return;
    const f = BoardingMode.DUEL_FOES[this.enemy.cls?.classId] || BoardingMode.DUEL_FOES.brig;
    this.duelGame.start({
      foeHp: f.hp, foeParry: f.parry, telMul: f.telMul, parryWin: f.win, foeDmg: f.dmg,
      onEnd: res => {
        this.duelCd = 10;
        if (res === 'win') this._win('Слейд пал в дуэли — команда сдаётся!');
        else {
          this.player.applyDamage({ crew: 15 });
          this.ui.boardLog('<b>Дуэль проиграна.</b> −15 команды. Бой продолжается!');
          this.ui.setStatus?.(this.player);
        }
      },
    });
    this.ui.boardLog('<b>Дуэль!</b> Капитан против капитана — бой команд затаил дыхание.');
  }

  _crewOver(winner) {
    if (this.over) return;
    if (winner === 'player') this._win('Палуба наша! Призовая команда закрепляется.');
    else this._lose();
  }

  _win(text) {
    if (this.over) return;
    this.over = true;
    this.result = 'won';
    this.enemy.crew = 0;
    // потери игрока по итогам боя (беглецы возвращаются)
    this.player.applyDamage({ crew: this.crew.losses.player });
    this.ui.boardLog(`<b>${text}</b>`);
    this._stats();
    bus.emit('boardingWon', this.enemy);
  }

  _lose() {
    if (this.over) return;
    this.over = true;
    this.result = 'lost';
    this.player.applyDamage({ crew: this.crew.losses.player });
    this.ui.boardLog('<b>Нас смяли.</b> Рубите канаты, уходим!');
    this._stats();
    bus.emit('boardingLost');
  }

  _stats() {
    window.__boarding = {
      result: this.result,
      crewDur: +this.crew.duration.toFixed(1),
      duelDur: +(this.duelGame.duration || 0).toFixed(1),
      losses: { player: Math.round(this.crew.losses.player), enemy: Math.round(this.crew.losses.enemy) },
    };
  }

  exit() {
    removeEventListener('pointerdown', this._onTap);
    this.duelGame?.stop();
    this.crew?.dispose();
    this.crew = null;
    if (this.gridGroup) { this.scene.remove(this.gridGroup); this.gridGroup = null; }
    if (this.props) { this.scene.remove(this.props); this.props = null; }
    this.ui.showBoardingUI(false);
  }

  update(dt, t) {
    if (this.duelCd > 0) this.duelCd -= dt;
    if (this.duelGame?.active) this.duelGame.update(dt);
    else this.crew?.update(dt);

    // камера сверху со стороны игрока, ПОПЕРЁК оси кораблей (по нормали борта),
    // чтобы палубы были видны, а паруса не загораживали клетки
    const h = this.enemy.heading;
    const nx = -Math.cos(h), nz = Math.sin(h); // нормаль борта, сторона игрока
    const camTarget = new THREE.Vector3(this.mid.x + nx * 9, 14, this.mid.z + nz * 9);
    this.camera.position.lerp(camTarget, clamp(dt * 2.5, 0, 1));
    this.camera.lookAt(this.mid.x, 0, this.mid.z);

    // выделенная группа пульсирует
    for (const g of this.crew?.groups || []) {
      if (g.dead || g.moveT >= 0) continue;
      const sel = this.crew.selected === g;
      const base = 0.8 + 0.35 * clamp(g.men / 12, 0, 2);
      const k = sel ? base * (1 + Math.sin(t * 6) * 0.08) : base;
      g.mesh.scale.set(k, 1, k);
      if (!g.routed) g.mesh.position.y = 1.35 + Math.sin(t * 3 + g.id) * 0.05;
    }
  }
}
