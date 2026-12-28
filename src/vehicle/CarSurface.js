import * as THREE from 'three';
import { applyWorldLight } from '../gfx/WorldLight.js';
import { SURF, SURF_GLSL, SURF_UNIFORMS } from '../gfx/Surfaces.js';

/**
 * What the cars are made of, drawn per pixel in car space (so nothing slides when a panel swings, dents or falls off):
 * metallic flakes and clear coat, textured plastic, brushed and cast metal, carbon weave, leather, fabric, tyre tread,
 * brake dust, heat-coloured exhaust tips, plus road grime, arch spray, soot and worn paint over everything.
 *
 * `aWear` (body position xyz, 1 - wear) is written by DamageVisual for every part of the body. Wheels have none and use
 * their own coordinates (x = axle).
 */

const KIND = {
  paint: 0, plastic: 1, gloss: 2, chrome: 3, brushed: 4, carbon: 5, leather: 6, fabric: 7, soft: 8,
  tire: 9, rim: 10, disc: 11, caliper: 12, exhaust: 13, glass: 14, hub: 15, grille: 16,
};

/** Paint finishes: [id, label, looks]. coat = clear coat strength, coatRough = how soft its reflections are. */
export const PAINT_FINISHES = [
  ['gloss', 'Gloss', { roughness: 0.45, metalness: 0, coat: 1, coatRough: 0.03, flake: 0 }],
  ['metallic', 'Metallic', { roughness: 0.4, metalness: 0.5, coat: 1, coatRough: 0.035, flake: 1 }],
  ['satin', 'Satin', { roughness: 0.42, metalness: 0.35, coat: 0.45, coatRough: 0.36, flake: 0.35 }],
  ['matte', 'Matte', { roughness: 0.68, metalness: 0.08, coat: 0.02, coatRough: 0.6, flake: 0 }],
];
export const finishLook = (id) => (PAINT_FINISHES.find((f) => f[0] === id) || PAINT_FINISHES[0])[2];

/** Uniforms one car's materials share. */
export function carUniforms() {
  return {
    uArch: { value: [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0)] }, // z, y, radius
    uGround: { value: -0.5 }, // body-space height of the road
    uGrime: { value: 0.1 }, // 0 clean .. 1 filthy
    uFlake: { value: 0 },
    uExh: { value: new THREE.Vector3(0, -9, 9) }, // |x|, y, z of the outlets
    uTire: { value: new THREE.Vector3(0.33, 0.22, 0.11) }, // tyre radius, rim radius, half width
  };
}

const VERT = /* glsl */`#include <common>
attribute vec4 aWear;
varying vec4 vWear;
varying vec3 vObj;`;

const COMMON = /* glsl */`#include <dithering_pars_fragment>
varying vec4 vWear;
varying vec3 vObj;
uniform int uKind;
uniform vec3 uArch[2]; uniform float uGround, uGrime, uFlake; uniform vec3 uExh, uTire;
${SURF_GLSL}
float wearBare = 0.0, wearDull = 0.0, cGrime = 0.0, cRough = 1.0, cRoughAdd = 0.0, cMetal = 1.0, cAO = 1.0, cBump = 0.0;
vec2 cN = vec2(0.0), cUv = vec2(0.0); vec3 cFlake = vec3(0.0);
float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), f.x), mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), f.x), mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float tN(vec2 q) { return texture(uMacro, q).r; }
// Dirt thrown up from the road: along the sills, out of the wheel arches (mostly behind them), run marks down the sides.
float grime(vec3 p) {
  vec2 q = vec2(p.z + p.x * 0.7, p.y + p.x * 0.45);
  float h = p.y - uGround, n = 0.45 * tN(q * 0.45) + 0.3 * tN(q * 1.7) + 0.25 * tN(q * 6.3);
  float low = 1.0 - smoothstep(0.16, 0.62, h + (n - 0.5) * 0.4);
  float arch = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 d = vec2(p.z - uArch[i].x, p.y - uArch[i].y);
    float r = length(d) - uArch[i].z;
    arch = max(arch, 1.0 - smoothstep(0.0, 0.12 + 0.34 * smoothstep(-0.1, 0.35, d.x), r));
  }
  float run = smoothstep(0.52, 0.85, tN(vec2(p.z * 2.6 + p.x, p.y * 0.09))) * (1.0 - smoothstep(0.55, 1.15, h));
  float g = low * (0.5 + 0.7 * n) + arch * (0.35 + 0.8 * n) + 0.4 * run + 0.35 * uGrime * n;
  return clamp(g * uGrime * 1.25, 0.0, 0.92);
}
vec3 bumpNormal(vec3 N, vec3 p, float h) {
  vec3 sx = dFdx(p), sy = dFdy(p), r1 = cross(sy, N), r2 = cross(N, sx);
  float det = dot(sx, r1);
  return normalize(abs(det) * N - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2));
}
vec3 tiltNormal(vec3 N, vec3 p, vec2 uv, vec2 n) {
  vec3 q0 = dFdx(p), q1 = dFdy(p), a = cross(q1, N), b = cross(N, q0);
  vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max(dot(T, T), dot(B, B));
  return normalize(N + (T * n.x + B * n.y) * (d > 0.0 ? inversesqrt(d) : 0.0));
}`;

