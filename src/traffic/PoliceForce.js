import * as THREE from 'three';
import { Route } from './Route.js';
import { HighwayRoute } from './HighwayRoute.js';
import { ChaseDriver } from './ChaseDriver.js';
import { FAN, SIGHT, canSee, clearLine, sightFan } from './PoliceVision.js';
import { nearestLine, nextNode, onGrid, roadAt, wayTo, laneStart } from './RoadPlan.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const _f = new THREE.Vector3();

/** Units the force tries to have on the chase at 1..5 stars (capped by the traffic density setting). */
export const UNITS = [4, 6, 8, 10, 12];
/** Seconds out of everyone's sight to get away at 1..5 stars. */
export const HIDE_TIME = [9, 11, 13, 15, 17];
const HEAT = { 'red light': 1, speeding: 1, 'reckless driving': 2, 'hit a pedestrian': 2, 'rammed a police car': 3 };
const HEAT_RATE = 1 / 22; // stars per second while they can see you
const CHASE_SPEED = 46; // m/s (165 km/h): top speed in a chase
const SEARCH_SPEED = 19;
const CLOSE = 42; // metres: inside this, and with a clear line, a unit leaves the lanes and goes for the car
const TRAIL_LEN = 420; // metres of the player's path the police remember
const TRAIL_STEP = 4;
const TURN_V = { right: 10.8, left: 12.2 };
// Places around the player (metres ahead, metres to the right), taken in this order.
const SLOTS = [[-6.2, 0], [0.4, -2.7], [0.4, 2.7], [7.6, 0], [-6.4, 3.4], [-6.4, -3.4], [7.6, -3.4], [7.6, 3.4]];

/**
 * The police: patrols that watch the road ahead of them, and the chase once they have a reason.
 *
 *  - A patrol only reacts to what is in its view cone (see PoliceVision) or to what people report.
 *  - In a chase the units share one picture of the player by radio: whoever sees the car updates its
 *    position for all of them. Out of everyone's sight they go to where it was last seen, then spread out
 *    and search, and after a while they give up.
 *  - Some units stay behind the player, the others drive to the junctions the player is about to reach.
 *    Near the player they take places around the car to box it in.
 *  - Stars (1-5) rise while the chase goes on and with every rammed cruiser; more stars bring more units.
 *    Extra units are placed on streets the player can't see, and leave again when it is over.
 *
 * All of them are ordinary physics cars; ChaseDriver only works their pedals and steering.
 */
export class PoliceForce {
  constructor(traffic) {
    this.traffic = traffic;
    this.state = {
      active: false, t: 0, escape: 0, busted: 0, cars: new Set(), nearest: Infinity, outcome: null, reason: '',
      heat: 1, stars: 1, seen: false, unseen: 0, // seen: some unit has the player in sight right now
      last: { x: 0, z: 0, vx: 0, vz: 0 }, // where the player was when last seen
    };
    this.trail = []; // where the player drove while in sight: { x, z, s, v }
    this.lookTimer = 0;
    this.planTimer = 0;
    this.sendTimer = 0;
    this.ramCooldown = 0;
    this.watching = false; // a patrol has the player in view (no chase)
    this.maxUnits = null; // override for tests
  }

  get player() { return this.traffic.player; }

  units() {
    const n = UNITS[this.state.stars - 1];
    const target = this.traffic.target;
    const cap = this.maxUnits ?? (target <= 0 ? 0 : clamp(4 + Math.round(target * 0.28), 4, 14));
    return Math.min(n, cap);
  }

  /** Sight model of a police car now. */
  sightOf(car) { return this.state.active && car.pursuit ? SIGHT.chase : SIGHT.patrol; }

  /** Update which police cars see the player: `car.sees`. */
  look() {
    const pp = this.player.position;
    let any = false;
    for (const car of this.traffic.cars) {
      if (car.style !== 'police') continue;
      car.sees = false;
      if (car.driver.lite || car.vehicle.damage.failed) continue;
      _f.set(0, 0, -1).applyQuaternion(car.vehicle.quaternion);
      car.sees = canSee(this.traffic.physics, car.vehicle, _f.x, _f.z, pp, this.sightOf(car));
      if (car.sees) any = true;
    }
    this.watching = any;
    return any;
  }

