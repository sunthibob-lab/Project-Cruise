import { highwayPath } from '../world/Coast.js';
import { HWY } from '../world/Layout.js';

/**
 * AI traffic on the Coast Highway (a closed loop, three lanes each way, right-hand traffic).
 *
 * `HighwayGeo` is the loop's centreline with the same miter normals the deck, lines and rails are
 * built from, parametrised by centreline distance `u`. A lane is a signed offset `o` along the
 * normal (positive = left of the path direction = outside of the loop). `dir` +1 drives along the
 * path direction (inner carriageway), -1 against it (outer carriageway).
 *
 * `HighwayRoute` offers the same interface as the city `Route` (pts / ensure / trim / endS / cruise /
 * laneChanges / signalZones / target / bus / overtake / replan / cancelLaneChange), so the same
 * `TrafficDriver` drives it. Lane changes are decided by the driver (passing slower cars, keeping
 * right, getting out of the way) through `changeLane`.
 */
export const HWY_LANES = [2.725, 6.25, 9.75]; // lane centres from the centreline: inner (passing), middle, outer
const STEP = 4; // metres of centreline between route points
const A_LAT = 4.2; // comfortable lateral acceleration in the corners (m/s^2)

export class HighwayGeo {
  constructor() {
    const P = highwayPath();
    const n = P.length - 1;
    const segN = [];
    for (let k = 0; k < n; k++) {
      const dx = P[k + 1][0] - P[k][0], dz = P[k + 1][1] - P[k][1], l = Math.hypot(dx, dz);
      segN.push([dz / l, -dx / l]);
    }
    const vN = [];
    for (let k = 0; k <= n; k++) {
      const a = segN[(k - 1 + n) % n], b = segN[k % n];
      let mx = a[0] + b[0], mz = a[1] + b[1];
      const ml = Math.hypot(mx, mz); mx /= ml; mz /= ml;
      const s = 1 / Math.max(0.5, mx * b[0] + mz * b[1]);
      vN.push([mx * s, mz * s]);
    }
    const U = [0];
    for (let k = 0; k < n; k++) U.push(U[k] + Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]));
    Object.assign(this, { P, n, segN, vN, U, L: U[n], r: HWY.r });
  }

  /** Segment index and fraction for centreline distance u (any real number: the loop wraps). */
  seg(u) {
    const L = this.L;
    u = ((u % L) + L) % L;
    const U = this.U;
    let lo = 0, hi = this.n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (U[mid] <= u) lo = mid; else hi = mid - 1;
    }
    return { k: lo, t: (u - U[lo]) / (U[lo + 1] - U[lo]) };
  }

  /** Point at centreline distance u and lane offset o. */
  at(u, o) {
    const { k, t } = this.seg(u);
    const { P, vN } = this;
    const ax = P[k][0] + vN[k][0] * o, az = P[k][1] + vN[k][1] * o;
    const bx = P[k + 1][0] + vN[k + 1][0] * o, bz = P[k + 1][1] + vN[k + 1][1] * o;
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, k };
  }

  /** Unit tangent (path direction) at u. */
  tangent(u) {
    const { k } = this.seg(u);
    const [nx, nz] = this.segN[k];
    return { x: -nz, z: nx };
  }

  /** Is segment k part of a rounded corner (rather than a straight side)? */
  corner(k) {
    return k % 7 !== 6;
  }

  /** Comfortable speed at u for lane offset o (the inside of the loop is at negative o). */
  speedAt(u, o, cruise) {
    const { k } = this.seg(u);
    if (!this.corner(k)) return cruise;
    return Math.min(cruise, Math.sqrt(A_LAT * (this.r + o)));
  }

  /** Nearest centreline point: { u, o (signed offset), dist (|o|) }. */
  project(x, z) {
    const { P, segN, U, n } = this;
    let best = null, bd = Infinity;
    for (let k = 0; k < n; k++) {
      const ax = P[k][0], az = P[k][1];
      const dx = P[k + 1][0] - ax, dz = P[k + 1][1] - az;
      const l2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      const px = ax + dx * t, pz = az + dz * t;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < bd) {
        bd = d2;
        const o = (x - px) * segN[k][0] + (z - pz) * segN[k][1];
        best = { u: U[k] + t * (U[k + 1] - U[k]), o, dist: Math.sqrt(d2) };
      }
    }
    return best;
  }

  /** Signed shortest difference a - b around the loop. */
  diff(a, b) {
    const L = this.L;
    let d = (a - b) % L;
    if (d > L / 2) d -= L;
    if (d < -L / 2) d += L;
    return d;
  }

  laneOffset(dir, lane) {
    return -dir * HWY_LANES[lane];
  }
}

