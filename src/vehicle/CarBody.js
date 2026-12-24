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

/** The analytic body surface of one design. */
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
    this.shoulder = typeof spec.shoulder === 'number' ? () => spec.shoulder : curve(spec.shoulder);
    this.planMul = spec.plan ? curve(spec.plan) : () => 1;
    this.nU = spec.crownExp ?? 2.6;
    this.nL = spec.lowerExp ?? 5;
    this.tumble = spec.tumble ?? 0.1;
    this.tuck = spec.tuck ?? 0.06;
    this.wheels = wheels;
    this.mid = (this.front + this.rear) / 2;
    this.halfLen = (this.front - this.rear) / 2;
  }

  /** Plan-view half width at f (rounded nose and tail: superellipse ends). */
  planHW(f) {
    const s = this.spec;
    const t = (f - this.mid) / this.halfLen;
    const P = t > 0 ? s.noseP ?? 5 : s.tailP ?? 5;
    const a = Math.min(1, Math.abs(t));
    return s.hw * Math.pow(Math.max(0, 1 - Math.pow(a, P)), 1 / P) * this.planMul(f);
  }

  /** Extra half width from the fender flares around each wheel. */
  flare(f, y) {
    const fl = this.spec.flare;
    if (!fl) return 0;
    let x = 0;
    for (const w of this.wheels) {
      const df = (f - w.f) / (fl.len ?? 0.55);
      const dy = (y - (w.y + w.r * (fl.height ?? 0.4))) / (w.r * (fl.spread ?? 0.9));
      x += (w.f > 0 ? fl.front ?? fl.amount : fl.rear ?? fl.amount) * Math.exp(-df * df - dy * dy);
    }
    return x;
  }

  frame(f) {
    const yb = this.bottom(f), yt = this.top(f);
    return { yb, yt, ys: lerp(yb, yt, this.shoulder(f)), HW: this.planHW(f) };
  }

  /** Surface point of the section at f, parameter s: 0 = bottom centre, 0.5 = shoulder, 1 = top centre (right side). */
  point(f, s, fr = this.frame(f)) {
    const { yb, yt, ys, HW } = fr;
    let x, y;
    if (s < 0.5) {
      const th = (0.5 - s) * Math.PI;
      const c = Math.cos(th), sn = Math.sin(th);
      x = HW * spow(c, 2 / this.nL) * (1 - this.tuck * sn * sn);
      y = ys - (ys - yb) * Math.pow(sn, 2 / this.nL);
    } else {
      const th = (s - 0.5) * Math.PI;
      const c = Math.cos(th), sn = Math.sin(th);
      x = HW * spow(Math.max(0, c), 2 / this.nU) * (1 - this.tumble * sn);
      y = ys + (yt - ys) * Math.pow(sn, 2 / this.nU);
    }
    if (HW > 1e-4) x += this.flare(f, y) * (x / HW);
    return [x, y];
  }

  /** Section parameter s where the right half of the section at f reaches height y. */
  sAtY(f, y, fr = this.frame(f)) {
    let lo = 0, hi = 1;
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (this.point(f, m, fr)[1] < y) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }

  /** Half width of the body at (f, y), or -1 outside the section's height. */
  halfWidthAt(f, y) {
    const fr = this.frame(f);
    if (y < fr.yb || y > fr.yt) return -1;
    return this.point(f, this.sAtY(f, y, fr), fr)[0];
  }

  /** Section parameter on the upper half where the half width is |x|. */
  sAtX(f, x, fr = this.frame(f)) {
    let lo = 0.5, hi = 1;
    x = Math.abs(x);
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (this.point(f, m, fr)[0] > x) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }

  /** Height of the upper body surface above (f, |x|). */
  topY(f, x) {
    const fr = this.frame(f);
    let lo = 0.5, hi = 1;
    x = Math.abs(x);
    for (let k = 0; k < 30; k++) {
      const m = (lo + hi) / 2;
      if (this.point(f, m, fr)[0] > x) lo = m;
      else hi = m;
    }
    return this.point(f, (lo + hi) / 2, fr)[1];
  }

  /** f of the nose (dir +1) or tail (dir -1) surface at (x, y). */
  endF(x, y, dir) {
    const tip = dir > 0 ? this.front : this.rear;
    const ok = (f) => this.halfWidthAt(f, y) >= Math.abs(x);
    let a = tip, b = tip;
    for (let k = 1; k < 400; k++) {
      b = tip - dir * k * 0.005;
      if (ok(b)) break;
      a = b;
    }
    for (let k = 0; k < 24; k++) {
      const m = (a + b) / 2;
      if (ok(m)) b = m;
      else a = m;
    }
    return b;
  }

  /** Outward surface normal (body space) at section f, parameter s, by finite differences. */
  normal(f, s) {
    const e = 1e-3;
    const p0 = this.point(f, s), pf = this.point(f + e, s), ps = this.point(f, Math.min(1, s + e));
    const tf = new THREE.Vector3(pf[0] - p0[0], pf[1] - p0[1], -e);
    const ts = new THREE.Vector3(ps[0] - p0[0], ps[1] - p0[1], 0);
    const n = tf.cross(ts).normalize();
    return n;
  }
}

