/**
 * Performance upgrades bought in the garage. Each one changes the car's real physics configuration
 * (the same numbers the Vehicle model runs on); nothing is faked on the speedometer. Three levels each.
 *
 *  engine: torque +7% a level and the limiter raised +3.5% a level (the stock gearing already tops
 *          out 10% above the limiter, so no re-gearing: a taller first gear made launches slower)
 *  tires:  tire grip (mu) +4% a level: cornering, braking and traction
 *  brakes: brake torque +15% a level and tire longitudinal grip +2.5% a level (pads, bias, compound)
 *  nitro:  +0.6 s of tank and 12% quicker recharge a level (more boost torque was measured to only
 *          spin the wheels of the front- and rear-drive cars)
 *
 * The garage shows each car's measured stats with its upgrades (`npm run bench:cars` measures every
 * level of every upgrade; see car-stats.json "up").
 */
export const UPGRADE_KINDS = [
  { id: 'engine', label: 'Engine', blurb: 'More torque, higher limiter' },
  { id: 'tires', label: 'Tires', blurb: 'Stickier compound: corner, brake, launch' },
  { id: 'brakes', label: 'Brakes', blurb: 'Bigger brakes and better bias' },
  { id: 'nitro', label: 'Nitro', blurb: 'Bigger tank, quicker recharge' },
];
export const MAX_LEVEL = 3;

/** A fresh, upgraded copy of a car config. `levels` = { engine, tires, brakes, nitro } (missing = 0). */
export function applyUpgrades(cfg, levels = {}) {
  const L = (k) => Math.max(0, Math.min(MAX_LEVEL, Math.floor(levels?.[k] || 0)));
  const e = L('engine'), t = L('tires'), b = L('brakes'), n = L('nitro');
  if (!e && !t && !b && !n) return cfg;
  const out = { ...cfg, tire: { ...cfg.tire }, boost: { ...cfg.boost }, upgrades: { engine: e, tires: t, brakes: b, nitro: n } };
  if (e) {
    const k = 1 + 0.07 * e;
    out.torqueCurve = cfg.torqueCurve.map(([rpm, nm]) => [rpm, nm * k]);
    out.topSpeedKmh = cfg.topSpeedKmh * (1 + 0.035 * e);
  }
  if (t) out.tire.mu = cfg.tire.mu * (1 + 0.04 * t);
  if (b) {
    out.brakeTorqueFront = cfg.brakeTorqueFront * (1 + 0.15 * b);
    out.brakeTorqueRear = cfg.brakeTorqueRear * (1 + 0.15 * b);
    out.tire.muLongScale = (out.tire.muLongScale ?? 1) * (1 + 0.025 * b);
  }
  if (n) {
    out.boost.duration = cfg.boost.duration + 0.6 * n;
    out.boost.rechargeTime = (cfg.boost.rechargeTime ?? 16) * (1 - 0.12 * n); // 16 s: the Nitro default
  }
  return out;
}

const STAT_KEYS = ['zeroTo100', 'topSpeed', 'brake100', 'lateralG', 'boostGain'];

/**
 * A car's stats with upgrades: the measured base plus, per upgrade kind, the measured change at its
 * level (car-stats.json "up"). Each kind is benched on its own, so a mix of several is the sum of
 * their measured effects (an estimate: they interact a little; the fully upgraded car is benched too).
 */
export function combineStats(base, levels = {}) {
  const out = { ...base };
  if (!base?.up) return out;
  for (const [kind, lv] of Object.entries(levels || {})) {
    const m = lv > 0 && base.up[kind]?.[lv - 1];
    if (!m) continue;
    for (const k of STAT_KEYS) if (m[k] != null && base[k] != null) out[k] += m[k] - base[k];
  }
  for (const k of STAT_KEYS) if (out[k] != null) out[k] = Math.round(out[k] * 100) / 100;
  return out;
}
