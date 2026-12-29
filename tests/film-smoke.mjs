// Film finish: motion blur (velocity buffer while playing, several pictures per frame in a clip), the car stays
// sharp, tone curve, settings, and a recorded clip that plays back. Needs the dev server (npm run dev).
import { createRequire } from 'module';

const { chromium } = createRequire(import.meta.url)('playwright');
const URL = process.env.URL || 'http://localhost:5173/';
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  ' + info : ''}`); };

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
await page.addInitScript(() => localStorage.setItem('project-cruise-settings-v1', JSON.stringify({ lightRev: 1, timeOfDay: 'night', wetRoads: 'dry', traffic: 'off' })));
await page.goto(URL);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 90000 });
await page.click('#btn-start');

// The test drives the frames itself, so every picture is of a known moment.
await page.evaluate(async () => {
  const g = window.__cruise, T = (window.T = {});
  window.requestAnimationFrame = () => 0;
  await new Promise((r) => setTimeout(r, 1500));
  T.axes = { throttle: 1, brake: 0, steer: 0, handbrake: 0, boost: false };
  g.input.poll = () => T.axes;
  const V = g.vehicle.position.constructor;
  T.push = (kmh) => { const f = new V(0, 0, -1).applyQuaternion(g.vehicle.quaternion); g.vehicle.body.setLinvel({ x: f.x * kmh / 3.6, y: 0, z: f.z * kmh / 3.6 }, true); };
  T.skip = (n) => { const r = g.film.render; g.film.render = () => {}; for (let i = 0; i < n; i++) g.frame(1 / 60); g.film.render = r; };
  T.seat = () => g.cameraRig.isFirstPerson;
  /** Draw the present moment again with these options; returns the pixels. */
  T.shot = (look, blur) => {
    const { film, renderer } = g, gl = renderer.getContext();
    [film.look, film.blur] = [look, blur];
    film.render(g.scene, g.camera, g.carVisual, T.seat());
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px;
  };
  /** The velocity buffer: { car: Uint8Array mask, len: Float32Array in pixels }. */
  T.velocity = () => {
    const { film: { velocity: { target } }, renderer } = g, { width: w, height: h } = target, d = new Uint16Array(w * h * 4);
    renderer.readRenderTargetPixels(target, 0, 0, w, h, d);
    const f = (x) => { const e = (x >> 10) & 31, m = x & 1023; return (x & 32768 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)); };
    const car = new Uint8Array(w * h), len = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { car[i] = d[i * 4 + 2] === 0x3c00 ? 1 : 0; len[i] = Math.hypot(f(d[i * 4]) * w, f(d[i * 4 + 1]) * h); }
    return { car, len, w, h };
  };
  /** Mean difference of two pictures over the pixels where keep(i). */
  T.diff = (a, b, keep) => { let s = 0, n = 0; for (let i = 0; i < a.length / 4; i++) if (keep(i)) { s += Math.abs(a[i * 4] - b[i * 4]) + Math.abs(a[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(a[i * 4 + 2] - b[i * 4 + 2]); n++; } return { mean: s / Math.max(1, n) / 3, n }; };
});

for (const mode of ['chase', 'cockpit', 'hood']) {
  const r = await page.evaluate((mode) => {
    const g = window.__cruise, T = window.T;
    g.cameraRig.setMode(mode);
    T.push(110);
    T.skip(30);
    g.film.look = g.film.blur = true;
    g.frame(1 / 60);
    // "Film look" stays on in both pictures, and the same grain: only the blur differs.
    const seed = g.film.seed, blurred = T.shot(true, true), v = T.velocity();
    g.film.seed = seed;
    const still = T.shot(true, false), inside = new Uint8Array(v.car.length);
    for (let i = v.w + 1; i < inside.length - v.w - 1; i++) inside[i] = v.car[i] && v.car[i - 1] && v.car[i + 1] && v.car[i - v.w] && v.car[i + v.w] ? 1 : 0;
    return { kmh: Math.round(g.vehicle.kmh), car: T.diff(blurred, still, (i) => inside[i]), street: T.diff(blurred, still, (i) => !v.car[i] && v.len[i] > 6), max: Math.max(...v.len.filter((_, i) => i % 7 === 0)) };
  }, mode);
  const info = `${r.kmh} km/h; mean change car ${r.car.mean.toFixed(2)} (${r.car.n} px), street ${r.street.mean.toFixed(2)} (${r.street.n} px), longest smear ${r.max.toFixed(0)} px`;
  check(`${mode}: the street blurs`, r.street.n > 5000 && r.street.mean > 3, info);
  check(`${mode}: the car stays sharp`, r.car.n > (mode === 'chase' ? 800 : 2000) && r.car.mean < 0.8 && r.car.mean < r.street.mean / 5, info);
}

let r = await page.evaluate(() => {
  const g = window.__cruise, T = window.T, v = g.film.velocity;
  g.cameraRig.setMode('chase');
  T.skip(20);
  const out = { cut: null, paused: null };
  g.cameraRig.setMode('cockpit'); T.skip(1); // another camera is a cut
  out.cut = v.moving;
  T.skip(1);
  out.after = v.moving;
  g.film.track(g.camera, [], 0, 0);
  out.paused = v.moving;
  g.cameraRig.setMode('chase'); T.skip(30);
  return out;
});
check('a camera change is a cut, not a smear', r.cut === false && r.after === true, JSON.stringify(r));
check('nothing blurs while the game is paused', r.paused === false);

r = await page.evaluate(() => {
  const g = window.__cruise, T = window.T;
  T.skip(5);
  const luma = (px, i) => 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  const stats = (px, off) => { // light and shadow: the same pixels in both pictures
    const l = [], tint = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < px.length; i += 4) {
      l.push(luma(px, i));
      if (Math.max(off[i], off[i + 1], off[i + 2]) - Math.min(off[i], off[i + 1], off[i + 2]) > 30) continue; // greys and whites show the tint
      const y = luma(off, i), k = y < 60 ? 0 : y > 150 ? 3 : -1;
      if (k >= 0) { tint[k] += px[i]; tint[k + 1] += px[i + 1]; tint[k + 2] += px[i + 2]; }
    }
    l.sort((a, b) => a - b);
    return { black: l[Math.floor(l.length * 0.02)], mid: l[l.length >> 1], white: l[Math.floor(l.length * 0.995)], shadow: tint[2] / tint[0], light: tint[3] / tint[5] };
  };
  const out = {};
  for (const tod of ['night', 'day']) {
    g.atmosphere.setMode(tod);
    T.skip(3);
    g.frame(1 / 60);
    const s = g.film.streak, off = T.shot(false, false);
    g.film.streak = 0;
    out[tod] = { off: stats(off, off), on: stats(T.shot(true, false), off) };
    g.film.streak = s;
  }
  g.atmosphere.setMode('night'); T.skip(3); g.frame(1 / 60);
  const seed = g.film.seed, a = T.shot(true, false), s = g.film.streak;
  g.film.seed = seed; g.film.streak = 0;
  const b = T.shot(true, false);
  g.film.streak = s;
  let lit = 0; for (let i = 0; i < a.length; i += 4) if (a[i] + a[i + 1] + a[i + 2] - b[i] - b[i + 1] - b[i + 2] > 18) lit++;
  out.streaks = lit / (a.length / 4);
  return out;
});
for (const tod of ['night', 'day']) {
  const { on, off } = r[tod], show = (s) => Object.entries(s).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' ');
  check(`${tod}: blacks are deeper, whites stay white`, on.black <= off.black && on.black < 16 && on.white > 200, `on: ${show(on)} | off: ${show(off)}`);
  check(`${tod}: highlights warmer, shadows cooler`, on.light > off.light * 1.02 && on.shadow > off.shadow * 1.02);
  check(`${tod}: about as bright as before`, on.mid > off.mid * 0.6 && on.mid < off.mid * 1.4, `${off.mid.toFixed(0)} -> ${on.mid.toFixed(0)}`);
}
check('streaks only on few pixels at night', r.streaks > 0.0005 && r.streaks < 0.08, `${(r.streaks * 100).toFixed(2)} % of the picture`);

