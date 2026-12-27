import * as THREE from 'three';

/**
 * Vehicle damage: impact detection and location-based BODY damage. It is cosmetic by design: crashes never
 * change the engine, steering, brakes, grip or top speed, and never disable the player's car.
 *
 * DETECTION. The car's own forces (suspension, tires, aero) are applied as impulses before the physics step,
 * so the velocity the body *should* have after the step is known. Whatever velocity change remains after
 * Rapier's step is the contact impulse from the world (walls, other cars, the ground under the chassis),
 * divided by this car's mass: real momentum transfer, so a heavy car feels a smaller jolt than a light one.
 * The change is summed over a short window; an impact episode starts above a threshold and damage is dealt
 * only when the episode's peak grows, so one continuous contact can't keep re-damaging the car.
 *
 * SHOCK. The rest of the car feels a crash too: part of the blow travels through the shell to every part, less
 * the further away it is. A bump stays where it landed; a hard crash marks the whole car.
 *
 * LOCATION. Rapier's contact manifold gives the contact point and normal. Each body part has an anchor on the
 * car (normalised body space) and a face direction; a hit damages the parts near the contact point, most of
 * all those facing the obstacle. Every part has its own 0..1 value, so repeated hits in one place build up
 * there and a small knock elsewhere stays small. Wheels have their own values and come off at 1.
 *
 * PANELS. Doors, hood and trunk lid (or liftgate) also carry a strain on their hinges and latches, separate
 * from how dented they are: a blow on the panel strains it most, and a severe crash anywhere twists the shell
 * and strains the others a little. Past `loose` the latch gives and the panel swings; at 1 the hinges tear
 * and it comes off as a physics object. A loose panel can also be torn off by the wind at high speed.
 *
 * Ordinary traffic and police cars show no damage; theirs only tells the AI when a car is wrecked. They keep the
 * tougher `HARDY` tuning (no shock), so how much a police car can take doesn't depend on how the cars look.
 */

/**
 * Body parts: [name, anchor (x: -1 left..1 right, y: -1 sill..1 beltline, >1 roof; z: -1 nose..1 tail),
 * face normal (body space, toward the outside), reach (normalised radius), toughness factor].
 */
