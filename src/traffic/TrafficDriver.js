import * as THREE from 'three';
import { laneCoord, LANE_OFFSETS } from './Route.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();

// Intelligent Driver Model parameters
const IDM_A = 2.0; // max acceleration m/s^2
const IDM_B = 2.6; // comfortable braking m/s^2
const IDM_T = 1.3; // time headway s
const IDM_S0 = 2.5; // jam distance m
const CORRIDOR = 2.1; // half width of the lane corridor checked for obstacles
const LOOK = 55; // obstacle look-ahead distance

/**
 * AI driver for one traffic car. It only produces pedal and steering-angle
 * commands; the car itself is the full physics vehicle.
 */
export class TrafficDriver {
  constructor(vehicle, route, opts = {}) {
    this.vehicle = vehicle;
    this.route = route;
    this.idx = 0;
    this.s = 0;
    this.lateralError = 0;
    this.halfLength = vehicle.cfg.chassisHalfExtents[2];
    this.rearAxleZ = vehicle.cfg.wheelMounts[2][2];
    this.wheelBase = vehicle.cfg.wheelBase;
    this.cruise = route.cruise;
    this.patience = opts.patience ?? 1;
    this.clearedStops = new Set();
    this.yellowDecision = new Map();
    this.stuckTime = 0;
    this.offRouteTime = 0;
    this.flippedTime = 0;
    this.state = 'drive';
    this.leaderGap = Infinity;
    this.waitingFor = null;
    this.redRuns = 0;
    this.leader = null;
    this.blockedTime = 0;
    this.passing = null; // agent we are pulling around
    this.passingTime = 0;
  }

