import * as THREE from 'three';
import { SURFACES } from '../physics/PhysicsWorld.js';
import { MeshBuilder, tinted } from './MeshBuilder.js';
import { SURF, FACADE, terrainMaterial, waterMaterial, worldMaterial } from '../gfx/WorldMaterial.js';
import { EDGE, HALF, SHORE_Z, SEA_Y, HWY, HWY_LINKS, WORLD_LIMIT as WL, CANAL_X, CANAL_W, CANAL_DEPTH } from './Layout.js';
import { inPlace } from './Places.js';

/**
 * Everything outside the city grid: the countryside, Coral Beach and the sea, the pier with its Ferris
 * wheel, the port, the Coast Highway loop (with its link roads and the cable-stayed bridge) and the world
 * boundary. Geometry goes into the city's builders where it can (one draw call per material), and the
 * trees and palms into the city's instanced lists.
 */

const col = (hex) => new THREE.Color(hex);
const CW = CANAL_W / 2;
export const PIER = { x0: -42, x1: -26, z0: SHORE_Z - 8, z1: SHORE_Z + 82 };
export const PORT = { x0: 250, x1: HWY.x1 - HWY.w / 2 - 6, z0: EDGE, z1: SHORE_Z };
const WHEEL = { x: (PIER.x0 + PIER.x1) / 2, z: PIER.z1 - 22, r: 16, hub: 19.5 };
const DECK_Y = 0.02; // highway / link deck top

