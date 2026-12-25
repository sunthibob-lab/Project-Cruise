// Detailed car models (browser): every car builds its body, glass, interior, lights and wheels within the
// polygon budget; brake, reverse and turn-signal lamps light up; the wheels spin and steer with the physics;
// the steering wheel turns; the cockpit camera sits inside the cabin under the roof. Requires `npm run dev`.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const outDir = process.env.OUT || 'tests/tmp';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.click('#btn-start');
await page.waitForTimeout(1500);

const ids = await page.evaluate(() => window.__cruise.garageCars.map((c) => c.id));
const stats = {};
for (const id of ids) {
  const buildMs = await page.evaluate((id) => { const t0 = performance.now(); window.__cruise.setPlayerCar(id); return performance.now() - t0; }, id);
  await page.waitForTimeout(400);
  const s = await page.evaluate(() => {
    const g = window.__cruise, cv = g.carVisual, v = g.vehicle;
    const t0 = performance.now();
    const p = cv.parts;
    const out = {
      tris: cv.triangleCount, heads: p.heads.length, tails: p.tails.length, mirrors: p.mirrors.length, details: p.details.length,
      indicators: cv.indicators.length, glass: !!cv.cabin.isMesh, interior: cv.interior.children.length,
      eyeBelowRoof: cv.dims.roofY - cv.driverEye.y, wheels: cv.wheelPivots.length,
    };
    // lights: brake, reverse, signals
    const tail0 = cv.tailMat.emissiveIntensity;
    v.brake = 1; cv.update(1, 1 / 60);
    out.brakeOn = cv.tailMat.emissiveIntensity > tail0 * 2 && cv.brakeMat.emissiveIntensity > 1;
    v.brake = 0; cv.update(1, 1 / 60);
    out.brakeOff = cv.brakeMat.emissiveIntensity === 0;
    const gear = v.drivetrain.gear; v.drivetrain.gear = -1; cv.update(1, 1 / 60);
    out.reverseOn = cv.reverseMat.emissiveIntensity > 1;
    v.drivetrain.gear = gear;
    v.indicatorLit = { L: true, R: false }; cv.updateIndicators(1 / 60);
    out.leftSignal = cv.indicatorMats.L.emissiveIntensity > 1 && cv.indicatorMats.R.emissiveIntensity === 0;
    v.indicatorLit = { L: true, R: true }; cv.updateIndicators(1 / 60);
    out.hazard = cv.indicatorMats.L.emissiveIntensity > 1 && cv.indicatorMats.R.emissiveIntensity > 1;
    v.indicatorLit = { L: false, R: false }; cv.updateIndicators(1 / 60);
    // indicators on both sides (front/rear lamps + mirror repeaters)
    out.sigSides = { L: cv.indicators.filter((m) => m.material === cv.indicatorMats.L).length, R: cv.indicators.filter((m) => m.material === cv.indicatorMats.R).length };
    out.buildMs = performance.now() - t0;
    return out;
  });
  s.swapMs = buildMs;
  stats[id] = s;
  check(`${id}: built detailed, within the polygon budget (80k-160k triangles)`, s.tris > 80000 && s.tris < 160000, `${s.tris} triangles`);
  check(`${id}: lamps, mirrors, glass and interior present`, s.heads >= 2 && s.tails >= 2 && s.mirrors >= 6 && s.glass && s.interior >= 8 && s.wheels === 4,
    `heads ${s.heads} tails ${s.tails} mirror parts ${s.mirrors} interior ${s.interior}`);
  check(`${id}: brake lights brighten when braking, reverse lights in reverse`, s.brakeOn && s.brakeOff && s.reverseOn);
  check(`${id}: turn signals and hazards on both sides (front, rear, mirrors)`, s.leftSignal && s.hazard && s.sigSides.L >= 3 && s.sigSides.R >= 3, JSON.stringify(s.sigSides));
  check(`${id}: cockpit eye under the roof`, s.eyeBelowRoof > 0.08 && s.eyeBelowRoof < 0.3, `${s.eyeBelowRoof.toFixed(2)} m`);
}

// Wheels spin and steer with the physics, the steering wheel follows the steering, signals blink and cancel.
await page.evaluate(() => window.__cruise.setPlayerCar('starter'));
await page.waitForTimeout(400);
await page.keyboard.down('KeyW');
await page.waitForTimeout(2500);
await page.keyboard.down('KeyA');
await page.keyboard.press('KeyZ');
await page.waitForTimeout(900);
const m = await page.evaluate(() => {
  const g = window.__cruise, cv = g.carVisual;
  const fl = cv.wheelPivots[0];
  return { spin: Math.abs(fl.spin.rotation.x), steer: fl.pivot.rotation.y, wheel: cv.steeringWheel.rotation.z, signal: g.signals.state, kmh: g.vehicle.kmh, hudL: document.querySelector('#gauge') ? 1 : 0 };
});
check('wheels spin and the front wheels steer with the physics', m.spin > 0.5 && m.steer > 0.05, `spin ${m.spin.toFixed(2)} rad, steer ${m.steer.toFixed(3)} rad at ${m.kmh.toFixed(0)} km/h`);
check('steering wheel turns with the steering', m.wheel > 0.2, `${m.wheel.toFixed(2)} rad`);
check('Z switches the left turn signal on', m.signal === -1);
// blink: sample the lamp over ~1.5 s
const blink = [];
for (let i = 0; i < 12; i++) {
  blink.push(await page.evaluate(() => window.__cruise.carVisual.indicatorMats.L.emissiveIntensity > 0));
  await page.waitForTimeout(120);
}
check('left signal blinks', blink.includes(true) && blink.includes(false), blink.map((b) => (b ? 1 : 0)).join(''));
await page.keyboard.up('KeyA');
await page.waitForTimeout(2000);
const cancelled = await page.evaluate(() => window.__cruise.signals.state);
check('signal cancels itself after the turn', cancelled === 0, `state ${cancelled}`);
await page.keyboard.press('KeyV');
await page.waitForTimeout(300);
check('V switches the hazard lights on', (await page.evaluate(() => window.__cruise.signals.state)) === 2);
await page.keyboard.press('KeyV');
await page.keyboard.up('KeyW');
await page.screenshot({ path: `${outDir}/car-models-drive.png` });
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log('triangles', JSON.stringify(Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, v.tris]))));
console.log('car swap incl. model build, ms (software GL machine)', JSON.stringify(Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, Math.round(v.swapMs)]))));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll car model checks passed');
process.exit(failures ? 1 : 0);
