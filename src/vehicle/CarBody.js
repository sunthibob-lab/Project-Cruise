import * as THREE from 'three';

/**
 * Procedural car body: a smooth lofted shell defined by a few curves per design
 * (side-view top and bottom lines, a plan-view width with rounded ends, the
 * cross-section shape) plus a greenhouse (glass cabin) that grows out of the
 * body top, with real pillars, a roof and an opening for the interior.
 *
 * Coordinates: designs use the forward coordinate f (= -z, front positive) and
 * y up, in vehicle body space. Every function here returns positions in body
 * space (x right, y up, z backwards).
 *
 * Nothing here is driven per frame: geometry is built once per car.
 */

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const spow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);

/** Smooth monotone curve through [f, y] points (Fritsch-Carlson style tangents, no overshoot). */
export function curve(points) {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  const m = p.map((_, k) => {
    if (k === 0) return d[0];
    if (k === n - 1) return d[n - 2];
    return d[k - 1] * d[k] <= 0 ? 0 : 2 / (1 / d[k - 1] + 1 / d[k]);
  });
  return (f) => {
    if (f <= p[0][0]) return p[0][1];
    if (f >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (f > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0];
    const t = (f - p[i][0]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

/**
 * Cross-section knots, from the bottom centre (s = 0) round the right side to the top centre (s = 1):
 * floor, rocker underside, rocker edge, sill top, door skin, shoulder line, fender top, belt / hood edge, hood, centre.
 * A design gives each knot a half width u (of the plan width) and a height v (0 bottom .. 1 top).
 */
export const SK = [0, 0.08, 0.15, 0.24, 0.36, 0.5, 0.6, 0.72, 0.85, 1];
export const S_BELT = 0.72; // the greenhouse, hood and trunk lid start here
const SECTION = {
  u: [0, 0.8, 0.93, 0.955, 0.955, 1, 0.975, 0.885, 0.62, 0],
  v: [0, 0, 0.05, 0.16, 0.42, 0.74, 0.86, 0.955, 0.985, 1],
};
const CREASES = [2, 5, 7];
const N_TAB = 400;
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Sample a knot list to a table: smooth between creases, a sharp edge at them. */
function sectionTable(vals, creases) {
  const out = new Float64Array(N_TAB + 1);
  const cuts = [0, ...creases, SK.length - 1];
  for (let c = 0; c < cuts.length - 1; c++) {
    const i0 = cuts[c], i1 = cuts[c + 1];
    if (i1 <= i0) continue;
    const pts = [];
    for (let i = i0; i <= i1; i++) pts.push([SK[i], vals[i]]);
    const fn = pts.length === 2 ? (t) => lerp(pts[0][1], pts[1][1], (t - pts[0][0]) / (pts[1][0] - pts[0][0])) : curve(pts);
    for (let k = Math.round(SK[i0] * N_TAB); k <= Math.round(SK[i1] * N_TAB); k++) out[k] = fn(k / N_TAB);
  }
  return out;
}

/**
 * The analytic body surface of one design. A point is addressed by (g, s): the station g (a forward
 * coordinate) and the section parameter s. In the middle of the car g is simply f; toward the nose and tail
 * the surface is pushed back by `cut` (per height) and `bow` (per width), which shapes a raked, curved face.
 */
export class BodyShape {
  /**
   * @param spec design.body
   * @param wheels [{ f, y, r }] static wheel centres (front axle first)
   */
  constructor(spec, wheels) {
    this.spec = spec;
    this.front = spec.front;
    this.rear = spec.rear;
    this.top = curve(spec.top);
    this.bottom = curve(spec.bottom);
    this.planMul = spec.plan ? curve(spec.plan) : () => 1;
    this.wheels = wheels;
    this.mid = (this.front + this.rear) / 2;
    this.halfLen = (this.front - this.rear) / 2;
    const cr = spec.creases || CREASES;
    const tab = (sec) => ({ u: sectionTable(sec.u || SECTION.u, cr), v: sectionTable(sec.v || SECTION.v, cr) });
    const midSec = { u: spec.sect?.u || SECTION.u, v: spec.sect?.v || SECTION.v };
    this.tabM = tab(midSec);
    this.tabF = spec.sectF ? tab({ ...midSec, ...spec.sectF }) : this.tabM;
    this.tabR = spec.sectR ? tab({ ...midSec, ...spec.sectR }) : this.tabM;
    this.vShoulder = midSec.v[5];
    this.shoulderV = spec.shoulder ? (typeof spec.shoulder === 'number' ? () => spec.shoulder : curve(spec.shoulder)) : null;
    this.endLen = spec.endLen ?? 0.7;
    this.cutF = curve(spec.cutF || [[0, 0.08], [0.3, 0], [0.7, 0.03], [1, 0.12]]);
    this.cutR = curve(spec.cutR || [[0, 0.1], [0.4, 0.02], [0.8, 0], [1, 0.03]]);
    this.bowF = spec.bowF ?? 0.1;
    this.bowR = spec.bowR ?? 0.07;
    this.ridges = spec.ridges || [];
    this.dishes = spec.dishes || [];
    this.lastG = NaN;
  }

  /** Plan-view half width at station g (rounded nose and tail: superellipse ends). */
  planHW(f) {
    const s = this.spec;
    const t = (f - this.mid) / this.halfLen;
    const P = t > 0 ? s.noseP ?? 5 : s.tailP ?? 5;
    const a = Math.min(1, Math.abs(t));
    return s.hw * Math.pow(Math.max(0, 1 - Math.pow(a, P)), 1 / P) * this.planMul(f);
  }

  /** Station where the plan half width is `w` (a fraction of the full width), at the nose (dir 1) or tail (-1). */
  stationAtWidth(w, dir) {
    const P = dir > 0 ? this.spec.noseP ?? 5 : this.spec.tailP ?? 5;
    return this.mid + dir * this.halfLen * Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, w), P)), 1 / P);
  }

  frame(g) {
    if (g === this.lastG) return this.lastFrame;
    const yb = this.bottom(g), yt = this.top(g);
    const wF = smooth((g - (this.front - this.endLen)) / this.endLen);
    const wR = smooth((this.rear + this.endLen - g) / this.endLen);
    this.lastG = g;
    return (this.lastFrame = { g, yb, yt, HW: this.planHW(g), wF, wR, vs: this.shoulderV ? this.shoulderV(g) : this.vShoulder });
  }

  /** Section table value at s, blended toward the nose / tail section. */
  tabAt(fr, key, s) {
    const x = s * N_TAB, i = x >= N_TAB ? N_TAB - 1 : x | 0, t = x - i;
    const M = this.tabM[key];
    let r = M[i] + (M[i + 1] - M[i]) * t;
    if (fr.wF > 0 && this.tabF !== this.tabM) { const T = this.tabF[key]; r += (T[i] + (T[i + 1] - T[i]) * t - r) * fr.wF; }
    if (fr.wR > 0 && this.tabR !== this.tabM) { const T = this.tabR[key]; r += (T[i] + (T[i + 1] - T[i]) * t - r) * fr.wR; }
    return r;
  }
  heightAt(fr, s) {
    const v = this.tabAt(fr, 'v', s), m = this.vShoulder;
    if (fr.vs === m) return v;
    return v < m ? v * (fr.vs / m) : 1 - ((1 - v) * (1 - fr.vs)) / (1 - m);
  }

  /** Surface point at station g, section parameter s (right side): [x, y, f]. */
  point(g, s, fr = this.frame(g)) {
    const u = this.tabAt(fr, 'u', s), v = this.heightAt(fr, s);
    let x = fr.HW * u, y = fr.yb + (fr.yt - fr.yb) * v;
    const hw = this.spec.hw;
    const full = Math.min(1, fr.HW / (hw * 0.75)); // details fade out where the ends close up
    // Wheel-arch blisters: full width at the opening, falling away over `len`, gone at the hood line.
    const fl = this.spec.arch;
    if (fl && s > 0.1 && s < S_BELT) {
      const up = s > 0.5 ? 1 - smooth((s - 0.5) / (S_BELT - 0.5)) : 1;
      for (const w of this.wheels) {
        const R = w.r + 0.05, r = Math.hypot(g - w.f, (y - w.y) * 0.9);
        const k = 1 - (r - R) / (fl.len ?? 0.32);
        if (k > 0) x += (w.f > 0 ? fl.front : fl.rear) * smooth(k) * up * full;
      }
    }
    // Fender crowns: the tops of the fenders rise over the wheels, above the hood between them.
    const ri = this.spec.rise;
    if (ri && s > 0.52) {
      const e = (s - (ri.s ?? 0.67)) / 0.09;
      const b = Math.exp(-e * e);
      for (const w of this.wheels) {
        const d = (g - w.f) / (ri.len ?? 0.5);
        y += (w.f > 0 ? ri.front : ri.rear) * Math.exp(-d * d) * b * full;
      }
    }
    // Ridges and channels along the hood / trunk: { x, w, h, f0, f1 }.
    if (s > 0.6) {
      for (const rg of this.ridges) {
        if (g < rg.f0 - 0.15 || g > rg.f1 + 0.15) continue;
        const e = (Math.abs(x) - rg.x) / rg.w;
        y += rg.h * Math.exp(-e * e) * smooth((g - rg.f0 + 0.15) / 0.3) * smooth((rg.f1 + 0.15 - g) / 0.3) * smooth((s - 0.6) / 0.15);
      }
    }
    // Dishes pressed into the flanks: { f, y, lf, ly, d } (d < 0 bulges out).
    if (s > 0.12 && s < 0.62) {
      for (const di of this.dishes) {
        const a = (g - di.f) / di.lf, b = (y - di.y) / di.ly;
        const q = a * a + b * b;
        if (q < 6) x -= di.d * Math.exp(-q) * full;
      }
    }
    const xn = x / hw, xx = xn * xn;
    const f = g - (fr.wF > 0 ? fr.wF * (this.cutF(v) + this.bowF * xx) : 0) + (fr.wR > 0 ? fr.wR * (this.cutR(v) + this.bowR * xx) : 0);
    return [x, y, f];
  }

  /** Section parameter where the section at station g reaches height y (right half, bottom to top). */
  sAtHeight(g, y, fr = this.frame(g)) {
    const tv = (y - fr.yb) / Math.max(1e-6, fr.yt - fr.yb);
    if (tv <= 0) return 0.08;
    if (tv >= 1) return 1;
    // Heights rise along the table: find the interval, then interpolate in it.
    let lo = 0, hi = N_TAB;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.heightAt(fr, m / N_TAB) < tv) lo = m;
      else hi = m;
    }
    const a = this.heightAt(fr, lo / N_TAB), b = this.heightAt(fr, hi / N_TAB);
    return (lo + (b > a ? clamp((tv - a) / (b - a), 0, 1) : 0.5)) / N_TAB;
  }
  /** Section parameter on the upper half where the half width is |x|. */
  sAtWidth(g, x, fr = this.frame(g)) {
    let lo = 0.5, hi = 1;
    x = Math.abs(x);
    for (let k = 0; k < 18; k++) {
      const m = (lo + hi) / 2;
      if (this.point(g, m, fr)[0] > x) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }

  // Lookups by real position (they undo the nose / tail shaping). Each returns { g, s, p: [x, y, f] }.
  onSide(f, y) {
    let g = f, s = 0, p = null;
    for (let k = 0; k < 6; k++) {
      s = this.sAtHeight(g, y);
      p = this.point(g, s);
      const e = f - p[2];
      if (Math.abs(e) < 1e-4) break;
      g = clamp(g + e, this.rear, this.front);
    }
    return { g, s, p };
  }
  onTop(x, f) {
    let g = f, s = 0, p = null;
    for (let k = 0; k < 6; k++) {
      s = this.sAtWidth(g, x);
      p = this.point(g, s);
      const e = f - p[2];
      if (Math.abs(e) < 1e-4) break;
      g = clamp(g + e, this.rear, this.front);
    }
    return { g, s, p };
  }
  /** The nose (dir 1) or tail (dir -1) face at (x, y). Never further round the corner than `reach` from the tip. */
  onEnd(x, y, dir, reach = (dir > 0 ? this.spec.reachF : this.spec.reachR) ?? 0.24) {
    let ax = Math.abs(x);
    const tip = dir > 0 ? this.front : this.rear, lim = tip - dir * reach;
    const hw = this.spec.hw;
    // An outline wider than the face ends in a clean edge at the corner instead of running down the side.
    ax = Math.min(ax, this.point(lim, this.sAtHeight(lim, y))[0] * 0.992);
    let g = tip - dir * 0.05, s = 0.5, p = null;
    for (let k = 0; k < 7; k++) {
      const fr = this.frame(g);
      s = this.sAtHeight(g, y, fr);
      p = this.point(g, s, fr);
      const want = (ax * fr.HW) / Math.max(1e-6, p[0]); // the plan width that would put this height at |x|
      let ng = this.stationAtWidth(clamp(want / (hw * this.planMul(g)), 0.01, 0.9999), dir);
      if (dir > 0 ? ng < lim : ng > lim) ng = lim;
      if (Math.abs(ng - g) < 1e-9 && k > 1) break;
      g = ng;
    }
    s = this.sAtHeight(g, y);
    p = this.point(g, s);
    return { g, s, p };
  }

  /** Half width of the body at (f, y), or -1 outside the section's height. */
  halfWidthAt(f, y) {
    const { g, p } = this.onSide(f, y);
    const fr = this.frame(g);
    return y < fr.yb || y > fr.yt ? -1 : p[0];
  }
  /** Height of the upper body surface above (f, |x|). */
  topY(f, x) {
    return this.onTop(x, f).p[1];
  }
  /** f of the nose (dir +1) or tail (dir -1) surface at (x, y). */
  endF(x, y, dir) {
    return this.onEnd(x, y, dir).p[2];
  }

  /** Outward surface normal (body space, right side) at station g, parameter s, by finite differences. */
  normal(g, s) {
    const room = Math.min(this.front - g, g - this.rear);
    const e = Math.max(1e-10, Math.min(2e-3, room * 0.3)), es = 4e-3;
    const g0 = clamp(g - e, this.rear, this.front), g1 = clamp(g + e, this.rear, this.front);
    const s0 = Math.max(0.004, s - es), s1 = Math.min(1, s + es);
    const a = this.point(g0, s), b = this.point(g1, s), c = this.point(g, s0), d = this.point(g, s1);
    const tf = new THREE.Vector3(b[0] - a[0], b[1] - a[1], -(b[2] - a[2])).normalize();
    const ts = new THREE.Vector3(d[0] - c[0], d[1] - c[1], -(d[2] - c[2])).normalize();
    return tf.cross(ts).normalize();
  }

  /** Mesh stations: even spacing along the car, even spacing across the nose and tail faces, plus `extra`. */
  stations(step = 0.036, extra = [], wStep = 0.065) {
    const list = [];
    const inner = {};
    for (const dir of [1, -1]) {
      const tip = dir > 0 ? this.front : this.rear;
      list.push([tip, true]);
      let prev = tip;
      for (let w = wStep; w < 1.2; w += wStep) {
        const g = this.stationAtWidth(Math.min(w, 0.9995), dir);
        if (Math.abs(g - prev) > step || w >= 0.9995) break;
        list.push([g, false]);
        prev = g;
      }
      inner[dir] = prev;
    }
    const len = inner[1] - inner[-1], n = Math.ceil(len / step);
    for (let i = 1; i < n; i++) list.push([inner[-1] + (len * i) / n, false]);
    const ex = extra.filter((f) => f > this.rear && f < this.front);
    const out = list.filter(([g, tip]) => tip || !ex.some((f) => Math.abs(f - g) < Math.min(step * 0.4, Math.abs(g - (g > 0 ? this.front : this.rear)) * 0.4 + 1e-12))).map((x) => x[0]);
    out.push(...ex);
    return [...new Set(out)].sort((a, b) => a - b);
  }
}

