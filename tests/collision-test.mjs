// Kerbs, walls and recovery. Every garage car (Normal handling):
//   - rides up a 15 cm kerb at shallow and steep angles without a yaw jolt, a launch or a big lean
//   - glancing and head-on wall hits: no bounce-back, no flip, no spin-out; the car can reverse away afterwards
//   - fast hits (120 and 200 km/h) never push the car through a wall
//   - R (recover) frees a car that is inside a city building onto clear ground, and leaves a car on open road
//     where it is; a car pushed into a wall is detected (Vehicle.scenePenetration, used by the game to free it)
// Run: npm run test:collision
import * as THREE from 'three';
import { CARS } from '../src/vehicle/Cars.js';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { SURFACES } from '../src/physics/PhysicsWorld.js';
import { BLOCK, ROAD } from '../src/world/City.js';
import { makeWorld, Rig, deg, KMH } from './helpers/rig.mjs';
import { createCity } from './helpers/world.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const yawOf = (car) => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(car.quaternion); return Math.atan2(-f.x, -f.z); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const KERB_X = 3008, WALL_X = 3030;

// City-like edge at x = 3000: road, a 15 cm kerb / pavement from x = 3008, a building face at x = 3030.
const extra = (p) => {
  p.addStaticBox(3020, 0.075 - 0.5, -2000, 12, 0.575, 2500, SURFACES.concrete);
  p.addStaticBox(3300, 10, -2000, 270, 10, 2500, SURFACES.concrete);
};
function launchAt(rig, x, z, yaw, kmh, y) {
  const car = rig.car;
  rig.reset(x, z, yaw);
  if (y !== undefined) { car.body.setTranslation({ x, y, z }, true); rig.settle(); }
  const v = kmh * KMH, f = new THREE.Vector3(0, 0, -1).applyQuaternion(car.quaternion).multiplyScalar(v);
  car.body.setLinvel({ x: f.x, y: 0, z: f.z }, true);
  for (const w of car.wheels) w.omega = v / w.radius;
  car.drivetrain.gear = car.drivetrain.targetGear = kmh > 60 ? 3 : 2;
}

const res = {};
for (const cfg of CARS) {
  const physics = await makeWorld(extra);
  const rig = new Rig(physics, cfg);
  const car = rig.car;
  const R = (res[cfg.id] = { kerb: {}, wall: {}, fast: {} });
  const halfLen = cfg.chassisHalfExtents[2];

  for (const [kmh, a] of [[25, 20], [50, 20], [50, 45], [30, 80]]) {
    const s = Math.sin((a * Math.PI) / 180);
    launchAt(rig, KERB_X - 2.4 * s - 1, 0, -(a * Math.PI) / 180, kmh);
    const y0 = yawOf(car);
    let yr = 0, vy = 0, roll = 0;
    rig.secs(2, () => { rig.input({ throttle: 0.2 }); yr = Math.max(yr, Math.abs(rig.yawRate())); vy = Math.max(vy, car.body.linvel().y); roll = Math.max(roll, Math.abs(deg(rig.roll()))); });
    R.kerb[`${kmh}@${a}`] = { up: car.position.x > KERB_X + 1, yawDeg: r1(Math.abs(deg(wrap(yawOf(car) - y0)))), yawDegS: r1(deg(yr)), vy: r2(vy), roll: r1(roll) };
  }
  for (const [kmh, a] of [[15, 15], [20, 30], [35, 90]]) {
    const s = Math.sin((a * Math.PI) / 180);
    const x = WALL_X - 2.4 * s - 1.2;
    launchAt(rig, x, -100, -(a * Math.PI) / 180, kmh, rig.h0 + 0.3);
    const y0 = yawOf(car);
    let back = 0;
    rig.secs(2, () => { rig.input({ throttle: 0.3 }); back = Math.min(back, car.body.linvel().x); });
    const yawDeg = Math.abs(deg(wrap(yawOf(car) - y0)));
    const p0 = car.position.clone();
    rig.secs(1, () => rig.input({ brake: 1 }));
    rig.secs(3, () => rig.input({ brake: 1, steer: 0.5 }));
    R.wall[`${kmh}@${a}`] = { yawDeg: r1(yawDeg), rebound: r2(-back), away: r1(car.position.distanceTo(p0)), upY: r2(rig.upY()) };
  }
  for (const kmh of [120, 200]) {
    launchAt(rig, WALL_X - halfLen - 3, -300, -Math.PI / 2, kmh);
    let maxX = -Infinity;
    rig.secs(1.5, () => { rig.input({ throttle: 1 }); maxX = Math.max(maxX, car.position.x); });
    R.fast[kmh] = { nose: r2(maxX + halfLen - WALL_X), upY: r2(rig.upY()) };
  }
  console.log(cfg.id, JSON.stringify(R));
}

