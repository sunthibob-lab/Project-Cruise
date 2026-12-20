import { lineAt } from '../world/Layout.js';

const G = 9.81;

/**
 * A racing line: a smooth path built from corner points (road junctions, or highway points), resampled
 * every `step` metres, with a speed profile from its curvature. Used by the events (checkpoints, progress,
 * resets) and by the AI racers (steering target and braking points).
 *
 * Corners are rounded with circular arcs. Right-hand turns get a tighter radius than left-hand turns,
 * because the line keeps to the right-hand carriageway: a wide right turn would cut over the kerb.
 *
 * Headings: h = (hx, hz) unit vector along the path; right of the path = (-hz, hx) (right-hand traffic).
 */
export class Track {
  /**
   * corners: [{ x, z }] polyline (closed: the last point joins the first; put the start mid-straight)
   * opts: closed, offset (m to the right of the given points, keeps to a carriageway), rRight, rLeft,
   *       step, mu (grip for the speed profile), brake (m/s² for braking points), vcap (m/s),
   *       laneLeft / laneRight (room either side of the line for passing)
   */
  constructor(corners, opts = {}) {
    this.closed = !!opts.closed;
    this.step = opts.step ?? 2;
    // How far either side of the line the racers may move to pass (the line keeps right, near the kerb).
    this.laneLeft = opts.laneLeft ?? 2.5;
    this.laneRight = opts.laneRight ?? 1.6;
    const off = opts.offset ?? 0;
    const pts = offsetPolyline(corners, off, this.closed);
    const dense = filletPolyline(pts, this.closed, opts.rRight ?? 9, opts.rLeft ?? 20);
    this.pts = resample(dense, this.step, this.closed);
    const last = this.pts[this.pts.length - 1];
    this.length = this.closed ? last.s + Math.hypot(this.pts[0].x - last.x, this.pts[0].z - last.z) : last.s;
    this.speedProfile(opts.mu ?? 0.95, opts.brake ?? 6.5, opts.vcap ?? 70);
  }

  speedProfile(mu, brake, vcap) {
    const P = this.pts, n = P.length;
    // Curvature from the heading change over a few points either side (smooths the sampling).
    const span = 3;
    for (let i = 0; i < n; i++) {
      const a = this.at(i - span), b = this.at(i + span);
      let d = Math.atan2(b.hz, b.hx) - Math.atan2(a.hz, a.hx);
      d = Math.atan2(Math.sin(d), Math.cos(d));
      P[i].k = Math.abs(d) / (2 * span * this.step);
      P[i].turn = Math.sign(d); // + = turning right
      P[i].v = Math.min(vcap, Math.sqrt((mu * G) / Math.max(P[i].k, 1e-5)));
    }
    // Braking points: no point may be faster than what can brake down to the slower points ahead.
    for (let pass = 0; pass < (this.closed ? 2 : 1); pass++) {
      for (let i = n - 2 + (this.closed ? 1 : 0); i >= 0; i--) {
        const next = P[(i + 1) % n];
        P[i].v = Math.min(P[i].v, Math.sqrt(next.v * next.v + 2 * brake * this.step));
      }
    }
  }

  /** Point by index (wraps on a closed track, clamps on an open one). */
  at(i) {
    const n = this.pts.length;
    if (this.closed) return this.pts[((i % n) + n) % n];
    return this.pts[Math.max(0, Math.min(n - 1, i))];
  }

  /** Wrap / clamp a distance along the track. */
  wrap(s) {
    if (this.closed) return ((s % this.length) + this.length) % this.length;
    return Math.max(0, Math.min(this.length, s));
  }

