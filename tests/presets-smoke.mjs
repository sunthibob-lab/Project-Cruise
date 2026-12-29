// Browser test of the handling presets and recovery in the real game page (needs `npm run dev`):
//   - Settings → Gameplay → Handling preset: the row steps Normal → Simulation → Easy, sets the assist toggles,
//     reaches the car and survives a reload
//   - every garage car with every preset, driven with real key presses on the test area's measured straight:
//     a keyboard lane change and a held turn at speed (no spin, the car answers both ways and straightens up when
//     the key is let go), then the uneven road at ~60 km/h (stays upright, holds a straight line)
//   - a car pushed inside a city building is freed automatically, and R on open road leaves the car where it is
// Screenshots go to tests/tmp/presets-*.png. Headless Chromium uses software rendering: behaviour only, not frame rate.
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|GPU stall|ReadPixels/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const car = () => page.evaluate(() => {
  const g = window.__cruise, v = g.vehicle, q = v.quaternion;
  const f = { x: -2 * (q.x * q.z + q.w * q.y), z: -(1 - 2 * (q.x ** 2 + q.y ** 2)) };
  return { x: v.position.x, y: v.position.z !== undefined ? v.position.y : 0, z: v.position.z, kmh: v.kmh, yaw: Math.atan2(-f.x, -f.z), yawRate: v.body.angvel().y, slip: Math.abs(v.bodySlipAngle), up: 1 - 2 * (q.x ** 2 + q.z ** 2), handling: v.handlingId, id: v.cfg.id };
});
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.click('#btn-start');
await page.waitForTimeout(1000);

// ---- 1. Settings: the handling preset row ----
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
await page.evaluate(() => window.__cruise.menu.openSettings?.() ?? document.querySelector('#btn-settings')?.click());
await page.waitForTimeout(400);
const rowSel = '#settings .set-row.choice:has-text("Handling preset")';
const read = () => page.evaluate((sel) => {
  const g = window.__cruise, row = document.querySelector('#settings .set-row.choice');
  const all = [...document.querySelectorAll('#settings .set-row.choice')].find((r) => r.textContent.includes('Handling preset'));
  return { shown: all?.querySelector('b')?.textContent, setting: g.settings.get('handling'), car: g.vehicle.handlingId, tcs: g.vehicle.assists.tcs, steering: g.vehicle.assists.steering, abs: g.vehicle.assists.abs };
}, rowSel);
const r0 = await read();
await page.click(`${rowSel} .stp-next`); await page.waitForTimeout(200);
const r1 = await read();
await page.screenshot({ path: `${out}/presets-settings.png` });
await page.click(`${rowSel} .stp-next`); await page.waitForTimeout(200);
const r2 = await read();
check('Settings → Handling preset starts on Easy (the default) and steps to Normal, then Simulation (traction and countersteer assists off)',
  r0.shown === 'Easy' && r0.car === 'easy' && r0.tcs && r0.steering && r1.shown === 'Normal' && r1.car === 'normal' && r1.tcs && r1.steering && r2.shown === 'Simulation' && r2.car === 'simulation' && !r2.tcs && !r2.steering && r2.abs,
  JSON.stringify([r0, r1, r2].map((r) => `${r.shown}/${r.car}/tcs:${r.tcs}/cs:${r.steering}`)));
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
const kept = await page.evaluate(() => [window.__cruise.settings.get('handling'), window.__cruise.vehicle.handlingId]);
check('the chosen preset is saved and applied after a reload', kept[0] === 'simulation' && kept[1] === 'simulation', kept.join('/'));
// Settings saved before Easy became the default (handling 'normal', no revision) move to Easy once; a later Normal choice is kept.
await page.evaluate(() => localStorage.setItem('project-cruise-settings-v1', JSON.stringify({ handling: 'normal', tcs: true, abs: true, steeringAssist: true })));
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
const migrated = await page.evaluate(() => [window.__cruise.settings.get('handling'), window.__cruise.vehicle.handlingId]);
await page.evaluate(() => window.__cruise.settings.set('handling', 'normal'));
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
const chosen = await page.evaluate(() => window.__cruise.settings.get('handling'));
check('old saved settings move to Easy once; choosing Normal afterwards is kept', migrated[0] === 'easy' && migrated[1] === 'easy' && chosen === 'normal', `${migrated.join('/')} then ${chosen}`);
await page.click('#btn-start');
await page.waitForTimeout(800);

// ---- 2. every car x every preset, real keys on the measured straight, then the uneven road ----
// A small window: this part checks how the cars drive, not the picture, and software rendering of the full-size
// frame is so slow that the physics falls far behind the keys.
await page.setViewportSize({ width: 480, height: 270 });
await page.keyboard.press('KeyT');
await page.waitForTimeout(1200);
const hold = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };
const results = {};
const cars = await page.evaluate(() => window.__cruise.garageCars?.map((c) => c.id) ?? ['starter', 'street', 'muscle', 'super', 'suv'])
  .then((ids) => (process.env.CARS ? ids.filter((id) => process.env.CARS.split(',').includes(id)) : ids)); // CARS=a,b: run a part (parts can run side by side)
