import * as THREE from 'three';

/** A colour made of a given surface (SURF.*, gfx/Surfaces.js): boxes drawn in it get that material. */
export const tinted = (hex, surf) => Object.assign(new THREE.Color(hex), { surf });

/**
 * Accumulates simple quads/boxes into one BufferGeometry (one draw call)
 * with vertex colors and world-scaled UVs. Each quad also says what it is made of (`surf`, a layer of the
 * surface library plus an optional window pattern, see gfx/WorldMaterial.js) and carries a random seed.
 */
export class MeshBuilder {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
    this.sf = [];
    this.surf = 0; // material of the next quads
    this.seed = 0; // per building: varies its windows and stains
  }

  /** Set the material (and seed) of the quads that follow. */
  use(surf, seed = this.seed) {
    this.surf = surf;
    this.seed = seed;
    return this;
  }

  /** Quad from 4 corners (counter-clockwise seen from the front). */
  quad(a, b, c, d, n, uvs, color, surf = color.surf ?? this.surf) {
    const base = this.pos.length / 3;
    for (const p of [a, b, c, d]) this.pos.push(p[0], p[1], p[2]);
    for (let i = 0; i < 4; i++) {
      this.nrm.push(n[0], n[1], n[2]);
      this.col.push(color.r, color.g, color.b);
      this.sf.push(surf, this.seed);
    }
    this.uv.push(...uvs);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /**
   * Axis-aligned box. opts: { uvScale: [u per m, v per m], top, bottom, sides, topColor, rotY, surf, topSurf,
   * cell: [w, h] } (cell: the sides' uvs count whole window bays and floors of about that size)
   */
  box(cx, cy, cz, sx, sy, sz, color, opts = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const [us, vs] = opts.uvScale || [1, 1];
    const surf = opts.surf ?? color.surf ?? this.surf, cell = opts.cell;
    const nu = (l) => (cell ? Math.max(1, Math.round(l / cell[0])) : l * us), nv = cell ? Math.max(1, Math.round(sy / cell[1])) : sy * vs;
    const rot = opts.rotY || 0;
    const cs = Math.cos(rot), sn = Math.sin(rot);
    const P = (x, y, z) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs];
    const N = (x, y, z) => [x * cs + z * sn, y, -x * sn + z * cs];
    const sides = opts.sides !== false;
    if (sides) {
      // +z
      this.quad(P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), N(0, 0, 1),
        [0, 0, nu(sx), 0, nu(sx), nv, 0, nv], color, surf);
      // -z
      this.quad(P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), N(0, 0, -1),
        [0, 0, nu(sx), 0, nu(sx), nv, 0, nv], color, surf);
      // +x
      this.quad(P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), N(1, 0, 0),
        [0, 0, nu(sz), 0, nu(sz), nv, 0, nv], color, surf);
      // -x
      this.quad(P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), N(-1, 0, 0),
        [0, 0, nu(sz), 0, nu(sz), nv, 0, nv], color, surf);
    }
    if (opts.top !== false) {
      const tc = opts.topColor || color;
      (opts.topTo || this).quad(P(-hx, hy, hz), P(hx, hy, hz), P(hx, hy, -hz), P(-hx, hy, -hz), N(0, 1, 0),
        [0, 0, sx * us, 0, sx * us, sz * us, 0, sz * us], tc, opts.topSurf ?? tc.surf ?? (surf & 31));
    }
    if (opts.bottom) {
      this.quad(P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, -hy, hz), P(-hx, -hy, hz), N(0, -1, 0),
        [0, 0, 1, 0, 1, 1, 0, 1], color, surf & 31);
    }
  }

  /** Flat horizontal rectangle (for road markings), optionally rotated about Y. */
  flat(cx, y, cz, sx, sz, color, rotY = 0) {
    const hx = sx / 2, hz = sz / 2;
    const cs = Math.cos(rotY), sn = Math.sin(rotY);
    const P = (x, z) => [cx + x * cs + z * sn, y, cz - x * sn + z * cs];
    this.quad(P(-hx, hz), P(hx, hz), P(hx, -hz), P(-hx, -hz), [0, 1, 0], [0, 0, sx, 0, sx, sz, 0, sz], color);
  }

  /** Gabled roof along the X axis. */
  gable(cx, baseY, cz, sx, sz, h, color, rotY = 0) {
    const hx = sx / 2, hz = sz / 2;
    const cs = Math.cos(rotY), sn = Math.sin(rotY);
    const P = (x, y, z) => [cx + x * cs + z * sn, baseY + y, cz - x * sn + z * cs];
    const N = (x, y, z) => {
      const l = Math.hypot(x, y, z);
      return [(x * cs + z * sn) / l, y / l, (-x * sn + z * cs) / l];
    };
    const slope = Math.hypot(hz, h);
    this.quad(P(-hx, 0, hz), P(hx, 0, hz), P(hx, h, 0), P(-hx, h, 0), N(0, hz, h), [0, 0, sx, 0, sx, slope, 0, slope], color);
    this.quad(P(hx, 0, -hz), P(-hx, 0, -hz), P(-hx, h, 0), P(hx, h, 0), N(0, hz, -h), [0, 0, sx, 0, sx, slope, 0, slope], color);
    // Gable ends (triangles as degenerate quads)
    this.quad(P(hx, 0, hz), P(hx, 0, -hz), P(hx, h, 0), P(hx, h, 0), N(1, 0, 0), [0, 0, 1, 0, 0.5, 1, 0.5, 1], color);
    this.quad(P(-hx, 0, -hz), P(-hx, 0, hz), P(-hx, h, 0), P(-hx, h, 0), N(-1, 0, 0), [0, 0, 1, 0, 0.5, 1, 0.5, 1], color);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.sf, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
