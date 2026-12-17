/**
 * Route finding on the city's road grid. Nodes are the junctions of the grid (every road runs the full
 * width of the city, so neighbouring junctions are always connected). Routes are found with Dijkstra
 * over (junction, travel direction) states, so every turn costs a little extra: among routes of equal
 * length the one with the fewest turns wins, which is what a driver wants from a GPS. Starting against
 * the car's heading costs a U-turn penalty.
 *
 * Coordinates are world x / z. Directions: 0 = +x (east), 1 = +z (south), 2 = -x (west), 3 = -z (north).
 */
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const TURN_COST = 18; // metres added for each turn
const UTURN_COST = 90; // metres added for starting the route by turning around

export class RoadGraph {
  constructor(lines) {
    this.L = lines;
    this.n = lines.length;
    this.min = lines[0];
    this.max = lines[lines.length - 1];
  }

  node(i, j) {
    return i * this.n + j;
  }

  pos(id) {
    return { x: this.L[Math.floor(id / this.n)], z: this.L[id % this.n] };
  }

  /** Index of the grid interval containing v (clamped). */
  cell(v) {
    for (let k = 0; k < this.n - 1; k++) if (v <= this.L[k + 1]) return k;
    return this.n - 2;
  }

  /**
   * Nearest point on any road centreline, with the junctions at both ends of its stretch of road.
   * Returns { x, z, a, b, dist } (a / b node ids; along a road running east-west a is the west end).
   */
  snap(x, z) {
    const cx = Math.min(this.max, Math.max(this.min, x));
    const cz = Math.min(this.max, Math.max(this.min, z));
    let best = null;
    for (let i = 0; i < this.n; i++) {
      // North-south road at x = L[i].
      const d = Math.hypot(x - this.L[i], z - cz);
      if (!best || d < best.dist) {
        const j = this.cell(cz);
        best = { x: this.L[i], z: cz, a: this.node(i, j), b: this.node(i, j + 1), dist: d };
      }
    }
    for (let j = 0; j < this.n; j++) {
      const d = Math.hypot(x - cx, z - this.L[j]);
      if (d < best.dist) {
        const i = this.cell(cx);
        best = { x: cx, z: this.L[j], a: this.node(i, j), b: this.node(i + 1, j), dist: d };
      }
    }
    return best;
  }

  neighbours(id) {
    const i = Math.floor(id / this.n), j = id % this.n;
    const out = [];
    DIRS.forEach(([di, dj], dir) => {
      const ni = i + di, nj = j + dj;
      if (ni >= 0 && nj >= 0 && ni < this.n && nj < this.n) out.push([this.node(ni, nj), dir, Math.abs(this.L[ni] - this.L[i]) + Math.abs(this.L[nj] - this.L[j])]);
    });
    return out;
  }

  static dirOf(dx, dz) {
    if (Math.abs(dx) >= Math.abs(dz)) return dx >= 0 ? 0 : 2;
    return dz >= 0 ? 1 : 3;
  }

