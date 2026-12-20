// Headless checks for Stage 6 progression: buying cars, performance upgrades (real physics changes),
// garage stats with upgrades, saving, and the driver level. Run: npm run test:career
import * as THREE from 'three';
import { PhysicsWorld, SURFACES } from '../src/physics/PhysicsWorld.js';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { CARS, CAR_BY_ID, restHeight } from '../src/vehicle/Cars.js';
import { readFileSync } from 'fs';
import { applyUpgrades, UPGRADE_KINDS, MAX_LEVEL, combineStats } from '../src/vehicle/Upgrades.js';
import { Career, CAR_PRICES } from '../src/game/Career.js';
import { Wallet } from '../src/game/Wallet.js';

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), map: m }; };

// ---- prices ----
check('every car has a price; the Starter Coupe is free', CARS.every((c) => Number.isFinite(CAR_PRICES[c.id])) && CAR_PRICES.starter === 0);
const byPrice = [...CARS].sort((a, b) => CAR_PRICES[a.id] - CAR_PRICES[b.id]).map((c) => c.id);
check('the Hypercar is the most expensive, the Supercar next', byPrice.at(-1) === 'hyper' && byPrice.at(-2) === 'super', byPrice.join(' < '));

// ---- first run and migration ----
{
  const s = store();
  const c = new Career({ storage: s, wallet: new Wallet(s), selected: 'muscle' });
  check('a save from before prices keeps the car that was selected (+ the Starter)', c.owns('starter') && c.owns('muscle') && !c.owns('super'), [...c.owned].join(','));
  const again = new Career({ storage: s, wallet: new Wallet(s), selected: 'hyper' });
  check('... once only: a later run does not hand out the selected car', !again.owns('hyper') && again.owns('muscle'));
  const fresh = new Career({ storage: store(), selected: 'starter' });
  check('a new player owns only the Starter Coupe', fresh.owned.size === 1 && fresh.owns('starter'));
}

// ---- buying a car ----
{
  const s = store();
  const w = new Wallet(s);
  const c = new Career({ storage: s, wallet: w });
  check('cannot buy without the money', c.buyCar('street').reason === 'money' && !c.owns('street') && w.money === 0);
  w.add(10000, 'test');
  const r = c.buyCar('street');
  check('buying the Street Racer takes $8,000 and adds it to the garage', r.ok && c.owns('street') && w.money === 2000, `left ${w.money}`);
  check('cannot buy it twice', c.buyCar('street').reason === 'owned' && w.money === 2000);
  const reload = new Career({ storage: s, wallet: new Wallet(s) });
  check('owned cars and money are saved', reload.owns('street') && new Wallet(s).money === 2000);

  // ---- upgrades ----
  check('cannot upgrade a car you do not own', c.buyUpgrade('super', 'engine').reason === 'not owned');
  const costs = [0, 1, 2].map(() => { const k = c.upgradeCost('street', 'engine'); w.add(k, 'test'); c.buyUpgrade('street', 'engine'); return k; });
  check('upgrade levels get dearer: L1 < L2 < L3', costs[0] < costs[1] && costs[1] < costs[2], costs.map((x) => `$${x}`).join(' / '));
  check('three levels, then MAX', c.levels('street').engine === MAX_LEVEL && c.upgradeCost('street', 'engine') === null && c.buyUpgrade('street', 'engine').reason === 'max');
  check('upgrade costs scale with the car (hypercar tuning costs twice as much)', c.upgradeCost('hyper', 'tires') >= c.upgradeCost('starter', 'tires') * 2, `$${c.upgradeCost('starter', 'tires')} vs $${c.upgradeCost('hyper', 'tires')}`);
  check('upgrades are saved', new Career({ storage: s, wallet: w }).levels('street').engine === 3);
  check('signature changes with upgrades', c.signature('street') === '3000' && c.signature('starter') === '0000');
  w.spend(w.money);
  check('a failed purchase spends nothing and changes nothing', c.buyUpgrade('street', 'tires').reason === 'money' && w.money === 0 && c.levels('street').tires === 0);
}

// ---- applyUpgrades: config changes, original untouched ----
{
  const base = CAR_BY_ID.starter;
  const before = JSON.stringify(base);
  const up = applyUpgrades(base, { engine: 2, tires: 3, brakes: 1, nitro: 3 });
  check('the stock config is not modified', JSON.stringify(base) === before);
  check('no upgrades: the same config object', applyUpgrades(base, {}) === base);
  check('engine: torque x1.14 at L2, limiter +7%, stock gearing', Math.abs(up.torqueCurve[3][1] / base.torqueCurve[3][1] - 1.14) < 1e-9 && Math.abs(up.topSpeedKmh / base.topSpeedKmh - 1.07) < 1e-9 && up.finalDrive === base.finalDrive);
  check('tires: grip x1.12 at L3', Math.abs(up.tire.mu / base.tire.mu - 1.12) < 1e-9);
  check('brakes: torque x1.15 at L1', Math.abs(up.brakeTorqueFront / base.brakeTorqueFront - 1.15) < 1e-9);
  check('nitro: +1.8 s tank and 36% quicker recharge at L3, same push', up.boost.torque === base.boost.torque && Math.abs(up.boost.duration - base.boost.duration - 1.8) < 1e-9 && Math.abs(up.boost.rechargeTime / base.boost.rechargeTime - 0.64) < 1e-9);
  check('the upgraded config keeps the car id (stats, damage and saves key on it)', up.id === 'starter');
}

