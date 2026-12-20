// Headless tests of the Stage 4 activity logic. Run: npm run test:race
//  1. Track: smooth closed / open lines, distances, projection, checkpoints, speed profile and braking points
//  2. Event data: eight events, every course on the roads (city line in the right-hand carriageway, highway
//     courses on the highway), markers, drop-offs and tokens on asphalt, medals
//  3. Saved progress: best results, medals, tokens and deliveries round-trip through storage
//  4. AI racers on the real city layout (buildings, kerbs, parked cars, signals): three rivals complete a lap
//     of Downtown Dash without being reset, in a believable time, and keep apart
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { CAR_BY_ID, restHeight } from '../src/vehicle/Cars.js';
import { createCity } from './helpers/world.mjs';
import { Track, J } from '../src/game/Track.js';
import { RaceDriver } from '../src/game/RaceDriver.js';
import { EVENTS, EVENT_BY_ID, DROPOFFS, tokenSpots, medalFor } from '../src/game/Events.js';
import { Progress } from '../src/game/Progress.js';
import { distToHighway } from '../src/world/Coast.js';
import { HALF, ROAD, PITCH, GRID } from '../src/world/Layout.js';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };

// ------------------------------------------------------------------ 1. Track
{
  const sq = new Track([J(3, 3.5), J(3, 6), J(6, 6), J(6, 3), J(3, 3)], { closed: true, offset: 4 });
  const straight = 4 * 3 * PITCH;
  check('closed track length is the square minus the rounded corners', sq.length < straight && sq.length > straight - 80, sq.length.toFixed(1));
  let maxStep = 0, maxTurn = 0;
  for (let i = 0; i < sq.pts.length; i++) {
    const a = sq.at(i), b = sq.at(i + 1);
    maxStep = Math.max(maxStep, Math.hypot(b.x - a.x, b.z - a.z));
    maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(a.hx * b.hz - a.hz * b.hx, a.hx * b.hx + a.hz * b.hz)));
  }
  check('points are evenly spaced and the line has no kinks', maxStep < 2.3 && maxTurn < 0.25, `step ${maxStep.toFixed(2)} m, turn ${maxTurn.toFixed(3)} rad`);
  const p = sq.pointAt(100);
  const pr = sq.project(p.x - p.hz * 1.5, p.z + p.hx * 1.5, -1);
  check('projection finds the distance and the side (+ = right)', Math.abs(pr.s - 100) < 2.1 && Math.abs(pr.lat - 1.5) < 0.2, `s ${pr.s.toFixed(1)} lat ${pr.lat.toFixed(2)}`);
  check('the line keeps to the right-hand carriageway (4 m right of the centre line)', Math.abs(sq.pts[0].x - (J(3, 0).x - 4)) < 0.01, `${sq.pts[0].x}`);
  const vs = sq.pts.map((q) => q.v);
  const corner = Math.min(...vs), fast = Math.max(...vs);
  check('speed profile: slow in the corners, fast on the straights', corner > 8 && corner < 17 && fast > 35, `${corner.toFixed(1)}..${fast.toFixed(1)} m/s`);
  let brakeOk = true;
  for (let i = 0; i < sq.pts.length; i++) {
    const a = sq.at(i), b = sq.at(i + 1);
    if (a.v * a.v - b.v * b.v > 2 * 6.5 * sq.step + 0.01) brakeOk = false;
  }
  check('braking points: never faster than can brake for the next point', brakeOk);
  const cps = sq.checkpoints(175, 3);
  check('checkpoints: evenly spread, the last one is the finish line', cps.length >= 5 && Math.abs(cps[cps.length - 1].s - sq.length) < 0.01, cps.map((c) => c.s.toFixed(0)).join(','));
  const open = new Track([J(2, 8.8), J(2, 7), J(4, 7)], { offset: 4 });
  check('open track: ends at the last point', Math.abs(open.length - (1.8 * PITCH + 2 * PITCH)) < 20 && open.checkpoints(150, 3).at(-1).s === open.length, open.length.toFixed(1));
  check('ideal time is finite and positive', open.idealTime() > 10 && open.idealTime() < 60, open.idealTime().toFixed(1));
}

// ------------------------------------------------------------------ 2. Event data
const onCityRoad = (x, z, margin = 0) => {
  const lines = Array.from({ length: GRID + 1 }, (_, i) => i * PITCH - HALF);
  const near = (c) => lines.some((l) => Math.abs(c - l) <= ROAD / 2 - margin);
  const inside = (c) => c >= -HALF - ROAD / 2 && c <= HALF + ROAD / 2;
  return (near(x) && inside(z)) || (near(z) && inside(x));
};
{
  check('eight events of seven kinds', EVENTS.length === 8 && new Set(EVENTS.map((e) => e.type)).size === 7);
  check('event ids are unique', new Set(EVENTS.map((e) => e.id)).size === EVENTS.length);
  for (const e of EVENTS.filter((q) => q.course)) {
    const T = new Track(e.course.corners, e.course);
    const highway = e.course.offset === 6;
    let bad = 0;
    for (const q of T.pts) {
      if (highway ? Math.abs(distToHighway(q.x, q.z) - 6) > 1.5 : !onCityRoad(q.x, q.z, 1.4)) bad++;
    }
    check(`${e.id}: the whole course is on the road`, bad === 0, `${bad} of ${T.pts.length} points off · ${T.length.toFixed(0)} m`);
  }
  const cityMarkers = EVENTS.filter((e) => onCityRoad(e.marker.x, e.marker.z));
  check('markers stand on roads (city streets or the highway link roads)', cityMarkers.length >= 6, `${cityMarkers.length} on city streets`);
  check('drop-offs are on city streets', DROPOFFS.every((d) => onCityRoad(d.x, d.z, 1)), `${DROPOFFS.length}`);
  const toks = tokenSpots();
  const keys = new Set(toks.map((t) => `${t.x.toFixed(1)},${t.z.toFixed(1)}`));
  check('40 tokens, all distinct and on roads', toks.length === 40 && keys.size === 40 && toks.every((t) => onCityRoad(t.x, t.z) || distToHighway(t.x, t.z) < 4));
  check('tokens are the same every time (saved ids stay valid)', JSON.stringify(tokenSpots()) === JSON.stringify(toks));
  check('medals: times lower-is-better, scores higher-is-better', medalFor(30, { gold: 35, silver: 55, bronze: 90 }, true) === 'gold' && medalFor(60, { gold: 35, silver: 55, bronze: 90 }, true) === 'bronze' && medalFor(95, { gold: 35, silver: 55, bronze: 90 }, true) === null && medalFor(2600, { bronze: 1200, silver: 2500, gold: 4000 }, false) === 'silver');
}

