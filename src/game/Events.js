import { lineAt, PITCH, HWY } from '../world/Layout.js';
import { highwayPath } from '../world/Coast.js';
import { J } from './Track.js';

/**
 * Every activity in the world: where its marker is, what kind it is, its course and its rewards.
 * Courses are corner lists for Track (road junctions via J(i, j), fractions = mid-block) or highway points.
 * All names are original.
 */

/** Coordinate along a road line axis: line units (3.5 = half way between road lines 3 and 4). */
const c = (a) => lineAt(0) + a * PITCH;

/**
 * A spot in the right-hand kerb lane of a road (where a car can stop without blocking the inner lane).
 * axis 'z': the road runs along z at x = lineAt(line); axis 'x': along x at z = lineAt(line).
 * dir: +1 / -1 = heading toward + / - along the road. Returns { x, z, yaw } (yaw: the car's heading).
 */
export function kerb(axis, line, at, dir) {
  if (axis === 'z') return { x: lineAt(line) - 6 * dir, z: c(at), yaw: dir > 0 ? Math.PI : 0 };
  return { x: c(at), z: lineAt(line) + 6 * dir, yaw: dir > 0 ? -Math.PI / 2 : Math.PI / 2 };
}

export const EVENT_KINDS = {
  race: { label: 'Street race', letter: 'S', color: '#ff3d6e' },
  checkpoint: { label: 'Checkpoint race', letter: 'C', color: '#ff8a3d' },
  trial: { label: 'Time trial', letter: 'T', color: '#ffd23d' },
  speed: { label: 'Speed trap', letter: 'V', color: '#3dffa0' },
  drift: { label: 'Drift challenge', letter: 'D', color: '#c86bff' },
  delivery: { label: 'Delivery job', letter: '$', color: '#3dc4ff' },
  dodge: { label: 'Driving challenge', letter: '!', color: '#ff5ad1' },
};

// ---- Highway courses (the loop is driven clockwise: on the north leg heading east, the inner side is the right) ----
const HP = highwayPath().map(([x, z]) => ({ x, z })); // NW arc 0..6, NE 7..13, SE 14..20, SW 21..27
const highwayLoop = [{ x: 0, z: HWY.z0 }, ...HP.slice(7, 28), ...HP.slice(0, 7)];
const speedCourse = [{ x: HWY.x1, z: -300 }, ...HP.slice(14, 21), { x: 160, z: HWY.z1 }];

