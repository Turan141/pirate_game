// autobattle.mjs — прогонщик автобоя: N боёв на класс врага headless,
// собирает метрики из window.__autobattle и сверяет с целевыми рамками (ROADMAP 2.5).
//
//   node tools/autobattle.mjs                          все классы, 10 боёв
//   node tools/autobattle.mjs --classes sloop --battles 3   быстрая итерация
//
// Зависимости: playwright-core (npm i в tools/), системный Chrome (channel: 'chrome').
// Сервер поднимается сам (tools/serve.py), если порт свободен.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : dflt;
};
const CLASSES = opt('classes', 'sloop,brig,galleon').split(',');
const BATTLES = +opt('battles', 10);
const PORT = +opt('port', 8123);
const TIMEOUT_S = +opt('timeout', 1800); // на один прогон
const BOARD = opt('board', 'off');       // off | grind | duel | both
const PARALLEL = +opt('parallel', 4);    // страниц одновременно (SwiftShader тяжёлый)

// целевые рамки (см. цель): TTK с, винрейт, сдача ≥50%
const TARGETS = {
  sloop:   { ttk: [20, 40],  win: [0.8, 1.0] },
  brig:    { ttk: [40, 70],  win: [0.8, 1.0] },
  galleon: { ttk: [60, 100], win: [0.4, 0.7] },
};
const BOARD_TARGETS = {
  sloop:   { win: [0.7, 1.0] },
  brig:    { win: [0.7, 1.0] },
  galleon: { win: [0.4, 0.7] },
};
const CREW_DUR = [60, 150];  // битва команд, сек (среднее)
const DUEL_DUR = [30, 90];   // дуэль, сек (среднее)
// (потери игрока — справочно; в утверждённых метриках цели их нет)
const POLICY_SPREAD = 0.20;  // разброс винрейтов политик
const SURRENDER_MIN = 0.5;
const FIRE_DELAY_MAX = 2.0; // готов к залпу → залп, сек

const BASE = `http://127.0.0.1:${PORT}`;

