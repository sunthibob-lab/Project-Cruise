// Browser test of the lighting and materials: every time of day and road surface draws without shader errors, the
// settings reach the scene, night lights switch on, distant trees swap to their light version, and paint finishes,
// dirt and wear change the paint. Pictures go to tests/tmp/graphics/. Needs `npm run dev`.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = 'tests/tmp/graphics';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || /shader error/i.test(m.text())) errors.push(m.text().slice(0, 300)); });
let failures = 0;
const check = (name, ok, info = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };

await page.goto(process.env.URL || 'http://localhost:5173/');
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 90000 });
await page.click('#btn-start');
await page.waitForTimeout(500);
const G = (fn, a) => page.evaluate(fn, a);
const set = async (k, v) => { await G(([key, val]) => window.__cruise.settings.set(key, val), [k, v]); await page.waitForTimeout(900); };
const light = () => G(() => {
  const g = window.__cruise, a = g.atmosphere;
  return { mode: a.mode, el: a.elevation, sun: g.sun.intensity, lampHead: g.city.lampGlow.emissiveIntensity, env: g.scene.environment === a.envMap, suns: g.scene.children.filter((o) => o.isDirectionalLight).length, ambient: a.hemi.intensity };
});
/** Average brightness of the picture, 0..255. */
const bright = async (name) => {
  const png = await page.screenshot({ path: `${out}/${name}.png` });
  return G(async (b64) => {
    const im = new Image(); im.src = `data:image/png;base64,${b64}`; await im.decode();
    const c = document.createElement('canvas'); c.width = 96; c.height = 54;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0, 96, 54);
    const d = x.getImageData(0, 0, 96, 54).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (96 * 54 * 3);
  }, png.toString('base64'));
};

const seen = {};
for (const mode of ['day', 'sunset', 'night']) {
  await set('timeOfDay', mode);
  seen[mode] = { ...(await light()), bright: await bright(mode) };
}
const { day, sunset, night } = seen, info = JSON.stringify(seen);
check('one directional light, with the sky as the reflection map', Object.values(seen).every((s) => s.suns === 1 && s.env && s.ambient > 0), info);
check('the sun is high by day, low at sunset and down at night', day.el > 40 && sunset.el > 0 && sunset.el < 15 && night.el < -10);
check('night is darker than day but never black', night.bright < day.bright * 0.75 && night.bright > 12, `${day.bright.toFixed(0)} / ${sunset.bright.toFixed(0)} / ${night.bright.toFixed(0)}`);
check('street lamps glow at night, not by day', night.lampHead > 2 && day.lampHead < 0.3);

await set('wetRoads', 'wet');
await bright('night-wet');
await set('timeOfDay', 'day');
await bright('day-wet');
await set('wetRoads', 'dry');
await set('timeOfDay', 'cycle');
const clock = await G(async () => { const a = window.__cruise.atmosphere, h = a.hour; await new Promise((r) => setTimeout(r, 1500)); return [h, a.hour]; });
check('"Changes" lets the clock run', clock[1] > clock[0], clock.map((h) => h.toFixed(3)).join(' -> '));

const lod = await G(() => {
  const g = window.__cruise, L = g.city.lods;
  return { n: L.length, near: L.filter((l) => l.state === 'near').length, ok: L.filter((l) => l.far !== l.near).every((l) => l.near.every((m) => m.visible === (l.state === 'near')) && l.far.every((m) => m.visible === (l.state === 'far'))) };
});
check('trees: full models nearby, light ones in the distance', lod.ok && lod.near > 0 && lod.near < lod.n, JSON.stringify(lod));

for (const d of ['low', 'ultra', 'high']) await set('surfaceDetail', d);
const paint = await G(() => {
  const v = window.__cruise.carVisual, p = v.paint, snap = () => ({ c: p.color.getHexString(), r: +p.roughness.toFixed(3), m: +p.metalness.toFixed(3), cc: +p.clearcoat.toFixed(2), g: +v.surface.uGrime.value.toFixed(2) });
  const r = {}, first = v.finish;
  for (const f of ['gloss', 'metallic', 'satin', 'matte']) { v.setFinish(f); r[f] = snap(); }
  v.setFinish(first);
  r.clean = snap(); v.setDirt(1); r.dirty = snap(); v.setDirt(0); r.washed = snap();
  r.wear = v.damage.meshes.every((e) => e.mesh.geometry.attributes.aWear);
  return r;
});
check('the four paint finishes differ', new Set(['gloss', 'metallic', 'satin', 'matte'].map((f) => JSON.stringify(paint[f]))).size === 4, JSON.stringify(paint));
check('dirt dulls the paint, washing brings it back', paint.dirty.r > paint.clean.r && paint.dirty.g > 0.9 && JSON.stringify(paint.washed) === JSON.stringify(paint.clean));
check('every body part knows its place on the car (grime, flakes, wear)', paint.wear);
check('no console or shader errors', errors.length === 0, [...new Set(errors)].slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} graphics check(s) FAILED` : '\nAll graphics checks passed');
process.exit(failures ? 1 : 0);
