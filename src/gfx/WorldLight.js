import * as THREE from 'three';
import { GRID_UNIFORMS, GRID_PARS, GRID_LIGHTS } from './LightGrid.js';

/**
 * Lighting shared by every physically based material in the game, added to three's own light calculation:
 * - street lamps, signs, shop windows and the lamps of other cars: real lights with a position and a reach, of
 *   which each pixel only works out the strongest few near it (LightGrid.js);
 * - lamp heads and signs mirrored in glossy surfaces (paint, glass, wet asphalt), from a baked top-down map;
 * - the player's headlight beams and the red glow of the tail lights;
 * - haze that matches the sky, brighter towards the sun;
 * - a note of how glaring an opaque surface is, for the bloom (Bloom.js).
 *
 * It costs nothing by day (the branches are skipped). Import this module before any material is compiled:
 * MeshStandardMaterial / MeshPhysicalMaterial pick it up by default, and a material with its own
 * onBeforeCompile calls applyWorldLight(shader) itself.
 */

/** Width of the square lamp map in metres (centred on the city). */
const INDOOR_EXPOSURE = 1.15; // the garage looks the same at every hour
export const LAMP_SPAN = 1400;
const black = new THREE.DataTexture(new Uint8Array(4), 1, 1);
black.needsUpdate = true;

/** Uniforms shared by reference: setting a value here changes every material at once. */
export const GFX = {
  uTime: { value: 0 },
  uNight: { value: 0 }, // how far the artificial lights are on, 0..1
  uWet: { value: 0 }, // road wetness, 0..1
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogCol: { value: new THREE.Color(0.8, 0.8, 0.8) }, // linear radiance
  uFogSun: { value: new THREE.Color(0, 0, 0) },
  uLampMap: { value: black }, // seen from above. rgb: signs and shop windows, a: lamp heads (for reflections)
  uLampOn: { value: 0 },
  uHeadPos: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uHeadDir: { value: new THREE.Vector3(0, 0, -1) },
  uHeadOn: { value: new THREE.Vector2() }, // left, right
  uTailPos: { value: new THREE.Vector3() },
  uTailOn: { value: 0 },
  uFlood: { value: 0 }, // 1 in the handling test area, which is floodlit at night
  uGlare: { value: 0 }, // the exposure while drawing for the bloom, else 0
  ...GRID_UNIFORMS,
};

/** Light (after exposure) from which a surface starts to glare and where it glares fully: its own light, and any light. */
export const GLARE = { own: [1.9, 3.4], any: [5, 11] };

export const HAZE_GLSL = /* glsl */`
uniform vec3 uFogCol; uniform vec3 uFogSun; uniform vec3 uSunDir;
vec3 hazeColor(vec3 dir) {
  float s = max(0.0, dot(normalize(vec3(dir.x, max(dir.y, 0.0), dir.z)), uSunDir));
  return uFogCol + uFogSun * (0.35 * s * s * s + 0.65 * pow(s, 14.0));
}`;

const PARS = /* glsl */`
varying vec3 vGfxW;
uniform sampler2D uLampMap; uniform float uLampOn, uNight, uWet, uTime, uGlare, uFlood;
uniform vec3 uHeadPos[2]; uniform vec3 uHeadDir; uniform vec2 uHeadOn;
uniform vec3 uTailPos; uniform float uTailOn;
${GRID_PARS}
${HAZE_GLSL}
`;

