// Headless checks for AI traffic on the Coast Highway. Run: npm run test:highway
//  1. geometry: lane centres inside the carriageway, routes continuous around the loop
//  2. circulation: 18 cars, full physics, 90 s -> no crashes between them, no recycling, they stay in
//     their lanes on their own side, slow down in the corners, change lanes
//  3. passing: a fast car behind a slow one changes lane, passes and does not touch it
//  4. wrong-way player: the oncoming car brakes or swerves and honks
//  5. spawning share: the highway fills when the player is near it, stays light when they are downtown
//  6. police on the loop only chase a player who is on the highway
//  7. reactions: ramming a cruiser or hitting a pedestrian starts a pursuit; people scatter
//  8. beach promenade and pier walkers stay on their paths, clear of the highway and the sea
import * as THREE from 'three';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { SPORT_COUPE } from '../src/vehicle/VehicleConfig.js';
import { GRID } from '../src/world/City.js';
import { HWY } from '../src/world/Layout.js';
import { createCity, addHighwayColliders } from './helpers/world.mjs';
import { TrafficSystem } from '../src/traffic/TrafficSystem.js';
import { HighwayRoute, highwayGeo, HWY_LANES } from '../src/traffic/HighwayRoute.js';
import { Pedestrians } from '../src/traffic/Pedestrians.js';
import { walkways, distToHighway, PIER } from '../src/world/Coast.js';
import { EDGE, SHORE_Z } from '../src/world/Layout.js';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const frame = 1 / 60;
const geo = highwayGeo();

// ------------------------------------------------------------------ 1. geometry
{
  const hw = HWY.w / 2;
  check('lane centres sit between the median lines and the edge lines', HWY_LANES[0] - 1.0 > 0.95 && HWY_LANES[2] + 1.0 < hw - 0.4, HWY_LANES.join(', '));
  let worst = 0, maxGap = 0, side = true;
  for (const dir of [1, -1]) for (const lane of [0, 1, 2]) {
    const r = new HighwayRoute(geo, { dir, lane, u: 100 }, 28);
    r.ensure(geo.L + 50);
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1], b = r.pts[i];
      maxGap = Math.max(maxGap, Math.hypot(b.x - a.x, b.z - a.z));
      const pr = geo.project(b.x, b.z);
      worst = Math.max(worst, Math.abs(Math.abs(pr.o) - HWY_LANES[lane]));
      if (Math.sign(pr.o) !== -dir) side = false;
    }
  }
  check('routes go all the way round, points every ~4 m', maxGap < 4.6, `max step ${maxGap.toFixed(2)} m, loop ${geo.L.toFixed(0)} m`);
  check('route points stay on their lane centre (within 0.5 m)', worst < 0.5, `worst ${worst.toFixed(2)} m`);
  check('right-hand traffic: each direction keeps to its own carriageway', side);
  const r = new HighwayRoute(geo, { dir: 1, lane: 1, u: 0 }, 30);
  r.ensure(600);
  const vmin = Math.min(...r.pts.map((p) => p.v));
  check('corner speed limit below cruise, above a crawl', vmin > 14 && vmin < 20, `${(vmin * 3.6).toFixed(0)} km/h in the corner`);
}

async function world({ seed = 11, px = 0, pz = HWY.z0 + 40 } = {}) {
  const c = await createCity({ parked: false });
  addHighwayColliders(c.physics);
  const player = new Vehicle(c.physics, SPORT_COUPE, new THREE.Vector3(px, 0.8, pz), 0);
  const traffic = new TrafficSystem(c.physics, { roadLines: c.roadLines, grid: GRID, busStops: c.busStops }, c.signals, player, seed);
  traffic.enableHighway();
  traffic.recycleDistant = false;
  return { ...c, player, traffic };
}
function run(w, seconds, hook, playerDrive = null) {
  const dt = w.physics.dt;
  for (let f = 0; f < seconds * 60; f++) {
    w.traffic.update(frame); w.signals.update(frame);
    playerDrive?.(f);
    for (let k = 0; k < 2; k++) { w.traffic.preStep(dt); w.player.step(dt); w.physics.step(); w.player.postStep(); w.traffic.postStep(); }
    hook?.(f);
  }
}
const spawnHwy = (dir, lane, u) => {
  const o = geo.laneOffset(dir, lane), p = geo.at(u, o), t = geo.tangent(u);
  return { hwy: { dir, lane, u }, x: p.x, z: p.z, yaw: Math.atan2(-t.x * dir, -t.z * dir) };
};

