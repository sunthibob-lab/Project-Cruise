import { HANDLING } from '../src/vehicle/Handling.js';
import { CAR_BY_ID } from '../src/vehicle/Cars.js';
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
for (const id of (process.env.CARS || 'street,starter').split(',')) for (const preset of ['easy', 'normal']) {
  const res = {};
  for (const [name, entry, fn] of [
    ['donut full lock', 40, (c, t) => (t < 0.5 ? { throttle: 1, steer: 1, handbrake: 1 } : { throttle: 1, steer: 1 })],
    ['donut half lock', 40, (c, t) => (t < 0.5 ? { throttle: 1, steer: 1, handbrake: 1 } : { throttle: 1, steer: 0.5 })],
    ['donut 80% thr', 40, (c, t) => (t < 0.5 ? { throttle: 1, steer: 1, handbrake: 1 } : { throttle: 0.8, steer: 1 })],
    ['power drift (lab recipe)', 70, (c, t) => (t < 0.8 ? { throttle: 0.6, steer: 0.5 } : t < 1.5 ? { throttle: 0.4, steer: 0.5, handbrake: 1 } : { throttle: 1, steer: 0 })],
  ]) {
    const physics = await makeWorld();
    const rig = new Rig(physics, CAR_BY_ID[id]);
    rig.car.setHandling(preset); const a = HANDLING[preset].assists; Object.assign(rig.car.assists, { abs: a.abs, tcs: a.tcs, steering: a.steeringAssist }); rig.settle();
    rig.launch(entry);
    res[name] = score(rig, 20, fn);
  }
  console.log(id, preset, JSON.stringify(res));
}
