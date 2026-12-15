import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { extrudeProfile } from '../vehicle/CarVisual.js';

const MAX_PER_STYLE = 64;

function part(geo, color, { x = 0, y = 0, z = 0, rx = 0 } = {}) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  g.clearGroups();
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
const box = (w, h, d, color, o) => part(new THREE.BoxGeometry(w, h, d), color, o);

const GLASS = 0x27333f, TRIM = 0x1e2024, LAMP = 0xfff4d6, RED = 0xff2a18;

function sedanGeometry() {
  const paint = [
    part(extrudeProfile([[-2.12, -0.3], [2.06, -0.3], [2.16, -0.04], [2.0, 0.16], [1.05, 0.27], [-1.65, 0.3], [-2.1, 0.26], [-2.16, -0.06]], 1.78, 0.05), 0xffffff),
    box(1.4, 0.05, 1.25, 0xffffff, { y: 0.79, z: 0.25 }),
    box(0.06, 0.5, 0.06, 0xffffff, { x: -0.72, y: 0.53, z: -0.66, rx: -0.6 }),
    box(0.06, 0.5, 0.06, 0xffffff, { x: 0.72, y: 0.53, z: -0.66, rx: -0.6 }),
  ];
  const detail = [
    part(extrudeProfile([[1.0, 0.26], [0.3, 0.76], [-0.9, 0.78], [-1.6, 0.3]], 1.5, 0.03), GLASS),
    box(0.9, 0.12, 0.05, TRIM, { y: -0.08, z: -2.17 }),
    box(1.7, 0.16, 0.1, TRIM, { y: -0.2, z: 2.19 }),
    box(1.75, 0.14, 0.1, TRIM, { y: -0.22, z: -2.12 }),
    box(0.34, 0.08, 0.05, LAMP, { x: -0.62, y: 0.07, z: -2.12 }),
    box(0.34, 0.08, 0.05, LAMP, { x: 0.62, y: 0.07, z: -2.12 }),
  ];
  const lights = [box(0.4, 0.1, 0.05, RED, { x: -0.6, y: 0.12, z: 2.2 }), box(0.4, 0.1, 0.05, RED, { x: 0.6, y: 0.12, z: 2.2 })];
  return { paint: mergeGeometries(paint), detail: mergeGeometries(detail), lights: mergeGeometries(lights) };
}

function vanGeometry() {
  const paint = [
    part(extrudeProfile([[-2.45, -0.3], [2.38, -0.3], [2.5, 0.0], [2.42, 0.42], [1.85, 0.6], [1.25, 1.42], [-2.45, 1.45]], 1.92, 0.05), 0xffffff),
  ];
  const ws = Math.hypot(0.6, 0.82);
  const detail = [
    box(1.72, ws, 0.04, GLASS, { y: 1.01, z: -1.58, rx: Math.atan2(0.6, 0.82) }),
    box(0.04, 0.5, 0.75, GLASS, { x: -0.965, y: 1.05, z: -0.85 }),
    box(0.04, 0.5, 0.75, GLASS, { x: 0.965, y: 1.05, z: -0.85 }),
    box(1.0, 0.18, 0.05, TRIM, { y: 0.12, z: -2.49 }),
    box(1.9, 0.18, 0.1, TRIM, { y: -0.2, z: 2.48 }),
    box(1.9, 0.18, 0.1, TRIM, { y: -0.2, z: -2.42 }),
    box(0.34, 0.12, 0.05, LAMP, { x: -0.68, y: 0.28, z: -2.45 }),
    box(0.34, 0.12, 0.05, LAMP, { x: 0.68, y: 0.28, z: -2.45 }),
    box(0.02, 1.2, 0.02, TRIM, { y: 0.6, z: 2.47 }), // rear door split
  ];
  const lights = [box(0.14, 0.4, 0.05, RED, { x: -0.86, y: 0.45, z: 2.47 }), box(0.14, 0.4, 0.05, RED, { x: 0.86, y: 0.45, z: 2.47 })];
  return { paint: mergeGeometries(paint), detail: mergeGeometries(detail), lights: mergeGeometries(lights) };
}

