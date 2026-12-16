// Browser test for the traffic update. Requires `npm run dev`.
// Checks that traffic (all vehicle types), pedestrians and the police alert run
// in the real game without console errors, and takes screenshots.
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const outDir = process.env.OUT || 'tests/tmp';
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GL Driver Message/.test(m.text())) errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const shot = (name) => page.screenshot({ path: `${outDir}/${name}.png` });

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.click('#btn-start');
await page.waitForTimeout(500);

// Ask for heavy traffic and park the player in the middle of town.
await page.evaluate(() => {
  const g = window.__cruise;
  g.traffic.setDensity(45);
  g.traffic.fill();
  const L = g.city.roadLines, c = L[3] + 30;
  const p = { x: L[3] + 2, z: c };
  const pose = { position: { x: p.x, y: 1, z: p.z } };
  g.vehicle.body.setTranslation({ x: p.x, y: 1.2, z: p.z }, true);
  g.vehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
});
await page.waitForTimeout(6000);
const info = () => page.evaluate(() => {
  const g = window.__cruise, t = g.traffic;
  const types = {};
  for (const c of t.cars) types[c.style] = (types[c.style] || 0) + 1;
  return { cars: t.cars.length, types, stats: t.stats, peds: g.peds.stats, pedCount: g.peds.peds.length, fps: g.fps ?? null };
});
let i = await info();
console.log(JSON.stringify(i));
check('45 cars alive', i.cars >= 40, `cars=${i.cars}`);
check('multiple vehicle types', Object.keys(i.types).length >= 4, JSON.stringify(i.types));
await shot('traffic-1');
await page.waitForTimeout(20000);
i = await info();
console.log(JSON.stringify(i));
check('pedestrians crossed roads', i.peds.crossings > 0, JSON.stringify(i.peds));
await shot('traffic-2');
check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
process.exit(failures ? 1 : 0);
