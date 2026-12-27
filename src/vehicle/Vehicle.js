import * as THREE from 'three';
import { TireModel } from './TireModel.js';
import { HANDLING, presetTire } from './Handling.js';
import { Drivetrain } from './Drivetrain.js';
import { Nitro } from './Nitro.js';
import { VehicleDamage } from './Damage.js';
import { GROUP, groups } from '../physics/PhysicsWorld.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qSteer = new THREE.Quaternion();
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const DEFAULT_RAY_OFFSETS = [0, 0.6, -0.6];
// Suspension rays see the ground and other cars, never loose debris.
const RAY_GROUPS = groups(GROUP.VEHICLE, GROUP.STATIC | GROUP.VEHICLE);

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const moveToward = (x, target, maxDelta) =>
  x + clamp(target - x, -maxDelta, maxDelta);

/**
 * Physically simulated car built on a Rapier rigid body.
 *
 * Every fixed step, each of the four wheels:
 *  1. shape-casts a wheel-sized cylinder down its suspension axis,
 *  2. computes spring/damper/anti-roll force -> tire normal load,
 *  3. solves the wheel's spin with a semi-implicit integrator against
 *     drive/brake torque and the combined-slip tire force,
 *  4. applies suspension + tire forces as impulses at the contact patch.
 * Weight transfer, body roll/pitch, understeer/oversteer, wheelspin and
 * drifting all emerge from this; nothing is animated or faked.
 */
export class Vehicle {
  constructor(physics, cfg, position = new THREE.Vector3(), yaw = 0, { liteDamage = false, showDamage = !liteDamage } = {}) {
    this.physics = physics;
    this.cfg = cfg;
    const R = physics.RAPIER;
    this.R = R;

    // ---- Rigid body ----
    const rot = new THREE.Quaternion().setFromAxisAngle(AXIS_Y, yaw);
    const bodyDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setRotation({ x: rot.x, y: rot.y, z: rot.z, w: rot.w })
      .setCcdEnabled(true)
      .setLinearDamping(0.0)
      .setAngularDamping(0.05)
      .setCanSleep(false);
    this.body = physics.world.createRigidBody(bodyDesc);

    const [hx, hy, hz] = cfg.chassisHalfExtents;
    const [ox, oy, oz] = cfg.chassisOffset;
    const m = cfg.mass;
    const w = 2 * hx, h = 2 * hy, d = 2 * hz;
    const inertia = {
      x: (m / 12) * (h * h + d * d) * cfg.inertiaScale[0],
      y: (m / 12) * (w * w + d * d) * cfg.inertiaScale[1],
      z: (m / 12) * (w * w + h * h) * cfg.inertiaScale[2],
    };
    const com = cfg.centerOfMass;
    const colDesc = R.ColliderDesc.roundCuboid(hx - 0.08, hy - 0.08, hz - 0.08, 0.08)
      .setTranslation(ox, oy, oz)
      // Mass properties are given in the collider frame; shift the CoM back into body space.
      .setMassProperties(m, { x: com[0] - ox, y: com[1] - oy, z: com[2] - oz }, inertia, { x: 0, y: 0, z: 0, w: 1 })
      .setFriction(0.35)
      .setRestitution(0.1)
      .setCollisionGroups(groups(GROUP.VEHICLE, 0xffff))
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(8000);
    this.collider = physics.world.createCollider(colDesc, this.body);

    // Front and rear tires are separate models so each axle can have its own peak slip angle and
    // how much grip is left once it lets go (cfg.rearTire overrides cfg.tire for the rear axle).
    // The handling preset (see Handling.js) scales the tyre shape and the driver aids; setHandling() rebuilds them.
    this.hp = HANDLING.base;
    this.handlingId = 'base';
    this.tireF = new TireModel(cfg.tire);
    this.tireR = new TireModel({ ...cfg.tire, ...(cfg.rearTire || {}) });
    this.tire = this.tireF;
    this.drivetrain = new Drivetrain(cfg);
    this.nitro = new Nitro(cfg.boost);
    this.fuel = null; // a Fuel tank is attached to the player's car only (see Game)

    // Static load per wheel for load sensitivity reference.
    const nominalLoad = (m * 9.81) / 4;
    this.wheels = cfg.wheelMounts.map((mount, i) => ({
      index: i,
      mount: new THREE.Vector3(...mount),
      isFront: i < 2,
      isLeft: i % 2 === 0,
      driven: cfg.drive === 'AWD' || (cfg.drive === 'RWD' ? i >= 2 : i < 2),
      springRate: cfg.springRate[i],
      damperBump: cfg.damperBump[i],
      damperRebound: cfg.damperRebound[i],
      gripScale: i < 2 ? cfg.frontGripScale : cfg.rearGripScale,
      baseGripScale: i < 2 ? cfg.frontGripScale : cfg.rearGripScale,
      // Crashes never change these: damage is cosmetic (body panels and detachable wheels, see Damage.js).
      radius: cfg.wheelRadius,
      restLength: cfg.suspensionRestLength,
      steer: 0,
      omega: 0,
      spin: 0, // visual rotation angle
      length: cfg.suspensionRestLength,
      compression: 0,
      prevCompression: 0,
      contact: false,
      contactPoint: new THREE.Vector3(),
      normal: new THREE.Vector3(0, 1, 0),
      groundCollider: null,
      surface: null,
      load: 0,
      nominalLoad,
      slipRatio: 0,
      slipAngle: 0,
      fx: 0,
      fy: 0,
      sliding: 0, // 0..1 how far past peak grip, for effects/audio
      heat: 0, // 0..1 how long the tire has been sliding: a slid tire loses some grip until it grips up again
      slipLatState: 0, // lateral slip with the tire's relaxation lag applied
      driveTorque: 0,
      brakeTorque: 0,
      absFactor: 1,
      overCompression: 0,
    }));

    // ---- Controls (set by the game each frame) ----
    this.input = { throttle: 0, brake: 0, steer: 0, steerAngle: null, handbrake: 0, boost: false, analog: false, shiftUp: false, shiftDown: false };
    // autoReverse: brake pedal selects reverse when stopped (player convenience; AI turns it off).
    this.assists = { abs: true, tcs: true, steering: true, autoGearbox: true, autoReverse: true };
    // Fewer suspension rays is cheaper (used for AI traffic).
    this.rayOffsets = cfg.rayOffsets || DEFAULT_RAY_OFFSETS;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = 0;
    this.steerInput = 0;
    this.steerAngle = 0;
    this.driftAssist = 0; // 0..1 how much the counter-steer assist is currently engaged
    this.wild = 0; // 0..1 a slide begun too fast for the driver aids to hold, see processControls
    this.tighten = 0; // 0..1 the driver asks for a tighter line in a drift
    this.slideIntent = 0; // 0..1 the driver is drifting on purpose (handbrake), see processControls
    this.escActive = false;
    this.escBrake = [0, 0, 0, 0]; // per-wheel brake torque from the stability control (Nm)
    this.stoppedTime = 0;
    this.understeerCap = cfg.maxSteerAngle; // lock limit set by the understeer assist
    this.revArm = 0;
    this.tcsFactor = 1;
    this.tcsActive = false;
    this.absActive = false;

    // ---- Derived state for HUD / camera / audio ----
    this.speed = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.localAccel = new THREE.Vector3();
    this.prevVel = new THREE.Vector3();
    this.bodySlipAngle = 0;
    this.airborne = false;

    // ---- Interpolation ----
    this.prevPosition = new THREE.Vector3().copy(position);
    this.prevQuaternion = rot.clone();
    this.position = position.clone();
    this.quaternion = rot.clone();

    // Scratch
    this._right = new THREE.Vector3();
    this._up = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
    this._com = new THREE.Vector3();
    this._linvel = new THREE.Vector3();
    this._angvel = new THREE.Vector3();
    this._wheelFwd = new THREE.Vector3();
    this._wheelRight = new THREE.Vector3();
    this._force = new THREE.Vector3();
    this.rearSlipAngle = 0;
    this.aeroGrip = 1; // grip gained from downforce at the current speed (1 = none), for the steering limit

    // ---- Damage (body and wheels only: it never affects the engine, steering, brakes or grip) ----
    this.damage = new VehicleDamage(this, { lite: liteDamage, shown: showDamage });
  }

