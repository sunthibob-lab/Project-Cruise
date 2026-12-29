import { DrawOrder } from '../gfx/DrawOrder.js';
import { repairSummary, partLabel, PANEL_NAMES } from '../vehicle/Damage.js';
import { snapshot, carCamera, RepairCompare } from '../ui/RepairCompare.js';
import * as THREE from 'three';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { Vehicle } from '../vehicle/Vehicle.js';
import { DEFAULT_HANDLING, HANDLING } from '../vehicle/Handling.js';
import { Wallet } from '../game/Wallet.js';
import { Skills } from '../game/Skills.js';
import { TurnSignals } from '../vehicle/TurnSignals.js';
import { initCarEnvironment } from '../vehicle/CarParts.js';
import { CarVisual } from '../vehicle/CarVisual.js';
import { CARS, CAR_BY_ID, DEFAULT_CAR, restHeight } from '../vehicle/Cars.js';
import { applyUpgrades } from '../vehicle/Upgrades.js';
import { Career } from '../game/Career.js';
import { City, GRID } from '../world/City.js';
import { HALF, PITCH, SEA_Y, lineAt } from '../world/Layout.js';
import { TrafficSystem } from '../traffic/TrafficSystem.js';
import { TrafficRenderer } from '../traffic/TrafficRenderer.js';
import { Pedestrians } from '../traffic/Pedestrians.js';
import { walkways } from '../world/Coast.js';
import { CameraRig, CAMERA_DISTANCE } from '../camera/CameraRig.js';
import { Input, keyName } from './Input.js';
import { HUD } from '../ui/HUD.js';
import { Menu } from '../ui/Menu.js';
import { Settings } from '../ui/Settings.js';
import { EngineAudio } from '../audio/EngineAudio.js';
import { Garage } from '../ui/Garage.js';
import { ScreenFX } from '../fx/ScreenFX.js';
import { Particles } from '../fx/Particles.js';
import { TireFX } from '../fx/TireFX.js';
import { ProvingGround, LabReadout } from '../world/ProvingGround.js';
import { Debris } from '../fx/Debris.js';
import { Fuel } from '../vehicle/Fuel.js';
import { PLACES } from '../world/Places.js';
import { RoadGraph } from '../nav/RoadGraph.js';
import { Navigator } from '../nav/Navigator.js';
import { buildBaseMap } from '../ui/MapRender.js';
import { Minimap } from '../ui/Minimap.js';
import { MapScreen } from '../ui/MapScreen.js';
import { Atmosphere } from '../gfx/Atmosphere.js';
import { CarLights, buildCityLights } from '../gfx/CarLights.js';
import { buildSurfaces, setSurfaceDetail } from '../gfx/Surfaces.js';
import { GFX, withoutWorldLight } from '../gfx/WorldLight.js';
import { Bloom } from '../gfx/Bloom.js';
import { Film } from '../gfx/Film.js';
import { Recorder } from './Recorder.js';
import { saveFile } from './SaveFile.js';
import { Services } from '../world/Services.js';
import { Interactions } from '../world/Interactions.js';
import { EventManager } from '../game/EventManager.js';
import { EVENT_KINDS } from '../game/Events.js';
import { KINDS } from '../world/Places.js';

const MAX_STEPS_PER_FRAME = 8;
const TRAFFIC_DENSITY = { off: 0, light: 16, normal: 30, heavy: 48 };

export class Game {
  constructor(canvas, uiRoot) {
    this.canvas = canvas;
    this.ui = uiRoot;
    this.settings = new Settings();
    this.paused = true;
    this.started = false;
    this.accumulator = 0;
    this.fps = 60;
    this.lastTime = performance.now();
    this.stuckTimer = 0;
    this.fuelStates = {}; // car id -> litres left
    this.dirtStates = {}; // car id -> dirt 0..1
    this.damageStates = {}; // car id -> saved damage, so swapping cars keeps each car's damage
  }

