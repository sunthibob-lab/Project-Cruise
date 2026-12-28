import * as THREE from 'three';
import { GFX, bakeLampMap } from './WorldLight.js';
import { setCityLights, setCarLights } from './LightGrid.js';
import { shopLight } from '../world/Buildings.js';

/**
 * Lights that belong to the world and the cars: every street lamp, sign and lit shop window as a light in the grid
 * (LightGrid.js), the player's headlight beams and tail-light glow (shared uniforms, see WorldLight.js), the head
 * and tail lamps of traffic nearby, and the soft contact shadow under each car at all hours (instanced quads).
 */

const WHITE = new THREE.Color(1, 1, 1), WARM = new THREE.Color(1.0, 0.7, 0.4), HEAD = new THREE.Color(1, 0.94, 0.82), TAIL = new THREE.Color(1, 0.05, 0.025);
const NEAR = 230; // metres within which traffic throws light

/** Put the street lamps, signs, shop windows and service forecourts into the light grid. */
export function buildCityLights(city, places) {
  const lights = [], mirror = [];
  for (const [x, z, rot, y = 0.15] of city.lampPositions) {
    // The head hangs over the road and leans towards its middle.
    const ox = -Math.sin(rot), oz = -Math.cos(rot);
    const l = { x: x + ox * 1.5, y: y + 5.75, z: z + oz * 1.5, r: 20, color: WARM, power: 90, dir: [ox * 0.37, -0.93, oz * 0.37], c0: 0.22 };
    lights.push(l);
    mirror.push({ ...l, head: true });
  }
  for (const s of city.signSpots) {
    lights.push({ x: s.x + s.nx * 0.9, y: s.y, z: s.z + s.nz * 0.9, r: 9 + s.w, color: s.color.clone().lerp(WHITE, 0.2), power: 2.6 + 1.6 * s.w });
    mirror.push({ x: s.x, z: s.z, r: 1.2 + s.w * 0.4, color: s.color });
  }
  for (const s of city.shopSpots) {
    const color = shopLight(s.seed);
    if (!color) continue; // closed
    lights.push({ x: s.x + s.nx * 0.55, y: 1.9, z: s.z + s.nz * 0.55, r: 8.5, color, power: 2.8 });
    mirror.push({ x: s.x, z: s.z, r: 1.6, color, i: 0.3 });
  }
  const cool = new THREE.Color(0.8, 0.9, 1);
  for (const p of places) if (p.normal) lights.push({ x: p.x + p.normal.x * 6, y: 7, z: p.z + p.normal.z * 6, r: 30, color: cool, power: 60, dir: [0, -1, 0], c0: -0.1 });
  bakeLampMap(mirror);
  return setCityLights(lights);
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
    this.lights = Array.from({ length: max * 2 }, () => ({ x: 0, y: 0, z: 0, dir: [0, 0, 0] }));
    this.none = [];
    this._m = new THREE.Matrix4();
    this._o = new THREE.Matrix4();
    this._s = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._iq = new THREE.Quaternion();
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

  /** The shadow under each car, and the lamps of the ones near the camera. player: { visual, vehicle } */
  update(player, cars, alpha, camera) {
    this.player(player.visual, player.vehicle);
    const on = GFX.uNight.value;
    let n = 0, lit = 0;
    const put = (pos, quat, hw, hl, y0) => {
      if (n >= this.max) return;
      this.shadow.setMatrixAt(n++, this._o.makeScale(hw * 2.5, 1, hl * 2.24).setPosition(0, y0 + 0.035, 0).premultiply(this._m.compose(pos, quat, this._s.set(1, 1, 1))));
    };
    const lamp = (pos, dir, ahead, r, color, power, c0, beam) => {
      const l = this.lights[lit++];
      l.x = pos.x + dir.x * ahead; l.y = pos.y + 0.1 + dir.y * ahead; l.z = pos.z + dir.z * ahead;
      l.r = r; l.color = color; l.power = power; l.c0 = c0; l.beam = beam;
      const s = beam ? 1 : -1;
      l.dir[0] = dir.x * s; l.dir[1] = dir.y * s; l.dir[2] = dir.z * s;
    };
    const g = player.visual.group, up = this._v.set(0, 1, 0).applyQuaternion(g.quaternion).y;
    if (up > 0.6 && player.vehicle.wheels.some((w) => w.contact)) put(g.position, g.quaternion, player.visual.dims.halfWidth, player.visual.dims.length / 2, player.visual.dims.groundY);
    for (const c of cars) {
      const v = c.vehicle, he = v.cfg.chassisHalfExtents;
      this._p.lerpVectors(v.prevPosition, v.position, alpha);
      this._iq.slerpQuaternions(v.prevQuaternion, v.quaternion, alpha);
      if (this._v.set(0, 1, 0).applyQuaternion(this._iq).y < 0.8) continue;
      const w = v.wheels[0], y0 = w ? w.mount.y - w.length - v.cfg.wheelRadius : -0.6;
      put(this._p, this._iq, he[0], he[2], y0);
      if (on < 0.01 || lit + 2 > this.lights.length || Math.hypot(this._p.x - camera.x, this._p.z - camera.z) > NEAR) continue;
      const f = this._v.set(0, 0, -1).applyQuaternion(this._iq);
      lamp(this._p, f, he[2], 48, HEAD, 1050, 0, true);
      lamp(this._p, f, -he[2] - 0.15, 7, TAIL, v.brake > 0.05 || c.braking ? 7 : 2.4, -0.2, false);
    }
    setCarLights(lit ? this.lights.slice(0, lit) : this.none, camera, on);
    this.shadow.count = n;
    this.shadow.instanceMatrix.needsUpdate = true;
  }
}
