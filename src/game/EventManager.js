import * as THREE from 'three';
import { Track } from './Track.js';
import { RaceDriver } from './RaceDriver.js';
import { EVENTS, DROPOFFS, medalFor, tokenSpots } from './Events.js';
import { Progress } from './Progress.js';
import { EventVisuals, rewardText } from './EventVisuals.js';
import { EventHUD, fmtTime, fmtMoney } from '../ui/EventHUD.js';
import { Vehicle } from '../vehicle/Vehicle.js';
import { CarVisual } from '../vehicle/CarVisual.js';
import { CARS, restHeight } from '../vehicle/Cars.js';
import { carStats } from '../vehicle/ratings.js';
import { TOKEN_CASH, TOKEN_SET_BONUS, firstMedalBonus, tierReward, driftFactor } from './Economy.js';

const MARKER_R = 7; // m: drive into the ring to get the prompt
const START_SPEED = 6; // m/s: slow enough to start an event
const COUNTDOWN = 3; // s
const TOKEN_R = 3.6;
const GATE = [12.5, 4.6]; // city roads: the line keeps right, so the road runs from 12 m left of it to 4 m right
const RIVALS = [
  { name: 'Vex', color: '#e8322e' },
  { name: 'Juno', color: '#2f6df6' },
  { name: 'Rook', color: '#f2b707' },
];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;
const MEDAL_NAME = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

/**
 * Runs the activities: event markers and their prompts, the start (grid, countdown), checkpoints and
 * laps, AI racers, scoring for each kind of event, results, rewards (paid into the wallet) and saved
 * progress; plus the collectible tokens. Timing uses simulated time (the physics clock), so a slow frame
 * rate never changes a result.
 */
export class EventManager {
  constructor(game) {
    this.g = game;
    this.progress = new Progress();
    this.tokens = tokenSpots();
    this.visuals = new EventVisuals(game.scene, EVENTS, this.tokens);
    this.visuals.setCollected(this.progress.tokens);
    this.hud = new EventHUD(game.ui);
    this.run = null;
    this.trackCache = new Map();
    this.places = EVENTS.map((e) => ({ id: `ev-${e.id}`, eventId: e.id, kind: e.type, name: e.name, x: e.marker.x, z: e.marker.z, color: e.color, letter: e.letter }));
    this.ctx = { agents: null, place: (veh, pos, yaw) => this.placeIfClear(veh, pos, yaw) };
    this.lastDrop = -1;
  }

  get active() {
    return !!this.run;
  }

  /** Player controls held during the start countdown. */
  get locked() {
    return this.run?.phase === 'countdown';
  }

  trackFor(e) {
    if (!this.trackCache.has(e.id)) this.trackCache.set(e.id, new Track(e.course.corners, e.course));
    return this.trackCache.get(e.id);
  }

  /** Medal times for timed courses, from the track's ideal time (capped at 46 m/s, so any car can try). */
  medals(e) {
    if (e.medals) return e.medals;
    if (!e.course) return null;
    if (!e._medals) {
      const T = this.trackFor(e);
      const ideal = T.idealTime(1, 3.6, 46) * (e.laps || 1);
      const r = (x) => Math.round(x * 2) / 2;
      e._medals = { gold: r(ideal * 1.12), silver: r(ideal * 1.3), bronze: r(ideal * 1.55) };
    }
    return e._medals;
  }

  speedText(kmh) {
    return this.g.settings.get('units') === 'mph' ? `${Math.round(kmh / 1.609)} mph` : `${Math.round(kmh)} km/h`;
  }

  // ------------------------------------------------------------------ markers and prompts
  zoneAt(x, z) {
    if (this.run) return null;
    for (const e of EVENTS) if ((x - e.marker.x) ** 2 + (z - e.marker.z) ** 2 < MARKER_R * MARKER_R) return { kind: 'event', event: e };
    return null;
  }

  promptText(zone, speed) {
    const e = zone.event;
    if (speed > START_SPEED) return { text: `${e.name} · slow down to start`, showKey: false };
    return { text: `${e.kindLabel}: ${e.name} · ${rewardText(e)}`, showKey: true };
  }

  /** The interact key in a marker: show the event card. */
  offer(e) {
    const g = this.g;
    if (Math.abs(g.vehicle.forwardSpeed) > START_SPEED) { g.hud.showToast('Slow down to start the event'); return; }
    const lines = [e.blurb, this.goalText(e), this.bestText(e), this.bonusText(e)].filter(Boolean);
    g.menu.showDialog({
      title: e.name.toUpperCase(),
      text: lines.join('\n'),
      items: [
        { id: 'btn-event-start', label: 'Start', sub: `· ${e.kindLabel}`, primary: true, fn: () => { g.menu.close(); this.start(e); } },
        { id: 'btn-event-cancel', label: 'Not now', fn: () => g.menu.close() },
      ],
    });
  }

