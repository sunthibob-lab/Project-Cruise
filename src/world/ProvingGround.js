import * as THREE from 'three';
import { SURFACES, GROUP, groups } from '../physics/PhysicsWorld.js';
import { MeshBuilder } from './MeshBuilder.js';
import { buildCourse, COURSE_ZONES } from './DrivingCourse.js';

/**
 * Handling test area. A separate proving ground a kilometre south of the city with everything needed to feel
 * a car's handling and to measure it:
 *
 *   - a 700 m measured straight (ticks every 25 / 100 m, crash wall at the end) for acceleration,
 *     top speed and emergency braking
 *   - a cone slalom for quick left-right transitions
 *   - a skidpad circle and a large open drift pad with cone targets
 *   - bump strip: speed humps, a washboard, a kerb-height step and a kicker ramp
 *   - dirt, grass and concrete pads next to tarmac for comparing surfaces
 *
 * The cones are light dynamic bodies (they get knocked over, and are put back on re-entry), everything else is
 * static. `LabReadout` below measures what the player does (0-100, braking distance, lateral G, slide angle).
 */
/**
 * Wall-to-wall turning circle (m) from the radius of the path of the car's centre of mass: the circle swept by
 * the outer front corner of the body, turning about a point on the rear-axle line.
 */
export function turningCircle(cfg, rCom) {
  const rearZ = cfg.wheelMounts[2][2], frontZ = cfg.chassisOffset[2] - cfg.chassisHalfExtents[2];
  const b = rearZ - cfg.centerOfMass[2];
  const rRear = Math.sqrt(Math.max(rCom * rCom - b * b, 0.01));
  return 2 * Math.hypot(rRear + cfg.chassisHalfExtents[0], rearZ - frontZ);
}

export const LAB_ORIGIN = { x: 0, z: 1500 };
const O = LAB_ORIGIN;
const col = (hex) => new THREE.Color(hex);

function prismGeo(base, top, h, halfW) {
  // Trapezoid cross-section (in the z/y plane), extruded across x. Returns BufferGeometry and hull points.
  const P = [];
  for (const sx of [-1, 1]) P.push([sx * halfW, 0, base / 2], [sx * halfW, 0, -base / 2], [sx * halfW, h, top / 2], [sx * halfW, h, -top / 2]);
  const idx = [
    // left/right ends
    0, 1, 3, 0, 3, 2, 4, 7, 5, 4, 6, 7,
    // front (+z) slope, back (-z) slope, top, bottom
    0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3, 2, 3, 7, 2, 7, 6, 0, 4, 5, 0, 5, 1,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P.flat(), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geo: g, pts: P.flat() };
}

export class ProvingGround {
  constructor(scene, physics) {
    this.scene = scene;
    this.physics = physics;
    this.cones = [];
    this.origin = O;
    this.spawn = { position: new THREE.Vector3(O.x - 120, 0.9, O.z - 6), yaw: 0 };
    this.group = new THREE.Group();
    scene.add(this.group);
    this.plain = new MeshBuilder();
    this.mark = new MeshBuilder();
    this.build();
  }

  /** Where to start for each part of the area: [{ id, name, x, z, yaw }]. */
  zones() {
    const C = this.course;
    const at = (s) => ({ x: s.x, z: s.z, yaw: s.yaw });
    const pos = { straight: { x: this.spawn.position.x, z: this.spawn.position.z, yaw: 0 }, parking: at(C.parking.spawn), uturn: at(C.uturn.spawn), slalom: at(C.slalom.spawn), junction: at(C.junction.spawn), sweeper: at(C.sweeper.spawn), rough: at(C.rough.spawn) };
    return COURSE_ZONES.map(([id, name]) => ({ id, name, ...pos[id] }));
  }

  addBox(x, y, z, hx, hy, hz, surface) {
    return this.physics.addStaticBox(x, y, z, hx, hy, hz, surface);
  }