// ------------------------------------------------------------------ 3. Progress
{
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) };
  const p = new Progress(storage);
  const a = p.record('neon-sprint', { value: 60, lowerIsBetter: true, medal: 'bronze' });
  const b = p.record('neon-sprint', { value: 55, lowerIsBetter: true, medal: 'silver' });
  const c = p.record('neon-sprint', { value: 58, lowerIsBetter: true, medal: 'bronze' });
  check('first result is not a "new best", a faster one is, a slower one is not', !a.newBest && b.newBest && b.newMedal && !c.newBest && !c.newMedal);
  p.record('downtown-dash', { value: 120, lowerIsBetter: true, medal: 'silver', position: 2 });
  p.addToken(3); p.addToken(3); p.addToken(7); p.addDelivery();
  const q = new Progress(storage);
  check('progress round-trips through storage', q.get('neon-sprint').best === 55 && q.get('neon-sprint').medal === 'silver' && q.get('neon-sprint').done === 3 && q.get('downtown-dash').position === 2 && q.tokens.size === 2 && q.deliveries === 1);
  mem.set('project-cruise-events-v1', '{broken');
  check('corrupt saved data falls back to empty', new Progress(storage).tokens.size === 0);
}

// ------------------------------------------------------------------ 4. AI racers on the city layout
{
  const { physics } = await createCity();
  const e = EVENT_BY_ID['downtown-dash'];
  const T = new Track(e.course.corners, e.course);
  const ids = ['street', 'muscle', 'hatch'];
  const racers = ids.map((id, k) => {
    const cfg = CAR_BY_ID[id];
    const lat = k % 2 ? -1.2 : 1.2;
    const p = T.pointAt(-9 - k * 8);
    const v = new Vehicle(physics, cfg, new THREE.Vector3(p.x - p.hz * lat, restHeight(cfg) + 0.08, p.z + p.hx * lat), Math.atan2(-p.hx, -p.hz), { liteDamage: true });
    v.assists.autoReverse = false;
    v.assists.steering = false;
    const d = new RaceDriver(v, T, { pace: e.pace * [1, 0.975, 0.95][k], offset: lat });
    d.track_(v.position);
    d.lap = -1;
    return d;
  });
  const agents = racers.map((d) => ({ vehicle: d.vehicle, halfWidth: d.halfWidth, halfLength: d.halfLength }));
  const ctx = { agents, place: (veh, pos, yaw) => { pos.y = restHeight(veh.cfg) + 0.1; veh.reset(pos, yaw); return true; } };
  const dt = physics.dt;
  const done = {};
  let minGap = Infinity, t = 0, maxLat = 0;
  for (let st = 0; st < 150 * 120; st++) {
    if (t > 1) for (const d of racers) d.locked = false;
    for (const d of racers) { d.update(dt, ctx); d.vehicle.step(dt); }
    physics.step();
    for (const d of racers) d.vehicle.postStep();
    t += dt;
    if (t > 8) {
      for (let i = 0; i < racers.length; i++) for (let j = i + 1; j < racers.length; j++) {
        const a = racers[i].vehicle.position, b = racers[j].vehicle.position;
        minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
    for (const d of racers) {
      if (t > 3) maxLat = Math.max(maxLat, Math.abs(d.lat));
      if (d.progress >= T.length && !done[d.vehicle.cfg.id]) done[d.vehicle.cfg.id] = t;
    }
    if (Object.keys(done).length === racers.length) break;
  }
  const ideal = T.idealTime(e.pace);
  const times = Object.values(done);
  check('three AI racers complete a lap of Downtown Dash', times.length === 3, JSON.stringify(Object.fromEntries(Object.entries(done).map(([k, v]) => [k, v.toFixed(1)]))));
  check('lap times are believable (within 1.5x the ideal at their pace)', times.length === 3 && Math.max(...times) < ideal * 1.5 && Math.min(...times) > ideal * 0.9, `ideal ${ideal.toFixed(1)} s`);
  check('nobody had to be reset (no crash into kerbs, buildings or each other)', racers.every((d) => d.resets === 0), racers.map((d) => d.resets).join(','));
  check('they stay on the road (within 5 m of the line)', maxLat < 5, `${maxLat.toFixed(2)} m`);
  check('they keep apart once the field spreads out', minGap > 2.2, `${minGap.toFixed(2)} m`);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll race checks passed');
process.exit(failures ? 1 : 0);
