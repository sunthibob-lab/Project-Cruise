import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBuilder, tinted } from './MeshBuilder.js';
import { SURF, partMaterial, BLOCK_VIEW } from '../gfx/WorldMaterial.js';
import { signUV, signMaterial } from './Signs.js';

/**
 * The kit of parts every building and street prop is made of, and the renderer that draws them.
 *
 * Each part is one small geometry about one unit in size, stretched and coloured per copy, and each has a single
 * InstancedMesh for the whole city (two when it has a light version for the distance). The generator
 * (Buildings.js) writes copies into plots (one per building, one per city block for the bins and cables); every few
 * metres the copies of the plots near the camera are packed, nearest first, into the instanced buffers. Plots
 * further away or behind the camera are not drawn.
 *
 * Local axes: x along the wall (to the right as seen from the street), y up, +z out of the wall.
 */

const INST = -1; // "use the surface given per copy"
/** Colour of a vertex group: a fixed colour and surface, or the copy's own colour (tint) and surface. */
const own = (hex, surf) => tinted(hex, surf);
const shade = (v) => { const c = new THREE.Color(v, v, v); c.surf = INST; return c; };

/** Build a part: draw(b, tint) where b.seed = 1 makes the following quads take the copy's colour. */
function part(draw) {
  const b = new MeshBuilder();
  draw(b, (on) => { b.seed = on ? 1 : 0; });
  const g = b.build();
  g.setAttribute('aPart', g.getAttribute('aSurf'));
  g.deleteAttribute('aSurf');
  return g;
}

const STEEL = own(0x34383c, SURF.steel), DARK = own(0x1c1f22, SURF.steel);

/** Turned part (barrels, cones): positions from a three.js geometry, one colour. */
function solid(geo, color, tint = 0) {
  const g = geo, n = g.attributes.position.count, c = new Float32Array(n * 3), p = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b; p[i * 2] = color.surf; p[i * 2 + 1] = tint; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('aPart', new THREE.BufferAttribute(p, 2));
  return g;
}

/** A storey of a fire escape; m = -1 runs the stair to the left. */
const escape = (far, m) => part((b) => {
  const rust = own(0x3c3431, SURF.steel);
  b.box(0, -0.02, 0.6, 3.4, 0.04, 1.15, rust, { bottom: true });
  b.box(0, 0.32, 1.16, 3.4, 0.016, 0.04, rust);
  if (!far) {
    b.box(0, 0.16, 1.16, 3.4, 0.01, 0.03, rust);
    for (const s of [-1.68, 1.68]) b.box(s, 0.32, 0.6, 0.04, 0.016, 1.15, rust);
    for (let k = 0; k <= 6; k++) b.box(-1.68 + k * 0.56, 0.16, 1.16, 0.035, 0.32, 0.035, rust, { top: false });
    for (const s of [-1.5, 1.5]) b.box(s, -0.08, 0.3, 0.05, 0.12, 0.6, rust);
  }
  // the stair: two stringers and the treads
  const x0 = -1.2 * m, x1 = 1.15 * m;
  for (const z of far ? [0.75] : [0.5, 1.0]) for (const s of [1, -1]) {
    const q = [[x0, 0, z], [x1, 0.96, z], [x1, 1.0, z], [x0, 0.05, z]];
    if (s * m < 0) q.reverse();
    b.quad(...q, [0, 0, s], [0, 0, 1, 0, 1, 1, 0, 1], rust);
  }
  if (!far) for (let k = 1; k < 9; k++) b.box(x0 + (x1 - x0) * (k / 9), k / 9 + 0.02, 0.75, 0.22, 0.01, 0.5, rust, { bottom: true });
});

