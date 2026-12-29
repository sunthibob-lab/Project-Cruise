import * as THREE from 'three';
import { MeshBuilder, tinted } from './MeshBuilder.js';
import { SURFACES } from '../physics/PhysicsWorld.js';
import { SURF, worldMaterial, roadMaterial, markingMaterial, waterMaterial } from '../gfx/WorldMaterial.js';
import { glows } from '../gfx/Glow.js';
import { foliageMaterial, treeGeometry, palmGeometry } from './Foliage.js';
import { TrafficLights } from './TrafficLights.js';
import { LANE_OFFSETS } from '../traffic/Route.js';
import { RoadProps } from './RoadProps.js';
import { computeLayBys, slabPieces, ParkedCars, BAY_DEPTH, SLOT_LEN, BAY_SLOTS } from './Parking.js';
import { SIGN_NAMES } from './Signs.js';
import { CityParts } from './CityParts.js';
import { Buildings, rng } from './Buildings.js';
import { Coast } from './Coast.js';

// ---- Layout ----
import { ROAD, BLOCK, PITCH, SIDEWALK, CURB, GRID, HALF, EDGE, lineAt, CANAL_X, CANAL_W, CANAL_DEPTH, SEA_Y } from './Layout.js';
import { blockType, districtOf } from './Districts.js';
export { ROAD, BLOCK, PITCH, SIDEWALK, CURB, GRID };

const col = (hex) => new THREE.Color(hex);
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

// The city is split into square chunks of 2 x 2 blocks; each chunk gets its own meshes so the
// renderer can skip the ones behind the camera (frustum culling) instead of drawing the whole city.
const CHUNK = 2 * PITCH;
const NCHUNK = Math.ceil((2 * EDGE) / CHUNK);
const CW = CANAL_W / 2; // half width of the canal channel

const SIGN_LIGHT = [0xff3d9a, 0x3df2ff, 0xffe03d, 0x5dff7a, 0xff8a3d, 0xb77dff].map(col); // same order as the sign colours
const GRASS = 0x5f7f36;
const SIDEWALK_COLOR = {
  downtown: 0xb4b2ad, neon: 0xb9ab92, canal: 0xb5a68c, strand: 0xc6b592, ironworks: 0x9f9b93, heights: 0xb6b3ac, oldtown: 0xb7a98f,
};
// Districts that line their sidewalks with palms (the others get round-canopy trees or nothing).
const PALM_DISTRICTS = new Set(['downtown', 'neon', 'strand', 'oldtown']);

/** Slatted wooden bench on steel feet. */
function benchGeometry() {
  const b = new MeshBuilder(), wood = tinted(0x7a5a3e, SURF.wood), steel = tinted(0x3a3f44, SURF.steel);
  for (let k = 0; k < 4; k++) b.box(0, 0.43, -0.21 + k * 0.14, 2, 0.05, 0.11, wood);
  for (let k = 0; k < 3; k++) b.box(0, 0.6 + k * 0.13, 0.3, 2, 0.1, 0.04, wood);
  for (const s of [-0.8, 0.8]) { b.box(s, 0.2, 0, 0.07, 0.4, 0.5, steel); b.box(s, 0.5, 0.33, 0.06, 0.8, 0.05, steel); }
  return b.build();
}

/**
 * Procedurally builds the city: static colliders, buildings made of instanced parts (Buildings.js, CityParts.js),
 * and pavements, canal walls and the like as merged meshes per chunk.
 */
export class City {
  constructor(scene, physics, seed = 1337) {
    this.scene = scene;
    this.physics = physics;
    this.rand = rng(seed);
    this.half = HALF;
    this.roadLines = []; // road centerlines (for spawns / traffic)
    for (let i = 0; i <= GRID; i++) this.roadLines.push(lineAt(i));

    // City-wide builders (flat, cheap geometry) ...
    this.b = {
      plain: new MeshBuilder(),
      marking: new MeshBuilder(),
      water: new MeshBuilder(),
      asphalt: new MeshBuilder(),
    };
    // ... and per-chunk builders for the sidewalks, canal walls, containers.
    this.chunks = new Map();
    this.cur = null; // chunk of the block being built
    this.signSpots = []; // for the light that signs and shop windows throw at night
    this.shopSpots = [];
    this.parts = new CityParts(scene);
    // Looks only: every building has its own random sequence, so the layout and colliders never depend on them.
    this.buildings = new Buildings(this.parts, seed, (s) => this.signSpots.push({ ...s, color: SIGN_LIGHT[s.k % SIGN_LIGHT.length] }), (s) => this.shopSpots.push(s));
    this.props = new THREE.Group(); // trees, lamps, benches
    scene.add(this.props);
    this.treePositions = [];
    this.palmPositions = [];
    this.lods = [];
    this.lampPositions = [];
    this.benchPositions = [];
    this.blockTypes = {};

    this.layBys = computeLayBys(this.roadLines, ROAD, BLOCK, GRID);
    this.buildGround();
    this.buildRoadMarkings();
    this.buildBayMarkings();
    this.trafficLights = new TrafficLights(scene, physics, this.roadLines, ROAD);
    this.parked = new ParkedCars(scene, physics, this.layBys);
    this.roadProps = new RoadProps(scene, physics, this.roadLines, ROAD, CURB, this.half, this.b.marking);
    this.buildBlocks();
    this.buildStreetParts();
    this.coast = new Coast(scene, physics, this);
    this.buildInstances();
    this.buildMeshes();
  }

  /** Builders of the chunk containing (x, z). */
  chunk(x, z) {
    const ci = Math.min(NCHUNK - 1, Math.max(0, Math.floor((x + EDGE) / CHUNK)));
    const cj = Math.min(NCHUNK - 1, Math.max(0, Math.floor((z + EDGE) / CHUNK)));
    const key = ci * NCHUNK + cj;
    let c = this.chunks.get(key);
    if (!c) {
      c = { plain: new MeshBuilder() };
      this.chunks.set(key, c);
    }
    return c;
  }

