import * as THREE from 'three';
import { SURF, FACADE } from '../gfx/WorldMaterial.js';
import { SIGN_NAMES, signUV } from './Signs.js';
import { CURB } from './Layout.js';

/**
 * Generates every building in the city out of the parts in CityParts.js: walls, ledges, pillars, balconies, fire
 * escapes, shop fronts, awnings, signs, air conditioners, roof tanks (and gabled roofs for houses and sheds).
 * Height, style and colours come from a random sequence seeded by the city seed and the building's position, so
 * the streets are the same on every run and changing one building never changes another. Looks only: colliders
 * are made by City.js from the building's outline.
 */

export function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The shader's hash (gHash in gfx/Surfaces.js). */
const hash = (x, y) => {
  const f = (v) => v - Math.floor(v), q = [f(x * 0.1031), f(y * 0.1031), f(x * 0.1031)], d = q[0] * (q[1] + 33.33) + q[1] * (q[2] + 33.33) + q[2] * (q[0] + 33.33);
  return f((q[0] + d + q[1] + d) * (q[2] + d));
};
/** The light a shop window with this seed gives at night, as the window shader draws it; null when it is dark. */
export function shopLight(seed) {
  if (hash(seed * 97, seed * 97) > 0.85) return null;
  const r = hash(seed * 31 + 5, seed * 31 + 5);
  return new THREE.Color().setRGB(...(r > 0.62 ? [0.72, 0.86, 1] : r > 0.2 ? [1, 0.7, 0.4] : [1, 0.55, 0.28]));
}

const col = (hex) => new THREE.Color(hex);
const pick = (r, a) => a[Math.floor(r() * a.length)];
const FACES = [[0, 1], [1, 0], [0, -1], [-1, 0]]; // outward directions: south, east, north, west
const GROUND = 4.3; // height of the shop floor
const base = CURB;

const BRICK = [0x9c5a44, 0x7f4a3b, 0xa8735a, 0xb39478, 0x6d4a44, 0x8c6a58];
const STONE = [0xc9bda6, 0xb3a894, 0xd6cdbb, 0x9f968a, 0xbda88c];
const CONCRETE = [0xb0aca4, 0x8f9091, 0xc9c5ba, 0x9aa0a0];
const PLASTER = [0xd9c3a0, 0xc98f6b, 0xb8c2ae, 0xd8b6a4, 0xa9b9c4, 0xe0d6c0];
const GLASS = [0x7fb8d0, 0x5f9fc0, 0x8fc8c0, 0xa9c0d8, 0x6fa8b8, 0xc0d0dc];
const SHOP_PAINT = [0x24343a, 0x5a2a26, 0x2f4a3c, 0x3a3d40, 0x6b5236, 0x223a5c, 0x7a7468, 0x4a2f4a];
const AWNING = [0xb03a30, 0x2a6f9e, 0x2f7d4c, 0xc07f1e, 0xb84a78, 0x1f7f74, 0x4a4f8a];
const ROOF = [0x6f6b66, 0x7d7a74, 0x565a5e, 0x8c857a];

/** What the front-row buildings of each kind of block are made of (weights). */
const MIX = {
  downtown: { brick: 3, stone: 3, concrete: 2, glass: 2, plaster: 1 },
  midrise: { brick: 5, stone: 2, plaster: 4, concrete: 1 },
  shops: { plaster: 5, brick: 3, concrete: 1, stone: 1 },
};

const LOOKS = {
  brick: (q) => ({ surf: SURF.brick, win: FACADE.sash, color: col(pick(q, BRICK)), trim: col(pick(q, [0xcfc4ae, 0x5d5148, 0xb7ab96])), bay: 2.7 + q() * 0.6, sills: true, cornice: 2, escape: 0.7, balcony: 0.12, ac: 0.12, tank: 0.6 }),
  stone: (q) => ({ surf: SURF.stone, win: FACADE.office, color: col(pick(q, STONE)), trim: col(pick(q, STONE)).multiplyScalar(0.92), bay: 3 + q() * 0.6, pilasters: true, cornice: 3, escape: 0.1, balcony: 0.25, ac: 0.02, tank: 0.35 }),
  plaster: (q, tint) => ({ surf: SURF.plaster, win: FACADE.sash, color: tint?.clone() ?? col(pick(q, PLASTER)), trim: col(pick(q, [0xe6dfd0, 0xcdbfa8, 0xf0eadc])), bay: 2.8 + q() * 0.5, sills: true, belts: q() < 0.5, cornice: 1, escape: 0.25, balcony: 0.6, ac: 0.1, tank: 0.3 }),
  concrete: (q) => ({ surf: SURF.concrete, win: FACADE.office, color: col(pick(q, CONCRETE)), trim: col(pick(q, [0x6f7476, 0xd0ccc2, 0x5b4d42])), bay: 3.4 + q() * 0.6, bands: true, cornice: 0, escape: 0.05, balcony: 0.3, ac: 0.05, tank: 0.1 }),
  glass: (q, tint) => ({ surf: SURF.steel, win: FACADE.curtain, color: tint?.clone() ?? col(pick(q, GLASS)), trim: col(pick(q, [0xb4bcc2, 0x3d444a, 0x8c949a])), trimSurf: SURF.steel, bay: 1.8 + q() * 1.2, pilasters: q() < 0.6, bands: q() < 0.4, cornice: 0, escape: 0, balcony: 0, ac: 0, tank: 0 }),
};

