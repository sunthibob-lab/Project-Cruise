const KEY = 'project-cruise-settings-v1';

/** Graphics quality presets: each sets the individual graphics options below. */
export const GRAPHICS_PRESETS = {
  low: { shadows: false, shadowQuality: 'low', renderScale: 0.75, viewDistance: 0.7, surfaceDetail: 'low', bloom: false, filmLook: false, motionBlur: false },
  medium: { shadows: true, shadowQuality: 'low', renderScale: 0.9, viewDistance: 0.85, surfaceDetail: 'medium', bloom: true, filmLook: true, motionBlur: true },
  high: { shadows: true, shadowQuality: 'high', renderScale: 1, viewDistance: 1, surfaceDetail: 'high', bloom: true, filmLook: true, motionBlur: true },
  ultra: { shadows: true, shadowQuality: 'ultra', renderScale: 1.25, viewDistance: 1.25, surfaceDetail: 'ultra', bloom: true, filmLook: true, motionBlur: true },
};
export const PRESET_KEYS = ['shadows', 'shadowQuality', 'renderScale', 'viewDistance', 'surfaceDetail', 'bloom', 'filmLook', 'motionBlur'];

export const DEFAULTS = {
  // Driving
  handling: 'easy', // Easy (default) / Normal / Simulation (src/vehicle/Handling.js)
  handlingRev: 2, // bumped when the default preset changed to Easy (see the migration below)
  abs: true,
  tcs: true,
  steeringAssist: true,
  autoGearbox: true,
  steerSensitivity: 1,
  steerCentering: 1,
  traffic: 'normal',
  // Camera
  fov: 68,
  cameraSensitivity: 1,
  cameraDistance: 1, // chase camera distance multiplier (CAMERA_DISTANCE in CameraRig.js)
  screenShake: true,
  // Graphics
  graphics: 'high',
  ...GRAPHICS_PRESETS.high,
  surfaceDetail: 'high',
  lightRev: 1, // bumped when the default light changed to night (see the migration below)
  timeOfDay: 'night', // cycle / day / sunset / night (src/gfx/Atmosphere.js); looks only
  wetRoads: 'auto', // auto / dry / wet; looks only
  // Audio
  volume: 0.6,
  volumeEngine: 1,
  volumeEffects: 1,
  // Interface
  units: 'kmh',
  hudScale: 1,
  minimap: true,
  telemetry: false,
  // Controls: { action: [code, code] } overrides of the default key bindings
  keyBindings: {},
  // Garage
  car: 'starter',
  carColors: {},
  carWheels: {},
  carFinishes: {},
  favorites: [],
  parked: null, // { place, bay, car, x, z, yaw }: where the car was left in a parking bay
};

/** Persistent settings (localStorage) with change listeners. */
export class Settings {
  constructor() {
    let stored = {};
    try {
      stored = JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch {
      stored = {};
    }
    // Settings saved before Easy became the default carry handling 'normal' only because
    // that was the old default: move them to Easy once (a later choice of Normal is kept).
    if (stored.handling && !stored.handlingRev) {
      const easy = { handling: 'easy', abs: true, tcs: true, steeringAssist: true };
      if (stored.handling === 'normal') Object.assign(stored, easy);
    }
    // The city is lit for the night now: settings saved before that move to it once (a later choice is kept).
    if (!stored.lightRev) delete stored.timeOfDay;
    // Options newer than the saved settings follow the saved quality preset.
    for (const k of ['bloom', 'filmLook', 'motionBlur']) if (stored[k] === undefined && GRAPHICS_PRESETS[stored.graphics]) stored[k] = GRAPHICS_PRESETS[stored.graphics][k];
    this.values = { ...DEFAULTS, ...stored, handlingRev: DEFAULTS.handlingRev, lightRev: DEFAULTS.lightRev };
    this.listeners = [];
  }

  get(k) {
    return this.values[k];
  }

  set(k, v) {
    this.values[k] = v;
    this.save();
    for (const fn of this.listeners) fn(k, v, this.values);
  }

  /** Set several values, then notify once per key. */
  setMany(obj) {
    Object.assign(this.values, obj);
    this.save();
    for (const [k, v] of Object.entries(obj)) for (const fn of this.listeners) fn(k, v, this.values);
  }

  /** Put the given keys (default: everything except garage choices) back to their defaults. */
  reset(keys) {
    const ks = keys || Object.keys(DEFAULTS).filter((k) => !['car', 'carColors', 'carWheels', 'carFinishes', 'favorites', 'parked'].includes(k));
    const obj = {};
    for (const k of ks) obj[k] = structuredClone(DEFAULTS[k]);
    this.setMany(obj);
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.values));
    } catch {
      /* storage unavailable (private mode) - settings stay in memory */
    }
  }

  onChange(fn) {
    this.listeners.push(fn);
    fn(null, null, this.values);
  }
}