  /** Switch the handling preset ('easy' | 'normal' | 'simulation'). Safe to call while driving. */
  setHandling(id) {
    const hp = HANDLING[id] || HANDLING.base;
    this.hp = hp;
    this.handlingId = HANDLING[id] ? id : 'base';
    const c = this.cfg;
    this.tireF = new TireModel(presetTire(c.tire, hp));
    this.tireR = new TireModel(presetTire({ ...c.tire, ...(c.rearTire || {}) }, hp));
    this.tire = this.tireF;
    for (const w of this.wheels) {
      const base = (w.isFront ? c.frontGripScale * hp.frontGrip : c.rearGripScale * hp.rearGrip);
      w.gripScale = w.baseGripScale = base;
    }
  }

  /** Teleport and zero all motion. */
  reset(position, yaw) {
    this.wild = this.tighten = this.slideIntent = 0;
    this.understeerCap = this.cfg.maxSteerAngle;
    const q = new THREE.Quaternion().setFromAxisAngle(AXIS_Y, yaw);
    this.body.setTranslation(position, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    for (const w of this.wheels) {
      w.omega = 0;
      w.compression = w.prevCompression = 0;
    }
    this.drivetrain.gear = this.drivetrain.targetGear = 1;
    this.drivetrain.shiftTimer = 0;
    this.drivetrain.boost = 0;
    this.nitro.level = 0;
    this.nitro.active = false;
    this.throttle = this.brake = 0;
    if (this.damage) {
      this.damage.episode = null;
      this.damage.hasPrediction = false;
      this.damage.ring.fill(0);
      this.damage.sum.set(0, 0, 0);
    }
    this.prevPosition.copy(position);
    this.position.copy(position);
    this.prevQuaternion.copy(q);
    this.quaternion.copy(q);
  }

  /**
   * Puts the car back on its wheels (if stuck, wedged or flipped). It stays where it is when that spot is clear.
   * Otherwise (inside or against a building, a wall, a parked car) it moves to the nearest clear spot on open ground.
   */
  recover() {
    const t = this.body.translation();
    const fwd = this._fwd;
    const yaw = Math.atan2(-fwd.x, -fwd.z);
    const spot = this.findClearSpot(t.x, t.y, t.z, yaw);
    if (spot) this.reset(spot.position, spot.yaw);
    else this.reset(new THREE.Vector3(t.x, t.y + 1.2, t.z), yaw);
  }

  /** Ground height under (x, z) seen from `fromY` downwards, or null if (x, z) is inside something solid. */
  groundAt(x, z, fromY) {
    const R = this.R;
    const ray = new R.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.physics.world.castRayAndGetNormal(ray, fromY + 50, true, R.QueryFilterFlags.EXCLUDE_SENSORS, groups(GROUP.VEHICLE, GROUP.STATIC), undefined, this.body);
    if (!hit || hit.timeOfImpact < 0.05 || hit.normal.y < 0.8) return null; // started inside a solid, or a steep face
    return fromY - hit.timeOfImpact;
  }

  /** True if the chassis box placed with its body origin at `pos` and heading `yaw` would overlap scenery or another car. */
  chassisBlocked(pos, yaw, margin = 0) {
    const R = this.R;
    const [hx, hy, hz] = this.cfg.chassisHalfExtents;
    const [ox, oy, oz] = this.cfg.chassisOffset;
    const q = _q.setFromAxisAngle(AXIS_Y, yaw);
    const off = _v.set(ox, oy, oz).applyQuaternion(q);
    const shape = new R.Cuboid(hx - 0.05 + margin, hy - 0.08, hz - 0.05 + margin * 2);
    const hit = this.physics.world.intersectionWithShape(
      { x: pos.x + off.x, y: pos.y + off.y + 0.12, z: pos.z + off.z }, { x: q.x, y: q.y, z: q.z, w: q.w }, shape,
      R.QueryFilterFlags.EXCLUDE_SENSORS, groups(GROUP.VEHICLE, GROUP.STATIC | GROUP.VEHICLE), undefined, this.body);
    return !!hit;
  }

  /**
   * Where to put the car down. Where it stands, if that is clear. Otherwise the nearest spot, searching rings out to
   * `maxR` metres, that leaves room around the car (so it is not left nose-against a wall) and is preferably at road
   * level rather than up on a pavement. Tries the nearest grid-aligned heading (city streets run north-south and
   * east-west) and the current one. Ground much higher than the car (a rooftop) does not count.
   * Returns { position, yaw } or null.
   */
  findClearSpot(x, y, z, yaw, maxR = 40) {
    const lift = (this.cfg.wheelMounts[0][1] * -1) + this.cfg.suspensionRestLength + this.cfg.wheelRadius; // body origin above ground at full droop
    const base = Math.max(y, 0);
    const fromY = base + 3;
    const snapped = Math.round(yaw / (Math.PI / 2)) * (Math.PI / 2);
    const yaws = Math.abs(wrapAngle(snapped - yaw)) > 0.05 ? [snapped, yaw] : [yaw];
    const tryAt = (px, pz, margin, headings) => {
      const g = this.groundAt(px, pz, fromY);
      if (g === null || g > base + 1.0) return null;
      const pos = new THREE.Vector3(px, g + lift + 0.05, pz);
      for (const yw of headings) if (!this.chassisBlocked(pos, yw, margin)) return { position: pos, yaw: yw, ground: g };
      return null;
    };
    const here = tryAt(x, z, 0, [yaw]);
    if (here) return here;
    // First with room to spare around the car; once something is found, look 3 m further for lower ground (the road
    // rather than the pavement, which sits 15 cm above it) and take the lowest, nearest one.
    for (const margin of [0.6, 0]) {
      let best = null, stopAt = Infinity;
      for (let r = 1.5; r <= Math.min(maxR, stopAt); r += 1.5) {
        const n = Math.max(8, Math.round((2 * Math.PI * r) / 2));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const s = tryAt(x + Math.cos(a) * r, z + Math.sin(a) * r, margin, yaws);
          if (s && (!best || s.ground < best.ground - 0.08)) best = s;
        }
        if (best && stopAt === Infinity) stopAt = r + 3;
      }
      if (best) return best;
    }
    return null;
  }

