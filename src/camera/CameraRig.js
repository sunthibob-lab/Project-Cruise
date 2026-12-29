import * as THREE from 'three';

const MODES = ['chase', 'near', 'far', 'cockpit', 'hood'];
const MODE_LABELS = { chase: 'Chase', near: 'Close chase', far: 'Far chase', cockpit: 'Cockpit', hood: 'Hood' };

/**
 * Third-person framings, for a 4.4 m, 1.27 m tall coupe (scaled to each car's size):
 * dist   metres behind the car, at rest
 * up     camera height above the roof
 * ahead  how far ahead of the car the camera aims (more road ahead, the car sits lower in the frame)
 * aim    aim height above the roof
 * The default chase sits high and well back, looking down the road past the car.
 */
const CHASE = {
  chase: { dist: 7.2, up: 1.9, ahead: 2.0, aim: -0.2, speedDist: 0.026 },
  near: { dist: 5.4, up: 1.085, ahead: 0, aim: 0.435, speedDist: 0.022 },
  far: { dist: 9.2, up: 2.9, ahead: 4.5, aim: -0.1, speedDist: 0.03 },
};
/** Camera distance setting range (a multiplier on the framing above). */
export const CAMERA_DISTANCE = { min: 0.7, max: 1.6 };

const damp = (k, dt) => 1 - Math.exp(-k * dt);

/**
 * Third person chase cameras + first person cockpit/hood cameras.
 * Everything is framerate independent (exponential smoothing).
 */
export class CameraRig {
  constructor(camera, physics) {
    this.camera = camera;
    this.physics = physics;
    this.modeIndex = 0;
    this.baseFov = 68;
    this.lookBack = false;

    this.pos = new THREE.Vector3();
    this.heading = 0;
    this.height = 2;
    this.fov = this.baseFov;
    this.headOffset = new THREE.Vector3();
    // Smoothed driving state the chase camera reacts to (all framerate independent).
    this.longG = 0; // + = accelerating
    this.latG = 0; // + = accelerating to the right
    this.slideLead = 0;
    this.shakeT = 0;
    this.shakeEnabled = true; // settings: screen shake
    // Free look (mouse drag / right stick): offsets from the follow direction that drift back to centre.
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.orbitIdle = 0;
    this.initialized = false;
    this.ray = null;
    this.distanceScale = 1; // settings: camera distance (mouse wheel / [ ] change it while driving)
    this.clip = Infinity; // smoothed distance the camera may sit from the car before it would enter a wall

    this._carPos = new THREE.Vector3();
    this._carQuat = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._target = new THREE.Vector3();
  }

  get mode() {
    return MODES[this.modeIndex];
  }
  get label() {
    return MODE_LABELS[this.mode];
  }
  next() {
    this.modeIndex = (this.modeIndex + 1) % MODES.length;
    this.initialized = false;
  }
  setMode(m) {
    const i = MODES.indexOf(m);
    if (i >= 0) this.modeIndex = i;
    this.initialized = false;
  }
  get isFirstPerson() {
    return this.mode === 'cockpit' || this.mode === 'hood';
  }

  /** Crash shake, 0..1 severity. Adds up across hits and decays. */
  addShake(severity) {
    if (!this.shakeEnabled) return;
    this.trauma = Math.min(1, (this.trauma || 0) + severity);
  }

