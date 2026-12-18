// Browser test of the driving course in the real game page (needs `npm run dev`): the test-area zone picker
// (keyboard, mouse and controller), every zone's start position and scenery, a real keyboard U-turn in the
// 12 m street with the live turning-circle readout, a controller-driven slalom run, and the steering settings
// (sensitivity + self-centring) reaching the car and surviving a reload. Screenshots go to tests/tmp/course-*.png.
// Headless Chromium draws with software rendering, so this checks behaviour, not frame rate.
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => {
  window.__padState = null;
  navigator.getGamepads = () => {
    const s = window.__padState;
    if (!s) return [null, null, null, null];
    const buttons = Array.from({ length: 17 }, (_, i) => {
      const v = s.buttons?.[i];
      const value = typeof v === 'number' ? v : v ? 1 : 0;
      return { pressed: value > 0.5, touched: value > 0, value };
    });
    return [{ id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: s.axes || [0, 0, 0, 0], buttons }];
  };
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|GPU stall|ReadPixels/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const pad = (state) => page.evaluate((s) => { window.__padState = s; }, state);
const tapPad = async (button) => { await pad({ buttons: { [button]: true } }); await page.waitForTimeout(200); await pad({ buttons: {} }); await page.waitForTimeout(200); };
const state = () => page.evaluate(() => {
  const g = window.__cruise, v = g.vehicle;
  const f = { x: -2 * (v.quaternion.x * v.quaternion.z + v.quaternion.w * v.quaternion.y), z: -(1 - 2 * (v.quaternion.x ** 2 + v.quaternion.y ** 2)) };
  return { x: v.position.x, z: v.position.z, y: v.position.y, kmh: v.kmh, yaw: Math.atan2(-f.x, -f.z), menu: g.menu.current, active: g.menu.active, inLab: g.inTestArea };
});

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.click('#btn-start');
await page.waitForTimeout(1200);
await page.keyboard.press('KeyT');
await page.waitForTimeout(1200);

// ---- zone picker: M opens it, it lists the six zones ----
await page.keyboard.press('KeyM');
await page.waitForTimeout(400);
const picker = await page.evaluate(() => ({ cur: window.__cruise.menu.current, ids: [...document.querySelectorAll('#dialog .menu-list button, #dialog button')].map((b) => b.id).filter((i) => i.startsWith('btn-zone-')), title: document.querySelector('#dialog h2, #dialog .dlg-title')?.textContent }));
check('M in the test area opens the zone picker with all seven zones', picker.cur === 'dialog' && picker.ids.length === 7, JSON.stringify(picker));

// ---- every zone by mouse: the car is placed at its start, on its wheels, and the dialog closes ----
const zones = await page.evaluate(() => window.__cruise.provingGround.zones());
for (const z of zones) {
  const open = await page.evaluate(() => window.__cruise.menu.current);
  if (open !== 'dialog') { await page.keyboard.press('KeyM'); await page.waitForTimeout(350); }
  await page.click(`#btn-zone-${z.id}`);
  await page.waitForTimeout(900);
  const s = await state();
  const ok = Math.hypot(s.x - z.x, s.z - z.z) < 1.5 && !s.active && s.y > 0.2 && s.y < 1.3;
  check(`zone "${z.name}": car starts there, picker closed`, ok, `d=${Math.hypot(s.x - z.x, s.z - z.z).toFixed(2)} y=${s.y.toFixed(2)}`);
  await page.screenshot({ path: `${out}/course-${z.id}.png` });
}

// ---- keyboard: U-turn in the 12 m street with W + A held (real key events) ----
await page.keyboard.press('KeyM'); await page.waitForTimeout(350);
await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); // focus moves to "U-turn street"
const focused = await page.evaluate(() => document.activeElement?.id);
await page.keyboard.press('Enter');
await page.waitForTimeout(900);
check('zone picker works from the keyboard (arrows + Enter)', focused === 'btn-zone-uturn' && !(await state()).active, focused);
{
  const U = await page.evaluate(() => window.__cruise.provingGround.course.uturn);
  const s0 = await state();
  await page.keyboard.down('KeyW');
  await page.waitForFunction((z) => window.__cruise.vehicle.position.z < z - 3, s0.z, { timeout: 30000, polling: 50 });
  await page.keyboard.down('KeyA');
  let turned = 0, prev = s0.yaw, minX = Infinity, maxX = -Infinity, t0 = Date.now(), kerb = false;
  while (turned < Math.PI * 0.95 && Date.now() - t0 < 60000) {
    const r = await page.evaluate(() => {
      const v = window.__cruise.vehicle;
      const f = { x: -2 * (v.quaternion.x * v.quaternion.z + v.quaternion.w * v.quaternion.y), z: -(1 - 2 * (v.quaternion.x ** 2 + v.quaternion.y ** 2)) };
      return { x: v.position.x, yaw: Math.atan2(-f.x, -f.z), kmh: v.kmh, kerb: v.wheels.some((w) => w.contact && w.contactPoint.y > 0.08) };
    });
    let d = r.yaw - prev; d = Math.atan2(Math.sin(d), Math.cos(d)); turned += Math.abs(d); prev = r.yaw;
    minX = Math.min(minX, r.x); maxX = Math.max(maxX, r.x); kerb ||= r.kerb;
    // keep it at a parking-lot pace, like a person would: lift off above ~12 km/h
    if (r.kmh > 12) await page.keyboard.up('KeyW'); else if (r.kmh < 8) await page.keyboard.down('KeyW');
    await page.waitForTimeout(60);
  }
  await page.keyboard.up('KeyW'); await page.keyboard.up('KeyA');
  const readout = await page.evaluate(() => document.querySelector('#lab')?.textContent || '');
  const m = readout.match(/tightest\s+([\d.]+)\s*m/);
  check('keyboard U-turn in the 12 m street: turns round in one go without touching a kerb', turned >= Math.PI * 0.95 && !kerb && minX > U.x0 && maxX < U.x1, `turned ${(turned * 57.3).toFixed(0)} deg, centre x ${minX.toFixed(1)}..${maxX.toFixed(1)} (street ${U.x0}..${U.x1})`);
  check('test-area readout shows the turning circle (9.5-12 m)', !!m && +m[1] >= 9.5 && +m[1] <= 12.2, m ? `${m[1]} m` : readout.slice(0, 160));
  await page.screenshot({ path: `${out}/course-uturn-done.png` });
  await page.keyboard.down('KeyS'); await page.waitForTimeout(1500); await page.keyboard.up('KeyS');
}