const LIGHTS = /* glsl */`
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
{
  #define ADD_LIGHT(c, L) { vec3 lc = c; if (max(lc.r, max(lc.g, lc.b)) > 0.002) { \
    vec3 lv = (viewMatrix * vec4(L, 0.0)).xyz; float nl = dot(geometryNormal, lv); \
    if (nl > 0.0) { \
      if (material.roughness < 0.55) { vec3 before = reflectedLight.directSpecular; directLight.direction = lv; directLight.color = lc; directLight.visible = true; \
        RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight); \
        reflectedLight.directSpecular = min(reflectedLight.directSpecular, before + 1.5); } \
      else irradiance += lc * nl; } } }
${GRID_LIGHTS}
  if (uFlood * uLampOn > 0.003) irradiance += vec3(1.0, 0.95, 0.86) * uFlood * uLampOn * 0.75 * (0.6 + 0.4 * inverseTransformDirection(geometryNormal, viewMatrix).y);
  // Lamp heads and signs mirrored further off than their light reaches.
  if (uLampOn > 0.003 && vGfxW.y < 5.0 && material.roughness < 0.6) {
    vec3 gN = inverseTransformDirection(geometryNormal, viewMatrix), gR = reflect(normalize(vGfxW - cameraPosition), gN);
    if (gR.y > 0.02) {
      float t = (5.8 - vGfxW.y) / gR.y, u = max(0.1, 3.6 - vGfxW.y) / gR.y;
      if (u < 120.0) {
        float lod = material.roughness * 5.0;
        vec3 seen = textureLod(uLampMap, (vGfxW.xz + gR.xz * u) / ${LAMP_SPAN.toFixed(1)} + 0.5, lod).rgb * (1.0 - u / 120.0) * 2.6;
        if (t < 120.0) seen += vec3(1.0, 0.8, 0.55) * textureLod(uLampMap, (vGfxW.xz + gR.xz * t) / ${LAMP_SPAN.toFixed(1)} + 0.5, lod).a * (1.0 - t / 120.0) * 9.0;
        seen *= uLampOn;
        radiance += seen * (1.0 - smoothstep(0.25, 0.6, material.roughness));
        #ifdef USE_CLEARCOAT
          clearcoatRadiance += seen;
        #endif
      }
    }
  }
  if (uHeadOn.x + uHeadOn.y > 0.003) {
    vec3 hr = normalize(cross(uHeadDir, vec3(0.0, 1.0, 0.0)));
    for (int k = 0; k < 2; k++) {
      float on = k == 0 ? uHeadOn.x : uHeadOn.y;
      vec3 L = vGfxW - uHeadPos[k];
      float fw = dot(L, uHeadDir), d2 = dot(L, L);
      if (on > 0.003 && fw > 0.05 && d2 < 14000.0) {
        float a = dot(L, hr) / fw, e = L.y / fw - uHeadDir.y / max(0.2, length(uHeadDir.xz));
        // dipped beam: wide and flat, cut off just above the horizon, with a little spill all round
        float beam = exp(-a * a * 5.0) * (1.0 - smoothstep(-0.03, 0.03, e)) * exp(-max(0.0, -e - 0.05) * 3.0) + 0.05 * exp(-a * a * 1.5 - e * e * 3.0);
        directLight.direction = (viewMatrix * vec4(normalize(-L), 0.0)).xyz;
        directLight.color = vec3(1.0, 0.95, 0.86) * on * beam * 950.0 / (9.0 + d2) * (1.0 - smoothstep(6000.0, 14000.0, d2));
        if (directLight.color.r > 0.002) { // most of what is above the beam gets nothing
          directLight.visible = true;
          // lift the grazing angle a little: a road is rougher than a flat plane at this scale
          irradiance += directLight.color * 0.16;
          RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        }
      }
    }
  }
  if (uTailOn > 0.003) {
    vec3 L = vGfxW - uTailPos;
    float back = dot(L, -uHeadDir), d2 = dot(L, L);
    if (back > 0.0 && d2 < 120.0) irradiance += vec3(1.0, 0.04, 0.02) * uTailOn * smoothstep(0.0, 0.6, back) / (0.5 + d2) * (1.0 - smoothstep(40.0, 120.0, d2));
  }
}
#endif
#include <lights_fragment_end>`;

// Rough surfaces (asphalt, brick, ground) mirror nothing distinct: reuse the soft sky light instead of a second lookup.
const IBL = THREE.ShaderChunk.lights_fragment_maps.replace(
  'vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
  `vec3 iblRadiance = iblIrradiance * RECIPROCAL_PI;
   if (material.roughness < 0.86) iblRadiance = mix(getIBLRadiance(geometryViewDir, geometryNormal, material.roughness), iblRadiance, smoothstep(0.72, 0.86, material.roughness));`);

