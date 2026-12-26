// Browser test of the Stage 3 camera and HUD (needs `npm run dev`): the default chase camera frames the
// car like the reference (high, behind, road ahead), camera modes cycle, the distance setting / [ ] keys
// / mouse wheel move the camera, the camera stays out of walls, the speed panel follows the car, a real
// handbrake slide pays cash through a POWER SLIDE combo, a near miss past a traffic car pays, money persists, key chips follow rebinding,
// the MENU button pauses, and the objective card follows the GPS. Run: npm run test:camera-hud
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp/camera-hud';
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
const G = (fn, arg) => page.evaluate(fn, arg);
const sim = () => G(() => window.__cruise.simTime || 0);
const waitSim = async (s, cap = 240000) => { const t = (await sim()) + s, t0 = Date.now(); while ((await sim()) < t && Date.now() - t0 < cap) await page.waitForTimeout(40); };
const waitFor = async (fn, arg, timeout = 30000) => { try { await page.waitForFunction(fn, arg, { timeout, polling: 100 }); return true; } catch { return false; } };

// Camera relative to the car: distance behind, height above the car, and where the car sits on screen.
const camInfo = () => G(() => {
  const g = window.__cruise, c = g.camera, p = g.carVisual.group.position;
  const v = p.clone().project(c);
  return {
    mode: g.cameraRig.mode, label: document.querySelector('#camera-chip').textContent,
    dist: Math.hypot(c.position.x - p.x, c.position.z - p.z), up: c.position.y - p.y,
    sx: (v.x + 1) / 2, sy: (1 - v.y) / 2, setting: g.settings.get('cameraDistance'),
  };
});

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await G(() => { try { localStorage.clear(); } catch {} });
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await page.click('#btn-start');
await waitFor(() => window.__cruise.simTime > 1);
await G(() => window.__cruise.settings.set('traffic', 'off'));

// ---- Default chase camera ----
await page.keyboard.down('KeyW'); await waitSim(2); await page.keyboard.up('KeyW');
await waitSim(1.2);
let c = await camInfo();
check('default camera is the chase camera', c.mode === 'chase' && c.label === 'CHASE', c.label);
check('chase camera sits behind and above the car (6-10 m back, 2-4 m up)', c.dist > 6 && c.dist < 10 && c.up > 2 && c.up < 4, `${c.dist.toFixed(1)} m back, ${c.up.toFixed(1)} m up`);
check('the car sits in the lower-middle of the screen with road ahead above it', Math.abs(c.sx - 0.5) < 0.06 && c.sy > 0.5 && c.sy < 0.72, `screen ${c.sx.toFixed(2)}, ${c.sy.toFixed(2)}`);
await page.screenshot({ path: `${out}/1-chase.png` });

// ---- Camera modes ----
const labels = [];
for (let i = 0; i < 5; i++) {
  await page.keyboard.press('KeyC');
  await waitSim(0.3);
  labels.push((await camInfo()).label);
}
check('C cycles close chase, far chase, cockpit, hood and back to chase', labels.join(',') === 'CLOSE CHASE,FAR CHASE,COCKPIT,HOOD,CHASE', labels.join(','));
await G(() => window.__cruise.cameraRig.setMode('cockpit'));
await waitSim(0.5);
c = await camInfo();
check('cockpit camera is inside the car', c.dist < 1.2, `${c.dist.toFixed(2)} m from the car centre`);
await G(() => window.__cruise.cameraRig.setMode('chase'));
await waitSim(1);

// ---- Camera distance ----
const d0 = (await camInfo()).dist;
await page.keyboard.press('BracketRight');
await page.keyboard.press('BracketRight');
await waitSim(1.5);
c = await camInfo();
check('] moves the chase camera further back, saved in the settings', Math.abs(c.setting - 1.2) < 1e-6 && c.dist > d0 + 0.8, `setting ${c.setting}, ${d0.toFixed(1)} -> ${c.dist.toFixed(1)} m`);
await page.mouse.move(640, 300);
for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
await waitSim(1.5);
c = await camInfo();
check('mouse wheel brings it closer, down to the minimum', Math.abs(c.setting - 0.7) < 1e-6 && c.dist < d0 - 1, `setting ${c.setting}, ${c.dist.toFixed(1)} m`);
await G(() => window.__cruise.settings.set('cameraDistance', 1));
check('the Settings camera tab has the distance slider', await G(() => !!document.querySelector('#settings') && window.__cruise.settings.get('cameraDistance') === 1));