// ---- garage stats come from measurements ----
const STATS = JSON.parse(readFileSync(new URL('../src/vehicle/car-stats.json', import.meta.url), 'utf8'));
const carStats = (id) => STATS[id];
const upgradedStats = (id, lv) => combineStats(STATS[id], lv);
{
  let measured = true;
  for (const c of CARS) for (const k of UPGRADE_KINDS) if (!(carStats(c.id).up?.[k.id]?.length === 3)) measured = false;
  check('car-stats.json has measured stats for every level of every upgrade on every car', measured);
  const s0 = carStats('starter'), s3 = upgradedStats('starter', { engine: 3 });
  check('engine L3: the garage shows the measured 0-100 and top speed', s3.zeroTo100 === s0.up.engine[2].zeroTo100 && s3.topSpeed === s0.up.engine[2].topSpeed, `${s0.zeroTo100} -> ${s3.zeroTo100} s, ${s0.topSpeed} -> ${s3.topSpeed} km/h`);
  const mix = upgradedStats('starter', { engine: 3, tires: 3, brakes: 3, nitro: 3 });
  const all = s0.up.all;
  check('all upgrades together: the summed estimate is close to the measured fully upgraded car', Math.abs(mix.zeroTo100 - all.zeroTo100) < 0.6 && Math.abs(mix.brake100 - all.brake100) < 1.5 && Math.abs(mix.lateralG - all.lateralG) < 0.05,
    `0-100 ${mix.zeroTo100}/${all.zeroTo100}  brake ${mix.brake100}/${all.brake100}  latG ${mix.lateralG}/${all.lateralG}`);
  const full = upgradedStats('starter', { engine: 3, tires: 3, brakes: 3, nitro: 3 });
  check('full upgrades: faster, quicker, more grip, shorter stops (Starter)', full.topSpeed > s0.topSpeed && full.zeroTo100 < s0.zeroTo100 && full.lateralG > s0.lateralG && full.brake100 < s0.brake100);
}

// ---- the upgrade really changes the driving (physics, not numbers) ----
{
  const drag = async (cfg) => {
    const physics = await PhysicsWorld.create();
    physics.addStaticBox(0, -0.5, -1500, 200, 0.5, 1700, SURFACES.asphalt);
    const car = new Vehicle(physics, cfg, new THREE.Vector3(0, restHeight(cfg) + 0.1, 0), 0);
    for (let i = 0; i < 240; i++) { car.step(physics.dt); physics.step(); car.postStep(); }
    const z0 = car.position.z;
    car.input.throttle = 1;
    for (let i = 0; i < 120 * 8; i++) { car.step(physics.dt); physics.step(); car.postStep(); }
    return { dist: z0 - car.position.z, kmh: car.kmh };
  };
  const a = await drag(CAR_BY_ID.starter), b = await drag(applyUpgrades(CAR_BY_ID.starter, { engine: 3 }));
  check('engine L3 Starter covers more ground in an 8 s drag', b.dist > a.dist + 4 && b.kmh > a.kmh + 4, `${a.dist.toFixed(0)} m / ${a.kmh.toFixed(0)} km/h -> ${b.dist.toFixed(0)} m / ${b.kmh.toFixed(0)} km/h`);
}

// ---- driver level ----
{
  const L = Career.levelFor;
  check('driver level: 1 at $0, 2 at $500, 5 at $8,000, 10 at $40,500', L(0).level === 1 && L(500).level === 2 && L(8000).level === 5 && L(40500).level === 10);
  check('level progress runs 0..1 between levels', L(500).progress === 0 && Math.abs(L(1250).progress - 0.5) < 1e-9);
  const s = store();
  const w = new Wallet(s);
  w.add(9000, 'event');
  const c = new Career({ storage: s, wallet: w });
  const progress = { events: { a: { done: 2, medal: 'gold' }, b: { done: 1, position: 1 }, c: { done: 1, medal: 'bronze' } }, tokens: new Set([1, 2, 3]) };
  const sum = c.summary(progress);
  check('career summary: money, level, cars, events, wins, tokens', sum.money === 9000 && sum.level === 5 && sum.owned === 1 && sum.cars === 9 && sum.completed === 3 && sum.wins === 2 && sum.tokens === 3, JSON.stringify(sum));
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll career checks passed');
process.exit(failures ? 1 : 0);