export class Buildings {
  /**
   * onSign({ x, y, z, nx, nz, w, k }): called for every sign (position, facing, width, number); onShop({ x, z, nx, nz,
   * seed }) for every shop window: the light they throw at night.
   */
  constructor(parts, seed, onSign, onShop) {
    this.parts = parts;
    this.seed = seed;
    this.onSign = onSign;
    this.onShop = onShop;
    this.fronts = []; // street walls: { n: [nx, nz], at, from, to, top }, to hang the cables between
  }

  /** Start a building in the middle of outline v: from here on everything goes into its own plot. */
  begin(v) {
    const { x, z } = this.plot(v);
    this.q = rng(this.seed ^ Math.imul(Math.round(x * 8) + 7919, 73856093) ^ Math.imul(Math.round(z * 8) + 104729, 19349663));
    return this.q;
  }

  /** The parts that follow belong to a plot with outline v: drawn, and left out, as one. */
  plot(v) {
    const x = (v.x0 + v.x1) / 2, z = (v.z0 + v.z1) / 2;
    return (this.B = this.parts.plot(x, z, Math.max(v.x1 - v.x0, v.z1 - v.z0) / 2 + 1));
  }

  // ---------------------------------------------------------------- placing parts
  /** The side `i` (see FACES) of a box { x0, x1, z0, z1 }. */
  side(v, i) {
    const [nx, nz] = FACES[i], mx = (v.x0 + v.x1) / 2, mz = (v.z0 + v.z1) / 2;
    return { i, nx, nz, tx: nz, tz: -nx, x: nx ? (nx > 0 ? v.x1 : v.x0) : mx, z: nz ? (nz > 0 ? v.z1 : v.z0) : mz, len: nx ? v.z1 - v.z0 : v.x1 - v.x0, yaw: Math.atan2(nx, nz) };
  }

  /** A part on a wall: `a` metres along it from the middle, at height y, `out` metres in front. */
  on(F, name, a, y, out, sx, sy, sz, color, o) {
    this.B.add(name, F.x + F.tx * a + F.nx * out, y, F.z + F.tz * a + F.nz * out, F.yaw + (o?.turn ?? 0), sx, sy, sz, color, o);
  }

  at(name, x, y, z, sx, sy, sz, color, o) { this.B.add(name, x, y, z, o?.yaw ?? 0, sx, sy, sz, color, o); }

  sign(F, a, y, out, w, k, o = {}) {
    const [u0, v0, u1, v1] = signUV(k);
    this.on(F, 'sign', a, y, out, w, w / 4, 1, col(0xffffff), { ...o, surf: u0, seed: v0, bays: u1 - u0, floors: v1 - v0 });
    this.onSign({ x: F.x + F.tx * a + F.nx * out, y, z: F.z + F.tz * a + F.nz * out, nx: F.nx, nz: F.nz, w, k, blade: !!o.turn });
  }

  /** A plain or windowed stretch of a side, y0 to y1. */
  wall(F, y0, y1, look, floors = 0, win = look.win) {
    if (y1 - y0 < 0.05) return;
    const w = floors > 0;
    this.on(F, 'wall', 0, y0, 0, F.len, y1 - y0, 1, look.color, { surf: look.surf + (w ? win : 0), seed: look.seed, bays: w ? Math.max(1, Math.round(F.len / look.bay)) : F.len, floors: w ? floors : y1 - y0 });
  }

