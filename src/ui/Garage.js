import { snapshot } from './RepairCompare.js';
import { withoutWorldLight } from '../gfx/WorldLight.js';
import { studioEnvironment } from '../vehicle/CarParts.js';
import * as THREE from 'three';
import { conditionOf, repairSummary } from '../vehicle/Damage.js';
import { CarVisual, WHEEL_STYLES, WHEEL_FINISHES, PAINT_FINISHES } from '../vehicle/CarVisual.js';
import { CARS, CAR_BY_ID, restHeight } from '../vehicle/Cars.js';
import { carRatings } from '../vehicle/ratings.js';
import { UPGRADE_KINDS, MAX_LEVEL } from '../vehicle/Upgrades.js';

const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

/** Peak engine power from the torque curve (kW). */
export function peakPowerKw(cfg) {
  let best = 0;
  for (const [rpm, nm] of cfg.torqueCurve) best = Math.max(best, (nm * rpm * Math.PI * 2) / 60 / 1000);
  return Math.round(best);
}

const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeIn = (t) => t * t * t;
const PLATFORM_TOP = 0.14;

/**
 * Garage: browse the five cars on a turntable, pick a colour, see measured
 * performance, and drive. Renders its own small scene into the game's canvas
 * while open (the game is paused, so the city isn't drawn at the same time).
 */
export class Garage {
  constructor(root, settings, handlers) {
    this.root = root;
    this.el = root.querySelector('#garage');
    this.settings = settings;
    this.handlers = handlers; // { onDrive(id, color), onBack(), getDamage(id), onRepair(id) }
    this.isOpen = false;
    this.index = Math.max(0, CARS.findIndex((c) => c.id === settings.get('car')));
    this.visuals = new Map();
    this.spin = -0.6;
    this.dragging = false;
    this.anim = null; // { from, to, dir, t }
    this.career = handlers.career || null;
    this.wallet = handlers.wallet || null;
    this.upSel = 0; // upgrade row picked with the controller (LT cycles, RT buys)
    this.buyArmed = null; // { id, until }: a car purchase waiting for its confirming click / press
    this.buildScene();
    this.bindUI();
  }