  /** The nearest police car that has the player in view right now, or null. */
  witnessCar() {
    this.look();
    const pp = this.player.position;
    let best = null, bd = Infinity;
    for (const car of this.traffic.cars) {
      if (!car.sees || !this.canChase(car)) continue;
      const d = Math.hypot(car.vehicle.position.x - pp.x, car.vehicle.position.z - pp.z);
      if (d < bd) { bd = d; best = car; }
    }
    return best;
  }

  canChase(car) {
    // Highway patrols stay on the loop, so they only chase a player who is on it.
    return !car.hwy || this.traffic.playerHwyDist < 46;
  }

  // ------------------------------------------------------------------ start / end
  start(reason, car) {
    const P = this.state, pp = this.player.position, v = this.player.body.linvel();
    P.active = true; P.t = 0; P.escape = 0; P.busted = 0; P.outcome = null; P.reason = reason;
    P.heat = HEAT[reason] ?? 1;
    P.stars = Math.floor(P.heat);
    P.seen = !!car; P.unseen = 0;
    P.last = { x: pp.x, z: pp.z, vx: v.x, vz: v.z };
    P.cars.clear();
    this.trail.length = 0;
    this.planTimer = 0;
    this.sendTimer = 1.2;
    if (car) this.join(car);
    this.recruit();
  }

  join(car) {
    const P = this.state;
    P.cars.add(car);
    car.pursuit = true;
    car.alert = 1e9; // keeps it out of the simplified mode and its siren on
    car.siren = true;
    if (car.driver.lite) this.traffic.exitLite(car);
    car.driver.setPursuit(true);
    car.driver.passing = null;
    if (car.chase?.reversing > 0) car.vehicle.drivetrain.shiftTo(1);
    car.chase = new ChaseDriver(car, this.traffic.physics, this.traffic.net.roadLines);
    car.chase.order = { mode: 'road', vmax: CHASE_SPEED };
    this.reroute(car, this.estimate());
  }

  /** Take a car off the chase; it drives on as normal traffic. */
  drop(car) {
    this.state.cars.delete(car);
    if (!car.pursuit) return;
    this.standDown(car);
    this.toTraffic(car);
  }

  standDown(car) {
    car.pursuit = false;
    car.alert = 0;
    car.siren = false;
    car.driver.setPursuit(false);
    car.driver.stuckTime = 0;
  }

  toTraffic(car) {
    if (car.chase?.reversing > 0) car.vehicle.drivetrain.shiftTo(1);
    car.chase = null;
    this.rejoin(car, car.driver.cruise);
  }

  /** Clear the scene after a chase: back out from around the player and drive off, then rejoin the traffic. */
  clearScene(dt) {
    this.planTimer -= dt;
    if (this.planTimer > 0) return;
    this.planTimer = 0.5;
    const pp = this.player.position, L = this.traffic.net.roadLines, n = L.length - 1;
    for (const car of this.traffic.cars) {
      const c = car.chase;
      if (!c || car.pursuit) continue;
      const p = car.vehicle.position, d = Math.hypot(p.x - pp.x, p.z - pp.z);
      c.leaving += 0.5;
      if ((d > 45 && car.driver.lateralError < 3) || c.leaving > 40 || car.vehicle.damage.failed) { this.toTraffic(car); continue; }
      if (!car.exit) { // somewhere a few blocks off, on our own side of the player
        const i = nearestLine(L, p.x + Math.sign(p.x - pp.x) * 200), j = nearestLine(L, p.z + Math.sign(p.z - pp.z) * 200);
        car.exit = { x: L[clamp(i, 0, n)], z: L[clamp(j, 0, n)] };
      }
      this.setMode(c, 'road');
      c.order.vmax = 13;
      this.reroute(car, car.exit);
      if (c.order.mode !== 'road') this.toTraffic(car); // no street here
    }
  }

  end(outcome) {
    const P = this.state;
    P.active = false;
    P.outcome = outcome;
    P.seen = false;
    for (const car of P.cars) {
      this.standDown(car);
      car.exit = null;
      car.chase.leaving = 0;
    }
    P.cars.clear();
    this.trail.length = 0;
  }

