# Guide for AI coding assistants (Codex, Claude Code, others)

Project Cruise is a low-poly browser driving game: Three.js + Rapier (`@dimforge/rapier3d-compat`) + Vite, plain JavaScript (ES modules). See `README.md` for setup, controls, architecture and tests.

## Commands
- `npm install`, `npm run dev` (http://localhost:5173), `npm run build`.
- Run the headless tests with `npm run test:physics`, `test:cars`, `test:damage`, `test:traffic`, `test:traffic-ai`, `test:pursuit`, `test:transition`, `test:handling`, `test:fuel`, `test:nav`, `test:course`, `test:presets`, `test:collision`, `test:signals`, `test:skills`, `test:race`, `test:highway`, `test:career`, `test:economy`, `test:drift`, `test:drift-limit` (and `lab:handling` for the full handling numbers). Run those that touch the code you changed before finishing. Handling changes must keep all three handling presets (src/vehicle/Handling.js) passing.
- Browser tests (`test:smoke`, `test:garage`, `test:damage-browser`, `test:traffic-browser`, `test:handling-browser`, `test:menus`, `test:hud`, `test:gps`, `test:services`, `test:garage-extras`, `test:course-browser`, `test:presets-browser`, `test:models`, `test:graphics-browser`, `test:camera-hud`, `test:events`, `test:city-life`, `test:police-browser`, `test:career-browser`, `test:drift-limit-browser`) need `npm run dev` running plus Playwright. Their controller is a scripted fake gamepad.
- In browser tests, time driving and physics by `window.__cruise.simTime` (simulated seconds) or poll for the expected state, not by fixed `waitForTimeout`: the headless software-GL page can run at 2-10 fps, and the physics then lags the wall clock.
- Car models are procedural (`src/vehicle/CarBody.js`, `CarPanels.js`, `CarParts.js`, `CarDesigns.js`): original designs only, no real brands or logos. Budget: 80k-160k triangles per car (the owner asked for dense models that crumple well), about 0.4 s to build. Doors, hood, trunk and bumpers are cut from the body skin and live on hinge groups in `CarVisual.panels`; exterior pieces are mounted on the panel under them automatically, so they come off with it. Lights, mirrors, wings and roof accessories stay separate meshes centred on themselves.
- Materials: use `worldMaterial` / `roadMaterial` / `terrainMaterial` (`src/gfx/WorldMaterial.js`) with a `SURF` layer via `tinted(colour, SURF.x)` for the world, and `carSurface` for cars. A material with its own `onBeforeCompile` must call `applyWorldLight(shader)` first. In shaders use plain `texture()` rather than `textureGrad` (several times slower with filtering), and `macroN()` for blotches. Random choices that are only for looks never use `City.rand` (its order decides the layout and colliders).
- Buildings are generated from parts (`src/world/Buildings.js`), drawn by one `InstancedMesh` per part (`src/world/CityParts.js`). Add a look by placing existing parts from the building's own sequence `this.q`; a new kind of part needs an entry in `GEO` and `KINDS`. Never mirror a copy with a negative scale (its faces turn inside out). Colliders are made in `City.js` only.
- Every menu, setting and service must work with mouse, keyboard and controller; settings are saved through `src/ui/Settings.js` (localStorage).

## Rules for this project
- Vehicle physics is the top priority. Never fake movement with animation; motion comes from Rapier bodies or the documented "lite" route-following mode for distant traffic.
- Preserve working systems: traffic AI, damage, nitro, garage, cameras, performance optimisations. Extend them; do not rebuild them.
- Keep the code modular (one concern per file under `src/`), and keep per-frame work cheap: instanced rendering, no unnecessary physics bodies.
- Fix errors rather than hiding them; add or update a test when behaviour changes, and run the existing ones to check for regressions.
- Report performance honestly. Headless browsers use software rendering, so their FPS is not a real-GPU result; never claim real-GPU numbers without real GPU hardware.
- Do not commit `node_modules/`, `dist/`, `tests/tmp/`, secrets or personal data. The project needs no API keys.