  /** Project a point onto the route near the current index. Returns { s, i, dist, lateral }. */
  project(x, z) {
    const pts = this.route.pts;
    let best = null;
    const i0 = Math.max(0, this.idx - 1);
    const i1 = Math.min(pts.length - 2, this.idx + 10);
    for (let i = i0; i <= i1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len2 = dx * dx + dz * dz || 1e-6;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / len2, 0, 1);
      const px = a.x + dx * t, pz = a.z + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (!best || d < best.dist) {
        // lateral sign: positive when the point is to the right of the path
        const cross = (dx * (z - a.z) - dz * (x - a.x)) / Math.sqrt(len2);
        best = { s: a.s + (b.s - a.s) * t, i, dist: d, lateral: -cross };
      }
    }
    return best;
  }

  pointAt(s) {
    const pts = this.route.pts;
    for (let i = Math.max(0, this.idx - 1); i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (b.s >= s) {
        const t = clamp((s - a.s) / (b.s - a.s || 1), 0, 1);
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      }
    }
    const l = pts[pts.length - 1];
    return { x: l.x, z: l.z };
  }

  /**
   * @param ctx { agents: [{ vehicle, halfLength }], signals, dt }
   */
  update(dt, ctx) {
    const v = this.vehicle;
    const pos = v.position;
    _q.copy(v.quaternion);
    const fwd = _fwd.set(0, 0, -1).applyQuaternion(_q);
    const right = _right.set(1, 0, 0).applyQuaternion(_q);
    const speed = Math.max(0, v.forwardSpeed);

    // ---- Where are we on the route? ----
    const proj = this.project(pos.x, pos.z);
    this.idx = proj.i;
    this.s = proj.s;
    this.lateralError = proj.dist;
    const removed = this.route.trim(this.s, this.idx);
    this.idx -= removed;
    this.route.ensure(this.s + 120);
    const laneChangeWait = this.checkLaneChanges(ctx);

    // ---- Steering: pure pursuit from the rear axle ----
    const rx = pos.x + fwd.x * -this.rearAxleZ, rz = pos.z + fwd.z * -this.rearAxleZ;
    const ld = clamp(4 + speed * 0.55, 5, 16);
    const tgt = this.pointAt(this.s + ld - this.rearAxleZ * 0.5);
    const dx = tgt.x - rx, dz = tgt.z - rz;
    const fwdComp = dx * fwd.x + dz * fwd.z;
    const leftComp = -(dx * right.x + dz * right.z);
    const alpha = Math.atan2(leftComp, fwdComp);
    const dist = Math.hypot(dx, dz) || 1;
    v.input.steerAngle = clamp(Math.atan((2 * this.wheelBase * Math.sin(alpha)) / dist), -0.6, 0.6);

    // ---- Speed planning: curvature / per-point speed limits ----
    const pts = this.route.pts;
    let vDesired = this.cruise;
    for (let j = this.idx + 1; j < pts.length; j++) {
      const d = pts[j].s - this.s;
      if (d > 70) break;
      const vj = Math.sqrt(pts[j].v * pts[j].v + 2 * IDM_B * Math.max(0, d - 3));
      if (vj < vDesired) vDesired = vj;
    }

    // Pulling around a blockage: crawl until we are clear of it sideways.
    if (this.passing) {
      const op = this.passing.vehicle.position;
      const ddx = op.x - pos.x, ddz = op.z - pos.z;
      const lon = ddx * fwd.x + ddz * fwd.z;
      const lat = Math.abs(ddx * right.x + ddz * right.z);
      if (lon < -(this.halfLength * 2 + 2) || lat > 3.4 || this.passingTime > 25) this.passing = null;
      else vDesired = Math.min(vDesired, lat > 2.4 ? 5 : 2.2);
      this.passingTime += dt;
    }

    // ---- Leader: nearest obstacle inside the route corridor ahead ----
    let gap = Infinity, vLead = 0;
    this.leader = null;
    this.waitingFor = null;
    for (const ag of ctx.agents) {
      if (ag.vehicle === v) continue;
      const op = ag.vehicle.position;
      const ddx = op.x - pos.x, ddz = op.z - pos.z;
      if (ddx * ddx + ddz * ddz > LOOK * LOOK) continue;
      if (ddx * fwd.x + ddz * fwd.z < -2) continue; // behind us
      const hit = this.corridorHit(op.x, op.z, ag.halfWidth ?? 0.9);
      if (!hit) continue;
      const g = hit.s - this.s - this.halfLength - ag.halfLength;
      if (hit.s - this.s < 1.0) continue;
      if (g < gap) {
        gap = g;
        const ov = ag.vehicle.body.linvel();
        vLead = Math.max(0, ov.x * hit.tx + ov.z * hit.tz);
        this.waitingFor = ag.isPlayer ? 'player' : 'car';
        this.leader = ag;
      }
    }
    this.leaderGap = gap;

    // ---- Stop lines (signals, yields, don't block the box) ----
    const front = this.s + this.halfLength;
    for (let j = this.idx; j < pts.length; j++) {
      const p = pts[j];
      if (p.s - this.s > 90) break;
      if (!p.stop || this.clearedStops.has(p.stop.id)) continue;
      const dStop = p.s - front;
      if (dStop < -0.5) {
        this.clearedStops.add(p.stop.id);
        if (p.stop.type === 'signal' && ctx.signals.signal(p.stop.axis) === 'red' && !this.yellowDecision.has(p.stop.id)) this.redRuns++;
        continue;
      }
      const must = this.mustStop(p.stop, dStop, speed, gap, ctx);
      if (must) {
        const g = Math.max(0.05, dStop + 0.5);
        if (g < gap) {
          gap = g;
          vLead = 0;
          this.waitingFor = p.stop.type;
        }
      }
      break; // only the next stop line matters
    }

    if (laneChangeWait !== null) {
      const g = Math.max(0.05, laneChangeWait - this.s - this.halfLength + 2);
      if (g < gap) {
        gap = g;
        vLead = 0;
        this.waitingFor = 'merge';
      }
    }

    // ---- IDM longitudinal control ----
    const v0 = Math.max(0.5, vDesired);
    let acc = IDM_A * (1 - Math.pow(speed / v0, 4));
    if (gap < Infinity) {
      const dv = speed - vLead;
      // Keep extra room behind the player (unpredictable, and leaves space to pull around them).
      const s0 = this.waitingFor === 'player' ? 5 : IDM_S0;
      const sStar = s0 + Math.max(0, speed * IDM_T + (speed * dv) / (2 * Math.sqrt(IDM_A * IDM_B)));
      acc -= IDM_A * Math.pow(sStar / Math.max(gap, 0.1), 2);
    }
    acc = clamp(acc, -9, IDM_A);

    const holding = speed < 0.4 && acc < 0.6;

    // Pass a stationary obstacle (parked player, wreck) via the adjacent lane.
    const lead = this.leader;
    const leadStuck = lead && (lead.isPlayer || (lead.driver && lead.driver.stuckTime > 8 && !['signal', 'yield', 'car', 'merge'].includes(lead.driver.waitingFor)));
    if (speed < 0.5 && (this.waitingFor === 'player' || this.waitingFor === 'car') && leadStuck && lead.vehicle.speed < 0.3) {
      this.blockedTime += dt;
      if (this.blockedTime > 6 * this.patience && this.adjacentLaneClear(ctx) && this.route.overtake(this.s)) {
        this.blockedTime = 0;
        this.passing = lead;
        this.passingTime = 0;
      }
    } else {
      this.blockedTime = 0;
    }
    if (holding) {
      v.input.throttle = 0;
      v.input.brake = 0.35;
    } else if (acc >= -0.25) {
      v.input.throttle = clamp(acc / 2.4 + 0.12, 0, 1);
      v.input.brake = 0;
    } else {
      v.input.throttle = 0;
      v.input.brake = clamp(-acc / 9, 0, 1);
    }
    v.input.handbrake = 0;

    // ---- Health checks used by the traffic manager to recycle cars ----
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(_q);
    this.flippedTime = up.y < 0.5 ? this.flippedTime + dt : 0;
    this.offRouteTime = this.lateralError > 5 ? this.offRouteTime + dt : 0;
    const waitingLegit = this.waitingFor === 'signal' || this.waitingFor === 'yield' || this.waitingFor === 'car';
    this.stuckTime = speed < 0.3 && !(waitingLegit && this.waitingFor !== 'car') ? this.stuckTime + dt : 0;
    if (speed >= 0.3) this.stuckTime = 0;
  }

  /**
   * Commit or cancel upcoming lane changes depending on traffic in the target
   * lane. Mandatory ones (needed for a forced turn) wait instead of cancelling.
   * Returns the route s at which to wait, or null.
   */
  checkLaneChanges(ctx) {
    for (const lc of this.route.laneChanges) {
      if (lc.decided) continue;
      const ahead = lc.startS - this.s;
      if (ahead > 22) break;
      if (ahead < 2) {
        lc.decided = true;
        continue;
      }
      const myAlong = lc.axis === 'z' ? this.vehicle.position.z : this.vehicle.position.x;
      for (const ag of ctx.agents) {
        if (ag.vehicle === this.vehicle) continue;
        const p = ag.vehicle.position;
        const cross = lc.axis === 'z' ? p.x : p.z;
        const along = lc.axis === 'z' ? p.z : p.x;
        const rel = (along - myAlong) * lc.dir;
        if (Math.abs(cross - lc.toCross) < 2.4 && rel > -20 && rel < ahead + 14) {
          if (lc.mandatory) return lc.startS;
          this.route.cancelLaneChange(lc);
          return null;
        }
      }
      break;
    }
    this.route.laneChanges = this.route.laneChanges.filter((lc) => lc.startS > this.s - 50);
    return null;
  }

  /** Is the neighbouring same-direction lane free around us? */
  adjacentLaneClear(ctx) {
    const p = this.route.pts[Math.min(this.idx + 1, this.route.pts.length - 1)];
    if (!p.seg) return false;
    const { axis, dir } = p.seg;
    const pos = this.vehicle.position;
    const myCross = axis === 'z' ? pos.x : pos.z;
    const myAlong = axis === 'z' ? pos.z : pos.x;
    // The other lane is 4 m to the outside or inside, on our side of the road.
    for (const ag of ctx.agents) {
      if (ag.vehicle === this.vehicle) continue;
      const q = ag.vehicle.position;
      const cross = axis === 'z' ? q.x : q.z;
      const along = axis === 'z' ? q.z : q.x;
      const dc = Math.abs(cross - myCross);
      const rel = (along - myAlong) * dir;
      if (dc > 1.8 && dc < 6.2 && rel > -30 && rel < 25) return false;
    }
    return true;
  }

  /** Is (x, z) inside our lane corridor ahead? Returns route s and path tangent. */
  corridorHit(x, z, halfWidth) {
    const pts = this.route.pts;
    for (let i = this.idx; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (a.s - this.s > LOOK) break;
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1e-6;
      const tx = dx / len, tz = dz / len;
      const t = (x - a.x) * tx + (z - a.z) * tz;
      if (t < -0.01 || t > len + 0.01) continue;
      const lat = Math.abs((x - a.x) * -tz + (z - a.z) * tx);
      if (lat < CORRIDOR + halfWidth - 0.9) return { s: a.s + t, tx, tz };
    }
    return null;
  }

  mustStop(stop, dStop, speed, leaderGap, ctx) {
    if (stop.type === 'signal') {
      const sig = ctx.signals.signal(stop.axis);
      if (sig === 'red') return dStop > -0.2;
      if (sig === 'yellow') {
        if (!this.yellowDecision.has(stop.id)) {
          // Stop if we can do it comfortably, otherwise carry on through.
          this.yellowDecision.set(stop.id, dStop > (speed * speed) / (2 * 3.5) + 1);
        }
        return this.yellowDecision.get(stop.id);
      }
      this.yellowDecision.delete(stop.id);
      // Green: don't enter the intersection if there's no room on the far side.
      return leaderGap - dStop < 24 + 2;
    }
    if (stop.type === 'yield') {
      // T-junction merge: wait until the lanes we're joining are clear.
      for (const ag of ctx.agents) {
        if (ag.vehicle === this.vehicle) continue;
        const p = ag.vehicle.position;
        const along = stop.axis === 'x' ? p.x : p.z;
        const cross = stop.axis === 'x' ? p.z : p.x;
        const c0 = laneCoord(stop.axis, stop.roadCoord, stop.dir, 0);
        const c1 = laneCoord(stop.axis, stop.roadCoord, stop.dir, 1);
        if (Math.abs(cross - (c0 + c1) / 2) > (LANE_OFFSETS[1] - LANE_OFFSETS[0]) / 2 + 2.5) continue;
        const rel = (along - stop.at) * stop.dir; // < 0 means upstream of the junction
        if (rel > -45 && rel < 8) return true;
      }
      return false;
    }
    return false;
  }
}
