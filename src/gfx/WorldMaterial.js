import * as THREE from 'three';
import { applyWorldLight, GFX } from './WorldLight.js';
import { SURF, SURF_GLSL, SURF_UNIFORMS } from './Surfaces.js';
import { HALF, PITCH, ROAD, EDGE, SEA_Y, SHORE_Z, CANAL_X, CANAL_W, HWY, HWY_LINKS } from '../world/Layout.js';

/**
 * Physically based materials for the city and the land, drawn from the surface library (Surfaces.js):
 * - worldMaterial(): buildings, pavements, walls and props. Every quad names its surface (MeshBuilder `surf`), so
 *   brick, glass, steel and wood share one material and one draw call. Textures are laid out from the world position.
 * - roadMaterial() / markingMaterial(): asphalt with wheel tracks, repairs, cracks and puddles, and worn paint on it.
 * - terrainMaterial(): grass, dirt, gravel, sand and rock blended by slope, height and distance to roads and water.
 */

/** Window patterns, added to a surface: brick with sash windows = SURF.brick + FACADE.sash. */
export const FACADE = { none: 0, curtain: 32, office: 64, sash: 96, shop: 128, roller: 160 };

const float = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** Shared shader set-up: world position and normal, the surface library, and the hooks for colour, roughness and normal. */
/** How far away city blocks are drawn (world/CityParts.js); the last stretch melts into the haze. */
export const BLOCK_VIEW = { value: 460 };
export const BLOCK_FADE_PARS = 'uniform float uBlockView;';
/** Thin out a fragment d metres away in the last 6 % of the block view distance. */
export const blockFade = (d) => `{ float bk = smoothstep(uBlockView * 0.94, uBlockView, ${d}); if (bk > 0.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < bk) discard; }`;

/**
 * attribute: true = the surface is a vertex attribute; 'parts' = instanced building parts, with surface, seed and window
 * grid per copy (iSurf) and, per vertex, an own surface or -1 for the copy's, and how far it takes the copy's colour (aPart).
 */
