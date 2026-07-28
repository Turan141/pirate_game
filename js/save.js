// save.js — сохранения: localStorage + автосейв.
// Мобильный браузер убивает вкладки — сохраняемся на visibilitychange/pagehide,
// по интервалу и на ключевых событиях (покупка, добыча, порт). Формат v1:
// { v, gold, bounty, ammo, levels: {hull,sails,cannons,hold,cabins},
//   cargo: {rum,food,spice}, market: {<portId>: {<goodId>: множитель}} }
// cargo/market появились с рынком — у старых сейвов дефолты в main.js.
// Позиция и HP не сохраняются — загрузка = «очнулся в последнем порту».
import { bus } from './core.js';

const KEY = 'pirate_save_v1';

export const SaveSys = {
  data: null,

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      this.data = raw ? JSON.parse(raw) : null;
    } catch {
      this.data = null; // битый сейв — начинаем чисто, не роняем игру
    }
    return this.data;
  },

  save(state) {
    this.data = state;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* приватный режим */ }
  },

  wipe() { try { localStorage.removeItem(KEY); } catch {} },

  // getState() -> объект состояния; дёргается автосейвами
  initAuto(getState) {
    const doSave = () => this.save(getState());
    addEventListener('visibilitychange', () => { if (document.hidden) doSave(); });
    addEventListener('pagehide', doSave);
    setInterval(doSave, 30000);
    bus.on('autosave', doSave); // явные точки: покупка, добыча, респаун
  },
};
