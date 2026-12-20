// Browser smoke test for Stage 6 in the real page: prices and locked cars in the garage, buying a car
// (two-step confirm), buying upgrades (mouse and keys), the upgraded car really driving with the new
// config, money on the HUD, the career strip, and everything surviving a reload.
// Requires `npm run dev`.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')); }
const url = process.env.URL || 'http://localhost:5173/';
const outDir = process.env.OUT || 'tests/tmp';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const G = (fn, arg) => page.evaluate(fn, arg);
const text = (sel) => page.textContent(sel).then((t) => (t || '').replace(/\s+/g, ' ').trim());
const ready = () => page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
const toCar = async (id) => {
  for (let i = 0; i < 12; i++) {
    if (await G((id) => window.__cruise.garage.car.id === id, id)) break;
    await page.click('#g-next');
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(500);
};

await page.goto(url);
await ready();
await G(() => { try { localStorage.clear(); } catch {} });
await page.reload();
await ready();

// ---- A new player: only the Starter Coupe ----
await page.click('#btn-start-garage');
await page.waitForTimeout(800);
const strip = await text('.g-career');
check('career strip: money, driver level, cars owned, events, tokens', /\$0/.test(strip) && /Lv 1/.test(strip) && /1\/9 cars/.test(strip) && /tokens/.test(strip), strip);
check('the Starter Coupe is owned', (await text('.g-price')) === 'OWNED' && (await text('#g-drive')) === 'Drive');
check('upgrades are offered on it but unaffordable with $0', await G(() => [...document.querySelectorAll('.g-up-buy')].every((b) => b.disabled && /\$/.test(b.textContent))));
check('the other eight cars show as locked on the car dots', await G(() => document.querySelectorAll('.g-dot.locked').length === 8));
await toCar('street');
const price = await text('.g-price');
check('Street Racer: price and how much is missing', /\$9,000/.test(price) && /need \$9,000 more/.test(price), price);
check('... its Buy button is disabled', await G(() => { const b = document.querySelector('#g-drive'); return b.disabled && /Buy · \$9,000/.test(b.textContent); }));
check('... its upgrades say Locked until it is bought', await G(() => [...document.querySelectorAll('.g-up-buy')].every((b) => b.textContent.trim() === 'Locked' && b.disabled)) && /Buy this car/.test(await text('.g-ups')));
await G(() => document.activeElement?.blur()); // Enter presses a focused garage button (here: the last "next")
await page.keyboard.press('Enter');
await page.waitForTimeout(200);
check('Enter on a car you cannot afford buys nothing', await G(() => !window.__cruise.career.owns('street') && window.__cruise.garage.isOpen && window.__cruise.garage.car.id === 'street'));
await page.screenshot({ path: `${outDir}/career-1-locked.png` });

// ---- Earn some money (as if from events) and buy it ----
await G(() => { const g = window.__cruise; g.wallet.add(20000, 'event'); g.hud.setMoney(g.wallet.money); g.garage.renderInfo(); });
check('with $20,000 the Buy button is live', await G(() => !document.querySelector('#g-drive').disabled));
await page.click('#g-drive');
await page.waitForTimeout(150);
check('first click asks to confirm (no money spent yet)', (await text('#g-drive')).startsWith('Confirm') && (await G(() => window.__cruise.wallet.money)) === 20000, await text('#g-drive'));
await page.click('#g-drive');
await page.waitForTimeout(250);
check('second click buys it: $9,000 spent, OWNED, Drive', (await G(() => window.__cruise.wallet.money)) === 11000 && (await text('.g-price')) === 'OWNED' && (await text('#g-drive')) === 'Drive' && (await G(() => window.__cruise.career.owns('street'))));
check('career strip updates (2/9 cars, $11,000)', /2\/9 cars/.test(await text('.g-career')) && /\$11,000/.test(await text('.g-career')));

// ---- Upgrades ----
const accel0 = await G(() => [...document.querySelectorAll('.g-stat')].find((e) => /Acceleration/.test(e.textContent)).querySelector('b').textContent);
const cost1 = await G(() => document.querySelector('[data-up="engine"]').textContent.trim());
await page.click('[data-up="engine"]');
await page.waitForTimeout(150);
await page.click('[data-up="engine"]');
await page.waitForTimeout(150);
await page.keyboard.press('Digit3'); // brakes level 1
await page.waitForTimeout(150);
const lv = await G(() => window.__cruise.career.levels('street'));
const pips = await G(() => document.querySelectorAll('.g-up[data-kind="engine"] .g-pips i.on').length);
const accel1 = await G(() => [...document.querySelectorAll('.g-stat')].find((e) => /Acceleration/.test(e.textContent)).querySelector('b').textContent);
const spent = 11000 - (await G(() => window.__cruise.wallet.money));
check('two engine levels (mouse) and one brake level (key 3) fitted', lv.engine === 2 && lv.brakes === 1 && pips === 2, JSON.stringify(lv));
check('upgrades cost money', spent > 0 && /\+ \$/.test(cost1), `spent $${spent}, first engine level ${cost1}`);
check('the acceleration stat shows the measured upgraded value', parseFloat(accel1) < parseFloat(accel0), `${accel0} -> ${accel1}`);
check('upgraded stat bars show the gain in a second colour', await G(() => [...document.querySelectorAll('.g-stat.upgraded .g-bar em')].some((e) => parseFloat(e.style.width) > 0)));
await page.screenshot({ path: `${outDir}/career-2-upgraded.png` });

// ---- Drive it: the physics config carries the upgrades ----
await page.click('#g-drive');
await page.waitForTimeout(1200);
const cfg = await G(() => import('/src/vehicle/Cars.js').then(({ CAR_BY_ID }) => {
  const v = window.__cruise.vehicle.cfg, b = CAR_BY_ID.street;
  return { id: v.id, torque: v.torqueCurve[3][1] / b.torqueCurve[3][1], brakes: v.brakeTorqueFront / b.brakeTorqueFront, top: v.topSpeedKmh / b.topSpeedKmh, started: window.__cruise.started };
}));
check('driving the Street Racer with engine L2 (+14% torque, +7% limiter) and brakes L1 (+15%)', cfg.id === 'street' && Math.abs(cfg.torque - 1.14) < 1e-6 && Math.abs(cfg.brakes - 1.15) < 1e-6 && Math.abs(cfg.top - 1.07) < 1e-6 && cfg.started, JSON.stringify(cfg));
const hudMoney = await G(() => window.__cruise.hud.moneyEl.textContent);
check('HUD money matches the wallet after spending', hudMoney.replace(/[^0-9]/g, '') === String(await G(() => window.__cruise.wallet.money)), hudMoney);
const t0 = await G(() => window.__cruise.simTime);
await page.keyboard.down('KeyW');
await page.waitForFunction((t) => window.__cruise.simTime > t + 3, t0, { timeout: 120000, polling: 100 });
await page.keyboard.up('KeyW');
const kmh = await G(() => window.__cruise.vehicle.kmh);
check('the upgraded car drives', kmh > 30, `${kmh.toFixed(0)} km/h after 3 s`);

// ---- Upgrading the car you drive, from the pause menu, rebuilds it ----
await page.keyboard.press('Escape');
await page.click('#btn-garage');
await page.waitForTimeout(600);
await page.keyboard.press('Digit2'); // tires level 1
await page.waitForTimeout(150);
await page.click('#g-drive');
await page.waitForTimeout(900);
const mu = await G(() => import('/src/vehicle/Cars.js').then(({ CAR_BY_ID }) => window.__cruise.vehicle.cfg.tire.mu / CAR_BY_ID.street.tire.mu));
check('a new upgrade on the current car applies when you drive off', Math.abs(mu - 1.04) < 1e-6, mu.toFixed(3));

// ---- Everything is saved ----
const money = await G(() => window.__cruise.wallet.money);
await page.reload();
await ready();
const saved = await G(() => { const g = window.__cruise; return { own: g.career.owns('street'), lv: g.career.levels('street'), car: g.vehicle.cfg.id, torque: g.vehicle.cfg.torqueCurve[3][1], money: g.wallet.money }; });
const baseTorque = await G(() => import('/src/vehicle/Cars.js').then(({ CAR_BY_ID }) => CAR_BY_ID.street.torqueCurve[3][1]));
check('after a reload: car owned, upgrades kept, money kept, and the game loads the upgraded car', saved.own && saved.lv.engine === 2 && saved.lv.brakes === 1 && saved.lv.tires === 1 && saved.car === 'street' && Math.abs(saved.torque / baseTorque - 1.14) < 1e-6 && saved.money === money, JSON.stringify(saved));

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll career checks passed');
process.exit(failures ? 1 : 0);
