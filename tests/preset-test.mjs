// Handling presets (Settings → Gameplay → Handling): every garage car in the handling lab with EASY, NORMAL and
// SIMULATION (each with the assist toggles the preset selects), plus a keyboard countersteer test without the
// countersteer assist. Checks that the presets differ in the intended direction and that none of them is unsafe
// or broken: no spins in ordinary driving, the handbrake still starts a drift, a slide can be caught.
// Run: npm run test:presets   (about 4 minutes)
import { CARS } from '../src/vehicle/Cars.js';
import { HANDLING } from '../src/vehicle/Handling.js';
import { makeWorld, Rig, deg } from './helpers/rig.mjs';

process.env.SCEN ||= 'steer,recover,slalom,liftoff,drift,balance,surfaces';
const { runLab } = await import('./handling-lab.mjs');

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const P = ['easy', 'normal', 'simulation'];
const L = {};
for (const h of P) L[h] = await runLab({ handling: h });
const ids = Object.keys(L.normal);
const per = (fn) => ids.map((id) => `${id}:${P.map((h) => fn(L[h][id])).join('/')}`).join(' ');
const mean = (h, fn) => ids.reduce((s, id) => s + fn(L[h][id]), 0) / ids.length;
const ordered = (fn, tol = 0) => ids.every((id) => fn(L.easy[id]) <= fn(L.normal[id]) + tol && fn(L.normal[id]) <= fn(L.simulation[id]) + tol);

// Keyboard countersteer without the assist: handbrake turn at 60 km/h, then countersteer with the keys (full key
// once the rear is out past ~10 deg) and lift off if the slide passes ~25 deg, as a player would.
const catchSlide = {};
for (const h of P) for (const cfg of CARS) {
  const physics = await makeWorld();
  const rig = new Rig(physics, cfg);
  rig.car.setHandling(h);
  rig.car.assists.steering = false;
  rig.car.assists.tcs = HANDLING[h].assists.tcs;
  rig.launch(60);
  const c = rig.car;
  let peak = 0, spun = false;
  rig.secs(0.5, () => rig.input({ steer: -1, handbrake: 1, throttle: 0.3 }));
  rig.secs(5, () => {
    const s = c.rearSlipAngle;
    peak = Math.max(peak, Math.abs(s));
    if (Math.abs(c.bodySlipAngle) > 1.4) spun = true;
    rig.input({ steer: s > 0.17 ? 1 : s < -0.17 ? -1 : s > 0.06 ? 0 : -0.3, throttle: Math.abs(s) > 0.45 ? 0 : 0.55 });
  });
  catchSlide[`${h}:${cfg.id}`] = { peakDeg: Math.round(deg(peak)), spun };
}

console.log('');
check('EASY slides least, SIMULATION most: body slip at full key, 100 km/h (every car)', ordered((r) => r.steer['100'].bodySlipDeg), per((r) => r.steer['100'].bodySlipDeg));
check('EASY settles quickest after letting go at the limit (120 km/h), SIMULATION slowest', ordered((r) => r.recover['120']?.yawSettledS ?? 0, 0.02), per((r) => r.recover['120']?.yawSettledS));
// Easy has more grip (so more total roll at its higher limit): compare roll per g of cornering.
const rollPerG = (r) => r.steer['100'].rollDeg / Math.max(r.steer['100'].latG, 0.1);
check('body roll per g grows from EASY to SIMULATION (stiffer anti-roll on Easy)', ordered(rollPerG), per((r) => +rollPerG(r).toFixed(2)));
// Easy turns in much harder than before, so a few degrees of body slip in a flick is normal there; it must stay
// about as calm as NORMAL (within 0.5 deg on average, never past 5 deg) and SIMULATION must step out most.
const flick = (r) => Math.max(...Object.values(r.slalom).map((s) => s.maxSlipDeg));
check('slalom flicks: EASY about as calm as NORMAL (never past 5 deg), SIMULATION steps out most', mean('easy', flick) <= mean('normal', flick) + 0.5 && ids.every((id) => flick(L.easy[id]) < 5) && mean('normal', flick) < mean('simulation', flick), per(flick));
check('SIMULATION understeers more at the limit (overdriven front tyres)', ids.every((id) => L.simulation[id].balance.limit.balanceDeg > L.normal[id].balance.limit.balanceDeg), per((r) => r.balance.limit.balanceDeg));
check('EASY has more grip on grass (easier to get back onto the road)', ids.every((id) => L.easy[id].surfaces.grass.cornerLatG > L.normal[id].surfaces.grass.cornerLatG), per((r) => r.surfaces.grass.cornerLatG));
for (const h of P) {
  const ok = ids.every((id) => {
    const r = L[h][id];
    return Object.values(r.steer).every((s) => !s.spun) && Object.values(r.slalom).every((s) => !s.spun && s.maxSlipDeg < 20) && Object.values(r.liftoff).every((l) => !l.liftSpun && !l.trailBrakeSpun);
  });
  check(`${h.toUpperCase()}: no spin at full key, in keyboard slalom flicks (slip < 20 deg), lifting off or trail-braking in a corner`, ok, per((r) => Math.max(...Object.values(r.slalom).map((s) => s.maxSlipDeg))));
  check(`${h.toUpperCase()}: the handbrake starts a real slide in every car (peak slip >= 20 deg)`, ids.every((id) => L[h][id].drift.powerDrift.peakSlipDeg >= 20), ids.map((id) => `${id}:${L[h][id].drift.powerDrift.peakSlipDeg}`).join(' '));
  check(`${h.toUpperCase()}: a keyboard countersteer (no assist) catches a handbrake slide in every car`, CARS.every((c) => !catchSlide[`${h}:${c.id}`].spun), CARS.map((c) => `${c.id}:${catchSlide[`${h}:${c.id}`].peakDeg}`).join(' '));
}
check('EASY and NORMAL: no drift input spins any car (the countersteer assist is on)', ['easy', 'normal'].every((h) => ids.every((id) => Object.values(L[h][id].drift).every((d) => !d.spun))), '');
check('rear-drive cars still hold a power slide in EASY and NORMAL (Street, Muscle >= 3 s)', ['easy', 'normal'].every((h) => L[h].street.drift.powerDrift.slideS >= 3 && L[h].muscle.drift.powerDrift.slideS >= 3), P.map((h) => `${h}:${L[h].street.drift.powerDrift.slideS}/${L[h].muscle.drift.powerDrift.slideS}`).join(' '));
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll handling-preset checks passed');
process.exit(failures ? 1 : 0);
