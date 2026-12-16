import * as THREE from 'three';
import { Vehicle } from '../vehicle/Vehicle.js';
import { SEDAN, VAN } from '../vehicle/VehicleConfig.js';
import { Route, laneCoord } from './Route.js';
import { TrafficDriver } from './TrafficDriver.js';

const STYLES = [
  { name: 'sedan', cfg: SEDAN, weight: 0.78 },
  { name: 'van', cfg: VAN, weight: 0.22 },
];
const PAINTS = [0xe9ecef, 0x22262b, 0x8a9199, 0x2f5d9e, 0xb7322c, 0x3f7f4f, 0xd9b44a, 0x5a3f7a, 0xc96a2b, 0x6fa8c8, 0xf2f2ea];

function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Owns the AI traffic: spawning, recycling, driving and physics stepping.
 * Every traffic car is a full physics Vehicle (same model as the player's car).
 */
export class TrafficSystem {
  /**
   * @param physics PhysicsWorld
   * @param net { roadLines, grid }
   * @param signals object with signal(axis) -> 'green' | 'yellow' | 'red'
   * @param player the player's Vehicle (an obstacle for the AI)
   */
  constructor(physics, net, signals, player, seed = 4242) {
    this.physics = physics;
    this.rand = rng(seed);
    this.net = { ...net, rand: this.rand };
    this.signals = signals;
    this.player = player;
    this.cars = [];
    this.target = 0;
    this.stats = { spawned: 0, recycled: { flipped: 0, offRoute: 0, stuck: 0 } };
    this.onHorn = null;
    this.playerAgent = { vehicle: player, halfLength: player.cfg.chassisHalfExtents[2], halfWidth: 0.92, isPlayer: true };
    this.agents = [this.playerAgent];
    this.colliderToCar = new Map();
  }

  setDensity(n) {
    this.target = n;
    while (this.cars.length > n) this.removeCar(this.cars[this.cars.length - 1]);
    // Spawn the rest gradually in update() (avoids a frame hitch).
  }

  pickStyle() {
    let r = this.rand();
    for (const s of STYLES) {
      if ((r -= s.weight) <= 0) return s;
    }
    return STYLES[0];
  }

  /** The player switched cars. */
  setPlayer(vehicle) {
    this.player = vehicle;
    this.playerAgent.vehicle = vehicle;
    this.playerAgent.halfLength = vehicle.cfg.chassisHalfExtents[2];
    this.playerAgent.halfWidth = vehicle.cfg.chassisHalfExtents[0];
  }

  /** Move traffic cars out of an area (e.g. where the player is being placed). */
  clearArea(pos, radius) {
    for (const car of [...this.cars]) {
      const p = car.vehicle.position;
      if (Math.hypot(p.x - pos.x, p.z - pos.z) < radius) this.respawn(car, 'cleared');
    }
  }

  /** Random lane position away from the player and other cars. */
  findSpawn(minPlayerDist, maxPlayerDist = Infinity) {
    const { roadLines: L, grid } = this.net;
    const pp = this.player.position;
    for (let attempt = 0; attempt < 40; attempt++) {
      const axis = this.rand() < 0.5 ? 'x' : 'z';
      const r = Math.floor(this.rand() * (grid + 1));
      const dir = this.rand() < 0.5 ? 1 : -1;
      const lane = this.rand() < 0.6 ? 0 : 1;
      const m = Math.floor(this.rand() * grid);
      const pos = L[m] + 16 + this.rand() * (L[m + 1] - L[m] - 40);
      const cross = laneCoord(axis, L[r], dir, lane);
      const x = axis === 'z' ? cross : pos;
      const z = axis === 'z' ? pos : cross;
      const dp = Math.hypot(x - pp.x, z - pp.z);
      if (dp < minPlayerDist || (dp > maxPlayerDist && attempt < 30)) continue;
      let clear = true;
      for (const c of this.cars) {
        const p = c.vehicle.position;
        if (Math.hypot(p.x - x, p.z - z) < 14) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      const hx = axis === 'x' ? dir : 0, hz = axis === 'z' ? dir : 0;
      return { start: { axis, r, dir, lane, pos }, x, z, yaw: Math.atan2(-hx, -hz) };
    }
    return null;
  }

  makeDriver(vehicle, spawn) {
    const cruise = 11 + this.rand() * 3.5; // 40-52 km/h
    const route = new Route(this.net, spawn.start, cruise);
    route.ensure(120);
    return new TrafficDriver(vehicle, route, { patience: 0.7 + this.rand() * 0.6 });
  }

  spawnCar(minPlayerDist, maxPlayerDist) {
    const spawn = this.findSpawn(minPlayerDist, maxPlayerDist);
    if (!spawn) return null;
    return this.spawnAt(spawn, this.pickStyle());
  }

  /** Spawn on an explicit lane position: { start: { axis, r, dir, lane, pos }, x, z, yaw }. */
  spawnAt(spawn, style = STYLES[0]) {
    const vehicle = new Vehicle(this.physics, style.cfg, new THREE.Vector3(spawn.x, 0.7, spawn.z), spawn.yaw, { liteDamage: true });
    vehicle.assists.autoReverse = false;
    vehicle.assists.steering = false;
    const car = {
      vehicle,
      style: style.name,
      color: PAINTS[Math.floor(this.rand() * PAINTS.length)],
      driver: this.makeDriver(vehicle, spawn),
      hornCooldown: 0,
    };
    const agent = { vehicle, halfLength: style.cfg.chassisHalfExtents[2], halfWidth: style.cfg.chassisHalfExtents[0], isPlayer: false, get driver() { return car.driver; } };
    car.agent = agent;
    this.cars.push(car);
    this.agents.push(agent);
    this.colliderToCar.set(vehicle.collider.handle, car);
    this.stats.spawned++;
    return car;
  }

  respawn(car, reason) {
    const spawn = this.findSpawn(90, 220);
    if (!spawn) return;
    this.stats.recycled[reason] = (this.stats.recycled[reason] || 0) + 1;
    car.vehicle.damage.reset();
    car.vehicle.reset(new THREE.Vector3(spawn.x, 0.7, spawn.z), spawn.yaw);
    car.driver = this.makeDriver(car.vehicle, spawn);
  }

  /** Fill up to the target density at once: half near the player, half anywhere. */
  fill() {
    let guard = 0;
    while (this.cars.length < this.target && guard++ < this.target * 2) {
      this.spawnCar(25, this.cars.length < this.target / 2 ? 150 : Infinity);
    }
  }

  removeCar(car) {
    this.cars.splice(this.cars.indexOf(car), 1);
    this.agents.splice(this.agents.indexOf(car.agent), 1);
    this.colliderToCar.delete(car.vehicle.collider.handle);
    this.physics.removeBody(car.vehicle.body);
  }

  isTrafficCollider(collider) {
    return this.colliderToCar.has(collider.handle);
  }

  // ---- Per fixed physics step ----
  preStep(dt) {
    for (const c of this.cars) c.vehicle.step(dt);
  }
  postStep() {
    for (const c of this.cars) c.vehicle.postStep();
  }

  // ---- Per frame: AI decisions, spawning and recycling ----
  update(dt) {
    if (this.cars.length < this.target) this.spawnCar(this.stats.spawned < this.target ? 30 : 110, 220);

    const ctx = { agents: this.agents, signals: this.signals };
    const pp = this.player.position;
    for (const car of this.cars) {
      const d = car.driver;
      d.update(dt, ctx);
      const p = car.vehicle.position;
      const distToPlayer = Math.hypot(p.x - pp.x, p.z - pp.z);
      // Recycle wrecked / lost / stuck cars, but only out of the player's sight.
      const far = distToPlayer > 70;
      if (d.flippedTime > 4 && far) this.respawn(car, 'flipped');
      else if (d.offRouteTime > 3 && far) this.respawn(car, 'offRoute');
      else if (d.stuckTime > 40 && far) this.respawn(car, 'stuck');
      else if (d.vehicle.damage.failed && d.stuckTime > 15 && far) this.respawn(car, 'wrecked');

      // Honk at a player who blocks the road for a while.
      car.hornCooldown -= dt;
      if (d.waitingFor === 'player' && d.vehicle.forwardSpeed < 0.5 && d.stuckTime > 2.5 * d.patience && car.hornCooldown <= 0) {
        car.hornCooldown = 4 + this.rand() * 4;
        this.onHorn?.(distToPlayer);
      }
    }
  }
}
