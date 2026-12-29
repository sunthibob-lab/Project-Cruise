// Leaving out copies nobody can see (src/gfx/NearCopies.js): nothing in view or able to throw a shadow into it may go missing.
import * as THREE from 'three';
import { NearCopies, sortNear } from '../src/gfx/NearCopies.js';
import { createCity } from './helpers/world.mjs';

let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };
let seed = 5;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const items = Array.from({ length: 6000 }, () => ({ x: (rnd() - 0.5) * 1400, z: (rnd() - 0.5) * 1400 }));

let missing = 0, doubled = 0, noShadow = 0, kept = 0, views = 0;
const p = new THREE.Vector3(), f = new THREE.Vector3(), out = [];
for (let k = 0; k < 60; k++) {
  const cam = new THREE.PerspectiveCamera(50 + rnd() * 50, 0.6 + rnd() * 2.2, 0.1, 1200);
  cam.position.set((rnd() - 0.5) * 900, 1 + rnd() * 12, (rnd() - 0.5) * 900);
  cam.rotation.set(-0.05 - rnd() * 0.5 - (k % 10 === 0 ? 0.9 : 0), rnd() * 6.283, 0, 'YXZ');
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  const near = sortNear(items, out, cam, 460, (i) => i.x, (i) => i.z), got = new Set(out), shadows = new Set(out.slice(0, near));
  if (got.size !== out.length) doubled++;
  cam.getWorldDirection(f).setY(0).normalize();
  for (const it of items) {
    if (Math.hypot(it.x - cam.position.x, it.z - cam.position.z) >= 460) continue;
    let seen = false; // any part of a thing as large as a bus
    for (const [dx, dy, dz] of [[0, 0, 0], [0, 6, 0], [4, 1, 0], [-4, 1, 0], [0, 1, 4], [0, 1, -4]]) {
      p.set(it.x + dx, dy, it.z + dz).project(cam);
      if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1) seen = true;
    }
    if (seen && !got.has(it)) missing++;
    // the shadow map's box: 85 m to each side of a point 47 m ahead of the car, which is up to 12 m ahead of the camera
    if (Math.hypot(it.x - cam.position.x - f.x * 53, it.z - cam.position.z - f.z * 53) < 115 && !shadows.has(it)) noShadow++;
  }
  kept += out.length; views++;
}
check('nothing in view is left out (60 cameras, 6000 things)', missing === 0, `${missing} missing`);
check('nothing is drawn twice', doubled === 0);
check('everything near enough throws its shadow', noShadow === 0, `${noShadow} missing`);
check('most of the rest is left out', kept / views < items.length * 0.3, `${Math.round(kept / views)} of ${items.length} drawn`);

// ---- the real street furniture and parked cars ----
const world = await createCity({ parked: true });
const cam = new THREE.PerspectiveCamera(62, 1.78, 0.1, 1200);
cam.position.set(2, 3, 44);
cam.updateMatrixWorld();
const all = Object.values(world.parkedCars.renderer.styles).reduce((n, s) => n + s.paint.count, 0);
world.parkedCars.update(cam, 460);
const some = Object.values(world.parkedCars.renderer.styles).reduce((n, s) => n + s.paint.count, 0);
const casting = Object.values(world.parkedCars.renderer.styles).reduce((n, s) => n + s.paint.userData.shadowCount, 0);
check('parked cars: all drawn at first, then only those that matter', all === world.parkedCars.cars.length && some > 0 && some < all && casting <= some, `${some} of ${all} drawn, ${casting} throw shadows`);

const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3), m = new THREE.Matrix4();
[[2, 20], [2, -300], [2, 500]].forEach(([x, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, i, z)));
const set = new NearCopies();
set.add(mesh);
set.update(cam, 460);
const ys = () => Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.array[i * 16 + 13]).join(',');
const ahead = ys(), shadow = mesh.userData.shadowCount;
cam.rotation.y = Math.PI;
cam.position.z = 100;
cam.updateMatrixWorld();
set.update(cam, 460);
check('a copy comes back when the camera turns to it', ahead === '0,1' && shadow === 1 && ys() === '2', `${ahead} then ${ys()}`);

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
