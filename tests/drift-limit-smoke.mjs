// Browser test (needs `npm run dev`): drifting in the real game page with real keys, Easy preset, in the handling
// test area. A handbrake drift at 75 km/h holds; the same keys at 150 km/h spin a sports car and roll an SUV; R puts
// the rolled car back on its wheels and it drives off (crashes never disable the player's car).
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const outDir = process.env.OUT || 'tests/tmp';
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const waitSim = async (s) => { const t = await page.evaluate(() => window.__cruise.simTime); await page.waitForFunction((x) => window.__cruise.simTime >= x, t + s, { timeout: 300000, polling: 15 }); };
await page.goto(process.env.URL || 'http://localhost:5173/');
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.click('#btn-start');
await page.waitForTimeout(500);
await page.keyboard.press('KeyT');
await page.waitForTimeout(1200);
// Record the extremes on every physics step (the page renders far fewer frames than that).
await page.evaluate(() => {
  const g = window.__cruise, X = (window.__x = { beta: 0, up: 1 });
  const step = g.physics.step.bind(g.physics);
  g.physics.step = (...a) => {
    const r = step(...a), v = g.vehicle, q = v.body.rotation();
    X.up = Math.min(X.up, 1 - 2 * (q.x * q.x + q.z * q.z));
    if (v.speed > 4) X.beta = Math.max(X.beta, Math.abs(Math.atan2(v.lateralSpeed, v.forwardSpeed)) * 57.3);
    return r;
  };
});
async function drift(id, kmh, shot) {
  await page.evaluate(([id, kmh]) => {
    const g = window.__cruise;
    if (g.vehicle.cfg.id !== id) g.setPlayerCar(id);
    g.goToZone('straight');
    const v = g.vehicle, f = v.position.clone().set(0, 0, -1).applyQuaternion(v.quaternion);
    v.body.setLinvel({ x: f.x * kmh / 3.6, y: 0, z: f.z * kmh / 3.6 }, true);
    for (const w of v.wheels) w.omega = kmh / 3.6 / w.radius;
    v.drivetrain.gear = v.drivetrain.targetGear = kmh > 100 ? 4 : 2;
  }, [id, kmh]);
  await page.keyboard.down('KeyW');
  await waitSim(0.3);
  await page.evaluate(() => { window.__x.beta = 0; window.__x.up = 1; });
  await page.keyboard.down('KeyD');
  await waitSim(0.2);
  await page.keyboard.down('Space');
  await waitSim(0.8);
  await page.keyboard.up('Space');
  await waitSim(shot ? 0.8 : 1.2);
  if (shot) await page.screenshot({ path: `${outDir}/${shot}.png` });
  await waitSim(1.8);
  for (const k of ['KeyD', 'KeyW']) await page.keyboard.up(k);
  return page.evaluate(() => ({ slipDeg: +window.__x.beta.toFixed(0), upright: +window.__x.up.toFixed(2), handling: window.__cruise.vehicle.handlingId, kmh: +window.__cruise.vehicle.kmh.toFixed(0) }));
}
let r = await drift('street', 75, 'drift-tight');
check('75 km/h: the drift is real and holds (20-90 deg, upright)', r.handling === 'easy' && r.slipDeg > 20 && r.slipDeg < 90 && r.upright > 0.9, JSON.stringify(r));
r = await drift('street', 150, 'drift-spin');
check('150 km/h: the same keys spin the sports car', r.slipDeg > 100, JSON.stringify(r));
r = await drift('suv', 150, 'drift-roll');
check('150 km/h: the SUV rolls over', r.upright < 0.3, JSON.stringify(r));
await waitSim(2.5);
await page.keyboard.press('KeyR');
await waitSim(1.2);
await page.keyboard.down('KeyW');
await waitSim(2.5);
await page.keyboard.up('KeyW');
r = await page.evaluate(() => { const v = window.__cruise.vehicle, q = v.body.rotation(); return { up: +(1 - 2 * (q.x * q.x + q.z * q.z)).toFixed(2), kmh: +v.kmh.toFixed(0) }; });
check('R puts it back on its wheels and it drives off', r.up > 0.95 && r.kmh > 15, JSON.stringify(r));
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failures ? 1 : 0);