/** Centreline of the Coast Highway: a closed rounded rectangle, as [x, z] points (first point repeated last). */
export function highwayPath() {
  const { x0, x1, z0, z1, r } = HWY;
  const pts = [];
  const corner = (cx, cz, a0) => {
    for (let k = 0; k <= 6; k++) {
      const a = a0 + (k / 6) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  };
  corner(x0 + r, z0 + r, Math.PI); // north-west
  corner(x1 - r, z0 + r, -Math.PI / 2); // north-east
  corner(x1 - r, z1 - r, 0); // south-east
  corner(x0 + r, z1 - r, Math.PI / 2); // south-west
  pts.push(pts[0]);
  return pts;
}

/** Link roads from the ring road to the highway: { x0, x1, z0, z1, axis, w } rectangles. */
export function linkRoads() {
  const hw = HWY.w / 2;
  return HWY_LINKS.map((l) => {
    const w = l.w ?? 16;
    if (l.side === 'n') return { axis: 'z', w, x0: l.at - w / 2, x1: l.at + w / 2, z0: HWY.z0 + hw, z1: -EDGE, at: l.at, side: l.side };
    if (l.side === 's') return { axis: 'z', w, x0: l.at - w / 2, x1: l.at + w / 2, z0: EDGE, z1: HWY.z1 - hw, at: l.at, side: l.side };
    if (l.side === 'w') return { axis: 'x', w, x0: HWY.x0 + hw, x1: -EDGE, z0: l.at - w / 2, z1: l.at + w / 2, at: l.at, side: l.side };
    return { axis: 'x', w, x0: EDGE, x1: HWY.x1 - hw, z0: l.at - w / 2, z1: l.at + w / 2, at: l.at, side: l.side };
  });
}

/**
 * Footpaths outside the street grid for pedestrians: the beach promenade (split by the causeway and
 * the canal, and kept clear of the highway) and the pier out to the Ferris wheel.
 * Returns [{ pts: [[x, z], ...], y, side: [nx, nz] }], side = the direction to step aside to.
 */
export function walkways() {
  const z = EDGE + 12;
  const hwyIn = HWY.x0 + HWY.w / 2 + 10;
  const cause = linkRoads().find((l) => l.side === 's');
  const runs = [[hwyIn, cause.x0 - 4], [cause.x1 + 4, CANAL_X - CW - 6]];
  const pierX = (PIER.x0 + PIER.x1) / 2;
  const out = runs.map(([x0, x1]) => {
    const pts = [];
    const n = Math.max(1, Math.round((x1 - x0) / 40));
    for (let i = 0; i <= n; i++) pts.push([x0 + ((x1 - x0) * i) / n, z]);
    if (pierX > x0 && pierX < x1) { pts.push([pierX, z]); pts.sort((a, b) => a[0] - b[0]); }
    return { pts, y: 0.02, side: [0, 1] };
  });
  out.push({ pts: [[pierX, z], [pierX, SHORE_Z], [pierX, PIER.z1 - 45]], y: 0.06, side: [1, 0] });
  return out;
}

/** Distance from (x, z) to the highway centreline. */
export function distToHighway(x, z, path = highwayPath()) {
  let best = Infinity;
  for (let k = 0; k < path.length - 1; k++) {
    const [ax, az] = path[k], [bx, bz] = path[k + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export class Coast {
  constructor(scene, physics, city) {
    this.scene = scene;
    this.physics = physics;
    this.city = city;
    this.rand = city.rand;
    this.path = highwayPath();
    this.links = linkRoads();
    this.wheelAngle = 0;
    const plain = city.b.plain;
    this.plain = plain;

    this.buildGround();
    this.buildCanalMouth();
    this.buildSeaWall();
    this.buildHighway();
    this.buildLinks();
    this.buildBridgeTowers();
    this.buildPier();
    this.buildPort();
    this.buildBeachLife();
    this.buildBoundary();
    this.buildCountryTrees();
    this.buildHills();
  }

  // ------------------------------------------------------------------
  /** Top-facing quad from four corners in any order around the edge (fixes the winding itself). */
  topQuad(builder, a, b, c, d, color, uvs) {
    const cross = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
    const uv = uvs || [a[0] / 8, -a[2] / 8, b[0] / 8, -b[2] / 8, c[0] / 8, -c[2] / 8, d[0] / 8, -d[2] / 8];
    if (cross > 0) builder.quad(a, d, c, b, [0, 1, 0], [uv[0], uv[1], uv[6], uv[7], uv[4], uv[5], uv[2], uv[3]], color);
    else builder.quad(a, b, c, d, [0, 1, 0], uv, color);
  }

  groundPlane(x0, x1, z0, z1, y, mat) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2), mat);
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    m.receiveShadow = true;
    this.scene.add(m);
    return m;
  }

  buildGround() {
    const p = this.physics;
    const box = (x0, x1, z0, z1, surface, top = 0) => p.addStaticBox((x0 + x1) / 2, top - 1.5, (z0 + z1) / 2, (x1 - x0) / 2, 1.5, (z1 - z0) / 2, surface);
    const c0 = CANAL_X - CW, c1 = CANAL_X + CW;
    // Colliders (only inside the world boundary)
    box(WL.x0, WL.x1, WL.z0, -EDGE, SURFACES.grass);
    box(WL.x0, -EDGE, -EDGE, EDGE, SURFACES.grass);
    box(EDGE, WL.x1, -EDGE, EDGE, SURFACES.grass);
    box(WL.x0, c0, EDGE, SHORE_Z, SURFACES.sand);
    box(c1, PORT.x0, EDGE, SHORE_Z, SURFACES.sand);
    box(PORT.x0, PORT.x1, EDGE, SHORE_Z, SURFACES.concrete, 0.02);
    box(PORT.x1, WL.x1, EDGE, SHORE_Z, SURFACES.sand);
    p.addStaticBox(CANAL_X, -CANAL_DEPTH - 0.5, (EDGE + SHORE_Z) / 2, CW, 0.5, (SHORE_Z - EDGE) / 2, SURFACES.sand); // canal bed
    p.addStaticBox((WL.x0 + WL.x1) / 2, SEA_Y - 2.7, (SHORE_Z + WL.z1) / 2, (WL.x1 - WL.x0) / 2, 0.5, (WL.z1 - SHORE_Z) / 2, SURFACES.sand); // sea floor

    // Visuals (out to the horizon). Pushed back in depth so roads and pads drawn on top never flicker.
    const far = 1600;
    const off = { polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 };
    // One material for all the open ground: it works out grass, dirt, gravel and sand from the position.
    const land = (this.land = terrainMaterial(off));
    this.groundPlane(-far, far, -far, -EDGE, 0, land);
    this.groundPlane(-far, -EDGE, -EDGE, EDGE, 0, land);
    this.groundPlane(EDGE, far, -EDGE, EDGE, 0, land);
    this.groundPlane(-far, c0, EDGE, SHORE_Z, 0, land);
    this.groundPlane(c1, PORT.x0, EDGE, SHORE_Z, 0, land);
    this.groundPlane(PORT.x1, far, EDGE, SHORE_Z, 0, land);
    const apron = new MeshBuilder().use(SURF.concrete);
    apron.flat((PORT.x0 + PORT.x1) / 2, 0.02, (PORT.z0 + PORT.z1) / 2, PORT.x1 - PORT.x0, PORT.z1 - PORT.z0, col(0xa8a398));
    const am = new THREE.Mesh(apron.build(), worldMaterial(off));
    am.receiveShadow = true;
    this.scene.add(am);
    // The sea and its bed.
    this.sea = this.groundPlane(-far, far, SHORE_Z - 1, 760, SEA_Y, waterMaterial({ color: 0x1d6a80, metalness: 0 }));
    this.groundPlane(-far, far, SHORE_Z - 1, 760, SEA_Y - 2.2, new THREE.MeshStandardMaterial({ color: 0x1b5a6e, roughness: 1 }));
  }

  /** The canal continues from under the south ring road, across the beach and into the sea. */
  buildCanalMouth() {
    const c0 = CANAL_X - CW, c1 = CANAL_X + CW, z0 = EDGE, z1 = SHORE_Z;
    const stone = tinted(0xb7a88f, SURF.stone), dark = col(0x141a1f), rail = tinted(0x2f4f5a, SURF.paint);
    const depth = CANAL_DEPTH;
    for (const x of [c0, c1]) this.plain.box(x + (x === c0 ? -0.4 : 0.4), -depth / 2 + 0.05, (z0 + z1) / 2, 0.8, depth + 0.1, z1 - z0, stone);
    this.plain.box(CANAL_X, SEA_Y + 0.6, z0 + 0.04, CANAL_W - 6, 1.4, 0.05, dark, { top: false }); // culvert mouth under the ring road
    this.plain.box(CANAL_X, -depth / 2, z0 + 0.02, CANAL_W, depth, 0.02, stone, { top: false });
    this.city.b.water.box(CANAL_X, SEA_Y, (z0 + z1) / 2, CANAL_W, 0.02, z1 - z0, col(0x2a93b8), { sides: false });
    for (const x of [c0 - 0.4, c1 + 0.4]) {
      const mz = (z0 + z1) / 2, len = z1 - z0;
      this.plain.box(x, 1.0, mz, 0.1, 0.1, len, rail);
      this.plain.box(x, 0.55, mz, 0.06, 0.06, len, rail);
      for (let t = 0; t <= len; t += 2.5) this.plain.box(x, 0.5, z0 + t, 0.09, 1.0, 0.09, rail);
      this.physics.addStaticBox(x, 0.6, mz, 0.12, 0.6, len / 2, SURFACES.concrete, 0, 0.4);
    }
  }

  /** Low stone sea wall along the shore, open where the canal, the pier and the bridges reach the water. */
  buildSeaWall() {
    const gaps = [[CANAL_X - CW - 0.5, CANAL_X + CW + 0.5], [PIER.x0, PIER.x1], [HWY.x0 - HWY.w / 2 - 1, HWY.x0 + HWY.w / 2 + 1], [HWY.x1 - HWY.w / 2 - 1, HWY.x1 + HWY.w / 2 + 1]];
    for (const l of this.links) if (l.side === 's') gaps.push([l.x0 - 1, l.x1 + 1]);
    gaps.sort((a, b) => a[0] - b[0]);
    let cur = WL.x0;
    const stone = tinted(0xc9b892, SURF.stone);
    const piece = (a, b) => {
      if (b - a < 0.5) return;
      this.plain.box((a + b) / 2, (0.9 + SEA_Y - 1) / 2, SHORE_Z + 0.4, b - a, 0.9 - SEA_Y + 1, 0.8, stone);
      this.physics.addStaticBox((a + b) / 2, 0.45, SHORE_Z + 0.4, (b - a) / 2, 0.45, 0.4, SURFACES.concrete, 0, 0.4);
    };
    for (const [a, b] of gaps) { piece(cur, a); cur = Math.max(cur, b); }
    piece(cur, WL.x1);
  }

  // ------------------------------------------------------------------
  buildHighway() {
    const P = this.path, hw = HWY.w / 2;
    const asphalt = this.city.b.asphalt, mark = this.city.b.marking, plain = this.plain;
    const white = col(0xf2f2f2), yellow = col(0xf2c418), steel = tinted(0xb8bec4, SURF.steel), concrete = col(0xcfcac0);
    const cx = (HWY.x0 + HWY.x1) / 2, cz = (HWY.z0 + HWY.z1) / 2;
    // Miter normals at each vertex (pointing to the left of travel).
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
    const off = (k, o, y) => [P[k][0] + vN[k][0] * o, y, P[k][1] + vN[k][1] * o];
    const strip = (builder, o0, o1, y, color, k0 = 0, k1 = n, uv = null) => {
      for (let k = k0; k < k1; k++) this.topQuad(builder, off(k, o0, y), off(k, o1, y), off(k + 1, o1, y), off(k + 1, o0, y), color, uv);
    };
    // Which side of the centreline is the inside of the loop?
    const insideSign = (k) => {
      const mx = (P[k][0] + P[k + 1][0]) / 2, mz = (P[k][1] + P[k + 1][1]) / 2;
      return Math.sign(segN[k][0] * (cx - mx) + segN[k][1] * (cz - mz)) || 1;
    };
    // uv = metres across and along the road, so the wheel tracks follow the bends (vSurf 1 = strip, seed > 20 = 3.5 m lanes)
    asphalt.use(1, 24);
    strip(asphalt, -hw, hw, DECK_Y, col(0xffffff), 0, n, [-hw, 0, hw, 0, hw, 10, -hw, 10]);
    // Solid lines: edges and either side of the median.
    for (const o of [-11.5, 11.5]) strip(mark, o - 0.08, o + 0.08, DECK_Y + 0.012, white, 0, n, [0, 0, 1, 0, 1, 1, 0, 1]);
    for (const o of [-0.95, 0.95]) strip(mark, o - 0.07, o + 0.07, DECK_Y + 0.012, yellow, 0, n, [0, 0, 1, 0, 1, 1, 0, 1]);

    // Junction points where the link roads meet the inner edge.
    const junctions = this.links.map((l) => (l.side === 'n' ? [l.at, HWY.z0] : l.side === 's' ? [l.at, HWY.z1] : l.side === 'w' ? [HWY.x0, l.at] : [HWY.x1, l.at]));
    this.junctions = junctions;
    const p = this.physics;
    let lampAt = 0;
    for (let k = 0; k < n; k++) {
      const [ax, az] = P[k], [bx, bz] = P[k + 1];
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
      const yaw = Math.atan2(dx, dz);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const [nx, nz] = segN[k];
      const inS = insideSign(k);
      const overWater = Math.max(az, bz) > SHORE_Z;
      // Deck collider (slightly longer than the segment so the corner pieces overlap) and its sides.
      p.addStaticBox(mx, DECK_Y - 1, mz, hw + 1, 1, len / 2 + 2, SURFACES.asphalt, yaw);
      plain.box(mx, DECK_Y - 0.4, mz, HWY.w, 0.8, len + 0.6, concrete, { top: false, rotY: yaw });
      if (overWater) {
        for (let t = 0; t < len; t += 28) {
          const px = ax + ux * t, pz = az + uz * t;
          plain.box(px, (SEA_Y - 2.4 + DECK_Y - 0.8) / 2, pz, 3, DECK_Y - 0.8 - SEA_Y + 2.4, HWY.w - 6, concrete, { rotY: yaw, top: false });
        }
      }
      // Gaps (distances along this segment) at the link junctions.
      const gapsHere = [];
      for (const [jx, jz] of junctions) {
        const t = (jx - ax) * ux + (jz - az) * uz, d = Math.abs((jx - ax) * nx + (jz - az) * nz);
        if (d < 1 && t > -20 && t < len + 20) gapsHere.push(t);
      }
      const pieces = (gap) => {
        const out = [];
        let cur = 0;
        for (const t of gapsHere.sort((a, b) => a - b)) { if (t - gap > cur) out.push([cur, t - gap]); cur = Math.max(cur, t + gap); }
        if (len > cur) out.push([cur, len]);
        return out;
      };
      const run = (o, t0, t1, hx, hy, y, color, collide = true) => {
        const l = t1 - t0;
        if (l < 0.3) return;
        const px = ax + ux * (t0 + l / 2) + nx * o, pz = az + uz * (t0 + l / 2) + nz * o;
        plain.box(px, y, pz, hx * 2, hy * 2, l + 0.2, color, { rotY: yaw });
        if (collide) p.addStaticBox(px, y, pz, hx, hy, l / 2, SURFACES.concrete, yaw, 0.3);
      };
      // Median barrier (with a gap at the junctions so you can turn either way) and guard rails.
      for (const [t0, t1] of pieces(16)) run(0, t0, t1, 0.3, 0.45, DECK_Y + 0.45, concrete);
      run(-inS * (hw + 0.3), 0, len, 0.12, 0.4, DECK_Y + 0.4, steel); // outer rail
      for (const [t0, t1] of pieces(10)) run(inS * (hw + 0.3), t0, t1, 0.12, 0.4, DECK_Y + 0.4, steel); // inner rail
      // Dashed lane lines.
      for (const o of [-8, -4.5, 4.5, 8]) {
        for (let t = 2; t < len - 3; t += 10) {
          mark.flat(ax + ux * (t + 1.5) + nx * o, DECK_Y + 0.012, az + uz * (t + 1.5) + nz * o, 0.14, 3, white, yaw);
        }
      }
      // Street lamps along the outside edge.
      let t = lampAt;
      for (; t < len; t += 60) {
        const o = -inS * (hw + 1.0);
        const lx = ax + ux * t + nx * o, lz = az + uz * t + nz * o;
        const ix = nx * inS, iz = nz * inS; // from the outer edge towards the road
        this.city.lampPositions.push([lx, lz, Math.atan2(-ix, -iz), DECK_Y]);
      }
      lampAt = t - len; // carry the spacing over to the next segment
    }
  }

  buildLinks() {
    const asphalt = this.city.b.asphalt, mark = this.city.b.marking, plain = this.plain;
    const white = col(0xf2f2f2), yellow = col(0xf2c418), steel = tinted(0xb8bec4, SURF.steel), concrete = col(0xcfcac0);
    for (const l of this.links) {
      const { x0, x1, z0, z1 } = l;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = x1 - x0, sz = z1 - z0;
      this.physics.addStaticBox(cx, DECK_Y - 1, cz, sx / 2, 1, sz / 2, SURFACES.asphalt);
      asphalt.use(1, 16);
      const h = l.w / 2;
      this.topQuad(asphalt, [x0, DECK_Y, z0], [x1, DECK_Y, z0], [x1, DECK_Y, z1], [x0, DECK_Y, z1], col(0xffffff), l.axis === 'z' ? [-h, 0, h, 0, h, 9, -h, 9] : [-h, 0, -h, 9, h, 9, h, 0]);
      plain.box(cx, DECK_Y - 0.4, cz, sx, 0.8, sz, concrete, { top: false });
      const alongZ = l.axis === 'z';
      const a0 = alongZ ? z0 : x0, a1 = alongZ ? z1 : x1, c = alongZ ? cx : cz, len = a1 - a0;
      const put = (o, along, w, ln, color) => (alongZ ? mark.flat(c + o, DECK_Y + 0.012, along, w, ln, color) : mark.flat(along, DECK_Y + 0.012, c + o, ln, w, color));
      put(-0.18, (a0 + a1) / 2, 0.12, len, yellow);
      put(0.18, (a0 + a1) / 2, 0.12, len, yellow);
      for (const o of [-l.w / 2 + 0.6, l.w / 2 - 0.6]) put(o, (a0 + a1) / 2, 0.12, len, white);
      if (l.w >= 16) for (const o of [-4, 4]) for (let s = a0 + 4; s < a1 - 4; s += 9) put(o, s + 1.5, 0.12, 3, white);
      // Rails where the link runs over the water.
      if (l.side === 's') {
        const w0 = SHORE_Z, w1 = z1;
        for (const x of [x0 - 0.3, x1 + 0.3]) {
          plain.box(x, DECK_Y + 0.4, (w0 + w1) / 2, 0.24, 0.8, w1 - w0, steel);
          this.physics.addStaticBox(x, DECK_Y + 0.4, (w0 + w1) / 2, 0.12, 0.4, (w1 - w0) / 2, SURFACES.concrete, 0, 0.3);
        }
        for (let z = w0 + 10; z < w1; z += 24) plain.box(cx, (SEA_Y - 2.4 + DECK_Y - 0.8) / 2, z, sx - 4, DECK_Y - 0.8 - SEA_Y + 2.4, 3, concrete, { top: false });
      }
      for (let s = a0 + 20; s < a1 - 10; s += 40) {
        for (const sgn of [-1, 1]) {
          const o = sgn * (l.w / 2 + 1.0);
          const [lx, lz] = alongZ ? [c + o, s] : [s, c + o];
          const [ix, iz] = alongZ ? [-sgn, 0] : [0, -sgn];
          this.city.lampPositions.push([lx, lz, Math.atan2(-ix, -iz), DECK_Y]);
        }
      }
    }
  }

  /** Cable-stayed towers where the south leg of the highway crosses the canal mouth. */
  buildBridgeTowers() {
    const x = CANAL_X, z = HWY.z1, hw = HWY.w / 2, H = 52;
    const white = col(0xeceae4);
    for (const s of [-1, 1]) {
      const tz = z + s * (hw + 2.2);
      this.plain.box(x, (SEA_Y - 2.4 + H) / 2, tz, 3.2, H - SEA_Y + 2.4, 3.2, white);
      this.plain.box(x, H + 2, tz, 2, 4, 2, col(0xd94a3d));
      this.physics.addStaticBox(x, H / 2, tz, 1.6, H / 2, 1.6, SURFACES.concrete);
    }
    this.plain.box(x, H - 3, z, 2.4, 2.4, HWY.w + 6, white);
    this.plain.box(x, 14, z, 2.4, 1.6, HWY.w + 6, white);
    const pts = [];
    for (const s of [-1, 1]) {
      const tz = z + s * (hw + 2.2);
      for (let k = 1; k <= 7; k++) {
        for (const dir of [-1, 1]) {
          pts.push(x, H - 4 - k * 1.6, tz, x + dir * k * 13, DECK_Y + 1, z + s * (hw + 0.3));
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xf4f1ea })));
  }

  // ------------------------------------------------------------------
  buildPier() {
    const { x0, x1, z0, z1 } = PIER;
    const wood = tinted(0xa57a52, SURF.wood), dark = tinted(0x6b4a2f, SURF.wood), rail = tinted(0xf2efe6, SURF.wood);
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    this.plain.box(cx, -0.3, cz, x1 - x0, 0.68, z1 - z0, wood);
    for (let z = z0 + 1; z < z1; z += 1.6) this.city.b.marking.flat(cx, 0.045, z, x1 - x0, 0.06, dark);
    this.physics.addStaticBox(cx, -0.5, cz, (x1 - x0) / 2, 0.54, (z1 - z0) / 2, SURFACES.concrete);
    for (let z = SHORE_Z + 6; z < z1; z += 8) for (const x of [x0 + 1, x1 - 1]) this.plain.box(x, (SEA_Y - 2.4 - 0.6) / 2, z, 0.6, -0.6 - SEA_Y + 2.4, 0.6, dark);
    const railRun = (ax, az, bx, bz) => {
      const alongX = Math.abs(bx - ax) > Math.abs(bz - az), len = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      this.plain.box(mx, 1.05, mz, alongX ? len : 0.12, 0.12, alongX ? 0.12 : len, rail);
      for (let t = 0; t <= len; t += 2) this.plain.box(ax + ((bx - ax) * t) / len, 0.55, az + ((bz - az) * t) / len, 0.1, 1, 0.1, rail);
      this.physics.addStaticBox(mx, 0.6, mz, alongX ? len / 2 : 0.12, 0.6, alongX ? 0.12 : len / 2, SURFACES.concrete, 0, 0.3);
    };
    railRun(x0 + 0.2, SHORE_Z + 1, x0 + 0.2, z1 - 0.2);
    railRun(x1 - 0.2, SHORE_Z + 1, x1 - 0.2, z1 - 0.2);
    railRun(x0 + 0.2, z1 - 0.2, x1 - 0.2, z1 - 0.2);
    // Food stalls along the pier.
    for (const [z, c] of [[SHORE_Z + 14, 0xff5fa2], [SHORE_Z + 30, 0x3fc9d8], [SHORE_Z + 44, 0xf2c14e]]) {
      this.plain.box(x0 + 2.4, 1.3, z, 3, 2.6, 4, tinted(c, SURF.wood));
      this.plain.box(x0 + 2.6, 2.75, z, 3.6, 0.2, 4.6, tinted(0xf8f6f0, SURF.wood));
      this.physics.addStaticBox(x0 + 2.4, 1.3, z, 1.5, 1.3, 2, SURFACES.concrete);
    }
    this.buildFerrisWheel();
  }

  buildFerrisWheel() {
    const W = WHEEL;
    const g = (this.wheel = new THREE.Group());
    g.position.set(W.x, W.hub, W.z);
    const frame = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.5, metalness: 0.3 });
    const glowPink = new THREE.MeshBasicMaterial({ color: 0xff5fb0, toneMapped: false });
    const glowCyan = new THREE.MeshBasicMaterial({ color: 0x5ff2ff, toneMapped: false });
    const spin = (this.wheelSpin = new THREE.Group());
    g.add(spin);
    for (const s of [-1.3, 1.3]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(W.r, 0.3, 6, 64), s < 0 ? glowPink : glowCyan);
      rim.position.z = s;
      spin.add(rim);
      const inner = new THREE.Mesh(new THREE.TorusGeometry(W.r * 0.55, 0.2, 5, 40), frame);
      inner.position.z = s;
      spin.add(inner);
    }
    const spokeGeo = new THREE.BoxGeometry(0.16, W.r * 2, 0.16);
    for (let k = 0; k < 8; k++) {
      for (const s of [-1.3, 1.3]) {
        const sp = new THREE.Mesh(spokeGeo, frame);
        sp.rotation.z = (k / 8) * Math.PI;
        sp.position.z = s;
        spin.add(sp);
      }
    }
    spin.add(new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 3.4, 12).rotateX(Math.PI / 2), frame));
    // Gondolas stay upright: an instanced mesh whose positions follow the rim.
    this.gondolaCount = 16;
    this.gondolas = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 1.9, 2).translate(0, -1.6, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), this.gondolaCount);
    const gc = [0xe74c3c, 0xf2c14e, 0x3fc9d8, 0x8f6bd6, 0x5dbb63, 0xff8a3d];
    for (let k = 0; k < this.gondolaCount; k++) this.gondolas.setColorAt(k, col(gc[k % gc.length]));
    g.add(this.gondolas);
    this.updateWheel(0);
    // A-frame legs on the pier deck (colliders at the feet; cars pass underneath between them).
    const legGeo = new THREE.BoxGeometry(0.7, 1, 0.7);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const fx = W.x + sx * 6.6, fz = W.z + sz * 3.2;
        const top = new THREE.Vector3(W.x + sx * 0.4, W.hub, W.z + sz * 1.6), foot = new THREE.Vector3(fx, 0, fz);
        const leg = new THREE.Mesh(legGeo, frame);
        leg.scale.y = top.distanceTo(foot);
        leg.position.copy(top).add(foot).multiplyScalar(0.5);
        leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(foot).normalize());
        leg.castShadow = true;
        this.scene.add(leg);
        this.physics.addStaticBox(fx, 1.5, fz, 0.5, 1.5, 0.5, SURFACES.concrete);
      }
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(g);
  }

  updateWheel(dt) {
    this.wheelAngle += dt * 0.12;
    this.wheelSpin.rotation.z = this.wheelAngle;
    const m = new THREE.Matrix4();
    for (let k = 0; k < this.gondolaCount; k++) {
      const a = this.wheelAngle + (k / this.gondolaCount) * Math.PI * 2;
      m.makeTranslation(Math.cos(a) * WHEEL.r, Math.sin(a) * WHEEL.r, 0);
      this.gondolas.setMatrixAt(k, m);
    }
    this.gondolas.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------------
  /** Ironworks Port: container stacks on the quay, two ship-to-shore cranes and a moored cargo ship. */
  buildPort() {
    const city = this.city;
    const { x0, x1, z0, z1 } = PORT;
    city.cur = city.chunk(x0 + 10, z0 + 10);
    for (let x = x0 + 18; x < x1 - 14; x += 30) {
      for (const z of [z0 + 14, z0 + 30]) {
        if (Math.abs(x - 430) < 18 && z === z0 + 14) continue; // keep a lane open
        city.containerStack(x, z, 0, 1 + Math.floor(this.rand() * 3));
      }
    }
    const blue = tinted(0x2e6fa8, SURF.paint), red = tinted(0xd94a3d, SURF.paint);
    for (const cx of [320, 400]) {
      for (const sx of [-1, 1]) {
        for (const zz of [z1 - 18, z1 - 4]) {
          this.plain.box(cx + sx * 8, 14, zz, 1.4, 28, 1.4, blue);
          this.physics.addStaticBox(cx + sx * 8, 14, zz, 0.7, 14, 0.7, SURFACES.concrete);
        }
      }
      this.plain.box(cx, 29, z1 + 6, 3, 2.4, 60, red); // boom over the water
      this.plain.box(cx, 26.5, z1 - 11, 18, 2.4, 2, blue);
      this.plain.box(cx, 32, z1 - 14, 6, 4, 6, tinted(0xf2efe6, SURF.corrugated)); // machinery house
    }
    // Cargo ship alongside the quay.
    const sx0 = 290, sx1 = 440, sz = z1 + 16, hull = tinted(0x1f3f63, SURF.paint);
    this.plain.box((sx0 + sx1) / 2, SEA_Y + 2.2, sz, sx1 - sx0, 7.5, 24, hull);
    this.plain.box((sx0 + sx1) / 2, SEA_Y - 1.4, sz, sx1 - sx0 - 2, 0.6, 24.2, tinted(0xb03a2e, SURF.paint));
    this.plain.box(sx1 - 12, SEA_Y + 11, sz, 14, 10, 18, tinted(0xf2efe6, SURF.paint + FACADE.office), { cell: [2.4, 2.8], topSurf: SURF.paint });
    this.plain.box(sx1 - 14, SEA_Y + 18, sz, 3, 6, 3, tinted(0xd94a3d, SURF.paint));
    this.physics.addStaticBox((sx0 + sx1) / 2, SEA_Y + 2.2, sz, (sx1 - sx0) / 2, 3.75, 12, SURFACES.concrete);
    const r = this.rand;
    for (let x = sx0 + 8; x < sx1 - 26; x += 12.6) {
      for (const o of [-6, -3.4, -0.8, 1.8, 4.4]) {
        const h = 1 + Math.floor(r() * 3);
        for (let k = 0; k < h; k++) this.plain.box(x, SEA_Y + 6.2 + k * 2.6, sz + o, 12.2, 2.55, 2.45, tinted([0xc0392b, 0x2e6fa8, 0xe67e22, 0x16a085, 0xd4ac0d][Math.floor(r() * 5)], SURF.corrugated));
      }
    }
  }

  /** Palms along the beach promenade, umbrellas and lifeguard towers. */
  buildBeachLife() {
    const r = this.rand;
    const blocked = (x, z, m = 3) => inPlace(x, z, m)
      || (x > CANAL_X - CW - m && x < CANAL_X + CW + m)
      || (x > PORT.x0 - m && x < PORT.x1 + m)
      || (x > PIER.x0 - m && x < PIER.x1 + m)
      || this.links.some((l) => x > l.x0 - m && x < l.x1 + m && z > l.z0 - m && z < l.z1 + m)
      || distToHighway(x, z, this.path) < HWY.w / 2 + m;
    for (let x = WL.x0 + 30; x < WL.x1 - 30; x += 14) {
      const z = EDGE + 6 + (r() - 0.5) * 2;
      if (!blocked(x, z)) this.city.palmPositions.push([x, z, 0.9 + r() * 0.35, 0]);
    }
    // Umbrellas: instanced canopy + pole, thin pole collider.
    const spots = [];
    for (let k = 0; k < 140; k++) {
      const x = WL.x0 + 40 + r() * (WL.x1 - WL.x0 - 80), z = EDGE + 26 + r() * (SHORE_Z - EDGE - 34);
      if (!blocked(x, z, 4)) spots.push([x, z]);
    }
    const canopy = new THREE.InstancedMesh(new THREE.ConeGeometry(1.7, 0.7, 8).translate(0, 2.4, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }), spots.length);
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 4).translate(0, 1.2, 0), new THREE.MeshStandardMaterial({ color: 0xeeeeee }), spots.length);
    const towel = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 2).rotateX(-Math.PI / 2).translate(1.6, 0.02, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), spots.length);
    const cc = [0xff5f6d, 0xffc94d, 0x3fc9d8, 0xff8ad8, 0x6be08a, 0xffffff];
    const d = new THREE.Object3D();
    spots.forEach(([x, z], i) => {
      d.position.set(x, 0, z); d.rotation.set(0, r() * 6.28, 0); d.updateMatrix();
      canopy.setMatrixAt(i, d.matrix); pole.setMatrixAt(i, d.matrix); towel.setMatrixAt(i, d.matrix);
      canopy.setColorAt(i, col(cc[i % cc.length])); towel.setColorAt(i, col(cc[(i + 2) % cc.length]));
      this.physics.addStaticCylinder(x, 1.2, z, 1.2, 0.08, SURFACES.default);
    });
    canopy.castShadow = true;
    this.scene.add(canopy, pole, towel);
    // Lifeguard towers.
    for (const x of [-200, 120, -420]) {
      const z = SHORE_Z - 16;
      if (blocked(x, z, 4)) continue;
      this.plain.box(x, 3.2, z, 3.2, 2.2, 3.2, tinted(0xf26b5b, SURF.wood));
      this.plain.box(x, 4.5, z, 3.8, 0.3, 3.8, tinted(0xf8f6f0, SURF.wood));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.plain.box(x + sx * 1.3, 1.05, z + sz * 1.3, 0.2, 2.1, 0.2, tinted(0xf8f6f0, SURF.wood));
      this.physics.addStaticBox(x, 2.25, z, 1.6, 2.25, 1.6, SURFACES.concrete);
    }
  }

  buildBoundary() {
    const p = this.physics;
    const wall = (x0, x1, z0, z1, visible) => {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = Math.max(1, (x1 - x0) / 2), hz = Math.max(1, (z1 - z0) / 2);
      p.addStaticBox(cx, 2, cz, hx, 4, hz, SURFACES.concrete);
      if (visible) this.plain.box(cx, 1, cz, hx * 2, 2, hz * 2, col(0x8f9a86));
    };
    wall(WL.x0, WL.x1, WL.z0 - 1, WL.z0 + 1, true);
    wall(WL.x0 - 1, WL.x0 + 1, WL.z0, SHORE_Z, true);
    wall(WL.x1 - 1, WL.x1 + 1, WL.z0, SHORE_Z, true);
    // Out at sea the limit is invisible (open water to the horizon).
    wall(WL.x0 - 1, WL.x0 + 1, SHORE_Z, WL.z1, false);
    wall(WL.x1 - 1, WL.x1 + 1, SHORE_Z, WL.z1, false);
    wall(WL.x0, WL.x1, WL.z1 - 1, WL.z1 + 1, false);
  }

  /**
   * Low hills on the horizon inland, beyond the boundary wall: scenery only, out of reach, no colliders.
   * One height field in three strips; the ground material puts rock on the steep faces and grass on the rest.
   */
  buildHills() {
    const h2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
    const vn = (x, z) => {
      const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
      return (h2(i, j) * (1 - u) + h2(i + 1, j) * u) * (1 - v) + (h2(i, j + 1) * (1 - u) + h2(i + 1, j + 1) * u) * v;
    };
    const height = (x, z) => {
      const out = Math.max(WL.x0 - x, x - WL.x1, WL.z0 - z) - 30; // metres beyond the wall
      if (out <= 0) return -0.6;
      const rise = Math.min(1, out / 260), sea = Math.min(1, Math.max(0, (EDGE - 60 - z) / 260));
      const ridge = 1 - Math.abs(2 * vn(x / 170 + 5, z / 170 + 9) - 1), n = 0.5 * ridge + 0.3 * vn(x / 74, z / 74) + 0.14 * vn(x / 31, z / 31) + 0.06 * vn(x / 13, z / 13);
      return -0.6 + 175 * rise * rise * (3 - 2 * rise) * sea * Math.max(0, n - 0.2);
    };
    const strip = (x0, x1, z0, z1) => {
      const nx = Math.round((x1 - x0) / 15), nz = Math.round((z1 - z0) / 15);
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i)));
      g.computeVertexNormals();
      this.scene.add(new THREE.Mesh(g, this.land));
    };
    const R = 1350;
    strip(-R, R, -R, WL.z0);
    strip(-R, WL.x0, WL.z0, EDGE);
    strip(WL.x1, R, WL.z0, EDGE);
  }

  /** Trees in the countryside around the city, clear of the roads, the forecourts and the walls. */
  buildCountryTrees() {
    const r = this.rand;
    for (let k = 0; k < 700; k++) {
      const x = WL.x0 + 6 + r() * (WL.x1 - WL.x0 - 12);
      const z = WL.z0 + 6 + r() * (EDGE - WL.z0 - 6);
      const s = 1 + r() * 0.8;
      if (Math.abs(x) < EDGE + 8 && z > -EDGE - 8) continue; // the city
      if (inPlace(x, z, 5)) continue;
      if (distToHighway(x, z, this.path) < HWY.w / 2 + 8) continue;
      if (this.links.some((l) => x > l.x0 - 6 && x < l.x1 + 6 && z > l.z0 - 6 && z < l.z1 + 6)) continue;
      this.city.treePositions.push([x, z, s, true]);
    }
  }

  update(dt) {
    this.updateWheel(dt);
  }
}

export { HALF };
