import * as THREE from 'three';
import { clearLine } from './PoliceVision.js';
import { roadAt, nearestLine } from './RoadPlan.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _f = new THREE.Vector3();
const BRAKE = 7.5; // m/s^2 used for planning (the car can do more)
const TARMAC = 6.4; // metres from the centreline of a street a car's middle can be without touching the kerb
const SHY = 1.1; // metres kept to the side of other cars

/**
 * How a police unit drives in a chase. It sets the pedals and the steering angle of a real physics car,
 * nothing else. The PoliceForce gives it an order:
 *
 *  - road:  follow the planned route through the streets, using any lane that is free (sirens on), slowing
 *           for red lights enough to miss crossing cars
 *  - trail: drive exactly where the player drove (works anywhere: pavements, link roads, the highway)
 *  - close: next to the player: take a place around them (behind, beside, in front) and match their speed,
 *           or pull up around them once they stop
 *  - hold:  wait here with the brakes on (across a junction the player is heading for)
 */
export class ChaseDriver {
  constructor(car, physics, roadLines) {
    this.car = car;
    this.roadLines = roadLines;
    this.vehicle = car.vehicle;
    this.physics = physics;
    const c = car.vehicle.cfg;
    this.rearAxleZ = c.wheelMounts[2][2];
    this.wheelBase = c.wheelBase;
    this.maxSteer = c.maxSteerAngle * 0.97;
    this.hw = c.chassisHalfExtents[0];
    this.hl = c.chassisHalfExtents[2];
    this.grip = c.tire.mu * 9.81 * 0.72; // lateral acceleration to plan corners with
    this.order = { mode: 'road', vmax: 40 };
    this.offset = 0; // metres to the right of the path
    this.want = 0;
    this.timer = 0;
    this.limit = Infinity; // speed limit from cars ahead
    this.wall = Infinity;
    this.lean = 0; // steering away from a wall
    this.stuck = 0;
    this.reversing = 0;
    this.lost = 0; // seconds without getting anywhere
    this.leaving = null; // seconds since the chase ended, while it clears the scene
    this.shy = 0; // seconds of extra care after backing out of something
    this.sinceTurn = 9; // seconds since the last U-turn
  }

  /** The path this order follows: { pts, i, s, pointAt } or null when driving freely. */
  path(trail) {
    const d = this.car.driver, pos = this.vehicle.position;
    if (this.order.mode === 'trail') {
      const pts = trail;
      if (pts.length < 2) return null;
      let bi = -1, bd = Infinity;
      for (let i = 0; i < pts.length - 1; i++) {
        const q = Math.hypot(pts[i].x - pos.x, pts[i].z - pos.z);
        if (q <= bd) { bd = q; bi = i; }
      }
      return { pts, i: bi, s: pts[bi].s, lat: bd };
    }
    const pr = d.project(pos.x, pos.z);
    d.idx = pr.i;
    d.s = pr.s;
    d.lateralError = pr.dist;
    d.idx -= d.route.trim(d.s, d.idx);
    d.route.ensure(d.s + 150);
    return { pts: d.route.pts, i: d.idx, s: d.s, lat: pr.dist };
  }