  // ---------------------------------------------------------------- scene
  buildScene() {
    const scene = (this.scene = new THREE.Scene());
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(60, 24, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { top: { value: new THREE.Color(0x0e1830) }, bottom: { value: new THREE.Color(0x2a4b6e) } },
        vertexShader: 'varying float vy; void main(){ vy = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float vy; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(-0.1, 0.6, vy)), 1.0); }',
      }),
    );
    scene.add(sky);
    scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x2a2f3a, 1.3));
    const key = new THREE.DirectionalLight(0xfff2e0, 2.6);
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
    key.shadow.bias = -0.0005;
    scene.add(key);
    const rimL = new THREE.DirectionalLight(0x4fd1ff, 1.4);
    rimL.position.set(-6, 3, -4);
    const rimR = new THREE.DirectionalLight(0xff8a4f, 1.0);
    rimR.position.set(6, 2, -5);
    scene.add(rimL, rimR);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 40), new THREE.MeshStandardMaterial({ color: 0x1a2232, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.55, PLATFORM_TOP, 40), new THREE.MeshStandardMaterial({ color: 0x2c3446, roughness: 0.55, metalness: 0.3, flatShading: true }));
    deck.position.y = PLATFORM_TOP / 2;
    deck.receiveShadow = true;
    scene.add(deck);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.47, 0.03, 6, 64), new THREE.MeshBasicMaterial({ color: 0x4fd1ff }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = PLATFORM_TOP;
    scene.add(ring);
    // Low-poly backdrop pillars for some depth.
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x223049, roughness: 0.8, flatShading: true });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 7, 6), pillarMat);
      p.position.set(Math.cos(a) * 16, 3.5, Math.sin(a) * 16);
      scene.add(p);
    }
    this.turntable = new THREE.Group();
    scene.add(this.turntable);
    this.camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
  }

  visualFor(id) {
    if (!this.visuals.has(id)) {
      const cfg = CAR_BY_ID[id];
      const v = new CarVisual(null, this.colorFor(id), cfg, { env: studioEnvironment(), finish: this.finishFor(id) });
      const wh = this.wheelsFor(id);
      v.setWheels(wh.style, wh.finish);
      v.group.position.y = PLATFORM_TOP + restHeight(cfg);
      v.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.visuals.set(id, v);
    }
    return this.visuals.get(id);
  }

  colorFor(id) {
    const saved = this.settings.get('carColors') || {};
    return saved[id] ?? CAR_BY_ID[id].colors[0];
  }

  finishFor(id) {
    return (this.settings.get('carFinishes') || {})[id] ?? CAR_BY_ID[id].finish ?? 'metallic';
  }

  wheelsFor(id) {
    return { style: 'stock', finish: 'stock', ...((this.settings.get('carWheels') || {})[id] || {}) };
  }

  get favorites() {
    return (this.settings.get('favorites') || []).filter((id) => CAR_BY_ID[id]);
  }

  isFav(id) {
    return this.favorites.includes(id);
  }

  get car() {
    return CARS[this.index];
  }

  // ---------------------------------------------------------------- UI
  bindUI() {
    const q = (s) => this.el.querySelector(s);
    this.ui = {
      name: q('.g-name'), tagline: q('.g-tagline'), count: q('.g-count'), stats: q('.g-stats'),
      colors: q('.g-colors'), info: q('.g-info'), drive: q('#g-drive'), dots: q('.g-dots'),
      cond: q('.g-cond'), condText: q('.g-cond-text'), repair: q('#g-repair'),
      specs: q('.g-specs'), fav: q('#g-fav'), filter: q('#g-filter'), wheels: q('.g-wheels'), coats: q('.g-coats'), finishes: q('.g-finishes'), hint: q('.g-hint'),
      price: q('.g-price'), ups: q('.g-ups'), career: q('.g-career'),
    };
    this.ui.ups.onclick = (e) => {
      const b = e.target.closest('[data-up]');
      if (b && !b.disabled) this.buyUpgrade(b.dataset.up);
    };
    this.ui.fav.onclick = () => this.toggleFavorite();
    this.ui.filter.onclick = () => this.toggleFilter();
    this.ui.coats.onclick = (e) => {
      const b = e.target.closest('[data-p]');
      if (b) this.setCoat(b.dataset.p);
    };
    this.ui.wheels.onclick = (e) => {
      const b = e.target.closest('[data-w]');
      if (b) this.setWheels({ style: b.dataset.w });
    };
    this.ui.finishes.onclick = (e) => {
      const b = e.target.closest('[data-f]');
      if (b) this.setWheels({ finish: b.dataset.f });
    };
    this.ui.repair.onclick = () => {
      const state = this.handlers.getDamage?.(this.car.id) || null;
      const fixed = repairSummary(state, (n) => this.visualFor(this.car.id).damage.hasPart(n));
      const before = fixed.length && this.renderer ? this.photo() : null;
      this.handlers.onRepair?.(this.car.id);
      this.renderInfo();
      if (before) this.handlers.showRepairCompare?.(before, this.photo(), fixed);
    };
    q('#g-prev').onclick = () => this.browse(-1);
    q('#g-next').onclick = () => this.browse(1);
    q('#g-back').onclick = () => this.back();
    this.ui.drive.onclick = () => this.drive();
    this.ui.dots.innerHTML = CARS.map((c, i) => `<button class="g-dot" data-i="${i}" aria-label="${c.name}"></button>`).join('');
    this.ui.dots.onclick = (e) => {
      const i = e.target.dataset?.i;
      if (i !== undefined) this.browse(0, Number(i));
    };
    // Drag the car around on the turntable.
    const stage = q('.g-stage');
    stage.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragX = e.clientX;
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.spin += (e.clientX - this.dragX) * 0.01;
      this.dragX = e.clientX;
    });
    const end = () => (this.dragging = false);
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.repeat && e.code === 'Enter') return;
      const k = e.code;
      const act = {
        ArrowLeft: () => this.browse(-1), KeyA: () => this.browse(-1),
        ArrowRight: () => this.browse(1), KeyD: () => this.browse(1),
        ArrowUp: () => this.cyclePaint(-1), ArrowDown: () => this.cyclePaint(1),
        KeyW: () => this.cycleWheels(1), KeyS: () => this.cycleWheels(-1), KeyE: () => this.cycleFinish(1), KeyQ: () => this.cycleCoat(1),
        KeyF: () => this.toggleFavorite(),
        KeyB: () => this.buyCar(),
        Digit1: () => this.buyUpgrade('engine'), Digit2: () => this.buyUpgrade('tires'),
        Digit3: () => this.buyUpgrade('brakes'), Digit4: () => this.buyUpgrade('nitro'),
      }[k];
      if (act) { e.preventDefault(); act(); return; }
      // Enter drives, unless a garage button has keyboard focus (then Enter presses that button).
      if (k === 'Enter' && !(document.activeElement && this.el.contains(document.activeElement) && document.activeElement.tagName === 'BUTTON')) this.drive();
    });
  }

  renderInfo() {
    const car = this.car;
    const levels = this.career ? this.career.levels(car.id) : null;
    const base = carRatings(car);
    const r = carRatings(car, levels);
    const mph = this.settings.get('units') === 'mph';
    const top = mph ? `${Math.round(r.topSpeed.kmh / 1.609)} mph` : `${r.topSpeed.kmh} km/h`;
    const tank = car.boost.duration + 0.6 * (levels?.nitro || 0);
    const rows = [
      ['Top speed', top, r.topSpeed.rating, base.topSpeed.rating],
      ['Acceleration', `${r.acceleration.value.toFixed(1)} s <small>0–100 km/h</small>`, r.acceleration.rating, base.acceleration.rating],
      ['Handling', `${r.handling.value.toFixed(2)} g <small>grip</small>`, r.handling.rating, base.handling.rating],
      ['Braking', `${r.braking.value.toFixed(1)} m <small>100–0 km/h</small>`, r.braking.rating, base.braking.rating],
      ['Boost', `+${Math.round(r.boost.value)}% <small>${tank.toFixed(1)} s tank</small>`, r.boost.rating, base.boost.rating],
      ['Off-road', `${r.offroad.value.toFixed(2)} g <small>on grass</small>`, r.offroad.rating, base.offroad.rating],
    ];
    const ui = this.ui;
    ui.name.textContent = car.name;
    ui.tagline.textContent = `${car.tagline} · ${car.drive}`;
    const list = this.browseList();
    ui.count.textContent = `${list.indexOf(this.index) + 1} / ${list.length}${this.favOnly ? ' ★' : ''}`;
    const kw = peakPowerKw(car);
    const gears = car.gearRatios?.length;
    ui.specs.innerHTML = [
      `${kw} kW · ${Math.round(kw * 1.341)} hp`, `${Math.round(Math.max(...car.torqueCurve.map((t) => t[1])))} N·m`, `${car.mass} kg`,
      gears ? `${gears}-speed` : '', `${car.fuel?.tank ?? 50} L tank`,
    ].filter(Boolean).map((t) => `<span>${t}</span>`).join('');
    const fav = this.isFav(car.id);
    ui.fav.textContent = fav ? '★' : '☆';
    ui.fav.setAttribute('aria-pressed', String(fav));
    ui.fav.title = fav ? 'Remove from favourites (F / Y)' : 'Add to favourites (F / Y)';
    ui.filter.textContent = this.favOnly ? '★ Favourites' : 'All cars';
    ui.filter.setAttribute('aria-pressed', String(!!this.favOnly));
    const wh = this.wheelsFor(car.id);
    const coat = this.finishFor(car.id);
    ui.coats.innerHTML = PAINT_FINISHES.map(([id, label]) => `<button class="g-wheel${id === coat ? ' on' : ''}" data-p="${id}">${label}</button>`).join('');
    ui.wheels.innerHTML = WHEEL_STYLES.map(([id, label]) => `<button class="g-wheel${id === wh.style ? ' on' : ''}" data-w="${id}">${label}</button>`).join('');
    ui.finishes.innerHTML = WHEEL_FINISHES.map(([id, label, c]) => `<button class="g-finish ${id}${id === wh.finish ? ' on' : ''}" data-f="${id}" title="${label}" aria-label="Rim finish: ${label}" style="--c:${c === null ? 'transparent' : hex(c)}"></button>`).join('');
    const pad = this.handlers.usingGamepad?.();
    ui.hint.innerHTML = pad
      ? 'D-pad ←→ car · LB RB paint · X wheels · D-pad ↑↓ rim · Y favourite · A drive · B back'
      : 'Drag to rotate · <kbd>←</kbd><kbd>→</kbd> car · <kbd>↑</kbd><kbd>↓</kbd> paint · <kbd>Q</kbd> finish · <kbd>W</kbd><kbd>S</kbd> wheels · <kbd>E</kbd> rim · <kbd>1</kbd>–<kbd>4</kbd> upgrade · <kbd>B</kbd> buy · <kbd>F</kbd> favourite · <kbd>Enter</kbd> drive · <kbd>Esc</kbd> back';
    if (pad) ui.hint.innerHTML = 'D-pad ←→ car · LB RB paint · R3 finish · X wheels · D-pad ↑↓ rim · LT pick / RT buy upgrade · Y favourite · A drive / buy · B back';
    ui.stats.innerHTML = rows.map(([label, value, rating, was]) => {
      const gain = Math.max(0, rating - was), lo = Math.min(rating, was);
      return `
      <div class="g-stat${gain > 0.05 ? ' upgraded' : ''}">
        <div class="g-stat-top"><span>${label}</span><b>${value}</b></div>
        <div class="g-bar"><i style="width:${lo * 10}%"></i><em style="width:${gain * 10}%"></em></div>
      </div>`;
    }).join('');
    this.renderOwnership();
    // Condition (damage carried over from driving) and the preview car's dents.
    const state = this.handlers.getDamage?.(car.id) || null;
    const cond = conditionOf(state);
    ui.cond.className = `g-cond ${cond.level.key}${cond.overall > 0.999 ? ' intact' : ''}`;
    ui.condText.innerHTML = `Condition <b>${Math.round(cond.overall * 100)}%</b> · ${cond.level.label}${cond.wheelsOff ? ` · ${cond.wheelsOff} wheel${cond.wheelsOff > 1 ? 's' : ''} off` : ''}`;
    const vis = this.visualFor(car.id);
    vis.damage.apply(state);
    vis.damage.flush();
    vis.damage.update();
    const current = this.colorFor(car.id);
    ui.colors.innerHTML = car.colors.map((c) => `<button class="g-swatch${c === current ? ' on' : ''}" data-c="${c}" style="--c:${hex(c)}" aria-label="Colour ${hex(c)}"></button>`).join('');
    ui.colors.onclick = (e) => {
      const c = e.target.dataset?.c;
      if (c === undefined) return;
      this.setColor(Number(c));
    };
    for (const [i, d] of [...ui.dots.children].entries()) {
      d.classList.toggle('locked', !!this.career && !this.career.owns(CARS[i].id));
      d.classList.toggle('on', i === this.index);
      d.classList.toggle('fav', this.isFav(CARS[i].id));
      d.classList.toggle('dim', !!this.favOnly && !list.includes(i));
    }
    this.renderDrive();
    // Restart the fade/slide-in transition of the info panel.
    ui.info.classList.remove('enter');
    void ui.info.offsetWidth;
    ui.info.classList.add('enter');
  }

  // ---------------------------------------------------------------- career: buying cars and upgrades
  owned(id = this.car.id) {
    return !this.career || this.career.owns(id);
  }

  /** Price line, upgrade rows and the career strip. */
  renderOwnership() {
    const ui = this.ui, car = this.car, c = this.career;
    if (!c) { ui.price.textContent = ''; ui.ups.innerHTML = ''; ui.career.innerHTML = ''; return; }
    const owned = c.owns(car.id);
    const cash = this.wallet?.money ?? 0;
    ui.price.className = `g-price ${owned ? 'owned' : cash >= c.price(car.id) ? 'buyable' : 'short'}`;
    ui.price.innerHTML = owned ? '<b>OWNED</b>' : `<b>${money(c.price(car.id))}</b>${cash < c.price(car.id) ? ` <small>you need ${money(c.price(car.id) - cash)} more</small>` : ''}`;
    const lv = c.levels(car.id);
    ui.ups.innerHTML = UPGRADE_KINDS.map((k, i) => {
      const l = lv[k.id], cost = c.upgradeCost(car.id, k.id);
      const pips = Array.from({ length: MAX_LEVEL }, (_, j) => `<i class="${j < l ? 'on' : ''}"></i>`).join('');
      const can = owned && cost !== null && cash >= cost;
      const label = cost === null ? 'MAX' : !owned ? 'Locked' : `+ ${money(cost)}`;
      return `<div class="g-up${i === this.upSel && this.handlers.usingGamepad?.() ? ' sel' : ''}" data-kind="${k.id}">
        <div class="g-up-name"><b>${k.label}</b><small>${k.blurb}</small></div>
        <div class="g-pips" aria-label="Level ${l} of ${MAX_LEVEL}">${pips}</div>
        <button class="btn g-up-buy${cost === null ? ' max' : ''}" data-up="${k.id}"${can ? '' : ' disabled'} title="${k.label}: level ${Math.min(MAX_LEVEL, l + 1)} (key ${i + 1})">${label}</button>
      </div>`;
    }).join('') + (owned ? '' : '<div class="g-up-note">Buy this car to tune it</div>');
    const sum = c.summary(this.handlers.progress?.());
    ui.career.innerHTML = `<span class="g-cash">${money(sum.money)}</span>
      <span class="g-lvl">Driver Lv <b>${sum.level}</b><i><em style="width:${Math.round(sum.progress * 100)}%"></em></i></span>
      <span>${sum.owned}/${sum.cars} cars</span><span>${sum.completed} events · ${sum.wins} wins</span><span>${sum.tokens}/40 tokens</span>`;
  }

  renderDrive() {
    const ui = this.ui, car = this.car;
    ui.drive.classList.remove('buy', 'armed');
    ui.drive.disabled = false;
    if (this.owned()) {
      const equipped = this.settings.get('car') === car.id;
      ui.drive.textContent = this.mode === 'pause' && !equipped ? 'Select & drive' : 'Drive';
      return;
    }
    const price = this.career.price(car.id);
    const armed = this.buyArmed && this.buyArmed.id === car.id && performance.now() < this.buyArmed.until;
    ui.drive.classList.add('buy');
    if ((this.wallet?.money ?? 0) < price) {
      ui.drive.textContent = `Buy · ${money(price)}`;
      ui.drive.disabled = true;
    } else if (armed) {
      ui.drive.classList.add('armed');
      ui.drive.textContent = `Confirm · ${money(price)}`;
    } else ui.drive.textContent = `Buy · ${money(price)}`;
  }

  /** Buy the car on show: the first press arms the purchase, a second one within 4 s pays. */
  buyCar() {
    const c = this.career, car = this.car;
    if (!c || c.owns(car.id)) return;
    if ((this.wallet?.money ?? 0) < c.price(car.id)) {
      this.handlers.onSound?.('back');
      this.handlers.onToast?.(`${car.name}: ${money(c.price(car.id))} (you have ${money(this.wallet?.money ?? 0)})`);
      return;
    }
    const armed = this.buyArmed && this.buyArmed.id === car.id && performance.now() < this.buyArmed.until;
    if (!armed) {
      this.buyArmed = { id: car.id, until: performance.now() + 4000 };
      this.handlers.onSound?.('move');
      this.renderDrive();
      clearTimeout(this.armTimer);
      this.armTimer = setTimeout(() => { if (this.isOpen) this.renderDrive(); }, 4100);
      return;
    }
    this.buyArmed = null;
    const res = c.buyCar(car.id);
    if (!res.ok) return;
    this.handlers.onSound?.('ok');
    this.handlers.onMoney?.();
    this.handlers.onToast?.(`${car.name} is yours`);
    this.renderInfo();
  }

  buyUpgrade(kind) {
    const c = this.career, car = this.car;
    if (!c) return;
    const k = UPGRADE_KINDS.find((u) => u.id === kind);
    const res = c.buyUpgrade(car.id, kind);
    if (!res.ok) {
      this.handlers.onSound?.('back');
      const why = res.reason === 'not owned' ? `Buy the ${car.name} first` : res.reason === 'max' ? `${k.label} is fully upgraded` : `Not enough money for ${k.label} (${money(c.upgradeCost(car.id, kind))})`;
      this.handlers.onToast?.(why);
      return;
    }
    this.handlers.onSound?.('ok');
    this.handlers.onMoney?.();
    this.handlers.onToast?.(`${k.label} level ${res.level} fitted`);
    this.renderInfo();
    const row = this.ui.ups.querySelector(`[data-kind="${kind}"]`);
    row?.classList.add('pop');
  }

  setColor(c) {
    const id = this.car.id;
    const saved = { ...(this.settings.get('carColors') || {}), [id]: c };
    this.settings.set('carColors', saved);
    this.visualFor(id).setColor(c);
    for (const b of this.ui.colors.children) b.classList.toggle('on', Number(b.dataset.c) === c);
  }

  /** Car indices you can browse: all cars, or only favourites when that filter is on. */
  browseList() {
    const all = CARS.map((_, i) => i);
    if (!this.favOnly) return all;
    const favs = all.filter((i) => this.isFav(CARS[i].id));
    return favs.length ? favs : all;
  }

  /** Go to the car `step` places away in the browse list (or jump straight to index `to`). */
  browse(step, jump = null) {
    const list = this.browseList();
    let pos = list.indexOf(this.index);
    let target;
    if (jump !== null) target = jump;
    else {
      if (!step) return;
      if (pos < 0) pos = 0;
      target = list[(pos + step + list.length * 4) % list.length];
    }
    if (target === this.index) return;
    this.handlers.onSound?.('move');
    const from = this.visualFor(this.car.id);
    const dirStep = step || Math.sign(target - this.index);
    this.index = target;
    const to = this.visualFor(this.car.id);
    if (from !== to) {
      if (this.anim) this.turntable.remove(this.anim.from.group);
      this.anim = { from, to, dir: Math.sign(dirStep) || 1, t: 0 };
      this.turntable.add(to.group);
    }
    this.renderInfo();
  }

  /** Controller navigation: ← → browse, LB / RB paint, A drive, B back. */
  nav(ev) {
    if (ev === 'left') this.browse(-1);
    else if (ev === 'right') this.browse(1);
    else if (ev === 'confirm') this.drive();
    else if (ev === 'trigPrev') { this.upSel = (this.upSel + 1) % UPGRADE_KINDS.length; this.handlers.onSound?.('move'); this.renderOwnership(); }
    else if (ev === 'trigNext') this.buyUpgrade(UPGRADE_KINDS[this.upSel].id);
    else if (ev === 'back') this.back();
    else if (ev === 'tabPrev' || ev === 'tabNext') this.cyclePaint(ev === 'tabNext' ? 1 : -1);
    else if (ev === 'alt') this.cycleWheels(1);
    else if (ev === 'stick') this.cycleCoat(1);
    else if (ev === 'alt2') this.toggleFavorite();
    else if (ev === 'up' || ev === 'down') this.cycleFinish(ev === 'down' ? 1 : -1);
  }

  setWheels(change) {
    const id = this.car.id;
    const wh = { ...this.wheelsFor(id), ...change };
    this.settings.set('carWheels', { ...(this.settings.get('carWheels') || {}), [id]: wh });
    this.visualFor(id).setWheels(wh.style, wh.finish);
    this.handlers.onWheels?.(id, wh);
    for (const b of this.ui.wheels.children) b.classList.toggle('on', b.dataset.w === wh.style);
    for (const b of this.ui.finishes.children) b.classList.toggle('on', b.dataset.f === wh.finish);
  }

  /** Paint finish: gloss, metallic, satin or matte. */
  setCoat(finish) {
    const id = this.car.id;
    this.settings.set('carFinishes', { ...(this.settings.get('carFinishes') || {}), [id]: finish });
    this.visualFor(id).setFinish(finish);
    for (const b of this.ui.coats.children) b.classList.toggle('on', b.dataset.p === finish);
  }

  cycleCoat(d) {
    const ids = PAINT_FINISHES.map(([id]) => id);
    const i = ids.indexOf(this.finishFor(this.car.id));
    this.setCoat(ids[(i + d + ids.length) % ids.length]);
    this.handlers.onSound?.('move');
  }

  cycleWheels(d) {
    const ids = WHEEL_STYLES.map(([id]) => id);
    const i = ids.indexOf(this.wheelsFor(this.car.id).style);
    this.setWheels({ style: ids[(i + d + ids.length) % ids.length] });
    this.handlers.onSound?.('move');
  }

  cycleFinish(d) {
    const ids = WHEEL_FINISHES.map(([id]) => id);
    const i = ids.indexOf(this.wheelsFor(this.car.id).finish);
    this.setWheels({ finish: ids[(i + d + ids.length) % ids.length] });
    this.handlers.onSound?.('move');
  }

  toggleFavorite() {
    const id = this.car.id;
    const favs = this.favorites;
    const next = favs.includes(id) ? favs.filter((f) => f !== id) : [...favs, id];
    this.settings.set('favorites', next);
    this.handlers.onSound?.(next.includes(id) ? 'ok' : 'back');
    this.ui.fav.classList.remove('pop');
    void this.ui.fav.offsetWidth;
    this.ui.fav.classList.add('pop');
    this.renderInfo();
  }

  toggleFilter() {
    this.favOnly = !this.favOnly;
    if (this.favOnly && !this.favorites.length) {
      this.favOnly = false;
      this.handlers.onToast?.('No favourites yet: press F (or Y) on a car to add it');
    }
    const list = this.browseList();
    if (!list.includes(this.index)) this.browse(0, list[0]);
    this.renderInfo();
  }

  cyclePaint(d) {
    const colors = this.car.colors;
    const i = colors.indexOf(this.colorFor(this.car.id));
    this.setColor(colors[(i + d + colors.length) % colors.length]);
    this.handlers.onSound?.('move');
  }

  // ---------------------------------------------------------------- open / close
  /** @param mode 'start' (from the title screen) or 'pause' (from the pause menu) */
  open(mode) {
    this.mode = mode;
    this.isOpen = true;
    this.buyArmed = null;
    this.index = Math.max(0, CARS.findIndex((c) => c.id === this.settings.get('car')));
    this.turntable.clear();
    this.anim = null;
    const v = this.visualFor(this.car.id);
    v.group.position.x = 0;
    this.turntable.add(v.group);
    this.el.classList.add('show');
    this.root.classList.add('garage-mode');
    this.renderInfo();
  }

  close() {
    this.isOpen = false;
    this.el.classList.remove('show');
    this.root.classList.remove('garage-mode');
  }

  back() {
    this.close();
    this.handlers.onBack(this.mode);
  }

  drive() {
    const id = this.car.id;
    if (!this.owned(id)) { this.buyCar(); return; }
    this.close();
    this.handlers.onDrive(id, this.colorFor(id), this.mode);
  }

  photo() {
    return withoutWorldLight(this.renderer, () => snapshot(this.renderer, this.scene, this.camera));
  }

  // ---------------------------------------------------------------- per frame
  render(renderer, dt) {
    this.renderer = renderer;
    if (!this.dragging) this.spin += dt * 0.25;
    this.turntable.rotation.y = this.spin;
    if (this.anim) {
      const a = this.anim;
      a.t += dt / 0.55;
      const t = Math.min(1, a.t);
      // Old car slides off the deck, the new one rolls in from the other side.
      const outT = Math.min(1, t * 2), inT = Math.max(0, t * 2 - 1);
      const side = new THREE.Vector3(-a.dir * 9, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), -this.spin);
      a.from.group.position.x = side.x * easeIn(outT);
      a.from.group.position.z = side.z * easeIn(outT);
      a.to.group.position.x = -side.x * (1 - easeOut(inT));
      a.to.group.position.z = -side.z * (1 - easeOut(inT));
      a.to.group.visible = inT > 0;
      if (t >= 1) {
        this.turntable.remove(a.from.group);
        a.to.group.position.set(0, a.to.group.position.y, 0);
        a.to.group.visible = true;
        this.anim = null;
      }
    }
    // Frame the car beside the info panel on wide screens, above it on narrow ones.
    const w = window.innerWidth, h = window.innerHeight;
    const cam = this.camera;
    cam.aspect = w / h;
    const car = this.car;
    const size = car.chassisHalfExtents[2] * 2;
    const dist = 9.6 + (size - 4.3) * 1.4;
    cam.position.set(dist * 0.8, 2.1 + (size - 4.3) * 0.2, dist * 0.6);
    cam.lookAt(0, 0.55, 0);
    if (w > 900) cam.setViewOffset(w, h, -Math.min(260, w * 0.17), h * 0.03, w, h);
    else cam.setViewOffset(w, h, 0, h * 0.2, w, h);
    cam.updateProjectionMatrix();
    renderer.toScreen(this.scene, cam);
  }
}
