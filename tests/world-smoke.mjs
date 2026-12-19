// Browser smoke test for the open world: district label, the canal (falling in and being towed out),
// driving on the Coast Highway and the beach, the Ferris wheel, and draw-call / triangle counts.
// Requires `npm run dev`. Software-rendered (SwiftShader) frame rates are not real-GPU numbers.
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
const simWait = async (s, maxMs = 150000) => { const t0 = await G(() => window.__cruise.simTime || 0); await page.waitForFunction((t) => (window.__cruise.simTime || 0) >= t, t0 + s, { timeout: maxMs, polling: 50 }); };
const place = (x, z, yaw) => G(([x, z, yaw]) => { const g = window.__cruise; g.vehicle.reset(g.vehicle.position.clone().set(x, 1.2, z), yaw); g.cameraRig.initialized = false; }, [x, z, yaw]);

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await page.click('#btn-start');
await simWait(1.5);

// ---- frame stats at the spawn (downtown) ----
const stats = await G(() => { const r = window.__cruise.renderer.info.render; return { calls: r.calls, tris: r.triangles }; });
console.log('spawn view', JSON.stringify(stats));
check('downtown view: under 700 draw calls and 1.5 M triangles (shadow pass included)', stats.calls < 700 && stats.tris < 1.5e6, JSON.stringify(stats));
await simWait(0.5);
check('minimap names the district', (await G(() => document.querySelector('#minimap .mm-district')?.textContent)) === 'Downtown');
await page.screenshot({ path: `${outDir}/world-0-spawn.png` });

// ---- canal: drive off the promenade edge? The railings stop the car; dropped straight in, it is towed out ----
const canal = await G(() => { const L = window.__cruise.city.roadLines; return { x: (L[7] + L[8]) / 2, z: (L[4] + L[5]) / 2 }; });
await G(([x, z]) => { const g = window.__cruise; g.vehicle.reset(g.vehicle.position.clone().set(x, -0.6, z), 0); }, [canal.x, canal.z]);
await simWait(0.6);
const inWater = await G(() => window.__cruise.vehicle.position.y);
await simWait(2.5);
const rescued = await G(() => { const v = window.__cruise.vehicle; return { y: v.position.y, x: v.position.x, z: v.position.z, surf: v.wheels.map((w) => w.surface?.name).join(',') }; });
check('a car in the canal sinks below the water line', inWater < -1.4, inWater.toFixed(2));
check('... and is towed back onto a street within ~3 s', rescued.y > 0.2 && rescued.y < 1.5 && rescued.surf.includes('asphalt'), JSON.stringify(rescued));

// ---- railings keep cars out of the canal ----
await place(canal.x - 19.5, canal.z + 4, -Math.PI / 2); // on the west promenade, facing east towards the water
await page.keyboard.down('KeyW');
await simWait(3);
await page.keyboard.up('KeyW');
const atRail = await G(() => window.__cruise.vehicle.position.y);
check('the canal railing stops a car driving at it (stays on the promenade)', atRail > 0, atRail.toFixed(2));

// ---- Coast Highway: north leg, eastbound ----
const hw = await G(() => import('/src/world/Layout.js').then((m) => ({ z: m.HWY.z0, x: m.HWY.x0 + m.HWY.r + 40 })));
await place(hw.x, hw.z + 6, -Math.PI / 2);
await page.keyboard.down('KeyW');
await simWait(6);
const onHwy = await G(() => { const v = window.__cruise.vehicle; return { kmh: Math.round(v.kmh), y: +v.position.y.toFixed(2), z: +v.position.z.toFixed(1), surf: v.wheels.map((w) => w.surface?.name).join(',') }; });
await page.screenshot({ path: `${outDir}/world-1-highway.png` });
await page.keyboard.up('KeyW');
check('Coast Highway: drives on asphalt at speed, stays on the deck', onHwy.surf.split(',').every((s) => s === 'asphalt') && onHwy.kmh > 60 && onHwy.y > 0.3 && Math.abs(onHwy.z - (hw.z + 6)) < 3, JSON.stringify(onHwy));
check('minimap names the highway', (await G(() => document.querySelector('#minimap .mm-district')?.textContent)) === 'Coast Highway');

// ---- the beach is sand ----
await place(-260, 470, Math.PI / 2);
await simWait(1);
const beach = await G(() => window.__cruise.vehicle.wheels.map((w) => w.surface?.name).join(','));
check('Coral Beach: the wheels report sand', beach.split(',').every((s) => s === 'sand'), beach);
const wheel0 = await G(() => window.__cruise.city.coast.wheelAngle);
await simWait(1);
const wheel1 = await G(() => window.__cruise.city.coast.wheelAngle);
check('the Ferris wheel turns', wheel1 > wheel0);
await G(() => { const g = window.__cruise; g.cameraRig.initialized = false; });
await page.screenshot({ path: `${outDir}/world-2-beach.png` });

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll world smoke checks passed');
process.exit(failures ? 1 : 0);
