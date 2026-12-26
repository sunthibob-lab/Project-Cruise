import { groups, GROUP } from '../physics/PhysicsWorld.js';

/**
 * What a police officer can see: a cone ahead of the car, `range` metres long and `half` radians to each
 * side, plus whatever happens right around the car (`near`). Buildings and other solid scenery block the
 * view; cars don't. On patrol the cone is shorter and narrower than in a chase, when they are looking for you.
 */
export const SIGHT = {
  patrol: { range: 100, half: 0.6, near: 9 },
  chase: { range: 135, half: 0.9, near: 24 },
};
const EYE = 1.0; // eye height above the car's origin
const SOLID = groups(0xffff, GROUP.STATIC);

/** Is the straight line between two points free of buildings and other solid scenery? */
export function clearLine(physics, ax, ay, az, bx, by, bz, margin = 0.5) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
  if (d < margin + 0.1) return true;
  const R = physics.RAPIER;
  const ray = new R.Ray({ x: ax, y: ay, z: az }, { x: dx / d, y: dy / d, z: dz / d });
  return !physics.world.castRay(ray, d - margin, true, R.QueryFilterFlags.EXCLUDE_SENSORS, SOLID);
}

/** Can the police car `vehicle` (its forward direction fx, fz) see the position `p`? */
export function canSee(physics, vehicle, fx, fz, p, sight) {
  const o = vehicle.position;
  const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz);
  if (d > sight.range) return false;
  if (d > sight.near && (dx * fx + dz * fz) / d < Math.cos(sight.half)) return false;
  return clearLine(physics, o.x, o.y + EYE, o.z, p.x, p.y + 0.5, p.z);
}

export const FAN = 13; // rays across the cone for the minimap

/**
 * How far the car sees along FAN directions across its cone (into `out`): the cone cut off where buildings
 * are in the way. (Same eye height and same solids as canSee, so the minimap shows what really counts.)
 */
export function sightFan(physics, vehicle, fx, fz, sight, out) {
  const o = vehicle.position, R = physics.RAPIER;
  for (let i = 0; i < FAN; i++) {
    const a = sight.half * ((2 * i) / (FAN - 1) - 1), c = Math.cos(a), s = Math.sin(a);
    const ray = new R.Ray({ x: o.x, y: o.y + EYE, z: o.z }, { x: fx * c - fz * s, y: 0, z: fz * c + fx * s });
    const hit = physics.world.castRay(ray, sight.range, true, R.QueryFilterFlags.EXCLUDE_SENSORS, SOLID);
    out[i] = hit ? hit.timeOfImpact : sight.range;
  }
  return out;
}
