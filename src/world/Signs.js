import * as THREE from 'three';
import { applyWorldLight } from '../gfx/WorldLight.js';
import { glows } from '../gfx/Glow.js';
import { BLOCK_VIEW, BLOCK_FADE_PARS, blockFade } from '../gfx/WorldMaterial.js';

/**
 * Neon shop signs: one canvas atlas (drawn once at start-up) holding every sign, so all the signs in
 * the city share a single texture and draw in one call per chunk. The names are original.
 */
export const SIGN_NAMES = [
  'TACO WAVE', 'NEON NOODLE', 'SUNSET DINER', 'PIXEL PIZZA', 'CORAL CAFE', 'TURBO BURGERS',
  'RETRO ARCADE', 'MOON MOTEL', 'LUCKY LAUNDRY', 'VINYL VAULT', 'DONUT DOME', 'GLOW GYM',
  'PALM PHARMACY', 'BYTE BAR', 'SURF SHACK', 'STARLIGHT CINEMA',
];
const NEON = ['#ff3d9a', '#3df2ff', '#ffe03d', '#5dff7a', '#ff8a3d', '#b77dff'];
/** The bright core of a tube: the neon colour, two fifths of the way to white. */
const tube = (hex) => `#${new THREE.Color(hex).lerp(new THREE.Color(1, 1, 1), 0.4).getHexString()}`;
const COLS = 2, ROWS = 8, W = 512, H = 128;

let atlas = null;

/** The shared sign texture (created on first use). */
export function signAtlas() {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = COLS * W; c.height = ROWS * H;
  const g = c.getContext('2d');
  SIGN_NAMES.forEach((name, k) => {
    const x = (k % COLS) * W, y = Math.floor(k / COLS) * H;
    const neon = NEON[k % NEON.length];
    g.fillStyle = '#16101f';
    g.fillRect(x, y, W, H);
    g.strokeStyle = neon; g.lineWidth = 6; g.shadowColor = neon; g.shadowBlur = 18;
    g.strokeRect(x + 10, y + 10, W - 20, H - 20);
    let size = 64;
    g.font = `900 ${size}px Arial Black, Arial, sans-serif`;
    while (g.measureText(name).width > W - 60 && size > 24) { size -= 4; g.font = `900 ${size}px Arial Black, Arial, sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = tube(neon); g.shadowBlur = 22;
    g.fillText(name, x + W / 2, y + H / 2 + 4);
    g.shadowBlur = 0;
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  atlas = tex;
  return tex;
}

/** UV rectangle [u0, v0, u1, v1] of sign k in the atlas. */
export function signUV(k) {
  k %= SIGN_NAMES.length;
  const cx = k % COLS, cy = Math.floor(k / COLS);
  return [cx / COLS, 1 - (cy + 1) / ROWS, (cx + 1) / COLS, 1 - cy / ROWS];
}

/**
 * Material for the instanced sign boards: neon that glows by day and shines at night. The copies carry their atlas
 * cell in iSurf (u0, v0, width, height).
 */
export function signMaterial() {
  const map = signAtlas();
  const mat = glows(new THREE.MeshStandardMaterial({ map, color: 0x1c1c1c, emissive: 0xffffff, emissiveMap: map, roughness: 0.4 }), 0.6, 2.1);
  mat.onBeforeCompile = (sh) => {
    applyWorldLight(sh);
    sh.uniforms.uBlockView = BLOCK_VIEW;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 iSurf;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vEmissiveMapUv = iSurf.xy + uv * iSurf.zw;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${BLOCK_FADE_PARS}`)
      .replace('#include <map_fragment>', `${blockFade('length(vGfxW.xz - cameraPosition.xz)')}\n#include <map_fragment>`);
  };
  mat.customProgramCacheKey = () => 'gfx-sign-parts';
  return mat;
}
