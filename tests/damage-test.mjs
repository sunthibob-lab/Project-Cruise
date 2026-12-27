// Body damage and detachable wheels (headless, real Rapier physics). Run: npm run test:damage
// Damage is cosmetic: these checks also prove crashes never change the engine, steering, brakes or grip.
import * as THREE from 'three';
import { PhysicsWorld, SURFACES } from '../src/physics/PhysicsWorld.js';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { SEDAN } from '../src/vehicle/VehicleConfig.js';
import { CARS, CAR_BY_ID, restHeight } from '../src/vehicle/Cars.js';
import { PART_GROUPS, HUB_RADIUS, repairSummary } from '../src/vehicle/Damage.js';
import { Debris } from '../src/fx/Debris.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
  if (!ok) failures++;
};
const f2 = (x) => x.toFixed(2);

/** Flat pad with a concrete wall across z = -60 (front face at z = -59). */
async function makeWorld({ wall = true, long = false } = {}) {
  const physics = await PhysicsWorld.create();
  // `long`: a 5 km runway north (-z) for top-speed runs, so no car drives off the edge and falls.
  if (long) physics.addStaticBox(0, -0.5, -2000, 800, 0.5, 2800, SURFACES.asphalt);
  else physics.addStaticBox(0, -0.5, 0, 800, 0.5, 800, SURFACES.asphalt);
  if (wall) physics.addStaticBox(0, 3, -60, 30, 3, 1, SURFACES.concrete);
  return physics;
}

function rig(physics, cfg, pos = new THREE.Vector3(0, 0, 0), yaw = 0, opts) {
  const car = new Vehicle(physics, cfg, new THREE.Vector3(pos.x, restHeight(cfg) + 0.05, pos.z), yaw, opts);
  const events = [];
  car.damage.onImpact((e) => events.push(e));
  return { car, events };
}

function stepper(physics, cars) {
  return (n, fn) => {
    for (let i = 0; i < n; i++) {
      fn?.(i);
      for (const c of cars) c.step(physics.dt);
      physics.step();
      for (const c of cars) c.postStep();
      for (const c of cars) {
        const p = c.position;
        if (!Number.isFinite(p.x + p.y + p.z)) throw new Error('NaN in vehicle state');
      }
    }
  };
}

const input = (car, o = {}) => Object.assign(car.input, { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: false }, o);

/** Give the car a speed along its heading (wheels spinning to match) — a real body velocity, then physics takes over. */
function launch(car, kmh, reverse = false) {
  const v = (kmh / 3.6) * (reverse ? -1 : 1);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(car.quaternion);
  car.body.setLinvel({ x: fwd.x * v, y: 0, z: fwd.z * v }, true);
  for (const w of car.wheels) w.omega = v / car.cfg.wheelRadius;
}

/** Car at z, launched forward (toward -z) into the wall at kmh. Returns {car, events}. */
async function wallHit(id, kmh, { z = -50, settle = 240, after = 360, cfg = CAR_BY_ID[id] } = {}) {
  const physics = await makeWorld();
  const r = rig(physics, cfg, new THREE.Vector3(0, 0, z));
  const step = stepper(physics, [r.car]);
  step(settle);
  launch(r.car, kmh);
  step(after);
  return { ...r, physics, step };
}

// Baselines for driving measurements.
async function accelRun(car, physics, step, targetKmh = 80, maxT = 25) {
  input(car, { throttle: 1 });
  let t = 0;
  while (car.kmh < targetKmh && t < maxT) {
    step(1);
    t += physics.dt;
  }
  return t;
}


const P = (car) => car.damage.parts;
const grp = (car, label) => car.damage.groupDamage(PART_GROUPS.find((g) => g[0] === label)[1]);
const groups = (car) => PART_GROUPS.map(([l]) => `${l} ${f2(grp(car, l))}`).join(' ');
/** Drive the car sideways (its left side first, toward -x) into a wall along x = -21, or a post at x = -21, z = 0. */
async function sideHit(kmh, { cfg = CAR_BY_ID.starter, wheelZ = null, pole = false } = {}) {
  const physics = await makeWorld({ wall: false });
  if (pole) physics.addStaticBox(-21, 2, 0, 0.15, 2, 0.15, SURFACES.concrete); // a 30 cm post, right at the wheel
  else physics.addStaticBox(-22, 3, 0, 1, 3, 30, SURFACES.concrete);
  const z = wheelZ === null ? 0 : -cfg.wheelMounts[0][2] + wheelZ; // put a chosen body z at world z = 0
  const r = rig(physics, cfg, new THREE.Vector3(-19.4, 0, z)); // close to the wall: a car sliding sideways on its tyres stops fast
  const step = stepper(physics, [r.car]);
  step(240);
  r.car.body.setLinvel({ x: -kmh / 3.6, y: 0, z: 0 }, true);
  step(360);
  return { ...r, physics, step };
}

