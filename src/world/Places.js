import { GRID, PITCH, ROAD } from './Layout.js';

/**
 * Service locations around the city: fuel stations, repair shops, a car wash, parking and garages.
 * Each sits on its own paved forecourt in the grass ring just outside the city, opening straight onto
 * the outer ring road, so it never cuts into a block, a lay-by or a traffic lane.
 *
 * `side` is the edge of the city (n / s / e / w) and `at` the position along that edge (a mid-block
 * coordinate, away from junctions). Everything else is derived here so the world builder, the map and
 * the interaction zones all agree on where a place is.
 */
export const HALF = (GRID * PITCH) / 2; // ring road centreline
export const EDGE = HALF + ROAD / 2; // outer edge of the ring road / city slab
export const PAD_DEPTH = 34; // forecourt depth, away from the road
export const PAD_LENGTH = 44; // forecourt length, along the road

export const KINDS = {
  fuel: { label: 'Fuel station', letter: 'F', color: '#ffb03d', verb: 'Refuel' },
  repair: { label: 'Repair shop', letter: 'R', color: '#4f8dff', verb: 'Repair' },
  wash: { label: 'Car wash', letter: 'W', color: '#3fd6e0', verb: 'Wash' },
  parking: { label: 'Parking', letter: 'P', color: '#8f9bff', verb: 'Park' },
  garage: { label: 'Garage', letter: 'G', color: '#c77dff', verb: 'Garage' },
};

const DEFS = [
  { id: 'fuel-east', kind: 'fuel', name: 'Fuel station East', side: 'e', at: 44 },
  { id: 'fuel-west', kind: 'fuel', name: 'Fuel station West', side: 'w', at: -132 },
  { id: 'repair-north', kind: 'repair', name: 'Repair shop North', side: 'n', at: 132 },
  { id: 'repair-south', kind: 'repair', name: 'Repair shop South', side: 's', at: -132 },
  { id: 'wash-south', kind: 'wash', name: 'Car wash', side: 's', at: 44 },
  { id: 'parking-east', kind: 'parking', name: 'Parking East', side: 'e', at: -132 },
  { id: 'garage-north', kind: 'garage', name: 'Garage North', side: 'n', at: -132 },
  { id: 'garage-east', kind: 'garage', name: 'Garage East', side: 'e', at: 220 },
  { id: 'garage-west', kind: 'garage', name: 'Garage West', side: 'w', at: 132 },
];

// Outward normal and along-road axis for each side, in world x / z.
const SIDE = {
  e: { n: [1, 0], t: [0, 1] },
  w: { n: [-1, 0], t: [0, -1] },
  s: { n: [0, 1], t: [-1, 0] },
  n: { n: [0, -1], t: [1, 0] },
};

export const PLACES = DEFS.map((d) => {
  const s = SIDE[d.side];
  // Point on the ring road centreline in front of the forecourt, and the forecourt centre.
  const base = [s.n[0] ? s.n[0] * HALF : d.at, s.n[1] ? s.n[1] * HALF : d.at];
  const cx = s.n[0] ? s.n[0] * (EDGE + PAD_DEPTH / 2) : d.at;
  const cz = s.n[1] ? s.n[1] * (EDGE + PAD_DEPTH / 2) : d.at;
  // Axis-aligned forecourt rectangle.
  const hx = s.n[0] ? PAD_DEPTH / 2 : PAD_LENGTH / 2;
  const hz = s.n[1] ? PAD_DEPTH / 2 : PAD_LENGTH / 2;
  return {
    ...d,
    ...KINDS[d.kind],
    normal: { x: s.n[0], z: s.n[1] },
    tangent: { x: s.t[0], z: s.t[1] },
    road: { x: base[0], z: base[1] },
    x: cx,
    z: cz,
    rect: { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz },
  };
});

export const PLACE_BY_ID = Object.fromEntries(PLACES.map((p) => [p.id, p]));

/** Is (x, z) inside a place's forecourt (plus a margin)? Used to keep trees off the forecourts. */
export function inPlace(x, z, margin = 0) {
  return PLACES.some((p) => x > p.rect.x0 - margin && x < p.rect.x1 + margin && z > p.rect.z0 - margin && z < p.rect.z1 + margin);
}