  // ------------------------------------------------------------------
  /** Asphalt rectangle (top at y = 0) with world-space UVs, so neighbouring pieces line up. */
  asphaltRect(x0, x1, z0, z1, collide = true) {
    if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
    if (collide) this.physics.addStaticBox((x0 + x1) / 2, -1.5, (z0 + z1) / 2, (x1 - x0) / 2, 1.5, (z1 - z0) / 2, SURFACES.asphalt);
    const s = 1 / 8;
    this.b.asphalt.quad([x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0], [0, 1, 0],
      [x0 * s, -z1 * s, x1 * s, -z1 * s, x1 * s, -z0 * s, x0 * s, -z0 * s], col(0xffffff));
  }

  buildGround() {
    // The city slab (top at y = 0) in pieces, leaving the canal channel open: everything west and east of
    // the channel, plus a strip under each street (and its sidewalks) where the street bridges the canal.
    const c0 = CANAL_X - CW, c1 = CANAL_X + CW;
    this.asphaltRect(-EDGE, c0, -EDGE, EDGE);
    this.asphaltRect(c1, EDGE, -EDGE, EDGE);
    for (let k = 0; k <= GRID; k++) {
      const z0 = Math.max(-EDGE, lineAt(k) - ROAD / 2 - SIDEWALK), z1 = Math.min(EDGE, lineAt(k) + ROAD / 2 + SIDEWALK);
      this.asphaltRect(c0, c1, z0, z1);
    }
    // Canal bed, well below the water, so a car that gets in rests on something.
    this.physics.addStaticBox(CANAL_X, -CANAL_DEPTH - 0.5, 0, CW, 0.5, EDGE, SURFACES.dirt);
  }

  buildRoadMarkings() {
    const m = this.b.marking;
    const white = col(0xf2f2f2), yellow = col(0xf2c418);
    const y = 0.012;
    const L = this.roadLines;
    for (const axis of ['x', 'z']) {
      for (let ci = 0; ci < L.length; ci++) {
        const c = L[ci];
        for (let k = 0; k < L.length - 1; k++) {
          const segK = k;
          const a = L[k] + ROAD / 2, b = L[k + 1] - ROAD / 2;
          const mid = (a + b) / 2, len = b - a;
          const put = (offset, along, w, l, color) => {
            if (axis === 'z') m.flat(c + offset, y, along, w, l, color);
            else m.flat(along, y, c + offset, l, w, color);
          };
          // Double yellow center line
          put(-0.18, mid, 0.12, len - 6, yellow);
          put(0.18, mid, 0.12, len - 6, yellow);
          // Dashed lane dividers
          for (const off of [-4, 4]) {
            for (let s = a + 6; s < b - 6; s += 9) put(off, s + 1.5, 0.12, 3, white);
          }
          // Edge lines
          put(-7.4, mid, 0.12, len - 6, white);
          put(7.4, mid, 0.12, len - 6, white);
          // Crosswalks + stop lines at both ends
          for (const [end, dir] of [[a, 1], [b, -1]]) {
            for (let s = -7; s <= 7; s += 1.2) put(s, end + dir * 1.8, 0.6, 3, white);
            // Stop line across the lanes that approach this end. Traffic heading towards the
            // intersection at this end drives on +offset on z roads and -offset on x roads
            // when it approaches the low end (dir > 0), and the opposite at the high end.
            const lowEnd = dir > 0;
            const side = axis === 'z' ? (lowEnd ? 1 : -1) : (lowEnd ? -1 : 1);
            const k = lowEnd ? segK : segK + 1; // index of the intersection at this end
            const ri = ci; // index of this road
            const signalised = k > 0 && k < GRID && ri > 0 && ri < GRID;
            const yieldApproach = !signalised && ri > 0 && ri < GRID && (k === 0 || k === GRID); // side street into the ring
            if (yieldApproach) {
              // Give-way "shark teeth" across the approach lanes
              for (let t = -3.5; t <= 3.5; t += 1.4) {
                const tipAlong = end + dir * 4.9, baseAlong = end + dir * 4.0; // apex towards the approaching driver
                const cx0 = c + side * 3.7 + t * 0.9;
                this.markTri(axis, [cx0 - 0.6, baseAlong], [cx0 + 0.6, baseAlong], [cx0, tipAlong], y, white);
              }
            } else {
              put(side * 3.7, end + dir * 4.0, 7.2, 0.45, white);
            }
            if (signalised) {
              // Lane arrows: inner lane left+straight, outer lane right+straight; a pure turn arrow further back.
              const travel = -dir; // direction of travel towards this end
              for (const [lane, kind, far] of [[0, 'left', false], [1, 'right', false], [0, 'turnL', true], [1, 'turnR', true]]) {
                const off = LANE_OFFSETS[lane];
                const cross = axis === 'z' ? c - travel * off : c + travel * off;
                const along = end + dir * (far ? 27 : 12.5);
                this.markArrow(axis, travel, cross, along, kind, y, white);
              }
            }
          }
        }
      }
    }
  }

  /** Flat triangle in the marking mesh. Points are [crossCoord, alongCoord] for road `axis`. */
  markTri(axis, p0, p1, p2, y, color) {
    const W = (p) => (axis === 'z' ? [p[0], y, p[1]] : [p[1], y, p[0]]);
    let [a, b, c] = [W(p0), W(p1), W(p2)];
    const cross = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
    if (cross > 0) [b, c] = [c, b]; // keep the top face counter-clockwise seen from above
    this.b.marking.quad(a, b, c, c, [0, 1, 0], [0, 0, 1, 0, 0.5, 1, 0.5, 1], color);
  }

