import * as THREE from 'three';
import { SURF, FACADE, worldMaterial, markingMaterial } from '../gfx/WorldMaterial.js';
import { MeshBuilder } from './MeshBuilder.js';
import { SURFACES } from '../physics/PhysicsWorld.js';
import { EDGE, PAD_DEPTH, PAD_LENGTH } from './Places.js';

const col = (hex) => new THREE.Color(hex);
const PAD_TOP = 0.02; // forecourt surface, 2 cm above the grass so its surface always wins the wheel ray

/**
 * Builds the service places (see Places.js): a paved forecourt off the ring road with the buildings,
 * fittings and markings for each kind, plus static colliders for everything solid. Also defines each
 * place's interaction zones (where the car has to stop), in world space.
 *
 * Each place is laid out in its own frame: u runs along the road (-22..22), v away from the road edge
 * (0 at the edge, 34 at the back). Everything stays axis-aligned in the world.
 */
export class Services {
  constructor(scene, physics, places) {
    this.scene = scene;
    this.physics = physics;
    this.places = places;
    this.b = { plain: new MeshBuilder(), pad: new MeshBuilder(), mark: new MeshBuilder(), glass: new MeshBuilder() };
    this.brushes = []; // car wash brushes (spin while washing)
    for (const p of places) this.build(p);
    this.buildMeshes();
  }

  // ---- local frame helpers ----
  W(p, u, v) {
    return {
      x: p.normal.x * (EDGE + v) + (p.normal.x === 0 ? p.at : 0) + p.tangent.x * u,
      z: p.normal.z * (EDGE + v) + (p.normal.z === 0 ? p.at : 0) + p.tangent.z * u,
    };
  }

  /** World size of a local box. */
  S(p, su, sv) {
    return { sx: Math.abs(p.tangent.x) * su + Math.abs(p.normal.x) * sv, sz: Math.abs(p.tangent.z) * su + Math.abs(p.normal.z) * sv };
  }

  /** Box in local coordinates (centre u, v; size su along the road, sv away from it). */
  box(p, builder, u, v, y, su, sv, sy, color, solid = true, opts = {}) {
    const c = this.W(p, u, v);
    const s = this.S(p, su, sv);
    builder.box(c.x, y, c.z, s.sx, sy, s.sz, col(color), { surf: SURF.paint, ...opts });
    if (solid) this.physics.addStaticBox(c.x, y, c.z, s.sx / 2, sy / 2, s.sz / 2, SURFACES.concrete);
  }

  /** Flat marking in local coordinates. */
  mark(p, u, v, su, sv, color, y = PAD_TOP + 0.008) {
    const c = this.W(p, u, v);
    const s = this.S(p, su, sv);
    this.b.mark.flat(c.x, y, c.z, s.sx, s.sz, col(color));
  }

  /** Interaction zone, in local coordinates; stored as a world rectangle. */
  zone(p, kind, u, v, hu, hv, extra = {}) {
    const c = this.W(p, u, v);
    const s = this.S(p, hu * 2, hv * 2);
    const z = { kind, place: p, x: c.x, z: c.z, hx: s.sx / 2, hz: s.sz / 2, ...extra };
    (p.zones ||= []).push(z);
    return z;
  }

  build(p) {
    // Forecourt: collider (asphalt, top 2 cm above the grass) and a slightly lighter paved surface.
    const c = this.W(p, 0, PAD_DEPTH / 2);
    const s = this.S(p, PAD_LENGTH, PAD_DEPTH);
    this.physics.addStaticBox(c.x, PAD_TOP - 0.5, c.z, s.sx / 2, 0.5, s.sz / 2, SURFACES.asphalt);
    this.b.pad.box(c.x, PAD_TOP / 2, c.z, s.sx, PAD_TOP, s.sz, col(0x74777c), { uvScale: [0.25, 0.25] });
    // Kerb lines along the sides of the driveway.
    this.mark(p, -PAD_LENGTH / 2 + 0.3, PAD_DEPTH / 2, 0.25, PAD_DEPTH, 0xf2f2f2);
    this.mark(p, PAD_LENGTH / 2 - 0.3, PAD_DEPTH / 2, 0.25, PAD_DEPTH, 0xf2f2f2);
    // Low wall around the back and sides (so you can't drive out across the grass by accident).
    this.box(p, this.b.plain, 0, PAD_DEPTH - 0.3, 0.45, PAD_LENGTH, 0.6, 0.9, 0xb9bcc2, true, { surf: SURF.concrete });
    this.box(p, this.b.plain, -PAD_LENGTH / 2 + 0.3, PAD_DEPTH / 2 + 9, 0.45, 0.6, PAD_DEPTH - 18, 0.9, 0xb9bcc2, true, { surf: SURF.concrete });
    this.box(p, this.b.plain, PAD_LENGTH / 2 - 0.3, PAD_DEPTH / 2 + 9, 0.45, 0.6, PAD_DEPTH - 18, 0.9, 0xb9bcc2, true, { surf: SURF.concrete });
    this[p.kind](p);
    this.sign(p);
  }

