// Police pursuit scenarios (headless, real roads, real physics for the cruisers).
//  1. sight: a cone ahead of the car with a range, blocked by buildings; unseen offences go unnoticed
//  A. a chase through turns: no teleporting, no leaving the streets, catches up
//  B. a player who stops is surrounded and busted
//  C. a player who breaks the line of sight gets away; the police search where they last saw them
//  D. waves: more units with more stars, placed out of the player's sight, gone again afterwards
//  E. cutting off: units reach junctions ahead of the player; a real car driven flat out gets caught
//  F. they follow off the street grid, and chase on the Coast Highway
// Run: npm run test:pursuit
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { SPORT_COUPE } from '../src/vehicle/VehicleConfig.js';
import { GRID } from '../src/world/City.js';
import { TrafficSystem } from '../src/traffic/TrafficSystem.js';
import { createCity, addHighwayColliders } from './helpers/world.mjs';
import { SIGHT, canSee } from '../src/traffic/PoliceVision.js';
import { UNITS } from '../src/traffic/PoliceForce.js';
import { roadAt, planFrom, wayTo } from '../src/traffic/RoadPlan.js';
import { highwayGeo } from '../src/traffic/HighwayRoute.js';
import { Track } from '../src/game/Track.js';
import { RaceDriver } from '../src/game/RaceDriver.js';
import { CAR_BY_ID } from '../src/vehicle/Cars.js';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const frame = 1 / 60;

async function setup(seed, extraCars = 6, cfg = SPORT_COUPE) {
  const w = await createCity();
  const L = w.roadLines;
  const player = new Vehicle(w.physics, cfg, new THREE.Vector3(L[3] + 6, 0.8, L[4] + 40), 0);
  const traffic = new TrafficSystem(w.physics, w.net, w.signals, player, seed);
  traffic.setDensity(0); traffic.target = extraCars + 1;
  const events = [];
  traffic.onPursuit = (e, d) => events.push({ e, ...d, t: traffic.time });
  // One cruiser 90 m behind the player, in the same road (southbound lane behind a northbound player).
  const pos = L[4] + 130;
  const cop = traffic.spawnAt({ start: { axis: 'z', r: 3, dir: -1, lane: 1, pos }, x: L[3] + 6, z: pos, yaw: 0 }, 'police', 'normal');
  for (const lc of [...cop.driver.route.laneChanges]) cop.driver.route.cancelLaneChange(lc);
  traffic.fill();
  // Contacts of the cruiser with anything that is not a car/ground (buildings, poles).
  const stat = { staticHits: 0 };
  w.physics.onContactForce((a, b) => {
    const mine = a === cop.vehicle.collider ? b : b === cop.vehicle.collider ? a : null;
    if (mine && !traffic.isTrafficCollider(mine) && mine !== player.collider) { stat.staticHits++; }
  });
  return { w, L, player, traffic, cop, events, stat };
}
const step = (s, drive) => {
  const dt = s.w.physics.dt;
  s.traffic.update(frame); s.w.signals.update(frame);
  for (let k = 0; k < 2; k++) {
    drive?.(dt);
    s.traffic.preStep(dt); s.player.step(dt); s.w.physics.step(); s.player.postStep(); s.traffic.postStep();
  }
};
/** Drive the player along waypoints at a set speed by steering its velocity (a scripted "driver"). */
function pathDriver(s, pts, speed) {
  let i = 0;
  return () => {
    const p = s.player.position;
    while (i < pts.length - 1 && Math.hypot(pts[i].x - p.x, pts[i].z - p.z) < 8) i++;
    const t = pts[i];
    const dx = t.x - p.x, dz = t.z - p.z, d = Math.hypot(dx, dz) || 1;
    const v = s.player.body.linvel();
    // At the end of the route the "driver" stops, as a player would (commanding speed into whatever is
    // there would make the car read as moving while it is pinned in place).
    if (i === pts.length - 1 && d < 8) { s.player.body.setLinvel({ x: 0, y: v.y, z: 0 }, true); return; }
    s.player.body.setLinvel({ x: (dx / d) * speed, y: v.y, z: (dz / d) * speed }, true);
    const yaw = Math.atan2(-dx, -dz);
    s.player.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    s.player.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  };
}