  /** Something else happened while they were already after the player. */
  provoke(amount) {
    if (!this.state.active || this.ramCooldown > 0) return;
    this.ramCooldown = 3;
    this.state.heat = Math.min(5.99, this.state.heat + amount);
  }

  // ------------------------------------------------------------------ routes
  /** Put a car's route on the lane it is in (or nearest to) now. False when there is no road here. */
  rejoin(car, cruise, target = null) {
    const T = this.traffic, v = car.vehicle, p = v.position, d = car.driver;
    _f.set(0, 0, -1).applyQuaternion(v.quaternion);
    const st = laneStart(T.net.roadLines, p.x, p.z, _f.x, _f.z);
    let route = null;
    if (st) {
      route = new Route(T.net, st, cruise);
      route.target = target;
      route.turnV = target ? TURN_V : null;
      car.hwy = false;
    } else if (T.highway) {
      const pr = T.highway.project(p.x, p.z);
      if (pr.dist < 14) {
        const t = T.highway.tangent(pr.u), dir = pr.o < 0 ? 1 : -1; // keep to our own carriageway
        const off = Math.abs(pr.o);
        route = new HighwayRoute(T.highway, { dir, lane: off < 4.5 ? 0 : off < 8 ? 1 : 2, u: pr.u }, cruise);
        car.hwy = true;
      }
    }
    if (!route) return false;
    route.ensure(150);
    d.setRoute(route);
    return true;
  }

  /** Plan the way to `goal` from here, turning round in the road when that is much shorter. */
  reroute(car, goal) {
    const d = car.driver, L = this.traffic.net.roadLines;
    car.goal = car.goal || { x: 0, z: 0 };
    car.goal.x = goal.x; car.goal.z = goal.z;
    if (d.route.hwy) { d.route.cruise = CHASE_SPEED; this.lift(d.route); if (d.lateralError < 8) return; }
    if (d.route.hwy || !d.route.target || d.lateralError > 6) {
      if (!this.rejoin(car, CHASE_SPEED, car.goal)) { car.chase.order.mode = 'close'; return; }
    }
    const r = d.route;
    if (r.hwy) return;
    r.target = car.goal;
    const p = r.pts[Math.min(d.idx + 1, r.pts.length - 1)];
    if (p.seg) {
      const { axis, r: road, dir } = p.seg, pos = car.vehicle.position;
      const along = axis === 'z' ? pos.z : pos.x;
      const w = wayTo(L, axis, road, dir, along, car.goal);
      const sp = Math.max(0, car.vehicle.forwardSpeed);
      if (car.chase.sinceTurn > 7 && w.back + 60 + sp * 3 < w.ahead && this.roomToTurn(car, axis, along)) {
        if (r.uTurn(d.s, 3 + Math.max(0, sp * sp - 27) / 13)) { car.chase.sinceTurn = 0; return; }
      }
    }
    r.replan(d.s, 6 + Math.max(0, car.vehicle.forwardSpeed) * 0.3);
  }

  /** Route points keep the speed they were planned with: raise them to chase speed. */
  lift(route) {
    for (const p of route.pts) if (p.o !== undefined) p.v = Math.min(CHASE_SPEED, route.geo.corner(route.geo.seg(p.u).k) ? Math.sqrt(8 * (route.geo.r + p.o)) : CHASE_SPEED);
  }

  /** No other car close enough to be hit by a U-turn here? */
  roomToTurn(car, axis, along) {
    const p = car.vehicle.position;
    for (const ag of this.traffic.agents) {
      if (ag.vehicle === car.vehicle || ag.isPed) continue;
      const q = ag.vehicle.position;
      const cross = Math.abs(axis === 'z' ? q.x - p.x : q.z - p.z), al = Math.abs((axis === 'z' ? q.z : q.x) - along);
      if (cross < 14 && al < 16) return false;
    }
    return true;
  }

  /** Where the player probably is: the real place while in sight, else where they were last seen heading. */
  estimate() {
    const P = this.state;
    if (P.unseen < 0.2) return this.player.position; // (looks come every 0.15 s)
    const t = Math.min(P.unseen, 4);
    return { x: P.last.x + P.last.vx * t, z: P.last.z + P.last.vz * t };
  }

