import * as THREE from 'three';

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
    g.fillStyle = '#ffffff'; g.shadowBlur = 22;
    g.fillText(name, x + W / 2, y + H / 2 + 4);
    g.shadowBlur = 0; g.fillStyle = neon; g.globalAlpha = 0.35;
    g.fillText(name, x + W / 2, y + H / 2 + 4);
    g.globalAlpha = 1;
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

/** Material for the signs: unlit and outside tone mapping, so they glow against the sunset. */
export function signMaterial() {
  return new THREE.MeshBasicMaterial({ map: signAtlas(), vertexColors: true, toneMapped: false, fog: true });
}