// --------------------------------------------------------------------- 1. no damage from small things
{
  const physics = await makeWorld({ wall: false });
  physics.addStaticBox(0, 0.05, -80, 10, 0.06, 0.3, SURFACES.curb);
  const { car, events } = rig(physics, CAR_BY_ID.starter);
  const step = stepper(physics, [car]);
  step(240);
  check('no damage at rest', events.length === 0 && car.damage.overall === 1);
  launch(car, 40);
  step(240);
  input(car, { brake: 1 });
  step(240);
  check('curb strike at 40 km/h + hard braking: no damage', car.damage.overall === 1, `overall=${f2(car.damage.overall)}`);
  const t = await wallHit('starter', 10);
  check('10 km/h bump: a light mark, nothing broken', t.car.damage.overall > 0.97 && t.car.damage.overall < 1 && t.events.every((e) => !e.broken.length && !e.detached.length), `${t.events.length} events`);
}

// --------------------------------------------------------------------- 2. location: front, rear, side, roof
{
  const { car, events } = await wallHit('starter', 35);
  const p = P(car);
  check('front hit (35 km/h): front parts damaged', p.frontBumper > 0.15 && grp(car, 'Front') > 0.15, groups(car));
  check('front hit: worst at the front by far, rear, sides and roof lightly marked', ['Rear', 'Roof', 'Sides'].every((g) => grp(car, g) > 0 && grp(car, g) < grp(car, 'Front') * 0.3), groups(car));
  check('front hit: one impact, kind wall, did not pass through', events.filter((e) => e.amount > 0).length === 1 && events[0].kind === 'wall' && car.position.z > -59.5);
}
{
  const physics = await makeWorld();
  const r = rig(physics, CAR_BY_ID.starter, new THREE.Vector3(0, 0, -50), Math.PI); // facing +z: tail toward the wall
  const step = stepper(physics, [r.car]);
  step(240);
  launch(r.car, 30, true);
  step(360);
  const p = P(r.car);
  check('rear hit (reversing, 30 km/h): rear bumper and trunk area damaged', p.rearBumper > 0.12 && grp(r.car, 'Rear') > 0.12, groups(r.car));
  check('rear hit: the front only lightly marked', grp(r.car, 'Front') > 0 && grp(r.car, 'Front') < grp(r.car, 'Rear') * 0.2, groups(r.car));
}
{
  const { car } = await sideHit(40);
  const p = P(car);
  check('side hit (left side, 40 km/h): left door / panels damaged', Math.max(p.doorL, p.fenderFL, p.fenderRL, p.sideSkirtL) > 0.15, `doorL ${f2(p.doorL)} fenderFL ${f2(p.fenderFL)} fenderRL ${f2(p.fenderRL)} skirt ${f2(p.sideSkirtL)}`);
  check('side hit: right side, front and rear bumpers marked far less', [p.doorR, p.frontBumper, p.rearBumper].every((v) => v > 0 && v < p.doorL * 0.5), `doorR ${f2(p.doorR)} front ${f2(p.frontBumper)} rear ${f2(p.rearBumper)}`);
  check('side hit: left mirror broken off', car.damage.detached.mirrorL && !car.damage.detached.mirrorR);
}
{
  const physics = await makeWorld({ wall: false });
  const cfg = CAR_BY_ID.starter;
  const car = new Vehicle(physics, cfg, new THREE.Vector3(0, 4, 0), 0);
  car.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI), true); // upside down
  const step = stepper(physics, [car]);
  step(360);
  const p = P(car);
  check('roof landing (upside down from 4 m): roof dented', p.roof > 0.1, `roof ${f2(p.roof)} windshield ${f2(p.windshield)} ${groups(car)}`);
  check('roof landing: bumpers untouched', p.frontBumper < 0.05 && p.rearBumper < 0.05);
}

