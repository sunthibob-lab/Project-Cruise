import { MEDAL_RANK } from './Events.js';

/**
 * Every price and payout in the game, in one place so the economy can be tuned (and tested) as a whole.
 * Event prizes live with the events (src/game/Events.js); tests/economy-test.mjs checks that they pay
 * a similar amount per minute and models how long a player takes to afford each car.
 *
 * Targets (see the README, "Economy"):
 *  - every event pays about $700-800 a minute at gold pace, counting ~20 s for the countdown and results;
 *  - the first medal on each event pays double, so trying every event is the quickest way to the first cars;
 *  - a typical player (mostly silver) buys the City Hatch in their first ~10 minutes, a mid-range car
 *    within the first hour, the Supercar after ~3 hours and the Hypercar after ~5 hours.
 */

/** Dealer prices. The Starter Coupe is free; the rest are bought with money from activities. */
export const CAR_PRICES = {
  starter: 0, hatch: 4000, street: 8000, suv: 9000, pickup: 10000, muscle: 12000, sedan: 15000, super: 30000, hyper: 50000,
};

/** Upgrade levels 1, 2, 3 on a free car; a car's tuning costs (1 + price / UPGRADE_TIER_PRICE) times as much. */
export const UPGRADE_BASE = [400, 900, 1800];
export const UPGRADE_TIER_PRICE = 50000;

export function upgradeCostFor(price, level) {
  const tier = 1 + price / UPGRADE_TIER_PRICE;
  return Math.round((UPGRADE_BASE[level] * tier) / 50) * 50;
}

/** Collectible neon tokens: each one, and the bonus for the whole set. */
/**
 * Drift points per drivetrain. Front- and all-wheel-drive cars can't hold a slide on the throttle the
 * way rear-drive cars can, so their slides count for more. Measured with tests/drift-lab.mjs (best
 * scripted technique over 20 s on open tarmac, Easy preset): front-drive 400-585 pts, all-wheel drive
 * 650-860, rear-drive 1,200-2,400 without circling. The physics is unchanged; only the score scales.
 */
// Raised from x2 / x1.5 once power slides showed the Street Racer can score 1,440 (not 1,192) in the drift lab.
export const DRIFT_DRIVE_FACTOR = { FWD: 2.2, AWD: 1.9, RWD: 1 };
// AWD cars with a drift mode (cfg.awdDriftBias: Supercar, Hypercar) send their power to the rear in a slide and
// can hold a power drift like a rear-drive car, so they score like one.
export const driftFactor = (cfg) => (cfg?.drive === 'AWD' && cfg.awdDriftBias ? 1 : DRIFT_DRIVE_FACTOR[cfg?.drive] ?? 1);

export const TOKEN_CASH = 100;
export const TOKEN_SET_BONUS = 2500;

const TIERS = ['gold', 'silver', 'bronze'];

/** The prize for a medal on an event (races: gold / silver / bronze = 1st / 2nd / 3rd). */
export function tierReward(e, medal) {
  if (!medal) return 0;
  const r = e.rewards;
  return (Array.isArray(r) ? r[TIERS.indexOf(medal)] : r[medal]) || 0;
}

/**
 * One-off bonus for a better medal than ever before on an event: the new medal's prize minus the prize
 * of the best medal won before. The first gold pays double; gold after silver pays the difference.
 * Repeating a medal you already have pays only the normal prize.
 */
export function firstMedalBonus(e, before, medal) {
  if (!medal || (MEDAL_RANK[medal] || 0) <= (MEDAL_RANK[before] || 0)) return 0;
  return Math.max(0, tierReward(e, medal) - tierReward(e, before));
}
