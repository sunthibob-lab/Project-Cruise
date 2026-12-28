import * as THREE from 'three';

/**
 * The game's surface library: every tiling material (concrete, brick, asphalt, rock, leather ...) as one layer of two
 * texture arrays, so the whole world shares two textures and one shader.
 *
 *   uSurfA  rgb = colour, as a multiplier of the mesh colour / 2 (0.5 = unchanged) · a = roughness
 *   uSurfB  rg = normal (tangent space) · b = cavity (1 = open, darker in joints and cracks) · a = metalness
 *
 * Everything is generated once at start-up from a few shared seamless noise fields (no downloads).
 */

export const SURF = {
  concrete: 0, plaster: 1, brick: 2, stone: 3, paint: 4, corrugated: 5, steel: 6, wood: 7, roofing: 8, tiles: 9,
  asphalt: 10, paving: 11, grass: 12, dirt: 13, gravel: 14, rock: 15, sand: 16, cracks: 17, leather: 18, fabric: 19,
};
/** Size of one tile in metres, by layer. */
export const TILE = [4, 2.4, 2, 3.2, 3, 2, 2, 2.4, 3, 2.4, 3, 4, 3, 4, 2, 9, 4, 14, 0.16, 0.05];
const LAYERS = TILE.length;

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seamless fractal value noise, normalised to 0..1. fx, fy = cells across the tile in the first octave. */
function fbm(N, fx, fy, octaves, seed, gain = 0.5) {
  const out = new Float32Array(N * N), r = rng(seed);
  let amp = 1;
  for (let o = 0; o < octaves && fx <= N / 2 && fy <= N / 2; o++, fx *= 2, fy *= 2, amp *= gain) {
    const g = new Float32Array(fx * fy).map(() => r());
    const xi = new Int32Array(N), xj = new Int32Array(N), xt = new Float32Array(N);
    for (let x = 0; x < N; x++) { const u = (x / N) * fx, i = Math.floor(u), f = u - i; xi[x] = i; xj[x] = (i + 1) % fx; xt[x] = f * f * (3 - 2 * f); }
    for (let y = 0, k = 0; y < N; y++) {
      const v = (y / N) * fy, j = Math.floor(v), f = v - j, t = f * f * (3 - 2 * f), a = j * fx, b = ((j + 1) % fy) * fx;
      for (let x = 0; x < N; x++, k++) {
        const i = xi[x], i2 = xj[x], s = xt[x];
        const p = g[a + i] + (g[a + i2] - g[a + i]) * s, q = g[b + i] + (g[b + i2] - g[b + i]) * s;
        out[k] += amp * (p + (q - p) * t);
      }
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
  return out;
}

/** Seamless cellular noise: distance to the nearest point, distance to the cell edge, and a value per cell. */
function cells(N, n, seed) {
  const r = rng(seed), px = [], py = [], id = [];
  for (let i = 0; i < n * n; i++) { px.push(r()); py.push(r()); id.push(r()); }
  const f1 = new Float32Array(N * N), edge = new Float32Array(N * N), val = new Float32Array(N * N);
  for (let y = 0, k = 0; y < N; y++) {
    const v = (y / N) * n, cy = Math.floor(v);
    for (let x = 0; x < N; x++, k++) {
      const u = (x / N) * n, cx = Math.floor(u);
      let a = 9, b = 9, w = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const i = ((cy + dy + n) % n) * n + ((cx + dx + n) % n);
        const ex = cx + dx + px[i] - u, ey = cy + dy + py[i] - v, d = ex * ex + ey * ey;
        if (d < a) { b = a; a = d; w = i; } else if (d < b) b = d;
      }
      f1[k] = Math.sqrt(a); edge[k] = Math.sqrt(b) - f1[k]; val[k] = id[w];
    }
  }
  return { f1, edge, val };
}

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Block pattern: { e: distance to the joint in tile units, id: value per block }. */
function blocks(cols, rows, offset, seed) {
  const r = rng(seed), ids = Array.from({ length: cols * rows }, () => r());
  return (u, v) => {
    const y = v * rows, j = Math.floor(y) % rows, x = u * cols + (j % 2 ? offset : 0), i = ((Math.floor(x) % cols) + cols) % cols;
    const fx = x - Math.floor(x), fy = y - Math.floor(y);
    return { e: Math.min(Math.min(fx, 1 - fx) / cols, Math.min(fy, 1 - fy) / rows), id: ids[j * cols + i], fx, fy };
  };
}

/** One recipe per layer: (pixel index, u, v) → [tint r, g, b, roughness, height, cavity, metalness]. */
function recipes(N) {
  const soft = fbm(N, 3, 3, 5, 11), mid = fbm(N, 9, 9, 5, 23), fine = fbm(N, 48, 48, 3, 37, 0.7), grain = fbm(N, 128, 128, 2, 41, 0.8);
  const vert = fbm(N, 64, 3, 4, 53), horiz = fbm(N, 3, 128, 2, 59, 0.7), small = cells(N, 40, 61), big = cells(N, 7, 67), stones = cells(N, 22, 71);
  const at = (f, i, dx, dy) => { const x = (i + dx) & (N - 1), y = (((i / N) | 0) + dy) & (N - 1); return f[y * N + x]; };
  const brick = blocks(8, 24, 0.5, 5), ashlar = blocks(4, 8, 0.5, 7), plank = blocks(1, 1, 0, 9), slab = blocks(2, 2, 0, 13), tile = blocks(8, 10, 0.5, 15);
  const plankId = Array.from({ length: 16 }, rng(17));
  const g = (t) => [t, t, t];
  return [
    // concrete: cast, blotchy, pores, faint form lines
    (i, u, v) => { const pore = step(0.8, 0.9, fine[i]) * step(0.45, 0.7, mid[i]), form = step(0.006, 0, Math.min(v % 0.5, 0.5 - (v % 0.5))); return [...g(0.8 + 0.24 * soft[i] + 0.16 * mid[i] - 0.16 * pore - 0.12 * form), 0.86 + 0.1 * mid[i], 0.35 * mid[i] + 0.1 * grain[i] - 0.5 * pore - 0.4 * form, 1 - 0.35 * pore - 0.3 * form, 0]; },
    // plaster / stucco
    (i) => [...g(0.88 + 0.12 * soft[i] + 0.08 * fine[i]), 0.9, 0.55 * fine[i] + 0.3 * grain[i] + 0.2 * mid[i], 0.92 + 0.08 * fine[i], 0],
    // brick
    (i, u, v) => { const b = brick(u, v), m = step(0.0016, 0.0042, b.e + 0.0012 * (fine[i] - 0.5)); const t = (0.72 + 0.5 * b.id) * (0.86 + 0.28 * fine[i]); const mo = 1.05 + 0.2 * mid[i]; return [mo + (t * 1.02 - mo) * m, mo + (t * 0.97 - mo) * m, mo + (t * 0.93 - mo) * m, 0.88 + 0.07 * m * grain[i], 1.1 * m + 0.25 * fine[i], 0.62 + 0.38 * m, 0]; },
    // stone blocks
    (i, u, v) => { const b = ashlar(u, v), m = step(0.001, 0.005, b.e); const t = (0.84 + 0.22 * b.id) * (0.85 + 0.25 * mid[i] + 0.08 * fine[i]); return [t, t * 0.985, t * 0.96, 0.82 + 0.1 * fine[i], 0.9 * m + 0.35 * mid[i] + 0.15 * grain[i], 0.6 + 0.4 * m, 0]; },
    // painted metal: nearly flat, a few chips and rust spots
    (i) => { const chip = step(0.93, 0.95, at(mid, i, 90, 40)) * step(0.5, 0.75, soft[i]); const t = 0.95 + 0.08 * soft[i]; return [t + (0.75 - t) * chip, t + (0.42 - t) * chip, t + (0.28 - t) * chip, 0.4 + 0.12 * soft[i] + 0.45 * chip, 0.08 * mid[i] - 0.25 * chip, 1 - 0.2 * chip, 0.12 * (1 - chip)]; },
    // corrugated sheet: ribs along v, stained
    (i, u) => { const w = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 14), st = step(0.55, 0.85, vert[i]); const t = 0.92 + 0.1 * soft[i] - 0.2 * st; return [t, t * (1 - 0.08 * st), t * (1 - 0.16 * st), 0.46 + 0.25 * st, 2.6 * w, 0.62 + 0.38 * w, 0.35 * (1 - 0.6 * st)]; },
    // steel: brushed, faintly stained
    (i) => [...g(0.9 + 0.12 * horiz[i] + 0.08 * soft[i]), 0.34 + 0.2 * soft[i] + 0.08 * horiz[i], 0.12 * horiz[i], 1, 0.85],
    // wood planks along u
    (i, u, v) => { const y = v * 12, j = Math.floor(y) % 12, f = y - Math.floor(y), m = step(0.02, 0.07, Math.min(f, 1 - f)); const gr = at(horiz, i, j * 37, 0); const t = (0.72 + 0.35 * plankId[j]) * (0.78 + 0.34 * gr); return [t, t * 0.96, t * 0.9, 0.74 + 0.16 * gr, 1.0 * m + 0.35 * gr, 0.5 + 0.5 * m, 0]; },
    // roofing felt with grit and seams
    (i, u, v) => { const s = step(0.008, 0.002, Math.min(v % 0.3333, 0.3333 - (v % 0.3333))), pond = step(0.62, 0.8, soft[i]); return [...g(0.78 + 0.3 * grain[i] - 0.14 * pond - 0.15 * s), 0.95 - 0.18 * pond, 0.5 * grain[i] + 0.6 * s, 1 - 0.3 * s, 0]; },
    // roof tiles: rounded courses overlapping down the slope
    (i, u, v) => { const b = tile(u, v), round = Math.sin(b.fx * Math.PI), lap = 1 - b.fy; const t = (0.78 + 0.36 * b.id) * (0.85 + 0.2 * fine[i]); return [t, t * 0.96, t * 0.93, 0.8, 1.6 * round ** 0.6 + 1.5 * lap, (0.45 + 0.55 * step(0, 0.18, b.fx * (1 - b.fx) * 4)) * (0.6 + 0.4 * step(1.0, 0.86, b.fy)), 0]; },
    // asphalt: dark binder with light stones of several sizes
    (i) => { const st = step(0.32, 0.12, small.f1[i]) * small.val[i]; const t = 0.7 + 0.2 * mid[i] + 0.3 * st * small.val[i] + 0.22 * grain[i]; return [t, t, t * 1.01, 0.93 - 0.14 * st, 1.0 * st + 0.7 * grain[i] + 0.25 * fine[i], 0.72 + 0.28 * Math.max(st, grain[i]), 0]; },
    // paving slabs, 2 x 2 per tile
    (i, u, v) => { const b = slab(u, v), m = step(0.0012, 0.0035, b.e), gum = step(0.9, 0.93, at(mid, i, 33, 71)); const t = (0.88 + 0.14 * b.id) * (0.84 + 0.16 * mid[i] + 0.1 * fine[i]) - 0.22 * gum; return [...g(t * (0.62 + 0.38 * m)), 0.86 + 0.08 * fine[i], 1.1 * m + 0.25 * fine[i] + 0.2 * grain[i], 0.55 + 0.45 * m, 0]; },
    // grass: blades and clumps
    (i) => { const bl = at(vert, i, 0, 0) * 0.35 + 0.65 * grain[i], cl = mid[i]; const t = 0.5 + 0.55 * bl + 0.3 * cl; const dry = step(0.62, 0.9, at(mid, i, 200, 90)); return [t * (0.95 + 0.35 * dry), t * (1.02 + 0.08 * dry), t * (0.82 - 0.1 * dry), 0.92, 1.5 * grain[i] + 1.1 * cl + 0.7 * fine[i], 0.45 + 0.55 * bl, 0]; },
    // dirt with pebbles
    (i) => { const p = step(0.3, 0.16, stones.f1[i]) * step(0.6, 0.8, stones.val[i]); const t = 0.7 + 0.32 * mid[i] + 0.16 * fine[i]; return [t + 0.2 * p, t * 0.98 + 0.22 * p, t * 0.94 + 0.26 * p, 0.95 - 0.12 * p, 1.4 * p + 0.8 * mid[i] + 0.5 * fine[i], 0.7 + 0.3 * fine[i], 0]; },
    // gravel: packed stones
    (i) => { const m = step(0.02, 0.2, small.edge[i]); const t = (0.62 + 0.62 * small.val[i]) * (0.35 + 0.65 * m); return [t, t * 0.98, t * 0.94, 0.88, 2.2 * m * (1 - small.f1[i]), 0.3 + 0.7 * m, 0]; },
    // rock: facets, strata and cracks
    (i, u, v) => { const c = step(0.0, 0.09, big.edge[i]), rid = 1 - Math.abs(2 * at(mid, i, 60, 10) - 1); const t = (0.72 + 0.24 * big.val[i]) * (0.72 + 0.3 * mid[i] + 0.16 * fine[i]) * (0.72 + 0.28 * c); return [t * 1.02, t, t * 0.95, 0.86 + 0.08 * fine[i], 2.6 * big.val[i] * c + 2.2 * rid + 1.4 * mid[i] + 0.5 * fine[i], 0.5 + 0.5 * c * (0.6 + 0.4 * mid[i]), 0]; },
    // sand: wind ripples
    (i, u, v) => { const w = 0.5 + 0.5 * Math.sin((v * 16 + 2.2 * soft[i]) * Math.PI * 2); return [...g(0.88 + 0.08 * w + 0.1 * grain[i] + 0.06 * mid[i]), 0.94, 0.7 * w + 0.35 * grain[i] + 0.4 * mid[i], 0.88 + 0.12 * w, 0]; },
    // cracks and repairs for roads: tint darkens, cavity marks the crack line, metalness marks patches (so roads read one texture for all of it)
    (i) => { const e = big.edge[i] + 0.09 * (fine[i] - 0.5) + 0.1 * (mid[i] - 0.5), on = step(0.55, 0.7, soft[i]) * step(0.3, 0.5, at(mid, i, 120, 60)); const c = step(0.011, 0.003, Math.abs(e - 0.03)) * on; const patch = big.val[i] > 0.86 ? step(0.03, 0.05, big.edge[i]) : 0; return [...g(1 - 0.55 * c), 0.5, -1.4 * c, 1 - c, patch]; },
    // leather: small creased cells
    (i) => { const m = step(0.0, 0.22, stones.edge[i]); return [...g(0.9 + 0.12 * m), 0.55 + 0.2 * (1 - m), 0.9 * m + 0.15 * mid[i], 0.7 + 0.3 * m, 0]; },
    // fabric: plain weave
    (i, u, v) => { const a = Math.sin(u * Math.PI * 32), b = Math.sin(v * Math.PI * 32), w = a * b > 0 ? Math.abs(a) : Math.abs(b); return [...g(0.72 + 0.4 * w), 0.96, 1.4 * w, 0.5 + 0.5 * w, 0]; },
  ];
}

