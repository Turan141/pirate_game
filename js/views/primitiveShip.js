// views/primitiveShip.js — вид корабля из примитивов (дефолтный строитель).
// Реализует ShipView-контракт из js/assets.js: когда появятся GLB-модели,
// этот файл останется фолбэком, а логика (ship.js) не изменится.
// НЮАНС: после geo.rotateX(-PI/2) нос смотрит в -z — geo.rotateY(PI) обязателен.
import * as THREE from 'three';
import { CONFIG } from '../core.js';

const DECK_HALF_BEAM = 1.7, DECK_LEN = 11;

function deckShape(scale = 1) {
  const s = new THREE.Shape();
  const b = DECK_HALF_BEAM * scale, L = DECK_LEN / 2;
  s.moveTo(-b * 0.88, -L);
  s.quadraticCurveTo(-b * 1.24, -L * 0.27, -b * 0.65, L * 0.55);
  s.quadraticCurveTo(-b * 0.41, L * 0.84, 0, L * 1.02);
  s.quadraticCurveTo(b * 0.41, L * 0.84, b * 0.65, L * 0.55);
  s.quadraticCurveTo(b * 1.24, -L * 0.27, b * 0.88, -L);
  s.closePath();
  return s;
}

function extrudeDeck(shape, depth, bevel) {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel, bevelThickness: 0.28, bevelSize: 0.22, bevelSegments: 1, curveSegments: 6,
  });
  geo.rotateX(-Math.PI / 2);   // экструзия вверх, нос ушёл в -z
  geo.rotateY(Math.PI);        // нос -> +z
  return geo;
}

function makeSailGeo(w, h) {
  const geo = new THREE.PlaneGeometry(w, h, 6, 4);
  geo.translate(0, -h / 2, 0);
  return geo;
}