  build() {
    const p = this.physics, R = p.RAPIER;
    const plain = this.plain, mark = this.mark;
    const white = col(0xf2f2f2), yellow = col(0xf2c418);

    // ---- ground ----
    // Grass field (top 2 cm below the tarmac so the slab always wins the ray cast) and the asphalt slab.
    p.addStaticBox(O.x, -1.02, O.z - 300, 900, 1, 1100, SURFACES.grass);
    p.addStaticBox(O.x, -0.5, O.z - 320, 200, 0.5, 440, SURFACES.asphalt);
    // The visible field starts south of the city's boundary wall (z ~ 372), so it never overlaps (and
    // z-fights with) the city's own ground.
    const field = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1900).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x6fae4f, roughness: 1, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 }));
    field.position.set(O.x, -0.02, O.z - 150);
    field.receiveShadow = true;
    this.group.add(field);
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(400, 880).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x7d8087, roughness: 0.92 }));
    slab.position.set(O.x, 0.001, O.z - 320);
    slab.receiveShadow = true;
    this.group.add(slab);

    // ---- A. measured straight at x = -120 ----
    const sx = O.x - 120;
    mark.flat(sx - 8, 0.012, O.z - 350, 0.25, 700, white); // edge lines
    mark.flat(sx + 8, 0.012, O.z - 350, 0.25, 700, white);
    for (let d = 0; d <= 700; d += 25) {
      const big = d % 100 === 0;
      mark.flat(sx, 0.012, O.z - d, big ? 16 : 5, big ? 0.6 : 0.25, big ? yellow : white);
      if (!big) { mark.flat(sx - 6, 0.012, O.z - d, 3, 0.25, white); mark.flat(sx + 6, 0.012, O.z - d, 3, 0.25, white); }
    }
    mark.flat(sx, 0.012, O.z, 16, 1.4, white); // start line
    // crash wall at the end of the straight
    const wz = O.z - 745;
    plain.box(sx, 1.5, wz, 24, 3, 1.2, col(0xcfcfcf));
    p.addStaticBox(sx, 1.5, wz, 12, 1.5, 0.6, SURFACES.concrete);
    for (let k = -2; k <= 2; k++) plain.box(sx + k * 5, 1.5, wz + 0.62, 4.6, 0.5, 0.02, k % 2 ? yellow : col(0x222222), { sides: false });

    // ---- B. cone slalom at x = -60: 14 cones, 18 m apart ----
    mark.flat(O.x - 60, 0.012, O.z - 6, 12, 0.5, white);
    for (let k = 0; k < 14; k++) this.addCone(O.x - 60, O.z - 60 - k * 18);

    // ---- C. skidpad: a 35 m radius circle at (60, -90) ----
    const cx = O.x + 60, cz = O.z - 100;
    for (let k = 0; k < 90; k++) {
      const a = (k / 90) * Math.PI * 2;
      mark.flat(cx + Math.cos(a) * 35, 0.012, cz + Math.sin(a) * 35, 0.3, 4.4, white, -a + Math.PI / 2);
    }
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; this.addCone(cx + Math.cos(a) * 31, cz + Math.sin(a) * 31); }
    mark.flat(cx, 0.012, cz, 3, 0.3, white); mark.flat(cx, 0.012, cz, 0.3, 3, white);

    // ---- D. drift pad: 120 x 120 at (90, -250), outline + cone gates ----
    const dx = O.x + 90, dz = O.z - 270;
    for (const [x, z, w, d] of [[0, -60, 120, 0.4], [0, 60, 120, 0.4], [-60, 0, 0.4, 120], [60, 0, 0.4, 120]]) mark.flat(dx + x, 0.012, dz + z, w, d, yellow);
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; this.addCone(dx + Math.cos(a) * 22, dz + Math.sin(a) * 22); }
    this.addCone(dx, dz);

    // ---- E. bump strip at x = 150 (all rough features on tarmac) ----
    const bx = O.x + 150;
    mark.flat(bx - 6, 0.012, O.z - 190, 0.25, 380, white);
    mark.flat(bx + 6, 0.012, O.z - 190, 0.25, 380, white);
    this.addProp(bx, O.z - 40, prismGeo(4.0, 1.2, 0.07, 5.5), yellow);      // 7 cm speed hump
    this.addProp(bx, O.z - 80, prismGeo(2.4, 0.6, 0.10, 5.5), yellow);      // 10 cm short hump
    for (let k = 0; k < 24; k++) this.addProp(bx, O.z - 120 - k * 1.6, prismGeo(0.7, 0.25, 0.03, 5.5), white); // washboard
    this.addProp(bx, O.z - 190, prismGeo(1.2, 0.4, 0.12, 5.5), col(0xe8b23a)); // kerb-height step
    // Kicker ramp: rises 1.3 m over 9 m toward -z.
    {
      const len = 9, rise = 1.3, width = 5;
      const angle = Math.atan2(rise, len);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(angle, 0, 0, 'YXZ'));
      const half = new THREE.Vector3(width / 2, 0.25, Math.hypot(len, rise) / 2);
      const c = new THREE.Vector3(bx, rise / 2 - 0.25 * Math.cos(angle), O.z - 240);
      p.addStaticBoxRotated(c, half, q, SURFACES.concrete);
      const m = new THREE.Mesh(new THREE.BoxGeometry(width, 0.5, Math.hypot(len, rise)), new THREE.MeshStandardMaterial({ color: 0xe8b23a, roughness: 0.8 }));
      m.position.copy(c); m.quaternion.copy(q); m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }

    // ---- F. surface pads next to the tarmac (tops 1 cm up so they win the ray cast) ----
    const pad = (x, z, w, d, surface, color) => {
      p.addStaticBox(x, -0.49, z, w / 2, 0.5, d / 2, surface);
      plain.box(x, 0.006, z, w, 0.012, d, col(color), { sides: false });
    };
    pad(O.x - 175, O.z - 120, 40, 60, SURFACES.dirt, 0xa77b4f);
    pad(O.x - 175, O.z - 190, 40, 60, SURFACES.grass, 0x6fae4f);
    pad(O.x - 175, O.z - 260, 40, 60, SURFACES.concrete, 0xb9b9b4);
    this.addSign(O.x - 175, O.z - 85, 'DIRT'); this.addSign(O.x - 175, O.z - 155, 'GRASS'); this.addSign(O.x - 175, O.z - 225, 'CONCRETE');

    // ---- G. driving course: parking, U-turn street, tight slalom, tight intersection, high-speed corner ----
    buildCourse(this, plain, mark);

    // ---- signs ----
    this.addSign(sx - 11, O.z - 4, 'MEASURED STRAIGHT · 0-100 / BRAKING');
    this.addSign(O.x - 60, O.z - 22, 'SLALOM');
    this.addSign(cx, cz + 42, 'SKIDPAD');
    this.addSign(dx, dz + 66, 'DRIFT PAD');
    this.addSign(bx, O.z + 4, 'BUMPS · HUMPS · WASHBOARD · STEP · KICKER');

    const mk = (builder, mat, shadow = true) => {
      const mesh = new THREE.Mesh(builder.build(), mat);
      mesh.receiveShadow = true; mesh.castShadow = shadow;
      this.group.add(mesh);
    };
    mk(plain, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }));
    mk(mark, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false);
    this.buildConeMesh();
  }

  /** A sloped hump across the lane (see prismGeo) with a convex collider. */
  addBump(x, z, base, top, h, halfW, color) {
    this.addProp(x, z, prismGeo(base, top, h, halfW), color);
  }

  addProp(x, z, prism, color) {
    const p = this.physics, R = p.RAPIER;
    const pts = new Float32Array(prism.pts.map((v, i) => (i % 3 === 0 ? v + x : i % 3 === 2 ? v + z : v)));
    const col = p.world.createCollider(R.ColliderDesc.convexHull(pts).setFriction(0.8), p.staticBody);
    p.setSurface(col, SURFACES.asphalt);
    const m = new THREE.Mesh(prism.geo, new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide }));
    m.position.set(x, 0, z);
    m.receiveShadow = m.castShadow = true;
    this.group.add(m);
  }

  addCone(x, z) {
    const p = this.physics, R = p.RAPIER;
    const body = p.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, 0.26, z).setLinearDamping(0.3).setAngularDamping(0.6).setCanSleep(true));
    p.world.createCollider(
      R.ColliderDesc.cylinder(0.25, 0.17).setMass(2.5).setFriction(0.7).setRestitution(0.15).setCollisionGroups(groups(GROUP.PROP, GROUP.STATIC | GROUP.VEHICLE)),
      body,
    );
    this.cones.push({ body, home: new THREE.Vector3(x, 0.26, z), moved: true });
  }

  buildConeMesh() {
    const geo = new THREE.ConeGeometry(0.2, 0.5, 12).translate(0, 0, 0);
    this.coneMesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6 }), this.cones.length);
    this.coneMesh.castShadow = true;
    this.coneMesh.frustumCulled = false;
    this.group.add(this.coneMesh);
    this.syncCones(true);
  }

  syncCones(force = false) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    this.cones.forEach((c, i) => {
      if (!force && c.body.isSleeping() && !c.moved) return;
      const t = c.body.translation(), r = c.body.rotation();
      q.set(r.x, r.y, r.z, r.w);
      pos.set(t.x, t.y, t.z);
      m.compose(pos, q, one);
      this.coneMesh.setMatrixAt(i, m);
      c.moved = !c.body.isSleeping();
      this.coneDirty = true;
    });
    if (this.coneDirty) { this.coneMesh.instanceMatrix.needsUpdate = true; this.coneDirty = false; }
  }

  /** Stand all cones back up where they started. */
  resetCones() {
    for (const c of this.cones) {
      c.body.setTranslation(c.home, true);
      c.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      c.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      c.moved = true;
    }
    this.syncCones(true);
  }

  update() {
    this.syncCones();
  }

  addSign(x, z, text) {
    if (typeof document === 'undefined') return;
    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 128;
    const g = cv.getContext('2d');
    g.fillStyle = 'rgba(20,24,30,0.88)'; g.fillRect(0, 0, 1024, 128);
    g.strokeStyle = '#4fd1ff'; g.lineWidth = 6; g.strokeRect(3, 3, 1018, 122);
    g.fillStyle = '#ffffff'; g.font = 'bold 54px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 512, 66, 980);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 0.94), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide }));
    mesh.position.set(x, 3.2, z);
    this.group.add(mesh);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x555a62 });
    for (const s of [-3.4, 3.4]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2), postMat);
      post.position.set(x + s, 1.6, z);
      this.group.add(post);
    }
  }
}

