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
const TUNE = JSON.parse(process.env.BOT_TUNE || '{}');
const SETTINGS = JSON.parse(process.env.SETTINGS || '{}'); // e.g. {"tcs":false} or {"handling":"normal"}
const NO_TRAVEL = !!process.env.NO_TRAVEL; // dev: place the car at each marker instead of driving there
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
  // Impact log (telemetry only): wraps the damage model's impact handler to record what was hit and where.
  const wrapDamage = () => {
    const D = g.vehicle.damage; if (!D || D.__wrapped) return; D.__wrapped = true;
    const cls = D.classify.bind(D), imp = D.impact.bind(D);
    D.classify = (...a) => (D.__kind = cls(...a));
    D.impact = (amount, dv, first) => {
      const before = D.overall; imp(amount, dv, first);
      const v = g.vehicle, p = v.position, b = g.__auto;
      let near = null; for (const c of g.traffic.cars) { const q = c.vehicle.position, dd = Math.hypot(q.x - p.x, q.z - p.z); if (!near || dd < near) near = dd; }
      (g.__impacts ||= []).push({ t: +(g.simTime || 0).toFixed(1), dv: +dv.toFixed(1), lost: Math.round((before - D.overall) * 100), cond: Math.round(D.overall * 100), kind: D.__kind, p: [Math.round(p.x), Math.round(p.z)], v: +v.forwardSpeed.toFixed(1), nearCar: near && +near.toFixed(1), s: b && Math.round(b.d.s), lat: b && +b.d.lat.toFixed(1), off: b && +b.d.offset.toFixed(1), rev: b ? b.rev > 0 : null, steer: +(v.input.steerAngle ?? 0).toFixed(2) });
    };
  };
  const trail = () => { const t = g.simTime || 0; if (!g.__trail || t - (g.__trailT || 0) < 0.5) return; g.__trailT = t; const v = g.vehicle, p = v.position, b = g.__auto, i = v.input; g.__trail.push([+t.toFixed(1), Math.round(p.x), Math.round(p.z), +v.forwardSpeed.toFixed(1), b && Math.round(b.d.s), b && +b.d.lat.toFixed(1), +(i.steerAngle ?? 0).toFixed(2), +(+i.throttle).toFixed(1), +(+i.brake).toFixed(1), b ? +(b.d.blockedBy ? 1 : 0) : null]); };
  g.fixedStep = (dt) => { wrapDamage(); trail(); if (g.__auto && !g.events.locked) g.__auto.update(dt, ctx); g.__origFixed(dt); };
}, CAR);
await G((t) => { window.__botTune = t; }, TUNE);
await G((st) => { for (const [k, val] of Object.entries(st)) window.__cruise.settings.set(k, val); }, SETTINGS);
await waitSim(2);

/**
 * Drive the player's car with the AI racer's driver along a Track (the run's, or one built from points),
 * wrapped in a "human" layer that does what a player would and the AI racer can't:
 *  - recovery: when stuck (pushing against something, or facing the wrong way at low speed), brake to a
 *    stop so the car selects reverse (the arcade gearbox), back off with the wheels turned to swing the
 *    nose toward the road, and drive on; after three failed tries, or when on its side, press R (the
 *    game's own reset: last checkpoint in an event, else upright on the road);
 *  - mode 'dodge': keep the speed up while passing slower traffic, so passes count as near misses;
 *  - mode 'drift': handbrake into each corner, then hold the slide by countersteering toward the
 *    direction of travel and modulating the throttle.
 */