  async init() {
    // ---- Renderer ----
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' })); // smoothed off-screen, see Bloom.js
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping; // keeps paint, signs and markings their true colour (filmic curves greyed them)
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;

    this.signals = new TurnSignals();

    this.scene = new THREE.Scene();
    this.atmosphere = new Atmosphere(r, this.scene); // sky, sun or moon, haze, reflections, time of day
    this.sun = this.atmosphere.sun;
    initCarEnvironment(r, this.atmosphere.envMap); // the cars reflect the same sky

    this.camera = new THREE.PerspectiveCamera(68, 1, 0.08, 2000);

    // ---- Physics + world ----
    setSurfaceDetail(this.settings.get('surfaceDetail'));
    buildSurfaces(this.settings.get('surfaceDetail') === 'low' ? 256 : 512); // the material library, before anything uses it
    this.physics = await PhysicsWorld.create();
    const before = new Set(this.scene.children);
    this.city = new City(this.scene, this.physics);
    // Everything the city and coast added: hidden while the player is in the handling test area (out of
    // sight there anyway, beyond the fog), so the test area doesn't pay to draw the whole city.
    this.cityObjects = this.scene.children.filter((o) => !before.has(o));
    this.particles = new Particles(this.scene);
    this.tireFX = new TireFX(this.scene, this.particles);
    this.provingGround = new ProvingGround(this.scene, this.physics);
    this.labReadout = new LabReadout();
    this.inTestArea = false;
    this.repairCompare = new RepairCompare(this.ui);
    this.debris = new Debris(this.scene, this.physics);
    this.debris.onThud = (k, p) => this.audio.thud(k, p.distanceTo(this.vehicle.position));
    this.services = new Services(this.scene, this.physics, PLACES);
    buildCityLights(this.city, PLACES);
    this.bloom = new Bloom(this.renderer);
    this.renderer.toScreen = (scene, camera) => this.bloom.plain(scene, camera);
    this.film = new Film(this.renderer, this.bloom); // motion blur, tone curve, vignette, streaks, grain
    this.lightUniforms = GFX;
    this.carLights = new CarLights(this.scene);
    this.spawn = this.city.spawnPoint();
    // Career (owned cars, upgrades) before the first car is built: its upgrades are part of the physics.
    this.career = new Career({ selected: this.settings.get('car') });
    let carId = CAR_BY_ID[this.settings.get('car')] ? this.settings.get('car') : DEFAULT_CAR;
    if (!this.career.owns(carId)) { carId = DEFAULT_CAR; this.settings.set('car', carId); }
    this.setPlayerCar(carId, this.carColor(carId));
    // A car left in a parking bay last time waits there.
    const parked = this.settings.get('parked');
    if (parked && parked.car === carId && Number.isFinite(parked.x)) {
      this.vehicle.reset(new THREE.Vector3(parked.x, restHeight(this.vehicle.cfg) + 0.1, parked.z), parked.yaw);
      this.spawnedParked = true;
    }

    // ---- Traffic ----
    this.traffic = new TrafficSystem(this.physics, { roadLines: this.city.roadLines, grid: GRID, busStops: this.city.roadProps.busStops }, this.city.trafficLights, this.vehicle);
    this.trafficRenderer = new TrafficRenderer(this.scene);
    this.traffic.enableHighway(); // cars on the Coast Highway too
    this.traffic.setDensity(TRAFFIC_DENSITY[this.settings.get('traffic')] ?? 30);
    this.traffic.fill();
    this.peds = new Pedestrians(this.scene, { roadLines: this.city.roadLines, grid: GRID, walkways: walkways() }, this.city.trafficLights, this.traffic, 100);
    for (const p of this.peds.peds) this.traffic.agents.push(p.agent);
    this.peds.onHit = (speed) => {
      // A thump, a jolt and a little lost speed: no physics body is involved, so nothing can glitch.
      this.audio.impact?.(Math.min(0.5, 0.15 + speed / 60), 'body');
      this.cameraRig.addShake?.(Math.min(0.4, speed / 50));
      const lv = this.vehicle.body.linvel();
      this.vehicle.body.setLinvel({ x: lv.x * 0.93, y: lv.y, z: lv.z * 0.93 }, true);
      this.hud.showToast('Careful! You hit a pedestrian');
      // Everyone around runs, drivers lean on the horn, and a cruiser nearby comes after you.
      const pp = this.vehicle.position;
      this.peds.scatter(pp.x, pp.z, 26);
      this.traffic.witness('hit a pedestrian', pp);
    };
    this.traffic.onBusStop = (car, type, stop, dist) => this.peds.busEvent(car, type, stop, dist);

    // ---- Systems ----
    this.cameraRig = new CameraRig(this.camera, this.physics);
    this.drawOrder = new DrawOrder(this.scene); // the world is built: draw it near-to-far
    this.input = new Input();
    this.audio = new EngineAudio();
    this.hud = new HUD(this.ui, this.settings, this.vehicle.cfg.redlineRpm);
    this.hud.setRedline(this.vehicle.cfg.redlineRpm, this.vehicle.cfg.limiterRpm);
    this.hud.times = this.film.times;
    // Money and skill combos (power slides, near misses, air, top speed).
    this.wallet = new Wallet();
    this.career.wallet = this.wallet;
    this.skills = new Skills({
      onBank: (cash, c) => {
        this.wallet.add(cash, c.kind);
        this.hud.endCombo(true, cash);
      },
      onLost: (c) => { if (!c.empty) this.hud.endCombo(false, 0); },
      onTrick: (k) => this.events?.onTrick(k),
    });
    this.hud.setMoney(this.wallet.money);
    this.ui.querySelector('#btn-menu').addEventListener('click', () => { if (this.started && !this.menu.active) this.menu.back(); });
    this.audio.setProfile(this.vehicle.cfg.sound);
    this.screenFX = new ScreenFX(document.getElementById('fx'), document.getElementById('boost-vignette'));
    this.input.attachLook(this.canvas);
    this.menu = new Menu(this.ui, this.settings, this.input, {
      onPause: (p) => {
        this.setPaused(p);
        if (p) { this.menu.updateRepair(this.vehicle.damage.overall); this.updateEventButtons(); }
        else if (this.input.usingGamepad) this.input.suppressPad(); // the A press that closed the menu is not a handbrake pull
      },
      onRepair: () => this.repairVehicle(),
      onReset: () => this.resetToSpawn(),
      onRecord: Recorder.supported ? () => this.recordClip() : null,
      onGarage: () => this.garage.open('pause'),
      onTestArea: () => this.toggleTestArea(true),
      onQuitToTitle: () => this.quitToTitle(),
      onToast: (m) => this.hud.showToast(m),
      onSound: (k) => this.audio.uiSound(k),
      isGarageOpen: () => this.garage?.isOpen,
      canPause: () => this.started && !this.garage.isOpen,
    });
    this.recorder = new Recorder(this, this.ui.querySelector('#rec'), (clip, problem) => {
      this.clip = clip;
      if (!clip) this.hud.showToast(`No clip: ${problem}`);
    });
    // ---- GPS: road graph, minimap, full map ----
    this.roadGraph = new RoadGraph(this.city.roadLines);
    this.nav = new Navigator(this.scene, this.roadGraph, this.ui, this.settings);
    this.nav.onArrive = (d) => {
      this.hud.showToast(`You have arrived: ${d.name}`);
      this.audio.uiSound('ok');
    };
    // ---- Activities: event markers, races, challenges, deliveries, collectible tokens ----
    this.events = new EventManager(this);
    const mapPlaces = [...PLACES, ...this.events.places];
    const baseMap = buildBaseMap(this.city, PLACES);
    this.minimap = new Minimap(this.ui.querySelector('#minimap'), baseMap, mapPlaces);
    this.menu.mapScreen = new MapScreen(this.ui.querySelector('#map'), baseMap, mapPlaces, {
      kinds: { ...KINDS, ...EVENT_KINDS },
      getPlayer: () => this.playerPose(),
      getNav: () => this.nav,
      previewRoute: () => {
        const p = this.playerPose();
        return this.nav.previewFrom(p, { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) });
      },
      fmt: (m) => this.nav.fmt(m),
      setDestination: (d) => {
        this.nav.setDestination(d);
        this.hud.showToast(`Route set: ${this.nav.dest.name}`);
      },
      clearDestination: () => this.nav.clear(),
      onSound: (k) => this.audio.uiSound(k),
    });

    this.interactions = new Interactions(this, this.services);

