// Browser test of the Stage 4 activities (needs `npm run dev`): event markers in the world and on the map,
// the prompt and event card, the start countdown (car held), checkpoint gates passed by real driving, a
// street race against AI racers (who really drive), results and rewards paid into the wallet, saved
// progress, reset to the last checkpoint, a drift score from a real handbrake slide, abandoning from the
// pause menu, a delivery job with GPS, the near-miss challenge, the speed trap and a collectible token.
// The player's car is driven along the course by the same AI driver the rivals use (real physics; SwiftShader
// is too slow to steer by keyboard reliably). Run: npm run test:events
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const url = process.env.URL || 'http://localhost:5173/';
const out = 'tests/tmp/events';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 620 } });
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
/** Wait (by simulated time, with a real-time cap) until fn() is true. */
const waitSimUntil = async (fn, simSeconds, cap = 600000) => {
  const t = (await sim()) + simSeconds, t0 = Date.now();
  while (Date.now() - t0 < cap) {
    if (await G(fn)) return true;
    if ((await sim()) > t) return false;
    await page.waitForTimeout(100);
  }
  return false;
};

/** Put the car in an event's marker ring, stopped, facing along the road. */
const toMarker = (id) => G((id) => {
  const g = window.__cruise;
  const pl = g.events.places.find((p) => p.eventId === id);
  const e = g.events.zoneAt(pl.x, pl.z).event;
  g.vehicle.reset(new g.vehicle.position.constructor(pl.x, 1, pl.z), e.marker.yaw);
  g.cameraRig.initialized = false;
}, id);
/** Drive the player's car with the AI racer along the running course. */
const autopilot = (pace) => G(async (pace) => {
  const { RaceDriver } = await import('/src/game/RaceDriver.js');
  const g = window.__cruise, r = g.events.run;
  const d = new RaceDriver(g.vehicle, r.track, { pace });
  d.locked = false;
  const ctx = { agents: g.traffic.agents, place: () => false };
  if (!g.__origFixed) {
    g.__origFixed = g.fixedStep.bind(g);
    g.fixedStep = (dt) => { if (g.__auto && !g.events.locked) g.__auto.update(dt, ctx); g.__origFixed(dt); };
  }
  g.__auto = d;
}, pace);
const autopilotOff = () => G(() => { const g = window.__cruise; g.__auto = null; g.vehicle.input.steerAngle = null; });
const resultShown = () => G(() => !!document.querySelector('#dialog.show #btn-result-continue'));
const pressF = async () => { await page.keyboard.press('KeyF'); await page.waitForTimeout(300); };

await page.goto(url);
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await G(() => { try { localStorage.clear(); } catch {} });
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
await page.click('#btn-start');
await waitFor(() => window.__cruise.simTime > 1);
await G(() => {
  const s = window.__cruise.settings;
  s.set('traffic', 'off');
  s.set('shadows', false);
  s.set('renderScale', 0.6);
});

// ---- Markers, map, tokens ----
const world = await G(() => {
  const g = window.__cruise;
  return {
    markers: g.events.visuals.markers.size,
    visible: [...g.events.visuals.markers.values()].filter((m) => m.visible).length,
    tokens: g.events.tokens.length,
    places: g.events.places.length,
    kinds: [...new Set(g.events.places.map((p) => p.kind))].length,
  };
});
check('eight event markers stand in the world', world.markers === 8 && world.visible === 8, JSON.stringify(world));
check('seven kinds of activity', world.kinds === 7);
check('forty collectible tokens', world.tokens === 40);
await page.keyboard.press('KeyM');
await waitFor(() => document.querySelector('#map.show'));
const mapList = await G(() => [...document.querySelectorAll('#map .map-place')].filter((b) => b.dataset.place.startsWith('ev-')).length);
check('the full map lists the events', mapList === 8, `${mapList}`);
await G(() => document.querySelector('#map .map-place[data-place="ev-neon-sprint"]').click());
const gps = await G(() => window.__cruise.nav.dest?.name);
check('picking an event on the map sets the GPS to it', gps === 'Neon Sprint', gps);
await page.screenshot({ path: `${out}/1-map.png` });
await page.keyboard.press('Escape');
await waitFor(() => !document.querySelector('#map.show'));
await G(() => window.__cruise.nav.clear());

