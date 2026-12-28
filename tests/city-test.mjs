// The generated city (no browser needed): the same streets on every run, every part drawn by InstancedMesh, towers
// behind the front row, bins and cables clear of traffic, and only the buildings near the camera drawn.
// Run: npm run test:city
import * as THREE from 'three';
import { createHash } from 'crypto';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';

// Signs and road signs are painted on a canvas; the test only needs one that accepts the calls.
const context = new Proxy({}, { get: (t, k) => t[k] ?? (k === 'measureText' ? () => ({ width: 10 }) : k === 'createImageData' || k === 'getImageData' ? (a, b, w, h) => ({ data: new Uint8ClampedArray(4 * (w ?? a) * (h ?? b)) }) : k.toString().startsWith('create') ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };
const { City } = await import('../src/world/City.js');
const { PART_NAMES } = await import('../src/world/CityParts.js');
const { blockType } = await import('../src/world/Districts.js');
const { GRID, PITCH, ROAD, HALF, BLOCK, SIDEWALK, blockCentre } = await import('../src/world/Layout.js');

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };

const build = async (seed) => {
  const physics = await PhysicsWorld.create(), scene = new THREE.Scene();
  return { physics, scene, city: new City(scene, physics, seed) };
};
const copies = (city, name) => city.parts.list.flatMap((p) => [p.main[name], p.fine[name]].filter(Boolean));
const hash = ({ city, physics }) => {
  const h = createHash('sha1');
  for (const p of city.parts.list) for (const set of [p.main, p.fine]) for (const [name, l] of Object.entries(set)) for (const a of [l.m, l.c, l.s]) h.update(name).update(Buffer.from(a.buffer));
  physics.world.forEachCollider((c) => { const t = c.translation(), e = c.halfExtents?.() ?? { x: c.radius(), y: 0, z: 0 }; h.update([t.x, t.y, t.z, e.x, e.y, e.z].map((v) => v.toFixed(3)).join()); });
  return h.digest('hex').slice(0, 12);
};

const A = await build(1337), B = await build(1337), C = await build(7);
const ha = hash(A), hb = hash(B), hc = hash(C);
check('same seed: the same street, part for part', ha === hb, `${ha} ${hb}`);
check('another seed: another street', ha !== hc, hc);

const { city, scene } = A;
// ---- parts ----
const count = Object.fromEntries(PART_NAMES.map((n) => [n, copies(city, n).reduce((s, l) => s + l.n, 0)]));
console.log('copies', JSON.stringify(count));
check('every kind of part is used', Object.values(count).every((n) => n > 50));
check('every part is an InstancedMesh', city.parts.meshes.length >= PART_NAMES.length && city.parts.meshes.every((m) => m.isInstancedMesh), `${city.parts.meshes.length} meshes`);
check('no copy is mirrored (its faces would point inwards)', PART_NAMES.every((n) => copies(city, n).every((l) => { for (let i = 0; i < l.n; i++) if (new THREE.Matrix4().fromArray(l.m, i * 16).determinant() <= 0) return false; return true; })));
check('every number is finite', PART_NAMES.every((n) => copies(city, n).every((l) => l.m.every(Number.isFinite) && l.c.every(Number.isFinite) && l.s.every(Number.isFinite))));

// ---- variety: heights and colours of the street walls ----
const tops = city.buildings.fronts.map((f) => f.top.toFixed(1));
const wallColors = new Set(copies(city, 'wall').flatMap((l) => Array.from({ length: l.n }, (_, i) => `${l.c[i * 3].toFixed(2)},${l.c[i * 3 + 1].toFixed(2)},${l.c[i * 3 + 2].toFixed(2)}`)));
check('many heights and colours', new Set(tops).size > 100 && wallColors.size > 40, `${new Set(tops).size} heights, ${wallColors.size} colours`);

// ---- taller towers behind the front row ----
let towers = 0, lower = 0;
for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
  const type = blockType(i, j), cx = blockCentre(i), cz = blockCentre(j);
  if (!['downtown', 'midrise', 'shops'].includes(type)) continue;
  const half = BLOCK / 2;
  const front = Math.max(...city.buildings.fronts.filter((f) => { const [x, z] = f.n[0] ? [f.at, (f.from + f.to) / 2] : [(f.from + f.to) / 2, f.at]; return Math.abs(x - cx) < half && Math.abs(z - cz) < half; }).map((f) => f.top));
  let tall = 0;
  for (const p of city.parts.list) if (p.main.wall && Math.abs(p.x - cx) < half - 14 && Math.abs(p.z - cz) < half - 14) for (let k = 0; k < p.main.wall.n; k++) tall = Math.max(tall, p.main.wall.m[k * 16 + 13] + p.main.wall.m[k * 16 + 5]);
  if (tall > front) towers++; else lower++;
}
check('taller towers stand behind the front row', towers > 25 && lower < towers / 2, `${towers} blocks with, ${lower} with an open courtyard`);