  // ------------------------------------------------------------------ more units
  recruit() {
    const P = this.state, T = this.traffic, e = this.estimate();
    const near = T.cars.filter((c) => c.style === 'police' && !P.cars.has(c) && !c.vehicle.damage.failed && this.canChase(c))
      .map((c) => ({ c, d: Math.hypot(c.vehicle.position.x - e.x, c.vehicle.position.z - e.z) }))
      .filter((o) => o.d < 210).sort((a, b) => a.d - b.d);
    for (const { c } of near) { if (P.cars.size >= this.units()) break; this.join(c); }
  }

  /** Can the player see this spot? (Used to bring units in where nobody watches them appear.) */
  hidden(x, z) {
    const p = this.player.position;
    const d = Math.hypot(x - p.x, z - p.z);
    return d > 260 || !clearLine(this.traffic.physics, p.x, p.y + 1.6, p.z, x, 1.2, z);
  }

  /** Bring one more unit in from a street out of sight, facing the chase. */
  send() {
    const T = this.traffic, P = this.state, e = this.estimate(), L = T.net.roadLines;
    const v = P.last, sp = Math.hypot(v.vx, v.vz);
    let spawn = null;
    if (T.highway && T.playerHwyDist < 16) {
      // On the highway: join behind them (or ahead, to slow them down) on their own side.
      const geo = T.highway, pr = geo.project(e.x, e.z), dir = pr.o < 0 ? 1 : -1;
      for (const du of [-190, 240, -230, 290]) {
        const lane = Math.floor(T.rand() * 3), u = pr.u + dir * (du + T.rand() * 30);
        const q = geo.at(u, geo.laneOffset(dir, lane));
        if (T.cars.some((c) => Math.hypot(c.vehicle.position.x - q.x, c.vehicle.position.z - q.z) < 18)) continue;
        const t = geo.tangent(u);
        spawn = { hwy: { dir, lane, u }, x: q.x, z: q.z, yaw: Math.atan2(-t.x * dir, -t.z * dir) };
        break;
      }
    } else {
      let best = -Infinity;
      for (let n = 0; n < 14; n++) {
        const s = T.findSpawn(95, onGrid(L, e.x, e.z) ? 210 : 420, true, e);
        if (!s || !this.hidden(s.x, s.z)) continue;
        const dx = s.x - e.x, dz = s.z - e.z, d = Math.hypot(dx, dz);
        // Ahead of the player rather than behind, and already pointing the right way.
        const ahead = sp > 4 ? (dx * v.vx + dz * v.vz) / (d * sp) : 0;
        const hx = s.start.axis === 'x' ? s.start.dir : 0, hz = s.start.axis === 'z' ? s.start.dir : 0;
        const score = ahead * 60 - (hx * dx + hz * dz) / d * 40 - d * 0.35;
        if (score > best) { best = score; spawn = s; }
      }
    }
    if (!spawn) return false;
    const car = T.spawnAt(spawn, 'police', 'normal', true);
    if (!spawn.hwy) T.rollingStart(car, 17);
    this.join(car);
    return true;
  }

