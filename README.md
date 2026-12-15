# Project Cruise

A low-poly 3D city driving game for the browser. It uses **Three.js** for rendering, **Rapier** for rigid-body physics and **Vite** for the dev environment.

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # production build in dist/
npm run test:physics   # headless vehicle-dynamics test bench (Node)
npm run test:smoke     # browser smoke test (needs `npm run dev` running and Playwright)
```

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Throttle | W / ↑ | RT |
| Brake, or reverse when stopped | S / ↓ | LT |
| Steer | A D / ← → | Left stick |
| Handbrake | Space | A |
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
  vehicle/CarVisual.js    low-poly car + interior, driven only by the physics state
  camera/CameraRig.js     chase / far chase / cockpit / hood cameras
  world/City.js           procedural city (merged meshes + static colliders)
  world/TrafficLights.js  signal cycle (state is exposed for future traffic AI)
  ui/                     HUD gauge cluster, pause/settings menus, persisted settings
  audio/EngineAudio.js    synthesized engine, tire squeal, wind, rough-surface rumble
tests/physics-test.mjs    vehicle test bench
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