const GEO = {
  // A stretch of wall with its windows (the copy says how many bays and floors). 1 x 1, origin at the bottom centre.
  wall: () => part((b, tint) => { tint(1); b.quad([-0.5, 0, 0], [0.5, 0, 0], [0.5, 1, 0], [-0.5, 1, 0], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], shade(1), INST); }),
  // Cornice, sill, floor band, kerb of a roof, roof slab: a box, 1 x 1 x 1 about its centre.
  ledge: () => part((b, tint) => { tint(1); b.box(0, 0, 0, 1, 1, 1, shade(1), { surf: INST, topSurf: INST, bottom: true }); }),
  // Pillar, fin, chimney, mast: a box standing on its origin.
  pillar: () => part((b, tint) => { tint(1); b.box(0, 0.5, 0, 1, 1, 1, shade(1), { surf: INST, topSurf: INST }); }),
  // Gabled roof, ridge along x.
  gable: () => part((b, tint) => { tint(1); b.use(INST); b.gable(0, 0, 0, 1, 1, 1, shade(1)); }),
  // One balcony: slab, railing with bars, side rails. 1 wide, standing on its floor line.
  balcony: (far) => part((b, tint) => {
    tint(1);
    b.box(0, -0.07, 0.55, 1, 0.14, 1.1, shade(1), { surf: INST, topSurf: INST, bottom: true });
    tint(0);
    b.box(0, 1.0, 1.05, 1, 0.06, 0.06, STEEL, { topSurf: SURF.steel });
    if (far) { b.box(0, 0.5, 1.06, 1, 0.9, 0.02, own(0x5a6066, SURF.steel), { top: false }); return; }
    for (const s of [-1, 1]) { b.box(s * 0.49, 1.0, 0.53, 0.02, 0.06, 1.05, STEEL); b.box(s * 0.49, 0.5, 0.53, 0.012, 0.05, 1.05, STEEL); }
    for (let k = 0; k <= 10; k++) b.box(-0.49 + k * 0.098, 0.5, 1.05, 0.012, 1, 0.03, STEEL, { top: false });
  }),
  // One storey of a fire escape: grating, railing and the stair up to the next. 1 storey = 1 high, 3.4 m wide.
  fireEscape: (far) => escape(far, 1),
  fireEscapeB: (far) => escape(far, -1), // the stair the other way round, for every second storey
  // One shop front 1 wide and 1 high: posts, plinth, fascia, and a window and a door set back behind them.
  shopFront: (far) => part((b, tint) => {
    tint(1);
    const f = shade(1), o = { surf: SURF.wood, topSurf: SURF.wood };
    if (!far) for (const s of [-1, 1]) b.box(s * 0.475, 0.5, 0.0, 0.05, 1, 0.5, f, { ...o, top: false });
    b.box(0.17, 0.5, -0.04, 0.03, 1, 0.34, f, { ...o, top: false });
    b.box(0, 0.93, 0.02, 1, 0.14, 0.46, f, { ...o, bottom: true });
    b.box(-0.15, 0.07, -0.04, 0.64, 0.14, 0.4, f, o);
    if (!far) b.box(0.32, 0.8, -0.1, 0.3, 0.02, 0.24, f, o); // over the door
    tint(0);
    const pane = (x0, x1, y0, y1, u0, u1) => b.quad([x0, y0, -0.18], [x1, y0, -0.18], [x1, y1, -0.18], [x0, y1, -0.18], [0, 0, 1], [u0, 0, u1, 0, u1, 1, u0, 1], shade(1), INST);
    pane(-0.45, 0.16, 0.12, 0.87, 0, 1);
    pane(0.18, 0.45, 0.8, 0.87, 0, 0.45);
    pane(0.18, 0.45, 0.0, 0.8, 0, 0.45);
    if (!far) b.box(0.225, 0.36, -0.15, 0.008, 0.12, 0.04, own(0xc9ccd0, SURF.steel)); // door handle
  }),
  // Striped awning: 1 wide, sloping out 1.3 m, with a scalloped edge.
  awning: (far) => part((b, tint) => {
    const n = 8, y1 = 0.75, z1 = 1.3, L = Math.hypot(0.75, 1.3), N = [0, 1.3 / L, 0.75 / L];
    for (let k = 0; k < n; k++) {
      tint(k % 2 ? 0 : 1);
      const c = k % 2 ? own(0xd9d3c6, SURF.fabric) : Object.assign(shade(1), { surf: SURF.fabric }), a = -0.5 + k / n, e = a + 1 / n, m = (a + e) / 2;
      b.quad([a, 0, z1], [e, 0, z1], [e, y1, 0], [a, y1, 0], N, [0, 0, 1, 0, 1, 1, 0, 1], c);
      if (far) { b.quad([a, -0.2, z1], [e, -0.2, z1], [e, 0, z1], [a, 0, z1], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], c); continue; }
      b.quad([e, 0, z1], [a, 0, z1], [a, y1, 0], [e, y1, 0], N.map((v) => -v), [0, 0, 1, 0, 1, 1, 0, 1], c);
      b.quad([a, -0.16, z1], [m, -0.26, z1], [m, 0, z1], [a, 0, z1], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], c);
      b.quad([m, -0.26, z1], [e, -0.16, z1], [e, 0, z1], [m, 0, z1], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], c);
    }
    tint(1);
    const c = Object.assign(shade(0.85), { surf: SURF.fabric });
    b.quad([-0.5, 0, z1], [-0.5, y1, 0], [-0.5, 0, 0], [-0.5, 0, 0], [-1, 0, 0], [0, 0, 1, 0, 1, 1, 0, 1], c);
    b.quad([0.5, 0, 0], [0.5, y1, 0], [0.5, 0, z1], [0.5, 0, z1], [1, 0, 0], [0, 0, 1, 0, 1, 1, 0, 1], c);
  }),
  // Air conditioner: casing, grille, fan. About 1 x 0.7 x 0.6, back against the wall.
  airCon: () => part((b) => {
    const c = own(0xb9bcbb, SURF.paint);
    b.box(0, 0.35, 0.3, 1, 0.7, 0.6, c, { topSurf: SURF.steel, bottom: true });
    b.box(-0.16, 0.35, 0.605, 0.56, 0.56, 0.02, DARK, { top: false });
    for (let k = 0; k < 4; k++) b.box(-0.16, 0.16 + k * 0.125, 0.62, 0.56, 0.02, 0.02, c, { top: false });
    for (let k = 0; k < 5; k++) b.box(0.32, 0.14 + k * 0.1, 0.61, 0.24, 0.04, 0.02, own(0x7d8182, SURF.steel), { top: false });
    for (const s of [-0.35, 0.35]) b.box(s, -0.04, 0.3, 0.05, 0.08, 0.6, DARK);
  }),
  // Wooden water tank on a steel frame, 1.1 m radius, 4.6 m tall.
  roofTank: (far) => {
    const legs = part((b) => {
      for (const x of [-0.75, 0.75]) for (const z of [-0.75, 0.75]) b.box(x, 0.8, z, 0.12, 1.6, 0.12, DARK, { top: false });
      b.box(0, 1.55, 0, 1.9, 0.12, 1.9, DARK, { bottom: true });
      if (!far) for (const z of [-0.75, 0.75]) b.box(0, 0.8, z, 1.5, 0.07, 0.07, DARK, { bottom: true });
    });
    const n = far ? 8 : 14, wood = own(0x74573f, SURF.wood), hoop = own(0x3b3a38, SURF.steel);
    const list = [legs, solid(new THREE.CylinderGeometry(1.05, 1.12, 2.1, n, 1, true).translate(0, 2.66, 0), wood),
      solid(new THREE.ConeGeometry(1.22, 0.8, n, 1).translate(0, 4.1, 0), own(0x4d4640, SURF.roofing))];
    if (!far) for (const y of [2.0, 2.65, 3.3]) list.push(solid(new THREE.CylinderGeometry(1.13, 1.13, 0.06, n, 1, true).translate(0, y, 0), hoop));
    return mergeGeometries(list);
  },
  // Litter bin.
  bin: () => mergeGeometries([
    solid(new THREE.CylinderGeometry(0.27, 0.23, 0.82, 12, 1, true).translate(0, 0.45, 0), Object.assign(new THREE.Color(1, 1, 1), { surf: SURF.paint }), 1),
    solid(new THREE.CylinderGeometry(0.3, 0.3, 0.07, 12).translate(0, 0.9, 0), STEEL),
    solid(new THREE.CylinderGeometry(0.17, 0.17, 0.02, 10).translate(0, 0.945, 0), own(0x050505, SURF.paint)),
    solid(new THREE.CylinderGeometry(0.25, 0.25, 0.06, 12).translate(0, 0.03, 0), STEEL),
  ]),
  // Overhead cable, 1 long between its ends, hanging down 0.8 m in the middle.
  cable: () => part((b) => {
    const n = 12, r = 0.022, c = own(0x101112, SURF.paint), at = (k) => { const x = k / n - 0.5; return [x, -0.8 * (1 - 4 * x * x)]; };
    for (let k = 0; k < n; k++) {
      const [x0, y0] = at(k), [x1, y1] = at(k + 1);
      b.quad([x0, y0 - r, r], [x1, y1 - r, r], [x1, y1 + r, r], [x0, y0 + r, r], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], c);
      b.quad([x1, y1 - r, -r], [x0, y0 - r, -r], [x0, y0 + r, -r], [x1, y1 + r, -r], [0, 0, -1], [0, 0, 1, 0, 1, 1, 0, 1], c);
      b.quad([x0, y0 - r, -r], [x1, y1 - r, -r], [x1, y1 - r, r], [x0, y0 - r, r], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1], c);
    }
  }),
  // Neon sign board: lettering on the front and back. 1 x 1, 0.16 thick, about its centre.
  sign: () => {
    const g = new THREE.BoxGeometry(1, 1, 0.16), uv = g.attributes.uv;
    for (let i = 0; i < 16; i++) uv.setXY(i, 0.5, 0.02); // edges: the board's dark border
    return g;
  },
};