// ---- street props ----
check('bins on the pavement, clear of the road, the parking bays and the bus shelters', city.binPositions.length > 200 && city.binPositions.every(([x, z]) => {
  const u = ((x + HALF) % PITCH + PITCH) % PITCH, v = ((z + HALF) % PITCH + PITCH) % PITCH, on = (t) => t > ROAD / 2 + 0.3 && t < PITCH - ROAD / 2 - 0.3, edge = (t) => t < ROAD / 2 + SIDEWALK || t > PITCH - ROAD / 2 - SIDEWALK;
  return on(u) && on(v) && (edge(u) || edge(v)) && !city.layBys.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) && city.roadProps.shelterSpots.every((p) => Math.hypot(p.x - x, p.z - z) > 3);
}), `${city.binPositions.length} bins`);
let low = Infinity, across = 0;
for (const l of copies(city, 'cable')) for (let k = 0; k < l.n; k++) {
  const m = new THREE.Matrix4().fromArray(l.m, k * 16), a = new THREE.Vector3(-0.5, 0, 0).applyMatrix4(m), b = new THREE.Vector3(0.5, 0, 0).applyMatrix4(m), mid = new THREE.Vector3(0, -0.8, 0).applyMatrix4(m);
  low = Math.min(low, mid.y);
  if (Math.hypot(a.x - b.x, a.z - b.z) > ROAD + 2 * SIDEWALK) across++;
}
check('cables cross the road from house to house, above traffic lights and buses', count.cable > 100 && across === count.cable && low > 6.3, `${count.cable} cables, lowest point ${low.toFixed(1)} m`);
check('street lamps and traffic lights', city.lampPositions.length > 1000 && !!city.trafficLights.signal('ns'), `${city.lampPositions.length} lamps`);

// ---- only the buildings near the camera ----
const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1200);
const look = (x, z, tx, tz) => { camera.position.set(x, 2, z); camera.lookAt(tx, 2, tz); city.updateLod(camera); };
const xs = () => { const o = []; for (const m of city.parts.meshes) for (let k = 0; k < m.count; k++) o.push([m.instanceMatrix.array[k * 16 + 12], m.instanceMatrix.array[k * 16 + 14]]); return o; };
city.setView(1);
look(2, 40, 2, -400);
let list = xs();
const all = Object.values(count).reduce((a, b) => a + b, 0), view = city.parts.view;
check('nothing more than a block past the view distance is drawn', list.length > 1000 && list.every(([x, z]) => Math.hypot(x - 2, z - 40) < view + BLOCK * 1.5), `${list.length} of ${all} copies, ${city.parts.drawn} of ${city.parts.list.length} plots`);
check('nothing far behind the camera is drawn', list.every(([, z]) => z < 40 + 160));
check('everything close by and in front is drawn', city.parts.list.filter((p) => Math.abs(p.x - 2) < 60 && p.z < 20 && p.z > -200).every((p) => !p.main.wall || list.some(([x, z]) => Math.abs(x - p.main.wall.m[12]) < 0.01 && Math.abs(z - p.main.wall.m[14]) < 0.01)));
city.setView(0.7);
look(2, 40, 2, -400);
check('a shorter View distance draws fewer buildings', xs().length < list.length, `${xs().length} copies at 70 %`);
look(-2500, 0, -3000, 0);
check('away from the city nothing is drawn', city.parts.meshes.every((m) => !m.visible));
// turning on the spot: the buffers always hold what the camera can see
city.setView(1);
let missing = 0;
for (let a = 0; a < 360; a += 4) {
  look(90, 90, 90 + Math.sin(a / 57.3) * 100, 90 + Math.cos(a / 57.3) * 100);
  const seen = new Set(xs().map(([x, z]) => `${x.toFixed(1)},${z.toFixed(1)}`)), frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorld.clone().invert()));
  for (const p of city.parts.list) { const l = p.main.wall; if (l && Math.hypot(p.x - 90, p.z - 90) < 300 && frustum.containsPoint(new THREE.Vector3(l.m[12], 2, l.m[14])) && !seen.has(`${l.m[12].toFixed(1)},${l.m[14].toFixed(1)}`)) missing++; }
}
check('no gaps while turning round', missing === 0, `${missing} missing`);

console.log(failures ? `\n${failures} FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