/** Indexed geometry helper. */
export class GeoBuilder {
  constructor() {
    this.pos = [];
    this.idx = [];
    this.uv = [];
  }
  v(x, y, z, u = 0, w = 0) {
    this.pos.push(x, y, z);
    this.uv.push(u, w);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
  quad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d);
  }
  get empty() {
    return this.idx.length === 0;
  }
  build(computeNormals = true) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    if (computeNormals) g.computeVertexNormals();
    return compact(g);
  }
}

/** Drop unused vertices from an indexed geometry. */
export function compact(g) {
  const idx = g.index.array;
  const used = new Int32Array(g.attributes.position.count).fill(-1);
  let n = 0;
  for (const i of idx) if (used[i] < 0) used[i] = n++;
  if (n === g.attributes.position.count) return g;
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const arr = new Float32Array(n * attr.itemSize);
    for (let i = 0; i < used.length; i++) {
      if (used[i] < 0) continue;
      for (let k = 0; k < attr.itemSize; k++) arr[used[i] * attr.itemSize + k] = attr.array[i * attr.itemSize + k];
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, attr.itemSize));
  }
  out.setIndex(Array.from(idx, (i) => used[i]));
  g.dispose();
  return out;
}

/** Push every vertex out along its normal (for panels that sit on the body: bumpers, skirts, lamps). */
export function offsetGeo(g, d) {
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d);
  p.needsUpdate = true;
  return g;
}

