// Layout checks for the open world (no browser needed): districts, the coast, the Coast Highway and its
// links, service places, bus stops and lay-bys around the canal, and traffic recycling around the player.
// Run: npm run test:world
import * as THREE from 'three';
import { GRID, HALF, EDGE, PITCH, ROAD, BLOCK, SIDEWALK, CANAL_I, CANAL_X, CANAL_W, SHORE_Z, HWY, lineAt, blockCentre } from '../src/world/Layout.js';
import { blockType, districtOf, districtAt, DISTRICTS } from '../src/world/Districts.js';
import { highwayPath, linkRoads, distToHighway, PIER, PORT } from '../src/world/Coast.js';
import { PLACES } from '../src/world/Places.js';
import { computeBusStops } from '../src/world/RoadProps.js';
import { computeLayBys } from '../src/world/Parking.js';
import { TrafficSystem } from '../src/traffic/TrafficSystem.js';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { SPORT_COUPE } from '../src/vehicle/VehicleConfig.js';
import { createCity } from './helpers/world.mjs';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };

// ---- districts ----
const types = {}, districts = {};
for (let i = 0; i < GRID; i++) for (let j = 0; j < GRID; j++) {
  types[blockType(i, j)] = (types[blockType(i, j)] || 0) + 1;
  districts[districtOf(i, j)] = (districts[districtOf(i, j)] || 0) + 1;
}
console.log('block types', JSON.stringify(types));
console.log('districts', JSON.stringify(districts));
check('10 x 10 city, ~900 m across', GRID === 10 && Math.abs(2 * EDGE - 896) < 1, `${2 * EDGE} m`);
check('seven city districts, each at least 4 blocks', Object.keys(districts).length === 7 && Object.values(districts).every((n) => n >= 4));
check('every block type is used', ['downtown', 'shops', 'canal', 'beachfront', 'industrial', 'residential', 'midrise', 'park', 'lot', 'plaza', 'yard'].every((t) => types[t] > 0));
check('the canal runs through every block of its column', Array.from({ length: GRID }, (_, j) => blockType(CANAL_I, j)).every((t) => t === 'canal'));
const names = new Set(Object.values(DISTRICTS).map((d) => d.name));
check('district names are unique', names.size === Object.keys(DISTRICTS).length);
const samples = { spawn: [2, 44, 'downtown'], beach: [-200, EDGE + 30, 'beach'], sea: [-200, SHORE_Z + 40, 'harbor'], port: [400, EDGE + 30, 'port'], highwayN: [0, HWY.z0, 'highway'], fields: [-EDGE - 40, -EDGE - 40, 'outskirts'] };
const wrong = Object.entries(samples).filter(([, [x, z, want]]) => districtAt(x, z) !== want).map(([k, [x, z]]) => `${k}=${districtAt(x, z)}`);
check('districtAt names the right area (city, beach, sea, port, highway, fields)', wrong.length === 0, wrong.join(' '));

// ---- Coast Highway ----
const path = highwayPath();
const first = path[0], last = path[path.length - 1];
check('highway loop is closed', first[0] === last[0] && first[1] === last[1]);
let len = 0, maxTurn = 0;
for (let k = 1; k < path.length; k++) len += Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]);
for (let k = 1; k < path.length - 1; k++) {
  const a = Math.atan2(path[k][1] - path[k - 1][1], path[k][0] - path[k - 1][0]), b = Math.atan2(path[k + 1][1] - path[k][1], path[k + 1][0] - path[k][0]);
  maxTurn = Math.max(maxTurn, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))));
}
check('highway loop is long (> 4 km) with gentle corners (<= 16 deg per segment)', len > 4000 && maxTurn <= 0.28, `${len.toFixed(0)} m, ${(maxTurn * 57.3).toFixed(1)} deg`);
check('south leg runs out over the sea', HWY.z1 - HWY.w / 2 > SHORE_Z + 40);
const links = linkRoads();
const linkOk = links.every((l) => {
  // The end near the highway sits on the highway's inner edge, the other end on the city edge.
  const ends = l.axis === 'z' ? [[l.at, l.z0], [l.at, l.z1]] : [[l.x0, l.at], [l.x1, l.at]];
  const d = ends.map(([x, z]) => distToHighway(x, z, path));
  const city = ends.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z)));
  return Math.min(...d) < HWY.w / 2 + 0.5 && Math.abs(Math.min(...city) - EDGE) < 0.5;
});
check('four link roads join the ring road to the highway', links.length === 4 && linkOk);

