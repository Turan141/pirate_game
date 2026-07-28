// shipyard.js — панель верфи: покупка апгрейдов за золото.
// Открывается из POI «Верфь» в порту (bus 'openShipyard'), покупка → applyUpgrades
// + автосейв. Вся экономика уровней — в upgrades.js.
import { bus } from './core.js';
import { BRANCHES, maxTier, nextCost, applyUpgrades } from './upgrades.js';

const $ = id => document.getElementById(id);

export class ShipyardPanel {
  constructor(game, ui) {
    this.game = game;
    this.ui = ui;
    this.el = $('shipyardPanel');
    $('syClose').addEventListener('click', () => this.close());
    bus.on('openShipyard', () => this.open());
  }

  open() {
    this.render();
    this.el.classList.remove('hidden');
  }

  close() { this.el.classList.add('hidden'); }

  buy(id) {
    const g = this.game;
    const level = g.gameState.levels[id] || 0;
    const cost = nextCost(id, level);
    if (cost === null || g.gameState.gold < cost) return;
    g.gameState.gold -= cost;
    g.gameState.levels[id] = level + 1;
    applyUpgrades(g.player, g.gameState.levels);
    this.ui.setGold(g.gameState.gold);
    this.ui.toast(`${BRANCHES[id].name}: тир ${level + 1}. Старый Хо доволен.`);
    bus.emit('autosave');
    this.render();
  }

  render() {
    const g = this.game;
    $('syGold').textContent = g.gameState.gold.toLocaleString('ru-RU');
    $('syRows').innerHTML = Object.entries(BRANCHES).map(([id, b]) => {
      const level = g.gameState.levels[id] || 0;
      const cost = nextCost(id, level);
      const pips = Array.from({ length: maxTier(id) },
        (_, i) => i < level ? '<b>●</b>' : '○').join('');
      const btn = cost === null
        ? `<button class="buyBtn maxed" disabled>МАКС</button>`
        : `<button class="buyBtn" data-id="${id}" ${g.gameState.gold < cost ? 'disabled' : ''}>${cost} з.</button>`;
      return `<div class="syRow">
        <div class="g">${b.glyph}</div>
        <div class="nm">${b.name} <small>${b.flavor}</small>
          <div class="eff">${b.desc}</div>
          <div class="pips">${pips}</div>
        </div>
        ${btn}
      </div>`;
    }).join('');
    $('syRows').querySelectorAll('.buyBtn[data-id]').forEach(btn => {
      btn.addEventListener('click', () => this.buy(btn.dataset.id));
    });
  }
}