// Roof accessories (SUV rails / crossbars) bend with the roof, then come off; a rear wing with the trunk.
{
  const physics = await makeWorld({ wall: false });
  const cfg = CAR_BY_ID.suv;
  const car = new Vehicle(physics, cfg, new THREE.Vector3(0, 4, 0), 0);
  const evs = [];
  car.damage.onImpact((e) => evs.push(e));
  const step = stepper(physics, [car]);
  const drops = [];
  for (let k = 0; k < 6 && !car.damage.detached.roofAcc; k++) {
    car.reset(new THREE.Vector3(0, 5, 0), 0);
    car.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI), true);
    step(300);
    drops.push(f2(car.damage.parts.roof));
  }
  const bent = evs.some((e) => e.loose.includes('roofAcc')), off = evs.some((e) => e.detached.includes('roofAcc'));
  check('roof accessories: repeated roof landings bend the rack, then knock it off', bent && off && car.damage.detached.roofAcc, `roof after each drop ${drops.join(' ')}`);
  check('roof accessories: none of the other detachables came off', !car.damage.detached.wing && !car.damage.detached.frontBumper && !car.damage.detached.rearBumper);
}
{
  const physics = await makeWorld();
  const r = rig(physics, CAR_BY_ID.street, new THREE.Vector3(0, 0, -50), Math.PI);
  const step = stepper(physics, [r.car]);
  let hits = 0;
  while (!r.car.damage.detached.wing && hits < 6) {
    r.car.reset(new THREE.Vector3(0, restHeight(r.car.cfg) + 0.05, -50), Math.PI);
    step(60);
    launch(r.car, 45, true);
    step(300);
    hits++;
  }
  check('rear wing: repeated reversing hits bend, then detach it', r.car.damage.detached.wing && r.events.some((e) => e.loose.includes('wing')), `${hits} hits, trunk ${f2(r.car.damage.parts.trunk)}`);
  check('rear wing: the roof accessories stay on', !r.car.damage.detached.roofAcc && r.car.damage.parts.roof < 0.35);
}

// --------------------------------------------------------------------- 3. progressive damage
{
  const small = await wallHit('starter', 16);
  const ps = P(small.car);
  const maxSmall = Math.max(...Object.values(ps));
  check('small knock (16 km/h): a small dent only, nothing broken', maxSmall > 0 && maxSmall < 0.25 && small.events.every((e) => !e.broken.length && !e.detached.length), `worst part ${f2(maxSmall)}`);
  const touched = Object.values(ps).filter((v) => v > 0.01).length;
  check('small knock: only a few parts affected', touched <= 6, `${touched} of ${Object.keys(ps).length} parts`);

  const physics = await makeWorld();
  const { car, events } = rig(physics, CAR_BY_ID.starter, new THREE.Vector3(0, 0, -50));
  const step = stepper(physics, [car]);
  step(240);
  const hist = [];
  for (let k = 0; k < 3; k++) {
    car.reset(new THREE.Vector3(0, restHeight(car.cfg) + 0.05, -50), 0);
    step(120);
    launch(car, 35);
    step(300);
    hist.push(P(car).frontBumper);
  }
  check('repeated 35 km/h hits: the same spot gets worse each time', hist[0] < hist[1] && hist[1] < hist[2], hist.map(f2).join(' -> '));
  check('repeated front hits: the rear wears too, far less than the front', grp(car, 'Rear') > 0 && grp(car, 'Rear') < grp(car, 'Front') * 0.5, groups(car));
  const dents = car.damage.dents;
  check('repeated hits deepen the same dent (merged, not scattered)', dents.length <= 3 && Math.max(...dents.map((d) => d.depth)) > 0.12, `${dents.length} dents, deepest ${f2(Math.max(...dents.map((d) => d.depth)))}`);

  const heavy = await wallHit('starter', 95);
  const d = heavy.car.damage;
  check('heavy hit (95 km/h): major front damage', d.parts.frontBumper > 0.8 && d.parts.hood > 0.4, groups(heavy.car));
  check('heavy: front bumper came off, headlights broken', d.detached.frontBumper && d.parts.headlightL >= 0.6 && d.parts.headlightR >= 0.6);
  check('heavy: hood popped loose', heavy.events.some((e) => e.loose.includes('hood')) || d.parts.hood >= 0.6, `hood ${f2(d.parts.hood)}`);
  check('heavy: did not pass through the wall', heavy.car.position.z > -59.5, `z=${f2(heavy.car.position.z)}`);
}