/** Right-half section parameters: even within each knot span, tight pairs at the creases, plus `extra` cuts. */
export function ringParams(detail = 1, extra = [], creases = CREASES) {
  const per = [3, 3, 4, 7, 9, 6, 7, 7, 8];
  const s = [];
  for (let i = 0; i < SK.length - 1; i++) {
    const n = Math.max(2, Math.round(per[i] * detail));
    for (let k = 0; k < n; k++) s.push(lerp(SK[i], SK[i + 1], k / n));
  }
  s.push(1);
  for (const c of creases) s.push(SK[c] - 0.007, SK[c] + 0.007);
  const keep = s.filter((v) => !extra.some((e) => Math.abs(e - v) < 0.008 && e !== v));
  return [...new Set([...keep, ...extra])].sort((a, b) => a - b);
}

/**
 * The body skin, cut into panels.
 * opts: { gs: stations, ss: ring parameters, cabin: [c, a] opening range, arches: [{ f, y, R, xIn }],
 *         panels: [{ name, g0, g1, s0, s1, side (0 both, 1 right, -1 left), hem }] }
 * Panels are rectangles in (g, s) that must lie on station / ring lines. Each piece (and the 'body' that is
 * left) gets its own vertices, a shut gap and a folded edge, so an open or missing panel shows real metal thickness.
 * Returns { body, <panel name>: geometry }.
 */
