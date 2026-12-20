/**
 * Driving skill combos that pay cash, read from the real car state (nothing is faked):
 *
 *   POWER SLIDE  body slip angle over ~11 deg at speed, with wheels on the ground   (pays per second)
 *   BIG AIR      all four wheels off the ground for longer than 0.35 s              (pays per second)
 *   TOP SPEED    above 150 km/h, for the first 8 s of a run                         (pays per second)
 *   NEAR MISS    passing a traffic car within 1 m, fast, without touching it        (one-off)
 *
 * Tricks chain into a combo: each new trick in the chain raises the multiplier (up to x5) and refills
 * the combo timer. When the timer runs out the combo is banked (total x multiplier). A crash during
 * a combo loses it.
 *
 * TOP SPEED stops paying (and stops keeping the combo open) after 8 s above 150 km/h, and only
 * re-arms after 4 s below it, so cruising the highway flat out at a x5 multiplier is not a money farm:
 * a long combo needs a stream of different tricks.
 */
export const TRICKS = {
  slide: { name: 'POWER SLIDE' },
  air: { name: 'BIG AIR' },
  speed: { name: 'TOP SPEED' },
  near: { name: 'NEAR MISS' },
};

export const SKILL = {
  window: 2.5, // seconds a combo stays open after the last trick
  maxMult: 5,
  slideSlip: 0.2, // rad (~11.5 deg)
  slideSpeed: 8, // m/s
  slideRate: 3, // $/s at 10 m/s and the threshold slip angle
  airMin: 0.35, // s
  airRate: 12, // $/s
  topSpeed: 41.7, // m/s (150 km/h)
  speedRate: 4, // $/s
  speedHold: 8, // s of one top-speed run that pay
  speedRearm: 4, // s below 150 km/h before a new top-speed run can pay
  nearCash: 20,
  nearGap: 1.0, // m of clear air between the two cars' sides
  nearMinSpeed: 14, // m/s, the player's speed
  nearRelSpeed: 8, // m/s, how fast the other car goes past
  nearCooldown: 4, // s before the same car can count again
};

export class Skills {
  constructor(handlers = {}) {
    this.h = handlers; // onBank(cash, combo), onLost(combo), onTrick(kind)
    this.reset();
    this.nearSeen = new Map(); // car -> time it last counted
    this.time = 0;
  }

  reset() {
    this.current = null; // { total, mult, timer, kind, events }
    this.active = { slide: false, air: false, speed: false };
    this.airTime = 0;
    this.speedHeld = 0; // s above 150 km/h in the current run
    this.speedLow = Infinity; // s below 150 km/h since then
  }

  /** The running combo for the HUD: { name, mult, cash, timer 0..1 }, or null. */
  get combo() {
    const c = this.current;
    if (!c) return null;
    return { name: TRICKS[c.kind].name, mult: c.mult, cash: c.total * c.mult, timer: c.timer / SKILL.window };
  }

  /** Start or extend the combo with a trick; a new trick (not the one already running) raises the multiplier. */
  trick(kind, cash = 0) {
    let c = this.current;
    if (!c) {
      c = this.current = { total: 0, mult: 1, timer: SKILL.window, kind, events: 1 };
    } else if (kind !== c.kind || kind === 'near') {
      c.events++;
      c.mult = Math.min(SKILL.maxMult, c.events);
    }
    c.kind = kind;
    c.total += cash;
    c.timer = SKILL.window;
    this.h.onTrick?.(kind);
  }

