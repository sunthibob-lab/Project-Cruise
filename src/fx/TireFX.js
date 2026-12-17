import * as THREE from 'three';

/**
 * Tire marks and tire smoke for the player's car, driven by the real tire state: a wheel that is
 * past its grip peak (drifting, handbrake lock, wheelspin, braking beyond ABS, cornering over the limit)
 * leaves a dark ribbon on tarmac and throws smoke; on dirt and grass it throws dust instead.
 *
 * The marks live in one ring buffer (a single mesh, one draw call): new segments overwrite the oldest.
 */
const MAX_SEGMENTS = 3200;
const MIN_STEP = 0.22; // m between ribbon points
const LIFT = 0.016; // m above the road (marks are also polygon-offset so they never z-fight)
const HARD = new Set(['asphalt', 'concrete', 'curb', 'default']);
const DUST = { dirt: 0xa68c63, grass: 0x7d8a52 };

export class TireFX {
  constructor(scene, particles) {
    this.particles = particles;
    const n = MAX_SEGMENTS;
    this.pos = new Float32Array(n * 4 * 3);
    this.col = new Float32Array(n * 4 * 4);
    const index = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const v = i * 4;
      index.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], i * 6);
    }
    const g = (this.geo = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide, // the ribbon's winding flips with the direction of travel
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
    this.next = 0; // ring write index
    this.count = 0; // segments written (capped at MAX_SEGMENTS)
    this.tracks = []; // per wheel: last point + edges, or null when the ribbon is broken
    this.smokeAcc = [0, 0, 0, 0];
    this.stats = { segments: 0 };
  }

  clear() {
    this.pos.fill(0);
    this.col.fill(0);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.next = this.count = 0;
    this.tracks.length = 0;
  }

  /** @param vehicle the player's Vehicle (reads wheel contact, sliding and surface) */
  update(dt, vehicle) {
    let dirty = false;
    const wheels = vehicle.wheels;
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      const surf = w.contact ? w.surface?.name : null;
      // A hot tire marks sooner: `heat` keeps a drift's marks going through the gaps in slip.
      const slide = w.contact ? Math.max(w.sliding, w.heat * 0.9) : 0;
      const hard = surf && HARD.has(surf);
      const intensity = THREE.MathUtils.clamp((slide - 0.55) / 1.6, 0, 1);

      if (hard && intensity > 0 && vehicle.speed > 1.2) {
        dirty = this.mark(i, w, intensity, vehicle) || dirty;
        this.smoke(i, w, intensity, dt, vehicle, 0xdcdcdc, 1);
      } else {
        this.tracks[i] = null;
        // Soft ground: a plume of dust whenever the wheel is working hard (slipping or spinning).
        if (surf && DUST[surf] && vehicle.speed > 2 && Math.max(w.sliding, Math.abs(w.slipRatio) * 4) > 0.9) {
          this.smoke(i, w, Math.min(1, w.sliding * 0.5 + 0.2), dt, vehicle, DUST[surf], 0.8);
        }
      }
    }
    if (dirty) {
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.color.needsUpdate = true;
    }
  }

  mark(i, w, intensity, vehicle) {
    const p = w.contactPoint;
    const t = this.tracks[i];
    if (!t) {
      this.tracks[i] = { x: p.x, z: p.z, y: p.y, lx: 0, lz: 0, rx: 0, rz: 0, has: false };
      return false;
    }
    const dx = p.x - t.x, dz = p.z - t.z;
    const d = Math.hypot(dx, dz);
    if (d < MIN_STEP) return false;
    if (d > 4) { // teleport / respawn / big gap: start a new ribbon
      this.tracks[i] = { x: p.x, z: p.z, y: p.y, lx: 0, lz: 0, rx: 0, rz: 0, has: false };
      return false;
    }
    const half = vehicle.cfg.wheelWidth * 0.42;
    const nx = -dz / d, nz = dx / d;
    const lx = p.x + nx * half, lz = p.z + nz * half, rx = p.x - nx * half, rz = p.z - nz * half;
    if (t.has) {
      const s = this.next;
      this.next = (this.next + 1) % MAX_SEGMENTS;
      this.count = Math.min(MAX_SEGMENTS, this.count + 1);
      const y0 = t.y + LIFT, y1 = p.y + LIFT;
      const o = s * 12;
      const P = this.pos;
      P[o] = t.lx; P[o + 1] = y0; P[o + 2] = t.lz;
      P[o + 3] = t.rx; P[o + 4] = y0; P[o + 5] = t.rz;
      P[o + 6] = lx; P[o + 7] = y1; P[o + 8] = lz;
      P[o + 9] = rx; P[o + 10] = y1; P[o + 11] = rz;
      // dark rubber; strongest in the middle of a hard slide, feathered at both ends of the ribbon
      const a1 = 0.12 + 0.5 * intensity;
      const a0 = t.a ?? a1;
      const c = this.col, k = s * 16, g = 0.04;
      c.set([g, g, g, a0, g, g, g, a0, g, g, g, a1, g, g, g, a1], k);
      t.a = a1;
      this.stats.segments++;
    }
    t.x = p.x; t.z = p.z; t.y = p.y; t.lx = lx; t.lz = lz; t.rx = rx; t.rz = rz; t.has = true;
    if (!t.a) t.a = 0.12 + 0.5 * intensity;
    return t.has;
  }

  smoke(i, w, intensity, dt, vehicle, color, kind) {
    const rate = (6 + 34 * intensity) * dt;
    this.smokeAcc[i] += rate;
    while (this.smokeAcc[i] >= 1) {
      this.smokeAcc[i] -= 1;
      const v = vehicle.body.linvel();
      const p = w.contactPoint;
      this.particles.tireSmoke(p, v, intensity, color, kind);
    }
  }
}
