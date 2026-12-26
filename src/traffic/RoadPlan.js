import { LANE_OFFSETS } from './Route.js';

/**
 * Shortest-way planning on the city's road grid, for police units that need to get somewhere quickly.
 * Nodes are junctions (i, j) at (L[i], L[j]); a state is "arriving at a junction with a heading".
 * Costs are metres, with extra metres for turning (a turn costs time). No U-turns at junctions.
 */
const DX = [1, 0, -1, 0], DZ = [0, 1, 0, -1]; // headings: +x, +z, -x, -z
const RIGHT_COST = 14, LEFT_COST = 22;

export const headingOf = (axis, dir) => (axis === 'x' ? (dir > 0 ? 0 : 2) : dir > 0 ? 1 : 3);

export function nearestLine(L, c) {
  const i = Math.round((c - L[0]) / (L[1] - L[0]));
  return i < 0 ? 0 : i > L.length - 1 ? L.length - 1 : i;
}

/** The road (x, z) is on, or closest to: { axis, r, off (metres from its centreline), along }. */
export function roadAt(L, x, z) {
  const i = nearestLine(L, x), j = nearestLine(L, z);
  const di = Math.abs(x - L[i]), dj = Math.abs(z - L[j]);
  return di < dj ? { axis: 'z', r: i, off: di, along: z } : { axis: 'x', r: j, off: dj, along: x };
}

/** Is (x, z) on (or right beside) a street of the grid? */
export function onGrid(L, x, z, margin = 10) {
  const n = L.length - 1;
  if (x < L[0] - margin || x > L[n] + margin || z < L[0] - margin || z > L[n] + margin) return false;
  return roadAt(L, x, z).off < margin;
}

const turnCost = (h, h2) => { const d = (h2 - h + 4) % 4; return d === 0 ? 0 : d === 1 ? RIGHT_COST : LEFT_COST; };

/**
 * Best way from "arriving at junction (i, j) with heading h" to `goal` { x, z }.
 * Returns { cost (metres), h (heading to leave the junction with) }, or null.
 */
export function planFrom(L, i, j, h, goal) {
  const n = L.length, W = n * n * 4;
  const gi = nearestLine(L, goal.x), gj = nearestLine(L, goal.z);
  const ox = goal.x - L[gi], oz = goal.z - L[gj];
  // Goal on a junction, or part-way along one block reached from either end.
  const ends = [];
  const atNode = Math.abs(ox) < 9 && Math.abs(oz) < 9;
  if (!atNode) {
    if (Math.abs(ox) < Math.abs(oz)) {
      const a = oz > 0 ? gj : gj - 1;
      if (a >= 0) ends.push({ i: gi, j: a, h: 1, d: goal.z - L[a] });
      if (a + 1 < n) ends.push({ i: gi, j: a + 1, h: 3, d: L[a + 1] - goal.z });
    } else {
      const a = ox > 0 ? gi : gi - 1;
      if (a >= 0) ends.push({ i: a, j: gj, h: 0, d: goal.x - L[a] });
      if (a + 1 < n) ends.push({ i: a + 1, j: gj, h: 2, d: L[a + 1] - goal.x });
    }
  }
  const dist = new Float64Array(W).fill(Infinity);
  const first = new Int8Array(W).fill(-1);
  const id = (a, b, k) => (a * n + b) * 4 + k;
  const start = id(i, j, h);
  dist[start] = 0;
  let open = [start], best = null;
  while (open.length) {
    let m = 0;
    for (let q = 1; q < open.length; q++) if (dist[open[q]] < dist[open[m]]) m = q;
    const cur = open[m];
    open[m] = open[open.length - 1];
    open.pop();
    const d = dist[cur];
    if (best && d >= best.cost) break;
    const ch = cur & 3, cj = (cur >> 2) % n, ci = Math.floor((cur >> 2) / n);
    if (atNode && ci === gi && cj === gj) { best = { cost: d, h: first[cur] < 0 ? ch : first[cur] }; break; }
    for (const e of ends) {
      if (e.i !== ci || e.j !== cj || e.h === (ch + 2) % 4) continue;
      const c = d + turnCost(ch, e.h) + e.d;
      if (!best || c < best.cost) best = { cost: c, h: first[cur] < 0 ? e.h : first[cur] };
    }
    for (let k = 0; k < 4; k++) {
      if (k === (ch + 2) % 4) continue;
      const a = ci + DX[k], b = cj + DZ[k];
      if (a < 0 || b < 0 || a >= n || b >= n) continue;
      const to = id(a, b, k);
      const c = d + turnCost(ch, k) + Math.abs(L[a] - L[ci]) + Math.abs(L[b] - L[cj]);
      if (c < dist[to] - 1e-6) {
        if (dist[to] === Infinity) open.push(to);
        dist[to] = c;
        first[to] = first[cur] < 0 ? k : first[cur];
      }
    }
  }
  return best;
}

