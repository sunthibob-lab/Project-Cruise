import { MEDAL_RANK } from './Events.js';

const KEY = 'project-cruise-events-v1';

/**
 * Saved activity progress (localStorage, apart from settings and money): per event the best result,
 * best medal / position and how often it was completed; which collectible tokens were picked up;
 * and the number of deliveries made.
 */
export class Progress {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    let saved = {};
    try {
      saved = JSON.parse(storage?.getItem(KEY) || '{}') || {};
    } catch {
      saved = {};
    }
    this.events = saved.events && typeof saved.events === 'object' ? saved.events : {};
    this.tokens = new Set(Array.isArray(saved.tokens) ? saved.tokens.filter(Number.isInteger) : []);
    this.deliveries = Number.isFinite(saved.deliveries) ? saved.deliveries : 0;
  }

  get(id) {
    return this.events[id] || null;
  }

  /**
   * Record a finished run. result: { value, lowerIsBetter, medal, position }. Returns { newBest, newMedal }.
   */
  record(id, result) {
    const e = (this.events[id] ||= { done: 0 });
    e.done++;
    let newBest = false, newMedal = false;
    if (Number.isFinite(result.value)) {
      const better = e.best === undefined || (result.lowerIsBetter ? result.value < e.best : result.value > e.best);
      if (better) { newBest = e.best !== undefined; e.best = result.value; }
    }
    if (result.medal && (MEDAL_RANK[result.medal] || 0) > (MEDAL_RANK[e.medal] || 0)) { e.medal = result.medal; newMedal = true; }
    if (result.position && (!e.position || result.position < e.position)) e.position = result.position;
    this.save();
    return { newBest, newMedal };
  }

  addToken(id) {
    if (this.tokens.has(id)) return false;
    this.tokens.add(id);
    this.save();
    return true;
  }

  addDelivery() {
    this.deliveries++;
    this.save();
  }

  save() {
    try {
      this.storage?.setItem(KEY, JSON.stringify({ events: this.events, tokens: [...this.tokens], deliveries: this.deliveries }));
    } catch {
      /* storage unavailable: progress stays for this session */
    }
  }
}