function wheelGeometry() {
  const r = 0.34, w = 0.24;
  const tire = new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.012, 8).rotateZ(Math.PI / 2);
  const spoke = new THREE.BoxGeometry(w + 0.02, r * 1.15, 0.06);
  const spoke2 = new THREE.BoxGeometry(w + 0.02, 0.06, r * 1.15);
  return mergeGeometries([part(tire, 0x18181a), part(rim, 0xaeb3ba), part(spoke, 0x8d9299), part(spoke2, 0x8d9299)]);
}

/** Draws all traffic cars with a handful of instanced draw calls. */
export class TrafficRenderer {
  constructor(scene) {
    this.scene = scene;
    const paintMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.25, flatShading: true });
    const detailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2, flatShading: true });
    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, flatShading: true });

    const mk = (geo, mat, n, shadow) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.count = 0;
      m.frustumCulled = false; // instances span the whole city
      m.castShadow = shadow;
      m.receiveShadow = true;
      scene.add(m);
      return m;
    };
    this.styles = {};
    for (const [name, build] of [['sedan', sedanGeometry], ['van', vanGeometry]]) {
      const g = build();
      this.styles[name] = {
        paint: mk(g.paint, paintMat, MAX_PER_STYLE, true),
        detail: mk(g.detail, detailMat, MAX_PER_STYLE, false),
        lights: mk(g.lights, lightMat, MAX_PER_STYLE, false),
      };
      // Allocate instance colors.
      this.styles[name].paint.setColorAt(0, new THREE.Color());
      this.styles[name].lights.setColorAt(0, new THREE.Color());
    }
    this.wheels = mk(wheelGeometry(), wheelMat, MAX_PER_STYLE * 2 * 4, true);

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
  }

  update(cars, alpha) {
    const counts = { sedan: 0, van: 0 };
    let wheelCount = 0;
    for (const car of cars) {
      const v = car.vehicle;
      const st = this.styles[car.style];
      const i = counts[car.style]++;
      if (i >= MAX_PER_STYLE) continue;
      this._pos.lerpVectors(v.prevPosition, v.position, alpha);
      this._quat.slerpQuaternions(v.prevQuaternion, v.quaternion, alpha);
      const m = this._m.compose(this._pos, this._quat, this._one);
      st.paint.setMatrixAt(i, m);
      st.detail.setMatrixAt(i, m);
      st.lights.setMatrixAt(i, m);
      st.paint.setColorAt(i, this._c.set(car.color));
      const b = v.brake > 0.05 ? 1.0 : 0.28;
      st.lights.setColorAt(i, this._c.setRGB(b, b, b));

      const scale = v.cfg.wheelRadius / 0.34;
      this._ws.set(1, scale, scale);
      for (const w of v.wheels) {
        this._e.set(-w.spin, w.steer, 0);
        this._wq.setFromEuler(this._e);
        this._w.compose(this._wp.set(w.mount.x, w.mount.y - w.length, w.mount.z), this._wq, this._ws);
        this.wheels.setMatrixAt(wheelCount++, this._w.premultiply(m));
      }
    }
    for (const [name, st] of Object.entries(this.styles)) {
      const n = Math.min(counts[name], MAX_PER_STYLE);
      for (const k of ['paint', 'detail', 'lights']) {
        st[k].count = n;
        st[k].instanceMatrix.needsUpdate = true;
      }
      if (st.paint.instanceColor) st.paint.instanceColor.needsUpdate = true;
      if (st.lights.instanceColor) st.lights.instanceColor.needsUpdate = true;
    }
    this.wheels.count = wheelCount;
    this.wheels.instanceMatrix.needsUpdate = true;
  }
}