// ---- settings: both switches, and Low turns them off ----
r = await page.evaluate(() => {
  const g = window.__cruise, s = g.settings, out = {}, preset = (v) => g.menu.settingsPanel.apply('graphics', v);
  s.set('filmLook', false); s.set('motionBlur', false);
  out.off = [g.film.look, g.film.blur];
  preset('high');
  out.high = [g.film.look, g.film.blur];
  preset('low');
  out.low = [g.film.look, g.film.blur];
  preset('high');
  out.rows = [...document.querySelectorAll('#settings *')].filter((e) => e.matches('.set-row') && /^(Film look|Motion blur)/.test(e.textContent.trim())).length;
  return out;
});
check('settings switch the film look and the blur', String(r.off) === 'false,false' && String(r.high) === 'true,true' && String(r.low) === 'false,false' && r.rows === 2, JSON.stringify(r));

// ---- a clip ----
const download = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
r = await page.evaluate(async () => {
  const g = window.__cruise, T = window.T;
  T.axes.steer = 0.4;
  T.push(100); T.skip(10);
  document.querySelector('#btn-record').click();
  await new Promise((r) => setTimeout(r, 500));
  const rec = g.recorder, out = { on: rec.active, badge: !document.querySelector('#rec').hidden };
  const t0 = g.simTime, shots = [], expose = g.film.expose;
  // The car's place on the screen, picture by picture while the shutter is open.
  g.film.expose = function (...a) {
    expose.apply(this, a);
    const p = g.carVisual.group.position.clone().project(g.camera);
    shots.push({ i: a[4], x: p.x * 320, y: p.y * 180 });
  };
  let now = performance.now();
  while (rec.active && rec.count < 4) { now += 50; rec.run(now); await new Promise((r) => setTimeout(r, 5)); }
  g.film.expose = expose;
  out.sim = g.simTime - t0;
  out.perFrame = shots.length / 4;
  out.drift = Math.max(...shots.map((s, k) => (s.i ? Math.hypot(s.x - shots[k - s.i].x, s.y - shots[k - s.i].y) : 0)));
  document.querySelector('#rec').click();
  for (let i = 0; i < 100 && !rec.last; i++) await new Promise((r) => setTimeout(r, 50));
  if (!rec.last) return { ...out, failed: rec.failed };
  g.offerClip();
  const dialog = document.querySelector('#dialog');
  out.asked = dialog.classList.contains('show') && g.paused;
  document.querySelector('#btn-clip-save').click();
  await new Promise((r) => setTimeout(r, 300));
  out.back = !dialog.classList.contains('show') && !g.paused && !g.clip;
  const { blob, frames } = rec.last, video = document.createElement('video');
  video.muted = true;
  video.src = window.URL.createObjectURL(blob);
  out.plays = await new Promise((r) => { video.onloadeddata = () => r(true); video.onerror = () => r(video.error.message); });
  return { ...out, frames, bytes: blob.size, seconds: video.duration, w: video.videoWidth, h: video.videoHeight, hidden: document.querySelector('#rec').hidden };
});
check('"Record a clip" starts filming', r.on && r.badge, JSON.stringify(r));
check('each video frame is 8 pictures', r.perFrame === 8);
check('the car stands still in the picture while the shutter is open', r.drift < 0.75, `${r.drift?.toFixed(2)} px at 640 x 360`);
check('the game moves on by exactly one video frame each time', Math.abs(r.sim - 4 / 30) < 0.01, `${r.sim?.toFixed(4)} s for 4 frames`);
check('the clip plays back at full size and the right length', r.plays === true && r.frames === 4 && r.w === 640 && r.h === 360 && Math.abs(r.seconds - 4 / 30) < 0.02, `${r.seconds} s`);
check('at the end it asks to save or discard, then the drive goes on', r.asked && r.back);
const file = await download;
check('the clip is saved as a file', /^project-cruise-[\d-]+\.webm$/.test(file?.suggestedFilename() || ''), file?.suggestedFilename());