// --------------------------------------------------------------------- 4. wheels
{
  const { car } = await sideHit(60, { wheelZ: 0, pole: true });
  const w = car.damage.wheels;
  check('side hit on a post at the front-left wheel (60 km/h): that wheel damaged most, still on', w[0] > w[1] && w[0] > w[2] && w[0] > 0.3 && !car.damage.wheelOff[0], w.map(f2).join(' '));
  const wall = await sideHit(85);
  check('whole side into a wall (85 km/h): both left wheels damaged, right ones barely', wall.car.damage.wheels[0] > 0.3 && wall.car.damage.wheels[2] > 0.3 && wall.car.damage.wheels[1] < 0.25 && wall.car.damage.wheels[3] < 0.25, wall.car.damage.wheels.map(f2).join(' '));
  const sev = await sideHit(85, { wheelZ: 0, pole: true });
  check('severe side hit on a post at the wheel (85 km/h): the wheel comes off', sev.car.damage.wheelOff[0] && sev.events.some((e) => e.wheelsOff.includes(0)), sev.car.damage.wheels.map(f2).join(' '));
  check('only that wheel comes off', sev.car.damage.wheelOff.filter(Boolean).length === 1);
  check('the corner rides on the hub (smaller contact radius), the others unchanged', Math.abs(sev.car.wheels[0].radius - sev.car.cfg.wheelRadius * HUB_RADIUS) < 1e-9 && sev.car.wheels[1].radius === sev.car.cfg.wheelRadius);

  // Repeated medium hits at the same wheel eventually knock it off.
  const physics = await makeWorld({ wall: false });
  physics.addStaticBox(-22, 3, 0, 1, 3, 30, SURFACES.concrete);
  const cfg = CAR_BY_ID.starter;
  const r = rig(physics, cfg, new THREE.Vector3(-19.4, 0, -cfg.wheelMounts[0][2]));
  const step = stepper(physics, [r.car]);
  step(240);
  let hits = 0;
  while (!r.car.damage.wheelOff[0] && hits < 12) {
    r.car.reset(new THREE.Vector3(-19.4, restHeight(cfg) + 0.05, -cfg.wheelMounts[0][2]), 0);
    step(60);
    r.car.body.setLinvel({ x: -45 / 3.6, y: 0, z: 0 }, true);
    step(240);
    hits++;
  }
  check('repeated 45 km/h side hits at a wheel eventually detach it (not the first)', r.car.damage.wheelOff[0] && hits >= 2 && hits <= 8, `after ${hits} hits`);
}

// --------------------------------------------------------------------- 4a. the whole car takes damage, the way it drives doesn't change
{
  const NEW = ['windowRL', 'windowRR', 'plateF', 'plateR', 'exhaust', 'cabin'];
  for (const [what, r] of [['front', await wallHit('starter', 60)], ['side', await sideHit(60)]]) {
    const v = Object.values(r.car.damage.parts);
    check(`60 km/h ${what} crash: every part of the car is damaged, all four wheels too`, v.length === 30 && v.every((x) => x > 0.03) && r.car.damage.wheels.every((x) => x > 0.03), `least ${f2(Math.min(...v))}`);
  }
  const front = await wallHit('starter', 60);
  check('60 km/h front crash: the front number plate comes off', front.car.damage.detached.plateF && !front.car.damage.detached.plateR);
  const d = front.car.damage;
  for (let i = 0; i < 4; i++) d.applyImpact(new THREE.Vector3(0, -0.2, 2.2), new THREE.Vector3(0, 0, 1), 0.6, 16, 'wall');
  check('hard rear crashes: exhaust and rear plate come off', d.detached.exhaust && d.detached.plateR);
  d.reset();
  check('repair restores the new parts', NEW.every((n) => d.parts[n] === 0) && !d.detached.exhaust && !d.detached.plateF && !d.detached.plateR && d.wheelLoad.every((x) => x === 0));

  // What the game reacts to (shake, sound, skill combos, wheels coming off) and the AI cars keep the old scale.
  const old = (dv, tough = 1) => (dv <= 3 ? 0 : Math.min(1.5, (Math.pow(dv - 3, 1.35) * 0.018) / tough));
  const felt = front.events.filter((e) => e.kind === 'wall').reduce((s, e) => s + e.felt, 0), peak = Math.max(...front.events.map((e) => e.dv));
  check('the felt blow follows the old scale', Math.abs(felt - old(peak, front.car.damage.toughness)) < 0.02, `${f2(felt)} vs ${f2(old(peak, front.car.damage.toughness))}`);
  const w = await makeWorld(), ai = rig(w, CAR_BY_ID.sedan, new THREE.Vector3(0, 0, -50), 0, { liteDamage: true }), rival = rig(w, CAR_BY_ID.sedan, new THREE.Vector3(8, 0, -50), 0, { liteDamage: true, showDamage: true });
  const st = stepper(w, [ai.car, rival.car]);
  st(240); launch(ai.car, 60); launch(rival.car, 60); st(240);
  check('traffic and police keep the tougher tuning: no damage away from the hit', ai.car.damage.parts.rearBumper === 0 && ai.car.damage.parts.exhaust === 0 && ai.car.damage.overall > rival.car.damage.overall + 0.15, `AI ${f2(ai.car.damage.overall)} rival ${f2(rival.car.damage.overall)}`);
  check('race rivals are damaged all over like the player', Object.values(rival.car.damage.parts).every((x) => x > 0.02));

  const s = await wallHit('starter', 5), sd = s.car.damage, at = s.car.position.clone();
  for (let i = 0; i < 4000; i++) sd.wearDown([new THREE.Vector3(-0.95, 0, 0)], new THREE.Vector3(-1, 0, 0), 20, { broken: [], cracked: [], loose: [], detached: [], wheelsOff: [] });
  check('scraping wears the side it rubs, but never tears a panel off', sd.parts.doorL > 0.3 && sd.parts.doorL <= 0.421 && sd.parts.doorR === 0 && !sd.detached.doorL && at.y > 0, f2(sd.parts.doorL));
}

