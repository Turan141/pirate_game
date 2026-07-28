// water.js — море: плоскость + вершинные волны (4 волны Герстнера), френель,
// блик солнца, пена на гребнях. Без текстур — чтобы не зависеть от CORS/ассетов.
import * as THREE from 'three';
import { CONFIG } from './core.js';

// Параметры волн общие для GPU (константы ниже) и CPU (качка корабля).
// [dirX, dirZ, амплитуда, длина волны] — скорость выводится из длины и амплитуды.
const WAVES = [
  [1.0, 0.35, 0.42, 31.0],
  [0.6, -0.8, 0.28, 17.0],
  [-0.9, 0.2, 0.18, 9.0],
  [0.2, 1.0, 0.10, 5.0],
];

const VERT = /* glsl */`
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vElev;

const vec4 W0 = vec4(${WAVES[0].join(',')});
const vec4 W1 = vec4(${WAVES[1].join(',')});
const vec4 W2 = vec4(${WAVES[2].join(',')});
const vec4 W3 = vec4(${WAVES[3].join(',')});

// одна волна: возвращает высоту, накапливает производные
float wave(vec4 w, vec2 p, float t, inout vec2 grad) {
  vec2 d = normalize(w.xy);
  float k = 6.28318 / w.w;                 // w = [dirX, dirZ, amp, длина]
  float f = k * dot(d, p) + t * (2.0 * sqrt(9.8 / w.w)) * w.z;
  float a = w.z;
  float s = sin(f), c = cos(f);
  grad += d * (a * k * c);
  return a * s;
}

void main() {
  vec3 pos = position;
  vec2 p = (modelMatrix * vec4(position, 1.0)).xz;
  vec2 grad = vec2(0.0);
  float h = 0.0;
  h += wave(W0, p, uTime, grad);
  h += wave(W1, p, uTime, grad);
  h += wave(W2, p, uTime, grad);
  h += wave(W3, p, uTime, grad);
  // гасим волны с расстоянием — дешёвый LOD против муара сетки
  float vdist = length(cameraPosition.xz - p);
  float damp = exp(-vdist * 0.004);
  h *= damp;
  grad *= damp;
  // лёгкий горизонтальный сдвиг — острее гребни
  pos.x += -grad.x * 0.35;
  pos.z += -grad.y * 0.35;
  pos.y += h;
  vElev = h;
  vNormal = normalize(vec3(-grad.x, 1.0, -grad.y));
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */`
precision highp float;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizonColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uTime;
uniform float uStorm; // 0..1 — затемнение для аномалии
varying vec3 vWorld;
varying vec3 vNormal;
varying float vElev;

void main() {
  vec3 n = normalize(vNormal);
  vec3 viewDir = normalize(cameraPosition - vWorld);
  float camDist = length(cameraPosition - vWorld);

  // мелкая рябь процедурно (без normal-map); гасится с расстоянием — иначе муар
  float ripple = sin(vWorld.x * 1.7 + uTime * 1.3) * sin(vWorld.z * 1.9 - uTime * 1.1);
  float rippleFade = exp(-camDist * 0.008);
  n = normalize(n + vec3(ripple * 0.045 * rippleFade, 0.0, ripple * 0.045 * rippleFade));

  float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
  float upness = clamp(vElev * 0.9 + 0.35, 0.0, 1.0);

  vec3 col = mix(uDeep, uShallow, upness * 0.55 + fresnel * 0.3);
  // освещение склонов волн — объём без текстур
  vec3 sunH = normalize(vec3(uSunDir.x, 0.25, uSunDir.z));
  float flank = max(dot(n, sunH), 0.0);
  col *= 0.82 + 0.36 * flank;
  col = mix(col, uHorizonColor, fresnel * 0.55);

  // бликовая дорожка солнца
  vec3 r = reflect(-normalize(uSunDir), n);
  float spec = pow(max(dot(r, viewDir), 0.0), 160.0) * 1.3
             + pow(max(dot(r, viewDir), 0.0), 28.0) * 0.5;
  col += uSunColor * spec * (1.0 - uStorm * 0.85);

  // пена на гребнях — редкая, только на пиках волн
  float foam = smoothstep(0.52, 0.75, vElev + ripple * 0.05 * rippleFade);
  col = mix(col, vec3(0.92, 0.97, 0.96), foam * 0.35 * (1.0 - uStorm * 0.3));

  col = mix(col, col * vec3(0.55, 0.72, 0.78), uStorm * 0.6);

  // туман вручную (ShaderMaterial не читает scene.fog)
  float dist = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
  col = mix(col, uFogColor, fogF);

  gl_FragColor = vec4(col, 1.0);
}`;

export function createWater(scene, sunDir) {
  const c = CONFIG.colors;
  const geo = new THREE.PlaneGeometry(CONFIG.sea.size, CONFIG.sea.size, CONFIG.sea.segs, CONFIG.sea.segs);
  geo.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uDeep: { value: new THREE.Color(c.waterDeep) },
    uShallow: { value: new THREE.Color(c.waterShallow) },
    uSunDir: { value: sunDir.clone() },
    uSunColor: { value: new THREE.Color(0xffd9a0) },
    uHorizonColor: { value: new THREE.Color(0xff9a5c) },
    uFogColor: { value: new THREE.Color(0xef9460) },
    uFogDensity: { value: 0.0032 },
    uStorm: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);

  const baseFog = new THREE.Color(0xef9460);
  const baseHorizon = new THREE.Color(0xff9a5c);
  const stormFog = new THREE.Color(0x2a3a42);
  const stormHorizon = new THREE.Color(0x46565e);

  return {
    mesh,
    uniforms,
    setStorm(v) {
      uniforms.uStorm.value = v;
      // палитра тумана/горизонта тоже уходит в шторм — иначе закат «просвечивает»
      uniforms.uFogColor.value.copy(baseFog).lerp(stormFog, v);
      uniforms.uHorizonColor.value.copy(baseHorizon).lerp(stormHorizon, v);
      uniforms.uFogDensity.value = 0.0032 + v * 0.0028;
    },
    update(t) { uniforms.uTime.value = t; },
    // CPU-зеркало волн для качки кораблей (те же WAVES)
    heightAt(x, z, t) {
      let h = 0;
      for (const [dx, dz, a, len] of WAVES) {
        const l = Math.hypot(dx, dz), nx = dx / l, nz = dz / l;
        const k = Math.PI * 2 / len;
        const speed = 2 * Math.sqrt(9.8 / len) * a;
        h += a * Math.sin(k * (nx * x + nz * z) + t * speed);
      }
      return h;
    },
  };
}
