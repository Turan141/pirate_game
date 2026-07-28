// ui.js — весь HTML/CSS слой поверх канваса: HUD, компас, полосы урона,
// плавающие бары врага, плакат награды, SVG-портреты офицеров, карточки.
// 2D-арт генерируется кодом (единый стиль), внешних ассетов нет.
import * as THREE from 'three';
import { clamp } from './core.js';
import { Assets } from './assets.js';

const $ = id => document.getElementById(id);

// картинка из манифеста или SVG-фолбэк (см. контракт в assets.js)
function faceImg(id, fallbackSvg, cls = '') {
  const url = Assets.imageURL(id);
  return url ? `<img class="${cls}" src="${url}" alt="">` : fallbackSvg;
}

// --- плоские SVG-портреты: единый конвейер для офицеров/плакатов/капитанов ---
export function portraitSVG(o = {}) {
  const {
    skin = '#c98e5f', top = 'bandana', topColor = '#a33327', hair = '#3a2a1a',
    beard = false, eyepatch = false, moustache = false, bg = '#26404d',
  } = o;
  const eyeL = eyepatch
    ? `<circle cx="22" cy="34" r="4.5" fill="#14100c"/><line x1="12" y1="25" x2="31" y2="39" stroke="#14100c" stroke-width="2.5"/>`
    : `<circle cx="22" cy="33" r="2.4" fill="#14100c"/>`;
  let topSvg = '';
  if (top === 'bandana') topSvg = `<path d="M11 26 Q32 6 53 26 L53 18 Q32 2 11 18 Z" fill="${topColor}"/><path d="M49 21 l10 -3 -3 9 z" fill="${topColor}"/>`;
  else if (top === 'hair') topSvg = `<path d="M12 26 Q32 8 52 26 L52 16 Q32 4 12 16 Z" fill="${hair}"/>`;
  else if (top === 'hat') topSvg = `<path d="M6 22 L58 22 L52 14 Q32 2 12 14 Z" fill="${topColor}"/><rect x="6" y="20" width="52" height="4" rx="2" fill="${topColor}"/>`;
  const faceHair = `${beard ? `<path d="M15 38 Q32 62 49 38 L49 45 Q32 68 15 45 Z" fill="${hair}"/>` : ''}
    ${moustache ? `<path d="M22 42 Q32 48 42 42 Q32 52 22 42" fill="${hair}"/>` : ''}
    ${(!beard && !moustache) ? `<path d="M27 45 Q32 48 37 45" stroke="#8a5a34" stroke-width="2" fill="none"/>` : ''}`;
  return `<svg viewBox="0 0 64 70" xmlns="http://www.w3.org/2000/svg">
    <rect width="64" height="70" fill="${bg}"/>
    <rect x="26" y="50" width="12" height="12" fill="${skin}"/>
    <path d="M6 70 Q32 50 58 70 Z" fill="#43301e"/>
    <circle cx="32" cy="36" r="18" fill="${skin}"/>
    ${eyeL}<circle cx="42" cy="33" r="2.4" fill="#14100c"/>
    <path d="M31 34 L30 40 L34 40" stroke="#a06a3e" stroke-width="1.6" fill="none"/>
    ${faceHair}${topSvg}
  </svg>`;
}

export const OFFICERS = [
  { id: 'grom', name: 'Боцман Гром', role: 'абордаж и мятежи', hearts: 3, svg: portraitSVG({ topColor: '#a33327', beard: true }) },
  { id: 'esmi', name: 'Эсми «Карта»', role: 'штурман, чует аномалии', hearts: 2, svg: portraitSVG({ skin: '#d9a06b', top: 'hair', hair: '#24211f' }) },
  { id: 'joe', name: 'Одноухий Джо', role: 'канонир, мстит Дозорным', hearts: 4, svg: portraitSVG({ eyepatch: true, topColor: '#3a4a3a' }) },
];

export class UI {
  constructor() {
    this.el = {
      compassStrip: $('compassStrip'), bountyVal: $('bountyVal'), goldVal: $('goldVal'),
      hullBar: $('hullBar'), sailBar: $('sailBar'), crewBar: $('crewBar'),
      hullTxt: $('hullTxt'), sailTxt: $('sailTxt'), crewTxt: $('crewTxt'),
      joyLabels: $('joyLabels'), enemyFloat: $('enemyFloat'),
      eHull: $('eHull'), eSail: $('eSail'), eCrew: $('eCrew'),
      stateTitle: $('stateTitle'), toast: $('toast'), fps: $('fps'),
      joystick: $('joystick'), fireBtn: $('fireBtn'), boardBtn: $('boardBtn'),
      dockBtn: $('dockBtn'),
      playerFloat: $('playerFloat'), pHull: $('pHull'),
      poiLayer: $('poiLayer'), poster: $('poster'), posterFace: $('posterFace'),
      officers: $('officers'), rumor: $('rumor'),
      boardingUI: $('boardingUI'), boardingLog: $('boardingLog'), enemyCaptain: $('enemyCaptain'),
      relicCard: $('relicCard'), flash: $('flash'),
      playerStatus: $('playerStatus'), bountyBox: $('bountyBox'), compass: $('compass'),
      ammoBox: $('ammoBox'), reloadRing: $('reloadRing'), dmgLayer: $('dmgLayer'),
      deathOverlay: $('deathOverlay'), deathLoss: $('deathLoss'),
    };
    this.buildCompass();
    this.el.posterFace.innerHTML = faceImg('poster',
      portraitSVG({ moustache: true, beard: false, bg: '#c9b586', top: 'hat', topColor: '#3a3230' }));
    this._proj = new THREE.Vector3();
  }

