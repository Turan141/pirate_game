// duelprobe.mjs — быстрый замер винрейта/длительности дуэли или битвы команд бота.
//   node tools/duelprobe.mjs galleon [N]        — N дуэлей (параметры из DUEL_FOES)
//   node tools/duelprobe.mjs galleon [N] --crew — N боёв команд (политика «натиск»)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cls = process.argv[2] || 'galleon';
const N = +(process.argv[3] || 12);
const CREW = process.argv.includes('--crew');
const PORT = 8124;
const BASE = `http://127.0.0.1:${PORT}`;

async function ensureServer() {
  try { await fetch(BASE + '/index.html', { signal: AbortSignal.timeout(1000) }); return null; }
  catch { /* поднимаем */ }
  const py = spawn('python', [path.join(ROOT, 'tools', 'serve.py'), String(PORT)], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 20; i++) {
    await sleep(300);
    try { await fetch(BASE + '/index.html', { signal: AbortSignal.timeout(500) }); return py; } catch {}
  }
  throw new Error('serve.py не поднялся');
}

const server = await ensureServer();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.goto(`${BASE}/?new=1&enemy=${cls}`);
  await page.waitForFunction(() => window.__game, { timeout: 30000 });
  const out = await page.evaluate(async ({ N, CREW }) => {
    const g = window.__game;
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const results = [];
    let lastBm = null;
    for (let i = 0; i < N; i++) {
      g.player.crew = 100; g.player.hull = g.player.maxHull;
      g.enemy.crew = 100; g.enemy.hull = 40;
      g.enemy.surrender();
      g.states.change('boarding', { player: g.player, enemy: g.enemy });
      await wait(300);
      const bm = g.states.current;
      lastBm = bm;
      if (CREW) {
        // битва команд: политика «натиск» каждые 0.7с до конца
        window.__boarding = { result: null };
        const iv = setInterval(() => bm.attackRound(), 700);
        const t0 = performance.now();
        let timedOut = false;
        while (!window.__boarding.result && performance.now() - t0 < 300000) await wait(500);
        timedOut = !window.__boarding.result;
        clearInterval(iv);
        const left = bm.crew.groups.filter(x => x.active).map(x => ({ s: x.side, men: Math.round(x.men), c: x.col, r: x.row }));
        results.push({ r: timedOut ? 'timeout' : (window.__boarding.result === 'won' ? 'win' : 'lose'), dur: window.__boarding.crewDur, left });
      } else {
        const f = bm.constructor.DUEL_FOES[g.enemy.cls.classId];
        await new Promise(res => {
          bm.duelGame.start({
            foeHp: f.hp, foeParry: f.parry, telMul: f.telMul, parryWin: f.win, foeDmg: f.dmg,
            onEnd: r => { results.push({ r, dur: +bm.duelGame.duration.toFixed(1) }); res(); },
          });
          bm.duelGame.botPlay({ reaction: 0.28, errRate: 0.15 });
        });
      }
      g.states.change('sea'); // сброс режима перед следующим боем
      await wait(3200);      // даём отработать отложенному states.change('sea') из main
    }
    return { params: CREW ? null : lastBm.constructor.DUEL_FOES[g.enemy.cls.classId], results };
  }, { N, CREW });
  const wins = out.results.filter(x => x.r === 'win').length;
  const durs = out.results.filter(x => x.dur != null).map(x => x.dur);
  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
  console.log(`${cls}: winrate ${wins}/${out.results.length} = ${(wins / out.results.length).toFixed(2)}`);
  console.log(`длительности: ${durs.join(', ')} (ср. ${mean(durs).toFixed(1)}с)`);
  for (const x of out.results) if (x.r === 'timeout') console.log(`  СТОП-БОЙ, остались: ${JSON.stringify(x.left)}`);
  console.log(`параметры: ${JSON.stringify(out.params)}`);
} finally {
  await browser.close();
  server?.kill();
}