/** How each part is drawn: lod = has a light version, near = left out in the distance, shadow = casts one. */
const KINDS = {
  wall: { shadow: true }, ledge: { shadow: true }, pillar: { shadow: true }, gable: { shadow: true },
  balcony: { lod: true, shadow: true }, fireEscape: { lod: true, shadow: true }, fireEscapeB: { lod: true, shadow: true }, shopFront: { lod: true }, awning: { lod: true, shadow: true },
  airCon: { near: true }, roofTank: { lod: true, shadow: true }, sign: {}, bin: { near: true, shadow: true }, cable: { near: true },
};
export const PART_NAMES = Object.keys(KINDS);

const DETAIL = 75; // metres from a plot's edge within which every small part is drawn
const SHADOW = 110; // ... and within which its parts are drawn into the shadow map

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), E = new THREE.Euler();

/** The copies that belong to one plot: per part, the ones always drawn and the fine ones drawn close by. */
class Plot {
  constructor(x, z, r) {
    this.x = x; this.z = z;
    this.r = r; // half size, grows with the copies
    this.main = {}; this.fine = {};
  }

  /**
   * Add a copy. yaw turns +z to face out of the wall; roll tilts it in the wall's plane.
   * o: { surf, seed, bays, floors, roll, fine }
   */
  add(name, x, y, z, yaw, sx, sy, sz, color, o = {}) {
    const set = o.fine ? this.fine : this.main, l = (set[name] ??= { m: [], c: [], s: [] });
    if (o.roll) Q.setFromEuler(E.set(0, yaw, o.roll, 'YXZ')); else Q.setFromAxisAngle(UP, yaw);
    M.compose(P.set(x, y, z), Q, S.set(sx, sy, sz));
    for (let i = 0; i < 16; i++) l.m.push(M.elements[i]);
    l.c.push(color.r, color.g, color.b);
    l.s.push(o.surf ?? color.surf ?? 0, o.seed ?? 0, o.bays ?? 1, o.floors ?? 1);
    this.r = Math.max(this.r, Math.abs(x - this.x), Math.abs(z - this.z));
  }

