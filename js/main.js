// main.js — сборка: рендерер, мир, режимы, игровой цикл, автокачество.
// Визуал — через Assets (js/assets.js): примитивы/растр сейчас, GLB/арт потом.
import * as THREE from 'three';
import { CONFIG, bus, StateMachine, clamp } from './core.js';
import { Assets } from './assets.js';
import { createWater } from './water.js';
import { createSky } from './sky.js';
import { Ship, collideShips } from './ship.js';
import { EnemyShip } from './enemy.js';
import { Combat, AMMO } from './combat.js';
import { placeIslands } from './islands.js';
import { Anomaly } from './anomaly.js';
import { buildPort, PortMode, PORT_POS } from './port.js?v=2';
import { BoardingMode } from './boarding.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { applyScenario } from './scenario.js';
import { SaveSys } from './save.js';
import { applyUpgrades } from './upgrades.js';
import { ShipyardPanel } from './shipyard.js';
import { Market, MarketPanel } from './market.js';
import { HunterDirector } from './hunters.js';
import { Sound } from './sound.js';

// --- рендерер ---
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, CONFIG.quality.pixelRatioMax));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 1400);
camera.position.set(0, 8, -20);

// fill-свет от камеры: корабль не должен быть чёрным силуэтом против заката
scene.add(camera);
const fill = new THREE.DirectionalLight(0xffe4c4, 1.2);
fill.position.set(1.5, 2.5, 1);
fill.target.position.set(0, 0, -10);
camera.add(fill, fill.target);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// --- ассеты (манифест/слоты под чужой арт) и мир ---
await Assets.init();
const sky = createSky(scene);
const water = createWater(scene, sky.sunDir);
placeIslands(scene);
const combat = new Combat(scene);
const ui = new UI();
const input = new Input();

const player = new Ship(scene, water, { position: new THREE.Vector3(0, 0, 40), heading: 0.5, sailSetting: 0.7 });
// класс врага: ?enemy=sloop|brig|galleon (дебаг-глагол, см. AGENTS.md)
const enemyCls = new URLSearchParams(location.search).get('enemy') || 'brig';
const enemy = new EnemyShip(scene, water, { position: new THREE.Vector3(80, 0, 150), classId: enemyCls });
const anomaly = new Anomaly(scene, sky, water, ui);
const portData = buildPort(scene, water);
const portRaster = await Assets.loadPortBackdrop('portroyal');

// --- состояние игрока (ресурсы, снаряды, апгрейды) ---
// загрузка сейва: ?new=1 — начать чистую игру
if (new URLSearchParams(location.search).get('new')) SaveSys.wipe();
const saved = SaveSys.load();
const gameState = {
  gold: saved?.gold ?? 850,
  bounty: saved?.bounty ?? 12400,
  ammo: saved?.ammo ?? 'ball',
  levels: saved?.levels ?? {},
  cargo: { rum: 0, food: 0, spice: 0, ...saved?.cargo },
  market: saved?.market ?? null, // множители цен портов; null → профили из market.js
};
const market = new Market(gameState);
const hunters = new HunterDirector(enemy, gameState, ui);
applyUpgrades(player, gameState.levels);
ui.setGold(gameState.gold);
ui.setBounty(gameState.bounty);
player.reloadL = 0; player.reloadR = 0;

// индикатор упреждения: кольцо на воде в точке, куда лягут ядра
const leadMarker = new THREE.Mesh(
  new THREE.RingGeometry(2.2, 2.9, 28).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xe8b54a, transparent: true, opacity: 0.85, depthWrite: false })
);
leadMarker.position.y = 0.15;
leadMarker.visible = false;
scene.add(leadMarker);

let shake = 0; // тряска камеры
const states = new StateMachine();

function sideTowardEnemy() {
  const rel = Math.atan2(enemy.position.x - player.position.x, enemy.position.z - player.position.z) - player.heading;
  const a = Math.atan2(Math.sin(rel), Math.cos(rel));
  // сектор ±63° от траверза — мобильно-прощальный бортовой конус
  if (Math.abs(a - Math.PI / 2) < 1.1) return 1;
  if (Math.abs(a + Math.PI / 2) < 1.1) return -1;
  return 0;
}

