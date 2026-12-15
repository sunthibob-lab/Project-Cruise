import * as THREE from 'three';
import { PhysicsWorld } from '../physics/PhysicsWorld.js';
import { Vehicle } from '../vehicle/Vehicle.js';
import { CarVisual } from '../vehicle/CarVisual.js';
import { CAR_BY_ID, DEFAULT_CAR, restHeight } from '../vehicle/Cars.js';
import { City, GRID } from '../world/City.js';
import { TrafficSystem } from '../traffic/TrafficSystem.js';
import { TrafficRenderer } from '../traffic/TrafficRenderer.js';
import { CameraRig } from '../camera/CameraRig.js';
import { Input } from './Input.js';
import { HUD } from '../ui/HUD.js';
import { Menu } from '../ui/Menu.js';
import { Settings } from '../ui/Settings.js';
import { EngineAudio } from '../audio/EngineAudio.js';
import { Garage } from '../ui/Garage.js';
import { ScreenFX } from '../fx/ScreenFX.js';

const MAX_STEPS_PER_FRAME = 8;
const TRAFFIC_DENSITY = { off: 0, light: 12, normal: 24, heavy: 40 };

function makeSky() {
  const geo = new THREE.SphereGeometry(1500, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x3f8fd8) },
      horizon: { value: new THREE.Color(0xd6e7f2) },
      ground: { value: new THREE.Color(0x9fb0a0) },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; varying vec3 vDir;
      void main(){ float h = vDir.y; vec3 c = h > 0.0 ? mix(horizon, top, pow(min(1.0, h * 1.6), 0.7)) : mix(horizon, ground, min(1.0, -h * 6.0));
      gl_FragColor = vec4(c, 1.0); }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  return sky;
}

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
  }

  async init() {
    // ---- Renderer ----
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xc9dcea, 180, 820);
    this.scene.add(makeSky());

    this.camera = new THREE.PerspectiveCamera(68, 1, 0.08, 2000);

    const hemi = new THREE.HemisphereLight(0xd6ecff, 0x7a8a62, 1.1);
    this.scene.add(hemi);
    const sun = (this.sun = new THREE.DirectionalLight(0xfff0dc, 2.6));
    this.sunOffset = new THREE.Vector3(-60, 110, 45);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 320;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun, sun.target);

    // ---- Physics + world ----
    this.physics = await PhysicsWorld.create();
    this.city = new City(this.scene, this.physics);
    this.spawn = this.city.spawnPoint();
    const carId = CAR_BY_ID[this.settings.get('car')] ? this.settings.get('car') : DEFAULT_CAR;
    this.setPlayerCar(carId, this.carColor(carId));

    // ---- Traffic ----
    this.traffic = new TrafficSystem(this.physics, { roadLines: this.city.roadLines, grid: GRID }, this.city.trafficLights, this.vehicle);
    this.trafficRenderer = new TrafficRenderer(this.scene);
    this.traffic.setDensity(TRAFFIC_DENSITY[this.settings.get('traffic')] ?? 24);
    this.traffic.fill();

    // ---- Systems ----
    this.cameraRig = new CameraRig(this.camera, this.physics);
    this.input = new Input();
    this.audio = new EngineAudio();
    this.hud = new HUD(this.ui, this.settings, this.vehicle.cfg.redlineRpm);
    this.hud.setRedline(this.vehicle.cfg.redlineRpm, this.vehicle.cfg.limiterRpm);
    this.audio.setProfile(this.vehicle.cfg.sound);
    this.screenFX = new ScreenFX(document.getElementById('fx'), document.getElementById('boost-vignette'));
    this.menu = new Menu(this.ui, this.settings, {
      onPause: (p) => this.setPaused(p),
      onReset: () => this.resetToSpawn(),
      onGarage: () => this.garage.open('pause'),
    });
    this.garage = new Garage(this.ui, this.settings, {
      onDrive: (id, color, mode) => this.driveFromGarage(id, color, mode),
      onBack: (mode) => { if (mode === 'pause') this.menu.reshow(); },
    });
    // On-screen BOOST button (hold).
    const boostBtn = this.ui.querySelector('#boost');
    const setUiBoost = (on) => (e) => { this.input.uiBoost = on; if (on) e.preventDefault(); };
    boostBtn.addEventListener('pointerdown', setUiBoost(true));
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) boostBtn.addEventListener(ev, setUiBoost(false));
    this.settings.onChange((k, v, all) => {
      if (k === 'car' || k === 'carColors') return;
      this.applySettings(all);
    });
    this.traffic.onHorn = (dist) => this.audio.horn(dist);
    this.physics.onContactForce((c1, c2, force) => {
      if (c1 === this.vehicle.collider || c2 === this.vehicle.collider) this.audio.crash(force);
    });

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
  setPlayerCar(id, color) {
    const cfg = CAR_BY_ID[id] || CAR_BY_ID[DEFAULT_CAR];
    const old = this.vehicle;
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
      this.physics.removeBody(old.body);
      this.scene.remove(this.carVisual.group);
      this.carVisual.dispose();
    }
    const v = (this.vehicle = new Vehicle(this.physics, cfg, pose.position, pose.yaw));
    this.carVisual = new CarVisual(v, color);
    this.scene.add(this.carVisual.group);
    this.traffic?.setPlayer(v);
    if (this.hud) {
      this.hud.setRedline(cfg.redlineRpm, cfg.limiterRpm);
      this.audio.setProfile(cfg.sound);
      this.applySettings(this.settings.values);
    }
    if (this.cameraRig) this.cameraRig.initialized = false;
    this.accumulator = 0;
  }

  driveFromGarage(id, color, mode) {
    if (id !== this.vehicle.cfg.id) this.setPlayerCar(id, color);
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
    const a = this.vehicle.assists;
    a.abs = s.abs;
    a.tcs = s.tcs;
    a.steering = s.steeringAssist;
    a.autoGearbox = s.autoGearbox;
    this.cameraRig.baseFov = s.fov;
    this.sun.castShadow = s.shadows;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * s.renderScale);
    this.audio.setVolume(s.volume);
    this.traffic?.setDensity(TRAFFIC_DENSITY[s.traffic] ?? 24);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  resetToSpawn() {
    const { position, yaw } = this.spawnPose(this.vehicle.cfg);
    this.traffic.clearArea(position, 16);
    this.vehicle.reset(position, yaw);
    this.vehicle.nitro.refill();
    this.cameraRig.initialized = false;
  }

  fixedStep(dt) {
    this.traffic.preStep(dt);
    this.vehicle.step(dt);
    this.physics.step();
    this.vehicle.postStep();
    this.traffic.postStep();
  }

  handleActions() {
    const inp = this.input;
    if (this.garage.isOpen) {
      if (inp.consume('pause')) this.garage.back();
      inp.pressed.clear();
      return;
    }
    if (inp.consume('pause')) {
      if (this.started) this.menu.back();
    }
    if (inp.consume('help')) this.menu.toggleHelp();
    if (inp.consume('telemetry')) this.settings.set('telemetry', !this.settings.get('telemetry'));
    if (this.paused) {
      inp.pressed.clear();
      return;
    }
    if (inp.consume('camera')) {
      this.cameraRig.next();
      this.hud.showToast(`Camera: ${this.cameraRig.label}`);
    }
    if (inp.consume('reset')) {
      this.vehicle.recover();
      this.cameraRig.initialized = false;
    }
    if (inp.consume('shiftUp')) {
      if (this.vehicle.assists.autoGearbox) this.hud.showToast('Manual shifting: disable Automatic gearbox in Settings');
      else this.vehicle.input.shiftUp = true;
    }
    if (inp.consume('shiftDown')) {
      if (!this.vehicle.assists.autoGearbox) this.vehicle.input.shiftDown = true;
    }
    this.cameraRig.lookBack = inp.isHeld('lookBack');
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    let frameDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!(frameDt > 0)) frameDt = 1 / 60;
    frameDt = Math.min(frameDt, 0.1);
    this.fps += (1 / frameDt - this.fps) * 0.05;

    const axes = this.input.poll();
    this.handleActions();
    const vi = this.vehicle.input;
    if (!this.paused) {
      vi.throttle = axes.throttle;
      vi.brake = axes.brake;
      vi.steer = axes.steer;
      vi.handbrake = axes.handbrake;
      vi.boost = axes.boost;

      this.traffic.update(frameDt);
      const dt = this.physics.dt;
      this.accumulator += frameDt;
      let steps = 0;
      while (this.accumulator >= dt && steps < MAX_STEPS_PER_FRAME) {
        this.fixedStep(dt);
        this.accumulator -= dt;
        steps++;
      }
      if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0; // drop time instead of spiraling
      this.city.update(frameDt);
      this.checkStuck(frameDt);
    }
    if (this.garage.isOpen) {
      this.screenFX.update(frameDt, 0, 0, false);
      this.garage.render(this.renderer, frameDt);
      return;
    }
    const alpha = this.paused ? 1 : this.accumulator / this.physics.dt;

    this.carVisual.update(alpha);
    this.trafficRenderer.update(this.traffic.cars, alpha);
    this.carVisual.setCockpitMode(this.cameraRig.mode === 'cockpit');
    this.cameraRig.update(frameDt, this.vehicle, this.carVisual);

    // Shadow camera follows the car.
    const p = this.carVisual.group.position;
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).add(this.sunOffset);

    this.hud.update(frameDt, this.vehicle, this.cameraRig.label, this.fps);
    this.screenFX.update(frameDt, this.vehicle.kmh, this.paused ? 0 : this.vehicle.nitro.level, this.started && !this.paused);
    if (!this.paused) this.audio.update(this.vehicle);
    this.renderer.render(this.scene, this.camera);
  }

  checkStuck(dt) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.vehicle.quaternion);
    if (up.y < 0.3 && this.vehicle.speed < 2) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 1.5) {
        this.hud.showToast('Upside down — press R to recover');
        this.stuckTimer = -2;
      }
    } else if (this.stuckTimer > 0) this.stuckTimer = 0;
  }
}
