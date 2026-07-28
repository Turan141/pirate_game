// port.js — высадка: панорама порта с точками интереса (POI).
// ДВА РЕЖИМА (контракт из js/assets.js):
//   3D (фолбэк)  — low-poly сцена, POI проецируются из 3D-якорей;
//   raster       — слои PNG из assets/ports/<id>/ + poi.json (координаты в % кадра).
// Растр — целевой режим «по красоте»: слои заменяются на сгенерированный арт,
// код не меняется. POI в raster-режиме ставятся по % кадра.
import * as THREE from 'three';
import { bus } from './core.js';
import { Ship } from './ship.js';

const M = (color, extra = {}) => new THREE.MeshStandardMaterial({
  color, roughness: 0.9, metalness: 0, flatShading: true, ...extra,
});

export const PORT_POS = new THREE.Vector3(0, 0, -420);

// Метаданные POI: глиф, подпись, слух. Позиции — от режима (3D-якорь или % из poi.json)
const POIS = [
  { id: 'tavern', glyph: '♪', label: 'Таверна', anchor: new THREE.Vector3(-14, 6.4, -2),
    rumor: '<b>Поют в таверне:</b> «Капитан Ворон потопил три фрегата Дозора — голыми руками!» Брешут, конечно. Фрегата было <b>два</b>.' },
  { id: 'governor', glyph: '♜', label: 'Губернатор', anchor: new THREE.Vector3(10, 7.4, -10),
    rumor: '<b>Губернатор трясётся:</b> Дозорные ищут Реликвию Моря прямо у берега. За молчание платят.' },
  { id: 'market', glyph: '⚖', label: 'Рынок', anchor: new THREE.Vector3(-1, 4.2, 6),
    rumor: '<b>Рынок:</b> ром дорожает, сухари дешевеют. Цены ползают, пока вас не было.' },
  { id: 'shipyard', glyph: '⚒', label: 'Верфь', anchor: new THREE.Vector3(22, 5.2, 2),
    rumor: '<b>Верфь:</b> мастер слюнится над корпусом. «Подлатать? Триста золотых, по-дружески».' },
  { id: 'sail', glyph: '⚓', label: 'В море', anchor: new THREE.Vector3(8, 3.0, 30), leave: true,
    rumor: '' },
];

function building(w, h, d, wallColor, roofColor) {
  const g = new THREE.Group();
  const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(wallColor));
  wall.position.y = h / 2;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w, d) / 2 * 1.15, h * 0.55, 4), M(roofColor));
  roof.position.y = h + h * 0.27;
  roof.rotation.y = Math.PI / 4;
  g.add(wall, roof);
  const winMat = new THREE.MeshBasicMaterial({ color: 0xffb35c });
  for (let i = 0; i < Math.floor(w / 2.2); i++) {
    const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.9), winMat);
    win.position.set(-w / 2 + 1.2 + i * 2.2, h * 0.45, d / 2 + 0.02);
    g.add(win);
  }
  return g;
}

function makeAwning() {
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 16;
  const ctx = cv.getContext('2d');
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#c8372d' : '#e9d8ac';
    ctx.fillRect(i * 8, 0, 8, 16);
  }
  const tex = new THREE.CanvasTexture(cv);
  const m = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 2.2),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
  m.rotation.x = -0.25;
  return m;
}