// --- режим МОРЕ ---
let deathTimer = -1;
const seaMode = {
  enter() {
    ui.showPortUI(false);
    ui.showBoardingUI(false);
    ['joystick', 'fireBtn', 'playerStatus', 'joyLabels', 'ammoBox'].forEach(k => ui.el[k].classList.remove('hidden'));
  },
  update(dt, t) {
    const { sail, rudder } = input.poll(player.sailSetting, dt);
    player.setSail(sail);
    player.rudder = -rudder; // экранный знак: heading+ ведёт нос влево, инвертируем
    player.update(dt, t);
    enemy.updateAI(dt, t, player, combat);
    enemy.update(dt, t);
    collideShips(player, enemy, dt); // корпуса не проходят насквозь + таран

    // выбор снарядов: клавиши 1/2/3
    const ammoKeys = { Digit1: 'ball', Digit2: 'chain', Digit3: 'grape' };
    for (const [code, type] of Object.entries(ammoKeys)) {
      if (input.keys[code]) { gameState.ammo = type; ui.setAmmo(type, selectAmmo); input.keys[code] = false; }
    }

    // залп: борт к врагу, автодоводка, перезарядка по бортам
    player.reloadL = Math.max(0, player.reloadL - dt);
    player.reloadR = Math.max(0, player.reloadR - dt);
    if (input.takeFire() && player.alive) {
      const dist = enemy.alive ? player.position.distanceTo(enemy.position) : 1e9;
      const side = enemy.alive && dist < CONFIG.ship.broadsideRange ? (sideTowardEnemy() || 1) : 1;
      const timer = side > 0 ? player.reloadR : player.reloadL;
      if (timer <= 0) {
        combat.aimError = 3.2;
        combat.broadside(player, side, dist < CONFIG.ship.broadsideRange * 1.4 ? enemy : null, gameState.ammo);
        const reload = CONFIG.ship.reloadTime * (player.reloadMul || 1);
        if (side > 0) player.reloadR = reload; else player.reloadL = reload;
        shake = Math.max(shake, 0.35);
      }
    }

    // индикатор упреждения: враг в секторе борта и орудия готовы
    const dist = enemy.alive ? player.position.distanceTo(enemy.position) : 1e9;
    const inCone = enemy.alive && !enemy.surrendered && dist < CONFIG.ship.broadsideRange && sideTowardEnemy() !== 0;
    leadMarker.visible = inCone;
    if (inCone) {
      const aim = combat.interceptPoint(player, enemy);
      leadMarker.position.set(aim.x, 0.15, aim.z);
      const s = 1 + Math.sin(t * 5) * 0.15;
      leadMarker.scale.setScalar(s);
    }

    // кольцо перезарядки для борта, смотрящего на врага
    const side = sideTowardEnemy() || 1;
    const relTimer = side > 0 ? player.reloadR : player.reloadL;
    ui.setReload(1 - clamp(relTimer / (CONFIG.ship.reloadTime * (player.reloadMul || 1)), 0, 1));

    // кнопка абордажа при сдавшемся враге рядом
    const nearSurrender = enemy.alive && enemy.surrendered && dist < 26;
    ui.el.boardBtn.classList.toggle('hidden', !nearSurrender);
    ui.el.fireBtn.classList.toggle('pulse', inCone);

    // кнопка высадки у порта: гистерезис 55/70, чтобы не мигала
    // (после отчаливания игрок в 90 м — не вспыхивает сразу)
    const distPort = player.position.distanceTo(PORT_POS);
    if (distPort < 55) ui.el.dockBtn.classList.remove('hidden');
    else if (distPort > 70) ui.el.dockBtn.classList.add('hidden');

    // гибель игрока → экран смерти
    if (!player.alive && deathTimer < 0) deathTimer = 0;
    if (deathTimer >= 0) {
      deathTimer += dt;
      if (deathTimer > 1.8) { deathTimer = -1; states.change('dead'); }
    }

    // камера за кормой с боковым смещением + тряска
    const f = player.forward;
    const want = new THREE.Vector3(
      player.position.x - f.x * CONFIG.camera.dist + Math.cos(player.heading) * 6.5,
      CONFIG.camera.height + 0.6,
      player.position.z - f.z * CONFIG.camera.dist - Math.sin(player.heading) * 6.5,
    );
    camera.position.lerp(want, clamp(dt * 3.2, 0, 1));
    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake * 0.6;
      shake *= Math.exp(-dt * 5);
    }
    camera.lookAt(
      player.position.x + f.x * CONFIG.camera.lookAhead,
      2.5,
      player.position.z + f.z * CONFIG.camera.lookAhead,
    );
    sky.sun.position.copy(player.position).addScaledVector(sky.sunDir, 300);
    sky.sun.target.position.copy(player.position);
  },
};

// --- режим ГИБЕЛЬ ---
const deadMode = {
  enter() {
    const lost = Math.floor(gameState.gold * 0.3);
    gameState.gold -= lost;
    ui.setGold(gameState.gold);
    ui.showDeath(true,
      `Груз и припасы — на дне<br>Золота утрачено: <b style="color:var(--gold)">${lost}</b><br>` +
      `Команда вытащила вас на шлюпке`);
    ['joystick', 'fireBtn', 'ammoBox', 'joyLabels', 'dockBtn'].forEach(k => ui.el[k].classList.add('hidden'));
  },
  exit() { ui.showDeath(false); },
  update() {},
};

states.register('sea', seaMode);
states.register('port', new PortMode(camera, ui, portData, portRaster));
states.register('boarding', new BoardingMode(scene, camera, ui));
states.register('dead', deadMode);

