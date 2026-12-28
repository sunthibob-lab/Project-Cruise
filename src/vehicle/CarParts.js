import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { carSurface, finishLook } from './CarSurface.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Shared pieces for the detailed player cars: materials (with a small
 * reflection map so paint, glass and chrome look glossy), wheels, interior
 * parts and the little canvas textures (grille mesh, gauges).
 */

// ---------------------------------------------------------------------------
//  Reflections
// ---------------------------------------------------------------------------
let carEnv = null, studioEnv = null;
/**
 * Build the car reflection map once (a soft sky / horizon / ground gradient with a few
 * bright panels that give the paint its highlights). Only car materials use it, so the
 * rest of the city's shading is unchanged. Safe to call more than once.
 */
export function initCarEnvironment(renderer, worldEnv = null) {
  if (worldEnv) carEnv = worldEnv;
  if (studioEnv || !renderer) return carEnv;
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vp;
        void main(){
          float h = normalize(vp).y;
          vec3 top = vec3(0.30,0.45,0.72), hor = vec3(0.60,0.63,0.68), gnd = vec3(0.06,0.06,0.07);
          vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.55)) : mix(hor, gnd, pow(-h, 0.35));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  scene.add(sky);
  // Highlight panels: narrow bright strips at the sides give the paint its streaks; the big overhead one is
  // dim, or every hood and roof mirrors it and bleaches toward white.
  for (const [x, y, z, w, h, c] of [[0, 30, 0, 40, 14, 0x6e7378], [32, 12, -10, 4, 18, 0xffffff], [-30, 10, 16, 4, 16, 0xffffff], [10, 8, 34, 26, 3, 0xf2f2f2]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    scene.add(m);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  studioEnv = pmrem.fromScene(scene, 0.03).texture;
  carEnv ||= studioEnv;
  pmrem.dispose();
  scene.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  return carEnv;
}
export const carEnvironment = () => carEnv;
/** Reflections for the garage: a studio with light panels, whatever the time of day outside. */
export const studioEnvironment = () => studioEnv;

// ---------------------------------------------------------------------------
//  Textures
// ---------------------------------------------------------------------------
const texCache = new Map();
function canvasTex(key, w, h, draw, repeat = false) {
  if (texCache.has(key)) return texCache.get(key);
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache.set(key, t);
  return t;
}

/** Grille insert patterns (dark, tiling). */
export function grilleTexture(pattern) {
  return canvasTex(`grille-${pattern}`, 64, 64, (g, w, h) => {
    g.fillStyle = '#050506';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = pattern === 'chrome' ? '#b9bec6' : '#3a3d44';
    g.lineWidth = 4;
    if (pattern === 'honeycomb') {
      const r = 8;
      for (let y = -1; y < 6; y++) {
        for (let x = -1; x < 6; x++) {
          const cx = x * r * 1.5 * 1.15 + (y % 2 ? r * 0.86 : 0), cy = y * r * 1.5;
          g.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
            g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
          }
          g.closePath();
          g.stroke();
        }
      }
    } else if (pattern === 'mesh') {
      for (let k = -64; k < 128; k += 12) {
        g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 64, 64); g.stroke();
        g.beginPath(); g.moveTo(k + 64, 0); g.lineTo(k, 64); g.stroke();
      }
    } else {
      // horizontal bars (also 'chrome')
      for (let y = 4; y < 64; y += 16) g.fillRect(0, y, 64, 6), (g.fillStyle = g.strokeStyle);
    }
  }, true);
}

/** Instrument cluster: two dials with a lit scale and a small centre display. */
export function gaugeTexture(accent = '#ff5a2a') {
  return canvasTex(`gauges-${accent}`, 256, 96, (g, w, h) => {
    g.fillStyle = '#07080a';
    g.fillRect(0, 0, w, h);
    const dial = (cx, cy, r, ticks) => {
      g.strokeStyle = '#2a2e36';
      g.lineWidth = 3;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
      for (let k = 0; k <= ticks; k++) {
        const a = Math.PI * 0.75 + (k / ticks) * Math.PI * 1.5;
        const r0 = k % 2 ? r * 0.82 : r * 0.72;
        g.strokeStyle = k > ticks * 0.8 ? accent : '#d8e4f0';
        g.lineWidth = k % 2 ? 1.5 : 2.5;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r * 0.93, cy + Math.sin(a) * r * 0.93); g.stroke();
      }
      g.strokeStyle = accent;
      g.lineWidth = 3;
      const a = Math.PI * 1.05;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); g.stroke();
    };
    dial(52, 50, 38, 12);
    dial(w - 52, 50, 38, 16);
    g.fillStyle = '#10161e';
    g.fillRect(104, 20, 48, 58);
    g.fillStyle = '#7fd0ff';
    g.fillRect(110, 30, 36, 4);
    g.fillRect(110, 40, 24, 4);
    g.fillRect(110, 66, 30, 4);
  });
}

