# Project Cruise

A low-poly 3D city driving game for the browser. It uses **Three.js** for rendering, **Rapier** for rigid-body physics and **Vite** for the dev environment.

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # production build in dist/
npm run test:physics   # headless vehicle-dynamics test bench (Node)
npm run test:traffic   # headless traffic simulation (CARS=30 MINUTES=3 SEED=1)
npm run test:cars      # drives all five garage cars: top speed, 0-100, braking, grip, nitro
npm run bench:cars     # same, and rewrites src/vehicle/car-stats.json (the garage's numbers)
npm run test:garage    # browser test of the garage, car swapping and nitro (needs `npm run dev`)
npm run test:smoke     # browser smoke test (needs `npm run dev` running and Playwright)
```

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Throttle | W / ↑ | RT |
| Brake, or reverse when stopped | S / ↓ | LT |
| Steer | A D / ← → | Left stick |
| Handbrake | Space | A |
| Nitro boost (hold, with throttle) | Shift, or hold the BOOST button | X |
| Camera (chase, far, cockpit, hood) | C | Y |
| Look back | B (hold) | B |
| Manual shift (auto gearbox off) | Q / E | LB / RB |
| Recover car | R | Back |
| Pause menu | Esc | Start |
| Telemetry | F3 | |

## Architecture

```
src/
  core/Game.js            renderer, fixed 120 Hz physics loop with render interpolation
  core/Input.js           keyboard + gamepad
  physics/PhysicsWorld.js Rapier world, static collider helpers, surface registry
  vehicle/Vehicle.js      the vehicle dynamics controller (see below)
  vehicle/TireModel.js    combined-slip normalized Pacejka tire curve
  vehicle/Drivetrain.js   engine torque curve, clutch, gearbox (auto/manual), engine braking
  vehicle/VehicleConfig.js all tuning values for a car
  vehicle/Cars.js         the five garage cars: physics configs, nitro, sound, paint colours
  vehicle/CarDesigns.js   body designs (shell profiles, lights, wheels, details) for each car
  vehicle/CarVisual.js    builds a car from its design, driven only by the physics state
  vehicle/Nitro.js        nitro tank, regeneration, overheat lockout
  vehicle/ratings.js      garage ratings, computed from the measured car-stats.json
  fx/ScreenFX.js          speed lines and nitro vignette (2D overlay)
  ui/Garage.js            garage screen: turntable preview, stats, colours, car swap
  camera/CameraRig.js     chase / far chase / cockpit / hood cameras
  world/City.js           procedural city (merged meshes + static colliders)
  world/TrafficLights.js  signal cycle, read by the traffic AI
  traffic/Route.js        lane-level route planner (turns, lane changes, stop lines)
  traffic/TrafficDriver.js AI driver: steering, speed control, signals, yielding, overtaking
  traffic/TrafficSystem.js spawning, density, recycling, horn events
  traffic/TrafficRenderer.js instanced meshes for all traffic cars
  ui/                     HUD gauge cluster, pause/settings menus, persisted settings
  audio/EngineAudio.js    synthesized engine, tire squeal, wind, rough-surface rumble
