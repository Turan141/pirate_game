// islands.js — low-poly острова: холм с шумом, песчаная кромка, пальмы, скалы.
// Детерминированно от seed — чтобы сценарии скринов были повторяемы.
import * as THREE from 'three';
import { makeRng } from './core.js';

const M = (color, extra = {}) => new THREE.MeshStandardMaterial({
  color, roughness: 0.9, metalness: 0, flatShading: true, ...extra,
});

function makePalm(rng) {
  const g = new THREE.Group();
  const lean = (rng() - 0.5) * 0.5;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 3.2, 5), M(0x7a5230));
  trunk.position.y = 1.6;
  trunk.rotation.z = lean;
  g.add(trunk);
  const topX = Math.sin(lean) * -3.2, topZ = 0;
  for (let i = 0; i < 5; i++) {
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.6, 4), M(0x4a9a44));
    const a = (i / 5) * Math.PI * 2 + rng();
    leaf.position.set(topX, 3.3, topZ);
    leaf.rotation.set(Math.PI / 2 + 0.55, 0, a);
    leaf.translateY(1.0);
    g.add(leaf);
  }
  return g;
}

export function makeIsland(seed, radius = 26) {
  const rng = makeRng(seed);
  const g = new THREE.Group();

  // холм
  const hillGeo = new THREE.ConeGeometry(radius, radius * 0.30, 9, 3);
  const pos = hillGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < radius * 0.19) {
      pos.setX(i, pos.getX(i) * (0.85 + rng() * 0.4));
      pos.setZ(i, pos.getZ(i) * (0.85 + rng() * 0.4));
    }
  }
  hillGeo.computeVertexNormals();
  const hill = new THREE.Mesh(hillGeo, M(0x4a8a4a));
  hill.position.y = radius * 0.06;
  g.add(hill);

  // песчаная отмель (пологая, не плита)
  const sandGeo = new THREE.CylinderGeometry(radius * 1.06, radius * 1.34, 1.1, 12);
  const sand = new THREE.Mesh(sandGeo, M(0xe3cf9a));
  sand.position.y = -0.3;
  g.add(sand);

  // пальмы
  const palms = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < palms; i++) {
    const palm = makePalm(rng);
    const a = rng() * Math.PI * 2, r = radius * (0.25 + rng() * 0.45);
    palm.position.set(Math.sin(a) * r, radius * 0.20 * (1 - r / radius) + 0.3, Math.cos(a) * r);
    palm.rotation.y = rng() * Math.PI * 2;
    g.add(palm);
  }

  // скалы у кромки
  const rocks = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < rocks; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1 + rng() * 1.6, 0), M(0x6d6a63));
    const a = rng() * Math.PI * 2;
    rock.position.set(Math.sin(a) * radius * 1.25, 0.2, Math.cos(a) * radius * 1.25);
    rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
    g.add(rock);
  }

  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

// расстановка островов по карте архипелага (фиксированная — задел под карту мира)
export const ARCHIPELAGO = [
  { id: 'ashen', seed: 11, x: -120, z: -80, r: 30, name: 'Пепельный' },
  { id: 'turtle', seed: 23, x: 150, z: -140, r: 24, name: 'Черепаший' },
  { id: 'portroyal', seed: 37, x: 60, z: 170, r: 34, name: 'Порт-Рояль' },
  { id: 'quiet', seed: 51, x: -190, z: 120, r: 22, name: 'Тихий' },
  { id: 'needle', seed: 67, x: 260, z: 60, r: 18, name: 'Игла' },
  { id: 'widow', seed: 83, x: -40, z: -240, r: 26, name: 'Вдовий' },
];

export function placeIslands(scene) {
  const group = new THREE.Group();
  for (const isl of ARCHIPELAGO) {
    const g = makeIsland(isl.seed, isl.r);
    g.position.set(isl.x, 0, isl.z);
    group.add(g);
  }
  scene.add(group);
  return group;
}
