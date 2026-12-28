// Browser test of the GPS (needs `npm run dev`): minimap (and its N / setting toggle), the full map from M,
// the D-pad and the pause menu, picking a place, dropping and clearing waypoints with the mouse, keyboard
// and a scripted controller, route guidance (turn, distances, units), the destination beacon, arrival, and
// HUD layout with the minimap and the guidance panel at several screen sizes. Run: npm run test:gps
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp/gps';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => {
  window.__padState = null;
  navigator.getGamepads = () => {
    const s = window.__padState;
    if (!s) return [null, null, null, null];
    const buttons = Array.from({ length: 17 }, (_, i) => {
      const v = s.buttons?.[i];
      const value = typeof v === 'number' ? v : v ? 1 : 0;
      return { pressed: value > 0.5, touched: value > 0, value };
    });
    return [{ id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: s.axes || [0, 0, 0, 0], buttons }];
  };
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message|GPU stall|ReadPixels/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERR ' + e.message));
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const pad = (state) => page.evaluate((s) => { window.__padState = s; }, state);
const tapPad = async (button) => { await pad({ buttons: { [button]: true } }); await page.waitForTimeout(200); await pad({ buttons: {} }); await page.waitForTimeout(200); };
const G = (fn, arg) => page.evaluate(fn, arg);
const waitFor = async (fn, arg, timeout = 15000) => { try { await page.waitForFunction(fn, arg, { timeout, polling: 100 }); return true; } catch { return false; } };
const state = () => G(() => {
  const g = window.__cruise, q = (s) => document.querySelector(s);
  return {
    screen: g.menu.current, paused: g.paused, dest: g.nav.dest && { ...g.nav.dest }, route: g.nav.route?.length,
    gps: q('#gps').classList.contains('show') ? q('#gps').innerText.replace(/\s+/g, ' ').trim() : '', turn: q('#gps .gps-turn').dataset.turn,
    minimap: getComputedStyle(q('#minimap')).display !== 'none' && getComputedStyle(q('#minimap')).opacity !== '0', beacon: g.nav.beacon.visible, focus: document.activeElement?.id || document.activeElement?.className,
    mapDest: q('#map-dest-name').textContent, toast: q('#toast').classList.contains('show') ? q('#toast').textContent : '',
  };
});

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.click('#btn-start');
await page.waitForTimeout(600);

// ---- Minimap ----
let s = await state();
check('minimap shows while driving', s.minimap);
const px = await G(() => { const c = document.querySelector('#minimap canvas'); const d = c.getContext('2d').getImageData(c.width / 2 - 20, c.height / 2 - 20, 40, 40).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; });
check('minimap canvas is drawn (map around the car)', px > 100, `${px} lit px`);
await page.keyboard.press('KeyN');
await page.waitForTimeout(200);
check('N hides the minimap and saves the choice', !(await state()).minimap && (await G(() => JSON.parse(localStorage.getItem('project-cruise-settings-v1')).minimap)) === false);
await page.keyboard.press('KeyN');
await page.waitForTimeout(200);
check('N shows it again', (await state()).minimap);

// ---- Full map from M ----
await page.keyboard.press('KeyM');
await waitFor(() => document.querySelector('#map').classList.contains('show'));
await page.waitForTimeout(400); // HUD fade-out
s = await state();
check('M opens the map and pauses the game', s.screen === 'map' && s.paused, `${s.screen} paused=${s.paused}`);
check('the map has focus for keyboard / controller use', s.focus === 'map-canvas', s.focus);
check('minimap and HUD are hidden behind the map', !s.minimap);
const nPlaces = await G(() => [...document.querySelectorAll('.map-place')].filter((b) => !b.dataset.place.startsWith('ev-')).length);
const nEvents = await G(() => [...document.querySelectorAll('.map-place')].filter((b) => b.dataset.place.startsWith('ev-')).length);
check('place list lists every service location, then the events', nPlaces === 9 && nEvents === 8, `${nPlaces} + ${nEvents}`);
await shot('1-map');

// Pick a place from the list.
await page.click('[data-place="repair-north"]');
await page.waitForTimeout(150);
s = await state();
check('clicking a place sets it as the destination', s.dest?.placeId === 'repair-north' && s.mapDest === 'Repair shop North', s.mapDest);
check('…and the list marks it', await G(() => document.querySelector('[data-place="repair-north"]').classList.contains('on')));
const dd = await G(() => document.querySelector('#map-dest-dist').textContent);
check('map shows the distance by road', /\d+ m by road|\d\.\d km by road/.test(dd), dd);

