// market.js — рынок: 3 товара, трюм, «вера портов».
// Цены дрейфуют при каждой стыковке (bus 'port:enter', эмитится из PortMode.enter
// при любом входе в порт): random walk ±10%,
// возврат к профилю, кламп 0.5–1.8; 2 ближайших порта стягиваются друг к
// другу с шумом — зародыш движка слухов. Панель — по образцу верфи.
import { bus, clamp } from './core.js';
import { ARCHIPELAGO } from './islands.js';

export const GOODS = {
  rum:   { name: 'Ром',      glyph: '⚱', base: 20 },
  food:  { name: 'Провизия', glyph: '♨', base: 10 },
  spice: { name: 'Пряности', glyph: '❋', base: 50 },
};

// Базовые профили цен — множитель к базе товара. Производит → дешевле,
// потребляет → дороже. Порт-Рояль — ровный хаб.
const PROFILES = {
  portroyal: { rum: 1.0, food: 1.0, spice: 1.0 },
  quiet:     { rum: 0.7, food: 1.0, spice: 1.4 }, // тростник и винокурни; пряности в дефиците
  turtle:    { rum: 1.1, food: 0.7, spice: 1.3 }, // рыба и фермы
  ashen:     { rum: 1.0, food: 1.2, spice: 0.7 }, // вулканическая зола — грядки пряностей
  needle:    { rum: 1.3, food: 1.4, spice: 1.2 }, // скала: всё привозное, всё дорого
  widow:     { rum: 1.4, food: 0.9, spice: 1.1 }, // тоска топится в роме
};
const DRIFT = 0.10;   // random walk ±10% за стыковку
const REVERT = 0.12;  // сила возврата к профилю
const PULL = 0.05;    // стягивание к соседям
const LO = 0.5, HI = 1.8; // кламп множителя

const $ = id => document.getElementById(id);
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

export class Market {
  constructor(gameState) {
    this.gs = gameState;
    if (!this.gs.market) this.gs.market = Market.initState();
    // заходить пока можно только в Порт-Рояль; задел под другие порты
    this.currentPortId = 'portroyal';
    bus.on('port:enter', (payload) => {
      if (payload?.portId) this.currentPortId = payload.portId;
      this.drift();
    });
  }

  static initState() {
    return Object.fromEntries(Object.entries(PROFILES).map(([pid, p]) => [pid, { ...p }]));
  }

  portName(pid) { return ARCHIPELAGO.find(i => i.id === pid)?.name || pid; }
  mult(pid, gid) { return this.gs.market[pid]?.[gid] ?? PROFILES[pid][gid]; }
  buyPrice(pid, gid) { return Math.round(GOODS[gid].base * this.mult(pid, gid)); }
  sellPrice(pid, gid) { return Math.round(GOODS[gid].base * this.mult(pid, gid) * 0.85); }

  // ветка «Трюм» верфи даёт lootMul, вместимость — производная: 20 + 15/тир
  capacity() { return 20 + 15 * (this.gs.levels.hold || 0); }
  cargoUsed() { return Object.values(this.gs.cargo).reduce((a, b) => a + b, 0); }

  buy(gid, qty) {
    const cost = this.buyPrice(this.currentPortId, gid) * qty;
    if (this.gs.gold < cost) return { ok: false, msg: 'Не хватает золота. Меняла качает головой.' };
    if (this.cargoUsed() + qty > this.capacity()) return { ok: false, msg: 'Трюм полон — бочки некуда ставить.' };
    this.gs.gold -= cost;
    this.gs.cargo[gid] += qty;
    bus.emit('autosave');
    return { ok: true, msg: `Куплено: ${GOODS[gid].name} ×${qty} за ${cost} з.` };
  }

  sell(gid, qty) {
    if ((this.gs.cargo[gid] || 0) < qty) return { ok: false, msg: 'В трюме нет столько груза.' };
    const gain = this.sellPrice(this.currentPortId, gid) * qty;
    this.gs.cargo[gid] -= qty;
    this.gs.gold += gain;
    bus.emit('autosave');
    return { ok: true, msg: `Продано: ${GOODS[gid].name} ×${qty} за ${gain} з.` };
  }