export const PARTS = [
  ['frontBumper', [0, -0.4, -1], [0, 0, -1], 0.75, 1],
  ['grille', [0, 0, -1], [0, 0, -1], 0.45, 1.2],
  ['hood', [0, 0.9, -0.72], [0, 0.6, -0.8], 0.6, 0.75],
  ['headlightL', [-0.72, 0.25, -1], [-0.3, 0, -1], 0.42, 1.4],
  ['headlightR', [0.72, 0.25, -1], [0.3, 0, -1], 0.42, 1.4],
  ['fenderFL', [-1, 0.25, -0.66], [-1, 0, -0.3], 0.5, 1],
  ['fenderFR', [1, 0.25, -0.66], [1, 0, -0.3], 0.5, 1],
  ['doorL', [-1, 0.2, -0.05], [-1, 0, 0], 0.55, 1],
  ['doorR', [1, 0.2, -0.05], [1, 0, 0], 0.55, 1],
  ['sideSkirtL', [-1, -0.85, 0], [-1, -0.3, 0], 0.7, 1.2],
  ['sideSkirtR', [1, -0.85, 0], [1, -0.3, 0], 0.7, 1.2],
  ['mirrorL', [-1.05, 0.95, -0.32], [-1, 0, 0], 0.4, 0.6], // sticks out: first to go in a side hit
  ['mirrorR', [1.05, 0.95, -0.32], [1, 0, 0], 0.4, 0.6],
  ['windowL', [-0.95, 1.25, 0], [-1, 0.2, 0], 0.55, 1.1],
  ['windowR', [0.95, 1.25, 0], [1, 0.2, 0], 0.55, 1.1],
  ['windshield', [0, 1.3, -0.38], [0, 0.5, -0.9], 0.55, 1],
  ['roof', [0, 1.75, 0.05], [0, 1, 0], 0.75, 1],
  ['rearWindow', [0, 1.3, 0.62], [0, 0.5, 0.9], 0.5, 1],
  ['trunk', [0, 0.9, 0.82], [0, 0.6, 0.8], 0.55, 0.9],
  ['fenderRL', [-1, 0.25, 0.66], [-1, 0, 0.3], 0.5, 1],
  ['fenderRR', [1, 0.25, 0.66], [1, 0, 0.3], 0.5, 1],
  ['taillightL', [-0.72, 0.3, 1], [-0.3, 0, 1], 0.42, 1.4],
  ['taillightR', [0.72, 0.3, 1], [0.3, 0, 1], 0.42, 1.4],
  ['rearBumper', [0, -0.4, 1], [0, 0, 1], 0.75, 1],
  ['windowRL', [-0.95, 1.25, 0.45], [-1, 0.2, 0], 0.5, 1.1],
  ['windowRR', [0.95, 1.25, 0.45], [1, 0.2, 0], 0.5, 1.1],
  ['plateF', [0, -0.3, -1], [0, 0, -1], 0.5, 0.7],
  ['plateR', [0, -0.2, 1], [0, 0, 1], 0.5, 0.7],
  ['exhaust', [0, -0.8, 1], [0, -0.4, 1], 0.7, 0.9],
  ['cabin', [0, 0.4, 0], [0, 0, 0], 0.6, 1.3], // dashboard and trim: shaken more than hit
];
/** Parts the AI-only model doesn't have. */
const EXTRA = new Set(['windowRL', 'windowRR', 'plateF', 'plateR', 'exhaust', 'cabin']);
/** Parts mounted on the outside (or inside) of the shell: they take their share without sparing the panels. */
const MOUNTED = new Set(['mirrorL', 'mirrorR', 'plateF', 'plateR', 'exhaust', 'cabin']);
const HARDY_PARTS = PARTS.filter((p) => !EXTRA.has(p[0]));
export const PART_NAMES = PARTS.map((p) => p[0]);
/** Thresholds (part value) where a part visibly changes. */
export const BREAK = {
  light: { crack: 0.3, broken: 0.6 }, // head / tail lamps
  glass: { crack: 0.25, shatter: 0.7 }, // windshield, rear and side windows
  mirror: 0.3, // comes off
  bumper: { loose: 0.45, off: 0.9 },
  hinge: { loose: 0.42, off: 1 }, // doors, hood, trunk: strain where the latch gives, and where the hinges tear
  // Accessories (only on cars that have them): roof rails / racks / scoops / light bars follow the roof's
  // damage, rear wings and spoilers the trunk's. They bend, then come off as debris.
  roofAcc: { bent: 0.3, off: 0.7 },
  wing: { bent: 0.35, off: 0.8 },
  plate: { bent: 0.2, off: 0.6 }, // number plates
  exhaust: { loose: 0.3, off: 0.75 },
  screen: { crack: 0.25, dead: 0.6 }, // the centre screen, from the cabin's damage
  wheel: 1, // comes off
};
/** Hinged panels: [name, anchor and reach like PARTS, main direction of the blow that strains it, share of the damage]. */
export const PANELS = [
  ['doorL', [-1, 0.2, -0.05], 0.75, [-1, 0, 0], 1.45],
  ['doorR', [1, 0.2, -0.05], 0.75, [1, 0, 0], 1.45],
  ['doorRL', [-1, 0.2, 0.25], 0.75, [-1, 0, 0], 1.45],
  ['doorRR', [1, 0.2, 0.25], 0.75, [1, 0, 0], 1.45],
  ['hood', [0, 0.6, -0.85], 0.9, [0, 0.3, -0.95], 0.72],
  ['trunk', [0, 0.6, 0.9], 0.9, [0, 0.3, 0.95], 0.8],
];
export const PANEL_NAMES = PANELS.map((p) => p[0]);
/** Wind speed (m/s) above which a loose panel starts tearing off. */
export const TEAR_SPEED = 30;
const GLASS = new Set(['windshield', 'rearWindow', 'windowL', 'windowR', 'windowRL', 'windowRR']);
const LIGHTS = new Set(['headlightL', 'headlightR', 'taillightL', 'taillightR']);
/** HUD groups: label and the parts in them. */
export const PART_GROUPS = [
  ['Front', ['frontBumper', 'grille', 'hood', 'headlightL', 'headlightR', 'windshield', 'plateF']],
  ['Sides', ['fenderFL', 'fenderFR', 'doorL', 'doorR', 'sideSkirtL', 'sideSkirtR', 'mirrorL', 'mirrorR', 'windowL', 'windowR', 'windowRL', 'windowRR', 'fenderRL', 'fenderRR']],
  ['Rear', ['rearBumper', 'trunk', 'taillightL', 'taillightR', 'rearWindow', 'plateR', 'exhaust']],
  ['Roof', ['roof']],
]

/**
 * A corner that lost its wheel rides on the hub: the contact radius drops to this fraction of the wheel radius,
 * so the corner sits lower. Its grip is left as it was, so the car stays fully controllable on three wheels.
 */
export const HUB_RADIUS = 0.72;
const WINDOW = 10; // steps (~83 ms at 120 Hz)
export const IMPACT_THRESHOLD = 1.6; // m/s of velocity change that counts as an impact (sound, sparks)
/** How easily a car is damaged: velocity change (m/s) before anything marks, damage per hit, share for the wheels. */
export const TUNING = {
  threshold: 1.9, gain: 0.026, max: 2, health: 1.6, // ~7 km/h into a wall
  shockMin: 0.06, shockNear: 0.13, shockFar: 0.13, // blow that starts to be felt all over; share next to it / at the far end
};
const HARDY = { threshold: 3, gain: 0.018, max: 1.5, health: 2.2, shockMin: Infinity, shockNear: 0, shockFar: 0 };
const SUMMARY_MAX = 12; // lines on the repair card
const SCRAPE_MAX = 0.42; // scraping along a wall alone never wears a part beyond this
const PEAK_STEP = 0.25; // m/s the peak must grow before more damage is dealt
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Distance of a part's anchor from the contact patch (normalised). Centre parts (hood, roof...) span the car's width; bumpers wrap right round the corners. */
function partDistance(name, a, lo, hi) {
  const wide = name.endsWith('Bumper') ? 0.3 : a[0] === 0 ? 0.55 : 1;
  const gap = (k) => Math.max(lo[k] - a[k], 0, a[k] - hi[k]);
  return Math.hypot(gap(0) * wide, gap(1) * 0.6, gap(2));
}
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

