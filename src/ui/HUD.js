import { PART_GROUPS } from '../vehicle/Damage.js';
const RPM_SEGMENTS = 20;
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

/** good / moderate / severe / critical for a 0..1 health value. */
const condClass = (x) => (x >= 0.75 ? 'good' : x >= 0.5 ? 'moderate' : x >= 0.25 ? 'severe' : 'critical');

/**
 * Driving HUD: speed panel (gear, speed, fuel, segmented RPM bar), boost, objective card, mode chips,
 * money, key hints, skill popups, condition, pursuit, toasts and the telemetry overlay.
 * Everything only touches the DOM when what it shows changes.
 */
export class HUD {
  constructor(root, settings, redline = 7000) {
    this.settings = settings;
    this.root = root;
    this.buildSpeedo(redline);
    this.cameraChip = root.querySelector('#camera-chip');
    this.handlingChip = root.querySelector('#pill-handling .pill-v');
    this.absChip = root.querySelector('#chip-abs');
    this.tcsChip = root.querySelector('#chip-tcs');
    // Objective card
    const ob = root.querySelector('#objective');
    this.obj = { root: ob, title: ob.querySelector('.obj-title'), reward: ob.querySelector('.obj-reward'), text: ob.querySelector('.obj-text'), sub: ob.querySelector('.obj-sub'), key: ob.querySelector('.obj-key'), keyLabel: ob.querySelector('.obj-keylabel'), last: '' };
    this.moneyEl = root.querySelector('#money');
    this.moneyShown = null;
    // Skill popup
    const cb = root.querySelector('#combo');
    this.combo = { root: cb, mult: cb.querySelector('.cb-mult'), name: cb.querySelector('.cb-name'), cash: cb.querySelector('.cb-cash'), bar: cb.querySelector('.cb-bar i'), last: '', hold: 0 };
    this.telemetry = root.querySelector('#telemetry');
    this.toast = root.querySelector('#toast');
    this.toastTimer = 0;
    this.buildTelemetry();
    this.frame = 0;
    // Nitro meter
    const bt = root.querySelector('#boost');
    this.boost = {
      root: bt,
      fill: bt.querySelector('.boost-fill'),
      pct: bt.querySelector('.boost-pct'),
      status: bt.querySelector('.boost-status'),
      lastPct: -1,
      lastStatus: '',
    };
    // Vehicle condition
    const ce = root.querySelector('#condition');
    this.cond = {
      root: ce,
      pct: ce.querySelector('.cond-pct'),
      status: ce.querySelector('.cond-status'),
      rows: Object.fromEntries([...ce.querySelectorAll('.cond-row')].map((r) => [r.dataset.k, { root: r, bar: r.querySelector('i'), val: r.querySelector('b') }])),
      revision: -1,
    };
    // Fuel gauge
    const fe = root.querySelector('#fuel');
    this.fuelUi = { root: fe, bar: fe.querySelector('.fuel-bar i'), amt: fe.querySelector('.fuel-amt'), status: fe.querySelector('.fuel-status'), last: '', cls: '', lPerM: 0, warned: 0 };
    // Police pursuit
    this.pursuitEl = root.querySelector('#pursuit');
    this.pursuitBanner = root.querySelector('#pursuit-banner');
    this.pursuitBannerTimer = 0;
    this.pursuitUi = {
      units: this.pursuitEl.querySelector('.p-units'),
      stars: [...this.pursuitEl.querySelectorAll('.p-stars i')],
      sight: this.pursuitEl.querySelector('.p-sight'),
      esc: this.pursuitEl.querySelector('.p-bar.esc i'),
      bust: this.pursuitEl.querySelector('.p-bar.bust i'),
      on: false,
    };
  }

  /** Condition panel (looks only: damage never affects driving): overall %, body areas and wheels. */
  updateCondition(damage) {
    const c = this.cond;
    if (damage.revision === c.revision) return;
    c.revision = damage.revision;
    const overall = damage.overall;
    c.root.className = condClass(overall) + (overall >= 0.995 ? ' compact' : '');
    c.pct.textContent = `${Math.round(overall * 100)}%`;
    const off = damage.wheelsOff;
    c.status.textContent = damage.level.label + (off ? ` · ${off} wheel${off > 1 ? 's' : ''} off` : '');
    const vals = Object.fromEntries(PART_GROUPS.map(([label, names]) => [label, 1 - damage.groupDamage(names)]));
    vals.wheels = damage.wheelHealth;
    for (const [k, v] of Object.entries(vals)) {
      const r = c.rows[k];
      if (!r) continue;
      r.root.className = `cond-row ${condClass(v)}`;
      r.bar.style.transform = `scaleX(${Math.max(0, v).toFixed(3)})`;
      r.val.textContent = k === 'wheels' ? `${4 - off}/4` : Math.round(v * 100);
    }
  }