  pack() {
    for (const set of [this.main, this.fine]) for (const l of Object.values(set)) {
      l.n = l.c.length / 3;
      l.m = new Float32Array(l.m); l.c = new Float32Array(l.c); l.s = new Float32Array(l.s);
    }
  }
}

/** One InstancedMesh and its per-copy data, refilled as the camera moves. */
class Pool {
  constructor(geometry, material, capacity, shadow) {
    this.s = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('iSurf', this.s);
    const mesh = (this.mesh = new THREE.InstancedMesh(geometry, material, capacity));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; // the plots are culled one by one instead
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.shadowCount = 0;
    // Plots are packed nearest first, so the shadow map only takes the front of the list.
    mesh.onBeforeShadow = () => { this.all = mesh.count; mesh.count = this.shadowCount; };
    mesh.onAfterShadow = () => { mesh.count = this.all; };
    this.n = 0;
  }

  begin() { this.n = 0; this.shadowCount = 0; }

  push(l, inShadow) {
    if (!l) return;
    const { mesh } = this;
    mesh.instanceMatrix.array.set(l.m, this.n * 16);
    mesh.instanceColor.array.set(l.c, this.n * 3);
    this.s.array.set(l.s, this.n * 4);
    this.n += l.n;
    if (inShadow) this.shadowCount = this.n;
  }

  end() {
    const { mesh } = this;
    mesh.count = this.n;
    mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const [a, k] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3], [this.s, 4]]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * k);
      a.needsUpdate = true;
    }
  }
}

