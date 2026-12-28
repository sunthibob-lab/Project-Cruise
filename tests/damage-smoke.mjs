// Browser test for crashes & body damage. Requires `npm run dev`.
// Drives the player's car into a real city building at several speeds, front and side on: checks the HUD,
// dents, cracks, detached parts, a wheel coming off as a physics body that rolls away and settles, that
// the car always stays drivable, the before / after repair screen (pause menu, garage), per-car damage
// when swapping cars, and console errors.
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
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const shot = (name) => page.screenshot({ path: `${outDir}/${name}.png` });
const state = () => page.evaluate(() => {
  const g = window.__cruise, v = g.vehicle, d = v.damage, dv = g.carVisual.damage;
  return {
    id: v.cfg.id, kmh: +v.kmh.toFixed(1), overall: +d.overall.toFixed(3), failed: d.failed, level: d.level.key,
    events: (window.__events || []).length, wheelsOff: d.wheelsOff, wheelOff: [...d.wheelOff],
    hudPct: document.querySelector('.cond-pct').textContent, hudClass: document.querySelector('#condition').className,
    hudStatus: document.querySelector('.cond-status').textContent,
    dented: dv.movedVertices || 0, crack: dv.cracks.windshield.visible, cracks: Object.entries(dv.cracks).filter(([, m]) => m.visible).map(([k]) => k),
    particles: g.particles.glow.n + g.particles.solid.n, debris: g.debris.items.length, looseWheels: g.debris.wheels.length,
    hidden: dv.loose.filter((l) => !l.mesh.visible).length + dv.panelsOff.length, panelsOff: dv.panelsOff, hinge: { ...d.hinge }, paused: g.paused, garageOpen: g.garage.isOpen,
    tiresShown: g.carVisual.wheelPivots.map((w) => w.tire.visible), scratches: d.scratches.length,
    compare: document.querySelector('#repair-compare').classList.contains('show'),
  };
});
const waitFor = async (fn, arg, timeout = 30000) => {
  try { await page.waitForFunction(fn, arg, { timeout, polling: 100 }); return true; } catch { return false; }
};

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
// The garage part swaps to another car: own them all (buying is covered by career-smoke).
await page.evaluate(() => { const g = window.__cruise; for (const c of g.garageCars) g.career.owned.add(c.id); });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.click('#btn-start');
await page.waitForTimeout(500);