  /** Event-card note on the drivetrain drift bonus for the current car. */
  driveNote() {
    const c = this.g.vehicle?.cfg, f = driftFactor(c);
    return f > 1 ? ` · ${c.drive === 'FWD' ? 'Front' : 'All'}-wheel drive: slides score x${f}` : '';
  }

  goalText(e) {
    const m = this.medals(e);
    const r = e.rewards;
    switch (e.type) {
      case 'race': return `${e.laps} lap${e.laps > 1 ? 's' : ''} · ${e.opponents} rivals · prizes ${r.slice(0, 3).map(fmtMoney).join(' / ')}`;
      case 'checkpoint': case 'trial': return `Gold ${fmtTime(m.gold)} (${fmtMoney(r.gold)}) · Silver ${fmtTime(m.silver)} · Bronze ${fmtTime(m.bronze)}`;
      case 'speed': return `Gold ${this.speedText(m.gold)} total (${fmtMoney(r.gold)}) · Silver ${this.speedText(m.silver)} · Bronze ${this.speedText(m.bronze)}`;
      case 'drift': return `Gold ${m.gold.toLocaleString('en-US')} pts (${fmtMoney(r.gold)}) · Silver ${m.silver.toLocaleString('en-US')} · Bronze ${m.bronze.toLocaleString('en-US')}${this.driveNote()}`;
      case 'dodge': return `${e.target} near misses in ${e.timeLimit} s · Gold under ${m.gold} s (${fmtMoney(r.gold)})`;
      case 'delivery': return 'Pay depends on the distance, the cargo condition and the time left.';
      default: return '';
    }
  }

  /** What a better medal than ever before would add on top of the prize (first gold pays double). */
  bonusText(e) {
    if (e.type === 'delivery') return '';
    const before = this.progress.get(e.id)?.medal;
    if (before === 'gold') return '';
    const gold = firstMedalBonus(e, before, 'gold');
    return before
      ? `Upgrade to gold for a one-off bonus of ${fmtMoney(gold)} on top of the prize`
      : `Your first medal here pays double (up to ${fmtMoney(gold + tierReward(e, 'gold'))})`;
  }

  bestText(e) {
    const p = this.progress.get(e.id);
    if (e.type === 'delivery') return this.progress.deliveries ? `Deliveries made: ${this.progress.deliveries}` : 'No deliveries yet';
    if (!p) return 'Not completed yet';
    const medal = p.medal ? ` · ${MEDAL_NAME[p.medal]} medal` : '';
    switch (e.type) {
      case 'race': return `Best: ${ordinal(p.position)} place · ${fmtTime(p.best)}`;
      case 'speed': return `Best: ${this.speedText(p.best)}${medal}`;
      case 'drift': return `Best: ${Math.round(p.best).toLocaleString('en-US')} pts${medal}`;
      default: return `Best: ${fmtTime(p.best)}${medal}`;
    }
  }

  // ------------------------------------------------------------------ start / stop
  start(e) {
    const g = this.g;
    this.abandon(true);
    g.nav.clear();
    if (g.traffic.pursuit.active) g.traffic.endPursuit('escaped');
    g.traffic.suspendLaw = true;
    g.interactions.cancel?.();
    const r = (this.run = { ev: e, type: e.type, phase: 'countdown', count: COUNTDOWN, t: 0, racers: [], gates: [], next: 0, score: 0, speeds: [], warn: '' });
    if (e.course) this.setupCourse(r);
    if (e.type === 'drift') Object.assign(r, { chain: 0, chainT: 0, mult: 1, idle: 0, drive: driftFactor(this.g.vehicle.cfg) });
    if (e.type === 'dodge') r.count2 = 0;
    if (e.type === 'delivery') this.setupDelivery(r);
    this.visuals.setMarkersVisible(false);
    this.hud.banner(e.name.toUpperCase(), e.kindLabel, e.color);
    g.audio.uiSound('ok');
  }

