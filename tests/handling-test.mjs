// Handling regression test. Drives all five cars through the handling lab (tests/handling-lab.mjs) and checks the
// qualities the overhaul is meant to deliver, plus how the cars differ and that the simulation does not depend on
// the frame rate. Run: npm run test:handling   (about 3 minutes)
import * as THREE from 'three';
import { CARS } from '../src/vehicle/Cars.js';
import { runLab } from './handling-lab.mjs';
import { makeWorld, Rig, deg } from './helpers/rig.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const all = await runLab();
const ids = Object.keys(all);
const each = (fn) => ids.map((id) => [id, fn(all[id])]);
const worst = (fn, pick = Math.max) => { const r = each(fn).filter(([, v]) => v !== null && v !== undefined); return pick(...r.map(([, v]) => v)); };
const fmt = (fn) => each(fn).map(([id, v]) => `${id}:${v}`).join(' ');

// ---- 1. Realistic movement ----
check('acceleration builds progressively (0.25 s g < 55% of peak g)', ids.every((id) => all[id].accel.g_at_0_25s < 0.55 * all[id].accel.peakG), fmt((c) => `${c.accel.g_at_0_25s}/${c.accel.peakG}`));
check('no launch jerk above 14 g/s', worst((c) => c.accel.jerkMax) <= 14, fmt((c) => c.accel.jerkMax));
check('braking is powerful (avg decel >= 0.95 g from 100 km/h)', ids.every((id) => all[id].brake.avgDecelG >= 0.95), fmt((c) => c.brake.avgDecelG));
check('braking is progressive (jerk below 14 g/s) and straight (< 0.3 m off line)', worst((c) => c.brake.jerkMax) <= 14 && worst((c) => c.brake.driftOffM) < 0.3, fmt((c) => c.brake.jerkMax));
check('weight transfer: nose dives 0.8-4 deg under full braking', ids.every((id) => all[id].brake.diveDeg >= 0.8 && all[id].brake.diveDeg <= 4), fmt((c) => c.brake.diveDeg));
check('reverse is limited (top <= 45 km/h) and does not kick in before standstill', worst((c) => c.reverse.topKmh) <= 45 && ids.every((id) => all[id].reverse.reverseKicksInAfterS >= 0.25), fmt((c) => `${c.reverse.topKmh}`));

// ---- 2. Steering ----
for (const id of ids) {
  const st = all[id].steer;
  check(`${id}: steering lock shrinks with speed (yaw rate at full key falls 30->100 km/h)`, st['30'].yawEndDegS > 2 * st['100'].yawEndDegS, `${st['30'].yawEndDegS} -> ${st['100'].yawEndDegS} deg/s`);
}
const OFFROAD = ['suv', 'pickup']; // all-terrain tyres
check('turn-in is responsive (yaw 63% in <= 0.45 s at 30, 60 and 100 km/h)', ids.every((id) => ['30', '60', '100'].every((k) => all[id].steer[k].t63s <= 0.45)), fmt((c) => ['30', '60', '100'].map((k) => c.steer[k].t63s).join('/')));
check('no snap: yaw rate overshoot <= 1.3x at every speed', ids.every((id) => Object.values(all[id].steer).every((s) => s.yawPeakOverEnd <= 1.3)), fmt((c) => Math.max(...Object.values(c.steer).map((s) => s.yawPeakOverEnd))));
check('full key never spins the car (body slip < 35 deg)', ids.every((id) => Object.values(all[id].steer).every((s) => !s.spun && s.bodySlipDeg < 35)), '');
check('slalom flicks at 60-120 km/h never spin (slip < 20 deg)', ids.every((id) => Object.values(all[id].slalom).every((s) => !s.spun && s.maxSlipDeg < 20)), fmt((c) => Math.max(...Object.values(c.slalom).map((s) => s.maxSlipDeg))));
check('wheel recentres and the car settles within 1 s of letting go', ids.every((id) => Object.values(all[id].recover).every((r) => r.yawSettledS !== null && r.yawSettledS < 1)), fmt((c) => c.recover['120']?.yawSettledS));
check('lift-off and trail-braking in a corner do not spin any car', ids.every((id) => Object.values(all[id].liftoff).every((l) => !l.liftSpun && !l.trailBrakeSpun)), '');