// --- события ---
function selectAmmo(type) { gameState.ammo = type; ui.setAmmo(type, selectAmmo); }
ui.setAmmo(gameState.ammo, selectAmmo);

bus.on('enemySpotted', () => ui.toast(`Парус на горизонте! ${enemy.cls.name} идёт на сближение`));
bus.on('enemySurrender', () => {
  gameState.bounty += enemy.cls.bounty;
  ui.setBounty(gameState.bounty);
  ui.toast('Враг спускает паруса и поднимает белый флаг!');
  bus.emit('autosave');
});
bus.on('damage', ({ target, pos, dmg }) => {
  ui.damageNumbers(camera, pos, dmg);
  if (target === player) shake = Math.max(shake, 0.6);
});
bus.on('leavePort', () => {
  player.position.set(0, 0, -330);
  player.heading = 2.8;
  states.change('sea');
  ui.showTitle('ОТЧАЛИВАЕМ', 'слухи поплыли впереди нас');
});
bus.on('boardingWon', () => {
  const loot = Math.round(1200 * (player.lootMul || 1));
  gameState.gold += loot;
  gameState.bounty += 800;
  ui.setGold(gameState.gold);
  ui.setBounty(gameState.bounty);
  ui.toast(`Добыча разделена по долям: +${loot.toLocaleString('ru-RU')} золота. Легенда растёт.`);
  bus.emit('autosave');
  setTimeout(() => states.change('sea'), 2600);
});
bus.on('boardingLost', () => {
  ui.toast('Отступили с потерями. Команда ворчит — доли бы не помешали.');
  setTimeout(() => states.change('sea'), 2200);
});
document.getElementById('boardBtn').addEventListener('click', () => {
  states.change('boarding', { player, enemy });
});
document.getElementById('dockBtn').addEventListener('click', () => states.change('port'));
document.getElementById('actAttack').addEventListener('click', () => states.current.attackRound?.());
document.getElementById('actDuel').addEventListener('click', () => states.current.duel?.());
document.getElementById('actRetreat').addEventListener('click', () => states.change('sea'));
document.getElementById('respawnBtn').addEventListener('click', () => {
  applyUpgrades(player, gameState.levels); // апгрейды переживают гибель
  player.alive = true;
  player.sinking = 0;
  player.group.visible = true;
  player.group.rotation.x = 0;
  player.hull = player.maxHull * 0.6;
  player.sails = 60; player.crew = 60;
  player.position.set(0, 0, -330);
  player.heading = 2.8;
  player.setSail(0.4);
  states.change('sea');
  ui.toast('«Чёрная Чайка» подлатана на последние гроши. В путь.');
  bus.emit('autosave');
});
document.getElementById('relicTake').addEventListener('click', () => {
  ui.showRelic(false);
  ui.toast('Реликвия принята. Море шепчет твоё имя. И требует плату.');
});
document.getElementById('relicDrop').addEventListener('click', () => ui.showRelic(false));

// --- сценарий из URL ---
const game = { player, enemy, combat, ui, states, anomaly, sky, water, camera, gameState, market, hunters, leadMarker, pending: [] };
const scenario = applyScenario(location.search, game);
window.__game = game;
Sound.init({ player }); // звук: разблокировка первым тапом, мьют — клавиша M

// верфь + рынок + автосейвы
new ShipyardPanel(game, ui);
new MarketPanel(game, ui, market);
SaveSys.initAuto(() => ({
  v: 1, gold: gameState.gold, bounty: gameState.bounty,
  ammo: gameState.ammo, levels: gameState.levels,
  cargo: gameState.cargo, market: gameState.market,
}));

if (!scenario) states.change('sea');
else if (states.name === null) states.change('sea');

// --- цикл ---
const clock = new THREE.Clock();
let t = 0, frozen = false;
let fpsAcc = 0, fpsN = 0, fpsChecked = false;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  t += dt;

  for (const ev of game.pending) {
    if (!ev.done && t >= ev.at) { ev.done = true; ev.fn(); }
  }

  water.update(t);
  states.update(dt, t);
  combat.update(dt, [player, enemy]);
  anomaly.update(dt, t, player);
  hunters.update(dt, player.position, states.name === 'sea');
  ui.update(dt, { player, enemy, camera, t, mode: states.name });

  if (!fpsChecked && !scenario) {
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 3.5) {
      fpsChecked = true;
      const fps = fpsN / fpsAcc;
      if (fps < 40) {
        renderer.setPixelRatio(1);
        sky.sun.castShadow = false;
        ui.toast('Режим «Быстро»: качество снижено ради FPS');
      }
    }
  }
  if (!ui.el.fps.classList.contains('hidden')) {
    ui.el.fps.textContent = `${Math.round(1 / Math.max(dt, 1e-4))} fps`;
  }

  renderer.render(scene, camera);

  if (scenario?.freezeAt && t >= scenario.freezeAt && !frozen) {
    frozen = true;
    return;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