  // ------------------------------------------------------------------ every frame
  update(dt) {
    const P = this.state, T = this.traffic;
    if (this.ramCooldown > 0) this.ramCooldown -= dt;
    this.lookTimer -= dt;
    if (this.lookTimer <= 0) {
      this.lookTimer = 0.15;
      const any = this.look();
      if (P.active && any) {
        // Whoever sees them tells everybody.
        const pp = this.player.position, v = this.player.body.linvel();
        P.last = { x: pp.x, z: pp.z, vx: v.x, vz: v.z };
        P.unseen = 0;
      }
    }
    if (!P.active) { this.clearScene(dt); this.sendHome(); return; }
    P.t += dt;
    P.unseen += dt;
    P.seen = P.unseen < 0.8; // a lamp post in the way is not a hiding place
    if (P.seen) this.mark();

    // Heat: rises while they have you in sight.
    if (P.seen) P.heat = Math.min(5.99, P.heat + dt * HEAT_RATE);
    const stars = clamp(Math.floor(P.heat), 1, 5);
    if (stars > P.stars) { P.stars = stars; T.onPursuit?.('stars', { stars }); }

    // Who is still in it.
    const pp = this.player.position, e = this.estimate();
    let nearest = Infinity, around = 0;
    for (const car of [...P.cars]) {
      const v = car.vehicle, d = Math.hypot(v.position.x - pp.x, v.position.z - pp.z);
      const out = v.damage.failed || car.driver.flippedTime > 3 || car.driver.stuckTime > 9;
      if (out || !this.canChase(car) || (Math.hypot(v.position.x - e.x, v.position.z - e.z) > 290 && P.cars.size > 1)) { // wrecked, stuck or left far behind
        this.drop(car);
        if (car.extra && this.hidden(v.position.x, v.position.z)) T.removeCar(car);
        continue;
      }
      nearest = Math.min(nearest, d);
      if (d < 12) around++;
    }
    P.nearest = nearest;

    // Reinforcements, quickly, until the wanted level is met.
    this.sendTimer -= dt;
    if (this.sendTimer <= 0) {
      this.sendTimer = 1.1 - P.stars * 0.12;
      if (P.cars.size < this.units()) {
        this.recruit();
        if (P.cars.size < this.units()) this.send();
      }
    }

    this.planTimer -= dt;
    if (this.planTimer <= 0) {
      this.planTimer = 0.25;
      this.assign();
    }

    // Busted: held (almost) still with police right there. More cars around you, less time to get out.
    const held = around > 0 && this.player.speed < 3.5;
    P.busted = held ? Math.min(1, P.busted + dt / Math.max(1.8, 3.2 - around * 0.25)) : Math.max(0, P.busted - dt / 2);
    // Escaped: nobody has seen you for a while (quicker when they are all far away).
    if (P.seen) P.escape = Math.max(0, P.escape - dt / 2);
    else P.escape = Math.min(1, P.escape + (dt / HIDE_TIME[P.stars - 1]) * (nearest > 200 ? 1.5 : 1));
    if (P.busted >= 1) T.endPursuit('busted');
    else if (P.escape >= 1) T.endPursuit('escaped');
  }

  /** Remember where the player drove (only what the police saw). */
  mark() {
    const tr = this.trail, p = this.player.position;
    const l = tr[tr.length - 1];
    const ds = l ? Math.hypot(p.x - l.x, p.z - l.z) : 0;
    if (l && ds < TRAIL_STEP) return;
    if (l && ds > 40) tr.length = 0; // lost them for a while: this is a new trail
    tr.push({ x: p.x, z: p.z, s: tr.length ? l.s + ds : 0, v: CHASE_SPEED });
    // Corner speed two points back, from the bend through its neighbours.
    const n = tr.length;
    if (n >= 5) {
      const a = tr[n - 5], b = tr[n - 3], c = tr[n - 1];
      const h1 = Math.atan2(b.z - a.z, b.x - a.x), h2 = Math.atan2(c.z - b.z, c.x - b.x);
      const dh = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
      const k = dh / Math.max(1, (c.s - a.s) / 2);
      if (k > 0.004) b.v = clamp(Math.sqrt(8.2 / k), 6, CHASE_SPEED);
    }
    while (tr.length > 3 && tr[tr.length - 1].s - tr[0].s > TRAIL_LEN) tr.shift();
  }

  /** Junctions the player is heading for: [{ x, z, d }], nearest first. */
  ahead(e) {
    const L = this.traffic.net.roadLines, v = this.state.last;
    if (!onGrid(L, e.x, e.z, 12)) return [];
    const road = roadAt(L, e.x, e.z), va = road.axis === 'z' ? v.vz : v.vx;
    if (Math.abs(va) < 3) return [];
    const dir = Math.sign(va), out = [];
    let k = nextNode(L, road.along, dir);
    while (k >= 0 && k < L.length && out.length < 4) {
      const x = road.axis === 'z' ? L[road.r] : L[k], z = road.axis === 'z' ? L[k] : L[road.r];
      out.push({ x, z, d: Math.abs(L[k] - road.along), taken: 0 });
      k += dir;
    }
    return out;
  }

