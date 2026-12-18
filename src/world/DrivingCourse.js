import * as THREE from 'three';
import { SURFACES } from '../physics/PhysicsWorld.js';

/**
 * Driving course inside the handling test area: everyday manoeuvres rather than limit handling.
 *
 *   PARKING       eight 2.5 m bays between parked cars, plus a 7 m parallel-parking gap against a kerb
 *   U-TURN        a 12 m kerb-to-kerb street (raised kerbs both sides): turn round without reversing
 *   TIGHT SLALOM  eight cones 12 m apart
 *   INTERSECTION  two 9 m streets crossing, raised corners with a 4 m kerb radius
 *   FAST CORNER   a 180 degree, 75 m radius sweeper with a run-up straight
 *
 * All geometry is described by COURSE (world coordinates) so the tests drive exactly what is built.
 * Kerbs and parked cars are static colliders; cones are the area's knock-over cones.
 * Yaw convention as everywhere: yaw 0 heads -z (north), yaw -PI/2 heads +x (east).
 */
export function courseGeometry(O) {
  const P = (dx, dz) => ({ x: O.x + dx, z: O.z + dz });
  const bays = [];
  for (let k = 0; k < 8; k++) bays.push({ x: O.x + 80 + (k - 3.5) * 2.5, z: O.z - 459.6, w: 2.5, d: 5.4, occupied: [0, 2, 3, 5, 7].includes(k) });
  return {
    parking: {
      bays, // bays open to the south (+z), back line at z = O.z - 462.3
      aisleZ: O.z - 449, // centre of the aisle in front of the bays
      parallel: { kerbX: O.x + 135, carA: P(133.9, -404.6), carB: P(133.9, -416.0), carLen: 4.4, gapZ: [O.z - 413.8, O.z - 406.8] },
      spawn: { ...P(56, -449), yaw: -Math.PI / 2 },
    },
    uturn: { x0: O.x - 86, x1: O.x - 74, z0: O.z - 545, z1: O.z - 470, kerbH: 0.15, spawn: { ...P(-77, -472), yaw: 0 } },
    slalom: { x: O.x - 80, cones: Array.from({ length: 8 }, (_, k) => P(-80, -370 - k * 12)), spawn: { ...P(-80, -330), yaw: 0 } },
    junction: { cx: O.x - 40, cz: O.z - 640, half: 4.5, r: 4, arm: 45, kerbH: 0.15, spawn: { ...P(-37.75, -594), yaw: 0 } },
    // Rough road: a 9 m lane from z -320 to -660 with rolling swells, alternating one-side bumps, broken patches
    // and two crests. Kept clear of the measured straight (x -128..-112) and the surface pads (z > -290).
    rough: { x: O.x - 168, halfW: 4.5, z0: O.z - 320, z1: O.z - 665, spawn: { ...P(-168, -306), yaw: 0 } },
    sweeper: { cx: O.x + 100, cz: O.z - 580, R: 75, width: 14, runupX: O.x + 175, runupZ: [O.z - 360, O.z - 580], exitX: O.x + 25, exitZ: [O.z - 580, O.z - 460], spawn: { ...P(175, -362), yaw: 0 } },
  };
}

export const COURSE_ZONES = [
  ['straight', 'Measured straight'],
  ['parking', 'Parking bays'],
  ['uturn', 'U-turn street'],
  ['slalom', 'Tight slalom'],
  ['junction', 'Tight intersection'],
  ['sweeper', 'High-speed corner'],
  ['rough', 'Uneven road'],
];