// ---- Token ----
const money0 = await G(() => window.__cruise.wallet.money);
await G(() => {
  const g = window.__cruise, t = g.events.tokens[0];
  g.vehicle.reset(new g.vehicle.position.constructor(t.x, 1, t.z), 0);
});
await waitSim(0.5);
const tok = await G(() => ({ n: window.__cruise.events.progress.tokens.size, money: window.__cruise.wallet.money, toast: document.querySelector('#toast').textContent }));
check('driving into a token collects it and pays $100', tok.n === 1 && tok.money === money0 + 100 && /token 1\/40/i.test(tok.toast), JSON.stringify(tok));

// ---- Neon Sprint: prompt, card, countdown, gates, result ----
await toMarker('neon-sprint');
await waitSim(0.6);
const prompt = await G(() => ({ show: document.querySelector('#prompt').classList.contains('show'), text: document.querySelector('#prompt .pr-text').textContent }));
check('the marker shows an interact prompt', prompt.show && /Neon Sprint/.test(prompt.text), prompt.text);
await page.screenshot({ path: `${out}/2-marker.png` });
await pressF();
const card = await G(() => ({ show: !!document.querySelector('#dialog.show #btn-event-start'), title: document.querySelector('#dialog .dlg-title').textContent, text: document.querySelector('#dialog .dlg-text').textContent }));
check('the interact key opens the event card', card.show && card.title === 'NEON SPRINT' && /Gold/.test(card.text), card.title);
await page.screenshot({ path: `${out}/3-card.png` });
await G(() => document.querySelector('#btn-event-start').click());
await page.waitForTimeout(200);
await page.keyboard.down('KeyW');
await waitSim(1.5);
const cd = await G(() => ({ phase: window.__cruise.events.run?.phase, cd: document.querySelector('#countdown').textContent, show: document.querySelector('#countdown').classList.contains('show'), speed: Math.abs(window.__cruise.vehicle.forwardSpeed), panel: document.querySelector('#event').classList.contains('show'), gear: document.querySelector('.sp-gear-v').textContent }));
check('countdown shows and the car is held (throttle pressed), in a forward gear', cd.phase === 'countdown' && cd.show && /^[123]$/.test(cd.cd) && cd.speed < 0.5 && cd.panel && cd.gear !== 'R', JSON.stringify(cd));
await page.keyboard.up('KeyW');
const went = await waitSimUntil(() => window.__cruise.events.run?.phase === 'running', 4);
check('GO: the run starts after the countdown', went);
await autopilot(0.9);
await waitSimUntil(() => window.__cruise.events.run?.next >= 1, 30);
const g1 = await G(() => ({ next: window.__cruise.events.run?.next, banner: document.querySelector('#banner').textContent, gate: window.__cruise.events.visuals.gates[0].group.visible, obj: document.querySelector('#objective .obj-text').textContent }));
check('driving through a gate passes the checkpoint', g1.next >= 1 && /CHECKPOINT/.test(g1.banner) && g1.gate, JSON.stringify(g1));
await page.screenshot({ path: `${out}/4-sprint.png` });
const fin = await waitSimUntil(() => !!document.querySelector('#dialog.show #btn-result-continue'), 140);
await autopilotOff();
const res1 = await G(() => ({ r: window.__cruise.events.lastResult, best: window.__cruise.events.progress.get('neon-sprint'), money: window.__cruise.wallet.money, run: !!window.__cruise.events.run }));
check('the sprint finishes with a result card', fin && res1.r?.id === 'neon-sprint' && !res1.run, JSON.stringify(res1.r));
check('the time is saved and the reward is paid', res1.best?.best > 20 && res1.money - tok.money === res1.r.reward && res1.r.reward >= 100, `best ${res1.best?.best?.toFixed(2)} reward ${res1.r?.reward}`);
await page.screenshot({ path: `${out}/5-result.png` });
await G(() => document.querySelector('#btn-result-continue').click());
await page.waitForTimeout(300);