const autopilot = (pace, points = null, opts = {}, mode = 'race') => G(async ({ pace, points, opts, mode }) => {
  const { RaceDriver } = await import('/src/game/RaceDriver.js');
  const { Track } = await import('/src/game/Track.js');
  const g = window.__cruise, v = g.vehicle;
  const T = points ? new Track(points, { closed: false, offset: 3.5, ...opts }) : g.events.run.track;
  const d = new RaceDriver(v, T, { pace });
  d.locked = false;
  d.track_(v.position);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const stats = (g.__botStats ||= { reverses: 0, resets: 0 });
  const K = { dodgeV: 24, dodgeMax: 26, dodgeGap: 0.1, skimGap: 0.45, skimRel: 9, hbTime: 0.45, entrySteer: 0.7, entryThr: 0.5, kCorner: 0.02, ...(window.__botTune || {}) };
  const bot = {
    d, track: T, stuckT: 0, rev: 0, revFrom: null, revSteer: 0, tries: 0, triesT: 0, sideT: 0, hb: 0,
    get s() { return d.s; },
    update(dt, ctx) {
      const inp = v.input, speed = v.forwardSpeed, p = v.position;
      if (v.damage.failed) { inp.throttle = 0; inp.brake = 0; inp.handbrake = 0; inp.boost = false; inp.steerAngle = 0; return; } // broken down: nothing to drive
      d.stuck = 0; // the racer's own respawn needs the race code; the bot recovers by itself
      this.triesT = Math.max(0, this.triesT - dt);
      if (this.triesT === 0) this.tries = 0;
      const q = v.quaternion, upY = 1 - 2 * (q.x * q.x + q.z * q.z);
      this.sideT = upY < 0.4 ? this.sideT + dt : 0;
      if (this.sideT > 1.5 || this.tries >= 3) return this.pressR();
      if (this.rev > 0) { // backing off
        this.rev -= dt;
        inp.throttle = 0; inp.brake = 1; inp.handbrake = 0; inp.boost = false;
        inp.steerAngle = this.revSteer;
        const moved = Math.hypot(p.x - this.revFrom.x, p.z - this.revFrom.z);
        if (this.rev <= 0 || (moved > 6 && speed < 0)) { this.rev = 0; this.stuckT = 0; d.idx = -1; }
        return;
      }
      if (mode === 'drift' && K.donut) return this.drift(dt, inp, speed); // circling: no route, no recovery
      d.update(dt, mode === 'dodge' ? this.skimPlan(ctx, speed) : ctx);
      // Facing the wrong way at low speed counts as stuck too.
      const tp = T.pointAt(d.s + 6);
      const fwd = { x: 2 * (q.x * q.z + q.w * q.y) * -1, z: -(1 - 2 * (q.x * q.x + q.y * q.y)) };
      const along = fwd.x * tp.hx + fwd.z * tp.hz;
      const blocked = (Math.abs(speed) < 1 && inp.throttle > 0.3) || (along < -0.3 && Math.abs(speed) < 4);
      this.stuckT = blocked ? this.stuckT + dt : Math.max(0, this.stuckT - dt);
      if (this.stuckT > 1.2) {
        this.rev = 2.6; this.revFrom = { x: p.x, z: p.z }; this.tries++; this.triesT = 20;
        // Reversing with the wheels turned one way swings the nose the other way: toward the line.
        const want = inp.steerAngle || 0.3;
        this.revSteer = -Math.sign(want) * d.maxSteer * (this.tries === 2 ? -0.8 : 0.8);
        stats.reverses++;
        return;
      }
      if (mode === 'dodge') this.dodge(inp, speed);
      if (mode === 'dodge' && this.cross && !this.skim) { inp.throttle = 0; inp.boost = false; inp.brake = speed > 2 ? 1 : 0; } // yield (no brake at a standstill: that selects reverse)
      if (mode === 'drift') this.drift(dt, inp, speed);
    },
    // Near-miss hunting: pick the next car we pass at least skimRel m/s faster (oncoming, or slower in our
    // lanes), aim for a skimGap of clear air beside it, and hide that one car from the racer's blocking
    // check so it doesn't brake and swerve wide. Cars crossing our path (junctions) are never skimmed.
    skimPlan(ctx, speed) {
      d.passTimer = 0;
      const q = v.quaternion, p = v.position;
      const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
      const lmin = -T.laneLeft, lmax = T.laneRight;
      const seen = [];
      for (const car of g.traffic.cars) { // the same list the game's near-miss check uses
        const av = car.vehicle, ag = car.agent; if (!av?.position || !av.quaternion || av === v) continue;
        const ap = av.position, dx = ap.x - p.x, dz = ap.z - p.z;
        const along = dx * fx + dz * fz;
        if (along < -8 || along > 90) continue;
        const aq = av.quaternion, afx = -2 * (aq.x * aq.z + aq.w * aq.y), afz = -(1 - 2 * (aq.x * aq.x + aq.y * aq.y));
        const par = afx * fx + afz * fz;
        const vel = ag?.vel || av.body?.linvel?.() || { x: 0, z: 0 };
        seen.push({ ag, along, par, lat: T.project(ap.x, ap.z, d.idx, 30).lat, closing: speed - (vel.x * fx + vel.z * fz), hw: ag?.halfWidth ?? 1 });
      }
      // Cross traffic (junctions): yield when a crossing car is in our path or will be before we get there.
      this.cross = null;
      const rx = -fz, rz = fx;
      for (const car of g.traffic.cars) {
        const av = car.vehicle; if (!av?.position || av === v) continue;
        const ap = av.position, dx = ap.x - p.x, dz = ap.z - p.z;
        const along = dx * fx + dz * fz;
        if (along < 0 || along > 12 + speed * 1.6) continue;
        const aq = av.quaternion; if (!aq) continue;
        if (Math.abs(-2 * (aq.x * aq.z + aq.w * aq.y) * fx - (1 - 2 * (aq.x * aq.x + aq.y * aq.y)) * fz) > 0.6) continue; // not crossing
        const sx = dx * rx + dz * rz; // + = right of our nose
        const vel = car.agent?.vel || av.body?.linvel?.() || { x: 0, z: 0 };
        const vs = vel.x * rx + vel.z * rz;
        const tArrive = along / Math.max(speed, 3);
        const tCross = vs * sx < 0 ? Math.abs(sx) / Math.abs(vs) : Infinity;
        if (Math.abs(sx) < d.halfWidth + 1.6 || (Math.abs(sx) < 14 && tCross < tArrive + 1.2)) { this.cross = { along, sx }; break; }
      }
      let best = null;
      for (const c of seen) {
        if (c.along < 3 || Math.abs(c.par) < 0.8 || c.closing < K.skimRel || c.along > 25 + c.closing * 1.6) continue;
        if (c.lat < -12.5 || c.lat > 4.5) continue; // not on our road (the line runs 4 m right of the centreline of a 16 m road)
        if (best && c.along > best.along) continue;
        const need = d.halfWidth + c.hw + K.skimGap;
        const sides = [c.lat - need, c.lat + need].filter((o) => o >= lmin && o <= lmax)
          .filter((o) => !seen.some((x) => x !== c && x.along > -6 && x.along < c.along + 15 && Math.abs(x.lat - o) < d.halfWidth + x.hw + 0.6))
          .sort((a2, b2) => Math.abs(a2 - d.offset) - Math.abs(b2 - d.offset));
        // Only passes we can line up in time: the racer moves its offset at 2.5 m/s, plus about 0.6 s of steering lag.
        if (sides.length && Math.abs(sides[0] - d.offset) / 2.5 + 0.6 < c.along / c.closing) best = { ...c, target: sides[0] };
      }
      // Log each attempt: closest clear gap reached, closing speed, and whether the game counted it.
      const cur = this.skimRec;
      if (cur) {
        const c = seen.find((x) => x.ag === cur.ag);
        if (c && c.along > -6) { const gap = Math.abs(c.lat - d.lat) - d.halfWidth - c.hw; if (Math.abs(c.along) < 3) cur.minGap = Math.min(cur.minGap, gap); }
        else { (g.__skimLog ||= []).push({ kind: cur.kind, minGap: +cur.minGap.toFixed(2), closing: Math.round(cur.closing), counted: g.events.run?.count2 > cur.n0 }); this.skimRec = null; }
      }
      if (best && !this.skimRec) this.skimRec = { ag: best.ag, kind: best.par < 0 ? 'oncoming' : 'same', minGap: 99, closing: best.closing, n0: g.events.run?.count2 ?? 0 };
      this.skim = best;
      d.homeOffset = best ? best.target : 0;
      if (!best) return ctx;
      return { ...ctx, agents: ctx.agents.filter((a) => a !== best.ag) };
    },
    pressR() {
      if (!g.events.resetToCheckpoint()) v.recover();
      this.tries = 0; this.sideT = 0; this.rev = 0; this.stuckT = 0; d.idx = -1;
      stats.resets++;
    },
    dodge(inp, speed) {
      const b = d.blockedBy;
      if (!b || speed > K.dodgeMax) return;
      const q = v.quaternion, ap = b.vehicle.position, p = v.position;
      const rx = 1 - 2 * (q.y * q.y + q.z * q.z), rz = 2 * (q.x * q.z - q.w * q.y);
      const lat = Math.abs((ap.x - p.x) * rx + (ap.z - p.z) * rz);
      if (lat > d.halfWidth + (b.halfWidth ?? 1) + K.dodgeGap) { inp.throttle = 1; inp.brake = 0; } // already beside it: keep going
    },
    // Drift like a keyboard player: turn in, handbrake, then throttle with the steering centred and let the
    // game's countersteer assist hold the slide until the car lines up with the next street.
    // (Keyboard steer: + = right. The AI's steerAngle: + = left.)
    drift(dt, inp, speed) {
      const q = v.quaternion;
      const fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
      const key = (steer, throttle, handbrake = 0) => { inp.steerAngle = null; inp.steer = steer; inp.throttle = throttle; inp.brake = 0; inp.handbrake = handbrake; };
      if (K.donut) { // circle in place (a junction): handbrake once, then full lock and throttle
        this.dt_ = (this.dt_ || 0) + dt;
        if (this.dt_ < 3) return key(0, 0.7); // straight up the street into the junction
        return key(K.donutSteer ?? -1, this.dt_ < 3.5 ? 0.6 : K.donutThr ?? 1, this.dt_ < 3.5 ? 1 : 0);
      }
      if (this.phase === 'entry' || this.phase === 'slide') {
        this.pt += dt;
        const tp = T.pointAt(d.s + 10);
        const err = Math.abs(Math.atan2(fx * tp.hz - fz * tp.hx, fx * tp.hx + fz * tp.hz)); // heading vs the street
        if (this.phase === 'entry') {
          key(this.dir * K.entrySteer, K.entryThr, 1);
          if (this.pt > K.hbTime) { this.phase = 'slide'; this.pt = 0; }
          return;
        }
        key(0, 1);
        if ((this.pt > 0.4 && err < 0.3) || this.pt > 3.5 || Math.abs(v.bodySlipAngle || 0) > 1.3) { this.phase = 'follow'; this.cool = 1.2; }
        return;
      }
      this.cool = Math.max(0, (this.cool || 0) - dt);
      const ahead = 6 + speed * 0.7;
      if (this.cool === 0 && speed > 9 && T.maxCurvatureAhead(d.s, ahead) > K.kCorner) {
        const a = T.pointAt(d.s), b = T.pointAt(d.s + ahead + 20);
        const cross = a.hx * b.hz - a.hz * b.hx; // which way the road turns
        this.dir = cross > 0 ? 1 : -1; // keyboard: + = right
        this.phase = 'entry'; this.pt = 0;
      }
    },
  };
  if (mode === 'dodge') d.vmax = K.dodgeV; // cruise and weave, like a player hunting near misses
  g.__auto = bot;
  return T.length;
}, { pace, points, opts, mode });
const autopilotOff = () => G(() => { const g = window.__cruise; g.__auto = null; g.vehicle.input.steerAngle = null; });
const stopCar = async () => {
  await autopilotOff();
  await page.keyboard.down('KeyS');
  await waitSimUntil(() => Math.abs(window.__cruise.vehicle.forwardSpeed) < 0.5, 8);
  await page.keyboard.up('KeyS');
};
/** Brake to a stop while steering along the road ahead (a player keeps the car in lane while stopping). */
const brakeInLane = async () => {
  const pts = await G(() => {
    const g = window.__cruise, v = g.vehicle, p = v.position;
    const f = new p.constructor(0, 0, -1).applyQuaternion(v.quaternion);
    const r = g.roadGraph.route({ x: p.x, z: p.z }, { x: p.x + f.x * 160, z: p.z + f.z * 160 }, { x: f.x, z: f.z });
    return r && r.points.length >= 2 ? [{ x: p.x, z: p.z }, ...r.points] : null;
  });
  if (!pts) return stopCar();
  await autopilot(1.0, pts, { offset: 4 });
  await G(() => { window.__cruise.__auto.d.vmax = 0; }); // the racer's speed control brakes; its steering keeps the line
  await waitSimUntil(() => Math.abs(window.__cruise.vehicle.forwardSpeed) < 1 || window.__cruise.vehicle.damage.failed, 10);
  await stopCar();
};
const money = () => G(() => ({ money: window.__cruise.wallet.money, earned: window.__cruise.wallet.earned }));
const marker = (id) => G((id) => { const pl = window.__cruise.events.places.find((p) => p.eventId === id); return { x: pl.x, z: pl.z }; }, id);