/** Centre touch screen: a simple map-like layout. */
export function screenTexture() {
  return canvasTex('screen', 128, 80, (g, w, h) => {
    g.fillStyle = '#0b1420';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#1f3d5c';
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(0, 60); g.lineTo(50, 40); g.lineTo(128, 46); g.stroke();
    g.beginPath(); g.moveTo(40, 0); g.lineTo(52, 80); g.stroke();
    g.strokeStyle = '#4fb0ff';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(52, 80); g.lineTo(50, 40); g.lineTo(100, 44); g.stroke();
    g.fillStyle = '#16212e';
    g.fillRect(0, 0, w, 12);
  });
}

// ---------------------------------------------------------------------------
//  Materials
// ---------------------------------------------------------------------------
/** U: the car's shared surface uniforms (CarSurface.js). finish: a PAINT_FINISHES id. */
export function makeMaterials(color, design, env, U, finish = 'metallic') {
  env ||= carEnv;
  const phys = (kind, o) => carSurface(new THREE.MeshPhysicalMaterial({ envMap: env, ...o }), kind, U);
  const std = (kind, o) => carSurface(new THREE.MeshStandardMaterial({ envMap: env, ...o }), kind, U);
  const it = design.interior || {};
  const grilleMap = grilleTexture(design.grillePattern || 'honeycomb');
  if (grilleMap) grilleMap.repeat.set(14, 14);
  const look = finishLook(finish);
  return {
    paint: phys('paint', { color, roughness: look.roughness, metalness: look.metalness, clearcoat: look.coat, clearcoatRoughness: look.coatRough }),
    accent: phys('paint', { color: design.accent ?? 0x16181d, roughness: 0.35, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.1 }),
    dark: std('plastic', { color: 0x1c1d20, roughness: 0.78, metalness: 0, envMapIntensity: 0.6 }), // textured black plastic
    trim: std('gloss', { color: 0x0b0c0e, roughness: 0.22, metalness: 0, envMapIntensity: 0.9 }), // gloss black
    chrome: std('chrome', { color: 0xdfe3e6, roughness: 0.1, metalness: 1 }),
    metal: std('brushed', { color: 0x9aa0a8, roughness: 0.36, metalness: 0.95 }),
    exhaust: std('exhaust', { color: 0xb8bcc0, roughness: 0.2, metalness: 1 }),
    carbon: phys('carbon', { color: 0x24262a, roughness: 0.4, metalness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.08, envMapIntensity: 0.8 }),
    glass: std('glass', { color: 0x0b1613, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.58, envMapIntensity: 1.25, depthWrite: false }), // faint green-grey tint
    roofglass: std('glass', { color: 0x05080c, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.8, envMapIntensity: 1.2 }),
    lampBack: std('chrome', { color: 0x3a3e44, roughness: 0.16, metalness: 0.9, envMapIntensity: 1.1 }),
    lens: std('glass', { color: 0xffffff, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.16, envMapIntensity: 1.3, depthWrite: false }),
    grille: std('grille', { color: 0xffffff, map: grilleMap, roughness: 0.6, metalness: 0.3 }),
    plate: std('gloss', { color: 0xe9e9e4, roughness: 0.6, metalness: 0 }),
    jamb: std('paint', { color, roughness: 0.4, metalness: 0.1, envMapIntensity: 0.6, side: THREE.DoubleSide }), // painted metal inside the openings
    card: std('soft', { color: it.trim ?? 0x2a2b30, roughness: 0.8, envMapIntensity: 0.4 }), // inside of the doors
    well: std('plastic', { color: 0x1b1d21, roughness: 0.75, metalness: 0.2, envMapIntensity: 0.4, side: THREE.DoubleSide }), // engine bay, boot
    engine: std('plastic', { color: it.engine ?? 0xa32018, roughness: 0.45, metalness: 0.3 }),
    under: std('brushed', { color: 0x4a4e55, roughness: 0.6, metalness: 0.5, envMapIntensity: 0.5 }), // underside of the lids
    liner: std('fabric', { color: it.headliner ?? 0x8a8c90, roughness: 1, envMapIntensity: 0.4 }),
    cabin: std('soft', { color: it.trim ?? 0x2a2b30, roughness: 0.75, envMapIntensity: 0.4 }),
    alu: std('brushed', { color: 0xa9adb1, roughness: 0.32, metalness: 1, envMapIntensity: 0.6 }), // brushed aluminium in the cabin
    rubber: std('plastic', { color: 0x141517, roughness: 0.95, metalness: 0, envMapIntensity: 0.3 }), // mats, pedal pads
    seat: std('leather', { color: it.seat ?? 0x232428, roughness: 0.75, envMapIntensity: 0.5 }),
    seatInsert: std('fabric', { color: it.insert ?? 0x34363c, roughness: 0.95, envMapIntensity: 0.4 }),
    stitch: std('fabric', { color: it.stitch ?? 0x8a8d94, roughness: 0.7, envMapIntensity: 0.4 }),
  };
}