export function buildShell(shape, opts) {
  const { gs, ss, cabin, arches, panels = [], gap = 0.0045 } = opts;
  const nS = ss.length, ringLen = 2 * (nS - 1), nG = gs.length;
  const pos = new Float64Array(nG * ringLen * 3);
  const sOf = (k) => (k < nS ? ss[k] : ss[ringLen - k]);
  gs.forEach((g, i) => {
    const fr = shape.frame(g);
    for (let k = 0; k < nS; k++) {
      const p = shape.point(g, ss[k], fr);
      const o = (i * ringLen + k) * 3;
      pos[o] = p[0]; pos[o + 1] = p[1]; pos[o + 2] = -p[2];
      if (k > 0 && k < nS - 1) {
        const q = (i * ringLen + ringLen - k) * 3;
        pos[q] = -p[0]; pos[q + 1] = p[1]; pos[q + 2] = -p[2];
      }
    }
  });
  const at = (i, k) => i * ringLen + (((k % ringLen) + ringLen) % ringLen);
  // Wheel openings: cells whose corners are all inside are dropped, the rest are pulled onto the circle.
  const inArch = new Uint8Array(nG * ringLen);
  for (let i = 0; i < inArch.length; i++) {
    const x = Math.abs(pos[i * 3]), y = pos[i * 3 + 1], f = -pos[i * 3 + 2];
    for (const a of arches) if (x > a.xIn && Math.hypot(f - a.f, y - a.y) < a.R) inArch[i] = 1;
  }
  const holeTri = (p, q, r) => inArch[p] && inArch[q] && inArch[r];
  const EPS = 1e-9;
  // Owner of each cell: -1 = no metal (cabin opening), 0 = body, n = panels[n - 1].
  const owner = new Int16Array((nG - 1) * ringLen);
  for (let i = 0; i < nG - 1; i++) {
    const gc = (gs[i] + gs[i + 1]) / 2;
    for (let k = 0; k < ringLen; k++) {
      const sc = (sOf(k) + sOf((k + 1) % ringLen)) / 2, side = k < nS - 1 ? 1 : -1;
      let o = 0;
      if (gc > cabin[0] && gc < cabin[1] && sc > S_BELT) o = -1;
      else {
        panels.forEach((p, n) => {
          if (gc > p.g0 - EPS && gc < p.g1 + EPS && sc > p.s0 - EPS && sc < p.s1 + EPS && (!p.side || p.side === side)) o = n + 1;
        });
      }
      owner[i * ringLen + k] = o;
    }
  }
  for (let i = 0; i < inArch.length; i++) {
    if (!inArch[i]) continue;
    const y = pos[i * 3 + 1], f = -pos[i * 3 + 2];
    for (const a of arches) {
      const df = f - a.f, dy = y - a.y, d = Math.hypot(df, dy);
      if (d >= a.R || Math.abs(pos[i * 3]) <= a.xIn) continue;
      let nf, ny;
      if (dy > -a.R * 0.3) {
        const k = a.R / Math.max(d, 1e-4);
        nf = a.f + df * k;
        ny = a.y + dy * k;
      } else {
        nf = a.f + Math.sign(df || 1) * Math.sqrt(Math.max(0, a.R * a.R - dy * dy));
        ny = y;
      }
      pos[i * 3 + 1] = ny;
      pos[i * 3 + 2] = -nf;
      const hw = shape.halfWidthAt(nf, ny);
      if (hw > 0) pos[i * 3] = Math.sign(pos[i * 3]) * hw;
    }
  }
  // Smooth normals of the whole skin (shared by all the pieces, so there is no shading seam at a shut line).
  const nrm = new Float64Array(pos.length);
  const P = (i, o) => pos[i * 3 + o];
  const addN = (a, b, c) => {
    const ux = P(b, 0) - P(a, 0), uy = P(b, 1) - P(a, 1), uz = P(b, 2) - P(a, 2);
    const vx = P(c, 0) - P(a, 0), vy = P(c, 1) - P(a, 1), vz = P(c, 2) - P(a, 2);
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { nrm[i * 3] += nx; nrm[i * 3 + 1] += ny; nrm[i * 3 + 2] += nz; }
  };
  const cellTris = (i, k) => {
    const a = at(i, k), b = at(i + 1, k), c = at(i + 1, k + 1), d = at(i, k + 1);
    return [[a, b, c], [a, c, d]].filter(([p, q, r]) => !holeTri(p, q, r));
  };
  for (let i = 0; i < nG - 1; i++) for (let k = 0; k < ringLen; k++) if (owner[i * ringLen + k] >= 0) for (const t of cellTris(i, k)) addN(...t);
  for (let i = 0; i < nrm.length; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]) || 1;
    nrm[i] /= l; nrm[i + 1] /= l; nrm[i + 2] /= l;
  }
  const own = (i, k) => (i < 0 || i >= nG - 1 ? -2 : owner[i * ringLen + (((k % ringLen) + ringLen) % ringLen)]);
  const out = {};
  for (let n = 0; n <= panels.length; n++) {
    const name = n ? panels[n - 1].name : 'body';
    const hem = n ? panels[n - 1].hem ?? 0.03 : 0.035, flush = n > 0 && panels[n - 1].flush;
    const flushAt = (o) => o > 0 && panels[o - 1].flush;
    const V = [], N = [], I = [], map = new Map(), shift = new Map();
    const vert = (id) => {
      if (map.has(id)) return map.get(id);
      const j = V.length / 3;
      V.push(P(id, 0), P(id, 1), P(id, 2));
      N.push(nrm[id * 3], nrm[id * 3 + 1], nrm[id * 3 + 2]);
      map.set(id, j);
      return j;
    };
    const edges = [];
    for (let i = 0; i < nG - 1; i++) {
      for (let k = 0; k < ringLen; k++) {
        if (own(i, k) !== n) continue;
        const tris = cellTris(i, k);
        if (!tris.length) continue;
        for (const t of tris) I.push(vert(t[0]), vert(t[1]), vert(t[2]));
        const a = at(i, k), b = at(i + 1, k), c = at(i + 1, k + 1), d = at(i, k + 1);
        const cen = [0, 1, 2].map((o) => (P(a, o) + P(b, o) + P(c, o) + P(d, o)) / 4);
        // Edges shared with another piece (not the ends of the car, not the cabin opening): a shut line.
        const nb = [[own(i, k - 1), a, b], [own(i + 1, k), b, c], [own(i, k + 1), c, d], [own(i - 1, k), d, a]];
        for (const [o, p, q] of nb) {
          if (o === n || o === -2 || (o === -1 && !n)) continue;
          if (flush || flushAt(o) || (inArch[p] && inArch[q])) continue;
          edges.push([p, q]);
          if (!n) continue;
          for (const id of [p, q]) {
            const s = shift.get(id) || [0, 0, 0];
            for (let m = 0; m < 3; m++) s[m] += cen[m] - P(id, m);
            shift.set(id, s);
          }
        }
      }
    }
    for (const [id, s] of shift) {
      const l = Math.hypot(...s) || 1, j = map.get(id) * 3;
      for (let m = 0; m < 3; m++) V[j + m] += (s[m] / l) * gap * 1.6;
    }
    // Folded edges: a strip from the shut line into the car.
    const hemV = new Map();
    const hv = (id, deep) => {
      const key = id * 2 + deep;
      if (hemV.has(key)) return hemV.get(key);
      const j = map.get(id) * 3, m = V.length / 3;
      const k = deep ? hem : 0;
      V.push(V[j] - N[j] * k, V[j + 1] - N[j + 1] * k, V[j + 2] - N[j + 2] * k);
      N.push(0, 0, 0);
      hemV.set(key, m);
      return m;
    };
    const hemStart = I.length;
    for (const [p, q] of edges) {
      const a = hv(p, 0), b = hv(q, 0), c = hv(q, 1), d = hv(p, 1);
      I.push(a, c, b, a, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setIndex(I);
    // Normals for the folded edges only.
    const na = g.attributes.normal.array;
    for (let t = hemStart; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
      const u = [0, 1, 2].map((m) => V[b + m] - V[a + m]), w = [0, 1, 2].map((m) => V[c + m] - V[a + m]);
      const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...x) || 1;
      for (const v of [a, b, c]) for (let m = 0; m < 3; m++) na[v + m] += x[m] / l;
    }
    for (const j of hemV.values()) {
      const l = Math.hypot(na[j * 3], na[j * 3 + 1], na[j * 3 + 2]) || 1;
      for (let m = 0; m < 3; m++) na[j * 3 + m] /= l;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((V.length / 3) * 2), 2));
    if (!I.length) continue;
    // The skin and its folded edges are separate pieces (the edges are dark, so shut lines read as gaps).
    const skin = g.clone();
    skin.setIndex(I.slice(0, hemStart));
    out[name] = compact(skin);
    if (I.length > hemStart) {
      g.setIndex(I.slice(hemStart));
      out[`${name}#edge`] = compact(g);
    }
  }
  return out;
}