  buildCompass() {
    const pts = ['С', '·', 'СВ', '·', '<b>В</b>', '·', 'ЮВ', '·', 'Ю', '·', 'ЮЗ', '·', '<b>З</b>', '·', 'СЗ', '·'];
    this.compassCopy = pts.map(p => `<span style="display:inline-block;width:30px;text-align:center">${p}</span>`).join('');
    this.el.compassStrip.innerHTML = this.compassCopy + this.compassCopy + this.compassCopy;
    this.compassW = pts.length * 30;
  }

  setBar(el, txtEl, v) {
    el.style.transform = `scaleX(${clamp(v / 100, 0, 1)})`;
    if (txtEl) txtEl.textContent = Math.round(v);
  }

  update(dt, ctx) {
    const { player, enemy, camera, t } = ctx;
    // компас: heading 0 = +z; смещение 250° подобрано так, чтобы плавание
    // на закат (солнце в +z) читалось как «З» — семантика жанра
    const headingDeg = ((player.heading * 180 / Math.PI + 250) % 360 + 360) % 360;
    const off = -(headingDeg / 360) * this.compassW - this.compassW + this.el.compassStrip.parentElement.clientWidth / 2 - 15;
    this.el.compassStrip.style.transform = `translateX(${off}px)`;
    // статус игрока
    this.setBar(this.el.hullBar, this.el.hullTxt, player.hull);
    this.setBar(this.el.sailBar, this.el.sailTxt, player.sails);
    this.setBar(this.el.crewBar, this.el.crewTxt, player.crew);
    this.el.joyLabels.textContent = `ПАРУС ${Math.round(player.sailSetting * 100)}%`;
    // плавающие бары врага (только в море — в абордаже своя карточка)
    if (enemy && enemy.alive && camera && ctx.mode === 'sea') {
      this._proj.copy(enemy.position);
      this._proj.y += 13 + enemy.length * 0.35;
      this._proj.project(camera);
      const x = (this._proj.x * 0.5 + 0.5) * innerWidth;
      const y = (-this._proj.y * 0.5 + 0.5) * innerHeight;
      const visible = this._proj.z < 1 && enemy.position.distanceTo(player.position) < 220;
      this.el.enemyFloat.classList.toggle('hidden', !visible);
      if (visible) {
        this.el.enemyFloat.style.left = `${x}px`;
        this.el.enemyFloat.style.top = `${y}px`;
        if (enemy.cls) {
          this.el.enemyFloat.querySelector('.ename').textContent = `${enemy.cls.name} · ${enemy.cls.cls}`;
        }
        this.setBar(this.el.eHull, null, enemy.hull / enemy.maxHull * 100);
        this.setBar(this.el.eSail, null, enemy.sails);
        this.setBar(this.el.eCrew, null, enemy.crew);
      }
    } else {
      this.el.enemyFloat.classList.add('hidden');
    }
    // тонкий бар корпуса над своим кораблём (низко, над палубой — камера близкая)
    if (player.alive && camera && ctx.mode === 'sea') {
      this._proj.copy(player.position);
      this._proj.y += 2.6;
      this._proj.project(camera);
      const px = (this._proj.x * 0.5 + 0.5) * innerWidth;
      const py = (-this._proj.y * 0.5 + 0.5) * innerHeight;
      this.el.playerFloat.classList.remove('hidden');
      this.el.playerFloat.style.left = `${px}px`;
      this.el.playerFloat.style.top = `${py}px`;
      this.setBar(this.el.pHull, null, player.hull / player.maxHull * 100);
    } else {
      this.el.playerFloat.classList.add('hidden');
    }
  }

  showTitle(text, sub = '', holdMs = 2200) {
    this.el.stateTitle.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    this.el.stateTitle.style.opacity = 1;
    clearTimeout(this._titleT);
    this._titleT = setTimeout(() => { this.el.stateTitle.style.opacity = 0; }, holdMs);
  }