// --------------------------------------------------------------------- 4b. doors, hood and trunk on their hinges
{
  const tap = await sideHit(30), mid = await sideHit(45), hard = await sideHit(85);
  const h = (r) => r.car.damage.hinge, det = (r) => r.car.damage.detached;
  check('30 km/h side hit: the door is dented but stays shut', h(tap).doorL > 0.02 && h(tap).doorL < 0.42 && !det(tap).doorL, `strain ${f2(h(tap).doorL)}`);
  check('45 km/h side hit: the door comes loose, still on', h(mid).doorL >= 0.42 && !det(mid).doorL && mid.events.some((e) => e.loose.includes('doorL')), `strain ${f2(h(mid).doorL)}`);
  check('85 km/h side hit: the door is torn off, the other side stays on', det(hard).doorL && det(hard).mirrorL && !det(hard).doorR && hard.events.some((e) => e.detached.includes('doorL')));
  const four = await sideHit(90, { cfg: CAR_BY_ID.sedan }), two = await sideHit(90);
  check('four-door car: front and rear doors on that side both strained', h(four).doorL > 0.5 && h(four).doorRL > 0.5 && !det(four).doorRR && h(four).doorRR < h(four).doorRL, `front ${f2(h(four).doorL)} rear ${f2(h(four).doorRL)}`);
  check('two-door car: no rear-door damage or debris', h(two).doorRL === 0 && !det(two).doorRL);

  const f60 = await wallHit('starter', 40), f80 = await wallHit('starter', 60), f120 = await wallHit('starter', 120, { z: -40 });
  check('head-on: hood strained at 40, sprung at 60, torn off at 120 km/h', h(f60).hood > 0.1 && h(f60).hood < h(f80).hood && h(f80).hood >= 0.42 && !det(f80).hood && det(f120).hood, [f60, f80, f120].map((r) => f2(h(r).hood)).join(' -> '));
  check('head-on: trunk and doors still on', !det(f120).trunk && !det(f120).doorL && !det(f120).doorR);

  // Repeated medium hits tear the door off in the end.
  const physics = await makeWorld({ wall: false });
  physics.addStaticBox(-22, 3, 0, 1, 3, 30, SURFACES.concrete);
  const r = rig(physics, CAR_BY_ID.starter, new THREE.Vector3(-19.4, 0, 0));
  const step = stepper(physics, [r.car]);
  let hits = 0;
  while (!r.car.damage.detached.doorL && hits < 8) {
    r.car.reset(new THREE.Vector3(-19.4, restHeight(r.car.cfg) + 0.05, 0), 0);
    step(60);
    r.car.body.setLinvel({ x: -40 / 3.6, y: 0, z: 0 }, true);
    step(240);
    hits++;
  }
  check('repeated 40 km/h side hits work the door off (not the first)', r.car.damage.detached.doorL && hits >= 2, `after ${hits} hits`);

  // Wind: a sprung hood tears off at speed, never in town, and an undamaged one never.
  const wind = async (kmh, strain) => {
    const w = await makeWorld({ wall: false, long: true });
    const q = rig(w, CAR_BY_ID.starter);
    const st = stepper(w, [q.car]);
    st(120);
    q.car.damage.hinge.hood = strain;
    launch(q.car, kmh);
    st(120 * 8, () => { const lv = q.car.body.linvel(), k = kmh / 3.6 / Math.max(1, Math.hypot(lv.x, lv.z)); q.car.body.setLinvel({ x: lv.x * k, y: lv.y, z: lv.z * k }, true); });
    return { off: q.car.damage.detached.hood, ev: q.events.filter((e) => e.kind === 'tear').length };
  };
  const fast = await wind(170, 0.6), town = await wind(80, 0.6), sound = await wind(170, 0);
  check('wind tears a sprung hood off at 170 km/h, not at 80, never a sound one', fast.off && fast.ev === 1 && !town.off && !sound.off, JSON.stringify({ fast, town, sound }));

  const d = hard.car.damage, words = repairSummary(d, (n) => d.hasPanel(n));
  check('repair lists the new door', words.some((x) => /driver door/.test(x) && /new/.test(x)) && !words.some((x) => /rear-left door/.test(x)), words.slice(0, 4).join(' | '));
  const save = d.serialize();
  const back = rig(await makeWorld({ wall: false }), hard.car.cfg).car.damage;
  back.load(save);
  check('a missing door survives save and load', back.detached.doorL && back.hinge.doorL === 1);
  delete save.hinge;
  back.load(save);
  check('a save from before panels loads with sound hinges', Object.values(back.hinge).every((x) => x === 0));
  d.reset();
  check('repair: doors back on, hinges like new', !d.detached.doorL && Object.values(d.hinge).every((x) => x === 0));
}