/** A copy of a panel's outer skin pushed in by d and facing inward (door cards, hood undersides). */
export function innerSkin(geo, d) {
  const n0 = geo.index.count;
  const src = geo.index.array, idx = [];
  for (let i = 0; i < n0; i += 3) idx.push(src[i], src[i + 2], src[i + 1]);
  const g = new THREE.BufferGeometry();
  const p = geo.attributes.position, n = geo.attributes.normal;
  const V = new Float32Array(p.count * 3), N = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    V[i * 3] = p.getX(i) - n.getX(i) * d; V[i * 3 + 1] = p.getY(i) - n.getY(i) * d; V[i * 3 + 2] = p.getZ(i) - n.getZ(i) * d;
    N[i * 3] = -n.getX(i); N[i * 3 + 1] = -n.getY(i); N[i * 3 + 2] = -n.getZ(i);
  }
  g.setAttribute('position', new THREE.BufferAttribute(V, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  g.setIndex(idx);
  return compact(g);
}

/**
 * Part of the body surface as an open panel (sills, cladding): f in [f0, f1], heights in [y0, y1], on one side.
 */
export function buildSubPanel(shape, { f0, f1, y0, y1, side = 1, nF = 14, nS = 12, offset = 0.006 }) {
  const B = new GeoBuilder();
  const rows = [];
  for (let i = 0; i <= nF; i++) {
    const f = lerp(f0, f1, i / nF);
    const fr = shape.frame(f);
    const ya = Math.max(y0, fr.yb + 0.002), yb = Math.min(y1, fr.yt);
    const row = [];
    // start under the car, so the panel wraps round the rocker
    if (y0 < fr.yb) { const p = shape.point(f, 0.08); row.push(B.v(side * p[0], p[1], -p[2])); }
    else { const p = shape.onSide(f, ya).p; row.push(B.v(side * (p[0] - 0.03), p[1], -p[2])); }
    for (let k = 0; k <= nS; k++) { const p = shape.onSide(f, lerp(ya, yb, k / nS)).p; row.push(B.v(side * p[0], p[1], -p[2])); }
    { const p = shape.onSide(f, yb).p; row.push(B.v(side * (p[0] - 0.02), p[1] + 0.003, -p[2])); }
    rows.push(row);
  }
  for (let i = 0; i < nF; i++) {
    for (let k = 0; k < rows[i].length - 1; k++) {
      const a = rows[i][k], b = rows[i + 1][k], c = rows[i + 1][k + 1], d = rows[i][k + 1];
      if (side === -1) B.quad(a, d, c, b);
      else B.quad(a, b, c, d);
    }
  }
  const g = B.build();
  return offset ? offsetGeo(g, offset) : g;
}

/** Moulding round a wheel opening: a rolled lip on the body side. width / out in metres. */
export function archLip(shape, a, side, { width = 0.022, out = 0.008, from = -0.32, to = Math.PI + 0.32, n = 44 } = {}) {
  const B = new GeoBuilder();
  const rows = [];
  for (let i = 0; i <= n; i++) {
    const t = lerp(from, to, i / n), c = Math.cos(t), sn = Math.sin(t);
    const row = [];
    for (const [r, o] of [[a.R - 0.002, -0.06], [a.R - 0.002, out * 0.4], [a.R + width * 0.2, out], [a.R + width * 0.75, out], [a.R + width, 0.0005]]) {
      const f = a.f + c * r, y = a.y + sn * r;
      const hw = shape.onSide(f, Math.max(y, shape.bottom(f) + 0.005)).p[0];
      row.push(B.v(side * (hw + o), y, -f));
    }
    rows.push(row);
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    const p = rows[i][k], q = rows[i + 1][k], r = rows[i + 1][k + 1], s = rows[i][k + 1];
    if (side > 0) B.quad(p, s, r, q);
    else B.quad(p, q, r, s);
  }
  return B.build();
}

/**
 * A lined well under a lid (engine bay, boot, load bed): follows the opening's edge (s = belt) between two
 * stations, steps in to the inner width and drops to floorY.
 */
export function buildWell(shape, { g0, g1, floorY, xIn, lip = 0.06, n = 12, s = S_BELT }) {
  const B = new GeoBuilder();
  const rows = [];
  for (let i = 0; i <= n; i++) {
    const g = lerp(g0, g1, i / n), p = shape.point(g, s);
    const xi = Math.min(xIn, p[0] - 0.05);
    const prof = [[p[0] + 0.004, p[1] - 0.012], [p[0] - 0.025, p[1] - lip], [xi, p[1] - lip - 0.015], [xi - 0.02, p[1] - lip - 0.05], [xi - 0.03, floorY], [0, floorY]];
    const all = [...prof, ...prof.slice(0, -1).reverse().map(([x, y]) => [-x, y])];
    rows.push(all.map(([x, y]) => [x, y, -p[2]]));
  }
  // Flat-shaded folds: every strip has its own vertices.
  for (let i = 0; i < n; i++) for (let k = 0; k < rows[0].length - 1; k++) {
    const q = [rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]].map((v) => B.v(...v));
    B.quad(...q);
  }
  for (const [row, flip] of [[rows[0], true], [rows[n], false]]) {
    const ids = row.map((v) => B.v(...v)), m = ids.length - 1;
    for (let k = 0; k < m / 2 - 1; k++) {
      const a = ids[k], b = ids[k + 1], c = ids[m - k - 1], d = ids[m - k];
      if (flip) B.quad(a, d, c, b);
      else B.quad(a, b, c, d);
    }
  }
  return B.build();
}

