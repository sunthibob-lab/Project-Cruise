import * as THREE from 'three';

/**
 * Thousands of small lights, a handful per pixel. The ground is divided into square cells and each cell lists the
 * lights that matter most there, strongest first; a pixel looks up its cell and only works those out. Street lamps,
 * signs and shop windows are listed once for the whole map (fine cells); the lamps of moving traffic go into a
 * second, coarser grid around the camera every frame.
 *
 * A light: { x, y, z, r, color, power, dir: [x, y, z], c0, beam }. r = reach in metres (it fades to nothing there);
 * dir and c0 = the cone it shines in (brightness runs from 0 at cos = c0 to full straight ahead; c0 = -5: all round);
 * beam = a car's dipped headlight pair.
 */
const SPAN = 1400, CELL = 4, N = SPAN / CELL, SLOTS = 8; // static grid, centred on the city
const DYN_CELL = 8, DYN_N = 64, DYN_SLOTS = 4, DYN_MAX = 192;
const ROW = 64; // lights per row of the data texture, 3 texels each

const dataTexture = (w, h) => { const t = new THREE.DataTexture(new Float32Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
const indexTexture = (w, h) => {
  const t = new THREE.DataTexture(new Uint16Array(w * h * 4), w, h, THREE.RGBAIntegerFormat, THREE.UnsignedShortType);
  t.internalFormat = 'RGBA16UI';
  t.needsUpdate = true;
  return t;
};

export const GRID_UNIFORMS = {
  uLightCells: { value: indexTexture(1, 1) },
  uLights: { value: dataTexture(3, 1) },
  uCarCells: { value: indexTexture(DYN_N, DYN_N) },
  uCarLights: { value: dataTexture(ROW * 3, Math.ceil(DYN_MAX / ROW)) },
  uCarOrigin: { value: new THREE.Vector2() },
  uCarLightOn: { value: 0 },
  uLightTop: { value: 0 }, // height above which no light reaches: towers skip the search
  uLightMax: { value: SLOTS }, // lights worked out per pixel (fewer on Low)
};

export const GRID_PARS = /* glsl */`
uniform highp usampler2D uLightCells, uCarCells; uniform highp sampler2D uLights, uCarLights;
uniform vec2 uCarOrigin; uniform float uCarLightOn, uLightTop; uniform int uLightMax;
// How far a car's dipped beam reaches a point L away: wide and flat, cut off just above the horizon.
float dipped(vec3 L, vec3 dir) {
  vec2 h = normalize(dir.xz); float fw = dot(L.xz, h);
  if (fw < 0.05) return 0.0;
  float a = dot(L.xz, vec2(-h.y, h.x)) / fw, e = L.y / fw - dir.y / max(0.2, length(dir.xz));
  return exp(-a * a * 5.0) * (1.0 - smoothstep(-0.03, 0.03, e)) * exp(-max(0.0, -e - 0.05) * 3.0) + 0.05 * exp(-a * a * 1.5 - e * e * 3.0);
}
// Light i of a list at point P: its colour there (0 = out of reach), and the direction to it.
vec3 gridLight(highp sampler2D list, uint i, vec3 P, out vec3 L) {
  ivec2 t = ivec2((int(i) % ${ROW}) * 3, int(i) / ${ROW});
  vec4 a = texelFetch(list, t, 0);
  vec3 D = a.xyz - P; float d2 = dot(D, D), k = d2 / (a.w * a.w);
  L = vec3(0.0, 1.0, 0.0);
  if (k >= 1.0) return vec3(0.0);
  vec4 c = texelFetch(list, t + ivec2(1, 0), 0), s = texelFetch(list, t + ivec2(2, 0), 0);
  L = D * inversesqrt(d2 + 1e-4);
  float edge = (1.0 - k * k) * (1.0 - k * k);
  if (c.w > 0.5) return c.rgb * (edge * dipped(-D, s.xyz) / (9.0 + d2));
  return c.rgb * (edge * smoothstep(s.w, 1.0, -dot(L, s.xyz)) / (1.0 + d2));
}
`;

/** Inside the light loop of three's shaders: adds the lights of the pixel's cells. */
export const GRID_LIGHTS = /* glsl */`
  if (uLampOn > 0.003 && vGfxW.y < uLightTop) {
    ivec2 cell = ivec2(floor((vGfxW.xz + ${(SPAN / 2).toFixed(1)}) / ${CELL.toFixed(1)}));
    float away = length(vGfxW - cameraPosition);
    int most = min(uLightMax, away > 110.0 ? 4 : away > 70.0 ? 6 : 8);
    if (cell.x >= 0 && cell.y >= 0 && cell.x < ${N} && cell.y < ${N}) {
      uvec4 list = texelFetch(uLightCells, ivec2(cell.x * 2, cell.y), 0);
      for (int k = 0; k < most; k++) {
        if (k == 4) list = texelFetch(uLightCells, ivec2(cell.x * 2 + 1, cell.y), 0);
        uint id = list[k & 3];
        if (id == 0u) break;
        vec3 L, c = gridLight(uLights, id - 1u, vGfxW, L);
        ADD_LIGHT(c * uLampOn, L)
      }
    }
  }
  if (uCarLightOn > 0.003 && vGfxW.y < 9.0) {
    ivec2 cell = ivec2(floor((vGfxW.xz - uCarOrigin) / ${DYN_CELL.toFixed(1)}));
    if (cell.x >= 0 && cell.y >= 0 && cell.x < ${DYN_N} && cell.y < ${DYN_N}) {
      uvec4 list = texelFetch(uCarCells, cell, 0);
      for (int k = 0; k < min(uLightMax, ${DYN_SLOTS}); k++) {
        uint id = list[k];
        if (id == 0u) break;
        vec3 L, c = gridLight(uCarLights, id - 1u, vGfxW, L);
        ADD_LIGHT(c * uCarLightOn, L)
      }
    }
  }`;

function write(data, i, l) {
  const o = (Math.floor(i / ROW) * ROW * 3 + (i % ROW) * 3) * 4, d = l.dir || [0, -1, 0];
  data[o] = l.x; data[o + 1] = l.y; data[o + 2] = l.z; data[o + 3] = l.r;
  data[o + 4] = l.color.r * l.power; data[o + 5] = l.color.g * l.power; data[o + 6] = l.color.b * l.power; data[o + 7] = l.beam ? 1 : 0;
  data[o + 8] = d[0]; data[o + 9] = d[1]; data[o + 10] = d[2]; data[o + 11] = l.c0 ?? -5;
}

/** How much light l can throw into the cell (cx, cz) of half size h, on the ground or a wall there. */
function reach(l, cx, cz, h) {
  const dx = Math.max(0, Math.abs(l.x - cx) - h), dz = Math.max(0, Math.abs(l.z - cz) - h), d2 = dx * dx + dz * dz;
  const k = d2 / (l.r * l.r);
  if (k >= 1) return 0;
  const peak = l.power * Math.max(l.color.r, l.color.g, l.color.b);
  if (l.beam) {
    const X = cx - l.x, Z = cz - l.z, fw = X * l.dir[0] + Z * l.dir[2], side = Math.abs(X * l.dir[2] - Z * l.dir[0]), slack = h * 1.42;
    if (fw < -slack || side > 0.95 * Math.max(0, fw) + slack + 1) return 0;
    return ((1 - k * k) ** 2 * peak * Math.exp(-((Math.max(0, side - slack) / Math.max(1, fw)) ** 2) * 5)) / (9 + d2);
  }
  return ((1 - k * k) ** 2 * peak) / (4 + d2);
}

/** Fill a grid of n x n cells with the strongest `slots` lights of each. Returns how full the cells are. */
function fill(lights, count, out, n, cell, x0, z0, slots) {
  const best = new Float32Array(n * n * slots);
  out.fill(0);
  let crowded = 0;
  for (let i = 0; i < count; i++) {
    const l = lights[i];
    const a0 = Math.max(0, Math.floor((l.x - l.r - x0) / cell)), a1 = Math.min(n - 1, Math.floor((l.x + l.r - x0) / cell));
    const b0 = Math.max(0, Math.floor((l.z - l.r - z0) / cell)), b1 = Math.min(n - 1, Math.floor((l.z + l.r - z0) / cell));
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
      let v = reach(l, x0 + (a + 0.5) * cell, z0 + (b + 0.5) * cell, cell / 2), id = i + 1;
      if (v < 0.012) continue; // too weak to see
      const o = (b * n + a) * slots;
      if (best[o + slots - 1] > 0) crowded++;
      for (let s = 0; s < slots; s++) {
        if (v <= best[o + s]) continue;
        const tv = best[o + s], ti = out[o + s];
        best[o + s] = v; out[o + s] = id;
        v = tv; id = ti;
        if (!id) break;
      }
    }
  }
  return crowded;
}

/** The lights that never move: street lamps, signs, shop windows. Called once. */
export function setCityLights(lights) {
  const U = GRID_UNIFORMS;
  for (const k of ['uLightCells', 'uLights']) U[k].value.dispose();
  const list = (U.uLights.value = dataTexture(ROW * 3, Math.max(1, Math.ceil(lights.length / ROW))));
  lights.forEach((l, i) => write(list.image.data, i, l));
  U.uLightTop.value = lights.reduce((m, l) => Math.max(m, l.y + l.r), 0);
  const cells = (U.uLightCells.value = indexTexture(N * 2, N)); // two texels of four per cell
  return { lights: lights.length, crowded: fill(lights, lights.length, cells.image.data, N, CELL, -SPAN / 2, -SPAN / 2, SLOTS) };
}

/** The lamps of moving cars, every frame. */
export function setCarLights(lights, camera, on) {
  const U = GRID_UNIFORMS, count = Math.min(lights.length, DYN_MAX);
  U.uCarLightOn.value = count ? on : 0;
  if (!count || on < 0.003) return;
  const half = (DYN_N / 2) * DYN_CELL;
  const x0 = Math.floor(camera.x / DYN_CELL) * DYN_CELL - half, z0 = Math.floor(camera.z / DYN_CELL) * DYN_CELL - half;
  U.uCarOrigin.value.set(x0, z0);
  const data = U.uCarLights.value, cells = U.uCarCells.value;
  for (let i = 0; i < count; i++) write(data.image.data, i, lights[i]);
  fill(lights, count, cells.image.data, DYN_N, DYN_CELL, x0, z0, DYN_SLOTS);
  data.needsUpdate = cells.needsUpdate = true;
}

/** The ids (from 0) of the lights listed for a point, strongest first (for tests). */
export function lightsAt(x, z) {
  const a = Math.floor((x + SPAN / 2) / CELL), b = Math.floor((z + SPAN / 2) / CELL), d = GRID_UNIFORMS.uLightCells.value.image.data;
  return Array.from(d.slice((b * N + a) * SLOTS, (b * N + a + 1) * SLOTS)).filter(Boolean).map((i) => i - 1);
}
