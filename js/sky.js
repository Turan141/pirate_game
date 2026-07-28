// sky.js — небо-купол: закатный градиент, солнце у горизонта, свечение,
// uniform uStorm переводит палитру в штормовую (для аномалии). Здесь же свет сцены.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // купол всегда на дальней плоскости
}`;

const FRAG = /* glsl */`
precision highp float;
uniform vec3 uSunDir;
uniform float uStorm;
varying vec3 vDir;

void main() {
  vec3 dir = normalize(vDir);

  vec3 zen = mix(vec3(0.14, 0.22, 0.42), vec3(0.07, 0.10, 0.13), uStorm);
  vec3 hor = mix(vec3(1.00, 0.58, 0.32), vec3(0.28, 0.36, 0.40), uStorm);
  vec3 sunC = mix(vec3(1.00, 0.92, 0.72), vec3(0.60, 0.72, 0.78), uStorm);

  float h = clamp(dir.y, 0.0, 1.0);
  vec3 col = mix(hor, zen, pow(h, 0.42));

  // свечение у горизонта вокруг солнца
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  col += sunC * pow(sunAmt, 6.0) * 0.22 * (1.0 - uStorm * 0.85);
  col += sunC * pow(sunAmt, 48.0) * 0.30 * (1.0 - uStorm * 0.9);
  // диск солнца
  col += sunC * smoothstep(0.9987, 0.99975, sunAmt) * 0.85 * (1.0 - uStorm);

  // тёплая полоса у воды
  col += vec3(1.0, 0.5, 0.25) * pow(1.0 - h, 5.0) * 0.30 * (1.0 - uStorm);
  // под водной линией — тёмно
  col = mix(vec3(0.05, 0.12, 0.16), col, smoothstep(-0.08, 0.01, dir.y));

  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky(scene) {
  // солнце низко над горизонтом, в +z (нос корабля по умолчанию смотрит туда)
  const sunDir = new THREE.Vector3(0.30, 0.115, 0.95).normalize();

  const uniforms = {
    uSunDir: { value: sunDir },
    uStorm: { value: 0 },
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 32, 16),
    new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false })
  );
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  // свет: тёплое солнце у горизонта + небесный fill (минимум источников — перф)
  const sun = new THREE.DirectionalLight(0xffc488, 2.4);
  sun.position.copy(sunDir).multiplyScalar(300);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -40; sun.shadow.camera.right = 40;
  sun.shadow.camera.top = 40; sun.shadow.camera.bottom = -40;
  sun.shadow.camera.far = 700;
  sun.shadow.bias = -0.002;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0x8fb4d8, 0x1c3a4a, 1.05);
  scene.add(hemi);

  scene.fog = new THREE.FogExp2(0xef9460, 0.0032);

  let stormV = 0;
  return {
    sunDir, sun, hemi, uniforms,
    setStorm(v) {
      stormV = v;
      uniforms.uStorm.value = v;
      sun.intensity = 2.4 - v * 1.6;
      sun.color.setHex(v > 0.5 ? 0x9fb8c8 : 0xffc488);
      hemi.intensity = 0.85 - v * 0.4;
      scene.fog.color.setHex(v > 0.5 ? 0x2a3a42 : 0xef9460);
    },
    get storm() { return stormV; },
  };
}