const HAZE = /* glsl */`#include <opaque_fragment>
#ifdef USE_FOG
  { float hz = smoothstep(fogNear, fogFar, vFogDepth); if (hz > 0.002) gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(normalize(vGfxW - cameraPosition)), hz); }
#endif
#ifdef OPAQUE
  if (uGlare > 0.0) {
    vec3 gl = gl_FragColor.rgb * uGlare, own = totalEmissiveRadiance * uGlare;
    float peak = max(gl.r, max(gl.g, gl.b)), sat = 1.0 - min(gl.r, min(gl.g, gl.b)) / max(peak, 1e-4);
    gl_FragColor.a = 1.0 - max(smoothstep(${GLARE.own[0].toFixed(1)}, ${GLARE.own[1].toFixed(1)}, max(own.r, max(own.g, own.b))), smoothstep(${GLARE.any[0].toFixed(1)}, ${GLARE.any[1].toFixed(1)}, peak));
    // Tone mapping turns very bright colours white; red lamps and neon keep their colour.
    gl_FragColor.rgb *= min(1.0, mix(30.0, 1.25, sat * sat) / max(peak, 1e-4));
  }
#endif`;

/** Add the shared lighting to a material's shader (call it from a custom onBeforeCompile). */
export function applyWorldLight(sh) {
  if (sh.vertexShader.includes('vGfxW')) return sh;
  for (const k of Object.keys(GFX)) sh.uniforms[k] = GFX[k];
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vGfxW;')
    .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 gw = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  gw = instanceMatrix * gw;
#endif
  vGfxW = (modelMatrix * gw).xyz; }`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>${PARS}`)
    .replace('#include <lights_fragment_maps>', IBL)
    .replace('#include <lights_fragment_end>', LIGHTS)
    .replace('#include <opaque_fragment>', HAZE)
    .replace('#include <fog_fragment>', '');
  return sh;
}

THREE.MeshStandardMaterial.prototype.onBeforeCompile = function worldLight(sh) { applyWorldLight(sh); };

/** Run fn with the city's lamps and headlights off (the garage has its own scene and lights). */
export function withoutWorldLight(renderer, fn) {
  const { uLampOn, uHeadOn, uTailOn, uNight, uCarLightOn } = GFX;
  const keep = [uLampOn.value, uHeadOn.value.x, uHeadOn.value.y, uTailOn.value, uNight.value, uCarLightOn.value], exposure = renderer.toneMappingExposure;
  uLampOn.value = uTailOn.value = uNight.value = uCarLightOn.value = 0;
  uHeadOn.value.set(0, 0);
  renderer.toneMappingExposure = INDOOR_EXPOSURE;
  try { return fn(); } finally {
    uLampOn.value = keep[0]; uHeadOn.value.set(keep[1], keep[2]); uTailOn.value = keep[3]; uNight.value = keep[4]; uCarLightOn.value = keep[5];
    renderer.toneMappingExposure = exposure;
  }
}

/**
 * Bake what glossy surfaces mirror, seen from above: lamp heads { x, z, head } into the alpha channel, signs and shop
 * windows { x, z, r, color } into rgb. A few thousand small splats on a plain array, once.
 */
export function bakeLampMap(lamps, size = 1024) {
  const px = size / LAMP_SPAN, f = new Float32Array(size * size * 4);
  for (const l of lamps) {
    const cx = (l.x + LAMP_SPAN / 2) * px, cy = (l.z + LAMP_SPAN / 2) * px, R = (l.head ? 3 : l.r) * px, n = Math.ceil(R);
    for (let y = Math.max(0, Math.floor(cy - n)); y <= Math.min(size - 1, cy + n); y++) {
      for (let x = Math.max(0, Math.floor(cx - n)); x <= Math.min(size - 1, cx + n); x++) {
        const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2, i = (y * size + x) * 4;
        if (l.head) { f[i + 3] += Math.exp(-d2 * 1.6); continue; }
        const v = Math.max(0, 1 - d2 / (R * R)) * (l.i ?? 1);
        f[i] += v * l.color.r; f[i + 1] += v * l.color.g; f[i + 2] += v * l.color.b;
      }
    }
  }
  const data = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) data[i] = Math.min(255, f[i] * 255);
  const t = new THREE.DataTexture(data, size, size);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  GFX.uLampMap.value = t;
  return t;
}
