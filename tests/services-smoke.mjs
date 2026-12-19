// Browser test of the world interactions (needs `npm run dev`): fuel stations refuel the real tank, repair
// shops repair the damage model, the car wash removes dirt (which builds up off-road and shows on the paint),
// parking bays save where the car was left (and it is there after a reload), garages open the garage screen
// and fast-travel between garages. Prompts, cancelling by driving off, keyboard F and controller D-pad up.
// Run: npm run test:services
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp/services';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => {
  window.__padState = null;
  navigator.getGamepads = () => {
    const s = window.__padState;
    if (!s) return [null, null, null, null];
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: !!s.buttons?.[i], touched: !!s.buttons?.[i], value: s.buttons?.[i] ? 1 : 0 }));
    return [{ id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: s.axes || [0, 0, 0, 0], buttons }];
  };
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|GPU stall|ReadPixels/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const G = (fn, arg) => page.evaluate(fn, arg);
const waitFor = async (fn, arg, timeout = 15000) => { try { await page.waitForFunction(fn, arg, { timeout, polling: 100 }); return true; } catch { return false; } };
const prompt = () => G(() => { const e = document.querySelector('#prompt'); return e.classList.contains('show') ? e.innerText.replace(/\s+/g, ' ').trim() : ''; });
const toast = () => G(() => { const e = document.querySelector('#toast'); return e.classList.contains('show') ? e.textContent : ''; });
// Put the car in a place's zone (k-th zone), stopped, nose pointing away from the road.
const park = (id, k = 0, opts = {}) => G(([id, k, opts]) => {
  const g = window.__cruise, pl = g.menu.mapScreen.places.find((q) => q.id === id), z = pl.zones[k];
  const T = g.vehicle.position.clone().set(z.x + (opts.du || 0) * pl.tangent.x, 0.9, z.z + (opts.du || 0) * pl.tangent.z);
  g.vehicle.reset(T, Math.atan2(-pl.normal.x, -pl.normal.z) + (opts.yaw || 0));
  g.cameraRig.initialized = false;
}, [id, k, opts]);
const settle = () => page.waitForTimeout(900);

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.click('#btn-start');
await page.waitForTimeout(500);