const SURFACE = /* glsl */`#include <color_fragment>
{
  vec3 p = vWear.xyz, fw = fwidth(p);
  float px = max(fw.x, max(fw.y, fw.z)); // size of a pixel on the car
  vec3 fn = abs(cross(dFdx(p), dFdy(p)));
  cUv = fn.x > max(fn.y, fn.z) ? p.zy : fn.y > fn.z ? p.xz : p.xy;
  bool body = uKind < 9 || uKind == 13 || uKind == 14 || uKind == 16;
  if (uKind == 0) {
    // Flakes: tiny mirrors at random angles under the clear coat, faded out before they can shimmer.
    float cell = 0.0011 * exp2(clamp(ceil(log2(px / 0.0011 + 0.0001)), 0.0, 2.0));
    vec3 c = floor(p / cell);
    float fade = uFine * (1.0 - smoothstep(0.6, 2.4, px / cell));
    if (fade * uFlake > 0.0) {
      cFlake = (vec3(wHash(c), wHash(c + 31.7), wHash(c + 71.3)) - 0.5) * uFlake * fade;
      diffuseColor.rgb *= 1.0 + 0.12 * uFlake * fade * (wHash(c + 11.1) - 0.5);
    }
    float cloud = tN(cUv * 0.8); // slight unevenness left by the spray gun
    cRough = 0.94 + 0.12 * cloud;
    float w = 1.0 - vWear.w;
    if (w > 0.015) {
      vec3 q = p + 20.0;
      float k = sqrt(min(w, 1.0));
      float big = wNoise(q * 4.0), chip = 0.62 * wNoise(q * 17.0) + 0.38 * wNoise(q * 47.0);
      float edge = 0.86 - 0.24 * k - 0.16 * (big - 0.5);
      float scr = wNoise(vec3(q.x * 70.0, q.y * 95.0 + q.z * 5.0, q.z * 2.2)) * (0.55 + 0.45 * wNoise(q * 2.7));
      float metal = smoothstep(edge, edge + 0.03, chip), scratch = 0.75 * smoothstep(0.86 - 0.24 * k, 0.92 - 0.24 * k, scr);
      float primer = smoothstep(edge - 0.045, edge - 0.02, chip) * (1.0 - metal);
      wearBare = max(metal, scratch);
      wearDull = k * (0.35 + 0.65 * big);
      cBump = -0.0006 * max(metal, 0.5 * primer);
      diffuseColor.rgb *= 1.0 - 0.3 * wearDull;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2), primer * 0.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.275, 0.285) * (0.6 + 0.7 * big), wearBare);
      wearDull = max(wearDull, primer);
    }
  } else if (uKind == 1 || uKind == 8 || uKind == 6) {
    // Grained plastic, soft-touch trim and leather
    Surf s = surf(cUv * (uKind == 1 ? 0.55 : uKind == 8 ? 0.8 : 1.0), ${SURF.leather});
    float near = 1.0 - smoothstep(0.0012, 0.005, px);
    cN = s.n * (uKind == 6 ? 0.8 : 0.45) * near;
    diffuseColor.rgb *= mix(1.0, 0.75 + 0.3 * s.ao, near) * (0.88 + 0.24 * tN(cUv * 1.3));
    cRough = uKind == 6 ? 0.55 + 0.35 * s.rough : 0.9 + 0.15 * s.rough;
  } else if (uKind == 7) {
    Surf s = surf(cUv, ${SURF.fabric});
    float near = 1.0 - smoothstep(0.0006, 0.003, px);
    cN = s.n * near;
    diffuseColor.rgb *= mix(vec3(1.0), s.tint * (0.6 + 0.4 * s.ao), near);
  } else if (uKind == 4) {
    float b = tN(vec2(cUv.x * 0.25, cUv.y * 22.0));
    cRough = 0.8 + 0.5 * b * (1.0 - smoothstep(0.002, 0.008, px)); diffuseColor.rgb *= 0.88 + 0.2 * b;
  } else if (uKind == 5) {
    // 2 x 2 twill
    vec2 w = cUv / 0.0065, i = floor(w), f = fract(w);
    float near = 1.0 - smoothstep(0.0016, 0.005, px), over = step(mod(i.x + i.y, 4.0), 1.5);
    diffuseColor.rgb *= mix(1.0, over > 0.5 ? 1.55 : 0.55, near);
    cN = (over > 0.5 ? vec2(f.x - 0.5, 0.0) : vec2(0.0, f.y - 0.5)) * 0.6 * near;
  } else if (uKind == 13) {
    // Exhaust tip: straw, purple and blue bands where the metal has been hot, soot at the lip
    float t = uExh.z - p.z + 0.012 * tN(cUv * 4.0);
    vec3 heat = mix(vec3(0.5, 0.52, 0.56), vec3(0.72, 0.5, 0.24), smoothstep(0.13, 0.085, t));
    heat = mix(heat, vec3(0.45, 0.2, 0.42), smoothstep(0.085, 0.055, t));
    heat = mix(heat, vec3(0.16, 0.25, 0.5), smoothstep(0.055, 0.028, t));
    float soot = smoothstep(0.02, 0.0, t) * (0.55 + 0.45 * tN(cUv * 3.0));
    diffuseColor.rgb = mix(heat, vec3(0.018), soot);
    cRough = 1.0 + 3.0 * soot; cMetal = 1.0 - 0.9 * soot;
  } else if (uKind == 16) {
    cRough = 0.9 + 0.2 * tN(cUv * 1.7);
  }
  if (uKind >= 9 && uKind <= 15 && uKind != 13 && uKind != 14) {
    float r = length(vObj.yz), a = atan(vObj.z, vObj.y), ax = abs(vObj.x);
    float dust = 0.35 + 0.65 * uGrime, n = tN(vec2(a * 0.7, r * 3.0 + vObj.x * 4.0));
    if (uKind == 9) {
      float R = uTire.x, tread = smoothstep(R - 0.012, R - 0.007, r), side = 1.0 - tread, arc = 6.2832 * R;
      float near = 1.0 - smoothstep(0.0025, 0.009, fwidth(r) + fwidth(vObj.x));
      // tread: slanted shoulder blocks and a fine centre rib
      float cnt = floor(arc / 0.044), u = a / 6.2832 * cnt + ax / uTire.z * 0.9 * sign(vObj.x);
      float gap = smoothstep(0.42, 0.47, abs(fract(u) - 0.5)) * smoothstep(0.30, 0.34, ax / uTire.z);
      float sipe = smoothstep(0.44, 0.48, abs(fract(u * 2.0 + 0.3) - 0.5)) * 0.5 * (1.0 - smoothstep(0.2, 0.26, ax / uTire.z));
      // sidewall: concentric ribs and a raised block pattern (no lettering)
      float s = clamp((r - uTire.y) / (R - uTire.y), 0.0, 1.0);
      float rib = smoothstep(0.35, 0.5, abs(fract(s * 7.0) - 0.5)) * 0.5;
      float band = step(0.5, s) * step(s, 0.68), mark = band * step(0.45, fract(a * 12.0)) * step(0.32, fract(a * 0.955));
      float groove = max(gap, sipe) * tread * near;
      cBump = (-0.004 * groove + side * near * (0.0009 * rib + 0.0014 * mark));
      diffuseColor.rgb *= (1.0 - 0.72 * groove) * (0.85 + 0.3 * n) * (1.0 + 0.35 * mark * side * near);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.115, 0.095), (tread * 0.3 + side * 0.45 * n * (0.4 + s)) * dust * (1.0 - groove));
      cRough = 0.92 + 0.16 * tread - 0.12 * side * (1.0 - dust);
    } else if (uKind == 10 || uKind == 15) {
      // Brake dust: thick by the hub and down in the barrel, thin on the faces
      float f = 1.0 - smoothstep(0.15, 1.0, r / uTire.y), deep = 1.0 - smoothstep(uTire.z - 0.07, uTire.z - 0.02, vObj.x);
      float d = clamp((0.25 * f + 0.6 * deep + 0.18) * (0.5 + n) * dust, 0.0, 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.043, 0.034), d);
      cRoughAdd = 0.55 * d; cMetal = 1.0 - 0.85 * d;
    } else if (uKind == 11) {
      float near = 1.0 - smoothstep(0.0015, 0.006, fwidth(r)), rr = r / (uTire.y * 0.78);
      float ring = tN(vec2(r * 9.0, 0.3));
      vec2 h = vec2(fract(a * 5.7296 + floor(rr * 8.0) * 0.33) - 0.5, fract(rr * 8.0) - 0.5);
      float hole = (1.0 - smoothstep(0.16, 0.22, length(h * vec2(0.8, 1.0)))) * near * step(0.62, rr) * step(rr, 0.94);
      diffuseColor.rgb *= 0.75 + 0.45 * ring;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.075, 0.04), smoothstep(0.95, 0.99, rr) * 0.6); // rusty rim
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01), hole);
      cRough = 0.75 + 0.6 * ring; cMetal = 1.0 - hole;
    } else {
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.043, 0.034), 0.3 * dust * n); cRoughAdd = 0.2 * n * dust;
    }
  } else if (body && vWear.x * vWear.x + vWear.z * vWear.z > 0.0001 && uKind != 6 && uKind != 7 && uKind != 8) {
    cGrime = grime(p);
    vec3 e = vec3(abs(p.x) - uExh.x, p.y - uExh.y - 0.03, p.z - uExh.z);
    float soot = uKind == 13 ? 0.0 : (1.0 - smoothstep(0.05, 0.24, length(e * vec3(1.0, 0.8, 0.7)) + 0.05 * tN(cUv * 2.0))) * 0.6;
    float g = uKind == 14 ? cGrime * 0.5 : cGrime;
    vec3 dirt = mix(vec3(0.17, 0.135, 0.1), vec3(0.1, 0.085, 0.07), tN(cUv * 0.6));
    diffuseColor.rgb = mix(diffuseColor.rgb, dirt, g);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), soot);
    if (uKind == 14) diffuseColor.a = mix(diffuseColor.a, 0.95, g);
    cGrime = max(g, soot);
  }
}`;