export const CONDITION_LEVELS = [
  // Bodywork only: every level drives exactly the same.
  { min: 0.75, key: 'good', label: 'Good' },
  { min: 0.5, key: 'moderate', label: 'Dented' },
  { min: 0.25, key: 'severe', label: 'Badly damaged' },
  { min: -1, key: 'critical', label: 'Wrecked' },
];
export const levelOf = (x) => CONDITION_LEVELS.find((l) => x >= l.min);

/** Damage (0..1 of a zone) dealt by an impact with velocity change dv (m/s). */
export function damageFromDv(dv, toughness = 1, tune = TUNING) {
  if (dv <= tune.threshold) return 0;
  return Math.min(tune.max, (Math.pow(dv - tune.threshold, 1.35) * tune.gain) / toughness);
}

/** Condition of a saved damage state (garage display) without a vehicle. */
const LABELS = {
  frontBumper: 'front bumper', grille: 'grille', hood: 'hood', headlightL: 'left headlight', headlightR: 'right headlight',
  fenderFL: 'front-left fender', fenderFR: 'front-right fender', doorL: 'driver door', doorR: 'passenger door',
  sideSkirtL: 'left side skirt', sideSkirtR: 'right side skirt', mirrorL: 'left mirror', mirrorR: 'right mirror',
  windowL: 'left window', windowR: 'right window', windshield: 'windshield', roof: 'roof', rearWindow: 'rear window',
  trunk: 'trunk', fenderRL: 'rear-left fender', fenderRR: 'rear-right fender', taillightL: 'left taillight',
  taillightR: 'right taillight', rearBumper: 'rear bumper', windowRL: 'rear-left window', windowRR: 'rear-right window',
  plateF: 'front number plate', plateR: 'rear number plate', exhaust: 'exhaust', cabin: 'dashboard and trim', doorRL: 'rear-left door', doorRR: 'rear-right door',
};
/** Plain name of a part (for messages). */
export const partLabel = (name) => (name === 'roofAcc' ? 'roof accessories' : name === 'wing' ? 'rear wing' : LABELS[name] || name);
const WHEEL_NAMES = ['front-left', 'front-right', 'rear-left', 'rear-right'];

/** What a repair of `state` fixes, worst first, in words (for the before / after screen). */
export function repairSummary(state, has = () => true) {
  if (!state) return [];
  const out = [];
  const det = state.detached || {};
  (state.wheelOff || []).forEach((off, i) => { if (off) out.push([3, `Refitted the ${WHEEL_NAMES[i]} wheel`]); });
  if (det.roofAcc && has('roofAcc')) out.push([2.4, 'Refitted the roof accessories']);
  else if ((state.parts?.roof || 0) >= BREAK.roofAcc.bent && has('roofAcc')) out.push([1.5, 'Straightened the roof accessories']);
  if (det.wing && has('wing')) out.push([2.4, 'Refitted the rear wing']);
  else if ((state.parts?.trunk || 0) >= BREAK.wing.bent && has('wing')) out.push([1.5, 'Straightened the rear wing']);
  for (const name of PANEL_NAMES) {
    if (!has(name)) continue;
    if (det[name]) out.push([2.8, `Hung a new ${LABELS[name]}`]);
    else if ((state.hinge?.[name] || 0) >= BREAK.hinge.loose) out.push([2.2, `Rehung the ${LABELS[name]}`]);
  }
  let small = 0;
  for (const [name, v] of Object.entries(state.parts || {})) {
    if (v < 0.05 || (det[name] && PANEL_NAMES.includes(name)) || (EXTRA.has(name) && !has(name))) continue;
    if (v < 0.2 && !det[name]) { small++; continue; }
    const label = LABELS[name] || name;
    if (det[name]) out.push([2.5, `Replaced the ${label}`]);
    else if (LIGHTS.has(name) && v >= BREAK.light.crack) out.push([2, `Replaced the ${label}`]);
    else if (GLASS.has(name) && v >= BREAK.glass.crack) out.push([2, `Replaced the ${label}`]);
    else if (LIGHTS.has(name) || GLASS.has(name)) out.push([v, `Polished the ${label}`]);
    else if (name === 'cabin') out.push([v, `Refitted the ${label}`]);
    else out.push([v, `${v > 0.5 ? 'Rebuilt' : v > 0.2 ? 'Beat out' : 'Touched up'} the ${label}`]);
  }
  (state.wheels || []).forEach((v, i) => { if (v > 0.1 && !state.wheelOff?.[i]) out.push([v, `Straightened the ${WHEEL_NAMES[i]} wheel`]); });
  if (small) out.push([0.15, `Touched up ${small} lightly marked part${small > 1 ? 's' : ''}`]);
  if (state.scratches?.length) out.push([0.1, `Polished out ${state.scratches.length} scratch${state.scratches.length > 1 ? 'es' : ''}`]);
  const jobs = out.sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  // A hard crash marks everything: name the biggest jobs, count the rest (the list has to fit on the repair card).
  return jobs.length > SUMMARY_MAX ? [...jobs.slice(0, SUMMARY_MAX - 1), `…and ${jobs.length - SUMMARY_MAX + 1} smaller jobs`] : jobs;
}