/** Drive from where the car is to an event marker along the GPS route, in traffic; returns the leg. */
/** Repair and refuel when needed, as a player would at a repair shop / fuel station: counts a 60 s detour plus the service. */
async function serviceIfNeeded(when) {
  const st = await G(() => window.carState());
  if (!(st.failed || st.condition < 35 || st.fuel < 15)) return 0;
  await G(() => { const g = window.__cruise; g.repairVehicle(); g.vehicle.fuel?.refill?.(); if (g.vehicle.fuel && !g.vehicle.fuel.refill) g.vehicle.fuel.litres = g.vehicle.fuel.cfg.tank; });
  log(`  service ${when} (${JSON.stringify(st)}): counted 68 s`);
  return 60 + 8;
}

async function travel(id) {
  const service = await serviceIfNeeded('before the leg');
  const to = await marker(id);
  // An event can end at full speed (a sprint's finish line): brake to a stop before planning the drive,
  // as a player would. Before this, the Street Racer left Neon Sprint's finish at 138 km/h, 10 m before a
  // sharp right turn, and hit a pole in the block (engine failure in every Street Racer pass).
  const t00 = await sim();
  if (!NO_TRAVEL && Math.abs(await G(() => window.__cruise.vehicle.forwardSpeed)) > 1) await brakeInLane();
  const braking = (await sim()) - t00;
  const leg = NO_TRAVEL ? null : await G((to) => {
    const g = window.__cruise, p = g.vehicle.position;
    const f = new g.vehicle.position.constructor(0, 0, -1).applyQuaternion(g.vehicle.quaternion);
    const r = g.roadGraph.route({ x: p.x, z: p.z }, to, { x: f.x, z: f.z });
    return r ? { points: r.points, length: r.length } : null;
  }, to);
  const m0 = await money(), t0 = await sim();
  if (process.env.TELEMETRY && leg) { await G(() => { window.__cruise.__impacts = []; window.__cruise.__trail = []; }); log('  route', JSON.stringify(leg.points.map((q) => [Math.round(q.x), Math.round(q.z)]))); }
  let driven = false;
  if (leg && leg.points.length >= 2 && leg.length > 60) {
    await autopilot(Math.min(PACE, 0.85), leg.points, { offset: 4 });
    // A broken-down car ends the drive at once (a player would call for a repair, not keep pushing).
    driven = await waitSimUntil((to) => { const v = window.__cruise.vehicle, p = v.position; return Math.hypot(p.x - to.x, p.z - to.z) < 18 || v.damage.failed; }, Math.max(60, leg.length / 5), 1500000, to);
    if (await G(() => window.__cruise.vehicle.damage.failed)) driven = false;
    await stopCar();
  }
  if (!driven && leg) log('  leg not finished:', JSON.stringify(await G((to) => { const g = window.__cruise, p = g.vehicle.position; return { left: Math.round(Math.hypot(p.x - to.x, p.z - to.z)), speed: g.vehicle.forwardSpeed.toFixed(1), ...carState() }; }, to)));
  if (process.env.TELEMETRY && leg) for (const im of await G(() => window.__cruise.__impacts || [])) if (im.lost > 0 || im.dv > 4) log('  impact', JSON.stringify(im));
  if (process.env.TRAIL && leg) log('  trail [t,x,z,v,s,lat,steer,thr,brk,blocked]', JSON.stringify((await G(() => { const g = window.__cruise, tr = g.__trail; g.__trail = null; return tr; })).slice(0, Number(process.env.TRAIL))));
  const t = (await sim()) - t0 + braking, m1 = await money();
  // Markers on the highway link roads are off the street grid: finish the leg by placing the car.
  await G((id) => {
    const g = window.__cruise, pl = g.events.places.find((p) => p.eventId === id), e = g.events.zoneAt(pl.x, pl.z).event;
    g.vehicle.reset(new g.vehicle.position.constructor(pl.x, 1, pl.z), e.marker.yaw);
    g.cameraRig.initialized = false;
  }, id);
  await waitSim(0.5);
  return { to: id, metres: Math.round(leg?.length || 0), seconds: +t.toFixed(1), reached: driven, skillCash: m1.earned - m0.earned, service };
}

