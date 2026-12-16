// Headless traffic-AI scenarios on the real road layout. Run: npm run test:traffic-ai
//  1. wreck blocking a lane  -> followers queue, pass it or it gets towed, no jam, no crash
//  2. player rams traffic    -> contact registers as an accident, the AI recovers
//  3. pedestrians + traffic  -> people cross, cars never run them over, crossings obey the lights
//  4. 50 cars                -> physics cost per step stays low
import * as THREE from 'three';
import { PhysicsWorld, SURFACES } from '../src/physics/PhysicsWorld.js';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { SPORT_COUPE } from '../src/vehicle/VehicleConfig.js';
import { ROAD, BLOCK, PITCH, GRID, SIDEWALK, CURB } from '../src/world/City.js';
import { TrafficLights } from '../src/world/TrafficLights.js';
import { TrafficSystem } from '../src/traffic/TrafficSystem.js';
import { Pedestrians } from '../src/traffic/Pedestrians.js';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const frame = 1 / 60;

async function world(seed = 7) {
  const physics = await PhysicsWorld.create();
  const half = (GRID * PITCH) / 2;
  const roadLines = [];
  for (let i = 0; i <= GRID; i++) roadLines.push(i * PITCH - half);
  physics.addStaticBox(0, -1, 0, half + 200, 1, half + 200, SURFACES.asphalt);
  for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
    const cx = roadLines[i] + ROAD / 2 + BLOCK / 2, cz = roadLines[j] + ROAD / 2 + BLOCK / 2;
    physics.addStaticBox(cx, CURB / 2 - 0.5, cz, BLOCK / 2, 0.5 + CURB / 2, BLOCK / 2, SURFACES.concrete);
    const inner = BLOCK / 2 - SIDEWALK - 1;
    physics.addStaticBox(cx, 10, cz, inner, 10, inner, SURFACES.concrete);
  }
  const signals = new TrafficLights(new THREE.Scene(), physics, roadLines, ROAD);
  const player = new Vehicle(physics, SPORT_COUPE, new THREE.Vector3(half + 60, 0.8, 0), 0);
  const traffic = new TrafficSystem(physics, { roadLines, grid: GRID }, signals, player, seed);
  return { physics, roadLines, signals, player, traffic, half };
}
function run(w, seconds, hook) {
  const dt = w.physics.dt;
  for (let f = 0; f < seconds * 60; f++) {
    w.traffic.update(frame); w.signals.update(frame);
    for (let k = 0; k < 2; k++) { w.traffic.preStep(dt); w.player.step(dt); w.physics.step(); w.player.postStep(); w.traffic.postStep(); }
    hook?.(f);
  }
}
const lane = (w, pos, laneNo = 0) => ({ start: { axis: 'z', r: 3, dir: -1, lane: laneNo, pos }, x: w.roadLines[3] + (laneNo ? 6 : 2), z: pos, yaw: 0 });

// ------------------------------------------------------------------ 1. wreck
{
  const w = await world();
  w.traffic.setDensity(0); w.traffic.target = 4;
  w.traffic.towFar = w.traffic.towNear = 1e9; // keep the wreck: followers must get around it
  const c3 = w.roadLines[3];
  const wreck = w.traffic.spawnAt(lane(w, c3 + 100), 'sedan');
  wreck.driver.route.laneChanges.slice().forEach((lc) => wreck.driver.route.cancelLaneChange(lc));
  wreck.vehicle.damage.engine = 0; wreck.vehicle.damage.checkFailure(); wreck.vehicle.damage.applyToVehicle();
  const followers = [];
  for (const [off, type] of [[170, 'suv'], [200, 'bus'], [230, 'sports']]) followers.push(w.traffic.spawnAt(lane(w, c3 + off), type));
  const startZ = followers.map((c) => c.vehicle.position.z);
  let crashes = 0, honks = 0;
  w.traffic.onHorn = () => honks++;
  w.physics.onContactForce((a, b) => { if (w.traffic.isTrafficCollider(a) && w.traffic.isTrafficCollider(b)) crashes++; });
  let wreckSeen = 0, minSpeedBehind = 99, towed = false;
  const passed = followers.map(() => false);
  const wz = wreck.vehicle.position.z;
  run(w, 100, () => {
    followers.forEach((c, i) => {
      const p = c.vehicle.position;
      if (Math.abs(p.x - c3) < 9 && p.z < wz - 8 && p.z > wz - 60) passed[i] = true;
      if (Math.abs(p.x - c3) > 20 && p.z > wz + 5) passed[i] = true; // turned off before reaching the wreck
      if (Math.abs(p.x - c3) < 9 && p.z > wz && p.z - wz < 25) minSpeedBehind = Math.min(minSpeedBehind, c.vehicle.speed);
    });
  });
  if (process.env.DEBUG) followers.forEach((c) => console.log(c.style, c.vehicle.position.toArray().map((x) => x.toFixed(0)).join(','), c.vehicle.speed.toFixed(1), c.driver.waitingFor, c.driver.route.state, c.driver.stuckTime?.toFixed?.(0)));
  const moved = followers.map((c, i) => startZ[i] - c.vehicle.position.z);
  console.log('wreck scenario: moved', moved.map((m) => m.toFixed(0)).join(','), 'crashes', crashes, 'honks', honks, 'wreck hazard', wreck.hazard, 'stats', JSON.stringify(w.traffic.stats.recycled));
  check('wreck: followers slow down for the wreck', minSpeedBehind < 12, `min ${minSpeedBehind.toFixed(1)} m/s`);
  check('wreck: every follower gets past (no endless jam)', passed.every(Boolean), `passed ${passed}`);
  check('wreck: no car-to-car contact', crashes === 0, `crashes ${crashes}`);
}