  // ---------------------------------------------------------------- one front-row building
  /**
   * v: outline; h: height; sides[i]: 'street', 'alley', 'party' (against a neighbour) or null (nothing to see).
   * o: { look, shops: 0..1 (chance of shops), signs: 0..1, tint }
   */
  front(v, h, sides, o) {
    const q = this.q, look = { ...o.look, seed: q() }, trimSurf = look.trimSurf ?? SURF.concrete;
    const floors = Math.max(1, Math.round((h - GROUND) / 3.4)), F0 = base + GROUND, top = base + h, fh = (top - F0) / floors;
    const shops = q() < o.shops, paint = col(pick(q, SHOP_PAINT)), cloth = o.awning ?? col(pick(q, AWNING)), awnings = q() < 0.7;
    const street = [0, 1, 2, 3].filter((i) => sides[i] === 'street');
    const escapeOn = q() < look.escape, balconies = !escapeOn && (o.hotel || q() < look.balcony), pattern = o.hotel ? 0 : Math.floor(q() * 3);

    for (let i = 0; i < 4; i++) {
      const kind = sides[i];
      if (!kind) continue;
      const F = this.side(v, i), bays = Math.max(1, Math.round(F.len / look.bay)), bw = F.len / bays, bayAt = (k) => -F.len / 2 + (k + 0.5) * bw;
      if (kind === 'party') { this.wall(F, base, top, look); this.parapet(F, top, look, trimSurf); continue; }
      this.wall(F, F0, top, look, floors);
      this.parapet(F, top, look, trimSurf);
      if (kind === 'alley') {
        this.wall(F, base, F0, look);
        if (q() < 0.4 && floors > 1 && look.win !== FACADE.curtain) this.escape(F, bayAt(Math.floor(q() * bays)), F0, fh, floors);
        for (let k = 0; k < 3; k++) if (q() < 0.6) this.on(F, 'airCon', (q() - 0.5) * (F.len - 2), F0 + fh * Math.floor(q() * floors) + 0.3, 0, 1, 1, 1, col(0xffffff), { fine: true });
        continue;
      }
      this.fronts.push({ n: FACES[i], at: F.nx ? F.x : F.z, from: F.nx ? v.z0 : v.x0, to: F.nx ? v.z1 : v.x1, top });
      this.groundFloor(F, look, { shops, paint, cloth, awnings, signs: o.signs, sign: i === street[0] ? o.sign : undefined, trimSurf });

      // ---- upper floors
      const escapeBay = escapeOn && i === street[0] && floors > 1 ? Math.floor(q() * bays) : -1;
      const hasBalcony = (k) => balconies && k !== escapeBay && (pattern === 0 || (pattern === 1 ? k % 3 === 1 : k === 0 || k === bays - 1));
      if (escapeBay >= 0) this.escape(F, bayAt(escapeBay), F0, fh, floors);
      for (let k = 0; k < bays; k++) {
        const bal = hasBalcony(k);
        for (let f = 0; f < floors; f++) {
          const y = F0 + f * fh;
          if (bal && (f > 0 || !awnings)) this.on(F, 'balcony', bayAt(k), y + 0.12, 0, bw * (pattern === 0 ? 0.94 : 0.8), 1, 1, look.trim, { surf: SURF.concrete });
          else if (look.sills) this.on(F, 'ledge', bayAt(k), y + fh * 0.22, 0.07, bw * 0.56, 0.12, 0.2, look.trim, { surf: trimSurf, fine: true });
          if (!bal && q() < look.ac) this.on(F, 'airCon', bayAt(k), y + fh * 0.25, 0.02, 0.8, 0.75, 0.7, col(0xffffff), { fine: true });
        }
      }
      if (look.pilasters) for (let k = 0; k <= bays; k += look.win === FACADE.curtain ? 2 : 1) this.on(F, 'pillar', Math.max(-F.len / 2 + 0.18, Math.min(F.len / 2 - 0.18, -F.len / 2 + k * bw)), F0, 0.06, 0.36, top - F0, 0.3, look.trim, { surf: trimSurf });
      if (look.bands || look.belts) for (let f = look.belts ? 2 : 1; f < floors; f += look.belts ? 2 : 1) this.on(F, 'ledge', 0, F0 + f * fh, 0.06, F.len, look.belts ? 0.18 : 0.34, 0.26, look.trim, { surf: trimSurf });
      // cornice: one to three steps
      for (let k = 0; k < look.cornice; k++) this.on(F, 'ledge', 0, top + 0.62 - k * 0.26, (0.62 - k * 0.17) / 2, F.len + (0.62 - k * 0.17) * 0.6, 0.26, 0.62 - k * 0.17, look.trim, { surf: trimSurf });
      if (o.signs && floors > 1 && q() < o.signs * 0.45) {
        // blade sign: stands out from the wall
        const w = 1.9 + q() * 0.8, a = (F.len / 2 - 0.5) * (q() < 0.5 ? -1 : 1);
        this.sign(F, a, F0 + 1.1 + q() * 0.6, w / 2 + 0.25, w, Math.floor(q() * SIGN_NAMES.length), { turn: Math.PI / 2 });
      }
    }
    this.flatRoof(v, top, { tank: look.tank, amount: 1, sheds: q() < 0.7 });
    if (o.roofSign !== undefined) {
      const F = this.side(v, street[0] ?? 0), w = Math.min(F.len * 0.8, 12);
      this.sign(F, 0, top + 1.7 + w / 8, -0.9, w, o.roofSign);
      for (const s of [-0.35, 0, 0.35]) this.on(F, 'pillar', s * w, top, -1.05, 0.12, 1.9 + w / 8, 0.12, col(0x3a3f44), { surf: SURF.steel });
    }
  }

  parapet(F, top, look, surf) {
    this.on(F, 'ledge', 0, top + 0.4, -0.15, F.len, 0.8, 0.3, look.cornice ? look.trim : look.color, { surf: look.win === FACADE.curtain ? surf : look.surf });
  }

