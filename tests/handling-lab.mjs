// Handling lab: drives every garage car through the same set of manoeuvres and prints how each one
// behaves, in numbers that describe feel (response times, overshoot, jerk, body angles, slip, recovery).
//   node tests/handling-lab.mjs                 all cars, all scenarios
//   ONLY=muscle node tests/handling-lab.mjs     one car
//   SCEN=brake,drift node tests/handling-lab.mjs
//   JSON=out.json                               also write the raw numbers
import { writeFileSync } from 'fs';
import * as THREE from 'three';
import { HANDLING } from '../src/vehicle/Handling.js';
import { CARS } from '../src/vehicle/Cars.js';
import { makeWorld, Rig, KMH, deg } from './helpers/rig.mjs';

const only = process.env.ONLY, scen = process.env.SCEN?.split(',');
const want = (n) => !scen || scen.includes(n);
const r2 = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x) ? null : +x.toFixed(d));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const scenarios = {
  // Straight-line launch: smoothness of the acceleration (jerk), squat, time to 100.
  accel(rig) {
    const c = rig.car, o = {};
    rig.reset(); rig.input({ throttle: 1 });
    let jerkMax = 0, prevG = 0, maxPitch = 0, t = 0, g100 = null, peakG = 0, tG = null;
    const dt = rig.dt, trace = [];
    rig.secs(14, () => {
      t += dt;
      const g = rig.longG(); const j = Math.abs(g - prevG) / dt; prevG = g;
      if (t > 0.3 && c.kmh < 90) jerkMax = Math.max(jerkMax, j);
      maxPitch = Math.max(maxPitch, rig.pitch());
      if (c.kmh >= 100 && g100 === null) g100 = t;
      if (g > peakG) { peakG = g; tG = t; }
    });
    // average longitudinal-G in 0.25 s bins through the first 3 s to see how the push builds up
    rig.reset(); rig.input({ throttle: 1 });
    let bins = [], acc = 0, n = 0, tt = 0;
    rig.secs(3, () => { acc += rig.longG(); n++; tt += dt; if (n === 30) { bins.push(acc / n); acc = n = 0; } });
    o.zeroTo100 = r2(g100); o.peakG = r2(peakG); o.timeToPeakG = r2(tG);
    o.g_at_0_25s = r2(bins[0]); o.g_at_0_75s = r2(bins[2]);
    o.squatDeg = r2(deg(maxPitch)); o.jerkMax = r2(jerkMax, 0);
    o.wheelspinMax = r2(Math.max(...c.wheels.map((w) => Math.abs(w.slipRatio))));
    return o;
  },
  // Emergency stop from 100 km/h with full brake (keyboard = instant pedal): decel, dive, lock, jolt.
  brake(rig) {
    const c = rig.car, o = {};
    rig.launch(100);
    rig.input({ brake: 1 });
    const x0 = c.position.clone();
    let dStop = null, peak = 0, dive = 0, lockMax = 0, jerkMax = 0, prevG = 0, lateral = 0, t = 0, tStop = null, tHalf = null, gSum = 0, gN = 0;
    const dt = rig.dt, v0 = c.forwardSpeed;
    rig.secs(9, () => {
      t += dt;
      const g = -rig.longG(); // positive = decelerating
      const j = Math.abs(g - prevG) / dt; prevG = g;
      if (c.forwardSpeed > 3) jerkMax = Math.max(jerkMax, j);
      peak = Math.max(peak, g);
      dive = Math.max(dive, -rig.pitch());
      if (tStop === null && c.forwardSpeed < 0.05) { tStop = t; dStop = c.position.distanceTo(x0); }
      if (tStop !== null) rig.input({});
      lockMax = Math.max(lockMax, ...c.wheels.map((w) => Math.abs(w.slipRatio)));
      lateral = Math.max(lateral, Math.abs(c.position.x - x0.x));
      if (c.forwardSpeed > 5 && c.forwardSpeed < v0 * 0.9) { gSum += g; gN++; }
      if (tHalf === null && c.forwardSpeed < v0 / 2) tHalf = t;
    });
    o.distance = r2(dStop, 1); o.avgDecelG = r2(gSum / gN); o.peakG = r2(peak);
    o.diveDeg = r2(deg(dive)); o.maxSlipRatio = r2(lockMax); o.jerkMax = r2(jerkMax, 0);
    o.driftOffM = r2(lateral); o.stopTime = r2(tStop);
    // how long does it take the pedal+brakes to build to 90% of the stopping force (progressive feel)
    return o;
  },
  // Step steer to full keyboard lock at several speeds: how fast it turns in, does it spin or snap.
  steer(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    for (const kmh of [30, 60, 100, 150]) {
      if (kmh > rig.cfg.topSpeedKmh * 0.8) continue;
      rig.launch(kmh);
      const hold = rig.holdSpeed(kmh);
      let t = 0, yawPeak = 0, yawEnd = 0, t63 = null, slipPeak = 0, rollPeak = 0, latPeak = 0, spun = false;
      rig.secs(4, () => {
        t += dt;
        const h = hold(); rig.input({ ...h, steer: 1 });
        const yr = -rig.yawRate();
        yawPeak = Math.max(yawPeak, yr);
        slipPeak = Math.max(slipPeak, Math.abs(c.bodySlipAngle));
        rollPeak = Math.max(rollPeak, Math.abs(rig.roll()));
        latPeak = Math.max(latPeak, Math.abs(rig.latG()));
        if (Math.abs(c.bodySlipAngle) > 0.6) spun = true;
      });
      yawEnd = -rig.yawRate();
      // time to reach 63% of the final yaw rate (response lag)
      rig.launch(kmh);
      t = 0; let yr63 = null;
      rig.secs(4, () => { t += dt; const h = hold(); rig.input({ ...h, steer: 1 }); if (yr63 === null && -rig.yawRate() >= 0.63 * yawEnd) yr63 = t; });
      o[`${kmh}`] = { yawEndDegS: r2(deg(yawEnd), 1), yawPeakOverEnd: r2(yawPeak / Math.max(yawEnd, 0.01)), t63s: r2(yr63), latG: r2(latPeak), rollDeg: r2(deg(rollPeak)), bodySlipDeg: r2(deg(slipPeak), 1), spun };
    }
    return o;
  },
  // Let go of the wheel at the limit: how fast does the steering and the car recover.
  recover(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    for (const kmh of [60, 120]) {
      if (kmh > rig.cfg.topSpeedKmh * 0.8) continue;
      rig.launch(kmh);
      const hold = rig.holdSpeed(kmh);
      rig.secs(2.5, () => rig.input({ ...hold(), steer: 1 }));
      let t = 0, tStraight = null, slipAfter = 0, steerTime = null;
      rig.secs(4, () => {
        t += dt; rig.input({ ...hold(), steer: 0 });
        if (steerTime === null && Math.abs(c.steerAngle) < 0.02) steerTime = t;
        slipAfter = Math.max(slipAfter, Math.abs(c.bodySlipAngle));
        if (tStraight === null && Math.abs(rig.yawRate()) < 0.05) tStraight = t;
      });
      o[kmh] = { wheelCenteredS: r2(steerTime), yawSettledS: r2(tStraight), maxSlipDeg: r2(deg(slipAfter), 1) };
    }
    return o;
  },
  // Left-right transitions: how much does the rear step out, does it spin, how much roll.
  slalom(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    for (const [kmh, period] of [[60, 1.6], [90, 2.0], [120, 2.6]]) {
      if (kmh > rig.cfg.topSpeedKmh * 0.75) continue;
      rig.launch(kmh);
      const hold = rig.holdSpeed(kmh);
      let t = 0, slipMax = 0, rollMax = 0, yawPeak = 0, spun = false, minUp = 1, latMax = 0;
      rig.secs(10, () => {
        t += dt;
        const s = Math.sin((t / period) * 2 * Math.PI) >= 0 ? 1 : -1; // keyboard: hard left/right flicks
        rig.input({ ...hold(), steer: s });
        slipMax = Math.max(slipMax, Math.abs(c.bodySlipAngle));
        rollMax = Math.max(rollMax, Math.abs(rig.roll()));
        yawPeak = Math.max(yawPeak, Math.abs(rig.yawRate()));
        latMax = Math.max(latMax, Math.abs(rig.latG()));
        minUp = Math.min(minUp, rig.upY());
        if (Math.abs(c.bodySlipAngle) > 0.7) spun = true;
      });
      o[kmh] = { maxSlipDeg: r2(deg(slipMax), 1), rollDeg: r2(deg(rollMax)), latG: r2(latMax), yawDegS: r2(deg(yawPeak), 0), spun, minUp: r2(minUp) };
    }
    return o;
  },
  // Lift-off / trail-brake while cornering (the classic way a car snaps): does it stay predictable?
  liftoff(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    for (const kmh of [80, 130]) {
      if (kmh > rig.cfg.topSpeedKmh * 0.8) continue;
      rig.launch(kmh);
      const hold = rig.holdSpeed(kmh);
      rig.secs(2.5, () => rig.input({ ...hold(), steer: 0.6 }));
      const yaw0 = -rig.yawRate();
      let slipMax = 0, yawMax = 0, spun = false;
      rig.secs(3, () => { rig.input({ throttle: 0, brake: 0, steer: 0.6 }); slipMax = Math.max(slipMax, Math.abs(c.bodySlipAngle)); yawMax = Math.max(yawMax, -rig.yawRate()); if (Math.abs(c.bodySlipAngle) > 0.7) spun = true; });
      let brSlip = 0, brSpun = false;
      rig.launch(kmh);
      rig.secs(2.5, () => rig.input({ ...hold(), steer: 0.6 }));
      rig.secs(3, () => { rig.input({ throttle: 0, brake: 1, steer: 0.6 }); brSlip = Math.max(brSlip, Math.abs(c.bodySlipAngle)); if (Math.abs(c.bodySlipAngle) > 0.7) brSpun = true; });
      o[kmh] = { liftSlipDeg: r2(deg(slipMax), 1), liftYawRise: r2(yawMax / Math.max(yaw0, 0.01)), liftSpun: spun, trailBrakeSlipDeg: r2(deg(brSlip), 1), trailBrakeSpun: brSpun };
    }
    return o;
  },
  // Handbrake drift: ~80 km/h, turn in, pull the handbrake, then drive it out in different ways.
  drift(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    const run = (label, fn) => {
      rig.launch(Math.min(80, rig.cfg.topSpeedKmh * 0.6));
      const hold = rig.holdSpeed(70);
      rig.secs(0.8, () => rig.input({ ...hold(), steer: 0.5 }));
      let slipMax = 0, tSlide = 0, t = 0, tRec = null, spun = false, yawTotal = 0, slipAt3 = null, minKmh = 999;
      rig.secs(0.7, () => { rig.input({ throttle: 0.4, steer: 0.5, handbrake: 1 }); slipMax = Math.max(slipMax, Math.abs(c.bodySlipAngle)); });
      rig.secs(6, () => {
        t += dt;
        const cs = fn(c, t);
        rig.input({ throttle: cs.throttle, steer: cs.steer });
        const slip = Math.abs(c.bodySlipAngle);
        slipMax = Math.max(slipMax, slip);
        if (slip > 0.3) tSlide += dt;
        if (slip > 1.2) spun = true;
        if (tRec === null && t > 0.3 && slip < 0.09 && c.speed > 3) tRec = t;
        if (t >= 2.99 && slipAt3 === null) slipAt3 = slip;
        minKmh = Math.min(minKmh, c.kmh);
        yawTotal += rig.yawRate() * dt;
      });
      o[label] = { peakSlipDeg: r2(deg(slipMax), 1), slideS: r2(tSlide), slipAt3sDeg: r2(deg(slipAt3 ?? 0), 1), recoveredS: r2(tRec), spun, headingDeg: r2(Math.abs(deg(yawTotal)), 0), minKmh: r2(minKmh, 0) };
    };
    const sgn = (c) => Math.sign(c.bodySlipAngle) || 1;
    run('powerDrift', () => ({ throttle: 1, steer: 0 }));                       // keyboard: throttle only, the assist does the rest
    run('liftOff', (c, t) => ({ throttle: t < 1.2 ? 1 : 0, steer: 0 }));          // let go of the throttle after 1.2 s: should straighten smoothly
    run('openUp', (c) => ({ throttle: 1, steer: -sgn(c) }));                      // steer INTO the slide: bigger angle
    run('closeUp', (c) => ({ throttle: 1, steer: sgn(c) }));                      // counter-steer: smaller angle
    run('handsOff', () => ({ throttle: 0, steer: 0 }));                           // let go of everything
    run('lockAndFloor', () => ({ throttle: 1, steer: 0.5 }));                     // the "wrong" input: keep the original lock and floor it
    return o;
  },
  // Understeer / oversteer balance: steady turn at 80 km/h at 70% key; compare front and rear slip angles.
  balance(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    for (const [name, steer] of [['mid', 0.45], ['limit', 1]]) {
      rig.launch(80);
      const hold = rig.holdSpeed(80);
      let af = 0, ar = 0, n = 0, lat = 0;
      rig.secs(4, (i) => {
        rig.input({ ...hold(), steer });
        if (i > 120 * 2.5) { af += (Math.abs(c.wheels[0].slipAngle) + Math.abs(c.wheels[1].slipAngle)) / 2; ar += (Math.abs(c.wheels[2].slipAngle) + Math.abs(c.wheels[3].slipAngle)) / 2; lat += Math.abs(rig.latG()); n++; }
      });
      // positive = front slides more than the rear = understeer
      o[name] = { latG: r2(lat / n), frontSlipDeg: r2(deg(af / n)), rearSlipDeg: r2(deg(ar / n)), balanceDeg: r2(deg((af - ar) / n)) };
    }
    return o;
  },
  // Reverse: pull away backwards, brake from reverse, and what happens when you brake to a stop and keep holding S.
  reverse(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    rig.reset();
    rig.input({ brake: 1 });
    let t = 0, tGo = null, v10 = null, vmax = 0;
    rig.secs(8, () => { t += dt; vmax = Math.max(vmax, -c.forwardSpeed); if (tGo === null && c.forwardSpeed < -0.5) tGo = t; if (v10 === null && c.forwardSpeed < -10 / 3.6) v10 = t; });
    o.startsAfterS = r2(tGo); o.to10kmhS = r2(v10); o.topKmh = r2(vmax * 3.6, 0);
    // brake from reverse (throttle key in reverse gear)
    let stopT = null, d0 = c.position.clone(), tt = 0, jerk = 0, pg = 0;
    rig.secs(4, () => { tt += dt; rig.input({ throttle: 1 }); const g = rig.longG(); jerk = Math.max(jerk, Math.abs(g - pg) / dt); pg = g; if (stopT === null && c.forwardSpeed > -0.05) stopT = tt; });
    o.brakeFromReverseS = r2(stopT); o.brakeJerk = r2(jerk, 0);
    // forward -> hold brake until stopped -> does it reverse right away?
    rig.launch(40);
    rig.input({ brake: 1 });
    let tStop = null, tRev = null; tt = 0;
    rig.secs(8, () => { tt += dt; if (tStop === null && c.forwardSpeed < 0.1) tStop = tt; if (tStop !== null && tRev === null && c.forwardSpeed < -0.3) tRev = tt; });
    o.holdBrakeStopS = r2(tStop); o.reverseKicksInAfterS = r2(tRev !== null && tStop !== null ? tRev - tStop : null);
    return o;
  },
  // Bumps: 7 cm hump, 3 cm washboard and a 12 cm step at 60 km/h on the rough-road strip (x = 500).
  bumps(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    const run = (kmh, z0, z1) => {
      rig.launch(kmh, 500);
      rig.car.body.setTranslation({ x: 500, y: rig.h0 + 0.1, z: z0 }, true);
      rig.secs(0.3, () => rig.input(rig.holdSpeed(kmh)()));
      const hold = rig.holdSpeed(kmh);
      let vMax = 0, accMax = 0, air = 0, airMax = 0, pitchMax = 0, rollMax = 0, bottoms = 0, maxComp = 0, yawMax = 0, xDrift = 0;
      const x0 = c.position.x;
      let tAfter = null, osc = 0, prevSign = 0, tEnd = null;
      rig.secs(Math.abs(z1 - z0) / (kmh * KMH) + 2.5, () => {
        rig.input(hold());
        const a = Math.abs(c.localAccel.y) / 9.81; accMax = Math.max(accMax, a);
        if (c.airborne) { air += dt; airMax = Math.max(airMax, air); } else air = 0;
        pitchMax = Math.max(pitchMax, Math.abs(rig.pitch())); rollMax = Math.max(rollMax, Math.abs(rig.roll()));
        for (const w of c.wheels) { maxComp = Math.max(maxComp, w.compression); if (w.overCompression > 0) bottoms++; }
        yawMax = Math.max(yawMax, Math.abs(rig.yawRate()));
        xDrift = Math.max(xDrift, Math.abs(c.position.x - x0));
      });
      // post-obstacle settling: count vertical-velocity sign changes with amplitude > 0.1 m/s over the next 2 s
      let sc = 0, ps = 0;
      rig.secs(2, () => { rig.input(hold()); const vy = c.body.linvel().y; const sg = Math.abs(vy) > 0.1 ? Math.sign(vy) : 0; if (sg && ps && sg !== ps) sc++; if (sg) ps = sg; });
      return { peakVertG: r2(accMax), airMaxS: r2(airMax), pitchDeg: r2(deg(pitchMax)), rollDeg: r2(deg(rollMax)), bottomOuts: bottoms, bounceAfter: sc, driftM: r2(xDrift), yawDegS: r2(deg(yawMax), 1) };
    };
    o.hump60 = run(60, -110, -190);
    o.hump100 = run(100, -50, -190);
    o.washboard60 = run(60, -270, -350);
    o.step40 = run(40, -470, -540);
    return o;
  },
  // Surfaces: stopping distance and steady cornering on asphalt, concrete, dirt and grass.
  surfaces(rig) {
    const o = {}, c = rig.car, dt = rig.dt;
    for (const [name, x] of [['asphalt', 0], ['concrete', 3000], ['dirt', 2000], ['grass', 1000]]) {
      rig.launch(60, x);
      rig.input({ brake: 1 });
      const x0 = c.position.clone(); let slip = 0, stop = null;
      rig.secs(8, () => { slip = Math.max(slip, Math.abs(c.bodySlipAngle)); if (stop === null && c.forwardSpeed < 0.05) stop = c.position.distanceTo(x0); if (stop !== null) rig.input({}); });
      rig.launch(45, x);
      const hold = rig.holdSpeed(45); let latSum = 0, n = 0, sMax = 0, spun = false;
      rig.secs(5, (i) => { rig.input({ ...hold(), steer: 0.7 }); if (i > 120 * 2) { latSum += Math.abs(rig.latG()); n++; } sMax = Math.max(sMax, Math.abs(c.bodySlipAngle)); if (sMax > 0.8) spun = true; });
      let acc = null, tt = 0;
      rig.reset(x); rig.input({ throttle: 1 });
      rig.secs(10, () => { tt += dt; if (acc === null && c.kmh >= 60) acc = tt; });
      o[name] = { stop60m: r2(stop, 1), brakeSlipDeg: r2(deg(slip), 1), cornerLatG: r2(latSum / n), cornerSlipDeg: r2(deg(sMax), 1), spun, zeroTo60: r2(acc) };
    }
    return o;
  },
};

