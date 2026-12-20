// Economy playtest in the real game page: an autopilot (the AI racer's driver, on the player's real
// physics car) plays every event from a fresh save with traffic on, and drives between markers, and the
// script records what was really paid, how long it really took, and which medals were won.
// Needs `npm run dev`. Usage: CAR=starter PACE=0.9 node tests/playtest-economy.mjs
// Writes tests/tmp/playtest-<car>.json. It measures; it has no pass/fail thresholds.
import { createRequire } from 'module';
import { mkdirSync, writeFileSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const url = process.env.URL || 'http://localhost:5173/';
const CAR = process.env.CAR || 'starter';
const PACE = Number(process.env.PACE || 0.9);
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
mkdirSync('tests/tmp', { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const G = (fn, arg) => page.evaluate(fn, arg);
const sim = () => G(() => window.__cruise.simTime || 0);
const waitSim = async (s, cap = 600000) => { const t = (await sim()) + s, t0 = Date.now(); while ((await sim()) < t && Date.now() - t0 < cap) await page.waitForTimeout(50); };
const waitSimUntil = async (fn, simSeconds, cap = 1200000, arg) => {
  const t = (await sim()) + simSeconds, t0 = Date.now();
  while (Date.now() - t0 < cap) {
    if (await G(fn, arg)) return true;
    if ((await sim()) > t) return false;
    await page.waitForTimeout(150);
  }
  return false;
};
const log = (...a) => console.log(...a);

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await G(() => { try { localStorage.clear(); } catch {} });
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await page.click('#btn-start');
await page.waitForFunction(() => window.__cruise?.simTime > 1, null, { timeout: 120000 });
await G((car) => {
  const g = window.__cruise;
  g.settings.set('shadows', false);
  g.settings.set('renderScale', 0.5);
  g.settings.set('traffic', 'normal');
  // Rendering does not change the simulation (timing is by simulated time); skipping it lets the
  // software-rendered test browser run the game at real time.
  g.renderer.render = () => {};
  window.carState = () => { const v = g.vehicle; return { condition: Math.round(v.damage.overall * 100), failed: v.damage.failed, reason: v.damage.failReason || '', fuel: v.fuel?.percent }; };
  if (car !== 'starter') { g.career.owned.add(car); g.setPlayerCar(car, g.carColor(car)); }
  // The autopilot hook: a RaceDriver steering and driving the player's car every physics step.
  const ctx = { agents: g.traffic.agents, place: () => false };
  g.__origFixed = g.fixedStep.bind(g);
  g.fixedStep = (dt) => { if (g.__auto && !g.events.locked) g.__auto.update(dt, ctx); g.__origFixed(dt); };
}, CAR);
await waitSim(2);

/** Drive the player's car with the AI driver along a Track (the run's, or one built from points). */
const autopilot = (pace, points = null, opts = {}) => G(async ({ pace, points, opts }) => {
  const { RaceDriver } = await import('/src/game/RaceDriver.js');
  const { Track } = await import('/src/game/Track.js');
  const g = window.__cruise;
  const T = points ? new Track(points, { closed: false, offset: 3.5, ...opts }) : g.events.run.track;
  const d = new RaceDriver(g.vehicle, T, { pace });
  d.locked = false;
  d.track_?.(g.vehicle.position);
  g.__auto = d;
  return T.length;
}, { pace, points, opts });
const autopilotOff = () => G(() => { const g = window.__cruise; g.__auto = null; g.vehicle.input.steerAngle = null; });
const stopCar = async () => {
  await autopilotOff();
  await page.keyboard.down('KeyS');
  await waitSimUntil(() => Math.abs(window.__cruise.vehicle.forwardSpeed) < 0.5, 8);
  await page.keyboard.up('KeyS');
};
const money = () => G(() => ({ money: window.__cruise.wallet.money, earned: window.__cruise.wallet.earned }));
const marker = (id) => G((id) => { const pl = window.__cruise.events.places.find((p) => p.eventId === id); return { x: pl.x, z: pl.z }; }, id);

/** Drive from where the car is to an event marker along the GPS route, in traffic; returns the leg. */
async function travel(id) {
  const st = await G(() => window.carState());
  let service = 0;
  if (st.failed || st.condition < 35 || st.fuel < 15) {
    // A player would drive to a repair shop / fuel station: count a 60 s detour plus the service itself.
    await G(() => { const g = window.__cruise; g.repairVehicle(); g.vehicle.fuel?.refill?.(); if (g.vehicle.fuel && !g.vehicle.fuel.refill) g.vehicle.fuel.litres = g.vehicle.fuel.cfg.tank; });
    service = 60 + 8;
    log(`  service before the leg (${JSON.stringify(st)}): counted ${service} s`);
  }
  const to = await marker(id);
  const leg = await G((to) => {
    const g = window.__cruise, p = g.vehicle.position;
    const f = new g.vehicle.position.constructor(0, 0, -1).applyQuaternion(g.vehicle.quaternion);
    const r = g.roadGraph.route({ x: p.x, z: p.z }, to, { x: f.x, z: f.z });
    return r ? { points: r.points, length: r.length } : null;
  }, to);
  const m0 = await money(), t0 = await sim();
  let driven = false;
  if (leg && leg.points.length >= 2 && leg.length > 60) {
    await autopilot(Math.min(PACE, 0.85), leg.points, { offset: 4 });
    driven = await waitSimUntil((to) => { const p = window.__cruise.vehicle.position; return Math.hypot(p.x - to.x, p.z - to.z) < 18; }, Math.max(60, leg.length / 5), 1500000, to);
    await stopCar();
  }
  if (!driven && leg) log('  leg not finished:', JSON.stringify(await G((to) => { const g = window.__cruise, p = g.vehicle.position; return { left: Math.round(Math.hypot(p.x - to.x, p.z - to.z)), speed: g.vehicle.forwardSpeed.toFixed(1), ...carState() }; }, to)));
  const t = (await sim()) - t0, m1 = await money();
  // Markers on the highway link roads are off the street grid: finish the leg by placing the car.
  await G((id) => {
    const g = window.__cruise, pl = g.events.places.find((p) => p.eventId === id), e = g.events.zoneAt(pl.x, pl.z).event;
    g.vehicle.reset(new g.vehicle.position.constructor(pl.x, 1, pl.z), e.marker.yaw);
    g.cameraRig.initialized = false;
  }, id);
  await waitSim(0.5);
  return { to: id, metres: Math.round(leg?.length || 0), seconds: +t.toFixed(1), reached: driven, skillCash: m1.earned - m0.earned, service, before: st };
}

/** Start the event at the marker the car is in; returns once it is running. */
async function startEvent() {
  for (let attempt = 0; attempt < 3; attempt++) {
    await waitSim(0.6);
    await page.keyboard.press('KeyF');
    await page.waitForTimeout(400);
    const ok = await G(() => { const b = document.querySelector('#btn-event-start'); if (!b) return false; b.click(); return true; });
    if (ok && (await waitSimUntil(() => window.__cruise.events.run?.phase === 'running', 8))) return true;
    log('  start failed:', JSON.stringify(await G(() => { const g = window.__cruise; return { zone: g.interactions.zone?.kind, speed: g.vehicle.forwardSpeed.toFixed(1), paused: g.paused, menu: g.menu.active, dialog: document.querySelector('#dialog .dlg-title')?.textContent, run: !!g.events.run }; })));
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    if (await G(() => window.__cruise.paused)) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  }
  return false;
}
async function result(capSim) {
  const fin = await waitSimUntil(() => !!document.querySelector('#dialog.show #btn-result-continue'), capSim);
  await autopilotOff();
  const r = await G(() => window.__cruise.events.lastResult);
  await G(() => document.querySelector('#btn-result-continue')?.click());
  await page.waitForTimeout(300);
  if (!fin) await G(() => window.__cruise.events.abandon(true));
  return fin ? r : null;
}

const EVENTS = ['downtown-dash', 'neon-sprint', 'ring-trial', 'rush-hour', 'ironworks-drift', 'coast-speedtrap', 'harbor-courier', 'coast-gp'].filter((id) => !ONLY || ONLY.includes(id));
const report = { car: CAR, pace: PACE, events: [], legs: [] };
const tStart = await sim();
for (const id of EVENTS) {
  const leg = await travel(id);
  report.legs.push(leg);
  log(`travel -> ${id}: ${leg.metres} m in ${leg.seconds} s${leg.reached ? '' : ' (placed)'}, skill cash $${leg.skillCash}`);
  const m0 = await money(), t0 = await sim();
  if (!(await startEvent())) { log(`${id}: could not start`); continue; }
  const type = await G(() => window.__cruise.events.run.type);
  let r = null, note = '';
  if (type === 'drift') {
    // An over-driving lap of an Ironworks block: the AI line at a pace above grip, plus handbrake flicks at corners.
    const pts = await G(async () => { const { lineAt } = await import('/src/world/Layout.js'); const x0 = lineAt(8), x1 = lineAt(9), z0 = lineAt(4), z1 = lineAt(5); return [{ x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }, { x: x0, z: z0 }]; });
    await autopilot(1.25, pts, { closed: true, offset: 4 });
    for (let i = 0; i < 30; i++) {
      const near = await G(() => { const d = window.__cruise.__auto, T = d.track; return Math.abs(T.maxCurvatureAhead(d.s, 18)); });
      if (near > 0.02) { await page.keyboard.down('Space'); await waitSim(0.25); await page.keyboard.up('Space'); }
      await waitSim(1.8);
      if (!(await G(() => !!window.__cruise.events.run))) break;
    }
    note = 'scripted over-driving + handbrake flicks';
    r = await result(70);
  } else if (type === 'dodge') {
    // The autopilot drives the downtown streets in traffic; near misses happen as they happen.
    const pts = await G(() => { const g = window.__cruise, p = g.vehicle.position; return g.roadGraph.route({ x: p.x, z: p.z }, { x: p.x + 900, z: p.z + 700 }).points; });
    await autopilot(1.0, pts, { offset: 4 });
    note = 'autopilot in traffic, no deliberate near misses';
    r = await result(100);
  } else if (type === 'delivery') {
    const d = await G(() => { const g = window.__cruise, r = g.events.run, p = g.vehicle.position; const f = new p.constructor(0, 0, -1).applyQuaternion(g.vehicle.quaternion); return { route: g.roadGraph.route({ x: p.x, z: p.z }, r.dest, { x: f.x, z: f.z }).points, dest: r.dest }; });
    await autopilot(PACE, d.route, { offset: 4 });
    await waitSimUntil((dest) => { const p = window.__cruise.vehicle.position; return Math.hypot(p.x - dest.x, p.z - dest.z) < 22 || !window.__cruise.events.run; }, 200, 1500000, d.dest);
    await stopCar();
    // The bot stops near the drop-off, not always inside the ring: put it in the ring (the last few metres).
    if (!(await waitSimUntil(() => !!document.querySelector('#dialog.show #btn-result-continue'), 2))) {
      await G((dest) => { const g = window.__cruise; if (g.events.run) g.vehicle.reset(new g.vehicle.position.constructor(dest.x, 1, dest.z), dest.yaw); }, d.dest);
      note = 'bot placed in the drop-off ring for the last metres';
    }
    r = await result(15);
  } else {
    await autopilot(PACE);
    r = await result(400);
  }
  const t = (await sim()) - t0, m1 = await money();
  const row = { id, type, seconds: +t.toFixed(1), title: r?.title || 'not finished', reward: r?.reward || 0, bonus: r?.bonus || 0, paid: m1.earned - m0.earned, note, lines: r?.lines || [], after: await G(() => window.carState()) };
  report.events.push(row);
  log(`${id}: ${row.title} in ${row.seconds} s, paid $${row.paid} (prize $${row.reward - row.bonus} + bonus $${row.bonus}) ${note} · car ${JSON.stringify(row.after)}\n    ${row.lines.join(" | ")}`);
  await waitSim(0.5);
}
report.totalSim = +((await sim()) - tStart).toFixed(1);
report.money = await money();
report.errors = errors.slice(0, 5);
report.fps = await G(() => window.__cruise.hud?.fps ?? null);
writeFileSync(`tests/tmp/playtest-${CAR}.json`, JSON.stringify(report, null, 2));
log(`\n${CAR}: earned $${report.money.earned} in ${(report.totalSim / 60).toFixed(1)} min of game time ($${Math.round(report.money.earned / (report.totalSim / 60))}/min), errors ${errors.length}`);
await browser.close();
