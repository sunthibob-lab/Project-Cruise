import * as THREE from 'three';
import { GROUP, groups } from '../physics/PhysicsWorld.js';

/**
 * Detached car parts as real rigid bodies: they fly off with the car's velocity
 * plus the impact, tumble, and come to rest on the road. They collide with the
 * world only (cars drive through them instead of being damaged or launched by
 * them), live for a while, and the oldest are recycled.
 */
const MAX = 12;
const LIFE = 25;
const MAX_WHEELS = 6;
const WHEEL_LIFE = 45;
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const AXLE_TO_Y = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);

export class Debris {
  constructor(scene, physics) {
    this.scene = scene;
    this.physics = physics;
    this.items = [];
    this.wheels = [];
    this.onThud = null; // (strength, position) when a loose wheel lands or bounces
  }

  /**
   * A wheel that came off: a real rigid body (a cylinder of the wheel's size and ~20 kg) that keeps the car's
   * velocity at that corner and the wheel's spin, gets knocked away from the impact, then bounces and rolls
   * until it settles. It collides with the world only, so it can't launch a car.
   */
  spawnWheel(visual, i, vehicle, push, strength = 1) {
    const R = this.physics.RAPIER, world = this.physics.world;
    const wp = visual.wheelPivots[i];
    if (!wp.tire.visible) return null;
    wp.spin.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    wp.spin.matrixWorld.decompose(pos, quat, scl);
    // Visual copy (shared geometry and materials; the spin group's mirror for the left side is kept).
    const group = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.copy(wp.spin.scale);
    for (const m of [wp.tire, wp.rim, wp.dark]) {
      const c = new THREE.Mesh(m.geometry, m.material);
      c.castShadow = m.castShadow;
      inner.add(c);
    }
    group.add(inner);
    this.scene.add(group);
    const cfg = vehicle.cfg;
    const radius = cfg.wheelRadius, halfW = (visual.wheelWidths[i] || cfg.wheelWidth) / 2;
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
        .setLinearDamping(0.05)
        .setAngularDamping(0.25)
        .setCcdEnabled(true),
    );
    // Rapier cylinders stand on Y; the wheel's axle is its local X.
    const mass = 20;
    const vol = Math.PI * radius * radius * halfW * 2;
    world.createCollider(
      R.ColliderDesc.roundCylinder(Math.max(0.03, halfW - 0.03), radius - 0.03, 0.03)
        .setRotation({ x: AXLE_TO_Y.x, y: AXLE_TO_Y.y, z: AXLE_TO_Y.z, w: AXLE_TO_Y.w })
        .setDensity(mass / vol)
        .setFriction(0.9)
        .setRestitution(0.25)
        .setCollisionGroups(groups(GROUP.PROP, GROUP.STATIC)),
      body,
    );
    // Velocity of the car at that corner, a knock away from the hit and a little hop.
    const lv = vehicle.body.linvel(), av = vehicle.body.angvel();
    const c = vehicle.body.translation();
    const r = _v.set(pos.x - c.x, pos.y - c.y, pos.z - c.z);
    const vel = new THREE.Vector3(lv.x, lv.y, lv.z).add(new THREE.Vector3(av.x, av.y, av.z).cross(r));
    const side = new THREE.Vector3(i % 2 === 0 ? -1 : 1, 0, 0).applyQuaternion(vehicle.quaternion);
    const k = 1.5 + strength * 3;
    vel.addScaledVector(side, k * 0.8).addScaledVector(push, k * 0.5);
    vel.y += 1.2 + strength * 2;
    body.setLinvel({ x: vel.x, y: vel.y, z: vel.z }, true);
    // Keep the wheel's roll (about its axle) plus a little wobble.
    const axle = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
    const omega = -(vehicle.wheels[i]?.omega || 0) * Math.sign(wp.spin.scale.x || 1);
    body.setAngvel({ x: axle.x * omega + (Math.random() - 0.5) * 3, y: av.y + (Math.random() - 0.5) * 3, z: axle.z * omega + (Math.random() - 0.5) * 3 }, true);
    const it = { mesh: group, body, age: 0, wheel: true, lastVy: vel.y, owner: vehicle, radius, tipSign: Math.random() < 0.5 ? -1 : 1 };
    this.wheels.push(it);
    if (this.wheels.length > MAX_WHEELS) this.remove(this.wheels.shift());
    return it;
  }

  /**
   * meshes: the car's part meshes (world transforms are read, then the meshes are hidden).
   * vel: world velocity of the car; push: extra impulse direction (world, unit).
   */
  spawn(meshes, vel, push, strength = 1) {
    const R = this.physics.RAPIER;
    const world = this.physics.world;
    for (const src of meshes) {
      if (!src.visible) continue;
      src.updateWorldMatrix(true, false);
      const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
      src.matrixWorld.decompose(pos, quat, scl);
      const geo = src.geometry.clone();
      geo.computeBoundingBox();
      const bb = geo.boundingBox;
      const center = bb.getCenter(new THREE.Vector3());
      geo.translate(-center.x, -center.y, -center.z);
      const half = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5).multiply(scl);
      const mesh = new THREE.Mesh(geo, src.material);
      mesh.castShadow = true;
      this.scene.add(mesh);
      pos.add(center.multiply(scl).applyQuaternion(quat));
      src.visible = false;

      const body = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(pos.x, pos.y, pos.z)
          .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
          .setLinearDamping(0.15)
          .setAngularDamping(0.4)
          .setCcdEnabled(true),
      );
      const hx = Math.max(0.02, half.x), hy = Math.max(0.02, half.y), hz = Math.max(0.02, half.z);
      world.createCollider(
        R.ColliderDesc.cuboid(hx, hy, hz)
          .setDensity(180) // light plastic / sheet metal
          .setFriction(0.7)
          .setRestitution(0.25)
          .setCollisionGroups(groups(GROUP.PROP, GROUP.STATIC)),
        body,
      );
      const s = 2 + strength * 3;
      body.setLinvel({ x: vel.x * 0.8 + push.x * s + (Math.random() - 0.5), y: vel.y * 0.5 + 1.5 + Math.random() * 2, z: vel.z * 0.8 + push.z * s + (Math.random() - 0.5) }, true);
      body.setAngvel({ x: (Math.random() - 0.5) * 12, y: (Math.random() - 0.5) * 12, z: (Math.random() - 0.5) * 12 }, true);
      this.items.push({ mesh, body, age: 0 });
      if (this.items.length > MAX) this.remove(this.items.shift());
    }
  }

  remove(it) {
    this.scene.remove(it.mesh);
    if (!it.wheel) it.mesh.geometry.dispose(); // a wheel shares the car's geometry
    this.physics.world.removeRigidBody(it.body);
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = it.body.translation();
      if (it.age > LIFE || t.y < -20) {
        this.remove(it);
        this.items.splice(i, 1);
        continue;
      }
      const r = it.body.rotation();
      it.mesh.position.set(t.x, t.y, t.z);
      it.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
    for (let i = this.wheels.length - 1; i >= 0; i--) {
      const it = this.wheels[i];
      it.age += dt;
      const t = it.body.translation();
      if (it.age > WHEEL_LIFE || t.y < -20) {
        this.remove(it);
        this.wheels.splice(i, 1);
        continue;
      }
      const r = it.body.rotation();
      it.mesh.position.set(t.x, t.y, t.z);
      it.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      // Rolling on the road: tyre rolling resistance and scrub slow it, and as it slows it wobbles and
      // tips onto its side (a loose wheel doesn't roll forever). Forces only, so it stays a physics object.
      const lv = it.body.linvel();
      const speed = Math.hypot(lv.x, lv.z);
      const low = t.y < it.radius * 1.15 + 0.05;
      if (low && it.age > 0.4) {
        const m = it.body.mass();
        const decel = 0.9 + speed * 0.06; // m/s²
        if (speed > 0.05) it.body.applyImpulse({ x: (-lv.x / speed) * decel * m * dt, y: 0, z: (-lv.z / speed) * decel * m * dt }, true);
        const av = it.body.angvel();
        const k = Math.max(0, 1 - 1.2 * dt);
        it.body.setAngvel({ x: av.x * k, y: av.y * k, z: av.z * k }, true);
        // Tip-over torque about the direction of travel, stronger as it slows.
        const tip = it.tipSign * m * 0.35 * Math.max(0.2, 1 - speed / 8) * dt;
        const fx = speed > 0.1 ? lv.x / speed : 1, fz = speed > 0.1 ? lv.z / speed : 0;
        it.body.applyTorqueImpulse({ x: fx * tip, y: 0, z: fz * tip }, true);
      }
      // Stabiliser: landing on its edge at speed can turn spin into a big hop; a tyre doesn't do that, so
      // a bounce off the road is capped (no wheel flying metres into the air).
      if (low && lv.y > 2.5) it.body.setLinvel({ x: lv.x, y: 2.5, z: lv.z }, true);
      // A bounce: falling fast, then not.
      const vy = Math.min(lv.y, low ? 2.5 : lv.y);
      if (it.lastVy < -1.5 && vy > it.lastVy + 1.5 && this.onThud) this.onThud(Math.min(1, -it.lastVy / 8), it.mesh.position);
      it.lastVy = vy;
    }
  }

  /** Remove the wheels that came off this vehicle (it was repaired). */
  clearWheels(owner = null) {
    for (let i = this.wheels.length - 1; i >= 0; i--) {
      if (owner && this.wheels[i].owner !== owner) continue;
      this.remove(this.wheels[i]);
      this.wheels.splice(i, 1);
    }
  }

  get count() {
    return this.items.length + this.wheels.length;
  }

  clear() {
    for (const it of this.items) this.remove(it);
    this.items.length = 0;
    this.clearWheels();
  }
}
