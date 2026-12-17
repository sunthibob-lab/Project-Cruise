// Browser test of the driving HUD (needs `npm run dev`): fuel gauge burns while driving and shows low /
// empty states with a warning, compact condition panel that opens up on damage, gear box (AUTO / MAN,
// reverse), HUD size, fuel kept per car across a car swap, free fuel in the test area, and no overlap
// between HUD panels at common screen sizes. Run: npm run test:hud
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp/hud';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('GL Driver Message')) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
  if (!ok) failures++;
};
const waitFor = async (fn, arg, timeout = 20000) => {
  try { await page.waitForFunction(fn, arg, { timeout, polling: 100 }); return true; } catch { return false; }
};
const hud = () => page.evaluate(() => {
  const q = (s) => document.querySelector(s);
  const g = window.__cruise;
  return {
    litres: g.vehicle.fuel.litres, level: g.vehicle.fuel.level,
    amt: q('#fuel .fuel-amt').textContent, status: q('#fuel .fuel-status').textContent, fuelClass: q('#fuel').className,
    bar: q('#fuel .fuel-bar i').style.transform, toast: q('#toast').classList.contains('show') ? q('#toast').textContent : '',
    condClass: q('#condition').className, rowsShown: getComputedStyle(q('#condition .cond-rows')).display !== 'none',
    gear: [...q('#gauge svg').querySelectorAll('text')].map((t) => t.textContent),
    car: g.vehicle.cfg.id,
  };
});

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.evaluate(() => { try { localStorage.clear(); } catch {} });
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.click('#btn-start');
await page.waitForTimeout(600);

let s = await hud();
check('fuel panel is visible while driving', await page.isVisible('#fuel'));
check('a fresh car starts with a full tank', s.level > 0.999 && s.status === 'FULL' && s.amt === '50 L', `${s.amt} ${s.status}`);
check('condition panel is compact while the car is undamaged', s.condClass.includes('compact') && !s.rowsShown, s.condClass);
check('gear box shows the gear and AUTO', s.gear.includes('AUTO') && s.gear.includes('1'), s.gear.join(' '));

await page.keyboard.down('KeyW');
await page.waitForTimeout(3000);
await page.keyboard.up('KeyW');
await page.waitForTimeout(300);
s = await hud();
check('driving burns fuel', s.litres < 50, `${s.litres.toFixed(3)} L`);
check('fuel panel shows a range estimate once moving', /RANGE \d+ KM/.test(s.status) || s.status === 'FULL', s.status);