// ---- Camera stays out of walls ----
const wall = await G(() => {
  const g = window.__cruise, R = g.physics.RAPIER, w = g.physics.world;
  const v = g.vehicle, p = v.position;
  // Find a building face beside the start road: cast west at 3 m height.
  const ray = new R.Ray({ x: p.x, y: 3, z: p.z }, { x: -1, y: 0, z: 0 });
  const hit = w.castRay(ray, 60, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
  return hit ? { x: p.x - hit.timeOfImpact, z: p.z } : null;
});
check('found a building wall to test against', !!wall, JSON.stringify(wall));
if (wall) {
  // Park the car 2.5 m from the wall, facing away from it (east): the full chase distance would be inside it.
  await G((wall) => {
    const g = window.__cruise;
    g.vehicle.reset({ x: wall.x + 2.6, y: 0.9, z: wall.z }, -Math.PI / 2);
    g.cameraRig.initialized = false;
  }, wall);
  await waitSim(1.5);
  const inside = await G(() => {
    const g = window.__cruise, R = g.physics.RAPIER, w = g.physics.world, cam = g.camera.position, p = g.carVisual.group.position;
    let n = 0;
    w.intersectionsWithPoint({ x: cam.x, y: cam.y, z: cam.z }, () => { n++; return true; }, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
    const dx = cam.x - p.x, dy = cam.y - (p.y + 0.9), dz = cam.z - p.z, len = Math.hypot(dx, dy, dz);
    const hit = w.castRay(new R.Ray({ x: p.x, y: p.y + 0.9, z: p.z }, { x: dx / len, y: dy / len, z: dz / len }), len, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC);
    return { n, blocked: !!hit, dist: Math.hypot(dx, dz), camX: cam.x };
  });
  check('with a wall right behind the car, the camera stays in front of it (not inside, clear view of the car)', inside.n === 0 && !inside.blocked && inside.camX > wall.x, JSON.stringify(inside));
  await page.screenshot({ path: `${out}/2-wall.png` });
  await G(() => { window.__cruise.resetToSpawn(); });
  await waitSim(1);
}

// ---- Speed panel ----
await page.keyboard.down('KeyW'); await waitSim(3);
const sp = await G(() => ({
  shown: +document.querySelector('#speedo .sp-speed-v').textContent, kmh: Math.abs(window.__cruise.vehicle.forwardSpeed) * 3.6,
  lit: document.querySelectorAll('#speedo .sp-rpm i.on').length, gear: document.querySelector('#speedo .sp-gear-v').textContent,
}));
await page.keyboard.up('KeyW');
check('speed panel shows the car speed', Math.abs(sp.shown - sp.kmh) < 3, `${sp.shown} vs ${sp.kmh.toFixed(1)} km/h`);
check('RPM bar lights segments and the gear is shown', sp.lit > 2 && /^[1-6·]$/.test(sp.gear), `${sp.lit} lit, gear ${sp.gear}`);
await G(() => window.__cruise.settings.set('units', 'mph'));
await waitSim(0.2);
check('units setting switches the speed panel to MPH', await G(() => document.querySelector('#speedo .sp-unit').textContent === 'MPH'));
await G(() => window.__cruise.settings.set('units', 'kmh'));

// ---- A real handbrake slide pays cash ----
await G(() => window.__cruise.resetToSpawn());
await waitSim(0.8);
const money0 = await G(() => window.__cruise.wallet.money);
await page.keyboard.down('KeyW');
await waitSim(3.2);
await page.keyboard.down('KeyD');
await page.keyboard.down('Space');
let best = 0, sawCombo = '';
for (let i = 0; i < 30; i++) {
  await waitSim(0.05);
  const r = await G(() => ({ slip: Math.abs(window.__cruise.vehicle.bodySlipAngle) * 57.3, combo: document.querySelector('#combo').classList.contains('show') ? document.querySelector('#combo .cb-name').textContent : '' }));
  best = Math.max(best, r.slip);
  if (r.combo) sawCombo = r.combo;
}
await page.keyboard.up('Space');
await page.keyboard.up('KeyD');
await page.keyboard.up('KeyW');
await page.screenshot({ path: `${out}/3-slide.png` });
check('a handbrake turn at speed slides the car (body slip > 12 deg) and shows a POWER SLIDE popup', best > 12 && sawCombo === 'POWER SLIDE', `max slip ${best.toFixed(1)} deg, popup "${sawCombo}"`);
await page.keyboard.down('KeyS'); await waitSim(1.5); await page.keyboard.up('KeyS');
const paid = await waitFor((m0) => window.__cruise.wallet.money > m0, money0, 60000);
const money1 = await G(() => window.__cruise.wallet.money);
check('when the combo times out the cash is banked and the money display shows it', paid && (await G(() => document.querySelector('#money').textContent)) === `$${money1.toLocaleString('en-US')}`, `$${money0} -> $${money1}`);

// ---- Near miss against a real traffic car ----
await G(() => {
  const g = window.__cruise, L = g.city.roadLines, r = L.length >> 1, x = L[r];
  g.vehicle.reset({ x: x + 0.45, y: 0.9, z: 60 }, 0); // northbound, hugging the centre line
  // Southbound, in the inner lane. Drivers choose their own way at random: take one that keeps straight on in this lane.
  for (let i = 0; i < 60; i++) {
    const c = (window.__nm = g.traffic.spawnAt({ start: { axis: 'z', r, dir: 1, lane: 0, pos: -30 }, x: x - 2, z: -30, yaw: Math.PI }, 'sedan', 'normal'));
    c.driver.route.ensure(110);
    if (c.driver.route.pts.every((p) => p.s > 100 || Math.abs(p.x - (x - 2)) < 0.3)) break;
    g.traffic.removeCar(c);
  }
  g.cameraRig.initialized = false;
});
await page.keyboard.down('KeyW');
let near = '';
for (let i = 0; i < 120 && !near; i++) {
  await waitSim(0.08);
  const r = await G(() => ({ combo: window.__cruise.skills.combo?.name || '', past: window.__cruise.vehicle.position.z < window.__nm.vehicle.position.z - 12 }));
  if (r.combo === 'NEAR MISS') near = r.combo;
  if (r.past) break;
}
await page.keyboard.up('KeyW');
const hitNm = await G(() => window.__cruise.vehicle.damage.overall);
check('passing an oncoming traffic car ~0.6 m away at speed scores a NEAR MISS (and nothing touched)', near === 'NEAR MISS' && hitNm > 0.99, `${near || 'none'}, condition ${(hitNm * 100).toFixed(0)}%`);
await page.keyboard.down('KeyS'); await waitSim(2); await page.keyboard.up('KeyS');
await G(() => { const g = window.__cruise; g.traffic.removeCar(window.__nm); g.resetToSpawn(); });
await waitFor((m) => window.__cruise.wallet.money >= m + 20, money1, 30000);
const money2 = await G(() => window.__cruise.wallet.money);
check('the near miss pays at least $20', money2 >= money1 + 20, `$${money1} -> $${money2}`);

// ---- Objective card ----
let ob = await G(() => document.querySelector('#objective .obj-title').textContent + ' / ' + document.querySelector('#objective .obj-text').textContent);
check('objective card shows free roam with no route set', /Free roam/i.test(ob), ob);
await G(() => window.__cruise.nav.setDestination(window.__cruise.menu.mapScreen.places[0]));
await waitSim(0.3);
ob = await G(() => document.querySelector('#objective .obj-text').textContent);
const placeName = await G(() => window.__cruise.menu.mapScreen.places[0].name);
check('setting a GPS route puts it on the objective card', ob === `Drive to ${placeName}`, ob);
await G(() => window.__cruise.nav.clear());

// ---- Key chips follow the key bindings ----
await G(() => window.__cruise.settings.set('keyBindings', { handbrake: ['KeyG'], camera: ['KeyK'] }));
const chips = await G(() => ({ slide: document.querySelector('#keyhints kbd[data-act="handbrake"]').textContent, cam: document.querySelector('#pill-camera kbd').textContent, boost: document.querySelector('#boost kbd').textContent }));
check('key hint chips show the rebound keys', chips.slide === 'G' && chips.cam === 'K', JSON.stringify(chips));
check('boost chip reads SHIFT, not L SHIFT', chips.boost === 'Shift', chips.boost);
await G(() => window.__cruise.settings.set('keyBindings', {}));

// ---- MENU button ----
await page.click('#btn-menu');
check('the MENU button opens the pause menu', await waitFor(() => window.__cruise.menu.current === 'pause' && window.__cruise.paused));
await page.keyboard.press('Escape');
check('Esc closes it again', await waitFor(() => !window.__cruise.paused));

// ---- Money persists ----
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await page.click('#btn-start');
await waitFor(() => window.__cruise.simTime > 0.5);
const after = await G(() => ({ m: window.__cruise.wallet.money, shown: document.querySelector('#money').textContent }));
check('money is kept after a reload', after.m === money2 && after.shown === `$${money2.toLocaleString('en-US')}`, JSON.stringify(after));
await page.screenshot({ path: `${out}/4-hud.png` });

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} camera / HUD check(s) FAILED` : '\nAll camera / HUD checks passed');
process.exit(failures ? 1 : 0);