/**
 * Driving distance from a spot on a road, heading along it, to `goal`: { ahead, back } in metres, carrying
 * on ahead or turning round first (Infinity when there is no road that way).
 */
export function wayTo(L, axis, r, dir, along, goal) {
  const go = (d) => {
    const g = roadAt(L, goal.x, goal.z);
    const k = nextNode(L, along, d);
    if (k < 0) return Infinity;
    if (g.axis === axis && g.r === r && (g.along - along) * d >= 0 && (L[k] - g.along) * d >= -9) return Math.abs(g.along - along);
    const i = axis === 'z' ? r : k, j = axis === 'z' ? k : r;
    const p = planFrom(L, i, j, headingOf(axis, d), goal);
    return p ? Math.abs(L[k] - along) + p.cost : Infinity;
  };
  return { ahead: go(dir), back: go(-dir) };
}

/** Index of the next junction along a road from `along` in direction `dir`, or -1. */
export function nextNode(L, along, dir) {
  if (dir > 0) { for (let i = 0; i < L.length; i++) if (L[i] > along + 0.5) return i; } else for (let i = L.length - 1; i >= 0; i--) if (L[i] < along - 0.5) return i;
  return -1;
}

/**
 * Where a car at (x, z) facing (hx, hz) can join the lanes: { axis, r, dir, lane, pos }, a valid start for
 * a Route, or null when it is further than `reach` from any street.
 */
export function laneStart(L, x, z, hx, hz, reach = 14) {
  const n = L.length - 1;
  let best = null;
  for (const axis of ['x', 'z']) {
    const r = nearestLine(L, axis === 'z' ? x : z);
    const off = (axis === 'z' ? x : z) - L[r];
    let along = axis === 'z' ? z : x;
    if (Math.abs(off) > reach || along < L[0] - reach || along > L[n] + reach) continue;
    const h = axis === 'z' ? hz : hx;
    const score = Math.abs(off) + (1 - Math.abs(h)) * 14;
    if (best && score >= best.score) continue;
    let dir = h >= 0 ? 1 : -1;
    along = Math.max(L[0], Math.min(L[n], along));
    if (nextNode(L, along, dir) < 0) dir = -dir;
    // Too close to a junction to plan a turn there: join on its far side (or turn round at the edge of town).
    const k = nextNode(L, along, dir);
    if ((L[k] - along) * dir < 15) {
      if (nextNode(L, L[k], dir) >= 0) along = L[k] + dir * 12;
      else { dir = -dir; along = L[k] + dir * 12; }
    } else {
      const b = nearestLine(L, along);
      if ((along - L[b]) * dir >= -0.5 && (along - L[b]) * dir < 12) along = L[b] + dir * 12;
    }
    const right = axis === 'z' ? -dir * off : dir * off; // metres to the right of the centreline
    best = { score, start: { axis, r, dir, lane: right < (LANE_OFFSETS[0] + LANE_OFFSETS[1]) / 2 ? 0 : 1, pos: along } };
  }
  return best && best.start;
}
