// assets.js — слой заменяемости визуала. Логика игры НЕ строит модели сама,
// а просит «вид» у этого реестра. Сейчас: примитивы + плейсхолдеры.
// Потом: кладёшь файлы в assets/ и правишь assets/manifest.json — логика не меняется.
//
// КОНТРАКТ ВИДА КОРАБЛЯ (ShipView):
//   {
//     group: THREE.Group,   // корень; нос = +z, ватерлиния y=0
//     sailMeshes: Mesh[],   // паруса (Ship.setSail гнёт/прячет)
//     flagMat: Material,    // флаг (капитуляция красит в белый)
//     jib: Mesh|null,       // кливер (прячется с парусами)
//     deckY: number,        // высота палубы — жетоны абордажа
//     length: number,       // длина для бортовых расчётов
//   }
// Замена на свои модели: положи GLB в assets/ships/<classId>.glb и пропиши
// в manifest.json { "ships": { "<classId>": { "glb": "...", "sailBones": [...] } } }.
// GLB-лоадер подключается здесь же (слот готов, см. loadGlbShips).
//
// КОНТРАКТ ПАНОРАМЫ ПОРТА:
//   assets/ports/<portId>/back.png mid.png front.png — слои от дальнего к ближнему
//   (PNG с прозрачностью; 2048x1024 рекомендовано) + poi.json:
//   { "pois": [ { "id":"tavern", "x": 32, "y": 58 } ] }  // координаты в % кадра
//   manifest.json: { "ports": { "<portId>": { "raster": true } } }
//   Если слоёв нет — порт строится low-poly 3D (фолбэк, js/port.js).
//
// КОНТРАКТ ПОРТРЕТОВ/ИКОНОК (2D-арт в UI):
//   manifest.json: { "images": { "grom": "assets/portraits/grom.png", ... } }
//   UI спрашивает Assets.imageURL(id): есть запись — <img>, нет — SVG-фолбэк.
//   Зарезервированные id: grom, esmi, joe, slade, poster, relic_<name>.
//
//   КОНТРАКТ АУДИО (музыка/SFX):
//   manifest.json: { "audio": { "music_sea": "assets/audio/music_sea.mp3", ... } }
//   js/sound.js спрашивает Assets.audioURL(id): файл на месте — играет трек,
//   нет — процедурный фолбэк. Генерация: tools/generate_audio.py (ElevenLabs).
import * as THREE from 'three';
import { buildPrimitiveShip } from './views/primitiveShip.js';
import { wrapGlbShip } from './views/glbShip.js';

const registry = {
  manifest: { ships: {}, ports: {} },
  shipBuilders: {},   // classId -> (opts) => ShipView
  glbShips: {},       // classId -> THREE.Group (презагруженные, на будущее)
};

export const Assets = {
  async init() {
    try {
      const res = await fetch('assets/manifest.json');
      if (res.ok) registry.manifest = await res.json();
    } catch { /* нет манифеста — работаем на примитивах */ }

    // дефолтные строители: примитивы для всех классов
    for (const classId of ['sloop', 'brig', 'galleon', 'player']) {
      registry.shipBuilders[classId] = (opts) => buildPrimitiveShip(classId, opts);
    }
    await this.loadGlbShips(); // слот под GLB — активируется, когда файлы появятся
  },

  // GLB-корабли из манифеста (Kenney Pirate Kit, CC0). Нет файла/ошибка —
  // класс молча остаётся на примитиве (дефолтные строители выше).
  async loadGlbShips() {
    const ships = registry.manifest.ships || {};
    const ids = Object.keys(ships).filter(id => ships[id].glb);
    if (!ids.length) return;
    const { GLTFLoader } = await import('../lib/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    await Promise.all(ids.map(async id => {
      try {
        const gltf = await loader.loadAsync(ships[id].glb);
        registry.glbShips[id] = gltf.scene;
        registry.shipBuilders[id] = (opts) => wrapGlbShip(gltf.scene, id, { ...ships[id], ...opts });
      } catch (e) {
        console.warn('[assets] GLB не загрузился, фолбэк на примитив:', id, e);
      }
    }));
  },

  // Вид корабля по классу; неизвестный класс — бриг
  buildShip(classId, opts) {
    const builder = registry.shipBuilders[classId] || registry.shipBuilders.brig;
    return builder(opts);
  },

  // URL картинки из манифеста (портреты/иконки) или null → UI берёт SVG-фолбэк
  imageURL(id) {
    return (registry.manifest.images || {})[id] || null;
  },

  // URL аудио из манифеста (музыка/SFX) или null → sound.js берёт процедурный фолбэк
  audioURL(id) {
    return (registry.manifest.audio || {})[id] || null;
  },

  // Панорама порта: raster-режим, если в манифесте помечено и слои на месте
  async loadPortBackdrop(portId) {
    const conf = (registry.manifest.ports || {})[portId];
    if (!conf?.raster) return null;
    const base = `assets/ports/${portId}`;
    const texLoader = new THREE.TextureLoader();
    const load = (name) => new Promise(res => {
      texLoader.load(`${base}/${name}.png`,
        t => { t.colorSpace = THREE.SRGBColorSpace; res(t); },
        undefined,
        () => res(null));
    });
    const [back, mid, front] = await Promise.all([load('back'), load('mid'), load('front')]);
    if (!back && !mid && !front) return null;
    let pois = [];
    try {
      const res = await fetch(`${base}/poi.json`);
      if (res.ok) pois = (await res.json()).pois || [];
    } catch { /* POI останутся из 3D-режима */ }
    return { layers: { back, mid, front }, pois };
  },
};
