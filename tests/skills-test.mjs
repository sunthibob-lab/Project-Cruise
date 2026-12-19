// Skill combos and the wallet (pure logic, no browser): node tests/skills-test.mjs
import { Skills, SKILL } from '../src/game/Skills.js';
import { Wallet } from '../src/game/Wallet.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
  if (!ok) failures++;
};

const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const drive = (sk, seconds, state, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) sk.update(dt, { alive: true, wheelsDown: 4, upright: 1, slip: 0, speed: 10, ...state }); };

// --- Power slide pays per second and banks after the combo window ---
{
  const banked = [];
  const sk = new Skills({ onBank: (cash, c) => banked.push([cash, c.kind]) });
  drive(sk, 2, { speed: 15, slip: 0.35 });
  const c = sk.combo;
  check('a slide at 15 m/s and 20 deg opens a POWER SLIDE combo', c && c.name === 'POWER SLIDE' && c.mult === 1, JSON.stringify(c));
  check('slide cash builds up with time (about $15 for 2 s)', c && c.cash > 10 && c.cash < 25, c && c.cash.toFixed(1));
  drive(sk, SKILL.window - 0.2, { speed: 15, slip: 0 });
  check('the combo stays open just under the window after the slide', !!sk.combo && banked.length === 0);
  drive(sk, 0.4, { speed: 15, slip: 0 });
  check('then it banks once, paying the slide', banked.length === 1 && banked[0][0] > 10 && !sk.combo, JSON.stringify(banked));
}

// --- No cash for grip driving, slow slides, reversing or slides with the wheels in the air ---
{
  const banked = [];
  const sk = new Skills({ onBank: (cash) => banked.push(cash) });
  drive(sk, 2, { speed: 25, slip: 0.08 }); // normal cornering
  drive(sk, 2, { speed: 5, slip: 0.5 }); // parking-speed slide
  drive(sk, 2, { speed: 12, slip: 0.4, wheelsDown: 1 }); // tipping, not sliding
  drive(sk, 4, { speed: 10, slip: 0 });
  check('ordinary cornering, slow slides and two-wheel moments pay nothing', banked.length === 0 && !sk.combo, JSON.stringify(banked));
}

// --- Chaining tricks raises the multiplier ---
{
  const banked = [];
  const sk = new Skills({ onBank: (cash, c) => banked.push([cash, c.mult]) });
  drive(sk, 1, { speed: 15, slip: 0.35 });
  drive(sk, 0.5, { speed: 15, slip: 0 });
  sk.trick('near', SKILL.nearCash);
  check('a near miss during a slide combo makes it x2', sk.combo.mult === 2 && sk.combo.name === 'NEAR MISS', JSON.stringify(sk.combo));
  drive(sk, 0.6, { speed: 0, wheelsDown: 0 }); // airborne (speed doesn't matter in the air)
  check('then air makes it x3', sk.combo.mult === 3 && sk.combo.name === 'BIG AIR', JSON.stringify(sk.combo));
  for (let i = 0; i < 5; i++) sk.trick('near', SKILL.nearCash);
  check('the multiplier tops out at x5', sk.combo.mult === SKILL.maxMult);
  const expect = sk.combo.cash;
  drive(sk, SKILL.window + 0.2, { speed: 10 });
  check('banking pays total x multiplier', banked.length === 1 && banked[0][1] === 5 && Math.abs(banked[0][0] - Math.floor(expect)) <= 1, `${JSON.stringify(banked)} vs ${expect.toFixed(1)}`);
}

// --- A crash, or landing on the roof, loses the combo ---
{
  const banked = [], lost = [];
  const sk = new Skills({ onBank: (c) => banked.push(c), onLost: (c) => lost.push(c) });
  drive(sk, 1, { speed: 15, slip: 0.35 });
  sk.crash();
  drive(sk, SKILL.window + 0.5, { speed: 10 });
  check('a crash during a combo loses it (nothing banked)', banked.length === 0 && lost.length === 1);
  drive(sk, 0.8, { speed: 10, wheelsDown: 0 });
  drive(sk, 0.1, { speed: 10, wheelsDown: 4, upright: 0.2 });
  check('landing a jump on the roof or side loses the air combo', lost.length === 2 && !sk.combo);
  sk.update(0.1, { alive: false, speed: 0, slip: 0, wheelsDown: 4, upright: 1 });
  check('a crash with no combo running does nothing', lost.length === 2);
}