// ------------------------------------------------------------------ 2. circulation
{
  const w = await world();
  w.traffic.enableLite = false; // everyone on full physics
  w.traffic.target = 18;
  const types = ['sedan', 'suv', 'pickup', 'sports', 'van', 'police'];
  const cars = [];
  for (let i = 0; i < 18; i++) {
    const dir = i % 2 ? 1 : -1;
    cars.push(w.traffic.spawnAt(spawnHwy(dir, i % 3, 40 + i * 55), types[i % types.length]));
  }
  let crashes = 0, wallHits = 0;
  w.physics.onContactForce((a, b) => {
    const ta = w.traffic.isTrafficCollider(a), tb = w.traffic.isTrafficCollider(b);
    if (ta && tb) crashes++;
    else if (ta || tb) wallHits++;
  });
  let offSide = 0, worstO = 0, samples = 0, speedSum = 0, cornerMax = 0, straightMax = 0;
  const t0 = performance.now();
  run(w, 90, (f) => {
    if (f % 30) return;
    for (const c of cars) {
      const p = c.vehicle.position, pr = geo.project(p.x, p.z);
      const dir = c.driver.route.dir;
      if (Math.sign(pr.o) !== -dir || Math.abs(pr.o) < 1.2 || Math.abs(pr.o) > 11.2) offSide++;
      worstO = Math.max(worstO, Math.abs(pr.o));
      if (f > 600) {
        samples++; speedSum += c.vehicle.speed;
        const k = geo.seg(pr.u).k;
        if (geo.corner(k) && k % 7 >= 2 && k % 7 <= 4) cornerMax = Math.max(cornerMax, c.vehicle.speed);
        else if (!geo.corner(k)) straightMax = Math.max(straightMax, c.vehicle.speed);
      }
    }
  });
  const ms = (performance.now() - t0) / (90 * 120);
  const st = w.traffic.stats.recycled;
  const recycled = Object.values(st).reduce((a, b) => a + b, 0);
  const moves = cars.reduce((n, c) => n + c.driver.laneMoves, 0);
  const avg = speedSum / Math.max(1, samples);
  const dist = cars.reduce((n, c) => n + c.driver.s, 0) / cars.length;
  check('no crashes between highway cars in 90 s', crashes === 0, `${crashes} contact events`);
  check('no car scraped the median or the rails', wallHits === 0, `${wallHits}`);
  check('every car stays on its own side, inside the edge lines', offSide === 0, `${offSide} bad samples, max |offset| ${worstO.toFixed(1)} m`);
  check('none had to be recycled (flipped / stuck / off route)', recycled === 0, JSON.stringify(st));
  check('highway speeds: average above 70 km/h', avg > 19.5, `${(avg * 3.6).toFixed(0)} km/h avg, ${(dist / 1000).toFixed(2)} km per car`);
  check('slower in the corners than on the straights', cornerMax < 21 && straightMax > 25, `corner max ${(cornerMax * 3.6).toFixed(0)}, straight max ${(straightMax * 3.6).toFixed(0)} km/h`);
  check('drivers change lanes (passing / keeping to their lane)', moves >= 5, `${moves} lane changes`);
  console.log(`  physics + AI: ${ms.toFixed(2)} ms per 120 Hz step for 18 full-physics cars + player`);
}

// ------------------------------------------------------------------ 3. passing a slow car
{
  const w = await world({ pz: HWY.z0 + 40 });
  w.traffic.enableLite = false;
  w.traffic.target = 2;
  // North straight runs from u≈110 to u≈1056 (path direction = east). Both in the middle lane.
  const slow = w.traffic.spawnAt(spawnHwy(1, 1, 300), 'van', 'cautious');
  const fast = w.traffic.spawnAt(spawnHwy(1, 1, 220), 'sports', 'normal');
  slow.driver.cruise = slow.driver.route.cruise = 13;
  for (const p of slow.driver.route.pts) p.v = Math.min(p.v, 13);
  slow.driver.prefLane = 1; slow.driver.keepTimer = 1e9;
  fast.driver.cruise = fast.driver.route.cruise = 30;
  for (const p of fast.driver.route.pts) p.v = Math.max(p.v, 30);
  fast.driver.prefLane = 1;
  let contact = 0, signalled = false;
  w.physics.onContactForce((a, b) => { if (w.traffic.isTrafficCollider(a) && w.traffic.isTrafficCollider(b)) contact++; });
  let passedAt = -1;
  run(w, 40, (f) => {
    if (fast.driver.signal) signalled = true;
    const uf = geo.project(fast.vehicle.position.x, fast.vehicle.position.z).u;
    const us = geo.project(slow.vehicle.position.x, slow.vehicle.position.z).u;
    if (passedAt < 0 && uf > us + 10) passedAt = f / 60;
  });
  check('fast car passes the slow one', passedAt > 0, passedAt > 0 ? `after ${passedAt.toFixed(1)} s` : '');
  check('it signals and changes lane to do it', signalled && fast.driver.laneMoves >= 1, `${fast.driver.laneMoves} lane changes`);
  check('no contact while passing', contact === 0, `${contact}`);
}