// ONLY=A,C runs just those parts.
const part = (k) => !process.env.ONLY || process.env.ONLY.split(',').includes(k);

// ---------------------------------------------------------------- 1. sight and planning
if (part('1')) {
  const s = await setup(100, 0);
  const { L, player, traffic, cop, w } = s;
  const sees = (x, z, sight = SIGHT.patrol) => canSee(w.physics, cop.vehicle, 0, -1, { x, y: 0.8, z }, sight);
  cop.vehicle.reset(new THREE.Vector3(L[3] + 6, 0.6, L[5] - 14), 0); // facing north (-z)
  w.physics.step(); // (ray casts need one step)
  const cz = L[5] - 14, R = SIGHT.patrol.range;
  check('sight: sees a car ahead inside its range, not beyond it', sees(L[3] + 2, cz - R + 3) && !sees(L[3] + 2, cz - R - 4), `range ${R} m`);
  check('sight: does not see behind it, but notices what is right beside it', !sees(L[3] + 6, cz + 30) && sees(L[3] + 2, cz + 3));
  check('sight: not outside the cone', !sees(L[3] - 5, cz - 5.5), `half angle ${(SIGHT.patrol.half * 57.3).toFixed(0)} deg`);
  check('sight: buildings block the view (within range and angle)', !sees(L[3] + 36, cz - 72, SIGHT.chase) && Math.hypot(30, 72) < SIGHT.chase.range);
  const fan = traffic.police.blips()[0].fan;
  check('minimap: the drawn cone is cut off at the buildings', fan[6] > R - 1 && fan[0] < 45 && fan[12] < 45, `ahead ${fan[6].toFixed(0)} m, edges ${fan[0].toFixed(0)} / ${fan[12].toFixed(0)} m`);
  // Offences only count when a cruiser sees them.
  player.reset(new THREE.Vector3(L[3] + 6, 0.8, cz + 40), 0);
  traffic.reportViolation('red light');
  check('a red light nobody saw starts nothing', !traffic.pursuit.active);
  player.reset(new THREE.Vector3(L[3] + 6, 0.8, cz - 40), 0);
  traffic.reportViolation('red light');
  check('the same in front of a cruiser starts a chase', traffic.pursuit.active && cop.pursuit);
  traffic.endPursuit('escaped');
  const a = planFrom(L, 3, 3, 3, { x: L[6], z: L[0] });
  check('planner: shortest way through the grid (six blocks, one turn)', Math.abs(a.cost - (6 * 88 + 14)) < 1, `${a.cost} m`);
  const b = wayTo(L, 'z', 3, -1, L[4] + 40, { x: L[3], z: L[4] + 80 });
  check('planner: knows that turning round is shorter when the goal is behind', b.back < 60 && b.ahead > 300, JSON.stringify(b));
}