// --------------------------------------------------------------------- 5. no mechanical damage: drives exactly like new
{
  const measure = async (wreck) => {
    const physics = await makeWorld({ wall: false, long: true });
    const { car } = rig(physics, CAR_BY_ID.starter);
    const step = stepper(physics, [car]);
    step(240);
    if (wreck) {
      // Pile on damage directly: every part and wheel to just below detaching, plus a big dent set.
      const d = car.damage;
      for (const k of Object.keys(d.parts)) d.parts[k] = 0.95;
      d.wheels = [0.9, 0.9, 0.9, 0.9]; // battered but all still on
      for (let i = 0; i < 20; i++) d.dents.push({ p: [(i % 2 ? 1 : -1) * 0.8, 0, -2 + i * 0.2], d: [i % 2 ? 1 : -1, 0, 0], depth: 0.3, seed: i / 20 });
      d.scratches.push({ p: [0.9, 0, 0], t: [0, 0, 1], len: 2, s: 1 });
      d.revision++;
    }
    const t80 = await accelRun(car, physics, step, 80);
    input(car, { throttle: 1 });
    step(120 * 20);
    const vmax = car.kmh;
    // Brake from top speed and steer at 60 km/h.
    input(car, { brake: 1 });
    let z0 = car.position.z;
    while (car.kmh > 60) step(1);
    input(car, { throttle: 0.4, steer: 0.6 });
    step(120);
    const yaw = Math.abs(car.body.angvel().y);
    input(car, { brake: 1 });
    z0 = car.position.z;
    step(240);
    return { t80, vmax, yaw, brake: Math.abs(car.position.z - z0), failed: car.damage.failed, rpm: car.drivetrain.rpm, overall: car.damage.overall };
  };
  const clean = await measure(false), wreck = await measure(true);
  const near = (a, b, tol) => Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b));
  check('wrecked body (every part 0.95): car is never disabled, engine runs', !wreck.failed && wreck.rpm > 500, `condition ${Math.round(wreck.overall * 100)}%`);
  check('same acceleration as new (0-80 km/h)', near(clean.t80, wreck.t80, 0.01), `${f2(clean.t80)} s vs ${f2(wreck.t80)} s`);
  check('same top speed as new', near(clean.vmax, wreck.vmax, 0.01), `${clean.vmax.toFixed(0)} vs ${wreck.vmax.toFixed(0)} km/h`);
  check('same steering response as new', near(clean.yaw, wreck.yaw, 0.02), `${f2(clean.yaw)} vs ${f2(wreck.yaw)} rad/s`);
  check('same braking as new', near(clean.brake, wreck.brake, 0.02), `${f2(clean.brake)} vs ${f2(wreck.brake)} m in 2 s`);
}

