import { CARS, CAR_BY_ID, DEFAULT_CAR } from '../vehicle/Cars.js';
import { UPGRADE_KINDS, MAX_LEVEL } from '../vehicle/Upgrades.js';

const KEY = 'project-cruise-career-v1';

/** Dealer prices. The Starter Coupe is free; the rest are bought with money from activities. */
export const CAR_PRICES = {
  starter: 0, hatch: 5000, street: 9000, suv: 10000, pickup: 11000, muscle: 12000, sedan: 16000, super: 35000, hyper: 65000,
};
const UPGRADE_BASE = [500, 1200, 2500]; // level 1, 2, 3 for an inexpensive car

/**
 * The player's career: which cars they own and the upgrades on each, saved in localStorage
 * apart from the settings and the wallet. Money is spent through the Wallet.
 * A first run (or a save from before cars cost money) owns the Starter Coupe and the car
 * that was selected, so nobody loses the car they were driving.
 */
export class Career {
  constructor({ storage = globalThis.localStorage, wallet = null, selected = DEFAULT_CAR } = {}) {
    this.storage = storage;
    this.wallet = wallet;
    let saved = null;
    try {
      saved = JSON.parse(storage?.getItem(KEY) || 'null');
    } catch {
      saved = null;
    }
    const owned = Array.isArray(saved?.owned) ? saved.owned.filter((id) => CAR_BY_ID[id]) : [];
    this.owned = new Set([DEFAULT_CAR, ...owned]);
    if (!saved && CAR_BY_ID[selected]) this.owned.add(selected);
    this.upgrades = {};
    for (const [id, lv] of Object.entries(saved?.upgrades || {})) {
      if (!CAR_BY_ID[id] || !lv || typeof lv !== 'object') continue;
      this.upgrades[id] = {};
      for (const k of UPGRADE_KINDS) {
        const n = Math.floor(lv[k.id] || 0);
        if (n > 0) this.upgrades[id][k.id] = Math.min(MAX_LEVEL, n);
      }
    }
    this.listeners = [];
    if (!saved) this.save();
  }

  owns(id) {
    return this.owned.has(id);
  }

  price(id) {
    return CAR_PRICES[id] ?? 0;
  }

  /** Buy a car: { ok, reason } (reason 'owned' | 'money'). */
  buyCar(id) {
    if (!CAR_BY_ID[id]) return { ok: false, reason: 'unknown' };
    if (this.owns(id)) return { ok: false, reason: 'owned' };
    if (!this.wallet?.spend(this.price(id))) return { ok: false, reason: 'money' };
    this.owned.add(id);
    this.save();
    this.emit('car', id);
    return { ok: true };
  }

  /** Upgrade levels of a car: { engine, tires, brakes, nitro }. */
  levels(id) {
    return { engine: 0, tires: 0, brakes: 0, nitro: 0, ...(this.upgrades[id] || {}) };
  }

  /** Cost of the next level of an upgrade (null when maxed). Pricier cars cost more to tune. */
  upgradeCost(id, kind) {
    const lv = this.levels(id)[kind];
    if (lv >= MAX_LEVEL) return null;
    const tier = 1 + this.price(id) / 40000;
    return Math.round((UPGRADE_BASE[lv] * tier) / 50) * 50;
  }

  /** Buy the next level of an upgrade for an owned car: { ok, reason, level }. */
  buyUpgrade(id, kind) {
    if (!this.owns(id)) return { ok: false, reason: 'not owned' };
    if (!UPGRADE_KINDS.some((k) => k.id === kind)) return { ok: false, reason: 'unknown' };
    const cost = this.upgradeCost(id, kind);
    if (cost === null) return { ok: false, reason: 'max' };
    if (!this.wallet?.spend(cost)) return { ok: false, reason: 'money' };
    const lv = this.levels(id)[kind] + 1;
    this.upgrades[id] = { ...(this.upgrades[id] || {}), [kind]: lv };
    this.save();
    this.emit('upgrade', id, kind, lv);
    return { ok: true, level: lv };
  }

  /** Short fingerprint of a car's upgrades (to tell whether the driven car needs rebuilding). */
  signature(id) {
    const l = this.levels(id);
    return UPGRADE_KINDS.map((k) => l[k.id]).join('');
  }

  /**
   * Driver level from lifetime earnings: level n needs 500 * (n - 1)^2 dollars earned
   * (level 2 at $500, 5 at $8,000, 10 at $40,500).
   */
  static levelFor(earned) {
    const level = Math.floor(Math.sqrt(Math.max(0, earned) / 500)) + 1;
    const at = (n) => 500 * (n - 1) ** 2;
    return { level, from: at(level), to: at(level + 1), progress: (earned - at(level)) / (at(level + 1) - at(level)) };
  }

  /** Numbers for the garage's career card. */
  summary(progress = null) {
    const earned = this.wallet?.earned ?? 0;
    const lv = Career.levelFor(earned);
    let completed = 0, wins = 0;
    for (const r of Object.values(progress?.events || {})) {
      if (r?.done > 0) completed++;
      if (r?.medal === 'gold' || r?.position === 1) wins++;
    }
    return {
      money: this.wallet?.money ?? 0, earned, ...lv, owned: this.owned.size, cars: CARS.length,
      completed, wins, tokens: progress?.tokens?.size ?? 0,
    };
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  emit(...a) {
    for (const fn of this.listeners) fn(...a);
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify({ owned: [...this.owned], upgrades: this.upgrades }));
    } catch {
      /* storage unavailable: the career lasts this session */
    }
  }
}