// весёлый роджер на canvas — без внешних ассетов (используется и в glbShip)
export function makeJollyRoger() {  const cv = document.createElement('canvas');
  cv.width = 96; cv.height = 56;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#14100c';
  ctx.fillRect(0, 0, 96, 56);
  ctx.strokeStyle = '#e9e4d8';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(18, 44); ctx.lineTo(78, 12);
  ctx.moveTo(18, 12); ctx.lineTo(78, 44);
  ctx.stroke();
  ctx.fillStyle = '#e9e4d8';
  ctx.beginPath();
  ctx.arc(48, 24, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(42, 30, 12, 7);
  ctx.fillStyle = '#14100c';
  ctx.beginPath();
  ctx.arc(43.5, 22, 2.8, 0, Math.PI * 2);
  ctx.arc(52.5, 22, 2.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(48, 25); ctx.lineTo(46, 29); ctx.lineTo(50, 29);
  ctx.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// мачты по классам: sloop — одна, brig — две, galleon — три
const CLASS_MASTS = {
  sloop: [{ z: 0.6, h: 8.2, yards: [[4.6, 5.7]] }],
  brig: [
    { z: 2.0, h: 8.6, yards: [[4.9, 5.9], [3.9, 7.9]] },
    { z: -1.7, h: 10.0, yards: [[5.8, 6.6], [4.6, 8.9]] },
  ],
  galleon: [
    { z: 2.6, h: 9.2, yards: [[5.2, 6.3], [4.1, 8.4]] },
    { z: -0.9, h: 10.8, yards: [[6.2, 7.0], [4.9, 9.4]] },
    { z: -3.9, h: 7.6, yards: [[3.6, 5.6]] },
  ],
};
const CLASS_SCALE = { sloop: 0.78, brig: 1.0, player: 1.0, galleon: 1.32 };
const CLASS_GUNS = { sloop: 3, brig: 5, player: 5, galleon: 7 }; // орудий на борт

export function buildPrimitiveShip(classId, opts = {}) {
  const c = CONFIG.colors;
  const colHull = opts.hullColor ?? c.hull;
  const colSail = opts.sailColor ?? c.sail;
  const scale = CLASS_SCALE[classId] ?? 1;
  const masts = CLASS_MASTS[classId] ?? CLASS_MASTS.brig;

  const M = (color, extra = {}) => new THREE.MeshStandardMaterial({
    color, roughness: 0.85, metalness: 0, flatShading: true, ...extra,
  });

  const g = new THREE.Group();
  g.rotation.order = 'YXZ';

  const hullGeo = extrudeDeck(deckShape(), 1.7, true);
  hullGeo.translate(0, -0.88, 0);
  const hull = new THREE.Mesh(hullGeo, M(colHull));
  const deckGeo = extrudeDeck(deckShape(0.9), 0.14, false);
  deckGeo.translate(0, 0.68, 0);
  const deck = new THREE.Mesh(deckGeo, M(c.deck));
  const railGeo = extrudeDeck(deckShape(0.99), 0.3, false);
  railGeo.translate(0, 0.66, 0);
  const rail = new THREE.Mesh(railGeo, M(c.trim));
  const castle = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.15, 2.1), M(colHull));
  castle.position.set(0, 1.25, -4.15);
  const castleRoof = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.16, 2.3), M(c.trim));
  castleRoof.position.set(0, 1.9, -4.15);
  const bowsprit = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 3.4, 5), M(c.mast));
  bowsprit.position.set(0, 0.9, 6.3);
  bowsprit.rotation.x = Math.PI / 2 - 0.28;
  g.add(hull, deck, rail, castle, castleRoof, bowsprit);

  const sailMeshes = [];
  const flagAnchors = [];
  for (const md of masts) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.19, md.h, 6), M(c.mast));
    mast.position.set(0, md.h / 2 + 0.6, md.z);
    g.add(mast);
    for (const [w, y] of md.yards) {
      const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, w + 0.7, 5), M(c.mast));
      yard.rotation.z = Math.PI / 2;
      yard.position.set(0, y + 0.6, md.z);
      g.add(yard);
      const sailH = w * 0.52;
      const sail = new THREE.Mesh(makeSailGeo(w, sailH), M(colSail, {
        side: THREE.DoubleSide, emissive: colSail, emissiveIntensity: 0.24,
      }));
      sail.position.set(0, y + 0.5, md.z + 0.06);
      sail.userData.baseW = w;
      g.add(sail);
      sailMeshes.push(sail);
    }
    flagAnchors.push(new THREE.Vector3(0, md.h + 0.6, md.z));
  }

  const jibGeo = new THREE.BufferGeometry();
  const jibZ = masts[0].z;
  jibGeo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 1.15, 7.6, 0, masts[0].h + 0.6 - 1.0, jibZ + 0.1, 0, 1.35, jibZ + 0.3,
  ], 3));
  jibGeo.computeVertexNormals();
  const jib = new THREE.Mesh(jibGeo, M(colSail, {
    side: THREE.DoubleSide, emissive: colSail, emissiveIntensity: 0.3,
  }));
  g.add(jib);

  const flagGeo = new THREE.PlaneGeometry(1.6, 0.85, 8, 3);
  flagGeo.translate(0.8, 0, 0);
  const flagMat = M(opts.flagColor ?? c.flagPlayer, { side: THREE.DoubleSide });
  if (!opts.enemy) flagMat.map = makeJollyRoger();
  const flag = new THREE.Mesh(flagGeo, flagMat);
  const fa = flagAnchors[flagAnchors.length - 1];
  flag.position.set(fa.x, fa.y - 0.35, fa.z);
  g.add(flag);

  g.scale.setScalar(scale);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });

  // порты по классу: N орудий, разнесённых вдоль борта
  const gunCount = CLASS_GUNS[classId] ?? 5;
  const zList = [];
  for (let i = 0; i < gunCount; i++) zList.push((-3.2 + i * (6.4 / Math.max(gunCount - 1, 1))) * scale);

  return {
    group: g,
    sailMeshes,
    flagMat,
    flag,
    jib,
    deckY: 0.7 * scale,
    length: DECK_LEN * scale,
    beam: DECK_HALF_BEAM * 2 * scale,
    // пушечные порты в локальных координатах (y, половина ширины, список z)
    gunLocal: { y: 0.55 * scale, beam: (DECK_HALF_BEAM + 0.15) * scale, zList },
  };
}