// Recovery in the real city layout.
const city = await createCity({ parked: true });
const { physics, roadLines } = city;
const bx = roadLines[3] + ROAD / 2 + BLOCK / 2, bz = roadLines[3] + ROAD / 2 + BLOCK / 2; // a building block's centre
const stepN = (car, n, thr = 0) => { for (let i = 0; i < n; i++) { car.input.throttle = thr; car.step(physics.dt); physics.step(); car.postStep(); } };
const rec = {};
for (const cfg of CARS) {
  const car = new Vehicle(physics, cfg, new THREE.Vector3(bx + 5, 1, bz + 3), 0.4);
  stepN(car, 5);
  const penInside = car.scenePenetration();
  car.recover();
  stepN(car, 240);
  const p = car.position.clone();
  const penAfter = car.scenePenetration();
  stepN(car, 240, 1);
  const drove = car.position.distanceTo(p);
  car.reset(new THREE.Vector3(roadLines[2], 1, roadLines[2] + 40 + CARS.indexOf(cfg) * 12), 0);
  stepN(car, 120);
  const q = car.position.clone();
  car.recover();
  const moved = Math.hypot(car.position.x - q.x, car.position.z - q.z);
  rec[cfg.id] = { penInside: r2(penInside), penAfter: r2(penAfter), drove: r1(drove), openRoadMoved: r2(moved) };
  physics.world.removeRigidBody(car.body);
}
console.log('recover', JSON.stringify(rec));

console.log('');
const ids = Object.keys(res);
const all = (fn) => ids.every((id) => fn(res[id]));
const fmt = (fn) => ids.map((id) => `${id}:${fn(res[id])}`).join(' ');
check('rides up a 15 cm kerb at 20-80 deg and 25-50 km/h', all((r) => Object.values(r.kerb).every((k) => k.up)), '');
check('kerb strike: no yaw jolt (heading change < 3 deg, yaw rate < 10 deg/s)', all((r) => Object.values(r.kerb).every((k) => k.yawDeg < 3 && k.yawDegS < 10)), fmt((r) => Math.max(...Object.values(r.kerb).map((k) => k.yawDegS))));
check('kerb strike: no launch (vertical speed < 1.2 m/s) and lean < 8 deg', all((r) => Object.values(r.kerb).every((k) => k.vy < 1.2 && k.roll < 8)), fmt((r) => Math.max(...Object.values(r.kerb).map((k) => k.vy))));
check('wall hits at 15-35 km/h: no bounce-back (< 1.2 m/s), no flip, heading change < 30 deg', all((r) => Object.values(r.wall).every((w) => w.rebound < 1.2 && w.upY > 0.95 && w.yawDeg < 30)), fmt((r) => Object.values(r.wall).map((w) => `${w.yawDeg}/${w.rebound}`).join(',')));
check('head-on wall hit at 35 km/h does not spin the car (heading change < 12 deg)', all((r) => r.wall['35@90'].yawDeg < 12), fmt((r) => r.wall['35@90'].yawDeg));
check('after a wall hit the car reverses away (> 3 m in 3 s)', all((r) => Object.values(r.wall).every((w) => w.away > 3)), fmt((r) => Math.min(...Object.values(r.wall).map((w) => w.away))));
check('120 and 200 km/h impacts never push the nose through the wall (< 0.3 m)', all((r) => Object.values(r.fast).every((f) => f.nose < 0.3)), fmt((r) => Object.values(r.fast).map((f) => f.nose).join('/')));
const rids = Object.keys(rec);
check('a car inside a building is detected (penetration > 0.25 m)', rids.every((id) => rec[id].penInside > 0.25), rids.map((id) => `${id}:${rec[id].penInside}`).join(' '));
check('R frees a car from inside a building onto clear ground, and it can drive away', rids.every((id) => rec[id].penAfter < 0.05 && rec[id].drove > 3), rids.map((id) => `${id}:${rec[id].drove}m`).join(' '));
check('R on open road puts the car down where it is (< 0.3 m)', rids.every((id) => rec[id].openRoadMoved < 0.3), rids.map((id) => `${id}:${rec[id].openRoadMoved}`).join(' '));
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll collision checks passed');
process.exit(failures ? 1 : 0);
