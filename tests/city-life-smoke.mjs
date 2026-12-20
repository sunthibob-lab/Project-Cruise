// Browser smoke test for city life outside the grid (Stage 5): AI traffic on the Coast Highway around
// the player, people on the beach promenade and the pier, police messages for the new reactions.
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
const simWait = async (s, maxMs = 240000) => { const t0 = await G(() => window.__cruise.simTime || 0); await page.waitForFunction((t) => (window.__cruise.simTime || 0) >= t, t0 + s, { timeout: maxMs, polling: 100 }); };
const place = (x, z, yaw) => G(([x, z, yaw]) => { const g = window.__cruise; g.vehicle.reset(g.vehicle.position.clone().set(x, 1.2, z), yaw); g.traffic.clearArea({ x, z }, 14); g.cameraRig.initialized = false; }, [x, z, yaw]);

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await page.click('#btn-start');
await simWait(1.5);

const downtown = await G(() => window.__cruise.traffic.cars.filter((c) => c.hwy).length);
console.log(`highway cars while downtown: ${downtown}/${await G(() => window.__cruise.traffic.cars.length)}`);

// ---- Watch the north leg of the Coast Highway from the grass verge ----
const hw = await G(() => import('/src/world/Layout.js').then((m) => ({ z: m.HWY.z0, x: 120 })));
await place(hw.x, hw.z + 22, Math.PI / 2); // on the grass inside the loop, facing west along the highway
const samples = [];
for (let i = 0; i < 8; i++) {
  await simWait(5);
  samples.push(await G(() => {
    const g = window.__cruise, pp = g.vehicle.position, geo = g.traffic.highway;
    const near = g.traffic.cars.filter((c) => c.hwy && Math.hypot(c.vehicle.position.x - pp.x, c.vehicle.position.z - pp.z) < 260);
    const bad = near.filter((c) => { const p = c.vehicle.position, pr = geo.project(p.x, p.z); return Math.sign(pr.o) !== -c.driver.route.dir || Math.abs(pr.o) > 11.5 || !Number.isFinite(p.x); }).length;
    const moving = near.filter((c) => c.vehicle.speed > 8).length;
    const close = near.filter((c) => Math.hypot(c.vehicle.position.x - pp.x, c.vehicle.position.z - pp.z) < 140);
    const slow = near.filter((c) => c.vehicle.speed < 8).map((c) => `${c.style}:${c.driver.waitingFor || '-'}:${Math.round(c.driver.leaderGap)}:${c.driver.shock > 0 ? 'shock' : ''}${c.driver.threat ? 'threat' : ''}:${Math.round(c.vehicle.damage.overall * 100)}`).join(' ');
    return { t: +g.simTime.toFixed(1), hwy: g.traffic.cars.filter((c) => c.hwy).length, near: near.length, moving, bad, closeFull: close.every((c) => !c.driver.lite), slow, avg: near.length ? +(near.reduce((s, c) => s + c.vehicle.speed, 0) / near.length * 3.6).toFixed(0) : 0 };
  }));
}
console.log(samples.map((s) => JSON.stringify(s)).join('\n'));
const last = samples[samples.length - 1];
const maxNear = Math.max(...samples.map((s) => s.near));
check('highway traffic builds up around a player who is near it', last.hwy > downtown && maxNear >= 4, `downtown ${downtown} -> ${last.hwy} on the highway, up to ${maxNear} within 260 m`);
check('highway cars are on their own side of the road, inside the edge lines', samples.every((s) => s.bad === 0));
check('they drive at highway speeds', samples.some((s) => s.near >= 2 && s.avg > 60), `avg ${samples.map((s) => s.avg).join(', ')} km/h`);
check('cars within 140 m of the player are full physics vehicles', samples.every((s) => s.closeFull));
// Look along the road for the screenshot.
await G(() => { const g = window.__cruise; g.vehicle.reset(g.vehicle.position.clone().set(g.vehicle.position.x, 1.2, g.vehicle.position.z - 8), Math.PI / 2 + 0.25); g.cameraRig.initialized = false; });
await simWait(0.6);
await page.screenshot({ path: `${outDir}/life-1-highway.png` });

// ---- Beach promenade and pier ----
await place(-60, 470, Math.PI / 2);
await simWait(12);
const beach = await G(() => {
  const g = window.__cruise, pp = g.vehicle.position;
  const on = g.peds.peds.filter((p) => p.edge?.walkway);
  return { walkway: on.length, near: on.filter((p) => Math.hypot(p.pos.x - pp.x, p.pos.z - pp.z) < 150).length, pier: on.filter((p) => p.pos.z > 510).length };
});
check('people stroll the promenade and the pier near the player', beach.near >= 3, JSON.stringify(beach));
await G(() => { const g = window.__cruise; g.vehicle.reset(g.vehicle.position.clone().set(-48, 1.2, 478), Math.PI * 0.85); g.cameraRig.initialized = false; });
await simWait(0.6);
await page.screenshot({ path: `${outDir}/life-2-promenade.png` });

// ---- New police messages ----
await G(() => window.__cruise.traffic.onPolice('hit a pedestrian', 60));
const toast = await G(() => document.querySelector('#toast')?.textContent || document.querySelector('.toast')?.textContent || '');
check('police toast for a hit-and-run', /hit-and-run/.test(toast), toast);

const fps = await G(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n / ((performance.now() - t0) / 1000)); }; requestAnimationFrame(f); }));
console.log(`fps (SwiftShader, not a real GPU): ${fps.toFixed(1)}`);
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll city-life checks passed');
process.exit(failures ? 1 : 0);