export function buildPort(scene, water) {
  const g = new THREE.Group();
  g.position.copy(PORT_POS);

  const sand = new THREE.Mesh(new THREE.BoxGeometry(110, 2.4, 46), M(0xd9c48f));
  sand.position.set(0, -0.6, 0);
  g.add(sand);
  const grass = new THREE.Mesh(new THREE.BoxGeometry(110, 1.2, 18), M(0x4a7d40));
  grass.position.set(0, 0.4, -14);
  g.add(grass);

  const pier = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.5, 30), M(0x7a5230));
  pier.position.set(8, 0.6, 30);
  g.add(pier);
  for (let i = 0; i < 5; i++) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.2, 5), M(0x5a3a22));
    post.position.set(8 + (i % 2 ? 2 : -2), 0.2, 18 + i * 6);
    g.add(post);
  }

  const tavern = building(9, 5.2, 6.5, 0x8a5f38, 0x6b3a26);
  tavern.position.set(-14, 0.6, -2);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), M(0x2b1d12));
  sign.position.set(-14 + 2.5, 4.4, 1.3);
  g.add(tavern, sign);

  const gov = building(8, 6.2, 6, 0xe4dcc8, 0x7a3a30);
  gov.position.set(10, 0.6, -10);
  g.add(gov);
  for (let i = 0; i < 4; i++) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 4.6, 6), M(0xf0ead8));
    col.position.set(10 - 3 + i * 2, 2.9, -6.8);
    g.add(col);
  }

  for (let i = 0; i < 3; i++) {
    const stall = new THREE.Mesh(new THREE.BoxGeometry(3, 1.1, 1.8), M(0x8a5f38));
    stall.position.set(-4 + i * 3.6, 1.1, 6.5);
    const awn = makeAwning();
    awn.position.set(-4 + i * 3.6, 2.6, 6.3);
    g.add(stall, awn);
  }

  const ware = building(11, 4.2, 5.5, 0x6f5138, 0x4a3626);
  ware.position.set(22, 0.6, 2);
  g.add(ware);
  for (let i = 0; i < 6; i++) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.1, 7), M(0x7a5230));
    barrel.position.set(14 + (i % 3) * 1.4, 1.1, 8 + Math.floor(i / 3) * 1.5);
    g.add(barrel);
  }

  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(4.5, 0), M(0x6d6a63));
  rock.position.set(-34, 0.5, -4);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.2, 9, 8), M(0xe4dcc8));
  tower.position.set(-34, 6.5, -4);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.95, 1.6, 8), M(0xc8372d));
  band.position.set(-34, 7.5, -4);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd98a }));
  lamp.position.set(-34, 11.6, -4);
  g.add(rock, tower, band, lamp);

  for (let i = 0; i < 3; i++) {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(26 - i * 5, 12 - i * 2, 7), M(0x39663a));
    hill.position.set(-30 + i * 32, 4.5, -34 - i * 4);
    g.add(hill);
  }

  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(g);

  const docked = new Ship(scene, water, {
    position: new THREE.Vector3(PORT_POS.x + 15, 0, PORT_POS.z + 36),
    heading: Math.PI / 2 + 0.15, sailSetting: 0,
  });

  return { group: g, docked };
}

// Режим ПОРТ для машины состояний
export class PortMode {
  constructor(camera, ui, portData, raster = null) {
    this.camera = camera;
    this.ui = ui;
    this.data = portData;
    this.raster = raster; // {layers:{back,mid,front}, pois:[{id,x,y}]} | null
    this.sway = 0;
    this._proj = new THREE.Vector3();
    this.poiEls = [];
    this.rasterGroup = null;
  }

