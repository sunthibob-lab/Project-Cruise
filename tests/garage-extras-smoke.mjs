// Browser test of the garage additions (needs `npm run dev`): wheel styles and rim finishes (saved, shown on
// the preview and on the car you drive), favourites and the favourites-only filter, engine specs, drag to
// rotate, smooth switching, and full keyboard and controller control. Run: npm run test:garage-extras
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp/garage-extras';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => {
  window.__padState = null;
  navigator.getGamepads = () => {
    const s = window.__padState;
    if (!s) return [null, null, null, null];
    const buttons = Array.from({ length: 17 }, (_, i) => ({ pressed: !!s.buttons?.[i], touched: !!s.buttons?.[i], value: s.buttons?.[i] ? 1 : 0 }));
    return [{ id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: s.axes || [0, 0, 0, 0], buttons }];
  };
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|GPU stall|ReadPixels/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const G = (fn, arg) => page.evaluate(fn, arg);
const tapPad = async (b) => { await G((b) => { window.__padState = { buttons: { [b]: true } }; }, b); await page.waitForTimeout(200); await G(() => { window.__padState = { buttons: {} }; }); await page.waitForTimeout(200); };
const gs = () => G(() => {
  const g = window.__cruise.garage, id = g.car.id, v = g.visualFor(id);
  return { id, index: g.index, wheels: g.wheelsFor(id), style: v.wheelStyle, rim: '#' + v.rimMat.color.getHexString(), fav: document.querySelector('#g-fav').getAttribute('aria-pressed'),
    favs: window.__cruise.settings.get('favorites'), count: document.querySelector('.g-count').textContent, specs: document.querySelector('.g-specs').textContent, spin: g.spin, anim: !!g.anim,
    paint: window.__cruise.settings.get('carColors')?.[id] };
});

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.click('#btn-start-garage');
await page.waitForSelector('#garage.show');
await page.waitForTimeout(500);

let s = await gs();
check('specs show power, torque, weight and fuel tank', /\d+ kW · \d+ hp/.test(s.specs) && /N·m/.test(s.specs) && /kg/.test(s.specs) && /L tank/.test(s.specs), s.specs);

// Wheels by mouse.
await page.click('.g-wheel[data-w="turbine"]');
await page.click('.g-finish[data-f="gold"]');
s = await gs();
check('choosing a wheel style rebuilds the preview rims', s.style === 'turbine' && s.wheels.style === 'turbine', JSON.stringify(s.wheels));
check('choosing a rim finish recolours them', s.rim === '#c79a4a', s.rim);
check('wheel choice is saved per car', (await G(() => JSON.parse(localStorage.getItem('project-cruise-settings-v1')).carWheels.starter.style)) === 'turbine');
await page.screenshot({ path: `${out}/1-wheels.png` });

// Paint finish by mouse, keyboard (Q) and controller (right stick press, below).
const coat = () => G(() => { const g = window.__cruise.garage, v = g.visualFor(g.car.id); return { id: v.finish, rough: v.paint.roughness, coat: v.paint.clearcoat, on: document.querySelector('.g-coats .on')?.dataset.p, saved: (g.settings.get('carFinishes') || {})[g.car.id] }; });
const f0 = await coat();
await page.click('.g-coats [data-p="matte"]');
const f1 = await coat();
check('clicking Matte dulls the paint and saves it', f1.id === 'matte' && f1.on === 'matte' && f1.saved === 'matte' && f1.rough > f0.rough + 0.1 && f1.coat < 0.1, JSON.stringify([f0, f1]));
await page.keyboard.press('KeyQ');
check('Q cycles the paint finish', (await coat()).id === 'gloss' && (await gs()).id === 'starter', JSON.stringify(await coat()));

// Keyboard: W / S wheels, E finish, ↑↓ paint, F favourite.
await page.keyboard.press('KeyW');
s = await gs();
check('W cycles to the next wheel style', s.style === 'steel', s.style);
await page.keyboard.press('KeyS');
await page.keyboard.press('KeyS');
check('S cycles back', (await gs()).style === 'five');
await page.keyboard.press('KeyE');
check('E cycles the rim finish', (await gs()).wheels.finish === 'chrome');
const p0 = (await gs()).paint;
await page.keyboard.press('ArrowDown');
check('↓ changes the paint', (await gs()).paint !== p0);
await page.keyboard.press('KeyF');
s = await gs();
check('F marks the car as a favourite (saved)', s.fav === 'true' && s.favs.includes('starter'));
check('favourite shows on the car dots', await G(() => document.querySelectorAll('.g-dot.fav').length === 1));