// ------------------------------------------------------------------ 4. wrong-way player
{
  // Player in the eastbound middle lane of the north straight, driving west at ~25 m/s.
  const u0 = 700, o = geo.laneOffset(1, 1), p = geo.at(u0, o);
  const w = await world({ px: p.x, pz: p.z });
  w.traffic.enableLite = false;
  w.traffic.target = 1;
  const yawWest = Math.atan2(1, 0); // forward = (-sin yaw, -cos yaw) = (-1, 0)
  w.player.reset(new THREE.Vector3(p.x, 0.8, p.z), yawWest);
  const car = w.traffic.spawnAt(spawnHwy(1, 1, u0 - 170), 'sedan', 'normal');
  car.driver.prefLane = 1;
  let honks = 0, minD = Infinity, contact = 0, threatSeen = false, minSpeed = 99;
  w.traffic.onHorn = () => honks++;
  w.physics.onContactForce((a, b) => {
    if (!(w.traffic.isTrafficCollider(a) || w.traffic.isTrafficCollider(b))) return;
    contact++;
    if (process.env.DBG && contact < 4) { const cp = car.vehicle.position, pr = geo.project(cp.x, cp.z); console.log('contact', a.handle, b.handle, w.player.collider?.handle, 'o', pr.o.toFixed(2), 'speed', car.vehicle.speed.toFixed(1), 'y', cp.y.toFixed(2)); }
  });
  run(w, 12, () => {
    const cp = car.vehicle.position, pp = w.player.position;
    const d = Math.hypot(cp.x - pp.x, cp.z - pp.z);
    if (car.driver.threat) { threatSeen = true; minSpeed = Math.min(minSpeed, car.vehicle.speed); }
    minD = Math.min(minD, d);
  }, () => {
    // Keep the player rolling straight west at 25 m/s (a scripted wrong-way driver).
    const v = w.player.body.linvel();
    w.player.input.throttle = 0; w.player.input.brake = 0; w.player.input.steer = 0;
    w.player.body.setLinvel({ x: -25, y: v.y, z: 0 }, true);
  });
  check('oncoming car sees the wrong-way player as a threat', threatSeen);
  check('it swerves out of the lane or brakes hard', car.driver.laneMoves >= 1 || minSpeed < 8, `${car.driver.laneMoves} lane changes, min speed ${(minSpeed * 3.6).toFixed(0)} km/h`);
  check('no head-on collision', contact === 0 && minD > 2.2, `closest ${minD.toFixed(1)} m, ${contact} contacts`);
  check('it honks', honks >= 1, `${honks}`);
}

// ------------------------------------------------------------------ 5. spawning share
{
  const near = await world({ pz: HWY.z0 + 30 });
  near.traffic.setDensity(30);
  near.traffic.update(frame);
  near.traffic.fill();
  const nH = near.traffic.cars.filter((c) => c.hwy);
  const busOnHwy = nH.filter((c) => c.style === 'bus').length;
  check('player next to the highway: a good share of traffic is on it', nH.length >= 9, `${nH.length}/${near.traffic.cars.length}`);
  check('buses stay in town (their routes serve the bus stops)', busOnHwy === 0);
  const v0 = Math.min(...nH.map((c) => c.vehicle.body.linvel()).map((v) => Math.hypot(v.x, v.z)));
  run(near, 1.5);
  const v1 = nH.filter((c) => !c.driver.lite).map((c) => c.vehicle.speed);
  check('highway cars join the road already moving (no car parked in a lane)', v0 > 10 && Math.min(...v1) > 12, `start ${(v0 * 3.6).toFixed(0)} km/h, after 1.5 s min ${(Math.min(...v1) * 3.6).toFixed(0)} km/h`);
  const closeHwy = nH.filter((c) => Math.hypot(c.vehicle.position.x - near.player.position.x, c.vehicle.position.z - near.player.position.z) < 320).length;
  check('highway cars spawn around the player (half of the first fill goes anywhere)', closeHwy >= 8, `${closeHwy}/${nH.length} within 320 m`);

  const town = await world({ px: 0, pz: 44 });
  town.traffic.setDensity(30);
  town.traffic.update(frame);
  town.traffic.fill();
  const tH = town.traffic.cars.filter((c) => c.hwy).length;
  check('player downtown: most traffic stays in town', tH <= 8, `${tH}/${town.traffic.cars.length} on the highway`);
  // Recycling follows the player: move them to the highway and let distant cars come over.
  town.traffic.recycleDistant = true;
  town.player.reset(new THREE.Vector3(0, 0.8, HWY.z0 + 25), Math.PI / 2);
  run(town, 25);
  const after = town.traffic.cars.filter((c) => c.hwy).length;
  check('after driving to the highway, recycled cars join it', after > tH + 3, `${tH} -> ${after}`);

  // ---------------------------------------------------------------- 6. police scope
  const cop = near.traffic.cars.find((c) => c.style === 'police' && c.hwy) || near.traffic.spawnAt(spawnHwy(1, 2, 400), 'police');
  near.traffic.playerHwyDist = 0;
  const onHwy = near.traffic.canChase(cop);
  near.traffic.playerHwyDist = 200;
  const offHwy = near.traffic.canChase(cop);
  check('highway police chase a player on the highway, not one in town', onHwy && !offHwy);
}