  /** Interpolated point at distance s: { x, z, hx, hz, v, k, i }. */
  pointAt(s) {
    s = this.wrap(s);
    const f = s / this.step;
    const i = Math.floor(f), t = f - i;
    const a = this.at(i), b = this.closed ? this.at(i + 1) : this.at(Math.min(i + 1, this.pts.length - 1));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, hx: a.hx, hz: a.hz, v: a.v + (b.v - a.v) * t, k: a.k, i };
  }

  /** Lowest profile speed over the next `dist` metres from s. */
  minSpeedAhead(s, dist) {
    let v = Infinity;
    const i0 = Math.floor(this.wrap(s) / this.step), n = Math.ceil(dist / this.step);
    for (let k = 0; k <= n; k++) v = Math.min(v, this.at(i0 + k).v);
    return v;
  }

  /** Highest curvature over the next `dist` metres from s. */
  maxCurvatureAhead(s, dist) {
    let k = 0;
    const i0 = Math.floor(this.wrap(s) / this.step), n = Math.ceil(dist / this.step);
    for (let j = 0; j <= n; j++) k = Math.max(k, this.at(i0 + j).k);
    return k;
  }

  /**
   * Nearest point to (x, z). With a hint index, searches only a window around it (fast, and never jumps to
   * another part of the track that passes nearby). Returns { s, i, lat (+ right of the line), dist }.
   */
  project(x, z, hint = -1, window = 40) {
    const n = this.pts.length;
    let best = -1, bd = Infinity;
    const from = hint < 0 ? 0 : hint - window, to = hint < 0 ? n - 1 : hint + window;
    for (let k = from; k <= to; k++) {
      if (!this.closed && (k < 0 || k >= n)) continue;
      const p = this.at(k);
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
    const i = this.closed ? ((best % n) + n) % n : best;
    const p = this.pts[i];
    const dx = x - p.x, dz = z - p.z;
    const along = dx * p.hx + dz * p.hz;
    const lat = dx * -p.hz + dz * p.hx;
    return { s: this.wrap(p.s + Math.max(-this.step, Math.min(this.step, along))), i, lat, dist: Math.hypot(dx, dz) };
  }

  /**
   * Gates spread along the track, about `every` metres apart (at least `min`). On a closed track the last
   * gate is the start / finish line (s = 0, crossed at the end of each lap); on an open track it is the end.
   */
  checkpoints(every = 160, min = 3, width = 9) {
    const count = Math.max(min, Math.round(this.length / every));
    const out = [];
    for (let k = 1; k <= count; k++) {
      let s = this.closed ? (k === count ? 0 : (k * this.length) / count) : (k * this.length) / count;
      // Not in a corner: move to the nearest point with a straight 12 m either side (a gate across a bend
      // would stand skewed over the kerb).
      if (k < count) s = this.nearestStraight(s);
      const p = this.pointAt(this.closed ? s : Math.min(s, this.length - 0.01));
      out.push({ s: k === count && this.closed ? this.length : s, x: p.x, z: p.z, hx: p.hx, hz: p.hz, w: width });
    }
    return out;
  }

  /** The nearest distance to s (searching up to 70 m ahead, then 40 m back) where the line runs straight. */
  nearestStraight(s) {
    const straight = (q) => this.maxCurvatureAhead(q - 12, 24) < 0.004;
    if (straight(s)) return s;
    for (let d = 2; d <= 70; d += 2) {
      if (straight(s + d) && (this.closed || s + d < this.length - 10)) return s + d;
      if (d <= 40 && straight(s - d) && s - d > 10) return s - d;
    }
    return s;
  }

  /** Time to drive the whole track at the profile speeds (times `pace`), from a standing start. */
  idealTime(pace = 1, accel = 4, vcap = Infinity) {
    let t = 0, v = 0;
    const n = this.pts.length - (this.closed ? 0 : 1);
    for (let i = 0; i < n; i++) {
      const target = Math.min(this.pts[i].v * pace, vcap);
      v = Math.min(target, Math.sqrt(v * v + 2 * accel * this.step));
      t += this.step / Math.max(v, 1);
    }
    return t;
  }
}