/**
 * The greenhouse: glass, pillars and roof grown out of the body opening.
 * spec (design.cabin): { a, rf, rr, c, roof (y or [[f,y]]), roofHW, crownDrop, crownExp, aCurve, cCurve,
 *   bPillars: [f], bWidth, aWidth, cWidth, sideGlassEnd, pillars: 'paint'|'trim' }
 * doors: [{ g0, g1 }] spans whose side glass is its own pane (it leaves with the door).
 * gate: the tail glass and its frame are one liftgate piece.
 * Returns { paint, trim, liner, roofglass, gatePaint, gateTrim, belts: [{ side, door, geo }],
 *   panes: [{ name, side, door, geo }], windshield: { center, quat, w, h }, section(f) }
 */
export function buildGreenhouse(shape, spec, fsAll, sOpen, { doors = [], gate = false, detail = 1 } = {}) {
  const fs = fsAll.filter((f) => f >= spec.c - 1e-6 && f <= spec.a + 1e-6);
  const roofY = typeof spec.roof === 'number' ? () => spec.roof : curve(spec.roof);
  const roofHW = typeof spec.roofHW === 'number' ? () => spec.roofHW : curve(spec.roofHW);
  const crownDrop = spec.crownDrop ?? 0.05;
  const nR = spec.crownExp ?? 2.4;
  // Height factor: 0 at the windshield base and the rear glass base, 1 on the roof.
  const h = (f) => {
    if (f >= spec.rf) return 1 - Math.pow(clamp((f - spec.rf) / (spec.a - spec.rf), 0, 1), spec.aCurve ?? 1.2);
    if (f <= spec.rr) return 1 - Math.pow(clamp((spec.rr - f) / (spec.rr - spec.c), 0, 1), spec.cCurve ?? 1.3);
    return 1;
  };
  const vS = 0.42; // side portion: v in [0, vS]; crown: [vS, 1]
  const belt = 0.03, rail = 0.03, frit = 0.045;
  const knots = [0, belt, vS - rail, vS, vS + rail, vS + rail + frit, 1], per = [1, 9, 2, 2, 2, 12];
  const vList = [];
  knots.slice(0, -1).forEach((k0, i) => { const n = Math.max(1, Math.round(per[i] * detail)); for (let j = 0; j < n; j++) vList.push(lerp(k0, knots[i + 1], j / n)); });
  vList.push(1);
  const bulge = spec.sideCurve ?? 0.018; // side glass is slightly curved
  const sectionCache = new Map();
  const section = (f) => {
    if (sectionCache.has(f)) return sectionCache.get(f);
    const fr = shape.frame(f);
    const hf = h(f);
    const base = shape.point(f, sOpen, fr);
    const xeF = roofHW(f), yeF = roofY(f) - crownDrop;
    const edge = [lerp(base[0], xeF, hf), lerp(base[1], yeF, hf), lerp(base[2], f, hf)];
    const pts = vList.map((v) => {
      if (v <= vS) {
        const t = v / vS;
        return [lerp(base[0], edge[0], t) + bulge * hf * Math.sin(Math.PI * t), lerp(base[1], edge[1], t), lerp(base[2], edge[2], t)];
      }
      const t = (v - vS) / (1 - vS);
      const bodyArc = shape.point(f, lerp(sOpen, 1, t), fr);
      const phi = t * Math.PI / 2;
      const roofPt = [xeF * Math.pow(Math.cos(phi), 2 / nR), yeF + (roofY(f) - yeF) * Math.pow(Math.sin(phi), 2 / nR)];
      return [lerp(bodyArc[0], roofPt[0], hf), lerp(bodyArc[1], roofPt[1], hf), lerp(bodyArc[2], f, hf)];
    });
    const out = { pts, hf, base, edge };
    sectionCache.set(f, out);
    return out;
  };
  // Classify each quad by its centre (f, v).
  const pillarMat = spec.pillars || 'paint';
  const roofMat = spec.roofMat || 'paint';
  const bW = spec.bWidth ?? 0.07;
  const cWidthV = (spec.cWidth ?? 0.12) / 0.75 * (1 - vS); // approximate v units across the crown
  const sideEnd = spec.sideGlassEnd ?? spec.c + 0.3;
  const sideStart = spec.sideGlassStart ?? spec.a - 0.02;
  const doorAt = (f) => doors.findIndex((d) => f > d.g0 - 1e-6 && f < d.g1 + 1e-6);
  const cuts = [...(spec.bPillars || []), ...doors.flatMap((d) => [d.g0, d.g1])];
  const paneAt = (f) => cuts.filter((c) => c > f).length;
  const kind = (f, v, sd) => {
    if (v < belt) { const d = doorAt(f); return d >= 0 ? `belt|${sd}|${d}` : 'trim'; }
    if (v < vS - rail) {
      if (f < sideEnd || f > sideStart) return spec.quarter || (pillarMat === 'trim' ? 'trim' : 'paint');
      for (const fb of spec.bPillars || []) if (Math.abs(f - fb) < bW / 2) return 'trim';
      return `pane|window|${sd}|${doorAt(f)}|${paneAt(f)}`;
    }
    if (f > spec.rf) { // windshield, with a black border
      if (v < vS + rail) return pillarMat;
      return v < vS + rail + frit || f > spec.a - 0.05 || f < spec.rf + 0.035 ? 'trim' : 'pane|windshield|0|-1|0';
    }
    if (f < spec.rr) {
      if (gate && v > vS) {
        if (v < vS + rail || f < spec.c + 0.02) return 'gatePaint';
        return v < vS + rail + frit || f > spec.rr - 0.035 ? 'gateTrim' : 'pane|rearWindow|0|-1|0';
      }
      if (v < vS + rail + cWidthV || spec.rearGlass === false) return v < vS + rail ? pillarMat : spec.tailMat || 'paint';
      return v < vS + rail + cWidthV + frit || f < spec.c + 0.04 || f > spec.rr - 0.035 ? 'trim' : 'pane|rearWindow|0|-1|0';
    }
    if (v < vS + rail) return pillarMat;
    return spec.glassRoof && v > vS + 0.12 ? 'roofglass' : roofMat;
  };
  const groups = {};
  const G = (k) => (groups[k] ||= new GeoBuilder());
  const nV = vList.length;
  // Each piece gets its own copy of the vertices it uses (smooth normals inside each panel).
  const vmap = new Map();
  const vert = (g, side, i, k) => {
    const key = `${g}#${side}|${i}|${k}`;
    if (vmap.has(key)) return vmap.get(key);
    const p = section(fs[i]).pts[k];
    const id = G(g).v(side * p[0], p[1], -p[2], k / (nV - 1), (fs[i] - spec.c) / (spec.a - spec.c));
    vmap.set(key, id);
    return id;
  };
  for (let i = 0; i < fs.length - 1; i++) {
    for (let k = 0; k < nV - 1; k++) {
      const fc = (fs[i] + fs[i + 1]) / 2, vc = (vList[k] + vList[k + 1]) / 2;
      for (const side of [1, -1]) {
        const g = kind(fc, vc, side);
        const centre = k === nV - 2 && !g.startsWith('pane|window|'); // both halves share the middle line
        const a = vert(g, side, i, k), b = vert(g, side, i + 1, k);
        const c = vert(g, centre ? 1 : side, i + 1, k + 1), d = vert(g, centre ? 1 : side, i, k + 1);
        if (side > 0) G(g).quad(a, b, c, d);
        else G(g).quad(a, d, c, b);
        if (!g.startsWith('pane') && !g.startsWith('belt') && !g.startsWith('gate')) {
          // inside skin (headliner / pillar trim) seen from the cockpit
          const la = vert('liner', side, i, k), lb = vert('liner', side, i + 1, k), lc = vert('liner', side, i + 1, k + 1), ld = vert('liner', side, i, k + 1);
          if (side > 0) G('liner').quad(la, ld, lc, lb);
          else G('liner').quad(la, lb, lc, ld);
        }
      }
    }
  }
  const out = {};
  out.panes = [];
  out.belts = [];
  for (const [k, g] of Object.entries(groups)) {
    if (g.empty) continue;
    const [type, x, y, z] = k.split('|');
    if (type === 'pane') out.panes.push({ name: x === 'window' ? (+y < 0 ? 'windowL' : 'windowR') : x, side: +y, door: +z, geo: g.build() });
    else if (type === 'belt') out.belts.push({ side: +x, door: +y, geo: g.build() });
    else out[k] = g.build();
  }
  if (out.liner) offsetGeo(out.liner, 0.015); // normals face into the cabin: move the lining inwards
  // Windshield plane for the crack overlay.
  const fm = (spec.a + spec.rf) / 2;
  const sm = section(nearest(fs, fm));
  const top = section(nearest(fs, spec.rf + 0.03)), bot = section(nearest(fs, spec.a - 0.06));
  const pT = new THREE.Vector3(0, top.pts[nV - 1][1], -nearest(fs, spec.rf + 0.03));
  const pB = new THREE.Vector3(0, bot.pts[nV - 1][1], -nearest(fs, spec.a - 0.06));
  const dir = pT.clone().sub(pB);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const normal = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
  out.windshield = { center: pT.clone().add(pB).multiplyScalar(0.5).addScaledVector(normal, 0.012), quat, w: sm.edge[0] * 2 - 0.12, h: dir.length() * 0.9 };
  out.section = section;
  out.vS = vS;
  out.roofY = roofY;
  out.roofHW = roofHW;
  out.h = h;
  out.fs = fs;
  return out;
}

