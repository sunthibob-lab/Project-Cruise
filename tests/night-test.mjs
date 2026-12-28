// The city's own light at night (no browser needed): every lamp, sign and lit shop window is a light, each patch of
// ground lists its closest few, about a third of the flat windows are lit, and saved settings move to night once.
// Run: npm run test:night
import * as THREE from 'three';
import { readFileSync } from 'fs';
import { PhysicsWorld } from '../src/physics/PhysicsWorld.js';

const context = new Proxy({}, { get: (t, k) => t[k] ?? (k === 'measureText' ? () => ({ width: 10 }) : k === 'createImageData' || k === 'getImageData' ? (a, b, w, h) => ({ data: new Uint8ClampedArray(4 * (w || a) * (h || b)) }) : k === 'createLinearGradient' || k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: (t, k, v) => ((t[k] = v), true) });
globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
const { City } = await import('../src/world/City.js');
const { PLACES } = await import('../src/world/Places.js');
const { buildCityLights } = await import('../src/gfx/CarLights.js');
const { GRID_UNIFORMS: U, lightsAt, setCarLights } = await import('../src/gfx/LightGrid.js');
const { shopLight } = await import('../src/world/Buildings.js');
const { Settings, GRAPHICS_PRESETS } = await import('../src/ui/Settings.js');

let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`); if (!ok) failures++; };

const city = new City(new THREE.Scene(), await PhysicsWorld.create(), 1337);
const info = buildCityLights(city, PLACES);
const data = U.uLights.value.image.data;
const light = (i) => { const o = (Math.floor(i / 64) * 192 + (i % 64) * 3) * 4; return { x: data[o], y: data[o + 1], z: data[o + 2], color: [data[o + 4], data[o + 5], data[o + 6]] }; };
const lamps = city.lampPositions.length, signs = city.signSpots.length, shops = city.shopSpots.filter((s) => shopLight(s.seed)).length;
check('every street lamp, sign and lit shop window is a light', info.lights >= lamps + signs + shops, `${lamps} lamps, ${signs} signs, ${shops} of ${city.shopSpots.length} shop windows, ${info.lights} in all`);

const inside = (x, z) => Math.abs(x) < 690 && Math.abs(z) < 690;
let dark = 0, far = 0, n = 0;
city.lampPositions.forEach(([x, z, rot], i) => {
  const hx = x - Math.sin(rot) * 1.5, hz = z - Math.cos(rot) * 1.5;
  if (!inside(hx, hz)) { far++; return; }
  n++;
  if (!lightsAt(hx, hz).slice(0, 4).includes(i)) dark++;
});
check('each lamp is among the first four lights of the road under it', dark === 0, `${n} lamps, ${far} beyond the grid`);

let untinted = 0;
city.signSpots.forEach((s, i) => {
  const wall = lightsAt(s.x + s.nx * 0.1, s.z + s.nz * 0.1), pavement = lightsAt(s.x + s.nx * 2, s.z + s.nz * 2);
  if (!wall.includes(lamps + i) || !pavement.includes(lamps + i)) untinted++;
});
check('signs light their wall and the pavement in front', untinted <= signs * 0.02, `${signs - untinted} of ${signs}`);
const tint = city.signSpots.every((s, i) => { const c = light(lamps + i).color, k = c.indexOf(Math.max(...c)), o = [s.color.r, s.color.g, s.color.b]; return o[k] === Math.max(...o); });
check('in the colour of the sign', tint);

// Each cell: strongest first, never more than eight, and only lights that reach it.
let most = 0, reach = 0;
for (let k = 0; k < 4000; k++) {
  const x = ((k * 37) % 1000) - 500, z = ((k * 91) % 1000) - 500, ids = lightsAt(x, z);
  most = Math.max(most, ids.length);
  for (const i of ids) { const l = light(i); reach = Math.max(reach, Math.hypot(l.x - x, l.z - z)); }
}
check('a pixel works out at most eight lights, all close by', most <= 8 && reach < 36, `${most} lights, farthest ${reach.toFixed(0)} m`);

// Traffic: the lamps of a car light the road ahead and behind it.
const HEAD = { x: 10, y: 0.7, z: 0, r: 48, color: new THREE.Color(1, 1, 1), power: 1050, dir: [0, 0, -1], c0: 0, beam: true };
const TAIL = { x: 10, y: 0.7, z: 4, r: 7, color: new THREE.Color(1, 0, 0), power: 2.4, dir: [0, 0, 1], c0: -0.2 };
setCarLights([HEAD, TAIL], { x: 0, z: 0 }, 1);
const cell = (x, z) => { const o = U.uCarOrigin.value, a = Math.floor((x - o.x) / 8), b = Math.floor((z - o.y) / 8), i = (b * 64 + a) * 4; return [...U.uCarCells.value.image.data.slice(i, i + 4)].filter(Boolean); };
check('a headlight pair lights the road ahead, not behind', cell(10, -20).includes(1) && !cell(10, 30).includes(1) && !cell(50, -10).includes(1));
check('tail lamps light the road behind', cell(10, 6).includes(2) && !cell(10, -20).includes(2));
setCarLights([], { x: 0, z: 0 }, 1);
check('no traffic, no work', U.uCarLightOn.value === 0);

const shader = readFileSync(new URL('../src/gfx/WorldMaterial.js', import.meta.url), 'utf8');
const share = +shader.match(/WINDOWS_LIT = ([\d.]+)/)[1];
check('about a third of the flat windows are lit', Math.abs(share - 1 / 3) < 0.03 && shader.split('lit = WINDOWS_LIT').length === 4, `${share}`);

const KEY = 'project-cruise-settings-v1';
check('a new player starts at night', new Settings().get('timeOfDay') === 'night');
store[KEY] = JSON.stringify({ timeOfDay: 'cycle', shake: 1 });
const moved = new Settings();
check('older saved settings move to night once', moved.get('timeOfDay') === 'night');
moved.set('timeOfDay', 'day');
moved.flush?.();
await new Promise((r) => setTimeout(r, 400));
check('and a later choice is kept', new Settings().get('timeOfDay') === 'day', store[KEY]?.slice(0, 80));
check('the Low preset leaves the glow out', GRAPHICS_PRESETS.low.bloom === false && GRAPHICS_PRESETS.high.bloom === true);

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