/** Station list: cosine-spaced (dense at the nose and tail) plus the required f values. */
export function stations(shape, count, extra = []) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(shape.rear + (shape.front - shape.rear) * (0.5 - 0.5 * Math.cos((Math.PI * i) / (count - 1))));
  for (const f of extra) if (f > shape.rear && f < shape.front) out.push(f);
  out.sort((a, b) => a - b);
  return out.filter((f, i) => i === 0 || f - out[i - 1] > 0.004 || extra.includes(f));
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

/** Right-half section parameters: dense around the shoulder and the opening line. */
function ringParams(sOpen) {
  const base = [0, 0.05, 0.1, 0.16, 0.22, 0.28, 0.33, 0.38, 0.42, 0.455, 0.48, 0.5, 0.52, 0.545, 0.57, 0.6, 0.63, 0.66, 0.69, 0.72, 0.76, 0.8, 0.84, 0.88, 0.92, 0.96, 1];
  const s = base.filter((v) => Math.abs(v - sOpen) > 0.012);
  s.push(sOpen);
  return s.sort((a, b) => a - b);
}

/**
 * The main body shell.
 * opts: { fs: station f list, sOpen, cabin: [fc, fa] opening range, arches: [{f, y, R, xIn}] }
 */
export function buildBodyShell(shape, opts) {
  const { fs, sOpen, cabin, arches } = opts;
  const sr = ringParams(sOpen);
  const nS = sr.length; // right half incl. bottom centre and top centre
  const ringLen = 2 * (nS - 1);
  const B = new GeoBuilder();
  const meta = []; // per vertex: { f, s }
  for (const f of fs) {
    const fr = shape.frame(f);
    const right = sr.map((s) => shape.point(f, s, fr));
    // closed loop: right side bottom->top, then left side top->bottom (without repeating the centre points)
    for (let k = 0; k < nS; k++) {
      B.v(right[k][0], right[k][1], -f);
      meta.push({ f, s: sr[k], side: 1 });
    }
    for (let k = nS - 2; k >= 1; k--) {
      B.v(-right[k][0], right[k][1], -f);
      meta.push({ f, s: sr[k], side: -1 });
    }
  }
  const at = (i, k) => i * ringLen + (k % ringLen);
  const inCabin = (f) => f > cabin[0] - 1e-6 && f < cabin[1] + 1e-6;
  const pos = B.pos;
  const inArch = new Uint8Array(pos.length / 3);
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], f = -pos[i * 3 + 2];
    for (const a of arches) {
      if (Math.abs(x) > a.xIn && Math.hypot(f - a.f, y - a.y) < a.R) inArch[i] = 1;
    }
  }
  for (let i = 0; i < fs.length - 1; i++) {
    const open = inCabin(fs[i]) && inCabin(fs[i + 1]);
    for (let k = 0; k < ringLen; k++) {
      const m = meta[at(i, k)], m2 = meta[at(i, k + 1)];
      // the cabin opening: the top of the section between the windshield base and the rear glass base
      if (open && m.s >= sOpen - 1e-6 && m2.s >= sOpen - 1e-6) continue;
      const a = at(i, k), b = at(i + 1, k), c = at(i + 1, k + 1), d = at(i, k + 1);
      for (const [p, q, r] of [[a, b, c], [a, c, d]]) {
        if (inArch[p] && inArch[q] && inArch[r]) continue;
        B.tri(p, q, r);
      }
    }
  }
  // Snap the side vertices just inside an arch onto its circle so the opening edge is clean.
  for (let i = 0; i < pos.length / 3; i++) {
    if (!inArch[i]) continue;
    const y = pos[i * 3 + 1], f = -pos[i * 3 + 2];
    for (const a of arches) {
      const df = f - a.f, dy = y - a.y, d = Math.hypot(df, dy);
      if (d >= a.R || Math.abs(pos[i * 3]) <= a.xIn) continue;
      let nf, ny;
      if (dy > -a.R * 0.3) {
        // upper arch: radially onto the circle
        const k = a.R / Math.max(d, 1e-4);
        nf = a.f + df * k;
        ny = a.y + dy * k;
      } else {
        // lower part: straight forwards / backwards to the circle, keeping the height (never below the sill)
        nf = a.f + Math.sign(df || 1) * Math.sqrt(Math.max(0, a.R * a.R - dy * dy));
        ny = y;
      }
      pos[i * 3 + 1] = ny;
      pos[i * 3 + 2] = -nf;
      // keep it on the body side at its new height
      const hw = shape.halfWidthAt(nf, ny);
      if (hw > 0) pos[i * 3] = Math.sign(pos[i * 3]) * hw;
    }
  }
  return B.build();
}

