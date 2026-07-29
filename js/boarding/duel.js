// duel.js — мини-игра «Битва капитанов»: тайминг-дуэль.
// Враг телеграфит удар (полоса сжимается) — ПАРИРОВАНИЕ в последнем окне даёт
// контратаку; ВЫПАД бьёт сразу, но враг может парировать; ФИНТ снимает его
// парирование и усиливает следующий выпад. DOM-оверлей поверх сцены абордажа.
import { clamp } from '../core.js';

const TEL_DUR = 1.0;        // телеграф, сек
const PARRY_WIN = 0.35;     // окно парирования в конце телеграфа, сек
const PERFECT_WIN = 0.15;   // идеальное окно → контратака сильнее
const DMG_RIPOSTE = 12, DMG_RIPOSTE_OK = 9;
const DMG_ATTACK = 7, DMG_FEINT_ATTACK = 11;
const DMG_TAKEN = 10;       // удар врага, если не парировал
const FOE_PARRY = 0.28;     // шанс врага парировать выпад
const STAGGER_P = 0.9;      // оглушение игрока при пари врага, сек

export class Duel {
  // els: { root, fill, msg, hpP, hpE, foe }
  constructor(els) {
    this.els = els;
    this.bot = null;
    this.onEnd = null;
    this.active = false;
  }

  start({ onEnd, foeName = 'Капитан Слейд', foeHp = 100, foeParry = FOE_PARRY, telMul = 1, parryWin = PARRY_WIN, foeDmg = DMG_TAKEN }) {
    this.hpP = 100; this.hpE = foeHp;
    this.maxHpE = foeHp;
    this.foeParry = foeParry;
    this.telMul = telMul;
    this.parryWin = parryWin; // окно парирования по классу врага
    this.foeDmg = foeDmg;     // урон вражеского удара по классу
    this.perfectWin = Math.min(PERFECT_WIN, parryWin * 0.5);
    this.state = 'idle';       // idle | telegraph | staggerP | over
    this.t = 0;                // время в состоянии
    this.cool = 1.2;           // до следующего телеграфа
    this.feinted = false;
    this.telDur = TEL_DUR;
    this.onEnd = onEnd;
    this.active = true;
    this.duration = 0;
    this.els.root.classList.remove('hidden');
    this.els.foe.textContent = foeName;
    this._msg('Скрестили шпаги. Следи за замахом!');
    this._sync();
  }

  stop() {
    this.active = false;
    this.els.root.classList.add('hidden');
  }

  _msg(s) { this.els.msg.textContent = s; }
  _sync() {
    this.els.hpP.textContent = Math.max(0, Math.round(this.hpP));
    this.els.hpE.textContent = Math.max(0, Math.round(this.hpE));
  }

  press(action) {
    if (!this.active || this.state === 'over') return;
    if (this.state === 'staggerP') return; // оглушён
    if (action === 'parry') {
      if (this.state !== 'telegraph') { this._whiff('Парирование в пустоту — открыт!'); return; }
      const left = this.telDur - this.t; // сколько осталось до удара
      if (left <= this.perfectWin) this._riposte(DMG_RIPOSTE, 'ИДЕАЛЬНО! Финт-контрвыпад!');
      else if (left <= this.parryWin) this._riposte(DMG_RIPOSTE_OK, 'Парирование! Контратака.');
      else this._whiff('Слишком рано! Клинок находит брешь.');
    } else if (action === 'attack') {
      if (this.state === 'telegraph') { this._whiff('Удар в замахе — наскочил на клинок!'); return; }
      if (!this.feinted && Math.random() < this.foeParry) {
        this.state = 'staggerP'; this.t = 0;
        this._msg('Он парировал! Ты открыт — берегись.');
      } else {
        const dmg = this.feinted ? DMG_FEINT_ATTACK : DMG_ATTACK;
        this.hpE -= dmg;
        this._msg(this.feinted ? `Финт прошёл! −${dmg}` : `Выпад! −${dmg}`);
        this.feinted = false;
        this.cool = Math.min(this.cool, 0.6); // враг отвечает быстрее
      }
      this._sync();
    } else if (action === 'feint') {
      this.feinted = true;
      this._msg('Финт заготовлен — следующий выпад не парировать.');
    }
    this._checkEnd();
  }