  /** Painted lane arrow. kind: straight | left | right (turn + straight) | turnL | turnR (turn only). */
  markArrow(axis, travel, cross, along, kind, y, color) {
    // Local frame: u forward (direction of travel), v to the driver's right.
    // World mapping for the road axis: z roads: forward = (0, travel), right = (-travel, 0); x roads: forward = (travel, 0), right = (0, travel)
    const W = (u, v) => {
      if (axis === 'z') return [cross + -travel * v, y, along + travel * u];
      return [along + travel * u, y, cross + travel * v];
    };
    const m = this.b.marking;
    const rect = (u0, u1, v0, v1) => {
      const a = W(u0, v0), b = W(u1, v0), c = W(u1, v1), d = W(u0, v1);
      const cr = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
      cr > 0 ? m.quad(a, d, c, b, [0, 1, 0], [0, 0, 0, 1, 1, 1, 1, 0], color) : m.quad(a, b, c, d, [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], color);
    };
    const tri = (p, q, r) => {
      let a = W(...p), b = W(...q), c = W(...r);
      const cr = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
      if (cr > 0) [b, c] = [c, b];
      m.quad(a, b, c, c, [0, 1, 0], [0, 0, 1, 0, 0.5, 1, 0.5, 1], color);
    };
    const sw = 0.14; // half shaft width
    if (kind === 'left' || kind === 'right') {
      const sgn = kind === 'left' ? -1 : 1; // v is positive to the right
      rect(-1.8, 0.7, -sw, sw); // shaft
      tri([0.6, -0.55], [0.6, 0.55], [1.9, 0]); // straight head
      rect(-0.45, -0.45 + 2 * sw, 0, sgn * 0.85); // side branch
      tri([-0.45 - 0.3, sgn * 0.85], [-0.45 + 2 * sw + 0.3, sgn * 0.85], [-0.45 + sw, sgn * 1.5]);
    } else if (kind === 'turnL' || kind === 'turnR') {
      const sgn = kind === 'turnL' ? -1 : 1;
      rect(-1.8, 0.2, -sw, sw); // shaft
      rect(0.2 - 2 * sw, 0.2, 0, sgn * 0.9); // bend to the side
      tri([-0.5, sgn * 0.9], [0.55, sgn * 0.9], [0.0, sgn * 1.6]);
    } else {
      rect(-1.8, 0.7, -sw, sw);
      tri([0.6, -0.55], [0.6, 0.55], [1.9, 0]);
    }
  }

  /** Painted parking bays inside each lay-by: tick lines between slots and a closing line. */
  buildBayMarkings() {
    const m = this.b.marking, white = col(0xf2f2f2), y = 0.012;
    for (const b of this.layBys) {
      const alongX = b.side === 'n' || b.side === 's';
      const nearRoad = alongX ? (b.side === 'n' ? b.z0 : b.z1) : (b.side === 'w' ? b.x0 : b.x1);
      for (let s = 0; s <= BAY_SLOTS; s++) {
        const a = b.a0 + s * SLOT_LEN;
        // line across the bay, from the road edge to the back of the notch
        const mid = nearRoad + (b.side === 'n' || b.side === 'w' ? 1 : -1) * BAY_DEPTH / 2;
        if (alongX) m.flat(a, y, mid, 0.12, BAY_DEPTH, white);
        else m.flat(mid, y, a, BAY_DEPTH, 0.12, white);
      }
    }
  }

  // ------------------------------------------------------------------
  buildBlocks() {
    for (let i = 0; i < GRID; i++) {
      for (let j = 0; j < GRID; j++) {
        const x0 = this.roadLines[i] + ROAD / 2;
        const z0 = this.roadLines[j] + ROAD / 2;
        const cx = x0 + BLOCK / 2, cz = z0 + BLOCK / 2;
        const type = blockType(i, j);
        this.blockTypes[`${i},${j}`] = type; // for the map
        this.cur = this.chunk(cx, cz);
        this.site = { cx, cz };
        this.district = districtOf(i, j);
        this.walkColor = col(SIDEWALK_COLOR[this.district] ?? 0xd9d6cf);
        if (type === 'lot') this.buildLot(cx, cz);
        else if (type === 'park') this.buildPark(cx, cz);
        else if (type === 'canal') this.buildCanalBlock(cx, cz, i, j);
        else if (type === 'yard') this.buildYard(cx, cz, i, j);
        else this.buildBuildingBlock(cx, cz, type, i, j);
        if (PALM_DISTRICTS.has(this.district) && type !== 'lot' && type !== 'park') this.addSidewalkPalms(cx, cz, i, j);
      }
    }
  }

  /** Raised sidewalk/slab rectangle (top at CURB): visual + collider. */
  slab(x0, x1, z0, z1, color = this.walkColor, surface = SURFACES.concrete, surf = SURF.paving) {
    if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sx = x1 - x0, sz = z1 - z0;
    this.physics.addStaticBox(cx, CURB / 2 - 0.5, cz, sx / 2, 0.5 + CURB / 2, sz / 2, surface);
    this.cur.plain.box(cx, CURB / 2, cz, sx, CURB, sz, color, { surf, topSurf: surf });
  }

  addLampsAround(cx, cz) {
    const e = BLOCK / 2 - 0.6;
    for (let s = -BLOCK / 2 + 8; s <= BLOCK / 2 - 8; s += 22) {
      this.lampPositions.push([cx + s, cz - e, 0], [cx + s, cz + e, Math.PI], [cx - e, cz + s, Math.PI / 2], [cx + e, cz + s, -Math.PI / 2]);
    }
  }

  /** Palms along the sidewalk between the street lamps, clear of lay-bys, bus shelters and corners. */
  addSidewalkPalms(cx, cz, i, j) {
    const e = BLOCK / 2 - 1.8;
    const bays = this.layBys.filter((b) => b.i === i && b.j === j);
    const shelters = this.roadProps.shelterSpots || [];
    for (const s of [-17, 5, 27]) {
      for (const [side, x, z] of [['n', cx + s, cz - e], ['s', cx - s, cz + e], ['w', cx - e, cz - s], ['e', cx + e, cz + s]]) {
        const along = side === 'n' || side === 's' ? x : z;
        if (bays.some((b) => b.side === side && along > b.a0 - 2 && along < b.a1 + 2)) continue;
        if (shelters.some((p) => Math.hypot(p.x - x, p.z - z) < 5)) continue;
        this.palmPositions.push([x, z, 0.85 + this.rand() * 0.35, CURB]);
      }
    }
  }