function patch(mat, key, { attribute = true, pars = '', main }) {
  const parts = attribute === 'parts';
  mat.onBeforeCompile = (sh) => {
    applyWorldLight(sh);
    Object.assign(sh.uniforms, SURF_UNIFORMS);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${parts ? 'attribute vec2 aPart; attribute vec4 iSurf; flat varying vec2 vSurf;' : attribute ? 'attribute vec2 aSurf; flat varying vec2 vSurf;' : ''} varying vec3 vGfxN; varying vec2 vGfxUv;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
${parts ? 'vSurf = vec2(aPart.x < 0.0 ? iSurf.x : aPart.x, iSurf.y);' : attribute ? 'vSurf = aSurf;' : ''} vGfxUv = uv${parts ? ' * iSurf.zw' : ''}; vec3 gn0 = objectNormal;
#ifdef USE_INSTANCING
  mat3 gm = mat3(instanceMatrix); // stretched copies: undo the scale
  gn0 = gm * (gn0 / vec3(dot(gm[0], gm[0]), dot(gm[1], gm[1]), dot(gm[2], gm[2])));
#endif
vGfxN = normalize(mat3(modelMatrix) * gn0);`);
    if (parts) {
      sh.uniforms.uBlockView = BLOCK_VIEW;
      sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = color * mix(vec3(1.0), instanceColor.rgb, aPart.y);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <map_fragment>', `float bd = length(vGfxW.xz - cameraPosition.xz); ${blockFade('bd')}\n#include <map_fragment>`)
        .replace('float hz = smoothstep(fogNear, fogFar, vFogDepth);', 'float hz = max(smoothstep(fogNear, fogFar, vFogDepth), 0.95 * smoothstep(uBlockView * 0.55, uBlockView * 0.95, bd));');
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <dithering_pars_fragment>', `#include <dithering_pars_fragment>
${parts ? BLOCK_FADE_PARS : ''}
${attribute ? 'flat varying vec2 vSurf;' : ''} varying vec3 vGfxN; varying vec2 vGfxUv;
${SURF_GLSL}
float gRough, gMetal, gAO; vec3 gNormal, gEmit;
// Rain: darker and smoother; standing water where the noise is low. up = how level the surface is.
void soak(inout vec3 col, float wet, float puddle, vec3 up) {
  float k = clamp(wet, 0.0, 1.0);
  col *= 1.0 - 0.42 * k;
  gRough = mix(gRough, min(gRough, 0.42), k);
  gRough = mix(gRough, 0.04, puddle);
  col *= 1.0 - 0.35 * puddle;
  gNormal = normalize(mix(gNormal, up, puddle * 0.96));
}
${pars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ gEmit = vec3(0.0); gAO = 1.0; gMetal = 0.0; ${main} }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNormal, 0.0)).xyz); nonPerturbedNormal = normalize((viewMatrix * vec4(normalize(vGfxN), 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEmit;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO * gAO;');
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const FACADES = /* glsl */`
// Windows, one per uv cell, a third of them lit at night, each with its own blinds, light and slight tilt. Fades to an even tone when cells get tiny.
void facade(int style, float seed, vec3 T, vec3 Bt, vec3 N, vec3 tint, inout vec3 col) {
  vec2 id = floor(vGfxUv), f = vGfxUv - id, w = max(fwidth(vGfxUv), 1e-4);
  float r1 = gHash(id + seed * 97.0), r2 = gHash(id.yx + seed * 31.0 + 5.0), far = smoothstep(0.3, 0.9, max(w.x, w.y));
  vec2 lo, hi; float lit, met = 0.0, fr = 0.0, WINDOWS_LIT = 0.33; vec3 frame = vec3(0.75), glass = vec3(0.035, 0.045, 0.052);
  if (style == 1) { lo = vec2(0.025, 0.2); hi = vec2(0.975, 0.98); lit = WINDOWS_LIT; met = 0.62; frame = vec3(0.3); fr = 0.012; }
  else if (style == 2) { lo = vec2(0.12, 0.2); hi = vec2(0.88, 0.84); lit = WINDOWS_LIT; met = 0.4; frame = vec3(0.1); fr = 0.016; }
  else if (style == 3) { float dx = 0.05 * floor(fract(seed * 7.0) * 3.0); lo = vec2(0.3 - dx, 0.24); hi = vec2(0.7 + dx, 0.8); lit = WINDOWS_LIT; met = 0.3; frame = fract(seed * 13.0) > 0.35 ? vec3(0.8, 0.79, 0.76) : vec3(0.12, 0.13, 0.13); fr = 0.022; }
  else { lo = vec2(0.03, 0.1); hi = vec2(0.97, 0.84); lit = 0.85; met = 0.3; frame = vec3(0.09); fr = 0.02; }
  vec2 a = clamp((f - lo) / w + 0.5, 0.0, 1.0) * clamp((hi - f) / w + 0.5, 0.0, 1.0);
  float open = a.x * a.y;
  vec2 b = clamp((f - lo - fr) / w + 0.5, 0.0, 1.0) * clamp((hi - fr - f) / w + 0.5, 0.0, 1.0);
  float pane = b.x * b.y;
  if (style != 1) pane *= 1.0 - clamp((fr * 0.6 - abs(f.x - 0.5)) / w.x + 0.5, 0.0, 1.0);
  if (style == 3) pane *= 1.0 - clamp((fr * 0.6 - abs(f.y - 0.52)) / w.y + 0.5, 0.0, 1.0);
  vec2 sz = hi - lo; float area = sz.x * sz.y;
  open = mix(open, area, far); pane = mix(pane, area * 0.9, far);
  vec2 g = clamp((f - lo) / sz, 0.0, 1.0);
  float blind = style == 4 ? 0.0 : mix(step(0.45, r2) * smoothstep(-0.02, 0.02, g.y - r1 * 1.1), 0.25, far);
  float reveal = mix(smoothstep(0.0, style == 1 ? 0.04 : 0.16, 1.0 - g.y) * smoothstep(0.0, 0.05, g.x), 0.85, far);
  if (style == 1) glass = tint * 0.34;
  vec3 room = glass;
  if (style == 4) { // goods on shelves
    room = vec3(0.075, 0.068, 0.06) * (0.5 + 0.7 * g.y);
    if (far < 0.99) { vec2 item = floor(g * vec2(11.0, 5.0)) + id * 9.0; float ih = gHash(item), shelf = step(g.y, 0.62) * step(0.25, ih);
      room = mix(room, vec3(0.05 + 0.2 * ih) + 0.09 * vec3(gHash(item + 1.0), gHash(item + 3.0), gHash(item + 6.0)), 0.3 * shelf * (1.0 - far)); }
  }
  vec3 gl = mix(room, vec3(0.42, 0.4, 0.36) * (0.8 + 0.2 * sin(g.y * 90.0) * (1.0 - far)), blind * (style == 1 ? 0.18 : 0.55)) * reveal;
  // wall: dirt washed down below the sills
  if (style != 1 && style != 4) {
    float under = smoothstep(lo.y, 0.0, f.y) * step(lo.x, f.x) * step(f.x, hi.x) * (1.0 - far);
    col *= 1.0 - 0.2 * under * gHash(vec2(floor(f.x * 40.0), id.x));
    gAO *= 1.0 - 0.25 * open;
  }
  if (style == 1) { col = mix(col, tint * 0.22, 0.75 * (1.0 - far)); gRough = mix(gRough, 0.28, 0.6); gMetal = 0.3; } // spandrel panels between the floors
  col = mix(col, frame, open * (1.0 - pane));
  gRough = mix(mix(gRough, 0.45, open), 0.07, pane);
  gMetal = mix(gMetal, met * (1.0 - 0.4 * blind), pane);
  col = mix(col, gl + vec3(0.4, 0.44, 0.47) * met * (1.0 - blind) * (style == 1 ? 0.3 : 0.7), pane);
  vec2 tl = (vec2(r1, r2) - 0.5) * (style == 1 ? 0.028 : 0.05) * (1.0 - far);
  gNormal = normalize(mix(gNormal, N + T * tl.x + Bt * tl.y, pane));
  float on = mix(step(r1, lit) , lit, far);
  vec3 lamp = r2 > 0.62 ? vec3(0.72, 0.86, 1.0) : r2 > 0.2 ? vec3(1.0, 0.7, 0.4) : vec3(1.0, 0.55, 0.28);
  float deep = mix(0.45 + 0.55 * g.y, 0.7, far);
  gEmit = (style == 4 ? room * 0.55 * on * pane * (1.0 - uNight) : vec3(0.0)) + lamp * (style == 4 ? 0.45 + 4.0 * room : vec3(1.0)) * on * pane * deep * (0.35 + 0.65 * r2) * (1.0 - 0.45 * blind) * uNight * (style == 4 ? 0.8 : 0.42);
}`;

/** Buildings, pavements, walls and props: the surface named by each quad, stained and weathered. */
export function worldMaterial(opts = {}) {
  return solidMaterial('gfx-world', true, opts);
}
/** The same for the instanced building parts (world/CityParts.js). */
export function partMaterial(opts = {}) {
  return solidMaterial('gfx-parts', 'parts', opts);
}

function solidMaterial(key, attribute, opts) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, ...opts }), key, {
    attribute,
    pars: FACADES,
    main: /* glsl */`
      int code = int(vSurf.x + 0.5), layer = code % 32, style = code / 32;
      vec3 N = normalize(vGfxN), T, Bt, P = vGfxW;
      bool level = abs(N.y) > 0.93;
      if (level) { T = vec3(1.0, 0.0, 0.0); Bt = vec3(0.0, 0.0, -1.0); }
      else { T = normalize(vec3(N.z, 0.0, -N.x)); Bt = cross(N, T); }
      vec2 m = vec2(dot(P, T), dot(P, Bt));
      // glass towers are all panes and spandrels: no wall texture to read
      Surf s = Surf(vec3(1.0), 0.5, vec2(0.0), 1.0, 0.0);
      if (style != 1) s = surf(m, layer);
      vec3 tint = diffuseColor.rgb;
      if (style > 0 || layer == ${SURF.plaster} || layer == ${SURF.brick}) tint = mix(tint, vec3(dot(tint, vec3(0.3, 0.55, 0.15))), 0.45) * 0.92; // aged paint
      float big = macroN(m + vSurf.y * 40.0), dist = length(cameraPosition - P);
      vec3 col = tint * s.tint;
      gRough = s.rough; gMetal = s.metal; gAO = mix(1.0, s.ao, 0.85);
      float nk = 1.0 - smoothstep(60.0, 160.0, dist);
      gNormal = normalize(N + (T * s.n.x + Bt * s.n.y) * nk);
      // weathering: blotches everywhere, streaks down the walls, splashed dirt at the foot
      col *= 0.86 + 0.24 * big;
      if (uFine < 0.5) { gMetal = layer == ${SURF.steel} || layer == ${SURF.corrugated} ? 0.5 : 0.0; }
      else if (level && N.y > 0.0) {
        float soil = smoothstep(0.55, 0.95, macroN(m * 2.7 + 9.0));
        col *= 1.0 - 0.18 * soil;
        if (layer == ${SURF.paving}) { col *= 1.0 - 0.22 * smoothstep(0.5, 0.9, macroN(m * 6.0 + 3.0)); }
      } else if (style != 1) {
        float st = texture(uMacro, vec2(m.x / 2.9 + vSurf.y, m.y / 46.0)).r;
        col *= 1.0 - 0.34 * smoothstep(0.31, 0.83, st) * (0.4 + 0.6 * big);
        float foot = exp(-max(0.0, P.y - 0.15) * 1.6);
        col = mix(col, vec3(0.1, 0.085, 0.07), 0.42 * foot * (0.5 + 0.5 * big));
        gAO *= 1.0 - 0.35 * exp(-max(0.0, P.y - 0.15) * 0.9);
      }
      if (style == 5) { // roller door: slats
        float y = m.y * 9.0, sl = sin(y * 6.2832), k = 1.0 - smoothstep(0.2, 0.6, fwidth(y));
        gNormal = normalize(N + Bt * sl * 0.5 * k); gAO *= 1.0 - 0.25 * k * (0.5 + 0.5 * sl); gRough = 0.42; gMetal = 0.45;
      } else if (style > 0) facade(style, vSurf.y, T, Bt, N, tint, col);
      // walls in the canal and the sea: a dark, wet, green tide band
      float tide = 1.0 - smoothstep(${float(SEA_Y + 0.25)}, ${float(SEA_Y + 0.95)}, P.y + 0.25 * big);
      if (tide > 0.0) { col = mix(col, vec3(0.045, 0.06, 0.035), tide * 0.8); gRough = mix(gRough, 0.3, tide); }
      if (uWet > 0.0 && N.y > 0.6 && P.y > 0.0) {
        float pd = level ? smoothstep(0.62 - 0.25 * uWet, 0.7 - 0.2 * uWet, macroN(m * 3.1 + 17.0)) * smoothstep(0.3, 1.0, uWet) : 0.0;
        soak(col, uWet * 0.9, pd, N);
      }
      diffuseColor.rgb = col;`,
  });
}