/** All the city's parts: plots to write copies into, then `finish()` and `update(camera)` each frame. */
export class CityParts {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.blocks = new Map(); // the plots that belong to a whole city block
    this.pools = {};
    this.view = 460; // metres from the camera to the last plot drawn (see setView)
    this.drawn = 0;
    this.last = null;
  }

  /** A new plot around (x, z), r metres to each side. */
  plot(x, z, r = 0) {
    const b = new Plot(x, z, r);
    this.list.push(b);
    return b;
  }

  /** The plot of a whole city block (created on first use), centred at (x, z). */
  block(key, x, z) {
    if (!this.blocks.has(key)) this.blocks.set(key, this.plot(x, z));
    return this.blocks.get(key);
  }

  finish() {
    const { list } = this;
    const total = (name, sets) => list.reduce((n, b) => n + sets.reduce((m, s) => m + (b[s][name]?.c.length ?? 0) / 3, 0), 0);
    const mat = partMaterial();
    this.signMat = signMaterial({ parts: true });
    for (const [name, k] of Object.entries(KINDS)) {
      const m = name === 'sign' ? this.signMat : mat, all = total(name, ['main', 'fine']);
      if (!all) continue;
      this.pools[name] = new Pool(GEO[name](false), m, all, !!k.shadow);
      if (k.lod) this.pools[`${name}:far`] = new Pool(GEO[name](true), m, all, false);
    }
    for (const b of list) b.pack();
    this.group = new THREE.Group(); // hidden as one in the test area
    for (const p of Object.values(this.pools)) { p.mesh.renderOrder = 0.5; this.group.add(p.mesh); } // after the cars, before the pavements
    this.scene.add(this.group);
  }

  /** How far away plots are drawn, as a share of the normal distance (the View distance setting). */
  setView(k) {
    this.view = Math.max(280, 460 * k);
    BLOCK_VIEW.value = this.view;
    this.last = null;
  }

  /** Refill the buffers when the camera has moved or turned enough for the set of plots to change. */
  update(camera) {
    camera.updateMatrixWorld();
    const p = camera.position, e = camera.matrixWorld.elements, dx = -e[8], dz = -e[10], len = Math.hypot(dx, dz) || 1;
    const fx = dx / len, fz = dz / len, L = this.last;
    if (L && Math.hypot(p.x - L.x, p.z - L.z) < 9 && fx * L.fx + fz * L.fz > 0.985 && L.fov === camera.fov && L.aspect === camera.aspect) return;
    this.last = { x: p.x, z: p.z, fx, fz, fov: camera.fov, aspect: camera.aspect };
    // Half the horizontal view angle, plus what the camera can turn before the next refill. Looking steeply up or down: everything around.
    const steep = len < 0.5, half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + 0.2;
    const sn = Math.sin(Math.min(half, 1.5)), cs = Math.cos(Math.min(half, 1.5));
    const near = [];
    for (const b of this.list) {
      const x = b.x - p.x, z = b.z - p.z, r = b.r;
      const d = Math.hypot(Math.max(0, Math.abs(x) - r), Math.max(0, Math.abs(z) - r));
      if (d > this.view) continue;
      const R = r * 1.42 + 9, fwd = x * fx + z * fz, side = Math.abs(x * fz - z * fx);
      const inView = steep || side * cs - fwd * sn < R;
      if (!inView && d > SHADOW) continue;
      b.d = d; b.inView = inView;
      near.push(b);
    }
    near.sort((a, b) => a.d - b.d);
    for (const pool of Object.values(this.pools)) pool.begin();
    let copies = 0;
    for (const b of near) {
      const close = b.d < DETAIL, shadow = b.d < SHADOW;
      for (const name in b.main) {
        const k = KINDS[name];
        if (!close && k.near) continue;
        this.pools[!close && k.lod ? `${name}:far` : name].push(b.main[name], shadow);
        copies += b.main[name].n;
      }
    }
    // The fine parts go last: they are left out of the shadow map.
    for (const b of near) if (b.d < DETAIL) for (const name in b.fine) { this.pools[name].push(b.fine[name], false); copies += b.fine[name].n; }
    for (const pool of Object.values(this.pools)) pool.end();
    this.drawn = near.length;
    this.copies = copies;
  }

  get meshes() { return Object.values(this.pools).map((p) => p.mesh); }
}

export { signUV };
