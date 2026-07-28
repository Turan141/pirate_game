// boarding.js — абордаж: два корабля сцеплены бортами, камера сверху,
// жетоны команд на палубах, исход решают офицеры (механика №2) или дуэль.
import * as THREE from 'three';
import { bus, clamp } from './core.js';
import { OFFICERS } from './ui.js';

const M = (color, extra = {}) => new THREE.MeshStandardMaterial({
  color, roughness: 0.85, flatShading: true, ...extra,
});

export class BoardingMode {
  constructor(scene, camera, ui) {
    this.scene = scene;
    this.camera = camera;
    this.ui = ui;
    this.tokens = [];
    this.props = null;
    this.roundTimer = 0;
    this.over = false;
  }

  enter({ player, enemy }) {
    this.player = player;
    this.enemy = enemy;
    this.over = false;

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

    // крючья и трапы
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
    // сетка палубы (тактика «по плиткам»)
    for (const ship of [player, enemy]) {
      const grid = new THREE.GridHelper(9, 5, 0xe9d8ac, 0xe9d8ac);
      grid.material.transparent = true;
      grid.material.opacity = 0.14;
      grid.position.copy(ship.position);
      grid.position.y = 1.02;
      grid.rotation.y = h;
      grid.scale.z = 1.25;
      this.props.add(grid);
    }
    this.scene.add(this.props);

    // жетоны команд: сила зависит от полосы «команда»
    this.spawnCrew(player, Math.round(2 + player.crew / 18), 0x3a6ea5, h, -1);
    this.spawnCrew(enemy, Math.round(1 + enemy.crew / 18), 0xa33327, h, 1);

    this.ui.showBoardingUI(true, enemy);
    this.ui.showTitle('АБОРДАЖ!', 'крючья брошены — решают офицеры');
    bus.emit('boardingStarted');
  }

  spawnCrew(ship, count, color, h, sideSign) {
    for (let i = 0; i < count; i++) {
      const t = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 2, 6), M(color));
      const fwd = new THREE.Vector3(Math.sin(h), 0, Math.cos(h));
      const side = new THREE.Vector3(Math.cos(h), 0, -Math.sin(h));
      t.position.copy(ship.position)
        .add(fwd.multiplyScalar(-3.5 + (i % 5) * 1.6))
        .add(side.multiplyScalar(sideSign * (-0.6 + Math.floor(i / 5) * 1.1)));
      t.position.y = 1.35;
      t.userData.baseY = t.position.y;
      t.userData.phase = Math.random() * 6.28;
      t.castShadow = true;
      this.scene.add(t);
      this.tokens.push({ mesh: t, ship, side: sideSign });
    }
  }

  // раунд боя команд: бросок офицеров против экипажа врага
  attackRound() {
    if (this.over) return;
    const atk = OFFICERS.reduce((s, o) => s + o.hearts, 0)
      + (this.player.boardingBonus || 0) + Math.random() * 6;
    const def = 4 + Math.random() * 8 + this.enemy.crew / 25;
    if (atk >= def) {
      this.enemy.applyDamage({ crew: 12 + Math.random() * 8 });
      this.killToken(1);
      this.ui.boardLog(`<b>Гром и Джо прорубаются!</b> Враги падают за борт (−команда)`);
    } else {
      this.player.applyDamage({ crew: 8 + Math.random() * 6 });
      this.killToken(-1);
      this.ui.boardLog(`Враг контратакует у трапа. <b>Наши отступают</b> (−команда)`);
    }
    this.checkEnd();
  }

  duel() {
    if (this.over) return;
    const win = Math.random() > 0.35;
    if (win) {
      this.enemy.applyDamage({ crew: 100 });
      this.ui.boardLog(`<b>Дуэль!</b> Выпад — парирование — финт. Слейд роняет шпагу!`);
      this.killToken(1); this.killToken(1);
    } else {
      this.player.applyDamage({ crew: 15 });
      this.ui.boardLog(`<b>Дуэль!</b> Слейд ранит вас в плечо — бой продолжается без вас.`);
      this.killToken(-1);
    }
    this.checkEnd();
  }

  killToken(sideSign) {
    const t = this.tokens.find(t => t.side === sideSign && t.mesh.visible);
    if (t) t.mesh.visible = false;
  }

  checkEnd() {
    if (this.enemy.crew <= 0) {
      this.over = true;
      this.ui.boardLog(`<b>ПАЛУБА НАША.</b> Призовая команда закрепляется на «Алой Мести».`);
      bus.emit('boardingWon', this.enemy);
    } else if (this.player.crew <= 0) {
      this.over = true;
      this.ui.boardLog(`<b>Нас смяли.</b> Рубите канаты, уходим!`);
      bus.emit('boardingLost');
    }
  }

  exit() {
    for (const t of this.tokens) this.scene.remove(t.mesh);
    this.tokens = [];
    if (this.props) { this.scene.remove(this.props); this.props = null; }
    this.ui.showBoardingUI(false);
  }

  update(dt, t) {
    // камера сверху, смотрит ПОПЕРЁК оси кораблей и со стороны солнца (+z),
    // чтобы палубы были освещены, а корабли не сливались в кадре
    const mid = this.player.position.clone().add(this.enemy.position).multiplyScalar(0.5);
    const camTarget = new THREE.Vector3(mid.x + 4, 23, mid.z + 15);
    this.camera.position.lerp(camTarget, clamp(dt * 2.5, 0, 1));
    this.camera.lookAt(mid.x, 0, mid.z);
    // жетоны покачиваются — живые
    for (const tk of this.tokens) {
      if (tk.mesh.visible) tk.mesh.position.y = tk.mesh.userData.baseY + Math.sin(t * 3 + tk.mesh.userData.phase) * 0.06;
    }
  }
}
