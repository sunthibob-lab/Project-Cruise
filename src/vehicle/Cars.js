import { SPORT_COUPE } from './VehicleConfig.js';

/**
 * The player's garage: five cars, each a complete physics configuration
 * (same Vehicle model as everything else), a body design for CarVisual,
 * an engine sound profile and a nitro setup.
 *
 * Top speeds are enforced the way real cars do it: gearing that tops out a
 * little above the target, plus an electronic limiter at the target.
 * Acceleration, grip and braking come from torque curves, mass, tires and
 * brakes, and are measured by `npm run bench:cars` (see car-stats.json).
 */

const RPM_PER_RADS = 60 / (2 * Math.PI);

const derive = (base, over) => ({
  ...base,
  ...over,
  tire: { ...base.tire, ...(over.tire || {}) },
});

/** Final drive so that top gear hits the limiter at `headroom` x the target speed. */
function finalDriveFor(cfg, headroom = 1.1) {
  const v = (cfg.topSpeedKmh / 3.6) * headroom;
  const topRatio = cfg.gearRatios[cfg.gearRatios.length - 1];
  return (cfg.limiterRpm / RPM_PER_RADS) * cfg.wheelRadius / (v * topRatio);
}

/** Height of the body origin above flat ground with the car at rest. */
export function restHeight(cfg) {
  const load = (cfg.mass * 9.81) / 4;
  const comp = Math.min(cfg.suspensionMaxCompression, load / cfg.springRate[0]);
  return -(cfg.wheelMounts[0][1] - (cfg.suspensionRestLength - comp) - cfg.wheelRadius);
}

// Steering and tire defaults shared by the player's cars (traffic keeps the VehicleConfig values):
//  - more lock at parking speeds and more Ackermann, so the inside wheel turns tighter and the front
//    tires don't scrub in a U-turn;
//  - the grip-limited lock lets the front tires work up to ~60% of their peak slip angle in slow and
//    medium corners (it used to be ~36%), so a held key turns as tightly as the tires allow;
//  - a sharper low-speed tire (slip is regularised below 2.2 m/s instead of 3.5 m/s), so creeping and
//    parking respond at once instead of the car skating wide;
//  - quicker centring when the key is released.
const PLAYER_STEERING = {
  maxSteerAngle: 0.76, // ~43.5 deg at full lock (was 0.68)
  ackermann: 0.85, // was 0.6
  steerSlipAllowance: 0.6, // was 0.36
  steerAuthority: 1.0,
  steerReturnSpeed: 4.6, // wheel units per second when released (was effectively 3.5)
};

function car(base, over) {
  const cfg = derive(base, { ...PLAYER_STEERING, ...over, tire: { lowSpeedRef: 2.2, ...(over.tire || {}) } });
  cfg.finalDrive = finalDriveFor(cfg);
  cfg.autoUpshiftRpm = cfg.redlineRpm - 300;
  return cfg;
}