// ---------------------------------------------------------------------------
//  Wheels
// ---------------------------------------------------------------------------
const merge = (geos) => {
  const list = geos.filter(Boolean).map((x) => {
    const g = x.index ? x.toNonIndexed() : x;
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  });
  const out = mergeGeometries(list);
  for (const x of geos) x?.dispose();
  return out;
};

/** Lathe profile [radius, x] around the x axis (x across the wheel). */
const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
const axleCyl = (r, w, seg, open = false) => new THREE.CylinderGeometry(r, r, w, seg, 1, open).rotateZ(Math.PI / 2);

/** Spoke on the outer face: from radius r0 to r1 at angle a, with a taper. */
function spokeGeo(r0, r1, w0, w1, depth, a, x, dish = 0) {
  const s = new THREE.Shape();
  s.moveTo(-w0 / 2, r0);
  s.lineTo(w0 / 2, r0);
  s.lineTo(w1 / 2, r1);
  s.lineTo(-w1 / 2, r1);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
  // shape plane (x, y) -> wheel plane (z, y); extrusion along +z -> +x (outward)
  g.rotateY(Math.PI / 2);
  // dish: outer end sits further in
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const r = p.getY(i);
    p.setX(i, p.getX(i) - dish * ((r - r0) / (r1 - r0)));
  }
  g.translate(x - depth, 0, 0);
  g.rotateX(a);
  return g;
}

/** Wheel options for the garage: rim designs and finishes ('stock' = the car's own). */
export const WHEEL_STYLES = [
  ['stock', 'Stock'], ['spoke', 'Classic'], ['multi', 'Mesh'], ['five', 'Five'], ['turbine', 'Turbine'], ['steel', 'Steel'],
];
export const WHEEL_FINISHES = [
  ['stock', 'Stock', null], ['silver', 'Silver', 0xc9ced6], ['black', 'Gloss black', 0x1c1d21], ['gold', 'Gold', 0xc79a4a],
  ['chrome', 'Chrome', 0xf2f5f8], ['bronze', 'Bronze', 0x8a5a33], ['white', 'White', 0xf4f4f4],
];

/**
 * The spinning part of a wheel, built with its face towards +x (mirror it for the left side).
 * Returns merged geometries per material: tire, rim, dark (lug nuts, centre, barrel shadow), disc.
 * opts: { profile: sidewall height / radius, tread: 'road' | 'offroad' }
 */