  /** The street floor: a row of shop fronts with awnings and signs, or a plain floor with an entrance. */
  groundFloor(F, look, o) {
    const q = this.q, top = base + GROUND, n = Math.max(1, Math.round(F.len / 4.7)), w = F.len / n, h = 3.45;
    const front = (a, sx, paint) => {
      const seed = q();
      this.on(F, 'shopFront', a, base, 0, sx, h, 1, paint, { surf: SURF.paint + FACADE.shop, seed });
      this.onShop({ x: F.x + F.tx * a, z: F.z + F.tz * a, nx: F.nx, nz: F.nz, seed });
    };
    this.on(F, 'ledge', 0, top, 0.13, F.len + 0.2, 0.22, 0.3, look.trim, { surf: o.trimSurf });
    if (o.shops) {
      this.on(F, 'ledge', 0, base + h + (GROUND - h) / 2, -0.12, F.len, GROUND - h, 0.36, o.paint, { surf: SURF.wood }); // board above the shops
      // one or two different shops share the front
      const cut = n > 2 && q() < 0.6 ? 1 + Math.floor(q() * (n - 1)) : n, paint2 = col(pick(q, SHOP_PAINT)), cloth2 = col(pick(q, AWNING));
      for (let k = 0; k < n; k++) {
        const a = -F.len / 2 + (k + 0.5) * w, second = k >= cut;
        front(a, w, second ? paint2 : o.paint);
        if (o.awnings && (second ? q() < 0.5 : true)) this.on(F, 'awning', a, base + 2.62, 0.22, w * 0.9, 1, 1, second ? cloth2 : o.cloth);
      }
      const signs = [[0, cut, o.sign], [cut, n, undefined]];
      for (const [k0, k1, k] of signs) {
        if (k1 <= k0 || (k === undefined && q() > o.signs)) continue;
        const sw = Math.min((k1 - k0) * w * 0.8, 3.4);
        this.sign(F, -F.len / 2 + ((k0 + k1) / 2) * w, base + h + 0.42, 0.18, sw, k ?? Math.floor(q() * SIGN_NAMES.length));
      }
    } else {
      // entrance in the middle, windows either side
      const ew = Math.min(4.4, F.len * 0.5), rest = (F.len - ew) / 2;
      front(0, ew, o.paint);
      this.on(F, 'ledge', 0, base + h + (GROUND - h) / 2, -0.12, ew, GROUND - h, 0.36, look.color, { surf: look.surf });
      this.on(F, 'ledge', 0, base + h + 0.1, 0.75, ew * 0.9, 0.14, 1.5, look.trim, { surf: o.trimSurf }); // canopy
      for (const s of [-1, 1]) this.on(F, 'wall', s * (ew / 2 + rest / 2), base, 0, rest, GROUND, 1, look.color, { surf: look.surf + look.win, seed: q(), bays: Math.max(1, Math.round(rest / look.bay)), floors: 1 });
    }
    // corner posts close the recess of the shop fronts
    for (const s of [-1, 1]) this.on(F, 'pillar', s * (F.len / 2 - 0.16), base, -0.02, 0.36, GROUND, 0.5, look.trim, { surf: o.trimSurf });
  }

  escape(F, a, y, fh, floors) {
    if (F.len < 3.8) return;
    a = Math.max(1.75 - F.len / 2, Math.min(F.len / 2 - 1.75, a)); // clear of the corners
    for (let f = 0; f < floors; f++) this.on(F, f % 2 ? 'fireEscapeB' : 'fireEscape', a, y + f * fh + 0.05, 0, 1, fh, 1, col(0xffffff));
  }

  /** Roof deck with a stair head, air conditioners, vents and sometimes a water tank. */
  flatRoof(v, y, { tank = 0, amount = 1, sheds = true } = {}) {
    const q = this.q, w = v.x1 - v.x0, d = v.z1 - v.z0, x = (v.x0 + v.x1) / 2, z = (v.z0 + v.z1) / 2;
    this.at('ledge', x, y - 0.05, z, w, 0.1, d, col(pick(q, ROOF)), { surf: pick(q, [SURF.roofing, SURF.roofing, SURF.gravel, SURF.concrete]) });
    if (w < 5 || d < 5) return;
    const spot = (m) => [x + (q() - 0.5) * (w - m), z + (q() - 0.5) * (d - m)], sx = q() < 0.5 ? -1 : 1, sz = q() < 0.5 ? -1 : 1;
    if (sheds) this.at('pillar', x + sx * (w / 2 - 2), y, z + sz * (d / 2 - 2.2), 2.4, 2.5, 3, col(0x9a958c), { surf: SURF.concrete });
    if (q() < tank) this.at('roofTank', x - sx * (w / 2 - 2), y, z + (q() - 0.5) * (d - 4), 1, 0.95 + q() * 0.25, 1, col(0xffffff));
    for (let k = 0; k < 1 + amount; k++) { const [a, b] = spot(4), s = 1.6 + q() * 0.9; this.at('airCon', a, y + 0.1, b, s, s, s * 1.4, col(0xffffff), { yaw: Math.floor(q() * 4) * (Math.PI / 2) }); }
    for (let k = 0; k < 3; k++) { const [a, b] = spot(2); this.at('pillar', a, y, b, 0.3, 0.7 + q() * 0.6, 0.3, col(0x85898c), { surf: SURF.steel, fine: true }); }
  }