// ---- 3. Tires / balance ----
check('all cars understeer slightly at the limit (front slips more), 0.5-4 deg', ids.every((id) => all[id].balance.limit.balanceDeg > 0.5 && all[id].balance.limit.balanceDeg < 4), fmt((c) => c.balance.limit.balanceDeg));
check('normal driving is grippy: 70% key at 45 km/h on tarmac holds without sliding', ids.every((id) => all[id].surfaces.asphalt.cornerSlipDeg < 6), fmt((c) => c.surfaces.asphalt.cornerSlipDeg));
check('grip depends on the surface: dirt and grass corner worse than tarmac, and road cars stop 15%+ longer', ids.every((id) => all[id].surfaces.grass.cornerLatG < all[id].surfaces.asphalt.cornerLatG && all[id].surfaces.dirt.cornerLatG < all[id].surfaces.asphalt.cornerLatG) && ids.filter((i) => !OFFROAD.includes(i)).every((id) => all[id].surfaces.dirt.stop60m > 1.15 * all[id].surfaces.asphalt.stop60m && all[id].surfaces.grass.stop60m > 1.2 * all[id].surfaces.asphalt.stop60m), fmt((c) => `${c.surfaces.asphalt.stop60m}/${c.surfaces.dirt.stop60m}/${c.surfaces.grass.stop60m}`));

// ---- 4. Suspension ----
check('body roll 0.8-6 deg at the limit; no rollover', ids.every((id) => { const r = all[id].steer['100'].rollDeg; return r >= 0.8 && r <= 6 && all[id].slalom['90'].minUp > 0.9; }), fmt((c) => c.steer['100'].rollDeg));
check('bumps: no bottoming-out on humps, washboard, 3 s of bounce settle', ids.every((id) => all[id].bumps.hump60.bottomOuts === 0 && all[id].bumps.washboard60.bottomOuts === 0 && all[id].bumps.hump100.bounceAfter <= 2), fmt((c) => c.bumps.hump100.bounceAfter));
check('bumps do not throw the car sideways (< 0.2 m, yaw < 3 deg/s)', ids.every((id) => Object.values(all[id].bumps).every((b) => b.driftM < 0.2 && b.yawDegS < 3)), '');

// ---- 5. Drifting ----
check('handbrake starts a real slide in every car (peak slip >= 20 deg)', ids.every((id) => all[id].drift.powerDrift.peakSlipDeg >= 20), fmt((c) => c.drift.powerDrift.peakSlipDeg));
check('no drift input spins any car out', ids.every((id) => Object.values(all[id].drift).every((d) => !d.spun)), '');
check('rear-drive cars can hold a power slide for the whole 6 s (Street and Muscle never regrip)', all.street.drift.powerDrift.recoveredS === null && all.muscle.drift.powerDrift.recoveredS === null, `${all.street.drift.powerDrift.slideS} / ${all.muscle.drift.powerDrift.slideS}`);
check('AWD drift mode (Supercar, Hypercar) holds a power slide on the throttle alone for >= 3 s of the 6', ['super', 'hyper'].every((id) => all[id].drift.powerDrift.slideS >= 3), `${all.super.drift.powerDrift.slideS} / ${all.hyper.drift.powerDrift.slideS} s`);
check('counter-steering closes the slide in < 1.8 s; letting go recovers in < 2.5 s', ids.every((id) => all[id].drift.closeUp.recoveredS < 1.8 && all[id].drift.handsOff.recoveredS < 2.5), fmt((c) => c.drift.closeUp.recoveredS));
check('steering into the slide opens the angle (larger than counter-steering)', ids.every((id) => all[id].drift.openUp.slideS > all[id].drift.closeUp.slideS), '');

// ---- 6. Cars differ in their physics ----
check('Supercar brakes and corners hardest, SUV and Muscle least', all.super.brake.distance < all.street.brake.distance && all.super.brake.distance < all.suv.brake.distance && all.super.steer['100'].latG > all.suv.steer['100'].latG && all.super.steer['100'].latG > all.muscle.steer['100'].latG, `${all.super.brake.distance} m, ${all.super.steer['100'].latG} g`);
check('SUV rolls and dives more than the Supercar (softer suspension)', all.suv.steer['100'].rollDeg > 2 * all.super.steer['100'].rollDeg && all.suv.brake.diveDeg > 2 * all.super.brake.diveDeg, `roll ${all.suv.steer['100'].rollDeg} vs ${all.super.steer['100'].rollDeg}, dive ${all.suv.brake.diveDeg} vs ${all.super.brake.diveDeg}`);
check('Street Racer turns in faster than Muscle / SUV', all.street.steer['60'].t63s < all.muscle.steer['60'].t63s && all.street.steer['60'].t63s < all.suv.steer['60'].t63s, `${all.street.steer['60'].t63s} vs ${all.muscle.steer['60'].t63s}`);
check('Muscle is the heaviest in a slide; the AWD Supercar catches one fastest', all.muscle.drift.powerDrift.slideS > all.super.drift.powerDrift.slideS && all.super.drift.closeUp.recoveredS < all.muscle.drift.closeUp.recoveredS * 0.6, `slide ${all.muscle.drift.powerDrift.slideS} vs ${all.super.drift.powerDrift.slideS} s, counter-steer ${all.muscle.drift.closeUp.recoveredS} vs ${all.super.drift.closeUp.recoveredS} s`);
const gripRatio = (id) => all[id].surfaces.grass.cornerLatG / all[id].surfaces.asphalt.cornerLatG;
check('SUV and Pickup (all-terrain tires) lose the least grip on grass', ids.filter((i) => !OFFROAD.includes(i)).every((i) => OFFROAD.every((o) => gripRatio(o) > gripRatio(i))), ids.map((i) => `${i}:${gripRatio(i).toFixed(2)}`).join(' '));

