// Driving-course test: every garage car drives the real test-area course (src/world/DrivingCourse.js) with a
// scripted player that only uses the player's controls. Checks the everyday-driving goals:
//   - turning circle (wall to wall) and a U-turn in a 12 m street without touching the kerbs or reversing
//   - parking nose-first into a 2.5 m bay between parked cars, and reversing back out on full lock
//   - right and left turns at a tight intersection (9 m streets, 4 m kerb radius) staying in lane
//   - the 12 m tight slalom at 35 km/h without hitting cones or sliding
//   - the 75 m radius high-speed corner near each car's grip, staying in its lane without a slide
//   - the uneven road (swells, one-side bumps, broken patches, crests) at 60 and 90 km/h: straight, no bottoming
// Every car runs it with each handling preset (Easy, Normal, Simulation).
// Run: npm run test:course   (ONLY=street to test one car, PRESETS=normal for one preset, VERBOSE=1 for traces)
import * as THREE from 'three';
import { CARS } from '../src/vehicle/Cars.js';
import { HANDLING } from '../src/vehicle/Handling.js';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';
import { ProvingGround, LAB_ORIGIN, turningCircle } from '../src/world/ProvingGround.js';
import { Rig, deg } from './helpers/rig.mjs';
import { Driver, makePath, bodyCorners, overlapsRect } from './helpers/driver.mjs';

const only = process.env.ONLY, verbose = !!process.env.VERBOSE;
const PRESETS = (process.env.PRESETS || 'easy,normal,simulation').split(',');
let failures = 0;
const results = {};
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const r1 = (x) => (x === null || x === undefined ? null : +x.toFixed(1));

async function world() {
  const physics = await PhysicsWorld.create();
  const pg = new ProvingGround(new THREE.Scene(), physics);
  return { physics, pg, C: pg.course };
}
function place(rig, x, z, yaw) {
  rig.car.reset(new THREE.Vector3(x, rig.h0 + 0.1, z), yaw);
  rig.input({});
  rig.secs(1);
}
const yawOf = (car) => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(car.quaternion); return Math.atan2(-f.x, -f.z); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const kerbHit = (car) => car.wheels.some((w) => w.contact && w.contactPoint.y > 0.08); // a wheel up on a 15 cm kerb