  _riposte(dmg, text) {
    this.hpE -= dmg;
    this.state = 'idle'; this.t = 0;
    this.cool = 1.8 + Math.random() * 0.8;
    this._msg(text);
    this._sync();
  }

  _whiff(text) {
    this.hpP -= this.foeDmg;
    this.state = 'idle'; this.t = 0;
    this.cool = 1.2 + Math.random() * 0.8;
    this._msg(text);
    this._sync();
    this._checkEnd();
  }

  _checkEnd() {
    if (this.hpE <= 0 && this.state !== 'over') { this.state = 'over'; this._end('win'); }
    else if (this.hpP <= 0 && this.state !== 'over') { this.state = 'over'; this._end('lose'); }
  }

  _end(res) {
    this._msg(res === 'win' ? 'Слейд роняет шпагу!' : 'Ты ранен — отступление!');
    setTimeout(() => { this.stop(); this.onEnd?.(res); }, 900);
  }

  update(dt) {
    if (!this.active || this.state === 'over') return;
    this.duration += dt;
    this.t += dt;

    if (this.state === 'idle') {
      this.cool -= dt;
      this.els.fill.style.transform = 'scaleX(0)';
      if (this.cool <= 0) {
        this.state = 'telegraph'; this.t = 0;
        this.telDur = TEL_DUR * this.telMul * (this.hpE < this.maxHpE * 0.4 ? 0.8 : 1); // раненый враг быстрее
        this._msg('ЗАМАХ! Парируй в последний момент!');
        if (this.bot) this._botPlanParry();
      }
    } else if (this.state === 'telegraph') {
      const k = clamp(this.t / this.telDur, 0, 1);
      this.els.fill.style.transform = `scaleX(${1 - k})`;
      // подсветка окна парирования
      this.els.fill.style.background = 1 - k <= this.parryWin / this.telDur ? '#7fc76a' : '#c74a3a';
      if (this.t >= this.telDur) { // удар прошёл
        this.hpP -= this.foeDmg;
        this.state = 'idle'; this.cool = 1.3 + Math.random() * 0.9;
        this._msg('Не успел — клинок полоснул. −' + this.foeDmg);
        this._sync();
        this._checkEnd();
      }
    } else if (this.state === 'staggerP') {
      if (this.t >= STAGGER_P) { this.state = 'idle'; this.t = 0; this.cool = 0.4; }
    }

    this.bot?.(dt);
  }

  // --- бот харнеса: играет с реакцией и ошибками ---
  botPlay({ reaction = 0.28, errRate = 0.15, feintRate = 0.3 } = {}) {
    let plan = null; // { at, action }
    let idleT = 0;
    this.bot = (dt) => {
      if (this.state === 'telegraph' && plan && this.t >= plan.at) {
        const a = plan.action; plan = null;
        this.press(a);
      }
      if (this.state === 'idle') {
        idleT += dt;
        if (idleT > reaction + 0.4) {
          idleT = 0;
          this.press(Math.random() < feintRate && !this.feinted ? 'feint' : 'attack');
        }
      } else idleT = 0;
    };
    this._botPlanParry = () => {
      // цель: попасть в окно; с ошибкой — промахивается мимо тайминга
      const err = Math.random() < errRate;
      const target = err
        ? this.telDur - this.parryWin - 0.1 - Math.random() * 0.2 // рано
        : this.telDur - this.perfectWin * Math.random() - 0.05;   // в окне/идеально
      plan = { at: Math.max(0.05, target + (Math.random() - 0.5) * reaction) , action: 'parry' };
    };
  }
}
