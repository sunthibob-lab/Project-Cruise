// Headless GPS routing checks: road snapping, shortest routes on the grid, turn instructions, U-turn
// avoidance and that every service location is reachable. Run: npm run test:nav
import { RoadGraph, nextManeuver, polyLength } from '../src/nav/RoadGraph.js';
import { PLACES, inPlace, EDGE } from '../src/world/Places.js';
import { GRID, PITCH } from '../src/world/City.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
  if (!ok) failures++;
};
const lines = [];
for (let i = 0; i <= GRID; i++) lines.push(i * PITCH - (GRID * PITCH) / 2);
const g = new RoadGraph(lines);

const s = g.snap(3, 40);
check('snaps a point in a lane onto the road centreline', s.x === 0 && s.z === 40 && s.dist === 3, JSON.stringify(s));
const sb = g.snap(30, 30);
check('a point inside a block snaps to its nearest road', Math.min(Math.abs(sb.x - 0), Math.abs(sb.z - 0)) === 0 && sb.dist === 30, JSON.stringify(sb));

// Straight ahead on the same road.
let r = g.route({ x: 2, z: 44 }, { x: 0, z: -200 }, { x: 0, z: -1 });
check('straight route along one road', Math.abs(r.length - 246) < 3, `${r.length.toFixed(0)} m, ${r.points.length} pts`);
check('straight route: next instruction is arrive', nextManeuver(r.points).turn === 'arrive');

// One turn: north then west.
r = g.route({ x: 0, z: 44 }, { x: -150, z: -88 }, { x: 0, z: -1 });
const m = nextManeuver(r.points);
check('route with one corner turns left at the junction', m.turn === 'left' && Math.abs(m.dist - 132) < 2, `${m.turn} in ${m.dist.toFixed(0)} m`);
check('route length is the Manhattan distance', Math.abs(r.length - (132 + 150)) < 2, r.length.toFixed(0));
r = g.route({ x: 0, z: 44 }, { x: 150, z: -88 }, { x: 0, z: -1 });
check('…and turns right the other way', nextManeuver(r.points).turn === 'right');

// Target behind: prefers going round the block over an immediate U-turn only when much shorter.
r = g.route({ x: 0, z: 44 }, { x: 0, z: 80 }, { x: 0, z: -1 });
check('target just behind: route is found and ends at the target', Math.hypot(r.points.at(-1).x - 0, r.points.at(-1).z - 80) < 0.1, `${r.length.toFixed(0)} m`);

// Fewest turns among equal-length routes.
r = g.route({ x: -264, z: -264 }, { x: 264, z: 264 }, { x: 1, z: 0 });
let turns = 0;
for (let k = 1; k < r.points.length - 1; k++) {
  const a = r.points[k - 1], b = r.points[k], c = r.points[k + 1];
  const cr = (b.z - a.z) * (c.x - b.x) - (b.x - a.x) * (c.z - b.z);
  if (Math.abs(cr) > 1) turns++;
}
check('corner to corner: shortest route with a single turn', Math.abs(r.length - 1056) < 2 && turns === 1, `${r.length.toFixed(0)} m, ${turns} turn(s)`);

// Every place: forecourt off the road, reachable, and the route ends there.
for (const p of PLACES) {
  const offRoad = Math.max(Math.abs(p.x), Math.abs(p.z)) > EDGE;
  const rr = g.route({ x: 2, z: 44 }, p, { x: 0, z: -1 });
  const end = rr.points.at(-1);
  check(`${p.name}: outside the city slab, reachable by road`, offRoad && Math.hypot(end.x - p.x, end.z - p.z) < 0.1 && rr.length < 1400 && inPlace(p.x, p.z), `${rr.length.toFixed(0)} m`);
}
const overlaps = PLACES.some((a, i) => PLACES.some((b, j) => j > i && a.rect.x0 < b.rect.x1 && b.rect.x0 < a.rect.x1 && a.rect.z0 < b.rect.z1 && b.rect.z0 < a.rect.z1));
check('no two forecourts overlap', !overlaps);

const t0 = performance.now();
for (let k = 0; k < 200; k++) g.route({ x: Math.random() * 500 - 250, z: Math.random() * 500 - 250 }, PLACES[k % PLACES.length], { x: 1, z: 0 });
const ms = (performance.now() - t0) / 200;
check('routing is cheap (re-routed twice a second)', ms < 2, `${ms.toFixed(3)} ms per route`);
void polyLength;

console.log(failures ? `\n${failures} nav check(s) FAILED` : '\nAll nav checks passed');
process.exit(failures ? 1 : 0);
