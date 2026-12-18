/**
 * Turn signals and hazard lights (visual only, no effect on the physics).
 * state: -1 left, 1 right, 2 hazard, 0 off. A left / right signal cancels itself once the
 * steering has turned that way and come back towards the centre, like a real column switch.
 */
export const BLINK_PERIOD = 0.68; // s (about 88 flashes a minute)

export class TurnSignals {
  constructor() {
    this.state = 0;
    this.t = 0;
    this.armed = false;
    this.lit = { L: false, R: false };
  }

  /** Press the left (-1) or right (1) stalk: on, switch side, or off. */
  press(dir) {
    if (this.state === 2) this.state = dir;
    else this.state = this.state === dir ? 0 : dir;
    this.armed = false;
    this.t = 0;
  }

  toggleHazard() {
    this.state = this.state === 2 ? 0 : 2;
    this.t = 0;
  }

  /** steer: steering position -1 (full right) .. 1 (full left), the vehicle's steerAngle / maxSteerAngle. */
  update(dt, steer) {
    if (this.state === -1 || this.state === 1) {
      const turned = this.state === -1 ? steer : -steer; // steerAngle > 0 is a left turn
      if (turned > 0.3) this.armed = true;
      else if (this.armed && turned < 0.06) {
        this.state = 0;
        this.armed = false;
      }
    }
    if (this.state) this.t += dt;
    else this.t = 0;
    const on = this.state !== 0 && this.t % BLINK_PERIOD < BLINK_PERIOD * 0.53;
    this.lit.L = on && (this.state === -1 || this.state === 2);
    this.lit.R = on && (this.state === 1 || this.state === 2);
    return this.lit;
  }
}