let shared = null;
export function highwayGeo() {
  if (!shared) shared = new HighwayGeo();
  return shared;
}

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

export class HighwayRoute {
  /** @param start { dir, lane, u } */
  constructor(geo, start, cruise) {
    this.geo = geo;
    this.hwy = true;
    this.dir = start.dir;
    this.cruise = cruise;
    this.look = 130; // speed-planning look-ahead (higher speeds than in town)
    this.pts = [];
    this.laneChanges = [];
    this.signalZones = [];
    this.target = null;
    this.bus = null;
    this.lane = start.lane;
    this.u = start.u;
    this.o = geo.laneOffset(this.dir, start.lane);
    this.lc = null; // lane change being laid out: { fromO, toO, u0, len }
    this.pushAt(this.u, this.o);
  }

  pushAt(u, o) {
    const p = this.geo.at(u, o);
    const last = this.pts[this.pts.length - 1];
    const s = last ? last.s + Math.hypot(p.x - last.x, p.z - last.z) : 0;
    this.pts.push({ x: p.x, z: p.z, s, v: this.geo.speedAt(u, o, this.cruise), stop: null, seg: { axis: 'hwy', dir: this.dir, lane: this.lane }, u, o });
  }

  get endS() {
    return this.pts[this.pts.length - 1].s;
  }

  ensure(s) {
    let guard = 0;
    while (this.endS < s && guard++ < 200) {
      this.u += this.dir * STEP;
      if (this.lc) {
        const f = (this.u - this.lc.u0) * this.dir / this.lc.len;
        this.o = this.lc.fromO + (this.lc.toO - this.lc.fromO) * smooth(f);
        if (f >= 1) { this.o = this.lc.toO; this.lc = null; }
      }
      this.pushAt(this.u, this.o);
    }
  }

  trim(s, keepIndex) {
    let n = 0;
    while (n < this.pts.length - 2 && this.pts[n + 1].s < s - 15 && n < keepIndex - 2) n++;
    if (n > 0) this.pts.splice(0, n);
    if (this.signalZones.length && this.signalZones[0].to < s - 20) this.signalZones.shift();
    return n;
  }

  /** Lane we are in (or heading for) at the end of the planned route. */
  get endLane() {
    return this.lane;
  }

  /** Is a lane change being driven right now (between sNow and the end of its manoeuvre)? */
  changing(sNow) {
    const z = this.signalZones[this.signalZones.length - 1];
    return !!this.lc || (z && sNow < z.to);
  }

  /**
   * Move to `lane` starting just ahead of `sNow`, over `len` metres of road. The rest of the
   * route is re-laid from there.
   */
  changeLane(sNow, lane, len = 50) {
    if (lane < 0 || lane > 2 || lane === this.lane) return false;
    let i = this.pts.length - 1;
    while (i > 0 && this.pts[i].s > sNow + 2) i--;
    const p = this.pts[i];
    this.pts.length = i + 1;
    this.u = p.u;
    this.o = p.o;
    const toO = this.geo.laneOffset(this.dir, lane);
    const side = lane < this.lane ? 'left' : 'right'; // the median (lane 0) is on the left of travel
    this.lane = lane;
    this.lc = { fromO: this.o, toO, u0: this.u, len };
    this.signalZones = this.signalZones.filter((z) => z.from < p.s);
    this.signalZones.push({ from: p.s - 6, to: p.s + len + 3, side });
    this.laneChanges.length = 0;
    this.ensure(sNow + this.look + 40);
    return true;
  }

  cancelLaneChange() {
    this.laneChanges.length = 0;
  }

  /** Pull around a stopped obstacle: a quick move into the given lane. */
  overtake(sNow, lane = null) {
    if (lane === null) return false;
    return this.changeLane(sNow, lane, 16);
  }

  replan() {
    return false; // one road: nothing to choose
  }
}