/** Start the event at the marker the car is in; returns once it is running. */
async function startEvent() {
  for (let attempt = 0; attempt < 3; attempt++) {
    await waitSim(0.6);
    await page.keyboard.press('KeyF');
    await page.waitForTimeout(400);
    const ok = await G(() => { const b = document.querySelector('#btn-event-start'); if (!b) return false; b.click(); return true; });
    if (ok && (await waitSimUntil(() => window.__cruise.events.run?.phase === 'running', 8))) return true;
    // zone null = the car is outside the marker; nearCar = metres to the closest traffic car (a push moves it out).
    log('  start failed:', JSON.stringify(await G(() => { const g = window.__cruise, p = g.vehicle.position; const near = Math.min(999, ...g.traffic.cars.map((c) => Math.hypot(c.vehicle.position.x - p.x, c.vehicle.position.z - p.z))); return { zone: g.interactions.zone?.kind ?? null, p: [Math.round(p.x), Math.round(p.z)], nearCar: +near.toFixed(1), speed: g.vehicle.forwardSpeed.toFixed(1), paused: g.paused, menu: g.menu.active, dialog: document.querySelector('#dialog.show .dlg-title')?.textContent ?? null, run: !!g.events.run }; })));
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
// LAUNCH="x,z,yawDeg,m/s" (dev): start the first drive from a given position, heading and speed, to recreate
// how an event left the car (e.g. LAUNCH="330,92,-90,38" is Neon Sprint's finish at full speed, heading east).
if (process.env.LAUNCH) {
  const [x, z, yawDeg, sp] = process.env.LAUNCH.split(',').map(Number);
  await G(([x, z, yaw, sp]) => { const v = window.__cruise.vehicle; v.reset(new v.position.constructor(x, 1, z), yaw); v.body.setLinvel({ x: -Math.sin(yaw) * sp, y: 0, z: -Math.cos(yaw) * sp }, true); }, [x, z, (yawDeg * Math.PI) / 180, sp]);
  await waitSim(0.1);
  log('launch', JSON.stringify(await G(() => { const v = window.__cruise.vehicle; return { p: [Math.round(v.position.x), Math.round(v.position.z)], v: +v.forwardSpeed.toFixed(1) }; })));
}
const tStart = await sim();
for (const id of EVENTS) {
  const leg = await travel(id);
  report.legs.push(leg);
  log(`travel -> ${id}: ${leg.metres} m in ${leg.seconds} s${leg.reached ? '' : ' (placed)'}, skill cash $${leg.skillCash}`);
  leg.service += await serviceIfNeeded('after the leg, before the event'); // a car that broke down on the way can't start an event
  const m0 = await money(), t0 = await sim();
  if (!(await startEvent())) { log(`${id}: could not start`); continue; }
  const type = await G(() => window.__cruise.events.run.type);
  let r = null, note = '';
  if (type === 'drift') {
    // An over-driving lap of an Ironworks block: the AI line at a pace above grip, plus handbrake flicks at corners.
    const pts = await G(async () => { const { lineAt } = await import('/src/world/Layout.js'); const x0 = lineAt(8), x1 = lineAt(9), z0 = lineAt(4), z1 = lineAt(5); return [{ x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }, { x: x0, z: z0 }]; });
    if (TUNE.donut) await G(async () => { const { lineAt } = await import('/src/world/Layout.js'); const g = window.__cruise; g.vehicle.reset(new g.vehicle.position.constructor(lineAt(9), 1, lineAt(4) + 40), 0); }); // 40 m south of a junction, heading north into it
    await autopilot(1.0, pts, { closed: true, offset: 4 }, 'drift');
    note = 'drift mode';
    if (process.env.TELEMETRY) for (let i = 0; i < 30 && (await G(() => !!window.__cruise.events.run)); i++) { await waitSim(2); log('   ', JSON.stringify(await G(() => { const g = window.__cruise, r = g.events.run, v = g.vehicle; return r && { t: r.t.toFixed(0), score: Math.round(r.score), chain: Math.round(r.chain), v: v.forwardSpeed.toFixed(0), beta: (v.bodySlipAngle || 0).toFixed(2), cond: Math.round(v.damage.overall * 100), warn: r.warn }; }))); }
    r = await result(70);
  } else if (type === 'dodge') {
    // Laps of a downtown loop around the marker (streets 2-6 by 3-5, west of the canal): long two-way
    // straights with traffic, which is where a player hunts near misses.
    const pts = await G(async () => { const { lineAt } = await import('/src/world/Layout.js'); return [[6, 5], [2, 5], [2, 3], [6, 3]].map(([i, j]) => ({ x: lineAt(i), z: lineAt(j) })); });
    await autopilot(1.0, pts, { closed: true, offset: 4, laneLeft: 3.9, laneRight: 2.2 }, 'dodge');
    note = 'dodge mode';
    if (process.env.TELEMETRY) for (let i = 0; i < 100 && (await G(() => !!window.__cruise.events.run)); i++) { await waitSim(1); log('   ', JSON.stringify(await G(() => { const g = window.__cruise, r = g.events.run, v = g.vehicle; return r && { t: r.t.toFixed(0), n: r.count2, v: v.forwardSpeed.toFixed(0), cond: Math.round(v.damage.overall * 100), blk: !!g.__auto?.d.blockedBy, skim: g.__auto?.skim ? `${g.__auto.skim.par < 0 ? 'oncoming' : 'same'} ${Math.round(g.__auto.skim.along)}m` : '', cross: !!g.__auto?.cross, p: [Math.round(v.position.x), Math.round(v.position.z)], s: Math.round(g.__auto?.d.s ?? 0), k: +(g.__auto?.track.maxCurvatureAhead(g.__auto.d.s, 20) ?? 0).toFixed(3), nearest: (() => { let b = null; for (const c of g.traffic.cars) { const q = c.vehicle.position, dd = Math.hypot(q.x - v.position.x, q.z - v.position.z); if (!b || dd < b) b = dd; } return b?.toFixed(1); })(), off: g.__auto?.d.offset.toFixed(1), lat: g.__auto?.d.lat.toFixed(1) }; }))); }
    r = await result(100);
    if (process.env.TELEMETRY) log('    skims', JSON.stringify(await G(() => window.__cruise.__skimLog || [])));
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
    if (process.env.TELEMETRY) for (let i = 0; i < 80 && (await G(() => !!window.__cruise.events.run)); i++) { await waitSim(4); log('   ', JSON.stringify(await G(() => { const g = window.__cruise, r = g.events.run, v = g.vehicle, b = g.__auto; return r && { t: r.t.toFixed(0), s: Math.round(b.d.s), lat: b.d.lat.toFixed(1), v: v.forwardSpeed.toFixed(0), rev: b.rev > 0, tries: b.tries, cond: Math.round(v.damage.overall * 100), p: [Math.round(v.position.x), Math.round(v.position.z)], stats: g.__botStats }; }))); }
    r = await result(400);
  }
  const t = (await sim()) - t0, m1 = await money();
  const row = { id, type, seconds: +t.toFixed(1), title: r?.title || 'not finished', reward: r?.reward || 0, bonus: r?.bonus || 0, paid: m1.earned - m0.earned, note, lines: r?.lines || [], after: await G(() => window.carState()) };
  report.events.push(row);
  log(`${id}: ${row.title} in ${row.seconds} s, paid $${row.paid} (prize $${row.reward - row.bonus} + bonus $${row.bonus}) ${note} · car ${JSON.stringify(row.after)}\n    ${row.lines.join(" | ")}`);
  await waitSim(0.5);
}
report.serviceSec = report.legs.reduce((a, l) => a + (l.service || 0), 0); // repair-shop / fuel-station stops a player would make
report.totalSim = +((await sim()) - tStart + report.serviceSec).toFixed(1);
report.bot = await G(() => window.__cruise.__botStats || {});
report.money = await money();
report.errors = errors.slice(0, 5);
report.fps = await G(() => window.__cruise.hud?.fps ?? null);
writeFileSync(`tests/tmp/playtest-${CAR}.json`, JSON.stringify(report, null, 2));
log(`\n${CAR}: earned $${report.money.earned} in ${(report.totalSim / 60).toFixed(1)} min of game time ($${Math.round(report.money.earned / (report.totalSim / 60))}/min), bot ${JSON.stringify(report.bot)}, errors ${errors.length}`);
await browser.close();