for (const id of cars) for (const preset of ['easy', 'normal', 'simulation']) {
  await page.evaluate(([id, preset]) => {
    const g = window.__cruise;
    if (g.vehicle.cfg.id !== id) g.setPlayerCar(id);
    g.settings.setMany({ handling: preset, abs: true, tcs: preset !== 'simulation', steeringAssist: preset !== 'simulation' });
    g.goToZone('straight');
  }, [id, preset]);
  await page.waitForTimeout(700);
  const s0 = await car();
  // accelerate to ~80 km/h (W held), then lane change: A 0.3 s, D 0.3 s, then a held right turn of 0.7 s
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__cruise.vehicle.kmh > 78, null, { timeout: 120000, polling: 30 }).catch(() => {});
  await page.keyboard.up('KeyW');
  const kmh = (await car()).kmh;
  let maxSlip = 0, minUp = 1, yawL = 0, yawR = 0;
  const sample = async () => { const c = await car(); maxSlip = Math.max(maxSlip, c.slip); minUp = Math.min(minUp, c.up); return c; };
  await page.keyboard.down('KeyA');
  for (let i = 0; i < 5; i++) { await page.waitForTimeout(60); yawL = Math.max(yawL, (await sample()).yawRate); }
  await page.keyboard.up('KeyA');
  await page.keyboard.down('KeyD');
  for (let i = 0; i < 16; i++) { await page.waitForTimeout(60); yawR = Math.min(yawR, (await sample()).yawRate); }
  await page.keyboard.up('KeyD');
  for (let i = 0; i < 20; i++) { await page.waitForTimeout(60); await sample(); }
  const settled = Math.abs((await car()).yawRate);
  await hold('KeyS', 2500);
  results[`${preset}:${id}`] = { kmh: Math.round(kmh), slipDeg: +(maxSlip * 57.3).toFixed(1), yawL: +yawL.toFixed(2), yawR: +yawR.toFixed(2), settled: +settled.toFixed(2), up: +minUp.toFixed(2) };
  // uneven road at ~60 km/h, keys only (W held, no steering)
  await page.evaluate(() => window.__cruise.goToZone('rough'));
  await page.waitForTimeout(700);
  const r0 = await car();
  let up = 1, off = 0;
  await page.keyboard.down('KeyW');
  const t0 = Date.now(), s0r = await page.evaluate(() => window.__cruise.simTime || 0);
  // limit by simulated time (the physics lags the wall clock on a slow software-rendered page), with a wall-clock cap
  while (Date.now() - t0 < 600000 && (await page.evaluate(() => window.__cruise.simTime || 0)) - s0r < 75) {
    const c = await car();
    up = Math.min(up, c.up); off = Math.max(off, Math.abs(c.x - r0.x));
    if (c.kmh > 62) await page.keyboard.up('KeyW'); else if (c.kmh < 55) await page.keyboard.down('KeyW');
    if (r0.z - c.z > 330) break;
    await page.waitForTimeout(50);
  }
  await page.keyboard.up('KeyW');
  if (preset === 'normal' && id === 'suv') await page.screenshot({ path: `${out}/presets-rough.png` });
  await hold('KeyS', 2000);
  results[`${preset}:${id}`].rough = { up: +up.toFixed(3), offM: +off.toFixed(2), dist: Math.round(r0.z - (await car()).z) };
  console.log(`${preset}:${id}`.padEnd(18), JSON.stringify(results[`${preset}:${id}`])); // as it goes: a run that is cut short still shows how far it got
}
const R = Object.values(results);
check('every car x preset reaches ~80 km/h on the keys', R.every((r) => r.kmh >= 70), R.map((r) => r.kmh).join(' '));
check('keyboard lane change and held turn at speed: the car answers A and D both ways and never spins (slip < 12 deg), upright', R.every((r) => r.yawL > 0.05 && r.yawR < -0.05 && r.slipDeg < 12 && r.up > 0.95), R.map((r) => r.slipDeg).join(' '));
check('letting go of the key: the car straightens up within 1.2 s (yaw < 6 deg/s)', R.every((r) => r.settled < 0.1), R.map((r) => r.settled).join(' '));
check('uneven road at ~60 km/h on the keys, all 330 m incl. the crests: upright, runs straight (< 1.5 m drift with no steering)', R.every((r) => r.rough.up > 0.97 && r.rough.offM < 1.5 && r.rough.dist > 320), R.map((r) => `${r.rough.offM}`).join(' '));

// ---- 3. recovery in the city ----
await page.setViewportSize({ width: 1280, height: 720 });
await page.keyboard.press('KeyT');
await page.waitForTimeout(1500);
const freed = await page.evaluate(async () => {
  const g = window.__cruise, v = g.vehicle;
  // put the car inside the nearest building block (as if a crash had pushed it in)
  const b = g.physics.obstacles.filter((o) => o.top > 5 && o.hx > 10).sort((a, b2) => Math.hypot(a.x - v.position.x, a.z - v.position.z) - Math.hypot(b2.x - v.position.x, b2.z - v.position.z))[0];
  v.body.setTranslation({ x: b.x + 3, y: 1.0, z: b.z + 2 }, true);
  v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  const t1 = (g.simTime || 0) + 2.5; // 2.5 s of simulated time
  while ((g.simTime || 0) < t1) await new Promise((r) => setTimeout(r, 50));
  const p = v.position;
  return { inside: Math.abs(p.x - b.x) < b.hx && Math.abs(p.z - b.z) < b.hz, pen: v.scenePenetration(), toast: document.querySelector('#toast')?.textContent || '' };
});
check('a car pushed inside a building is freed automatically onto clear ground', !freed.inside && freed.pen < 0.05, JSON.stringify(freed));
await page.screenshot({ path: `${out}/presets-freed.png` });
const before = await car();
await page.keyboard.press('KeyR');
await page.waitForTimeout(600);
const after = await car();
check('R on open ground puts the car back on its wheels where it is', Math.hypot(after.x - before.x, after.z - before.z) < 1, `${Math.hypot(after.x - before.x, after.z - before.z).toFixed(2)} m`);
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll preset browser checks passed');
process.exit(failures ? 1 : 0);