  // ---------------------------------------------------------------- towers
  /** A tower from y0 (per side: where the wall starts, hidden below) up to h, with one to three set-backs. */
  tower(v, h, { from = [base, base, base, base], tint, steps = 1, crown = false, streets = null } = {}) {
    const q = this.q, kind = q();
    const look = kind < 0.5 ? LOOKS.glass(q, tint) : kind < 0.78 ? LOOKS.stone(q) : LOOKS.concrete(q);
    look.seed = q();
    look.bay = kind < 0.5 ? pick(q, [1.6, 2.2, 3]) : 3.2;
    const trimSurf = look.trimSurf ?? SURF.concrete, trim = { surf: trimSurf };
    const cuts = steps === 1 ? [1] : steps === 2 ? [0.66, 1] : [0.5, 0.8, 1];
    let y0 = null, b = { ...v };
    cuts.forEach((c, s) => {
      const y1 = base + h * c, w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      const lowest = y0 ?? Math.max(...from);
      for (let i = 0; i < 4; i++) {
        const F = this.side(b, i), a = y0 ?? from[i], bays = Math.max(1, Math.round(F.len / look.bay));
        let start = a;
        if (s === 0 && streets?.[i]) { start = base + GROUND; this.groundFloor(F, look, { shops: true, paint: col(0x3a3f45), cloth: col(0x2a4a5c), awnings: false, signs: 0, trimSurf }); }
        this.wall(F, start, y1, look, Math.max(1, Math.round((y1 - start) / 3.6)));
        if (look.win !== FACADE.curtain) for (let k = 2; k < bays; k += 2) this.on(F, 'pillar', -F.len / 2 + (k * F.len) / bays, start, 0.08, 0.5, y1 - start, 0.36, look.trim, trim);
        else if (look.pilasters) for (let k = 3; k < bays; k += 3) this.on(F, 'pillar', -F.len / 2 + (k * F.len) / bays, start, 0.1, 0.16, y1 - start, 0.4, look.trim, trim);
      }
      for (const [sx, sz] of [[0, 0], [1, 0], [1, 1], [0, 1]]) this.at('pillar', sx ? b.x1 : b.x0, Math.min(...from) > base ? Math.min(...from) : lowest > base ? lowest - 6 : base, sz ? b.z1 : b.z0, 0.7, y1 - (Math.min(...from) > base ? Math.min(...from) : lowest > base ? lowest - 6 : base), 0.7, look.trim, trim);
      const every = 26 + q() * 14;
      for (let y = Math.max(lowest, base + GROUND) + every; y < y1 - 8; y += every) this.at('ledge', cx, y, cz, w + 0.5, 0.9, d + 0.5, look.trim, trim);
      this.at('ledge', cx, y1 + 0.45, cz, w + 0.6, 0.9, d + 0.6, look.trim, trim); // roof edge
      this.at('ledge', cx, y1 + 0.92, cz, w - 0.2, 0.06, d - 0.2, col(pick(q, ROOF)), { surf: SURF.roofing });
      y0 = y1 + 0.9;
      const k = 0.13 + q() * 0.05;
      b = { x0: b.x0 + w * k, x1: b.x1 - w * k, z0: b.z0 + d * k, z1: b.z1 - d * k };
    });
    // plant room, and a mast or a tank on top
    const w = b.x1 - b.x0, d = b.z1 - b.z0, x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2, ph = crown ? 7 : 3.4;
    for (let i = 0; i < 4; i++) this.on(this.side(b, i), 'wall', 0, y0, 0, i % 2 ? d : w, ph, 1, crown ? look.color : look.trim, { surf: crown ? look.surf + FACADE.curtain : SURF.corrugated, seed: look.seed, bays: 4, floors: 2 });
    this.at('ledge', x, y0 + ph, z, w + 0.4, 0.4, d + 0.4, look.trim, trim);
    if (crown || h > 85 || q() < 0.3) this.at('pillar', x, y0 + ph, z, 0.35, crown ? 18 : 6 + q() * 8, 0.35, col(0xb8bec2), { surf: SURF.steel });
    else if (q() < 0.5 && w > 4) this.at('roofTank', x, y0 + ph + 0.2, z, 1.3, 1.2, 1.3, col(0xffffff));
    for (let k = 0; k < 2; k++) this.at('airCon', x + (k ? 1 : -1) * w * 0.25, y0 + ph + 0.2, z + d * 0.25, 2.2, 2.2, 3, col(0xffffff));
  }

  // ---------------------------------------------------------------- lots
  look(type, tint) {
    const q = this.q, mix = Object.entries(MIX[type]);
    let t = q() * mix.reduce((n, [, w]) => n + w, 0);
    const name = (mix.find(([, w]) => (t -= w) < 0) ?? mix[0])[0];
    return LOOKS[name](q, type === 'shops' && name === 'plaster' ? tint : undefined);
  }