  /** Give every unit its order. */
  assign() {
    const P = this.state, T = this.traffic, L = T.net.roadLines;
    const e = this.estimate(), ps = Math.hypot(P.last.vx, P.last.vz);
    const list = [...P.cars].map((car) => {
      const p = car.vehicle.position;
      return { car, d: Math.hypot(p.x - e.x, p.z - e.z) };
    }).sort((a, b) => a.d - b.d);
    if (P.unseen > 4) { this.search(list, e); return; } // until then: carry on as if they kept going
    for (const { car } of list) { car.searched = false; car.beat = null; }

    const nodes = this.ahead(e), grid = onGrid(L, e.x, e.z, 12);
    const tails = Math.max(1, Math.ceil(list.length * 0.45));
    const pv = this.player.body.linvel();
    const hs = Math.hypot(pv.x, pv.z) || 1;
    // Places around the player; on a street, only those on the tarmac.
    let hx = pv.x / hs, hz = pv.z / hs;
    if (hs < 3.5) { _f.set(0, 0, -1).applyQuaternion(this.player.quaternion); hx = _f.x; hz = _f.z; }
    const onRoad = grid && roadAt(L, e.x, e.z).off < 7.6;
    const free = SLOTS.map((s, i) => ({ s, i })).filter(({ s }) => {
      if (!onRoad) return true;
      const r = roadAt(L, e.x + hx * s[0] - hz * s[1], e.z + hz * s[0] + hx * s[1]);
      return r.off < 7.2;
    });
    const lead = { x: e.x + pv.x * 0.8, z: e.z + pv.z * 0.8 };
    list.forEach(({ car, d }, rank) => {
      const c = car.chase, p = car.vehicle.position;
      c.order.vmax = CHASE_SPEED;
      // Next to them with nothing in between: take a place around the car.
      if (d < CLOSE && free.length && c.straightTo(e.x, e.z)) {
        const al = ((p.x - e.x) * pv.x + (p.z - e.z) * pv.z) / hs, rt = (-(p.x - e.x) * pv.z + (p.z - e.z) * pv.x) / hs;
        // The free place that is easiest to reach from here (keep the one we have when it is close).
        let bi = 0, bc = Infinity;
        free.forEach((f, i) => {
          const cost = f.i * 2.5 + (hs > 3.5 ? Math.abs(f.s[0] - al) * 0.6 + Math.abs(f.s[1] - rt) : 0) - (c.order.slotId === f.i ? 5 : 0);
          if (cost < bc) { bc = cost; bi = i; }
        });
        const f = free.splice(bi, 1)[0];
        c.order = { mode: 'close', slot: f.s, slotId: f.i, vmax: CHASE_SPEED + 6 };
        return;
      }
      // On their heels: drive where they drove.
      if (this.onTrail(p) && (rank < tails || !grid)) { this.setMode(c, 'trail'); return; }
      if (car.hwy && c.order.mode !== 'close') { // on the loop, ahead of them: slow down so they run into us
        const geo = T.highway, a = geo.project(p.x, p.z), b = geo.project(e.x, e.z);
        const du = geo.diff(a.u, b.u) * car.driver.route.dir;
        this.setMode(c, 'road');
        c.order.vmax = du > 0 ? Math.max(9, ps - 9) : CHASE_SPEED;
        this.reroute(car, e);
        return;
      }
      // Cut them off: the first junction ahead of them that we reach before they do.
      let goal = lead;
      if (rank >= tails && nodes.length) {
        let pick = null;
        for (const n of nodes) {
          if (n.taken >= 2) continue;
          const mine = this.eta(car, n);
          const same = car.cut && Math.abs(car.cut.x - n.x) + Math.abs(car.cut.z - n.z) < 1; // stick to a plan that still works
          if (mine < n.d / Math.max(8, ps) + (same ? 3 : 0.5)) { pick = n; if (same || !car.cut) break; }
        }
        pick = pick || nodes.filter((n) => n.taken < 2).pop();
        if (pick) {
          pick.taken++;
          car.cut = { x: pick.x, z: pick.z };
          goal = pick;
          if (Math.hypot(p.x - pick.x, p.z - pick.z) < 13 && pick.d / Math.max(4, ps) < 7) { c.order.mode = 'hold'; return; }
        }
      }
      this.setMode(c, 'road');
      this.reroute(car, goal);
    });
  }

  setMode(c, mode) {
    // Coming back to the streets from driving freely: the old route is somewhere else.
    if (mode === 'road' && c.order.mode !== 'road' && c.order.mode !== 'hold') c.car.driver.lateralError = 99;
    c.order.mode = mode;
  }