// ---------------------------------------------------------------------------
// 1. Starter Coupe: modest FWD four-cylinder, softish, forgiving.
// ---------------------------------------------------------------------------
const STARTER = car(SPORT_COUPE, {
  id: 'starter',
  // Handling: gentle understeer, predictable and easy to catch; slides are short-lived (front drive).
  steerAuthority: 1.0,
  driftHoldAngle: 0.22,
  reverseTopKmh: 36,
  rearTire: { slideHeatDrop: 0.1, shapeC: 1.35 },
  toughness: 1,
  name: 'Starter Coupe',
  tagline: 'Balanced, forgiving front-drive coupe',
  mass: 1260,
  drive: 'FWD',
  topSpeedKmh: 160,
  idleRpm: 850,
  redlineRpm: 6500,
  limiterRpm: 6700,
  torqueCurve: [[0, 135], [1000, 168], [2000, 192], [3000, 208], [4000, 215], [4800, 212], [5600, 200], [6400, 178], [7000, 145]],
  gearRatios: [3.45, 1.95, 1.36, 1.03, 0.81],
  springRate: [33000, 33000, 30000, 30000],
  damperBump: [2400, 2400, 2200, 2200],
  damperRebound: [3300, 3300, 3100, 3100],
  antiRollFront: 9000,
  antiRollRear: 5500,
  tire: { mu: 1.15, muLongScale: 0.913 }, // lateral grip +15%, mu x muLongScale keeps braking and traction at 1.05
  frontGripScale: 1.0,
  rearGripScale: 1.12,
  steerLatAccelTarget: 11.2,
  lsdLockTorque: 40,
  brakeTorqueFront: 2100,
  brakeTorqueRear: 1150,
  dragCoefficient: 0.4,
  downforceCoefficient: 0.1,
  boost: { torque: 1.55, duration: 4.5, rechargeTime: 15 },
  fuel: { tank: 50, full: 0.09 },
  sound: { cylinders: 4, tone: 0.9, gain: 1, sub: 0.45, bright: 0.06 },
  colors: [0xd8342c, 0x2f7fe0, 0xf2c230, 0x2bb673, 0xeef0f2, 0x2a2d34],
  steerSpeed: 5.2,
  steerSpeedHighSpeed: 1.6,
  maxSteerAngle: 0.78,
  design: 'coupe',
});

// ---------------------------------------------------------------------------
// 2. Street Racer: light, high-revving turbo four, sharp RWD chassis.
// ---------------------------------------------------------------------------
const STREET = car(SPORT_COUPE, {
  id: 'street',
  // Handling: quick turn-in (short tire relaxation, fast rack), neutral balance, keeps a slide going on power.
  steerAuthority: 1.0,
  driftHoldAngle: 0.3,
  reverseTopKmh: 40,
  rearTire: { slideHeatDrop: 0.4, shapeC: 1.4, relaxLength: 0.32 }, // a rear that has been sliding stays loose: power slides hold
  toughness: 0.9,
  name: 'Street Racer',
  tagline: 'Light, high-revving tuner with a sharp front end',
  mass: 1120,
  centerOfMass: [0, -0.2, 0.08],
  chassisHalfExtents: [0.91, 0.33, 2.08],
  chassisOffset: [0, 0.1, 0.02],
  wheelRadius: 0.33,
  wheelWidth: 0.25,
  wheelMounts: [[-0.8, -0.02, -1.28], [0.8, -0.02, -1.28], [-0.8, -0.02, 1.28], [0.8, -0.02, 1.28]],
  wheelBase: 2.56,
  trackWidth: 1.6,
  suspensionRestLength: 0.26,
  suspensionMaxCompression: 0.2,
  springRate: [42000, 42000, 39000, 39000],
  damperBump: [2900, 2900, 2600, 2600],
  damperRebound: [3900, 3900, 3600, 3600],
  antiRollFront: 11000,
  antiRollRear: 6000,
  drive: 'RWD',
  topSpeedKmh: 220,
  idleRpm: 950,
  redlineRpm: 8000,
  limiterRpm: 8300,
  torqueCurve: [[0, 150], [1000, 175], [2000, 220], [3000, 285], [4000, 300], [5000, 300], [6000, 295], [7000, 270], [8000, 225], [8600, 170]],
  gearRatios: [3.2, 2.15, 1.6, 1.27, 1.03, 0.85],
  shiftTime: 0.12,
  tire: { mu: 1.28, muLongScale: 0.927, peakSlipAngle: 0.14, relaxLength: 0.3 }, // lateral +13%, longitudinal unchanged
  frontGripScale: 1.0,
  rearGripScale: 1.08,
  steerSpeed: 5.8,
  steerSpeedHighSpeed: 1.5,
  steerLatAccelTarget: 12.6,
  lsdLockTorque: 190,
  brakeTorqueFront: 2400,
  brakeTorqueRear: 1350,
  dragCoefficient: 0.38,
  downforceCoefficient: 0.45,
  boost: { torque: 1.65, duration: 4.0, rechargeTime: 14 },
  fuel: { tank: 45, full: 0.1 },
  sound: { cylinders: 4, tone: 1.25, gain: 0.95, sub: 0.3, bright: 0.12 },
  colors: [0x1fb6d6, 0xff7a1a, 0xb6e62e, 0x8e44ff, 0xf4f4f4, 0x16181d],
  maxSteerAngle: 0.8,
  design: 'street',
});

