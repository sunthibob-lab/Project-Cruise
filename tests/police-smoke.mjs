// Browser test of the police in the real game page (needs `npm run dev`), driven with the keyboard:
// speeding past a patrol gets noticed, the HUD shows stars and whether they see you, more units arrive,
// the minimap shows the view cones, and hiding from them ends the chase. Screenshots go to tests/tmp.
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const outDir = process.env.OUT || 'tests/tmp';
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
// Waits for a condition for at most `simSeconds` of game time (software rendering is slower than real time).
const waitSim = async (fn, simSeconds) => {
  const t0 = await page.evaluate(() => window.__cruise.simTime || 0);
  await page.waitForFunction(([src, t, lim]) => window.__cruise.simTime > t + lim || new Function(`return (${src})()`)(), [fn.toString(), t0, simSeconds], { timeout: 400000, polling: 200 });
};
const state = () => page.evaluate(() => {
  const g = window.__cruise, P = g.traffic.pursuit;
  return {
    active: P.active, reason: P.reason, stars: P.stars, units: P.cars.size, seen: P.seen, outcome: P.outcome, extras: g.traffic.extras,
    panel: document.querySelector('#pursuit').classList.contains('show'), lit: document.querySelectorAll('#pursuit .p-stars i.on').length,
    sight: document.querySelector('#pursuit .p-sight').textContent, unitText: document.querySelector('.p-units').textContent,
    banner: document.querySelector('#pursuit-banner').textContent, speed: +(g.vehicle.speed * 3.6).toFixed(0),
  };
});
await page.goto(process.env.URL || 'http://localhost:5173/');
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.click('#btn-start');
await page.waitForTimeout(500);

// A patrol comes the other way up the avenue; the player does 130+ km/h with W held down.
await page.evaluate(() => {
  const g = window.__cruise, t = g.traffic, L = g.city.roadLines, v = g.vehicle;
  for (const c of [...t.cars]) if (c.style === 'police') t.removeCar(c);
  v.reset(v.position.clone().set(L[3] + 4, 0.8, L[7] + 60), 0);
  v.body.setLinvel({ x: 0, y: 0, z: -37 }, true);
  t.spawnAt({ start: { axis: 'z', r: 3, dir: 1, lane: 0, pos: L[4] + 30 }, x: L[3] - 2, z: L[4] + 30, yaw: Math.PI }, 'police', 'normal');
});
await page.keyboard.down('w');
await waitSim(() => window.__cruise.traffic.pursuit.active, 9);
let s = await state();
check('speeding past a patrol is noticed', s.active && /speeding|red light/.test(s.reason), JSON.stringify({ reason: s.reason, speed: s.speed }));
await page.keyboard.up('w');
await page.keyboard.down('s');
await waitSim(() => window.__cruise.vehicle.speed < 8, 8);
await page.keyboard.up('s');
await waitSim(() => window.__cruise.traffic.pursuit.cars.size >= 4, 8);
s = await state();
check('HUD: panel with lit stars and the unit count', s.panel && s.lit === s.stars && s.stars >= 1 && s.unitText.startsWith(String(s.units)), JSON.stringify(s));
check('more units arrive within seconds', s.units >= 4 && s.extras >= 1, `${s.units} units, ${s.extras} sent in`);
const blips = await page.evaluate(() => window.__cruise.traffic.police.blips());
check('minimap gets every unit with its view cone', blips.length >= 2 && blips.every((b) => b.range > 90 && b.half > 0.5 && Number.isFinite(b.fx)), `${blips.length} cones`);
await page.screenshot({ path: `${outDir}/police-1-chase.png` });

// Ramping up: at four stars many more come.
await page.evaluate(() => { const P = window.__cruise.traffic.pursuit; P.heat = Math.max(P.heat, 4); window.__keep = setInterval(() => { P.busted = 0; }, 30); });
await waitSim(() => window.__cruise.traffic.pursuit.cars.size >= 8 && document.querySelectorAll('#pursuit .p-stars i.on').length >= 4, 14);
s = await state();
check('four stars: eight or more units', s.stars >= 4 && s.lit >= 4 && s.units >= 8, JSON.stringify({ stars: s.stars, units: s.units }));
await page.screenshot({ path: `${outDir}/police-2-four-stars.png` });

// Out of sight: hidden at the far end of the city.
await page.evaluate(() => {
  const g = window.__cruise, L = g.city.roadLines, v = g.vehicle;
  clearInterval(window.__keep);
  for (const c of [...g.traffic.cars]) if (c.style === 'police' && !c.pursuit) g.traffic.removeCar(c);
  g.traffic.pursuit.heat = 1; g.traffic.pursuit.stars = 1;
  v.reset(v.position.clone().set(L[9] + 6, 0.8, L[1] + 40), 0);
});
await waitSim(() => /OUT OF SIGHT/.test(document.querySelector('#pursuit .p-sight').textContent), 4);
s = await state();
check('HUD says when nobody sees you', /OUT OF SIGHT/.test(s.sight) && !s.seen, s.sight);
await waitSim(() => !window.__cruise.traffic.pursuit.active, 25);
await page.waitForTimeout(400);
s = await state();
check('staying hidden: escaped, with the banner', s.outcome === 'escaped' && /ESCAPED/i.test(s.banner), JSON.stringify({ outcome: s.outcome, banner: s.banner }));
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failures ? 1 : 0);
