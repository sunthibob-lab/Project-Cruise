// The game's economy as a whole (pure logic, no browser): node tests/economy-test.mjs
// Event prizes per minute, first-medal bonuses, prices and upgrade costs, the top-speed farm limit,
// and a pacing model of how long a player takes to afford each car (printed as a table).
import { EVENTS } from '../src/game/Events.js';
import { Track } from '../src/game/Track.js';
import { CAR_PRICES, UPGRADE_BASE, upgradeCostFor, TOKEN_CASH, TOKEN_SET_BONUS, firstMedalBonus, tierReward } from '../src/game/Economy.js';
import { Career } from '../src/game/Career.js';
import { Wallet } from '../src/game/Wallet.js';
import { Skills, SKILL } from '../src/game/Skills.js';
import { CARS } from '../src/vehicle/Cars.js';

let failures = 0;
function check(name, ok, info = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info !== '' ? `  ${info}` : ''}`);
  if (!ok) failures++;
}
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

// ---- How long each event takes at gold and at silver pace (seconds of driving) ----
const OVERHEAD = 20; // countdown + results screen
const TRAVEL = 45; // driving to the next event marker (they are 400-600 m apart)
const TIME = {}; // id -> { gold, silver }
for (const e of EVENTS) {
  if (e.course && e.type !== 'speed') {
    const ideal = new Track(e.course.corners, e.course).idealTime(1, 3.6, 46) * (e.laps || 1);
    TIME[e.id] = { gold: ideal * 1.12, silver: ideal * 1.3, bronze: ideal * 1.55 };
  } else if (e.type === 'speed') {
    const ideal = new Track(e.course.corners, e.course).idealTime(1, 3.6, 46);
    TIME[e.id] = { gold: ideal * 1.12, silver: ideal * 1.3, bronze: ideal * 1.55 };
  } else if (e.type === 'drift') TIME[e.id] = { gold: e.duration, silver: e.duration, bronze: e.duration };
  else if (e.type === 'dodge') TIME[e.id] = { gold: e.medals.gold, silver: e.medals.silver, bronze: e.medals.bronze };
  else if (e.type === 'delivery') TIME[e.id] = { gold: 750 / 14, silver: 750 / 11, bronze: 750 / 9 }; // a typical 750 m route
}
const DELIVERY = (pace) => { // the pay formula in EventManager.finish for a 750 m route, full cargo
  const R = EVENTS.find((e) => e.type === 'delivery').rewards, L = 750, limit = L / 11 + 25;
  return Math.round((R.base + R.perMetre * L + R.timeBonus * Math.max(0, limit - TIME['harbor-courier'][pace]) / limit) / 10) * 10;
};
const prize = (e, tier) => (e.type === 'delivery' ? DELIVERY(tier) : tierReward(e, tier));

// ---- 1. Every event pays a similar amount per minute at gold pace ----
const perMin = EVENTS.filter((e) => e.type !== 'delivery').map((e) => ({ id: e.id, v: (prize(e, 'gold') / (TIME[e.id].gold + OVERHEAD)) * 60 }));
const sorted = perMin.map((p) => p.v).sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
console.log(perMin.map((p) => `${p.id} $${Math.round(p.v)}/min`).join(' · '));
check('every event pays within 15% of the median per minute at gold pace', perMin.every((p) => Math.abs(p.v / median - 1) <= 0.15), `median $${Math.round(median)}/min, ${Math.round(sorted[0])}..${Math.round(sorted.at(-1))}`);
check('... and the median is $650-850 a minute', median >= 650 && median <= 850);
check('races against AI pay at least as well as solo time trials', perMin.find((p) => p.id === 'downtown-dash').v >= perMin.find((p) => p.id === 'ring-trial').v);
check('medals pay gold > silver > bronze on every event', EVENTS.filter((e) => e.type !== 'delivery').every((e) => tierReward(e, 'gold') > tierReward(e, 'silver') && tierReward(e, 'silver') > tierReward(e, 'bronze')));
check('a flat medal curve: silver pays 65-75% of gold, bronze 45-55% (casual players still progress)', EVENTS.filter((e) => e.type !== 'delivery').every((e) => { const g = tierReward(e, 'gold'), s = tierReward(e, 'silver') / g, b = tierReward(e, 'bronze') / g; return s >= 0.65 && s <= 0.75 && b >= 0.45 && b <= 0.55; }));

// ---- 2. First-medal bonuses ----
{
  const e = EVENTS.find((x) => x.id === 'neon-sprint'), race = EVENTS.find((x) => x.id === 'downtown-dash');
  check('first gold pays double (bonus = the gold prize)', firstMedalBonus(e, undefined, 'gold') === e.rewards.gold);
  check('first silver: bonus = the silver prize', firstMedalBonus(e, undefined, 'silver') === e.rewards.silver);
  check('gold after silver: bonus = the difference', firstMedalBonus(e, 'silver', 'gold') === e.rewards.gold - e.rewards.silver);
  check('repeating a medal (or a worse one) pays no bonus', firstMedalBonus(e, 'gold', 'gold') === 0 && firstMedalBonus(e, 'gold', 'silver') === 0 && firstMedalBonus(e, 'silver', null) === 0);
  check('races: 1st place = gold, 2nd = silver (prize list)', firstMedalBonus(race, undefined, 'gold') === race.rewards[0] && firstMedalBonus(race, undefined, 'silver') === race.rewards[1]);
  const one = EVENTS.reduce((s, x) => s + firstMedalBonus(x, undefined, 'gold'), 0);
  check('all the one-off gold bonuses together are worth a few cars, not the whole garage', one > CAR_PRICES.street && one < CAR_PRICES.super, `$${one}`);
}

// ---- 3. Prices and upgrade costs ----
{
  const ids = CARS.map((c) => c.id);
  check('every car has a price; only the Starter Coupe is free', ids.every((id) => Number.isFinite(CAR_PRICES[id])) && ids.filter((id) => CAR_PRICES[id] === 0).join() === 'starter');
  const w = new Wallet(mem()), c = new Career({ storage: mem(), wallet: w, selected: 'starter' });
  const full = (id) => UPGRADE_BASE.reduce((s, _, lv) => s + upgradeCostFor(CAR_PRICES[id], lv), 0) * 4;
  check('upgrade levels cost more each step, and more on dearer cars', [0, 1].every((lv) => upgradeCostFor(9000, lv + 1) > upgradeCostFor(9000, lv)) && c.upgradeCost('hyper', 'engine') > c.upgradeCost('street', 'engine'));
  check('fully tuning the Hypercar costs about half the car', full('hyper') > CAR_PRICES.hyper * 0.35 && full('hyper') < CAR_PRICES.hyper * 0.65, `$${full('hyper')}`);
  const all = ids.reduce((s, id) => s + CAR_PRICES[id] + full(id), 0);
  check('every car plus every upgrade: $250k-350k in all', all > 250000 && all < 350000, `$${all}`);
  check('fully tuning the Starter costs more than the next car up (buying a better car is the better deal)', full('starter') > CAR_PRICES.hatch, `$${full('starter')}`);
  check('tokens: $' + TOKEN_CASH + ' each, the set bonus is worth more than 20 of them', TOKEN_SET_BONUS > 20 * TOKEN_CASH);
}

// ---- 4. Holding top speed is not a money farm ----
{
  const banked = [];
  const sk = new Skills({ onBank: (cash, cb) => banked.push([cash, cb.kind]) });
  const dt = 1 / 60;
  for (let i = 0; i < 60 * 60; i++) sk.update(dt, { speed: 83, slip: 0, wheelsDown: 4, upright: 1, alive: true }); // 60 s at 300 km/h
  const total = banked.reduce((s, b) => s + b[0], 0);
  check(`60 s flat out at 300 km/h pays only the first ${SKILL.speedHold} s (one combo)`, banked.length === 1 && total > 40 && total < 100, `$${total} in ${banked.length} combo(s)`);
  // A short lift (under the re-arm time) does not start a new paying run.
  const b2 = [];
  const s2 = new Skills({ onBank: (cash) => b2.push(cash) });
  for (let k = 0; k < 6; k++) {
    for (let i = 0; i < 9 * 60; i++) s2.update(dt, { speed: 45, slip: 0, wheelsDown: 4, upright: 1, alive: true });
    for (let i = 0; i < 2 * 60; i++) s2.update(dt, { speed: 40, slip: 0, wheelsDown: 4, upright: 1, alive: true });
  }
  const t2 = b2.reduce((s, b) => s + b, 0);
  check('lifting for 2 s every 9 s does not re-arm it', t2 < 60, `$${t2}`);
  // A real lift re-arms it.
  const b3 = [];
  const s3 = new Skills({ onBank: (cash) => b3.push(cash) });
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < 6 * 60; i++) s3.update(dt, { speed: 45, slip: 0, wheelsDown: 4, upright: 1, alive: true });
    for (let i = 0; i < 6 * 60; i++) s3.update(dt, { speed: 20, slip: 0, wheelsDown: 4, upright: 1, alive: true });
  }
  check('a fresh run after slowing down for 4 s pays again', b3.length === 2, JSON.stringify(b3));
}

// ---- 5. Pacing model: how long to afford each car ----
// A player drives the eight events in turn (plus TRAVEL between them), always at the same medal,
// and buys the next car on the list as soon as they can. Skill cash: $/s while travelling.
// It's a model with stated assumptions, not a playtest; it keeps prices and prizes in proportion.
// Measured in the playtest (tests/playtest-economy.mjs): a tank lasts about 15 minutes of event driving,
// and crashes in traffic wear the car down, so every 15 minutes there is a ~70 s stop to refuel / repair.
const SERVICE_EVERY = 15 * 60, SERVICE_TIME = 70;
function pace(tier, skillPerSec) {
  const order = ['hatch', 'street', 'muscle', 'sedan', 'super', 'hyper'];
  const best = {}, bought = {};
  let money = 0, t = 0, next = 0, lastService = 0;
  for (let lap = 0; lap < 60 && next < order.length; lap++) {
    for (const e of EVENTS) {
      t += TIME[e.id][tier] + OVERHEAD + TRAVEL;
      if (t - lastService > SERVICE_EVERY) { t += SERVICE_TIME; lastService = t; }
      money += prize(e, tier) + skillPerSec * TRAVEL;
      if (e.type !== 'delivery') { money += firstMedalBonus(e, best[e.id], tier); best[e.id] = tier; }
      while (next < order.length && money >= CAR_PRICES[order[next]]) { money -= CAR_PRICES[order[next]]; bought[order[next]] = t / 60; next++; }
    }
  }
  return bought;
}
const casual = pace('bronze', 0.5), typical = pace('silver', 1), skilled = pace('gold', 2);
console.log('\nminutes of play to buy each car in turn (model):');
for (const id of Object.keys(typical)) console.log(`  ${id.padEnd(7)} casual (bronze) ${casual[id].toFixed(0).padStart(4)} min   typical (silver) ${typical[id].toFixed(0).padStart(4)} min   skilled (gold) ${skilled[id].toFixed(0).padStart(4)} min`);
check('typical player: first car (City Hatch) within 15 minutes', typical.hatch <= 15, `${typical.hatch.toFixed(1)} min`);
check('typical player: a mid-range car (Muscle Car) within the first hour', typical.muscle <= 60, `${typical.muscle.toFixed(0)} min`);
check('typical player: Supercar after 2-4 hours', typical.super >= 120 && typical.super <= 240, `${(typical.super / 60).toFixed(1)} h`);
check('typical player: Hypercar after 4-7 hours', typical.hyper >= 240 && typical.hyper <= 420, `${(typical.hyper / 60).toFixed(1)} h`);
check('casual player (bronze): Hypercar within 10 hours, first car within 15 minutes', casual.hyper <= 600 && casual.hatch <= 15, `${(casual.hyper / 60).toFixed(1)} h, ${casual.hatch.toFixed(0)} min`);
check('a skilled player (gold) gets there clearly faster, but not in under 2 hours', skilled.hyper < typical.hyper * 0.8 && skilled.hyper > 120, `${(skilled.hyper / 60).toFixed(1)} h`);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll economy checks passed');
process.exit(failures ? 1 : 0);
