import * as THREE from 'three';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _fwd = new THREE.Vector3();

/**
 * AI racer: drives a real physics car along a Track. It only sets the car's pedals and steering angle
 * (like the traffic AI), so it brakes, slides and crashes like any other car.
 *
 *  - Steering: pure pursuit from the rear axle to a point further along the line (further at speed),
 *    shifted sideways by the racer's own lateral offset (used to pass).
 *  - Speed: the track's speed profile (curvature grip + braking points) times this racer's pace, with a
 *    mild catch-up / slow-down relative to the player (`band`), and a slowdown for cars ahead in its path.
 *  - Stuck (wedged or on its side) for a few seconds: put back on the line, if the spot there is clear.
 */
export class RaceDriver {
  constructor(vehicle, track, opts = {}) {
    this.vehicle = vehicle;
    this.track = track;
    this.pace = opts.pace ?? 0.92;
    this.vmax = opts.vmax ?? Infinity; // m/s cap (e.g. the player's top speed)
    this.throttleCap = opts.throttleCap ?? 1; // < 1 tames a car that accelerates harder than the player's
    this.offset = opts.offset ?? 0; // m to the right of the line
    this.homeOffset = this.offset;
    this.targetOffset = this.offset;
    this.rearAxleZ = vehicle.cfg.wheelMounts[2][2];
    this.wheelBase = vehicle.cfg.wheelBase;
    this.maxSteer = Math.min(0.75, vehicle.cfg.maxSteerAngle * 0.97);
    this.halfWidth = vehicle.cfg.chassisHalfExtents[0];
    this.halfLength = vehicle.cfg.chassisHalfExtents[2];
    this.idx = -1; // track index hint
    this.s = 0;
    this.lap = 0;
    this.lat = 0;
    this.band = 1;
    this.stuck = 0;
    this.finished = false;
    this.finishTime = null;
    this.blockedBy = null;
    this.passTimer = 0;
    this.passSide = 1;
    this.locked = true; // held on the brakes until the start
    this.resets = 0;
  }

  /** Distance covered since the start: laps * length + s. */
  get progress() {
    return this.lap * this.track.length + this.s;
  }

  /** Follow the car along the track (call once per physics step, before setting the inputs). */
  track_(pos) {
    const T = this.track;
    const before = this.s;
    const pr = T.project(pos.x, pos.z, this.idx, this.idx < 0 ? 0 : 30);
    this.idx = pr.i;
    this.lat = pr.lat;
    this.s = pr.s;
    if (T.closed && before > T.length * 0.75 && pr.s < T.length * 0.25) this.lap++;
    else if (T.closed && before < T.length * 0.25 && pr.s > T.length * 0.75 && this.lap > 0) this.lap--;
  }

