import * as THREE from 'three';
import { lampMaterial } from '../gfx/Glow.js';
import { limitShadow, sortNear } from '../gfx/NearCopies.js';
import { MODELS, wheelModel } from './TrafficModels.js';

const MAX_PER_STYLE = 64;
const WHEEL_DETAIL = 40; // metres from the camera beyond which a plain wheel looks the same

/**
 * Draws all traffic cars with a few instanced draw calls per vehicle type:
 * body paint, details, brake lights, turn signals (left / right, blinking) and
 * the police light bar. Wheels of all types share two instanced meshes, a detailed and a plain one.
 * Cars that can neither be seen nor throw a shadow into the picture are left out, and the shadow map only takes the
 * near ones: they come first in every mesh.
 */
export class TrafficRenderer {
  /** maxPerStyle: instances available per vehicle style (the parked cars pass their own count); parked: lamps off. */
  constructor(scene, maxPerStyle = MAX_PER_STYLE, parked = false) {
    this.max = maxPerStyle;
    this.scene = scene;
    const paintMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.3, flatShading: true });
    const detailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2, flatShading: true });
    const lightMat = parked ? lampMaterial(1, 0.1) : lampMaterial(1.1, 2.6);
    const headMat = parked ? lampMaterial(0.5, 0.03) : lampMaterial(0.9, 4);
    const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true });

    const mk = (geo, mat, n, shadow, color = true) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.count = 0;
      m.frustumCulled = false; // instances span the whole city
      m.castShadow = shadow;
      m.receiveShadow = true;
      if (color) m.setColorAt(0, new THREE.Color());
      scene.add(m);
      return m;
    };
    this.styles = {};
    for (const [name, build] of Object.entries(MODELS)) {
      const g = build();
      const st = {
        paint: mk(g.paint, paintMat, this.max, true),
        detail: mk(g.detail, detailMat, this.max, false, false),
        lights: mk(g.lights, lightMat, this.max, false),
        heads: mk(g.heads, headMat, this.max, false, false),
        sigL: mk(g.sigL, lightMat, this.max, false),
        sigR: mk(g.sigR, lightMat, this.max, false),
      };
      if (g.barL) {
        st.barL = mk(g.barL, lightMat, this.max, false);
        st.barR = mk(g.barR, lightMat, this.max, false);
        st.barBase = mk(g.barBase, detailMat, this.max, false, false);
      }
      this.styles[name] = st;
    }
    this.wheels = mk(wheelModel(), wheelMat, this.max * 4 * 2, true, false);
    this.wheelsFar = mk(wheelModel(true), wheelMat, this.max * 4 * 2, true, false);
    for (const m of [...Object.values(this.styles).map((s) => s.paint), this.wheels, this.wheelsFar]) limitShadow(m);
    this.list = [];

    this._m = new THREE.Matrix4();
    this._w = new THREE.Matrix4();
    this._pos = new THREE.Vector3();
    this._quat = new THREE.Quaternion();
    this._one = new THREE.Vector3(1, 1, 1);
    this._wq = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._ws = new THREE.Vector3();
    this._wp = new THREE.Vector3();
    this._c = new THREE.Color();
    this.time = 0;
  }

  /** camera: leave out what it can't see, beyond `range` metres too (without a camera all cars are drawn). */
  update(cars, alpha, dt = 1 / 60, camera = null, range = camera?.far) {
    this.time += dt;
    const blink = Math.floor(this.time * 2.6) % 2 === 0;
    const flash = Math.floor(this.time * 5) % 2 === 0;
    const counts = {};
    let wheelCount = 0, wheelFar = 0, seen = 0;
    const list = camera ? this.list : cars, shadows = camera ? sortNear(cars, list, camera, range, (c) => c.vehicle.position.x, (c) => c.vehicle.position.z) : cars.length;
    for (const st of Object.values(this.styles)) st.paint.userData.shadowCount = 0;
    this.wheels.userData.shadowCount = this.wheelsFar.userData.shadowCount = 0;
    for (const car of list) {
      const v = car.vehicle, casts = seen++ < shadows, plain = camera && v.position.distanceTo(camera.position) > WHEEL_DETAIL;
      const st = this.styles[car.style];
      if (!st) continue;
      const i = (counts[car.style] = counts[car.style] || 0);
      counts[car.style]++;
      if (i >= this.max) continue;
      if (casts) st.paint.userData.shadowCount = i + 1;
      this._pos.lerpVectors(v.prevPosition, v.position, alpha);
      this._quat.slerpQuaternions(v.prevQuaternion, v.quaternion, alpha);
      const m = this._m.compose(this._pos, this._quat, this._one);
      st.paint.setMatrixAt(i, m);
      st.detail.setMatrixAt(i, m);
      st.lights.setMatrixAt(i, m);
      st.heads.setMatrixAt(i, m);
      st.sigL.setMatrixAt(i, m);
      st.sigR.setMatrixAt(i, m);
      st.paint.setColorAt(i, this._c.set(car.color));
      const b = v.brake > 0.05 || car.braking ? 1.0 : 0.28;
      st.lights.setColorAt(i, this._c.setRGB(b, b, b));
      const hz = car.hazard;
      const on = blink ? 1 : 0.12;
      st.sigL.setColorAt(i, this._c.setScalar(hz || car.signal === 'left' ? on : 0.12));
      st.sigR.setColorAt(i, this._c.setScalar(hz || car.signal === 'right' ? on : 0.12));
      if (st.barL) {
        st.barL.setMatrixAt(i, m);
        st.barR.setMatrixAt(i, m);
        st.barBase.setMatrixAt(i, m);
        const lit = car.siren;
        st.barL.setColorAt(i, lit ? (flash ? this._c.setRGB(1, 0.05, 0.05) : this._c.setRGB(0.25, 0.02, 0.02)) : this._c.setRGB(0.25, 0.04, 0.04));
        st.barR.setColorAt(i, lit ? (flash ? this._c.setRGB(0.05, 0.12, 0.25) : this._c.setRGB(0.1, 0.3, 1)) : this._c.setRGB(0.04, 0.06, 0.25));
      }

      const sr = v.cfg.wheelRadius / 0.34, sw = v.cfg.wheelWidth / 0.24;
      this._ws.set(sw, sr, sr);
      for (const w of v.wheels) {
        this._e.set(-w.spin, w.steer, 0);
        this._wq.setFromEuler(this._e);
        this._w.compose(this._wp.set(w.mount.x, w.mount.y - w.length, w.mount.z), this._wq, this._ws);
        if (plain) this.wheelsFar.setMatrixAt(wheelFar++, this._w.premultiply(m));
        else this.wheels.setMatrixAt(wheelCount++, this._w.premultiply(m));
      }
      if (casts) { this.wheels.userData.shadowCount = wheelCount; this.wheelsFar.userData.shadowCount = wheelFar; }
    }
    for (const [name, st] of Object.entries(this.styles)) {
      const n = Math.min(counts[name] || 0, this.max);
      for (const mesh of Object.values(st)) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
    this.wheels.count = Math.min(wheelCount, this.wheels.instanceMatrix.count);
    this.wheels.instanceMatrix.needsUpdate = true;
    this.wheelsFar.count = Math.min(wheelFar, this.wheelsFar.instanceMatrix.count);
    this.wheelsFar.instanceMatrix.needsUpdate = true;
  }
}