// ---------------------------------------------------------------- A. chase
if (part('A')) {
  const s = await setup(101);
  const { L, player, traffic, cop } = s;
  // North along x = L[3]+6, right (east) at the z = L[2] junction, then north again: a few turns.
  const route = [
    { x: L[3] + 6, z: L[2] + 20 }, { x: L[3] + 12, z: L[2] + 6 }, { x: L[4] + 20, z: L[2] + 6 },
    { x: L[4] + 6, z: L[2] - 20 }, { x: L[4] + 6, z: L[0] + 40 },
  ];
  const drive = pathDriver(s, route, 17);
  traffic.reportViolation('red light');
  check('pursuit: a violation starts a pursuit with a nearby cruiser', traffic.pursuit.active && cop.pursuit && cop.siren && s.events[0]?.e === 'start');
  let off = 0;
  let maxJump = 0, prev = cop.vehicle.position.clone(), minDist = Infinity, samples = 0;
  const speeds = [];
  for (let f = 0; f < 60 * 55; f++) {
    step(s, drive);
    const p = cop.vehicle.position;
    maxJump = Math.max(maxJump, p.distanceTo(prev)); prev.copy(p);
    if (traffic.pursuit.active) {
      minDist = Math.min(minDist, Math.hypot(p.x - player.position.x, p.z - player.position.z));
      speeds.push(cop.vehicle.speed);
    }
    if (roadAt(L, p.x, p.z).off > 9) off++;
    samples++;
    if (!traffic.pursuit.active && f > 60) break;
  }
  const dmg = 1 - cop.vehicle.damage.overall;
  console.log('A:', { pursuitEnded: !traffic.pursuit.active, outcome: traffic.pursuit.outcome, minDist: +minDist.toFixed(1), maxJumpPerFrame: +maxJump.toFixed(2), offStreet: off, staticHits: s.stat.staticHits, damage: +dmg.toFixed(2), peakSpeed: +Math.max(...speeds).toFixed(1) });
  check('pursuit: the cruiser speeds up (peak > 24 m/s)', Math.max(...speeds) > 24, `${Math.max(...speeds).toFixed(1)}`);
  check('pursuit: it catches up with the player (< 30 m)', minDist < 30, `${minDist.toFixed(1)} m`);
  check('pursuit: no teleporting (max 1.2 m per frame)', maxJump < 1.2, `${maxJump.toFixed(2)} m`);
  check('pursuit: stays on the streets', off < samples * 0.03, `${off} of ${samples} frames off the carriageway`);
  check('pursuit: no collision with buildings / poles', s.stat.staticHits === 0, `${s.stat.staticHits}`);
  check('pursuit: cruiser still roadworthy', dmg < 0.5, `${dmg.toFixed(2)}`);
}

// ---------------------------------------------------------------- B. busted
if (part('B')) {
  const s = await setup(102);
  const { L, player, traffic, cop } = s;
  traffic.reportViolation('speeding');
  // Player drives straight north a little, then stops and waits for the cruiser.
  const drive = pathDriver(s, [{ x: L[3] + 6, z: L[4] - 40 }], 12);
  let stopped = false, t = 0;
  for (let f = 0; f < 60 * 70 && traffic.pursuit.active; f++) {
    const near = player.position.z < L[4] - 30;
    if (near) stopped = true;
    step(s, stopped ? () => { player.input.brake = 1; player.input.handbrake = 1; player.input.throttle = 0; } : drive);
    t = f / 60;
    if (process.env.DEBUG && f % 90 === 0) console.log('  B t', t.toFixed(0), 'player', player.position.x.toFixed(0), player.position.z.toFixed(0), player.speed.toFixed(1), 'cop', cop.vehicle.position.x.toFixed(0), cop.vehicle.position.z.toFixed(0), cop.vehicle.speed.toFixed(1), cop.driver.waitingFor, 'gap', cop.driver.leaderGap.toFixed(1), 'busted', traffic.pursuit.busted.toFixed(2), 'esc', traffic.pursuit.escape.toFixed(2), 'near', traffic.pursuit.nearest.toFixed(0));
  }
  console.log('B:', { outcome: traffic.pursuit.outcome, seconds: +t.toFixed(1), events: s.events.map((e) => e.e + ':' + (e.outcome || e.reason)).join(' ') });
  check('busted: stopping next to the police ends the pursuit as busted', traffic.pursuit.outcome === 'busted', `${traffic.pursuit.outcome}`);
  check('busted: sirens off and cruisers back in normal traffic', !cop.siren && !cop.pursuit && !cop.driver.pursuit);
  // Six units around a stopped car, and afterwards they make room.
  traffic.violationCooldown = 0;
  traffic.police.maxUnits = 6;
  traffic.witness('hit a pedestrian');
  traffic.police.state.heat = 3;
  traffic.pursuit.busted = 0;
  const stay = () => { player.input.brake = 1; player.input.throttle = 0; };
  let around = 0;
  const close = (r) => traffic.cars.filter((c) => c.style === 'police' && Math.hypot(c.vehicle.position.x - player.position.x, c.vehicle.position.z - player.position.z) < r).length;
  for (let f = 0; f < 60 * 25; f++) { step(s, stay); if (traffic.pursuit.active) { traffic.pursuit.busted = 0; around = Math.max(around, close(13)); } }
  traffic.endPursuit('busted');
  traffic.suspendLaw = true;
  let clear = null;
  for (let f = 0; f < 60 * 30; f++) { step(s, stay); if (clear === null && close(14) === 0) clear = f / 60; }
  check('a stopped car is surrounded by several units', around >= 3, `${around} within 13 m`);
  check('after an arrest they drive off and leave the player room', clear !== null && clear < 22, `clear after ${clear} s`);
}