// ---- Downtown Dash (1 lap for the test): AI racers, positions, reset to checkpoint ----
await toMarker('downtown-dash');
await waitSim(0.4);
await G(() => { window.__cruise.events.zoneAt(window.__cruise.vehicle.position.x, window.__cruise.vehicle.position.z).event.laps = 1; });
await pressF();
await G(() => document.querySelector('#btn-event-start').click());
const bodies0 = await G(() => window.__cruise.physics.world.bodies.len());
await waitSimUntil(() => window.__cruise.events.run?.phase === 'running', 5);
const startProg = await G(() => window.__cruise.events.run.racers.map((rc) => rc.d.progress));
await autopilot(0.93);
await waitSim(6);
const race = await G(() => {
  const r = window.__cruise.events.run;
  return { racers: r.racers.length, prog: r.racers.map((rc) => rc.d.progress), pos: document.querySelector('#event .ev-big').textContent, label: document.querySelector('#event .ev-big-label').textContent };
});
check('three AI rivals join the race', race.racers === 3, `${race.racers}`);
check('the rivals really drive the course', race.prog.every((p, i) => p - startProg[i] > 40), race.prog.map((p, i) => (p - startProg[i]).toFixed(0)).join(', '));
check('the panel shows the race position', race.label === 'POSITION' && /^[1-4]\/4$/.test(race.pos), race.pos);
await page.screenshot({ path: `${out}/6-race.png` });
await waitSimUntil(() => window.__cruise.events.run?.next >= 1, 40);
await autopilotOff();
await waitSim(0.3);
await page.keyboard.press('KeyR');
await waitSim(0.3);
const rs = await G(() => {
  const g = window.__cruise, r = g.events.run, gt = r.gates[r.next - 1], p = g.vehicle.position;
  return { d: Math.hypot(p.x - gt.x, p.z - gt.z), next: r.next, prog: r.follower.prog, s: gt.s };
});
check('R puts the car back at the last checkpoint', rs.d < 30 && rs.prog < rs.s && rs.next >= 1, `${rs.d.toFixed(1)} m from it`);
await autopilot(0.95);
const fin2 = await waitSimUntil(() => !!document.querySelector('#dialog.show #btn-result-continue'), 150);
await autopilotOff();
const res2 = await G(() => ({ r: window.__cruise.events.lastResult, p: window.__cruise.events.progress.get('downtown-dash'), agents: window.__cruise.traffic.agents.filter((a) => !a.isPlayer && !a.isPed).length, bodies: window.__cruise.physics.world.bodies.len() }));
check('the race ends with a placing and a prize', fin2 && /PLACE/.test(res2.r?.title) && res2.p?.position >= 1 && res2.r.reward - res2.r.bonus === [1800, 1250, 900, 250][res2.p.position - 1], `${res2.r?.title} $${res2.r?.reward}`);
check('... a first podium pays its prize again as a one-off bonus (4th: none)', res2.r.bonus === (res2.p.position <= 3 ? [1800, 1250, 900][res2.p.position - 1] : 0) && (res2.r.bonus === 0 || res2.r.lines.some((l) => /First medal bonus/.test(l))), `bonus $${res2.r?.bonus}`);
check('the rivals are removed after the race (bodies and traffic agents)', res2.agents === 0 && res2.bodies <= bodies0, `bodies ${bodies0} -> ${res2.bodies}`);
await G(() => document.querySelector('#btn-result-continue').click());
await page.waitForTimeout(300);

// ---- Drift: real handbrake slide, then abandon from the pause menu ----
await toMarker('ironworks-drift');
await waitSim(0.4);
await pressF();
const driftCard = await G(() => document.body.innerText.includes('Front-wheel drive: slides score x2.2'));
check('the drift event card names the front-drive bonus', driftCard);
await G(() => document.querySelector('#btn-event-start').click());
await waitSimUntil(() => window.__cruise.events.run?.phase === 'running', 5);
const fwd = await G(() => ({ drive: window.__cruise.events.run.drive, hud: document.querySelector('#event').innerText.includes('Drive bonus') }));
check('the front-drive Starter scores drift x2.2 and the HUD shows it', fwd.drive === 2.2 && fwd.hud, JSON.stringify(fwd));
await page.keyboard.down('KeyW');
await waitSim(2.5);
await page.keyboard.down('KeyA');
await page.keyboard.down('Space');
await waitSim(0.35);
await page.keyboard.up('Space');
await waitSim(1.6);
await page.keyboard.up('KeyA');
await page.keyboard.up('KeyW');
await waitSim(1.6);
const drift = await G(() => ({ score: window.__cruise.events.run?.score, chain: window.__cruise.events.run?.chain }));
check('a real handbrake slide scores drift points', drift.score + drift.chain > 0, JSON.stringify(drift));
await page.keyboard.press('Escape');
await waitFor(() => document.querySelector('#pause.show'));
const btns = await G(() => ({ quit: !document.querySelector('#btn-event-quit').hidden, restart: !document.querySelector('#btn-event-restart').hidden }));
check('the pause menu offers restart / abandon during an event', btns.quit && btns.restart);
await G(() => document.querySelector('#btn-event-quit').click());
await page.waitForTimeout(300);
const ab = await G(() => ({ run: !!window.__cruise.events.run, markers: [...window.__cruise.events.visuals.markers.values()].filter((m) => m.visible).length, paused: window.__cruise.paused, panel: document.querySelector('#event').classList.contains('show') }));
check('abandoning ends the event and brings the markers back', !ab.run && ab.markers === 8 && !ab.paused && !ab.panel, JSON.stringify(ab));