const ROAD_SPACE = /* glsl */`
// Where a point is on its road: lat = metres from the centre line, along = metres past the junction (large elsewhere).
void roadSpace(vec2 p, out float lat, out float along, out float road) {
  if (vSurf.x > 0.5) { lat = abs(vGfxUv.x); along = 60.0; road = vSurf.x < 1.5 ? 1.0 : 0.0; return; }
  if (max(abs(p.x), abs(p.y)) > ${float(EDGE)}) { lat = 99.0; along = 60.0; road = 0.0; return; }
  vec2 q = abs(mod(p + ${float(HALF + PITCH / 2)}, ${float(PITCH)}) - ${float(PITCH / 2)});
  float h = ${float(ROAD / 2)};
  bool zr = q.x < h, xr = q.y < h;
  if (zr && xr) { lat = 99.0; along = 0.0; road = 1.0; }
  else if (zr) { lat = q.x; along = q.y - h; road = 1.0; }
  else if (xr) { lat = q.y; along = q.x - h; road = 1.0; }
  else { lat = 99.0; along = 60.0; road = 0.0; }
}
struct Road { float track; float oil; float gutter; };
Road roadUse(vec2 p) {
  float lat, along, road; roadSpace(p, lat, along, road);
  float lane = abs(mod(lat, 4.0) - 2.0), e = (lane - 0.82) / 0.34;
  if (vSurf.x > 0.5 && vSurf.y > 20.0) { lane = abs(mod(lat - 1.0, 3.5) - 1.75); e = (lane - 0.8) / 0.34; }
  Road r;
  float on = lat < 50.0 ? road : 0.0;
  r.track = exp(-e * e) * on;
  r.oil = exp(-lane * lane / 0.16) * on * (0.35 + 0.65 * (1.0 - smoothstep(4.0, 26.0, along)));
  r.gutter = vSurf.x < 0.5 ? smoothstep(6.6, 8.0, lat) * on : 0.0;
  return r;
}
float puddles(vec2 m, Road r) {
  float n = 0.62 * macroN(m * 1.7 + 5.0) + 0.38 * macroN(m * 6.3 + 1.0) + 0.16 * r.track + 0.4 * r.gutter;
  return smoothstep(0.86 - 0.36 * uWet, 0.93 - 0.33 * uWet, n) * smoothstep(0.12, 0.6, uWet);
}
// The bare road surface: colour, with gRough / gNormal / gAO set.
vec3 asphalt(vec2 m, Road r) {
  float dist = length(cameraPosition - vGfxW), near = 1.0 - smoothstep(12.0, 45.0, dist);
  Surf a = surf(m * 2.1, ${SURF.asphalt});
  float bTint = 0.88 + 0.24 * macroN(mat2(0.8, 0.6, -0.6, 0.8) * m * 1.76);
  vec4 c = vec4(0.5, 0.5, 1.0, 0.0); // cracks: rg normal, b crack line, a patches
  if (uFine > 0.5) c = texture(uSurfB, vec3(m / TILE[${SURF.cracks}], ${SURF.cracks}.0));
  float big = macroN(m * 0.55), mid = macroN(m * 2.3 + 11.0);
  vec3 col = vec3(0.112, 0.109, 0.105) * mix(vec3(bTint), a.tint, 0.3 + 0.5 * near) * (0.78 + 0.34 * big + 0.12 * mid);
  gRough = 0.9 - 0.05 * mid; gAO = mix(1.0, a.ao, 0.6 * near);
  vec2 n = a.n * (0.15 + 0.4 * near);
  // resurfaced strips: cut rectangles, darker or paler, with a tar seam
  vec2 cell = floor(m / vec2(13.0, 17.0)), q = m / vec2(13.0, 17.0) - cell; float h = gHash(cell + 3.0);
  if (h > 0.66) {
    vec2 c0 = vec2(0.5) + 0.2 * (vec2(gHash(cell + 7.0), gHash(cell + 9.0)) - 0.5), hs = vec2(0.1, 0.08) + 0.2 * vec2(gHash(cell + 1.0), gHash(cell + 2.0));
    vec2 dd = (abs(q - c0) - hs) * vec2(13.0, 17.0) + 0.05 * (mid - 0.5); float sd = max(dd.x, dd.y);
    float in1 = smoothstep(0.03, -0.03, sd), seam = smoothstep(0.09, 0.03, abs(sd));
    col *= mix(1.0, h > 0.83 ? 0.66 : 1.22, in1); col = mix(col, vec3(0.018), seam * 0.75); gRough = mix(gRough, 0.6, seam);
  }
  float patchy = c.a;
  col *= 1.0 - 0.16 * patchy;
  float cr = 1.0 - c.b;
  col *= 1.0 - 0.6 * cr; n += (c.rg * 2.0 - 1.0) * 0.7 * near;
  // use: polished, slightly darker wheel tracks, oil down the lane, dirt washed to the gutter
  col *= 1.0 - 0.2 * r.track * (0.6 + 0.4 * big); gRough -= 0.12 * r.track; n *= 1.0 - 0.4 * r.track;
  float oil = r.oil > 0.01 ? r.oil * smoothstep(0.35, 0.8, textureLod(uMacro, (m * 5.1 + 2.0) / 23.0, log2(1.0 + dist * 0.15)).r * 0.6 + 0.4 * mid) : 0.0;
  col *= 1.0 - 0.5 * oil; gRough -= 0.22 * oil;
  float dirt = r.gutter * (0.35 + 0.65 * mid);
  col = mix(col, vec3(0.13, 0.11, 0.085), 0.5 * dirt);
  gNormal = normalize(vec3(n.x, 1.0, -n.y));
  return col;
}`;