// ---------------------------------------------------------------- C. escape
if (part('C')) {
  const s = await setup(103, 3);
  const { L, player, traffic, cop } = s;
  traffic.police.maxUnits = 3;
  traffic.reportViolation('red light');
  check('escape: the chase is on', traffic.pursuit.active);
  // Get seen, then hide: the car is put into a far corner of the map, out of everybody's sight.
  for (let f = 0; f < 60 * 2; f++) step(s, pathDriver(s, [{ x: L[3] + 6, z: L[0] }], 20));
  const last = { x: player.position.x, z: player.position.z };
  const hide = new THREE.Vector3(L[9] + 6, 0.8, L[9] + 40);
  player.reset(hide, 0);
  let t = 0, went = Infinity, toHide = Infinity, full = null;
  for (let f = 0; f < 60 * 60 && traffic.pursuit.active; f++) {
    step(s); t = f / 60;
    for (const c of traffic.pursuit.cars) {
      const p = c.vehicle.position;
      went = Math.min(went, Math.hypot(p.x - last.x, p.z - last.z));
      toHide = Math.min(toHide, Math.hypot(p.x - hide.x, p.z - hide.z));
    }
    if (full === null && !traffic.pursuit.seen) full = t;
  }
  console.log('C:', { outcome: traffic.pursuit.outcome, seconds: +t.toFixed(1), nearestToLastSeen: +went.toFixed(0), nearestToHidingPlace: +toHide.toFixed(0) });
  check('escape: they lose sight within a second', full !== null && full < 1.2, `${full}`);
  check('escape: they go to where they last saw the player, not to where the player is', went < 60 && toHide > 300, `${went.toFixed(0)} m / ${toHide.toFixed(0)} m`);
  check('escape: staying hidden ends the chase', traffic.pursuit.outcome === 'escaped' && t > 4 && t < 25, `${traffic.pursuit.outcome} after ${t.toFixed(0)} s`);
  check('escape: cruisers return to normal driving', !cop.pursuit && !cop.siren && !cop.driver.pursuit);
  for (let f = 0; f < 60 * 20; f++) step(s);
  check('escape: traffic keeps running afterwards (no NaN)', traffic.cars.every((c) => Number.isFinite(c.vehicle.position.x + c.vehicle.position.z)));
}

