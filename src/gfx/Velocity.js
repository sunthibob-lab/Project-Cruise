import * as THREE from 'three';
import { pass } from './Bloom.js';

/**
 * Velocity buffer: how far every pixel moved on the screen since the last frame, for the motion blur (Film.js).
 * The street comes from the depth buffer: each pixel's place in the world, looked at with the camera of the frame
 * before. Pixels inside the box round a nearby car (traffic, police, rivals) move along with that car. Pixels inside
 * the box round the player's car never blur; only what sticks out of it (an open door, a mirror) is drawn in.
 * r, g: movement across the shutter time in screen widths / heights; b: 1 on the player's car; a: distance in metres.
 */
const CARS = 12, NEAR = 130;
const MAX_BLUR = 0.05; // of the screen width

const mat4s = () => Array.from({ length: CARS }, () => new THREE.Matrix4());

export class Velocity {
  constructor(renderer) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.world = pass(`uniform highp sampler2D tDepth; uniform mat4 uUnproject, uPrev, uOwn, uBox[${CARS}], uMove[${CARS}]; uniform int uCars; uniform float uScale, uAspect;
      void main() {
        vec4 p = uUnproject * vec4(vUv * 2.0 - 1.0, texture2D(tDepth, vUv).x * 2.0 - 1.0, 1.0);
        vec4 P = vec4(p.xyz / p.w, 1.0); // seen from the camera
        vec3 o = abs((uOwn * P).xyz);
        if (max(o.x, max(o.y, o.z)) < 1.0) { gl_FragColor = vec4(0.0, 0.0, 1.0, -P.z); return; }
        vec4 q = uPrev * P;
        for (int i = 0; i < ${CARS}; i++) {
          if (i >= uCars) break;
          vec3 b = abs((uBox[i] * P).xyz);
          if (max(b.x, max(b.y, b.z)) < 1.0) { q = uMove[i] * P; break; }
        }
        vec2 v = q.w > 0.05 ? (vUv - (q.xy / q.w * 0.5 + 0.5)) * uScale : vec2(0.0);
        float len = length(v * vec2(1.0, 1.0 / uAspect));
        gl_FragColor = vec4(v * min(1.0, ${MAX_BLUR.toFixed(3)} / max(len, 1e-6)), 0.0, -P.z);
      }`, {
      tDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uOwn: { value: new THREE.Matrix4() },
      uBox: { value: mat4s() }, uMove: { value: mat4s() }, uCars: { value: 0 }, uScale: { value: 0 }, uAspect: { value: 1 },
    });
    this.sharp = new THREE.ShaderMaterial({
      uniforms: { tDepth: this.world.uniforms.tDepth, uPx: { value: new THREE.Vector2() }, uRange: { value: new THREE.Vector2() } },
      vertexShader: 'varying float vDist; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vDist = -p.z; gl_Position = projectionMatrix * p; }',
      fragmentShader: `varying float vDist; uniform highp sampler2D tDepth; uniform vec2 uPx, uRange;
        void main() {
          float d = uRange.x * uRange.y / (uRange.y - texture2D(tDepth, gl_FragCoord.xy * uPx).x * (uRange.y - uRange.x));
          if (vDist > d + 0.06) discard; // behind a post or another car
          gl_FragColor = vec4(0.0, 0.0, 1.0, vDist);
        }`,
      depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    });
    this.scene = new THREE.Scene(); // borrows the player's car, without taking it out of the game's scene
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.overrideMaterial = this.sharp;
    this.hidden = [];