export function wheelGeometry(style, r, w, opts = {}) {
  const prof = opts.profile ?? 0.32;
  const rr = r * (1 - prof); // rim radius
  const hw = w / 2;
  const seg = opts.seg ?? 56;
  // ---- Tyre: rounded shoulders, sidewall bulge, two shallow tread grooves ----
  const sh = Math.min(0.035, r * 0.1);
  const tp = [
    [rr - 0.005, -hw + 0.012], [rr + 0.02, -hw - 0.004], [lerpN(rr, r, 0.55), -hw - 0.012], [r - sh, -hw - 0.006], [r - sh * 0.3, -hw + sh * 0.5], [r, -hw + sh],
    [r, -hw * 0.42], [r - 0.006, -hw * 0.38], [r - 0.006, -hw * 0.3], [r, -hw * 0.26],
    [r, hw * 0.26], [r - 0.006, hw * 0.3], [r - 0.006, hw * 0.38], [r, hw * 0.42],
    [r, hw - sh], [r - sh * 0.3, hw - sh * 0.5], [r - sh, hw + 0.006], [lerpN(rr, r, 0.55), hw + 0.012], [rr + 0.02, hw + 0.004], [rr - 0.005, hw - 0.012],
  ];
  const tire = [lathe(tp, seg)];
  if (opts.tread === 'offroad') {
    for (let k = 0; k < 22; k++) {
      const a = (k * Math.PI * 2) / 22;
      for (const side of [-1, 1]) {
        tire.push(new THREE.BoxGeometry(w * 0.4, 0.04, 0.085).translate(side * w * 0.24, r + 0.01, (k % 2) * 0.025 * side).rotateX(a));
      }
      tire.push(new THREE.BoxGeometry(0.03, 0.05, 0.07).translate(hw + 0.006, r - 0.03, 0).rotateX(a + 0.14));
      tire.push(new THREE.BoxGeometry(0.03, 0.05, 0.07).translate(-hw - 0.006, r - 0.03, 0).rotateX(a + 0.14));
    }
  }
  // ---- Rim: barrel, outer lip, face ----
  const face = hw - 0.012; // x of the outer face
  const rim = [
    lathe([[rr * 0.98, -hw + 0.02], [rr - 0.012, -hw + 0.03], [rr - 0.012, face - 0.03], [rr + 0.006, face], [rr - 0.004, face + 0.008], [rr - 0.03, face - 0.004]], seg),
  ];
  const dark = [
    lathe([[rr - 0.014, face - 0.035], [rr - 0.014, -hw + 0.03]], seg), // barrel inside (shadowed)
  ];
  const disc = [];
  // brake disc with hat (inside the rim, spins with the wheel)
  const dr = rr * 0.78;
  disc.push(lathe([[dr * 0.45, -0.016], [dr, -0.016], [dr, 0.012], [dr * 0.45, 0.012]], 40).translate(face - 0.075, 0, 0));
  dark.push(axleCyl(dr * 0.46, 0.05, 16).translate(face - 0.05, 0, 0));
  const hubR = rr * 0.2;
  const lug = (n, pr) => {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      dark.push(axleCyl(0.011, 0.03, 6).translate(face - 0.012, Math.cos(a) * pr, Math.sin(a) * pr));
    }
  };
  const fd = 0.03; // spoke depth
  switch (style) {
    case 'multi': {
      // Mesh: 10 thin twin spokes and a deep dish
      for (let k = 0; k < 10; k++) rim.push(spokeGeo(hubR * 0.9, rr - 0.01, 0.022, 0.016, fd * 0.8, (k * Math.PI * 2) / 10, face, 0.025));
      for (let k = 0; k < 10; k++) rim.push(spokeGeo(rr * 0.5, rr - 0.01, 0.012, 0.012, fd * 0.6, (k * Math.PI * 2) / 10 + Math.PI / 10, face - 0.004, 0.02));
      rim.push(lathe([[hubR * 1.1, face - fd], [hubR, face], [0.001, face + 0.004]], 20));
      lug(5, hubR * 0.6);
      break;
    }
    case 'five': {
      // Classic muscle five-spoke with wide flat spokes and a polished centre
      for (let k = 0; k < 5; k++) rim.push(spokeGeo(hubR * 0.8, rr - 0.012, 0.075, 0.05, fd, (k * Math.PI * 2) / 5, face, 0.01));
      rim.push(lathe([[hubR * 1.15, face - fd], [hubR * 0.9, face + 0.006], [0.001, face + 0.01]], 20));
      lug(5, hubR * 0.62);
      break;
    }
    case 'turbine': {
      // Forged split ten-spoke (five pairs), deep concave
      for (let k = 0; k < 5; k++) {
        const a = (k * Math.PI * 2) / 5;
        rim.push(spokeGeo(hubR, rr - 0.012, 0.04, 0.022, fd, a - 0.12, face, 0.04));
        rim.push(spokeGeo(hubR, rr - 0.012, 0.04, 0.022, fd, a + 0.12, face, 0.04));
      }
      rim.push(lathe([[hubR * 1.1, face - 0.04 - fd], [hubR * 0.7, face - 0.034], [0.001, face - 0.03]], 20));
      dark.push(axleCyl(hubR * 0.45, 0.012, 6).translate(face - 0.028, 0, 0)); // centre lock nut
      break;
    }
    case 'steel': {
      // Off-road: steel dish with round cut-outs (drawn as dark discs), big centre cap
      rim.push(lathe([[rr - 0.012, face - 0.06], [rr * 0.66, face - 0.05], [rr * 0.58, face - 0.024], [0.001, face - 0.02]], 24));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        dark.push(axleCyl(rr * 0.12, 0.006, 12).translate(face - 0.025, Math.cos(a) * rr * 0.42, Math.sin(a) * rr * 0.42));
      }
      rim.push(lathe([[hubR * 1.1, face - 0.022], [hubR * 1.05, face - 0.01], [0.001, face - 0.004]], 16));
      lug(6, hubR * 1.35);
      break;
    }
    default: {
      // 'spoke': everyday six-spoke (Y pairs)
      for (let k = 0; k < 6; k++) rim.push(spokeGeo(hubR * 0.85, rr - 0.012, 0.055, 0.032, fd, (k * Math.PI * 2) / 6, face, 0.018));
      rim.push(lathe([[hubR * 1.12, face - fd], [hubR, face], [0.001, face + 0.004]], 20));
      lug(5, hubR * 0.6);
    }
  }
  return { tire: merge(tire), rim: merge(rim), dark: merge(dark), disc: merge(disc) };
}
const lerpN = (a, b, t) => a + (b - a) * t;

