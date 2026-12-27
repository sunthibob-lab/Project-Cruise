import * as THREE from 'three';
import { BREAK, PANEL_NAMES, PARTS } from './Damage.js';

/**
 * Visible damage for a CarVisual, driven entirely by VehicleDamage state (so it looks the same in every camera,
 * in the garage, and after swapping cars). Purely visual: the physics collider is a separate box and never
 * changes shape.
 *
 * - Dents: each impact presses the skin in to where the obstacle ended up. Its contact patch gives the shape (a
 *   wall flattens a whole face, a post cuts a V), the metal behind it is squeezed over a crumple length and
 *   folds like an accordion, and the paint there scuffs to bare metal. The passenger cell gives far less.
 * - Wear: each part's own damage value also shows over the whole of it, away from the dents: the metal buckles in
 *   shallow waves and the paint chips and dulls, so a car that has had a hard crash looks it from every side. Far
 *   parts are redrawn over the next few frames (update), a little at a time, so a crash doesn't cost a long frame.
 * - Panels: doors, hood, trunk / liftgate and bumpers are real panels on their own groups. A bent hood folds up
 *   in the middle; once its latch gives, a panel swings on its hinges with the car's motion and the wind; once
 *   its hinges tear, it is gone and the door frame, engine bay or crash beam behind it shows.
 * - Lights: cracked (dimmer) and then broken (dark). Glass: every window cracks on its own; side and rear glass
 *   then falls out leaving shards in the frame, the laminated windshield stays in, crazed.
 *   Indicators break with the lamp beside them. The cabin's centre screen cracks, then dies.
 * - Number plates bend, then drop off; the exhaust hangs, then falls off.
 * - Wheels: a damaged wheel leans (camber) and its bent rim wobbles as it turns; a lost wheel leaves the brake disc and caliper on the hub.
 */

