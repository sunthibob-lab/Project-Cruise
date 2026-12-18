// Steady-state turning at 60 / 100 / 150 / 200 km/h with full key, per handling preset (HS=base,easy,normal,simulation; ONLY=<car id>).
// Prints lateral g, yaw rate, turning radius, time to 63% of the yaw response, peak body slip and the lowest up-vector (rollover check).
import { CARS } from '../src/vehicle/Cars.js';
import { HANDLING } from '../src/vehicle/Handling.js';
import { makeWorld, Rig, deg } from './helpers/rig.mjs';
const presets = (process.env.HS || 'easy,normal').split(',');
for (const h of presets) for (const cfg of CARS) {
  if (process.env.ONLY && cfg.id !== process.env.ONLY) continue;
  const physics = await makeWorld();
  const rig = new Rig(physics, cfg); const c = rig.car;
  c.setHandling(h); const a = HANDLING[h].assists; Object.assign(c.assists, { abs: a.abs, tcs: a.tcs, steering: a.steeringAssist }); rig.settle();
  const out = [];
  for (const kmh of [60, 100, 150, 200]) {
    if (kmh > cfg.topSpeedKmh * 0.9) { out.push(`${kmh}: -`); continue; }
    rig.launch(kmh);
    const hold = rig.holdSpeed(kmh);
    let t = 0, t63 = null, slip = 0, lat = 0, yr = 0, n = 0, minUp = 1;
    const target = [];
    rig.secs(3, () => {
      t += rig.dt; rig.input({ ...hold(), steer: 1 });
      slip = Math.max(slip, Math.abs(c.bodySlipAngle)); minUp = Math.min(minUp, rig.upY());
      if (t > 2) { lat += Math.abs(rig.latG()); yr += Math.abs(rig.yawRate()); n++; }
      target.push([t, Math.abs(rig.yawRate())]);
    });
    lat /= n; yr /= n;
    t63 = target.find(([, y]) => y > 0.63 * yr)?.[0];
    const R = (c.speed) / Math.max(yr, 1e-3);
    out.push(`${kmh}: ${lat.toFixed(2)}g ${deg(yr).toFixed(0)}°/s R${R.toFixed(0)}m t63 ${t63?.toFixed(2)} slip ${deg(slip).toFixed(1)} up ${minUp.toFixed(2)}`);
  }
  console.log(h.padEnd(6), cfg.id.padEnd(7), out.join(' | '));
}