  fuel(p) {
    const B = this.b.plain;
    // Canopy on four pillars, with a coloured fascia.
    for (const [u, v] of [[-12, 10], [12, 10], [-12, 22], [12, 22]]) this.box(p, B, u, v, 2.6, 0.5, 0.5, 5.2, 0xd8dadf);
    this.box(p, B, 0, 16, 5.45, 28, 15, 0.5, 0xf4f5f7, false, { bottom: true });
    this.box(p, B, 0, 16, 5.9, 28.4, 15.4, 0.45, 0xff8a1f, false);
    // Two pump islands, lanes on either side of each.
    for (const u of [-4.5, 4.5]) {
      this.box(p, B, u, 16, PAD_TOP + 0.12, 1.4, 6, 0.24, 0xc9ccd2);
      for (const v of [14.3, 17.7]) {
        this.box(p, B, u, v, 1.0, 0.7, 0.9, 1.7, 0x2a2e36);
        this.box(p, B, u, v, 1.45, 0.74, 0.94, 0.5, 0xffb03d, false);
      }
    }
    for (const u of [-8.5, 0, 8.5]) this.zone(p, 'fuel', u, 16, 2.6, 5.5);
    // Kiosk at the back.
    this.box(p, B, -6, 30.5, 1.8, 16, 5, 3.6, 0xeceef1, true, { surf: SURF.plaster });
    this.box(p, this.b.glass, -6, 27.95, 1.6, 12, 0.1, 2.2, 0x3a5a7a, false, { surf: SURF.paint + FACADE.shop, cell: [2, 2.2] });
    this.box(p, B, -6, 30.5, 3.8, 16.6, 5.6, 0.4, 0xff8a1f, false);
    // Entry arrows.
    for (const u of [-8.5, 8.5]) this.mark(p, u, 4, 0.5, 3, 0xffffff);
  }

  repair(p) {
    const B = this.b.plain;
    const wall = 0x6f7a8c, trim = 0x4f8dff;
    // Workshop: open door facing the road, walls and roof.
    this.box(p, B, 0, 33.4, 3, 30, 0.8, 6, wall, true, { surf: SURF.corrugated });
    this.box(p, B, -14.6, 27.5, 3, 0.8, 12, 6, wall, true, { surf: SURF.corrugated });
    this.box(p, B, 14.6, 27.5, 3, 0.8, 12, 6, wall, true, { surf: SURF.corrugated });
    this.box(p, B, -10.5, 21.9, 3, 8.2, 0.8, 6, wall, true, { surf: SURF.corrugated });
    this.box(p, B, 10.5, 21.9, 3, 8.2, 0.8, 6, wall, true, { surf: SURF.corrugated });
    this.box(p, B, 0, 21.9, 5.25, 12.8, 0.8, 1.5, trim); // door header
    this.box(p, B, 0, 27.5, 6.25, 30.4, 12.6, 0.5, 0x3d4656, false, { bottom: true, surf: SURF.roofing });
    // Service bay: yellow and black edge lines into the workshop, a lift plate inside.
    this.mark(p, -3.4, 18, 0.35, 16, 0xf2c418);
    this.mark(p, 3.4, 18, 0.35, 16, 0xf2c418);
    this.mark(p, 0, 26, 5, 6, 0x3a3d44);
    this.zone(p, 'repair', 0, 19, 3, 7);
    // Tyre stack and a tool chest.
    for (let k = 0; k < 4; k++) this.box(p, B, -12.5, 30, 0.3 + k * 0.34, 1.0, 1.0, 0.32, 0x1b1d22, k === 0);
    this.box(p, B, 12.4, 30, 0.6, 1.2, 0.7, 1.2, 0xd4181c);
  }

