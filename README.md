# Project Cruise

A low-poly 3D city driving game for the browser. It uses **Three.js** for rendering, **Rapier** for rigid-body physics and **Vite** for the dev environment.

Drive one of nine cars through a procedural city with signalled junctions, AI traffic (seven vehicle types), pedestrians, parked cars, bus stops and police. Crashes damage the car realistically, nitro gives a boost, fuel runs down as you drive, and a GPS with a minimap and a full map routes you to fuel stations, repair shops, a car wash, parking and garages around the city. A garage lets you swap cars, paint, wheels and favourites. Menus, settings and key remapping work with mouse, keyboard and an Xbox / standard controller, and everything you choose is saved in the browser. Everything runs client-side; there is no server, account or API key.

## Quick start

Requires **Node.js 18+** (developed on Node 22) and a browser with WebGL2.

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # production build in dist/ (static files, runs from any folder)
npm run preview        # serve the production build
```

## Tests

Headless tests run in plain Node and need nothing else:

```bash
npm run test:physics        # vehicle dynamics bench (19 checks)
npm run test:cars           # all nine garage cars: top speed, 0-100, braking, grip, nitro (42)
npm run test:damage         # body damage, detachable wheels, no mechanical effects (headless)
npm run test:traffic        # traffic soak (CARS=30 MINUTES=3 SEED=1; LITE=0 disables simplified physics)
npm run test:traffic-ai     # wrecks, ramming, pedestrians, parked cars, bus stops, passengers, cost
npm run test:pursuit        # police: view cones, planning, chase, busted, escape, waves of units, cutting off, highway (ONLY=A,D runs parts)
npm run test:transition     # simplified <-> full physics switching (no pops)
npm run test:handling       # handling numbers for all five cars
npm run test:fuel           # fuel burn, limp power when empty, refuelling, traffic unaffected
npm run test:nav            # GPS routing on the road grid, turn instructions, every place reachable
npm run test:course         # every car x every handling preset through the course: U-turn, parking, junction, slalom, fast corner, uneven road
npm run test:presets        # Easy / Normal / Simulation: every car in the handling lab, keyboard countersteer without the assist
npm run test:collision      # kerbs, wall hits (no bounce, spin or tunnelling), reversing away, freeing a car stuck in a building
npm run test:signals        # turn signals: on / switch / off, hazards, blink rate, self-cancel after a turn
npm run test:city           # generated buildings: same street every run, all parts instanced, towers behind the front row, bins and cables clear of traffic, only near buildings drawn
npm run test:world          # open-world layout: districts, coast, highway + links, no overlaps, traffic follows the player
npm run test:skills         # skill combos (slide, air, top speed, near-miss geometry), multiplier, crash, wallet saving
npm run test:highway        # Coast Highway traffic: lanes, 90 s circulation, passing, wrong-way player, spawning, police scope, reactions, beach walkers
npm run test:economy        # prizes per minute, first-medal bonuses, prices, top-speed farm limit, pacing model (minutes to each car)
npm run test:drift          # drift points per car and drivetrain (headless), fairness of the drivetrain factor
npm run test:drift-limit    # drifts are tight at sane speeds; far too fast they spin or roll the car; normal driving and AI cars unaffected
npm run test:career         # career: prices, buying, upgrade costs, saving, upgrade physics (real drag run), measured upgraded stats, driver level
npm run test:race           # activity logic: racing lines, checkpoints, every course on the road, saved progress, AI racers lapping the city
npm run bench:cars          # like test:cars, and rewrites src/vehicle/car-stats.json
```

Browser tests drive the real game page with Playwright. Start `npm run dev` in one terminal, then in another:

```bash
npm install --no-save playwright && npx playwright install chromium   # once
npm run test:smoke            # loads the game, drives, checks for console errors
npm run test:garage           # garage, car swapping, nitro
npm run test:damage-browser   # front / side crashes into a building: HUD, dents, cracks, a wheel coming off, repairs with before / after
npm run test:traffic-browser  # everything together: traffic, peds, parked cars, buses, pursuit, mode switches
npm run test:handling-browser # handling test area, skid marks, camera reaction, surfaces
npm run test:night          # the city's own light: every lamp, sign and lit shop window is a light, at most eight per pixel, a third of the windows lit, car lamps, night by default
npm run test:near        # nothing in view (or throwing a shadow into it) is left out of the picture
npm run test:film        # film finish: street blurs and the car stays sharp in every camera, tone curve, settings, a recorded clip that plays back
npm run test:graphics-browser # day / sunset / night / wet, lamps light the road, signs tint their wall, bloom only on bright things, tree detail levels, paint finishes, dirt, no shader errors
npm run test:menus            # main menu, settings (saved), presets, key remapping, controller navigation, layouts
npm run test:hud              # fuel bar and warnings, gear box, condition panel, HUD size, layouts
npm run test:camera-hud       # chase camera framing, camera modes and distance, camera vs walls, speed panel, slide + near-miss cash, money
npm run test:city-life        # highway traffic builds up around the player, beach promenade + pier walkers, police messages
npm run test:police-browser   # police in the real page: noticed while speeding, stars, view cones, more units, hiding
npm run test:career-browser  # garage shop from a fresh save: locked cars, buy confirm, upgrades by click and key, upgraded car drives, reload keeps it
npm run test:events           # event markers + map, prompt, countdown, checkpoints, race vs AI, results + rewards, reset, drift, delivery, tokens
npm run test:gps              # minimap, full map, waypoints (mouse / keys / controller), guidance, arrival
npm run test:services         # refuel, repair, car wash and dirt, parking (survives a reload), garages, fast travel
npm run test:world-browser    # district label, canal (fall in, towed out; railings), Coast Highway, beach sand, Ferris wheel, draw calls
npm run test:garage-extras    # wheels, rim finishes, favourites + filter, specs, drag to rotate, controller
npm run test:course-browser   # test-area zone picker (mouse / keys / controller), keyboard U-turn, steering settings
npm run test:drift-limit-browser # real page, real keys: 75 km/h drift holds, 150 km/h spins / rolls, R recovers
npm run test:presets-browser  # handling preset in Settings; every car x preset on the keys (lane change, turn, uneven road); unsticking
npm run shots:damage          # close-up damage screenshots -> tests/tmp/
```

The controller in the browser tests is a scripted standard-mapping gamepad (`navigator.getGamepads` is replaced before the page loads), so they check the game's handling of controller input, not a physical device. Screenshots and scratch output go to `tests/tmp/` (git-ignored). Headless browsers usually render with software GL, so their frame rates are **not** representative of a real GPU; only the CPU-side timings the tests print are meaningful.



## Controls

Every keyboard key can be changed in **Settings → Interface → Keyboard keys and controller** (or Pause → Controls). Esc always opens the menu. Press **H** in game for the current list.

| Action | Keyboard (default) | Controller |
|---|---|---|
| Throttle | W / ↑ | RT |
| Brake, or reverse when stopped | S / ↓ | LT |
| Steer | A D / ← → | Left stick |
| Handbrake | Space | A |
| Nitro boost (hold, with throttle) | Shift, or hold the BOOST button | X |
| Camera (chase, close chase, far chase, cockpit, hood) | C | Y |
| Camera closer / further | [ / ] or the mouse wheel | |
| Look around | drag the mouse | Right stick |
| Look back | B (hold) | B |
| Manual shift (auto gearbox off) | Q / E | LB / RB |
| Turn signal left / right (cancels itself after the turn) | Z / X | L3 / R3 (stick clicks) |
| Hazard lights | V | D-pad → |
| Use a service (refuel, repair, wash, park, garage) | F | D-pad ↑ |
| Map & GPS | M | D-pad ↓ |
| Minimap on / off | N | D-pad ← |
| Recover car | R | Back |
| Pause menu | Esc / P | Start |
| Controls overlay | H | |
| Telemetry and frame times | F3 | |

In menus: arrow keys / D-pad / left stick move, Enter / A select, Esc / B back, LB / RB switch tabs, ← → change a setting.

## Player experience

- **Main menu**: Play / Continue, Garage, Settings, Controls, with the car slowly circling behind it. Quit to title from the pause menu keeps your drive; Continue resumes it.
- **Settings** (saved in `localStorage`): gameplay assists, steering sensitivity, traffic density; field of view, chase camera distance, camera sensitivity, screen shake; graphics presets (Low / Medium / High / Ultra, or Custom when you change one option: shadows, shadow detail, render scale, view distance); master, engine and effects volume; HUD size, minimap, units, telemetry.
- **Camera**: the default chase camera sits high and well behind the car, aimed a little past it, so the car sits in the lower-middle of the screen with the road ahead in view. It swings smoothly with the car (and partly into the direction of travel in a slide), pulls back a little with speed and under acceleration, and has close and far variants plus cockpit and hood views. The chase distance is a setting (70-160%) and can be changed while driving with [ and ] or the mouse wheel. A ray from the roof to the camera keeps it out of buildings: it moves in at once when something is in the way and eases back out, so it never pops through a wall.
- **HUD** (dark translucent panels with yellow key chips): an objective card top left (the running event, a police pursuit, the GPS route or free roam), handling and camera chips top centre, money and a MENU button top right, a rectangular heading-up minimap with the district name bottom left, a speed panel bottom centre (gear with AUTO / MAN and reverse, big speed in km/h or mph, turn signals, ABS / TCS lights, a slim fuel bar with range and low / empty warnings, and a segmented RPM bar that turns amber, then red, and flashes at the shift point), the boost panel beside it, and key hints bottom right (slide, rear view, reset, help; they follow your key bindings). The condition panel under the money opens up only when the car is damaged. It scales with the HUD size setting and has layouts for small, short and phone-sized screens.
- **Skill cash**: driving tricks read from the real car state pay money. POWER SLIDE (body slip over ~11° at speed) and TOP SPEED (over 150 km/h, for the first 8 s of a run; it re-arms after 4 s below 150) pay by the second, BIG AIR pays for time with all four wheels off the ground, and a NEAR MISS (passing a traffic car within 1 m at speed without touching it) pays $20. Tricks chain into a combo shown above the speed panel; each new trick raises the multiplier (up to x5), and the combo is banked 2.5 s after the last one. A crash, or landing a jump on the roof or side, loses it. Money is saved in `localStorage` separately from the settings.
- **Activities**: eight events around the map, each with a glowing marker (light column, ring and a floating name card) and an icon on the minimap and the full map (where picking one sets the GPS to it). Drive into the ring, slow down and press F / D-pad ↑ for the event card (description, medal targets or prizes, your best), then Start. Courses start with a 3-2-1 countdown with the car held; yellow checkpoint gates stand across the road (the next one bright, the one after faint) and the minimap draws the course ahead. R puts you back at the last checkpoint. An event panel under the money shows the position / time / score and what you need for the next medal, and big banners call out checkpoints, laps and camera speeds. The pause menu can restart or abandon an event.
  - **Downtown Dash** (street race): 2 laps of a 1 km downtown loop against three AI rivals. **Coast Loop GP** (street race): a lap of the 4.3 km Coast Highway against three rivals. Prizes $1,800 / $1,250 / $900 / $250 and $2,000 / $1,400 / $1,000 / $250 by position.
  - **Neon Sprint** (checkpoint race, point to point over the canal) and **Ring Road Time Trial** (a lap of the ring road): gold / silver / bronze times, worked out from each course's ideal time.
  - **Coast Speed Trap**: three speed cameras on the highway; your speeds through them are added up (60 s).
  - **Ironworks Drift**: 60 s of drift points on the Ironworks streets; a long slide builds a multiplier up to x3, a crash or leaving the district loses the slide in progress. Front-drive cars score x2.2, and the Sedan, SUV and Pickup (all-wheel drive with no drift mode) x1.9 (see Drift fairness below); the event card and the HUD say so.
  - **Harbor Courier** (delivery job): a parcel from the harbour to one of nine drop-offs across the city, with GPS and a time limit; pay grows with the distance and the time left, and bumps damage the cargo and cut it.
  - **Rush Hour Dodger** (driving challenge): six near misses with traffic as fast as you can.
  - **Neon tokens**: 40 collectibles spinning above the streets and the highway (gold dots on the minimap), $100 each and $2,500 for the set.
  - **First medal bonus**: the first time you win a medal (or a podium place) on an event, the prize is paid twice; a better medal later pays the difference as a bonus. Repeats pay the normal prize. The event card shows what's still on offer.
  - Rewards go into the wallet; best results, medals, best positions, tokens and deliveries are saved in `localStorage` (separately from the settings). Timing uses the simulated clock, so a slow frame rate never changes a result. Police ignore traffic offences while an event runs.
  - **AI rivals** drive real physics cars (the same Vehicle the player drives): they follow a racing line built from the road junctions (kept in the right-hand carriageway, tight right turns and wider left turns), brake for corners from a curvature-based speed profile, slow down for traffic and cars ahead and move over to pass, ignore traffic lights, and are put back on the line if they get stuck. Rivals are the garage cars closest to yours by measured top speed; a faster car is held to your car's top speed and acceleration, and a mild catch-up keeps the field together. Traffic yields to them like it does to you.
- **Fuel**: each car has its own tank (45-75 L). Burn follows throttle, revs and nitro; on reserve the engine stumbles, and with a dry tank it keeps limp power so you can still reach a station. The handling test area has free fuel.
- **GPS**: routes follow the road grid (fewest turns, no U-turn starts) and re-route twice a second. Heading-up minimap with the route, places and police; a full north-up map (M) where you click a place or anywhere on the map, or move a cursor with the arrow keys / D-pad and press Enter / A. Turn-by-turn guidance with distances, a light beacon over the destination, and an arrival message.
- **Services**: nine paved places just outside the city off the ring road (two fuel stations, two repair shops, a car wash, a car park, three garages). Stop in the marked spot and press F / D-pad ↑: refuel the real tank, repair the damage model, wash off dirt (it builds up off-road and dulls the paint), park in a bay (the car waits there after a reload until you drive away), or use a garage (open the garage, or fast-travel to another garage). Driving off cancels.
- **Garage**: drag to rotate the car; stats and specs (power, torque, weight, gears, tank); paint; six wheel styles and seven rim finishes; favourites with a favourites-only filter. Keyboard: ← → car, ↑ ↓ paint, W / S wheels, E rim, F favourite, Enter drive. Controller: D-pad ← → car, LB / RB paint, X wheels, D-pad ↑ ↓ rim, Y favourite, A drive, B back.

## The world

The city is a 10 × 10 grid of blocks (88 m pitch, about 900 m across) inside a ring road, surrounded by countryside, a beach and the sea, with the **Coast Highway** looping round it all (about 4.4 km). The grid stays uniform so traffic, GPS, signals and pedestrians keep working everywhere; the districts change what stands on the blocks:

| District | Where | Look |
|---|---|---|
| Downtown | centre | glass towers with fins and lit crowns, the landmark plaza with a fountain |
| Neon Row | around downtown | colourful 2–4 storey shops with awnings and neon signs (original names) |
| Canal Quarter | column 7 | a canal below street level through every block, promenades, railings, moored boats, tall canal houses; streets bridge it |
| Coral Strand | south edge | pastel beach hotels with balconies, pools and palms |
| Ironworks | east | warehouses with sawtooth roofs, container stacks, the container yard with a gantry crane |
| Maple Heights | west | houses with gardens, parks |
| Old Town | north | mid-rise brick and stucco blocks |

Outside the city: **Coral Beach** (sand surface: less grip, more rolling drag) with palms, umbrellas and lifeguard towers; the canal flowing across it into the sea; a **pier** with food stalls and a turning **Ferris wheel**; **Ironworks Port** with container stacks, ship-to-shore cranes and a moored cargo ship; the **Coast Highway** (three lanes each way, median barrier with gaps at the junctions, guard rails, lamps), joined to the ring road by four link roads, its south leg running over the water past a cable-stayed bridge at the canal mouth. A car that ends up in the canal or the sea is towed back to the nearest street after about a second. The minimap shows the district name.

### Generated buildings

Every building is put together from a small kit of parts: wall, ledge (cornices, sills, floor bands, roofs), pillar, balcony, fire escape, shop front, awning, sign, air conditioner and roof tank, plus gabled roofs for houses and sheds. Bins and overhead cables come from the same kit.

- **Same street every run**: `City.js` draws each building's outline and height from the city seed; its style, colours and fittings come from a random sequence of its own, seeded by the city seed and its position. Changing one building never changes another.
- **Styles**: brick, stone, plaster, concrete and glass fronts in the shopping and downtown streets (long lots are split into two buildings), beach hotels with a balcony per room, canal houses, suburban houses, brick and corrugated sheds.
- **Towers behind the front row**: downtown lots have a row of low shop buildings on the street with the tower behind it; most shopping and old-town blocks have a tower in the middle of the block.
- **Drawing**: each part has one `InstancedMesh` for the whole city (two for parts with a light version for the distance), about 20 draw calls for some 56,000 copies. When the camera has moved 9 m or turned about 10 degrees, the copies of the buildings near it and in view are packed into the buffers, nearest first. Buildings further than 460 m (times the View distance setting, never less than 280 m) are not drawn; they melt into the haze before that. Small parts (sills, air conditioners, bins, cables) are drawn within 75 m, and shadows within 110 m.
- **Solid things**: one collider per building, as before. Bins and cables have none.

Sidewalks, canal walls and ground are merged into one mesh per 2 × 2-block chunk (all solid surfaces share one material, see Graphics), and trees, palms, lamps and benches are instanced per area with a light version for the distance, so whole chunks are skipped when they're off screen (also in the shadow pass). The camera's far plane follows the fog distance. Neon signs share one texture atlas and are drawn unlit. The hills inland, beyond the boundary wall, are scenery: you can't reach them.

**Activity limits, honestly:** the drift medal targets (800 / 1,800 / 3,200 points) are estimates from the scoring rate and the headless drift lab, not measured from real players. The speed-trap gold (510 km/h over three cameras) needs a car faster than the starter car. The browser test drives the player's car along each course with the AI driver (real physics), because the software-rendered test page runs at a few frames per second; it shortens Downtown Dash to one lap. AI rivals race through junctions where traffic keeps moving, so crashes can happen; a stuck rival is put back on the line after a few seconds.

**Limits, honestly:** AI traffic uses the city grid and the Coast Highway loop, but not the four link roads, so cars never move between the two: the traffic pool follows the player instead (see Traffic AI). Pedestrians walk the city sidewalks, the beach promenade and the pier; the port and the countryside have nobody on foot. In the downtown spawn view the software-rendered test page draws about 495 calls and 1.5 M triangles (shadow pass included); real-GPU frame rates weren't measured here.


## Graphics

Everything solid uses physically based materials (`MeshStandardMaterial` / `MeshPhysicalMaterial`) under one light: a sun that becomes the moon at night, plus the sky as reflection map and soft fill.

- **Time of day** (Settings > Graphics > Light and weather): *Changes* (a day takes 30 minutes; starting late in the afternoon), *Day*, *Sunset* or *Night* (the default). At night the city lights itself. **Road surface**: *Auto* (damp at night), *Dry* or *Wet*. Both are looks only: grip and AI don't change.
- **Surface library** (`src/gfx/Surfaces.js`): 20 tiling materials (concrete, brick, asphalt, rock, leather ...) generated at start-up in about 0.4 s into two texture arrays (colour + roughness; normal + cavity + metalness). No image files are downloaded. The city, ground and cars all read from it.
- **World** (`src/gfx/WorldMaterial.js`): walls with four window styles, asphalt in several scales (grain, cracks, repairs, wheel tracks, oil, gutters, puddles), worn markings, triplanar rock on steep ground with grass on flat ground, wet sand at the shore, water.
- **Cars** (`src/vehicle/CarSurface.js`): flakes under a clear coat, four paint finishes (garage: gloss, metallic, satin, matte), tyre tread, drilled discs, brake dust, heat-coloured exhaust tips, leather, fabric and grained plastic. Road grime gathers on sills, arches and flanks, soot at the exhaust, and chips and scratches go through primer to bare metal where the car is damaged.
- **Night light** (`src/gfx/LightGrid.js`): about 1,280 street lamps, 700 signs and 2,000 lit shop windows are real lights with a position, a reach and a colour. The ground is divided into 4 m cells, and each cell lists its eight strongest lights once at load; a pixel looks up its cell and works out only those (six from 70 m, four from 110 m, three on Low). Headlights and tail lights of cars near the camera go into a second grid that follows it, four per cell. Lamps light the road under them, signs tint their wall and pavement. These lights cast no shadows. A third of the flat windows are lit; they glow but light nothing around them.
- **Lamps that shine** (`src/gfx/Glow.js`): signs, lamp heads and car lamps are emissive materials that get brighter at night.
- **Bloom** (`src/gfx/Bloom.js`, setting *Glow around lights*, off on Low): only surfaces that give off far more light than the picture can show (lamp heads, neon, head and tail lights) are blurred over their surroundings. It runs at night only.
- **Film finish** (`src/gfx/Film.js`, settings *Film look* and *Motion blur*, both off on Low): the last step, on the whole 3D picture and never on the HUD.
  - *Motion blur while playing*: `src/gfx/Velocity.js` works out how far each pixel moved from the depth buffer and the camera of the frame before; the 12 nearest cars move with themselves, and the player's car never blurs (a box round it, plus the parts that stick out, such as an open door). The smear is 1/60 s of movement whatever the frame rate. Camera changes and resets are cuts; a paused game has none. Pedestrians and wheels of other cars count as street.
  - *Motion blur in a clip*: 8 pictures per video frame, averaged in linear light, with the camera fixed to the car while the shutter is open.
  - Tone curve with deep blacks and soft highlights, warm highlights, slightly cool shadows, light vignette, thin horizontal streaks on lamps (night only), fine grain.
- **Record a clip** (pause menu; `src/core/Recorder.js`): 30 fps WebM up to a minute, no sound and no HUD. The game waits for the pictures, so it runs in slow motion while filming on a slower machine; the clip plays at the right speed. The pause menu or the REC button ends it, then it asks to save or discard. Needs a browser with WebCodecs (`VideoEncoder`).
- **Handling test area**: floodlit at night, so the courses stay readable.
- **Quality presets** also set *Surface detail* (texture filtering; Low loads half-size textures and skips bumps, cracks and flakes) next to shadows, resolution and view distance.
- **Cost**: the big surfaces are drawn near-to-far (`src/gfx/DrawOrder.js`) and shaders only read the layers that show. With software rendering at 1280 × 720 a street frame takes about 1.8 times as long as before the material upgrade on High (540 ms against 300 ms) and 1.6 times on Low, with slightly fewer draw calls (527 against 544). Loading takes about 3 to 4 s longer there, mostly shader compiling. None of this has been measured on a real graphics card.
- **Frame time per effect**: the telemetry overlay (F3) lists the processor time of a frame and, in browsers that offer a graphics card timer (`EXT_disjoint_timer_query_webgl2`, mostly Chrome and Edge on a computer), the time of the city, shadows, motion blur, glow, streaks and tone curve (`src/gfx/FrameTimes.js`). 60 fps leaves 16.7 ms for each of the two sums.
- **What was made cheaper**, checked by comparing pictures of the very same moment before and after (standing still: 99 % of the pixels exactly equal; at speed only the noise inside the blur differs):
  - Parked cars, road signs and traffic lights that are neither in view nor able to throw a shadow into it are no longer drawn (`src/gfx/NearCopies.js`); wheels of cars more than 40 m away are plainer. A street frame went from 1.47 to 1.03 million triangles, the shadow map from 469,000 to 253,000.
  - City lights per pixel: eight up to 70 m, six up to 110 m, four beyond (it was eight up to 150 m). Headlights skip what they don't reach.
  - Motion blur: two steps of four samples instead of up to fourteen. Half resolution was tried and dropped: it softened thin lines visibly.
  - The canvas has no anti-aliasing of its own any more: every picture is smoothed once, in the off-screen frame, and was smoothed twice before.

  | Software rendering, 800 × 450, wet street at night | Before | After |
  |---|---|---|
  | Whole frame | 773 ms | 718 ms |
  | Triangles alone (almost no pixels) | 200 ms | 183 ms |
  | 4× edge smoothing | 245 ms | 192 ms |
  | City lights | 191 ms | 98 ms |
  | Shadow map | 102 ms | 66 ms |
  | Smear pass / velocity pass | 46 / 31 ms | 38 / 22 ms |
  | Tone curve, vignette, grain / streaks / glow passes | 17 / 15 / 11 ms | 16 / 14 / 10 ms |

  Single effects are measured by switching them off and vary by about ± 25 ms from run to run, so they don't add up; the passes are steadier. The game's own processor time is 5 to 6 ms a frame there (physics, traffic, HUD and sending the picture to the graphics card, without the drawing itself). **These figures only rank the effects: no real graphics card was available, so 60 fps has not been confirmed.** Press F3 on the machine you play on.

## Architecture

```
src/
  core/Game.js            renderer, fixed 120 Hz physics loop with render interpolation
  core/Input.js           keyboard + gamepad
  physics/PhysicsWorld.js Rapier world, static collider helpers, surface registry
  vehicle/Vehicle.js      the vehicle dynamics controller (see below)
  gfx/WorldLight.js       lighting shared by all materials: night lights, headlights, lamp reflections, haze towards the sun
  gfx/Atmosphere.js       time of day: sun / moon, sky, reflection map, shadows, exposure, wetness
  gfx/LightGrid.js        thousands of small lights, the strongest few per pixel
  gfx/Glow.js             emissive lamps that follow the night
  gfx/Bloom.js            glow around the brightest things, at night
  gfx/Film.js             the last step: motion blur, tone curve, streaks, vignette, grain
  gfx/Velocity.js         how far every pixel moved since the last frame, for the motion blur
  core/Recorder.js        films a clip: 8 pictures per video frame (core/WebM.js packs it, core/SaveFile.js saves it)
  gfx/CarLights.js        lists the city's lights, player beams, lamps of nearby cars, contact shadows
  gfx/Surfaces.js         the surface library (generated texture arrays)
  gfx/NearCopies.js       leaves out parked cars, signs and signals nobody can see
  gfx/FrameTimes.js       graphics card time per effect, for the F3 overlay
  gfx/DrawOrder.js        draws the big surfaces near-to-far, so hidden ground is never shaded
  gfx/WorldMaterial.js    walls and windows, roads, markings, terrain, water
  world/Foliage.js        tree and palm models (full and light) and their leaf / bark materials
  vehicle/CarSurface.js   paint finishes, car materials, grime, soot, worn paint
  vehicle/TireModel.js    combined-slip normalized Pacejka tire curve
  vehicle/Drivetrain.js   engine torque curve, clutch, gearbox (auto/manual), engine braking
  vehicle/VehicleConfig.js all tuning values for a car
  vehicle/Cars.js         the nine garage cars: physics configs, nitro, sound, paint colours
  vehicle/CarDesigns.js   the nine original body designs: shell curves, cabin, interior, wheels, lights and trim
  vehicle/CarBody.js      sculpted body skin, cut into panels with shut gaps; greenhouse (glass, pillars, roof), wheel arches, trim on the surface
  vehicle/CarPanels.js    what is behind the panels: door frames and cards, engine bay and engine, boot, crash beams
  vehicle/CarParts.js     reflection map, materials, detailed wheels, seats, steering wheel, gauge textures
  vehicle/CarVisual.js    builds a car from its design, driven only by the physics state (lights, signals, wheels)
  vehicle/TurnSignals.js  turn signals and hazards with self-cancelling
  vehicle/Nitro.js        nitro tank, regeneration, overheat lockout
  vehicle/Damage.js       crash detection from real momentum change, per-part body damage, per-wheel damage (looks only)
  vehicle/DamageVisual.js dents/crumples, scuffs & scratches, broken lights, glass per window, panels swinging on hinges and coming off, lost wheels
  vehicle/ratings.js      garage ratings, computed from the measured car-stats.json
  fx/ScreenFX.js          speed lines and nitro vignette (2D overlay)
  fx/Particles.js         pooled sparks, dust, glass, paint chunks, engine smoke (2 draw calls)
  fx/Debris.js            detached parts and lost wheels as Rapier rigid bodies
  world/ProvingGround.js  handling test area, its readout and zones
  world/DrivingCourse.js  driving course in the test area (parking, U-turn street, slalom, junction, fast corner)
  ui/Garage.js            garage screen: turntable preview, stats, paint, wheels, favourites, car swap, buying, upgrades
  ui/Menu.js              menu screens (title, pause, settings, controls, map, dialogs), keyboard / controller navigation
  ui/SettingsPanel.js     tabbed settings, graphics presets
  ui/ControlsPanel.js     key remapping, controller layout
  ui/HUD.js               speed panel (gear, speed, fuel, RPM bar), boost, objective card, money, key hints, skill popups, condition, pursuit
  game/Economy.js         every price and payout: car prices, upgrade costs, token cash, first-medal bonuses
  game/Skills.js          skill combos (power slide, big air, top speed, near miss) and their cash
  game/Wallet.js          the player's money (saved in localStorage)
  game/Career.js          owned cars, car prices, upgrade levels and costs, driver level (saved in localStorage)
  vehicle/Upgrades.js     performance upgrades: applyUpgrades(cfg, levels) changes the real physics config
  game/Events.js          the events: kinds, markers, courses, medals, rewards; delivery drop-offs; token spots
  game/Track.js           racing lines from road junctions: rounded corners, speed profile, projection, checkpoints
  game/RaceDriver.js      AI racer: pure-pursuit steering, braking points, traffic slowdown and passing, unsticking
  game/EventManager.js    markers and prompts, start / countdown, gates and laps, scoring, results, rewards, tokens
  game/EventVisuals.js    event markers, checkpoint gates, drop-off beacon, tokens (unlit, no physics)
  game/Progress.js        saved event results, medals, tokens and deliveries
  ui/EventHUD.js          event panel, countdown and banners
  ui/MapRender.js, Minimap.js, MapScreen.js   city map drawn once, the minimap and the full map
  nav/RoadGraph.js        GPS routing on the road grid, turn instructions
  nav/Navigator.js        destination, re-routing, guidance panel, destination beacon
  vehicle/Fuel.js         fuel tank and burn (player car only)
  world/Layout.js         world dimensions: city grid, canal, shore, Coast Highway
  world/Districts.js      the seven city districts (+ beach, harbour, port, highway), block types, district names
  world/Coast.js          countryside, Coral Beach, sea, pier + Ferris wheel, port, Coast Highway, links, bridge, boundary
  world/Signs.js          neon shop signs (one canvas atlas, original names)
  world/Places.js         the service places (where they are, what they are)
  world/Services.js       builds the service places: forecourts, buildings, colliders, zones
  world/Interactions.js   refuel / repair / wash / park / garage actions and prompts
  camera/CameraRig.js     chase / close / far chase, cockpit and hood cameras; distance setting; keeps out of walls
  world/City.js           procedural city: layout, colliders, sidewalks, canal blocks, palms, bins
  world/Buildings.js      generates each building from parts: heights, styles and colours from the seed; cables
  world/CityParts.js      the parts and their instanced renderer: only the buildings near the camera are drawn
  world/TrafficLights.js  signal cycle, read by the traffic AI
  traffic/Route.js        lane-level route planner (turns, lane changes, stop lines)
  traffic/HighwayRoute.js Coast Highway geometry (lanes by centreline distance) and its route for the same driver
  traffic/TrafficDriver.js AI driver: steering, speed control, signals, yielding, overtaking
  traffic/TrafficSystem.js spawning, density, recycling, lite/full physics switching, traffic offences
  traffic/PoliceForce.js  the police: who sees the player, wanted stars, extra units, roles in a chase, search, busted / escaped
  traffic/PoliceVision.js view cones (range, angle, blocked by buildings)
  traffic/ChaseDriver.js  drives one police car in a chase (steering and pedals only, same physics as every car)
  traffic/RoadPlan.js     shortest way through the street grid, including when to turn round
  traffic/Pedestrians.js  instanced walkers, crossings, obstacle avoidance, bus passengers
  traffic/TrafficTypes.js, TrafficModels.js  the seven vehicle types and their instanced models
  world/Parking.js        lay-bys cut into sidewalks, parked cars with static colliders
  world/RoadProps.js      speed-limit / yield signs, bus stops and shelters
  traffic/TrafficRenderer.js instanced meshes for all traffic cars
  ui/Settings.js          persisted settings (localStorage)
  audio/EngineAudio.js    synthesized engine, tire squeal, wind, rough-surface rumble