// ---- nothing overlaps ----
const rectsHit = (a, b, m = 0) => a.x0 < b.x1 + m && a.x1 > b.x0 - m && a.z0 < b.z1 + m && a.z1 > b.z0 - m;
const canalBeach = { x0: CANAL_X - CANAL_W / 2, x1: CANAL_X + CANAL_W / 2, z0: EDGE, z1: SHORE_Z };
const clash = [];
for (const p of PLACES) {
  const r = p.rect;
  for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x0, r.z1], [r.x1, r.z1]]) if (distToHighway(x, z, path) < HWY.w / 2 + 2) clash.push(`${p.id}~highway`);
  for (const l of links) if (rectsHit(r, l, 2)) clash.push(`${p.id}~link-${l.side}`);
  if (rectsHit(r, canalBeach, 2)) clash.push(`${p.id}~canal`);
  if (rectsHit(r, PIER, 2)) clash.push(`${p.id}~pier`);
  if (rectsHit(r, PORT, 2)) clash.push(`${p.id}~port`);
}
for (const l of links) if (rectsHit(l, canalBeach) || rectsHit(l, PIER) || rectsHit(l, PORT)) clash.push(`link-${l.side}~coast`);
check('service forecourts, links, pier, port and canal never overlap the highway or each other', clash.length === 0, [...new Set(clash)].join(' '));

// ---- canal: bus stops and lay-bys ----
const roadLines = Array.from({ length: GRID + 1 }, (_, i) => lineAt(i));
const stops = computeBusStops(roadLines, ROAD);
const overCanal = stops.filter((s) => Math.abs(s.x - CANAL_X) < CANAL_W / 2 + 3 && Math.abs(s.z) < HALF);
check('no bus shelter stands over the canal', overCanal.length === 0, `${overCanal.length}`);
const bays = computeLayBys(roadLines, ROAD, BLOCK, GRID);
check('no lay-bys on canal blocks, parks, the lot, the plaza or the yard', bays.every((b) => !['canal', 'park', 'lot', 'plaza', 'yard'].includes(blockType(b.i, b.j))), `${bays.length} lay-bys`);
check('spawn point is on a road lane near the centre', Math.abs(lineAt(5) + 2 - 2) < 1e-6 && blockCentre(5) - PITCH / 2 === 0);

// ---- traffic follows the player around the bigger city ----
{
  const w = await createCity({ parked: false });
  const player = new Vehicle(w.physics, SPORT_COUPE, new THREE.Vector3(lineAt(1) + 2, 0.8, blockCentre(1)), 0);
  const traffic = new TrafficSystem(w.physics, w.net, w.signals, player, 3);
  traffic.setDensity(24);
  traffic.fill();
  const near = () => traffic.cars.filter((c) => Math.hypot(c.vehicle.position.x - player.position.x, c.vehicle.position.z - player.position.z) < 450).length;
  const before = near();
  // The player "teleports" to the far corner (a long drive in a few seconds).
  player.reset(new THREE.Vector3(lineAt(9) + 2, 0.8, blockCentre(8)), 0);
  const dt = w.physics.dt;
  for (let f = 0; f < 60 * 40; f++) {
    traffic.update(1 / 60); w.signals.update(1 / 60);
    for (let k = 0; k < 2; k++) { traffic.preStep(dt); player.input.handbrake = 1; player.step(dt); w.physics.step(); player.postStep(); traffic.postStep(); }
  }
  const after = near();
  console.log('recycling: near before', before, 'after', after, 'of', traffic.cars.length, JSON.stringify(traffic.stats.recycled));
  check('distant cars are brought to the roads around the player', after >= traffic.cars.length - 1, `${after}/${traffic.cars.length}`);
  check('nothing else recycled (flipped / off route / stuck)', (traffic.stats.recycled.flipped || 0) + (traffic.stats.recycled.offRoute || 0) + (traffic.stats.recycled.stuck || 0) <= 1, JSON.stringify(traffic.stats.recycled));
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll world checks passed');
process.exit(failures ? 1 : 0);