  /** Seconds this unit needs to a junction. */
  eta(car, n) {
    const T = this.traffic, L = T.net.roadLines, p = car.vehicle.position;
    if (!onGrid(L, p.x, p.z, 12)) return Infinity;
    const road = roadAt(L, p.x, p.z);
    _f.set(0, 0, -1).applyQuaternion(car.vehicle.quaternion);
    const dir = (road.axis === 'z' ? _f.z : _f.x) >= 0 ? 1 : -1;
    return wayTo(L, road.axis, road.r, dir, road.along, n).ahead / 23;
  }

  /** Is this spot on the path the player drove, not too far behind them? */
  onTrail(p) {
    const tr = this.trail;
    if (tr.length < 4) return false;
    let bd = Infinity, bs = 0;
    for (const q of tr) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d <= bd) { bd = d; bs = q.s; } }
    const left = tr[tr.length - 1].s - bs;
    return bd < 7 && left > 6 && left < 300;
  }

  /** Nobody sees them: some go to where they were last seen, the rest spread out over the streets around it. */
  search(list, e) {
    const T = this.traffic, L = T.net.roadLines, P = this.state, n = L.length;
    const reach = 1 + Math.min(3, Math.floor(P.unseen / 4)); // blocks searched around the last known place
    const ci = nearestLine(L, e.x + P.last.vx * 1.5), cj = nearestLine(L, e.z + P.last.vz * 1.5);
    list.forEach(({ car, d }, rank) => {
      const c = car.chase, p = car.vehicle.position;
      if (this.onTrail(p) && P.unseen < 5) { this.setMode(c, 'trail'); c.order.vmax = CHASE_SPEED; return; }
      if (rank < 2 && !car.searched && d > 22) { // look where they were
        this.setMode(c, 'road');
        c.order.vmax = CHASE_SPEED;
        this.reroute(car, e);
        return;
      }
      car.searched = true;
      if (!car.beat || Math.hypot(p.x - car.beat.x, p.z - car.beat.z) < 20 || P.t > car.beat.until) {
        const i = clamp(ci + Math.round((T.rand() * 2 - 1) * reach), 0, n - 1), j = clamp(cj + Math.round((T.rand() * 2 - 1) * reach), 0, n - 1);
        car.beat = { x: L[i], z: L[j], until: P.t + 9 };
      }
      this.setMode(c, 'road');
      c.order.vmax = P.unseen < 4 ? 30 : SEARCH_SPEED + 5;
      this.reroute(car, car.beat);
    });
  }

  /** For the minimap: police cars around the player and what they can see (`fan`: metres along rays across the cone). */
  blips(range = 330) {
    const p = this.player.position, out = [];
    if (this.traffic.suspendLaw) return out;
    const now = this.traffic.time;
    let budget = 2; // view outlines refreshed per call; each one every quarter of a second at most
    for (const car of this.traffic.cars) {
      if (car.style !== 'police' || car.vehicle.damage.failed) continue;
      const q = car.vehicle.position;
      if (Math.hypot(q.x - p.x, q.z - p.z) > range) continue;
      _f.set(0, 0, -1).applyQuaternion(car.vehicle.quaternion);
      const s = this.sightOf(car);
      if (!car.fan || (budget > 0 && now - car.fanAt > 0.25)) {
        car.fan = sightFan(this.traffic.physics, car.vehicle, _f.x, _f.z, s, car.fan || new Float32Array(FAN));
        car.fanAt = now;
        budget--;
      }
      out.push({ x: q.x, z: q.z, fx: _f.x, fz: _f.z, range: s.range, half: s.half, fan: car.fan, chase: !!car.pursuit, sees: !!car.sees });
    }
    return out;
  }

  /** After a chase the extra units drive on for a bit and disappear when nobody can see them. */
  sendHome() {
    const T = this.traffic;
    if (!T.extras) return;
    const p = this.player.position;
    for (const car of [...T.cars]) {
      if (!car.extra) continue;
      const q = car.vehicle.position, d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d > 70 && this.hidden(q.x, q.z)) { T.removeCar(car); return; } // one a frame
    }
  }
}