function carShader(kind, U) {
  return (sh) => {
    applyWorldLight(sh);
    Object.assign(sh.uniforms, SURF_UNIFORMS, U, { uKind: { value: KIND[kind] } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', VERT).replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = aWear; vObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <dithering_pars_fragment>', COMMON)
      .replace('#include <color_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * cRough + cRoughAdd, 0.02, 1.0);
roughnessFactor = mix(roughnessFactor, 0.55, wearBare); roughnessFactor = mix(roughnessFactor, 0.92, max(cGrime, 0.5 * wearDull));`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor = mix(metalnessFactor * cMetal, 0.85, wearBare) * (1.0 - cGrime);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uKind == 0) normal = normalize(normal + (viewMatrix * vec4(cFlake, 0.0)).xyz * 0.15);
else if (dot(cN, cN) > 0.0) normal = tiltNormal(normal, -vViewPosition, cUv, cN);
if (cBump != 0.0 || uKind == 9) normal = bumpNormal(normal, -vViewPosition, cBump);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= (1.0 - wearBare) * (1.0 - 0.75 * wearDull) * (1.0 - cGrime);
#endif`);
  };
}

/** Give a material a car surface; clones keep it. */
export function carSurface(mat, kind, U) {
  mat.onBeforeCompile = carShader(kind, U);
  mat.customProgramCacheKey = () => 'car';
  mat.clone = function clone() { return carSurface(Object.getPrototypeOf(this).clone.call(this), kind, U); };
  return mat;
}