// ---------------------------------------------------------------------------
// 3. Muscle Car: big V8, heavy, lots of torque for the rear tires to manage.
// ---------------------------------------------------------------------------
const MUSCLE = car(SPORT_COUPE, {
  id: 'muscle',
  // Handling: heavy nose and slow, deliberate steering; the rear (huge torque, wide tires) breaks away
  // progressively and the car holds long power slides.
  steerAuthority: 0.95,
  driftHoldAngle: 0.28,
  driftDamping: 0.32, // heavy car: the assist catches big slides gently instead of overshooting
  reverseTopKmh: 40,
  rearTire: { slideHeatDrop: 0.32, shapeC: 1.5, relaxLength: 0.42 }, // heat: see the Street Racer; a quicker rear (was 0.6) keeps quick direction changes tidy
  toughness: 1.15,
  name: 'Muscle Car',
  tagline: 'Huge V8 torque, heavy nose, loose rear',
  mass: 1680,
  centerOfMass: [0, -0.1, 0.2],
  inertiaScale: [1.3, 1.6, 1.15],
  chassisHalfExtents: [0.95, 0.34, 2.43],
  chassisOffset: [0, 0.14, 0],
  wheelRadius: 0.35,
  wheelWidth: 0.27,
  wheelMounts: [[-0.84, -0.05, -1.48], [0.84, -0.05, -1.48], [-0.84, -0.05, 1.42], [0.84, -0.05, 1.42]],
  wheelBase: 2.9,
  trackWidth: 1.68,
  suspensionRestLength: 0.3,
  suspensionMaxCompression: 0.24,
  springRate: [36000, 36000, 31000, 31000],
  damperBump: [2700, 2700, 2400, 2400],
  damperRebound: [3600, 3600, 3300, 3300],
  antiRollFront: 13000,
  antiRollRear: 4500,
  drive: 'RWD',
  topSpeedKmh: 200,
  idleRpm: 750,
  redlineRpm: 6200,
  limiterRpm: 6450,
  torqueCurve: [[0, 330], [1000, 420], [2000, 500], [3000, 545], [4000, 560], [4800, 550], [5600, 510], [6200, 460], [6800, 380]],
  engineInertia: 0.32,
  engineBrakeTorque: 80,
  gearRatios: [2.75, 1.58, 1.18, 0.95, 0.8],
  shiftTime: 0.2,
  tire: { mu: 1.17, muLongScale: 0.969, peakSlipAngle: 0.16, shapeC: 1.45, relaxLength: 0.55 }, // lateral +8%
  // Fat rear tires for traction, but a heavy nose: understeer on entry,
  // and 560 Nm can still overpower the rear on exit.
  frontGripScale: 0.95,
  rearGripScale: 1.14,
  steerSpeed: 4.5,
  steerSpeedHighSpeed: 1.05,
  steerLatAccelTarget: 10.4,
  lsdLockTorque: 260,
  brakeTorqueFront: 2200,
  brakeTorqueRear: 1150,
  handbrakeTorque: 3600,
  dragCoefficient: 0.45,
  downforceCoefficient: 0.08,
  boost: { torque: 1.45, duration: 5.0, rechargeTime: 17 },
  fuel: { tank: 65, full: 0.13 },
  sound: { cylinders: 8, tone: 0.75, gain: 1.15, sub: 0.7, bright: 0.04, rumble: 0.35 },
  colors: [0xff8a00, 0x1c3f94, 0x2b2b2b, 0xc8102e, 0x2e7d32, 0xe8e2d0],
  maxSteerAngle: 0.7,
  steerReturnSpeed: 4.0,
  design: 'muscle',
});