function nearest(list, f) {
  let best = list[0];
  for (const x of list) if (Math.abs(x - f) < Math.abs(best - f)) best = x;
  return best;
}

/**
 * A flat outline (in a local 2D plane) turned into a panel that sits on a body surface.
 * project(u, v) -> [x, y, z] body-space point on the surface (already offset outward).
 */
export function surfacePatch(outline, project, { seg = 0.035, holes = [] } = {}) {
  const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(u, v)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([u, v]) => new THREE.Vector2(u, v))));
  const g0 = new THREE.ShapeGeometry(shape, 6);
  const src = g0.attributes.position, idx = g0.index.array;
  // Vertices are shared: each point is projected onto the body once, and a split edge gives both of its
  // triangles the same new vertex.
  const uv = [], q = [];
  const add = (u, v) => { uv.push(u, v); q.push(project(u, v)); return q.length - 1; };
  for (let i = 0; i < src.count; i++) add(src.getX(i), src.getY(i));
  const mids = new Map();
  const mid = (a, b) => {
    const key = a < b ? a * 1048576 + b : b * 1048576 + a;
    let m = mids.get(key);
    if (m === undefined) mids.set(key, (m = add((uv[a * 2] + uv[b * 2]) / 2, (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2)));
    return m;
  };
  // Split the longest edge (measured on the real surface) until none is longer than `seg`.
  const len = (a, b) => { const p = q[a], r = q[b], x = p[0] - r[0], y = p[1] - r[1], z = p[2] - r[2]; return x * x + y * y + z * z; };
  let tris = Array.from(idx);
  const max2 = seg * seg;
  for (let pass = 0; pass < 9; pass++) {
    const next = [];
    let split = false;
    for (let i = 0; i < tris.length; i += 3) {
      let a = tris[i], b = tris[i + 1], c = tris[i + 2];
      const ab = len(a, b), bc = len(b, c), ca = len(c, a);
      if (Math.max(ab, bc, ca) <= max2) { next.push(a, b, c); continue; }
      split = true;
      if (bc > ab && bc >= ca) [a, b, c] = [b, c, a];
      else if (ca > ab && ca > bc) [a, b, c] = [c, a, b];
      const m = mid(a, b);
      next.push(a, m, c, m, b, c);
    }
    tris = next;
    if (!split) break;
  }
  // Face the panel outwards (the projection decides which way the outline's winding ends up).
  let dot = 0;
  for (let i = 0; i < tris.length; i += 3) {
    const a = q[tris[i]], b = q[tris[i + 1]], c = q[tris[i + 2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    dot += (uy * vz - uz * vy) * (a[3] ?? 0) + (uz * vx - ux * vz) * (a[4] ?? 0) + (ux * vy - uy * vx) * (a[5] ?? 0);
  }
  if (dot < 0) for (let i = 0; i < tris.length; i += 3) { const t = tris[i + 1]; tris[i + 1] = tris[i + 2]; tris[i + 2] = t; }
  g0.dispose();
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(q.length * 3);
  q.forEach((p, i) => { pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2]; });
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(tris);
  g.computeVertexNormals();
  return g;
}

/** Thin ribbon along a polyline of body-space points (shut lines, trim strips). up = approximate surface normal. */
export function ribbon(points, width, up) {
  const B = new GeoBuilder();
  const n = up.clone().normalize();
  let prev = null;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[Math.min(points.length - 1, i + 1)], o = points[Math.max(0, i - 1)];
    const t = q.clone().sub(o).normalize();
    const side = t.clone().cross(n).normalize().multiplyScalar(width / 2);
    const a = B.v(p.x - side.x, p.y - side.y, p.z - side.z);
    const b = B.v(p.x + side.x, p.y + side.y, p.z + side.z);
    if (prev) B.quad(prev[0], a, b, prev[1]);
    prev = [a, b];
  }
  return B.build();
}