// ---- traffic: riding along beside a moving car, the car stands still in the picture and the road does not ----
r = await page.evaluate(() => {
  const g = window.__cruise, T = window.T, V = g.vehicle.position.constructor, vel = g.film.velocity;
  T.axes = { throttle: 0, brake: 1, steer: 0, handbrake: 0, boost: false };
  g.cameraRig.setMode('chase');
  g.traffic.setDensity(40);
  let ride = null;
  for (let i = 0; i < 40 && !ride; i++) { T.skip(15); ride = vel.near.find((n) => n.v !== g.vehicle && n.v.speed > 6); }
  if (!ride) return null;
  const { v } = ride, c = new V(), update = g.cameraRig.update;
  g.cameraRig.update = () => {
    const f = new V(0, 0, -1).applyQuaternion(v.quaternion), side = new V(1, 0, 0).applyQuaternion(v.quaternion);
    c.lerpVectors(v.prevPosition, v.position, g.accumulator / g.physics.dt);
    g.camera.position.copy(c).addScaledVector(side, -6).addScaledVector(f, -4);
    g.camera.position.y += 2.5;
    g.camera.lookAt(c.x, c.y, c.z);
  };
  T.skip(10);
  g.film.look = g.film.blur = true;
  g.frame(1 / 60);
  g.cameraRig.update = update;
  const b = T.velocity(), at = (x, y) => b.len[Math.round(y * b.h) * b.w + Math.round(x * b.w)];
  return { kmh: v.speed * 3.6, car: at(0.5, 0.5), road: at(0.5, 0.12) };
});
check('a car you drive beside is not smeared like the road', r && r.road > 3 && r.car < r.road * 0.15, r ? `at ${r.kmh.toFixed(0)} km/h: road ${r.road.toFixed(1)} px, car ${r.car.toFixed(1)} px` : 'no moving car found');

