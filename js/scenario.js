// scenario.js — URL-сценарии для скриншотов и отладки (дебаг-глаголы проекта):
//   ?shot=sail|combat|boarding|port|anomaly  — постановка сцены и стоп-кадр
//   ?debug=1 — FPS, ?gold=N ?bounty=N — ресурсы
//   ?autobattle=1&enemy=<cls>&battles=N — харнес автобоя (бот играет за игрока,
//     метрики в window.__autobattle; прогонщик — tools/autobattle.mjs)
// Детерминизм: фиксированные позиции + freeze по игровому времени.
import * as THREE from 'three';
import { bus } from './core.js';

// --- АВТОБОЙ: бот управляет игроком через те же события, что и человек ---
// (клавиши WASD → input.js, клик fireBtn → залп). main.js не трогаем.
function startAutobattle(game, { cls, total, boardPolicy = 'off', skill = {} }) {
  const { player, enemy, states } = game;
  const ab = { results: [], done: false, cls, boardPolicy };
  const fireBtn = document.getElementById('fireBtn');
  const respawnBtn = document.getElementById('respawnBtn');
  const boardBtn = document.getElementById('boardBtn');
  const keysDown = {};
  let battle = null;
  let waitDead = false;
  let boardBotT = 0;

  const press = (code, on) => {
    if (!!keysDown[code] === on) return;
    keysDown[code] = on;
    dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
  };
  const releaseAll = () => { for (const c of Object.keys(keysDown)) press(c, false); };
  const wrap = a => {
    a = a % (Math.PI * 2);
    if (a > Math.PI) a -= Math.PI * 2;
    if (a < -Math.PI) a += Math.PI * 2;
    return a;
  };

  // задержка «готов к залпу → залп ушёл»: метрика мёртвого времени
  bus.on('fired', ({ ship }) => {
    if (ship !== player || !battle) return;
    if (battle.readySince != null) battle.delays.push(battle.t - battle.readySince);
    battle.volleys++;
    battle.readySince = null;
  });

  // конец абордажа: фиксируем статистику мини-игр и ждём возврата в море
  const onBoarded = res => {
    if (!battle || battle.phase !== 'boarding') return;
    battle.phase = 'leaving';
    battle.boarding = { ...window.__boarding };
    battle.outcome = res === 'won' ? 'boarded_won' : 'boarded_lost';
  };
  bus.on('boardingWon', () => onBoarded('won'));
  bus.on('boardingLost', () => onBoarded('lost'));

  function resetBattle() {
    releaseAll();
    player.alive = true; player.sinking = 0; player.surrendered = false;
    player.group.visible = true; player.group.rotation.x = 0;
    player.hull = player.maxHull; player.sails = 100; player.crew = 100;
    player.reloadL = player.reloadR = 0;
    const a = Math.random() * Math.PI * 2;
    player.position.set(Math.sin(a) * 30, 0, Math.cos(a) * 30);
    player.heading = Math.random() * Math.PI * 2;
    player.speed = 0; player.rudder = 0; player.setSail(0.6);
    const ea = Math.random() * Math.PI * 2;
    enemy.reset(cls, new THREE.Vector3(
      player.position.x + Math.sin(ea) * 70, 0, player.position.z + Math.cos(ea) * 70));
    enemy.heading = Math.random() * Math.PI * 2;
    battle = { t: 0, volleys: 0, delays: [], readySince: null, phase: 'sea', boarding: null, outcome: null };
    if (states.name !== 'sea') states.change('sea');
  }

  function finish(outcome) {
    ab.results.push({
      classId: cls, outcome, ttk: +battle.t.toFixed(1),
      volleys: battle.volleys,
      maxFireDelay: +battle.delays.reduce((m, d) => Math.max(m, d), 0).toFixed(2),
      playerHull: Math.round(player.hull),
      enemyHull: Math.round(enemy.hull), enemyCrew: Math.round(enemy.crew),
      boarding: battle.boarding || undefined,
    });
    battle = null;
    if (ab.results.length >= total) { ab.done = true; releaseAll(); return; }
    if (outcome === 'dead') { waitDead = true; return; } // ждём экран смерти → respawn
    resetBattle();
  }

  let last = performance.now();
  function loop(now) {
    if (ab.done) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    if (waitDead) {
      if (states.name === 'dead') { waitDead = false; respawnBtn.click(); resetBattle(); }
      requestAnimationFrame(loop);
      return;
    }
    if (states.name === 'sea' && battle) {
      if (battle.phase !== 'leaving') battle.t += dt;
      if (battle.phase === 'sea' && enemy.surrendered && boardPolicy === 'off') { finish('surrender'); requestAnimationFrame(loop); return; }
      if (battle.phase === 'sea' && enemy.surrendered && boardPolicy !== 'off') {
        battle.phase = 'approach'; // идём на сцепку
        releaseAll();
      }
      if (!enemy.alive && battle.phase === 'sea') { finish('kill'); requestAnimationFrame(loop); return; }
      if (!player.alive && battle.phase !== 'leaving') { finish('dead'); requestAnimationFrame(loop); return; }
      if (battle.t > 240) { finish('timeout'); requestAnimationFrame(loop); return; }
      // абордаж завершён, main возвращает в море — фиксируем
      if (battle.phase === 'leaving') { finish(battle.outcome || 'boarded_lost'); requestAnimationFrame(loop); return; }

      const dx = enemy.position.x - player.position.x;
      const dz = enemy.position.z - player.position.z;
      const dist = Math.hypot(dx, dz);
      const bearing = Math.atan2(dx, dz);

      if (battle.phase === 'approach') {
        // сдавшийся враг стоит — просто идём в точку сцепки
        const diff = wrap(bearing - player.heading);
        press('KeyA', diff > 0.08);
        press('KeyD', diff < -0.08);
        press('KeyW', dist > 30);
        press('KeyS', dist < 16);
        if (dist < 24) {
          releaseAll();
          battle.phase = 'boarding';
          boardBotT = 0;
          boardBtn.click();
        }
        requestAnimationFrame(loop);
        return;
      }

      // руль: далеко — сближение, близко — бортовая орбита, впритык — отворот
      let want;
      if (dist > 50) want = bearing;
      else if (dist < 26) want = bearing + Math.PI / 2 + 0.5;
      else want = bearing + Math.PI / 2;
      const diff = wrap(want - player.heading);
      press('KeyA', diff > 0.08);
      press('KeyD', diff < -0.08);
      // парус: полный вдали, убираем впритык (антитаран)
      press('KeyW', dist > 50);
      press('KeyS', dist < 26);

      // залп: враг в конусе борта (математика как sideTowardEnemy в main.js)
      const rel = wrap(bearing - player.heading);
      let side = 0;
      if (Math.abs(rel - Math.PI / 2) < 1.1) side = 1;
      else if (Math.abs(rel + Math.PI / 2) < 1.1) side = -1;
      const timer = side > 0 ? player.reloadR : player.reloadL;
      if (side !== 0 && dist < 62 && timer <= 0) {
        if (battle.readySince == null) battle.readySince = battle.t;
        fireBtn.click();
      } else {
        battle.readySince = null;
      }
    }
    if (states.name === 'boarding' && battle?.phase === 'boarding') {
      const bm = states.current;
      boardBotT += dt;
      if (boardBotT > 0.7 && !bm.over) {
        boardBotT = 0;
        bm.attackRound(); // общий натиск — базовая политика команд
        if (boardPolicy === 'duel' && !bm.duelGame.active && bm.duelCd <= 0) {
          bm.duel();
          bm.duelGame.botPlay({
            reaction: skill.reaction ?? 0.28,
            errRate: skill.errRate ?? 0.15,
          });
        }
      }
    }
    requestAnimationFrame(loop);
  }
  resetBattle();
  requestAnimationFrame(loop);
  return ab;
}