/** Builds the course into a ProvingGround (uses its mesh builders, cones and signs). */
export function buildCourse(pg, plain, mark) {
  const p = pg.physics;
  const G = (pg.course = courseGeometry(pg.origin));
  buildRoughRoad(pg, G.rough, mark);
  const white = new THREE.Color(0xf2f2f2), yellow = new THREE.Color(0xf2c418), kerbCol = new THREE.Color(0xc9c9c4);
  const kerbTop = new THREE.Color(0xdedcd5), red = new THREE.Color(0xd8342c);
  // Raised kerb / pavement block (concrete, 15 cm high).
  const kerb = (x0, x1, z0, z1, h = 0.15) => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = Math.abs(x1 - x0) / 2, hz = Math.abs(z1 - z0) / 2;
    p.addStaticBox(cx, h / 2, cz, hx, h / 2, hz, SURFACES.concrete);
    plain.box(cx, h / 2, cz, hx * 2, h, hz * 2, kerbCol, { topColor: kerbTop });
  };
  const roundCorner = (x, z, r, h = 0.15) => {
    p.addStaticCylinder(x, h / 2, z, h / 2, r, SURFACES.concrete);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 24), new THREE.MeshStandardMaterial({ color: 0xdedcd5, roughness: 0.9 }));
    m.position.set(x, h / 2, z);
    m.receiveShadow = true;
    pg.group.add(m);
  };
  // A parked car: a static block the size of a small car, two-tone so it reads as a car.
  const parked = (x, z, rotY, color) => {
    p.addStaticBox(x, 0.75, z, 0.9, 0.6, 2.2, SURFACES.default, rotY);
    plain.box(x, 0.62, z, 1.8, 0.8, 4.4, new THREE.Color(color), { rotY });
    plain.box(x, 1.25, z, 1.6, 0.5, 2.4, new THREE.Color(0x2a3340), { rotY });
  };

  // ---- PARKING ----
  {
    const B = G.parking;
    const back = B.bays[0].z - B.bays[0].d / 2;
    mark.flat(O(pg).x + 80, 0.012, back, 8 * 2.5, 0.15, white);
    for (let k = 0; k <= 8; k++) mark.flat(O(pg).x + 80 + (k - 4) * 2.5, 0.012, B.bays[0].z, 0.12, B.bays[0].d, white);
    kerb(O(pg).x + 69, O(pg).x + 91, back - 1.2, back - 0.2); // kerb behind the bays (a wheel stop)
    const colors = [0x8f9bff, 0, 0x6b6f76, 0xd8a33a, 0, 0x2f7fe0, 0, 0xeef0f2];
    B.bays.forEach((b, k) => { if (b.occupied) parked(b.x, b.z + 0.2, 0, colors[k]); });
    // free bays get a big painted P
    B.bays.forEach((b) => { if (!b.occupied) mark.flat(b.x, 0.012, b.z + 1.6, 1.1, 0.25, yellow); });
    // parallel slot: kerb along x = kerbX, two parked cars, the gap painted
    const PP = B.parallel;
    kerb(PP.kerbX, PP.kerbX + 3, O(pg).z - 440, O(pg).z - 380);
    parked(PP.carA.x, PP.carA.z, 0, 0xd8342c);
    parked(PP.carB.x, PP.carB.z, 0, 0x2bb673);
    mark.flat(PP.kerbX - 1.1, 0.012, (PP.gapZ[0] + PP.gapZ[1]) / 2, 2.2, 0.12, yellow);
    mark.flat(PP.kerbX - 2.2, 0.012, (PP.gapZ[0] + PP.gapZ[1]) / 2, 0.12, PP.gapZ[1] - PP.gapZ[0], yellow);
    pg.addSign(O(pg).x + 80, O(pg).z - 437, 'PARKING · 2.5 m BAYS · PARALLEL 7 m');
  }

  // ---- U-TURN street ----
  {
    const U = G.uturn;
    kerb(U.x0 - 3, U.x0, U.z0, U.z1);
    kerb(U.x1, U.x1 + 3, U.z0, U.z1);
    mark.flat((U.x0 + U.x1) / 2, 0.012, (U.z0 + U.z1) / 2, 0.15, U.z1 - U.z0, white); // centre line
    for (let z = U.z1 - 8; z > U.z0 + 4; z -= 10) mark.flat((U.x0 + U.x1) / 2, 0.013, z, 0.16, 3, yellow);
    mark.flat((U.x0 + U.x1) / 2, 0.012, U.z1, U.x1 - U.x0, 0.4, white);
    pg.addSign((U.x0 + U.x1) / 2, U.z1 + 6, 'U-TURN · 12 m KERB TO KERB');
  }

  // ---- TIGHT SLALOM ----
  {
    const S = G.slalom;
    mark.flat(S.x, 0.012, S.cones[0].z + 30, 10, 0.5, white);
    for (const c of S.cones) pg.addCone(c.x, c.z);
    pg.addSign(S.x, S.cones[0].z + 36, 'TIGHT SLALOM · 12 m');
  }

  // ---- TIGHT INTERSECTION ----
  {
    const J = G.junction, h = J.half, r = J.r, L = J.arm;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      // pavement quadrant with a rounded corner facing the junction
      const X = (a) => J.cx + sx * a, Z = (a) => J.cz + sz * a;
      kerb(Math.min(X(h + r), X(h + L)), Math.max(X(h + r), X(h + L)), Math.min(Z(h), Z(h + L)), Math.max(Z(h), Z(h + L)));
      kerb(Math.min(X(h), X(h + r)), Math.max(X(h), X(h + r)), Math.min(Z(h + r), Z(h + L)), Math.max(Z(h + r), Z(h + L)));
      roundCorner(X(h + r), Z(h + r), r);
    }
    // lane lines and stop lines
    mark.flat(J.cx, 0.012, J.cz - h - L / 2 - 2, 0.15, L - 4, white);
    mark.flat(J.cx, 0.012, J.cz + h + L / 2 + 2, 0.15, L - 4, white);
    mark.flat(J.cx - h - L / 2 - 2, 0.012, J.cz, L - 4, 0.15, white);
    mark.flat(J.cx + h + L / 2 + 2, 0.012, J.cz, L - 4, 0.15, white);
    mark.flat(J.cx + h / 2, 0.012, J.cz + h + 1, h, 0.4, white);
    mark.flat(J.cx - h / 2, 0.012, J.cz - h - 1, h, 0.4, white);
    mark.flat(J.cx - h - 1, 0.012, J.cz + h / 2, 0.4, h, white);
    mark.flat(J.cx + h + 1, 0.012, J.cz - h / 2, 0.4, h, white);
    pg.addSign(J.cx + h + 6, J.cz + h + 12, 'TIGHT INTERSECTION · 9 m STREETS');
  }

  // ---- HIGH-SPEED CORNER ----
  {
    const W = G.sweeper, hw = W.width / 2;
    const line = (x, z0, z1, c) => mark.flat(x, 0.012, (z0 + z1) / 2, 0.3, Math.abs(z1 - z0), c);
    line(W.runupX - hw, W.runupZ[0], W.runupZ[1], white); line(W.runupX + hw, W.runupZ[0], W.runupZ[1], white);
    line(W.exitX - hw, W.exitZ[0], W.exitZ[1], white); line(W.exitX + hw, W.exitZ[0], W.exitZ[1], white);
    const N = 70;
    for (let k = 0; k < N; k++) {
      const a = (k + 0.5) / N * Math.PI; // 0 = east end, PI = west end, through north
      const seg = Math.PI / N;
      for (const [rr, c] of [[W.R - hw, k % 2 ? red : white], [W.R + hw, white]]) {
        const x = W.cx + Math.cos(a) * rr, z = W.cz - Math.sin(a) * rr;
        mark.flat(x, 0.012, z, 0.45, rr * seg * 1.02, c, a);
      }
    }
    // apex cones on the inside and a braking board
    for (const a of [Math.PI * 0.35, Math.PI * 0.5, Math.PI * 0.65]) pg.addCone(W.cx + Math.cos(a) * (W.R - hw - 1.2), W.cz - Math.sin(a) * (W.R - hw - 1.2));
    mark.flat(W.runupX, 0.012, W.runupZ[1] + 60, W.width, 0.6, yellow);
    pg.addSign(W.runupX, W.runupZ[0] + 6, 'HIGH-SPEED CORNER · 75 m RADIUS');
  }
}