export function conditionOf(state) {
  if (!state) return { overall: 1, level: CONDITION_LEVELS[0], wheelsOff: 0 };
  const d = Object.create(VehicleDamage.prototype);
  Object.assign(d, { parts: {}, wheels: [0, 0, 0, 0], wheelOff: [false, false, false, false] }, state);
  return { overall: d.overall, level: d.level, wheelsOff: d.wheelsOff };
}

export class VehicleDamage {
  constructor(vehicle, { lite = false, shown = !lite } = {}) {
    this.v = vehicle;
    this.cfg = vehicle.cfg;
    this.lite = lite; // AI cars: no contact queries
    this.tune = shown ? TUNING : HARDY; // shown: this car's damage can be seen (the player's and the race rivals')
    this.list = shown ? PARTS : HARDY_PARTS;
    this.toughness = this.cfg.toughness ?? 1;
    this.listeners = [];
    this.ring = new Float32Array(WINDOW * 3);
    this.ringIdx = 0;
    this.sum = new THREE.Vector3();
    this.predicted = new THREE.Vector3();
    this.hasPrediction = false;
    this.episode = null;
    this.reset();
  }

  onImpact(fn) {
    this.listeners.push(fn);
  }

  reset() {
    this.parts = Object.fromEntries(PART_NAMES.map((n) => [n, 0]));
    this.wheels = [0, 0, 0, 0]; // 0..1 per wheel: how bent it looks; 1 = off
    this.wheelLoad = [0, 0, 0, 0]; // 0..1 per wheel: strain on its mounting; at 1 it comes off
    this.wheelOff = [false, false, false, false];
    this.hinge = Object.fromEntries(PANEL_NAMES.map((n) => [n, 0])); // 0..1 strain on hinges and latches
    this.detached = Object.fromEntries(['frontBumper', 'rearBumper', 'mirrorL', 'mirrorR', 'roofAcc', 'wing', 'plateF', 'plateR', 'exhaust', ...PANEL_NAMES].map((n) => [n, false]));
    this.dents = []; // { p:[x,y,z] body space, d:[x,y,z] toward the obstacle, e:[x,y,z] half size of the contact patch, depth, seed }
    this.scratches = []; // { p:[x,y,z], t:[x,y,z] (scrape direction), len, s (strength) }
    // Traffic only: a heavily damaged AI car pulls over (the player's car is never disabled).
    this.failed = false;
    this.failReason = '';
    this.revision = (this.revision || 0) + 1;
    this.episode = null;
    this.scrapeT = 0;
    this.ring.fill(0);
    this.sum.set(0, 0, 0);
    this.hasPrediction = false;
    this.syncWheels();
  }

  /** Only geometry follows a lost wheel (the hub's smaller radius); nothing else in the physics changes. */
  syncWheels() {
    const ws = this.v.wheels;
    if (!ws) return;
    ws.forEach((w, i) => (w.radius = this.cfg.wheelRadius * (this.wheelOff[i] ? HUB_RADIUS : 1)));
  }

  // ------------------------------------------------------------------ condition (looks only)
  get wheelsOff() {
    return this.wheelOff.filter(Boolean).length;
  }
  /** 1 = like new; how damaged the bodywork looks (big panels count most). */
  get bodyHealth() {
    let sum = 0, wsum = 0, max = 0;
    for (const [n, , , , tough] of this.list || PARTS) {
      const w = GLASS.has(n) ? 0.6 : LIGHTS.has(n) ? 0.4 : MOUNTED.has(n) ? 0.3 : tough > 1.1 ? 0.6 : 1;
      const v = this.parts[n] || 0;
      sum += v * w; wsum += w; if (v > max) max = v;
    }
    return clamp01(1 - (0.75 * (sum / wsum) * (this.tune || TUNING).health + 0.25 * max));
  }
  get wheelHealth() {
    return 1 - this.wheels.reduce((a, b) => a + Math.min(1, b), 0) / 4;
  }
  get overall() {
    return clamp01(this.bodyHealth * 0.85 + this.wheelHealth * 0.15 - this.wheelsOff * 0.08);
  }
  get level() {
    return levelOf(this.overall);
  }
  /** 0..1 damage of a HUD group (Front / Sides / Rear / Roof): the worst part in it. */
  /** Damage of a group of parts, 0..1: mostly its worst part, partly how much of it is hit. */
  groupDamage(names) {
    let m = 0, sum = 0;
    for (const n of names) {
      const v = this.parts[n] || 0;
      m = Math.max(m, v);
      sum += v;
    }
    return Math.min(1, 0.6 * m + 0.4 * (sum / names.length));
  }

  // ------------------------------------------------------------------ detection
  /** Called at the end of Vehicle.step(): velocity after our own impulses, plus gravity. */
  predict(dt) {
    const lv = this.v.body.linvel();
    this.predicted.set(lv.x, lv.y - 9.81 * dt, lv.z);
    this.hasPrediction = true;
  }