tests/physics-test.mjs    vehicle test bench
tests/traffic-test.mjs    traffic simulation: crashes, red-light runs, lane keeping, blocking scenario
tests/damage-test.mjs     crash & damage physics (headless)
tests/damage-smoke.mjs    crash & damage in the browser
tests/traffic-ai-test.mjs, pursuit-test.mjs, transition-test.mjs   traffic AI, police, physics switching
tests/traffic-smoke.mjs   integrated browser test
tests/helpers/world.mjs   shared headless city builder for the tests
```

### Vehicle physics

The car is a single Rapier rigid body with realistic mass (1350 kg), a low center of mass and inertia tensor. Everything else comes from forces applied each 1/120 s step. Nothing is animated.

1. **Suspension.** Each wheel casts three rays (center, front and back of the tire's lower arc). The highest required wheel position wins, so wheels roll smoothly up curbs. Each wheel then gets a spring, a damper (separate bump and rebound rates), anti-roll bars and a bump stop. The resulting load is the tire's normal force, so weight transfer under braking, acceleration and cornering emerges by itself.
2. **Tires.** The model is combined-slip: slip ratio and slip angle are normalized by their peak values, run through one magic-formula curve, and split back into longitudinal and lateral force. A spinning or locked tire loses side grip, which produces power oversteer and handbrake slides. Tires also lose grip slightly under load, and each surface has its own grip (asphalt, concrete, grass, dirt).
3. **Wheel spin.** Each wheel's angular velocity is integrated semi-implicitly against drive torque, brake torque and the tire force (secant linearization, three substeps), which keeps it stable even at zero speed. Engine inertia is reflected through the gear ratio.
4. **Drivetrain.** The engine has a torque curve, rev limiter, engine braking and a slipping launch clutch. Driven axles have a clutch-type limited-slip differential: how hard it can lock depends on the torque going through it (plus a small preload), so under power both wheels drive, but off the throttle and in tight turns the outer wheel can run faster than the inner one instead of dragging it into wheelspin. The gearbox has timed shifts and can be automatic or manual.
5. **Steering.** A held key reaches full lock in about 0.15 s at parking speeds and more gradually at speed, through a response curve that is only slightly softened around the centre. The player cars have 38-46 degrees of lock depending on the car (traffic 35) with strong Ackermann geometry, so the inside wheel turns tighter and nothing scrubs in a U-turn. The maximum angle shrinks progressively with speed so that a held key asks for about what the front tires can deliver on the current surface, plus up to 60% of their peak slip angle in slow and medium corners; that extra fades out between about 50 and 110 km/h and while sliding, so fast direction changes stay calm and handbrake turns do not get wider. An understeer assist eases the lock back when the front tires are pushed past their grip peak, so winding on more lock never makes the car plough wide. It does not act while the rear is sliding. A rack-speed limit applies. Letting go returns the wheel to the centre in about 0.2 s (faster at speed); reversing the key crosses the centre faster still, which makes countersteering easy. Settings → Gameplay has *Steering sensitivity* (how fast the wheel turns) and *Steering self-centring* (how fast it comes back).
6. **Tire force lag and slide heat.** Lateral force follows the slip angle with a relaxation length (0.28-0.75 m per car), which smooths turn-in. A tire that has been sliding loses a few more percent of grip until it grips up again (slide heat), so a slide settles into a controllable drift instead of snapping back. The front and rear axles are separate tire models (`cfg.rearTire` overrides), so each can have its own peak slip angle and how much grip is left once it lets go.
7. **Assists** (all can be toggled): ABS, traction control, and the steering assist. The steering assist only acts once the rear is past its grip peak (about 6 degrees of slip). Then it counter-steers like a driver's reflex; with the power on (or the handbrake held) it holds a drift angle instead of straightening the car. Steering into the slide opens the angle, counter-steering closes it, and lifting the throttle brings the car straight. Stability control cuts the power if the rear steps out far beyond a drift (fully while the slide is still growing, partly once it is coming back), and a stability brake compares the car's yaw rate with the one the steering asks for: if the car rotates faster than that with the rear sliding out, it brakes the outer front wheel (through the tire model, like any brake) so the rotation is caught before it becomes a spin. Both stay out of the way of slides started with the handbrake, so drifting still works; traction control then allows more wheelspin, like a car's sport mode. While drifting the automatic gearbox holds a low gear, but never 1st, which has no rev headroom for a slide.
8. **Pedals.** Keys are smoothed like real pedals (brake pressure builds in about 0.3 s, throttle in about 0.25 s). The brake pedal becomes reverse only after the car has been stopped for 0.3 s, and reverse speed is limited.

#### Handling per car

Each car is a different physics configuration, not just a different power figure: front/rear grip balance, rear tire falloff, relaxation length, steering rack speed and authority, spring and anti-roll rates, tire force height, drift hold angle and tyre surface factors. Measured with `npm run lab:handling` (full numbers in the table the lab prints):

| | Starter Coupe | Street Racer | Muscle Car | Supercar | Off-Road SUV |
|---|---|---|---|---|---|
| Layout | FWD | RWD | RWD | AWD | AWD |
| 0-100 km/h | 8.9 s | 5.5 s | 5.2 s | 3.4 s | 9.4 s |
| 100-0 km/h | 39.2 m | 35.3 m | 39.2 m | 31.9 m | 42.0 m |
| Turning circle, wall to wall | 10.0 m | 9.7 m | 11.8 m | 10.8 m | 12.0 m |
| Body roll, full lock at 100 km/h | 2.7 deg | 1.8 deg | 3.2 deg | 1.4 deg | 3.5 deg |
| Nose dive, full braking | 1.8 deg | 1.3 deg | 1.8 deg | 1.0 deg | 3.4 deg |
| Turn-in (yaw 63%, 60 km/h) | 0.25 s | 0.22 s | 0.28 s | 0.22 s | 0.28 s |
| Lateral grip, held key at 100 km/h | 1.07 g | 1.20 g | 0.97 g | 1.30 g | 0.97 g |
| Power slide (handbrake, then throttle) | regrips in 0.8 s | slides the whole 6 s test (peak 51 deg) | slides the whole 6 s test (peak 35 deg) | regrips in 0.6 s | regrips in 1.2 s |

#### Tight drifts, and a speed limit for them

Drifts on every preset are tighter, and drifting too fast ends in a spin or a roll. It all works through tyre forces and steering in `src/vehicle/Vehicle.js` (settings per preset in `src/vehicle/Handling.js`); nothing moves or rotates the car directly. AI traffic, police and racers don't use any of it.

- **Tighter line** (`driftGrip`, `driftRear`, `driftSteer`): while the handbrake is held, or the driver steers into the slide, the front tyres bite harder and the steering changes the drift angle more. With the wheel centred the slide holds as before. `driftBite` in `Cars.js` lowers the extra bite for the Street Racer, Supercar and Hypercar, which otherwise gripped up and ended the slide.
- **Roll control** (`rollSafe`): below the limit speed, a slide never uses more grip than 86% of what would tip that car over. This also stopped the Pickup from rolling in a 70 km/h handbrake turn on Easy, and the SUV at 90, which they did before.
- **Limit speed** (`driftSafe` to `driftWild`: Easy 101-133 km/h, Normal 94-122, Simulation 79-108): the faster a slide begins inside this range, the less the countersteer assist, throttle cut and roll control help. Unless the driver catches it, the car spins.
- **Digging in** (`trip`): a tyre dragged sideways faster than about 75 km/h digs in and pushes back much harder at ground level, which can roll the car.

Handbrake turn with full steering held (`npm run test:drift-limit` checks the pattern). Radius in metres on open tarmac, before -> now:

| | Easy 70 km/h | Easy 90 km/h | Normal 70 km/h | Normal 90 km/h |
|---|---|---|---|---|
| Starter Coupe | 22 -> 19 | 41 -> 32 | 33 -> 28 | 58 -> 43 |
| City Hatch | 25 -> 22 | 49 -> 39 | 35 -> 30 | 67 -> 56 |
| Sport Sedan | 25 -> 21 | 41 -> 36 | 37 -> 29 | 51 -> 40 |
| Street Racer | 15 -> 11 | 25 -> 15 | 24 -> 20 | 43 -> 39 |
| Muscle Car | 18 -> 13 | 30 -> 25 | 31 -> 26 | 55 -> 47 |
| Supercar | 19 -> 14 | 30 -> 23 | 24 -> 17 | 38 -> 29 |
| Hypercar | 22 -> 15 | 28 -> 26 | 24 -> 17 | 39 -> 29 |
| Off-Road SUV | 23 -> 20 | rolled -> 35 | 30 -> 19 | 47 -> 35 |
| Pickup Truck | rolled -> 18 | rolled -> 33 | 29 -> 23 | 47 -> 40 |

The same handbrake turn at higher speeds:

| | Before | Now |
|---|---|---|
| Easy, 110 km/h | holds (SUV and Pickup rolled) | every car holds |
| Easy, 120 / 130 km/h | holds (SUV and Pickup rolled) | five cars / every car spins; a longer slide can roll the SUV and Pickup |
| Easy, 150 km/h | holds (SUV and Pickup rolled) | Starter, Hatch, Sedan, Muscle, SUV and Pickup roll; Street and Supercar spin; the Hypercar can hold a short one |
| Normal, 110 km/h | every car holds | most cars spin |
| Normal, 150 km/h | every car holds | Starter, Hatch, Sedan, SUV and Pickup roll; Street and Muscle spin; Supercar and Hypercar can hold a short one |

A quick counter-steer still saves 7 of the 9 cars at 125 km/h on both presets. On Simulation the aids are off, so these inputs already spun most cars from 70 km/h; new there is that the Hatch, SUV and Pickup roll at 150 km/h. Full steering without the handbrake is as safe as before at 150 km/h. A rolled car is never disabled: R puts it back on its wheels.

#### Handling test area

Press **T** (or *Handling test area* in the pause menu) to go to a proving ground 1.5 km south of the city, with traffic off. Press **M** (controller: D-pad down) there to jump to a zone:

- a 700 m **measured straight** with a crash wall, a cone slalom, a skidpad, a 120 m drift pad, a bump strip (7 cm and 10 cm humps, a washboard, a kerb-height step and a kicker ramp) and dirt, grass and concrete pads;
- **parking**: eight 2.5 m bays between parked cars, and a 7 m parallel-parking gap against a kerb;
- a **U-turn street**, 12 m kerb to kerb with raised kerbs (city streets are 16 m);
- a **tight slalom**, eight cones 12 m apart;
- a **tight intersection**: two 9 m streets with raised corners and a 4 m kerb radius;
- a **high-speed corner**: a 180-degree, 75 m radius sweeper with a run-up straight;
- an **uneven road**: 345 m of rolling swells (10 cm), alternating one-side bumps (6 cm, only the left or right wheels), broken patches (2-4 cm) and two 35 cm crests.

A readout shows 0-60 / 0-100 times, braking distance and average deceleration, the turning circle (wall to wall, while turning slowly on full lock) and the tightest one so far, lateral G and the current and best slide angle. Press **F3** for the full telemetry (per-wheel load and slip). Hard-sliding tires leave skid marks and throw smoke (dust on dirt and grass).

Tests: `npm run lab:handling` prints every number above for all five cars; `npm run test:handling` checks them (progressive acceleration and braking, weight transfer, steering response and overshoot, no spins, drifts, surface grip, differences between cars, identical results at 30-144 fps, a 100 km/h wall hit). `npm run test:handling-browser` (needs `npm run dev`) drives the real page: test area, skid marks and smoke, camera FOV and braking reaction, surfaces, and the return to the city.

`npm run test:course` drives every car through the course with a scripted player that only uses the player's controls (steer, throttle, brake): turning circle forwards and in reverse, a U-turn in the 12 m street without touching a kerb, nose-first into a bay between two cars and back out on full lock, right and left turns at the tight intersection staying in lane, the tight slalom without hitting a cone, and the fast corner at about 82% of the car's grip without leaving the lane or sliding. `npm run test:course-browser` checks the zone picker (mouse, keyboard, controller), a real keyboard U-turn with the turning-circle readout, controller steering, and that the steering settings reach the car and are saved.

#### Handling presets

Settings → Gameplay → **Handling preset**. **Easy is the default.** Settings saved before this change, which still hold the old default (Normal), move to Easy once; choosing Normal again afterwards is kept. AI traffic always uses the older base tuning. The presets scale parts of the real vehicle model in `src/vehicle/Handling.js`. Nothing moves or rotates the car directly. Choosing a preset also sets the assist toggles below it, which can still be changed one by one.

| | Easy | Normal | Simulation |
|---|---|---|---|
| Assists selected | ABS, traction / stability, countersteer | ABS, traction / stability, countersteer | ABS only |
| Lateral tyre grip (cornering force, not braking or traction) | +40% | +20% | car's own |
| Downforce (grip that grows with speed squared) | 2.2x | 1.5x | car's own |
| Steering authority (cornering the steering asks for) | +40% | +20% | +5% |
| Front grip the steering lock may ask for | 100% | 98% | 112% (you can overdrive the fronts and understeer) |
| Slip-angle allowance kept at high speed | 150% of the car's | 125% | 135% |
| Key steering speed at high speed | 170% | 135% | 125% |
| Self-centring | 120% | 105% | 90% |
| Understeer assist (eases lock when the fronts are past their peak) | 130% | 100% | off |
| Rear grip | +6% | car's own | -2% |
| Tyre curve shape C (grip left once sliding) | x0.93 (more) | car's own | x1.05 (less) |
| Grip lost by a hot, slid tyre | 55% | 100% | 100% |
| Tyre load sensitivity | 100% | 100% | 140% (weight transfer matters more) |
| Anti-roll bars | 115% (less roll) | 100% | 78% (more roll and load transfer) |
| Stability brake gain / rear slip before it acts / yaw margin | 1.6x / 1.7 deg / 4% | 1x / 2.6 deg / 12% | 0.6x / 3.4 deg / 20% (only if turned on) |
| Throttle cut in big slides | 125% | 100% | 50% |
| Countersteer assist strength | 120% | 100% | 70% (off by default) |
| Wheelspin before traction control | 85% | 100% | 130% |
| Grass / dirt grip deficit given back | 35% | 0 | 0 |
| Extra steering lock at parking speed (fades out by ~32 km/h) | +10% | +5% | 0 |

Turning circle at walking pace, wall to wall (`npm run test:course`, all nine cars). The parking-speed lock makes Easy about 0.5 m tighter than Simulation in every car; the City Hatch turns tightest and the Pickup Truck widest:

| Preset | Hatch | Street | Starter | Super | Hyper | Sedan | Muscle | SUV | Pickup |
|---|---|---|---|---|---|---|---|---|---|
| Easy | 8.8 m | 9.2 m | 9.5 m | 10.2 m | 10.4 m | 10.5 m | 11.1 m | 11.3 m | 12.0 m |
| Normal | 9.1 m | 9.4 m | 9.8 m | 10.5 m | 10.6 m | 10.8 m | 11.5 m | 11.6 m | 12.3 m |
| Simulation | 9.4 m | 9.7 m | 10.0 m | 10.8 m | 11.0 m | 11.1 m | 11.8 m | 12.0 m | 12.7 m |

Turning at speed, full key held, steady state (`HS=base,easy,normal,simulation node tests/turning-measure.mjs`; old = the tuning before this update, which AI traffic keeps):

| Turning circle radius | old | Easy | Normal | Simulation |
|---|---|---|---|---|
| 100 km/h | 63-83 m | 42-59 m | 50-68 m | 61-81 m |
| 150 km/h | 139-188 m | 85-132 m | 106-152 m | 129-182 m |
| Cornering at 150 km/h | 0.89-1.27 g | 1.31-2.06 g | 1.09-1.65 g | 0.90-1.36 g |
| Time to 63% of the yaw response (60-150 km/h) | 0.22-0.46 s | 0.18-0.28 s | 0.21-0.36 s | 0.21-0.38 s |

Measured (`npm run test:presets`, every car, Easy / Normal / Simulation):

| | Easy | Normal | Simulation |
|---|---|---|---|
| Body slip, full key at 100 km/h | 0.5-1.9 deg | 1.3-2.9 deg | 1.9-3.9 deg |
| Car settled after letting go at the limit, 120 km/h | 0.22-0.39 s | 0.28-0.48 s | 0.33-0.56 s |
| Body roll per g of cornering, 100 km/h | 1.0-3.4 deg/g | 1.1-3.6 deg/g | 1.1-3.9 deg/g |
| Worst slip in keyboard slalom flicks | 1.8-3.0 deg | 1.4-3.2 deg | 2.2-6.3 deg |
| Understeer at the limit (front minus rear slip) | 3.8-4.5 deg | 3.3-4.0 deg | 3.9-4.5 deg |
| Cornering on grass | 0.86-1.14 g | 0.53-0.73 g | 0.54-0.73 g |

All three presets pass the whole driving course with every car, hold a straight line on the uneven road, never spin in the lab's steering, slalom, lift-off and trail-braking runs, and still start a handbrake drift; the rear-drive cars still hold a power slide on Easy. Easy now turns in so much harder that its peak body slip in quick keyboard flicks is about the same as Normal's (within 0.5 deg on average) rather than lower. In Simulation the countersteer assist is off, so a handbrake slide has to be caught with the keys. A keyboard countersteer catches it in every car.

#### Driving-feel update: countersteering, kerbs, walls and getting unstuck

- **Countersteering without the assist** was capped by the speed-sensitive steering limit (about 11-15 deg at 45 km/h), which is less than the slide angle, so a slide could not be caught even with a quick countersteer. When the rear is sliding and the driver steers against it, the lock may now open up to about the slide angle plus the tyre's peak slip angle (up to full lock), as a real steering rack allows. The understeer assist also stays out of the way while the rear is sliding. Before: Street Racer, assists off, handbrake turn plus keyboard countersteer spun (86 deg). After: caught at 33 deg.
- **Recovery (R)** used to lift the car where it stood, so a car inside or against a building stayed stuck. It now keeps the car where it is when that spot is clear. Otherwise it puts the car down at the nearest spot with room around it (0.6 m), preferring road level to the pavement and a heading along the street grid. The game also frees a car automatically when its body has been more than 25 cm inside solid scenery for half a second, and shows "Stuck? Press R" after 3 s of throttle without moving.
- **Kerbs and walls** (`npm run test:collision`): every car rides up a 15 cm kerb at 20-80 deg and 25-50 km/h with less than 3 deg of heading change and no launch. Wall hits at 15-35 km/h don't bounce the car back or flip it. A head-on hit at 35 km/h turns the car less than 10 deg. The car can reverse away afterwards. 120 and 200 km/h impacts never push it through a wall.

#### Steering and handling update (what changed and why)

Measured before the change, the cars already turned tightly at walking pace. They felt wide and hard to control for other reasons:
- At 25-50 km/h the steering cap only let the front tires use about a third of their slip angle, and the player cars had 0.85-0.95 g of lateral grip: wide at junctions.
- The limited-slip differential locked on wheel-speed difference alone, so in tight turns it dragged the unloaded inner wheel into wheelspin. Traction control then cut the power and the car scrubbed and bogged down.
- Nothing caught a rotation before it became a slide.

What changed (player cars only; traffic keeps its tuning):

| Parameter | Before | After |
|---|---|---|
| Full lock (`maxSteerAngle`) | 0.68 rad (39 deg), SUV 0.65 | Starter 0.78, Street 0.80, Muscle 0.70, Supercar 0.74, SUV 0.66 |
| Ackermann | 0.6 | 0.85 |
| Slip allowance on top of the grip-limited angle | 0.36 x peak, fading to 50% from 70 km/h | 0.6 x peak, fading to 30% between 50 and 110 km/h |
| Steering authority (share of tire grip a held key asks for) | 0.87-1.02 | 0.95-1.02 |
| Rack speed, parking / high speed (rad/s) | Starter 4.0/1.4, Street 4.6/1.25, Muscle 3.5/1.05, Supercar 4.6/1.6, SUV 3.6/1.2 | 5.2/1.6, 5.8/1.5, 4.5/1.05, 5.6/1.9, 4.0/1.3 |
| Centring speed (per second of wheel travel) | 3.5 | 4.6 (Muscle 4.0, SUV 4.2), adjustable 50-160% |
| Lateral tire grip (`mu`); `muLongScale` lowered so braking and traction stay the same | 1.00 / 1.13 / 1.08 / 1.24 / 0.97 | 1.15 / 1.28 / 1.17 / 1.40 / 1.07 |
| Rear grip balance (`rearGripScale`) | 1.10 / 1.05 / 1.12 / 1.07 / 1.06 | 1.12 / 1.08 / 1.14 / 1.09 / 1.08 |
| Low-speed tire regularisation (`lowSpeedRef`) | 3.5 m/s | 2.2 m/s (crisper at parking speeds) |
| Rear tire lag (`relaxLength`), Muscle / SUV | 0.6 / 0.75 m | 0.42 / 0.45 m (rear follows quick direction changes) |
| Rear slide heat, Street / Muscle | 0.27 / 0.2 | 0.4 / 0.32 (once sliding on purpose, the rear stays loose) |
| Limited-slip differential | locks on speed difference only (up to 2000 Nm) | also limited to 40 Nm + 30% of the axle torque |
| Stability brake | none | brakes the outer front wheel when the car over-rotates with the rear sliding |
| Settings | Steering sensitivity 50-150% | Steering sensitivity 50-180%, new Steering self-centring 50-160% |

Measured effect (`npm run lab:handling`, `npm run test:course`; the course was run on both versions):

| | Before | After |
|---|---|---|
| Turning circle, wall to wall | 11.1-12.4 m | 9.7-12.0 m |
| Street width used by a U-turn | 10.0-11.3 m | 8.4-10.8 m |
| Path radius, held key at 40 km/h (Starter) | 13.4 m | 11.9 m |
| Lateral grip at 100 km/h | 0.88-1.09 g | 0.97-1.30 g |
| Tight slalom, cones hit (all five cars) | 5 | 0 |
| Wheel centred / car settled after letting go at 120 km/h | 0.12 / 0.31-0.55 s | 0.09-0.11 / 0.28-0.48 s |
| Full lock + full throttle at 50 km/h, assists on (test coupe) | 12 deg body slip | 9 deg |
| 0-100 km/h, 100-0 km/h braking | | unchanged (within 0.05 s and 0.9 m) |

### Traffic

Traffic cars are real physics vehicles. They use the same `Vehicle` controller and tire model as the player's car, with sedan (FWD) and van configs and a cheaper single-ray suspension. The AI only operates pedals and a steering angle; it never moves a car directly. The handling-feel layers of the player's cars (tire relaxation lag, slide heat, keyboard steering and pedal shaping, drift assist) are switched off for traffic, because the AI's controllers were tuned on the instant tire response.

- **Routes**: right-hand traffic with two lanes each way. Cars pick a move at each intersection and change lanes ahead of it: right turns are taken from the outer lane, left turns (map corners only) from the inner lane. Lane changes are cancelled, or wait if the turn needs them, when the target lane is occupied.
- **Driving**: pure-pursuit steering from the rear axle, Intelligent Driver Model speed control, and speed limits based on curvature.
- **Rules**: cars stop for red lights and commit to or stop for yellow lights. They don't enter an intersection they can't clear. At T-junctions they yield to cross traffic.
- **Obstacles**: cars follow the vehicle ahead in their lane corridor, including the player's car. They honk at a player who blocks them. After a few seconds behind a stationary car, they pull around it at a crawl when the next lane is clear.
- **Upkeep**: wrecked, flipped or stuck cars are recycled out of the player's sight. New cars spawn 90–220 m away. Cars more than 450 m from the player (a couple of pixels tall) are moved to free roads 90–220 m from the player, one per frame, so the streets around the player stay busy in the bigger city; pedestrians more than 300 m away are moved likewise.
- **Settings**: Pause → Settings → Gameplay → Traffic density (off / light 16 / normal 30 / heavy 48).

Collisions with traffic trigger crash sounds through Rapier contact-force events.

### Garage

Nine cars, each with its own physics configuration, body, wheels, engine note and paint colours. Choose from the title screen or the pause menu (Garage). Picking a car replaces the player's physics vehicle: the old body is removed, and the new car is placed upright on the ground where you were. If it doesn't fit there, it goes to the start point and nearby traffic is cleared. The chase, cockpit and hood cameras frame each car by its size.

| Car | Drive | Top speed | 0-100 km/h | Grip | 100-0 km/h | Grass grip | Character |
|---|---|---|---|---|---|---|---|
| Starter Coupe | FWD | 159 km/h | 8.8 s | 1.04 g | 40.0 m | 0.59 g | balanced, understeers gently |
| City Hatch | FWD | 184 km/h | 8.1 s | 1.04 g | 39.8 m | 0.59 g | small turbo four, short wheelbase: the tightest turning circle, easy to park |
| Sport Sedan | AWD | 249 km/h | 4.4 s | 1.11 g | 36.4 m | 0.65 g | four doors, 500 Nm turbo six, planted and steady at speed |
| Street Racer | RWD | 219 km/h | 5.5 s | 1.17 g | 35.6 m | 0.67 g | light turbo four, revs to 8000, quick steering |
| Muscle Car | RWD | 199 km/h | 5.2 s | 0.95 g | 39.7 m | 0.55 g | 560 Nm V8, heavy nose, loose rear |
| Supercar | AWD | 289 km/h | 3.4 s | 1.27 g | 32.6 m | 0.72 g | mid-engine V10, downforce, carbon brakes |
| Hypercar | AWD | 329 km/h | 3.2 s | 1.31 g | 31.9 m | 0.74 g | hybrid: twin-turbo V8 plus electric torque from standstill, the most grip and downforce |
| Off-Road SUV | AWD | 174 km/h | 9.4 s | 0.93 g | 42.4 m | 0.79 g | long-travel suspension, all-terrain tyres |
| Pickup Truck | AWD | 179 km/h | 6.2 s | 0.93 g | 42.1 m | 0.77 g | 2.3 t, 600 Nm V8, all-terrain tyres, the toughest body |

Measured by `npm run bench:cars` (the bench uses the base tyre tuning, without the Easy / Normal grip bonus). Each car also has its own engine sound: cylinder count and tone set the note, and the turbo cars (City Hatch, Sport Sedan, Street Racer, Hypercar) add a spooling whistle and a blow-off hiss when you lift; the Hypercar adds an electric whine that rises with road speed.

Top speeds come from each car's gearing plus an electronic limiter. Everything else emerges from torque curves, mass, weight distribution, tires, suspension and brakes. The garage shows the measured numbers from `src/vehicle/car-stats.json`. After changing a car's tuning, run `npm run bench:cars`. `npm run test:cars` fails if the file no longer matches what the cars actually do.

#### Buying cars, upgrades and progression (Stage 6)

The Starter Coupe is free. The other cars cost money, earned from events (races, drift, deliveries, tokens) and skill cash (slides, near misses, air, top speed). Prices: City Hatch $4,000, Street Racer $8,000, Off-Road SUV $9,000, Pickup Truck $10,000, Muscle Car $12,000, Sport Sedan $15,000, Supercar $30,000, Hypercar $50,000. Saves made before this update keep the car that was selected, once, so nobody loses the car they were driving.

In the garage, locked cars show their price and how much more you need; their dots in the car strip are dimmed. You can still look at a locked car, rotate it, and read its stats. Buying takes two presses (Buy, then Confirm within 4 seconds) so a stray Enter can't spend your money. The top strip shows money, driver level (level n needs 500·(n−1)² total earnings), cars owned, events completed and wins, and tokens.

Each owned car has four upgrades, three levels each. Prices scale with the car's value: levels cost $400 / $900 / $1,800 on the Starter and twice that on the Hypercar (Street Racer engine: $450, $1,050, $2,100). Upgrades change the real physics configuration (`src/vehicle/Upgrades.js`); nothing is faked:

| Upgrade | What changes per level | 
|---|---|
| Engine | torque +7 %, limiter +3.5 % (gearing unchanged) |
| Tires | tyre grip +4 % |
| Brakes | brake torque +15 %, longitudinal grip +2.5 % |
| Nitro | tank +0.6 s, recharge 12 % quicker |

Measured at level 3 by `npm run bench:cars` (base → upgraded):

| Car | 0-100 km/h (engine) | Top speed (engine) | Grip (tires) | 100-0 km/h (brakes) | Nitro tank |
|---|---|---|---|---|---|
| Starter Coupe | 8.8 → 7.9 s | 159 → 174 | 1.04 → 1.15 g | 40.0 → 36.9 m | 4.5 → 6.2 s |
| City Hatch | 8.1 → 7.5 s | 184 → 201 | 1.04 → 1.15 g | 39.8 → 36.7 m | → 6.2 s |
| Sport Sedan | 4.4 → 4.0 s | 249 → 273 | 1.11 → 1.22 g | 36.4 → 34.1 m | → 5.7 s |
| Street Racer | 5.5 → 5.0 s | 219 → 239 | 1.17 → 1.29 g | 35.6 → 33.5 m | → 5.7 s |
| Muscle Car | 5.2 → 4.7 s | 199 → 216 | 0.95 → 1.04 g | 39.7 → 36.1 m | → 6.7 s |
| Supercar | 3.4 → 3.4 s (0-160: 6.3 → 5.8 s) | 289 → 317 | 1.27 → 1.40 g | 32.6 → 29.9 m | → 5.3 s |
| Hypercar | 3.2 → 3.2 s (0-160: 5.5 → 5.2 s) | 329 → 361 | 1.31 → 1.45 g | 31.9 → 29.6 m | → 5.1 s |
| Off-Road SUV | 9.4 → 7.9 s | 174 → 192 | 0.93 → 1.03 g | 42.4 → 38.7 m | → 6.7 s |
| Pickup Truck | 6.2 → 5.4 s | 179 → 197 | 0.93 → 1.03 g | 42.1 → 38.7 m | → 6.7 s |

The Supercar and Hypercar are traction-limited off the line, so the engine upgrade doesn't make their 0-100 time quicker. It helps from about 100 km/h up (0-160 and top speed). The garage stat bars show the upgraded value with the gain in a lighter colour. With several upgrades, the garage adds each upgrade's measured effect. Against a measured fully upgraded Starter Coupe, that estimate is within 0.01 s for 0-100, 0.9 m for braking (the estimate is slightly optimistic) and 0.01 g for grip.

Keys in the garage: `1`-`4` buy the next engine / tires / brakes / nitro level, `B` buys the car. On a controller, LT picks an upgrade row and RT buys it.

#### Economy

All prices and payouts are in `src/game/Economy.js` (event prizes are with the events in `src/game/Events.js`). `npm run test:economy` checks them as a whole:

- **Every event pays about the same per minute** at gold pace, counting 20 s for the countdown and results: $700-790 a minute (Downtown Dash $781, Coast Loop GP $789, Neon Sprint $716, Ring Road $696, Speed Trap $773, Drift $750, Rush Hour $764). Before, the Speed Trap paid twice what the Ring Road did ($1,424 against $610 a minute), so repeating it was the only sensible way to earn.
- **First medals pay double**, so trying every event is the quickest start. The one-off bonuses add up to $8,800 at gold.
- **Holding top speed** only pays for 8 s per run. Before, cruising the highway at 300 km/h with a x5 multiplier paid about $2,400 a minute for as long as you didn't crash.
- **A flat medal curve**: silver pays about 70% of gold and bronze about 50% (before: about 65% and 35%), so casual players, who mostly win bronze, still progress at a reasonable pace.
- **Cars are cheaper** (everything together, every upgrade included, is $284k instead of about $380k), and upgrades cost less, so tuning the Hypercar fully costs half the car ($24,800).

Pacing model: the player drives the eight events in turn, with 45 s of driving between markers and some skill cash on the way, always at the same medal, buying the next car as soon as they can, and stopping for ~70 s every 15 minutes to refuel or repair (measured in the playtest below). This is a model, not a human playtest, and real players will mix events and free-roaming.

| Car | Casual (bronze) | Typical (silver) | Skilled (gold) |
|---|---|---|---|
| City Hatch | 10 min | 7 min | 6 min |
| Street Racer | 36 min | 20 min | 11 min |
| Muscle Car | 1.6 h | 57 min | 33 min |
| Sport Sedan | 2.8 h | 1.7 h | 1.0 h |
| Supercar | 5.2 h | 3.3 h | 2.0 h |
| Hypercar | 9.2 h | 5.8 h | 3.7 h |

##### Playtest (`node tests/playtest-economy.mjs`, needs `npm run dev`)

The script plays a fresh save in the real page with traffic on: the AI racer's driver drives the player's real physics car through all eight events and between the markers, and the script records what was really paid and how long it took. Rendering is skipped during the run (timing is by simulated time, so results are the same; it lets the software-rendered test browser run at real speed).

| Event | Starter Coupe | Street Racer |
|---|---|---|
| Downtown Dash | 3rd, 132 s | 3rd, 185 s |
| Neon Sprint | silver 65 s (one run), no medal 83 s (another) | gold, 58 s |
| Ring Road Time Trial | bronze, 167 s | no medal, 191 s (car at 46% after a crash) |
| Coast Speed Trap | bronze, 53 s (386 km/h) | silver, 45 s (426 km/h) |
| Harbor Courier | not finished by the bot | $1,010 in 52 s |
| Coast Loop GP | 3rd, 202 s | 3rd, 181 s |
| Ironworks Drift, Rush Hour Dodger | 0: the bot can't drift or look for near misses | 0 |

First pass through every event, including first-medal bonuses: Starter Coupe $4,630 in 22 minutes ($210 a minute), Street Racer $7,530 in 23 minutes ($331 a minute).

What it showed:
- **Event and travel times match the model.** Events took about as long as the model's silver times, and drives between markers averaged 57-62 km/h in traffic (shorter than the 45 s assumed).
- **The bot plays like a casual player.** It mostly won bronze or 3rd, which is why the medal curve was flattened (above).
- *(The passes below ran before the damage redesign. Crashes no longer touch the engine and a car never breaks down, so the engine failures and the failed Ironworks Drift would not happen now; only fuel and the time to repair the looks remain.)*
- **Fuel and damage cost time.** A full tank lasted about 15 minutes of event driving (the Street Racer used 84% in 13 minutes), and crashes in traffic wore the car down to an engine failure once. Both are free to fix, but they take a stop, now counted in the pacing model.
- **Not measured:** drift and near-miss events (the bot can't do them), and how much skill cash a human earns between events (the bot earned $0-100 per leg).
- **Bot limits, not game bugs:** a route that starts at a marker off the street grid (the highway link roads) can fail; the script then places the car at the next marker and says so.

**The bot now drives like a player** (a "human" layer around the AI racer's driver):
- **Recovery:** when stuck or facing the wrong way, it brakes to a stop so the car selects reverse, backs off with the wheels turned to swing the nose back toward the road, and drives on. After three failed tries, or when on its side, it presses R (the game's own reset).
- **Dodge mode (near-miss hunting):** it laps a loop of downtown streets around the marker at up to 86 km/h. It picks the next car it can pass at least 9 m/s faster (oncoming, or slower in its own lanes) and only if it has time to line up. It aims for 0.45 m of clear air beside it, and yields to cars crossing its path at junctions.
- **Drift mode:** keyboard-style inputs: turn in, handbrake, then throttle with the steering centred so the game's countersteer assist holds the slide.

A second Street Racer pass with this bot earned $7,733 in 22.2 minutes, counting its three repair stops ($348 a minute). It won Downtown Dash, took gold on Neon Sprint and bronze on the Speed Trap, and delivered for $750. It reversed out of trouble 14 times and pressed R twice, and every drive between events except the one from the Speed Trap marker made it. Crashes in traffic still broke the engine three times (Ring Road, Rush Hour, Drift). It ran out of time once on the Coast Loop GP, and a rerun drove a clean lap.

**Full passes with the finished bot** (near-miss hunting and the drift scoring change included; repair stops counted at 68 s each):

| | Starter Coupe | Street Racer |
|---|---|---|
| Downtown Dash | 3rd | 2nd |
| Neon Sprint | silver | bronze |
| Ring Road | silver | gold |
| Rush Hour Dodger | 0 of 6 | 2 of 6 |
| Ironworks Drift | engine failed | engine failed |
| Speed Trap | silver | finished, no medal (damaged) |
| Harbor Courier | $1,030 | $740 |
| Coast Loop GP | 3rd | 2nd |
| Earned | $9,790 in 20.0 min ($489 a minute) | $11,076 in 26.6 min ($416 a minute) |
| Repair stops | 1 | 4 |

- **Compared with the first pass** ($210 and $331 a minute, which also left out any repair stops), both cars earn more. Part of that comes from the flatter medal curve (silver and bronze now pay 70% and 50% of gold), not only from the bot.
- **The Street Racer crashes much more than the Starter.** Its engine broke on three drives between events and once in the drift event. In both Street Racer passes the drive from Neon Sprint to the Ring Road ended in a broken engine with 635 m left. A broken car can't move, so the bot kept reversing and pressing R until the leg timed out (145 reverses, 45 resets).

**The repeated Neon Sprint crash was the bot, not the game.** An impact log (`TELEMETRY=1`) and a recorded path (`TRAIL=n`) showed one hit each time: a lamp post at the kerb, 36 m past a junction, at 77-87 km/h. Neon Sprint ends at the finish line with the car at full speed: the Street Racer crossed it at 138 km/h, 10 m before a sharp right turn. The script then planned the next drive without stopping, so the bot tried the turn at that speed and slid into the post. The slower Starter got away with it. Braking in a straight line wasn't enough either, because the car was already drifting toward the kerb. A player brakes in lane, and so does the bot now: it follows the road ahead with a target speed of zero before planning the next drive. Recreated with `LAUNCH="336,92,-90,38"` (and 40 m/s), the car stops in lane with no impact and drives the 970 m to the Ring Road in 42.5 s.

Two more bot fixes from the same logs: a drive now ends as soon as the engine fails, and the bot doesn't drive a broken car. A third Street Racer pass with these fixes (the Neon Sprint crash fix came after it) had one engine failure instead of four, 15 reverses and 3 resets instead of 145 and 45, and earned $8,033 in 19.5 minutes ($411 a minute). That one failure was the Neon Sprint drive again: it won gold there, so it crossed the finish faster still.

**A fourth Street Racer pass with braking in lane** (`TELEMETRY=1`) earned $13,125 in 18.2 minutes, counting one repair stop ($720 a minute, close to the $700-790 gold-pace figure). The Neon Sprint drive that broke the engine in every earlier pass now ends with the car stopped in lane: it took gold there and drove the 884 m to the Ring Road at condition 100. The bot reversed 6 times and pressed R once.

| Event | Result |
|---|---|
| Downtown Dash | 2nd |
| Neon Sprint | gold |
| Ring Road | gold |
| Rush Hour Dodger | failed, 4 of 6 near misses |
| Ironworks Drift | 334 points, no medal |
| Speed Trap | bronze |
| Harbor Courier | did not start (see below) |
| Coast Loop GP | 1st |

Still open from this pass:
- The engine broke once, on the drive to the Coast Loop GP: a lamp post at about 41 km/h, 31 m from the marker. It was repaired before the race.
- Three wall scrapes at 18-21 km/h on the drive to Harbor Courier left that leg 279 m short, so the car was placed at the marker. The job then would not start: the car was outside the marker and moving at about 1 m/s. Placed there by hand, with or without damage, the car stays put inside the marker, so something pushed it, probably traffic. The start-failure log now records the car's position and the distance to the nearest traffic car.
- **Rush Hour Dodger did worse inside a full pass** (0 and 2) than alone (3-4), with telemetry off, so the cause isn't recorded. The car arrived after 10+ minutes of driving and fewer cars may have been around.

**Script fixes:** a car that broke down on the way to an event is now repaired before the event starts; before, the event failed at once (or the script crashed on the delivery). Repair stops were logged as 68 s but never added to the game time, so the earlier per-minute figures were too high; they now count, and the figures above are corrected.

Drift findings (`npm run test:drift`, headless, open tarmac, using the event's own scoring):
- Circling (`EXPLOIT=1 node tests/drift-lab.mjs`): the rear-drive Street Racer scores 4,400-4,600 points in 20 s by holding a power-drift circle (35 m across), and about 2,800 with donuts on the Normal preset (24 m). That's gold (3,200) in under 15 s. In the real Ironworks streets circling doesn't work: on Easy the stability control keeps the car under the 6 m/s the score needs, and on Normal the circle hits a wall within 2 s. So it isn't changed.
- Corner drifts by the playtest bot ended in walls. A human playtest is still needed to see what a skilled player scores in the city.

**AWD drift mode (Supercar, Hypercar).** These two couldn't hold a slide on the throttle: their even 50/50 split let the front axle pull the car straight within about half a second (slide 0.36-0.38 s in the handling lab). Now, in a slide the driver started (handbrake, then throttle), all of the drive goes to the rear. Traction control allows a bit more wheelspin (x2.6 against x1.8 for other cars), and the sliding rear stays looser (`slideHeatDrop` 0.15, was 0.08). The drift mode fades back to 50/50 between about 85 and 105 km/h, where the front pulls the car straight. In normal driving the split stays 50/50, so launch, braking, grip and garage stats are unchanged (`npm run test:cars` passes against `car-stats.json`). The settings are `awdDriftBias` in `src/vehicle/Cars.js`; the split is in `src/vehicle/Vehicle.js`.

| Handling lab (base tuning, 6 s) | Before | Now |
|---|---|---|
| Supercar, throttle-only power slide | 0.38 s, regrips at 0.57 s | 5.4 s, never regrips |
| Hypercar, throttle-only power slide | 0.36 s, regrips at 0.53 s | 4.4 s, regrips at 5.6 s |
| Counter-steer catches the slide | 0.50-0.53 s | 0.77 s |
| Let go of everything: straight again | 0.54-0.57 s | 0.65-0.68 s |
| Spins in any drift test | none | none |

Two versions were dropped along the way, both caught by the circling test. A permanent 40/60 rear bias made both cars launch faster (Hypercar 0-100 km/h 3.18 s to 2.72 s), which would change the garage stats. A drift mode with no speed fade let them accelerate while sideways: a Hypercar on Normal circled at 110-190 km/h, and street-style slides scored 3,000-5,000 points in 20 s, twice the Muscle Car.

These two now drift like rear-drive cars, so they get no drift bonus and score x1 (`driftFactor` in `src/game/Economy.js`). On Normal they can still circle for 5,900-8,200 points in 20 s, but their circles are 50-100 m across. The Ironworks Drift zone is a grid of 16 m streets, so no such circle fits (the Street Racer's 35 m one doesn't either).

**Drift fairness.** Front- and all-wheel-drive cars can't hold a slide on the throttle, so they could hardly score. The first version of the fix (x2 for front drive, x1.5 for all-wheel drive), with the best street technique (repeated handbrake turns or long handbrake slides, no circling), 20 s, Easy preset:

| Car | Drive | Raw points | x factor | Scored |
|---|---|---|---|---|
| Starter Coupe | FWD | 407 | x2 | 814 |
| City Hatch | FWD | 585 | x2 | 1,170 |
| Sport Sedan | AWD | 656 | x1.5 | 984 |
| Supercar | AWD | 862 | x1.5 | 1,293 |
| Hypercar | AWD | 851 | x1.5 | 1,277 |
| Off-Road SUV | AWD | 408 | x1.5 | 612 |
| Pickup Truck | AWD | 549 | x1.5 | 824 |
| Street Racer | RWD | 1,192 | x1 | 1,192 |
| Muscle Car | RWD | 2,417 | x1 | 2,417 |

With the drift mode and a new street technique in the test, **power slides** (a handbrake kick, then about 2.3 s holding the slide on the throttle, alternating sides), the Street Racer turned out to score 1,440, not the 1,192 the old techniques found (its rear-drive physics is untouched). Against that, front-drive cars averaged 69% (the bar is 70%), all-wheel drive 64% and the Starter Coupe 57% (the bar is 60%), so **the bonuses were raised from x2 / x1.5 to x2.2 / x1.9**:

| Car | Drive | Raw points | x factor | Scored | Best technique |
|---|---|---|---|---|---|
| Starter Coupe | FWD | 407 | x2.2 | 895 | long handbrake slides |
| City Hatch | FWD | 585 | x2.2 | 1,287 | long handbrake slides |
| Sport Sedan | AWD | 656 | x1.9 | 1,246 | long handbrake slides |
| Supercar | AWD, drift mode | 1,126 | x1 | 1,126 | handbrake turns |
| Hypercar | AWD, drift mode | 1,071 | x1 | 1,071 | handbrake turns |
| Off-Road SUV | AWD | 408 | x1.9 | 775 | long handbrake slides |
| Pickup Truck | AWD | 549 | x1.9 | 1,043 | long handbrake slides |
| Street Racer | RWD | 1,440 | x1 | 1,440 | power slides |
| Muscle Car | RWD | 2,417 | x1 | 2,417 | handbrake turns |

Front-drive cars now average 76% of the Street Racer, all-wheel drive 73%, and the Starter 62%, and `npm run test:drift` passes. The x2.2 is set by the Starter (it needs at least x2.12 for 60%); the x1.9 leaves a little margin over the x1.76 the all-wheel-drive average needs. One side effect: the Sport Sedan (x1.9) now outscores the Supercar and Hypercar (x1, drift mode) on the Ironworks streets, by about 10-15%. Those two can still circle for far more where there's room.

After the tighter-drift update the raw points moved, and the factors and medal targets were left alone: Starter 417, Hatch 606, Sedan 895, Supercar 813, Hypercar 2,440, SUV 451, Pickup 619, Street Racer 1,276, Muscle Car 2,619. Front-drive cars now average 88% of the Street Racer and all-wheel drive 109%. The Hypercar's 2,440 is its luckiest entry speed; averaged over nearby speeds it scores about 1,580 (974 before).

Before any factor, front-drive cars managed 34-49% of the Street Racer's score and all-wheel-drive cars 34-72%. The physics is unchanged: the factor (`DRIFT_DRIVE_FACTOR` in `src/game/Economy.js`) only multiplies the points. The medal targets are unchanged, so the rear-drive cars score exactly what they did. The Muscle Car stays the drift car. Over the 60 s event, every car can reach bronze at this pace. `npm run test:drift` fails if either drivetrain averages under 70% of the Street Racer, if the Starter falls under 60%, or if any car can't reach bronze.

**Rush Hour Dodger with the near-miss bot** (6 near misses within 90 s; gold under 35 s, silver 55 s, bronze 90 s):

| Car, traffic | Near misses | Result |
|---|---|---|
| Street Racer, Normal (3 runs) | 4, 4, 3 | Time up |
| Starter Coupe, Normal | 3 | Time up |
| Street Racer, Heavy | 6 | Bronze, 72.7 s |

The old bot got 0 and broke its engine. No run broke the engine this time (condition 87-100%). Each run logs every planned pass (closest gap, closing speed, counted or not; `TELEMETRY=1`). Almost every pass that got within 1 m counted, so the bot's driving is accurate. What holds it back is how few cars there are to pass: on Normal traffic (30 cars around the player) it found only 2-9 chances in 90 s. On Heavy (48 cars) it found enough to finish.

**Finding, not changed yet:** at Normal traffic even a precise bot can't finish, and the gold time (35 s for six) looks out of reach at any density. A human might find more chances by choosing busier streets, but that's not measured.

### Car models

Every car is an original procedural model (no real-world brands, logos or bought assets), generated in the browser from a few curves per design in `src/vehicle/CarDesigns.js`:

- **Body**: a sculpted skin computed from the design's curves: side-view roof and sill lines, plan view, a ten-knot cross-section with a sharp shoulder crease, a shaped nose and tail, wheel-arch blisters, fender crowns, hood ridges and pressed flanks. The doors (four on the sedan, SUV and pickup), hood, trunk lid or liftgate, and bumpers are cut out of that skin as real panels with gaps between them, folded edges and an inner side. Behind them are door frames, an engine bay with an engine, a boot (an open bed on the pickup) and a crash beam with a radiator.
- **Glass cabin**: windshield, side and rear windows in tinted, reflective glass, with A, B and C pillars and a painted (or black) roof. The windows are see-through, so the interior shows from outside.
- **Interior**: dashboard with lit gauges and a centre screen, door cards, centre console with gear lever, bucket or bench seats with headrests (rear seats where the car has them), pedals, and a steering wheel that turns with the steering. The cockpit camera sits in the driver's seat, under the headliner, with the pillars framing the view.
- **Lights**: headlamps with reflector housings, projector or LED elements and a clear lens; daytime running lights; tail lamps that brighten when braking; a third brake light; reverse lights in reverse; amber turn signals front, rear and on the mirrors (also hazards). Number plates are blank.
- **Wheels**: lathe-modelled tyres with sidewalls, shoulders and tread grooves (chunky all-terrain blocks on the SUV), rims with lips and shaped spokes (six-spoke, mesh, five-spoke, split ten-spoke forged, steel off-road), brake discs, calipers, lug nuts. They spin, steer and move with the suspension from the physics; the garage rim and finish options still work.
- **Paint and materials**: see Graphics above. Every part knows its rest position on the car (`aWear`), so flakes, grime and wear stay put when a panel dents, swings or falls off.

| Car | Look |
|---|---|
| Starter Coupe | crisp two-door: slim swept lamps with three projectors, wide honeycomb mouth, fog lamps in black corners, creased haunches, one lamp blade across the tail, twin exhausts |
| Street Racer | wide-body tuner: bolt-on black arches, thin lamps, split mesh mouth, splitter on rods, canards, hood pins and vents, big rear wing, diffuser fins, gold mesh wheels |
| Muscle Car | long hood and fastback: recessed full-width grille with four round lamps, chrome blade bumpers, twin-nostril shaker scoop, stripes, gills, triple vertical tail lamps in chrome frames, ducktail, V8 |
| Supercar | mid-engine wedge: high fender crowns, blade lamps, low split intakes, scooped flanks with a floating blade, louvred engine lid, hexagon tail lamps in a mesh panel, high centre exhausts |
| Off-Road SUV | upright box: black slotted face with round ringed lamps, winch bumper with tow hooks, contrast roof, wide arch lips, steps, roof rack with a light bar, liftgate with the spare wheel |
| City Hatch | short-nosed hot hatch: rounded lamps with a light ring, triple corner lights, floating black roof, black arch lips, C-shaped tail lamps joined by a black band, roof spoiler |
| Sport Sedan | long four-door: tall chrome-framed grille with vertical bars, twin-element lamps, chrome window line and handles, L-shaped tail lamps, four exhausts |
| Hypercar | teardrop canopy: stacked light blades, a keel between two big ducts, very high fender crowns, hollowed doors, exposed carbon engine lid with louvres, long fin, swan-neck wing |
| Pickup Truck | heavy crew cab: slab grille with a thick chrome crossbar, stacked C-shaped lamps, steel bumpers, a real load bed under a ribbed cover, sports bar with lamps, stamped tailgate |

Size and cost: 101k-142k triangles per car, against 38k-52k before the redesign (the wheels are the largest share, the all-terrain tread most of all), in about 120-170 draw calls with shadows. Race rivals use a lighter mesh of the same designs. A car is built when you pick it, not every frame: about 0.2-0.4 s on the headless test machine. Only the player's car, race rivals and garage previews use these models; AI traffic keeps its cheap instanced ones. Real-GPU frame rates were not measured here. `npm run test:models` (browser) checks every car's budget, lamps, glass, interior, mirrors, brake / reverse / signal lights, spinning and steering wheels, the steering wheel and the cockpit eye position.

### Nitro

Hold Shift (or the on-screen BOOST button, or X on a gamepad) with the throttle on. Nitro multiplies engine torque (×1.45–1.65 depending on the car), and that extra torque goes through the gearbox and tires like any other. While boosting, the car's limiter is raised by 8%, so the extra speed is earned, not added. A full tank lasts 3.6–5 s depending on the car. It refills over ~15 s, starting 1.2 s after you let go. Running it completely empty overheats the system: no recharge for 2.5 s, and no boost until the tank is back to 25%. Effects: exhaust flames, speed lines, a wider camera FOV, a light edge vignette, and whoosh, hiss and blow-off sounds.

### Crashes & damage

**Detection (real physics, no scripted crashes).** The car's own forces (suspension, tires, drag) are applied as impulses before each physics step, so the velocity the body should have afterwards is known. The difference after Rapier's step is the contact impulse from whatever was hit, divided by the car's mass. That is the real momentum transfer. Hitting the same car, a heavy SUV feels a smaller velocity change, takes less damage and shoves the other car harder. The change is summed over an 83 ms window:
- Below 1.6 m/s nothing happens.
- Up to 1.9 m/s (about a 7 km/h bump) you only hear it.
- Above that, damage grows with the velocity change to the power 1.35.

Damage is dealt only when an impact's peak grows, so pushing along a wall can't keep re-damaging the car; sliding along a wall or a car (over 3 m/s along it) leaves scratches and sparks, and wears the parts that rub (up to 42%, never enough to tear a panel off). Rapier's contact manifold gives every solver contact point and the normal. They decide where the damage lands and what was hit: wall, pole, vehicle or ground.

**Damage is bodywork only.** Crashes never change the engine, the steering, the brakes, the tyre grip, the top speed or the acceleration, and the car is never disabled: it always drives. (The tests drive a clean car and a car with every panel wrecked through the same 0-80, top-speed, steering and braking runs and compare them.)

**Location-based, per part.** 30 body parts each keep their own damage (0-1): front and rear bumpers, grille, hood, trunk, four fenders, both doors, side skirts, mirrors, front and rear side windows, windshield, rear window, roof, each headlight and taillight, both number plates, the exhaust and the cabin trim. Each wheel has its own damage too. A hit is spread over the parts near the contact patch (the box spanned by the contact points, in body coordinates), weighted by distance and by how squarely each part faces the obstacle. A wide hit (a wall face) spreads the same energy over more parts than a pole does, and heavier cars take less. So:
- Front hits dent the bumper, grille and hood, crack and then break the headlights, and dent the front fenders. Rear hits do the same at the back. Side hits dent the doors, fenders and skirts, crack the side window and knock the mirror off. Landing on the roof caves it in.
- Every part feels a real crash. From roughly 20 km/h into a wall, part of the blow travels through the shell to the whole car: most near the hit, less further away. After a 60 km/h crash every one of the 30 parts and all four wheels are marked, with the side that was hit far worse than the rest.
- Repeated hits in the same place deepen the same dent and push that part further. A small knock (16 km/h) gives a small local dent, not a damaged-looking car.
- For scale, the Starter Coupe's condition after one head-on into a wall: 98% at 16 km/h, 82% at 25, 64% at 35, 47% at 55, 28% at 80. Curbs and rough roads do no damage.
- Roof accessories (the SUV's roof rails and crossbars, the Hypercar's roof scoop, the Pickup's cab light bar) follow the roof: they bend and twist from about 18% roof damage and come off as debris at 70%. Rear wings and spoilers (Street Racer, Supercar, Hypercar, Hatch, SUV) do the same with the trunk, coming off at 80%. Repairs put them back.
- Thresholds: lights crack at 30% and break at 60%; glass cracks at 25% and shatters at 70%; a mirror comes off at 30%; a bumper hangs loose at 45% and comes off at 90%; a number plate bends at 20% and drops off at 60%; the exhaust hangs from 30% and falls off at 75%; the centre screen cracks at 25% and dies at 60%; the hood and trunk lid fold up in the middle from 20%, more as the damage grows. A severe hit also flexes the shell enough to crack the glass at that end or side.

The HUD condition panel shows the overall %, Front / Sides / Rear / Roof and the wheels left (4/4). Levels: Good, Dented, Badly damaged, Wrecked. They are labels only: every level drives the same.

**Doors, hood and trunk come off.** Each has a strain on its hinges and latch, separate from its dents. A blow on the panel strains it most; a severe crash anywhere twists the shell and strains the others a little; a roof landing squeezes the door frames.
- At 42% the latch gives and the panel swings on its hinges, moved by the car's own acceleration and the wind: doors fly open when you brake or turn, the hood flutters (kept low enough to see over).
- At 100% the hinges tear and it comes off as one rigid body with everything mounted on it (a door is about 20 kg, with its glass, handle and mirror), tumbles and settles on the road. What was behind it shows: the cabin, the engine, the boot.
- Measured with the Starter Coupe: a 30 km/h side hit on a wall only dents the door, 45 leaves it swinging, 55 tears it off, and repeated hits at 40 also do it. Head-on, the hood springs open at about 55 km/h and comes off at about 80. Above 108 km/h the wind slowly tears a loose panel off.
- Race rivals lose their parts the same way.

**Detachable wheels.** A side hit near a wheel damages that wheel. A post at the wheel does more to it than a whole-side wall hit, which shares the energy between the front and rear wheels. Very heavy head-on and rear crashes crumple right back to the wheels at that end. A bent wheel leans and wobbles as it turns. The strain on its mounting is counted separately, and a wheel comes off only when that reaches 100%, so wheels take as much as ever to lose:
- Its tyre and rim become a separate Rapier rigid body: a 20 kg rounded cylinder of the wheel's size. It keeps the car's velocity at that corner and the wheel's spin, and gets knocked away from the hit.
- It bounces (with a thud), rolls, slows from rolling resistance, wobbles and falls over. It collides with the world, not with cars, so it can't launch anything. A cap on the bounce speed stops a wheel that lands on its edge from hopping metres into the air.
- The brake disc and caliper stay on the car and it rides on the hub: that corner's contact radius drops to 72% with full grip, so it sits lower and the hub grinds the road with sparks. It still drives and steers. The tests drive a car with a wheel missing from 0 to 60 km/h within 1.3x of the normal time (4.7 s against 4.4 s, from the drag) and turn it both ways without it rolling over.

**What you see.** Each impact presses the real panels in to where the obstacle ended up. The contact patch gives the shape: a wall flattens the whole face, a post cuts a V. The metal behind it is squeezed over a crumple length and folds like an accordion, together with the structure under it; the passenger cell gives far less. You also get:
- Wear on every damaged part, away from the dents too: shallow buckles, chipped paint and fine scratches down to primer, and a duller coat. The paint's shader draws the chips per pixel from each part's damage. Panels away from the hit are redrawn over the next few frames (a few milliseconds each), so a crash doesn't cost one long frame.
- Paint scraped toward bare metal where it rubbed, only there, and scratch decals along scrapes (they stay on the door when it swings).
- A folded hood and trunk lid, and a caved-in roof.
- Cracked (dimmer), then broken (dark) headlights and taillights, per side; the indicator beside a broken lamp goes with it.
- Glass per window: cracks first (also visible from the cockpit); then side and rear glass falls out leaving shards in the frame, while the laminated windshield stays in, crazed.
- Mirrors that fold and then come off; bumpers that hang loose and then come off. Detached parts fly off as rigid-body debris, one body per part, that tumbles and settles.
- Cambered wheels after a hit, and a bare hub where a wheel came off.

Impacts give camera shake scaled to the impact, a crunch and metal-ring sound, sparks off walls and poles, dust, glass, paint chunks, glass tinkle, a snap and clang when a wheel comes off, scraping sounds and sparks along walls, and gamepad rumble. The deformation is visual only: the car's physics collider is a separate box that keeps its shape. Shake, sound, skill combos and wheel loss are driven by the measured blow, not by how easily the bodywork marks. Traffic and police cars don't show dents; their damage only tells the AI when a car is wrecked, on a tougher scale of its own. A badly wrecked traffic car is stopped by its AI and towed away out of sight.

**Repairs** are free in three places: a repair shop bay, the pause menu (Repair vehicle, which shows the current %), and the garage (each car's condition and a Repair button). A repair restores every panel, door, light, window, mirror, bumper and wheel, removes the scratches and dents, and clears the debris and loose wheels. A REPAIRED screen then shows a before and an after snapshot of the car side by side, with the list of what was fixed (the biggest jobs by name, the rest counted). Damage is kept per car for the session: swap cars and come back, and the dents are still there.

## Traffic AI

- **Seven vehicle types** (sedan, SUV, pickup, sports car, delivery van, bus, police) with their own mass, size, acceleration, braking and top speed; real physics bodies, instanced low-poly models, brake lights, turn signals, hazards and police light bars.
- **Driver personalities** (cautious / normal / aggressive) scale following distance, speed, braking, lane-change and yellow-light behaviour.
- **Intersections**: signals with red / yellow / green, stop lines, right turns, left turns that yield to oncoming traffic, yield signs on the outer ring. Cars stop at red, clear the junction and never block it.
- **Reactions**: IDM car-following, collision-course braking against the player, honking when blocked, overtaking parked players and wrecks, shock braking after a crash, damaged cars slow down, wrecks are towed once out of sight.
- **Pedestrians**: 100 instanced walkers on the sidewalks (and the beach promenade and pier). They wait at the kerb and cross only on a long enough red (or a gap at unsignalised crossings); cars stop for them. A car that mounts the pavement scatters them. A player hit knocks the walker down (impact, shake, small slowdown); they get up elsewhere.
- **Pedestrian collision**: walkers are not Rapier bodies (70 more bodies would cost more than they are worth). Every static solid (shelters, poles, signs, buildings) is registered in `PhysicsWorld.obstacles` and walkers near the player are pushed out of them with circle-vs-box tests and steer around them at the kerb. Test: all 18 shelters, 0 frames inside a solid.
- **Parked cars and lay-bys**: 64 lay-bys are cut into the sidewalk slabs (two per eligible block) holding 95 parked cars, each aligned with its bay, with a static collision box. Traffic stays in its lanes so it never touches them; ramming one stops the player.
- **Road markings**: stop lines, zebra crossings, lane arrows (left+straight in the inner lane, right+straight in the outer lane, plus turn-only arrows 27 m back), yield "shark teeth" on side streets and bay lines. All are flat geometry with a polygon offset, so they do not flicker.
- **Buses**: 18 stops (sign, shelter, yellow bay bars). A bus whose route passes a stop moves to the outer lane, slows, stops with hazards on for 6-11 s, then signals and rejoins. Passengers walk to the door and board; arriving buses let some out. Buses stop in the lane, not in a lay-by, and not when turning left before the stop.
- **Police view cones**: a patrol car sees 100 m ahead of it, 34° to each side, and what is right beside it (9 m). In a chase officers look harder: 135 m, 52° to each side, 24 m all round. Buildings block the view, other cars don't. Speeding or running a red light only counts when a cruiser actually sees it; ramming a cruiser, reckless driving and hitting a pedestrian are reported by people. The minimap shows every police car near you with the part of its cone that buildings leave open: blue, or red when you are in it.
- **Police pursuit**: the units share one radio picture, so if one sees you all of them know where you are. They plan the shortest way through the grid (turning round when that is quicker), and split up: some follow the path you drove, others go to the junctions you are about to reach, and within 42 m they take places around the car to box it in. They keep to the tarmac while you do, follow you off-road, and join on the Coast Highway.
  - **Wanted stars (1-5)**: a red light or speeding starts at 1, reckless driving or a hit pedestrian at 2, a rammed cruiser at 3. Every 22 s in their sight adds a star, every ram half a star. At 1-5 stars 4 / 6 / 8 / 10 / 12 units come after you (fewer with light traffic, none with traffic off); a new one arrives about every second, always from a street you can't see.
  - **Interceptor**: police cars have four-wheel drive and a stronger engine (0-100 km/h in 4.8 s) and chase at up to 165 km/h. It is the same physics as every other car: no rubber-banding, no teleporting, and they can crash.
  - **Escape**: break their line of sight. They carry on where you were heading for 4 s, drive to where they last saw you, then spread out and search. After 9-17 s unseen (more stars, longer; a third less when they are all over 200 m away) you are away. **Busted**: (nearly) stopped with police within 12 m for 3 s, down to 1.8 s when several surround you. Afterwards they clear the road and the extra units leave out of sight.
- **Simplified <-> full physics**: cars more than 200 m away switch to a physics-free "lite" mode (and back under 150 m). The switch keeps position, heading, speed and suspension: measured pops are under 1 cm, 0.6 degrees and 0.03 m/s (`npm run test:transition`).
- **One clock**: traffic and pedestrians advance by the simulated time the physics ran that frame (fixed 120 Hz steps, at most 8 a frame), not by the raw frame time. So when frames are slow, the AI, its timers (pursuit escape, bus dwell) and the lite cars slow down with the physical cars instead of running ahead of them.
- **Props**: 50 km/h speed-limit signs, yield signs, bus stops with shelters.
- **Coast Highway traffic** (`traffic/HighwayRoute.js`): cars circulate the 4.4 km loop in both directions, three lanes each way, keeping right. They cruise at 85-110 km/h (personality-scaled; vans and pickups a little slower), slow to about 60 km/h in the 70 m corners, follow with the same IDM, and plan speed 130 m ahead. Lane changes have reasons: passing a slower car on the left (aggressive drivers also pass on the right) once the lane is clear, with room behind growing with the closing speed of cars coming up in it; drifting back to the lane the driver likes (cautious ones keep to the outer lane); pulling around a stopped car. All are signalled. Buses stay in town.
- **Where the traffic is**: the cars are one pool. The share placed on the highway depends on how close the player is to it (12 % downtown, up to 80 % on it, at most three quarters of the pool), and distant cars are recycled onto whichever road network the player is near. Highway cars join the road already moving.
- **Wrong-way and reckless players**: a car with a player coming at it brakes and honks; on the highway (looking 90 m ahead because of the closing speeds) it swerves into a free lane on the far side from the player, and keeps rolling while it does. Ramming a police car, a hard crash into traffic, or hitting a pedestrian is reported: nearby drivers honk, people around scatter, and the police start a pursuit (not during events). Patrols on the highway only chase a player who is on the highway; the speeding threshold there is 145 km/h instead of 120.
- **Beach walkers**: the pedestrian graph also has the beach promenade (between the highway and the canal, broken at the causeway) and the pier out to the Ferris wheel; a dozen people start there and recycling brings more when the player is near.

Tests: `npm run test:traffic` (30-car soak), `test:traffic-ai` (wrecks, ramming, pedestrians, parked cars, bus stops, passengers, cost), `test:pursuit` (view cones, chase, busted, escape and search, waves of units, cutting off, highway), `test:transition` (lite <-> full), `test:highway` (highway traffic and the Stage 5 reactions), `test:traffic-browser` and `test:city-life` (everything together in the real page; need `npm run dev`).

**Highway traffic, measured (headless Node)**: 18 full-physics highway cars driving for 90 s had 0 contacts with each other or the barriers, 0 recycled, an 81 km/h average, a top speed of 69 km/h in the corners against 119 km/h on the straights, and 26 lane changes; physics plus AI cost 0.74 ms per 120 Hz step for all 18 cars plus the player. A sports car at 30 m/s caught a 13 m/s van, signalled, changed lane and passed it in 10.5 s without contact. A scripted wrong-way player at 90 km/h head-on: the oncoming car swerved (closest 3.9 m, no contact) and honked. In the browser the highway went from 0 cars (player downtown) to 12-13 within 45 s of the player arriving next to it.

### Performance numbers

Headless Chromium in this project's test environment draws with SwiftShader (software GL), so its frame rate (about 10-17 fps with 45 cars) says nothing about a real GPU. The tests label it as software. Only the JavaScript costs are meaningful: with 45 cars and 70 pedestrians, about 3.3 ms per frame for the traffic AI and instances plus pedestrians, and about 2.3 ms each for the traffic vehicle step and the Rapier step (headless Node and software-GL browser runs). The player-experience systems add little: a minimap redraw takes about 0.2 ms and runs at most 30 times a second, a GPS re-route about 0.15 ms twice a second (0.3 ms per route headless), and the service zones about 0.004 ms per frame (measured in the same software-GL browser, so a real GPU's 2D canvas may differ). **No test has been run on real GPU hardware.**