export function roadMaterial(opts = {}) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, ...opts }), 'gfx-road', {
    pars: ROAD_SPACE,
    main: /* glsl */`
      vec2 m = vec2(vGfxW.x, -vGfxW.z);
      Road r = roadUse(vGfxW.xz);
      vec3 col = asphalt(m, r) * diffuseColor.rgb;
      if (uWet > 0.0) soak(col, uWet * (0.75 + 0.25 * r.track), puddles(m, r), vec3(0.0, 1.0, 0.0));
      diffuseColor.rgb = col;`,
  });
}

/** Road paint: thicker and smoother than the asphalt, worn through where the wheels run. */
export function markingMaterial(opts = {}) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, ...opts }), 'gfx-marking', {
    pars: ROAD_SPACE.replace('vSurf.x > 0.5) { lat', 'false) { lat').replace('if (vSurf.x > 0.5 && vSurf.y > 20.0)', 'if (false)').replace('vSurf.x < 0.5 ?', 'true ?'),
    main: /* glsl */`
      vec2 m = vec2(vGfxW.x, -vGfxW.z);
      Road r = roadUse(vGfxW.xz);
      vec3 base = asphalt(m, r), nB = gNormal; float rB = gRough;
      float chips = (0.8 + 0.4 * macroN(m * 11.0)) * 0.55 + 0.45 * macroN(m * 7.0) + 0.22 * r.track;
      float worn = smoothstep(0.78, 1.02, chips) * 0.75;
      vec3 col = mix(diffuseColor.rgb * 0.78 * (0.86 + 0.16 * macroN(m * 3.0)), base, worn);
      gRough = mix(0.58, rB, worn); gNormal = normalize(mix(vec3(0.0, 1.0, 0.0), nB, 0.35 + 0.65 * worn)); gAO = 1.0;
      if (uWet > 0.0) soak(col, uWet * 0.7, puddles(m, r) * 0.9, vec3(0.0, 1.0, 0.0));
      diffuseColor.rgb = col;`,
  });
}