  /** Called after the physics step. */
  detect(dt) {
    if (!this.hasPrediction) return;
    this.hasPrediction = false;
    const lv = this.v.body.linvel();
    const dx = lv.x - this.predicted.x, dy = lv.y - this.predicted.y, dz = lv.z - this.predicted.z;
    const r = this.ring, k = this.ringIdx * 3;
    this.sum.x += dx - r[k];
    this.sum.y += dy - r[k + 1];
    this.sum.z += dz - r[k + 2];
    r[k] = dx;
    r[k + 1] = dy;
    r[k + 2] = dz;
    this.ringIdx = (this.ringIdx + 1) % WINDOW;
    const m = this.sum.length();
    if (!this.lite) this.windLoad(dt, lv);

    if (m > IMPACT_THRESHOLD) {
      if (!this.episode) this.episode = { peak: IMPACT_THRESHOLD, quiet: 0, hits: 0 };
      const ep = this.episode;
      ep.quiet = 0;
      if (m > ep.peak + PEAK_STEP) {
        const before = damageFromDv(ep.peak, this.toughness, this.tune);
        const after = damageFromDv(m, this.toughness, this.tune);
        const felt = damageFromDv(m, this.toughness, HARDY) - damageFromDv(ep.peak, this.toughness, HARDY);
        ep.peak = m;
        this.impact(after - before, m, ep.hits++ === 0, felt);
      }
      else if (!this.lite && (this.scrapeT += dt) > 0.12) { this.scrapeT = 0; this.scrape(); }
    } else if (this.episode) {
      this.episode.quiet += dt;
      if (this.episode.quiet > 0.25 && m < IMPACT_THRESHOLD * 0.6) this.episode = null;
    }
  }

  /** Does this car have that panel? (rear doors only on the four-door cars) */
  hasPanel(name) {
    return !/^doorR[LR]$/.test(name) || this.cfg.doors === 4;
  }

  /** Air drag at speed works a loose hood, trunk or door until its hinges tear. */
  windLoad(dt, lv) {
    const speed = Math.hypot(lv.x, lv.z);
    if (speed < TEAR_SPEED) return;
    for (const name of PANEL_NAMES) {
      const h = this.hinge[name];
      if (h < BREAK.hinge.loose || this.detached[name]) continue;
      this.hinge[name] = Math.min(1, h + dt * 0.05 * (speed / TEAR_SPEED) ** 3 * (name === 'hood' ? 1.6 : name === 'trunk' ? 0.6 : 1));
      if (this.hinge[name] < BREAK.hinge.off) continue;
      const ev = { amount: 0, dv: 0, kind: 'tear', broken: [], cracked: [], loose: [], detached: [], wheelsOff: [] };
      this.detachPanel(name, ev);
      this.revision++;
      ev.worldPoint = this.v.position.clone();
      ev.worldNormal = new THREE.Vector3(lv.x, 0, lv.z).normalize();
      for (const fn of this.listeners) fn(ev);
    }
  }

  /** A panel's hinges gave way: whatever is mounted on it goes with it. */
  detachPanel(name, ev) {
    this.hinge[name] = 1;
    this.detached[name] = true;
    ev.detached.push(name);
    if (name === 'doorL') this.detached.mirrorL = true;
    if (name === 'doorR') this.detached.mirrorR = true;
    if (name === 'trunk') this.detached.wing = true;
  }

  /** Ongoing contact while moving along it (scraping a wall or another car): scratches, no dent. */
  scrape() {
    const v = this.v, contact = this.queryContact();
    if (!contact || Math.abs(contact.normal.y) > 0.7) return;
    const lv = v.body.linvel();
    const vel = _v.set(lv.x, lv.y, lv.z);
    const tang = vel.clone().addScaledVector(contact.normal, -vel.dot(contact.normal));
    const sp = tang.length();
    if (sp < 3) return;
    const invQ = _q.copy(v.quaternion).invert();
    const toBody = (q) => q.clone().sub(v.position).applyQuaternion(invQ);
    const dirL = contact.normal.clone().applyQuaternion(invQ);
    this.addScratch(toBody(contact.point), tang.normalize().applyQuaternion(invQ), sp);
    const ev = { amount: 0, dv: 0, kind: 'scrape', scrape: sp, broken: [], cracked: [], loose: [], detached: [], wheelsOff: [], worldPoint: contact.point, worldNormal: contact.normal.clone() };
    this.wearDown(contact.points.map(toBody), dirL, sp, ev);
    for (const fn of this.listeners) fn(ev);
  }

  /** Rubbing along something wears the parts it touches, faster the faster the car slides. */
  wearDown(pts, dirL, speed, ev) {
    const P = this.parts, before = { ...P };
    const { lo, hi } = this.patch(pts, dirL);
    for (const [name, w, tough] of this.weights(lo, hi, dirL)) {
      if (P[name] < SCRAPE_MAX) P[name] = Math.min(SCRAPE_MAX, P[name] + (Math.min(30, speed) * 0.0014 * w) / tough / this.toughness);
    }
    this.crossings(before, ev);
  }