tests/physics-test.mjs    vehicle test bench
tests/traffic-test.mjs    traffic simulation: crashes, red-light runs, lane keeping, blocking scenario
```

### Vehicle physics

The car is a single Rapier rigid body with realistic mass (1350 kg), a low center of mass and inertia tensor. Everything else comes from forces applied each 1/120 s step. Nothing is animated.

1. **Suspension.** Each wheel casts three rays (center, front and back of the tire's lower arc). The highest required wheel position wins, so wheels roll smoothly up curbs. Each wheel then gets a spring, a damper (separate bump and rebound rates), anti-roll bars and a bump stop. The resulting load is the tire's normal force, so weight transfer under braking, acceleration and cornering emerges by itself.
2. **Tires.** The model is combined-slip: slip ratio and slip angle are normalized by their peak values, run through one magic-formula curve, and split back into longitudinal and lateral force. A spinning or locked tire loses side grip, which produces power oversteer and handbrake slides. Tires also lose grip slightly under load, and each surface has its own grip (asphalt, concrete, grass, dirt).
3. **Wheel spin.** Each wheel's angular velocity is integrated semi-implicitly against drive torque, brake torque and the tire force (secant linearization, three substeps), which keeps it stable even at zero speed. Engine inertia is reflected through the gear ratio.
4. **Drivetrain.** The engine has a torque curve, rev limiter, engine braking and a slipping launch clutch. RWD uses a limited-slip differential. The gearbox has timed shifts and can be automatic or manual.
5. **Steering.** Steering is rate-limited. Its maximum angle shrinks with speed, derived from the lateral grip available, and it uses Ackermann geometry.
6. **Assists** (all can be toggled): ABS (per-wheel pressure modulation), traction control, and countersteer assist (front wheels follow the rear axle's slip angle during a slide).

Current bench results: 0–100 km/h in 6.3 s, 100–0 km/h in 35.8 m, about 1.08 g peak lateral grip, about 2.8° body roll at 1 g.

### Traffic

Traffic cars are real physics vehicles. They use the same `Vehicle` controller and tire model as the player's car, with sedan (FWD) and van configs and a cheaper single-ray suspension. The AI only operates pedals and a steering angle; it never moves a car directly.

- **Routes**: right-hand traffic with two lanes each way. Cars pick a move at each intersection and change lanes ahead of it: right turns are taken from the outer lane, left turns (map corners only) from the inner lane. Lane changes are cancelled, or wait if the turn needs them, when the target lane is occupied.
- **Driving**: pure-pursuit steering from the rear axle, Intelligent Driver Model speed control, and speed limits based on curvature.
- **Rules**: cars stop for red lights and commit to or stop for yellow lights. They don't enter an intersection they can't clear. At T-junctions they yield to cross traffic.
- **Obstacles**: cars follow the vehicle ahead in their lane corridor, including the player's car. They honk at a player who blocks them. After a few seconds behind a stationary car, they pull around it at a crawl when the next lane is clear.
- **Upkeep**: wrecked, flipped or stuck cars are recycled out of the player's sight. New cars spawn 90–220 m away.
- **Settings**: Pause → Settings → World → Traffic density (off / light 12 / normal 24 / heavy 40).

Collisions with traffic trigger crash sounds through Rapier contact-force events.

### Garage

Five cars, each with its own physics configuration, body, wheels, engine note and paint colours. Choose from the title screen or the pause menu (Garage). Picking a car replaces the player's physics vehicle: the old body is removed, and the new car is placed upright on the ground where you were. If it doesn't fit there, it goes to the start point and nearby traffic is cleared. The chase, cockpit and hood cameras frame each car by its size.

| Car | Drive | Top speed | 0-100 km/h | Grip | 100-0 km/h | Character |
|---|---|---|---|---|---|---|
| Starter Coupe | FWD | 160 km/h | ~8.8 s | 0.92 g | ~38.6 m | balanced, understeers gently |
| Street Racer | RWD | 220 km/h | ~5.4 s | 1.04 g | ~35.1 m | light, revs to 8000, quick steering |
| Muscle Car | RWD | 200 km/h | ~5.2 s | 0.87 g | ~39.0 m | 560 Nm V8, heavy nose, loose rear |
| Supercar | AWD | 290 km/h | ~3.4 s | 1.11 g | ~32.0 m | downforce, carbon brakes |
| Off-Road SUV | AWD | 175 km/h | ~9.4 s | 0.87 g | ~40.1 m | long-travel suspension, all-terrain tires (0.73 g on grass vs ≤0.57 g for the others) |

Top speeds come from each car's gearing plus an electronic limiter. Everything else emerges from torque curves, mass, weight distribution, tires, suspension and brakes. The garage shows the measured numbers from `src/vehicle/car-stats.json`. After changing a car's tuning, run `npm run bench:cars`. `npm run test:cars` fails if the file no longer matches what the cars actually do.

### Nitro

Hold Shift (or the on-screen BOOST button, or X on a gamepad) with the throttle on. Nitro multiplies engine torque (×1.45–1.65 depending on the car), and that extra torque goes through the gearbox and tires like any other. While boosting, the car's limiter is raised by 8%, so the extra speed is earned, not added. A full tank lasts 3.6–5 s depending on the car. It refills over ~15 s, starting 1.2 s after you let go. Running it completely empty overheats the system: no recharge for 2.5 s, and no boost until the tank is back to 25%. Effects: exhaust flames, speed lines, a wider camera FOV, a light edge vignette, and whoosh, hiss and blow-off sounds.