export const EVENTS = [
  {
    id: 'downtown-dash', type: 'race', name: 'Downtown Dash',
    blurb: 'Two laps around downtown against three street racers. Traffic keeps moving, so watch the junctions.',
    marker: kerb('z', 3, 3.3, 1),
    course: { corners: [J(3, 3.5), J(3, 6), J(5, 6), J(5, 5), J(6, 5), J(6, 3), J(3, 3)], closed: true, offset: 4 },
    laps: 2, opponents: 3, pace: 0.93,
    rewards: [1800, 1250, 900, 250],
  },
  {
    id: 'coast-gp', type: 'race', name: 'Coast Loop GP',
    blurb: 'One flat-out lap of the Coast Highway against three rivals. Long straights, fast sweepers, the sea bridge.',
    markerAt: { x: 6, z: -500, yaw: 0 }, // link road north of the city
    course: { corners: highwayLoop, closed: true, offset: 6, rRight: 40, rLeft: 40, laneLeft: 4.5, laneRight: 3.5, gate: [6.8, 6.8] },
    laps: 1, opponents: 3, pace: 0.95,
    rewards: [2000, 1400, 1000, 250],
  },
  {
    id: 'neon-sprint', type: 'checkpoint', name: 'Neon Sprint',
    blurb: 'Point to point through the neon district and over the canal. Hit every checkpoint; beat the medal times.',
    marker: kerb('z', 2, 8.7, -1),
    course: { corners: [J(2, 8.8), J(2, 7), J(4, 7), J(4, 8), J(6, 8), J(6, 6), J(8.5, 6)], closed: false, offset: 4 },
    rewards: { gold: 900, silver: 650, bronze: 450, finish: 100 },
  },
  {
    id: 'ring-trial', type: 'trial', name: 'Ring Road Time Trial',
    blurb: 'One clean lap of the ring road around the whole city, against the clock.',
    marker: kerb('x', 0, 5.4, -1),
    course: { corners: [J(5, 0), J(0, 0), J(0, 10), J(10, 10), J(10, 0)], closed: true, offset: 4 },
    laps: 1,
    rewards: { gold: 1600, silver: 1100, bronze: 800, finish: 150 },
  },
  {
    id: 'coast-speedtrap', type: 'speed', name: 'Coast Speed Trap',
    blurb: 'Three speed cameras on the Coast Highway. Your speeds through them are added up. 60 seconds.',
    markerAt: { x: 490, z: 6, yaw: -Math.PI / 2 }, // east link road
    course: { corners: speedCourse, closed: false, offset: 6, rRight: 40, rLeft: 40, laneLeft: 4.5, laneRight: 3.5, gate: [6.8, 6.8] },
    cameras: [0.3, 0.55, 0.995], timeLimit: 60,
    medals: { bronze: 330, silver: 420, gold: 510 }, // km/h added up over the three cameras
    rewards: { gold: 800, silver: 550, bronze: 400, finish: 100 },
  },
  {
    id: 'ironworks-drift', type: 'drift', name: 'Ironworks Drift',
    blurb: 'Sixty seconds to score drift points on the Ironworks streets. Long, fast slides build a multiplier; a crash loses the slide.',
    marker: kerb('z', 9, 4.5, 1),
    zone: { x0: lineAt(8) - 8, x1: lineAt(10) + 8, z0: lineAt(0) - 8, z1: lineAt(10) + 8, name: 'Ironworks' },
    duration: 60,
    medals: { bronze: 800, silver: 1800, gold: 3200 },
    rewards: { gold: 1000, silver: 700, bronze: 500, finish: 50 },
  },
  {
    id: 'harbor-courier', type: 'delivery', name: 'Harbor Courier',
    blurb: 'Pick up a parcel at the harbour and deliver it across the city before the clock runs out. Bumps damage the cargo and cut your pay.',
    marker: kerb('x', 10, 8.5, 1),
    rewards: { base: 250, perMetre: 0.5, timeBonus: 150 },
  },
  {
    id: 'rush-hour', type: 'dodge', name: 'Rush Hour Dodger',
    blurb: 'Six near misses with traffic as fast as you can. Close, fast passes only; scraping a car does not count.',
    marker: kerb('x', 5, 4.5, -1),
    target: 6, timeLimit: 90,
    medals: { gold: 35, silver: 55, bronze: 90 }, // seconds
    rewards: { gold: 700, silver: 500, bronze: 350 },
  },
];
for (const e of EVENTS) {
  e.marker = e.markerAt || e.marker;
  Object.assign(e, { kindLabel: EVENT_KINDS[e.type].label, letter: EVENT_KINDS[e.type].letter, color: EVENT_KINDS[e.type].color });
}
export const EVENT_BY_ID = Object.fromEntries(EVENTS.map((e) => [e.id, e]));

/** Drop-off points for delivery jobs (kerb lanes all over the city). */
export const DROPOFFS = [
  { name: 'Heights Bakery', ...kerb('z', 1, 2.5, 1) },
  { name: 'Strand Pier Café', ...kerb('x', 9, 3.5, 1) },
  { name: 'Neon Arcade', ...kerb('z', 4, 6.5, -1) },
  { name: 'Oldtown Florist', ...kerb('x', 2, 1.5, -1) },
  { name: 'Downtown Tower', ...kerb('z', 5, 4.5, 1) },
  { name: 'Canal Gallery', ...kerb('z', 7, 2.5, -1) },
  { name: 'Foundry Gate', ...kerb('x', 2, 9.5, 1) },
  { name: 'Heights Clinic', ...kerb('x', 8, 0.5, -1) },
  { name: 'Ring Road Motel', ...kerb('z', 10, 6.5, -1) },
];

/** Medal for a result: lower is better for times, higher for scores. */
export function medalFor(value, medals, lowerIsBetter) {
  for (const m of ['gold', 'silver', 'bronze']) {
    if (medals[m] === undefined) continue;
    if (lowerIsBetter ? value <= medals[m] : value >= medals[m]) return m;
  }
  return null;
}

export const MEDAL_RANK = { gold: 3, silver: 2, bronze: 1 };

/**
 * Collectible tokens: 34 on the city streets (mid-block, in a lane) and 6 on the Coast Highway.
 * Deterministic (seeded), so every player has the same 40 and the saved set stays valid.
 */
export function tokenSpots() {
  let seed = 90127;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out = [], used = new Set();
  while (out.length < 34) {
    const axis = rnd() < 0.5 ? 'x' : 'z';
    const line = Math.floor(rnd() * 11), at = Math.floor(rnd() * 10) + 0.5;
    const key = `${axis}${line}:${at}`;
    if (used.has(key)) continue;
    used.add(key);
    const lane = (rnd() < 0.5 ? -1 : 1) * (rnd() < 0.5 ? 2 : 6);
    out.push(axis === 'z' ? { x: lineAt(line) + lane, z: c(at) } : { x: c(at), z: lineAt(line) + lane });
  }
  for (const k of [3, 10, 17, 24, 27, 13]) {
    const a = HP[k], b = HP[(k + 1) % HP.length];
    out.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 });
  }
  return out.map((p, id) => ({ id, ...p }));
}
