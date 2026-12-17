/**
 * Fuel tank for the player's car. Fuel never moves the car: it only scales the engine's torque
 * (Drivetrain.torqueScale), the same way engine damage does.
 *
 * Burn rate (litres per second) = idle + full * throttle * (0.35 + 0.65 * rpm / redline) * (1 + 0.6 * boost).
 * With the defaults a 55 L tank lasts about 8 minutes flat out and well over half an hour cruising.
 * Below `reserve` the engine starts to stumble; with the tank empty it keeps `limp` of its torque, so
 * the car can still crawl to a gas station instead of being stranded.
 */
export const DEFAULT_FUEL = {
  tank: 55, // litres
  idle: 0.0009, // L/s at idle
  full: 0.11, // L/s at full throttle near the redline
  reserve: 0.06, // fraction of the tank where the engine starts to stumble
  limp: 0.14, // torque fraction left with an empty tank
};

export class Fuel {
  constructor(cfg = {}) {
    this.cfg = { ...DEFAULT_FUEL, ...cfg };
    this.litres = this.cfg.tank;
    this.rate = 0; // current burn, L/s (smoothed, for the HUD)
    this.sputter = 0;
    this.torqueScale = 1;
  }

  get level() {
    return this.litres / this.cfg.tank;
  }

  get percent() {
    return Math.round(this.level * 100);
  }

  get empty() {
    return this.litres <= 0;
  }

  get low() {
    return this.level < 0.15;
  }

  /** Litres needed to fill the tank. */
  get missing() {
    return this.cfg.tank - this.litres;
  }

  /** Add fuel (litres, default: fill up). Returns the litres added. */
  refuel(litres = Infinity) {
    const add = Math.max(0, Math.min(litres, this.missing));
    this.litres += add;
    return add;
  }

  set(level) {
    this.litres = Math.max(0, Math.min(1, level)) * this.cfg.tank;
  }

  /**
   * @param dt seconds
   * @param throttle 0..1 (after traction control)
   * @param rpmFrac rpm / redline
   * @param boost 0..1 nitro level
   */
  update(dt, throttle, rpmFrac, boost = 0) {
    const c = this.cfg;
    const burn = c.idle + c.full * throttle * (0.35 + 0.65 * Math.min(1.1, Math.max(0, rpmFrac))) * (1 + 0.6 * boost);
    this.rate += (burn - this.rate) * Math.min(1, dt * 2);
    this.litres = Math.max(0, this.litres - burn * dt);
    const lvl = this.level;
    if (this.empty) {
      this.torqueScale = c.limp * (0.6 + 0.4 * Math.random());
    } else if (lvl < c.reserve) {
      // Fuel starvation: the pump picks up air in bursts, more often as the tank runs dry.
      if (this.sputter > 0) this.sputter -= dt;
      else if (throttle > 0.2 && Math.random() < (1 - lvl / c.reserve) * dt * 3) this.sputter = 0.08 + Math.random() * 0.18;
      this.torqueScale = this.sputter > 0 ? 0.25 : 1;
    } else {
      this.torqueScale = 1;
    }
    return this.torqueScale;
  }

  serialize() {
    return { litres: this.litres };
  }
}
