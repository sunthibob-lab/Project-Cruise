import * as THREE from 'three';
import { keyName } from '../core/Input.js';

const STOP_SPEED = 1.0; // m/s: the car has to be (nearly) stopped to use a service
const REFUEL_RATE = 14; // L/s
const REPAIR_TIME = 3; // s
const WASH_TIME = 4.5; // s

/**
 * What the player can do at the service places: refuel, repair, wash, park and use a garage. Shows a
 * prompt when the car is in a zone, runs the action (with progress) while the car stays stopped, and
 * cancels it if the car drives off. The actions use the game's real systems: the fuel tank, the damage
 * model's repair, the car's dirt level, saved settings for the parked car, and the garage screen.
 */
export class Interactions {
  constructor(game, services) {
    this.game = game;
    this.services = services;
    this.zone = null;
    this.job = null; // { kind, t, total, zone }
    const el = (this.el = game.ui.querySelector('#prompt'));
    this.ui = { key: el.querySelector('.pr-key'), text: el.querySelector('.pr-text'), bar: el.querySelector('.pr-bar i'), last: '' };
  }

  keyLabel() {
    const g = this.game;
    if (g.input.usingGamepad) return 'D-pad ↑';
    const code = g.input.bindings?.interact?.[0];
    return code ? keyName(code) : 'F';
  }

  /** The interact button was pressed. */
  press() {
    const z = this.zone;
    if (this.job) { this.cancel('Stopped'); return; }
    if (!z) return;
    const g = this.game, v = g.vehicle;
    const stopped = Math.abs(v.forwardSpeed) < STOP_SPEED;
    if (z.kind === 'event') { g.events.offer(z.event); this.ui.last = ''; return; }
    if (!stopped && z.kind !== 'garage') { g.hud.showToast('Stop the car first'); return; }
    switch (z.kind) {
      case 'fuel':
        if (v.fuel.missing < 0.5) return g.hud.showToast('The tank is already full');
        this.job = { kind: 'fuel', t: 0, zone: z };
        break;
      case 'repair':
        if (!this.needsRepair()) return g.hud.showToast('Your car is in perfect condition');
        this.job = { kind: 'repair', t: 0, total: REPAIR_TIME, zone: z };
        break;
      case 'wash':
        if ((v.dirt ?? 0) < 0.02) return g.hud.showToast('Your car is already clean');
        this.job = { kind: 'wash', t: 0, total: WASH_TIME, zone: z, from: v.dirt };
        break;
      case 'parking': {
        const fit = this.parkFit(z);
        if (!fit.ok) return g.hud.showToast(fit.why);
        g.parkCar(z, fit);
        break;
      }
      case 'garage':
        g.openGarageService(z.place);
        break;
    }
    g.audio.uiSound('ok');
    this.ui.last = '';
  }

  cancel(msg) {
    this.job = null;
    if (msg) this.game.hud.showToast(msg);
  }

  needsRepair() {
    const d = this.game.vehicle.damage;
    return d.failed || d.overall < 0.995 || d.engine < 0.999;
  }

  /** Is the car neatly inside a parking bay? */
  parkFit(z) {
    const v = this.game.vehicle;
    const p = v.position;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(v.quaternion);
    const n = z.place.normal;
    const align = Math.abs(f.x * n.x + f.z * n.z); // 1 = straight in (nose or tail first)
    const du = Math.abs((p.x - z.x) * z.place.tangent.x + (p.z - z.z) * z.place.tangent.z);
    const dv = Math.abs((p.x - z.x) * n.x + (p.z - z.z) * n.z);
    if (Math.abs(v.forwardSpeed) > 0.4) return { ok: false, why: 'Stop the car to park' };
    if (align < 0.96) return { ok: false, why: 'Straighten up in the bay' };
    if (du > 0.75) return { ok: false, why: 'Get closer to the middle of the bay' };
    if (dv > 1.4) return { ok: false, why: 'Pull further into the bay' };
    const score = Math.round(100 * (1 - 0.5 * (du / 0.75) - 0.3 * (1 - (align - 0.96) / 0.04)) );
    return { ok: true, score: Math.max(50, Math.min(100, score)) };
  }