/** Offset a polyline sideways (miter joins). + = to the right of the direction of travel. */
function offsetPolyline(pts, off, closed) {
  if (!off) return pts.map((p) => ({ x: p.x, z: p.z }));
  const n = pts.length;
  const seg = (i) => {
    const a = pts[(i + n) % n], b = pts[(i + 1 + n) % n];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const hx = (b.x - a.x) / l, hz = (b.z - a.z) / l;
    return { x: -hz, z: hx }; // right normal
  };
  return pts.map((p, i) => {
    let nIn, nOut;
    if (!closed && i === 0) nIn = nOut = seg(0);
    else if (!closed && i === n - 1) nIn = nOut = seg(n - 2);
    else { nIn = seg(i - 1); nOut = seg(i); }
    const d = 1 + nIn.x * nOut.x + nIn.z * nOut.z;
    return { x: p.x + (off * (nIn.x + nOut.x)) / d, z: p.z + (off * (nIn.z + nOut.z)) / d };
  });
}

/** Round each corner with an arc (radius by turn direction, clipped to half of each segment). */
function filletPolyline(pts, closed, rRight, rLeft) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (!closed && (i === 0 || i === n - 1)) { out.push({ x: p.x, z: p.z }); continue; }
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const l1 = Math.hypot(p.x - a.x, p.z - a.z), l2 = Math.hypot(b.x - p.x, b.z - p.z);
    const ax = (p.x - a.x) / l1, az = (p.z - a.z) / l1, bx = (b.x - p.x) / l2, bz = (b.z - p.z) / l2;
    const cross = ax * bz - az * bx;
    const theta = Math.acos(Math.max(-1, Math.min(1, ax * bx + az * bz)));
    if (theta < 0.02) { out.push({ x: p.x, z: p.z }); continue; }
    const sgn = Math.sign(cross); // + = right turn
    let r = sgn > 0 ? rRight : rLeft;
    let d = r * Math.tan(theta / 2);
    const dmax = Math.min(l1, l2) * 0.5;
    if (d > dmax) { d = dmax; r = d / Math.tan(theta / 2); }
    const sx = p.x - ax * d, sz = p.z - az * d;
    const cx = sx + sgn * -az * r, cz = sz + sgn * ax * r;
    const phi0 = Math.atan2(sz - cz, sx - cx);
    const segs = Math.max(4, Math.ceil((theta * r) / 1.5));
    for (let k = 0; k <= segs; k++) {
      const phi = phi0 + sgn * theta * (k / segs);
      out.push({ x: cx + Math.cos(phi) * r, z: cz + Math.sin(phi) * r });
    }
  }
  return out;
}

/** Points every `step` metres along a polyline, with headings and distances. */
function resample(pts, step, closed) {
  const src = closed ? [...pts, pts[0]] : pts;
  const out = [];
  let s = 0, carry = 0;
  for (let i = 0; i < src.length - 1; i++) {
    const a = src[i], b = src[i + 1];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    if (l < 1e-6) continue;
    const hx = (b.x - a.x) / l, hz = (b.z - a.z) / l;
    let t = carry;
    while (t < l) {
      out.push({ x: a.x + hx * t, z: a.z + hz * t, hx, hz, s: 0 });
      t += step;
    }
    carry = t - l;
    s += l;
  }
  // Exact distances: index * step (points are evenly spaced along the curve).
  out.forEach((p, i) => (p.s = i * step));
  if (!closed) {
    const e = src[src.length - 1], last = out[out.length - 1];
    const rest = Math.hypot(e.x - last.x, e.z - last.z);
    if (rest > step * 0.3) out.push({ x: e.x, z: e.z, hx: last.hx, hz: last.hz, s: last.s + rest });
  }
  // Smooth headings from neighbours (the arcs are polylines).
  for (let i = 0; i < out.length; i++) {
    const a = closed ? out[(i - 1 + out.length) % out.length] : out[Math.max(0, i - 1)];
    const b = closed ? out[(i + 1) % out.length] : out[Math.min(out.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    out[i].hx = (b.x - a.x) / l;
    out[i].hz = (b.z - a.z) / l;
  }
  return out;
}

/** Junction (road line i, line j) to world point. Fractions are allowed (e.g. 3.5 = mid-block). */
export const J = (i, j) => ({ x: lineAt(0) + i * (lineAt(1) - lineAt(0)), z: lineAt(0) + j * (lineAt(1) - lineAt(0)) });
