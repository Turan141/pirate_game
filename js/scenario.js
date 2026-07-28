// scenario.js — URL-сценарии для скриншотов и отладки (дебаг-глаголы проекта):
//   ?shot=sail|combat|boarding|port|anomaly  — постановка сцены и стоп-кадр
//   ?debug=1 — FPS, ?gold=N ?bounty=N — ресурсы
// Детерминизм: фиксированные позиции + freeze по игровому времени.
import * as THREE from 'three';

export function applyScenario(search, game) {
  const p = new URLSearchParams(search);
  const { player, enemy, anomaly, ui, states } = game;

  if (p.get('debug')) ui.el.fps.classList.remove('hidden');
  if (p.get('gold')) ui.setGold(+p.get('gold'));
  if (p.get('bounty')) ui.setBounty(+p.get('bounty'));

  const shot = p.get('shot');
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