/**
 * Live measurements while driving in the test area: 0-100 and 0-60, top speed, emergency-stop distance and
 * average deceleration, peak lateral G, current and best slide (drift) angle and duration.
 */
export class LabReadout {
  constructor() {
    this.reset();
  }
  reset() {
    this.launch = { armed: true, t: 0, running: false, t60: null, t100: null, top: 0 };
    this.stop = { active: false, v0: 0, p0: new THREE.Vector3(), t: 0, dist: null, avg: null, from: null };
    this.latPeak = 0; this.latHold = 0;
    this.slipPeak = 0;
    this.slide = { t: 0, best: 0, angle: 0 };
    this.turn = { now: null, best: null };
  }

  update(dt, v) {
    const L = this.launch, S = this.stop;
    const kmh = v.kmh, fwd = v.forwardSpeed;
    // ---- acceleration run: from standstill with the throttle down ----
    if (kmh < 2 && v.throttle < 0.1) { L.armed = true; L.running = false; }
    if (L.armed && !L.running && v.input.throttle > 0.3 && kmh < 6) { L.running = true; L.armed = false; L.t = 0; L.t60 = L.t100 = null; L.top = 0; }
    if (L.running) {
      L.t += dt;
      L.top = Math.max(L.top, kmh);
      if (L.t60 === null && kmh >= 60) L.t60 = L.t;
      if (L.t100 === null && kmh >= 100) L.t100 = L.t;
      if (v.input.throttle < 0.2 && L.t > 1) L.running = false;
      if (L.t > 40) L.running = false;
    }
    // ---- emergency stop: brake pedal down from speed ----
    if (!S.active && v.input.brake > 0.6 && fwd > 8) { S.active = true; S.v0 = fwd; S.p0.copy(v.position); S.t = 0; S.from = fwd * 3.6; }
    if (S.active) {
      S.t += dt;
      if (fwd < 0.4) {
        S.dist = v.position.distanceTo(S.p0); S.avg = S.v0 / Math.max(S.t, 0.01) / 9.81; S.active = false;
      } else if (v.input.brake < 0.2) S.active = false;
    }
    // ---- turning circle: kerb-to-kerb diameter while turning slowly on (nearly) full lock ----
    const yaw = Math.abs(v.body.angvel().y);
    if (v.speed > 0.6 && v.speed < 7 && yaw > 0.12 && Math.abs(v.steerInput) > 0.9) {
      const d = turningCircle(v.cfg, v.speed / yaw);
      this.turn.now = this.turn.now === null ? d : this.turn.now + (d - this.turn.now) * Math.min(1, dt * 4);
      if (this.turn.best === null || this.turn.now < this.turn.best) this.turn.best = this.turn.now;
    } else if (Math.abs(v.steerInput) < 0.5) this.turn.now = null;
    // ---- cornering ----
    const lat = Math.abs(v.localAccel.x) / 9.81;
    if (v.speed < 2) { this.latPeak = 0; this.slipPeak = 0; }
    this.latHold -= dt;
    if (lat > this.latPeak || this.latHold <= 0) { this.latPeak = lat > this.latPeak ? lat : this.latPeak * 0.995; if (lat >= this.latPeak) this.latHold = 3; }
    const slip = Math.abs(v.bodySlipAngle);
    this.slide.angle = slip;
    if (v.speed > 4 && slip > 0.26) { this.slide.t += dt; this.slide.best = Math.max(this.slide.best, this.slide.t); this.slipPeak = Math.max(this.slipPeak, slip); }
    else if (slip < 0.12) this.slide.t = 0;
  }