// ---- World: every place has a drivable forecourt and solid buildings ----
const world = await G(() => {
  const g = window.__cruise, R = g.physics.RAPIER, w = g.physics.world;
  return g.menu.mapScreen.places.map((p) => {
    const z = p.zones[0];
    const hit = w.castRay(new R.Ray({ x: z.x, y: 5, z: z.z }, { x: 0, y: -1, z: 0 }), 10, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
    const surf = hit ? g.physics.surfaceOf(hit.collider).name : null;
    // A ray from the road towards the back of the forecourt must hit something solid (back wall / building).
    const o = { x: p.x - p.normal.x * 30, y: 0.5, z: p.z - p.normal.z * 30 };
    const back = w.castRay(new R.Ray(o, { x: p.normal.x, y: 0, z: p.normal.z }), 80, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
    return { id: p.id, zones: p.zones.length, surf, groundY: hit ? 5 - hit.timeOfImpact : null, back: back ? back.timeOfImpact : null };
  });
});
for (const p of world) check(`${p.id}: paved zone(s) at road level and a solid back`, p.zones > 0 && p.surf === 'asphalt' && Math.abs(p.groundY - 0.02) < 0.01 && p.back > 30 && p.back < 66, JSON.stringify(p));

// ---- Fuel ----
await G(() => window.__cruise.vehicle.fuel.set(0.3));
await park('fuel-east', 1);
await settle();
let pr = await prompt();
check('fuel pump: prompt offers a refuel with the litres needed', /^F Refuel · 3[5-6] L to fill$/.test(pr), pr);
await shot('1-fuel-prompt');
await page.keyboard.press('KeyF');
await page.waitForTimeout(600);
pr = await prompt();
const mid = await G(() => window.__cruise.vehicle.fuel.level);
check('refuelling runs with progress', /Refuelling… \d+ \/ 50 L/.test(pr) && mid > 0.3 && mid < 1, `${pr} (${mid.toFixed(2)})`);
await shot('2-refuelling');
const full = await waitFor(() => window.__cruise.vehicle.fuel.level > 0.999 && !window.__cruise.interactions.job);
check('refuelling fills the real tank', full);
check('…then says the tank is full', /Tank is full/.test(await prompt()), await prompt());
// Driving off cancels.
await G(() => window.__cruise.vehicle.fuel.set(0.2));
await page.keyboard.press('KeyF');
await page.waitForTimeout(300);
await G(() => { const v = window.__cruise.vehicle; const f = v.quaternion; void f; v.body.setLinvel({ x: 0, y: 0, z: 0 }, true); });
await G(() => { const g = window.__cruise, pl = g.menu.mapScreen.places.find((q) => q.id === 'fuel-east'); g.vehicle.body.setLinvel({ x: pl.normal.x * -4, y: 0, z: pl.normal.z * -4 }, true); });
const cancelled = await waitFor(() => !window.__cruise.interactions.job, null, 5000);
check('driving off cancels refuelling', cancelled && (await G(() => window.__cruise.vehicle.fuel.level)) < 0.9, await toast());
await G(() => window.__cruise.vehicle.fuel.refuel());

// ---- Repair ----
await G(() => { const d = window.__cruise.vehicle.damage, v = window.__cruise.vehicle.position.clone(); d.applyImpact(v.set(0, 0, -2), v.clone().set(0, 0, -1), 0.45, 10, 'wall'); });
const dmg = await G(() => window.__cruise.vehicle.damage.overall);
await park('repair-north');
await settle();
pr = await prompt();
check('repair bay: prompt shows the condition', /^F Repair · condition \d+%$/.test(pr) && dmg < 0.98, `${pr} (${dmg.toFixed(2)})`);
// Controller: D-pad up = interact.
await G(() => { window.__padState = { buttons: { 12: true } }; });
await page.waitForTimeout(250);
await G(() => { window.__padState = { buttons: {} }; });
await page.waitForTimeout(300);
check('controller D-pad up starts the repair', /Repairing… \d+%/.test(await prompt()), await prompt());
const repaired = await waitFor(() => window.__cruise.vehicle.damage.overall > 0.999 && !window.__cruise.interactions.job, null, 20000);
check('repair restores the damage model to 100%', repaired);
await page.waitForTimeout(300);
check('…and the bay then says the car is fine', /perfect condition/.test(await prompt()), await prompt());
await G(() => { window.__cruise.input.usingGamepad = false; });

// ---- Dirt and the car wash ----
// Real dirt build-up: drive on the grass.

// Waits for `s` seconds of simulated time: on a slow software-rendered page the physics runs slower than the wall clock.
const simWait = async (s, maxMs = 120000) => { const t0 = await page.evaluate(() => window.__cruise.simTime || 0); await page.waitForFunction((t) => (window.__cruise.simTime || 0) >= t, t0 + s, { timeout: maxMs, polling: 50 }); };
await G(() => {
  // A stretch of grass between the north ring road and the Coast Highway with no tree in the next 50 m (heading east).
  const g = window.__cruise, trees = g.city.treePositions;
  let spot = null;
  for (let x = -420; x < 300 && !spot; x += 7) {
    const z = -495;
    if (!trees.some(([tx, tz]) => tx > x - 4 && tx < x + 55 && Math.abs(tz - z) < 5)) spot = [x, z];
  }
  g.vehicle.reset(g.vehicle.position.clone().set(spot[0], 0.9, spot[1]), -Math.PI / 2);
  g.vehicle.dirt = 0; g.carVisual.setDirt(0); g.cameraRig.initialized = false;
});
await page.waitForTimeout(400);
await page.keyboard.down('KeyW');
await simWait(4);
await page.keyboard.up('KeyW');
const grassDirt = await G(() => ({ dirt: window.__cruise.vehicle.dirt, surf: window.__cruise.vehicle.wheels.map((w) => w.surface?.name).join(',') }));
check('driving on grass gets the car dirty', grassDirt.dirt > 0.004, JSON.stringify(grassDirt));
const paint = () => G(() => '#' + window.__cruise.carVisual.paint.color.getHexString());
const clean = await G(() => '#' + window.__cruise.carVisual.baseColor.getHexString());
await G(() => { const g = window.__cruise; g.vehicle.dirt = 0.8; g.carVisual.setDirt(0.8); });
const dirty = await paint();
check('dirt shows on the paint', dirty !== clean, `${clean} -> ${dirty}`);
await park('wash-south');
await settle();
pr = await prompt();
check('car wash: prompt shows how dirty the car is', /^F Wash · 80% dirty$/.test(pr), pr);
const rot0 = await G(() => window.__cruise.services.brushes[0].mesh.rotation.y);
await page.keyboard.press('KeyF');
await page.waitForTimeout(800);
const rot1 = await G(() => window.__cruise.services.brushes[0].mesh.rotation.y);
check('the wash brushes spin while washing', Math.abs(rot1 - rot0) > 0.5, `${rot0.toFixed(2)} -> ${rot1.toFixed(2)}`);
await shot('3-washing');
const washed = await waitFor(() => window.__cruise.vehicle.dirt === 0 && !window.__cruise.interactions.job, null, 20000);
check('washing removes the dirt and restores the paint', washed && (await paint()) === clean, await paint());

// ---- Parking ----
await park('parking-east', 2, { yaw: 0.6 });
await settle();
pr = await prompt();
check('parking bay: crooked car is told to straighten up', /Straighten up/.test(pr), pr);
await park('parking-east', 2);
await settle();
pr = await prompt();
check('parking bay: lined-up car can park', /^F Park in bay 3$/.test(pr), pr);
await page.keyboard.press('KeyF');
await page.waitForTimeout(300);
const saved = await G(() => window.__cruise.settings.get('parked'));
check('parking saves where the car was left', saved?.place === 'parking-east' && saved.bay === 3, JSON.stringify(saved));
check('…with a confirmation', /Parked in bay 3 · \d+% neat/.test(await toast()), await toast());
await shot('4-parked');
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
const spawnPos = await G(() => ({ x: window.__cruise.vehicle.position.x, z: window.__cruise.vehicle.position.z }));
check('after a reload the car is waiting in the bay', Math.hypot(spawnPos.x - saved.x, spawnPos.z - saved.z) < 1.5, `${JSON.stringify(spawnPos)} vs ${saved.x.toFixed(1)},${saved.z.toFixed(1)}`);
await page.click('#btn-start');
await page.waitForTimeout(800);
check('…and the bay shows it as parked', /Parked in bay 3/.test(await prompt()), await prompt());
// Driving away forgets the spot.
await G(() => { const g = window.__cruise; g.vehicle.reset(g.spawn.position.clone(), g.spawn.yaw); });
await page.waitForTimeout(500);
check('driving away forgets the parking spot', (await G(() => window.__cruise.settings.get('parked'))) === null);

// ---- Garage: dialog, fast travel, garage screen ----
await park('garage-north');
await settle();
pr = await prompt();
check('garage: prompt offers the garage', /^F Garage North · change car or travel$/.test(pr), pr);
await page.keyboard.press('KeyF');
await waitFor(() => window.__cruise.menu.current === 'dialog');
const dlg = await G(() => ({ paused: window.__cruise.paused, items: [...document.querySelectorAll('#dialog .dlg-items .btn')].map((b) => b.textContent.trim()), focus: document.activeElement?.id }));
check('garage dialog: open garage + travel to the other garages, game paused', dlg.paused && dlg.items.length === 3 && /Open garage/.test(dlg.items[0]) && dlg.items.slice(1).every((t) => /Travel to Garage/.test(t)), JSON.stringify(dlg));
await shot('5-garage-dialog');
// Keyboard: ↓ to "Travel to Garage East", Enter.
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
await page.waitForTimeout(700);
const at = await G(() => { const g = window.__cruise; const p = g.vehicle.position; const z = g.menu.mapScreen.places.find((q) => q.id === 'garage-east').zones[0]; return { d: Math.hypot(p.x - z.x, p.z - z.z), menu: g.menu.active, paused: g.paused }; });
check('fast travel puts the car at the other garage and resumes', at.d < 2 && !at.menu && !at.paused, JSON.stringify(at));
check('…and says where you are', /Garage East/.test(await toast()), await toast());
await settle();
await page.keyboard.press('KeyF');
await waitFor(() => window.__cruise.menu.current === 'dialog');
await page.click('#btn-svc-garage');
const gOpen = await waitFor(() => window.__cruise.garage.isOpen);
check('"Open garage" opens the garage screen', gOpen);
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await waitFor(() => !window.__cruise.garage.isOpen);
await page.waitForTimeout(300);
const back = await G(() => ({ menu: window.__cruise.menu.active, paused: window.__cruise.paused }));
check('leaving the garage goes straight back to driving', !back.menu && !back.paused, JSON.stringify(back));

// ---- Prompts stay out of the way ----
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
check('prompt hides behind the pause menu', !(await prompt()));
await page.keyboard.press('Escape');
await G(() => { const g = window.__cruise; g.vehicle.reset(g.spawn.position.clone(), g.spawn.yaw); });
await page.waitForTimeout(500);
check('no prompt out on the road', !(await prompt()));
await page.keyboard.press('KeyF');
await page.waitForTimeout(200);
check('F does nothing away from a service', !(await G(() => window.__cruise.interactions.job)) && !(await G(() => window.__cruise.menu.active)));

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} service check(s) FAILED` : '\nAll service checks passed');
process.exit(failures ? 1 : 0);