    this.poses = new WeakMap(); // vehicle -> { m, tick }
    this.tick = 0;
    this.vp = new THREE.Matrix4();
    this.prevVp = new THREE.Matrix4();
    this.camPos = new THREE.Vector3();
    this.camDir = new THREE.Vector3();
    this.moving = false;
    this.near = [];
    this._m = new THREE.Matrix4();
    this._i = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._d = new THREE.Vector3();
    this._one = new THREE.Vector3(1, 1, 1);
  }

  /**
   * Note where the camera and the cars are now: once per game frame, drawn or not.
   * cars: [{ vehicle }], alpha: between their last two physics steps, dt: game time since the last call (0 = paused).
   */
  track(camera, cars, alpha, dt) {
    camera.updateMatrixWorld();
    const first = this.tick++ === 0;
    this.prevVp.copy(this.vp);
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // A cut (another camera, a reset, looking back) is not a movement.
    const jump = camera.position.distanceTo(this.camPos), turn = camera.getWorldDirection(this._d).dot(this.camDir);
    this.camPos.copy(camera.position);
    this.camDir.copy(this._d);
    this.dt = dt;
    this.moving = !first && dt > 0 && jump < 1.5 + 110 * dt && turn > 0.8;

    this.near.length = 0;
    for (const { vehicle: v } of cars) {
      const d = v.position.distanceTo(camera.position);
      if (d > NEAR) continue;
      let pose = this.poses.get(v);
      if (!pose) this.poses.set(v, (pose = { m: new THREE.Matrix4(), prev: new THREE.Matrix4(), tick: -1 }));
      pose.prev.copy(pose.m);
      pose.m.compose(this._p.lerpVectors(v.prevPosition, v.position, alpha), this._q.slerpQuaternions(v.prevQuaternion, v.quaternion, alpha), this._one);
      if (pose.tick === this.tick - 1 && this._d.dot(this._p.subVectors(v.position, camera.position)) > -8) this.near.push({ v, pose, d }); // not those behind the camera
      pose.tick = this.tick;
    }
    this.near.sort((a, b) => a.d - b.d);
  }

  /** Fill the buffer for the frame just drawn. shutter: seconds of movement to show. car: the player's CarVisual. */
  render(draw, frame, camera, shutter, { group, cfg, wheelPivots }, firstPerson) {
    const u = this.world.uniforms, r = this.renderer;
    if (this.target.width !== frame.width || this.target.height !== frame.height) this.target.setSize(frame.width, frame.height);
    u.tDepth.value = frame.depthTexture;
    u.uUnproject.value.copy(camera.projectionMatrixInverse);
    u.uPrev.value.multiplyMatrices(this.prevVp, camera.matrixWorld);
    u.uScale.value = shutter / this.dt;
    u.uAspect.value = camera.aspect;
    const own = group.matrixWorld, he = cfg.chassisHalfExtents;
    const ground = Math.min(...wheelPivots.map((w) => w.pivot.position.y)) - cfg.wheelRadius;
    this.box(u.uOwn.value, cfg, ground + 0.01, this._i.copy(own).invert().multiply(camera.matrixWorld));
    const n = (u.uCars.value = Math.min(CARS, this.near.length));
    for (let i = 0; i < n; i++) {
      const { v, pose } = this.near[i], toCar = this._i.copy(pose.m).invert().multiply(camera.matrixWorld);
      u.uMove.value[i].multiplyMatrices(this.prevVp, pose.prev).multiply(toCar);
      const w = v.wheels[0];
      this.box(u.uBox.value[i], v.cfg, w.mount.y - w.length - v.cfg.wheelRadius + 0.05, toCar);
    }
    draw(this.world, frame, this.target);

    this.sharp.uniforms.uPx.value.set(1 / frame.width, 1 / frame.height);
    this.sharp.uniforms.uRange.value.set(camera.near, camera.far);
    // Drawn in: only the parts with their middle outside the body (nearly all of the car is inside the box).
    // Never flames and glows; from the driver's seat no glass either, the street behind it has to blur.
    this._i.copy(own).invert();
    group.traverseVisible((o) => {
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m) return;
      let out = o.isMesh && !o.isInstancedMesh && m.blending !== THREE.AdditiveBlending && !(firstPerson && (m.transparent || m.transmission > 0));
      if (out) {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        const c = this._p.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld).applyMatrix4(this._i);
        out = Math.abs(c.x) > he[0] + 0.03 || Math.abs(c.z) > he[2] + 0.1 || c.y > he[1] + 1;
      }
      if (!out) this.hidden.push(o);
    });
    for (const o of this.hidden) o.layers.disable(0);
    this.scene.children[0] = group;
    r.setRenderTarget(this.target);
    r.render(this.scene, camera);
    this.scene.children.length = 0;
    for (const o of this.hidden) o.layers.enable(0);
    this.hidden.length = 0;
  }

  /** The box round a car, as a matrix from the camera to -1..1. y0: its floor, just above the road. The air in it has no pixels. */
  box(out, cfg, y0, toCar) {
    const he = cfg.chassisHalfExtents, y1 = he[1] + 1.1;
    out.makeScale(1 / (he[0] + 0.25), 2 / (y1 - y0), 1 / (he[2] + 0.3)).multiply(this._m.makeTranslation(0, -(y0 + y1) / 2, 0)).multiply(toCar);
  }
}