const O = (pg) => pg.origin;

/**
 * The uneven road: everything is a static, gently sloped hump on the slab, so the wheels ride over it through the
 * suspension (nothing is scripted). Lane edges are painted; heights are realistic for a worn city street.
 */
function buildRoughRoad(pg, R, mark) {
  const white = new THREE.Color(0xf2f2f2), grey = new THREE.Color(0x56585c), tan = new THREE.Color(0x8a8578);
  const len = R.z0 - R.z1;
  mark.flat(R.x - R.halfW, 0.012, (R.z0 + R.z1) / 2, 0.25, len, white);
  mark.flat(R.x + R.halfW, 0.012, (R.z0 + R.z1) / 2, 0.25, len, white);
  // 1. rolling swells: 10 cm over 10 m, every 14 m
  for (let k = 0; k < 6; k++) pg.addBump(R.x, R.z0 - 12 - k * 14, 10, 2, 0.1, R.halfW, grey);
  // 2. alternating one-side bumps (only the left or the right wheels hit them): roll and a nudge, 6 cm
  for (let k = 0; k < 10; k++) pg.addBump(R.x + (k % 2 ? 1.6 : -1.6), R.z0 - 110 - k * 5.5, 1.6, 0.4, 0.06, 1.4, tan);
  // 3. broken patches: random low slabs (2-4 cm), seeded so the road is the same every time
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 14; k++) {
    const hw = 0.8 + rnd() * 1.4, base = 1.6 + rnd() * 2.2;
    pg.addBump(R.x + (rnd() - 0.5) * (2 * R.halfW - 2 * hw), R.z0 - 180 - k * 6 - rnd() * 3, base, base - 0.4, 0.02 + rnd() * 0.02, hw, grey);
  }
  // 4. two crests (35 cm over 18 m): the car goes light over the top at speed
  pg.addBump(R.x, R.z0 - 285, 18, 3, 0.35, R.halfW, grey);
  pg.addBump(R.x, R.z0 - 320, 18, 3, 0.35, R.halfW, grey);
  pg.addSign(R.x, R.z0 + 8, 'UNEVEN ROAD · SWELLS · BUMPS · PATCHES · CRESTS');
}