// ---- controller: D-pad down opens the picker, D-pad + A picks the slalom, the stick steers ----
await page.evaluate(() => { window.__cruise.input.usingGamepad = true; });
await tapPad(13);
const viaPad = await page.evaluate(() => window.__cruise.menu.current);
await tapPad(13); await tapPad(13); await tapPad(13); // straight -> parking -> U-turn -> slalom
const padFocus = await page.evaluate(() => document.activeElement?.id);
await tapPad(0);
await page.waitForTimeout(900);
const sl = await state();
const slz = zones.find((z) => z.id === 'slalom');
check('controller: D-pad opens the zone picker and A picks a zone', viaPad === 'dialog' && padFocus === 'btn-zone-slalom' && Math.hypot(sl.x - slz.x, sl.z - slz.z) < 1.5, `${viaPad} ${padFocus}`);
{
  // drive into the slalom with RT and weave with the left stick; the car should respond both ways, smoothly
  await pad({ buttons: { 7: 0.55 }, axes: [0, 0, 0, 0] });
  await page.waitForFunction(() => window.__cruise.vehicle.kmh > 20, null, { timeout: 40000, polling: 100 });
  const yawRates = [];
  for (const [ax, ms] of [[0.6, 900], [-0.6, 1400], [0.6, 1400], [0, 900]]) {
    await pad({ buttons: { 7: 0.45 }, axes: [ax, 0, 0, 0] });
    await page.waitForTimeout(ms);
    yawRates.push(await page.evaluate(() => window.__cruise.vehicle.body.angvel().y));
  }
  const slip = await page.evaluate(() => Math.abs(window.__cruise.vehicle.rearSlipAngle) * 57.3);
  await pad({ buttons: { 6: 1 }, axes: [0, 0, 0, 0] });
  await page.waitForTimeout(1500);
  await pad(null);
  check('controller stick steers both ways (yaw follows the stick) without the rear sliding', yawRates[0] < -0.05 && yawRates[1] > 0.05 && yawRates[2] < -0.05 && Math.abs(yawRates[3]) < Math.abs(yawRates[2]) && slip < 6, `${yawRates.map((y) => y.toFixed(2)).join(' ')}, rear ${slip.toFixed(1)} deg`);
}

// ---- steering settings: both sliders reach the car, and are saved ----
await page.keyboard.press('Escape'); await page.waitForTimeout(300);
await page.evaluate(() => window.__cruise.menu.openSettings?.() ?? document.querySelector('#btn-settings')?.click());
await page.waitForTimeout(400);
const set = async (k, v) => page.evaluate(([k, v]) => { const i = document.querySelector(`#settings input[data-setting="${k}"]`); if (!i) return false; i.value = v; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); return true; }, [k, v]);
const had = [await set('steerSensitivity', 1.6), await set('steerCentering', 1.4)];
const applied = await page.evaluate(() => [window.__cruise.vehicle.input.steerRate, window.__cruise.vehicle.input.steerReturn]);
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
const saved = await page.evaluate(() => [window.__cruise.vehicle.input.steerRate, window.__cruise.vehicle.input.steerReturn]);
check('Settings: steering sensitivity and self-centring sliders exist, reach the car and are saved', had.every(Boolean) && Math.abs(applied[0] - 1.6) < 0.01 && Math.abs(applied[1] - 1.4) < 0.01 && Math.abs(saved[0] - 1.6) < 0.01 && Math.abs(saved[1] - 1.4) < 0.01, JSON.stringify({ had, applied, saved }));

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll course browser checks passed');
process.exit(failures ? 1 : 0);