// ---------------------------------------------------------------------------
// 4. Supercar: mid-engine AWD V10, big tires, downforce, carbon brakes.
// ---------------------------------------------------------------------------
const SUPER = car(SPORT_COUPE, {
  id: 'super',
  // Handling: very high grip with downforce, sharp but stable at speed; AWD, so slides are caught quickly.
  steerAuthority: 1.02,
  driftHoldAngle: 0.2,
  driftAssist: 1.1,
  reverseTopKmh: 40,
  rearTire: { slideHeatDrop: 0.08, shapeC: 1.3, relaxLength: 0.3 },
  toughness: 0.85,
  engineLayout: 'mid',
  name: 'Supercar',
  tagline: 'Mid-engine AWD missile with downforce and carbon brakes',
  mass: 1450,
  centerOfMass: [0, -0.26, 0.22],
  inertiaScale: [1.2, 1.35, 1.05],
  chassisHalfExtents: [0.98, 0.3, 2.28],
  chassisOffset: [0, -0.08, 0],
  wheelRadius: 0.34,
  wheelWidth: 0.29,
  wheelMounts: [[-0.87, -0.08, -1.38], [0.87, -0.08, -1.38], [-0.87, -0.08, 1.32], [0.87, -0.08, 1.32]],
  wheelBase: 2.7,
  trackWidth: 1.74,
  suspensionRestLength: 0.24,
  suspensionMaxCompression: 0.17,
  springRate: [60000, 60000, 64000, 64000],
  damperBump: [3600, 3600, 3800, 3800],
  damperRebound: [4800, 4800, 5000, 5000],
  maxDamperForce: 18000,
  antiRollFront: 15000,
  antiRollRear: 9000,
  drive: 'AWD',
  topSpeedKmh: 290,
  idleRpm: 1000,
  redlineRpm: 8500,
  limiterRpm: 8700,
  torqueCurve: [[0, 300], [1000, 360], [2000, 430], [3000, 510], [4000, 570], [5000, 600], [6000, 610], [7000, 590], [8000, 540], [8800, 450]],
  engineInertia: 0.2,
  gearRatios: [3.1, 2.2, 1.68, 1.35, 1.12, 0.95, 0.8],
  shiftTime: 0.08,
  tire: { mu: 1.4, muLongScale: 0.93, peakSlipAngle: 0.13, loadSensitivity: 0.06, relaxLength: 0.28 }, // lateral +13%
  frontGripScale: 1.0,
  rearGripScale: 1.09,
  steerSpeed: 5.6,
  steerSpeedHighSpeed: 1.9,
  steerLatAccelTarget: 13.8,
  lsdLockTorque: 220,
  brakeTorqueFront: 3600,
  brakeTorqueRear: 2300,
  dragCoefficient: 0.36,
  downforceCoefficient: 1.1,
  boost: { torque: 1.5, duration: 3.6, rechargeTime: 15 },
  fuel: { tank: 60, full: 0.14 },
  sound: { cylinders: 10, tone: 1.35, gain: 1.05, sub: 0.25, bright: 0.16 },
  colors: [0xffd200, 0xe0201b, 0x13a36b, 0x3a7bff, 0xf5f5f5, 0x101114],
  maxSteerAngle: 0.74,
  design: 'super',
});