  update(dt, ctx, trail, player) {
    const v = this.vehicle, inp = v.input, o = this.order, pos = v.position;
    _f.set(0, 0, -1).applyQuaternion(v.quaternion);
    const fx = _f.x, fz = _f.z, rx = -fz, rz = fx;
    const speed = v.forwardSpeed;
    const d = this.car.driver;
    d.flippedTime = _f.set(0, 1, 0).applyQuaternion(v.quaternion).y < 0.45 ? d.flippedTime + dt : 0;
    d.offRouteTime = 0;
    d.signal = null;
    d.hazard = false;
    d.waitingFor = null;
    if (d.shock > 0) d.shock = Math.min(d.shock, 0.35) - dt; // trained drivers: a knock hardly stops them

    this.shy -= dt;
    this.sinceTurn += dt;
    // Backing out after getting wedged.
    if (this.reversing > 0) {
      this.reversing -= dt;
      inp.steerAngle = this.backSteer;
      inp.handbrake = 0;
      inp.brake = 0;
      inp.throttle = 0.55;
      if (this.reversing <= 0) { v.drivetrain.shiftTo(1); this.stuck = 0; this.shy = 4; }
      return;
    }

    let vt = o.vmax, tx, tz; // target speed and the point to steer at
    let px = fx, pz = fz; // path direction here
    let room = [-6, 6]; // how far we may move sideways from the path
    if (o.mode === 'close') {
      [tx, tz, vt] = this.closeIn(player, speed, fx, fz);
      const l = Math.hypot(tx - pos.x, tz - pos.z) || 1;
      px = (tx - pos.x) / l; pz = (tz - pos.z) / l;
      room = [-2.6, 2.6];
    } else if (o.mode === 'hold') {
      vt = 0;
      tx = pos.x + fx * 10; tz = pos.z + fz * 10;
    } else {
      const T = this.path(trail);
      if (!T) { vt = 0; tx = pos.x + fx * 10; tz = pos.z + fz * 10; } else {
        const P = T.pts;
        // Corner speeds ahead, with room to brake for them.
        for (let j = T.i + 1; j < P.length; j++) {
          const ds = P[j].s - T.s;
          if (ds > 130) break;
          let vj = P[j].v;
          if (P[j].stop && o.mode === 'road' && P[j].stop.type !== 'bus' && ctx.signals.signal?.(P[j].stop.axis) !== 'green') vj = Math.min(vj, 24); // red light: look first
          const lim = Math.sqrt(vj * vj + 2 * BRAKE * Math.max(0, ds - 4));
          if (lim < vt) vt = lim;
        }
        if (T.lat > 4) vt = Math.min(vt, 13); // not on the path yet: join it at a sane speed
        const at = (s) => {
          let j = T.i;
          while (j < P.length - 2 && P[j + 1].s < s) j++;
          const a = P[j], b = P[j + 1], l = b.s - a.s || 1, t = clamp((s - a.s) / l, 0, 1);
          return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, hx: (b.x - a.x) / l, hz: (b.z - a.z) / l, seg: b.seg };
        };
        const ld = clamp(4 + speed * 0.42, 5, 22);
        const q = at(T.s + ld), here = at(T.s + 1);
        px = here.hx; pz = here.hz;
        // Room to pass: the whole carriageway on straights, none in corners.
        if (o.mode === 'trail') room = [-2.5, 2.5];
        else if (q.seg?.axis === 'hwy') room = [2.6 - Math.abs(P[T.i].o), 9.9 - Math.abs(P[T.i].o)];
        else if (q.seg) {
          const L = d.route.net.roadLines[q.seg.r];
          const right = q.seg.axis === 'z' ? -q.seg.dir * (q.x - L) : q.seg.dir * (q.z - L); // how far right of the centreline the path is
          room = [-6 - right, 6 - right];
        } else room = [0, 0];
        this.offset += clamp(clamp(this.want, room[0], room[1]) - this.offset, -dt * (2 + speed * 0.22), dt * (2 + speed * 0.22));
        tx = q.x - q.hz * this.offset;
        tz = q.z + q.hx * this.offset;
      }
    }