  /** Cut a length into n uneven pieces. */
  cut(a, b, n) {
    const q = this.q, w = Array.from({ length: n }, () => 0.8 + q() * 0.4), sum = w.reduce((x, y) => x + y, 0), out = [a];
    for (let k = 0; k < n; k++) out.push(k === n - 1 ? b : out[k] + ((b - a) * w[k]) / sum);
    return out;
  }

  /** Downtown corner lot: a front row of low buildings along both streets and a tall tower behind them. */
  towerLot(v, h, sides, { tint, stepped }) {
    const q = this.q, D = 9.5, ix = sides[1] === 'street' ? 1 : 3, iz = sides[0] === 'street' ? 0 : 2; // the two street sides
    const height = () => GROUND + 3.4 * (2 + Math.floor(q() * 4));
    const row = [];
    const zs = iz === 0 ? { z0: v.z1 - D, z1: v.z1 } : { z0: v.z0, z1: v.z0 + D };
    const xc = this.cut(v.x0, v.x1, 3);
    for (let k = 0; k < 3; k++) {
      const s = [null, k < 2 ? 'party' : ix === 1 ? 'street' : 'alley', null, k > 0 ? 'party' : ix === 3 ? 'street' : 'alley'];
      s[iz] = 'street';
      if ((ix === 1 && k === 2) || (ix === 3 && k === 0)) s[2 - iz] = 'party';
      row.push([{ x0: xc[k], x1: xc[k + 1], ...zs }, s]);
    }
    const xs = ix === 1 ? { x0: v.x1 - D, x1: v.x1 } : { x0: v.x0, x1: v.x0 + D };
    const zc = iz === 0 ? this.cut(v.z0, v.z1 - D, 2) : this.cut(v.z0 + D, v.z1, 2);
    for (let k = 0; k < 2; k++) {
      const s = ['party', null, 'party', null];
      s[ix] = 'street';
      if (iz === 0 && k === 0) s[2] = 'alley';
      if (iz === 2 && k === 1) s[0] = 'alley';
      row.push([{ ...xs, z0: zc[k], z1: zc[k + 1] }, s]);
    }
    let low = Infinity;
    for (const [b, s] of row) {
      const hb = height();
      this.plot(b);
      low = Math.min(low, hb);
      this.front(b, hb, s, { look: this.look('downtown'), shops: 0.85, signs: 0.4 });
    }
    const t = { x0: ix === 1 ? v.x0 : v.x0 + D, x1: ix === 1 ? v.x1 - D : v.x1, z0: iz === 0 ? v.z0 : v.z0 + D, z1: iz === 0 ? v.z1 - D : v.z1 };
    this.plot(t);
    const from = [base, base, base, base];
    from[ix] = from[iz] = base + low - 0.5;
    this.tower(t, h, { from, tint, steps: stepped ? 3 : 1 + Math.floor(q() * 2) });
  }

  /** One lot of a mid-rise or shopping street: one or two buildings side by side. */
  streetLot(v, h, sides, type, o) {
    const q = this.q, along = o.face[0] ? 'z' : 'x', a = `${along}0`, b = `${along}1`, len = v[b] - v[a];
    if (len < 15 || q() < 0.3) { this.front(v, h, sides, { look: this.look(type, o.tint), ...o }); return; }
    const m = v[a] + len * (0.42 + q() * 0.16), lo = along === 'x' ? 3 : 2, hi = along === 'x' ? 1 : 0; // sides at the low / high end
    const s0 = [...sides], s1 = [...sides];
    s0[hi] = 'party'; s1[lo] = 'party';
    const h2 = Math.max(GROUND + 3.4, h * (0.6 + q() * 0.3)), swap = q() < 0.5;
    this.plot({ ...v, [b]: m });
    this.front({ ...v, [b]: m }, swap ? h : h2, s0, { look: this.look(type, o.tint), ...o });
    this.plot({ ...v, [a]: m });
    this.front({ ...v, [a]: m }, swap ? h2 : h, s1, { look: this.look(type), ...o, sign: undefined, awning: undefined });
  }

  /** Beach hotel: pale walls, a balcony for every room facing the street, sometimes a sign on the roof. */
  hotel(v, h, sides, o) {
    const look = { ...LOOKS.plaster(this.q, o.tint), win: FACADE.office, bay: 3.2, trim: col(0xe6e2d8), belts: true, cornice: 1, ac: 0, tank: 0.1 };
    this.front(v, h, sides, { look, hotel: true, shops: 0.45, signs: 0.2, roofSign: o.sign });
  }