/** Runs every scenario for every car. `handling` picks the handling preset (src/vehicle/Handling.js). */
export async function runLab({ handling = process.env.HANDLING || 'normal' } = {}) {
  const results = {};
  for (const cfg of CARS) {
    if (only && cfg.id !== only) continue;
    results[cfg.id] = {};
    for (const [name, fn] of Object.entries(scenarios)) {
      if (!want(name)) continue;
      const physics = await makeWorld();
      const rig = new Rig(physics, cfg);
      if (handling !== 'normal') {
        // the preset and the assist toggles it selects in Settings (Simulation: no traction / countersteer assist)
        rig.car.setHandling(handling);
        const a = HANDLING[handling].assists;
        Object.assign(rig.car.assists, { abs: a.abs, tcs: a.tcs, steering: a.steeringAssist });
        rig.settle();
      }
      results[cfg.id][name] = fn(rig, physics);
    }
  }
  return results;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = await runLab();
  for (const [id, sc] of Object.entries(res)) {
    console.log(`\n=== ${id} ===`);
    for (const [name, v] of Object.entries(sc)) console.log(`${name.padEnd(9)} ${JSON.stringify(v)}`);
  }
  if (process.env.JSON) writeFileSync(process.env.JSON, JSON.stringify(res, null, 1));
}