  lines(v) {
    const L = this.launch, S = this.stop;
    const f = (x, d = 2) => (x === null || x === undefined ? '—' : x.toFixed(d));
    return [
      `<b>0–60</b> ${f(L.t60)} s &nbsp; <b>0–100</b> ${f(L.t100)} s &nbsp; <b>top</b> ${L.top.toFixed(0)} km/h${L.running ? ' <i>(running)</i>' : ''}`,
      `<b>Brake</b> from ${S.from ? S.from.toFixed(0) : '—'} km/h: ${f(S.dist, 1)} m, avg ${f(S.avg)} g${S.active ? ' <i>(braking)</i>' : ''}`,
      `<b>Turning circle</b> ${this.turn.now === null ? '— <i>(full lock, slowly)</i>' : `${f(this.turn.now, 1)} m`} &nbsp; <b>tightest</b> ${f(this.turn.best, 1)} m`,
      `<b>Handling</b> ${v.hp?.label ?? 'Normal'}${v.escActive ? ' &nbsp; <i>stability control</i>' : ''}${v.tcsActive ? ' &nbsp; <i>traction control</i>' : ''}`,
      `<b>Lateral</b> ${(Math.abs(v.localAccel.x) / 9.81).toFixed(2)} g (peak ${this.latPeak.toFixed(2)}) &nbsp; <b>Slide</b> ${((this.slide.angle * 180) / Math.PI).toFixed(0)}° &nbsp; <b>drift</b> ${this.slide.t.toFixed(1)} s (best ${this.slide.best.toFixed(1)} s)`,
    ];
  }
}