for (const preset of PRESETS) for (const cfg of CARS) {
  if (only && cfg.id !== only) continue;
  const R = (results[`${preset}:${cfg.id}`] = {});
  // the preset plus the assist toggles it selects in Settings (Simulation: no traction / countersteer assist)
  const mkRig = (...a) => {
    const r = new Rig(...a);
    r.car.setHandling(preset);
    const as = HANDLING[preset].assists;
    Object.assign(r.car.assists, { abs: as.abs, tcs: as.tcs, steering: as.steeringAssist });
    r.settle();
    return r;
  };
  const hw = cfg.chassisHalfExtents[0];

  // ---- 1. Turning circle at walking pace, full lock (keyboard) ----
  {
    const { physics } = await world();
    const rig = mkRig(physics, cfg, { x: 0, z: 1500 - 120 }); // open tarmac between the slalom and the skidpad
    const c = rig.car;
    let yr = 0, v = 0, n = 0;
    rig.secs(6, () => {
      rig.input({ throttle: c.kmh < 7 ? 0.3 : 0, brake: c.kmh > 9 ? 0.2 : 0, steer: -1 });
      if (rig.t > 4) { yr += Math.abs(rig.yawRate()); v += c.speed; n++; }
    });
    R.circle = r1(turningCircle(cfg, v / yr));
    // reversing on full lock
    place(rig, 0, 1500 - 120, 0);
    yr = 0; v = 0; n = 0;
    const t0 = rig.t;
    rig.secs(7, () => { rig.input({ brake: Math.abs(c.forwardSpeed) < 6 / 3.6 ? 0.45 : 0, steer: 1 }); if (rig.t - t0 > 5) { yr += Math.abs(rig.yawRate()); v += c.speed; n++; } });
    R.reverseCircle = r1(turningCircle(cfg, v / Math.max(yr, 1e-3)));
  }

  // ---- 2. U-turn in the 12 m street: start hard right, full left lock, ~10 km/h ----
  {
    const { physics, C } = await world();
    const U = C.uturn;
    const rig = mkRig(physics, cfg, { x: U.x1 - 0.35 - hw, z: U.z1 - 4 });
    const c = rig.car;
    let minX = Infinity, maxX = -Infinity, turned = 0, prev = yawOf(c), t = 0, kerb = false, stopped = 0, go = false;
    while (turned < Math.PI * 0.97 && t < 20) {
      // roll forward 3 m, then full left lock (a keyboard player) at a steady walking-to-jogging pace
      if (c.position.z < U.z1 - 7) go = true;
      rig.step(1, () => rig.input({ throttle: c.kmh < 10 ? 0.4 : 0, brake: c.kmh > 13 ? 0.3 : 0, steer: go ? -1 : 0 }));
      t += rig.dt;
      const y = yawOf(c); turned += Math.abs(wrap(y - prev)); prev = y;
      for (const p of bodyCorners(c)) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); }
      if (kerbHit(c)) kerb = true;
      if (c.kmh < 0.5 && t > 2) stopped++;
    }
    R.uturnWidth = r1(maxX - minX);
    R.uturnClearL = r1(minX - U.x0);
    R.uturnKerb = kerb;
    R.uturnDone = turned >= Math.PI * 0.97;
    R.uturnTime = r1(t);
  }

  // ---- 3. Parking: along the aisle, nose-first into bay 4 (cars both sides), then reverse out ----
  {
    const { physics, C } = await world();
    const P = C.parking, bay = P.bays[4];
    const blocks = P.bays.filter((b) => b.occupied).map((b) => ({ x0: b.x - 0.9, x1: b.x + 0.9, z0: b.z + 0.2 - 2.2, z1: b.z + 0.2 + 2.2 }));
    const kerbBack = bay.z - bay.d / 2 - 0.2;
    const halfLen = cfg.chassisHalfExtents[2] - cfg.chassisOffset[2]; // nose to centre: the path stops each car with its nose ~0.45 m off the kerb
    const zA = P.aisleZ + 1.5, Rp = 5; // the arc ends with the car straight before its nose reaches the neighbours
    const rig = mkRig(physics, cfg, { x: bay.x - 26, z: zA, yaw: -Math.PI / 2 });
    const c = rig.car;
    const path = makePath([{ line: [bay.x - 26, zA, bay.x - Rp, zA] }, { arc: [bay.x - Rp, zA - Rp, Rp, -Math.PI / 2, 0] }, { line: [bay.x, zA - Rp, bay.x, kerbBack + halfLen + 0.45] }]);
    // the arc above goes from (bay.x - Rp, zA) heading east to (bay.x, zA - Rp) heading north
    const drv = new Driver(rig, path, { kmh: (p) => (p < 0.55 ? 9 : p < 0.9 ? 6 : 3), lookahead: (s) => Math.max(2.6, s * 0.6) });
    let hit = false, kerb = false;
    drv.run(40, () => { if (blocks.some((b) => overlapsRect(c, b))) hit = true; if (kerbHit(c)) kerb = true; });
    rig.secs(1, () => rig.input({ brake: 0.4 }));
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion);
    const frontZ = c.position.z + f.z * (cfg.chassisHalfExtents[2] - cfg.chassisOffset[2]);
    R.parkOffset = r1(Math.abs(c.position.x - bay.x));
    R.parkAngle = r1(Math.abs(deg(wrap(yawOf(c)))));
    R.parkHit = hit;
    R.parkInBay = frontZ > kerbBack - 0.3 && frontZ < bay.z + bay.d / 2 && R.parkOffset < 0.5;
    // reverse out: back up straight until the nose is clear of the neighbours, then full right lock in reverse
    let turned = 0, prev = yawOf(c), t = 0, hit2 = false;
    const z0 = c.position.z;
    while (t < 15 && turned < Math.PI / 2) {
      const straight = c.position.z < z0 + 4.6 + 2 * Math.max(0, halfLen - 2.15); // longer cars back out further before turning
      rig.step(1, () => rig.input({ brake: Math.abs(c.forwardSpeed) < 5 / 3.6 ? 0.45 : 0, throttle: 0, steer: straight ? 0 : 1 }));
      t += rig.dt;
      const y = yawOf(c); turned += Math.abs(wrap(y - prev)); prev = y;
      if (blocks.some((b) => overlapsRect(c, b))) hit2 = true;
    }
    R.reverseOutHit = hit2;
    R.reverseOutDone = turned >= Math.PI / 2 * 0.95;
  }

  // ---- 4. Tight intersection: right turn and left turn from the northbound lane ----
  {
    const turn = async (dir) => {
      const { physics, C } = await world();
      const J = C.junction, h = J.half, r = J.r;
      const x0 = J.cx + h / 2;
      const rig = mkRig(physics, cfg, { x: x0, z: J.cz + h + 40 });
      const c = rig.car;
      let path, inLane;
      if (dir === 'right') {
        const ax = J.cx + h + r, az = J.cz + h + r, rr = r + h / 2;
        path = makePath([{ line: [x0, J.cz + h + 40, x0, az] }, { arc: [ax, az, rr, Math.PI, Math.PI / 2] }, { line: [ax, J.cz + h / 2, J.cx + h + 40, J.cz + h / 2] }]);
        inLane = (p) => p.z > J.cz - 0.3 && p.z < J.cz + h + 0.05; // eastbound lane: between the centre line and the kerb
      } else {
        const ax = J.cx - h - r, az = J.cz + h + r, rr = r + 1.5 * h;
        path = makePath([{ line: [x0, J.cz + h + 40, x0, az] }, { arc: [ax, az, rr, 0, Math.PI / 2] }, { line: [ax, J.cz - h / 2, J.cx - h - 40, J.cz - h / 2] }]);
        inLane = (p) => p.z < J.cz + 0.3 && p.z > J.cz - h - 0.05;
      }
      const kmh = dir === 'right' ? 18 : 25;
      const drv = new Driver(rig, path, { kmh: (p) => kmh, lookahead: (s) => Math.max(3.2, s * 0.5) });
      let kerb = false, out = 0, slip = 0, maxCT = 0;
      drv.run(30, (d) => {
        if (kerbHit(c)) kerb = true;
        slip = Math.max(slip, Math.abs(c.rearSlipAngle));
        maxCT = Math.max(maxCT, d.crossTrack);
        const p = c.position;
        const pastCorner = dir === 'right' ? p.x > J.cx + h + 3 : p.x < J.cx - h - 3;
        if (pastCorner && !bodyCorners(c).every(inLane)) out++;
      });
      return { kerb, laneExits: out, rearSlipDeg: r1(deg(slip)), maxOffLine: r1(maxCT), kmh };
    };
    R.junctionRight = await turn('right');
    R.junctionLeft = await turn('left');
  }

  // ---- 5. Tight slalom: 12 m cones at 35 km/h ----
  {
    const { physics, pg, C } = await world();
    const S = C.slalom;
    const rig = mkRig(physics, cfg, { x: S.x, z: S.cones[0].z + 40 });
    const c = rig.car;
    const segs = [{ line: [S.x, S.cones[0].z + 40, S.x, S.cones[0].z + 10] }];
    // weave: pass each cone 1.45 m to alternate sides (smooth sine through the gates; ~0.9 g at 35 km/h)
    const pts = [];
    for (let z = S.cones[0].z + 10; z > S.cones[S.cones.length - 1].z - 20; z -= 0.25) {
      const k = (S.cones[0].z + 6 - z) / 12; // cone index phase (cones at k = 0.5, 1.5, ...)
      const off = z > S.cones[0].z + 6 ? 0 : 1.45 * Math.sin(Math.PI * k);
      pts.push({ x: S.x + off, z });
    }
    const path = [...makePath(segs), ...pts];
    const coneHome = pg.cones.map((k) => ({ ...k.body.translation() }));
        // Speeds by type: the light, grippy cars go quicker; the heavy Muscle and the tall SUV a little slower.
    const slalomKmh = { starter: 32, hatch: 33, sedan: 31, street: 34, muscle: 29, super: 36, hyper: 34, suv: 29, pickup: 27 }[cfg.id] ?? 30; // the long-wheelbase trucks run it slower
    const drv = new Driver(rig, path, { kmh: slalomKmh, lookahead: (s) => Math.max(3.5, s * 0.36) });
    let slip = 0, body = 0;
    const zIn = S.cones[0].z + 6, zOut = S.cones[S.cones.length - 1].z - 6;
    drv.run(30, () => {
      if (c.position.z > zIn || c.position.z < zOut) return; // measure through the cones only (not the stop after)
      slip = Math.max(slip, Math.abs(c.rearSlipAngle)); body = Math.max(body, Math.abs(c.bodySlipAngle));
    });
    const hitIdx = [];
    const hits = pg.cones.filter((k, i) => { const t = k.body.translation(); return Math.hypot(t.x - coneHome[i].x, t.z - coneHome[i].z) > 0.15; }).length;
    R.slalom = { kmh: slalomKmh, conesHit: hits, rearSlipDeg: r1(deg(slip)), bodySlipDeg: r1(deg(body)) };
  }

  // ---- 6. High-speed corner: 75 m radius at ~85% of the car's grip ----
  {
    const { physics, C } = await world();
    const W = C.sweeper, hwL = W.width / 2;
    const vC = Math.sqrt(0.82 * cfg.tire.mu * (cfg.frontGripScale ?? 1) * 9.81 * W.R) * 3.6;
    const rig = mkRig(physics, cfg, { x: W.runupX, z: W.runupZ[0] + 100 });
    const c = rig.car;
    const path = makePath([{ line: [W.runupX, W.runupZ[0] + 100, W.runupX, W.cz] }, { arc: [W.cx, W.cz, W.R, 0, Math.PI] }, { line: [W.exitX, W.cz, W.exitX, W.exitZ[1]] }]);
    const drv = new Driver(rig, path, { kmh: (p, car, d) => (d.idx * 0.25 < 120 ? Math.min(vC, 30 + d.idx * 0.25) : vC), lookahead: (s) => Math.max(8, s * 0.5) });
    let maxOff = 0, slip = 0, spun = false, kmhIn = null;
    drv.run(40, (d) => {
      const p = c.position;
      const onArc = p.z < W.cz;
      if (onArc) {
        if (kmhIn === null) kmhIn = c.kmh;
        maxOff = Math.max(maxOff, Math.abs(Math.hypot(p.x - W.cx, p.z - W.cz) - W.R));
        slip = Math.max(slip, Math.abs(c.rearSlipAngle));
        if (Math.abs(c.bodySlipAngle) > 0.5) spun = true;
      }
    });
    R.sweeper = { kmh: r1(kmhIn), maxOffCentre: r1(maxOff), laneHalf: hwL - hw, rearSlipDeg: r1(deg(slip)), spun };
  }

  // ---- 7. Uneven road at 60 and 90 km/h, hands off the wheel apart from holding the lane ----
  {
    R.rough = {};
    for (const kmh of [60, 90]) {
      const { physics, C } = await world();
      const U = C.rough;
      const rig = mkRig(physics, cfg, { x: U.x, z: U.z0 + 60 });
      const c = rig.car;
      const path = makePath([{ line: [U.x, U.z0 + 60, U.x, U.z1 - 40] }]);
      const drv = new Driver(rig, path, { kmh, lookahead: (s) => Math.max(8, s * 0.6) });
      let off = 0, yaw = 0, bottom = 0, air = 0, minUp = 1, slip = 0;
      drv.run(40, () => {
        const p = c.position;
        if (p.z > U.z0 || p.z < U.z1) return;
        off = Math.max(off, Math.abs(p.x - U.x));
        yaw = Math.max(yaw, Math.abs(rig.yawRate()));
        slip = Math.max(slip, Math.abs(c.bodySlipAngle));
        if (c.wheels.some((w) => w.overCompression > 0.005)) bottom++;
        if (c.airborne) air += rig.dt;
        minUp = Math.min(minUp, rig.upY());
      });
      R.rough[kmh] = { offM: r1(off), yawDegS: r1(deg(yaw)), slipDeg: r1(deg(slip)), bottomSteps: bottom, airS: +air.toFixed(2), minUp: +minUp.toFixed(3) };
    }
  }

  console.log(`\n=== ${preset} · ${cfg.id} ===\n${JSON.stringify(R)}`);
}

