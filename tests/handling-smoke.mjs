// Browser test of the handling features in the real game page (needs `npm run dev`): the test area, tire marks and
// smoke, the camera's reaction to speed and braking, and returning to the city. Screenshots go to tests/tmp.
// The frame rate of a headless browser (software rendering) is NOT representative of a real GPU, so this test
// only checks behaviour, not speed.
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
mkdirSync('tests/tmp', { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const axes = (a) => page.evaluate((a) => { window.__axes = { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: false, analog: false, ...a }; }, a);

// Waits for `s` seconds of simulated time: on a slow software-rendered page the physics runs slower than the wall clock.
const simWait = async (s, maxMs = 120000) => { const t0 = await page.evaluate(() => window.__cruise.simTime || 0); await page.waitForFunction((t) => (window.__cruise.simTime || 0) >= t, t0 + s, { timeout: maxMs, polling: 50 }); };

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.evaluate(() => { try { localStorage.clear(); localStorage.setItem('project-cruise-settings-v1', JSON.stringify({ car: 'muscle' })); } catch {} });
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.click('#btn-start');
await page.waitForTimeout(1500);

// ---- go to the test area with the T key ----
const cityCars = await page.evaluate(() => window.__cruise.traffic.cars.length);
await page.keyboard.press('KeyT');
await page.waitForTimeout(1200);
const lab = await page.evaluate(() => {
  const g = window.__cruise, v = g.vehicle;
  return { inLab: g.inTestArea, z: v.position.z, y: v.position.y, cars: g.traffic.cars.length, panel: document.querySelector('#lab').classList.contains('show'), onTarmac: v.wheels.every((w) => w.contact && w.surface.name === 'asphalt'), cones: g.provingGround.cones.length };
});
check('T takes you to the handling test area (traffic off, readout shown, car on tarmac)', lab.inLab && lab.z > 1000 && lab.cars === 0 && lab.panel && lab.onTarmac && cityCars > 0, JSON.stringify(lab));
check('test area has cones, and the car sits at ride height', lab.cones >= 30 && lab.y > 0.2 && lab.y < 1.2, `${lab.cones} cones, y=${lab.y.toFixed(2)}`);

// ---- script a drive: speed up, handbrake slide, brake ----
await page.evaluate(() => { const g = window.__cruise; window.__axes = { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: false, analog: false }; g.input.poll = () => window.__axes; });
await axes({ throttle: 1 });
const fov0 = await page.evaluate(() => window.__cruise.camera.fov);
await page.waitForFunction(() => window.__cruise.vehicle.kmh > 70, null, { timeout: 60000, polling: 200 });
const fast = await page.evaluate(() => { const g = window.__cruise; return { fov: g.camera.fov, kmh: g.vehicle.kmh, longG: g.cameraRig.longG }; });
check('field of view widens with speed', fast.fov > fov0 + 3, `${fov0.toFixed(1)} -> ${fast.fov.toFixed(1)} deg at ${fast.kmh.toFixed(0)} km/h`);
const segBefore = await page.evaluate(() => window.__cruise.tireFX.stats.segments);
await page.evaluate(() => { window.__peak = 0; const v = window.__cruise.vehicle; clearInterval(window.__pk); window.__pk = setInterval(() => { window.__peak = Math.max(window.__peak, Math.abs(v.bodySlipAngle) * 57.3); }, 30); });
await axes({ throttle: 0.6, steer: 0.6, handbrake: 1 });
await simWait(1.2);
await axes({ throttle: 1, steer: 0.3 });
await simWait(2);
const drift = await page.evaluate(() => { const g = window.__cruise, v = g.vehicle; return { slip: window.__peak, seg: g.tireFX.stats.segments, smoke: g.particles.solid.n, hot: v.wheels[2].heat }; });
check('handbrake + throttle starts a slide (> 8 deg peak) that leaves skid marks and smoke', drift.slip > 8 && drift.seg > segBefore + 10 && drift.smoke > 20, JSON.stringify({ slip: +drift.slip.toFixed(0), marks: drift.seg - segBefore, smoke: drift.smoke }));
await page.screenshot({ path: 'tests/tmp/handling-drift.png' });
await axes({ brake: 1 });
await page.waitForTimeout(1500);
const brk = await page.evaluate(() => { const g = window.__cruise; return { longG: g.cameraRig.longG, kmh: g.vehicle.kmh }; });
check('camera reacts to braking (longitudinal g state goes negative)', brk.longG < -0.2, `longG=${brk.longG.toFixed(2)}`);
await axes({ brake: 1 });
await page.waitForFunction(() => window.__cruise.vehicle.kmh < 1, null, { timeout: 60000, polling: 200 });
await page.waitForTimeout(500);
const lines = await page.evaluate(() => document.querySelector('#lab .lab-lines').innerText);
check('readout reports a measured braking distance', /Brake from \d+ km\/h: [\d.]+ m/.test(lines), lines.split('\n')[1]);
await page.screenshot({ path: 'tests/tmp/handling-stop.png' });

// ---- surfaces: drive onto grass and dirt ----
const surf = await page.evaluate(() => {
  const g = window.__cruise, v = g.vehicle;
  const out = {};
  for (const [name, x, z] of [['dirt', -175, 1380], ['grass', -175, 1310]]) {
    v.reset(new v.position.constructor(x, 0.9, z), 0);
    out[name] = null;
    window.__probe = name;
  }
  return out;
});
for (const [name, x, z] of [['dirt', -175, 1380], ['grass', -175, 1310]]) {
  await page.evaluate(([x, z]) => { const g = window.__cruise, v = g.vehicle; v.reset(new v.position.constructor(x, 0.9, z), 0); }, [x, z]);
  await axes({});
  await page.waitForTimeout(700);
  const s = await page.evaluate(() => window.__cruise.vehicle.wheels.map((w) => w.surface?.name));
  check(`${name} pad has the right surface under all four wheels`, s.every((n) => n === name), s.join(','));
}

// ---- back to the city ----
await axes({});
await page.keyboard.press('KeyT');
await page.waitForTimeout(1500);
const back = await page.evaluate(() => { const g = window.__cruise, v = g.vehicle; return { inLab: g.inTestArea, z: v.position.z, panel: document.querySelector('#lab').classList.contains('show'), target: g.traffic.target }; });
check('T returns to the city and brings the traffic back', !back.inLab && Math.abs(back.z) < 400 && !back.panel && back.target > 0, JSON.stringify(back));
check('no console errors', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
process.exit(failures ? 1 : 0);
