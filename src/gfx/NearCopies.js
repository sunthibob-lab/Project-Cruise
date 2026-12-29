import * as THREE from 'three';

/**
 * Leaves out instanced copies nobody can see. An InstancedMesh is drawn whole, wherever its copies are, so things that
 * stand all over the city (parked cars, road signs, traffic lights) sort their copies: first those near enough to throw a
 * shadow into the picture, then the others in view. The rest is not sent to the graphics card.
 */
const SHADOW_AHEAD = 50, SHADOW_RANGE = 130; // metres: the shadow map (Atmosphere.js) covers no more than this circle ahead of the camera
const F = new THREE.Vector3();

/** Sort list into out: shadow throwers first, then the ones in view up to `range` metres. x(item), z(item). Returns the number of shadow throwers. */
export function sortNear(list, out, camera, range, x, z) {
  camera.getWorldDirection(F);
  const c = camera.position, flat = Math.hypot(F.x, F.z), fx = F.x / (flat || 1), fz = F.z / (flat || 1);
  // Half the horizontal view angle and some slack. Looking steeply up or down: everything around.
  const half = Math.min(1.5, Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + 0.1), sn = Math.sin(half), cs = Math.cos(half);
  const far = [];
  out.length = 0;
  for (const it of list) {
    const dx = x(it) - c.x, dz = z(it) - c.z;
    if (Math.hypot(dx - fx * SHADOW_AHEAD, dz - fz * SHADOW_AHEAD) < SHADOW_RANGE) out.push(it);
    else if (dx * dx + dz * dz < range * range && (flat < 0.5 || Math.abs(dx * fz - dz * fx) * cs - (dx * fx + dz * fz) * sn < 12)) far.push(it);
  }
  const near = out.length;
  for (const it of far) out.push(it);
  return near;
}

/** The shadow map takes only the first `mesh.userData.shadowCount` copies. */
export function limitShadow(mesh) {
  mesh.userData.shadowCount = mesh.count;
  let all = 0;
  mesh.onBeforeShadow = () => { all = mesh.count; mesh.count = Math.min(all, mesh.userData.shadowCount); };
  mesh.onAfterShadow = () => { mesh.count = all; };
}

/** Has the camera moved or turned enough for the lists to change? Remembers the view it said yes to in `last`. */
export function viewChanged(last, camera, range) {
  const p = camera.position, f = camera.getWorldDirection(F);
  if (Math.hypot(p.x - last.x, p.z - last.z) < 6 && f.x * last.fx + f.y * last.fy + f.z * last.fz > 0.9985 && last.fov === camera.fov && last.aspect === camera.aspect && last.range === range) return false;
  Object.assign(last, { x: p.x, z: p.z, fx: f.x, fy: f.y, fz: f.z, fov: camera.fov, aspect: camera.aspect, range });
  return true;
}

/** Copies that never move. Until the first update() all of them are drawn. */
export class NearCopies {
  constructor() {
    this.sets = [];
    this.last = {};
  }

  /** far: metres up to which it is drawn (without it: as far as the city blocks). */
  add(mesh, far = 0) {
    const all = mesh.instanceMatrix.array.slice(0, mesh.count * 16);
    mesh.frustumCulled = false;
    limitShadow(mesh);
    this.sets.push({ mesh, far, all, ids: Array.from({ length: mesh.count }, (_, i) => i), out: [] });
    return mesh;
  }

  update(camera, range) {
    if (!viewChanged(this.last, camera, range)) return;
    for (const { mesh, far, all, ids, out } of this.sets) {
      mesh.userData.shadowCount = sortNear(ids, out, camera, far || range, (i) => all[i * 16 + 12], (i) => all[i * 16 + 14]);
      const to = mesh.instanceMatrix.array;
      out.forEach((i, k) => { for (let j = 0; j < 16; j++) to[k * 16 + j] = all[i * 16 + j]; });
      mesh.count = out.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