  /** Fuel panel: litres, bar, and range / warning text. Shows a toast the first time it runs low or dry. */
  updateFuel(fuel, speed, dt) {
    const f = this.fuelUi;
    if (!fuel) return;
    if (f.src !== fuel) { f.src = fuel; f.timer = 0; f.lPerM = 0; f.cls = null; f.warned = 0; } // car swapped
    // Running average of litres per metre, for an estimated range.
    if (speed > 3) f.lPerM += (fuel.rate / speed - f.lPerM) * Math.min(1, dt * 0.25);
    const cls = fuel.empty ? 'empty' : fuel.low ? 'low' : '';
    if (cls !== f.cls) {
      if (f.cls === null) f.warned = cls === 'empty' ? 2 : cls === 'low' ? 1 : 0; // no toast just for switching cars
      if (cls === 'low' && f.warned < 1) { this.showToast('Low fuel — find a gas station'); f.warned = 1; }
      if (cls === 'empty' && f.warned < 2) { this.showToast('Out of fuel — limp power only'); f.warned = 2; }
      if (!cls) f.warned = 0;
      f.root.className = cls;
      f.cls = cls;
      f.timer = 0;
    }
    if ((f.timer = (f.timer ?? 0) - dt) > 0) return;
    f.timer = 0.12;
    f.bar.style.transform = `scaleX(${fuel.level.toFixed(3)})`;
    const mph = this.settings.get('units') === 'mph';
    let status;
    if (fuel.empty) status = 'EMPTY · LIMP POWER';
    else if (fuel.level > 0.985) status = 'FULL';
    else if (f.lPerM > 1e-6) {
      const km = fuel.litres / f.lPerM / 1000;
      status = `${fuel.low ? 'LOW · ' : ''}RANGE ${Math.round(mph ? km * 0.621 : km)} ${mph ? 'MI' : 'KM'}`;
    } else status = fuel.low ? 'LOW FUEL' : `${fuel.percent}%`;
    const amt = `${Math.ceil(fuel.litres)} L`;
    const key = amt + status;
    if (key !== f.last) {
      f.amt.textContent = amt;
      f.status.textContent = status;
      f.last = key;
    }
  }

  flashCondition() {
    const el = this.cond.root;
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  }

  updateBoost(nitro) {
    const b = this.boost;
    const pct = nitro.percent;
    if (pct !== b.lastPct) {
      b.fill.style.transform = `scaleX(${nitro.tank.toFixed(3)})`;
      b.pct.textContent = `${pct}%`;
      b.lastPct = pct;
    }
    const st = nitro.status;
    let text;
    if (st === 'active') text = 'BOOSTING';
    else if (st === 'cooldown') text = `OVERHEATED ${nitro.cooldown.toFixed(1)}s`;
    else if (nitro.overheated) text = 'RECHARGING';
    else if (st === 'full') text = 'READY';
    else if (st === 'recharging') text = 'RECHARGING';
    else text = 'READY';
    if (text !== b.lastStatus) {
      b.status.textContent = text;
      b.lastStatus = text;
    }
    b.root.classList.toggle('active', st === 'active');
    b.root.classList.toggle('locked', nitro.overheated);
    b.root.classList.toggle('low', !nitro.overheated && nitro.tank < 0.25);
  }

  /** Set up the RPM bar for a car's rev range. */
  setRedline(redline, limiter = redline + 300) {
    this.maxRpm = Math.ceil((limiter + 200) / 1000) * 1000;
    this.buildSpeedo(redline);
  }