// ---------------------------------------------------------------- D. waves
if (part('D')) {
  const s = await setup(104, 30);
  const { L, player, traffic } = s;
  const base = traffic.target;
  let shown = 0, sent = 0;
  const spawnAt = traffic.spawnAt.bind(traffic);
  traffic.spawnAt = (sp, type, per, extra) => {
    if (extra) { sent++; if (!traffic.police.hidden(sp.x, sp.z)) shown++; }
    return spawnAt(sp, type, per, extra);
  };
  traffic.reportViolation('speeding');
  const loop = pathDriver(s, Array.from({ length: 60 }, (_, i) => [[3, 1], [6, 1], [6, 7], [3, 7]][i % 4]).map(([i, j]) => ({ x: L[i] + 3, z: L[j] + 3 })), 26);
  const at = {};
  let maxUnits = 0;
  for (let f = 0; f < 60 * 45 && traffic.pursuit.active; f++) {
    step(s, loop);
    const n = traffic.pursuit.cars.size;
    maxUnits = Math.max(maxUnits, n);
    if (f === 60 * 5) at.five = n;
    if (f === 60 * 6) traffic.police.state.heat = Math.max(traffic.police.state.heat, 4);
    if (f === 60 * 14) at.fourteen = n;
  }
  console.log('D:', { after5s: at.five, after14s: at.fourteen, maxUnits, sent, shown, stars: traffic.pursuit.stars });
  check('waves: four units on the chase within 5 s', at.five >= UNITS[0], `${at.five}`);
  check('waves: at four stars at least eight are after you', at.fourteen >= 8, `${at.fourteen} after 8 more seconds`);
  check('waves: never more than twelve at this traffic setting', maxUnits <= 12, `${maxUnits}`);
  check('waves: nobody is put on the road in the player\'s view', sent > 0 && shown === 0, `${sent} sent, ${shown} in view`);
  if (traffic.pursuit.active) traffic.endPursuit('escaped');
  check('after the chase no siren is left on', !traffic.cars.some((c) => c.siren || c.pursuit));
  traffic.suspendLaw = true; // (the scripted car runs red lights)
  // They are only taken off the road where the player cannot see it happen, so this takes a while.
  let gone = null, pop = false;
  for (let f = 0; f < 60 * 80 && gone === null; f++) {
    const seen = traffic.cars.filter((c) => c.extra && !traffic.police.hidden(c.vehicle.position.x, c.vehicle.position.z));
    step(s, loop);
    if (seen.some((c) => !traffic.cars.includes(c) && Math.hypot(c.vehicle.position.x - player.position.x, c.vehicle.position.z - player.position.z) < 150)) pop = true;
    if (!traffic.extras) gone = f / 60;
  }
  check('after the chase the extra units leave, none vanishing in plain view', gone !== null && !pop, gone === null ? `${traffic.extras} left after 80 s` : `all gone after ${gone.toFixed(0)} s`);
}

// ---------------------------------------------------------------- E. cut off and caught
if (part('E')) {
  let ahead = 0, caught = 0, flips = 0;
  const res = [];
  for (const seed of [2, 7, 8]) {
    const s = await setup(110 + seed, 20, CAR_BY_ID.starter);
    const { L, player, traffic } = s;
    // A real car on real physics, driven by the race AI on a zigzag through town.
    const C = [[3, 5], [3, 2], [5, 2], [5, 4], [7, 4], [7, 7], [4, 7], [4, 3], [8, 3], [8, 8], [2, 8]].map(([i, j]) => ({ x: L[i], z: L[j] }));
    C[0].z = L[4] + 45;
    const rd = new RaceDriver(player, new Track(C, { offset: 4 }), { pace: 0.95 });
    rd.locked = false;
    const drive = (dt) => rd.update(dt, { agents: traffic.agents, place: () => false });
    traffic.reportViolation('red light');
    traffic.police.state.heat = 3;
    let t = 0;
    for (let f = 0; f < 60 * 75 && traffic.pursuit.active; f++) {
      step(s, drive); t = f / 60;
      const v = player.body.linvel(), sp = Math.hypot(v.x, v.z);
      if (sp > 10) for (const c of traffic.pursuit.cars) {
        const p = c.vehicle.position, dx = p.x - player.position.x, dz = p.z - player.position.z, d = Math.hypot(dx, dz);
        if (!c.cutDone && d < 40 && (dx * v.x + dz * v.z) / (d * sp) > 0.8) { c.cutDone = true; ahead++; }
        if (c.driver.flippedTime > 1) flips++;
      }
    }
    if (traffic.pursuit.outcome === 'busted') caught++;
    res.push(`${traffic.pursuit.outcome || 'running'} ${t.toFixed(0)} s`);
  }
  check('cut off: units show up in front of a fleeing car', ahead >= 3, `${ahead} times in 3 chases`);
  check('three stars: a car that just drives on is caught at least twice in three chases', caught >= 2, res.join(', '));
  check('no police car on its roof', flips === 0, `${flips}`);
}