  /**
   * Set the inputs for the next physics step.
   * ctx: { agents: [{ vehicle, halfWidth, halfLength, vel }], dt, isClear(pos, yaw) }
   */
  update(dt, ctx) {
    const v = this.vehicle, T = this.track, inp = v.input;
    const pos = v.position;
    this.track_(pos);
    _fwd.set(0, 0, -1).applyQuaternion(v.quaternion);
    const fx = _fwd.x, fz = _fwd.z;
    const rx = -fz, rz = fx; // right
    const speed = v.forwardSpeed;
    if (this.locked || this.finished) {
      inp.throttle = 0;
      inp.brake = 1;
      inp.handbrake = this.locked ? 1 : 0;
      inp.steerAngle = 0;
      return;
    }

    // ---- Traffic and other racers ahead in our path ----
    let vLimit = Infinity;
    this.blockedBy = null;
    let blockLat = 0;
    for (const ag of ctx.agents) {
      const av = ag.vehicle;
      if (av === v) continue;
      const ap = av.position;
      const dx = ap.x - pos.x, dz = ap.z - pos.z;
      const along = dx * fx + dz * fz;
      if (along < 0 || along > 40) continue;
      const lat = dx * rx + dz * rz;
      const room = this.halfWidth + (ag.halfWidth ?? 1) + 0.7;
      if (Math.abs(lat) > room) continue;
      const gap = along - this.halfLength - (ag.halfLength ?? 2.2);
      const vel = ag.vel || av.body?.linvel?.() || { x: 0, z: 0 };
      const theirs = Math.max(0, vel.x * fx + vel.z * fz);
      const lim = theirs + Math.max(0, gap - 4) * 0.55;
      if (lim < vLimit) { vLimit = lim; this.blockedBy = ag; blockLat = lat; }
    }
    // Blocked by something slower: pick the side with more room and move over (within the carriageway:
    // less room to the right of the line, which runs near the kerb).
    const T_ = T;
    const lmin = -T_.laneLeft, lmax = T_.laneRight;
    if (this.blockedBy && vLimit < speed + 1) {
      if (this.passTimer <= 0) this.passSide = blockLat > 0 ? -1 : 1; // obstacle on the right -> go left
      this.passTimer = 2.5;
      this.targetOffset = this.passSide < 0 ? lmin : lmax;
    } else if ((this.passTimer -= dt) <= 0) this.targetOffset = this.homeOffset;
    // Back to the line before and through corners (the line already uses the safe part of the road there).
    const cornerK = clamp(T.maxCurvatureAhead(this.s, 10 + speed * 1.2) / 0.03, 0, 1);
    const want = clamp(this.targetOffset, lmin, lmax) * (1 - cornerK);
    this.offset += clamp(want - this.offset, -dt * 2.5, dt * 2.5);

    // ---- Steering: pure pursuit ----
    const ld = clamp(5 + speed * 0.45, 6, 24);
    const tp = T.pointAt(this.s + ld);
    const tx = tp.x + -tp.hz * this.offset, tz = tp.z + tp.hx * this.offset;
    const ax = pos.x - fx * this.rearAxleZ, az = pos.z - fz * this.rearAxleZ; // rear axle (rear wheels sit at +z, behind)
    const dx = tx - ax, dz = tz - az;
    const fwdC = dx * fx + dz * fz;
    const leftC = -(dx * rx + dz * rz);
    const alpha = Math.atan2(leftC, fwdC);
    const dist = Math.hypot(dx, dz) || 1;
    inp.steerAngle = clamp(Math.atan((2 * this.wheelBase * Math.sin(alpha)) / dist), -this.maxSteer, this.maxSteer);

    // ---- Speed ----
    const look = clamp(speed * 0.35, 0, 12);
    let vt = T.minSpeedAhead(this.s, look + 2) * this.pace * this.band;
    vt = Math.min(vt, vLimit, this.vmax);
    // Off the line (after a bump or a slide): ease off until back on it.
    const off = Math.abs(this.lat - this.offset);
    if (off > 3) vt = Math.min(vt, Math.max(8, 30 - off * 3));
    const err = vt - speed;
    inp.handbrake = 0;
    inp.boost = false;
    if (err > 0) {
      inp.throttle = clamp(err * 0.4 + 0.35, 0, this.throttleCap);
      inp.brake = 0;
    } else {
      inp.throttle = err > -1 ? 0.15 : 0;
      inp.brake = err < -1 ? clamp(-err * 0.25, 0, 1) : 0;
    }

    // ---- Stuck / flipped: back on the line ----
    const upY = 1 - 2 * (v.quaternion.x * v.quaternion.x + v.quaternion.z * v.quaternion.z);
    if ((Math.abs(speed) < 1 && inp.throttle > 0.3) || upY < 0.4) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 3.5) this.respawn(ctx);
  }

  /** Put the car back on the racing line a little behind where it was, if that spot is clear. */
  respawn(ctx) {
    const T = this.track;
    for (const back of [6, 14, 24]) {
      const p = T.pointAt(this.s - back);
      const yaw = Math.atan2(-p.hx, -p.hz);
      const pos = new THREE.Vector3(p.x, this.vehicle.position.y, p.z);
      if (ctx.place?.(this.vehicle, pos, yaw)) {
        this.stuck = 0;
        this.idx = -1;
        this.resets++;
        return true;
      }
    }
    this.stuck = 2; // try again shortly
    return false;
  }
}