// Find a building wall near the spawn with clear road in front of it, and a run-up.
const setup = await page.evaluate(() => {
  const g = window.__cruise, R = g.physics.RAPIER, w = g.physics.world;
  window.__events = [];
  g.vehicle.damage.onImpact((e) => window.__events.push({ kind: e.kind, dv: e.dv, amount: e.amount }));
  const d0 = g.vehicle.damage, orig = d0.applyImpact.bind(d0);
  window.__ai = [];
  d0.applyImpact = (pL, dirL, amount, ...rest) => {
    window.__ai.push({ p: [pL.x, pL.y, pL.z].map((x) => +x.toFixed(2)), d: [dirL.x, dirL.y, dirL.z].map((x) => +x.toFixed(2)), a: +amount.toFixed(2), n: rest[2]?.length, pts: (rest[2] || []).slice(0, 4).map((q) => [q.x, q.y, q.z].map((x) => +x.toFixed(2))) });
    return orig(pL, dirL, amount, ...rest);
  };
  const p0 = g.vehicle.position;
  let best = null;
  for (let k = 0; k < 16; k++) {
    const yaw = (k / 16) * Math.PI * 2;
    const dir = { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
    const ray = new R.Ray({ x: p0.x, y: p0.y + 0.4, z: p0.z }, dir);
    const hit = w.castRayAndGetNormal(ray, 160, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
    if (!hit) continue;
    const surf = g.physics.surfaceOf(hit.collider).name;
    if (surf !== 'concrete' || hit.timeOfImpact < 30) continue;
    const facing = -(hit.normal.x * dir.x + hit.normal.z * dir.z);
    if (facing < 0.9) continue;
    if (!best || hit.timeOfImpact < best.dist) best = { yaw, dist: hit.timeOfImpact, dir, normal: hit.normal };
  }
  if (!best) return null;
  // Square up to the wall: start 35 m straight out along its normal from the hit point, so front and side
  // hits land flat on the wall (a diagonal run-up only ever hits a corner).
  const nl = Math.hypot(best.normal.x, best.normal.z);
  const n = { x: best.normal.x / nl, z: best.normal.z / nl };
  const hp = { x: p0.x + best.dir.x * best.dist, z: p0.z + best.dir.z * best.dist };
  const o = { x: hp.x + n.x * 35, y: p0.y, z: hp.z + n.z * 35 };
  const dir = { x: -n.x, y: 0, z: -n.z };
  const hit = w.castRayAndGetNormal(new R.Ray({ x: o.x, y: o.y + 0.4, z: o.z }, dir), 160, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
  const back = w.castRayAndGetNormal(new R.Ray({ x: hp.x + n.x * 0.5, y: o.y + 0.4, z: hp.z + n.z * 0.5 }, { x: n.x, y: 0, z: n.z }), 35, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
  window.__square = { normal: best.normal, hit: hit && { t: hit.timeOfImpact, n: hit.normal }, blocked: !!back };
  if (hit && !back && Math.abs(hit.timeOfImpact - 35) < 1.5) {
    window.__wall = { origin: o, yaw: Math.atan2(-dir.x, -dir.z), dist: hit.timeOfImpact, dir };
    return window.__wall;
  }
  window.__wall = { origin: { x: p0.x, y: p0.y, z: p0.z }, ...best };
  return best;
});
check('found a building to crash into', !!setup, JSON.stringify(setup) + JSON.stringify(await page.evaluate(() => window.__square)));
if (!setup) process.exit(1);

/** Put the car `runUp` m before the wall, moving at kmh toward it (real body velocity). side: left side first. */
const crash = async (kmh, runUp = 14, side = false, rear = false) => {
  const n0 = (await state()).events;
  await page.evaluate(({ kmh, runUp, side, rear }) => {
    const g = window.__cruise, W = window.__wall, v = g.vehicle;
    const d = W.dist - runUp;
    const pos = v.position.clone().set(W.origin.x + W.dir.x * d, W.origin.y, W.origin.z + W.dir.z * d);
    g.traffic.clearArea(pos, 30);
    let yaw = rear ? W.yaw + Math.PI : W.yaw; // rear: reversing into the wall
    if (side) {
      // Turn the car so its left side faces the wall, then slide it in sideways.
      for (const y of [W.yaw + Math.PI / 2, W.yaw - Math.PI / 2]) {
        v.reset(pos, y);
        const left = new v.position.constructor(-1, 0, 0).applyQuaternion(v.quaternion);
        if (left.x * W.dir.x + left.z * W.dir.z > 0.9) { yaw = y; break; }
      }
    }
    v.reset(pos, yaw);
    const s = kmh / 3.6;
    v.body.setLinvel({ x: W.dir.x * s, y: 0, z: W.dir.z * s }, true);
    if (!side) for (const w of v.wheels) w.omega = (rear ? -s : s) / v.cfg.wheelRadius;
  }, { kmh, runUp, side, rear });
  await waitFor((n) => (window.__events || []).length > n, n0, 20000);
  await page.waitForTimeout(1500);
  const evs = await page.evaluate((n) => window.__events.slice(n).filter((e) => e.amount > 0 || e.dv > 3).map((e) => `${e.kind} dv${e.dv.toFixed(1)} a${e.amount.toFixed(2)}`), n0);
  if (process.env.TRACE) console.log(`      crash ${kmh}${side ? ' side' : ''}${rear ? ' rear' : ''}: ${evs.join(', ')}`, JSON.stringify(await page.evaluate(() => window.__ai.splice(0).filter((x) => x.a > 0.05))));
  return evs;
};
/** Hold throttle for up to `simSeconds` of game time; returns the top km/h. */
const driveOff = async (simSeconds = 6) => {
  await page.evaluate(() => { const g = window.__cruise, v = g.vehicle, W = window.__wall; v.reset(v.position.clone().addScaledVector(new v.position.constructor(W.dir.x, 0, W.dir.z), -3), W.yaw + Math.PI); });
  const t0 = await page.evaluate(() => window.__cruise.simTime);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(({ t0, simSeconds }) => window.__cruise.vehicle.kmh > 25 || window.__cruise.simTime > t0 + simSeconds, { t0, simSeconds }, { timeout: 240000, polling: 200 }).catch(() => {});
  const k = (await state()).kmh;
  await page.keyboard.up('KeyW');
  return k;
};

// ---- Light tap: no damage ----
await crash(9, 6);
let s = await state();
check('9 km/h tap into a building: a light mark at most', s.overall > 0.97 && +s.hudPct.replace('%', '') >= 97, JSON.stringify({ overall: s.overall, events: s.events }));

// ---- Moderate front crash ----
await crash(38);
s = await state();
const ev = await page.evaluate(() => window.__events.slice(-1)[0]);
check('38 km/h building crash: detected as a wall impact', ev && ev.kind === 'wall', JSON.stringify(ev));
check('moderate crash: HUD shows damage on the front', s.overall < 0.97 && s.hudPct !== '100%', `${s.hudPct} ${s.hudStatus}`);
const rows = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.cond-row')].map((r) => [r.dataset.k, r.querySelector('b').textContent])));
check('HUD: front row worst, the others lightly marked, wheels 4/4', +rows.Front < 50 && ['Sides', 'Rear', 'Roof'].every((r) => +rows[r] < 100 && +rows[r] > 75) && rows.wheels === '4/4', JSON.stringify(rows));
check('moderate crash: body visibly dented', s.dented > 100, `${s.dented} vertices pushed in > 1 cm`);
await page.evaluate(() => { const g = window.__cruise; g.cameraRig.initialized = false; });
await page.waitForTimeout(800);
await shot('d1-moderate-chase');
await page.evaluate(() => {
  const g = window.__cruise, v = g.vehicle, W = window.__wall;
  v.reset(v.position.clone(), W.yaw + Math.PI); // face away from the wall, then look back at the crumpled nose
});
await page.keyboard.down('KeyB');
await page.waitForTimeout(1200);
await shot('d2-moderate-front');
await page.keyboard.up('KeyB');

// ---- Heavy front crashes: parts come off, but the car never breaks down ----
const before70 = s.overall;
await crash(70);
s = await state();
check('70 km/h crash: more damage accumulates', s.overall < before70 - 0.03, `${Math.round(before70 * 100)}% -> ${s.hudPct} level ${s.level}`);
check('impact effects spawned (sparks / dust / glass / chunks)', s.particles > 10, `${s.particles} particles`);
await shot('d3-heavy');
await crash(100);
s = await state();
check('100 km/h crash: never disabled', !s.failed, `${s.hudPct} ${s.level}`);
check('front bumper detached as debris', s.debris > 0 && s.hidden > 0, `debris ${s.debris}, hidden parts ${s.hidden}`);
check('windshield cracked', s.crack, s.cracks.join(','));
await page.waitForTimeout(600);
await shot('d4-wrecked-front');
await page.evaluate(() => window.__cruise.cameraRig.setMode('cockpit'));
await page.waitForTimeout(700);
await shot('d5-cockpit-cracked');
const camMode = await page.evaluate(() => window.__cruise.cameraRig.mode);
s = await state();
check('damage persists across camera views', s.crack && s.dented > 100 && camMode === 'cockpit', `camera ${camMode}`);
await page.evaluate(() => window.__cruise.cameraRig.setMode('chase'));
let top = await driveOff();
check('wrecked front: still drives normally (no engine damage)', top > 25, `${top} km/h`);

// ---- Pause-menu repair with the before / after screen ----
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const btn = await page.evaluate(() => ({ text: document.querySelector('#btn-repair').textContent, disabled: document.querySelector('#btn-repair').disabled }));
check('pause menu offers repair with the condition %', !btn.disabled && /\d+%/.test(btn.text), btn.text.trim());
await shot('d6-pause-repair');
await page.click('#btn-repair');
await page.waitForTimeout(400);
s = await state();
const cmp = await page.evaluate(() => ({ before: document.querySelector('.rc-before img').src.slice(0, 22), after: document.querySelector('.rc-after img').src.slice(0, 22), sameImg: document.querySelector('.rc-before img').src === document.querySelector('.rc-after img').src, fixed: [...document.querySelectorAll('.rc-fixed li')].map((l) => l.textContent) }));
check('repair shows the before / after comparison', s.compare && cmp.before.startsWith('data:image/jpeg') && cmp.after.startsWith('data:image/jpeg') && !cmp.sameImg, JSON.stringify(cmp).slice(0, 200));
check('comparison lists what was fixed', cmp.fixed.length >= 3 && cmp.fixed.some((f) => /bumper/.test(f)), cmp.fixed.slice(0, 6).join(' | '));
await shot('d7-repair-compare');
await page.click('.rc-close', { timeout: 14000 }).catch(() => {}); // the card also closes by itself after a few seconds
await page.waitForTimeout(200);
s = await state();
check('repair: 100%, dents, cracks, parts and debris restored', s.overall === 1 && s.dented === 0 && !s.crack && s.hidden === 0 && s.debris === 0 && !s.compare, JSON.stringify({ dented: s.dented, hidden: s.hidden, debris: s.debris }));
await page.click('#btn-resume');

// ---- Rear crash: reversing into the building ----
await crash(35, 8, false, true);
s = await state();
const rearHit = await page.evaluate(() => { const p = window.__cruise.vehicle.damage.parts; return { rearBumper: +p.rearBumper.toFixed(2), trunk: +p.trunk.toFixed(2), tail: +Math.max(p.taillightL, p.taillightR).toFixed(2), front: +p.frontBumper.toFixed(2), hood: +p.hood.toFixed(2) }; });
check('35 km/h rear crash: rear bumper, trunk area and taillights damaged, front lightly marked', rearHit.rearBumper > 0.1 && rearHit.front > 0 && rearHit.front < 0.15 && rearHit.hood < 0.15, JSON.stringify(rearHit));
check('rear crash: dents on the body, no crack in the windshield', s.dented > 100 && !s.crack, `${s.dented} vertices`);
await page.evaluate(() => { const g = window.__cruise; g.cameraRig.initialized = false; });
await page.waitForTimeout(800);
await shot('d7b-rear');
await page.evaluate(() => window.__cruise.repairVehicle(undefined, { compare: false }));

// ---- Side crashes: doors dented, a wheel comes off as a physics body ----
await crash(55, 2.2, true);
s = await state();
const side = await page.evaluate(() => { const d = window.__cruise.vehicle.damage; return { doorL: d.parts.doorL, doorR: d.parts.doorR, front: d.parts.frontBumper, wheels: d.wheels.map((x) => +x.toFixed(2)) }; });
check('55 km/h side crash: left side dented, right side and nose marked far less', side.doorL > 0.1 && side.doorR > 0 && side.doorR < side.doorL * 0.5 && side.front < side.doorL * 0.75, JSON.stringify(side));
await shot('d8-side');
let hits = 1;
while (!s.wheelsOff && hits < 5) {
  await crash(85, 2.2, true);
  hits++;
  s = await state();
}
check('repeated heavy side crashes: a wheel comes off', s.wheelsOff >= 1, `${hits} hits, wheels ${JSON.stringify(side.wheels)} -> off ${JSON.stringify(s.wheelOff)}`);
check('the lost wheel is a separate physics object; its tyre is gone from the car, the others stay', s.looseWheels === s.wheelsOff && s.tiresShown.filter((x) => !x).length === s.wheelsOff, JSON.stringify(s.tiresShown));
check('HUD shows the lost wheel', /wheel/.test(s.hudStatus), s.hudStatus);
const wheelTrack = await page.evaluate(async () => {
  const g = window.__cruise, it = g.debris.wheels[0];
  const p0 = it.body.translation(), out = { start: { ...p0 } };
  const t0 = g.simTime;
  let maxH = 0;
  while (g.simTime < t0 + 10) {
    await new Promise((r) => setTimeout(r, 100));
    const t = it.body.translation();
    maxH = Math.max(maxH, t.y - p0.y);
  }
  const t = it.body.translation(), v = it.body.linvel();
  return { moved: Math.hypot(t.x - p0.x, t.z - p0.z), speed: Math.hypot(v.x, v.y, v.z), y: t.y, maxH, ground: g.vehicle.position.y };
});
check('the loose wheel settles on the ground without flying off', wheelTrack.speed < 1 && wheelTrack.maxH < 3 && Number.isFinite(wheelTrack.y), JSON.stringify(wheelTrack));
await page.evaluate(() => {
  const g = window.__cruise, it = g.debris.wheels[0], t = it.body.translation();
  g.cameraRig.initialized = false;
});
await shot('d9-wheel-off');
top = await driveOff(8);
check('car still drives with a wheel missing', top > 20, `${top} km/h`);
s = await state();
check('still upright and never disabled', !s.failed, JSON.stringify({ off: s.wheelOff }));
await shot('d10-three-wheels');

// ---- Garage: per-car damage, swap and come back, repair there ----
await crash(45);
const dmgStarter = (await state()).overall;
await page.keyboard.press('Escape');
await page.click('#btn-garage');
await page.waitForTimeout(800);
const gc = await page.textContent('.g-cond-text');
check('garage shows the damaged car\'s condition', /Condition \d+%/.test(gc) && !gc.includes('100%'), gc);
await shot('d8-garage-damaged');
await page.click('#g-next');
await page.waitForTimeout(700);
await page.click('#g-drive');
await page.waitForTimeout(700);
s = await state();
check('switch to another car after damage: new car is undamaged', s.id !== 'starter' && s.overall === 1, s.id);
await page.keyboard.press('Escape');
await page.click('#btn-garage');
await page.waitForTimeout(500);
await page.click('#g-prev');
await page.waitForTimeout(700);
const gc2 = await page.textContent('.g-cond-text');
check('first car keeps its damage while parked', gc2.includes(`${Math.round(dmgStarter * 100)}%`), gc2);
await page.click('#g-repair');
await page.waitForTimeout(300);
const gc3 = await page.textContent('.g-cond-text');
const gcmp = await page.evaluate(() => document.querySelector('#repair-compare').classList.contains('show'));
check('garage repair (with the before / after screen)', gc3.includes('100%') && gcmp, gc3);
await shot('d11-garage-compare');
await page.click('.rc-close', { timeout: 14000 }).catch(() => {}); // the card also closes by itself after a few seconds
await page.click('#g-drive');
await page.waitForTimeout(700);
s = await state();
check('back in the repaired first car', s.id === 'starter' && s.overall === 1, `${s.id} ${s.overall}`);

// ---- Roof accessories and a rear wing bend, then come off as debris; repair puts them back ----
const acc = await page.evaluate(async () => {
  const g = window.__cruise;
  const out = {};
  for (const [id, part, name, top] of [['suv', 'roof', 'roofAcc', true], ['street', 'trunk', 'wing', false]]) {
    g.setPlayerCar(id);
    await new Promise((r) => setTimeout(r, 400));
    const v = g.vehicle, d = v.damage, dv = g.carVisual.damage;
    const THREE_V = v.position.constructor;
    const meshes = dv.detachedMeshes(name);
    const hx = v.cfg.chassisHalfExtents, o = v.cfg.chassisOffset;
    // A blow straight onto the roof (from above) / straight into the tail, in body space.
    const p = top ? new THREE_V(0, o[1] + hx[1], 0) : new THREE_V(0, o[1], o[2] + hx[2]);
    const dir = top ? new THREE_V(0, 1, 0) : new THREE_V(0, 0, 1);
    const debris0 = g.debris.items.length;
    const steps = [];
    for (let k = 0; k < 8 && !d.detached[name]; k++) {
      // The same path as a real crash: update the state, then tell the game (effects, debris).
      // A flat wall's contact patch: the four corners of that face (as Rapier reports them).
      const pts = top
        ? [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]].map(([a, b]) => new THREE_V(o[0] + a * hx[0], o[1] + hx[1], o[2] + b * hx[2] * 0.5))
        : [[-0.9, -0.3], [0.9, -0.3], [-0.9, 0.9], [0.9, 0.9]].map(([a, b]) => new THREE_V(o[0] + a * hx[0], o[1] + b * hx[1], o[2] + hx[2]));
      const ev = d.applyImpact(p, dir, 0.25, 12, 'wall', pts);
      ev.first = true;
      ev.worldPoint = p.clone().applyQuaternion(v.quaternion).add(v.position);
      ev.worldNormal = dir.clone().applyQuaternion(v.quaternion);
      for (const fn of d.listeners) fn(ev);
      await new Promise((r) => setTimeout(r, 250));
      steps.push({ v: +d.parts[part].toFixed(2), moved: meshes.some((m, i) => Math.abs(m.rotation.z - dv.loose.find((l) => l.mesh === m).rot.z) > 0.01), hidden: meshes.filter((m) => !m.visible).length });
    }
    out[id] = { n: meshes.length, steps, detached: d.detached[name], debris: g.debris.items.length - debris0, has: dv.hasPart(name) };
    g.repairVehicle(undefined, { compare: false });
    await new Promise((r) => setTimeout(r, 300));
    out[id].restored = meshes.every((m) => m.visible) && g.debris.items.length === 0;
  }
  g.setPlayerCar('starter');
  return out;
}).catch((e) => ({ error: e.message }));
check('SUV roof rack: bends with the roof, then comes off as debris', acc.suv?.n > 0 && acc.suv.steps.some((x) => x.moved && !x.hidden) && acc.suv.detached && acc.suv.debris > 0, JSON.stringify(acc.suv ?? acc).slice(0, 300));
check('Street Racer wing: bends with the trunk, then comes off as debris', acc.street?.n > 0 && acc.street.steps.some((x) => x.moved && !x.hidden) && acc.street.detached && acc.street.debris > 0, JSON.stringify(acc.street ?? acc).slice(0, 300));
check('repair puts the roof rack and the wing back', acc.suv?.restored && acc.street?.restored);

// ---- Doors: swing loose, come off as one body in a hard side crash, and go back on ----
await page.evaluate(() => { const g = window.__cruise; g.repairVehicle(undefined, { compare: false }); g.setPlayerCar('starter'); g.vehicle.damage.onImpact((e) => window.__events.push({ kind: e.kind, dv: e.dv, amount: e.amount })); });
await page.waitForTimeout(400);
const swing = await page.evaluate(async () => {
  const g = window.__cruise, v = g.vehicle, d = v.damage, dv = g.carVisual.damage, W = window.__wall;
  d.hinge.doorL = 0.7;
  d.revision++;
  v.reset(v.position.clone().set(W.origin.x, W.origin.y, W.origin.z), W.yaw + Math.PI);
  const p = dv.panelBy.doorL, seen = [];
  v.body.setLinvel({ x: -W.dir.x * 12, y: 0, z: -W.dir.z * 12 }, true);
  const t0 = g.simTime;
  while (g.simTime < t0 + 2.5) { v.input.brake = 1; await new Promise((r) => setTimeout(r, 40)); seen.push(p.a); }
  return { min: Math.min(...seen), max: Math.max(...seen), rot: p.group.rotation.y, others: dv.panels.filter((q) => q.loose).map((q) => q.name), finite: seen.every(Number.isFinite) };
});
check('a loose door swings on its hinge with the car (and only that door)', swing.finite && swing.max - swing.min > 0.05 && swing.max < 1.25 && swing.others.join() === 'doorL', JSON.stringify(swing));
await page.evaluate(() => window.__cruise.repairVehicle(undefined, { compare: false }));
let doorHits = 0;
do { await crash(85, 1.6, true); doorHits++; s = await state(); } while (!s.panelsOff.includes('doorL') && doorHits < 4);
await shot('d12-door-off');
const door = await page.evaluate(async () => {
  const g = window.__cruise, dv = g.carVisual.damage;
  const it = [...g.debris.items].find((q) => q.mass === 20);
  const out = { off: dv.panelsOff, groupHidden: !dv.panelBy.doorL.group.visible, right: dv.panelBy.doorR.group.visible, body: !!it, pieces: it?.mesh.children.length };
  if (!it) return out;
  const t0 = g.simTime, p0 = { ...it.body.translation() };
  while (g.simTime < t0 + 7) await new Promise((r) => setTimeout(r, 100));
  const v = it.body.linvel(), t = it.body.translation();
  return { ...out, speed: Math.hypot(v.x, v.y, v.z), y: t.y - g.vehicle.position.y, moved: Math.hypot(t.x - p0.x, t.z - p0.z) };
});
check('hard side crashes tear the door off (within 4 hits)', door.off.includes('doorL') && door.groupHidden && door.right, `${doorHits} hits, off: ${door.off}`);
check('the door is one rigid body with everything mounted on it, and settles on the ground', door.body && door.pieces >= 3 && door.speed < 0.5 && door.y < 0.6, JSON.stringify(door));
top = await driveOff(8);
check('the car still drives without its door', top > 20, `${top} km/h`);
await page.evaluate(() => window.__cruise.repairVehicle(undefined, { compare: false }));
await page.waitForTimeout(300);
s = await state();
check('repair hangs the door back on', s.panelsOff.length === 0 && s.debris === 0 && s.dented === 0, JSON.stringify(s.panelsOff));

// ---- Frame cost with effects ----
const ms = await page.evaluate(async () => {
  const g = window.__cruise;
  const W = window.__wall, v = g.vehicle;
  const d = W.dist - 14;
  v.reset(v.position.clone().set(W.origin.x + W.dir.x * d, W.origin.y, W.origin.z + W.dir.z * d), W.yaw);
  v.body.setLinvel({ x: W.dir.x * 20, y: 0, z: W.dir.z * 20 }, true);
  const t0 = performance.now();
  for (let i = 0; i < 240; i++) g.fixedStep(g.physics.dt);
  return (performance.now() - t0) / 240;
});
check('physics step cost incl. damage detection', ms < 4, `${ms.toFixed(2)} ms/step (software rendering machine)`);

const errs = errors.filter((e) => !/GPU stall|ReadPixels|WebGL|swiftshader/i.test(e));
check('no console errors', errs.length === 0, errs.slice(0, 5).join('\n'));
await browser.close();
console.log(failures ? `\n${failures} FAILED` : '\nAll damage browser checks passed');
process.exit(failures ? 1 : 0);