// --------------------------------------------------------------------- 6. drivable after losing a wheel
{
  const run = async (lose) => {
    const physics = await makeWorld({ wall: false });
    const { car } = rig(physics, CAR_BY_ID.starter);
    const step = stepper(physics, [car]);
    step(120);
    if (lose != null) { car.damage.wheels[lose] = 1; car.damage.wheelOff[lose] = true; car.damage.syncWheels(); }
    step(240);
    const t60 = await accelRun(car, physics, step, 60, 15);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(car.quaternion).y;
    input(car, { throttle: 0.5, steer: 1 });
    step(240);
    const yaw = Math.abs(car.body.angvel().y);
    input(car, { throttle: 0.5, steer: -1 });
    step(240);
    const yaw2 = Math.abs(car.body.angvel().y);
    return { t60, up, yaw, yaw2, kmh: car.kmh };
  };
  const ok = await run(null);
  for (const i of [0, 3]) {
    const r = await run(i);
    check(`wheel ${i} off: still accelerates (0-60 within 1.3x)`, r.t60 < ok.t60 * 1.3, `${f2(r.t60)} s vs ${f2(ok.t60)} s`);
    check(`wheel ${i} off: stays upright and turns both ways`, r.up > 0.95 && r.yaw > ok.yaw * 0.6 && r.yaw2 > ok.yaw2 * 0.6, `up ${f2(r.up)} yaw ${f2(r.yaw)}/${f2(r.yaw2)} vs ${f2(ok.yaw)}/${f2(ok.yaw2)}`);
  }
}

// --------------------------------------------------------------------- 7. repair and persistence
{
  const sev = await sideHit(85, { wheelZ: 0, pole: true });
  const car = sev.car, d = car.damage;
  const saved = d.serialize();
  const physics2 = await makeWorld({ wall: false });
  const restored = new Vehicle(physics2, car.cfg, new THREE.Vector3(0, 1, 0), 0);
  restored.damage.load(saved);
  check('swap away and back: damage restored exactly (parts, wheels, dents)', JSON.stringify(restored.damage.serialize()) === JSON.stringify(saved) && restored.wheels[0].radius === car.wheels[0].radius);
  d.reset();
  check('repair: every part, wheel, dent and scratch cleared', d.overall === 1 && d.dents.length === 0 && d.scratches.length === 0 && d.wheelOff.every((x) => !x) && Object.values(d.parts).every((x) => x === 0));
  check('repair: the wheel is back (full radius)', car.wheels.every((w) => w.radius === car.cfg.wheelRadius));
  const old = new Vehicle(physics2, car.cfg, new THREE.Vector3(10, 1, 0), 0);
  old.damage.load({ engine: 0.2, tires: [1, 1, 1, 1], zones: { front: 0.5 }, parts: {}, failed: true });
  check('an old save (engine model) loads as a clean car, never failed', old.damage.overall === 1 && !old.damage.failed);
}

// --------------------------------------------------------------------- 8. heavier vehicles
{
  const res = {};
  for (const id of ['starter', 'suv']) {
    const physics = await makeWorld({ wall: false });
    const p = rig(physics, CAR_BY_ID[id], new THREE.Vector3(0, 0, 0));
    const tgt = new Vehicle(physics, SEDAN, new THREE.Vector3(0, restHeight(SEDAN) + 0.05, -14), 0, { liteDamage: true });
    const step = stepper(physics, [p.car, tgt]);
    step(240);
    launch(p.car, 50);
    step(360);
    res[id] = { dv: Math.max(0, ...p.events.map((e) => e.dv)), dmg: 1 - p.car.damage.overall, pushed: tgt.speed, mass: p.car.body.mass() };
  }
  check('heavier car (SUV) feels a smaller velocity change hitting the same car', res.suv.dv < res.starter.dv * 0.85, `dv starter ${f2(res.starter.dv)}, SUV ${f2(res.suv.dv)}`);
  check('heavier car takes less damage and shoves the other car harder', res.suv.dmg < res.starter.dmg && res.suv.pushed > res.starter.pushed, `damage ${f2(res.starter.dmg)} vs ${f2(res.suv.dmg)}`);
}

// --------------------------------------------------------------------- 9. every car
{
  const rows = [];
  for (const cfg of CARS) {
    const { car, events } = await wallHit(cfg.id, 55);
    rows.push(`${cfg.id}: ${Math.round(car.damage.overall * 100)}%`);
    check(`${cfg.id}: 55 km/h wall hit damages the front, stays in the world`, events.length >= 1 && grp(car, 'Front') > 0.1 && grp(car, 'Rear') > 0.02 && grp(car, 'Rear') < grp(car, 'Front') * 0.3 && Number.isFinite(car.position.y) && car.position.y > -1, groups(car));
  }
  console.log('      ' + rows.join(' | '));
}

// --------------------------------------------------------------------- 10. performance
{
  const physics = await makeWorld();
  const { car } = rig(physics, CAR_BY_ID.starter, new THREE.Vector3(0, 0, -50));
  const step = stepper(physics, [car]);
  step(240);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) {
    car.reset(new THREE.Vector3(0, restHeight(car.cfg) + 0.05, -50), 0);
    launch(car, 40);
    step(120);
  }
  const ms = (performance.now() - t0) / (20 * 120);
  check('performance: step cost with crashes', ms < 1.0, `${ms.toFixed(3)} ms/step`);
}