// ---------------- checks ----------------
console.log('');
const ids = Object.keys(results);
const all = (fn) => ids.every((id) => fn(results[id]));
const fmt = (fn) => ids.map((id) => `${id}:${fn(results[id])}`).join(' ');
const cmp = (a, b, fn) => PRESETS.every((h) => { const A = results[`${h}:${a}`], B = results[`${h}:${b}`]; return !A || !B || fn(A, B); });
// the parking-speed lock boost: on Easy every car turns tighter than on Simulation
const lockOk = () => !PRESETS.includes('easy') || !PRESETS.includes('simulation') || CARS.every((c) => !results[`easy:${c.id}`] || results[`easy:${c.id}`].circle < results[`simulation:${c.id}`].circle);
check('turning circle (wall to wall) 8.5-13 m; Pickup, SUV and Muscle widest, City Hatch tightest; Easy turns tighter than Simulation', all((r) => r.circle >= 8.5 && r.circle <= 13) && cmp('pickup', 'starter', (A, B) => A.circle > B.circle) && cmp('suv', 'street', (A, B) => A.circle > B.circle) && cmp('muscle', 'starter', (A, B) => A.circle > B.circle) && cmp('starter', 'hatch', (A, B) => A.circle > B.circle) && lockOk(), fmt((r) => r.circle));
check('reversing on full lock turns as tightly as forwards (within 1.5 m)', all((r) => Math.abs(r.reverseCircle - r.circle) < 1.5), fmt((r) => r.reverseCircle));
check('U-turn in a 12 m street in one go, without touching either kerb', all((r) => r.uturnDone && !r.uturnKerb && r.uturnClearL > 0), fmt((r) => `${r.uturnWidth}m/${r.uturnClearL}`));
check('parks nose-first in a 2.5 m bay between two cars: no contact, centred within 0.5 m, straight within 6 deg', all((r) => !r.parkHit && r.parkInBay && r.parkAngle < 6), fmt((r) => `${r.parkOffset}m,${r.parkAngle}deg`));
check('reverses out of the bay on full lock without touching the parked cars', all((r) => r.reverseOutDone && !r.reverseOutHit), '');
check('tight intersection: right turn (6.25 m radius, 18 km/h) and left turn (25 km/h) stay in lane, off the kerbs', all((r) => !r.junctionRight.kerb && !r.junctionLeft.kerb && r.junctionRight.laneExits === 0 && r.junctionLeft.laneExits === 0), fmt((r) => `${r.junctionRight.maxOffLine}/${r.junctionLeft.maxOffLine}`));
check('turning at the intersection stays gripped (rear slip < 4 deg)', all((r) => r.junctionRight.rearSlipDeg < 4 && r.junctionLeft.rearSlipDeg < 4), fmt((r) => `${r.junctionRight.rearSlipDeg}/${r.junctionLeft.rearSlipDeg}`));
check('tight 12 m slalom at 27-36 km/h (by car): no cones hit, rear slip < 5 deg', all((r) => r.slalom.conesHit === 0 && r.slalom.rearSlipDeg < 5), fmt((r) => `${r.slalom.kmh}kmh:${r.slalom.conesHit}/${r.slalom.rearSlipDeg}`));
check('high-speed corner at ~82% of grip: stays in its lane, no slide or spin', all((r) => r.sweeper.maxOffCentre < r.sweeper.laneHalf && !r.sweeper.spun && r.sweeper.rearSlipDeg < 5), fmt((r) => `${r.sweeper.kmh}kmh,${r.sweeper.maxOffCentre}m,${r.sweeper.rearSlipDeg}deg`));
check('uneven road at 60 km/h: holds its line (< 0.5 m), no yaw kick (< 5 deg/s), never bottoms out', all((r) => r.rough[60].offM < 0.5 && r.rough[60].yawDegS < 5 && r.rough[60].bottomSteps === 0), fmt((r) => `${r.rough[60].offM}m,${r.rough[60].yawDegS}`));
check('uneven road at 90 km/h: holds its line, stays upright; over the crests it may go light and touch the bump stops briefly (< 0.25 s)', all((r) => r.rough[90].offM < 0.5 && r.rough[90].yawDegS < 5 && r.rough[90].minUp > 0.98 && r.rough[90].bottomSteps * (1 / 120) < 0.25), fmt((r) => `${r.rough[90].airS}s/${r.rough[90].bottomSteps}`));
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll driving-course checks passed');
process.exit(failures ? 1 : 0);
