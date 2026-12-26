/**
 * Handling presets (Settings → Gameplay → Handling). Each preset scales parts of the real vehicle model. It never
 * moves or rotates the car itself. It changes how much the driver aids help and how the tyres and suspension
 * behave:
 *
 *   EASY        more steering help and stability: the front tyres are never asked for more than they can give,
 *               steering is calmer at speed, the stability control steps in earlier and harder, the tyres keep
 *               more grip once they slide, there is less body roll, and grass / dirt grip is closer to tarmac,
 *               so getting back onto the road is easy.
 *   NORMAL      the balanced tuning every car is set up with (all multipliers 1).
 *   SIMULATION  fewer aids and a more realistic tyre: you can steer past the front tyres' grip and feel the car
 *               understeer, the tyres lose more grip once they let go, weight transfer is more noticeable
 *               (softer anti-roll bars) and loose surfaces are as slippery as they really are.
 *
 * Choosing a preset in Settings also sets the assist toggles (ABS, traction / stability, countersteer) to the
 * preset's defaults. The player can still change those toggles afterwards.
 *
 * Drifting: up to driftSafe a slide is tight and the aids hold it; towards driftWild they fade out, so the car spins
 * unless the driver catches it, and tyres dragged sideways fast enough dig in and can roll it (trip).
 *
 * AI cars (traffic, police, racers) use `base`: the cars' own tuning with none of this.
 */
export const HANDLING = {
  easy: {
    label: 'Easy',
    assists: { abs: true, tcs: true, steeringAssist: true },
    latGrip: 1.4, // cornering grip of the tyres (sideways force only: braking and traction are unchanged)
    authority: 1.4, // how much of that grip the steering may ask for (x the car's own target)
    downforce: 2.2, // aero downforce at speed (x the car's own): more grip the faster you go
    gripMargin: 1.0, // fraction of the front tyres' grip the steering lock may ask for
    hiSpeedAllowance: 1.5, // slip-angle allowance kept at high speed (x the car's own): turns properly when fast
    lockBoost: 1.1, // extra steering lock at parking speed (fades out by ~32 km/h): tighter U-turns and parking
    steerRateHigh: 1.7, // key build rate at speed: no lag before the car turns
    steerReturn: 1.2, // self-centring
    understeerAssist: 1.3, // how hard the lock is eased back when the fronts are past their peak
    frontGrip: 1.0,
    rearGrip: 1.06, // a more planted rear: power or lift-off oversteer is much less likely
    shapeC: 0.93, // flatter tyre curve: more grip left once past the peak (less sliding)
    slideHeat: 0.55, // a slid tyre regrips quicker
    loadSens: 1.0,
    antiRoll: 1.15, // less body roll
    damper: 1.05,
    escGain: 1.6, // stability brake strength
    escSlip: 0.03, // rear slip (rad) at which the stability brake may act (normal 0.045)
    escMargin: 1.04, // yaw rate allowed over the reference before it acts (normal 1.12)
    stabilityCut: 1.25, // throttle cut in big slides
    driftAssist: 1.2, // counter-steer assist strength
    tcsLimit: 0.85, // wheelspin allowed before traction control cuts in
    offroadAid: 0.35, // fraction of the grass / dirt grip deficit given back
    driftGrip: 0.3, // extra sideways grip of the front tyres while the driver tightens a drift (handbrake, or steering into it)
    driftRear: 0.1, // share of that at the rear: more would end a power slide too soon
    driftSteer: 1.6, // how much the steering changes the angle of a slide
    driftSafe: 28, // m/s: up to here the aids hold a drift; ...
    driftWild: 37, // ... from here on they can't: the driver has to catch it, or it spins
    trip: 0.9, // how hard a tyre dragged sideways at speed digs in (can roll the car)
    rollSafe: 0.86, // below driftSafe, a slide never uses more than this share of the grip that would tip the car over
  },
  normal: {
    label: 'Normal',
    assists: { abs: true, tcs: true, steeringAssist: true },
    latGrip: 1.2,
    authority: 1.2,
    downforce: 1.5,
    gripMargin: 0.98,
    hiSpeedAllowance: 1.25,
    lockBoost: 1.05,
    steerRateHigh: 1.35,
    steerReturn: 1.05,
    understeerAssist: 1,
    frontGrip: 1,
    rearGrip: 1,
    shapeC: 1,
    slideHeat: 1,
    loadSens: 1,
    antiRoll: 1,
    damper: 1,
    escGain: 1,
    escSlip: 0.045,
    escMargin: 1.12,
    stabilityCut: 1,
    driftAssist: 1,
    tcsLimit: 1,
    offroadAid: 0,
    driftGrip: 0.3,
    driftRear: 0.1,
    driftSteer: 1.6,
    driftSafe: 26,
    driftWild: 34,
    trip: 1.8,
    rollSafe: 0.86,
  },
  simulation: {
    label: 'Simulation',
    assists: { abs: true, tcs: false, steeringAssist: false },
    latGrip: 1.0, // the cars' real tyres
    authority: 1.05,
    downforce: 1.0,
    gripMargin: 1.12, // the lock can overdrive the front tyres: real understeer
    hiSpeedAllowance: 1.35,
    steerRateHigh: 1.25,
    steerReturn: 0.9,
    understeerAssist: 0, // off
    frontGrip: 1,
    rearGrip: 0.98,
    shapeC: 1.05, // peakier tyre: grip falls away more once it lets go
    slideHeat: 1, // (the rear-drive cars' already loose rear must stay catchable without the countersteer assist)
    loadSens: 1.4, // a heavily loaded tyre gains less grip: weight transfer matters more
    antiRoll: 0.78, // more roll and more load transfer felt through the tyres
    damper: 1,
    escGain: 0.6, // only if the player turns traction / stability control back on
    escSlip: 0.06,
    escMargin: 1.2,
    stabilityCut: 0.5,
    driftAssist: 0.7,
    tcsLimit: 1.3,
    offroadAid: 0,
    driftGrip: 0.15,
    driftRear: 0.1,
    driftSteer: 1.2,
    driftSafe: 22,
    driftWild: 30,
    trip: 2.4,
    rollSafe: 0,
  },
};

/**
 * The cars' own tuning with no preset applied (every multiplier 1). AI traffic always drives with this, and the
 * physics bench / handling-test measure it, so the underlying model can be checked on its own.
 */
HANDLING.base = {
  ...HANDLING.normal,
  label: 'Base', latGrip: 1, authority: 1, downforce: 1, gripMargin: 0.97, hiSpeedAllowance: 1, steerRateHigh: 1, steerReturn: 1,
  driftGrip: 0, driftRear: 0, driftSteer: 1, driftSafe: Infinity, driftWild: Infinity, trip: 0, rollSafe: 0,
};
export const HANDLING_IDS = ['easy', 'normal', 'simulation'];
export const DEFAULT_HANDLING = 'easy';

/** Tyre parameters for one axle under a preset. */
export function presetTire(base, h) {
  return {
    ...base,
    shapeC: Math.max(1.05, (base.shapeC ?? 1.4) * h.shapeC), // C sets how much grip is left past the peak: sin(C·90°)
    slideHeatDrop: (base.slideHeatDrop ?? 0.1) * h.slideHeat,
    loadSensitivity: (base.loadSensitivity ?? 0.07) * h.loadSens,
  };
}