    // Cars, people and walls ahead (a few times a second).
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.1;
      this.lookAhead(ctx, player, pos, speed, px, pz, room, o);
      this.feel(pos, speed, fx, fz, o);
    }
    if (o.mode !== 'hold') vt = Math.min(vt, this.limit);
    if (o.mode === 'close') { tx += -pz * this.want; tz += px * this.want; }

    if (o.mode === 'close' || o.mode === 'trail') [tx, tz] = this.keepOnRoad(tx, tz, player.position);

    // ---- Steering: pure pursuit from the rear axle ----
    const ax = pos.x - fx * this.rearAxleZ, az = pos.z - fz * this.rearAxleZ;
    const dx = tx - ax, dz = tz - az;
    const alpha = Math.atan2(-(dx * rx + dz * rz), dx * fx + dz * fz);
    let steer = Math.atan((2 * this.wheelBase * Math.sin(alpha)) / (Math.hypot(dx, dz) || 1));
    if (Math.abs(alpha) > 1.6) steer = Math.sign(alpha) * this.maxSteer; // it is behind us: full lock
    steer += this.lean;
    steer = clamp(steer, -this.maxSteer, this.maxSteer);
    // Not faster than this bend allows, and not into the wall ahead.
    const k = Math.abs(Math.tan(steer)) / this.wheelBase;
    if (k > 0.004) vt = Math.min(vt, Math.max(4.5, Math.sqrt(this.grip / k)));
    if (this.wall < Infinity) vt = Math.min(vt, Math.max(3.5, Math.sqrt(2 * BRAKE * Math.max(0, this.wall - 3))));
    inp.steerAngle = steer;

    // ---- Pedals ----
    const err = vt - speed;
    inp.handbrake = 0;
    if (vt < 0.5 && speed < 3) { inp.throttle = 0; inp.brake = 0.8; } else if (err >= 0) {
      inp.throttle = clamp(err * 0.35 + 0.22, 0, 1);
      inp.brake = 0;
    } else {
      inp.throttle = err > -0.8 ? 0.12 : 0;
      inp.brake = err < -0.8 ? clamp(-err * 0.2, 0, 1) : 0;
    }

    // ---- Wedged against something: back out and try again ----
    // (Leaving after a chase, a car in the way counts too: somebody has to back up first.)
    const trying = (vt > 2.5 || (this.leaving !== null && this.limit < 2.5)) && Math.abs(speed) < 0.7;
    this.stuck = trying ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
    this.lost = trying ? this.lost + dt : speed > 4 ? 0 : this.lost;
    d.stuckTime = this.lost;
    if (this.stuck > 1.3) {
      this.reversing = 1.2;
      this.backSteer = -Math.sign(steer || 1) * this.maxSteer * 0.8;
      v.drivetrain.shiftTo(-1);
    }
  }

  /** Parked cars and lamp posts line the streets: while the player is on the road, our aim stays on it too. */
  keepOnRoad(x, z, pp) {
    const L = this.roadLines, n = L.length - 1, E = 12;
    if (x < L[0] - E || x > L[n] + E || z < L[0] - E || z > L[n] + E) return [x, z];
    const r = roadAt(L, x, z);
    if (r.off < TARMAC || r.off > E || roadAt(L, pp.x, pp.z).off > 7.6) return [x, z];
    if (Math.abs(r.along - L[nearestLine(L, r.along)]) < 9) return [x, z]; // on a junction
    const c = L[r.r];
    return r.axis === 'z' ? [c + Math.sign(x - c) * TARMAC, z] : [x, c + Math.sign(z - c) * TARMAC];
  }

  /** Close to the player: [aim x, aim z, speed] for our place around them. */
  closeIn(player, speed, fx, fz) {
    const pos = this.vehicle.position, pp = player.position, o = this.order;
    const pv = player.body.linvel(), ps = Math.hypot(pv.x, pv.z);
    const dx = pp.x - pos.x, dz = pp.z - pos.z, dist = Math.hypot(dx, dz);
    let hx, hz; // which way they are going (or facing)
    if (ps > 3) { hx = pv.x / ps; hz = pv.z / ps; } else { const f = _f.set(0, 0, -1).applyQuaternion(player.quaternion); hx = f.x; hz = f.z; }
    const [sa, sl] = o.slot; // our place: metres ahead of them, metres to their right
    if (ps < 3.5) {
      // Stopped: pull up around them.
      const gx = pp.x + hx * sa * 1.05 - hz * sl * 1.25, gz = pp.z + hz * sa * 1.05 + hx * sl * 1.25;
      const g = Math.hypot(gx - pos.x, gz - pos.z);
      const v = dist < 6.4 || g < 1.6 ? 0 : clamp(Math.min(g, dist - 4.5) * 0.9, 1.5, 14);
      return g < 2.5 ? [pos.x + fx * 6, pos.z + fz * 6, v] : [gx, gz, v];
    }
    const along = -(dx * hx + dz * hz); // our position in their frame: ahead (+) / behind (-)
    const facing = fx * hx + fz * hz;
    if (facing > 0.55 && Math.abs(along) < 16) {
      // Formation: run parallel to them on our side, and close up on our place.
      const ld = 6 + speed * 0.42;
      return [pp.x + hx * (along + ld) - hz * sl, pp.z + hz * (along + ld) + hx * sl, clamp(ps + clamp((sa - along) * 1.1, -9, 12), 0, o.vmax)];
    }
    // Otherwise aim where they will be when we get there.
    const t = clamp(dist / Math.max(12, speed + (facing > 0 ? 4 : ps)), 0.1, facing > 0.3 ? 0.9 : 1.5);
    const gx = pp.x + pv.x * t + hx * Math.min(0, sa) - hz * sl * 0.6, gz = pp.z + pv.z * t + hz * Math.min(0, sa) + hx * sl * 0.6;
    if (facing > 0.3) return [gx, gz, Math.min(o.vmax, ps + 4 + Math.max(0, dist - 10) * 0.7)];
    // They come toward us or cross our way: get into their path slowly, don't charge at them.
    return [gx, gz, along > 0 ? clamp(dist * 0.35, 0, 13) : 14];
  }

  /** Cars and people on our way: choose the clearest place across the road, and the speed it allows. */
  lookAhead(ctx, player, pos, speed, px, pz, room, o) {
    const qx = -pz, qz = px; // right of the path
    const cands = room[1] - room[0] < 0.6 ? [0] : o.mode === 'road' && Math.abs(room[1] - room[0]) > 9
      ? [room[0], room[0] + 4, room[1] - 4, room[1]] : [room[0], 0, room[1]];
    const cur = o.mode === 'close' ? this.want : this.offset;
    let best = null, bestScore = -Infinity, bestLim = Infinity;
    const reach = 18 + speed * 2.2;
    for (const c of cands) {
      let lim = 60, side = 0;
      for (const ag of ctx.agents) {
        const av = ag.vehicle;
        if (av === this.vehicle || (ag.isPlayer && o.mode === 'close')) continue;
        const ap = av.position, dx = ap.x - pos.x, dz = ap.z - pos.z;
        if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
        const along = dx * px + dz * pz;
        const vel = ag.vel || av.body?.linvel?.() || { x: 0, z: 0 };
        const va = vel.x * px + vel.z * pz, vl = vel.x * qx + vel.z * qz;
        const lat0 = dx * qx + dz * qz + (o.mode === 'close' ? 0 : cur); // across the road, from the path
        const gap = along - this.hl - (ag.halfLength ?? 0.4);
        const w = this.hw + (ag.halfWidth ?? 0.4) + (Math.abs(vl) > 2 ? 1.6 : 0) + (ag.isPed ? 0.8 : SHY * 0.6);
        if (along > -5 && gap < 1 && Math.abs(lat0) > 1.2 && !ag.isPed) { // beside us: don't move into it
          if (Math.abs(lat0 - c) < w && Math.abs(c - cur) > 0.8) side += 30;
          continue;
        }
        if (gap < -1) continue;
        const t = Math.min(2.4, gap / Math.max(6, speed - va)); // when we would reach it
        if (Math.abs(lat0 + vl * t - c) > w && Math.abs(lat0 - c) > w) continue;
        const l = Math.max(0, va) + Math.max(0, gap - 3.5) * (va < -2 ? 0.45 : 0.75);
        if (l < lim) lim = l;
      }
      const score = Math.min(lim, o.vmax) - Math.abs(c - cur) * 0.5 - Math.abs(c) * 0.25 - side;
      if (score > bestScore) { bestScore = score; best = c; bestLim = lim; }
    }
    this.want = best ?? 0;
    this.limit = bestLim;
  }

  /** Feel for walls, poles and parked cars with three short rays when driving freely. */
  feel(pos, speed, fx, fz, o) {
    this.wall = Infinity;
    this.lean = 0;
    // In its lane there is nothing solid in the way; everywhere else, look out.
    if (o.mode === 'hold' || speed < 0.5 || (o.mode === 'road' && this.car.driver.lateralError < 2.5 && this.shy <= 0)) return;
    const reach = 5 + speed * 0.75, y = pos.y + 0.25;
    const probe = (a) => {
      const c = Math.cos(a), s = Math.sin(a), hx = fx * c + fz * s, hz = fz * c - fx * s; // a > 0 turns left
      const R = this.physics.RAPIER;
      const ray = this.ray || (this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
      ray.origin = { x: pos.x + fx * this.hl, y, z: pos.z + fz * this.hl };
      ray.dir = { x: hx, y: 0, z: hz };
      const hit = this.physics.world.castRay(ray, reach, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC | R.QueryFilterFlags.EXCLUDE_SENSORS);
      return hit ? hit.timeOfImpact : Infinity;
    };
    const mid = probe(0), left = probe(0.3), right = probe(-0.3);
    if (mid < reach) this.wall = mid;
    if (mid < reach || left < 5 || right < 5) this.lean = left > right ? 0.22 : left < right ? -0.22 : 0;
  }

  /** Can we drive straight at (x, z)? (Checked at bumper height on both sides of the car.) */
  straightTo(x, z) {
    const p = this.vehicle.position, dx = x - p.x, dz = z - p.z, l = Math.hypot(dx, dz) || 1;
    const ox = (-dz / l) * 1.1, oz = (dx / l) * 1.1, y = p.y + 0.3;
    return clearLine(this.physics, p.x + ox, y, p.z + oz, x + ox, y, z + oz, 1.5) && clearLine(this.physics, p.x - ox, y, p.z - oz, x - ox, y, z - oz, 1.5);
  }
}