// ---- the list of what each effect costs (F3) ----
r = await page.evaluate(() => {
  const g = window.__cruise, t = g.film.times, gl = t.gl;
  // This machine may have no graphics card: a stand-in timer that says 2 ms for every question, one frame late.
  const keep = t.ext, fns = ['beginQuery', 'endQuery', 'createQuery', 'getQueryParameter', 'getParameter'];
  let open = 0, wrong = 0;
  const ask = gl.getParameter.bind(gl);
  t.ext = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 };
  gl.beginQuery = () => { if (open++) wrong++; };
  gl.endQuery = () => { if (--open) wrong++; };
  gl.createQuery = () => ({});
  gl.getQueryParameter = (q, k) => (k === gl.QUERY_RESULT ? 2e6 : true);
  gl.getParameter = (k) => (k === 2 ? false : ask(k));
  g.settings.set('telemetry', true);
  t.on = true;
  g.film.look = g.film.blur = true;
  window.T.push(70);
  for (let i = 0; i < 4; i++) g.frame(1 / 60);
  g.hud.showTimes(t);
  const out = { wrong, open, names: t.list().map((x) => x[0]), total: t.total, rows: document.querySelectorAll('.ttimes div').length };
  for (const f of fns) delete gl[f];
  t.ext = keep; t.on = false;
  g.settings.set('telemetry', false);
  return out;
});
check('F3 lists the time of every effect', r.wrong === 0 && r.open === 0 && r.names.length === 6 && r.rows === 8 && Math.abs(r.total - 14) < 0.1, JSON.stringify(r)); // the city is asked twice: before and after the shadows

check('no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
process.exit(failed ? 1 : 0);