await page.evaluate(() => window.__cruise.vehicle.fuel.set(0.1));
await waitFor(() => document.querySelector('#fuel').className === 'low');
s = await hud();
check('low fuel: amber panel, LOW status and a warning toast', s.fuelClass === 'low' && /LOW/.test(s.status) && /Low fuel/.test(s.toast), `${s.fuelClass} | ${s.status} | ${s.toast}`);
check('fuel bar follows the level', /scaleX\(0\.1/.test(s.bar), s.bar);
await page.screenshot({ path: `${out}/1-low-fuel.png` });

await page.evaluate(() => window.__cruise.vehicle.fuel.set(0));
await waitFor(() => document.querySelector('#fuel').className === 'empty');
s = await hud();
check('empty tank: red panel, limp-power status and toast', s.fuelClass === 'empty' && /EMPTY/.test(s.status) && /Out of fuel/.test(s.toast), `${s.status} | ${s.toast}`);

await page.evaluate(() => window.__cruise.vehicle.fuel.refuel());
await waitFor(() => document.querySelector('#fuel').className === '' && document.querySelector('#fuel .fuel-status').textContent === 'FULL');
s = await hud();
check('refuelling clears the warning', s.fuelClass === '' && s.status === 'FULL', s.status);

// Damage opens the condition panel up.
await page.evaluate(() => {
  const g = window.__cruise, T = g.vehicle.damage;
  const v = g.vehicle.position.clone();
  T.applyImpact(v.set(0, 0, -2), v.clone().set(0, 0, -1), 0.4, 9, 'wall');
});
await waitFor(() => !document.querySelector('#condition').classList.contains('compact'));
s = await hud();
check('damage expands the condition panel with part bars', !s.condClass.includes('compact') && s.rowsShown, s.condClass);
await page.evaluate(() => window.__cruise.repairVehicle());
await waitFor(() => document.querySelector('#condition').classList.contains('compact'));
check('repair folds the condition panel back', (await hud()).condClass.includes('compact'));

// Reverse shows R.
await page.keyboard.down('KeyS');
const rev = await waitFor(() => [...document.querySelectorAll('#gauge text')].some((t) => t.textContent === 'R'), null, 15000);
await page.keyboard.up('KeyS');
check('reversing shows R in the gear box', rev);

// Manual gearbox shows MAN.
await page.evaluate(() => window.__cruise.settings.set('autoGearbox', false));
check('manual gearbox shows MAN', await waitFor(() => [...document.querySelectorAll('#gauge text')].some((t) => t.textContent === 'MAN')));
await page.evaluate(() => window.__cruise.settings.set('autoGearbox', true));

// Fuel is kept per car across a swap.
await page.evaluate(() => window.__cruise.vehicle.fuel.set(0.4));
await page.evaluate(() => window.__cruise.setPlayerCar('street', window.__cruise.carColor('street')));
s = await hud();
check('a different car has its own (full) tank', s.car === 'street' && s.level > 0.999 && s.amt === '45 L', `${s.car} ${s.amt}`);
await page.evaluate(() => window.__cruise.setPlayerCar('starter', window.__cruise.carColor('starter')));
s = await hud();
check('switching back keeps the first car\'s fuel', s.car === 'starter' && Math.abs(s.level - 0.4) < 0.01, s.level.toFixed(3));

// Test area: free fuel.
await page.evaluate(() => { window.__cruise.vehicle.fuel.set(0.2); window.__cruise.toggleTestArea(true); });
await page.waitForTimeout(800);
check('the test area refills the tank', (await hud()).level > 0.99);
await page.evaluate(() => window.__cruise.toggleTestArea(false));
await page.waitForTimeout(500);

// HUD size scales the fuel panel too.
const w1 = (await page.locator('#fuel').boundingBox()).width;
await page.evaluate(() => window.__cruise.settings.set('hudScale', 1.3));
await page.waitForTimeout(200);
const w2 = (await page.locator('#fuel').boundingBox()).width;
check('HUD size scales the fuel panel', w2 > w1 * 1.2, `${w1.toFixed(0)} -> ${w2.toFixed(0)} px`);
await page.evaluate(() => window.__cruise.settings.set('hudScale', 1));

// No overlapping HUD panels at common sizes.
const overlaps = () => page.evaluate(() => {
  const ids = ['#indicators', '#condition', '#fuel', '#boost', '#cluster', '#hint'];
  const r = ids.map((id) => [id, document.querySelector(id)]).filter(([, e]) => e && getComputedStyle(e).display !== 'none').map(([id, e]) => [id, e.getBoundingClientRect()]);
  const bad = [];
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
    const [a, A] = r[i], [b, B] = r[j];
    if (A.left < B.right - 1 && B.left < A.right - 1 && A.top < B.bottom - 1 && B.top < A.bottom - 1) bad.push(`${a}/${b}`);
  }
  const off = r.filter(([, R]) => R.left < 0 || R.top < 0 || R.right > innerWidth + 1 || R.bottom > innerHeight + 1).map(([id]) => id);
  return { bad, off };
});
for (const [w, h] of [[1920, 1080], [1280, 720], [1024, 768], [800, 500], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(250);
  const o = await overlaps();
  check(`HUD panels don't overlap or go off screen at ${w}×${h}`, !o.bad.length && !o.off.length, [...o.bad, ...o.off].join(' '));
  await page.screenshot({ path: `${out}/2-hud-${w}x${h}.png` });
}

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} HUD check(s) FAILED` : '\nAll HUD checks passed');
process.exit(failures ? 1 : 0);
