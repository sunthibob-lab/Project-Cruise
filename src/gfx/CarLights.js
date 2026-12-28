import * as THREE from 'three';
import { GFX, bakeLampMap } from './WorldLight.js';

/**
 * Lights that belong to the world and the cars: the baked street-lamp map, the player's headlight beams and
 * tail-light glow (shared uniforms, see WorldLight.js), and what every car leaves on the road: a soft contact
 * shadow at all hours, and pools of white and red light ahead and behind at night (instanced quads).
 */

const WARM = new THREE.Color(1.0, 0.74, 0.46);

/** Bake the street lamps, shop signs and service forecourts into one light map. */
export function bakeCityLights(city, places) {
  const lamps = city.lampPositions.map(([x, z, rot]) => ({ x: x - Math.sin(rot) * 1.5, z: z - Math.cos(rot) * 1.5, r: 15, color: WARM, head: true }));
  for (const s of city.signSpots || []) lamps.push({ x: s.x, z: s.z, r: 9, color: s.color, i: 0.55 });
  for (const p of places) if (p.normal) lamps.push({ x: p.x + p.normal.x * 14, z: p.z + p.normal.z * 14, r: 26, color: new THREE.Color(0.8, 0.9, 1), i: 0.8 });
  return bakeLampMap(lamps);
}

function blob(draw) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const g = c.getContext('2d'), img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const v = Math.max(0, Math.min(1, draw((x + 0.5) / 32 - 1, 1 - (y + 0.5) / 64))), i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = v * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

export class CarLights {
  constructor(scene, max = 96) {
    this.max = max;
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mk = (map, opts) => {
      const m = new THREE.InstancedMesh(quad, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...opts }), max);
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = 2;
      scene.add(m);
      return m;
    };
    const box = (u, v, k) => (1 - THREE.MathUtils.smoothstep(Math.abs(u), k, 1)) * (1 - THREE.MathUtils.smoothstep(Math.abs(v), k + 0.12, 1));
    this.shadow = mk(blob((u, v) => box(u, v, 0.5) ** 1.5), { color: 0x000000, opacity: 0.62 });
    const add = { blending: THREE.AdditiveBlending, toneMapped: false, fog: false };
    // v = -1 at the bumper, 1 far ahead
    this.beam = mk(blob((u, v) => { const d = (v + 1) / 2, w = 0.28 + 0.72 * d; return Math.exp(-((u / w) ** 2) * 3.5) * Math.min(1, d * 9) * (1 - d) ** 1.6; }), add);
    this.red = mk(blob((u, v) => Math.max(0, 1 - Math.hypot(u, v)) ** 2), add);
    this._m = new THREE.Matrix4();
    this._o = new THREE.Matrix4();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._iq = new THREE.Quaternion();
    this._c = new THREE.Color();
    this._v = new THREE.Vector3();
  }

  /** The player's lamps: beams that light everything ahead, dimmer or dark when a lamp is broken. */
  player(visual, vehicle) {
    const on = GFX.uNight.value, g = visual.group, d = visual.dims;
    const states = visual.damage?.lightState || {};
    const lamp = (n) => ([1, 0.45, 0][states[n] ?? 0] ?? 1);
    GFX.uHeadOn.value.set(lamp('headlightL') * on, lamp('headlightR') * on);
    const f = GFX.uHeadDir.value.set(0, 0, -1).applyQuaternion(g.quaternion);
    const L = d.length / 2, w = d.halfWidth * 0.72;
    GFX.uHeadPos.value[0].set(-w, 0.12, -L).applyQuaternion(g.quaternion).add(g.position);
    GFX.uHeadPos.value[1].set(w, 0.12, -L).applyQuaternion(g.quaternion).add(g.position);
    GFX.uTailPos.value.copy(g.position).addScaledVector(f, -L - 0.1);
    GFX.uTailOn.value = on * (vehicle.brake > 0.05 ? 1.6 : 0.45) * 0.5 * (lamp('taillightL') + lamp('taillightR'));
  }

  /** Marks on the road under and around each car. player: { visual, vehicle } */
  update(player, cars, alpha) {
    this.player(player.visual, player.vehicle);
    const on = GFX.uNight.value;
    let n = 0, lit = 0;
    const put = (pos, quat, hw, hl, y0, brake, isPlayer) => {
      if (n >= this.max) return;
      this._m.compose(pos, quat, this._s.set(1, 1, 1));
      const lay = (mesh, i, sx, sz, z, dy) => mesh.setMatrixAt(i, this._o.makeScale(sx, 1, sz).setPosition(0, y0 + dy, z).premultiply(this._m));
      lay(this.shadow, n++, hw * 2.5, hl * 2.24, 0, 0.035);
      if (on < 0.01 || isPlayer) return;
      lay(this.beam, lit, 7.5, 15, -hl - 7.2, 0.05);
      this.beam.setColorAt(lit, this._c.setRGB(1, 0.93, 0.8).multiplyScalar(0.34 * on));
      lay(this.red, lit, 5, 5, hl + 1.2, 0.05);
      this.red.setColorAt(lit++, this._c.setRGB(1, 0.05, 0.03).multiplyScalar((brake ? 0.5 : 0.17) * on));
    };
    const g = player.visual.group, up = this._v.set(0, 1, 0).applyQuaternion(g.quaternion).y;
    if (up > 0.6 && player.vehicle.wheels.some((w) => w.contact)) put(g.position, g.quaternion, player.visual.dims.halfWidth, player.visual.dims.length / 2, player.visual.dims.groundY, false, true);
    for (const c of cars) {
      const v = c.vehicle, he = v.cfg.chassisHalfExtents;
      this._p.lerpVectors(v.prevPosition, v.position, alpha);
      this._iq.slerpQuaternions(v.prevQuaternion, v.quaternion, alpha);
      if (this._v.set(0, 1, 0).applyQuaternion(this._iq).y < 0.8) continue;
      const w = v.wheels[0], y0 = w ? w.mount.y - w.length - v.cfg.wheelRadius : -0.6;
      put(this._p, this._iq, he[0], he[2], y0, v.brake > 0.05 || c.braking, false);
    }
    this.shadow.count = n;
    this.beam.count = this.red.count = lit;
    this.beam.visible = this.red.visible = lit > 0;
    for (const m of [this.shadow, this.beam, this.red]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}