  setupCourse(r) {
    const g = this.g, e = r.ev;
    const T = (r.track = this.trackFor(e));
    r.laps = T.closed ? e.laps || 1 : 1;
    [r.gateL, r.gateR] = e.course.gate || GATE;
    if (e.type === 'speed') {
      r.gates = e.cameras.map((f, n) => {
        const s = T.length * f, p = T.pointAt(Math.min(s, T.length - 0.1));
        return { s, x: p.x, z: p.z, hx: p.hx, hz: p.hz, kind: 'camera', n };
      });
    } else {
      const cps = T.checkpoints(T.closed ? 175 : 150, 3);
      for (let lap = 0; lap < r.laps; lap++) {
        cps.forEach((c, k) => {
          const last = k === cps.length - 1;
          r.gates.push({ s: lap * T.length + c.s, x: c.x, z: c.z, hx: c.hx, hz: c.hz, kind: last && lap === r.laps - 1 ? 'finish' : 'cp', lapEnd: last, lap });
        });
      }
    }
    r.ideal = T.idealTime(e.pace || 1, 3.6, 46) * r.laps;
    r.timeLimit = e.timeLimit || r.ideal * 2.4 + 45;
    // Grid: behind the line on a closed track, at the start of an open one.
    const slots = e.type === 'race' ? e.opponents + 1 : 1;
    const playerSlot = e.type === 'race' ? Math.min(2, slots - 1) : 0;
    const wide = (e.course.laneLeft || 2.5) > 3;
    const slotS = (k) => (T.closed ? -9 - k * 8 : 5 + (slots - 1 - k) * 8);
    const slotLat = (k) => (slots === 1 ? 0 : (k % 2 ? -1 : 1) * (wide ? 2 : 1.2));
    const v = g.vehicle;
    this.placeOnTrack(v, T, slotS(playerSlot), slotLat(playerSlot));
    v.nitro.refill();
    g.cameraRig.initialized = false;
    g.accumulator = 0;
    const p0 = T.pointAt(slotS(0));
    g.traffic.clearArea({ x: p0.x, z: p0.z }, 70);
    r.follower = { idx: -1, prog: slotS(playerSlot), lat: 0, dist: 0 };
    this.followPlayer(r, true);
    r.maxProg = r.follower.prog;
    r.lapStart = 0;
    if (e.type === 'race') this.spawnRacers(r, slots, playerSlot, slotS, slotLat);
  }

  placeOnTrack(veh, T, s, lat) {
    const p = T.pointAt(s);
    const yaw = Math.atan2(-p.hx, -p.hz);
    veh.reset(new THREE.Vector3(p.x - p.hz * lat, restHeight(veh.cfg) + 0.08, p.z + p.hx * lat), yaw);
  }

  placeIfClear(veh, pos, yaw) {
    pos.y = restHeight(veh.cfg) + 0.1;
    if (!this.g.isClear(veh.cfg, pos, yaw, veh.body)) return false;
    veh.reset(pos, yaw);
    return true;
  }

  /** AI rivals in cars close to the player's car (by measured top speed), on the grid around the player. */
  spawnRacers(r, slots, playerSlot, slotS, slotLat) {
    const g = this.g, e = r.ev, T = r.track;
    const mine = carStats(g.vehicle.cfg.id)?.topSpeed ?? 200;
    const pool = CARS.filter((c) => c.id !== g.vehicle.cfg.id)
      .sort((a, b) => Math.abs((carStats(a.id)?.topSpeed ?? 200) - mine) - Math.abs((carStats(b.id)?.topSpeed ?? 200) - mine))
      .slice(0, e.opponents);
    pool.forEach((cfg, i) => {
      const k = i < playerSlot ? i : i + 1;
      const veh = new Vehicle(g.physics, cfg, new THREE.Vector3(0, -50, 0), 0, { liteDamage: true, showDamage: true });
      veh.assists.autoReverse = false;
      veh.assists.steering = false;
      this.placeOnTrack(veh, T, slotS(k), slotLat(k));
      // A faster car than the player's is held to the player's top speed and acceleration, so the race
      // is about driving, not about which car is quicker.
      const theirs = carStats(cfg.id) || {}, me = carStats(g.vehicle.cfg.id) || {};
      const d = new RaceDriver(veh, T, {
        pace: e.pace * [1, 0.975, 0.95][i % 3],
        offset: clamp(slotLat(k), -T.laneLeft, T.laneRight),
        vmax: me.topSpeed ? (me.topSpeed / 3.6) * 0.98 : Infinity,
        throttleCap: me.zeroTo100 && theirs.zeroTo100 ? clamp(theirs.zeroTo100 / me.zeroTo100 + 0.1, 0.45, 1) : 1,
      });
      d.track_(veh.position);
      if (T.closed && d.s > T.length / 2) d.lap = -1;
      const visual = new CarVisual(veh, RIVALS[i % 3].color, null, { detail: 0.6 }); // up to three rivals on screen: a lighter mesh
      veh.damage.onImpact((ev) => g.spawnParts(visual, veh, ev));
      g.scene.add(visual.group);
      const agent = { vehicle: veh, halfLength: cfg.chassisHalfExtents[2], halfWidth: cfg.chassisHalfExtents[0], isPlayer: false, vel: null, lite: false };
      g.traffic.agents.push(agent);
      r.racers.push({ d, veh, visual, agent, name: RIVALS[i % 3].name, finished: false, time: null });
    });
  }

