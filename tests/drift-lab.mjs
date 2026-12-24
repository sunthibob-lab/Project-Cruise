import { HANDLING } from '../src/vehicle/Handling.js';
import { CAR_BY_ID, CARS } from '../src/vehicle/Cars.js';
import { driftFactor } from '../src/game/Economy.js';
import { makeWorld, Rig } from './helpers/rig.mjs';
// Drift-event scoring (EventManager.tickDrift) applied to scripted keyboard manoeuvres on open tarmac.
function score(rig, secs, fn) {
  const c = rig.car, dt = rig.dt; let t = 0, chain = 0, chainT = 0, idle = 0, mult = 1, total = 0, slideT = 0, rmax = 0;
  const x0 = c.position.x, z0 = c.position.z; const pts = [];
  rig.secs(secs, () => {
    t += dt; rig.input(fn(c, t));
    let down = 0; for (const w of c.wheels) if (w.contact) down++;
    const speed = c.forwardSpeed, slip = Math.abs(c.bodySlipAngle || 0);
    if (speed > 6 && slip > 0.18 && slip < 1.6 && down >= 3) { chainT += dt; idle = 0; slideT += dt; chain += dt * speed * Math.min(1, (slip - 0.1) / 0.45) * 9; mult = Math.min(3, 1 + Math.floor(chainT / 2) * 0.5); }
    else if (chain > 0) { idle += dt; if (idle > 1.1) { total += chain * mult; chain = chainT = idle = 0; mult = 1; } }
    pts.push([c.position.x, c.position.z]);
  });
  total += chain * mult;
  // size of the area used in the last half: bounding box
  const tail = pts.slice(pts.length / 2); const xs = tail.map((p) => p[0]), zs = tail.map((p) => p[1]);
  return { pts: Math.round(total), slideS: +slideT.toFixed(1), box: `${Math.round(Math.max(...xs) - Math.min(...xs))}x${Math.round(Math.max(...zs) - Math.min(...zs))} m`, kmh: Math.round(c.kmh) };
}
const setup = async (cfg, preset, entry) => {
  const physics = await makeWorld();
  const rig = new Rig(physics, cfg);
  rig.car.setHandling(preset); const a = HANDLING[preset].assists; Object.assign(rig.car.assists, { abs: a.abs, tcs: a.tcs, steering: a.steeringAssist }); rig.settle();
  rig.launch(Math.min(entry, cfg.topSpeedKmh * 0.6));
  return rig;
};
const powerDrift = (c, t) => (t < 0.8 ? { throttle: 0.6, steer: 0.5 } : t < 1.5 ? { throttle: 0.4, steer: 0.5, handbrake: 1 } : { throttle: 1, steer: 0 });

if (process.env.EXPLOIT) {
  // Circling on open tarmac: donuts and a held power-drift circle.
  for (const id of (process.env.CARS || 'street,starter').split(',')) for (const preset of ['easy', 'normal']) {
    const res = {};
    for (const [name, entry, fn] of [
      ['donut full lock', 40, (c, t) => (t < 0.5 ? { throttle: 1, steer: 1, handbrake: 1 } : { throttle: 1, steer: 1 })],
      ['donut half lock', 40, (c, t) => (t < 0.5 ? { throttle: 1, steer: 1, handbrake: 1 } : { throttle: 1, steer: 0.5 })],
      ['donut 80% thr', 40, (c, t) => (t < 0.5 ? { throttle: 1, steer: 1, handbrake: 1 } : { throttle: 0.8, steer: 1 })],
      ['power drift circle', 70, powerDrift],
    ]) res[name] = score(await setup(CAR_BY_ID[id], preset, entry), 20, fn);
    console.log(id, preset, JSON.stringify(res));
  }
} else {
  // Fairness: the best street technique per car (no circling: city corners don't allow it), Easy preset,
  // with the event's drivetrain factor applied.
  const TECH = {
    'handbrake turns': [55, (c, t) => { const k = t % 4, s = Math.floor(t / 4) % 2 ? 1 : -1; return k < 1.2 ? { throttle: 1 } : k < 1.8 ? { throttle: 0, steer: s, handbrake: 1 } : { throttle: 1, steer: 0 }; }],
    // Kick it with the handbrake, then hold the slide on the throttle for a corner's length and straighten up.
    'power slides': [60, (c, t) => { const k = t % 5, s = Math.floor(t / 5) % 2 ? 1 : -1; return k < 1.2 ? { throttle: 1 } : k < 1.7 ? { throttle: 0.4, steer: s, handbrake: 1 } : k < 4 ? { throttle: 1, steer: -s * 0.2 } : { throttle: 0.5, steer: 0 }; }],
    'long handbrake slides': [60, (c, t) => { const k = t % 5, s = Math.floor(t / 5) % 2 ? 1 : -1; return k < 1.5 ? { throttle: 1 } : k < 2.7 ? { throttle: 0.3, steer: s, handbrake: 1 } : { throttle: 1, steer: -s * 0.3 }; }],
  };
  const best = {}, raw = {};
  for (const cfg of CARS.filter((c) => !process.env.CARS || process.env.CARS.split(',').includes(c.id))) {
    let top = 0, how = '';
    for (const [name, [entry, fn]] of Object.entries(TECH)) { const p = score(await setup(cfg, 'easy', entry), 20, fn).pts; if (p > top) { top = p; how = name; } }
    raw[cfg.id] = top; best[cfg.id] = Math.round(top * driftFactor(cfg));
    console.log(`${cfg.id.padEnd(8)} ${cfg.drive}  raw ${String(top).padStart(5)}  x${driftFactor(cfg)} = ${String(best[cfg.id]).padStart(5)} pts in 20 s  (${how})`);
  }
  if (!process.env.CARS) {
    const med = (d) => { const v = CARS.filter((c) => c.drive === d).map((c) => best[c.id]); return Math.round(v.reduce((a, b) => a + b, 0) / v.length); };
    const ref = best.street, fails = [];
    for (const d of ['FWD', 'AWD']) { const r = med(d) / ref; console.log(`${d} average ${med(d)} = ${Math.round(r * 100)}% of the Street Racer (${ref})`); if (r < 0.7) fails.push(`${d} average under 70% of the Street Racer`); }
    if (best.starter < 0.6 * ref) fails.push('the free Starter Coupe is under 60% of the Street Racer');
    for (const c of CARS) if (best[c.id] * 3 < 800) fails.push(`${c.id} can't reach bronze in 60 s`);
    console.log(fails.length ? `FAIL: ${fails.join('; ')}` : 'PASS: every drivetrain is within reach of the rear-drive cars');
    process.exitCode = fails.length ? 1 : 0;
  }
}