  /**
   * s: { speed (m/s), slip (rad, signed), wheelsDown (0-4), upright (0-1, world-up dot car-up), alive }
   */
  update(dt, s) {
    this.time += dt;
    if (!s.alive) {
      if (this.current) this.lose();
      this.active.slide = this.active.air = this.active.speed = false;
      return;
    }
    const slip = Math.abs(s.slip);
    // Slide
    const sliding = s.wheelsDown >= 2 && s.speed > SKILL.slideSpeed && slip > SKILL.slideSlip && slip < 1.6;
    if (sliding) {
      const rate = SKILL.slideRate * (s.speed / 10) * Math.min(2.5, slip / SKILL.slideSlip);
      if (!this.active.slide) this.trick('slide', 0);
      else this.keep('slide');
      this.current.total += rate * dt;
    }
    this.active.slide = sliding;
    // Air
    if (s.wheelsDown === 0) {
      this.airTime += dt;
      if (this.airTime > SKILL.airMin) {
        if (!this.active.air) this.trick('air', SKILL.airRate * this.airTime);
        else { this.keep('air'); this.current.total += SKILL.airRate * dt; }
        this.active.air = true;
      }
    } else {
      // A landing on the roof or side is a crash, not a trick.
      if (this.active.air && s.upright < 0.7 && this.current) this.lose();
      this.airTime = 0;
      this.active.air = false;
    }
    // Speed
    const above = s.speed > SKILL.topSpeed && s.wheelsDown >= 2;
    if (above) {
      this.speedHeld += dt;
      this.speedLow = 0;
    } else if ((this.speedLow += dt) >= SKILL.speedRearm) this.speedHeld = 0;
    const fast = above && this.speedHeld <= SKILL.speedHold;
    if (fast) {
      if (!this.active.speed) this.trick('speed', 0);
      else this.keep('speed');
      this.current.total += SKILL.speedRate * (s.speed / SKILL.topSpeed) * dt;
    }
    this.active.speed = fast;
    // Timer
    const c = this.current;
    if (c && !this.active.slide && !this.active.air && !this.active.speed) {
      c.timer -= dt;
      if (c.timer <= 0) this.bank();
    }
  }

  /** An ongoing trick keeps the combo open (and shows its name) without raising the multiplier. */
  keep(kind) {
    const c = this.current;
    if (!c) return this.trick(kind, 0);
    c.timer = SKILL.window;
    c.kind = kind;
  }

  /**
   * Near misses. player: { x, z, yaw, vx, vz, hw, hl, speed }; cars: iterable of { key, x, z, yaw, vx, vz, hw, hl }.
   * yaw: heading with forward = (-sin yaw, -cos yaw), as the vehicles use. Returns how many counted.
   */
  checkNearMiss(player, cars) {
    if (player.speed < SKILL.nearMinSpeed) return 0;
    const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    let n = 0;
    for (const c of cars) {
      const dx = c.x - player.x, dz = c.z - player.z;
      if (dx * dx + dz * dz > 100) continue;
      // Player frame: forward f = (-sin, -cos), right r = (cos, -sin).
      const along = -dx * sin - dz * cos;
      const side = dx * cos - dz * sin;
      // The other car's extent across the player's heading.
      const rel = Math.abs(Math.sin((c.yaw ?? 0) - player.yaw));
      const ext = c.hw * Math.sqrt(1 - rel * rel) + c.hl * rel;
      const gap = Math.abs(side) - player.hw - ext;
      const alongside = Math.abs(along) < player.hl + 0.5;
      if (!alongside || gap < 0.05 || gap > SKILL.nearGap) continue;
      const rvx = c.vx - player.vx, rvz = c.vz - player.vz;
      if (rvx * rvx + rvz * rvz < SKILL.nearRelSpeed * SKILL.nearRelSpeed) continue;
      const last = this.nearSeen.get(c.key);
      if (last !== undefined && this.time - last < SKILL.nearCooldown) continue;
      this.nearSeen.set(c.key, this.time);
      this.trick('near', SKILL.nearCash);
      n++;
    }
    if (this.nearSeen.size > 64) for (const [k, t] of this.nearSeen) if (this.time - t > SKILL.nearCooldown) this.nearSeen.delete(k);
    return n;
  }

  /** A real hit (not a kerb bump): the running combo is lost. */
  crash() {
    if (this.current) this.lose();
  }

  bank() {
    const c = this.current;
    this.current = null;
    const cash = Math.floor(c.total * c.mult);
    if (cash > 0) this.h.onBank?.(cash, { ...c });
    else this.h.onLost?.({ ...c, empty: true });
  }

  lose() {
    const c = this.current;
    this.current = null;
    this.h.onLost?.({ ...c });
  }
}