const FINE = { value: 1 }; // 0: skip the finest road and wall details (low graphics)
const A = { value: null }, B = { value: null }, M = { value: null };
/** Shared uniforms for shaders that use the library. */
export const SURF_UNIFORMS = { uSurfA: A, uSurfB: B, uMacro: M, uFine: FINE };

let anisotropy = 4;
/** Bumps need less filtering than colour. */
const bumpAniso = () => Math.max(1, anisotropy / 2);
/** How sharp surfaces stay at a glancing angle (texture samples per pixel): 'low' | 'medium' | 'high' | 'ultra'. */
export function setSurfaceDetail(level) {
  const n = { low: 1, medium: 2, high: 4, ultra: 8 }[level] ?? 4;
  FINE.value = level === 'low' ? 0 : 1;
  if (n === anisotropy) return;
  anisotropy = n;
  if (A.value) { A.value.anisotropy = n; A.value.needsUpdate = true; }
  if (B.value) { B.value.anisotropy = bumpAniso(); B.value.needsUpdate = true; }
}

/** Generate the arrays (once). size: 512 normally, 256 on the low graphics preset. */
export function buildSurfaces(size = 512) {
  if (A.value) return;
  const N = size, a = new Uint8Array(N * N * 4 * LAYERS), b = new Uint8Array(N * N * 4 * LAYERS), h = new Float32Array(N * N);
  const list = recipes(N);
  list.forEach((f, l) => {
    const o = l * N * N * 4;
    for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
      const p = f(i, x / N, y / N), k = o + i * 4;
      a[k] = clamp(p[0] * 0.5) * 255; a[k + 1] = clamp(p[1] * 0.5) * 255; a[k + 2] = clamp(p[2] * 0.5) * 255; a[k + 3] = clamp(p[3]) * 255;
      h[i] = p[4]; b[k + 2] = clamp(p[5]) * 255; b[k + 3] = clamp(p[6]) * 255;
    }
    const s = 1.15 * (N / 512);
    for (let y = 0, i = 0; y < N; y++) {
      const yu = ((y + 1) & (N - 1)) * N, yd = ((y - 1) & (N - 1)) * N;
      for (let x = 0; x < N; x++, i++) {
        const dx = (h[y * N + ((x + 1) & (N - 1))] - h[y * N + ((x - 1) & (N - 1))]) * s, dy = (h[yu + x] - h[yd + x]) * s;
        const il = 127 / Math.sqrt(dx * dx + dy * dy + 1), k = o + i * 4;
        b[k] = 127.5 - dx * il; b[k + 1] = 127.5 - dy * il;
      }
    }
  });
  const tex = (data) => {
    const t = new THREE.DataArrayTexture(data, N, N, LAYERS);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = anisotropy;
    t.needsUpdate = true;
    return t;
  };
  // Large-scale blotches: a small separate texture, read several times per pixel, so it is kept cheap (no anisotropy).
  const H = N / 2, mac = new Uint8Array(H * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) {
    let v = 0;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) v += a[((y * 2 + j) * N + x * 2 + i) * 4] / 255;
    mac[y * H + x] = clamp((v * 0.5 - 0.8) * 2.6) * 255;
  }
  const mt = (M.value = new THREE.DataTexture(mac, H, H, THREE.RedFormat));
  mt.wrapS = mt.wrapT = THREE.RepeatWrapping;
  mt.magFilter = THREE.LinearFilter;
  mt.minFilter = THREE.LinearMipmapLinearFilter;
  mt.generateMipmaps = true;
  mt.needsUpdate = true;
  A.value = tex(a);
  B.value = tex(b);
  B.value.anisotropy = bumpAniso();
}

/** GLSL: surf(uv in metres, layer) and the helpers the world and car shaders share. */
export const SURF_GLSL = /* glsl */`
uniform highp sampler2DArray uSurfA, uSurfB; uniform sampler2D uMacro; uniform float uFine;
const float TILE[${LAYERS}] = float[${LAYERS}](${TILE.map((t) => t.toFixed(3)).join(', ')});
struct Surf { vec3 tint; float rough; vec2 n; float ao; float metal; };
Surf surf(vec2 m, int l) {
  vec3 q = vec3(m / TILE[l], float(l));
  vec4 a = texture(uSurfA, q), b = vec4(0.5, 0.5, 0.94, 0.0);
  if (uFine > 0.5) b = texture(uSurfB, q);
  return Surf(a.rgb * 2.0, a.a, b.rg * 2.0 - 1.0, b.b, b.a);
}
Surf surfMix(Surf a, Surf b, float k) {
  return Surf(mix(a.tint, b.tint, k), mix(a.rough, b.rough, k), mix(a.n, b.n, k), mix(a.ao, b.ao, k), mix(a.metal, b.metal, k));
}
// Large-scale blotches, 0..1
float macroN(vec2 m) { return texture(uMacro, m / 23.0).r; }
float gHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;