  /** Deepest overlap (m) of the chassis with static scenery right now (0 if none): a car pushed into a wall. */
  scenePenetration() {
    const world = this.physics.world;
    let depth = 0;
    world.contactPairsWith(this.collider, (other) => {
      const pb = other.parent();
      if (pb && !pb.isFixed()) return;
      world.contactPair(this.collider, other, (m) => {
        for (let i = 0; i < m.numContacts(); i++) depth = Math.max(depth, -m.contactDist(i));
      });
    });
    return depth;
  }

  // ------------------------------------------------------------------
  //  Control processing
  // ------------------------------------------------------------------
  processControls(dt) {
    const inp = this.input;
    const dtr = this.drivetrain;
    dtr.automatic = this.assists.autoGearbox;
    const fs = this.forwardSpeed;

    let throttleIn = inp.throttle;
    let brakeIn = inp.brake;

    if (dtr.automatic && this.assists.autoReverse) {
      // GTA-style: the brake pedal becomes reverse once the car has actually stopped, and the
      // throttle becomes drive again. The car must be at rest for a moment first, so braking to a
      // standstill never kicks you straight backwards.
      const g = dtr.isShifting ? dtr.targetGear : dtr.gear;
      if (Math.abs(fs) < 0.5) this.stoppedTime += dt; else this.stoppedTime = 0;
      if (g >= 1) {
        if (fs < 0.6 && inp.brake > 0.1 && inp.throttle < 0.1 && this.stoppedTime > 0.3) dtr.shiftTo(-1);
      } else if (g === -1) {
        if (fs > -0.6 && inp.throttle > 0.1 && inp.brake < 0.1) dtr.shiftTo(1);
        else if (fs > -0.6 && inp.throttle > 0.1 && this.stoppedTime > 0.3) dtr.shiftTo(1);
        throttleIn = inp.brake;
        brakeIn = inp.throttle;
      }
    } else {
      if (inp.shiftUp) dtr.shiftUp();
      if (inp.shiftDown) dtr.shiftDown();
    }
    inp.shiftUp = inp.shiftDown = false;

    // Pedal response: real pedals have travel and the hydraulics need a moment to build pressure, so a
    // digital key is smoothed. Brakes bite progressively (full pressure in ~0.3 s), the throttle opens
    // a little quicker, and both release faster than they apply. Analog pedals are only lightly smoothed.
    // AI drivers (they steer by angle) already plan their own pedal inputs, so they keep the quicker
    // rates the traffic code was tuned with.
    if (typeof inp.steerAngle === 'number') {
      this.throttle = moveToward(this.throttle, throttleIn, dt * (throttleIn > this.throttle ? 5 : 9));
      this.brake = moveToward(this.brake, brakeIn, dt * (brakeIn > this.brake ? 7 : 10));
    } else {
      const pedalK = inp.analog ? 2.2 : 1;
      this.throttle = moveToward(this.throttle, throttleIn, dt * (throttleIn > this.throttle ? 4.2 * pedalK : 8));
      this.brake = moveToward(this.brake, brakeIn, dt * (brakeIn > this.brake ? 3.4 * pedalK : 9));
    }
    this.handbrake = moveToward(this.handbrake, inp.handbrake, dt * 12);
    // A slide the driver started on purpose (handbrake) stays "intended" while it is held with the throttle,
    // so the stability brake below leaves drifts alone and only catches slides nobody asked for.
    if (this.handbrake > 0.3) this.slideIntent = 1;
    else if (this.slideIntent > 0 && Math.abs(this.rearSlipAngle) > 0.08 && this.throttle > 0.25 && fs > 3) this.slideIntent = Math.max(this.slideIntent, 0.6); // only a slide the handbrake began
    else this.slideIntent = Math.max(0, this.slideIntent - dt * 1.2);
    // Too fast for a drift (hp.driftSafe..driftWild): the aids lose hold of the slide, so it spins unless the driver
    // catches it. It stays that way while the car is still sideways, and ends once it is gripping or nearly stopped.
    const over = this.hp.driftSafe < Infinity ? clamp((this.speed - this.hp.driftSafe) / (this.hp.driftWild - this.hp.driftSafe), 0, 1) : 0;
    const side = Math.abs(this.rearSlipAngle);
    if (this.slideIntent > 0.3 || side > 0.4) this.wild = Math.max(this.wild, over * clamp((side - 0.12) / 0.15, 0, 1));
    if (side < 0.12 || this.speed < 7) this.wild = Math.max(0, this.wild - dt * 2.5);

    // ---- Steering ----
    // 1. The driver's wheel (steerInput, -1..1) chases the key / stick. A key press reaches full lock in
    //    about 0.15 s at parking speeds and more gradually at speed (cfg.steerSpeed / steerSpeedHighSpeed are
    //    rack rates in rad/s of wheel angle), so a tap gives a small, predictable correction and a held key
    //    never snaps the wheels over. Letting go returns the wheel to the centre (self-aligning torque,
    //    stronger at speed); the "self-centring" setting scales that. Reversing the key crosses the centre
    //    quicker still, which is what makes countersteering easy on a keyboard.
    const c = this.cfg;
    const speed = Math.abs(fs);
    const speedT = clamp(speed / 35, 0, 1);
    const target = clamp(inp.steer, -1, 1);
    const crossing = target * this.steerInput < 0;
    const returning = Math.abs(target) < Math.abs(this.steerInput) || crossing;
    const hp = this.hp;
    // Parking lock: at walking pace the preset may allow a little more lock (tighter U-turns and parking);
    // it fades out completely by ~32 km/h, so it never changes how the car turns at speed.
    const lockMax = c.maxSteerAngle * (1 + ((hp.lockBoost ?? 1) - 1) * clamp(1 - (speed - 3) / 6, 0, 1));
    const buildRate = THREE.MathUtils.lerp(c.steerSpeed, c.steerSpeedHighSpeed * hp.steerRateHigh, speedT) / c.maxSteerAngle;
    const rate = returning
      ? c.steerReturnSpeed * (1 + 0.6 * speedT) * (crossing ? 1.35 : 1) * (inp.steerReturn ?? 1) * hp.steerReturn
      : buildRate * (inp.analog ? 2.2 : 1) * (inp.steerRate ?? 1); // steering sensitivity setting
    this.steerInput = moveToward(this.steerInput, target, rate * dt);

    // 2. Response curve: gentle near the centre for fine control, full range at the ends.
    const x = this.steerInput, ax = Math.abs(x);
    const shaped = Math.sign(x) * (0.85 * ax + 0.15 * ax * ax * ax);

    // 3. Steering authority shrinks with speed so a held key can never ask for more than a bit under what
    //    the tires can deliver: the angle that makes ~80% of the lateral acceleration the tires support
    //    (scaled by how grippy the surface under the front wheels is), plus a little for slip angle.
    let surf = 0, nsurf = 0;
    for (let i = 0; i < 2; i++) if (this.wheels[i].contact && this.wheels[i].surface) { surf += this.surfaceGrip(this.wheels[i].surface, c.tire); nsurf++; }
    const surfGrip = nsurf ? surf / nsurf : 1;
    const surfK = Math.pow(Math.min(1.15, surfGrip), 0.8);
    // Never ask for more than the front tires can give: past their peak they plough (understeer) instead.
    const aLim = Math.min(c.steerLatAccelTarget * (c.steerAuthority ?? 0.8) * hp.authority, c.tire.mu * hp.latGrip * (c.frontGripScale ?? 1) * 9.81 * hp.gripMargin * this.aeroGrip) * surfK;
    const v2 = Math.max(speed * speed, 1e-3);
    // The slip-angle allowance lets the front tires work harder in slow and medium corners (easy turning), and
    // fades out from ~70 km/h so quick changes of direction at speed stay calm.
    const slipFade = THREE.MathUtils.lerp(1, 0.3 * hp.hiSpeedAllowance, clamp((speed - 14) / 16, 0, 1));
    // In a slide (or with the handbrake pulled) the smaller drift allowance applies, so the extra lock never
    // throws a handbrake turn or power slide wider.
    const gripping = clamp(1 - (Math.abs(this.rearSlipAngle) - 0.06) / 0.06, 0, 1) * (1 - clamp(this.handbrake * 2, 0, 1));
    const allowance = THREE.MathUtils.lerp(c.steerSlipAllowanceSlide ?? 0.16, (c.steerSlipAllowance ?? 0.3) * slipFade, gripping);
    const gripLimited = Math.atan((c.wheelBase * aLim) / v2) + c.tire.peakSlipAngle * allowance;
    // Understeer assist: when the front tires are already past their grip peak, more lock only scrubs speed
    // (the car ploughs wide), so the lock is eased back towards the angle where they grip best. Off while
    // the rear is sliding or the handbrake is on, so it never fights a drift or a counter-steer.
    const w0 = this.wheels[0], w1 = this.wheels[1];
    const frontSlip = w0.contact && w1.contact ? (Math.abs(w0.slipAngle) + Math.abs(w1.slipAngle)) / 2 : 0;
    const usOver = this.driftAssist < 0.05 && this.handbrake < 0.1 && speed > 4 && Math.abs(this.rearSlipAngle) < 0.1 ? Math.max(0, frontSlip - c.tire.peakSlipAngle * 1.1) * hp.understeerAssist : 0;
    // The lock limit moves at a steady rate (not in one jump) so the assist cannot make the wheel hunt.
    const usTarget = usOver > 0.002 ? Math.max(Math.abs(this.steerAngle) - usOver * 0.6, c.maxSteerAngle * 0.25) : lockMax;
    if (usOver > 0.002) this.understeerCap = Math.min(this.understeerCap, Math.abs(this.steerAngle) + 0.01); // hold the lock first
    this.understeerCap = moveToward(this.understeerCap, usTarget, dt * (usTarget < this.understeerCap ? 0.9 : 0.6));
    // Countersteering: the speed-sensitive limit above is about not overdriving the FRONT tyres in a normal turn.
    // When the rear is sliding and the driver steers against the slide, the front wheels must be able to point along
    // the way the car is really travelling (about the slide angle), as with a real steering rack. Without this, a
    // player without the countersteer assist could not catch a slide at speed however quickly they reacted.
    const slideK = clamp((Math.abs(this.rearSlipAngle) - 0.05) / 0.1, 0, 1);
    const counterCap = shaped * this.rearSlipAngle > 0 ? slideK * Math.min(c.maxSteerAngle, Math.abs(this.rearSlipAngle) * 1.15 + c.tire.peakSlipAngle) : 0;
    const maxSteer = Math.min(lockMax, Math.max(Math.min(gripLimited, this.understeerCap), counterCap));
    let angle = -shaped * maxSteer; // +input = right = negative yaw
    // Direct steering-angle command (AI drivers): goes through the same rack-speed
    // limit and Ackermann geometry, just bypasses the keyboard smoothing.
    const directSteer = typeof inp.steerAngle === 'number';
    if (directSteer) angle = inp.steerAngle;

    // 4. Counter-steer assist (the "steering assist" setting): when the rear lets go, the front wheels
    //    are pointed along the direction the car is really travelling, like a driver's reflex. In a
    //    deliberate slide (rear slip beyond ~9 deg) the driver gets full lock back on top of the assist,
    //    so steering into / out of the slide still sets the drift angle; the throttle sets how far the
    //    rear steps out through the tire forces, not through any scripting.
    let driftTarget = 0;
    if (this.assists.steering && fs > 3 && !directSteer) {
      const slip = this.rearSlipAngle;
      // Only once the rear is past its grip peak (ordinary cornering sits at 2-5 deg and must be left alone,
      // otherwise the assist hunts against the driver).
      const k = clamp((Math.abs(slip) - 0.1) / 0.08, 0, 1) * (1 - this.wild);
      driftTarget = k;
      if (k > 0) {
        const dir = Math.sign(slip);
        const rearDriven = this.wheels[2].driven;
        // With the power on (and enough speed) the assist holds a drift angle instead of straightening the
        // car: the driver's steering sets how big it is. Steering into the slide opens the angle, counter-
        // steering closes it, and lifting off lets the assist bring the car straight again.
        const powerOn = Math.max(
          clamp((this.throttle - 0.4) / 0.4, 0, 1) * (rearDriven ? 1 : 0.55),
          clamp(this.handbrake * 1.5, 0, 1), // a handbrake turn is a deliberate slide: let it develop
        ) * clamp((speed - 5) / 6, 0, 1);
        const hold = (c.driftHoldAngle ?? 0.26) * powerOn * clamp(Math.abs(slip) / 0.14, 0, 1);
        const intent = shaped * dir; // + = counter-steering
        // (Once the handbrake is released: while it is on, more angle would only make the car snap back after.)
        const say = this.handbrake > 0.2 ? 1 : hp.driftSteer;
        const beta = hold * clamp(1 - 0.8 * say * intent, 0.25, 1 + 0.4 * say);
        // PD control on the slip error: the rate term stops the car rotating past the target angle.
        const slipRate = (slip - (this._prevRearSlip ?? slip)) / dt;
        const err = slip - dir * beta;
        const over = Math.abs(slip) > beta; // past the target angle: catch it harder than we hold it
        const assist = clamp(-(err * (c.driftAssist ?? 0.9) * hp.driftAssist * (over ? 1.7 : 1) + slipRate * (c.driftDamping ?? 0.16)), -c.maxSteerAngle, c.maxSteerAngle);
        // The driver's own input still acts directly, but fades out as the slide gets big enough to become a
        // spin, so steering "into" a slide can open the angle yet never throw the car round.
        const free = -shaped * c.maxSteerAngle * 0.18 * say * clamp(1 - (Math.abs(slip) - 0.35) / 0.25, 0, 1);
        angle = THREE.MathUtils.lerp(angle, assist + free, k);
      }
    }
    // Asking for a tighter line in a drift: the handbrake, or steering into the slide. The tyres then bite harder
    // (hp.driftGrip). With the wheel centred or counter-steering they don't, so the slide holds and closes as before.
    const into = this.handbrake > 0.3 ? 1 : clamp(-shaped * Math.sign(this.rearSlipAngle) * 1.6, 0, 1);
    this.tighten = moveToward(this.tighten, this.slideIntent * into, dt * (into > this.tighten ? 6 : 20));
    // How fast the rear slide angle is growing (+) or shrinking (-), used by the stability control.
    this.rearSlipGrowth = dt > 0 ? (Math.abs(this.rearSlipAngle) - Math.abs(this._prevRearSlip ?? this.rearSlipAngle)) / dt : 0;
    this._prevRearSlip = this.rearSlipAngle;
    this.driftAssist += (driftTarget - this.driftAssist) * Math.min(1, dt * 8);
    angle = clamp(angle, -lockMax, lockMax);
    // Steering rack speed limit (slower at speed: the rack is heavier and the car is heavier).
    this.steerAngle = moveToward(this.steerAngle, angle, dt * (directSteer ? 7 : 8 - 2.5 * speedT));

    // Ackermann: inner wheel turns more.
    const a = this.steerAngle;
    if (Math.abs(a) > 1e-4) {
      const L = c.wheelBase, T = c.trackWidth;
      const radius = L / Math.tan(Math.abs(a));
      const inner = Math.atan(L / (radius - T / 2));
      const outer = Math.atan(L / (radius + T / 2));
      const inA = THREE.MathUtils.lerp(Math.abs(a), inner, c.ackermann) * Math.sign(a);
      const outA = THREE.MathUtils.lerp(Math.abs(a), outer, c.ackermann) * Math.sign(a);
      // Turning left (a>0): left wheel is inner.
      this.wheels[0].steer = a > 0 ? inA : outA;
      this.wheels[1].steer = a > 0 ? outA : inA;
    } else {
      this.wheels[0].steer = this.wheels[1].steer = 0;
    }
    this.wheels[2].steer = this.wheels[3].steer = 0;
    // Bent suspension/steering geometry: each wheel points slightly off.
  }

