// A scripted "player" for course tests. It only uses the player's controls (steer -1..1, throttle, brake,
// handbrake) — never the AI's direct steering-angle command — so everything the car does comes from the same
// steering, tire and drivetrain physics a person drives.
import * as THREE from 'three';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Densely sampled path from a list of segments: { line: [x0,z0,x1,z1] } or { arc: [cx,cz,r,a0,a1] }. */
export function makePath(segments, step = 0.25) {
  const pts = [];
  for (const s of segments) {
    if (s.line) {
      const [x0, z0, x1, z1] = s.line;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
      for (let i = pts.length ? 1 : 0; i <= n; i++) pts.push({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n });
    } else if (s.arc) {
      // angle a: point = (cx + r cos a, cz - r sin a)  (a = 0 east, PI/2 north)
      const [cx, cz, r, a0, a1] = s.arc;
      const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / step));
      for (let i = 1; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; pts.push({ x: cx + r * Math.cos(a), z: cz - r * Math.sin(a) }); }
    }
  }
  return pts;
}

export class Driver {
  /**
   * opts: kmh (number or fn(progress 0..1, car)), lookahead (m, or fn(speed)), reverse, analog (controller-like)
   */
  constructor(rig, path, opts = {}) {
    this.rig = rig; this.car = rig.car; this.cfg = rig.cfg; this.path = path; this.o = opts;
    this.idx = 0;
    const c = this.cfg;
    this.rearZ = c.wheelMounts[2][2];
    this.frontZ = c.wheelMounts[0][2];
    this.L = c.wheelBase;
  }
  pose() {
    const c = this.car;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion);
    const yaw = Math.atan2(-f.x, -f.z);
    return { x: c.position.x, z: c.position.z, fx: f.x, fz: f.z, yaw };
  }
  /** Distance along the path still to go (from the current nearest point). */
  get remaining() { return (this.path.length - 1 - this.idx) * 0.25; }
  get progress() { return this.idx / (this.path.length - 1); }
  done(tol = 0.6) { return this.idx >= this.path.length - 1 - Math.round(tol / 0.25); }

  /** Controls for this step. */
  controls() {
    const c = this.car, o = this.o, P = this.path;
    const p = this.pose();
    const rev = !!o.reverse;
    // Reference point: rear axle when driving forwards (pure pursuit), front axle when reversing.
    const refZ = rev ? this.frontZ : this.rearZ;
    const rx = p.x - p.fx * refZ, rz = p.z - p.fz * refZ;
    // progress: nearest point within a small window ahead
    let best = this.idx, bd = Infinity;
    for (let i = this.idx; i < Math.min(P.length, this.idx + 60); i++) {
      const d = (P[i].x - rx) ** 2 + (P[i].z - rz) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    this.idx = best;
    this.crossTrack = Math.sqrt(bd);
    const speed = Math.abs(c.forwardSpeed);
    const Ld = typeof o.lookahead === 'function' ? o.lookahead(speed) : (o.lookahead ?? Math.max(3, speed * 0.55));
    let ti = best;
    while (ti < P.length - 1 && (P[ti].x - rx) ** 2 + (P[ti].z - rz) ** 2 < Ld * Ld) ti++;
    const T = P[ti];
    // angle to the target relative to the direction of travel (+ = to the left)
    const dirX = rev ? -p.fx : p.fx, dirZ = rev ? -p.fz : p.fz;
    const tx = T.x - rx, tz = T.z - rz;
    const alpha = wrap(Math.atan2(-tx, -tz) - Math.atan2(-dirX, -dirZ));
    const dist = Math.max(1, Math.hypot(tx, tz));
    let delta = Math.atan((2 * this.L * Math.sin(alpha)) / dist); // + = steer left
    if (rev) delta = -delta; // reversing: the front wheels steer the "trailing" end
    // A person maps the angle they want to how far they push the stick; at speed the car's lock is limited by
    // grip, so the same angle needs more stick. Simple feed-forward + the closed loop above does the rest.
    const lockNow = Math.min(this.cfg.maxSteerAngle, Math.atan((this.L * 9.81 * this.cfg.tire.mu) / Math.max(speed * speed, 1e-3)) + 0.06);
    let steer = clamp(-delta / lockNow, -1, 1);
    if (o.keyboard) steer = Math.abs(steer) > 0.35 ? Math.sign(steer) : 0;
    // speed
    const want = typeof o.kmh === 'function' ? o.kmh(this.progress, c, this) : o.kmh ?? 15;
    const kmh = Math.abs(c.forwardSpeed) * 3.6;
    const e = want - kmh;
    let throttle = clamp(0.12 + e * 0.08, 0, 1), brake = e < -2 ? clamp(-e * 0.06, 0, 1) : 0;
    if (this.done()) { throttle = 0; brake = 1; }
    if (rev) { const t = throttle; throttle = brake; brake = t; } // auto-reverse: S drives backwards, W brakes
    return { throttle, brake, steer, analog: !o.keyboard };
  }

  /** Drive until the end of the path (or timeout). fn(i) runs each step for measurements. */
  run(maxS = 60, fn) {
    const rig = this.rig;
    let t = 0;
    while (t < maxS) {
      const ctl = this.controls();
      rig.step(1, () => rig.input(ctl));
      t += rig.dt;
      fn?.(this);
      if (this.done() && Math.abs(this.car.forwardSpeed) < 0.3) break;
    }
    return t;
  }
}

/** World-space corners of the car's body (for "did it touch the kerb / the parked car" checks). */
export function bodyCorners(car) {
  const c = car.cfg, [hx, , hz] = c.chassisHalfExtents, oz = c.chassisOffset[2];
  const q = car.quaternion, p = car.position, out = [];
  for (const [x, z] of [[-hx, oz - hz], [hx, oz - hz], [hx, oz + hz], [-hx, oz + hz]]) {
    const v = new THREE.Vector3(x, 0, z).applyQuaternion(q);
    out.push({ x: p.x + v.x, z: p.z + v.z });
  }
  return out;
}

/** Point in an axis-aligned rectangle (x0..x1, z0..z1). */
export const inRect = (pt, r) => pt.x > r.x0 && pt.x < r.x1 && pt.z > r.z0 && pt.z < r.z1;

/** Does the car's body overlap an axis-aligned rectangle? (corner containment both ways + edge crossing) */
export function overlapsRect(car, r) {
  const cs = bodyCorners(car);
  if (cs.some((pt) => inRect(pt, r))) return true;
  // rectangle corners inside the car (convex quad test)
  const inside = (pt) => {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const a = cs[i], b = cs[(i + 1) % 4];
      const cr = (b.x - a.x) * (pt.z - a.z) - (b.z - a.z) * (pt.x - a.x);
      if (cr !== 0) { if (sign === 0) sign = Math.sign(cr); else if (Math.sign(cr) !== sign) return false; }
    }
    return true;
  };
  return [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]].some(([x, z]) => inside({ x, z }));
}