  /** Speed panel: the segmented RPM bar (green, then amber, red from the redline) and cached elements. */
  buildSpeedo(redline) {
    const MAX_RPM = (this.maxRpm ||= 8000);
    const sp = this.root.querySelector('#speedo');
    const bar = sp.querySelector('.sp-rpm');
    bar.replaceChildren();
    this.segs = [];
    for (let k = 0; k < RPM_SEGMENTS; k++) {
      const i = document.createElement('i');
      const rpm = ((k + 1) / RPM_SEGMENTS) * MAX_RPM;
      i.className = rpm > redline ? 'red' : rpm > redline - 1500 ? 'amber' : '';
      bar.appendChild(i);
      this.segs.push(i);
    }
    this.segsLit = -1;
    this.speedo = sp;
    this.speedText = sp.querySelector('.sp-speed-v');
    this.unitText = sp.querySelector('.sp-unit');
    this.gearText = sp.querySelector('.sp-gear-v');
    this.modeText = sp.querySelector('.sp-mode');
    this.rpmText = sp.querySelector('.sp-rpm-v');
    this.sigL = sp.querySelector('.sp-sig.L');
    this.sigR = sp.querySelector('.sp-sig.R');
    this.sigLast = '';
    this.lastGear = this.lastMode = this.lastRpm = this.lastSpeed = this.lastUnit = null;
    this.redline = redline;
  }

  /** Objective card: { title, text, reward, sub, key, keyLabel }; null hides it. */
  setObjective(o) {
    const ob = this.obj;
    const k = o ? `${o.title}|${o.text}|${o.reward || ''}|${o.sub || ''}|${o.key || ''}|${o.keyLabel || ''}` : '';
    if (k === ob.last) return;
    ob.last = k;
    ob.root.classList.toggle('off', !o);
    if (!o) return;
    ob.title.textContent = o.title;
    ob.text.textContent = o.text;
    ob.reward.textContent = o.reward || '';
    ob.sub.textContent = o.sub || '';
    ob.key.parentElement.hidden = !o.key;
    ob.key.textContent = o.key || '';
    ob.keyLabel.textContent = o.keyLabel || '';
  }

  /** Money display; flashes when it goes up. */
  setMoney(n) {
    if (n === this.moneyShown) return;
    const up = this.moneyShown !== null && n > this.moneyShown;
    this.moneyShown = n;
    this.moneyEl.textContent = money(n);
    if (up) {
      const w = this.moneyEl.parentElement;
      w.classList.toggle('gain', false);
      void w.offsetWidth;
      w.classList.toggle('gain', true);
    }
  }

  /** Key chips (any element with data-act) show the current key for that action. */
  setKeyHints(nameFor) {
    // Chips are small: 'L Shift' reads as 'Shift'.
    for (const k of this.root.querySelectorAll('kbd[data-act]')) k.textContent = nameFor(k.dataset.act).replace(/^[LR] (?=Shift|Ctrl|Alt)/, '');
  }

  setHandlingLabel(label) {
    if (this.handlingChip.textContent !== label) this.handlingChip.textContent = label;
  }