  wash(p) {
    const B = this.b.plain;
    // Drive-through tunnel along v.
    this.box(p, B, -3.7, 16, 2.1, 0.5, 16, 4.2, 0xdfe7ee);
    this.box(p, B, 3.7, 16, 2.1, 0.5, 16, 4.2, 0xdfe7ee);
    this.box(p, B, 0, 16, 4.45, 8, 16.4, 0.5, 0x3fd6e0, false, { bottom: true });
    this.mark(p, 0, 16, 5.6, 16, 0x5b6f80);
    for (const v of [5, 27]) this.mark(p, 0, v, 0.5, 3, 0xffffff);
    this.zone(p, 'wash', 0, 16, 2.4, 5);
    // Brushes: vertical pairs and one horizontal roller (visual only).
    const brushMat = new THREE.MeshStandardMaterial({ color: 0x3f7bd6, roughness: 0.9 });
    const coreMat = new THREE.MeshStandardMaterial({ color: 0xcfd6dd, roughness: 0.5 });
    const g = new THREE.Group();
    for (const [u, v] of [[-2.85, 13], [2.85, 13], [-2.85, 19], [2.85, 19]]) {
      const c = this.W(p, u, v);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 3.2, 10), brushMat);
      m.position.set(c.x, 1.9, c.z);
      g.add(m);
      this.brushes.push({ mesh: m, axis: 'y' });
    }
    const c = this.W(p, 0, 16);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 6.8, 10).rotateZ(Math.PI / 2), brushMat);
    if (p.normal.x) top.rotation.y = Math.PI / 2;
    top.position.set(c.x, 3.6, c.z);
    g.add(top);
    this.brushes.push({ mesh: top, axis: 'x' });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 6.8), coreMat);
    if (!p.normal.x) bar.rotation.y = Math.PI / 2;
    bar.position.set(c.x, 4.05, c.z);
    g.add(bar);
    this.scene.add(g);
  }

  parking(p) {
    // Eight bays, nose in, away from the road.
    const n = 8, w = 3.2, depth = 6, v0 = 20;
    for (let k = 0; k <= n; k++) this.mark(p, -(n * w) / 2 + k * w, v0 + depth / 2, 0.15, depth, 0xffffff);
    this.mark(p, 0, v0 + depth, n * w, 0.15, 0xffffff);
    for (let k = 0; k < n; k++) {
      const u = -(n * w) / 2 + w * (k + 0.5);
      this.zone(p, 'parking', u, v0 + depth / 2, w / 2, depth / 2, { bay: k + 1, u, v: v0 + depth / 2 });
      // Wheel stop.
      this.box(p, this.b.plain, u, v0 + depth + 0.5, 0.08, 1.8, 0.25, 0.16, 0xf2c418, false);
    }
    this.mark(p, 0, 10, 12, 0.3, 0xffffff);
    this.box(p, this.b.plain, 0, 31, 0.6, 34, 3, 1.2, 0x7cbf5a, true, { surf: SURF.grass }); // planter at the back
  }

  garage(p) {
    const B = this.b.plain;
    this.box(p, B, 0, 26, 3.2, 24, 15, 6.4, 0x5b4a7a, true, { surf: SURF.brick });
    this.box(p, B, 0, 26, 6.6, 24.6, 15.6, 0.4, 0x3b2f52, false);
    this.box(p, B, 0, 18.45, 2.3, 9, 0.1, 4.2, 0xc77dff, false, { surf: SURF.paint + FACADE.roller }); // door
    for (let k = 0; k < 6; k++) this.box(p, B, 0, 18.38, 0.6 + k * 0.7, 9, 0.04, 0.06, 0x9a5fd0, false);
    this.mark(p, 0, 12.5, 7, 9, 0x6c4a9a);
    this.mark(p, -3.5, 12.5, 0.25, 9, 0xc77dff);
    this.mark(p, 3.5, 12.5, 0.25, 9, 0xc77dff);
    this.zone(p, 'garage', 0, 12.5, 3.5, 4.5);
  }

  /** Roadside sign: pole and a board with the place's letter and name. */
  sign(p) {
    const B = this.b.plain;
    this.box(p, B, -PAD_LENGTH / 2 + 2, 2.5, 2.6, 0.25, 0.25, 5.2, 0x9aa0a8);
    const tex = signTexture(p);
    if (!tex) return;
    const c = this.W(p, -PAD_LENGTH / 2 + 2, 2.5);
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.3), new THREE.MeshStandardMaterial({ color: 0x2a2e36 }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.3), mat);
    m.position.set(c.x, 5.6, c.z);
    // Text faces the road (toward the city).
    m.rotation.y = Math.atan2(-p.normal.x, -p.normal.z);
    back.position.copy(m.position);
    back.rotation.y = m.rotation.y + Math.PI;
    this.scene.add(m, back);
  }

  buildMeshes() {
    const mk = (builder, mat, shadow = true) => {
      const mesh = new THREE.Mesh(builder.build(), mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    mk(this.b.plain, worldMaterial());
    mk(this.b.pad, worldMaterial({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), false);
    mk(this.b.mark, markingMaterial({ polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), false);
    mk(this.b.glass, worldMaterial(), false);
  }

  /** Spin the wash brushes (rate 0..1). */
  spinBrushes(dt, rate) {
    if (!rate) return;
    for (const b of this.brushes) {
      if (b.axis === 'y') b.mesh.rotation.y += dt * 9 * rate;
      else b.mesh.rotateX(dt * 7 * rate); // the roller's long axis (geometry rotated onto x)
    }
  }

  /** The zone the car's centre is in, if any. */
  zoneAt(x, z) {
    for (const p of this.places) {
      for (const zn of p.zones || []) if (Math.abs(x - zn.x) < zn.hx && Math.abs(z - zn.z) < zn.hz) return zn;
    }
    return null;
  }
}

function signTexture(p) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#0c1018';
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = p.color;
  g.fillRect(0, 0, 256, 10);
  g.beginPath();
  g.arc(52, 68, 34, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#06121a';
  g.font = 'bold 44px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(p.letter, 52, 70);
  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  const words = p.name.split(' ');
  const l1 = words.slice(0, Math.ceil(words.length / 2)).join(' ');
  const l2 = words.slice(Math.ceil(words.length / 2)).join(' ');
  g.font = 'bold 26px sans-serif';
  g.fillText(l1, 98, l2 ? 52 : 68);
  if (l2) g.fillText(l2, 98, 86);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