  // «вера портов»: дрейф всех множителей, затем соседи по карте стягиваются
  drift() {
    const M = this.gs.market;
    for (const pid of Object.keys(M)) {
      for (const gid of Object.keys(GOODS)) {
        let m = M[pid][gid] * (1 + (Math.random() * 2 - 1) * DRIFT);
        m += (PROFILES[pid][gid] - m) * REVERT;
        M[pid][gid] = clamp(m, LO, HI);
      }
    }
    for (const isl of ARCHIPELAGO) {
      const near = ARCHIPELAGO.filter(o => o !== isl)
        .sort((a, b) => dist2(isl, a) - dist2(isl, b)).slice(0, 2);
      for (const n of near) {
        for (const gid of Object.keys(GOODS)) {
          const pull = (M[n.id][gid] - M[isl.id][gid]) * PULL + (Math.random() - 0.5) * 0.02;
          M[isl.id][gid] = clamp(M[isl.id][gid] + pull, LO, HI);
        }
      }
    }
  }

  // слух для таверны: самый горячий товар порта, цена искажена ±20%
  getRumor(pid) {
    const gid = Object.keys(GOODS).sort((a, b) => this.mult(pid, b) - this.mult(pid, a))[0];
    const price = Math.round(this.sellPrice(pid, gid) * (0.8 + Math.random() * 0.4));
    return `Говорят, в ${this.portName(pid)} ${GOODS[gid].name.toLowerCase()} уходят по ${price}`;
  }
}

// Панель рынка: открывается из POI «Рынок» (bus 'openMarket')
export class MarketPanel {
  constructor(game, ui, market) {
    this.game = game;
    this.ui = ui;
    this.market = market;
    this.el = $('marketPanel');
    $('mkClose').addEventListener('click', () => this.close());
    bus.on('openMarket', () => this.open());
  }

  open() {
    this.render();
    this.el.classList.remove('hidden');
  }

  close() { this.el.classList.add('hidden'); }

  trade(gid, qty) {
    const r = qty > 0 ? this.market.buy(gid, qty) : this.market.sell(gid, -qty);
    this.ui.toast(r.msg);
    if (r.ok) this.ui.setGold(this.game.gameState.gold);
    this.render();
  }

  render() {
    const m = this.market, gs = this.game.gameState, pid = m.currentPortId;
    $('mkGold').textContent = gs.gold.toLocaleString('ru-RU');
    $('mkHold').textContent = `${m.cargoUsed()}/${m.capacity()}`;
    $('mkRows').innerHTML = Object.entries(GOODS).map(([gid, g]) => {
      const buy = m.buyPrice(pid, gid), sell = m.sellPrice(pid, gid);
      const have = gs.cargo[gid] || 0;
      const btn = q => {
        const bad = q > 0
          ? gs.gold < buy * q || m.cargoUsed() + q > m.capacity()
          : have < -q;
        return `<button class="qtyBtn${q < 0 ? ' sell' : ''}" data-g="${gid}" data-q="${q}" ${bad ? 'disabled' : ''}>${q > 0 ? '+' : '−'}${Math.abs(q)}</button>`;
      };
      return `<div class="syRow">
        <div class="g">${g.glyph}</div>
        <div class="nm">${g.name} <small>в трюме: ${have}</small>
          <div class="eff">купить ${buy} з · продать ${sell} з</div>
        </div>
        <div class="qtyBox">${btn(1)}${btn(10)}${btn(-1)}${btn(-10)}</div>
      </div>`;
    }).join('');
    $('mkRows').querySelectorAll('.qtyBtn[data-g]').forEach(el => {
      el.addEventListener('click', () => this.trade(el.dataset.g, +el.dataset.q));
    });
  }
}
