// Browser test of the menus and settings (needs `npm run dev`): main menu, keyboard and controller navigation,
// settings that apply and persist across a reload, graphics presets, audio channels, HUD size, key remapping,
// steering / camera sensitivity, screen shake, pause -> quit to title -> continue, and layouts at several
// screen sizes. The controller is a scripted fake gamepad (navigator.getGamepads is replaced before the page
// loads), so this checks the game's handling of standard-mapping input, not a physical device.
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp/menus';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
// Fake controller: tests set window.__padState = { buttons: {index: true}, axes: [..] }.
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
const focusedId = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.className || '');
const pad = (state) => page.evaluate((s) => { window.__padState = s; }, state);
const tapPad = async (button) => { await pad({ buttons: { [button]: true } }); await page.waitForTimeout(180); await pad({ buttons: {} }); await page.waitForTimeout(180); };
const G = (fn, arg) => page.evaluate(fn, arg);

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
await page.waitForTimeout(600);

// ---- 1. main menu ----
const title = await G(() => ({
  shown: document.querySelector('#start').classList.contains('show'),
  items: [...document.querySelectorAll('#start .menu-item')].map((b) => b.querySelector('b').textContent),
  car: document.querySelector('#title-car-name').textContent,
}));
check('main menu shows Play, Garage, Settings, Controls and the current car', title.shown && title.items.join(',') === 'Play,Garage,Settings,Controls' && title.car.length > 2, JSON.stringify(title));
await shot('1-title');
check('Play has focus on the main menu', (await focusedId()) === 'btn-start', await focusedId());
await page.keyboard.press('ArrowDown');
check('↓ moves to Garage', (await focusedId()) === 'btn-start-garage', await focusedId());
await page.keyboard.press('ArrowDown');
await page.keyboard.press('Enter');
await page.waitForTimeout(350);
check('Enter on Settings opens the settings screen', await page.isVisible('#settings .tab-body'));
await shot('2-settings');

// ---- 2. settings: tabs, toggles, choices, ranges, persistence ----
const tabs = await G(() => [...document.querySelectorAll('#settings .tab')].map((t) => t.textContent));
check('settings has Gameplay, Camera, Graphics, Audio, Interface tabs', tabs.join(',') === 'Gameplay,Camera,Graphics,Audio,Interface', tabs.join(','));
await page.click('#settings .tab:has-text("Camera")');
await page.click('#settings .set-row.toggle:has-text("Screen shake")');
let s = await G(() => ({ stored: JSON.parse(localStorage.getItem('project-cruise-settings-v1')).screenShake, rig: window.__cruise.cameraRig.shakeEnabled }));
check('Screen shake toggle turns camera shake off and is saved', s.stored === false && s.rig === false, JSON.stringify(s));
await G(() => { const r = window.__cruise.cameraRig; r.trauma = 0; r.addShake(1); });
check('with screen shake off a crash adds no shake', (await G(() => window.__cruise.cameraRig.trauma || 0)) === 0);

await page.click('#settings .tab:has-text("Graphics")');
await page.click('#settings .set-row.choice:has-text("Quality preset") .stp-prev'); // High -> Medium
await page.click('#settings .set-row.choice:has-text("Quality preset") .stp-prev'); // -> Low
s = await G(() => { const g = window.__cruise; return { preset: g.settings.get('graphics'), shadows: g.sun.castShadow, scale: g.settings.get('renderScale'), fogFar: g.scene.fog.far, pr: g.renderer.getPixelRatio() }; });
check('Low preset turns shadows off, lowers resolution and view distance', s.preset === 'low' && !s.shadows && s.scale === 0.75 && s.fogFar < 900, JSON.stringify(s));
await shot('3-graphics-low');
// Changing one option makes the preset "Custom".
await G(() => { const i = document.querySelector('#settings input[data-setting="renderScale"]'); i.value = 1.1; i.dispatchEvent(new Event('input')); });
check('changing one graphics option switches the preset to Custom', (await G(() => window.__cruise.settings.get('graphics'))) === 'custom');
const map0 = await G(() => window.__cruise.sun.shadow.mapSize.x);
await page.click('#settings .set-row.choice:has-text("Shadow detail") .stp-next');
s = await G(() => window.__cruise.sun.shadow.mapSize.x);
check('shadow detail changes the shadow map size', s !== map0 && s > 0, `${map0} -> ${s}`);

await page.click('#settings .tab:has-text("Audio")');
await G(() => { for (const [k, v] of [['volume', 0.4], ['volumeEngine', 0.5], ['volumeEffects', 0.3]]) { const i = document.querySelector(`#settings input[data-setting="${k}"]`); i.value = v; i.dispatchEvent(new Event('input')); } });
s = await G(() => { const a = window.__cruise.audio; return [a.volume, a.engineVolume, a.effectsVolume]; });
check('master, engine and effects volume reach the audio engine', s.join() === '0.4,0.5,0.3', s.join());

