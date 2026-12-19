const KEY = 'project-cruise-progress-v1';

/**
 * The player's money, kept in localStorage apart from the settings (so "Reset to defaults" never
 * touches it). Earned from skill combos now; activities and the garage use it in later stages.
 */
export class Wallet {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    let saved = {};
    try {
      saved = JSON.parse(storage?.getItem(KEY) || '{}') || {};
    } catch {
      saved = {};
    }
    this.money = Number.isFinite(saved.money) && saved.money >= 0 ? Math.floor(saved.money) : 0;
    this.earned = Number.isFinite(saved.earned) ? saved.earned : this.money; // lifetime total
    this.best = saved.best && typeof saved.best === 'object' ? saved.best : {}; // best single payout per kind
    this.listeners = [];
  }

  /** Add whole dollars (rounded down, never negative). kind: what paid it, for the best-payout record. */
  add(amount, kind = 'other') {
    const n = Math.floor(amount);
    if (!(n > 0)) return 0;
    this.money += n;
    this.earned += n;
    if (!(this.best[kind] >= n)) this.best[kind] = n;
    this.save();
    for (const fn of this.listeners) fn(this.money, n);
    return n;
  }

  /** Spend if there is enough; returns whether it was paid. */
  spend(amount) {
    const n = Math.ceil(amount);
    if (!(n >= 0) || n > this.money) return false;
    this.money -= n;
    this.save();
    for (const fn of this.listeners) fn(this.money, -n);
    return true;
  }

  onChange(fn) {
    this.listeners.push(fn);
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify({ money: this.money, earned: this.earned, best: this.best }));
    } catch {
      /* storage unavailable: money stays for this session */
    }
  }
}