  buildRaster(scene) {
    const grp = new THREE.Group();
    const defs = [
      // back шире кадра с запасом — иначе при покачивании видны края
      { tex: this.raster.layers.back, w: 290, h: 145, z: PORT_POS.z - 62, par: 0.25 },
      { tex: this.raster.layers.mid, w: 210, h: 105, z: PORT_POS.z - 44, par: 0.6 },
      { tex: this.raster.layers.front, w: 175, h: 88, z: PORT_POS.z - 27, par: 1.0 },
    ];
    this.rasterLayers = [];
    for (const d of defs) {
      if (!d.tex) continue;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(d.w, d.h),
        new THREE.MeshBasicMaterial({ map: d.tex, transparent: true, depthWrite: false, fog: false })
      );
      // горизонт растра садим на уровень глаза камеры (7.5), чтобы его море
      // целиком ушло под настоящее 3D-море — иначе виден шов двух вод
      m.position.set(PORT_POS.x - 2, 7.5 + d.h * 0.08, d.z);
      grp.add(m);
      this.rasterLayers.push({ mesh: m, par: d.par, baseX: PORT_POS.x - 2, w: d.w });
    }
    scene.add(grp);
    this.rasterGroup = grp;
  }

  enter() {
    this.ui.showPortUI(true);
    this.ui.buildOfficers();
    const useRaster = !!this.raster;
    if (useRaster) {
      this.data.group.visible = false;
      this.data.docked.group.visible = false;
      if (!this.rasterGroup) this.buildRaster(this.data.group.parent);
      this.rasterGroup.visible = true;
    } else {
      this.data.group.visible = true;
      this.data.docked.group.visible = true;
    }

    const layer = this.ui.el.poiLayer;
    layer.innerHTML = '';
    this.poiEls = POIS.map(poi => {
      // в raster-режиме позиция — из poi.json (% кадра)
      const rp = useRaster ? (this.raster.pois.find(p => p.id === poi.id) || { x: 50, y: 50 }) : null;
      const el = document.createElement('div');
      el.className = 'poi';
      el.innerHTML = `<div class="dot">${poi.glyph}</div><div class="lbl">${poi.label}</div>`;
      el.addEventListener('click', () => {
        if (poi.leave) { bus.emit('leavePort'); return; }
        if (poi.id === 'shipyard') { bus.emit('openShipyard'); return; }
        if (poi.id === 'market') { bus.emit('openMarket'); return; }
        const x = parseFloat(el.style.left), y = parseFloat(el.style.top);
        this.ui.showRumor(poi.rumor, Math.min(x - 60, innerWidth - 320), Math.max(y - 150, 60));
      });
      layer.appendChild(el);
      return { el, poi, rp };
    });
    // вход в порт из любого источника (кнопка высадки, ?shot=port, респаун) —
    // рынок слушает именно это событие и дрейфует цены
    bus.emit('port:enter', { portId: 'portroyal' });
  }

  exit() {
    this.ui.showPortUI(false);
    if (this.rasterGroup) this.rasterGroup.visible = false;
    this.data.group.visible = true;
    this.data.docked.group.visible = true;
  }

  update(dt) {
    this.sway += dt;
    const c = PORT_POS;
    this.camera.position.set(
      c.x + 4 + Math.sin(this.sway * 0.3) * 1.2,
      7.5 + Math.sin(this.sway * 0.5) * 0.3,
      c.z + 52,
    );
    this.camera.lookAt(c.x - 2, 4.5, c.z + 4);

    if (this.rasterGroup?.visible) {
      // параллакс слоёв + POI по % кадра
      const swayX = Math.sin(this.sway * 0.3) * 1.2;
      for (const l of this.rasterLayers) {
        l.mesh.position.x = l.baseX - swayX * l.par * 1.6;
      }
      for (const { el, rp } of this.poiEls) {
        if (!rp) continue;
        const mid = this.rasterLayers[1] || this.rasterLayers[0];
        const drift = mid ? ((mid.mesh.position.x - mid.baseX) / mid.w) * 100 : 0;
        el.style.left = `${(rp.x + drift) / 100 * innerWidth}px`;
        el.style.top = `${rp.y / 100 * innerHeight}px`;
      }
      return;
    }

    // 3D-режим: привязка POI к зданиям проекцией
    this.poiEls.forEach(({ el, poi }) => {
      this._proj.copy(poi.anchor).add(PORT_POS).project(this.camera);
      if (!el) return;
      el.style.left = `${(this._proj.x * 0.5 + 0.5) * innerWidth}px`;
      el.style.top = `${(-this._proj.y * 0.5 + 0.5) * innerHeight}px`;
      el.style.display = this._proj.z < 1 ? '' : 'none';
    });
  }
}