// ------------------------------------------------------------------ 7. reactions
{
  const w = await world({ px: 0, pz: 44 });
  w.traffic.recycleDistant = false;
  const pp = w.player.position;
  // A town cruiser right beside the player (west-bound lane of the z = 44 road is not a road: use x road 0).
  const L = w.roadLines;
  const cop = w.traffic.spawnAt({ start: { axis: 'x', r: 5, dir: 1, lane: 0, pos: 20 }, x: 20, z: L[5] + 2, yaw: Math.atan2(-1, 0) }, 'police');
  w.player.reset(new THREE.Vector3(14, 0.8, L[5] + 2), Math.atan2(-1, 0));
  let reasons = [];
  w.traffic.onPolice = (r) => reasons.push(r);
  const res = w.traffic.playerCollision(5);
  check('ramming a police car starts a pursuit', res === 'rammed a police car' && w.traffic.pursuit.active && reasons[0] === 'rammed a police car', `${res}, active ${w.traffic.pursuit.active}`);
  w.traffic.endPursuit('escaped');
  w.traffic.violationCooldown = 0;
  const sedan = w.traffic.spawnAt({ start: { axis: 'x', r: 5, dir: 1, lane: 1, pos: 60 }, x: 60, z: L[5] + 6, yaw: Math.atan2(-1, 0) }, 'sedan');
  w.player.reset(new THREE.Vector3(55, 0.8, L[5] + 6), Math.atan2(-1, 0));
  check('a light bump into a civilian car is not a crime', w.traffic.playerCollision(4) === null && !w.traffic.pursuit.active);
  let honks = 0;
  w.traffic.onHorn = () => honks++;
  w.traffic.witness('hit a pedestrian', pp);
  check('hitting a pedestrian: drivers honk and the police give chase', honks >= 1 && w.traffic.pursuit.active && reasons.includes('hit a pedestrian'), `honks ${honks}, reasons ${reasons.join(',')}`);
  w.traffic.endPursuit('escaped');
  w.traffic.violationCooldown = 0;
  w.traffic.suspendLaw = true;
  w.traffic.playerCollision(12);
  check('no police reaction during an event', !w.traffic.pursuit.active);
  void cop; void sedan;
}

// ------------------------------------------------------------------ 8. promenade and pier walkers
{
  const w = await world({ px: -34, pz: EDGE + 20 });
  const ways = walkways();
  const peds = new Pedestrians(w.scene, { roadLines: w.roadLines, grid: GRID, walkways: ways }, w.signals, w.traffic, 60);
  const onWay = () => peds.peds.filter((p) => p.edge?.walkway);
  const n0 = onWay().length;
  check('some people walk the promenade and the pier', n0 >= 6, `${n0}/60`);
  const segs = [];
  for (const wy of ways) for (let i = 1; i < wy.pts.length; i++) segs.push([wy.pts[i - 1], wy.pts[i]]);
  const distToWay = (x, z) => Math.min(...segs.map(([a, b]) => {
    const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
    return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
  }));
  check('walkways stay clear of the highway', segs.every(([a, b]) => distToHighway(a[0], a[1]) > 20 && distToHighway(b[0], b[1]) > 20));
  let off = 0, onPier = 0, worst = 0, seaBad = 0;
  for (let f = 0; f < 60 * 40; f++) {
    peds.update(frame);
    if (f % 20) continue;
    for (const p of onWay()) {
      const d = distToWay(p.pos.x, p.pos.z);
      worst = Math.max(worst, d);
      if (d > 3.2) off++;
      if (p.pos.z > SHORE_Z) { onPier++; if (p.pos.x < PIER.x0 + 0.5 || p.pos.x > PIER.x1 - 0.5) seaBad++; }
    }
  }
  check('walkers stay on their paths (within 3.2 m)', off === 0, `worst ${worst.toFixed(1)} m`);
  check('people walk out onto the pier, never off its edge', onPier > 0 && seaBad === 0, `${onPier} pier samples`);
  const fled = peds.scatter(-34, EDGE + 12, 200);
  check('a crash nearby makes them scatter', fled >= 3, `${fled} ran`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll highway traffic checks passed');
process.exit(failures ? 1 : 0);
