// upgrades.js — дерево апгрейдов верфи: ответ на «зачем золото».
// 5 веток, цены растут по тирам. Данные отделены от логики: ветка = запись.

export const BRANCHES = {
  hull:    { name: 'Корпус',  glyph: '◆', desc: '+25 к прочности',
             flavor: 'дубовые пояса, клинкерная обшивка',
             tiers: [500, 1200, 2500, 4500] },
  sails:   { name: 'Паруса',  glyph: '▲', desc: '+8% к ходу',
             flavor: 'гоночный крой, новые шкоты',
             tiers: [400, 1000, 2200, 4000] },
  cannons: { name: 'Орудия',  glyph: '●', desc: '+8% урон, −8% перезарядка',
             flavor: 'кулеврины вместо фальконетов',
             tiers: [600, 1400, 2800, 5000] },
  hold:    { name: 'Трюм',    glyph: '⚖', desc: '+20% к добыче золота',
             flavor: 'переборки под провиант и сундуки',
             tiers: [450, 1100, 2400] },
  cabins:  { name: 'Каюты',   glyph: '♥', desc: '−10% урона команде, +1 сила в абордаже',
             flavor: 'койки, ром, докторский саквояж',
             tiers: [350, 900, 2000, 3800] },
};

export function maxTier(id) { return BRANCHES[id].tiers.length; }
export function nextCost(id, level) {
  const tiers = BRANCHES[id].tiers;
  return level >= tiers.length ? null : tiers[level];
}

// применить уровни к кораблю игрока (вызывается при загрузке и после покупки)
export function applyUpgrades(player, levels) {
  const l = id => levels[id] || 0;
  player.maxHull = 100 + 25 * l('hull');
  player.speedMul = 1 + 0.08 * l('sails');
  player.dmgMul = 1 + 0.08 * l('cannons');
  player.reloadMul = Math.max(0.6, 1 - 0.08 * l('cannons'));
  player.lootMul = 1 + 0.20 * l('hold');
  player.crewArmor = Math.max(0.5, 1 - 0.10 * l('cabins'));
  player.boardingBonus = l('cabins');
  player.hull = Math.min(player.hull, player.maxHull);
}