// Keyboard: cursor + Enter drops a waypoint, Delete clears.
await page.focus('#map-canvas');
const c0 = await G(() => ({ ...window.__cruise.menu.mapScreen.cursor }));
for (let k = 0; k < 6; k++) await page.keyboard.press('ArrowRight');
for (let k = 0; k < 3; k++) await page.keyboard.press('ArrowUp');
const c1 = await G(() => ({ ...window.__cruise.menu.mapScreen.cursor }));
check('arrow keys move the map cursor', Math.abs(c1.x - c0.x - 66) < 1 && Math.abs(c1.z - c0.z + 33) < 1, `${JSON.stringify(c0)} -> ${JSON.stringify(c1)}`);
check('arrow keys keep focus on the map (do not jump to buttons)', (await state()).focus === 'map-canvas');
await page.keyboard.press('Enter');
await page.waitForTimeout(150);
s = await state();
check('Enter drops a waypoint at the cursor (snapped to the road)', s.dest?.name === 'Waypoint' && s.dest.placeId === null, JSON.stringify(s.dest));
await page.keyboard.press('Delete');
await page.waitForTimeout(150);
check('Delete clears the route', !(await state()).dest);

// Mouse: click on the map, right-click clears.
const box = await page.locator('#map-canvas').boundingBox();
await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.3);
await page.waitForTimeout(150);
s = await state();
check('clicking the map drops a waypoint', s.dest?.name === 'Waypoint');
await page.mouse.click(box.x + box.width * 0.62, box.y + box.height * 0.3, { button: 'right' });
await page.waitForTimeout(150);
check('right-click clears it', !(await state()).dest);
// Click on a place icon on the map.
const iconAt = await G(() => { const m = window.__cruise.menu.mapScreen; const p = m.places.find((q) => q.id === 'wash-south'); return m.toScreen(p.x, p.z); });
await page.mouse.click(box.x + iconAt[0], box.y + iconAt[1]);
await page.waitForTimeout(150);
check('clicking a place icon on the map picks that place', (await state()).dest?.placeId === 'wash-south');

// Close with Escape -> back to driving with guidance.
await page.keyboard.press('Escape');
await waitFor(() => !document.querySelector('#map').classList.contains('show'));
await page.waitForTimeout(700);
s = await state();
check('Esc closes the map and resumes', !s.paused && s.screen === undefined, `${s.screen} paused=${s.paused}`);
check('guidance panel shows the next instruction and distances', /(Turn left|Turn right|Continue|Arriving) (in|for) \d+ (m|km)/.test(s.gps) && /Car wash · \d/.test(s.gps), s.gps);
check('destination beacon is shown in the world', s.beacon);
check('minimap is back', s.minimap);
const len0 = s.route;
await shot('2-guidance');

// Pause menu -> Map & GPS -> Back returns to the pause menu.
await page.keyboard.press('Escape');
await waitFor(() => window.__cruise.menu.current === 'pause');
await page.click('#btn-map');
await waitFor(() => window.__cruise.menu.current === 'map');
check('pause menu opens the map', (await state()).screen === 'map');
await page.click('#btn-map-back');
await page.waitForTimeout(200);
check('Back returns to the pause menu', (await state()).screen === 'pause');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// ---- Controller ----
await tapPad(13); // D-pad down while driving
await waitFor(() => window.__cruise.menu.current === 'map');
s = await state();
check('controller: D-pad down opens the map', s.screen === 'map', s.screen);
const p0 = await G(() => ({ ...window.__cruise.menu.mapScreen.cursor }));
await tapPad(15); // right
await tapPad(13); // down: moves the cursor, must not close the map
const p1 = await G(() => ({ ...window.__cruise.menu.mapScreen.cursor }));
s = await state();
check('controller: D-pad moves the cursor and keeps the map open', s.screen === 'map' && p1.x > p0.x && p1.z > p0.z, `${JSON.stringify(p0)} -> ${JSON.stringify(p1)}`);
await tapPad(0); // A
s = await state();
check('controller: A drops a waypoint', s.dest?.name === 'Waypoint');
await tapPad(2); // X
check('controller: X clears the route', !(await state()).dest);
await tapPad(5); // RB -> list
check('controller: RB moves to the place list', /map-place/.test((await state()).focus));
await tapPad(13);
await tapPad(0);
s = await state();
check('controller: D-pad + A on the list picks a place', !!s.dest?.placeId, s.dest?.name);
await tapPad(1); // B
await waitFor(() => !window.__cruise.menu.active);
check('controller: B closes the map', !(await state()).screen);
await page.waitForTimeout(300);