  setupDelivery(r) {
    const g = this.g, e = r.ev, from = e.marker;
    const options = DROPOFFS.map((d, i) => ({ d, i })).filter(({ d, i }) => Math.hypot(d.x - from.x, d.z - from.z) > 450 && i !== this.lastDrop);
    const pick = options[Math.floor(Math.random() * options.length)];
    this.lastDrop = pick.i;
    const dest = (r.dest = { ...pick.d });
    const p = g.vehicle.position;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(g.vehicle.quaternion);
    const route = g.roadGraph.route({ x: p.x, z: p.z }, dest, { x: f.x, z: f.z });
    r.routeLen = route?.length || Math.hypot(dest.x - p.x, dest.z - p.z) * 1.4;
    r.timeLimit = Math.round(r.routeLen / 11 + 25);
    r.cargo = 100;
    r.phase = 'running';
    g.nav.setDestination({ x: dest.x, z: dest.z, name: dest.name, color: e.color });
  }

  /** Stop the run without a result (pause menu, changing car, leaving for the test area...). */
  abandon(silent = false) {
    if (!this.run) return;
    const wasDelivery = this.run.type === 'delivery';
    this.cleanup();
    if (wasDelivery) this.g.nav.clear();
    if (!silent) this.g.hud.showToast('Event abandoned');
  }

  restart() {
    const e = this.run?.ev;
    if (!e) return;
    this.abandon(true);
    this.start(e);
  }

  cleanup() {
    const g = this.g, r = this.run;
    if (!r) return;
    for (const rc of r.racers) {
      g.physics.removeBody(rc.veh.body);
      g.scene.remove(rc.visual.group);
      rc.visual.dispose();
      const i = g.traffic.agents.indexOf(rc.agent);
      if (i >= 0) g.traffic.agents.splice(i, 1);
    }
    r.racers.length = 0;
    this.visuals.hideGates();
    this.visuals.showDrop(null);
    this.visuals.setMarkersVisible(true);
    this.hud.clear();
    g.traffic.suspendLaw = false;
    this.run = null;
  }

  // ------------------------------------------------------------------ simulation
  preStep(dt) {
    const r = this.run;
    if (!r || !r.racers.length) return;
    this.ctx.agents = this.g.traffic.agents;
    for (const rc of r.racers) {
      rc.d.update(dt, this.ctx);
      rc.veh.step(dt);
    }
  }

  postStep() {
    const r = this.run;
    if (!r) return;
    for (const rc of r.racers) rc.veh.postStep();
  }

  /** Per frame, after the physics steps. simDt: simulated time this frame. */
  update(dt, simDt) {
    this.visuals.update(dt);
    this.hud.update(dt);
    this.checkTokens();
    const r = this.run;
    if (!r) return;
    if (r.phase === 'countdown') {
      r.count -= simDt;
      if (r.count <= 0) {
        r.phase = 'running';
        r.t = 0;
        for (const rc of r.racers) rc.d.locked = false;
        this.hud.countdown('GO');
        r.goTimer = 0.9;
        this.g.audio.uiSound('ok');
      } else this.hud.countdown(Math.ceil(r.count));
    } else if (r.phase === 'running') {
      r.t += simDt;
      if (r.goTimer > 0 && (r.goTimer -= dt) <= 0) this.hud.countdown(null);
      if (simDt > 0) this.tick(r, simDt);
    }
    if (this.run === r) {
      this.updateGates(r);
      this.hud.set(this.panel(r));
    }
  }

  tick(r, dt) {
    const g = this.g, v = g.vehicle;
    if (r.track) {
      const prev = this.followPlayer(r);
      const f = r.follower;
      r.maxProg = Math.max(r.maxProg, f.prog);
      r.warn = f.dist > 30 ? 'Off course · press R' : f.prog < r.maxProg - 25 ? 'Wrong way' : '';
      const gate = r.gates[r.next];
      if (gate && prev < gate.s && f.prog >= gate.s && f.prog - prev < 45 && f.lat > -r.gateL - 1 && f.lat < r.gateR + 1) {
        this.passGate(r, gate);
        if (this.run !== r) return;
      }
      if (r.racers.length) this.tickRacers(r);
      if (r.t > r.timeLimit) return r.type === 'speed' ? this.finish(r) : this.fail(r, 'Out of time');
      return;
    }
    if (r.type === 'drift') return this.tickDrift(r, dt);
    if (r.type === 'dodge') {
      if (r.t > r.ev.timeLimit) this.fail(r, `Time up · ${r.count2} of ${r.ev.target} near misses`);
      return;
    }
    if (r.type === 'delivery') {
      const p = v.position;
      r.dist = Math.hypot(p.x - r.dest.x, p.z - r.dest.z);
      if (r.dist < 10 && Math.abs(v.forwardSpeed) < 3) return this.finish(r);
      if (r.t > r.timeLimit) this.fail(r, 'Too late: the parcel was not delivered in time');
    }
  }