  /** Shed: corrugated or brick walls between pillars, roller doors, a sawtooth roof. */
  warehouse(v, h, sides, { tint, face }) {
    const q = this.q, brick = q() < 0.4, w = v.x1 - v.x0, d = v.z1 - v.z0, x = (v.x0 + v.x1) / 2, z = (v.z0 + v.z1) / 2, top = base + h;
    const look = { surf: brick ? SURF.brick : SURF.corrugated, win: FACADE.sash, color: brick ? col(pick(q, BRICK)) : tint, bay: 4, seed: q() };
    const trim = col(brick ? 0xb7ab96 : 0x6a7278), roof = tint.clone().multiplyScalar(0.7), door = col(pick(q, [0x6a7076, 0x7d3b30, 0x35546b, 0x9aa09c]));
    const main = FACES.findIndex(([a, b]) => a === face[0] && b === face[1]);
    for (let i = 0; i < 4; i++) {
      const F = this.side(v, i), n = Math.max(2, Math.round(F.len / 6));
      this.wall(F, base, top, look, brick ? Math.max(1, Math.round(h / 4)) : 0);
      for (let k = 0; k <= n; k++) this.on(F, 'pillar', Math.max(-F.len / 2 + 0.2, Math.min(F.len / 2 - 0.2, -F.len / 2 + (k * F.len) / n)), base, 0.08, 0.4, h, 0.36, trim, { surf: brick ? SURF.brick : SURF.steel });
      this.on(F, 'ledge', 0, top - 0.1, 0.1, F.len + 0.3, 0.45, 0.4, trim, { surf: SURF.concrete });
      if (i === main) {
        const dw = Math.min(5, F.len * 0.26);
        for (const s of [-1, 1]) {
          this.on(F, 'wall', s * F.len * 0.22, base, 0.29, dw, 4.6, 1, door, { surf: SURF.paint + FACADE.roller, seed: q() });
          for (const e of [-1, 1]) this.on(F, 'pillar', s * F.len * 0.22 + e * (dw / 2), base, 0.16, 0.25, 4.75, 0.34, trim, { surf: SURF.steel });
          this.on(F, 'ledge', s * F.len * 0.22, base + 4.85, 0.55, dw + 0.8, 0.14, 1.1, trim, { surf: SURF.corrugated }); // rain hood
        }
      } else for (let k = 0; k < 2; k++) if (q() < 0.6) this.on(F, 'airCon', (q() - 0.5) * F.len * 0.8, base + 2.6 + q() * 2, 0.1, 1.4, 1.4, 1.2, col(0xffffff), { fine: true });
    }
    const alongX = w > d, L = alongX ? w : d, n = Math.max(2, Math.round(L / 7)), t = L / n;
    for (let k = 0; k < n; k++) {
      const o = -L / 2 + t * (k + 0.5);
      this.at('gable', x + (alongX ? o : 0), top, z + (alongX ? 0 : o), alongX ? d + 0.4 : w + 0.4, 2.2, t, roof, { surf: SURF.corrugated, yaw: alongX ? Math.PI / 2 : 0 });
    }
    if (q() < 0.45) this.at('roofTank', v.x0 - (sides[3] === 'street' ? -3 : -3), top + 0.6, z + (q() - 0.5) * d * 0.5, 1.25, 1.25, 1.25, col(0xffffff));
  }

  /** Suburban house: gabled roof, porch, chimney, a balcony now and then. */
  house(v, h, sides, { tint, tile, face }) {
    const q = this.q, w = v.x1 - v.x0, d = v.z1 - v.z0, x = (v.x0 + v.x1) / 2, z = (v.z0 + v.z1) / 2, top = base + h;
    const look = { surf: pick(q, [SURF.plaster, SURF.wood, SURF.brick]), win: FACADE.sash, color: tint, bay: 2.8, seed: q() }, trim = col(0xe2dccf);
    const floors = Math.max(1, Math.round(h / 3)), main = FACES.findIndex(([a, b]) => a === face[0] && b === face[1]);
    for (let i = 0; i < 4; i++) {
      const F = this.side(v, i), bays = Math.max(1, Math.round(F.len / look.bay));
      this.wall(F, base, top, look, floors);
      this.on(F, 'ledge', 0, base + 0.2, 0.04, F.len + 0.1, 0.4, 0.14, col(0x9b9488), { surf: SURF.stone }); // plinth
      for (let f = 0; f < floors; f++) for (let k = 0; k < bays; k++) this.on(F, 'ledge', -F.len / 2 + ((k + 0.5) * F.len) / bays, base + (h / floors) * (f + 0.22), 0.06, (F.len / bays) * 0.55, 0.1, 0.18, trim, { surf: SURF.paint, fine: true });
      if (i !== main) continue;
      const pw = Math.min(3.6, F.len * 0.5);
      this.on(F, 'wall', 0, base, 0.05, 1.05, 2.2, 1, col(pick(q, [0x5a2f24, 0x2f4a5a, 0x3f5a3a, 0x6b4a2c])), { surf: SURF.wood }); // front door
      this.on(F, 'ledge', 0, base + 0.09, 0.8, pw, 0.18, 1.6, col(0xa29b8e), { surf: SURF.concrete });
      for (const s of [-1, 1]) this.on(F, 'pillar', s * (pw / 2 - 0.12), base, 1.45, 0.16, 2.6, 0.16, trim, { surf: SURF.wood });
      this.on(F, 'ledge', 0, base + 2.68, 0.85, pw + 0.3, 0.16, 1.7, tile, { surf: SURF.tiles });
      if (floors > 1 && q() < 0.4) this.on(F, 'balcony', 0, base + 2.9, 0.05, pw * 0.9, 1, 1, trim, { surf: SURF.wood });
    }
    const alongX = w > d;
    this.at('gable', x, top, z, (alongX ? w : d) + 0.9, 2.7, (alongX ? d : w) + 0.9, tile, { surf: SURF.tiles, yaw: alongX ? 0 : Math.PI / 2 });
    this.at('pillar', x + w * 0.22, top, z + d * 0.18, 0.7, 3.3, 0.7, col(0x8a5a48), { surf: SURF.brick });
  }