  toast(text, holdMs = 2600) {
    this.el.toast.textContent = text;
    this.el.toast.style.opacity = 1;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { this.el.toast.style.opacity = 0; }, holdMs);
  }

  setBounty(v) { this.el.bountyVal.textContent = v.toLocaleString('ru-RU'); }
  setGold(v) { this.el.goldVal.textContent = v.toLocaleString('ru-RU'); }

  // --- бой v2 ---
  setAmmo(type, onSelect) {
    if (!this._ammoWired) {
      this._ammoWired = true;
      this.el.ammoBox.querySelectorAll('.ammoBtn').forEach(btn => {
        btn.addEventListener('click', () => onSelect(btn.dataset.ammo));
      });
    }
    this.el.ammoBox.querySelectorAll('.ammoBtn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.ammo === type);
    });
  }

  // frac 0..1: доля готовности орудий (1 — можно стрелять)
  setReload(frac) {
    const pct = Math.round(frac * 100);
    this.el.reloadRing.style.background =
      `conic-gradient(var(--gold) ${pct}%, rgba(233,216,172,.12) ${pct}%)`;
  }

  // плавающие цифры урона в мировой точке
  damageNumbers(camera, pos, dmg) {
    const v = this._proj.copy(pos).project(camera);
    if (v.z > 1) return;
    const x = (v.x * 0.5 + 0.5) * innerWidth;
    const y = (-v.y * 0.5 + 0.5) * innerHeight;
    let i = 0;
    for (const kind of ['hull', 'sails', 'crew']) {
      const amount = Math.round(dmg[kind]);
      if (!amount) continue;
      const el = document.createElement('div');
      el.className = `dmgNum ${kind}`;
      el.textContent = `-${amount}`;
      el.style.left = `${x + (i - 1) * 34}px`;
      el.style.top = `${y}px`;
      this.el.dmgLayer.appendChild(el);
      requestAnimationFrame(() => {
        el.style.top = `${y - 46 - i * 8}px`;
        el.style.opacity = 0;
      });
      setTimeout(() => el.remove(), 1100);
      i++;
    }
  }

  showDeath(show, lossHtml = '') {
    this.el.deathOverlay.classList.toggle('hidden', !show);
    if (show) this.el.deathLoss.innerHTML = lossHtml;
  }

  lightningFlash() {
    this.el.flash.style.transition = 'none';
    this.el.flash.style.opacity = 0.55;
    requestAnimationFrame(() => {
      this.el.flash.style.transition = 'opacity .5s';
      this.el.flash.style.opacity = 0;
    });
  }

  // --- порт ---
  showPortUI(show) {
    this.el.poiLayer.classList.toggle('hidden', !show);
    this.el.poster.classList.toggle('hidden', !show);
    this.el.officers.classList.toggle('hidden', !show);
    ['joystick', 'fireBtn', 'playerStatus', 'joyLabels'].forEach(k => this.el[k].classList.toggle('hidden', show));
    if (show) this.el.dockBtn.classList.add('hidden'); // кнопка высадки — только морской UI
    if (!show) this.el.rumor.classList.add('hidden');
  }

  buildOfficers() {
    this.el.officers.innerHTML = OFFICERS.map(o => `
      <div class="offCard panel">
        ${faceImg(o.id, o.svg)}
        <div class="on">${o.name}</div>
        <div class="or">${o.role}</div>
        <div class="hearts">${'♥'.repeat(o.hearts)}${'<span style="opacity:.25">♥</span>'.repeat(5 - o.hearts)}</div>
      </div>`).join('');
  }

  showRumor(html, x, y) {
    this.el.rumor.innerHTML = html;
    this.el.rumor.style.left = `${x}px`;
    this.el.rumor.style.top = `${y}px`;
    this.el.rumor.classList.remove('hidden');
  }

  // --- абордаж ---
  showBoardingUI(show, enemy) {
    this.el.boardingUI.classList.toggle('hidden', !show);
    ['joystick', 'fireBtn', 'boardBtn', 'dockBtn', 'joyLabels'].forEach(k => this.el[k].classList.add('hidden'));
    if (show && enemy) {
      this.el.enemyCaptain.innerHTML = `
        ${faceImg('slade', portraitSVG({ top: 'hat', topColor: '#1c1c24', beard: true, skin: '#b97f52', bg: '#33141a' }))}
        <div class="on">Капитан Морган Слейд</div>
        <div class="or" style="font-size:9px;color:var(--parchment-dim)">«Алая Месть», дуэлянт</div>`;
      this.el.boardingLog.innerHTML = '<b>Корабли сцеплены.</b> Крючья брошены, доски легли.';
    }
  }

  boardLog(line) {
    this.el.boardingLog.innerHTML += `<br>${line}`;
    this.el.boardingLog.scrollTop = 1e6;
  }

  showRelic(show) {
    this.el.relicCard.classList.toggle('hidden', !show);
    if (show) {
      $('relicIcon').innerHTML = faceImg('relic_voice', `<svg width="46" height="46" viewBox="0 0 64 64">
        <g stroke="#7fdcc8" stroke-width="3.4" fill="none" stroke-linecap="round">
          <path d="M32 8 v44"/><path d="M32 16 q-12 0 -14 14"/><path d="M32 16 q12 0 14 14"/>
          <path d="M18 30 l-5 -7"/><path d="M46 30 l5 -7"/>
        </g></svg>`);
    }
  }
}