  /** The contact patch in normalised body coordinates. The collider is a box, so a rollover's roof contact is on
   *  its top face: a hit from above counts as higher up. */
  patch(pts, dirL) {
    const [hx, hy, hz] = this.cfg.chassisHalfExtents, [ox, oy, oz] = this.cfg.chassisOffset;
    const lift = Math.max(0, dirL.y - 0.3) * 1.2;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const q of pts) {
      const n3 = [(q.x - ox) / hx, (q.y - oy) / hy + lift, (q.z - oz) / hz];
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], n3[k]); hi[k] = Math.max(hi[k], n3[k]); }
    }
    return { lo, hi };
  }

  /** Parts within reach of the patch: [name, weight, toughness], by distance and how squarely each faces the obstacle. */
  weights(lo, hi, dirL) {
    const out = [];
    for (const [name, a, n, reach, tough] of this.list) {
      const d = partDistance(name, a, lo, hi);
      if (d >= reach) continue;
      const near = Math.pow(1 - d / reach, 1.5);
      const nl = Math.hypot(n[0], n[1], n[2]) || 1;
      const facing = Math.min(1, Math.max(0.15, 0.35 + 0.65 * (dirL.x * n[0] + dirL.y * n[1] + dirL.z * n[2]) / nl));
      out.push([name, near * facing, tough]);
    }
    return out;
  }

  /** Contact info from Rapier: world point, world normal (pointing away from us), other collider. */
  queryContact() {
    const v = this.v;
    const world = v.physics.world;
    let best = null, bestImp = -1;
    world.contactPairsWith(v.collider, (other) => {
      world.contactPair(v.collider, other, (man, flipped) => {
        const n = man.numSolverContacts();
        if (!n) return;
        let imp = 0;
        for (let i = 0; i < man.numContacts(); i++) imp += man.contactImpulse(i);
        if (imp <= bestImp) return;
        bestImp = imp;
        const p = new THREE.Vector3(), points = [];
        for (let i = 0; i < n; i++) {
          const sp = man.solverContactPoint(i);
          p.x += sp.x / n; p.y += sp.y / n; p.z += sp.z / n;
          points.push(new THREE.Vector3(sp.x, sp.y, sp.z));
        }
        const nn = man.normal();
        const s = flipped ? -1 : 1; // normal from us (collider1) toward the other
        best = { point: p, points, normal: new THREE.Vector3(nn.x * s, nn.y * s, nn.z * s), other };
      });
    });
    return best;
  }

  classify(contact, dirWorld) {
    if (!contact) return dirWorld.y < -0.7 ? 'ground' : 'object';
    if (Math.abs(contact.normal.y) > 0.7) return 'ground';
    const other = contact.other;
    const parent = other.parent();
    if (parent && parent.isDynamic()) return 'vehicle';
    const surf = this.v.physics.surfaceOf(other).name;
    return surf === 'default' ? 'pole' : 'wall';
  }

  /** felt: the blow on the tougher scale, for everything the game reacts to (camera shake, sound, skill combos, wheels). */
  impact(amount, dv, first, felt = amount) {
    const v = this.v;
    // Direction from the car toward what it hit: opposite to the velocity change.
    const dirW = _v.copy(this.sum).normalize().negate();
    const contact = this.lite ? null : this.queryContact();
    if (contact && contact.normal.dot(dirW) > -0.2) dirW.lerp(contact.normal, 0.5).normalize();
    const kind = this.classify(contact, dirW);
    const invQ = _q.copy(v.quaternion).invert();
    const dirL = dirW.clone().applyQuaternion(invQ);
    let pL;
    if (contact) {
      pL = contact.point.clone().sub(v.position).applyQuaternion(invQ);
    } else {
      // No manifold (traffic): project the direction onto the chassis box.
      const [hx, hy, hz] = this.cfg.chassisHalfExtents;
      const [ox, oy, oz] = this.cfg.chassisOffset;
      const s = 1 / Math.max(Math.abs(dirL.x) / hx, Math.abs(dirL.y) / hy, Math.abs(dirL.z) / hz, 1e-6);
      pL = new THREE.Vector3(ox + dirL.x * s, oy + dirL.y * s, oz + dirL.z * s);
    }
    const pts = contact ? contact.points.map((q) => q.clone().sub(v.position).applyQuaternion(invQ)) : null;
    const ev = this.applyImpact(pL, dirL, amount, dv, kind, pts, felt);
    ev.first = first;
    ev.worldPoint = contact ? contact.point : pL.clone().applyQuaternion(v.quaternion).add(v.position);
    ev.worldNormal = dirW.clone();
    for (const fn of this.listeners) fn(ev);
    return ev;
  }

  /**
   * Deal `amount` of damage at body-space point pL. dirL: unit vector from the car toward the obstacle (body
   * space). Returns an event: what broke, cracked, came loose or came off.
   */
  applyImpact(pL, dirL, amount, dv = 0, kind = 'object', points = null, felt = amount) {
    const ev = { amount, felt, dv, kind, broken: [], cracked: [], loose: [], detached: [], wheelsOff: [], localPoint: pL.clone(), localDir: dirL.clone() };
    if (amount <= 0) return ev;
    const c = this.cfg, P = this.parts;
    const [hx, hy, hz] = c.chassisHalfExtents;
    // The contact patch: the box spanned by the contact points Rapier reports (one point for a pole, the four
    // corners of the face for a flat wall), in normalised body coordinates.
    const pts = points?.length ? points : [pL];
    const { lo, hi } = this.patch(pts, dirL);
    const ground = dirL.y < -0.5; // the obstacle is under the car (body space): landing on the chassis, scraping the road
    const before = { ...P };
    // Weight per part from its distance to the patch and how squarely it faces the obstacle. A concentrated
    // hit (pole, car corner) puts it all on a few parts; a wide one (a wall face) spreads the same energy over
    // more of them, so the total stays bounded.
    const wts = this.weights(lo, hi, dirL);
    let wsum = 0;
    for (const [name, w] of wts) if (!EXTRA.has(name)) wsum += w;
    const spread = Math.min(1, 2.5 / Math.max(wsum, 1e-6));
    for (const [name, w, tough] of wts) {
      // Mirrors stick out beyond the body: they take their share without spreading it over the panels.
      let add = (amount * 1.6 * w * (MOUNTED.has(name) ? 1 : spread)) / tough;
      if (ground) add *= name.startsWith('sideSkirt') || name.endsWith('Bumper') || name === 'exhaust' ? 0.35 : 0.05;
      P[name] = clamp01(P[name] + add);
    }
    // The shock runs through the shell: every part on the car takes some of a real crash.
    const T = this.tune, shock = Math.max(0, amount - T.shockMin) * (ground ? 0.6 : 1);
    if (shock > 0) {
      this.list.forEach(([name, a, , , tough], i) => {
        const uneven = 0.7 + 0.6 * ((Math.sin((i + 1) * 12.9898 + this.dents.length * 4.1) * 43758.5453) % 1 + 1) / 2;
        P[name] = clamp01(P[name] + (shock * uneven * (T.shockFar + T.shockNear * Math.exp(-1.2 * partDistance(name, a, lo, hi)))) / tough);
      });
    }
    // Body flex: a severe hit twists the shell enough to crack the glass at that end or side,
    // even where the obstacle never touched it.
    if (!ground && amount > 0.55) {
      const flex = (amount - 0.55) * 0.45;
      const ax = Math.abs(dirL.x), az = Math.abs(dirL.z);
      const glass = az >= ax ? (dirL.z < 0 ? 'windshield' : 'rearWindow') : dirL.x < 0 ? 'windowL' : 'windowR';
      P[glass] = clamp01(P[glass] + flex);
    }
    this.crossings(before, ev);

    if (!this.lite) this.strainPanels(ev, lo, hi, dirL, amount, ground, shock);

    // Wheels near the contact. A blow from the side at the wheel hurts it most (it pushes the wheel in
    // against its mounting); a head-on corner hit less; landings a little; the shock bends them all slightly.
    c.wheelMounts.forEach((m, i) => {
      if (this.wheelOff[i]) return;
      if (shock > 0 && this.wheels[i] < 0.6) this.wheels[i] = Math.min(0.6, this.wheels[i] + (shock * 0.1) / this.toughness);
      const d = Math.min(...pts.map((q) => Math.hypot(m[0] - q.x, m[2] - q.z)));
      const severe = Math.max(0, felt - 0.6); // a very heavy crash crumples right back to the wheels
      const prox = ground ? 0.25 : clamp01(1 - d / (1.1 + severe * 0.55));
      if (prox <= 0) return;
      const lateral = Math.abs(dirL.x);
      const share = (prox * (ground ? 0.5 : 0.6 + 0.95 * lateral + severe * 0.6 * (1 - lateral)) * 1.25) / Math.max(0.6, this.toughness);
      this.wheelLoad[i] = Math.min(1, this.wheelLoad[i] + felt * share);
      // It bends as easily as the bodywork, but only comes off once its mounting gives.
      this.wheels[i] = Math.max(this.wheelLoad[i], Math.min(this.lite && this.tune === HARDY ? 1 : 0.95, this.wheels[i] + amount * share));
      if (this.wheelLoad[i] >= BREAK.wheel && !this.lite) {
        this.wheelOff[i] = true;
        ev.wheelsOff.push(i);
      }
    });
    if (ev.wheelsOff.length) this.syncWheels();

    // Dent for the visuals, merged with a nearby one so repeated hits deepen the same spot.
    if (!ground || amount > 0.08) {
      const depth = Math.min(0.42, amount * 0.62 + 0.02);
      const half = [0, 1, 2].map((k) => ((hi[k] - lo[k]) / 2) * [hx, hy, hz][k]);
      const near = this.dents.find((dt) => Math.hypot(dt.p[0] - pL.x, dt.p[1] - pL.y, dt.p[2] - pL.z) < 0.45);
      if (near) {
        near.depth = Math.min(0.55, near.depth + depth * 0.7);
        near.e = near.e ? near.e.map((v, k) => Math.max(v, half[k])) : half;
      } else {
        this.dents.push({ p: [pL.x, pL.y, pL.z], d: [dirL.x, dirL.y, dirL.z], e: half, depth, seed: Math.random() });
        if (this.dents.length > 40) this.dents.shift();
      }
    }
    if (this.lite && !this.failed && this.overall < 0.35) {
      this.failed = true; // AI only: pull over / drop out of a chase
      this.failReason = 'Wrecked';
    }
    this.revision++;
    ev.level = this.level;
    return ev;
  }

  /** What a change of the part values broke, cracked, bent, loosened or knocked off (added to the event). */
  crossings(before, ev) {
    const P = this.parts;
    for (const [name] of this.list) {
      const was = before[name], now = P[name];
      if (now <= was) continue;
      const crossed = (t) => was < t && now >= t;
      if (LIGHTS.has(name)) {
        if (crossed(BREAK.light.broken)) ev.broken.push(name);
        else if (crossed(BREAK.light.crack)) ev.cracked.push(name);
      } else if (GLASS.has(name)) {
        if (crossed(BREAK.glass.shatter)) ev.broken.push(name);
        else if (crossed(BREAK.glass.crack)) ev.cracked.push(name);
      } else if (name.startsWith('mirror')) {
        if (!this.detached[name] && now >= BREAK.mirror) { this.detached[name] = true; ev.detached.push(name); ev.broken.push(name); }
      } else if (name.endsWith('Bumper')) {
        if (!this.detached[name] && now >= BREAK.bumper.off) { this.detached[name] = true; ev.detached.push(name); }
        else if (crossed(BREAK.bumper.loose)) ev.loose.push(name);
      } else if (name.startsWith('plate') || name === 'exhaust') {
        const b = name === 'exhaust' ? BREAK.exhaust : BREAK.plate;
        if (!this.detached[name] && now >= b.off) { this.detached[name] = true; ev.detached.push(name); }
        else if (crossed(b.loose ?? b.bent)) ev.loose.push(name);
      }
      // Accessories carried by this part.
      const acc = name === 'roof' ? 'roofAcc' : name === 'trunk' ? 'wing' : null;
      if (acc) {
        if (!this.detached[acc] && now >= BREAK[acc].off) { this.detached[acc] = true; ev.detached.push(acc); }
        else if (crossed(BREAK[acc].bent)) ev.loose.push(acc);
      }
    }
  }

  /** Strain on the hinges and latches of the doors, hood and trunk from one impact. */
  strainPanels(ev, lo, hi, dirL, amount, ground, shock = 0) {
    const four = this.cfg.doors === 4;
    for (const [name, a, reach, n, share] of PANELS) {
      if (this.detached[name] || !this.hasPanel(name)) continue;
      const az = four && (name === 'doorL' || name === 'doorR') ? a[2] - 0.12 : a[2];
      const gap = (k, at) => Math.max(lo[k] - at, 0, at - hi[k]);
      const wide = a[0] === 0 ? 0.35 : 1;
      const d = Math.hypot(gap(0, a[0]) * wide, gap(1, a[1]) * 0.4, gap(2, az));
      const near = d < reach ? 1 - d / reach : 0;
      const facing = Math.max(0, dirL.x * n[0] + dirL.y * n[1] + dirL.z * n[2]);
      let add = ground ? 0 : amount * share * near * facing;
      // The whole shell twists in a severe crash, and a roof landing squeezes the door frames.
      if (!ground) add += Math.max(0, amount - 0.6) * (a[0] === 0 ? 0.25 : 0.5);
      if (a[0] !== 0 && dirL.y > 0.5) add += amount * 0.4;
      add += shock * 0.05;
      if (add <= 0.005) continue;
      const was = this.hinge[name], now = (this.hinge[name] = Math.min(1, was + add));
      if (now >= BREAK.hinge.off) this.detachPanel(name, ev);
      else if (was < BREAK.hinge.loose && now >= BREAK.hinge.loose) ev.loose.push(name);
    }
  }

  /** A scrape along a surface: paint scratches in the direction of travel (no dent). Body-space inputs. */
  addScratch(pL, tL, speed) {
    const s = Math.min(1, speed / 15);
    const last = this.scratches[this.scratches.length - 1];
    if (last && Math.hypot(last.p[0] - pL.x, last.p[1] - pL.y, last.p[2] - pL.z) < 0.2) { last.len = Math.min(2, last.len + 0.15); last.s = Math.min(1, last.s + s * 0.2); }
    else {
      this.scratches.push({ p: [pL.x, pL.y, pL.z], t: [tL.x, tL.y, tL.z], len: 0.35 + s * 0.8, s: 0.3 + s * 0.7 });
      if (this.scratches.length > 30) this.scratches.shift();
    }
    this.revision++;
  }

  // ------------------------------------------------------------------ persistence
  serialize() {
    return JSON.parse(JSON.stringify({
      parts: this.parts, wheels: this.wheels, wheelLoad: this.wheelLoad, wheelOff: this.wheelOff, hinge: this.hinge, detached: this.detached,
      dents: this.dents, scratches: this.scratches, failed: this.failed, failReason: this.failReason,
    }));
  }

  load(s) {
    if (!s) return;
    if (!s.wheelOff) { this.reset(); return; } // a save from the old mechanical model: start clean
    Object.assign(this, JSON.parse(JSON.stringify(s)));
    for (const n of PART_NAMES) this.parts[n] ??= 0;
    this.wheelLoad = [...(s.wheelLoad || s.wheels)];
    this.hinge = { ...Object.fromEntries(PANEL_NAMES.map((n) => [n, 0])), ...s.hinge }; // (older saves have none)
    this.revision++;
    this.syncWheels();
  }
}