  // ------------------------------------------------------------------
  //  Physics step (call before world.step())
  // ------------------------------------------------------------------
  step(dt) {
    const body = this.body;
    const c = this.cfg;
    const world = this.physics.world;

    this.prevPosition.copy(this.position);
    this.prevQuaternion.copy(this.quaternion);

    const t = body.translation();
    const r = body.rotation();
    const q = _q.set(r.x, r.y, r.z, r.w);
    const right = this._right.set(1, 0, 0).applyQuaternion(q);
    const up = this._up.set(0, 1, 0).applyQuaternion(q);
    const fwd = this._fwd.set(0, 0, -1).applyQuaternion(q);
    const wc = body.worldCom();
    const com = this._com.set(wc.x, wc.y, wc.z);
    const lv = body.linvel();
    const av = body.angvel();
    const linvel = this._linvel.set(lv.x, lv.y, lv.z);
    const angvel = this._angvel.set(av.x, av.y, av.z);

    this.forwardSpeed = linvel.dot(fwd);
    this.lateralSpeed = linvel.dot(right);
    this.speed = linvel.length();
    // Local acceleration (for camera / g-meter)
    _v.copy(linvel).sub(this.prevVel).divideScalar(dt);
    this.prevVel.copy(linvel);
    const invQ = _qSteer.copy(q).invert();
    this.localAccel.lerp(_v.applyQuaternion(invQ), 0.1);

    // Rear axle slip angle (positive = rear axle moving to the right of the nose).
    {
      const rearMid = _v.set(0, c.wheelMounts[2][1], c.wheelMounts[2][2]).applyQuaternion(q).add(_v2.set(t.x, t.y, t.z));
      const pv = this.pointVelocity(rearMid, com, linvel, angvel, _v2);
      const vf = pv.dot(fwd), vr = pv.dot(right);
      this.rearSlipAngle = Math.abs(vf) > 1 ? Math.atan2(vr, Math.abs(vf)) : 0;
      this.bodySlipAngle = this.speed > 1 ? Math.atan2(this.lateralSpeed, Math.abs(this.forwardSpeed)) : 0;
    }

    // Downforce presses the tyres down harder at speed: the steering limit takes the extra grip into account.
    this.aeroGrip = 1 + (c.downforceCoefficient * this.hp.downforce * this.speed * this.speed) / (c.mass * 9.81);
    this.processControls(dt);

    // ---- 1. Suspension ray casts ----
    // Three rays per wheel sample the ground under the tire's lower arc
    // (center, ahead, behind). The highest required wheel position wins, so
    // the wheel rolls up curbs and steps smoothly instead of snapping.
    let groundedCount = 0;
    const R = this.R;
    const ray = this._ray || (this._ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
    ray.dir = { x: -up.x, y: -up.y, z: -up.z };
    for (const w of this.wheels) {
      const rad = w.radius;
      const rest = w.restLength;
      const minLen = rest - c.suspensionMaxCompression;
      const maxDist = rest + rad;
      const mountW = _v.copy(w.mount).applyQuaternion(q).add(_v2.set(t.x, t.y, t.z));
      _qSteer.setFromAxisAngle(AXIS_Y, w.steer);
      const wf = this._wf || (this._wf = new THREE.Vector3());
      wf.set(0, 0, -1).applyQuaternion(_qSteer).applyQuaternion(q);
      let bestLen = Infinity, bestHit = null, bestDx = 0;
      for (const k of this.rayOffsets) {
        const dx = k * rad;
        ray.origin = { x: mountW.x + wf.x * dx, y: mountW.y + wf.y * dx, z: mountW.z + wf.z * dx };
        const hit = world.castRayAndGetNormal(ray, maxDist, true, R.QueryFilterFlags.EXCLUDE_SENSORS, RAY_GROUPS, undefined, body);
        if (!hit) continue;
        if (hit.normal.x * up.x + hit.normal.y * up.y + hit.normal.z * up.z < 0.3) continue;
        const len = hit.timeOfImpact - Math.sqrt(rad * rad - dx * dx);
        if (len < bestLen) {
          bestLen = len;
          bestHit = hit;
          bestDx = dx;
        }
      }
      w.prevCompression = w.compression;
      if (bestHit && bestLen < rest) {
        w.contact = true;
        w.length = Math.max(minLen, bestLen);
        w.compression = rest - w.length;
        w.overCompression = Math.max(0, minLen - bestLen);
        const o = ray.origin;
        const toi = bestHit.timeOfImpact;
        w.contactPoint.set(o.x - up.x * toi, o.y - up.y * toi, o.z - up.z * toi);
        if (bestDx !== 0) w.contactPoint.addScaledVector(wf, -bestDx); // keep force line under the hub
        w.normal.set(bestHit.normal.x, bestHit.normal.y, bestHit.normal.z);
        w.groundCollider = bestHit.collider;
        w.surface = this.physics.surfaceOf(bestHit.collider);
        groundedCount++;
      } else {
        w.contact = false;
        // Droop the wheel smoothly to full extension.
        w.length = moveToward(w.length, rest, dt * 3);
        w.compression = 0;
        w.overCompression = 0;
        w.groundCollider = null;
        w.surface = null;
        w.load = 0;
      }
    }
    this.airborne = groundedCount === 0;

    // ---- 2. Suspension forces (spring + damper + anti-roll) ----
    const hp = this.hp;
    const arF = (this.wheels[0].compression - this.wheels[1].compression) * c.antiRollFront * hp.antiRoll;
    const arR = (this.wheels[2].compression - this.wheels[3].compression) * c.antiRollRear * hp.antiRoll;
    for (const w of this.wheels) {
      if (!w.contact) continue;
      const spring = w.compression * w.springRate;
      let compVel = (w.compression - w.prevCompression) / dt;
      const damping = (compVel > 0 ? w.damperBump : w.damperRebound) * hp.damper;
      const damper = clamp(compVel * damping, -c.maxDamperForce, c.maxDamperForce);
      const ar = (w.isFront ? arF : arR) * (w.isLeft ? 1 : -1);
      let bump = 0;
      if (w.overCompression > 0) bump = w.overCompression * c.bumpStopRate + Math.max(0, compVel) * 3000;
      w.load = Math.max(0, spring + damper + ar + bump);
      // Suspension force pushes along the contact normal at the contact patch.
      this.applyImpulse(_v2.copy(w.normal).multiplyScalar(w.load * dt), w.contactPoint);
    }

    // How far the weight has moved onto one side (0 even, 1 = the inside wheels are in the air).
    const wl = this.wheels, loadL = wl[0].load + wl[2].load, loadR = wl[1].load + wl[3].load;
    const lean = loadL + loadR > 100 ? Math.abs(loadL - loadR) / (loadL + loadR) : 0;
    const rollEase = 1 - 0.65 * clamp((lean - 0.8) / 0.2, 0, 1);

    // ---- 3. Drivetrain ----
    const driven = this.wheels.filter((w) => w.driven);
    let avgOmega = 0, maxSlip = 0;
    for (const w of driven) {
      avgOmega += w.omega;
      maxSlip = Math.max(maxSlip, w.slipRatio);
    }
    avgOmega /= driven.length;

    // Traction control: cut throttle when driven wheels spin up.
    let thr = this.throttle;
    if (this.assists.tcs && Math.abs(this.forwardSpeed) < 70) {
      // During a slide the driver started on purpose the wheels are allowed to spin more (like a car's sport /
      // drift mode), so the throttle keeps a power slide going.
      // A slide the driver started allows more wheelspin; more still in an AWD drift mode, which puts all of a big
      // engine through the rear tyres (with the ordinary allowance the cut let the rear regrip within 0.5 s).
      const limit = c.tire.peakSlipRatio * 1.6 * hp.tcsLimit * (1 + (c.awdDriftBias ? 2.6 : 1.8) * this.slideIntent);
      if (maxSlip > limit && thr > 0.05) this.tcsFactor = Math.max(0.15, this.tcsFactor - dt * 6);
      else this.tcsFactor = Math.min(1, this.tcsFactor + dt * 2.5);
      thr *= this.tcsFactor;
      this.tcsActive = this.tcsFactor < 0.95;
    } else {
      this.tcsFactor = 1;
      this.tcsActive = false;
    }

    // Stability control: if the rear steps out well beyond a controllable drift angle, the power is cut
    // until it comes back, so a drift can be held but a mistake does not turn into a spin.
    if (this.assists.tcs && this.forwardSpeed > 3 && this.handbrake < 0.2) {
      const over = clamp(((Math.abs(this.rearSlipAngle) - (c.driftHoldAngle ?? 0.26) * 1.25) / 0.3) * hp.stabilityCut, 0, 0.9);
      // Full cut while the slide is still opening up; once it is already coming back, keep some power so a
      // big slide settles into a held drift instead of snapping straight.
      const growing = clamp(0.35 + (this.rearSlipGrowth ?? 0) / 0.6, 0.35, 1);
      thr *= 1 - over * growing * (1 - this.wild);
    }

    // Stability brake (part of the stability / traction assist): compares the car's yaw rate with the one the
    // steering asks for (bicycle model, capped by what the tires can deliver) and, when the car rotates faster
    // than that (oversteer, a spin starting), brakes the OUTER front wheel. The brake force at the tire's
    // contact patch makes the yaw moment that steadies the car, through the tire model like any other brake;
    // nothing rotates the body directly. Off for slides started with the handbrake, so drifting still works.
    const esc = this.escBrake;
    esc[0] = esc[1] = esc[2] = esc[3] = 0;
    this.escActive = false;
    if (this.assists.tcs && this.forwardSpeed > 4 && this.handbrake < 0.05 && this.slideIntent < 0.05 && !this.airborne) {
      const v = this.forwardSpeed;
      const yawRate = angvel.x * up.x + angvel.y * up.y + angvel.z * up.z; // + = turning left
      const ku = c.escUndersteerGradient ?? 0.0018;
      const rLim = (c.tire.mu * hp.latGrip * this.aeroGrip * 9.81 * 1.05) / v;
      const rRef = clamp((v * Math.tan(this.steerAngle)) / (c.wheelBase * (1 + ku * v * v)), -rLim, rLim);
      const dir = Math.sign(yawRate);
      // Oversteer: yawing the same way faster than asked, or yawing against the steering (counter-steer).
      // ... or the rear axle already sliding wide (a power slide out of a slow corner).
      const slideOver = Math.max(0, Math.abs(this.rearSlipAngle) - 0.11) * 4 * (Math.sign(this.rearSlipAngle) === -dir ? 1 : 0.3);
      const excess = Math.max(dir * yawRate - Math.max(dir * rRef, 0) * hp.escMargin - 0.06, slideOver);
      // Only with the rear actually stepping out (rear axle sliding outwards, > ~2.5 deg): in an ordinary quick
      // direction change the yaw briefly lags the wheel as it crosses the centre, and that is not a skid.
      if (excess > 0 && this.rearSlipAngle * dir > hp.escSlip && hp.escGain > 0) {
        const T = Math.min((c.escMaxTorque ?? 1600) * Math.max(1, hp.escGain * 0.8), excess * (c.escGain ?? 4200) * hp.escGain);
        esc[dir > 0 ? 1 : 0] = T; // turning left -> the right front is the outer wheel
        if (T > 150) { this.escActive = true; thr *= 1 - Math.min(0.6, T / 3000); }
      }
    }

    // ---- Nitrous: only injects while the engine is pulling forward in gear ----
    const dtr = this.drivetrain;
    const wantBoost = !!this.input.boost && this.throttle > 0.3 && dtr.gear > 0 && this.handbrake < 0.3;
    const boostLevel = this.nitro.update(dt, wantBoost);
    dtr.boost = boostLevel * (this.nitro.cfg.torque - 1);
    dtr.torqueScale = 1;
    // Fuel (player car only): burn from the throttle and revs; a dry tank leaves only limp power.
    if (this.fuel) dtr.torqueScale *= this.fuel.update(dt, thr, dtr.rpm / c.redlineRpm, boostLevel);

    // Electronic speed limiter (each car's top speed). Nitro lifts it a little.
    if (c.topSpeedKmh) {
      const limit = (c.topSpeedKmh * (1 + boostLevel * this.nitro.cfg.topSpeedBonus)) / 3.6;
      thr *= clamp((limit + 0.3 - this.forwardSpeed) / 1.0, 0, 1);
    }

    // Drift state for the gearbox: handbrake or a rear axle sliding beyond ~8 deg, held for a moment so
    // the box doesn't hunt between gears mid-slide.
    if (this.handbrake > 0.2 || (Math.abs(this.rearSlipAngle) > 0.14 && this.forwardSpeed > 4)) this.driftHold = 1.0;
    else this.driftHold = Math.max(0, (this.driftHold || 0) - dt);
    dtr.drifting = this.driftHold > 0;

    // Reverse is limited like a real car's (low gearing and a speed cut), so it never feels like a rocket.
    if (dtr.gear === -1) thr *= clamp(((c.reverseTopKmh ?? 38) / 3.6 - (-this.forwardSpeed) ) / 1.5, 0, 1);

    const clutchOverride = this.handbrake > 0.3 ? 0 : 1;
    const axleTorque = this.drivetrain.update(dt, thr, avgOmega, this.forwardSpeed, clutchOverride, maxSlip, this.brake > 0.1);
    const coupledInertia = this.drivetrain.coupledInertia / driven.length;
    // AWD front/rear split: cfg.awdRearBias (default 50/50) in normal driving. During a slide the driver started
    // on purpose (handbrake, then throttle) a drift mode (cfg.awdDriftBias) sends more to the rear, so the car can
    // be held sideways on the power instead of the front axle pulling it straight. Cars without one stay put.
    if (c.drive === 'AWD') {
      const base = c.awdRearBias ?? 0.5;
      // The drift split sends everything to the rear, so the power goes into wheelspin as in a rear-drive car.
      // It fades back to the normal split between ~85 and ~105 km/h, where the front axle pulls the car straight:
      // a drift mode is for corners. Without the fade these 600+ hp cars accelerated while sideways (a Hypercar on
      // Normal circled at 110-190 km/h; street-style slides scored 3-5k drift points in 20 s, twice the Muscle car).
      const vFade = clamp((29.2 - Math.abs(this.forwardSpeed)) / 5.6, 0, 1);
      const rear = base + ((c.awdDriftBias ?? base) - base) * this.slideIntent * vFade;
      this.awdRearShare = rear;
      for (const w of driven) w.driveTorque = (axleTorque * (w.isFront ? 1 - rear : rear)) / 2;
    } else for (const w of driven) w.driveTorque = axleTorque / driven.length;
    // Limited slip differential: transfer torque from the faster to the slower wheel. Like a real clutch-type
    // LSD, how much it can lock depends on the torque going through it (plus a small preload): under power it
    // keeps both wheels driving (traction, power slides), but off the throttle and at parking speeds it lets the
    // outer wheel run faster than the inner one, so tight turns don't scrub or spin the unloaded inner wheel.
    const lsdCap = (c.lsdPreload ?? 40) + (c.lsdBias ?? 0.3) * Math.abs(axleTorque) / Math.max(1, driven.length / 2);
    for (let i = 0; i + 1 < driven.length; i += 2) {
      const a = driven[i], b = driven[i + 1];
      const lsd = clamp((a.omega - b.omega) * c.lsdLockTorque, -lsdCap, lsdCap);
      a.driveTorque -= lsd;
      b.driveTorque += lsd;
    }

    // ---- 4. Tires ----
    this.absActive = false;
    const SUB = 3;
    const h = dt / SUB;
    for (const w of this.wheels) {
      const tire = w.isFront ? this.tireF : this.tireR;
      const cfgT = tire.p;
      const tanPeakAngle = Math.tan(cfgT.peakSlipAngle);
      const rad = w.radius;
      const inertia = c.wheelInertia + (w.driven ? coupledInertia : 0);
      // Brake torque
      let brakeT = this.brake * (w.isFront ? c.brakeTorqueFront : c.brakeTorqueRear);
      if (!w.isFront) brakeT += this.handbrake * c.handbrakeTorque;
      brakeT += this.escBrake[w.index];
      w.brakeTorque = brakeT;

      if (!w.contact || w.load <= 0) {
        // Free-spinning wheel in the air.
        let wt = w.driven ? w.driveTorque : 0;
        w.omega += (wt / inertia) * dt;
        const bd = (brakeT / inertia) * dt;
        w.omega = Math.abs(w.omega) <= bd ? 0 : w.omega - Math.sign(w.omega) * bd;
        w.omega *= 0.998;
        w.spin += w.omega * dt;
        w.fx = w.fy = 0;
        w.sliding = 0;
        w.heat = Math.max(0, w.heat - dt * 1.5);
        w.slipLatState = 0;
        continue;
      }

      // Contact frame on the ground plane.
      const n = w.normal;
      _qSteer.setFromAxisAngle(AXIS_Y, w.steer);
      const wheelFwd = this._wheelFwd.set(0, 0, -1).applyQuaternion(_qSteer).applyQuaternion(q);
      wheelFwd.addScaledVector(n, -wheelFwd.dot(n)).normalize();
      const wheelRight = this._wheelRight.crossVectors(wheelFwd, n).normalize();

      const pv = this.pointVelocity(w.contactPoint, com, linvel, angvel, _v2);
      // Moving ground (e.g. traffic car roof): use relative velocity.
      const gb = w.groundCollider.parent();
      if (gb && gb.isDynamic()) {
        const gv = gb.velocityAtPoint(w.contactPoint);
        pv.x -= gv.x; pv.y -= gv.y; pv.z -= gv.z;
      }
      const vLong = pv.dot(wheelFwd);
      const vLat = pv.dot(wheelRight);
      const vRef = Math.max(Math.abs(vLong), cfgT.lowSpeedRef);

      const surf = w.surface;
      // Tire compound vs. surface (e.g. all-terrain tires bite better on grass and dirt).
      const surfGrip = this.surfaceGrip(surf, cfgT);
      // A tire that has been sliding is hot and greasy: it keeps `slideHeat.drop` less grip until it grips
      // up again, which makes a slide settle into a controllable drift rather than flick back instantly.
      const heatDrop = 1 - (cfgT.slideHeatDrop ?? 0.1) * w.heat;
      const muBase = tire.frictionCoefficient(w.load, w.nominalLoad, surfGrip) * w.gripScale * heatDrop;
      // Dragged sideways at speed, a tyre folds onto its sidewall and digs in: far more sideways force, at the
      // ground, which is what trips a real car over in a high-speed spin.
      const dig = hp.trip > 0 ? hp.trip * clamp((Math.abs(vLat) - 21) / 13, 0, 1) * clamp((Math.abs(vLat) / (Math.abs(vLong) + 1) - 0.8) / 0.8, 0, 1) : 0;
      let muLat = muBase * hp.latGrip * (1 + hp.driftGrip * (c.driftBite ?? 1) * (w.isFront ? 1 : hp.driftRear) * this.tighten * (1 - this.wild) + dig);
      // Roll control: in a drift at a sane speed the grip stays below what would tip this car over (its half track
      // against the height of its centre of mass). It lasts until a moment after the slide, when the tyres grip again
      // and a tall car would roll; with the inside wheels lifting it eases off further (rollEase).
      // Past the limit speed (wild) there is no such help.
      const held = Math.max(this.slideIntent, Math.min(1, (this.driftHold || 0) * 2)) * (1 - this.wild);
      if (held > 0 && hp.rollSafe) {
        const hc = (com.x - w.contactPoint.x) * up.x + (com.y - w.contactPoint.y) * up.y + (com.z - w.contactPoint.z) * up.z;
        const cap = (hp.rollSafe * rollEase * c.trackWidth * 0.5) / Math.max(0.2, hc * (1 - c.tireForceLift));
        if (muLat > cap) muLat += (cap - muLat) * held;
      }
      const muLong = muBase * cfgT.muLongScale;
      const fzLat = muLat * w.load;
      const fzLong = muLong * w.load;
      // Tire relaxation: lateral force follows the slip angle with a lag of about one relaxation
      // length of rolling, which smooths turn-in and removes the jitter of an instantaneous model.
      const syRaw = vLat / vRef / tanPeakAngle;
      const relaxK = Math.min(1, (dt * Math.max(Math.abs(vLong), 5)) / (cfgT.relaxLength ?? 0.45));
      w.slipLatState += (syRaw - w.slipLatState) * relaxK;
      const sy = w.slipLatState;

      // ABS: per-wheel pressure modulation that holds slip near the peak.
      if (this.assists.abs && brakeT > 0 && this.handbrake < 0.1 && Math.abs(vLong) > 1.0) {
        const curSlip = ((w.omega * rad - vLong) / vRef) * Math.sign(vLong);
        if (curSlip < -cfgT.peakSlipRatio * 1.05) w.absFactor = Math.max(0.2, w.absFactor - dt * 14);
        else w.absFactor = Math.min(1, w.absFactor + dt * 5);
        if (w.absFactor < 0.98) this.absActive = true;
        brakeT *= w.absFactor;
      } else {
        w.absFactor = 1;
      }

      let fxSum = 0, fySum = 0;
      for (let s = 0; s < SUB; s++) {
        // Linearize the tire force around the current slip using the secant
        // slope, then integrate wheel spin implicitly (stable at any speed).
        let sx = (w.omega * rad - vLong) / vRef / cfgT.peakSlipRatio;
        let rho = Math.hypot(sx, sy);
        const K = (fzLong * tire.secant(rho)) / (vRef * cfgT.peakSlipRatio);
        const drive = w.driven ? w.driveTorque : 0;
        const denom = inertia + h * K * rad * rad;
        const base = inertia * w.omega + h * K * vLong * rad;
        let omegaNew = (base + h * drive) / denom;
        if (brakeT > 0) {
          const dir = Math.sign(omegaNew) || Math.sign(vLong) || 1;
          const braked = (base + h * (drive - brakeT * dir)) / denom;
          omegaNew = Math.sign(braked) !== dir && dir !== 0 ? 0 : braked;
        }
        w.omega = omegaNew;

        sx = (w.omega * rad - vLong) / vRef / cfgT.peakSlipRatio;
        rho = Math.hypot(sx, sy);
        const f = tire.secant(rho);
        fxSum += fzLong * f * sx;
        fySum += -fzLat * f * sy;
      }
      let fx = fxSum / SUB;
      let fy = fySum / SUB;

      // Rolling resistance.
      fx -= cfgT.rollingResistance * surf.rolling * (cfgT.surfaceRolling?.[surf.name] ?? 1) * w.load * clamp(vLong / 0.2, -1, 1);

      w.fx = fx;
      w.fy = fy;
      w.slipRatio = (w.omega * rad - vLong) / vRef;
      w.slipAngle = Math.atan2(vLat, Math.abs(vLong));
      const sxN = w.slipRatio / cfgT.peakSlipRatio;
      w.sliding = clamp(Math.hypot(sxN, sy) - 1, 0, 3);
      // Heat builds while the tire is well past its peak and cools off once it grips again.
      w.heat = clamp(w.heat + (w.sliding > 0.5 ? Math.min(1, w.sliding - 0.4) * 2.2 : -1.3) * dt, 0, 1);
      w.spin += w.omega * dt;

      // Apply tire force at the contact patch, lifted slightly toward the CoM.
      const applyPt = _v.copy(w.contactPoint);
      const lift = ((com.x - applyPt.x) * up.x + (com.y - applyPt.y) * up.y + (com.z - applyPt.z) * up.z) * c.tireForceLift;
      applyPt.addScaledVector(up, lift);
      const F = this._force.set(0, 0, 0).addScaledVector(wheelFwd, fx).addScaledVector(wheelRight, fy);
      this.applyImpulse(F.multiplyScalar(dt), applyPt);
      // Newton's third law on dynamic ground.
      if (gb && gb.isDynamic()) {
        gb.applyImpulseAtPoint({ x: -F.x, y: -F.y, z: -F.z }, w.contactPoint, true);
      }
    }

    // ---- 5. Aerodynamics ----
    const v2 = this.speed * this.speed;
    if (this.speed > 0.1) {
      const drag = _v.copy(linvel).multiplyScalar(-c.dragCoefficient * this.speed * dt);
      body.applyImpulse(drag, true);
      const down = _v.copy(up).multiplyScalar(-c.downforceCoefficient * this.hp.downforce * v2 * dt);
      body.applyImpulse(down, true);
    }
    // Velocity the body would have after the step if nothing else touched it.
    this.damage.predict(dt);
  }

  /** Called after world.step() to capture the new transform. */
  postStep() {
    const t = this.body.translation();
    const r = this.body.rotation();
    this.position.set(t.x, t.y, t.z);
    this.quaternion.set(r.x, r.y, r.z, r.w);
    this.damage.detect(this.physics.dt);
  }

  /** Grip of a surface for this tyre compound; the EASY preset gives back part of the grass / dirt deficit. */
  surfaceGrip(surf, tireCfg) {
    const g = surf.grip * (tireCfg.surfaceGrip?.[surf.name] ?? 1);
    return g < 1 ? g + (1 - g) * this.hp.offroadAid : g;
  }

  pointVelocity(p, com, linvel, angvel, out) {
    // v + w x (p - com)
    const rx = p.x - com.x, ry = p.y - com.y, rz = p.z - com.z;
    out.set(
      linvel.x + angvel.y * rz - angvel.z * ry,
      linvel.y + angvel.z * rx - angvel.x * rz,
      linvel.z + angvel.x * ry - angvel.y * rx,
    );
    return out;
  }

  applyImpulse(imp, point) {
    this.body.applyImpulseAtPoint({ x: imp.x, y: imp.y, z: imp.z }, { x: point.x, y: point.y, z: point.z }, true);
  }

  // ---- Convenience getters for HUD / audio ----
  get rpm() {
    return this.drivetrain.rpm;
  }
  get gearLabel() {
    const d = this.drivetrain;
    const g = d.gear;
    if (g === -1) return 'R';
    if (g === 0) return 'N';
    return String(g);
  }
  get kmh() {
    return Math.abs(this.forwardSpeed) * 3.6;
  }
}