await page.click('#settings .tab:has-text("Interface")');
await G(() => { const i = document.querySelector('#settings input[data-setting="hudScale"]'); i.value = 1.25; i.dispatchEvent(new Event('input')); });
s = await G(() => getComputedStyle(document.querySelector('#ui')).getPropertyValue('--hud').trim());
check('HUD size sets the HUD scale', s === '1.25', s);

await page.click('#settings .tab:has-text("Gameplay")');
await G(() => { const i = document.querySelector('#settings input[data-setting="steerSensitivity"]'); i.value = 1.3; i.dispatchEvent(new Event('input')); });
s = await G(() => [window.__cruise.vehicle.input.steerRate, window.__cruise.input.steerSensitivity]);
check('steering sensitivity reaches the car and the controller curve', s[0] === 1.3 && s[1] === 1.3, s.join());
// Keyboard: ← → change a focused choice.
await page.focus('#settings .set-row.choice:has-text("Traffic density")');
const before = await G(() => window.__cruise.settings.get('traffic'));
await page.keyboard.press('ArrowRight');
const after = await G(() => window.__cruise.settings.get('traffic'));
check('→ changes a focused option (traffic density)', before !== after, `${before} -> ${after}`);

// Persistence across a reload.
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 60000 });
s = await G(() => { const g = window.__cruise; return { shake: g.settings.get('screenShake'), rig: g.cameraRig.shakeEnabled, preset: g.settings.get('graphics'), vol: g.audio.volume, hud: getComputedStyle(document.querySelector('#ui')).getPropertyValue('--hud').trim(), steer: g.vehicle.input.steerRate, traffic: g.settings.get('traffic') }; });
check('settings survive a reload and are applied on load', s.shake === false && s.rig === false && s.preset === 'custom' && s.vol === 0.4 && s.hud === '1.25' && s.steer === 1.3 && s.traffic === after, JSON.stringify(s));

// ---- 3. controls: remap a key and drive with it ----
await page.click('#btn-start-controls');
await page.waitForTimeout(350);
await shot('4-controls');
await page.click('#controls .keycap[data-a="throttle"][data-slot="0"]');
await page.keyboard.press('KeyI');
s = await G(() => ({ b: window.__cruise.input.bindings.throttle, stored: JSON.parse(localStorage.getItem('project-cruise-settings-v1')).keyBindings.throttle, cap: document.querySelector('#controls .keycap[data-a="throttle"][data-slot="0"]').textContent }));
check('remapping Accelerate to I is applied, shown and saved', s.b[0] === 'KeyI' && s.stored[0] === 'KeyI' && s.cap === 'I', JSON.stringify(s));
// Conflict: bind Handbrake to I as well -> taken away from Accelerate.
await page.click('#controls .keycap[data-a="handbrake"][data-slot="1"]');
await page.keyboard.press('KeyI');
s = await G(() => ({ hb: window.__cruise.input.bindings.handbrake, thr: window.__cruise.input.bindings.throttle }));
check('a key used twice is moved, not duplicated', s.hb.includes('KeyI') && !s.thr.includes('KeyI'), JSON.stringify(s));
await page.click('#controls .keycap[data-a="throttle"][data-slot="0"]');
await page.keyboard.press('KeyI');
await page.click('#controls .tab[data-tab="pad"]');
check('controller tab shows the connected state and layout', await page.isVisible('#controls .ctl-table'));
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
check('Esc goes back from Controls to the main menu', await G(() => document.querySelector('#start').classList.contains('show') && !document.querySelector('#controls').classList.contains('show')));

// ---- 4. controller navigation on the main menu ----
await page.focus('#btn-start');
await tapPad(13); // D-pad down
check('controller D-pad down moves the menu focus', (await focusedId()) === 'btn-start-garage', await focusedId());
await tapPad(12); // up
await tapPad(13); await tapPad(13); // -> Settings
await tapPad(0); // A
await page.waitForTimeout(300);
check('controller A opens Settings', await page.isVisible('#settings .tab-body'));
const tab0 = await G(() => document.querySelector('#settings .tab.on').textContent);
await tapPad(5); // RB
const tab1 = await G(() => document.querySelector('#settings .tab.on').textContent);
check('controller RB switches settings tab', tab0 !== tab1, `${tab0} -> ${tab1}`);
await tapPad(1); // B
await page.waitForTimeout(300);
check('controller B goes back to the main menu', await G(() => document.querySelector('#start').classList.contains('show')));