/**
 * Part of the body surface as an open panel (bumper covers, skirts): stations in [f0, f1],
 * heights in [y0, y1], on one side (side = 1 / -1) or wrapped around both (side = 0).
 */
export function buildSubPanel(shape, { f0, f1, y0, y1, side = 0, nF = 14, nS = 12, offset = 0.006, arches = [] }) {
  const B = new GeoBuilder();
  const rows = [];
  for (let i = 0; i <= nF; i++) {
    const f = lerp(f0, f1, i / nF);
    const fr = shape.frame(f);
    const ya = Math.max(y0, fr.yb), yb = Math.min(y1, fr.yt);
    const s0 = ya <= fr.yb + 1e-4 ? 0 : shape.sAtY(f, ya, fr);
    const s1 = shape.sAtY(f, yb, fr);
    const row = [];
    const pts = [];
    for (let k = 0; k <= nS; k++) pts.push(shape.point(f, lerp(s0, s1, k / nS), fr));
    if (side === 0) {
      for (let k = nS; k >= 1; k--) row.push(B.v(-pts[k][0], pts[k][1], -f));
      for (let k = 0; k <= nS; k++) row.push(B.v(pts[k][0], pts[k][1], -f));
    } else {
      for (let k = 0; k <= nS; k++) row.push(B.v(side * pts[k][0], pts[k][1], -f));
    }
    rows.push(row);
  }
  const flip = side === -1;
  for (let i = 0; i < nF; i++) {
    for (let k = 0; k < rows[i].length - 1; k++) {
      const a = rows[i][k], b = rows[i + 1][k], c = rows[i + 1][k + 1], d = rows[i][k + 1];
      const p = B.pos;
      const cx = (p[a * 3] + p[c * 3]) / 2, cy = (p[a * 3 + 1] + p[c * 3 + 1]) / 2, cf = -(p[a * 3 + 2] + p[c * 3 + 2]) / 2;
      if (arches.some((ar) => Math.abs(cx) > ar.xIn && Math.hypot(cf - ar.f, cy - ar.y) < ar.R)) continue;
      if (flip) B.quad(a, d, c, b);
      else B.quad(a, b, c, d);
    }
  }
  const g = B.build();
  return offset ? offsetGeo(g, offset) : g;
}

/**
 * The greenhouse: glass, pillars and roof grown out of the body opening.
 * spec (design.cabin): { a, rf, rr, c, roof (y or [[f,y]]), roofHW, crownDrop, crownExp, aCurve, cCurve,
 *   bPillars: [f], bWidth, aWidth, cWidth, sideGlassEnd, pillars: 'paint'|'trim' }
 * Returns { glass, paint, trim, liner, windshield: {center, quat, w, h}, edgeY(f), baseAt(f) }
 */