    this.garage = new Garage(this.ui, this.settings, {
      onDrive: (id, color, mode) => this.driveFromGarage(id, color, mode),
      onBack: (mode) => {
        if (mode === 'pause') {
          this.menu.reshow();
          this.menu.updateRepair(this.vehicle.damage.overall);
        } else if (mode === 'world') this.menu.close();
        else this.menu.showTitle();
      },
      onSound: (k) => this.audio.uiSound(k),
      onToast: (m) => this.hud.showToast(m),
      usingGamepad: () => this.input.usingGamepad,
      onWheels: (id, wh) => { if (id === this.vehicle.cfg.id) this.carVisual.setWheels(wh.style, wh.finish); },
      getDamage: (id) => (id === this.vehicle.cfg.id ? this.vehicle.damage.serialize() : this.damageStates[id]),
      onRepair: (id) => this.repairVehicle(id, { compare: false }),
      showRepairCompare: (before, after, fixed) => this.repairCompare.show(before, after, fixed),
      career: this.career,
      wallet: this.wallet,
      progress: () => this.events?.progress,
      onMoney: () => this.hud.setMoney(this.wallet.money),
    });
    this.ui.querySelector('#btn-event-restart').onclick = () => { this.audio.uiSound('ok'); this.menu.close(); this.events.restart(); };
    this.ui.querySelector('#btn-event-quit').onclick = () => { this.audio.uiSound('back'); this.events.abandon(); this.menu.close(); };
    // On-screen BOOST button (hold).
    const boostBtn = this.ui.querySelector('#boost');
    const setUiBoost = (on) => (e) => { this.input.uiBoost = on; if (on) e.preventDefault(); };
    boostBtn.addEventListener('pointerdown', setUiBoost(true));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) boostBtn.addEventListener(ev, setUiBoost(false));
    this.settings.onChange((k, v, all) => {
      if (['car', 'carColors', 'carWheels', 'carFinishes', 'favorites', 'parked'].includes(k)) return;
      this.applySettings(all);
    });
    this.traffic.onHorn = (dist) => this.audio.horn(dist);
    this.sirenTimer = 0;
    this.traffic.onPolice = (reason, dist) => {
      const what = { speeding: 'speeding spotted', 'red light': 'red light violation', 'hit a pedestrian': 'hit-and-run reported', 'rammed a police car': 'you rammed a cruiser', 'reckless driving': 'reckless driving reported' };
      this.hud.showToast(`POLICE: ${what[reason] || reason}`);
      this.audio.siren?.(dist);
    };
    this.traffic.onPursuit = (event, data) => {
      if (event === 'end') this.hud.showPursuitResult(data.outcome);
      if (event === 'stars') this.hud.showToast(`Wanted level ${data.stars} · more units on the way`);
    };

    window.addEventListener('resize', () => this.resize());
    this.resize();
    // Settle the car on its suspension before the player takes control.
    for (let i = 0; i < 120; i++) this.fixedStep(this.physics.dt);
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  carColor(id) {
    return (this.settings.get('carColors') || {})[id] ?? CAR_BY_ID[id].colors[0];
  }

  /** Spawn point with the right height for a car's ride height. */
  spawnPose(cfg) {
    const position = this.spawn.position.clone();
    position.y = restHeight(cfg) + 0.1;
    return { position, yaw: this.spawn.yaw };
  }

  /** Height of the static ground under (x, z), ignoring cars. */
  groundHeightAt(x, z, fromY) {
    const R = this.physics.RAPIER;
    const ray = new R.Ray({ x, y: fromY + 2, z }, { x: 0, y: -1, z: 0 });
    const hit = this.physics.world.castRay(ray, 40, true, R.QueryFilterFlags.EXCLUDE_DYNAMIC | R.QueryFilterFlags.EXCLUDE_SENSORS);
    return hit ? fromY + 2 - hit.timeOfImpact : null;
  }

  /** Would a car with this config fit at this pose without touching anything? */
  isClear(cfg, pos, yaw, excludeBody) {
    const R = this.physics.RAPIER;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const [hx, hy, hz] = cfg.chassisHalfExtents;
    const off = new THREE.Vector3(...cfg.chassisOffset).applyQuaternion(q).add(pos);
    let hit = false;
    this.physics.world.intersectionsWithShape(
      { x: off.x, y: off.y, z: off.z }, { x: q.x, y: q.y, z: q.z, w: q.w }, new R.Cuboid(hx + 0.15, hy, hz + 0.3),
      () => { hit = true; return false; }, R.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, excludeBody,
    );
    return !hit;
  }

  /**
   * Replace the player's car. Keeps the car where it is (upright, on the ground
   * below it) when the new car fits there; otherwise uses the spawn point and
   * clears traffic from it.
   */
  /** The garage line-up (used by tests and menus). */
  get garageCars() {
    return CARS;
  }

  setPlayerCar(id, color) {
    const base = CAR_BY_ID[id] || CAR_BY_ID[DEFAULT_CAR];
    const cfg = applyUpgrades(base, this.career?.levels(base.id));
    this.vehicleSig = this.career?.signature(base.id) ?? '';
    const old = this.vehicle;
    if (old && this.events?.active) this.events.abandon(); // an event is run in one car
    let pose = null;
    if (old && this.started) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(old.quaternion);
      const yaw = Math.atan2(-f.x, -f.z);
      const p = old.position;
      const ground = this.groundHeightAt(p.x, p.z, p.y);
      if (ground !== null) {
        const pos = new THREE.Vector3(p.x, ground + restHeight(cfg) + 0.08, p.z);
        if (this.isClear(cfg, pos, yaw, old.body)) pose = { position: pos, yaw };
      }
    }
    if (!pose) {
      pose = this.spawnPose(cfg);
      this.traffic?.clearArea(pose.position, 16);
    }
    if (old) {
      this.damageStates[old.cfg.id] = old.damage.serialize();
      this.fuelStates[old.cfg.id] = old.fuel.litres;
      this.dirtStates[old.cfg.id] = old.dirt;
      this.physics.removeBody(old.body);
      this.scene.remove(this.carVisual.group);
      this.carVisual.dispose();
    }
    const v = (this.vehicle = new Vehicle(this.physics, cfg, pose.position, pose.yaw));
    if (this.damageStates[cfg.id]) v.damage.load(this.damageStates[cfg.id]);
    v.fuel = new Fuel(cfg.fuel);
    if (this.fuelStates[cfg.id] !== undefined) v.fuel.litres = Math.min(v.fuel.cfg.tank, this.fuelStates[cfg.id]);
    v.damage.onImpact((ev) => this.onPlayerImpact(ev));
    this.lastLevel = v.damage.level.key;
    this.carVisual = new CarVisual(v, color, null, { finish: (this.settings.get('carFinishes') || {})[cfg.id] });
    const wh = (this.settings.get('carWheels') || {})[cfg.id];
    if (wh) this.carVisual.setWheels(wh.style, wh.finish);
    v.dirt = this.dirtStates[cfg.id] ?? 0;
    if (v.dirt) this.carVisual.setDirt(v.dirt);
    this.scene.add(this.carVisual.group);
    this.traffic?.setPlayer(v);
    if (this.hud) {
      this.hud.setRedline(cfg.redlineRpm, cfg.limiterRpm);
      this.audio.setProfile(cfg.sound);
      this.applySettings(this.settings.values);
    }
    if (this.cameraRig) this.cameraRig.initialized = false;
    this.accumulator = 0;
    if (this.menu) this.updateTitleInfo();
  }

  /** Repair the player's car (id omitted) or a stored car from the garage. */
  repairVehicle(id = this.vehicle.cfg.id, { compare = true } = {}) {
    if (id !== this.vehicle.cfg.id) {
      delete this.damageStates[id];
      return;
    }
    const d = this.vehicle.damage;
    const fixed = repairSummary(d, (n) => this.carVisual.damage.hasPart(n));
    const before = compare && fixed.length ? this.snapCar() : null;
    d.reset();
    delete this.damageStates[id];
    this.debris.clear(); // the bits and wheels that came off are cleared away
    this.lastLevel = 'good';
    this.hud.updateCondition(d);
    this.menu.updateRepair(1);
    this.hud.showToast('Vehicle repaired');
    // A wreck may be on its side: put it back on its wheels where it is.
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.vehicle.quaternion);
    if (up.y < 0.5) this.vehicle.recover();
    if (before) {
      this.carVisual.damage.apply(d, d.revision);
      this.carVisual.damage.update();
      this.repairCompare.show(before, this.snapCar(), fixed);
    }
  }

  /** A snapshot of the player's car from a three-quarter view, for the repair comparison. */
  snapCar() {
    const v = this.vehicle;
    this.carVisual.update(1);
    this.carVisual.damage.flush();
    const len = v.cfg.chassisHalfExtents[2] * 2;
    return snapshot(this.renderer, this.scene, carCamera(v.position, v.quaternion, len));
  }

  /** A crash the player's car felt (from VehicleDamage, during the physics step). Looks and sound only. */
  onPlayerImpact(ev) {
    const v = this.vehicle;
    const lv = v.body.linvel();
    const base = { x: lv.x, y: lv.y, z: lv.z };
    const p = ev.worldPoint;
    if (ev.kind === 'scrape') {
      // Sliding along a wall or a car: sparks and a grind, no dent.
      const away = ev.worldNormal.clone().negate();
      this.particles.sparks(p, away, base, Math.min(0.5, ev.scrape / 30));
      this.audio.scrape(Math.min(1, ev.scrape / 20));
      this.spawnParts(this.carVisual, v, ev); // a mirror or plate rubbed off
      return;
    }
    if (ev.kind === 'tear') {
      // The wind took a loose panel.
      this.spawnParts(this.carVisual, v, ev);
      this.hud.showToast(`The wind tore off the ${partLabel(ev.detached[0])}!`);
      return;
    }
    const severity = Math.min(1, Math.max(0, (ev.dv - 1.6) / 16));
    const away = ev.worldNormal.clone().negate(); // from the obstacle back toward the car
    if (ev.first || ev.felt > 0.02) {
      this.audio.impact(severity, ev.kind);
      this.cameraRig.addShake(0.12 + severity * 0.9);
      this.input.rumble(0.2 + severity * 0.8, 120 + severity * 300);
    }
    if (ev.kind !== 'ground' && ev.dv > 3.5) this.particles.sparks(p, away, base, severity);
    if (ev.kind !== 'ground' && (ev.dv > 4 || ev.felt > 0.02)) this.skills.crash();
    if (ev.kind === 'vehicle' && ev.first) {
      this.traffic.playerCollision(ev.dv);
      if (ev.dv > 5) this.peds.scatter(v.position.x, v.position.z, 18);
    }
    this.events?.onImpact(ev);
    if (ev.kind === 'wall' || ev.kind === 'ground' || ev.kind === 'pole') this.particles.dust(p, base, severity);
    if (ev.amount > 0.03) this.particles.chunks(p, away, base, this.carVisual.paint.color, Math.round(4 + severity * 14));
    const glass = [...ev.broken, ...ev.cracked].filter((b) => /light|window|windshield|mirror/i.test(b));
    if (glass.length) {
      this.particles.glass(p, away, base, 10 + glass.length * 8);
      this.audio.glass(Math.min(1, 0.4 + glass.length * 0.25));
    }
    if (ev.amount > 0) this.hud.flashCondition();
    this.spawnParts(this.carVisual, v, ev);
    const big = ev.detached.filter((n) => PANEL_NAMES.includes(n) || n === 'roofAcc' || n === 'wing' || n === 'exhaust');
    if (big.length) this.hud.showToast(`Lost ${big.length > 1 ? `${big.length} panels` : `the ${partLabel(big[0])}`}! · repair at a garage`);
    else {
      const open = ev.loose.filter((n) => PANEL_NAMES.includes(n));
      if (open.length) this.hud.showToast(`The ${partLabel(open[0])} came loose`);
    }
    for (const i of ev.wheelsOff) {
      this.hud.showToast(`Lost a wheel! (${['front left', 'front right', 'rear left', 'rear right'][i]}) · still drivable · repair at a garage`);
    }
    // Status changes (cosmetic).
    const key = v.damage.level.key;
    const order = ['good', 'moderate', 'severe', 'critical'];
    if (order.indexOf(key) > order.indexOf(this.lastLevel) && !ev.wheelsOff.length && !big.length) {
      const msg = { moderate: 'Dented — repair at a garage', severe: 'Badly damaged — repair at a garage', critical: 'Wrecked bodywork — still drivable' }[key];
      if (msg) this.hud.showToast(msg);
    }
    this.lastLevel = key;
  }

  /**
   * Parts and wheels that came off in a crash become real debris: rigid bodies that keep the car's speed, tumble
   * and settle on the road. Used for the player's car and the race rivals.
   */
  spawnParts(visual, vehicle, ev) {
    if (!ev.detached.length && !ev.wheelsOff.length) return;
    const lv = vehicle.body.linvel(), av = vehicle.body.angvel();
    const severity = Math.min(1, Math.max(0, (ev.dv - 1.6) / 16));
    const away = ev.worldNormal.clone().negate();
    const dv = visual.damage;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(vehicle.quaternion);
    // Small pieces first: a mirror knocked off its door flies on its own.
    const order = [...ev.detached].sort((a, b) => PANEL_NAMES.includes(a) - PANEL_NAMES.includes(b));
    for (const name of order) {
      const meshes = dv.detachedMeshes(name);
      if (!meshes.length) continue;
      if (name === 'exhaust') { // each pipe is its own piece
        for (const s of [-1, 1]) {
          const pipe = meshes.filter((m) => (m.position.x < -0.01 ? -1 : 1) === s);
          if (pipe.length) this.debris.spawn(pipe, lv, away, severity * 0.5, { frame: vehicle.quaternion, mass: 3, spin: 8, lift: 0.8 });
        }
        dv.hide(name);
        continue;
      }
      const side = /L$/.test(name) ? -1 : /R$/.test(name) ? 1 : 0;
      const push = side ? right.clone().multiplyScalar(side * (name.startsWith('mirror') ? 1 : 0.8)).addScaledVector(away, 0.5) : away;
      const c = meshes[0].getWorldPosition(new THREE.Vector3()).sub(vehicle.position);
      const vel = new THREE.Vector3(av.x, av.y, av.z).cross(c).add(lv);
      const door = name.startsWith('door'), lid = name === 'hood' || name === 'trunk';
      this.debris.spawn(meshes, vel, push, severity, {
        frame: vehicle.quaternion,
        mass: door ? 20 : lid ? 14 : name.endsWith('Bumper') ? 9 : name.startsWith('mirror') ? 1.2 : name.startsWith('plate') ? 0.4 : 8,
        spin: /^(mirror|plate)/.test(name) ? 12 : ev.kind === 'tear' ? 7 : 5,
        lift: ev.kind === 'tear' ? 3.5 : lid ? 2 : 1.2,
        frozen: (m) => dv.deadLight(m), // a lamp on a lost bumper goes dark
      });
      dv.hide(name);
      if (door || lid) this.audio.wheelOff(Math.max(0.3, severity) * 0.7);
    }
    for (const i of ev.wheelsOff) {
      const at = visual.wheelWorldPosition(i);
      this.debris.spawnWheel(visual, i, vehicle, away, severity);
      this.audio.wheelOff(severity);
      this.particles.sparks(at, away, lv, 0.8);
      this.particles.chunks(at, away, lv, 0x222222, 10);
    }
  }

  driveFromGarage(id, color, mode) {
    if (!this.career.owns(id)) return; // the garage only offers Drive for owned cars
    if (id !== this.vehicle.cfg.id || this.career.signature(id) !== this.vehicleSig) this.setPlayerCar(id, color); // new car, or new upgrades
    else this.carVisual.setColor(color);
    this.settings.set('car', id);
    if (mode === 'start') this.onStartRequested?.();
    else {
      this.hud.showToast(`${this.vehicle.cfg.name} ready`);
      this.menu.close();
    }
  }

  start() {
    this.started = true;
    this.audio.start();
    this.audio.setVolume(this.settings.get('volume'));
    this.setPaused(false);
  }

  setPaused(p) {
    this.paused = p;
    if (!this.started) return;
    if (p) this.audio.suspend();
    else this.audio.resume();
  }

  applySettings(s) {
    if (this.vehicle.handlingId !== (s.handling || DEFAULT_HANDLING)) this.vehicle.setHandling(s.handling || DEFAULT_HANDLING);
    const a = this.vehicle.assists;
    a.abs = s.abs;
    a.tcs = s.tcs;
    a.steering = s.steeringAssist;
    a.autoGearbox = s.autoGearbox;
    this.cameraRig.baseFov = s.fov;
    this.cameraRig.shakeEnabled = s.screenShake !== false;
    this.cameraRig.distanceScale = s.cameraDistance ?? 1;
    this.input.steerSensitivity = s.steerSensitivity ?? 1;
    this.vehicle.input.steerRate = s.steerSensitivity ?? 1;
    this.vehicle.input.steerReturn = s.steerCentering ?? 1;
    this.input.setBindings(s.keyBindings || {});
    this.hud?.setKeyHints((a) => keyName(this.input.bindings[a]?.[0]));
    this.hud?.setHandlingLabel((HANDLING[s.handling || DEFAULT_HANDLING]?.label || 'Easy').toUpperCase());
    this.sun.castShadow = s.shadows;
    const mapSize = { low: 1024, high: 2048, ultra: 4096 }[s.shadowQuality] || 2048;
    if (this.sun.shadow.mapSize.x !== mapSize) {
      this.sun.shadow.mapSize.set(mapSize, mapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null; // rebuilt at the new size on the next render
    }
    setSurfaceDetail(s.surfaceDetail);
    this.bloom.enabled = s.bloom;
    this.film.look = s.filmLook;
    this.film.blur = s.motionBlur;
    GFX.uLightMax.value = s.surfaceDetail === 'low' ? 3 : 8;
    this.atmosphere.setMode(s.timeOfDay ?? 'cycle');
    this.atmosphere.setWetness(s.wetRoads ?? 'auto');
    const vd = s.viewDistance ?? 1;
    this.scene.fog.near = 220 * vd;
    this.scene.fog.far = 1100 * vd;
    this.city.setView(vd);
    // Nothing past the fog is visible, so the far plane follows it (the sky dome is scaled to fit inside).
    const far = 1100 * vd + 80;
    if (this.camera.far !== far) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
      this.atmosphere.sky.scale.setScalar((far * 0.92) / 1500);
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * s.renderScale);
    this.audio.setVolume(s.volume, s.volumeEngine ?? 1, s.volumeEffects ?? 1);
    this.ui.style.setProperty('--hud', String(s.hudScale ?? 1));
    this.ui.querySelector('#minimap').classList.toggle('off', !s.minimap || this.inTestArea);
    if (this.inTestArea) this.savedDensity = TRAFFIC_DENSITY[s.traffic] ?? 30; // traffic stays off in the test area
    else this.traffic?.setDensity(TRAFFIC_DENSITY[s.traffic] ?? 30);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles?.setPixelScale(h * this.renderer.getPixelRatio(), this.camera.fov);
  }

  resetToSpawn() {
    this.events?.abandon(true);
    const { position, yaw } = this.spawnPose(this.vehicle.cfg);
    this.traffic.clearArea(position, 16);
    this.vehicle.reset(position, yaw);
    this.vehicle.nitro.refill();
    this.cameraRig.initialized = false;
  }

  fixedStep(dt) {
    this.traffic.preStep(dt);
    this.events?.preStep(dt);
    this.vehicle.step(dt);
    this.physics.step();
    this.vehicle.postStep();
    this.events?.postStep();
    this.traffic.postStep();
  }

  /** Pause menu: the event buttons show only while an event runs. */
  updateEventButtons() {
    const on = !!this.events?.active;
    this.ui.querySelector('#btn-event-restart').hidden = !on;
    this.ui.querySelector('#btn-event-quit').hidden = !on;
  }

  /** Go to (or come back from) the handling test area: traffic is paused while you are there. */
  toggleTestArea(force) {
    const to = force ?? !this.inTestArea;
    if (to === this.inTestArea) return;
    this.inTestArea = to;
    for (const o of this.cityObjects) o.visible = !to;
    const v = this.vehicle;
    if (to) {
      this.events.abandon(true);
      this.savedDensity = this.traffic.target;
      if (this.traffic.pursuit.active) this.traffic.endPursuit('escaped');
      this.traffic.setDensity(0);
      this.labReadout.reset();
      this.provingGround.resetCones();
      const s = this.provingGround.spawn;
      v.reset(new THREE.Vector3(s.position.x, restHeight(v.cfg) + 0.1, s.position.z), s.yaw);
      this.tireFX.clear();
      this.hud.showToast('Handling test area — M to pick a zone · T to return to the city');
    } else {
      this.traffic.setDensity(this.savedDensity ?? TRAFFIC_DENSITY[this.settings.get('traffic')] ?? 30);
      this.resetToSpawn();
      this.hud.setLab(null);
    }
    this.ui.querySelector('#minimap').classList.toggle('off', !this.settings.get('minimap') || this.inTestArea); // the city map means nothing out here
    this.cameraRig.initialized = false;
  }

  handleActions() {
    const inp = this.input;
    if (this.garage.isOpen) {
      if (inp.consume('pause')) this.garage.back();
      inp.pressed.clear();
      return;
    }
    if (inp.consume('pause')) this.menu.back();
    if (inp.consume('help')) this.menu.toggleHelp();
    if (inp.consume('map')) {
      if (this.menu.current === 'map') this.menu.back();
      else if (!this.menu.active && this.started && !this.inTestArea) this.menu.openMap();
      else if (!this.menu.active && this.started && this.inTestArea) this.openZonePicker();
    }
    if (inp.consume('telemetry')) this.settings.set('telemetry', !this.settings.get('telemetry'));
    if (this.paused) {
      inp.pressed.clear();
      return;
    }
    if (inp.consume('camera')) {
      this.cameraRig.next();
      this.hud.showToast(`Camera: ${this.cameraRig.label}`);
    }
    const zoom = (inp.consume('zoomOut') ? 1 : 0) - (inp.consume('zoomIn') ? 1 : 0) + (inp.zoomSteps || 0);
    inp.zoomSteps = 0;
    if (zoom) this.zoomCamera(zoom);
    if (inp.consume('interact')) this.interactions.press();
    if (inp.consume('testArea')) this.toggleTestArea();
    if (inp.consume('minimap')) {
      const on = !this.settings.get('minimap');
      this.settings.set('minimap', on);
      this.hud.showToast(on ? 'Minimap on' : 'Minimap off');
    }
    if (inp.consume('reset')) {
      if (!this.events.resetToCheckpoint()) this.vehicle.recover();
      this.cameraRig.initialized = false;
    }
    if (inp.consume('shiftUp')) {
      if (this.vehicle.assists.autoGearbox) this.hud.showToast('Manual shifting: disable Automatic gearbox in Settings');
      else this.vehicle.input.shiftUp = true;
    }
    if (inp.consume('shiftDown')) {
      if (!this.vehicle.assists.autoGearbox) this.vehicle.input.shiftDown = true;
    }
    if (inp.consume('signalLeft')) this.signals.press(-1);
    if (inp.consume('signalRight')) this.signals.press(1);
    if (inp.consume('hazard')) this.signals.toggleHazard();
    this.cameraRig.lookBack = inp.isHeld('lookBack');
  }

  /** Step the chase camera distance (+ = further), saved in the settings. */
  zoomCamera(steps) {
    if (this.cameraRig.isFirstPerson) return;
    const cur = this.settings.get('cameraDistance') ?? 1;
    const v = Math.round(Math.min(CAMERA_DISTANCE.max, Math.max(CAMERA_DISTANCE.min, cur + Math.sign(steps) * 0.1)) * 100) / 100;
    if (v !== cur) this.settings.set('cameraDistance', v);
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    let frameDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!(frameDt > 0)) frameDt = 1 / 60;
    frameDt = Math.min(frameDt, 0.1);
    this.fps += (1 / frameDt - this.fps) * 0.05;
    if (this.recorder.active) this.recorder.run(now);
    else {
      const times = this.film.times, t0 = performance.now();
      times.on = this.settings.get('telemetry');
      this.frame(frameDt);
      if (times.on) times.cpu += (performance.now() - t0 - times.cpu) * 0.05;
    }
    if (this.clip) this.offerClip();
  }

  /** Advance the game by frameDt seconds and draw it (a clip being filmed calls this several times per picture). */
  frame(frameDt) {
    this.input.menuMode = this.menu.active || this.garage.isOpen;
    const axes = this.input.poll();
    if (this.menu.active || this.garage.isOpen) {
      for (const ev of this.input.pollNav(frameDt)) {
        if (this.garage.isOpen) this.garage.nav(ev);
        else this.menu.nav(ev);
      }
    }
    this.handleActions();
    const vi = this.vehicle.input;
    if (!this.paused) {
      vi.throttle = axes.throttle;
      vi.brake = axes.brake;
      vi.steer = axes.steer;
      vi.handbrake = axes.handbrake;
      vi.boost = axes.boost;
      vi.analog = !!axes.analog;
      if (this.events.locked) {
        // Start countdown: held on the handbrake (the foot brake at a standstill would select reverse).
        vi.throttle = 0;
        vi.brake = 0;
        vi.handbrake = 1;
        vi.boost = false;
      }

      // Physics steps this frame (fixed 120 Hz, capped). Traffic and pedestrians advance by the same
      // simulated time, so the AI, its timers (pursuit escape, bus dwell) and the simplified cars stay in
      // step with the physical cars even when frames are slow.
      const dt = this.physics.dt;
      this.accumulator += frameDt;
      const steps = Math.min(MAX_STEPS_PER_FRAME, Math.floor(this.accumulator / dt));
      const simDt = steps * dt;
      if (simDt > 0) {
        this.traffic.update(simDt);
        this.peds.update(simDt);
      }
      const pur = this.traffic.pursuit;
      this.hud.setPursuit(pur);
      if (pur.active) {
        this.sirenTimer -= frameDt;
        if (this.sirenTimer <= 0) { this.sirenTimer = 2.7; this.audio.siren?.(pur.nearest); }
      }
      for (let i = 0; i < steps; i++) {
        this.fixedStep(dt);
        this.simTime = (this.simTime || 0) + dt; // simulated seconds (lags real time when frames are slow)
        this.accumulator -= dt;
      }
      if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0; // drop time instead of spiraling
      this.city.update(frameDt);
      this.checkStuck(frameDt);
      this.debris.update(frameDt);
      this.updateDamageFX(frameDt);
      this.tireFX.update(frameDt, this.vehicle);
      this.updateDirt(frameDt);
      this.events.update(frameDt, simDt);
      this.interactions.update(frameDt);
      this.checkParked();
      if (this.inTestArea) {
        this.provingGround.update();
        this.vehicle.fuel.refuel(); // the test area has free fuel, so measurements never run dry
        this.labReadout.update(frameDt, this.vehicle);
        this.hud.setLab(this.labReadout.lines(this.vehicle));
      }
      this.particles.update(frameDt);
    }
    if (this.paused) this.interactions.render(null);
    if (this.garage.isOpen) {
      this.screenFX.update(frameDt, 0, 0, false);
      withoutWorldLight(this.renderer, () => this.garage.render(this.renderer, frameDt));
      return;
    }
    const alpha = this.paused ? 1 : this.accumulator / this.physics.dt;

    const v0 = this.vehicle;
    v0.indicatorLit = this.signals.update(frameDt, v0.steerAngle / v0.cfg.maxSteerAngle);
    v0.indicator = this.signals.state;
    this.carVisual.update(alpha, frameDt);
    GFX.uFlood.value = this.inTestArea ? 1 : 0;
    const cars = this.events.run?.racers.length ? [...this.traffic.cars, ...this.events.run.racers.map((r) => ({ vehicle: r.veh }))] : this.traffic.cars;
    this.carLights.update({ visual: this.carVisual, vehicle: this.vehicle }, cars, alpha, this.camera.position);
    this.events.render(alpha, frameDt);
    this.peds.render(this.vehicle.position);
    const titleView = !this.started || (this.menu.current === 'title');
    this.carVisual.setCockpitMode(this.cameraRig.mode === 'cockpit' && !titleView);
    if (titleView) this.updateTitleCamera(frameDt);
    else {
      if (!this.paused) {
        const [lx, ly] = this.input.takeLook(frameDt);
        const k = this.settings.get('cameraSensitivity') ?? 1;
        this.cameraRig.look(lx * k, ly * k);
      }
      this.cameraRig.update(frameDt, this.vehicle, this.carVisual);
    }
    this.city.updateLod(this.camera);
    this.camera.updateMatrixWorld();
    this.trafficRenderer.update(this.traffic.cars, alpha, frameDt, this.camera); // after the camera: only what it can see
    this.drawOrder.update(this.camera);
    this.atmosphere.update(frameDt, this.camera, this.carVisual.group.position, !this.paused);

    this.hud.update(frameDt, this.vehicle, this.cameraRig.label, this.fps);
    if (this.started && !titleView) this.updateSkills(frameDt);
    this.hud.setMoney(this.wallet.money);
    this.hud.setObjective(this.objective());
    if (this.started && !titleView) {
      if (!this.paused) this.nav.update(frameDt, this.vehicle, this.inTestArea);
      if (this.settings.get('minimap') && !this.inTestArea && !this.menu.active) {
        const pose = this.playerPose();
        const police = this.traffic.police.blips();
        const route = this.events.minimapRoute() || (this.nav.dest ? { points: this.nav.route?.points, dest: this.nav.dest } : null);
        this.minimap.draw(frameDt, pose, route, police, this.events.tokenDots());
      }
    }
    this.screenFX.update(frameDt, this.vehicle.kmh, this.paused ? 0 : this.vehicle.nitro.level, this.started && !this.paused);
    if (!this.paused) this.audio.update(this.vehicle);
    this.drawFrame(alpha, this.paused ? 0 : Math.min(frameDt, MAX_STEPS_PER_FRAME * this.physics.dt), cars);
  }

  /** The picture of this frame, with the film finish. dt: how far the game moved on; cars: everyone but the player. */
  drawFrame(alpha, dt, cars) {
    const { camera, film, recorder } = this, shot = recorder.shot, car = this.carVisual, seat = this.cameraRig.isFirstPerson;
    recorder.hold(camera, car.group, seat);
    film.track(camera, cars, alpha, dt);
    if (!shot) film.render(this.scene, camera, car, seat);
    else if (shot.open) film.expose(this.scene, camera, car, seat, shot.i, shot.n);
    recorder.release(camera);
  }

  /** Film a clip of the drive (pause menu). It ends with the pause menu, the REC button or after a minute. */
  async recordClip() {
    if (!(await this.recorder.start())) this.hud.showToast('This browser cannot record video');
  }

  /** A clip is finished: ask what to do with it, once no other dialog (a race result, the garage) is in the way. */
  offerClip() {
    const { clip, menu } = this;
    if (!clip || this.garage.isOpen || menu.current === 'dialog') return;
    const leave = () => { this.clip = null; if (menu.stack.length > 1) menu.pop(); else menu.close(); };
    const mb = clip.blob.size / 1e6;
    menu.showDialog({
      title: 'YOUR CLIP',
      text: `${clip.seconds.toFixed(1)} s · ${clip.width} × ${clip.height} · ${mb < 1 ? '< 1' : Math.round(mb)} MB`,
      back: false,
      items: [
        { id: 'btn-clip-save', label: 'Save clip', primary: true, fn: async () => {
          const problem = await saveFile(clip.name, clip.blob);
          if (problem) { this.hud.showToast(problem); return; }
          this.hud.showToast(`Clip saved: ${clip.name}`);
          leave();
        } },
        { id: 'btn-clip-discard', label: 'Discard clip', fn: leave },
      ],
    });
  }

  /** Road grime builds up slowly on tarmac and quickly off-road (grass, dirt). */
  updateDirt(dt) {
    const v = this.vehicle;
    const speed = Math.abs(v.forwardSpeed);
    if (speed < 0.5 || this.inTestArea) return;
    let off = 0, n = 0;
    for (const w of v.wheels) if (w.contact) { n++; if (w.surface && w.surface.name !== 'asphalt' && w.surface.name !== 'concrete') off++; }
    if (!n) return;
    const rate = (off / n) * 0.0011 + 0.00002; // per metre
    const before = v.dirt;
    v.dirt = Math.min(1, v.dirt + speed * dt * rate);
    if (Math.floor(v.dirt * 50) !== Math.floor(before * 50)) this.carVisual.setDirt(v.dirt);
  }

  /** Leave a parking bay: the saved spot is forgotten once you drive away from it. */
  checkParked() {
    const pk = this.settings.get('parked');
    if (!pk) return;
    const p = this.vehicle.position;
    if (pk.car !== this.vehicle.cfg.id || Math.hypot(p.x - pk.x, p.z - pk.z) > 25) this.settings.set('parked', null);
  }

  parkCar(zone, fit) {
    const p = this.vehicle.position;
    this.settings.set('parked', { place: zone.place.id, bay: zone.bay, car: this.vehicle.cfg.id, x: p.x, z: p.z, yaw: this.playerPose().yaw });
    this.hud.showToast(`Parked in bay ${zone.bay} · ${fit.score}% neat · your car will wait here`);
  }

  /** At a garage: open the garage screen, or travel to another garage. */
  openGarageService(place) {
    const p = this.vehicle.position;
    const others = PLACES.filter((q) => q.kind === 'garage' && q.id !== place.id);
    this.menu.showDialog({
      title: place.name.toUpperCase(),
      text: 'Change your car, paint and wheels, or drive out of another garage.',
      items: [
        { id: 'btn-svc-garage', label: 'Open garage', sub: '· cars, paint, wheels', primary: true, fn: () => { this.menu.hideAll(); this.garage.open('world'); } },
        ...others.map((q) => ({ label: `Travel to ${q.name}`, sub: `· ${this.nav.fmt(Math.hypot(q.x - p.x, q.z - p.z))}`, fn: () => this.travelTo(q) })),
      ],
    });
  }

  /** In the test area: jump to one of its zones (straight, parking, U-turn, slalom, intersection, fast corner). */
  openZonePicker() {
    this.menu.showDialog({
      title: 'TEST AREA',
      text: 'Start at one of the test zones. Cones are put back up.',
      items: this.provingGround.zones().map((z, i) => ({ id: `btn-zone-${z.id}`, label: z.name, primary: i === 0, fn: () => this.goToZone(z.id) })),
    });
  }

  goToZone(id) {
    const z = this.provingGround.zones().find((q) => q.id === id);
    if (!z) return;
    this.vehicle.reset(new THREE.Vector3(z.x, restHeight(this.vehicle.cfg) + 0.1, z.z), z.yaw);
    this.provingGround.resetCones();
    this.labReadout.reset();
    this.tireFX.clear();
    this.cameraRig.initialized = false;
    this.accumulator = 0;
    this.menu.close();
    this.hud.showToast(z.name);
  }

  /** Fast travel to a place: the car appears in its zone, facing the road. */
  travelTo(place) {
    this.events.abandon(true);
    const z = place.zones[0];
    const yaw = Math.atan2(place.normal.x, place.normal.z);
    this.vehicle.reset(new THREE.Vector3(z.x, restHeight(this.vehicle.cfg) + 0.1, z.z), yaw);
    this.traffic.clearArea(this.vehicle.position, 12);
    this.cameraRig.initialized = false;
    this.accumulator = 0;
    this.menu.close();
    this.hud.showToast(`Welcome to ${place.name}`);
  }

  /** Player position and heading for the maps (yaw 0 = north / -z). */
  /** Skill combos from the real car state; near misses against nearby traffic. */
  updateSkills(dt) {
    const v = this.vehicle;
    const driving = !this.paused && !this.menu.active && !this.inTestArea && !v.damage.failed;
    if (this.paused || this.menu.active) { this.hud.setCombo(this.skills.combo, 0); return; }
    let down = 0;
    for (const w of v.wheels) if (w.contact) down++;
    const up = this._up || (this._up = new THREE.Vector3());
    up.set(0, 1, 0).applyQuaternion(v.quaternion);
    const speed = Math.abs(v.forwardSpeed);
    this.skills.update(dt, { speed: v.speed, slip: v.forwardSpeed > 0 ? v.bodySlipAngle : 0, wheelsDown: down, upright: up.y, alive: driving });
    if (driving && speed > 12) {
      const pose = this.playerPose();
      const lv = v.body.linvel();
      const he = v.cfg.chassisHalfExtents;
      const near = this._near || (this._near = []);
      near.length = 0;
      const f = this._fwd || (this._fwd = new THREE.Vector3());
      for (const c of this.traffic.cars) {
        const cp = c.vehicle.position;
        if ((cp.x - pose.x) ** 2 + (cp.z - pose.z) ** 2 > 144) continue;
        f.set(0, 0, -1).applyQuaternion(c.vehicle.quaternion);
        const cv = c.agent.vel || c.vehicle.body?.linvel?.() || { x: 0, z: 0 };
        near.push({ key: c, x: cp.x, z: cp.z, yaw: Math.atan2(-f.x, -f.z), vx: cv.x, vz: cv.z, hw: c.agent.halfWidth, hl: c.agent.halfLength });
      }
      if (near.length) this.skills.checkNearMiss({ ...pose, vx: lv.x, vz: lv.z, hw: he[0], hl: he[2] }, near);
    }
    this.hud.setCombo(this.skills.combo, dt);
  }

  /** What the objective card shows: the running event, a pursuit, the GPS route, or free roam. */
  objective() {
    if (!this.started || this.inTestArea) return null;
    if (this.events.active) return this.events.objective();
    if (this.traffic.pursuit.active) return { title: 'Police pursuit', text: 'Lose the police', sub: 'Get out of their view cones and stay hidden, or stop to give up' };
    const mapKey = keyName(this.input.bindings.map?.[0]);
    if (this.nav.dest) return { title: 'GPS route', text: `Drive to ${this.nav.dest.name}`, sub: 'Follow the line on the minimap', key: mapKey, keyLabel: 'MAP' };
    return { title: 'Free roam', text: 'Find an event marker', sub: 'Races, challenges and jobs are on the map · slides and near misses pay too', key: mapKey, keyLabel: 'MAP' };
  }

  playerPose() {
    const v = this.vehicle;
    const p = v.position;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(v.quaternion);
    return { x: p.x, z: p.z, yaw: Math.atan2(-f.x, -f.z), speed: Math.abs(v.forwardSpeed) };
  }

  /** Behind the title screen: a slow orbit around the player's car. */
  updateTitleCamera(dt) {
    this.titleAngle = (this.titleAngle ?? 0.9) + dt * 0.12;
    const p = this.carVisual.group.position;
    const a = this.titleAngle, r = 8.5;
    this.camera.position.set(p.x + Math.sin(a) * r, p.y + 2.4, p.z + Math.cos(a) * r);
    this.camera.lookAt(p.x, p.y + 0.6, p.z);
    if (this.camera.fov !== 50) { this.camera.fov = 50; this.camera.updateProjectionMatrix(); }
    this.cameraRig.initialized = false;
    this.cameraRig.fov = this.cameraRig.baseFov;
  }

  /** Pause the drive and go back to the main menu (Play resumes where you left off). */
  quitToTitle() {
    this.setPaused(true);
    this.menu.showTitle();
    this.updateTitleInfo();
  }

  updateTitleInfo() {
    const el = this.ui.querySelector('#title-car-name');
    if (el) el.textContent = this.vehicle.cfg.name;
    const play = this.ui.querySelector('#btn-start b');
    if (play) play.textContent = this.started ? 'Continue' : 'Play';
  }

  /** Continuous damage effects: a corner riding on its hub grinds the road with sparks. */
  updateDamageFX(dt) {
    const v = this.vehicle, d = v.damage;
    this.cameraRig.vibration = d.wheelsOff ? 0.25 : 0;
    if (!d.wheelsOff || v.speed < 2) return;
    this.hubFx = (this.hubFx || 0) + dt;
    if (this.hubFx < 0.06) return;
    this.hubFx = 0;
    const lv = v.body.linvel(), base = { x: lv.x, y: lv.y, z: lv.z };
    const k = Math.min(1, v.speed / 25);
    for (let i = 0; i < 4; i++) {
      if (!d.wheelOff[i] || !v.wheels[i].contact) continue;
      const p = this.carVisual.wheelWorldPosition(i);
      p.y -= v.cfg.wheelRadius * 0.68;
      this.particles.sparks(p, new THREE.Vector3(0, 1, 0), base, 0.12 + 0.3 * k);
      this.audio.scrape(0.3 + 0.6 * k);
    }
  }

  /** In the canal or the sea: after a moment the car is towed back to the nearest city street. */
  checkWater(dt) {
    const v = this.vehicle;
    if (this.inTestArea || v.position.y > SEA_Y - 0.1) { this.waterTimer = 0; return; }
    this.waterTimer = (this.waterTimer || 0) + dt;
    if (this.waterTimer < 1.2) return;
    this.waterTimer = 0;
    const p = v.position;
    const cx = Math.max(-HALF, Math.min(HALF, p.x)), cz = Math.max(-HALF, Math.min(HALF, p.z));
    const snap = (c) => lineAt(Math.max(0, Math.min(GRID, Math.round((c + HALF) / PITCH))));
    const sx = snap(cx), sz = snap(cz);
    // Onto the nearer road, in its right-hand lane, heading back into the city.
    const onX = Math.abs(sx - cx) < Math.abs(sz - cz);
    const x = onX ? sx + 2 * (cz > 0 ? 1 : -1) : cx, z = onX ? cz : sz + 2 * (cx > 0 ? -1 : 1);
    const yaw = onX ? (cz > 0 ? 0 : Math.PI) : (cx > 0 ? Math.PI / 2 : -Math.PI / 2);
    this.traffic?.clearArea({ x, z }, 12);
    v.reset(new THREE.Vector3(x, restHeight(v.cfg) + 0.3, z), yaw);
    this.cameraRig.initialized = false;
    this.hud.showToast('Fished out of the water');
  }

  checkStuck(dt) {
    this.checkWater(dt);
    const v = this.vehicle;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(v.quaternion);
    if (up.y < 0.3 && v.speed < 2) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 1.5) {
        this.hud.showToast('Upside down — press R to recover');
        this.stuckTimer = -2;
      }
    } else if (this.stuckTimer > 0) this.stuckTimer = 0;

    // Pushed into a building or wall (the chassis overlapping solid scenery): the solver would only free it slowly
    // and the car can end up wedged, so after half a second it is lifted out to the nearest clear spot.
    this.penCheck = (this.penCheck || 0) + dt;
    if (this.penCheck >= 0.1) {
      const depth = v.scenePenetration();
      this.penTimer = depth > 0.25 ? (this.penTimer || 0) + this.penCheck : 0;
      this.penCheck = 0;
      if (this.penTimer > 0.5) {
        this.penTimer = 0;
        v.recover();
        this.cameraRig.initialized = false;
        this.hud.showToast('Freed from the obstacle');
      }
    }
    // Wedged: pedal held but the car has not moved for a while (not on its roof, not in the air).
    if (v.throttle > 0.5 && v.speed < 0.4 && !v.airborne && up.y > 0.5) {
      this.wedgeTimer = (this.wedgeTimer || 0) + dt;
      if (this.wedgeTimer > 3) {
        this.hud.showToast('Stuck? Press R to recover');
        this.wedgeTimer = -4;
      }
    } else if (this.wedgeTimer > 0) this.wedgeTimer = 0;
  }
}
