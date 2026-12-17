// Headless driving rig: a flat test world with surfaces and obstacles, a stepping helper and
// measurement helpers shared by the handling lab and its regression test.
import * as THREE from 'three';
import { PhysicsWorld, SURFACES } from '../../src/physics/PhysicsWorld.js';
import { Vehicle } from '../../src/vehicle/Vehicle.js';
import { restHeight } from '../../src/vehicle/Cars.js';

export const KMH = 1 / 3.6;
export const deg = (r) => (r * 180) / Math.PI;

/**
 * Test world, all strips 400 m wide and very long along -Z.
 *   x =     0   asphalt        x = 1000  grass      x = 2000  dirt
 *   x = 3000   wet-ish low-grip (ice-like 0.35) strip is NOT used: surfaces come from the game.
 */
export async function makeWorld(extra) {
  const physics = await PhysicsWorld.create();
  const S = (x, s) => physics.addStaticBox(x, -0.5, -6000, 400, 0.5, 7000, s);
  S(0, SURFACES.asphalt); S(500, SURFACES.asphalt); S(1000, SURFACES.grass); S(2000, SURFACES.dirt); S(3000, SURFACES.concrete);
  // Rough-road strip at x = 500: a 7 cm speed hump at z = -150, a 3 cm washboard (24 ridges) from z = -300,
  // a 12 cm kerb-height step ramp at z = -500 and a pothole-like 6 cm drop at z = -600 (slab sits 6 cm lower for 8 m).
  const R = physics.RAPIER;
  const prism = (cx, cz, base, top, h, halfW) => {
    const pts = [];
    for (const sx of [-1, 1]) {
      pts.push(sx * halfW, 0, cz + base / 2, sx * halfW, 0, cz - base / 2, sx * halfW, h, cz + top / 2, sx * halfW, h, cz - top / 2);
    }
    const d = R.ColliderDesc.convexHull(new Float32Array(pts.map((v, i) => (i % 3 === 0 ? v + cx : v)))).setFriction(0.8);
    const col = physics.world.createCollider(d, physics.staticBody);
    physics.setSurface(col, SURFACES.asphalt);
  };
  prism(500, -150, 4.0, 1.2, 0.07, 4);
  for (let i = 0; i < 24; i++) prism(500, -300 - i * 1.6, 0.7, 0.25, 0.03, 4);
  prism(500, -500, 1.2, 0.4, 0.12, 4); // short steep step
  extra?.(physics);
  return physics;
}

export class Rig {
  constructor(physics, cfg, { x = 0, z = 0, yaw = 0 } = {}) {
    this.physics = physics;
    this.cfg = cfg;
    this.dt = physics.dt;
    this.h0 = restHeight(cfg);
    this.car = new Vehicle(physics, cfg, new THREE.Vector3(x, this.h0 + 0.1, z), yaw);
    this.x0 = x;
    this.t = 0;
    this.settle();
  }
  get car_() { return this.car; }
  input(o) { Object.assign(this.car.input, { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: false }, o); }
  /** Advance n fixed steps; fn(i) is called before each. */
  step(n, fn) {
    const { car, physics, dt } = this;
    for (let i = 0; i < n; i++) {
      fn?.(i);
      car.step(dt); physics.step(); car.postStep();
      this.t += dt;
      const p = car.position;
      if (!Number.isFinite(p.x + p.y + p.z)) throw new Error(`${this.cfg.id}: NaN in vehicle state`);
    }
  }
  secs(s, fn) { this.step(Math.round(s / this.dt), fn); }
  settle() { this.input({}); this.secs(1.5); }
  reset(x = this.x0, z = 0, yaw = 0) {
    this.car.reset(new THREE.Vector3(x, this.h0 + 0.1, z), yaw);
    this.car.nitro.refill();
    this.input({}); this.settle();
  }
  /** Get up to a speed in a straight line (fast, using the throttle + brake). */
  cruise(kmh, maxS = 60) {
    const c = this.car;
    this.secs(maxS, () => {
      const e = kmh - c.kmh;
      this.input({ throttle: e > 0 ? Math.min(1, e * 0.2) : 0, brake: e < -1 ? Math.min(0.6, -e * 0.05) : 0 });
    });
  }
  /** Reach a speed and keep it for `s` seconds with gentle throttle control. */
  holdSpeed(kmh) {
    const c = this.car;
    return () => {
      const e = kmh - c.kmh;
      return { throttle: Math.max(0, Math.min(1, 0.25 + e * 0.12)), brake: e < -3 ? 0.2 : 0 };
    };
  }
  /** Directly spawn the car moving at `kmh` along its heading (used to start corner tests cleanly). */
  launch(kmh, x = this.x0, yaw = 0) {
    this.reset(x, 0, yaw);
    const v = kmh * KMH;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.car.quaternion).multiplyScalar(v);
    this.car.body.setLinvel({ x: f.x, y: 0, z: f.z }, true);
    for (const w of this.car.wheels) w.omega = v / w.radius;
    // pick an appropriate gear so the engine is in its range
    const d = this.car.drivetrain;
    const rpmPerGear = (g) => (v / this.cfg.wheelRadius) * this.cfg.gearRatios[g - 1] * this.cfg.finalDrive * 60 / (2 * Math.PI);
    let g = 1;
    while (g < this.cfg.gearRatios.length && rpmPerGear(g) > this.cfg.autoUpshiftRpm * 0.82) g++;
    d.gear = d.targetGear = g;
    this.secs(0.6, () => this.input(this.holdSpeed(kmh)()));
  }
  // ---- measurements ----
  pitch() { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.car.quaternion); return Math.asin(f.y); } // nose up +
  roll() { const r = new THREE.Vector3(1, 0, 0).applyQuaternion(this.car.quaternion); return Math.asin(r.y); } // right side up +
  yawRate() { return this.car.body.angvel().y; }
  upY() { return new THREE.Vector3(0, 1, 0).applyQuaternion(this.car.quaternion).y; }
  latG() { return this.car.localAccel.x / 9.81; }
  longG() { return -this.car.localAccel.z / 9.81; }
}