// ---------------------------------------------------------------------------
// 5. Off-Road SUV: tall AWD wagon, long-travel suspension, all-terrain tires.
// ---------------------------------------------------------------------------
const SUV = car(SPORT_COUPE, {
  id: 'suv',
  // Handling: soft long-travel springs and lots of body roll, lazy tire response, much better on dirt.
  steerAuthority: 0.95,
  driftHoldAngle: 0.24,
  reverseTopKmh: 32,
  rearTire: { slideHeatDrop: 0.14, relaxLength: 0.45 }, // rear builds grip sooner than the front (0.75): stable in quick direction changes
  toughness: 1.3,
  name: 'Off-Road SUV',
  tagline: 'Long-travel suspension and all-terrain grip',
  mass: 1980,
  centerOfMass: [0, -0.02, 0.05],
  inertiaScale: [1.3, 1.45, 1.2],
  chassisHalfExtents: [0.98, 0.52, 2.34],
  chassisOffset: [0, 0.32, 0.05],
  wheelRadius: 0.4,
  wheelWidth: 0.29,
  wheelInertia: 1.9,
  wheelMounts: [[-0.86, -0.02, -1.42], [0.86, -0.02, -1.42], [-0.86, -0.02, 1.4], [0.86, -0.02, 1.4]],
  wheelBase: 2.82,
  trackWidth: 1.72,
  suspensionRestLength: 0.42,
  suspensionMaxCompression: 0.3,
  springRate: [38000, 38000, 41000, 41000],
  damperBump: [2900, 2900, 3100, 3100],
  damperRebound: [4100, 4100, 4300, 4300],
  maxDamperForce: 17000,
  bumpStopRate: 200000,
  antiRollFront: 15000,
  antiRollRear: 8000,
  tireForceLift: 0.2,
  drive: 'AWD',
  topSpeedKmh: 175,
  idleRpm: 750,
  redlineRpm: 6000,
  limiterRpm: 6250,
  torqueCurve: [[0, 195], [1000, 245], [2000, 295], [3000, 315], [4000, 310], [5000, 285], [5800, 250], [6500, 195]],
  engineInertia: 0.3,
  gearRatios: [3.9, 2.4, 1.6, 1.2, 0.95, 0.78],
  shiftTime: 0.2,
  tire: {
    mu: 1.07, // lateral grip +10% ...
    muLongScale: 0.952, // ... with braking and traction unchanged (1.07 x 0.952 = 1.02)
    peakSlipAngle: 0.17,
    shapeC: 1.35,
    // All-terrain tread: much better bite on loose and soft ground.
    surfaceGrip: { grass: 1.45, dirt: 1.32 },
    surfaceRolling: { grass: 0.55, dirt: 0.65 },
    rollingResistance: 0.016,
    relaxLength: 0.75,
  },
  frontGripScale: 1.0,
  rearGripScale: 1.08, // tall body: a slightly grippier rear (was 1.06) keeps it planted and stable
  maxSteerAngle: 0.66, // the longest wheelbase and least lock: the widest turning circle of the five
  steerSpeed: 4.0,
  steerSpeedHighSpeed: 1.3,
  steerLatAccelTarget: 9.8,
  steerReturnSpeed: 4.2,
  lsdLockTorque: 120,
  brakeTorqueFront: 3000,
  brakeTorqueRear: 1900,
  handbrakeTorque: 3400,
  dragCoefficient: 0.55,
  downforceCoefficient: 0,
  boost: { torque: 1.45, duration: 5.0, rechargeTime: 16 },
  fuel: { tank: 75, full: 0.12 },
  sound: { cylinders: 6, tone: 0.8, gain: 1.05, sub: 0.55, bright: 0.03 },
  colors: [0x5d7a3a, 0xc9a66b, 0x2b4c7e, 0xb8401f, 0xf0f0f0, 0x2c2f33],
  design: 'suv',
});

export const CARS = [STARTER, STREET, MUSCLE, SUPER, SUV];
export const CAR_BY_ID = Object.fromEntries(CARS.map((c) => [c.id, c]));
export const DEFAULT_CAR = 'starter';