// Browse (smooth switch) and favourite a second car. The garage order comes from the game (CARS).
const ids = await G(() => window.__cruise.garageCars.map((c) => c.id));
await page.keyboard.press('ArrowRight');
s = await gs();
check('→ switches car with the slide animation', s.id === ids[1] && s.anim);
await page.waitForTimeout(800);
await page.keyboard.press('ArrowRight');
await page.waitForTimeout(700);
await page.keyboard.press('KeyF'); // the third car
// Filter: favourites only.
await page.click('#g-filter');
s = await gs();
check('favourites filter: counter shows the favourites only', /\/ 2 ★/.test(s.count), s.count);
const seen = new Set();
for (let k = 0; k < 4; k++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(650); seen.add((await gs()).id); }
check('favourites filter: browsing cycles only through favourites', seen.size === 2 && seen.has(ids[0]) && seen.has(ids[2]), [...seen].join(','));
await page.click('#g-filter');
check('filter off: all cars again', new RegExp(`/ ${ids.length}$`).test((await gs()).count));
await page.screenshot({ path: `${out}/2-favourites.png` });

// Drag to rotate.
const sp0 = (await gs()).spin;
const st = await page.locator('.g-stage').boundingBox();
await page.mouse.move(st.x + st.width * 0.7, st.y + st.height * 0.5);
await page.mouse.down();
await page.mouse.move(st.x + st.width * 0.7 + 200, st.y + st.height * 0.5, { steps: 6 });
await page.mouse.up();
check('dragging rotates the preview', (await gs()).spin - sp0 > 1.5, `${sp0.toFixed(2)} -> ${(await gs()).spin.toFixed(2)}`);

// Controller.
await G(() => { const g = window.__cruise.garage; g.browse(0, 0); });
await page.waitForTimeout(700);
const c0 = await gs();
await tapPad(2); // X: wheels
const c1 = await gs();
check('controller X cycles wheels', c1.style !== c0.style, `${c0.style} -> ${c1.style}`);
await tapPad(13); // D-pad down: finish
check('controller D-pad ↓ cycles the rim finish', (await gs()).wheels.finish !== c1.wheels.finish);
const pp = (await gs()).paint;
await tapPad(5); // RB paint
check('controller RB changes the paint', (await gs()).paint !== pp);
await tapPad(11); // right stick pressed: paint finish
check('controller R3 cycles the paint finish', (await coat()).id === 'metallic', JSON.stringify(await coat()));
await tapPad(3); // Y: favourite off
check('controller Y toggles favourite', (await gs()).fav === 'false');
await tapPad(15); // right
await page.waitForTimeout(700);
check('controller D-pad → browses', (await gs()).id === ids[1]);
await tapPad(14);
await page.waitForTimeout(700);
const before = await gs();
await tapPad(0); // A: drive
await page.waitForFunction(() => !window.__cruise.garage.isOpen, null, { timeout: 10000 });
await page.waitForTimeout(800);
const drove = await G(() => ({ started: window.__cruise.started, car: window.__cruise.vehicle.cfg.id, style: window.__cruise.carVisual.wheelStyle, rim: '#' + window.__cruise.carVisual.rimMat.color.getHexString() }));
check('controller A drives the car, with the chosen wheels on it', drove.started && drove.car === 'starter' && drove.style === before.style && drove.rim === before.rim, JSON.stringify(drove));

// Reload: wheels still on the car.
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
const after = await G(() => ({ style: window.__cruise.carVisual.wheelStyle, finish: window.__cruise.carVisual.finish, rim: '#' + window.__cruise.carVisual.rimMat.color.getHexString(), favs: window.__cruise.settings.get('favorites') }));
check('wheels, paint finish and favourites survive a reload', after.finish === 'metallic' && after.style === before.style && after.rim === before.rim && after.favs.join() === ids[2], JSON.stringify(after));

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} garage check(s) FAILED` : '\nAll garage extras checks passed');
process.exit(failures ? 1 : 0);