  /** Free-look input this frame: dx, dy in "stick units" (already scaled by camera sensitivity). */
  look(dx, dy) {
    if (!dx && !dy) return;
    this.orbitYaw = THREE.MathUtils.clamp(this.orbitYaw - dx, -Math.PI * 0.95, Math.PI * 0.95);
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy, -0.25, 0.6);
    this.orbitIdle = 0;
  }

  /** Free look eases back behind the car once the player stops looking around. */
  relaxLook(dt, speed) {
    this.orbitIdle += dt;
    if (this.orbitIdle < 1.2) return;
    const k = damp(1.5 + Math.min(speed, 30) * 0.12, dt);
    this.orbitYaw -= this.orbitYaw * k;
    this.orbitPitch -= this.orbitPitch * k;
  }

  update(dt, vehicle, visual) {
    const carPos = this._carPos.copy(visual.group.position);
    const carQuat = this._carQuat.copy(visual.group.quaternion);
    const speed = vehicle.speed;
    const a = vehicle.localAccel;
    this.longG += ((-a.z / 9.81) - this.longG) * damp(2.6, dt);
    this.latG += ((a.x / 9.81) - this.latG) * damp(2.2, dt);

    const fwd = this._v.set(0, 0, -1).applyQuaternion(carQuat);
    const carYaw = Math.atan2(-fwd.x, -fwd.z);

    if (this.isFirstPerson) this.updateFirstPerson(dt, vehicle, visual, carPos, carQuat, speed);
    else this.updateChase(dt, vehicle, visual, carPos, carYaw, speed);

    // Crash shake (all camera modes): trauma^2 so small hits stay subtle.
    // Bent wheels add a faint continuous judder that grows with speed.
    const tr = this.trauma || 0;
    this.relaxLook(dt, speed);
    const judder = this.shakeEnabled ? (this.vibration || 0) * Math.min(1, speed / 20) : 0;
    if (tr > 0.001 || judder > 0.001) {
      const k = tr * tr;
      const amp = (this.isFirstPerson ? 0.05 : 0.22) * k + judder * 0.012;
      const t = (this.shakeClock = (this.shakeClock || 0) + dt);
      const n = (f, o) => Math.sin(t * f + o) * 0.6 + Math.sin(t * f * 2.3 + o * 1.7) * 0.4;
      this.camera.position.x += n(37, 0) * amp;
      this.camera.position.y += n(41, 2) * amp;
      this.camera.position.z += n(31, 4) * amp * 0.6;
      this.camera.rotateZ(n(29, 6) * (0.05 * k + judder * 0.002));
      this.trauma = Math.max(0, tr - dt * 1.4);
    }

    // Nitro widens the view a little (the sense of speed), smoothly.
    const boost = vehicle.nitro ? vehicle.nitro.level : 0;
    // Speed-sensitive field of view: a smooth saturating curve (no sudden steps) that opens up to ~+15 deg
    // and eases in slower than it eases out, so the sense of speed builds with the car.
    const targetFov = this.baseFov + 15 * (1 - Math.exp(-speed / 32)) + (this.isFirstPerson ? 4 : 0) + boost * 7 + Math.max(0, this.longG) * 1.5;
    this.fov += (targetFov - this.fov) * damp(targetFov > this.fov ? 1.8 : 3, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  updateChase(dt, vehicle, visual, carPos, carYaw, speed) {
    // Look a little into the direction of travel when sliding.
    let targetHeading = carYaw;
    if (speed > 4 && vehicle.forwardSpeed > 0) {
      const v = vehicle.body.linvel();
      const velYaw = Math.atan2(-v.x, -v.z);
      let d = velYaw - carYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      // The camera looks partly along the real direction of travel: a little in normal cornering, more
      // in a slide so the car stays in view and the drift angle is easy to read.
      const lead = 0.4 + 0.25 * Math.min(1, Math.abs(d) / 0.5);
      targetHeading = carYaw + d * lead;
    }
    if (vehicle.forwardSpeed < -3) targetHeading = carYaw; // reversing: stay behind
    if (this.lookBack) targetHeading += Math.PI;

    // Frame the car by its size: tuned for a 4.4 m, 1.27 m tall coupe.
    const F = CHASE[this.mode] || CHASE.chase;
    const dims = visual.dims || { length: 4.38, roofY: 0.665, groundY: -0.6 };
    const roofH = dims.roofY - dims.groundY;
    const sizeK = dims.length - 4.38;
    const zoom = THREE.MathUtils.clamp(this.distanceScale || 1, CAMERA_DISTANCE.min, CAMERA_DISTANCE.max);
    // Momentum: accelerating pulls the camera back and a little up, braking lets it swing forward and
    // settle lower (like the real car's nose dipping), within a small, bounded range.
    const gLong = THREE.MathUtils.clamp(this.longG, -1.3, 1);
    const dist = (F.dist + sizeK * 0.9 + (roofH - 1.27) * 0.6) * zoom + Math.min(speed, 60) * F.speedDist
      + THREE.MathUtils.clamp(gLong * 0.55, -0.6, 0.45);
    // Height grows with the zoom a little less than the distance, so zooming out also looks down more.
    const h = dims.groundY + roofH + F.up * (0.55 + 0.45 * zoom) + sizeK * 0.1 + Math.min(speed, 60) * 0.004
      - THREE.MathUtils.clamp(gLong * 0.07, -0.05, 0.09);
    const aimH = dims.groundY + roofH + F.aim;

    if (!this.initialized) {
      this.heading = targetHeading;
      this.height = carPos.y + h;
      this.clip = Infinity;
      this.initialized = true;
    }
    let dh = targetHeading - this.heading;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    // Faster follow at speed so the camera doesn't fall behind in sweepers.
    this.heading += dh * damp(this.lookBack ? 30 : 3.2 + speed * 0.04, dt);
    this.height += (carPos.y + h - this.height) * damp(5, dt);

    // Cornering: the camera drifts slightly to the outside of the turn, so the car leans into view.
    const side = THREE.MathUtils.clamp(-this.latG * 0.45, -0.5, 0.5);
    const hd = this.heading + this.orbitYaw;
    const pitchLift = Math.sin(this.orbitPitch) * dist;
    const flat = Math.cos(this.orbitPitch);
    const sx = Math.sin(hd), cz = Math.cos(hd);
    const desired = this._target.set(
      carPos.x + sx * dist * flat + cz * side,
      this.height + pitchLift,
      carPos.z + cz * dist * flat - sx * side,
    );
    // Keep the camera out of buildings: a ray from just above the car's roof towards the camera. The
    // allowed distance shrinks at once when something is in the way and grows back smoothly, so the
    // camera never pops through a wall and doesn't jump back out when the obstacle clears.
    const origin = this._v.set(carPos.x, carPos.y + dims.groundY + roofH + 0.25, carPos.z);
    const R = this.physics.RAPIER;
    const dir = this._dir || (this._dir = new THREE.Vector3());
    dir.subVectors(desired, origin);
    const len = dir.length();
    dir.divideScalar(len);
    if (!this.ray) this.ray = new R.Ray(origin, dir);
    this.ray.origin = { x: origin.x, y: origin.y, z: origin.z };
    this.ray.dir = { x: dir.x, y: dir.y, z: dir.z };
    const hit = this.physics.world.castRay(this.ray, len + 0.4, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
    const free = hit ? Math.max(1.2, hit.timeOfImpact - 0.4) : Infinity;
    if (free < this.clip) this.clip = free;
    else this.clip = Math.min(free, (Number.isFinite(this.clip) ? this.clip : len) + (len + 1) * damp(2.5, dt));
    if (this.clip < len) desired.copy(origin).addScaledVector(dir, this.clip);

    // Aim point: on the car, or a little ahead of it along the camera's heading (more road in view).
    const ahead = F.ahead * (0.8 + 0.2 * zoom) + Math.min(speed, 40) * 0.03 * (F.ahead > 0 ? 1 : 0);
    const look = origin.set(carPos.x - sx * ahead, carPos.y + aimH, carPos.z - cz * ahead);

    this.camera.position.copy(desired);
    // Subtle high-speed shake, a touch more under nitro.
    // Smooth (not random) low-amplitude rumble: it grows gently with speed and is stronger under nitro.
    const boostShake = vehicle.nitro ? vehicle.nitro.level * 0.01 : 0;
    if (this.shakeEnabled && (speed > 28 || boostShake > 0)) {
      const s = Math.max(0, speed - 28) * 0.00012 + boostShake;
      this.shakeT += dt;
      this.camera.position.x += Math.sin(this.shakeT * 23) * s;
      this.camera.position.y += Math.sin(this.shakeT * 31 + 1.3) * s;
    }
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(look.x, look.y, look.z);
  }

  updateFirstPerson(dt, vehicle, visual, carPos, carQuat, speed) {
    const eye = this.mode === 'cockpit' ? visual.driverEye : visual.hoodEye || this._target.set(0, 0.42, -0.6);
    // Head reacts to g-forces (spring-like lag), body motion comes from the real chassis.
    const a = vehicle.localAccel;
    const targetOffset = new THREE.Vector3(
      THREE.MathUtils.clamp(-a.x * 0.006, -0.06, 0.06),
      THREE.MathUtils.clamp(-a.y * 0.002, -0.03, 0.03),
      THREE.MathUtils.clamp(-a.z * 0.005, -0.05, 0.05),
    );
    this.headOffset.lerp(targetOffset, damp(6, dt));

    const localPos = this._v.copy(eye).add(this.headOffset);
    this.camera.position.copy(localPos.applyQuaternion(carQuat).add(carPos));

    // Look slightly into corners, following the steering.
    const lookYaw = (this.lookBack ? Math.PI : 0) + vehicle.steerAngle * 0.35 + THREE.MathUtils.clamp(this.orbitYaw, -1.9, 1.9);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), lookYaw);
    const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.05 - this.orbitPitch * 0.5);
    this.camera.quaternion.copy(carQuat).multiply(q).multiply(pitch);
  }
}
