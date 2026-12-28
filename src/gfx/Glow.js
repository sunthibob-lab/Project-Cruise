import * as THREE from 'three';
import { GFX, applyWorldLight } from './WorldLight.js';

/**
 * Emissive materials for lamps that are brighter by night than by day: street lamp heads, signs, car lamps. Each
 * registers here with its two strengths, and setGlow(night) moves them all together with the light outside.
 */
const LAMPS = [];

/** Follow the night: material.emissiveIntensity runs from `day` to `night`. Returns the material. */
export function glows(material, day, night) {
  LAMPS.push({ material, day, night });
  material.emissiveIntensity = day + (night - day) * GFX.uNight.value;
  return material;
}

/** Lamps drawn as instances: vertex colour x instance colour x strength is the light they give off. */
export function lampMaterial(day, night) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffffff, roughness: 0.35 });
  mat.onBeforeCompile = (sh) => {
    applyWorldLight(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= vColor.rgb; diffuseColor.rgb *= 0.1;');
  };
  mat.customProgramCacheKey = () => 'gfx-lamp';
  return glows(mat, day, night);
}

export function setGlow(night) {
  for (const l of LAMPS) l.material.emissiveIntensity = l.day + (l.night - l.day) * night;
}