/** Mirror a geometry across x = 0 (fixing the winding). */
export function mirrorX(geo) {
  const g = geo.clone();
  g.scale(-1, 1, 1);
  if (g.index) {
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) {
      const t = idx[i + 1];
      idx[i + 1] = idx[i + 2];
      idx[i + 2] = t;
    }
    g.index.needsUpdate = true;
  } else {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      for (const name of Object.keys(g.attributes)) {
        const a = g.attributes[name];
        for (let k = 0; k < a.itemSize; k++) {
          const t = a.array[(i + 1) * a.itemSize + k];
          a.array[(i + 1) * a.itemSize + k] = a.array[(i + 2) * a.itemSize + k];
          a.array[(i + 2) * a.itemSize + k] = t;
        }
      }
    }
  }
  g.computeVertexNormals();
  return g;
}

// Outline helpers for the designs (2D, metres).
export const circle = (x, y, r, n = 18, ry = r) => Array.from({ length: n }, (_, k) => [x + Math.cos((k / n) * Math.PI * 2) * r, y + Math.sin((k / n) * Math.PI * 2) * ry]);
export const rrect = (x0, y0, x1, y1, r = 0.02, n = 4) => {
  const out = [];
  const c = [[x1 - r, y0 + r, -Math.PI / 2], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, Math.PI / 2], [x0 + r, y0 + r, Math.PI]];
  for (const [cx, cy, a0] of c) for (let k = 0; k <= n; k++) {
    const a = a0 + (k / n) * (Math.PI / 2);
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
};


/**
 * Join identical vertices (same place, normal and texture coordinate) so each is stored and drawn once. Same
 * result as three's mergeVertices, but with a typed hash table: fast enough for a whole car at load time.
 */
export function weld(geo) {
  const pos = geo.attributes.position, nrm = geo.attributes.normal, uv = geo.attributes.uv, n = pos.count;
  const idx = geo.index ? geo.index.array : null;
  let cap = 16;
  while (cap < n * 2) cap *= 2;
  const table = new Int32Array(cap).fill(-1), remap = new Uint32Array(n), keep = [];
  const P = pos.array, N = nrm?.array, U = uv?.array;
  const q = (v, k) => Math.round(v * k) | 0;
  const same = (a, b) => {
    for (let k = 0; k < 3; k++) if (q(P[a * 3 + k], 1e5) !== q(P[b * 3 + k], 1e5) || (N && q(N[a * 3 + k], 200) !== q(N[b * 3 + k], 200))) return false;
    return !U || (q(U[a * 2], 1e4) === q(U[b * 2], 1e4) && q(U[a * 2 + 1], 1e4) === q(U[b * 2 + 1], 1e4));
  };
  for (let i = 0; i < n; i++) {
    let h = Math.imul(q(P[i * 3], 1e5), 73856093) ^ Math.imul(q(P[i * 3 + 1], 1e5), 19349663) ^ Math.imul(q(P[i * 3 + 2], 1e5), 83492791);
    if (N) h ^= Math.imul(q(N[i * 3], 200), 2654435) ^ Math.imul(q(N[i * 3 + 1], 200), 40503) ^ Math.imul(q(N[i * 3 + 2], 200), 7919);
    h = (h ^ (h >>> 15)) & (cap - 1);
    while (table[h] >= 0 && !same(keep[table[h]], i)) h = (h + 1) & (cap - 1);
    if (table[h] < 0) { table[h] = keep.length; keep.push(i); }
    remap[i] = table[h];
  }
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(geo.attributes)) {
    const arr = new a.array.constructor(keep.length * a.itemSize);
    for (let i = 0; i < keep.length; i++) for (let k = 0; k < a.itemSize; k++) arr[i * a.itemSize + k] = a.array[keep[i] * a.itemSize + k];
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
  }
  const m = idx ? idx.length : n, I = [];
  for (let i = 0; i < m; i += 3) {
    const a = remap[idx ? idx[i] : i], b = remap[idx ? idx[i + 1] : i + 1], c = remap[idx ? idx[i + 2] : i + 2];
    if (a !== b && b !== c && a !== c) I.push(a, b, c);
  }
  out.setIndex(I);
  return out;
}