const hash = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Smooth-ish value noise in [0,1]. */
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(
    l(l(hash(xi, yi, zi), hash(xi + 1, yi, zi), u), l(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u), v),
    l(l(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u), l(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

const crackTextures = {};
function getCrackTexture(heavy = false) {
  const key = heavy ? 'heavy' : 'light';
  if (crackTextures[key]) return crackTextures[key];
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(235,245,255,0.95)';
  g.lineCap = 'round';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const star = (cx, cy, rays, len) => {
    for (let i = 0; i < rays; i++) {
      let a = (i / rays) * Math.PI * 2 + rnd() * 0.5, x = cx, y = cy;
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(x, y);
      const segs = 4 + Math.floor(rnd() * 4);
      for (let s = 0; s < segs; s++) {
        a += (rnd() - 0.5) * 0.7;
        const l = (len / segs) * (0.6 + rnd() * 0.8);
        x += Math.cos(a) * l;
        y += Math.sin(a) * l;
        g.lineTo(x, y);
      }
      g.stroke();
    }
    // Concentric rings
    g.lineWidth = 1;
    for (let r = 8; r < len * 0.5; r += 9 + rnd() * 8) {
      g.beginPath();
      for (let i = 0; i <= rays; i++) {
        const a = (i / rays) * Math.PI * 2, rr = r * (0.8 + rnd() * 0.4);
        i ? g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.stroke();
    }
  };
  star(70, 150, 11, 120);
  star(190, 90, 8, 90);
  if (heavy) {
    // Shattered: many more stars and a frosted wash.
    seed = 31;
    for (let i = 0; i < 7; i++) star(20 + rnd() * 216, 20 + rnd() * 216, 7 + Math.floor(rnd() * 6), 60 + rnd() * 70);
    g.fillStyle = 'rgba(220,230,240,0.18)';
    g.fillRect(0, 0, 256, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  return (crackTextures[key] = t);
}

let scratchTexture = null;
/** Paint scratches: fine bright streaks (bare metal / primer) along u, fading at the ends. */
function getScratchTexture() {
  if (scratchTexture) return scratchTexture;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d');
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const y = 3 + rnd() * 26, x0 = rnd() * 60, x1 = 180 + rnd() * 76;
    const grad = g.createLinearGradient(x0, 0, x1, 0);
    const a = 0.35 + rnd() * 0.6;
    grad.addColorStop(0, 'rgba(225,228,232,0)');
    grad.addColorStop(0.2, `rgba(225,228,232,${a})`);
    grad.addColorStop(0.8, `rgba(190,194,200,${a})`);
    grad.addColorStop(1, 'rgba(190,194,200,0)');
    g.strokeStyle = grad;
    g.lineWidth = 0.6 + rnd() * 1.4;
    g.beginPath();
    g.moveTo(x0, y);
    g.lineTo(x1, y + (rnd() - 0.5) * 4);
    g.stroke();
  }
  scratchTexture = new THREE.CanvasTexture(c);
  scratchTexture.colorSpace = THREE.SRGBColorSpace;
  return scratchTexture;
}

const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
/** Parts whose damage shows as wear on the bodywork around them: [index in PARTS, name, anchor, how far it spans sideways]. */
const REGIONS = PARTS.filter(([n]) => !/^(headlight|taillight|mirror|plate|exhaust|cabin)/.test(n)).map(([name, a]) => ({ name, a, wide: name.endsWith('Bumper') ? 0.3 : a[0] === 0 ? 0.55 : 1 }));
const REG = Object.fromEntries(REGIONS.map((r, i) => [r.name, i]));
const CABIN = REGIONS.length; // the interior's own value, last in the wear list
const WEAR_STEP = 0.04; // redraw a part when its value has moved this much
const WEAR_BUDGET = 2.5; // ms per frame for the parts that aren't near the hit
const MAX_PUSH = 0.62; // m, deepest crumple
const BARE = [0.24, 0.25, 0.27]; // scraped metal / primer

/**
 * Worn paint, drawn per pixel: chips down to primer, fine scratches along the body and a duller coat, by the
 * `aWear` attribute (body position, 1 - wear). A mesh without it reads (0, 0, 0, 1): not worn, and skips the work.
 */
function wearShader(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aWear;\nvarying vec4 vWear;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = aWear;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec4 vWear;
float wearBare = 0.0, wearDull = 0.0;
float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1, 0, 0)), f.x), mix(wHash(i + vec3(0, 1, 0)), wHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0, 0, 1)), wHash(i + vec3(1, 0, 1)), f.x), mix(wHash(i + vec3(0, 1, 1)), wHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
{
  float w = 1.0 - vWear.w;
  if (w > 0.015) {
    vec3 p = vWear.xyz + 20.0;
    float k = sqrt(min(w, 1.0));
    float big = wNoise(p * 4.0), chip = 0.62 * wNoise(p * 17.0) + 0.38 * wNoise(p * 47.0);
    float edge = 0.86 - 0.24 * k - 0.16 * (big - 0.5);
    float scr = wNoise(vec3(p.x * 70.0, p.y * 95.0 + p.z * 5.0, p.z * 2.2)) * (0.55 + 0.45 * wNoise(p * 2.7));
    wearBare = max(smoothstep(edge, edge + 0.03, chip), 0.75 * smoothstep(0.86 - 0.24 * k, 0.92 - 0.24 * k, scr));
    wearDull = k * (0.35 + 0.65 * big);
    diffuseColor.rgb *= 1.0 - 0.3 * wearDull;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.205, 0.215) * (0.7 + 0.6 * big), wearBare);
  }
}`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.8, max(wearBare, 0.5 * wearDull));');
}

export class DamageVisual {
  /**
   * @param visual CarVisual (with its `panels`)
   * @param parts { mirrors: {mesh, side}[], heads: Mesh[], tails: Mesh[], roofAcc: Mesh[], wing: Mesh[],
   *               panes: {name, mesh, side, door}[] }
   */
  constructor(visual, parts) {
    this.visual = visual;
    const body = visual.body;
    const d = visual.design;
    this.front = Math.max(...d.lower.map((p) => p[0]));
    this.rear = -Math.min(...d.lower.map((p) => p[0]));
    this.halfWidth = d.lowerWidth / 2;
    this.revision = -1;
    this.state = null;

    const paintMats = new Set([visual.materials.paint, visual.materials.accent]);
    for (const m of paintMats) {
      m.vertexColors = true;
      m.onBeforeCompile = wearShader;
      m.customProgramCacheKey = () => 'wear';
      m.needsUpdate = true;
    }

    // Deformable meshes: everything on the body (the cabin trim too, so it never sticks out of a crushed door or
    // tail) except the flames, the steering wheel and the instrument screens.
    body.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
    const skip = new Set([visual.steeringWheel, ...(visual.flames?.items || []).map((it) => it.g)].filter(Boolean));
    this.meshes = [];
    const visit = (o, panel) => {
      if (skip.has(o) || (o.isMesh && o.parent === visual.interior && o.material.map)) return;
      for (const [name, pn] of Object.entries(visual.panels || {})) if (pn.group === o) panel = name;
      if (o.isMesh && o.geometry?.attributes.position) {
        const painted = paintMats.has(o.material), n = o.geometry.attributes.position.count;
        if (painted) o.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
        const toBody = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
        o.geometry.computeBoundingSphere();
        const sphere = o.geometry.boundingSphere.clone().applyMatrix4(toBody);
        this.meshes.push({ mesh: o, panel, interior: o.parent === visual.interior, toBody, painted, sphere, key: '', moved: 0 });
      }
      for (const c of o.children) visit(c, panel);
    };
    visit(body, null);
    this.vertexCount = this.meshes.reduce((n, e) => n + e.mesh.geometry.attributes.position.count, 0);

    // Panels: rest pose, and the state of a loose one swinging on its hinges (angle, speed).
    this.panels = Object.values(visual.panels || {}).map((pn) => ({ ...pn, rest: pn.group.position.clone(), a: 0, w: 0, loose: 0, off: false }));
    this.panelBy = Object.fromEntries(this.panels.map((p) => [p.name, p]));
    this.acc = new THREE.Vector3(); // the car's acceleration (body space), felt by loose panels
    this.lastVel = null;
    this.time = 0;
    this.mirrors = { mirrorL: parts.mirrors.filter((m) => m.side < 0).map((m) => m.mesh), mirrorR: parts.mirrors.filter((m) => m.side > 0).map((m) => m.mesh) };
    this.accessories = { roofAcc: parts.roofAcc || [], wing: parts.wing || [] };
    this.small = { plateF: [], plateR: [], exhaust: parts.exhaust || [] };
    for (const p of parts.plates || []) this.small[p.name].push(p.mesh);
    this.loose = [...this.mirrors.mirrorL, ...this.mirrors.mirrorR, ...this.accessories.roofAcc, ...this.accessories.wing, ...Object.values(this.small).flat()].map((mesh) => ({
      mesh,
      pos: mesh.position.clone(),
      rot: mesh.rotation.clone(),
    }));

    // Lights: one material per side so each can break on its own.
    const lightSet = (meshes, mat, prefix) => {
      const out = { L: [], R: [] };
      const mats = { L: mat.clone(), R: mat.clone() };
      for (const mesh of meshes) {
        const side = mesh.position.x < 0 ? 'L' : 'R';
        mesh.material = mats[side];
        out[side].push(mesh);
      }
      return { meshes: out, mats, base: mat, prefix };
    };
    this.heads = lightSet(parts.heads, visual.headMat, 'headlight');
    this.tails = lightSet(parts.tails, visual.tailMat, 'taillight');
    this.brokenLight = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.35, metalness: 0.4, flatShading: true });

    // Indicators go with the lamp on their corner.
    this.indicators = (visual.indicators || []).map((mesh) => {
      const c = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).applyMatrix4(inv);
      return { mesh, mat: mesh.material, lamp: `${c.z < 0 ? 'headlight' : 'taillight'}${c.x < 0 ? 'L' : 'R'}` };
    });
    if (visual.screen) {
      const s = visual.screen;
      this.screenCrack = new THREE.Mesh(s.geometry, new THREE.MeshBasicMaterial({ map: getCrackTexture(true), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      this.screenCrack.position.z = 0.001;
      this.screenCrack.visible = false;
      s.add(this.screenCrack);
    }
    this.queue = []; // meshes waiting for their wear to be redrawn

    // Glass: a crack overlay on each window (sharing its vertices, so it bends with it), built when first needed.
    this.panes = (parts.panes || []).map((p) => ({ ...p, whole: p.mesh.geometry, shards: null, overlay: null }));
    this.cracks = {};
    for (const name of new Set(this.panes.map((p) => p.name))) this.cracks[name] = { visible: false, shattered: false };
    this.crack = this.cracks.windshield; // (older callers)

    // Scratch decals live here (rebuilt when the scratches change).
    this.scratchGroup = new THREE.Group();
    body.add(this.scratchGroup);
    this.scratchMat = new THREE.MeshBasicMaterial({ map: getScratchTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.scratchKey = '';
    this.raycaster = new THREE.Raycaster();

    // Wheels: a non-spinning "hub" group between pivot and spin (camber of a damaged wheel). A lost wheel
    // hides its tyre and rim; the brake disc (in the spin group) and caliper stay on the hub.
    for (const wp of visual.wheelPivots) {
      const hub = new THREE.Group();
      wp.pivot.remove(wp.spin);
      hub.add(wp.spin);
      wp.pivot.add(hub);
      wp.hub = hub;
    }
  }

  /** Apply a damage state (VehicleDamage or its serialized form). Cheap if nothing changed. */
  apply(state, revision = null) {
    if (revision !== null && revision === this.revision) return;
    this.revision = revision ?? -1;
    this.state = state;
    const dents = state?.dents || [];
    const P = state?.parts || {};
    const detached = state?.detached || {};
    this.deform(dents, P.hood || 0, P.trunk || 0, P.roof || 0, P);
    this.setPanels(state);

    // Loose / detached parts
    for (const l of this.loose) {
      l.mesh.position.copy(l.pos);
      l.mesh.rotation.copy(l.rot);
      l.mesh.visible = true;
    }
    for (const name of ['mirrorL', 'mirrorR']) {
      const dmg = P[name] || 0;
      for (const mesh of this.mirrors[name]) {
        mesh.visible = !detached[name];
        if (!detached[name] && dmg > 0.12) mesh.rotation.y += (name === 'mirrorL' ? 1 : -1) * Math.min(0.6, dmg * 1.6); // folded back
      }
    }

    // Accessories: roof rails / racks / scoops / light bars bend with the roof, wings and spoilers with the
    // trunk (each piece tilts its own way, so a rack looks twisted rather than moved as a block).
    for (const [acc, part, sign] of [['roofAcc', 'roof', 1], ['wing', 'trunk', -1]]) {
      const dmg = P[part] || 0;
      this.accessories[acc].forEach((mesh, k) => {
        if (detached[acc]) { mesh.visible = false; return; }
        if (dmg < BREAK[acc].bent * 0.6) return;
        const t = Math.min(1, (dmg - BREAK[acc].bent * 0.6) / (BREAK[acc].off - BREAK[acc].bent * 0.6));
        const j = hash(k * 7.3, acc === 'wing' ? 3 : 0, 1.7) - 0.5;
        mesh.position.y -= (acc === 'roofAcc' ? 0.05 : 0.03) * t;
        mesh.rotation.z += j * 0.35 * t;
        mesh.rotation.x += sign * (0.12 + j * 0.1) * t;
      });
    }

    // Number plates bend and hang from one screw; the exhaust drops at its hanger.
    for (const [name, meshes] of Object.entries(this.small)) {
      const plate = name !== 'exhaust', b = plate ? BREAK.plate : BREAK.exhaust, dmg = P[name] || 0, from = b.loose ?? b.bent;
      for (const mesh of meshes) {
        if (detached[name]) { mesh.visible = false; continue; }
        if (dmg < from) continue;
        const t = Math.min(1, (dmg - from) / (b.off - from));
        if (plate) {
          mesh.rotation.z += (name === 'plateF' ? -1 : 1) * (0.08 + 0.3 * t);
          mesh.position.y -= 0.012 + 0.03 * t;
        } else {
          mesh.rotation.x += 0.1 + 0.22 * t;
          mesh.rotation.z += mesh.position.x < 0 ? 0.1 * t : -0.05 * t;
          mesh.position.y -= (0.015 + 0.05 * t) * (mesh.position.x < 0 ? 1 : 0.6);
        }
      }
    }
    if (this.screenCrack) {
      const v = P.cabin || 0;
      this.screenCrack.visible = v >= BREAK.screen.crack;
      this.visual.screen.material.color.setHex(v >= BREAK.screen.dead ? 0x101216 : 0xffffff);
    }

    // Lights: cracked (dimmer, see update) or broken (dark).
    this.lightState = {};
    for (const set of [this.heads, this.tails]) {
      for (const side of ['L', 'R']) {
        const v = P[set.prefix + side] || 0;
        const st = v >= BREAK.light.broken ? 2 : v >= BREAK.light.crack ? 1 : 0;
        this.lightState[set.prefix + side] = st;
        for (const mesh of set.meshes[side]) mesh.material = st === 2 ? this.brokenLight : set.mats[side];
      }
    }
    for (const it of this.indicators) it.mesh.material = (P[it.lamp] || 0) >= BREAK.light.broken ? this.brokenLight : it.mat;
    this.setGlass(P);
    this.updateScratches(state?.scratches || []);
  }

  /** Each window: whole, cracked, crazed all over, or (side and rear glass) fallen out with shards left in the frame. */
  setGlass(P) {
    for (const [name, c] of Object.entries(this.cracks)) {
      const v = P[name] || 0;
      c.visible = v >= BREAK.glass.crack;
      c.shattered = v >= BREAK.glass.shatter;
    }
    for (const pane of this.panes) {
      const v = P[pane.name] || 0, { visible, shattered } = this.cracks[pane.name];
      const out = shattered && pane.name !== 'windshield';
      if (out && !pane.shards) pane.shards = shardGeometry(pane.whole);
      pane.mesh.geometry = out ? pane.shards : pane.whole;
      if (visible && !pane.overlay) {
        const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
        pane.overlay = new THREE.Mesh(crackGeometry(pane.whole), mat);
        pane.overlay.renderOrder = 2;
        pane.mesh.add(pane.overlay);
      }
      if (!pane.overlay) continue;
      pane.overlay.visible = visible && !out;
      const map = getCrackTexture(shattered);
      if (pane.overlay.material.map !== map) { pane.overlay.material.map = map; pane.overlay.material.needsUpdate = true; }
      pane.overlay.material.opacity = Math.min(0.95, 0.35 + v * 0.6);
    }
  }

  /** Which panels are fast, loose or gone. A panel that just came loose starts ajar. */
  setPanels(state) {
    const P = state?.parts || {}, hinge = state?.hinge || {}, det = state?.detached || {};
    for (const p of this.panels) {
      p.off = !!det[p.name];
      p.group.visible = !p.off;
      const bumper = p.kind === 'bumper';
      const v = bumper ? P[p.name] || 0 : hinge[p.name] || 0;
      const lo = bumper ? BREAK.bumper.loose : BREAK.hinge.loose, hi = bumper ? BREAK.bumper.off : BREAK.hinge.off;
      const was = p.loose;
      p.loose = v >= lo ? 0.3 + 0.7 * clamp((v - lo) / (hi - lo), 0, 1) : 0;
      p.ajar = p.loose ? 0 : clamp(v / lo, 0, 1) * 0.02; // strained: sits slightly proud
      if (p.loose && !was) { p.a = p.kind === 'door' ? 0.22 : 0.1; p.w = 0; }
      if (!p.loose) { p.a = 0; p.w = 0; }
      if (bumper && p.loose && !was) {
        // The end nearest the hit lets go first.
        const near = (state.dents || []).filter((q) => q.p[2] * -p.dir > 0.8).sort((q, r) => r.depth - q.depth)[0];
        p.end = near && Math.abs(near.p[0]) > 0.15 ? Math.sign(near.p[0]) : 1;
      }
      this.posePanel(p);
    }
  }

  /** Put a panel at its current angle. */
  posePanel(p) {
    const g = p.group, k = p.loose;
    g.position.copy(p.rest);
    g.rotation.set(0, 0, 0);
    if (p.off) return;
    if (p.kind === 'door') {
      g.rotation.y = p.side * (p.a + p.ajar);
      g.rotation.z = -p.side * 0.05 * k; // sags on bent hinges
      g.position.y -= 0.02 * k;
    } else if (p.kind === 'hood') {
      g.rotation.x = p.a + p.ajar;
      g.rotation.z = 0.03 * k;
    } else if (p.kind === 'bumper') {
      // One end hangs on its last clips.
      const e = p.end || 1;
      g.rotation.z = -e * (0.11 * k + p.a * 0.05);
      g.rotation.y = -e * p.dir * 0.07 * k;
      g.rotation.x = -p.dir * 0.12 * k;
      g.position.y -= (0.05 + 0.02 * p.a) * k;
      g.position.z -= p.dir * 0.03 * k;
    } else {
      g.rotation.x = -(p.a + p.ajar);
      g.rotation.z = 0.025 * k;
    }
  }

  /** Loose panels swing: light pendulums on their hinges, driven by the car's acceleration and the wind. */
  swingPanels(dt) {
    this.time += dt;
    const body = this.visual.vehicle?.body;
    let speed = 0;
    if (body && dt > 0) {
      const lv = body.linvel();
      const vel = _v.set(lv.x, lv.y, lv.z).applyQuaternion(_q.copy(this.visual.vehicle.quaternion).invert());
      speed = Math.max(0, -vel.z);
      if (this.lastVel) {
        _d.copy(vel).sub(this.lastVel).divideScalar(Math.max(dt, 1 / 120)).clampLength(0, 80);
        this.acc.lerp(_d, Math.min(1, dt * 25));
      }
      (this.lastVel ||= new THREE.Vector3()).copy(vel);
    }
    const a = this.acc, h = Math.min(dt, 1 / 30);
    for (const p of this.panels) {
      if (!p.loose || p.off) continue;
      const flutter = Math.sin(this.time * 31 + p.group.id) * Math.min(1, speed / 25);
      let max, min = 0.03;
      if (p.kind === 'door') {
        // Braking or turning away throws it open, accelerating and the wind push it shut.
        const c = Math.cos(p.a), sn = Math.sin(p.a);
        p.w += ((1.5 / p.length) * (-a.x * p.side * c + a.z * sn * 1 + (a.z > 0 ? a.z * 0.25 : 0)) - (0.02 * speed * speed + 2) * (p.a - 0.12) - 1.6 * p.w + flutter * 3) * h;
        max = 0.35 + 0.85 * p.loose;
      } else if (p.kind === 'bumper') {
        p.w += (-90 * p.a - 5 * p.w - a.y * 1.2 + flutter * 14) * h;
        max = 1;
        min = -1;
      } else {
        // Lids ride on the wind and bounce over bumps. The hood stays low enough to see over.
        const wind = Math.min(1, speed / 35);
        const at = p.kind === 'hood' ? 0.05 + 0.2 * p.loose * wind : p.kind === 'gate' ? 0.18 * p.loose * (1 - 0.7 * wind) : 0.28 * p.loose * (1 - 0.5 * wind);
        p.w += (60 * (at - p.a) - 4 * p.w - a.y * 0.8 + (p.kind === 'hood' ? 0 : -a.z * 0.35) + flutter * 5 * p.loose) * h;
        max = p.kind === 'hood' ? (this.visual.cockpit ? 0.08 : 0.3) : 0.75;
      }
      p.a += p.w * h;
      if (p.a > max) { p.a = max; p.w = -p.w * 0.35; }
      if (p.a < min) { p.a = min; p.w = -p.w * 0.3; }
      this.posePanel(p);
    }
  }

  /** Scratch decals: a strip along each scrape, laid on the body surface where the scrape touched it. */
  updateScratches(list) {
    const key = list.map((s) => `${s.p.map((x) => x.toFixed(2)).join(',')}:${s.len.toFixed(2)}`).join('|');
    if (key === this.scratchKey) return;
    this.scratchKey = key;
    for (const c of this.decals || []) { c.geometry.dispose(); c.parent?.remove(c); }
    this.decals = [];
    if (!list.length) return;
    const body = this.visual.body;
    // Cast against the shut panels, so a scratch lands on the door itself and then moves with it.
    for (const p of this.panels) { p.group.position.copy(p.rest); p.group.rotation.set(0, 0, 0); }
    body.updateMatrixWorld(true);
    const targets = this.meshes.filter((e) => e.painted).map((e) => e.mesh);
    const toBody = new THREE.Matrix4().copy(body.matrixWorld).invert();
    for (const sc of list) {
      // From outside the car, toward its centre line, through the scrape point.
      const p = new THREE.Vector3(...sc.p);
      const out = new THREE.Vector3(p.x, 0, 0).normalize();
      if (out.lengthSq() < 0.5) out.set(0, 0, Math.sign(p.z) || 1);
      const origin = p.clone().addScaledVector(out, 0.8).applyMatrix4(body.matrixWorld);
      const dir = out.clone().negate().transformDirection(body.matrixWorld);
      this.raycaster.set(origin, dir);
      this.raycaster.far = 2;
      const hit = this.raycaster.intersectObjects(targets, false)[0];
      if (!hit) continue;
      const hp = hit.point.clone().applyMatrix4(toBody);
      const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).transformDirection(toBody).normalize();
      const t = new THREE.Vector3(...sc.t);
      t.addScaledVector(n, -t.dot(n));
      if (t.lengthSq() < 1e-4) t.set(0, 0, 1);
      t.normalize();
      const bitan = new THREE.Vector3().crossVectors(n, t);
      const geo = new THREE.PlaneGeometry(sc.len, 0.06 + sc.s * 0.12);
      const m = new THREE.Mesh(geo, this.scratchMat);
      m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(t, bitan, n));
      m.position.copy(hp).addScaledVector(n, 0.004);
      m.renderOrder = 1;
      const home = this.panels.find((p) => p.group === hit.object.parent);
      if (home) m.position.sub(home.rest);
      (home ? home.group : this.scratchGroup).add(m);
      this.decals.push(m);
    }
    for (const p of this.panels) this.posePanel(p);
  }

  /** Body-space copies and noise for one mesh, made the first time something hits it. */
  prepare(e) {
    const g = this.panes.find((p) => p.mesh === e.mesh)?.whole || e.mesh.geometry;
    const pos = g.attributes.position, n = pos.count;
    e.geo = g;
    e.base = pos.array.slice();
    if (!g.attributes.normal) g.computeVertexNormals();
    e.baseN = g.attributes.normal.array.slice();
    e.bp = new Float32Array(n * 3);
    e.n1 = new Float32Array(n);
    e.n2 = new Float32Array(n);
    // Which parts' wear shows here: the three nearest regions, blended (a removable panel has its own value).
    e.regI = new Uint8Array(n * 3);
    e.regW = new Float32Array(n * 3);
    const [hx, hy, hz] = this.visual.cfg.chassisHalfExtents, [cx, cy, cz] = this.visual.cfg.chassisOffset;
    const own = e.interior ? CABIN : REG[e.panel] ?? (e.panel === 'doorRL' ? REG.doorL : e.panel === 'doorRR' ? REG.doorR : -1);
    const used = new Set();
    e.toLocal = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().copy(e.toBody).invert());
    for (let i = 0; i < n; i++) {
      _p.fromBufferAttribute(pos, i).applyMatrix4(e.toBody);
      e.bp.set([_p.x, _p.y, _p.z], i * 3);
      e.n1[i] = noise3(_p.x * 5 + 9, _p.y * 5, _p.z * 5);
      e.n2[i] = noise3(_p.x * 3.2, _p.y * 30 + 5, _p.z * 3.2); // streaks along the body
      if (own >= 0) { e.regI[i * 3] = own; e.regW[i * 3] = 1; used.add(own); continue; }
      const X = (_p.x - cx) / hx, Y = (_p.y - cy) / hy, Z = (_p.z - cz) / hz;
      let a0 = 9e9, a1 = 9e9, a2 = 9e9, i0 = 0, i1 = 0, i2 = 0;
      for (let k = 0; k < REGIONS.length; k++) {
        const q = REGIONS[k], dx = (X - q.a[0]) * q.wide, dy = (Y - q.a[1]) * 0.7, dz = Z - q.a[2], d = dx * dx + dy * dy + dz * dz;
        if (d < a0) { a2 = a1; i2 = i1; a1 = a0; i1 = i0; a0 = d; i0 = k; } else if (d < a1) { a2 = a1; i2 = i1; a1 = d; i1 = k; } else if (d < a2) { a2 = d; i2 = k; }
      }
      const w0 = 1 / (a0 + 0.02) ** 2, w1 = 1 / (a1 + 0.02) ** 2, w2 = 1 / (a2 + 0.02) ** 2, sum = w0 + w1 + w2;
      e.regI.set([i0, i1, i2], i * 3);
      e.regW.set([w0 / sum, w1 / sum, w2 / sum], i * 3);
      used.add(i0); used.add(i1); used.add(i2);
    }
    e.used = [...used];
    if (e.painted) {
      const a = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) a.set([e.bp[i * 3], e.bp[i * 3 + 1], e.bp[i * 3 + 2], 1], i * 4);
      g.setAttribute('aWear', new THREE.BufferAttribute(a, 4));
    }
  }

  /** Each dent's geometry: how deep, how far round it reaches (R) and how much metal behind it crumples (L). */
  static dentShape(dt) {
    const D = dt.depth * (1 - 0.42 * Math.abs(dt.d[0])) * (1 - 0.3 * Math.abs(dt.d[1])); // sides are stiffer than the crumple zones
    return { p: dt.p, d: dt.d, e: dt.e || [0, 0, 0], D, R: 0.2 + D * 1.1, L: 0.22 + D * 2, phase: dt.seed * 6.28 };
  }

  deform(dents, hood = 0, trunk = 0, roof = 0, P = {}) {
    const shapes = dents.map(DamageVisual.dentShape);
    const cab = this.visual.design.cabin;
    const beltY = cab[0][1];
    const aZ = -cab[0][0]; // windshield base (body z)
    const cZ = -cab[cab.length - 1][0]; // rear glass base
    const roofTop = Math.max(...cab.map((p) => p[1]));
    const hw = this.halfWidth;
    this.wear = [...REGIONS.map((r) => P[r.name] || 0), P.cabin || 0].map((v) => Math.round(v / WEAR_STEP) * WEAR_STEP);
    const anyWear = this.wear.some((v) => v > 0);
    const env = { beltY, aZ, cZ, roofTop, hw };
    for (const e of this.meshes) {
      const c = e.sphere.center, r = e.sphere.radius;
      const mine = shapes.filter((q) => {
        const reach = r + q.L + q.R;
        const dx = Math.max(0, Math.abs(c.x - q.p[0]) - q.e[0]), dy = Math.max(0, Math.abs(c.y - q.p[1]) - q.e[1]), dz = Math.max(0, Math.abs(c.z - q.p[2]) - q.e[2]);
        return dx * dx + dy * dy + dz * dz < reach * reach;
      });
      const fold = e.panel === 'hood' ? hood : e.panel === 'trunk' ? trunk * 0.6 : 0;
      const cave = !e.panel && c.y + r > beltY && roof > 0.08 ? roof : 0;
      const key = mine.map((q) => `${q.p.map((x) => x.toFixed(2))}|${q.D.toFixed(3)}|${q.e.map((x) => x.toFixed(2))}`).join(';') + (fold > 0.2 ? fold.toFixed(2) : '') + '/' + (cave ? cave.toFixed(2) : '');
      const hit = mine.length > 0 || fold > 0.2 || cave > 0;
      if (!hit && !anyWear) {
        if (e.base && e.key !== '') this.restoreMesh(e);
        e.key = e.wearKey = '';
        e.job = null;
        continue;
      }
      const wearKey = (e.used || this.wear.map((_, i) => i)).map((i) => this.wear[i].toFixed(2)).join();
      if (key === e.key && wearKey === e.wearKey && !e.job) continue;
      const near = key !== e.key && (hit || e.key.length > 1);
      e.key = key;
      e.wearKey = wearKey;
      const queued = !!e.job;
      e.job = { mine, fold, cave, env };
      if (near) this.run(e); // the hit itself shows at once
      else if (!queued) this.queue.push(e);
    }
    this.countMoved();
  }

  run(e) {
    const j = e.job;
    e.job = null;
    if (!j) return;
    this.deformMesh(e, j.mine, j.fold, j.cave, j.env);
    e.wearKey = e.used.map((i) => this.wear[i].toFixed(2)).join();
  }

  /** Redraw waiting parts for up to `ms` milliseconds (Infinity: all of them now, for snapshots and the garage). */
  flush(ms = Infinity) {
    if (!this.queue.length) return;
    const end = performance.now() + ms;
    do this.run(this.queue.shift()); while (this.queue.length && performance.now() < end);
    this.countMoved();
  }

  countMoved() {
    this.movedVertices = this.meshes.reduce((n, e) => n + e.moved, 0);
  }

  restoreMesh(e) {
    const A = e.geo.attributes;
    A.position.array.set(e.base);
    A.normal.array.set(e.baseN);
    A.position.needsUpdate = A.normal.needsUpdate = true;
    if (e.painted) {
      A.color.array.fill(1);
      A.color.needsUpdate = true;
      for (let i = 3; i < A.aWear.array.length; i += 4) A.aWear.array[i] = 1;
      A.aWear.needsUpdate = true;
    }
    e.geo.computeBoundingSphere();
    e.geo.boundingBox = null;
    e.moved = 0;
  }

  deformMesh(e, dents, fold, cave, { beltY, aZ, cZ, roofTop, hw }) {
    if (!e.base) this.prepare(e);
    const A = e.geo.attributes, arr = A.position.array, { base, bp, n1, n2 } = e;
    const col = e.painted ? A.color.array : null;
    const pc = e.mesh.material.color;
    const bare = col ? [0, 1, 2].map((k) => Math.min(25, BARE[k] / Math.max(0.02, [pc.r, pc.g, pc.b][k]))) : null;
    const pn = e.panel ? this.panelBy[e.panel] : null;
    const midY = beltY - 0.35;
    const still = new Uint8Array(bp.length / 3);
    const { regI, regW } = e, wearOf = this.wear, len0 = Math.max(this.front, -this.rear);
    let moved = 0;
    for (let i = 0, n = bp.length / 3; i < n; i++) {
      const j = i * 3, x = bp[j], y = bp[j + 1], z = bp[j + 2];
      let ox = 0, oy = 0, oz = 0, scuff = 0;
      for (const q of dents) {
        const d = q.d;
        const rx = x - q.p[0], ry = y - q.p[1], rz = z - q.p[2];
        const a = rx * d[0] + ry * d[1] + rz * d[2]; // along the blow: 0 at the contact, negative into the car
        if (a < -q.L) continue;
        let lx = Math.abs(rx - a * d[0]) - q.e[0], ly = Math.abs(ry - a * d[1]) - q.e[1], lz = Math.abs(rz - a * d[2]) - q.e[2];
        if (lx < 0) lx = 0;
        if (ly < 0) ly = 0;
        if (lz < 0) lz = 0;
        const R = q.R * (0.8 + 0.4 * n1[i]);
        const lat2 = lx * lx + ly * ly + lz * lz;
        if (lat2 >= R * R) continue;
        let w = 1 - Math.sqrt(lat2) / R;
        w = w * w * (3 - 2 * w);
        const t = a < 0 ? (a + q.L) / q.L : 1;
        const push = (a < 0 ? t * q.D : q.D + a * 0.75) * w * (0.91 + 0.18 * n1[i]);
        ox -= d[0] * push;
        oy -= d[1] * push;
        oz -= d[2] * push;
        // The squeezed metal folds: ridges across the blow, a little irregular, sharper near the contact.
        // The direction depends on the place only, so skin, lining and structure fold together.
        const amp = Math.min(0.055, q.D * 0.19) * w * t;
        const f = (Math.sin(a * 30 + n1[i] * 4 + q.phase) - 0.55) * amp;
        const cr = (n1[i] - 0.5) * q.D * 0.12 * w * t;
        let fx = x / hw, fy = (y - midY) * 1.6, fz = clamp(z * 0.12, -0.3, 0.3);
        const along = fx * d[0] + fy * d[1] + fz * d[2];
        fx -= along * d[0]; fy -= along * d[1]; fz -= along * d[2];
        const fl = Math.min(1.6, 1 / Math.max(0.3, Math.sqrt(fx * fx + fy * fy + fz * fz)));
        ox += fx * fl * f + cr;
        oy += fy * fl * f + cr * 0.7;
        oz += fz * fl * f - cr;
        const near = 1 - Math.max(0, -a) / (0.07 + q.D * 0.45);
        if (near > 0) scuff += near * near * w * Math.min(1, q.D * 5);
      }
      // A bent lid folds up along a crease across its middle.
      if (fold > 0.2 && pn) {
        const t = clamp(((z - pn.hinge.z) * (e.panel === 'hood' ? -1 : 1)) / pn.length, 0, 1);
        oy += (fold - 0.2) * 0.24 * (1 - Math.abs(2 * t - 1)) * (1 - 0.35 * Math.min(1, Math.abs(x) / hw)) * Math.min(1, t * 6);
      }
      // Wear: the panel buckles in shallow waves. Like the folds, it depends on the place only.
      const wear = regW[i * 3] * wearOf[regI[i * 3]] + regW[i * 3 + 1] * wearOf[regI[i * 3 + 1]] + regW[i * 3 + 2] * wearOf[regI[i * 3 + 2]];
      if (wear > 0) {
        const amp = (0.016 + 0.034 * wear) * Math.min(1, wear * 7) * (n1[i] * 1.5 - 0.35);
        const zz = clamp(z / len0, -1, 1);
        ox -= clamp(x / hw, -1, 1) * amp;
        oy -= (y > beltY - 0.05 ? 1 : 0.15) * amp;
        oz -= zz * zz * zz * amp;
      }
      // Passenger cell: pillars, roof and glass give far less than the crumple zones.
      if (y > beltY - 0.03 && z > aZ - 0.08 && z < this.rear * 0.6 && e.panel !== 'hood') { ox *= 0.32; oy *= 0.32; oz *= 0.32; }
      // Roof caved in (a rollover): sags most in the middle, the pillars hold the edges.
      if (cave && y > beltY + 0.1 && z > aZ && z < cZ) {
        const h = Math.min(1, (y - beltY - 0.1) / Math.max(0.1, roofTop - beltY - 0.1));
        const along = Math.sin(Math.PI * clamp((z - aZ) / (cZ - aZ), 0, 1));
        const across = 1 - Math.min(1, Math.abs(x) / (hw * 0.85)) ** 2;
        oy -= Math.min(0.15, cave * 0.17) * h * along * (0.35 + 0.65 * across) * (0.7 + 0.6 * n1[i]);
      }
      if (e.interior && z < 0) oz *= 0.2; // the dashboard stays ahead of the driver, in line with its gauges
      let len = Math.sqrt(ox * ox + oy * oy + oz * oz);
      if (len > MAX_PUSH) { const k = MAX_PUSH / len; ox *= k; oy *= k; oz *= k; len = MAX_PUSH; }
      if (len > 0.01) moved++;
      if (len < 1e-4) still[i] = 1;
      _d.set(ox, oy, oz).applyMatrix3(e.toLocal);
      arr[j] = base[j] + _d.x;
      arr[j + 1] = base[j + 1] + _d.y;
      arr[j + 2] = base[j + 2] + _d.z;
      if (col) {
        // Scraped paint: dulled, with ragged patches down to bare metal where it rubbed hardest.
        const s = Math.min(1, scuff);
        const m = clamp((s * 0.9 + (n2[i] - 0.5) * 1.7 - 0.95) * 3, 0, 0.75);
        const dull = 1 - s * (0.15 + 0.35 * n2[i]);
        A.aWear.array[i * 4 + 3] = 1 - wear; // chips and scratches are drawn by the paint (wearShader)
        for (let k = 0; k < 3; k++) col[j + k] = (1 + (bare[k] - 1) * m) * dull;
      }
    }
    // Fresh normals where the metal moved; untouched areas keep their smooth originals.
    e.geo.computeVertexNormals();
    const nr = A.normal.array;
    for (let i = 0; i < still.length; i++) if (still[i]) { const j = i * 3; nr[j] = e.baseN[j]; nr[j + 1] = e.baseN[j + 1]; nr[j + 2] = e.baseN[j + 2]; }
    A.position.needsUpdate = A.normal.needsUpdate = true;
    if (col) A.color.needsUpdate = A.aWear.needsUpdate = true;
    e.geo.computeBoundingSphere();
    e.geo.boundingBox = null;
    e.moved = moved;
  }

  /** Per frame: lights follow the car's light state (dimmer when cracked, dark when broken); wheel looks. */
  update(dt = 0) {
    const v = this.visual;
    this.swingPanels(dt);
    this.flush(WEAR_BUDGET);
    const ls = this.lightState || {};
    for (const side of ['L', 'R']) {
      this.tails.mats[side].emissiveIntensity = v.tailMat.emissiveIntensity * (ls['taillight' + side] === 1 ? 0.45 : 1);
      this.heads.mats[side].emissiveIntensity = v.headMat.emissiveIntensity * (ls['headlight' + side] === 1 ? 0.45 : 1);
    }
    if (v.vehicle) { // (these two are set every frame by the car's lights)
      const lit = 1 - ((ls.taillightL || 0) + (ls.taillightR || 0)) / 4;
      v.brakeMat.emissiveIntensity *= lit;
      v.reverseMat.emissiveIntensity *= lit;
    }
    const s = this.state;
    v.wheelPivots.forEach((wp, i) => {
      const dmg = s?.wheels?.[i] || 0;
      const off = !!s?.wheelOff?.[i];
      const side = i % 2 === 0 ? -1 : 1;
      // A knocked wheel leans in at the top (camber); no effect on how it drives.
      const bent = off ? 0 : Math.max(0, dmg - 0.12) * 0.05, turn = v.vehicle?.wheels[i]?.spin || 0;
      wp.hub.rotation.z = (off ? 0 : side * Math.max(0, dmg - 0.15) * 0.12) + bent * Math.cos(turn);
      wp.hub.rotation.y = bent * Math.sin(turn);
      for (const m of [wp.tire, wp.rim, wp.dark]) if (m) m.visible = !off;
    });
  }

  /** Meshes of a part that can come off (the game turns them into debris). A panel includes everything mounted on it. */
  detachedMeshes(name) {
    const panel = this.panelBy[name];
    if (panel) {
      const out = [];
      panel.group.traverseVisible((o) => { if (o.isMesh) out.push(o); });
      return out;
    }
    // (what is on a panel that already came off went with it)
    return (this.mirrors[name] || this.accessories[name] || this.small[name] || []).filter((m) => !this.panels.some((p) => p.off && p.group === m.parent));
  }

  /** Material for a lamp mesh on a part that came off (no power), or null for anything else. */
  deadLight(mesh) {
    const m = mesh.material, v = this.visual;
    return [v.headMat, v.tailMat, v.brakeMat, v.drlMat, v.reverseMat, this.heads.mats.L, this.heads.mats.R, this.tails.mats.L, this.tails.mats.R].includes(m) ? this.brokenLight : null;
  }

  /** Take a part off the car right away (its debris copy has just been made). */
  hide(name) {
    const panel = this.panelBy[name];
    if (panel) { panel.off = true; panel.group.visible = false; }
    else for (const m of this.detachedMeshes(name)) m.visible = false;
  }

  /** Does this car model have that detachable part (roof accessories, wings and rear doors are on some cars only)? */
  hasPart(name) {
    if (name === 'cabin') return true;
    return !!this.panelBy[name] || [this.mirrors, this.accessories, this.small].some((g) => g[name]?.length > 0) || this.panes.some((p) => p.name === name);
  }

  /** Names of the hinged panels that are off right now. */
  get panelsOff() {
    return this.panels.filter((p) => p.off).map((p) => p.name);
  }
}

/** Crack overlay for a window: its own vertices, with flat texture coordinates across the glass. */
function crackGeometry(geo) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', geo.attributes.position); // shared: follows the dents
  g.setIndex(geo.index);
  geo.computeBoundingBox();
  const b = geo.boundingBox, s = b.getSize(new THREE.Vector3());
  const u = s.x > s.z ? 'x' : 'z', v = u === 'x' && s.z > s.y ? 'z' : 'y';
  const pos = geo.attributes.position, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    uv[i * 2] = (_p[u] - b.min[u]) / 0.95 + 0.1;
    uv[i * 2 + 1] = (_p[v] - b.min[v]) / 0.75 + 0.15;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** What stays in the frame when a window falls out: jagged teeth along its edge (same vertices, fewer triangles). */
function shardGeometry(geo) {
  const pos = geo.attributes.position, idx = geo.index ? geo.index.array : Uint32Array.from({ length: pos.count }, (_, i) => i);
  const at = (i) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  const edges = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = idx[t + k], b = idx[t + ((k + 1) % 3)], ka = at(a), kb = at(b), key = ka < kb ? ka + kb : kb + ka;
    if (edges.has(key)) edges.set(key, null);
    else edges.set(key, [a, b]);
  }
  const rim = [...edges.values()].filter(Boolean).flat();
  const keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    let x = 0, y = 0, z = 0, d = Infinity;
    for (let k = 0; k < 3; k++) { x += pos.getX(idx[t + k]) / 3; y += pos.getY(idx[t + k]) / 3; z += pos.getZ(idx[t + k]) / 3; }
    for (const i of rim) d = Math.min(d, Math.hypot(pos.getX(i) - x, pos.getY(i) - y, pos.getZ(i) - z));
    if (d < 0.015 + 0.09 * hash(x * 9, y * 9, z * 9) ** 2) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setIndex(keep);
  return g;
}

export { PANEL_NAMES };
