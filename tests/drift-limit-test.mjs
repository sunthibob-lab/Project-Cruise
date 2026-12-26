// Drifting: tight at sane speeds, dangerous when too fast. Every garage car, scripted keyboard inputs on open
// tarmac with the presets a player uses. Run: npm run test:drift-limit
//  1. tighter: the presets' drift settings make the arc clearly smaller than the same car without them
//  2. up to 90 km/h a handbrake drift never spins or rolls a car (Easy and Normal, driver aids on)
//  3. far over the limit speed it does: every car spins or rolls, the tall ones roll; the low sports cars mostly spin
//  4. a quick counter-steer still saves many of them just over the limit
//  5. only drifts are affected: full steering at 150 km/h without the handbrake neither spins nor rolls a car,
//     and AI cars (no preset) have none of it
import { HANDLING } from '../src/vehicle/Handling.js';
import { CARS } from '../src/vehicle/Cars.js';
import { makeWorld, Rig } from './helpers/rig.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };

async function drive(cfg, preset, kmh, fn, secs = 6) {
  const rig = new Rig(await makeWorld(), cfg), c = rig.car, a = HANDLING[preset].assists;
  c.setHandling(preset);
  Object.assign(c.assists, { abs: a.abs, tcs: a.tcs, steering: a.steeringAssist });
  rig.launch(kmh);
  let t = 0, turn = 0, dist = 0, prev = null, up = 1, beta = 0;
  rig.secs(secs, () => {
    rig.input(fn(t, c));
    t += rig.dt;
    const v = c.body.linvel(), sp = Math.hypot(v.x, v.z), course = Math.atan2(v.x, -v.z);
    if (prev !== null && t > 0.5 && t < 3.5 && sp > 3) {
      const d = course - prev;
      turn += Math.abs(Math.atan2(Math.sin(d), Math.cos(d)));
      dist += sp * rig.dt;
    }
    prev = course;
    up = Math.min(up, rig.upY());
    if (sp > 4) beta = Math.max(beta, Math.abs(Math.atan2(c.lateralSpeed, c.forwardSpeed)));
  });
  return { radius: dist / Math.max(turn, 0.01), rolled: up < 0.3, spun: beta > 1.75 };
}
// Turn in, pull the handbrake until `hb` seconds, then power with the wheel still turned.
const drift = (hb) => (t) => (t < 0.25 ? { throttle: 0.5, steer: 1 } : t < hb ? { throttle: 0.3, steer: 1, handbrake: 1 } : { throttle: 1, steer: 1 });
// The same, but a driver who counter-steers a quarter of a second after letting go of the handbrake.
const save = (t, c) => (t < 0.8 ? drift(0.8)(t) : t < 1.05 ? { throttle: 0.2, steer: 0 } : { throttle: 0.25, steer: Math.abs(c.bodySlipAngle) > 0.06 ? Math.sign(c.rearSlipAngle) * Math.min(1, Math.abs(c.rearSlipAngle) * 3) : 0 });
const LOW = ['street', 'super', 'hyper'], TALL = ['suv', 'pickup'];
const out = (r) => (r.rolled ? 'rolls' : r.spun ? 'spins' : 'holds');

for (const preset of ['easy', 'normal']) {
  const P = HANDLING[preset], name = P.label.toUpperCase();
  // 1 + 2
  const ratio = {}, bad = [];
  for (const cfg of CARS) {
    let sum = 0, n = 0;
    for (const kmh of [60, 75, 90]) for (const hb of [0.8, 1.4]) {
      const now = await drive(cfg, preset, kmh, drift(hb), 3.5);
      if (now.spun || now.rolled) bad.push(`${cfg.id} ${kmh}: ${out(now)}`);
      const keep = { driftGrip: P.driftGrip, driftSteer: P.driftSteer };
      Object.assign(P, { driftGrip: 0, driftSteer: 1 });
      const plain = await drive(cfg, preset, kmh, drift(hb), 3.5);
      Object.assign(P, keep);
      sum += now.radius / plain.radius; n++;
    }
    ratio[cfg.id] = sum / n;
  }
  const mean = Object.values(ratio).reduce((a, b) => a + b, 0) / CARS.length;
  check(`${name}: drifts are tighter (at least 15% on average, every car at least 8%)`, mean < 0.85 && Object.values(ratio).every((r) => r < 0.92), `x${mean.toFixed(2)}: ${Object.entries(ratio).map(([k, r]) => `${k} ${r.toFixed(2)}`).join(' ')}`);
  check(`${name}: a handbrake drift at 60-90 km/h neither spins nor rolls any car`, bad.length === 0, bad.join(', '));
  // 3
  const far = {};
  for (const cfg of CARS) far[cfg.id] = [out(await drive(cfg, preset, 135, drift(1.6))), out(await drive(cfg, preset, 150, drift(1.6))), out(await drive(cfg, preset, 150, drift(0.8)))];
  const list = Object.entries(far).map(([k, r]) => `${k} ${r.join('/')}`).join(', ');
  check(`${name}: far too fast (135-150 km/h) every car loses it in at least two of three drifts`, Object.values(far).every((r) => r.filter((o) => o !== 'holds').length >= 2), list);
  check(`${name}: the tall cars roll over at 150 km/h`, TALL.every((id) => far[id][1] === 'rolls' && far[id][2] === 'rolls'), '');
  check(`${name}: the low sports cars spin instead of rolling at 150 km/h`, LOW.every((id) => far[id].every((o) => o !== 'rolls')), '');
  // 4
  const saved = [];
  for (const cfg of CARS) if (out(await drive(cfg, preset, 125, save)) === 'holds') saved.push(cfg.id);
  check(`${name}: at 125 km/h a quick counter-steer saves at least half the cars`, saved.length >= 5, saved.join(' '));
  // 5
  const plain = [];
  for (const cfg of CARS) {
    const r = await drive(cfg, preset, Math.min(150, cfg.topSpeedKmh * 0.9), (t) => ({ throttle: 0.6, steer: t < 2.5 ? 1 : -1 }));
    if (r.spun || r.rolled) plain.push(`${cfg.id} ${out(r)}`);
  }
  check(`${name}: without the handbrake, full steering both ways at 150 km/h is still safe`, plain.length === 0, plain.join(', '));
}
const B = HANDLING.base;
check('AI cars drive without any of this', B.driftGrip === 0 && B.trip === 0 && B.rollSafe === 0 && B.driftSafe === Infinity);
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll drift limit checks passed');
process.exit(failures ? 1 : 0);
