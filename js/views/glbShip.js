// views/glbShip.js — вид корабля из GLB-модели.
// Реализует ShipView-контракт из js/assets.js: логика (ship.js) не меняется.
// Поддерживает два типа моделей:
//   A) раздельные узлы sail-*/flag-* (Kenney) — паруса гнутся, флаг родной;
//   B) один merged-меш (CGTrader-пак) — паруса статичны, флаг синтетический.
// Conf в manifest.ships.<class>: glb, sink (осадка в ед. модели), stretch, flip.
import * as THREE from 'three';
import { makeJollyRoger } from './primitiveShip.js';

const DECK_LEN = 11;
const CLASS_SCALE = { sloop: 0.78, brig: 1.0, player: 1.0, galleon: 1.32 };
const CLASS_GUNS = { sloop: 3, brig: 5, player: 5, galleon: 7 }; // орудий на борт

export function wrapGlbShip(source, classId, opts = {}) {
  const scaleCls = CLASS_SCALE[classId] ?? 1;
  const stretch = opts.stretch ?? 1;
  const sink = opts.sink ?? 0.9;
  const model = source.clone(true);

  // нормализация длины корпуса под класс: меряем bbox по сцене
  // (учитывает повороты узлов из FBX — у merged-паков длина не по локальной z)
  const bbox = new THREE.Box3().setFromObject(model);
  const size = bbox.getSize(new THREE.Vector3());
  const scale = (DECK_LEN * scaleCls) / size.z;
  const L = DECK_LEN * scaleCls;

  // паруса/флаги как отдельные узлы (тип A); у merged-модели (тип B) их нет
  const sailMeshes = [];
  const flagMeshes = [];
  model.traverse(o => {
    if (!o.isMesh) return;
    if (o.name.startsWith('sail')) {
      o.geometry = o.geometry.clone();
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      o.userData.baseW = bb.max.x - bb.min.x;
      // запечённое брюхо паруса: изгиб добавляем к исходной z, а не вместо
      const pos = o.geometry.attributes.position;
      o.userData.baseZ = Float32Array.from({ length: pos.count }, (_, i) => pos.getZ(i));
      o.userData.bendMul = 0.6; // у GLB своё брюхо есть — гнём мягче примитива
      o.material = o.material.clone();
      if (opts.sailColor != null) o.material.color.set(opts.sailColor);
      sailMeshes.push(o);
    } else if (o.name.startsWith('flag')) {
      flagMeshes.push(o);
    }
    // лёгкое самосвечение текстуры: модель читается и в контровом свете заката
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      // страховка от alphaMode:BLEND из чужих FBX — корабль не должен быть призраком
      m.transparent = false;
      m.depthWrite = true;
      if (m.map && !m.emissiveMap) {
        m.emissiveMap = m.map;
        m.emissive = new THREE.Color(0xffffff);
        m.emissiveIntensity = 0.4;
      }
    }
    o.castShadow = true;
  });

  const g = new THREE.Group();
  g.rotation.order = 'YXZ';
  model.scale.set(scale, scale, scale * stretch);
  if (opts.flip) model.rotation.y = Math.PI;
  // центрируем по bbox: нода FBX может нести смещение — поворот вокруг неё
  // уводит корпус вбок (флаг/порты/камера ждут центр в (0,·,0))
  const placed0 = new THREE.Box3().setFromObject(model);
  const ctr0 = placed0.getCenter(new THREE.Vector3());
  model.position.set(-ctr0.x, -placed0.min.y - sink * scale, -ctr0.z);
  g.add(model);

  // флаг: родные меши (тип A) — один общий материал; иначе синтетический на топ мачты
  let flagMat, flag;
  if (flagMeshes.length) {
    flagMat = flagMeshes[0].material.clone();
    if (opts.flagColor != null) flagMat.color.set(opts.flagColor);
    for (const f of flagMeshes) f.material = flagMat;
    flag = flagMeshes[flagMeshes.length - 1];
  } else {
    const placed = new THREE.Box3().setFromObject(model); // после центровки
    const flagGeo = new THREE.PlaneGeometry(1.2, 0.62, 8, 3);
    flagGeo.translate(0.6, 0, 0);
    flagMat = new THREE.MeshStandardMaterial({
      color: opts.flagColor ?? 0x1c1c24, side: THREE.DoubleSide, roughness: 0.9,
    });
    if (!opts.enemy) {
      flagMat.map = makeJollyRoger();
      flagMat.emissiveMap = flagMat.map; // роджер читается и в контровом свете
      flagMat.emissive = new THREE.Color(0xffffff);
      flagMat.emissiveIntensity = 0.35;
    }
    flag = new THREE.Mesh(flagGeo, flagMat);
    flag.position.set(0, placed.max.y + 0.1, 0);
    g.add(flag);
  }

  // пушечные порты: раскладка вдоль борта (как у примитива)
  const gunCount = CLASS_GUNS[classId] ?? 5;
  const zList = [];
  for (let i = 0; i < gunCount; i++) zList.push((-3.2 + i * (6.4 / Math.max(gunCount - 1, 1))) * scaleCls * stretch);

  return {
    group: g,
    sailMeshes,
    flagMat,
    flag,
    jib: null,
    deckY: 0.7 * scaleCls,
    length: L * stretch,
    beam: size.x * scale,
    gunLocal: { y: 0.9 * scaleCls, beam: (size.x / 2 + 0.15) * scale, zList },
  };
}