async function ensureServer() {
  try { await fetch(BASE + '/index.html', { signal: AbortSignal.timeout(1500) }); return null; }
  catch { /* поднимаем свой */ }
  const py = spawn('python', [path.join(ROOT, 'tools', 'serve.py'), String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 20; i++) {
    await sleep(300);
    try { await fetch(BASE + '/index.html', { signal: AbortSignal.timeout(500) }); return py; }
    catch { /* ждём */ }
  }
  throw new Error('serve.py не поднялся');
}

async function runClass(browser, cls, board = 'off') {
  for (let attempt = 1; attempt <= 2; attempt++) { // SwiftShader нестабилен — один ретрай
    const page = await browser.newPage();
    try {
      await page.goto(`${BASE}/?autobattle=1&new=1&enemy=${cls}&battles=${BATTLES}&board=${board}`);
      const deadline = Date.now() + TIMEOUT_S * 1000;
      while (Date.now() < deadline) {
        await sleep(5000);
        const state = await page.evaluate(() =>
          window.__autobattle ? { done: window.__autobattle.done, n: window.__autobattle.results.length } : null);
        if (state?.done) {
          const results = await page.evaluate(() => window.__autobattle.results);
          await page.close();
          return results;
        }
      }
      console.warn(`  [${cls}/${board}] таймаут (попытка ${attempt})`);
    } catch (e) {
      console.warn(`  [${cls}/${board}] падение страницы (попытка ${attempt}): ${e.message.split('\n')[0]}`);
    }
    await page.close().catch(() => {});
  }
  return null;
}

function metrics(cls, rs) {
  const wins = rs.filter(r => r.outcome === 'surrender' || r.outcome === 'kill');
  const surrenders = rs.filter(r => r.outcome === 'surrender').length;
  const ttk = wins.map(r => r.ttk);
  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
  return {
    n: rs.length,
    ttkMean: +mean(ttk).toFixed(1),
    surrenderRate: +(surrenders / rs.length).toFixed(2),
    winRate: +(wins.length / rs.length).toFixed(2),
    maxFireDelay: +rs.reduce((m, r) => Math.max(m, r.maxFireDelay), 0).toFixed(2),
    outcomes: rs.reduce((o, r) => ((o[r.outcome] = (o[r.outcome] || 0) + 1), o), {}),
  };
}

// метрики абордажа по результатам с boarding-статистикой
function boardMetrics(rs) {
  const bs = rs.filter(r => r.boarding);
  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
  const wins = bs.filter(r => r.boarding.result === 'won');
  return {
    n: bs.length,
    winRate: bs.length ? +(wins.length / bs.length).toFixed(2) : NaN,
    crewDurMean: +mean(bs.map(r => r.boarding.crewDur)).toFixed(1),
    duelDurMean: +mean(bs.filter(r => r.boarding.duelDur > 0).map(r => r.boarding.duelDur)).toFixed(1),
    lossMean: +mean(wins.map(r => r.boarding.losses.player)).toFixed(1),
  };
}

function judge(cls, m) {
  const t = TARGETS[cls];
  const fails = [];
  if (!(m.ttkMean >= t.ttk[0] && m.ttkMean <= t.ttk[1])) fails.push(`TTK ${m.ttkMean} вне [${t.ttk}]`);
  if (m.winRate < t.win[0] || m.winRate > t.win[1]) fails.push(`winrate ${m.winRate} вне [${t.win}]`);
  if (m.surrenderRate < SURRENDER_MIN) fails.push(`сдачи ${m.surrenderRate} < ${SURRENDER_MIN}`);
  if (m.maxFireDelay > FIRE_DELAY_MAX) fails.push(`задержка залпа ${m.maxFireDelay} > ${FIRE_DELAY_MAX}`);
  return fails;
}

const server = await ensureServer();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let allPass = true;
const POLICIES = BOARD === 'both' ? ['grind', 'duel'] : BOARD === 'off' ? [] : [BOARD];
try {
  // морской бой: всегда (политика off), абордаж: по политикам.
  // Параллелим с лимитом: 9 headless-страниц разом душат CPU и растягивают бои.
  const jobs = [];
  for (const cls of CLASSES) {
    jobs.push({ cls, board: 'off' });
    for (const pol of POLICIES) jobs.push({ cls, board: pol });
  }
  for (let i = 0; i < jobs.length; i += PARALLEL) {
    await Promise.all(jobs.slice(i, i + PARALLEL).map(async j => { j.rs = await runClass(browser, j.cls, j.board); }));
  }

  for (const cls of CLASSES) {
    const sea = jobs.find(j => j.cls === cls && j.board === 'off');
    if (!sea.rs) { console.log(`\n=== ${cls} (море): НЕТ ДАННЫХ ===`); allPass = false; continue; }
    const m = metrics(cls, sea.rs);
    const fails = judge(cls, m);
    console.log(`\n=== ${cls} / море (${m.n} боёв) ${fails.length ? 'FAIL' : 'PASS'} ===`);
    console.log(`  TTK ср: ${m.ttkMean}с (цель ${TARGETS[cls].ttk.join('–')})  winrate: ${m.winRate} (цель ${TARGETS[cls].win.join('–')})`);
    console.log(`  сдачи: ${m.surrenderRate} (цель ≥${SURRENDER_MIN})  задержка залпа макс: ${m.maxFireDelay}с (цель ≤${FIRE_DELAY_MAX})`);
    console.log(`  исходы: ${JSON.stringify(m.outcomes)}`);
    for (const f of fails) console.log(`  ✗ ${f}`);
    if (fails.length) allPass = false;

    const polWins = {};
    for (const pol of POLICIES) {
      const job = jobs.find(j => j.cls === cls && j.board === pol);
      if (!job.rs) { console.log(`  [${pol}] НЕТ ДАННЫХ`); allPass = false; continue; }
      const bm = boardMetrics(job.rs);
      polWins[pol] = bm.winRate;
      const bf = [];
      const bt = BOARD_TARGETS[cls];
      if (!(bm.winRate >= bt.win[0] && bm.winRate <= bt.win[1])) bf.push(`винрейт ${bm.winRate} вне [${bt.win}]`);
      if (pol === 'grind' && !(bm.crewDurMean >= CREW_DUR[0] && bm.crewDurMean <= CREW_DUR[1])) bf.push(`битва команд ${bm.crewDurMean}с вне [${CREW_DUR}]`);
      if (pol === 'duel' && !(bm.duelDurMean >= DUEL_DUR[0] && bm.duelDurMean <= DUEL_DUR[1])) bf.push(`дуэль ${bm.duelDurMean}с вне [${DUEL_DUR}]`);
      console.log(`  [абордаж/${pol}] (${bm.n}) ${bf.length ? 'FAIL' : 'PASS'}  winrate: ${bm.winRate} (цель ${bt.win.join('–')})  команды: ${bm.crewDurMean}с  дуэль: ${bm.duelDurMean}с  потери(справ): ${bm.lossMean}`);
      for (const f of bf) console.log(`    ✗ ${f}`);
      if (bf.length) allPass = false;
    }
    if (POLICIES.length === 2 && !isNaN(polWins.grind) && !isNaN(polWins.duel)) {
      const spread = Math.abs(polWins.grind - polWins.duel);
      const ok = spread <= POLICY_SPREAD;
      console.log(`  [политики] разброс винрейтов ${spread.toFixed(2)} (цель ≤${POLICY_SPREAD}) ${ok ? 'PASS' : 'FAIL'}`);
      if (!ok) allPass = false;
    }
  }
} finally {
  await browser.close();
  server?.kill();
}
console.log(allPass ? '\nВСЕ МЕТРИКИ В РАМКАХ' : '\nЕСТЬ ВЫХОДЫ ЗА РАМКИ');
process.exit(allPass ? 0 : 1);