// ---------------------------------------------------------------- F. off the grid and on the highway
if (part('F')) {
  const s = await setup(120, 0);
  const { L, player, traffic, cop } = s;
  traffic.police.maxUnits = 1;
  // North out of town: past the ring road onto open ground, where there are no lanes at all.
  player.reset(new THREE.Vector3(L[3] + 6, 0.8, L[1] - 20), 0);
  cop.vehicle.reset(new THREE.Vector3(L[3] + 6, 0.8, L[1] + 25), 0);
  traffic.reportViolation('red light');
  const drive = pathDriver(s, [{ x: L[3] + 6, z: L[0] + 5 }, { x: L[3] + 6, z: L[0] - 90 }, { x: L[3] + 70, z: L[0] - 120 }, { x: L[3] + 200, z: L[0] - 120 }], 18);
  let near = Infinity;
  for (let f = 0; f < 60 * 24 && traffic.pursuit.active; f++) {
    step(s, drive);
    if (player.position.z < L[0] - 60) near = Math.min(near, Math.hypot(cop.vehicle.position.x - player.position.x, cop.vehicle.position.z - player.position.z));
  }
  check('off the streets: the unit keeps following where the player drove', near < 15, `${near.toFixed(1)} m`);
}
if (part('F')) {
  const w = await createCity({ parked: false });
  addHighwayColliders(w.physics);
  const geo = highwayGeo(), u0 = 200, o = geo.laneOffset(1, 1), p0 = geo.at(u0, o), t0 = geo.tangent(u0);
  const player = new Vehicle(w.physics, SPORT_COUPE, new THREE.Vector3(p0.x, 0.8, p0.z), Math.atan2(-t0.x, -t0.z));
  const traffic = new TrafficSystem(w.physics, w.net, w.signals, player, 77);
  traffic.enableHighway();
  traffic.setDensity(12);
  const at = (u, lane) => { const q = geo.at(u, geo.laneOffset(1, lane)), t = geo.tangent(u); return { hwy: { dir: 1, lane, u }, x: q.x, z: q.z, yaw: Math.atan2(-t.x, -t.z) }; };
  traffic.spawnAt(at(u0 - 50, 1), 'police', 'normal');
  const s = { w, player, traffic };
  const drive = pathDriver(s, Array.from({ length: 300 }, (_, i) => geo.at(u0 + 10 + i * 10, o)), 36);
  traffic.playerHwyDist = 6;
  traffic.reportViolation('speeding');
  const started = traffic.pursuit.active;
  let near = Infinity, units = 0, close = 0, n = 0;
  for (let f = 0; f < 60 * 40 && traffic.pursuit.active; f++) {
    step(s, drive); n++;
    near = Math.min(near, traffic.pursuit.nearest);
    units = Math.max(units, traffic.pursuit.cars.size);
    if (traffic.pursuit.nearest < 40) close++;
  }
  check('highway: units join and catch up with a car at 130 km/h', started && units >= 3 && near < 14, `${units} units, nearest ${near.toFixed(1)} m, ${(100 * close / n).toFixed(0)}% of the time within 40 m`);
}
process.exit(failures ? 1 : 0);
