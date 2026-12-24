import * as THREE from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { BREAK } from './Damage.js';

/**
 * Visible damage for a CarVisual, driven entirely by VehicleDamage state (so it looks the same in every camera,
 * in the garage, and after swapping cars). Purely visual: the physics collider is a separate box and never
 * changes shape.
 *
 * - Dents: every body mesh gets its own copy of its geometry; vertices near a recorded impact are pushed in
 *   along the impact direction, with crumple noise so panels fold instead of moving as a block. Repeated hits
 *   deepen the same dent. The hood and trunk buckle, and the roof caves in, with their part's damage.
 * - Paint: scuffs darken the paint round a dent (vertex colours); scrapes leave scratch decals.
 * - Lights: cracked (dimmer) and then broken (dark). Glass: windshield, rear and side windows crack, then
 *   shatter. Mirrors and bumpers hang loose and come off (the game turns them into physical debris).
 * - Wheels: a damaged wheel leans (camber); a lost wheel leaves the brake disc and caliper on the hub.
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

const _m4 = new THREE.Matrix4();
const _m3 = new THREE.Matrix3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();

export class DamageVisual {
  /**
   * @param visual CarVisual
   * @param parts { details: Mesh[] added by the design, mirrors: {mesh, side}[],
   *               heads: Mesh[], tails: Mesh[], windshield: {center, quat, w, h} }
   */
  constructor(visual, parts) {
    this.visual = visual;
    const body = visual.body;
    const cfg = visual.cfg;
    const d = visual.design;
    this.front = Math.max(...d.lower.map((p) => p[0]));
    this.rear = -Math.min(...d.lower.map((p) => p[0]));
    this.halfWidth = d.lowerWidth / 2;
    this.revision = -1;
    this.onDetach = null; // (meshes[], partName) => void
    this.state = null;

    const paintMats = new Set([visual.materials.paint, visual.materials.accent]);
    for (const m of paintMats) {
      m.vertexColors = true;
      m.needsUpdate = true;
    }

    // Deformable meshes: everything in the shell except the interior, lights and flames.
    body.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
    const skip = new Set([visual.interior, ...(visual.flames?.items || []).map((it) => it.g)].filter(Boolean));
    this.meshes = [];
    const visit = (o) => {
      if (skip.has(o)) return;
      if (o.isMesh && o.geometry?.attributes.position && !parts.heads.includes(o) && !parts.tails.includes(o)) {
        o.geometry = o.geometry.clone();
        // Big low-poly panels have too few vertices to dent: subdivide them
        // (flat shading keeps the look identical until they deform).
        o.geometry.computeBoundingBox();
        const size = o.geometry.boundingBox.getSize(_p);
        if (Math.max(size.x, size.y, size.z) > 0.6 && !o.userData.noTessellate) {
          const g = new TessellateModifier(0.3, 6).modify(o.geometry);
          o.geometry.dispose();
          o.geometry = g;
        }
        const pos = o.geometry.attributes.position;
        const toBody = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
        const toLocal = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().copy(toBody).invert());
        const bodyPos = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          _p.fromBufferAttribute(pos, i).applyMatrix4(toBody);
          bodyPos[i * 3] = _p.x;
          bodyPos[i * 3 + 1] = _p.y;
          bodyPos[i * 3 + 2] = _p.z;
        }
        const painted = paintMats.has(o.material);
        if (painted) {
          const col = new Float32Array(pos.count * 3).fill(1);
          o.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
        }
        this.meshes.push({ mesh: o, base: pos.array.slice(), bodyPos, toLocal, painted, smooth: !o.material.flatShading });
      }
      for (const c of o.children) visit(c);
    };
    visit(body);
    this.vertexCount = this.meshes.reduce((n, e) => n + e.mesh.geometry.attributes.position.count, 0);

    // Bumper groups: design details at the very ends of the car, below the beltline.
    const beltY = d.cabin[0][1];
    const endParts = (sign) => parts.details.filter((m) => {
      const z = m.position.z * sign;
      const reach = sign < 0 ? this.front : this.rear;
      return z > reach * 0.82 && m.position.y < beltY;
    });
    this.bumpers = { frontBumper: endParts(-1), rearBumper: endParts(1) };
    this.mirrors = { mirrorL: parts.mirrors.filter((m) => m.side < 0).map((m) => m.mesh), mirrorR: parts.mirrors.filter((m) => m.side > 0).map((m) => m.mesh) };
    this.accessories = { roofAcc: parts.roofAcc || [], wing: parts.wing || [] };
    this.loose = [...this.bumpers.frontBumper, ...this.bumpers.rearBumper, ...this.mirrors.mirrorL, ...this.mirrors.mirrorR, ...this.accessories.roofAcc, ...this.accessories.wing].map((mesh) => ({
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

    // Crack overlays on the glass (not part of the cabin glass, so they also show from the cockpit).
    this.cracks = {};
    const glass = parts.glass || { windshield: parts.windshield };
    let k = 0;
    for (const [name, gp] of Object.entries(glass)) {
      if (!gp) continue;
      const mat = new THREE.MeshBasicMaterial({ map: getCrackTexture(false), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(gp.w, gp.h), mat);
      m.position.copy(gp.center);
      m.quaternion.copy(gp.quat);
      m.rotateZ(k++ * 1.3); // each window gets its own crack pattern
      m.scale.set(1, 1, 1);
      m.visible = false;
      m.renderOrder = 2;
      m.userData.size = [gp.w, gp.h];
      body.add(m);
      this.cracks[name] = m;
    }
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
    this.deform(dents, P.hood || 0, P.trunk || 0, P.roof || 0);

    // Loose / detached parts
    for (const l of this.loose) {
      l.mesh.position.copy(l.pos);
      l.mesh.rotation.copy(l.rot);
      l.mesh.visible = true;
    }
    for (const name of ['frontBumper', 'rearBumper']) {
      const dmg = P[name] || 0;
      for (const mesh of this.bumpers[name]) {
        if (detached[name]) mesh.visible = false;
        else if (dmg > BREAK.bumper.loose) {
          // Hanging off one side: one corner dropped, tilted down.
          const k = Math.min(1, (dmg - BREAK.bumper.loose) / (BREAK.bumper.off - BREAK.bumper.loose));
          mesh.position.y -= 0.07 * k;
          mesh.rotation.z += (mesh.position.x >= 0 ? 0.12 : -0.12) * k + 0.05 * k;
          mesh.rotation.x += (name === 'frontBumper' ? -0.25 : 0.25) * k;
        }
      }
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
    // Glass
    for (const [name, m] of Object.entries(this.cracks)) {
      const v = P[name] || 0;
      m.visible = v >= BREAK.glass.crack;
      const heavy = v >= BREAK.glass.shatter;
      if (m.material.map !== getCrackTexture(heavy)) { m.material.map = getCrackTexture(heavy); m.material.needsUpdate = true; }
      m.material.opacity = Math.min(0.95, 0.35 + v * 0.7);
      const sc = Math.min(1, 0.45 + v);
      m.scale.set(sc, sc, 1);
    }
    this.updateScratches(state?.scratches || []);
  }

  /** Scratch decals: a strip along each scrape, laid on the body surface where the scrape touched it. */
  updateScratches(list) {
    const key = list.map((s) => `${s.p.map((x) => x.toFixed(2)).join(',')}:${s.len.toFixed(2)}`).join('|');
    if (key === this.scratchKey) return;
    this.scratchKey = key;
    for (const c of [...this.scratchGroup.children]) { c.geometry.dispose(); this.scratchGroup.remove(c); }
    if (!list.length) return;
    const body = this.visual.body;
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
      this.scratchGroup.add(m);
    }
  }

  deform(dents, hood = 0, trunk = 0, roof = 0) {
    const front = this.front, rear = this.rear, hw = this.halfWidth;
    const cab = this.visual.design.cabin;
    const beltY = cab[0][1];
    const aZ = -cab[0][0]; // windshield base (body z)
    const cZ = -cab[cab.length - 1][0]; // rear glass base
    const roofTop = Math.max(...cab.map((p) => p[1]));
    let moved = 0;
    for (const e of this.meshes) {
      const pos = e.mesh.geometry.attributes.position;
      const arr = pos.array, bp = e.bodyPos, base = e.base;
      const col = e.painted ? e.mesh.geometry.attributes.color.array : null;
      let any = false;
      for (let i = 0, n = pos.count; i < n; i++) {
        const x = bp[i * 3], y = bp[i * 3 + 1], z = bp[i * 3 + 2];
        _d.set(0, 0, 0);
        let scuff = 0;
        for (const dt of dents) {
          const dx = x - dt.p[0], dy = y - dt.p[1], dz = z - dt.p[2];
          const R = 0.32 + dt.depth * 1.9;
          const dist2 = dx * dx + dy * dy + dz * dz;
          if (dist2 > R * R) continue;
          const f = (1 - Math.sqrt(dist2) / R) ** 2;
          const s = dt.seed * 50;
          const n = noise3(x * 7 + s, y * 7, z * 7);
          const push = dt.depth * f * (0.55 + 0.9 * n);
          _d.x -= dt.d[0] * push;
          _d.y -= dt.d[1] * push * 0.6;
          _d.z -= dt.d[2] * push;
          // Crumple: sideways folds.
          const k = dt.depth * f * 0.35;
          _d.x += (noise3(x * 11 + s, y * 11 + 3, z * 11) - 0.5) * k;
          _d.y += (noise3(x * 11 + 7, y * 11 + s, z * 11) - 0.5) * k;
          _d.z += (noise3(x * 11, y * 11 + 5, z * 11 + s) - 0.5) * k;
          scuff += f * Math.min(1, dt.depth * 6) * (0.6 + noise3(x * 23 + s, y * 23, z * 23) * 0.8);
        }
        // Hood buckles upward in a ridge between the nose and the windshield.
        if (hood > 0.25 && y > beltY - 0.12 && z < aZ) {
          const t = Math.min(1, Math.max(0, (z + front) / (aZ + front)));
          _d.y += (hood - 0.25) * 0.16 * Math.sin(Math.PI * t) * (1 - Math.min(1, Math.abs(x) / hw) * 0.6);
        }
        // Trunk lid: kinks up in the middle like the hood.
        if (trunk > 0.25 && y > beltY - 0.12 && z > cZ) {
          const t = Math.min(1, Math.max(0, (z - cZ) / (rear - cZ)));
          _d.y += (trunk - 0.25) * 0.12 * Math.sin(Math.PI * t) * (1 - Math.min(1, Math.abs(x) / hw) * 0.6);
        }
        // Safety cell: pillars, roof and glass deform far less than the crumple zones,
        // which also keeps the cockpit view usable after a big hit.
        if (y > beltY - 0.05 && z > aZ - 0.15 && z < this.rear * 0.55) _d.multiplyScalar(0.3);
        // Roof caved in (a rollover): the top sags most in the middle, the pillars hold the edges.
        if (roof > 0.08 && y > beltY + 0.1 && z > aZ && z < cZ) {
          const h = Math.min(1, (y - beltY - 0.1) / Math.max(0.1, roofTop - beltY - 0.1));
          const along = Math.sin(Math.PI * Math.min(1, Math.max(0, (z - aZ) / (cZ - aZ))));
          const across = 1 - Math.min(1, Math.abs(x) / (hw * 0.85)) ** 2;
          _d.y -= Math.min(0.14, roof * 0.16) * h * along * (0.35 + 0.65 * across) * (0.8 + 0.4 * noise3(x * 6, y * 6, z * 6 + 9));
        }
        const len = _d.length();
        if (len > 0.45) _d.multiplyScalar(0.45 / len);
        if (len > 1e-5) any = true;
        if (len > 0.01) moved++;
        _d.applyMatrix3(e.toLocal);
        arr[i * 3] = base[i * 3] + _d.x;
        arr[i * 3 + 1] = base[i * 3 + 1] + _d.y;
        arr[i * 3 + 2] = base[i * 3 + 2] + _d.z;
        if (col) {
          // Scuffed paint: darker, desaturated, with streaks.
          const s = Math.min(0.75, scuff);
          col[i * 3] = 1 - s * 0.6;
          col[i * 3 + 1] = 1 - s * 0.55 + s * 0.05;
          col[i * 3 + 2] = 1 - s * 0.5 + s * 0.1;
        }
      }
      pos.needsUpdate = true;
      if (col) e.mesh.geometry.attributes.color.needsUpdate = true;
      if (e.smooth) e.mesh.geometry.computeVertexNormals();
      e.mesh.geometry.computeBoundingSphere();
      e.dented = any;
    }
    this.movedVertices = moved;
  }

  /** Per frame: lights follow the car's light state (dimmer when cracked, dark when broken); wheel looks. */
  update() {
    const v = this.visual;
    const ls = this.lightState || {};
    for (const side of ['L', 'R']) {
      this.tails.mats[side].emissiveIntensity = v.tailMat.emissiveIntensity * (ls['taillight' + side] === 1 ? 0.45 : 1);
      this.heads.mats[side].emissiveIntensity = v.headMat.emissiveIntensity * (ls['headlight' + side] === 1 ? 0.45 : 1);
    }
    const s = this.state;
    v.wheelPivots.forEach((wp, i) => {
      const dmg = s?.wheels?.[i] || 0;
      const off = !!s?.wheelOff?.[i];
      const side = i % 2 === 0 ? -1 : 1;
      // A knocked wheel leans in at the top (camber); no effect on how it drives.
      wp.hub.rotation.z = off ? 0 : side * Math.max(0, dmg - 0.3) * 0.12;
      for (const m of [wp.tire, wp.rim, wp.dark]) if (m) m.visible = !off;
    });
  }

  /** Meshes for a part that just came off (the game turns them into debris), then hides them. */
  detachedMeshes(name) {
    if (this.bumpers[name]) return this.bumpers[name];
    if (this.mirrors[name]) return this.mirrors[name];
    if (this.accessories[name]) return this.accessories[name];
    return [];
  }

  /** Does this car model have that detachable part (roof accessories and wings are on some cars only)? */
  hasPart(name) {
    return this.detachedMeshes(name).length > 0;
  }
}