  /**
   * Follow the player along the track: progress = distance since the start, continuous across laps.
   * Searches near the last position (never jumps to another part of the track that passes close by)
   * unless the car is far off the course.
   */
  followPlayer(r, init = false) {
    const T = r.track, f = r.follower, p = this.g.vehicle.position;
    const prev = f.prog;
    let pr = T.project(p.x, p.z, init ? -1 : f.idx, 30);
    if (!init && pr.dist > 25) {
      const gl = T.project(p.x, p.z);
      if (gl.dist < pr.dist - 5) pr = gl;
    }
    f.prog = T.closed ? pr.s + T.length * Math.round((prev - pr.s) / T.length) : pr.s;
    f.idx = pr.i;
    f.lat = pr.lat;
    f.dist = pr.dist;
    return prev;
  }

  passGate(r, gate) {
    const g = this.g, e = r.ev;
    r.next++;
    g.audio.uiSound('ok');
    if (gate.kind === 'camera') {
      const kmh = Math.round(Math.abs(g.vehicle.kmh));
      r.speeds.push(kmh);
      r.score += kmh;
      this.hud.banner(this.speedText(kmh).toUpperCase(), `Camera ${r.speeds.length}/${r.gates.length}`, e.color);
      if (r.next >= r.gates.length) this.finish(r);
      return;
    }
    if (r.next >= r.gates.length) { this.finish(r); return; }
    if (gate.lapEnd) {
      this.hud.banner(`LAP ${gate.lap + 2}/${r.laps}`, `Lap ${fmtTime(r.t - r.lapStart)}`, e.color);
      r.lapStart = r.t;
    } else this.hud.banner('CHECKPOINT', `${r.next}/${r.gates.length} · ${fmtTime(r.t)}`, e.color);
  }

  tickRacers(r) {
    const L = r.track.length, me = r.follower.prog;
    for (const rc of r.racers) {
      const d = rc.d;
      if (!rc.finished && d.progress >= r.laps * L) {
        rc.finished = true;
        rc.time = r.t;
        d.pace *= 0.6; // cool-down: keeps driving, gently
      }
      // Mild catch-up: rivals far ahead ease off a little; rivals behind push a little (never past grip).
      if (!rc.finished) d.band = clamp(1 - (d.progress - me) / 900, 0.9, 1.04);
    }
  }

  racePosition(r) {
    const me = Math.min(r.follower.prog, (r.gates[r.next]?.s ?? Infinity) + 2);
    let pos = 1;
    for (const rc of r.racers) if (rc.finished || rc.d.progress > me) pos++;
    return pos;
  }

  tickDrift(r, dt) {
    const g = this.g, v = g.vehicle, e = r.ev, z = e.zone;
    const p = v.position;
    const inZone = p.x > z.x0 && p.x < z.x1 && p.z > z.z0 && p.z < z.z1;
    const speed = v.forwardSpeed, slip = Math.abs(v.bodySlipAngle || 0);
    let down = 0;
    for (const w of v.wheels) if (w.contact) down++;
    const sliding = inZone && speed > 6 && slip > 0.18 && slip < 1.6 && down >= 3;
    if (sliding) {
      r.chainT += dt;
      r.idle = 0;
      r.chain += dt * speed * Math.min(1, (slip - 0.1) / 0.45) * 9 * (r.drive ?? 1);
      r.mult = Math.min(3, 1 + Math.floor(r.chainT / 2) * 0.5);
    } else if (r.chain > 0) {
      r.idle += dt;
      if (!inZone) this.loseDrift(r, 'Out of the Ironworks');
      else if (r.idle > 1.1) this.bankDrift(r);
    }
    r.warn = inZone ? '' : 'Back to the Ironworks streets';
    if (r.t >= e.duration) {
      if (r.chain > 0) this.bankDrift(r);
      this.finish(r);
    }
  }

  bankDrift(r) {
    const pts = Math.round(r.chain * r.mult);
    r.score += pts;
    if (pts >= 50) this.hud.banner(`+${pts.toLocaleString('en-US')}`, r.mult > 1 ? `Drift x${r.mult}` : 'Drift', r.ev.color);
    r.chain = r.chainT = r.idle = 0;
    r.mult = 1;
  }