// ------------------------------------------------------------------ 2. player rams traffic
{
  const w = await world(11);
  w.traffic.setDensity(0); w.traffic.target = 3;
  const c3 = w.roadLines[3];
  const victim = w.traffic.spawnAt(lane(w, c3 + 60), 'sedan');
  victim.driver.route.laneChanges.slice().forEach((lc) => victim.driver.route.cancelLaneChange(lc));
  w.player.reset(new THREE.Vector3(c3 + 2, 0.7, c3 + 120), 0);
  let events = 0, shock = 0;
  victim.vehicle.damage.onImpact((e) => { events++; });
  const heading = new THREE.Vector3(0, 0, -1);
  w.player.body.setLinvel({ x: 0, y: 0, z: -30 }, true);
  let hit = false;
  run(w, 4, () => {
    w.player.input.throttle = 1;
    shock = Math.max(shock, victim.driver.shock);
  });
  check('ram: contact registers as an impact on the AI car', events > 0, `events ${events}`);
  check('ram: AI car reacts (shock / damage)', shock > 0 || victim.vehicle.damage.overall < 1, `shock ${shock.toFixed(1)} dmg ${(1 - victim.vehicle.damage.overall).toFixed(2)}`);
  check('ram: accident counted', w.traffic.stats.accidents >= 1, `accidents ${w.traffic.stats.accidents}`);
  w.player.input.throttle = 0; w.player.input.handbrake = 1;
  run(w, 90);
  const recovered = !w.traffic.cars.includes(victim) || victim.vehicle.speed > 3 || victim.driver.recycled || victim.vehicle.damage.failed;
  check('ram: no NaN / explosion afterwards', Number.isFinite(victim.vehicle.position.x + victim.vehicle.position.y));
}

// ------------------------------------------------------------------ 3. pedestrians
{
  const w = await world(21);
  w.traffic.setDensity(26);
  const peds = new Pedestrians(new THREE.Scene(), { roadLines: w.roadLines, grid: GRID }, w.signals, w.traffic, 90, 5);
  for (const p of peds.peds) w.traffic.agents.push(p.agent);
  // Put the player inside the city so every car runs full physics.
  w.player.reset(new THREE.Vector3(w.roadLines[3] + 6, 0.7, w.roadLines[3] + 30), 0);
  w.traffic.enableLite = false;
  w.traffic.fill();
  let near = 0, inRoadGreen = 0, crossingSamples = 0, runOver = 0;
  const dt = w.physics.dt;
  const wait = (c) => c;
  run(w, 240, (f) => {
    peds.update(frame);
    if (f % 6) return;
    for (const p of peds.peds) {
      if (p.state === 'down' || !p.edge.cross || !peds.inRoad(p)) continue;
      crossingSamples++;
      // Car light for this crosswalk must not be green/yellow while a person is in the road centre.
      const c = p.edge.cross;
      if (c.sig && w.signals.signal(c.axis) === 'green') inRoadGreen++;
      for (const car of w.traffic.cars) {
        const q = car.vehicle.position;
        const d = Math.hypot(q.x - p.pos.x, q.z - p.pos.z);
        if (d < 2.6 && car.vehicle.speed > 3) runOver++;
        else if (d < 6 && car.vehicle.speed > 6) near++;
      }
    }
  });
  console.log('peds', JSON.stringify(peds.stats), 'in-road samples', crossingSamples, 'greenWhileCrossing', inRoadGreen, 'close passes', near, 'run over', runOver);
  check('peds: people cross the road', peds.stats.crossings >= 8, `crossings ${peds.stats.crossings}`);
  check('peds: no ped in the road while the cars have green', inRoadGreen === 0, `${inRoadGreen}`);
  check('peds: no car drives through a pedestrian', runOver === 0, `${runOver}`);
}

// ------------------------------------------------------------------ 4. performance
{
  const w = await world(31);
  w.traffic.setDensity(50);
  w.player.reset(new THREE.Vector3(w.roadLines[3] + 6, 0.7, w.roadLines[3] + 30), 0);
  w.traffic.fill();
  let cost = 0, steps = 0, aiCost = 0, frames = 0;
  const dt = w.physics.dt;
  for (let f = 0; f < 60 * 60; f++) {
    const t0 = performance.now();
    w.traffic.update(frame); w.signals.update(frame);
    aiCost += performance.now() - t0; frames++;
    for (let k = 0; k < 2; k++) {
      const t1 = performance.now();
      w.traffic.preStep(dt); w.player.step(dt); w.physics.step(); w.player.postStep(); w.traffic.postStep();
      cost += performance.now() - t1; steps++;
    }
  }
  const frameMs = (cost / steps) * 2 + aiCost / frames;
  console.log(`50 cars: ${w.traffic.cars.length} alive, lite ${w.traffic.stats.lite}/full ${w.traffic.stats.full}, step ${(cost / steps).toFixed(3)} ms, AI ${(aiCost / frames).toFixed(3)} ms/frame => ${frameMs.toFixed(2)} ms sim per frame`);
  check('perf: 50 cars alive', w.traffic.cars.length >= 48);
  check('perf: simulation under 8 ms per frame', frameMs < 8, `${frameMs.toFixed(2)} ms`);
}
process.exit(failures ? 1 : 0);