  /** Tall narrow house on the canal, gable to the water and to the street; some have a shop below. */
  canalHouse(v, h, sides, { tint, tile }) {
    const q = this.q, w = v.x1 - v.x0, x = (v.x0 + v.x1) / 2, z = (v.z0 + v.z1) / 2, d = v.z1 - v.z0, top = base + h;
    const look = { surf: pick(q, [SURF.plaster, SURF.brick, SURF.brick]), win: FACADE.sash, color: tint, trim: col(0xe0d9ca), bay: 2.2, seed: q(), cornice: 1 };
    const shop = q() < 0.45, floors = Math.max(1, Math.round((h - GROUND) / 3.2)), fh = (h - GROUND) / floors, paint = col(pick(q, SHOP_PAINT)), cloth = col(pick(q, AWNING));
    for (let i = 0; i < 4; i++) {
      const F = this.side(v, i), end = i % 2 === 1, bays = Math.max(1, Math.round(F.len / look.bay));
      this.wall(F, base + (end ? GROUND : 0), top, look, end ? floors : 0);
      if (!end) continue;
      this.groundFloor(F, look, { shops: shop, paint, cloth, awnings: true, signs: 0.3, trimSurf: SURF.stone });
      this.fronts.push({ n: FACES[i], at: F.x, from: v.z0, to: v.z1, top });
      for (let f = 0; f < floors; f++) for (let k = 0; k < bays; k++) this.on(F, 'ledge', -F.len / 2 + ((k + 0.5) * F.len) / bays, base + GROUND + fh * (f + 0.22), 0.07, (F.len / bays) * 0.56, 0.12, 0.2, look.trim, { surf: SURF.stone, fine: true });
      this.on(F, 'ledge', 0, top - 0.1, 0.12, F.len + 0.2, 0.28, 0.34, look.trim, { surf: SURF.stone });
      this.on(F, 'ledge', 0, top + 2.9, 0.5, 0.16, 0.18, 1.2, col(0x4a3a2c), { surf: SURF.wood }); // hoist beam
      if (q() < 0.3) this.on(F, 'balcony', 0, base + GROUND + fh * (floors - 1) + 0.1, 0, F.len * 0.5, 1, 1, look.trim, { surf: SURF.stone });
    }
    this.at('gable', x, top, z, w + 0.4, 4.2, d + 0.4, tile, { surf: SURF.tiles });
  }

  // ---------------------------------------------------------------- across the road
  /**
   * Cables between the houses on both sides of a road. Finds, for a point along the road, a wall on each side that is
   * high enough, and hangs one to three cables between them, clear of the traffic lights and buses.
   */
  cables(blockOf, roads, spans) {
    const q = rng(this.seed ^ 0xcab1e);
    const wall = (axis, dir, near, s) => this.fronts.find((f) => (axis === 'z' ? f.n[0] : f.n[1]) === dir && Math.abs(f.at - near) < 16 && s > f.from + 0.6 && s < f.to - 0.6 && f.top > 9.5);
    this.cableCount = 0;
    for (const axis of ['x', 'z']) for (const c of roads) for (const [a, b] of spans) for (let k = 0; k < 3; k++) {
      const s = a + 9 + ((b - a - 18) * (k + q())) / 3, n = 1 + Math.floor(q() * 3), y0 = 7.9 + q() * 1.2, y1 = 7.9 + q() * 1.2;
      if (q() < 0.25) continue;
      // the wall on the low side faces +, the one on the high side faces -
      const A = wall(axis, 1, c, s), B = wall(axis, -1, c, s);
      if (!A || !B) continue;
      const L = B.at - A.at, mid = (A.at + B.at) / 2;
      for (let j = 0; j < n; j++) {
        const t = s + j * 0.32 - 0.3, ya = y0 + j * 0.16, yb = y1 + (q() - 0.5) * 0.3, len = Math.hypot(L, yb - ya);
        const [x, z] = axis === 'z' ? [mid, t] : [t, mid];
        // local +x runs to +x (yaw 0) or to -z (yaw 90 degrees)
        blockOf(x, z).add('cable', x, (ya + yb) / 2, z, axis === 'z' ? 0 : Math.PI / 2, len, 1, 1, WHITE, { roll: Math.atan2(axis === 'z' ? yb - ya : ya - yb, L) });
        this.cableCount++;
      }
    }
  }
}
const WHITE = new THREE.Color(1, 1, 1);