  loseDrift(r, why) {
    if (r.chain > 30) this.hud.banner('SLIDE LOST', why, '#ff5a5a');
    r.chain = r.chainT = r.idle = 0;
    r.mult = 1;
  }

  /** A crash the player felt: loses a drift in progress; damages delivery cargo. */
  onImpact(ev) {
    const r = this.run;
    if (!r || r.phase !== 'running' || ev.kind === 'ground') return;
    if (r.type === 'drift' && ev.dv > 3 && r.chain > 0) this.loseDrift(r, 'Crash');
    if (r.type === 'delivery' && ev.dv > 2.5) {
      const before = r.cargo;
      r.cargo = Math.max(0, r.cargo - (ev.dv - 2.5) * 4);
      if (before - r.cargo >= 3) this.g.hud.showToast(`Cargo damaged: ${Math.round(r.cargo)}%`);
    }
  }

  /** Skill tricks from the combo system: near misses count for the dodge challenge. */
  onTrick(kind) {
    const r = this.run;
    if (!r || r.type !== 'dodge' || r.phase !== 'running' || kind !== 'near') return;
    r.count2++;
    this.hud.banner(`NEAR MISS ${r.count2}/${r.ev.target}`, fmtTime(r.t), r.ev.color);
    if (r.count2 >= r.ev.target) this.finish(r);
  }

  // ------------------------------------------------------------------ results
  finish(r) {
    const g = this.g, e = r.ev;
    let title, lines = [], reward = 0, rec;
    const m = this.medals(e);
    switch (r.type) {
      case 'race': {
        const pos = 1 + r.racers.filter((rc) => rc.finished).length;
        reward = e.rewards[pos - 1] || 0;
        title = `${ordinal(pos).toUpperCase()} PLACE`;
        const order = [...r.racers.map((rc) => ({ name: rc.name, done: rc.finished, time: rc.time, prog: rc.d.progress })), { name: 'You', done: true, time: r.t, prog: Infinity }]
          .sort((a, b) => (a.done && b.done ? a.time - b.time : a.done ? -1 : b.done ? 1 : b.prog - a.prog));
        lines.push(`Time ${fmtTime(r.t)}`, order.map((o, i) => `${i + 1}. ${o.name}${o.done && o.time !== null ? ` ${fmtTime(o.time)}` : ''}`).join('   '));
        rec = { value: r.t, lowerIsBetter: true, medal: ['gold', 'silver', 'bronze'][pos - 1] || null, position: pos };
        break;
      }
      case 'checkpoint': case 'trial': case 'dodge': {
        const medal = medalFor(r.t, m, true);
        reward = (medal && e.rewards[medal]) || e.rewards.finish || 0;
        title = medal ? `${MEDAL_NAME[medal].toUpperCase()} MEDAL` : 'FINISHED';
        lines.push(`Time ${fmtTime(r.t)}`);
        rec = { value: r.t, lowerIsBetter: true, medal };
        break;
      }
      case 'speed': {
        const medal = r.speeds.length === r.gates.length ? medalFor(r.score, m, false) : null;
        reward = r.speeds.length ? (medal && e.rewards[medal]) || e.rewards.finish : 0;
        title = medal ? `${MEDAL_NAME[medal].toUpperCase()} MEDAL` : r.speeds.length === r.gates.length ? 'FINISHED' : 'TIME UP';
        lines.push(`Total ${this.speedText(r.score)}  (${r.speeds.map((s) => this.speedText(s)).join(' + ') || 'no cameras'})`);
        rec = { value: r.score, lowerIsBetter: false, medal };
        break;
      }
      case 'drift': {
        const medal = medalFor(r.score, m, false);
        reward = (medal && e.rewards[medal]) || (r.score > 0 ? e.rewards.finish : 0);
        title = medal ? `${MEDAL_NAME[medal].toUpperCase()} MEDAL` : 'TIME UP';
        lines.push(`Score ${Math.round(r.score).toLocaleString('en-US')} pts${r.drive > 1 ? ` (${this.g.vehicle.cfg.drive} slides x${r.drive})` : ''}`);
        rec = { value: r.score, lowerIsBetter: false, medal };
        break;
      }
      case 'delivery': {
        const R = e.rewards;
        const left = Math.max(0, r.timeLimit - r.t);
        const base = R.base + R.perMetre * r.routeLen;
        reward = Math.round((base * Math.max(0.2, r.cargo / 100) + R.timeBonus * (left / r.timeLimit)) / 10) * 10;
        title = 'DELIVERED';
        lines.push(`${r.dest.name} · ${fmtTime(r.t)} · cargo ${Math.round(r.cargo)}% · ${fmtTime(left)} to spare`);
        rec = { value: reward, lowerIsBetter: false };
        this.progress.addDelivery();
        g.nav.clear();
        break;
      }
    }
    const before = this.progress.get(e.id)?.medal;
    const bonus = firstMedalBonus(e, before, rec.medal);
    const res = this.progress.record(e.id, rec);
    if (res.newBest && r.type !== 'delivery') lines.push('New personal best!');
    if (reward > 0) {
      g.wallet.add(reward, 'event');
      lines.push(`Reward +${fmtMoney(reward)}`);
    }
    if (bonus > 0) {
      g.wallet.add(bonus, 'event');
      lines.push(`${before ? 'Better medal' : 'First medal'} bonus +${fmtMoney(bonus)}`);
    }
    reward += bonus;
    this.cleanup();
    this.hud.banner(title, e.name, e.color);
    g.audio.uiSound('ok');
    this.lastResult = { id: e.id, title, reward, bonus, lines };
    this.showResult(e, title, lines);
  }