  /**
   * Skill popup above the speed panel, e.g. "x2 POWER SLIDE +$14" with a bar for the combo timer.
   * c: { name, mult, cash, timer (0..1) } while a combo runs, or null.
   */
  setCombo(c, dt) {
    const cb = this.combo;
    if (c) {
      cb.hold = 1.4;
      const k = `${c.name}|${c.mult}|${Math.round(c.cash)}`;
      if (k !== cb.last) {
        cb.last = k;
        cb.mult.textContent = `x${c.mult}`;
        cb.name.textContent = c.name;
        cb.cash.textContent = `+${money(c.cash)}`;
      }
      cb.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, c.timer)).toFixed(3)})`;
      if (!cb.on || cb.ended) {
        cb.on = true;
        cb.ended = false;
        cb.root.className = 'show';
      }
    } else if (cb.on) {
      cb.hold -= dt;
      if (cb.hold <= 0) { cb.on = false; cb.ended = false; cb.root.className = ''; }
    }
  }

  /** The combo ended: show it was paid (banked) or lost (crash), then fade. */
  endCombo(banked, cash) {
    const cb = this.combo;
    if (!cb.on) return;
    cb.ended = true;
    cb.root.className = `show ${banked ? 'banked' : 'lost'}`;
    cb.cash.textContent = banked ? `+${money(cash)}` : 'CRASHED';
    cb.bar.style.transform = 'scaleX(0)';
    cb.last = '';
    cb.hold = 1.4;
  }

  buildTelemetry() {
    this.wheelEls = [];
    const grid = this.telemetry.querySelector('.wheels');
    ['FL', 'FR', 'RL', 'RR'].forEach((name) => {
      const d = document.createElement('div');
      d.className = 'wheel';
      d.innerHTML = `<div class="wname">${name}</div><div class="bar"><div class="fill"></div></div><div class="wtext"></div>`;
      grid.appendChild(d);
      this.wheelEls.push({ fill: d.querySelector('.fill'), text: d.querySelector('.wtext'), root: d });
    });
    this.gDot = this.telemetry.querySelector('.gdot');
    this.telText = this.telemetry.querySelector('.ttext');
    this.telTimes = this.telemetry.querySelector('.ttimes');
  }

  /** Police pursuit panel: { active, escape (0-1), busted (0-1), cars: Set, stars (1-5), seen } */
  setPursuit(p) {
    const u = this.pursuitUi;
    if (p.active !== u.on) {
      u.on = p.active;
      this.pursuitEl.classList.toggle('show', p.active);
      this.root.classList.toggle('pursuit-on', p.active);
    }
    if (!p.active) return;
    u.esc.style.transform = `scaleX(${p.escape.toFixed(3)})`;
    u.bust.style.transform = `scaleX(${p.busted.toFixed(3)})`;
    if (u.starsOn !== p.stars) { u.starsOn = p.stars; u.stars.forEach((el, i) => el.classList.toggle('on', i < p.stars)); }
    if (u.seen !== p.seen) {
      u.seen = p.seen;
      this.pursuitEl.classList.toggle('hidden-from', !p.seen);
      u.sight.textContent = p.seen ? 'THEY SEE YOU' : 'OUT OF SIGHT · STAY HIDDEN';
    }
    const n = p.cars.size;
    const t = `${n} UNIT${n === 1 ? '' : 'S'}`;
    if (u.units.textContent !== t) u.units.textContent = t;
  }

  /** Handling test area readout: pass an array of HTML lines, or null to hide it. */
  setLab(lines) {
    if (!this.labEl) {
      this.labEl = this.root.querySelector('#lab');
      this.labLines = this.labEl.querySelector('.lab-lines');
    }
    if (!lines) {
      if (this.labOn) { this.labEl.classList.toggle('show', false); this.root.classList.toggle('lab-on', false); this.labOn = false; }
      return;
    }
    if (!this.labOn) { this.labEl.classList.toggle('show', true); this.root.classList.toggle('lab-on', true); this.labOn = true; }
    if (this.frame % 3 === 0) this.labLines.innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  }

  showPursuitResult(outcome) {
    const busted = outcome === 'busted';
    this.pursuitBanner.className = 'show ' + (busted ? 'busted' : 'escaped');
    this.pursuitBanner.innerHTML = busted ? 'BUSTED<small>The police have you. Drive on when you are ready.</small>' : 'ESCAPED<small>You lost the police.</small>';
    this.pursuitBannerTimer = 3.2;
  }

  showToast(msg) {
    this.toast.textContent = msg;
    this.toast.classList.add('show');
    this.toastTimer = 1.6;
  }

  update(dt, vehicle, cameraLabel, fps) {
    this.frame++;
    const mph = this.settings.get('units') === 'mph';
    const speed = Math.abs(vehicle.forwardSpeed) * (mph ? 2.23694 : 3.6);
    const rpm = vehicle.rpm;
    const dtr = vehicle.drivetrain;
    const shiftNow = rpm > this.redline - 350 && dtr.gear > 0;
    const lit = Math.round(Math.min(1, rpm / this.maxRpm) * RPM_SEGMENTS);
    if (lit !== this.segsLit) {
      for (let k = 0; k < RPM_SEGMENTS; k++) this.segs[k].classList.toggle('on', k < lit);
      this.segsLit = lit;
    }
    const sp = Math.round(speed);
    if (sp !== this.lastSpeed) { this.speedText.textContent = sp; this.lastSpeed = sp; }
    const unit = mph ? 'MPH' : 'KM/H';
    if (unit !== this.lastUnit) { this.unitText.textContent = unit; this.lastUnit = unit; }
    const gear = dtr.isShifting ? '·' : vehicle.gearLabel;
    if (gear !== this.lastGear || shiftNow !== this.lastShift) {
      this.gearText.textContent = gear;
      this.speedo.classList.toggle('shift', shiftNow);
      this.speedo.classList.toggle('reverse', gear === 'R');
      this.lastGear = gear;
      this.lastShift = shiftNow;
    }
    const sigs = vehicle.indicatorLit;
    const sig = sigs ? `${sigs.L ? 1 : 0}${sigs.R ? 1 : 0}` : '00';
    if (sig !== this.sigLast) {
      this.sigL.classList.toggle('on', sig[0] === '1');
      this.sigR.classList.toggle('on', sig[1] === '1');
      this.sigLast = sig;
    }
    const mode = vehicle.assists.autoGearbox === false ? 'MAN' : 'AUTO';
    if (mode !== this.lastMode) { this.modeText.textContent = mode; this.lastMode = mode; }
    if (this.frame % 4 === 0) {
      const r = `${(Math.round(rpm / 100) / 10).toFixed(1)}k`;
      if (r !== this.lastRpm) { this.rpmText.textContent = r; this.lastRpm = r; }
    }
    this.updateFuel(vehicle.fuel, Math.abs(vehicle.forwardSpeed), dt);

    const cam = cameraLabel.toUpperCase();
    if (this.cameraChip.textContent !== cam) this.cameraChip.textContent = cam;
    this.updateBoost(vehicle.nitro);
    if (vehicle.damage) this.updateCondition(vehicle.damage);
    this.absChip.classList.toggle('active', vehicle.absActive);
    this.absChip.classList.toggle('off', !vehicle.assists.abs);
    this.tcsChip.classList.toggle('active', vehicle.tcsActive);
    this.tcsChip.classList.toggle('off', !vehicle.assists.tcs);

    if (this.pursuitBannerTimer > 0) {
      this.pursuitBannerTimer -= dt;
      if (this.pursuitBannerTimer <= 0) this.pursuitBanner.classList.remove('show');
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('show');
    }

    if (this.settings.get('telemetry') && this.frame % 3 === 0) {
      this.telemetry.classList.add('show');
      const maxLoad = 8000;
      vehicle.wheels.forEach((w, i) => {
        const e = this.wheelEls[i];
        e.fill.style.height = `${Math.min(100, (w.load / maxLoad) * 100)}%`;
        e.fill.style.background = w.sliding > 0.05 ? '#ff6a3d' : '#4fd1ff';
        e.text.innerHTML = `${(w.load / 1000).toFixed(1)} kN<br>sr ${w.slipRatio.toFixed(2)}<br>sa ${((w.slipAngle * 180) / Math.PI).toFixed(1)}°<br>${w.surface ? w.surface.name : '—'}`;
      });
      const la = vehicle.localAccel;
      const gx = Math.max(-1.5, Math.min(1.5, la.x / 9.81));
      const gz = Math.max(-1.5, Math.min(1.5, la.z / 9.81));
      this.gDot.style.transform = `translate(${gx * 30}px, ${gz * 30}px)`;
      this.telText.innerHTML =
        `${fps.toFixed(0)} fps · ${Math.round(rpm)} rpm · thr ${(vehicle.throttle * 100).toFixed(0)}% · brk ${(vehicle.brake * 100).toFixed(0)}%<br>` +
        `steer ${((vehicle.steerAngle * 180) / Math.PI).toFixed(1)}° · body slip ${((vehicle.bodySlipAngle * 180) / Math.PI).toFixed(1)}° · lat ${(la.x / 9.81).toFixed(2)}g · long ${(-la.z / 9.81).toFixed(2)}g`;
      if (this.times && this.frame % 30 === 0) this.showTimes(this.times);
    } else if (!this.settings.get('telemetry')) {
      this.telemetry.classList.remove('show');
    }
  }

  /** What one frame costs, effect by effect (FrameTimes.js). 60 fps leaves 16.7 ms for each of the two sums. */
  showTimes(t) {
    const row = (name, ms, cls = '') => `<div class="${cls}"><span>${name}</span><span>${ms.toFixed(2)} ms</span></div>`;
    this.telTimes.innerHTML = row('Processor, whole frame', t.cpu, 'sum') + (t.ext
      ? row('Graphics card, whole frame', t.total, 'sum') + t.list().map(([n, ms]) => row(n, ms)).join('')
      : '<div>This browser does not time the graphics card</div>');
  }
}