export function applyScenario(search, game) {
  const p = new URLSearchParams(search);
  const { player, enemy, anomaly, ui, states } = game;

  if (p.get('debug')) ui.el.fps.classList.remove('hidden');
  if (p.get('gold')) ui.setGold(+p.get('gold'));
  if (p.get('bounty')) ui.setBounty(+p.get('bounty'));

  const shot = p.get('shot');
  if (p.get('autobattle')) {
    const ab = startAutobattle(game, {
      cls: p.get('enemy') || 'brig',
      total: +(p.get('battles') || 10),
      boardPolicy: p.get('board') || 'off',
      skill: { reaction: +(p.get('reaction') || 0.28), errRate: +(p.get('errRate') || 0.15) },
    });
    window.__autobattle = ab;
    return { autobattle: true }; // без freezeAt — игра крутится в реальном времени
  }
  if (!shot) return null;

  switch (shot) {
    // 1. ЯДРО: парусник на закате, бликовая дорожка, остров впереди
    case 'sail': {
      player.position.set(0, 0, 80);
      player.heading = 0.35;   // на солнце, остров «Порт-Рояль» остаётся справа в кадре
      player.setSail(1);
      player.speed = 10;
      enemy.position.set(600, 0, 600); // далеко, кадр чистый
      return { freezeAt: 3.0 };
    }

    // 2. СЕРДЦЕ: бортовой бой, ядра в воздухе, три полосы урона врага
    case 'combat': {
      player.position.set(0, 0, 80);
      player.heading = 0.35;       // враг справа по носу — оба корабля в кадре
      player.setSail(0.55);
      player.speed = 6;
      enemy.position.set(26, 0, 106);
      enemy.heading = Math.PI + 0.4;
      enemy.setSail(0.5);
      enemy.speed = 5;
      enemy.hull = 48; enemy.sails = 41; enemy.crew = 78;
      enemy.aiState = 'chase';
      // враг уже стреляет; наш залп — чуть позже, чтобы застать ядра в воздухе
      game.combat.broadside(enemy, -1, player);
      game.pending = [
        { at: 0.55, fn: () => game.combat.broadside(player, 1, enemy) },
        { at: 1.05, fn: () => { // брызги у борта врага — следы прошлого залпа
          game.combat.splash(new THREE.Vector3(23, 0, 103));
          game.combat.splash(new THREE.Vector3(30, 0, 110));
        } },
        { at: 1.15, fn: () => game.combat.hitFlash(new THREE.Vector3(25, 2.2, 105)) },
      ];
      ui.el.fireBtn.classList.add('pulse');
      return { freezeAt: 1.55 };
    }

    // 3. АБОРДАЖ: сцепленные корабли, тактика сверху
    case 'boarding': {
      player.position.set(0, 0, 100);
      player.heading = 0.9;
      player.crew = 82;
      enemy.position.set(5.5, 0, 103);
      enemy.heading = 0.9;
      enemy.crew = 46; enemy.hull = 40;
      enemy.surrender();
      states.change('boarding', { player, enemy });
      return { freezeAt: 3.0 };
    }

    // 4. ПОРТ: панорама с POI, слух в таверне, плакат, офицеры
    case 'port': {
      player.position.set(0, 0, -300);
      states.change('port');
      game.pending = [
        { at: 1.4, fn: () => {
          const els = [...document.querySelectorAll('.poi')];
          const tav = els.find(e => e.textContent.includes('Таверна'));
          if (tav) tav.click();
        } },
      ];
      return { freezeAt: 2.6 };
    }

    // 5. АНОМАЛИЯ: вечный шторм, водоворот, реликвия
    case 'anomaly': {
      player.position.set(-14, 0, 26);
      player.heading = 0.62;
      player.setSail(0.7);
      player.speed = 7;
      enemy.position.set(600, 0, 600);
      anomaly.center.set(30, 0, 60);
      anomaly.setActive(true);
      game.pending = [
        { at: 1.1, fn: () => ui.showRelic(true) },
        { at: 1.85, fn: () => { ui.lightningFlash(); game.sky.sun.intensity = 9; } },
      ];
      return { freezeAt: 2.05 };
    }

    // --- МОКИ ЭТАПА 2.5 (раскладка UI без полной логики) ---

    // МОК 1. Бой v2: галеон (класс III), картечь, кольцо перезарядки,
    // индикатор упреждения, цифры урона
    case 'mock_combat2': {
      player.position.set(0, 0, 80);
      player.heading = 0.35;
      player.setSail(0.55);
      player.speed = 6;
      const g = game.enemy;
      g.position.set(-5.7, 0, 117.6); // левый борт на границе конуса — в кадре правее центра
      g.heading = Math.PI + 0.4;
      g.setSail(0.5);
      g.hull = 120; g.sails = 64; g.crew = 88;
      game.gameState.ammo = 'grape';
      ui.setAmmo('grape', () => {});
      game.pending = [
        { at: 0.55, fn: () => game.combat.broadside(player, -1, g, 'grape') },
        { at: 1.0, fn: () => {
          // цифры урона «живут» на wall-clock — видны и после стоп-кадра
          const kinds = [{ hull: 0, sails: 9, crew: 0 }, { hull: 0, sails: 0, crew: 8 }, { hull: 0, sails: 12, crew: 0 }];
          let ki = 0;
          const iv = setInterval(() => ui.damageNumbers(
            game.camera, g.position.clone().setY(3.6), kinds[ki++ % kinds.length],
          ), 600);
          setTimeout(() => clearInterval(iv), 9000);
        } },
      ];
      ui.el.fireBtn.classList.add('pulse');
      return { freezeAt: 1.55 };
    }

    // МОК 2. Гибель: корабль тонет → экран «КОРАБЛЬ ПОТЕРЯН» и респаун
    case 'mock_death': {
      player.position.set(0, 0, 80);
      player.heading = 0.35;
      player.setSail(0.6);
      player.speed = 5;
      game.enemy.position.set(26, 0, 104);
      game.enemy.setSail(0.5);
      game.pending = [
        { at: 0.5, fn: () => player.applyDamage({ hull: 999 }) },
      ];
      return { freezeAt: 3.8 };
    }

    // МОК 3. Порт в raster-режиме (слои PNG + poi.json) — конвейер под чужой арт
    case 'mock_portraster': {
      player.position.set(0, 0, -300);
      states.change('port');
      game.pending = [
        { at: 1.4, fn: () => {
          const els = [...document.querySelectorAll('.poi')];
          const tav = els.find(e => e.textContent.includes('Таверна'));
          if (tav) tav.click();
        } },
      ];
      return { freezeAt: 2.6 };
    }
  }
  return null;
}