export function buildGreenhouse(shape, spec, fsAll, sOpen) {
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
  const vList = [0, 0.03, 0.08, 0.16, 0.24, 0.3, 0.36, vS - 0.035, vS, vS + 0.035, vS + 0.07, 0.56, 0.64, 0.72, 0.8, 0.88, 0.94, 1];
  // point on the greenhouse at station f, parameter v (right side)
  const sectionCache = new Map();
  const section = (f) => {
    if (sectionCache.has(f)) return sectionCache.get(f);
    const fr = shape.frame(f);
    const hf = h(f);
    const base = shape.point(f, sOpen, fr);
    const xeF = roofHW(f), yeF = roofY(f) - crownDrop;
    const edge = [lerp(base[0], xeF, hf), lerp(base[1], yeF, hf)];
    const pts = vList.map((v) => {
      if (v <= vS) {
        const t = v / vS;
        return [lerp(base[0], edge[0], t), lerp(base[1], edge[1], t)];
      }
      const t = (v - vS) / (1 - vS);
      const bodyArc = shape.point(f, lerp(sOpen, 1, t), fr);
      const phi = t * Math.PI / 2;
      const roofPt = [xeF * Math.pow(Math.cos(phi), 2 / nR), yeF + (roofY(f) - yeF) * Math.pow(Math.sin(phi), 2 / nR)];
      const p = [lerp(bodyArc[0], roofPt[0], hf), lerp(bodyArc[1], roofPt[1], hf)];
      return p;
    });
    const out = { pts, hf, base, edge };
    sectionCache.set(f, out);
    return out;
  };
  // Classify each quad by its centre (f, v).
  const pillarMat = spec.pillars || 'paint';
  const bW = spec.bWidth ?? 0.09;
  const cWidthV = (spec.cWidth ?? 0.16) / 0.75 * (1 - vS); // approximate v units across the crown
  const sideEnd = spec.sideGlassEnd ?? spec.c + 0.3;
  const sideStart = spec.sideGlassStart ?? spec.a - 0.02;
  const kind = (f, v) => {
    if (v < 0.03) return 'trim'; // belt seal
    if (v < vS - 0.035) {
      if (f < sideEnd || f > sideStart) return spec.quarter || (pillarMat === 'trim' ? 'trim' : 'paint');
      for (const fb of spec.bPillars || []) if (Math.abs(f - fb) < bW / 2) return 'trim';
      return 'glass';
    }
    if (v < vS + 0.035) return pillarMat; // A pillar / roof rail / C pillar
    if (f > spec.rf) return v < vS + 0.07 ? pillarMat : 'glass'; // windshield
    if (f < spec.rr) return v < vS + 0.035 + cWidthV ? pillarMat : spec.rearGlass === false ? 'paint' : 'glass'; // rear window
    return spec.glassRoof && v > vS + 0.12 ? 'roofglass' : 'paint';
  };
  const groups = { glass: new GeoBuilder(), paint: new GeoBuilder(), trim: new GeoBuilder(), roofglass: new GeoBuilder(), liner: new GeoBuilder() };
  const nV = vList.length;
  // Each material builder gets its own copy of the vertices it uses (smooth normals inside each panel).
  const vmap = new Map();
  const vert = (g, side, i, k) => {
    const key = `${g}|${side}|${i}|${k}`;
    if (vmap.has(key)) return vmap.get(key);
    const f = fs[i];
    const p = section(f).pts[k];
    const id = groups[g].v(side * p[0], p[1], -f, k / (nV - 1), (f - spec.c) / (spec.a - spec.c));
    vmap.set(key, id);
    return id;
  };
  for (let i = 0; i < fs.length - 1; i++) {
    for (let k = 0; k < nV - 1; k++) {
      const fc = (fs[i] + fs[i + 1]) / 2, vc = (vList[k] + vList[k + 1]) / 2;
      const g = kind(fc, vc);
      for (const side of [1, -1]) {
        const a = vert(g, side, i, k), b = vert(g, side, i + 1, k), c = vert(g, side, i + 1, k + 1), d = vert(g, side, i, k + 1);
        if (side > 0) groups[g].quad(a, b, c, d);
        else groups[g].quad(a, d, c, b);
        if (g === 'paint' || g === 'trim' || g === 'roofglass') {
          // inside skin (headliner / pillar trim) seen from the cockpit
          const la = vert('liner', side, i, k), lb = vert('liner', side, i + 1, k), lc = vert('liner', side, i + 1, k + 1), ld = vert('liner', side, i, k + 1);
          if (side > 0) groups.liner.quad(la, ld, lc, lb);
          else groups.liner.quad(la, lb, lc, ld);
        }
      }
    }
  }
  const out = {};
  for (const [k, g] of Object.entries(groups)) out[k] = g.empty ? null : g.build();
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
  // Rear window and side windows, for their crack overlays too (the same idea: a plane on the glass).
  const plane = (pA, pB, width, nudge) => {
    const d = pB.clone().sub(pA);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    return { center: pA.clone().add(pB).multiplyScalar(0.5), quat: q, w: width, h: d.length() * 0.88, nudge };
  };
  if (spec.rearGlass !== false && spec.rr - spec.c > 0.12) {
    const fT = nearest(fs, spec.rr - 0.03), fB = nearest(fs, spec.c + 0.06);
    const pRT = new THREE.Vector3(0, section(fT).pts[nV - 1][1], -fT), pRB = new THREE.Vector3(0, section(fB).pts[nV - 1][1], -fB);
    const rw = plane(pRB, pRT, section(nearest(fs, (spec.rr + spec.c) / 2)).edge[0] * 2 - 0.16);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(rw.quat);
    if (n.z < 0) { rw.quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)); }
    rw.center.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(rw.quat), 0.012);
    out.rearWindow = rw;
  }
  const fS = nearest(fs, (sideEnd + sideStart) / 2), sec = section(fS);
  const kLo = 1, kHi = vList.indexOf(vS - 0.035);
  const sideLen = Math.max(0.3, (sideStart - sideEnd) * 0.8);
  out.sideWindow = (side) => {
    const pA = new THREE.Vector3(side * sec.pts[kLo][0], sec.pts[kLo][1], -fS), pB = new THREE.Vector3(side * sec.pts[kHi][0], sec.pts[kHi][1], -fS);
    const up = pB.clone().sub(pA).normalize();
    const along = new THREE.Vector3(0, 0, 1);
    const normal = new THREE.Vector3().crossVectors(up, along).normalize();
    if (normal.x * side < 0) normal.negate();
    // Plane basis: x = along the car, y = up the glass, z = outward.
    const m = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, normal).normalize(), up, normal);
    const quat = new THREE.Quaternion().setFromRotationMatrix(m);
    return { center: pA.clone().add(pB).multiplyScalar(0.5).addScaledVector(normal, 0.012), quat, w: sideLen, h: pA.distanceTo(pB) * 0.85 };
  };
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
  const g = subdivide(g0, seg);
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const nrm = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = p.getY(i);
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
    const q = project(u, v);
    p.setXYZ(i, q[0], q[1], q[2]);
    nrm[i * 3] = q[3] ?? 0;
    nrm[i * 3 + 1] = q[4] ?? 0;
    nrm[i * 3 + 2] = q[5] ?? 0;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // Face the panel outwards (the projection decides which way the outline's winding ends up).
  let dot = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1).sub(a);
    c.fromBufferAttribute(p, i + 2).sub(a);
    const n = b.cross(c);
    dot += n.x * nrm[i * 3] + n.y * nrm[i * 3 + 1] + n.z * nrm[i * 3 + 2];
  }
  if (dot < 0) {
    for (const attr of Object.values(g.attributes)) {
      const s = attr.itemSize, arr = attr.array;
      for (let i = 0; i < attr.count; i += 3) {
        for (let k = 0; k < s; k++) {
          const t = arr[(i + 1) * s + k];
          arr[(i + 1) * s + k] = arr[(i + 2) * s + k];
          arr[(i + 2) * s + k] = t;
        }
      }
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Split long triangle edges (indexed or not) until every edge is shorter than maxEdge (2D, in the shape plane). */
function subdivide(geo, maxEdge) {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const p = src.attributes.position.array;
  let tris = [];
  for (let i = 0; i < p.length; i += 9) tris.push([[p[i], p[i + 1]], [p[i + 3], p[i + 4]], [p[i + 6], p[i + 7]]]);
  for (let pass = 0; pass < 6; pass++) {
    const next = [];
    let split = false;
    for (const t of tris) {
      const l = [0, 1, 2].map((k) => Math.hypot(t[k][0] - t[(k + 1) % 3][0], t[k][1] - t[(k + 1) % 3][1]));
      const m = l.indexOf(Math.max(...l));
      if (l[m] <= maxEdge) {
        next.push(t);
        continue;
      }
      split = true;
      const a = t[m], b = t[(m + 1) % 3], c = t[(m + 2) % 3];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      next.push([a, mid, c], [mid, b, c]);
    }
    tris = next;
    if (!split) break;
  }
  const arr = new Float32Array(tris.length * 9);
  tris.forEach((t, i) => t.forEach((q, k) => arr.set([q[0], q[1], 0], i * 9 + k * 3)));
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  geo.dispose();
  if (src !== geo) src.dispose();
  return out;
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