// ---- Delivery: GPS to the drop-off, cargo, pay ----
await toMarker('harbor-courier');
await waitSim(0.4);
await pressF();
await G(() => document.querySelector('#btn-event-start').click());
await waitSim(0.3);
const job = await G(() => { const r = window.__cruise.events.run; return { dest: r?.dest?.name, nav: window.__cruise.nav.dest?.name, limit: r?.timeLimit }; });
check('a delivery job sets the GPS to the drop-off with a time limit', job.dest && job.nav === job.dest && job.limit > 30, JSON.stringify(job));
await G(() => { const g = window.__cruise, d = g.events.run.dest; g.vehicle.reset(new g.vehicle.position.constructor(d.x, 1, d.z), d.yaw); });
const fin3 = await waitSimUntil(() => !!document.querySelector('#dialog.show #btn-result-continue'), 6);
const res3 = await G(() => ({ r: window.__cruise.events.lastResult, n: window.__cruise.events.progress.deliveries, nav: !!window.__cruise.nav.dest }));
check('stopping at the drop-off delivers and pays', fin3 && res3.r?.title === 'DELIVERED' && res3.r.reward > 250 && res3.n === 1 && !res3.nav, `$${res3.r?.reward}`);
await G(() => document.querySelector('#btn-result-continue').click());
await page.waitForTimeout(300);

// ---- Near-miss challenge (near misses come through the skill system's trick events) ----
await toMarker('rush-hour');
await waitSim(0.4);
await pressF();
await G(() => document.querySelector('#btn-event-start').click());
await waitSimUntil(() => window.__cruise.events.run?.phase === 'running', 5);
for (let i = 0; i < 6; i++) { await G(() => window.__cruise.skills.trick('near', 20)); await waitSim(0.2); }
const fin4 = await waitSimUntil(() => !!document.querySelector('#dialog.show #btn-result-continue'), 3);
const res4 = await G(() => window.__cruise.events.lastResult);
check('six near misses complete the challenge with a medal', fin4 && res4?.title === 'GOLD MEDAL' && res4.reward === 1400 && res4.bonus === 700, `${res4?.title} $${res4?.reward}`);
await G(() => document.querySelector('#btn-result-continue').click());
await page.waitForTimeout(300);

// ---- Speed trap on the highway ----
await toMarker('coast-speedtrap');
await waitSim(0.4);
await pressF();
await G(() => document.querySelector('#btn-event-start').click());
await waitSimUntil(() => window.__cruise.events.run?.phase === 'running', 5);
await autopilot(1);
await waitSimUntil(() => window.__cruise.events.run?.speeds.length >= 1, 40);
await page.screenshot({ path: `${out}/7-speedtrap.png` });
const fin5 = await waitSimUntil(() => !!document.querySelector('#dialog.show #btn-result-continue'), 70);
await autopilotOff();
const res5 = await G(() => ({ r: window.__cruise.events.lastResult, p: window.__cruise.events.progress.get('coast-speedtrap') }));
check('the speed trap adds up three camera speeds', fin5 && res5.p?.best > 150 && /\+.*\+/.test(res5.r.lines[0]), res5.r?.lines?.[0]);
await G(() => document.querySelector('#btn-result-continue').click());

// ---- Saved progress survives a reload ----
await page.reload();
await page.waitForSelector('#btn-start:not([disabled])', { timeout: 150000 });
const saved = await G(() => ({ tokens: window.__cruise.events.progress.tokens.size, sprint: window.__cruise.events.progress.get('neon-sprint')?.best, money: window.__cruise.wallet.money }));
check('progress and money are saved', saved.tokens === 1 && saved.sprint > 0 && saved.money > 1000, JSON.stringify(saved));

check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll events checks passed');
process.exit(failures ? 1 : 0);