/** Brake caliper (does not spin): a curved block hugging the disc at radius dr. */
export function caliperGeometry(dr, w = 0.05) {
  const s = new THREE.Shape();
  const a0 = -0.45, a1 = 0.45, r0 = dr * 0.72, r1 = dr * 1.06;
  for (let k = 0; k <= 8; k++) {
    const a = lerpN(a0, a1, k / 8);
    s.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
  }
  for (let k = 8; k >= 0; k--) {
    const a = lerpN(a0, a1, k / 8);
    s.lineTo(Math.cos(a) * r0, Math.sin(a) * r0);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
  g.translate(0, 0, -w / 2);
  // shape plane (x, y) = (-z, y) of the wheel, depth along x
  g.rotateY(Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------------------
//  Interior pieces
// ---------------------------------------------------------------------------
export const rbox = (w, h, d, r = 0.03, seg = 1) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));

/** A bucket / sports seat at the origin (cushion top at y = 0, back leaning towards +z). */
export function seatGeometry(style = 'sport', w = 0.5) {
  const parts = { seat: [], insert: [] };
  const back = style === 'bench' ? 0.52 : 0.62;
  parts.seat.push(rbox(w, 0.13, 0.5, 0.05).translate(0, -0.065, 0)); // cushion
  const b = rbox(w, back, 0.12, 0.05).translate(0, back / 2, 0);
  b.rotateX(-0.22);
  b.translate(0, 0, 0.24);
  parts.seat.push(b);
  parts.insert.push(rbox(w * 0.56, 0.02, 0.38, 0.008).translate(0, 0.004, -0.02));
  const ins = rbox(w * 0.52, back * 0.62, 0.02, 0.008).translate(0, back * 0.42, -0.062);
  ins.rotateX(-0.22);
  ins.translate(0, 0, 0.24);
  parts.insert.push(ins);
  if (style === 'sport') {
    for (const sx of [-1, 1]) {
      // side bolsters
      const bo = rbox(0.08, back * 0.75, 0.16, 0.035).translate(sx * (w / 2 - 0.03), back * 0.38, -0.02);
      bo.rotateX(-0.22);
      bo.translate(0, 0, 0.24);
      parts.seat.push(bo);
      parts.seat.push(rbox(0.08, 0.08, 0.44, 0.03).translate(sx * (w / 2 - 0.03), 0.02, 0));
    }
  }
  // headrest
  const hr = rbox(w * 0.52, 0.18, 0.1, 0.045).translate(0, back + 0.13, 0);
  hr.rotateX(-0.22);
  hr.translate(0, 0, 0.24);
  parts.seat.push(hr);
  return { seat: merge(parts.seat), insert: merge(parts.insert) };
}

/** Steering wheel facing -z (towards the windshield is +forward), rim radius r. */
export function steeringWheelGeometry(r = 0.18, style = 'round') {
  const rim = [];
  const torus = new THREE.TorusGeometry(r, 0.02, 6, 28);
  if (style === 'flat') {
    // flat-bottom sports wheel
    const p = torus.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < -r * 0.72) p.setY(i, -r * 0.72 + (p.getY(i) + r * 0.72) * 0.25);
    torus.computeVertexNormals();
  }
  rim.push(torus);
  const hub = [rbox(0.14, 0.1, 0.05, 0.02)];
  for (const a of [0, Math.PI, -Math.PI / 2]) {
    const s = new THREE.BoxGeometry(r - 0.05, 0.035, 0.018).translate((r - 0.05) / 2 + 0.04, 0, 0);
    s.rotateZ(a);
    hub.push(s);
  }
  return { rim: merge(rim), hub: merge(hub) };
}

export { merge as mergeParts };