  buildBuildingBlock(cx, cz, type, bi, bj) {
    // Sidewalk with the lay-by notches cut out.
    for (const pc of slabPieces(bi, bj, this.layBys, this.roadLines, ROAD, BLOCK)) {
      this.slab(pc.cx - pc.sx / 2, pc.cx + pc.sx / 2, pc.cz - pc.sz / 2, pc.cz + pc.sz / 2);
    }
    this.addLampsAround(cx, cz);
    const inner = BLOCK - SIDEWALK * 2;
    const r = this.rand;
    const B = this.cur;

    if (type === 'plaza') {
      // Open plaza with a fountain and a single landmark tower.
      B.plain.box(cx, CURB + 0.01, cz, inner, 0.02, inner, tinted(0xb5a587, SURF.paving), { sides: false });
      this.addBuilding(cx + 18, cz - 18, 20, 20, 110, col(0x7fc4d8), 'landmark');
      B.plain.box(cx - 8, CURB + 0.4, cz + 8, 10, 0.8, 10, tinted(0xbdb6a8, SURF.stone));
      this.b.water.box(cx - 8, CURB + 0.82, cz + 8, 8.6, 0.02, 8.6, col(0x4ab3d8), { sides: false });
      B.plain.box(cx - 8, CURB + 2, cz + 8, 1, 3, 1, tinted(0xe8e0d0, SURF.stone));
      this.physics.addStaticBox(cx - 8, CURB + 0.4, cz + 8, 5, 0.4, 5, SURFACES.concrete);
      for (let k = 0; k < 6; k++) this.palmPositions.push([cx - 25 + k * 6, cz + 25, 1 + r() * 0.3, CURB]);
      for (let k = -2; k <= 2; k++) this.benchPositions.push([cx - 8 + k * 3, cz + 16, 0]);
      return;
    }

    // Split the block into lots along its perimeter (buildings face the street).
    const lots = [];
    const n = type === 'residential' ? 4 : type === 'downtown' || type === 'industrial' ? 2 : 3;
    const s = inner / n;
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n; b++) {
        if (a > 0 && a < n - 1 && b > 0 && b < n - 1) continue; // backyard / courtyard
        lots.push([cx - inner / 2 + s * (a + 0.5), cz - inner / 2 + s * (b + 0.5), s, s]);
      }
    }

    for (const [lx, lz, sx, sz] of lots) {
      const pad = type === 'residential' ? 3.5 : type === 'industrial' ? 3 : 1.5;
      const w = sx - pad * 2 - r() * 2;
      const d = sz - pad * 2 - r() * 2;
      // Outward (street-facing) direction of this lot.
      const dx = lx - cx, dz = lz - cz;
      const face = Math.abs(dx) > Math.abs(dz) ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
      if (type === 'downtown') {
        const h = 50 + r() * 85;
        const tint = pick(r, [0x7fb8d0, 0x5f9fc0, 0x8fc8c0, 0xa9c0d8, 0x6fa8b8, 0xc0d0dc]);
        this.addBuilding(lx, lz, w, d, h, col(tint), r() < 0.4 ? 'stepped' : 'glasstower');
      } else if (type === 'midrise') {
        const h = 14 + r() * 22;
        const tint = pick(r, [0xd8a47a, 0xc9805d, 0xe6d2ae, 0xb98f78, 0xa9b78c, 0xe0b45a]);
        r(); // (keeps the order of the layout's random numbers)
        this.addBuilding(lx, lz, w, d, h, col(tint), 'block', face);
      } else if (type === 'shops') {
        const h = 8 + r() * 9;
        const tint = pick(r, [0x2fb3a8, 0xe2493b, 0xf27aa8, 0xf2c14e, 0x8f6bd6, 0xf08a3c, 0xf4e3c1, 0x3f8fd8]);
        this.addBuilding(lx, lz, w, d, h, col(tint), 'neon', face);
      } else if (type === 'beachfront') {
        const h = 12 + r() * 18;
        const tint = pick(r, [0xf7c6c7, 0xa8e0d8, 0xfde3a7, 0xc7d8f7, 0xfaf3e8, 0xf6b48f]);
        this.addBuilding(lx, lz, w, d, h, col(tint), 'hotel', face);
      } else if (type === 'industrial') {
        const h = 8 + r() * 5;
        const tint = pick(r, [0x8a9aa6, 0xb5a58c, 0x9c6b52, 0x6f8a7a, 0xa8a49a]);
        this.addBuilding(lx, lz, w, d, h, col(tint), 'warehouse', face);
      } else {
        const h = 5.5 + r() * 3.5;
        const tint = pick(r, [0xf3e9d2, 0xc6dabf, 0xe8c4a0, 0xbfd7ea, 0xf2d0a9, 0xf2b8b0]);
        this.addBuilding(lx, lz, w * 0.8, d * 0.7, h, col(tint), 'house');
        this.treePositions.push([lx + w * 0.45, lz + d * 0.45, 0.8 + r() * 0.4]);
      }
    }
    if (type === 'residential') {
      for (let k = 0; k < 6; k++) this.treePositions.push([cx + (r() - 0.5) * inner * 0.4, cz + (r() - 0.5) * inner * 0.4, 0.9 + r() * 0.5]);
      B.plain.box(cx, CURB + 0.01, cz, inner * 0.5, 0.02, inner * 0.5, tinted(GRASS, SURF.grass), { sides: false });
    } else if (type === 'shops' || type === 'beachfront' || type === 'midrise') {
      // Courtyard: a few palms and a pool or a garden.
      if (type === 'beachfront') this.b.water.box(cx, CURB + 0.03, cz, 12, 0.02, 7, col(0x4fd0e8), { sides: false });
      const tower = type !== 'beachfront' && this.addCourtTower(cx, cz, type);
      for (let k = 0; k < 3; k++) {
        const palm = [cx + (r() - 0.5) * 14, cz + (r() - 0.5) * 14, 0.8 + r() * 0.3, CURB];
        if (!tower) this.palmPositions.push(palm);
      }
    } else if (type === 'industrial') {
      // Yard between the sheds: a stack of containers.
      this.containerStack(cx + (r() - 0.5) * 6, cz + (r() - 0.5) * 6, r() < 0.5 ? 0 : Math.PI / 2, 1 + Math.floor(r() * 3));
    }
  }

  /**
   * One building: a collider box, and its visuals from the parts kit. style picks the generator; face is the
   * street-facing direction [x, z]. The draws from `rand` are part of the layout's sequence: keep their order.
   */
  addBuilding(x, z, w, d, h, tint, style, face = [0, 1]) {
    const r = this.rand, G = this.buildings, { cx, cz } = this.site;
    this.physics.addStaticBox(x, CURB + h / 2, z, w / 2, h / 2, d / 2, SURFACES.concrete, 0, 0.5);
    const v = { x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 }, e = BLOCK / 2 - 9;
    const sides = [v.z1 - cz > e, v.x1 - cx > e, cz - v.z0 > e, cx - v.x0 > e].map((s) => (s ? 'street' : 'alley'));
    G.begin(v);
    const signIndex = () => Math.floor(r() * SIGN_NAMES.length);
    if (style === 'landmark') G.tower(v, h, { tint, steps: 2, crown: true, streets: [true, true, true, true] });
    else if (style === 'stepped' || style === 'glasstower') G.towerLot(v, h, sides, { tint, stepped: style === 'stepped' });
    else if (style === 'neon') {
      const awning = col(pick(r, [0xb03a30, 0x2e6f9e, 0x2f8550, 0xc9851e, 0xc04a7c, 0x1f8574])), sign = signIndex();
      r();
      G.streetLot(v, h, sides, 'shops', { tint, face, awning, sign, shops: 1, signs: 0.8 });
    } else if (style === 'hotel') G.hotel(v, h, sides, { tint, sign: r() < 0.35 ? signIndex() : undefined });
    else if (style === 'warehouse') G.warehouse(v, h, sides, { tint, face });
    else if (style === 'house') G.house(v, h, sides, { tint, face, tile: col(pick(r, [0x8e3b2f, 0x5b5b66, 0x6d4c3d, 0x3f5d73, 0xb5523b])) });
    else if (style === 'canalhouse') G.canalHouse(v, h, sides, { tint, tile: col(pick(r, [0x3f3f48, 0x7a3b2f, 0x2f4f5a])) });
    else {
      r();
      G.streetLot(v, h, sides, 'midrise', { face, sign: r() < 0.3 ? signIndex() : undefined, shops: 0.75, signs: 0.3 });
    }
  }

  /** A tower in the middle of a block, standing over the front row. Returns false where the courtyard stays open. */
  addCourtTower(cx, cz, type) {
    const q = this.buildings.begin({ x0: cx - 7, x1: cx + 7, z0: cz - 7, z1: cz + 7 });
    if (q() > (type === 'midrise' ? 0.8 : 0.65)) return false;
    const w = 12 + q() * 2, d = 12 + q() * 2, h = 42 + q() * 34;
    this.physics.addStaticBox(cx, CURB + h / 2, cz, w / 2, h / 2, d / 2, SURFACES.concrete, 0, 0.5);
    this.buildings.tower({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 }, h, { steps: q() < 0.5 ? 2 : 1 });
    return true;
  }

  /** Bins beside the street lamps and cables between the houses across the road. Looks only. */
  buildStreetParts() {
    const q = rng(0xb1b5), colors = [0x2f4a3c, 0x33383c, 0x2b4560, 0x4a3f38].map(col);
    const blockAt = (x, z) => {
      const n = (v) => Math.min(GRID - 1, Math.max(0, Math.floor((v + HALF) / PITCH))), i = n(x), j = n(z);
      return this.parts.block(`${i},${j}`, (this.roadLines[i] + this.roadLines[i + 1]) / 2, (this.roadLines[j] + this.roadLines[j + 1]) / 2);
    };
    const clear = (x, z) => !this.layBys.some((b) => x > b.x0 - 0.8 && x < b.x1 + 0.8 && z > b.z0 - 0.8 && z < b.z1 + 0.8)
      && !this.roadProps.shelterSpots.some((p) => Math.hypot(p.x - x, p.z - z) < 4);
    this.binPositions = [];
    for (const [x, z, rot] of this.lampPositions) {
      if (q() < 0.5) continue;
      const s = q() < 0.5 ? 0.75 : -0.75, bx = x + Math.cos(rot) * s, bz = z - Math.sin(rot) * s;
      if (!clear(bx, bz)) continue;
      blockAt(bx, bz).add('bin', bx, CURB, bz, q() * 6.28, 1, 1, 1, pick(q, colors));
      this.binPositions.push([bx, bz]);
    }
    const spans = this.roadLines.slice(0, -1).map((l, i) => [l + ROAD / 2, this.roadLines[i + 1] - ROAD / 2]);
    this.buildings.cables(blockAt, this.roadLines.slice(1, -1), spans);
  }

  /** A stack of shipping containers (one collider per stack). */
  containerStack(x, z, rot, levels) {
    const L = 12.2, Wd = 2.45, H = 2.6;
    const r = this.rand;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    for (const o of [-1.4, 1.4]) {
      const px = x + o * sn, pz = z + o * cs; // two rows side by side
      for (let k = 0; k < levels; k++) {
        const c = col(pick(r, [0xc0392b, 0x2e6fa8, 0xe67e22, 0x16a085, 0x8e44ad, 0xd4ac0d, 0x7f8c8d]));
        this.cur.plain.box(px, CURB + H / 2 + k * H, pz, L, H - 0.05, Wd, c, { rotY: rot, surf: SURF.corrugated });
      }
    }
    this.physics.addStaticBox(x, CURB + (levels * H) / 2, z, L / 2, (levels * H) / 2, Wd + 0.1, SURFACES.concrete, rot, 0.5);
  }

  /** Container yard: a concrete apron with container stacks and a gantry crane. */
  buildYard(cx, cz) {
    const h = BLOCK / 2;
    this.slab(cx - h, cx + h, cz - h, cz + h, col(0xbfbab0), SURFACES.concrete, SURF.concrete);
    this.addLampsAround(cx, cz);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b += 2) this.containerStack(cx + a * 18, cz + b * 9, 0, 1 + Math.floor(this.rand() * 3));
    // Gantry crane over the stacks.
    const yel = tinted(0xf2b51d, SURF.paint);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.cur.plain.box(cx + sx * 26, CURB + 9, cz + sz * 15, 1.2, 18, 1.2, yel);
      this.physics.addStaticBox(cx + sx * 26, CURB + 9, cz + sz * 15, 0.6, 9, 0.6, SURFACES.concrete);
    }
    for (const sz of [-1, 1]) this.cur.plain.box(cx, CURB + 18.6, cz + sz * 15, 54, 1.4, 1.4, yel);
    this.cur.plain.box(cx + 6, CURB + 19.6, cz, 4, 2, 32, tinted(0xd9a514, SURF.paint));
  }

  /**
   * Canal block: the channel runs north-south through the middle of the block, below street level.
   * Promenades with tall narrow houses line both banks; railings keep cars out of the water. The streets
   * at either end bridge the channel (their slab pieces are laid in buildGround).
   */
  buildCanalBlock(cx, cz) {
    const h = BLOCK / 2;
    const x0 = cx - h, x1 = cx + h, z0 = cz - h, z1 = cz + h;
    const c0 = CANAL_X - CW, c1 = CANAL_X + CW;
    const zw0 = z0 + SIDEWALK, zw1 = z1 - SIDEWALK; // channel length inside this block
    // Promenades (west and east banks) and the two sidewalk bridges at the block ends.
    this.slab(x0, c0, z0, z1);
    this.slab(c1, x1, z0, z1);
    this.slab(c0, c1, z0, zw0);
    this.slab(c0, c1, zw1, z1);
    this.addLampsAround(cx, cz);
    const B = this.cur, r = this.rand;
    const stone = tinted(0xb7a88f, SURF.stone), dark = col(0x141a1f);
    // Channel walls (visual; the slab colliders already form the walls), water and the culvert mouths.
    const depth = CANAL_DEPTH + CURB;
    for (const x of [c0, c1]) B.plain.box(x + (x === c0 ? 0.15 : -0.15), CURB - depth / 2, cz, 0.3, depth, zw1 - zw0, stone, { top: false });
    for (const z of [zw0, zw1]) {
      B.plain.box(CANAL_X, CURB - depth / 2, z + (z === zw0 ? 0.15 : -0.15), CANAL_W, depth, 0.3, stone, { top: false });
      B.plain.box(CANAL_X, SEA_Y + 0.6, z + (z === zw0 ? 0.32 : -0.32), CANAL_W - 6, 1.4, 0.05, dark, { top: false });
    }
    this.b.water.box(CANAL_X, SEA_Y, cz, CANAL_W, 0.02, zw1 - zw0, col(0x2f8fa8), { sides: false });
    // Railings: posts + rail visuals, one collider per run.
    const rail = tinted(0x2f4f5a, SURF.paint);
    const railRun = (ax, az, bx, bz) => {
      const len = Math.hypot(bx - ax, bz - az), alongX = Math.abs(bx - ax) > Math.abs(bz - az);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      B.plain.box(mx, CURB + 1.0, mz, alongX ? len : 0.1, 0.1, alongX ? 0.1 : len, rail);
      B.plain.box(mx, CURB + 0.55, mz, alongX ? len : 0.06, 0.06, alongX ? 0.06 : len, rail);
      for (let t = 0; t <= len; t += 2.5) {
        const f = t / len;
        B.plain.box(ax + (bx - ax) * f, CURB + 0.5, az + (bz - az) * f, 0.09, 1.0, 0.09, rail);
      }
      this.physics.addStaticBox(mx, CURB + 0.6, mz, alongX ? len / 2 : 0.12, 0.6, alongX ? 0.12 : len / 2, SURFACES.concrete, 0, 0.4);
    };
    railRun(c0 - 0.3, zw0, c0 - 0.3, zw1);
    railRun(c1 + 0.3, zw0, c1 + 0.3, zw1);
    railRun(c0, zw0 - 0.3, c1, zw0 - 0.3);
    railRun(c0, zw1 + 0.3, c1, zw1 + 0.3);
    // Moored boats.
    for (let k = 0; k < 2; k++) {
      if (r() < 0.3) continue;
      const bz = cz + (k ? 12 : -14) + (r() - 0.5) * 6, bx = (k ? c1 - 3.2 : c0 + 3.2);
      const hull = col(pick(r, [0xf2f2f2, 0x2e6fa8, 0xc0392b, 0x16a085]));
      B.plain.box(bx, SEA_Y + 0.35, bz, 2.6, 0.7, 9, Object.assign(hull, { surf: SURF.paint }), { topSurf: SURF.wood });
      B.plain.box(bx, SEA_Y + 1.0, bz + 1, 1.8, 0.7, 3, tinted(0xf4efe4, SURF.paint));
    }
    // Canal houses along the street side of each promenade.
    const tints = [0xe2493b, 0x2fb3a8, 0xf2c14e, 0xf27aa8, 0x3f8fd8, 0xf4e3c1, 0x8f6bd6, 0x6fbf73];
    for (const [hx0, hx1] of [[x0 + SIDEWALK + 1, c0 - 8], [c1 + 8, x1 - SIDEWALK - 1]]) {
      const n = 5, len = BLOCK - 2 * SIDEWALK - 4, step = len / n;
      for (let k = 0; k < n; k++) {
        const hz = z0 + SIDEWALK + 2 + step * (k + 0.5);
        const hgt = 10 + r() * 8;
        this.addBuilding((hx0 + hx1) / 2, hz, hx1 - hx0, step - 0.6, hgt, col(pick(r, tints)), 'canalhouse');
      }
    }
    // Trees and benches on the promenades.
    for (const px of [c0 - 4.5, c1 + 4.5]) {
      for (let t = zw0 + 6; t < zw1 - 4; t += 12) this.treePositions.push([px, t, 0.75 + r() * 0.3]);
      for (let t = zw0 + 12; t < zw1 - 6; t += 24) this.benchPositions.push([px + (px < CANAL_X ? 1.8 : -1.8), t, Math.PI / 2]);
    }
  }

  buildPark(cx, cz) {
    const p = this.physics;
    const r = this.rand;
    const B = this.cur;
    // Sidewalk ring + grass interior (grass is lower grip)
    const inner = BLOCK - SIDEWALK * 2;
    const half = BLOCK / 2;
    this.slab(cx - half, cx + half, cz - half, cz - half + SIDEWALK);
    this.slab(cx - half, cx + half, cz + half - SIDEWALK, cz + half);
    this.slab(cx - half, cx - half + SIDEWALK, cz - half + SIDEWALK, cz + half - SIDEWALK);
    this.slab(cx + half - SIDEWALK, cx + half, cz - half + SIDEWALK, cz + half - SIDEWALK);
    p.addStaticBox(cx, CURB / 2 - 0.5, cz, inner / 2, 0.5 + CURB / 2, inner / 2, SURFACES.grass);
    B.plain.box(cx, CURB / 2, cz, inner, CURB, inner, tinted(GRASS, SURF.grass));
    // Paths crossing the park
    B.plain.box(cx, CURB + 0.01, cz, inner, 0.02, 3, tinted(0x9c8a68, SURF.gravel), { sides: false });
    B.plain.box(cx, CURB + 0.01, cz, 3, 0.02, inner, tinted(0x9c8a68, SURF.gravel), { sides: false });
    // Pond
    this.b.water.box(cx + 15, CURB + 0.02, cz + 15, 16, 0.02, 12, col(0x3d9fc8), { sides: false });
    // Trees
    for (let k = 0; k < 40; k++) {
      const x = cx + (r() - 0.5) * (inner - 6);
      const z = cz + (r() - 0.5) * (inner - 6);
      if (Math.abs(x - cx) < 3 || Math.abs(z - cz) < 3) continue;
      if (Math.abs(x - cx - 15) < 10 && Math.abs(z - cz - 15) < 8) continue;
      if (k % 4 === 0) this.palmPositions.push([x, z, 0.8 + r() * 0.4, CURB]);
      else this.treePositions.push([x, z, 0.8 + r() * 0.7]);
    }
    for (let k = -2; k <= 2; k++) if (k) this.benchPositions.push([cx + k * 7, cz + 2.6, 0], [cx + 2.6, cz + k * 7, Math.PI / 2]);
    this.addLampsAround(cx, cz);
  }

  /** Open asphalt test lot: ramps, speed bumps and cones for testing suspension. */
  buildLot(cx, cz) {
    const p = this.physics;
    const plain = this.b.plain;
    // Parking bay lines
    for (let k = -3; k <= 3; k++) this.b.marking.flat(cx + k * 3, 0.012, cz - 28, 0.12, 5, col(0xffffff));
    // Kicker ramps
    const ramp = (x, z, len, rise, width, rotY) => {
      const angle = Math.atan2(rise, len);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(angle, rotY, 0, 'YXZ'));
      const half = new THREE.Vector3(width / 2, 0.25, Math.hypot(len, rise) / 2);
      const center = new THREE.Vector3(0, rise / 2 - 0.25 * Math.cos(angle), 0).add(new THREE.Vector3(x, 0, z));
      p.addStaticBoxRotated(center, half, q, SURFACES.concrete);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(width, 0.5, Math.hypot(len, rise)),
        new THREE.MeshStandardMaterial({ color: 0xe8b23a, roughness: 0.8 }),
      );
      mesh.position.copy(center);
      mesh.quaternion.copy(q);
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    // Ramps rise toward -z (facing a car driving north/-z).
    ramp(cx - 12, cz + 8, 9, 1.3, 5, 0);
    ramp(cx + 12, cz - 4, 12, 2.2, 6, Math.PI);
    // Speed bumps (rounded via cylinders)
    for (let k = 0; k < 4; k++) {
      const z = cz - 10 + k * 5;
      const x = cx + 24;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
      const desc = this.physics.RAPIER.ColliderDesc.cylinder(4, 0.35).setTranslation(x, -0.22, z).setRotation(q);
      const c = this.physics.world.createCollider(desc, this.physics.staticBody);
      this.physics.setSurface(c, SURFACES.asphalt);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 8, 12).rotateZ(Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0xf2c418, roughness: 0.8 }));
      m.position.set(x, -0.22, z);
      m.receiveShadow = true;
      this.scene.add(m);
    }
    // Dirt patch (lower grip)
    p.addStaticBox(cx - 18, -0.49, cz - 22, 12, 0.5, 8, SURFACES.dirt);
    plain.box(cx - 18, 0.006, cz - 22, 24, 0.012, 16, tinted(0x8f6c49, SURF.dirt), { sides: false });
    // Low concrete barriers around part of the lot
    for (let k = -3; k <= 3; k++) {
      plain.box(cx + k * 9, 0.4, cz + 33, 8, 0.8, 0.6, col(0xcfcfcf));
      p.addStaticBox(cx + k * 9, 0.4, cz + 33, 4, 0.4, 0.3, SURFACES.concrete);
    }
  }

  /**
   * Instanced props split into one InstancedMesh per map area, each with its own bounding sphere, so
   * the renderer (and the shadow pass) can skip the groups that are off screen.
   * parts: [{ geo, mat, shadow, color(item, k) }]; place(item, dummy) sets the instance transform.
   * farParts: a lighter version of the same thing, drawn instead when the area is far away (see updateLod).
   */
  instanced(items, parts, place, farParts = null) {
    const groups = new Map();
    for (const it of items) {
      const key = Math.floor((it[0] + 2000) / CHUNK) * 1000 + Math.floor((it[1] + 2000) / CHUNK);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }
    const dummy = new THREE.Object3D();
    for (const list of groups.values()) {
      const all = farParts ? [...parts, ...farParts] : parts;
      const meshes = all.map((pt) => {
        const m = new THREE.InstancedMesh(pt.geo, pt.mat, list.length);
        m.castShadow = !!pt.shadow;
        m.receiveShadow = !!pt.receive;
        return m;
      });
      list.forEach((it, k) => {
        place(it, dummy);
        dummy.updateMatrix();
        meshes.forEach((m, pi) => {
          m.setMatrixAt(k, dummy.matrix);
          const c = all[pi].color?.(it, k);
          if (c) m.setColorAt(k, c);
        });
      });
      for (const m of meshes) { m.computeBoundingSphere(); this.props.add(m); }
      const s = meshes[0].boundingSphere, near = meshes.slice(0, parts.length);
      this.lods.push({ c: s.center, r: s.radius, near, far: farParts ? meshes.slice(parts.length) : near });
    }
  }

  buildInstances() {
    const p = this.physics;
    const r = this.rand;
    // ---- Trees ----
    const greens = [0x3d5a22, 0x486628, 0x334f20, 0x55702c, 0x5f6a2a].map(col);
    this.treePositions.forEach((t, i) => { t.rot = r() * Math.PI * 2; t.c = greens[i % greens.length]; });
    const plant = (geo, bark, crown) => [
      { geo: geo.trunk, mat: bark, shadow: true, receive: true },
      { geo: geo.crown, mat: crown, shadow: true, receive: true, color: (t) => t.c },
    ];
    const bark = foliageMaterial('bark', { color: 0x5d4a38 }), leaf = foliageMaterial('leaf');
    this.instanced(this.treePositions, plant(treeGeometry(), bark, leaf),
      (t, d) => { d.position.set(t[0], t[3] ? 0 : CURB, t[1]); d.rotation.set(0, t.rot, 0); d.scale.setScalar(t[2]); }, plant(treeGeometry(true), bark, leaf));
    for (const [x, z, s, ground] of this.treePositions) {
      const y = ground ? 0 : CURB;
      p.addStaticCylinder(x, y + 1.2 * s, z, 1.2 * s, 0.22 * s, SURFACES.default);
    }

    // ---- Palms (city sidewalks, the beach and the promenades) ----
    const palmGreens = [0x47682a, 0x587a30, 0x3c5f2c, 0x688235].map(col);
    this.palmPositions.forEach((t, i) => { t.rot = r() * Math.PI * 2; t.c = palmGreens[i % palmGreens.length]; });
    const palmBark = foliageMaterial('bark', { color: 0x83705a, rings: true }), frond = foliageMaterial('frond');
    this.instanced(this.palmPositions, plant(palmGeometry(), palmBark, frond),
      (t, d) => { d.position.set(t[0], t[3], t[1]); d.rotation.set(0, t.rot, 0); d.scale.setScalar(t[2]); }, plant(palmGeometry(true), palmBark, frond));
    for (const [x, z, s, y] of this.palmPositions) p.addStaticCylinder(x, y + 2 * s, z, 2 * s, 0.26 * s, SURFACES.default);

    // ---- Street lamps ----
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x4a5057, roughness: 0.48, metalness: 0.7 });
    this.instanced(this.lampPositions, [
      { geo: new THREE.CylinderGeometry(0.07, 0.11, 6, 10).translate(0, 3, 0), mat: poleMat, shadow: true },
      { geo: new THREE.BoxGeometry(0.08, 0.08, 1.6).translate(0, 5.9, 0.75), mat: poleMat },
      { geo: new THREE.BoxGeometry(0.35, 0.12, 0.6).translate(0, 5.85, 1.5), mat: (this.lampGlow = glows(new THREE.MeshStandardMaterial({ color: 0xd8d8d0, roughness: 0.3, emissive: 0xffc98a }), 0.05, 7)) },
    ], (t, d) => { d.position.set(t[0], t[3] ?? CURB, t[1]); d.rotation.set(0, t[2] + Math.PI, 0); d.scale.setScalar(1); });
    for (const [x, z, , y = CURB] of this.lampPositions) p.addStaticCylinder(x, y + 3, z, 3, 0.12, SURFACES.default);

    // ---- Benches ----
    this.instanced(this.benchPositions, [
      { geo: benchGeometry(), mat: worldMaterial(), shadow: true, receive: true },
    ], (t, d) => { d.position.set(t[0], CURB, t[1]); d.rotation.set(0, t[2], 0); d.scale.setScalar(1); });
  }

  buildMeshes() {
    const mk = (builder, mat, shadow = true) => {
      if (!builder.idx.length) return null;
      const mesh = new THREE.Mesh(builder.build(), mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    };
    const plain = worldMaterial();
    this.chunkMeshes = [];
    for (const c of this.chunks.values()) {
      const m = mk(c.plain, plain);
      if (m) this.chunkMeshes.push(m);
    }
    this.parts.finish();
    mk(this.b.plain, plain);
    mk(this.b.asphalt, roadMaterial(), false);
    mk(this.b.water, waterMaterial({ vertexColors: true }), false);
    mk(this.b.marking, markingMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false);
  }

  /** Spawn point: right-hand lane of the road through the city centre, heading north (-z). */
  spawnPoint() {
    const x = lineAt(5) + 2;
    const z = lineAt(5) + PITCH / 2;
    return { position: new THREE.Vector3(x, 0.8, z), yaw: 0 };
  }

  /** Distance at which blocks stop being drawn, from the View distance setting. */
  setView(k) { this.parts.setView(k); }

  /** Per frame, with the camera: draw the buildings near it, and plants and lamps in a full, a light or no version. */
  updateLod(camera) {
    const p = camera.position;
    this.parts.update(camera);
    for (const c of [this.parked, this.roadProps.copies, this.trafficLights.copies]) c.update(camera, this.parts.view);
    for (const l of this.lods) {
      const d = Math.hypot(p.x - l.c.x, p.z - l.c.z) - l.r, state = d < 75 ? 'near' : d < this.parts.view ? 'far' : 'none';
      if (state === l.state) continue;
      l.state = state;
      for (const m of l.far) m.visible = state === 'far';
      if (state === 'near' || l.far !== l.near) for (const m of l.near) m.visible = state === 'near';
    }
  }

  update(dt) {
    this.trafficLights.update(dt);
    this.coast?.update?.(dt);
  }
}