/** Countryside, beach and hills. */
export function terrainMaterial(opts = {}) {
  const links = HWY_LINKS.map((l) => {
    const w = float((l.w ?? 16) / 2), at = float(l.at);
    if (l.side === 'n') return `d = min(d, max(abs(p.x - ${at}) - ${w}, p.y - ${float(-EDGE)}));`;
    if (l.side === 's') return `d = min(d, max(abs(p.x - ${at}) - ${w}, ${float(EDGE)} - p.y));`;
    if (l.side === 'w') return `d = min(d, max(abs(p.y - ${at}) - ${w}, p.x - ${float(-EDGE)}));`;
    return `d = min(d, max(abs(p.y - ${at}) - ${w}, ${float(EDGE)} - p.x));`;
  }).join('\n  ');
  return patch(new THREE.MeshStandardMaterial(opts), 'gfx-terrain', {
    attribute: false,
    pars: /* glsl */`
float boxDist(vec2 p, vec2 c, vec2 h, float r) { vec2 q = abs(p - c) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
// Metres to the nearest road edge outside the street grid.
float roadDist(vec2 p) {
  vec2 c = vec2(${float((HWY.x0 + HWY.x1) / 2)}, ${float((HWY.z0 + HWY.z1) / 2)}), h = vec2(${float((HWY.x1 - HWY.x0) / 2)}, ${float((HWY.z1 - HWY.z0) / 2)});
  float ring = boxDist(p, c, h, ${float(HWY.r)}), d = abs(ring) - ${float(HWY.w / 2)};
  d = min(d, boxDist(p, vec2(0.0), vec2(${float(EDGE)}), 0.0));
  if (ring < 0.0) { ${links} }
  return d;
}
// Rock on steep ground: triplanar, two scales.
Surf triRock(vec3 P, vec3 N) {
  vec3 w = pow(abs(N), vec3(4.0)); w /= w.x + w.y + w.z;
  Surf a = surf(P.zy, ${SURF.rock}), b = surf(P.xz, ${SURF.rock}), c = surf(P.xy, ${SURF.rock});
  Surf s = Surf(a.tint * w.x + b.tint * w.y + c.tint * w.z, 0.9, a.n * w.x + b.n * w.y + c.n * w.z, a.ao * w.x + b.ao * w.y + c.ao * w.z, 0.0);
  vec3 far = texture(uSurfA, vec3(P.zy / 47.0, ${float(SURF.rock)})).rgb * w.x + texture(uSurfA, vec3(P.xz / 47.0, ${float(SURF.rock)})).rgb * w.y + texture(uSurfA, vec3(P.xy / 47.0, ${float(SURF.rock)})).rgb * w.z;
  s.tint *= far * 2.0 + 0.15;
  return s;
}`,
    main: /* glsl */`
      vec3 P = vGfxW, N = normalize(vGfxN);
      vec2 p = P.xz, m = vec2(p.x, -p.y);
      float big = macroN(m * 0.31), mid = macroN(m * 1.3 + 4.0), fine = macroN(m * 5.7 + 8.0), dist = length(cameraPosition - P);
      float edge = roadDist(p) + 1.6 * (fine - 0.5);
      // how much of each: grass on level ground, thinning to dirt in patches, on paths and beside roads
      float sand = smoothstep(-6.0, 5.0, p.y - ${float(EDGE + 1)} + 9.0 * (mid - 0.5)) * step(P.y, 6.0);
      float gravel = (1.0 - smoothstep(0.6, 1.9, edge)) * (1.0 - 0.6 * sand);
      float bare = max(smoothstep(0.62, 0.86, 0.6 * mid + 0.4 * fine), 1.0 - smoothstep(1.4, 4.5, edge));
      float steep = smoothstep(0.86, 0.74, N.y + 0.12 * (mid - 0.5));
      // only the layers that show here are read (each branch starts where its layer's weight is zero)
      float dirty = clamp(bare * 1.3, 0.0, 1.0), cover = max(max(sand, gravel), steep);
      Surf s = Surf(vec3(0.0), 0.92, vec2(0.0), 1.0, 0.0);
      if (cover < 0.995) {
        mat2 turn = mat2(0.8, -0.6, 0.6, 0.8) * 0.21;
        Surf g2 = surf(turn * m, ${SURF.grass}), g = g2;
        if (dist < 90.0) g = surf(m, ${SURF.grass});
        vec3 grass = mix(vec3(0.115, 0.17, 0.035), vec3(0.24, 0.225, 0.075), 0.65 * smoothstep(0.35, 0.95, big) + 0.25 * mid);
        s = Surf(grass * mix(g.tint * (0.55 + 0.45 * g2.tint), g2.tint, smoothstep(20.0, 90.0, dist)), 0.92, g.n + 0.5 * g2.n, g.ao, 0.0);
        if (dirty > 0.0) { Surf d = surf(m, ${SURF.dirt}); d.tint *= vec3(0.25, 0.175, 0.11) * (0.8 + 0.4 * big); s = surfMix(s, d, clamp(bare * (0.75 + 0.5 * (d.tint.r / 0.25 - 0.8)), 0.0, 1.0)); }
      }
      if (sand > 0.0) { Surf sd = surf(m, ${SURF.sand}); sd.tint *= vec3(0.6, 0.47, 0.3) * (0.9 + 0.16 * mid); s = surfMix(s, sd, sand); }
      if (gravel > 0.0) { Surf gr = surf(m, ${SURF.gravel}); gr.tint *= vec3(0.3, 0.285, 0.265); s = surfMix(s, gr, gravel); }
      if (steep > 0.0) { Surf k = triRock(P, N); k.tint *= vec3(0.3, 0.275, 0.245); s = surfMix(s, k, steep); }
      float nk = 1.0 - smoothstep(40.0, 130.0, dist);
      vec3 col = s.tint;
      gRough = s.rough; gAO = mix(1.0, s.ao, 0.8 * nk + 0.2);
      gNormal = normalize(N + vec3(s.n.x, 0.0, -s.n.y) * nk);
      // wet ground beside the canal and along the tide line
      float canal = max(abs(p.x - ${float(CANAL_X)}) - ${float(CANAL_W / 2)}, ${float(EDGE)} - p.y);
      float damp = max(1.0 - smoothstep(0.5, 5.0, canal + 3.0 * (fine - 0.5)), smoothstep(-11.0, -3.0, p.y - ${float(SHORE_Z)} + 4.0 * (mid - 0.5)) * step(P.y, 6.0) * step(p.y, ${float(SHORE_Z + 2)}));
      float wet = max(damp, uWet * 0.6);
      if (wet > 0.0) soak(col, wet, max(0.55 * smoothstep(0.75, 1.0, damp) * sand, smoothstep(0.75, 0.85, mid) * smoothstep(0.5, 1.0, uWet) * (1.0 - steep)), N);
      diffuseColor.rgb = col;`,
  });
}