  fail(r, why) {
    const e = r.ev;
    const wasDelivery = r.type === 'delivery';
    this.cleanup();
    if (wasDelivery) this.g.nav.clear();
    this.lastResult = { id: e.id, title: 'EVENT FAILED', reward: 0, lines: [why] };
    this.showResult(e, 'EVENT FAILED', [why]);
  }

  showResult(e, title, lines) {
    const g = this.g;
    g.menu.showDialog({
      title,
      text: [e.name, ...lines].join('\n'),
      items: [
        { id: 'btn-result-continue', label: 'Continue', primary: true, fn: () => g.menu.close() },
        { id: 'btn-result-retry', label: 'Retry', fn: () => { g.menu.close(); this.start(e); } },
      ],
      back: false,
    });
  }

  // ------------------------------------------------------------------ player helpers
  /** R during a course event: back to the last checkpoint, on the line. Returns false if not handled. */
  resetToCheckpoint() {
    const r = this.run;
    if (!r?.track || r.phase === 'countdown') return false;
    const g = this.g, T = r.track, v = g.vehicle;
    const base = r.next > 0 ? r.gates[r.next - 1].s : r.follower.prog;
    for (const back of [3, 10, 18, 28]) {
      const s = base - back;
      const p = T.pointAt(s);
      const yaw = Math.atan2(-p.hx, -p.hz);
      const pos = new THREE.Vector3(p.x, restHeight(v.cfg) + 0.1, p.z);
      if (!g.isClear(v.cfg, pos, yaw, v.body) && back < 28) continue;
      v.reset(pos, yaw);
      r.follower.prog = s;
      r.follower.idx = -1;
      this.followPlayer(r, true);
      r.follower.prog = s;
      r.maxProg = s;
      g.cameraRig.initialized = false;
      return true;
    }
    return false;
  }

  checkTokens() {
    const g = this.g;
    if (g.inTestArea) return;
    const p = g.vehicle.position;
    for (const tk of this.tokens) {
      if ((p.x - tk.x) ** 2 + (p.z - tk.z) ** 2 > TOKEN_R * TOKEN_R || this.progress.tokens.has(tk.id)) continue;
      this.progress.addToken(tk.id);
      const n = this.progress.tokens.size;
      g.wallet.add(TOKEN_CASH, 'token');
      g.audio.uiSound('ok');
      if (n === this.tokens.length) {
        g.wallet.add(TOKEN_SET_BONUS, 'token');
        g.hud.showToast(`All ${n} neon tokens! Bonus +${fmtMoney(TOKEN_SET_BONUS)}`);
      } else g.hud.showToast(`Neon token ${n}/${this.tokens.length} · +${fmtMoney(TOKEN_CASH)}`);
    }
  }

  /** Uncollected tokens (for the minimap). */
  tokenDots() {
    return this.tokens.filter((t) => !this.progress.tokens.has(t.id));
  }

  render(alpha, dt) {
    const r = this.run;
    if (!r) return;
    for (const rc of r.racers) rc.visual.update(alpha, dt);
  }

  updateGates(r) {
    if (r.dest) this.visuals.showDrop(r.dest, r.ev.color);
    if (!r.track) return;
    for (let k = 0; k < 2; k++) {
      const gt = r.gates[r.next + k];
      this.visuals.showGate(k, gt || null, r.gateL, r.gateR, gt?.kind);
    }
  }

  /** The course ahead for the minimap: { points, dest } (null when not on a course). */
  minimapRoute() {
    const r = this.run;
    if (!r?.track) return null;
    const T = r.track, s0 = r.follower.prog;
    const end = T.closed ? r.laps * T.length : T.length;
    const pts = (this._route ||= []);
    pts.length = 0;
    for (let s = s0; s <= Math.min(end, s0 + 700); s += 10) pts.push(T.pointAt(s));
    const gt = r.gates[r.next];
    return { points: pts, dest: gt ? { x: gt.x, z: gt.z, name: 'Checkpoint' } : null };
  }

