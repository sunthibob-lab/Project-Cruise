// Headless fuel checks: burn follows throttle and revs, a dry tank limits power (but still crawls),
// refuelling restores full power, and cars without a tank (traffic) are unaffected. Run: npm run test:fuel
import * as THREE from 'three';
import { PhysicsWorld, SURFACES } from '../src/physics/PhysicsWorld.js';
import { Vehicle } from '../src/vehicle/Vehicle.js';
import { Fuel } from '../src/vehicle/Fuel.js';
import { CARS, CAR_BY_ID, restHeight } from '../src/vehicle/Cars.js';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`);
  if (!ok) failures++;
};

const physics = await PhysicsWorld.create();
physics.addStaticBox(0, -0.5, -4000, 300, 0.5, 4500, SURFACES.asphalt);
const dt = physics.dt;
const cfg = CAR_BY_ID.starter;
const h0 = restHeight(cfg);
const car = new Vehicle(physics, cfg, new THREE.Vector3(0, h0 + 0.1, 0), 0);
car.fuel = new Fuel(cfg.fuel);
const step = (sec, inp = {}) => {
  Object.assign(car.input, { throttle: 0, brake: 0, steer: 0, handbrake: 0, boost: false }, inp);
  for (let i = 0; i < Math.round(sec / dt); i++) {
    car.step(dt);
    physics.step();
    car.postStep();
  }
};
const reset = () => {
  car.reset(new THREE.Vector3(0, h0 + 0.1, 0), 0);
  step(1);
};

check('every car has a fuel tank size', CARS.every((c) => c.fuel?.tank > 30), CARS.map((c) => `${c.id}:${c.fuel?.tank}`).join(' '));

reset();
let l0 = car.fuel.litres;
step(10);
const idleBurn = (l0 - car.fuel.litres) / 10;
reset();
l0 = car.fuel.litres;
step(10, { throttle: 1 });
const fullBurn = (l0 - car.fuel.litres) / 10;
check('idling burns a little fuel', idleBurn > 0 && idleBurn < 0.003, `${idleBurn.toFixed(4)} L/s`);
check('full throttle burns far more than idle', fullBurn > idleBurn * 15, `${fullBurn.toFixed(4)} L/s`);
const minutesFlatOut = cfg.fuel.tank / fullBurn / 60;
check('a full tank lasts several minutes flat out', minutesFlatOut > 6 && minutesFlatOut < 20, `${minutesFlatOut.toFixed(1)} min`);

// Acceleration with a full tank vs an empty one.
const accel = (level) => {
  reset();
  car.fuel.set(level);
  step(6, { throttle: 1 });
  return car.kmh;
};
const vFull = accel(1);
const vEmpty = accel(0);
check('an empty tank limits power', vEmpty < vFull * 0.6, `6 s: ${vFull.toFixed(0)} km/h full, ${vEmpty.toFixed(0)} km/h empty`);
check('an empty tank still lets the car crawl to a station', vEmpty > 4, `${vEmpty.toFixed(1)} km/h`);
check('fuel never goes negative', car.fuel.litres === 0 && car.fuel.empty);

// Running low: the engine stumbles but mostly still pulls.
const vLow = accel(0.03);
check('reserve fuel: engine stumbles but still pulls', vLow > vEmpty * 1.5 && vLow <= vFull + 1, `${vLow.toFixed(0)} km/h`);

// Refuel.
car.fuel.set(0.2);
const added = car.fuel.refuel();
check('refuel fills the tank and reports litres added', Math.abs(car.fuel.level - 1) < 1e-9 && Math.abs(added - cfg.fuel.tank * 0.8) < 1e-6, `${added.toFixed(1)} L`);
check('partial refuel adds only what was asked', (car.fuel.set(0.5), car.fuel.refuel(5) === 5 && Math.abs(car.fuel.litres - cfg.fuel.tank * 0.5 - 5) < 1e-9));
const vRefuelled = accel(1);
check('refuelled car is back to full power', Math.abs(vRefuelled - vFull) < 2, `${vRefuelled.toFixed(0)} km/h`);

// A car with no tank (traffic) drives exactly as before.
const ai = new Vehicle(physics, cfg, new THREE.Vector3(40, h0 + 0.1, 0), 0);
check('traffic cars have no fuel tank', ai.fuel === null);

console.log(failures ? `\n${failures} fuel check(s) FAILED` : '\nAll fuel checks passed');
process.exit(failures ? 1 : 0);