  update(dt) {
    const g = this.game, v = g.vehicle;
    const p = v.position;
    const z = (this.zone = g.inTestArea ? null : this.services.zoneAt(p.x, p.z) || g.events?.zoneAt(p.x, p.z));
    let rate = 0;
    // Running job.
    if (this.job) {
      const j = this.job;
      if (z !== j.zone || Math.abs(v.forwardSpeed) > STOP_SPEED * 1.5) {
        this.cancel(j.kind === 'fuel' ? 'Refuelling stopped' : j.kind === 'repair' ? 'Repair stopped' : 'Wash stopped');
      } else if (j.kind === 'fuel') {
        v.fuel.refuel(REFUEL_RATE * dt);
        if (v.fuel.missing < 0.05) { v.fuel.refuel(); this.job = null; g.hud.showToast('Tank full'); g.audio.uiSound('ok'); }
      } else {
        j.t += dt;
        if (j.kind === 'wash') {
          rate = 1;
          v.dirt = Math.max(0, j.from * (1 - j.t / j.total));
          g.carVisual.setDirt?.(v.dirt);
        }
        if (j.t >= j.total) {
          this.job = null;
          if (j.kind === 'repair') g.repairVehicle();
          else { v.dirt = 0; g.carVisual.setDirt?.(0); g.hud.showToast('Sparkling clean'); }
          g.audio.uiSound('ok');
        }
      }
    }
    this.services.spinBrushes(dt, rate);
    this.render(z);
  }

  render(z) {
    const g = this.game, v = g.vehicle;
    let text = '', bar = -1, key = this.keyLabel(), showKey = true;
    if (this.job) {
      const j = this.job;
      showKey = false;
      if (j.kind === 'fuel') { text = `Refuelling… ${Math.floor(v.fuel.litres)} / ${v.fuel.cfg.tank} L`; bar = v.fuel.level; }
      else if (j.kind === 'repair') { text = `Repairing… ${Math.round((100 * j.t) / j.total)}%`; bar = j.t / j.total; }
      else { text = 'Washing…'; bar = j.t / j.total; }
    } else if (z) {
      const stopped = Math.abs(v.forwardSpeed) < STOP_SPEED;
      switch (z.kind) {
        case 'fuel':
          if (v.fuel.missing < 0.5) { text = 'Tank is full'; showKey = false; }
          else text = stopped ? `Refuel · ${Math.ceil(v.fuel.missing)} L to fill` : 'Stop at the pump to refuel';
          break;
        case 'repair':
          if (!this.needsRepair()) { text = 'Your car is in perfect condition'; showKey = false; }
          else text = stopped ? `Repair · condition ${Math.round(v.damage.overall * 100)}%` : 'Stop in the bay to repair';
          break;
        case 'wash':
          if ((v.dirt ?? 0) < 0.02) { text = 'Your car is clean'; showKey = false; }
          else text = stopped ? `Wash · ${Math.round(v.dirt * 100)}% dirty` : 'Stop in the tunnel to wash';
          break;
        case 'parking': {
          const parked = g.settings.get('parked');
          if (parked && parked.place === z.place.id && parked.bay === z.bay && Math.hypot(parked.x - v.position.x, parked.z - v.position.z) < 2) {
            text = `Parked in bay ${z.bay} · your car will wait here`;
            showKey = false;
          } else {
            const fit = this.parkFit(z);
            text = fit.ok ? `Park in bay ${z.bay}` : fit.why;
            showKey = fit.ok;
          }
          break;
        }
        case 'garage':
          text = `${z.place.name} · change car or travel`;
          break;
        case 'event': {
          const pt = g.events.promptText(z, Math.abs(v.forwardSpeed));
          text = pt.text;
          showKey = pt.showKey;
          break;
        }
      }
    }
    const show = !!text && !g.menu.active && !g.paused;
    this.el.classList.toggle('show', show);
    if (!show) return;
    const k = `${text}|${showKey ? key : ''}|${bar < 0 ? '' : bar.toFixed(2)}`;
    if (k === this.ui.last) return;
    this.ui.last = k;
    this.ui.text.textContent = text;
    this.ui.key.textContent = key;
    this.ui.key.hidden = !showKey;
    this.el.classList.toggle('busy', bar >= 0);
    this.ui.bar.style.transform = `scaleX(${Math.max(0, bar).toFixed(3)})`;
  }
}