  /**
   * Route from a position (with an optional heading vector) to a target point.
   * Returns { points: [{x, z}], length } where points start at `from` and end at `to`.
   */
  route(from, to, heading = null) {
    const s = this.snap(from.x, from.z);
    const t = this.snap(to.x, to.z);
    const pts = (path) => {
      const out = [{ x: from.x, z: from.z }];
      const push = (p) => {
        const q = out[out.length - 1];
        if (Math.hypot(p.x - q.x, p.z - q.z) > 0.5) out.push({ x: p.x, z: p.z });
      };
      push(s);
      for (const id of path) push(this.pos(id));
      push(t);
      push(to);
      return out;
    };
    const legCost = (fromP, toP, dirIn) => {
      const d = Math.abs(toP.x - fromP.x) + Math.abs(toP.z - fromP.z);
      if (d < 0.5) return { d: 0, dir: dirIn };
      const dir = RoadGraph.dirOf(toP.x - fromP.x, toP.z - fromP.z);
      return { d, dir };
    };
    const headingDir = heading && Math.hypot(heading.x, heading.z) > 0.1 ? RoadGraph.dirOf(heading.x, heading.z) : -1;

    // Same stretch of road and the target is ahead (or there is no heading): drive straight there.
    const sameEdge = (s.a === t.a && s.b === t.b) || (s.a === t.b && s.b === t.a);
    let bestDirect = Infinity;
    if (sameEdge) {
      const { d, dir } = legCost(s, t, headingDir);
      bestDirect = d + (headingDir >= 0 && d > 0.5 && (dir + 2) % 4 === headingDir ? UTURN_COST : 0);
    }

    // Dijkstra over (node, arrival direction).
    const N = this.n * this.n * 4;
    const dist = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    for (const id of new Set([s.a, s.b])) {
      const p = this.pos(id);
      const { d, dir } = legCost(s, p, headingDir);
      const st = id * 4 + (dir < 0 ? 0 : dir);
      const c = d + (headingDir >= 0 && d > 0.5 && (dir + 2) % 4 === headingDir ? UTURN_COST : 0);
      if (c < dist[st]) dist[st] = c;
    }
    for (;;) {
      let u = -1, best = Infinity;
      for (let k = 0; k < N; k++) if (!done[k] && dist[k] < best) { best = dist[k]; u = k; }
      if (u < 0) break;
      done[u] = 1;
      const id = u >> 2, din = u & 3;
      for (const [nb, dir, len] of this.neighbours(id)) {
        if ((dir + 2) % 4 === din) continue; // no U-turns at junctions
        const c = best + len + (dir !== din ? TURN_COST : 0);
        const st = nb * 4 + dir;
        if (c < dist[st]) { dist[st] = c; prev[st] = u; }
      }
    }
    let bestEnd = -1, bestCost = Infinity;
    for (const id of new Set([t.a, t.b])) {
      const p = this.pos(id);
      const { d, dir } = legCost(p, t, -1);
      for (let din = 0; din < 4; din++) {
        const st = id * 4 + din;
        if (dist[st] === Infinity) continue;
        if (d > 0.5 && (dir + 2) % 4 === din) continue; // would need a U-turn at the last junction
        const c = dist[st] + d + (d > 0.5 && dir !== din ? TURN_COST : 0);
        if (c < bestCost) { bestCost = c; bestEnd = st; }
      }
    }
    if (bestDirect <= bestCost) {
      const points = pts([]);
      return { points, length: polyLength(points) };
    }
    const path = [];
    for (let st = bestEnd; st >= 0; st = prev[st]) path.unshift(st >> 2);
    const points = pts(path);
    return { points, length: polyLength(points) };
  }
}

export function polyLength(points) {
  let L = 0;
  for (let k = 1; k < points.length; k++) L += Math.hypot(points[k].x - points[k - 1].x, points[k].z - points[k - 1].z);
  return L;
}

/**
 * The next manoeuvre along a route: the first corner sharper than ~30 degrees.
 * Returns { turn: 'left' | 'right' | 'arrive', dist } (dist in metres along the route from points[0]).
 */
export function nextManeuver(points) {
  let along = 0;
  for (let k = 1; k < points.length - 1; k++) {
    const a = points[k - 1], b = points[k], c = points[k + 1];
    along += Math.hypot(b.x - a.x, b.z - a.z);
    const d1x = b.x - a.x, d1z = b.z - a.z, d2x = c.x - b.x, d2z = c.z - b.z;
    const l1 = Math.hypot(d1x, d1z), l2 = Math.hypot(d2x, d2z);
    if (l1 < 6 || l2 < 6) continue; // lane offsets and tiny jogs are not turns
    const cross = (d1z * d2x - d1x * d2z) / (l1 * l2); // > 0: left (x east, z south, heading north = -z)
    if (Math.abs(cross) > 0.5) return { turn: cross > 0 ? 'left' : 'right', dist: along, index: k };
  }
  return { turn: 'arrive', dist: polyLength(points), index: points.length - 1 };
}