// --- Top speed ---
{
  const banked = [];
  const sk = new Skills({ onBank: (cash, c) => banked.push([cash, c.kind]) });
  drive(sk, 3, { speed: 45 });
  drive(sk, SKILL.window + 0.2, { speed: 30 });
  check('3 s above 150 km/h pays a TOP SPEED combo (about $13)', banked.length === 1 && banked[0][1] === 'speed' && banked[0][0] >= 10 && banked[0][0] <= 16, JSON.stringify(banked));
}

// --- Near-miss geometry ---
{
  const sk = new Skills();
  // Player heading north (-z) at 25 m/s; yaw 0 means forward = (0, 0, -1).
  const player = { x: 0, z: 0, yaw: 0, vx: 0, vz: -25, hw: 0.9, hl: 2.2, speed: 25 };
  const car = (key, side, over = {}) => ({ key, x: side, z: 0, yaw: Math.PI, vx: 0, vz: 12, hw: 0.9, hl: 2.3, ...over }); // oncoming
  check('an oncoming car passing 0.6 m from the side counts', sk.checkNearMiss(player, [car('a', 0.9 + 0.9 + 0.6)]) === 1);
  check('the same car does not count again straight away', sk.checkNearMiss(player, [car('a', 2.4)]) === 0);
  check('a car 2 m clear is not a near miss', sk.checkNearMiss(player, [car('b', 0.9 + 0.9 + 2)]) === 0);
  check('a car touching the player is a hit, not a miss', sk.checkNearMiss(player, [car('c', 1.8)]) === 0);
  check('a car level with the player but going the same speed does not count', sk.checkNearMiss(player, [car('d', 2.4, { yaw: 0, vz: -24 })]) === 0);
  check('a car 6 m ahead (not alongside yet) does not count', sk.checkNearMiss(player, [car('e', 2.4, { z: -6 })]) === 0);
  check('nothing counts when the player is slow', sk.checkNearMiss({ ...player, vz: -8, speed: 8 }, [car('f', 2.4)]) === 0);
  // A car crossing at right angles: its length is what sits across the player's path.
  check('a crossing car is measured by its length across the path', sk.checkNearMiss(player, [car('g', 0.9 + 2.3 + 0.5, { yaw: Math.PI / 2, vx: -12, vz: 0 })]) === 1);
  sk.time += SKILL.nearCooldown + 0.1;
  check('after the cooldown the first car can count again', sk.checkNearMiss(player, [car('a', 2.4)]) === 1);
}

// --- Wallet ---
{
  const st = memStorage();
  const w = new Wallet(st);
  check('a new wallet starts at $0', w.money === 0);
  w.add(12.7, 'slide');
  w.add(-5);
  w.add(30, 'near');
  check('adds whole dollars and ignores negative amounts', w.money === 42, String(w.money));
  check('spend refuses more than you have', w.spend(100) === false && w.money === 42);
  check('spend takes the money when you have it', w.spend(40) === true && w.money === 2);
  const w2 = new Wallet(st);
  check('money and lifetime earnings persist', w2.money === 2 && w2.earned === 42 && w2.best.near === 30, JSON.stringify({ m: w2.money, e: w2.earned, b: w2.best }));
  const bad = memStorage();
  bad.setItem('project-cruise-progress-v1', '{"money":-50}');
  check('a corrupt save cannot give negative money', new Wallet(bad).money === 0);
  const broken = { getItem: () => '{not json', setItem: () => { throw new Error('full'); } };
  const w3 = new Wallet(broken);
  w3.add(5);
  check('broken storage does not throw', w3.money === 5);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll skill / wallet checks passed');
process.exit(failures ? 1 : 0);