// ---- Guidance while driving, units, arrival ----

// Waits for `s` seconds of simulated time: on a slow software-rendered page the physics runs slower than the wall clock.
const simWait = async (s, maxMs = 120000) => { const t0 = await page.evaluate(() => window.__cruise.simTime || 0); await page.waitForFunction((t) => (window.__cruise.simTime || 0) >= t, t0 + s, { timeout: maxMs, polling: 50 }); };
await G(() => {
  const g = window.__cruise;
  g.vehicle.reset(g.spawn.position.clone(), g.spawn.yaw); // facing north, toward the target
  g.nav.setDestination(g.menu.mapScreen.places.find((p) => p.id === 'repair-north'));
});
await page.waitForTimeout(700);
const before = (await state()).route;
await page.keyboard.down('KeyW');
await simWait(6, 300000);
await page.keyboard.up('KeyW');
await simWait(0.5);
const after = (await state()).route;
check('distance to the destination drops as you drive toward it', after < before - 2, `${before?.toFixed(0)} -> ${after?.toFixed(0)} m`);
await G(() => window.__cruise.settings.set('units', 'mph'));
await page.waitForTimeout(600);
s = await state();
check('guidance follows the units setting (mph -> ft / mi)', /\d+ ft|\d\.\d mi/.test(s.gps), s.gps);
await G(() => window.__cruise.settings.set('units', 'kmh'));
// Teleport next to the destination: arrival.
await G(() => {
  const g = window.__cruise, d = g.nav.dest;
  const T = g.vehicle.position.clone();
  T.set(d.x - 8, 1, d.z);
  g.vehicle.reset(T, Math.PI / 2);
});
const arrived = await waitFor(() => !window.__cruise.nav.dest);
s = await state();
check('arriving clears the route with a message', arrived && !s.beacon && !s.gps, s.toast);
await page.waitForTimeout(300);

// Route avoids an immediate U-turn: target just behind a car moving forward.
const r = await G(() => {
  const g = window.__cruise;
  return { len: g.roadGraph.route({ x: 2, z: 44 }, { x: 0, z: 30 }, { x: 0, z: -1 }).length };
});
check('route straight behind the car is a short drive, not a loop of the city', r.len < 400, `${r.len.toFixed(0)} m`);

// ---- Layout ----
// An undamaged car: the open damage panel is taller and does cover the GPS strip on a phone-sized screen.
await G(() => { const g = window.__cruise; g.vehicle.damage.reset(); });
await G(() => window.__cruise.nav.setDestination(window.__cruise.menu.mapScreen.places[0]));
const overlaps = () => G(() => {
  const ids = ['#objective', '#topbar', '#wallet', '#condition', '#dash', '#keyhints', '#minimap', '#gps'];
  const r = ids.map((id) => [id, document.querySelector(id)]).filter(([, e]) => e && getComputedStyle(e).display !== 'none').map(([id, e]) => [id, e.getBoundingClientRect()]);
  const bad = [];
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
    const [a, A] = r[i], [b, B] = r[j];
    if (A.left < B.right - 1 && B.left < A.right - 1 && A.top < B.bottom - 1 && B.top < A.bottom - 1) bad.push(`${a}/${b}`);
  }
  const off = r.filter(([, R]) => R.left < 0 || R.top < 0 || R.right > innerWidth + 1 || R.bottom > innerHeight + 1).map(([id]) => id);
  return [...bad, ...off];
});
for (const [w, h] of [[1920, 1080], [1280, 720], [1024, 768], [800, 500], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.waitForTimeout(400);
  const o = await overlaps();
  check(`HUD with minimap + GPS fits without overlaps at ${w}×${h}`, !o.length, o.join(' '));
  await shot(`3-hud-${w}x${h}`);
  await page.keyboard.press('KeyM');
  await waitFor(() => window.__cruise.menu.current === 'map');
  await page.waitForTimeout(300);
  const fit = await G(() => { const c = document.querySelector('#map-canvas').getBoundingClientRect(); const p = document.querySelector('#map .panel').getBoundingClientRect(); return c.width > 100 && c.bottom <= innerHeight && c.right <= innerWidth && p.bottom <= innerHeight + 1; });
  check(`full map fits the screen at ${w}×${h}`, fit);
  await shot(`4-map-${w}x${h}`);
  await page.keyboard.press('KeyM');
  await page.waitForTimeout(200);
}

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} GPS check(s) FAILED` : '\nAll GPS checks passed');
process.exit(failures ? 1 : 0);