// ---- 5. play, drive with the remapped key, pause, quit to title, continue ----
await page.focus('#btn-start');
await page.keyboard.press('Enter');
await page.waitForTimeout(800);
check('Play starts the game and hides the menu', await G(() => window.__cruise.started && !window.__cruise.paused && !document.querySelector('#start').classList.contains('show')));
// Poll game state rather than waiting a fixed time: software-rendered machines can run at ~10 fps.
const until = async (fn, ms) => { const t0 = Date.now(); let v = await G(fn); while (!v && Date.now() - t0 < ms) { await page.waitForTimeout(150); v = await G(fn); } return v; };
await page.keyboard.down('KeyI');
await until(() => window.__cruise.vehicle.kmh > 8, 12000);
await page.keyboard.up('KeyI');
let kmh = await G(() => window.__cruise.vehicle.kmh);
check('the remapped key (I) accelerates the car', kmh > 8, `${kmh.toFixed(1)} km/h`);
await page.keyboard.down('KeyS');
await page.waitForFunction(() => window.__cruise.vehicle.kmh < 1, null, { timeout: 15000, polling: 50 });
await page.keyboard.up('KeyS');
await page.waitForTimeout(400);
// Controller driving: RT + left stick.
await pad({ buttons: { 7: 1 }, axes: [0.6, 0, 0, 0] });
await page.waitForTimeout(800);
await until(() => window.__cruise.vehicle.kmh > 8, 12000);
s = await G(() => { const v = window.__cruise.vehicle; return { kmh: v.kmh, steer: v.steerInput, analog: v.input.analog }; });
await pad({ buttons: {}, axes: [0, 0, 0, 0] });
check('controller RT accelerates and the left stick steers', s.kmh > 8 && s.steer > 0.2 && s.analog, JSON.stringify(s));
await page.waitForTimeout(500);
// Free look: mouse drag and right stick.
const yaw0 = await G(() => window.__cruise.cameraRig.orbitYaw);
await page.mouse.move(640, 400); await page.mouse.down(); await page.mouse.move(800, 380, { steps: 5 }); await page.mouse.up();
await page.waitForTimeout(100);
const yaw1 = await G(() => window.__cruise.cameraRig.orbitYaw);
check('dragging the mouse looks around', Math.abs(yaw1 - yaw0) > 0.2, `${yaw0.toFixed(2)} -> ${yaw1.toFixed(2)}`);
await page.waitForTimeout(1000);
await page.evaluate((y) => { window.__yaw1 = y; }, yaw1);
await until(() => Math.abs(window.__cruise.cameraRig.orbitYaw) < Math.abs(window.__yaw1) * 0.5, 10000);
const yaw2 = await G(() => window.__cruise.cameraRig.orbitYaw);
check('free look drifts back behind the car', Math.abs(yaw2) < Math.abs(yaw1) * 0.5, yaw2.toFixed(2));
// Controller Menu button pauses, B resumes.
await tapPad(9);
check('controller Menu button opens the pause menu', await G(() => window.__cruise.paused && document.querySelector('#pause').classList.contains('show')));
await shot('5-pause');
await tapPad(1);
await page.waitForTimeout(300);
check('controller B resumes', await G(() => !window.__cruise.paused));
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await page.click('#btn-quit');
await page.waitForTimeout(400);
s = await G(() => ({ title: document.querySelector('#start').classList.contains('show'), paused: window.__cruise.paused, label: document.querySelector('#btn-start b').textContent }));
check('Quit to title shows the main menu with Continue', s.title && s.paused && s.label === 'Continue', JSON.stringify(s));
const pos0 = await G(() => window.__cruise.vehicle.position.toArray());
await page.click('#btn-start');
await page.waitForTimeout(400);
const pos1 = await G(() => window.__cruise.vehicle.position.toArray());
check('Continue resumes where you left off', await G(() => !window.__cruise.paused) && Math.hypot(pos0[0] - pos1[0], pos0[2] - pos1[2]) < 3);

// ---- 6. help overlay uses the remapped keys ----
await page.keyboard.press('KeyH');
await page.waitForTimeout(200);
s = await G(() => document.querySelector('#help .help-table').innerText);
check('H help lists the current bindings', /I\s+↑\s+Accelerate|I ↑\tAccelerate/.test(s) || (s.includes('Accelerate') && s.split('\n')[0].includes('I')), s.split('\n')[0]);
await page.keyboard.press('KeyH');

// ---- 7. layouts at other screen sizes ----
for (const [w, h] of [[1920, 1080], [1024, 768], [800, 500], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  await page.click('#btn-settings');
  await page.waitForTimeout(350);
  const fit = await G(() => {
    const r = document.querySelector('#settings .panel').getBoundingClientRect();
    const back = document.querySelector('#btn-settings-back').getBoundingClientRect();
    return { r: [r.left, r.top, r.right, r.bottom].map(Math.round), back: back.bottom <= innerHeight && back.right <= innerWidth, w: innerWidth, h: innerHeight };
  });
  check(`settings panel fits a ${w}x${h} screen`, fit.r[0] >= 0 && fit.r[1] >= 0 && fit.r[2] <= w && fit.r[3] <= h && fit.back, JSON.stringify(fit));
  await shot(`6-settings-${w}x${h}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  await page.click('#btn-quit');
  await page.waitForTimeout(350);
  const menuFit = await G(() => [...document.querySelectorAll('#start .menu-item')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0; }));
  check(`main menu fits a ${w}x${h} screen`, menuFit);
  await shot(`7-title-${w}x${h}`);
  await page.click('#btn-start');
  await page.waitForTimeout(300);
}

check('no console errors', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll menu checks passed');
process.exit(failures ? 1 : 0);
