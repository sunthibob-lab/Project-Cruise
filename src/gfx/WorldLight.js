import * as THREE from 'three';

/**
 * Lighting shared by every physically based material in the game, added to three's own light calculation:
 * - street lamps: a baked top-down map of the pools of light (one texture for the whole city instead of hundreds of
 *   lights), plus the lamp heads mirrored in glossy surfaces (paint, glass, wet asphalt);
 * - the player's headlight beams and the red glow of the tail lights;
 * - haze that matches the sky, brighter towards the sun.
 *
 * It costs nothing by day (the branches are skipped). Import this module before any material is compiled:
 * MeshStandardMaterial / MeshPhysicalMaterial pick it up by default, and a material with its own
 * onBeforeCompile calls applyWorldLight(shader) itself.
 */

/** Width of the square lamp map in metres (centred on the city). */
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
  uLampMap: { value: black }, // rgb: light on the ground, a: lamp heads
  uLampOn: { value: 0 },
  uHeadPos: { value: [new THREE.Vector3(), new THREE.Vector3()] },
  uHeadDir: { value: new THREE.Vector3(0, 0, -1) },
  uHeadOn: { value: new THREE.Vector2() }, // left, right
  uTailPos: { value: new THREE.Vector3() },
  uTailOn: { value: 0 },
};

export const HAZE_GLSL = /* glsl */`
uniform vec3 uFogCol; uniform vec3 uFogSun; uniform vec3 uSunDir;
vec3 hazeColor(vec3 dir) {
  float s = max(0.0, dot(normalize(vec3(dir.x, max(dir.y, 0.0), dir.z)), uSunDir));
  return uFogCol + uFogSun * (0.35 * s * s * s + 0.65 * pow(s, 14.0));
}`;

const PARS = /* glsl */`
varying vec3 vGfxW;
uniform sampler2D uLampMap; uniform float uLampOn, uNight, uWet, uTime;
uniform vec3 uHeadPos[2]; uniform vec3 uHeadDir; uniform vec2 uHeadOn;
uniform vec3 uTailPos; uniform float uTailOn;
${HAZE_GLSL}
`;

const LIGHTS = /* glsl */`
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
{
  if (uLampOn > 0.003) {
    vec3 gN = inverseTransformDirection(geometryNormal, viewMatrix);
    vec4 lm = texture2D(uLampMap, vGfxW.xz / ${LAMP_SPAN.toFixed(1)} + 0.5);
    irradiance += lm.rgb * (uLampOn * (1.0 - smoothstep(3.0, 13.0, vGfxW.y)) * (0.6 + 0.4 * gN.y));
    vec3 gV = normalize(cameraPosition - vGfxW);
    vec3 gR = reflect(-gV, gN);
    if (gR.y > 0.02 && vGfxW.y < 5.0 && material.roughness < 0.6) {
      float t = (5.8 - vGfxW.y) / gR.y;
      if (t < 120.0) {
        vec2 q = (vGfxW.xz + gR.xz * t) / ${LAMP_SPAN.toFixed(1)} + 0.5;
        float head = textureLod(uLampMap, q, material.roughness * 5.0).a * uLampOn * (1.0 - t / 120.0);
        radiance += vec3(1.0, 0.8, 0.55) * head * 9.0 * (1.0 - smoothstep(0.25, 0.6, material.roughness));
        #ifdef USE_CLEARCOAT
          clearcoatRadiance += vec3(1.0, 0.8, 0.55) * head * 9.0;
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
        directLight.visible = true;
        // lift the grazing angle a little: a road is rougher than a flat plane at this scale
        irradiance += directLight.color * 0.16;
        RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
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
export function withoutWorldLight(fn) {
  const { uLampOn, uHeadOn, uTailOn, uNight } = GFX;
  const keep = [uLampOn.value, uHeadOn.value.x, uHeadOn.value.y, uTailOn.value, uNight.value];
  uLampOn.value = uTailOn.value = uNight.value = 0;
  uHeadOn.value.set(0, 0);
  try { return fn(); } finally {
    uLampOn.value = keep[0]; uHeadOn.value.set(keep[1], keep[2]); uTailOn.value = keep[3]; uNight.value = keep[4];
  }
}

/**
 * Bake the pools of light: lamps [{ x, z, r, color }] (r = radius in m), and the lamp heads into the alpha channel.
 * Additive gaussian splats on a plain array: a few hundred lamps take about 20 ms, once.
 */
export function bakeLampMap(lamps, size = 1024) {
  const px = size / LAMP_SPAN, f = new Float32Array(size * size * 4);
  for (const l of lamps) {
    const cx = (l.x + LAMP_SPAN / 2) * px, cy = (l.z + LAMP_SPAN / 2) * px, R = l.r * px, n = Math.ceil(R);
    for (let y = Math.max(0, Math.floor(cy - n)); y <= Math.min(size - 1, cy + n); y++) {
      for (let x = Math.max(0, Math.floor(cx - n)); x <= Math.min(size - 1, cx + n); x++) {
        const d2 = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (R * R);
        if (d2 >= 1) continue;
        const v = (1 - d2) ** 2 * (0.35 + 0.65 * Math.exp(-d2 * 5)) * (l.i ?? 1), i = (y * size + x) * 4;
        f[i] += v * l.color.r; f[i + 1] += v * l.color.g; f[i + 2] += v * l.color.b;
        if (l.head) f[i + 3] += Math.exp(-d2 * R * R * 1.6);
      }
    }
  }
  const data = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) data[i] = Math.min(255, f[i] * (i % 4 === 3 ? 255 : 170));
  const t = new THREE.DataTexture(data, size, size);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  GFX.uLampMap.value = t;
  return t;
}
