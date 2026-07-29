// anomaly.js — «Меняющееся море»: вечный шторм + водоворот.
// Водоворот тянет корабль по спирали, небо темнеет, дождь, молнии.
// Навигация в такой зоне — скилл: без штурмана тяга сильнее (задел на экипаж).
import * as THREE from 'three';
import { clamp, bus } from './core.js';

const WHIRL_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const WHIRL_FRAG = /* glsl */`
precision highp float;
uniform float uTime;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float ang = atan(vUv.y, vUv.x);
  // спиральные гребни, закрученные к центру
  float spiral = sin(ang * 4.0 + r * 22.0 - uTime * 2.6);
  float crest = smoothstep(0.55, 0.95, spiral);
  vec3 deep = vec3(0.015, 0.10, 0.13);
  vec3 foam = vec3(0.75, 0.88, 0.86);
  vec3 col = mix(deep, foam, crest * (0.25 + r * 0.6));
  // тёмная воронка в центре
  col = mix(vec3(0.0, 0.03, 0.045), col, smoothstep(0.02, 0.42, r));
  float alpha = smoothstep(1.0, 0.85, r);
  gl_FragColor = vec4(col, alpha * 0.96);
}`;

export class Anomaly {
  constructor(scene, sky, water, ui) {
    this.scene = scene;
    this.sky = sky;
    this.water = water;
    this.ui = ui;
    this.center = new THREE.Vector3(70, 0, 90);
    this.radius = 58;
    this.active = false;
    this.lightningTimer = 2.5;

    const uniforms = { uTime: { value: 0 } };
    this.whirlUniforms = uniforms;
    const geo = new THREE.CircleGeometry(this.radius, 48);
    geo.rotateX(-Math.PI / 2);
    this.whirl = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms, vertexShader: WHIRL_VERT, fragmentShader: WHIRL_FRAG,
      transparent: true, depthWrite: false,
    }));
    this.whirl.position.copy(this.center);
    this.whirl.position.y = 0.12;
    this.whirl.visible = false;
    scene.add(this.whirl);

    // дождь
    const N = 700;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 220;
      pos[i * 3 + 1] = Math.random() * 60;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 220;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({
      color: 0xafc6cc, size: 0.55, transparent: true, opacity: 0.45, sizeAttenuation: true,
    }));
    this.rain.visible = false;
    scene.add(this.rain);
    this.rainVel = 46;
  }

  setActive(v) {
    this.active = v;
    this.whirl.visible = v;
    this.rain.visible = v;
    this.sky.setStorm(v ? 1 : 0);
    this.water.setStorm(v ? 1 : 0);
    bus.emit('anomaly', v);
  }

  update(dt, t, player) {
    if (!this.active) return;
    this.whirlUniforms.uTime.value = t;
    this.whirl.rotation.y = t * 0.22;

    // тяга водоворота: тангенциально + к центру, сильнее ближе к воронке
    const p = player.position;
    const dx = this.center.x - p.x, dz = this.center.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist < this.radius * 1.35 && player.alive) {
      const k = 1 - clamp(dist / (this.radius * 1.35), 0, 1);
      const pull = k * k * 10;
      const nx = dx / (dist || 1), nz = dz / (dist || 1);
      p.x += (nx * pull + -nz * pull * 0.8) * dt;
      p.z += (nz * pull + nx * pull * 0.8) * dt;
      // воронка добивает корпус у самого центра
      if (dist < this.radius * 0.25) player.applyDamage({ hull: dt * 9 });
    }

    // дождь падает и переносится вверх
    const arr = this.rain.geometry.attributes.position;
    for (let i = 0; i < arr.count; i++) {
      let y = arr.getY(i) - this.rainVel * dt;
      if (y < 0) y += 60;
      arr.setY(i, y);
    }
    arr.needsUpdate = true;
    this.rain.position.set(p.x, 0, p.z);

    // молнии
    this.lightningTimer -= dt;
    if (this.lightningTimer <= 0) {
      this.lightningTimer = 2 + Math.random() * 4;
      this.ui.lightningFlash();
      this.sky.sun.intensity = 8;
      bus.emit('lightning');
    }
    if (this.sky.sun.intensity > 2.4) {
      this.sky.sun.intensity = Math.max(0.8, this.sky.sun.intensity - dt * 30);
    }
  }
}