/** The sea and the canal: moving ripples over dark water, mirrored sky at a low angle. */
export function waterMaterial(opts = {}) {
  return patch(new THREE.MeshStandardMaterial(opts), 'gfx-water', {
    attribute: false,
    main: /* glsl */`
      vec2 m = vec2(vGfxW.x, -vGfxW.z); float dist = length(cameraPosition - vGfxW);
      if (vGfxN.y > 0.5) {
        vec2 n = texture(uSurfB, vec3(m / 9.0 + vec2(uTime * 0.021, uTime * 0.013), 0.0)).rg + texture(uSurfB, vec3(m.yx / 5.3 - vec2(uTime * 0.03, uTime * 0.011), 1.0)).rg
          + texture(uSurfB, vec3(m / 37.0 + vec2(-uTime * 0.008, uTime * 0.01), 12.0)).rg - 1.5;
        gNormal = normalize(vec3(n.x, 2.6 + dist * 0.012, -n.y));
        gRough = 0.05 + 0.16 * smoothstep(30.0, 400.0, dist);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.05, 0.05), 0.55) * (0.2 + 0.12 * macroN(m * 0.4 + uTime * 0.01));
      } else { gNormal = normalize(vGfxN); gRough = 0.35; }`,
  });
}
export { SURF, GFX };