// ---------- 11. A wheel that comes off is a real physics body ----------
console.log('\n-- loose wheel physics --');
{
  // A stand-in for the car model's wheel (the real one needs a browser): same groups, real sizes.
  const fakeVisual = (cfg) => {
    const scene = new THREE.Scene();
    const geo = new THREE.CylinderGeometry(cfg.wheelRadius, cfg.wheelRadius, cfg.wheelWidth, 12).rotateZ(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial();
    const root = new THREE.Group();
    scene.add(root);
    const wheelPivots = cfg.wheelMounts.map(() => {
      const pivot = new THREE.Group(), spin = new THREE.Group();
      const tire = new THREE.Mesh(geo, mat), rim = new THREE.Mesh(geo, mat), dark = new THREE.Mesh(geo, mat);
      spin.add(tire, rim, dark);
      pivot.add(spin);
      root.add(pivot);
      return { pivot, spin, tire, rim, dark };
    });
    return { scene, root, wheelPivots, wheelWidths: cfg.wheelMounts.map(() => cfg.wheelWidth) };
  };
  for (const [label, kmh] of [['at 60 km/h', 60], ['at 120 km/h', 120], ['standing still', 0]]) {
    const physics = await makeWorld({ wall: false });
    const { car } = rig(physics, CAR_BY_ID.starter, new THREE.Vector3(0, 0, 0));
    const step = stepper(physics, [car]);
    step(120);
    launch(car, kmh);
    step(2);
    const vis = fakeVisual(car.cfg);
    // Put the stand-in wheels where the car's wheels are.
    vis.root.position.copy(car.position);
    vis.root.quaternion.copy(car.quaternion);
    car.wheels.forEach((w, i) => vis.wheelPivots[i].pivot.position.set(w.mount.x, w.mount.y - w.length, w.mount.z));
    vis.root.updateMatrixWorld(true);
    const debris = new Debris(vis.scene, physics);
    let thuds = 0;
    debris.onThud = () => thuds++;
    const it = debris.spawnWheel(vis, 0, car, new THREE.Vector3(-1, 0, 0).applyQuaternion(car.quaternion), 0.8);
    const start = it.body.translation();
    let minY = Infinity, maxV = 0, nan = false, rolled = 0;
    for (let i = 0; i < 60 * 20; i++) {
      car.step(physics.dt);
      physics.step();
      car.postStep();
      debris.update(physics.dt);
      const t = it.body.translation(), v = it.body.linvel(), a = it.body.angvel();
      if (![t.x, t.y, t.z, v.x, v.y, v.z].every(Number.isFinite)) nan = true;
      minY = Math.min(minY, t.y);
      maxV = Math.max(maxV, Math.hypot(v.x, v.y, v.z));
      rolled += Math.hypot(a.x, a.y, a.z) * physics.dt;
      if (process.env.TRACE && i % 60 === 0) console.log(label, (i/60)|0, f2(t.y), f2(Math.hypot(v.x, v.z)), f2(v.y), f2(Math.hypot(a.x,a.y,a.z)));
    }
    const end = it.body.translation(), v = it.body.linvel();
    const dist = Math.hypot(end.x - start.x, end.z - start.z);
    const R = car.cfg.wheelRadius;
    check(`loose wheel ${label}: stable (no NaN, no fling, never through the road)`, !nan && maxV < kmh / 3.6 + 8 && minY > R * 0.25, `max ${f2(maxV)} m/s, lowest ${f2(minY)} m`);
    check(`loose wheel ${label}: settles within 20 s`, Math.hypot(v.x, v.y, v.z) < 0.6 && end.y < R * 1.3 + 0.05, `${f2(Math.hypot(v.x, v.y, v.z))} m/s at y ${f2(end.y)}`);
    if (kmh > 0) check(`loose wheel ${label}: rolls and travels on (bounced ${thuds}x)`, dist > kmh / 3.6 && rolled > 10, `${dist.toFixed(1)} m, ${rolled.toFixed(0)} rad`);
    check(`loose wheel ${label}: the car's own collider ignores it (car unaffected)`, car.body.linvel().y < 1 && Math.abs(car.position.y - restHeight(car.cfg)) < 0.3, `${f2(car.position.y)}`);
    debris.clearWheels();
    check(`loose wheel ${label}: cleared on repair`, debris.count === 0 && vis.scene.children.length === 1);
  }
}

console.log(failures ? `\n${failures} FAILED` : '\nAll damage checks passed');
process.exit(failures ? 1 : 0);