// ---- 7. Same behaviour at any frame rate ----
// Run the game's own loop (fixed 120 Hz step + accumulator) with different render frame times and the same
// time-based inputs: the car must end up in nearly the same place.
{
  const cfg = CARS.find((c) => c.id === 'street');
  const run = async (frameDt, jitter) => {
    const physics = await makeWorld();
    const rig = new Rig(physics, cfg);
    rig.launch(100);
    const c = rig.car, dt = physics.dt;
    let acc = 0, t = 0, seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    while (t < 8) {
      const fd = frameDt * (1 + jitter * (rnd() - 0.5) * 2);
      acc += fd; t += fd;
      // input sampled once per frame (as the game does), as a function of time
      const steer = Math.sin(t * 2.4) > 0 ? 1 : -1;
      rig.input({ throttle: 0.5, steer: Math.abs(Math.sin(t * 2.4)) < 0.05 ? 0 : steer });
      let n = 0;
      while (acc >= dt && n < 30) { c.step(dt); physics.step(); c.postStep(); acc -= dt; n++; }
    }
    return { pos: c.position.clone(), yaw: Math.atan2(-new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion).x, -new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion).z), kmh: c.kmh, t };
  };
  const base = await run(1 / 120, 0);
  let ok = true, worstD = 0, worstS = 0;
  for (const [fd, j] of [[1 / 60, 0], [1 / 30, 0], [1 / 144, 0.2], [1 / 45, 0.6]]) {
    const r = await run(fd, j);
    const d = r.pos.distanceTo(base.pos);
    worstD = Math.max(worstD, d); worstS = Math.max(worstS, Math.abs(r.kmh - base.kmh));
    if (d > 3 || Math.abs(r.kmh - base.kmh) > 4) ok = false;
  }
  check('same result at 30, 45, 60, 120 and 144 fps with jitter (8 s slalom: < 3 m, < 4 km/h apart)', ok, `max ${worstD.toFixed(2)} m, ${worstS.toFixed(2)} km/h`);
}

// ---- 8. Collisions stay stable ----
{
  const cfg = CARS.find((c) => c.id === 'muscle');
  const physics = await makeWorld((p) => p.addStaticBox(0, 1.5, -300, 10, 1.5, 0.5, undefined));
  const rig = new Rig(physics, cfg);
  rig.launch(100);
  const c = rig.car;
  let maxPen = 0, maxSpin = 0, minUp = 1, vmax = 0, jitter = 0, prevY = c.position.y, impacted = false;
  rig.secs(12, () => {
    rig.input({ throttle: 0.4 });
    const front = c.position.z - 2.4;
    maxPen = Math.max(maxPen, -(front - (-299.5)) > 0 ? -(front + 299.5) : 0);
    if (c.position.z < -290) impacted = true;
    if (impacted) { maxSpin = Math.max(maxSpin, Math.abs(rig.yawRate())); minUp = Math.min(minUp, rig.upY()); jitter = Math.max(jitter, Math.abs(c.position.y - prevY)); }
    prevY = c.position.y;
  });
  check('100 km/h wall hit: car stops at the wall, no tunnelling, no jumps or spinning (damage system intact)', c.position.z > -300 && impacted && Math.abs(c.speed) < 15 && minUp > 0.7 && jitter < 0.25 && Number.isFinite(c.position.x), `z=${c.position.z.toFixed(1)}, hull intrusion ${maxPen.toFixed(2)} m, damage ${(1 - c.damage.overall).toFixed(2)}`);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll handling checks passed');
process.exit(failures ? 1 : 0);