  // ------------------------------------------------------------------ HUD text
  panel(r) {
    const e = r.ev, m = this.medals(e);
    const base = { title: e.name.toUpperCase(), kind: e.kindLabel.toUpperCase(), color: e.color };
    const warn = r.warn ? [['⚠', r.warn, 'warn']] : [];
    const left = (lim) => fmtTime(Math.max(0, lim - r.t));
    switch (r.type) {
      case 'race': {
        const lap = clamp(Math.floor(Math.max(0, r.follower.prog) / r.track.length) + 1, 1, r.laps);
        return { ...base, bigLabel: 'POSITION', big: `${this.racePosition(r)}/${r.racers.length + 1}`, rows: [['Lap', `${lap}/${r.laps}`], ['Time', fmtTime(r.t)], ['Checkpoint', `${r.next}/${r.gates.length}`], ...warn] };
      }
      case 'checkpoint': case 'trial': {
        const target = ['gold', 'silver', 'bronze'].find((k) => r.t <= m[k]);
        return { ...base, bigLabel: 'TIME', big: fmtTime(r.t), rows: [['Checkpoint', `${r.next}/${r.gates.length}`], target ? [MEDAL_NAME[target], fmtTime(m[target])] : ['Medal', 'Missed'], ...warn] };
      }
      case 'speed':
        return { ...base, bigLabel: 'TOTAL', big: this.speedText(r.score), rows: [['Camera', `${r.speeds.length}/${r.gates.length}`], ['Time left', left(r.timeLimit)], ['Gold', this.speedText(m.gold)], ...warn] };
      case 'drift': {
        const target = ['bronze', 'silver', 'gold'].find((k) => r.score < m[k]);
        return { ...base, bigLabel: 'SCORE', big: Math.round(r.score).toLocaleString('en-US'), rows: [['Slide', r.chain > 0 ? `${Math.round(r.chain)} x${r.mult}` : '—'], ...(r.drive > 1 ? [['Drive bonus', `x${r.drive}`]] : []), ['Time left', left(e.duration)], target ? [MEDAL_NAME[target], m[target].toLocaleString('en-US')] : ['Medal', 'Gold!'], ...warn] };
      }
      case 'dodge':
        return { ...base, bigLabel: 'NEAR MISSES', big: `${r.count2}/${e.target}`, rows: [['Time', fmtTime(r.t)], ['Gold under', `${m.gold} s`], ['Time left', left(e.timeLimit)]] };
      case 'delivery':
        return { ...base, bigLabel: 'TIME LEFT', big: left(r.timeLimit), rows: [['Drop-off', r.dest.name], ['Distance', this.g.nav.fmt(r.dist ?? r.routeLen)], ['Cargo', `${Math.round(r.cargo)}%`, r.cargo < 60 ? 'warn' : '']] };
    }
    return null;
  }

  /** Objective card while an event runs. */
  objective() {
    const r = this.run;
    if (!r) return null;
    const e = r.ev;
    if (r.phase === 'countdown') return { title: e.kindLabel, text: e.name, sub: 'Get ready…', reward: rewardText(e) };
    switch (r.type) {
      case 'race': return { title: e.kindLabel, text: `Finish 1st · ${e.name}`, sub: 'Drive through every checkpoint gate', reward: fmtMoney(e.rewards[0]) };
      case 'checkpoint': case 'trial': return { title: e.kindLabel, text: `Beat ${fmtTime(this.medals(e).gold)} for gold`, sub: 'Drive through every checkpoint gate', reward: fmtMoney(e.rewards.gold) };
      case 'speed': return { title: e.kindLabel, text: 'Hit the cameras flat out', sub: `Green gates · ${r.gates.length - r.speeds.length} to go`, reward: fmtMoney(e.rewards.gold) };
      case 'drift': return { title: e.kindLabel, text: 'Drift for points', sub: 'Handbrake into a slide, then hold it with the throttle', reward: fmtMoney(e.rewards.gold) };
      case 'dodge': return { title: e.kindLabel, text: `Near misses ${r.count2}/${e.target}`, sub: 'Pass close to traffic at speed', reward: fmtMoney(e.rewards.gold) };
      case 'delivery': return { title: e.kindLabel, text: `Deliver to ${r.dest.name}`, sub: 'Follow the GPS · stop in the blue ring', reward: rewardText(e).replace('UP TO ', '≤ ') };
    }
    return null;
  }
}
