# Dustline MX

A physics-based 2D motocross game. Side-scrolling, Trials-flavoured: real
suspension, real weight transfer, hand-built desert courses, fuel you have to
earn, and a rider who is only as good as your throttle discipline.

Built with **TypeScript + Planck.js** (Box2D) for simulation and **PixiJS** for
rendering. No backend, no build step beyond Vite, no art assets — every shape,
sound and background layer is generated in code.

```
npm install
npm run dev        # http://127.0.0.1:5173
```

Other commands:

```
npm run build      # production bundle into dist/
npm run preview    # serve the production build
npm run typecheck  # tsc --noEmit
```

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Throttle |
| `S` / `↓` | Brake — becomes reverse when you are nearly stopped |
| `A` / `←` | Lean back: lifts the front wheel on the ground, rotates backwards in the air |
| `D` / `→` | Lean forward: pins the front down, rotates forwards in the air |
| `Space` | Retry from the last checkpoint after a crash |
| `R` | Restart the track |
| `Esc` | Pause |

Inputs combine: throttle + lean back is a wheelie; lean back in the air is a
backflip; brake + lean forward is a stoppie.

## The game

- **6 tracks.** *Dustline Gully* (warm-up), *Rattler Ridge* (climbs, rhythm
  section, smashable crates), *Sierra Dump* (moving platforms, spinning arms,
  junk piles), *Coyote Chasm* (big air, narrow bridges), *Sunset Spine* (long
  climb home), plus *Proving Grounds* — a physics test rig with flat ground,
  bumps, a steep hill, a short jump, a big jump and a narrow landing pad.
- **Fuel.** The tank lasts roughly 50–60 seconds of hard riding; every track is
  longer than that, so you must collect canisters. They sit on the racing line,
  in the air along jump arcs, and on optional high lines. Running dry stalls the
  engine and ends the run.
- **Crashes.** Landing upside down, a head strike, slamming into an obstacle at
  speed, spinning machinery, or falling into a chasm. The rider detaches as a
  ragdoll, then `Space` puts you back at the last checkpoint flag with fuel
  topped up to 45%.
- **Checkpoints.** Flag gates activate as you pass; they are also the respawn
  points and the markers on the HUD progress bar.
- **Stars.** Three per track: under target time, no crashes, and fuel
  efficiency. Best times, unlocked tracks and settings persist in
  `localStorage`.
- **Bikes.** *Trailfox 250* (balanced), *Wisp 125* (light, flicks and flips
  fast, spins up easily), *Iron Mule 450* (heavy, planted, hard to upset).

## Architecture

```
src/
  core/       params.ts (all tuning), input.ts, audio.ts, progress.ts
  physics/    bike.ts (chassis + rider + wheels + suspension), terrain.ts
              (chains, crates, movers, rotors, sensors), contacts.ts
  level/      builder.ts (terrain DSL), levels.ts (the six tracks + themes)
  game/       game.ts (loop, rules, camera, scoring), fuel.ts
  render/     scene.ts (Pixi, parallax, camera), bikeview.ts, propsview.ts,
              particles.ts
  ui/         ui.ts (DOM menus + HUD), styles.css
tools/        headless test harnesses (see below)
```

Simulation runs at a fixed 120 Hz with an accumulator (`WORLD.fixedDt`), 8
velocity / 3 position iterations, warm starting and continuous physics on. The
bike's bodies never sleep (a sleeping body ignores motor torque). Rendering
happens once per animation frame on top of the latest physics state, so a slow
frame never changes handling.

## Physics parameters

Everything tunable lives in **`src/core/params.ts`**, and the per-machine values
in `BIKE_PRESETS`. The important ones:

| Parameter | Where | Meaning |
| --- | --- | --- |
| `WORLD.gravity` | params | 10 m/s², Box2D-style "video game earth" |
| `WORLD.fixedDt` | params | Physics timestep (1/120 s) |
| `engineTorque` | preset | Peak torque at the rear axle (N·m). Drives acceleration *and* wheelies: the equal-and-opposite reaction on the chassis is what lifts the front wheel |
| `maxWheelSpeed` | preset | Motor target speed (rad/s); × wheel radius = top speed |
| `brakeTorqueRear/Front` | preset | Braking is the same motor resisting rotation; the front brake is what pitches you forward |
| `suspensionHz` / `suspensionDamping` | preset | WheelJoint spring frequency and damping ratio (0.7–0.9 = lively but stable) |
| `groundRate` / `groundLeanTorque` | preset | Ground weight-shift: target pitch rate (rad/s) and torque ceiling (N·m). `A`/`D` chase that rate, so a tap nudges and a hold loops you out |
| `airRate` / `airTorque` | preset | Airborne rotation rate and torque ceiling |
| `airAngularDamping` | preset | Chassis angular damping in the air |
| `rearFriction` / `frontFriction` | preset | Tyre grip. Grip, not torque, is what limits climbing: the bike climbs ~30° with the rider leaning forward |
| `wheelRadius`, `wheelDensity`, `bodyDensity` | preset | Mass distribution |
| `FUEL.*` | params | Tank size, idle/throttle/load burn rates, canister value |
| `CRASH.*` | params | Impact speed thresholds, landing-angle limit, rollover time, spawn grace |
| `CAMERA.*` | params | Follow stiffness/damping, look-ahead, zoom range |
| `VIEW.metresTall` | params | How much world is visible vertically (zoom) |
| `RIG` | physics/bike.ts | Chassis geometry: wheelbase, axle drop, frame/rider hulls, head position |
| terrain friction | level/builder.ts | Per-surface-kind friction (`dirt`, `rock`, `sand`, `metal`) |

Quick tuning recipes:

- *Wants more punch?* Raise `engineTorque` — but expect wheelies and wheelspin.
- *Too twitchy in the air?* Lower `airRate`, raise `airAngularDamping`.
- *Suspension bottoms out?* Raise `suspensionHz` (stiffer) and `suspensionDamping`.
- *Can't climb?* Raise `rearFriction` (grip is the usual limit, not torque).
- *Crashes too punishing?* Raise `CRASH.impactSpeed` / `landingSpeed`, or lower
  `CRASH.landingCos` (a smaller cosine allows a flatter landing).

## Level design

Levels are code. `LevelBuilder` walks a cursor left to right and appends
features:

```ts
b.flat(18).fuelLine(2, 5, 3);
b.whoops(14, 3, 0.4);          // rhythm bumps (amplitude is angle-capped)
b.jump(7, { angle: 24, ramp: 5, drop: 1.5 });  // lip + gap + lower landing
b.hop(4.5, 0.5);               // short ledge-to-ledge hop
b.rotor({ forward: 7, length: 4.8, speed: 0.95 });
b.mover({ forward: 7, dy: 5.5, period: 6 });
b.crates(3, 2, { forward: 4 });
b.checkpoint();
b.fuelArc(3, 12, 2.6, 6);      // cans along a jump arc
```

`tools/audit.ts` checks the geometry against the bike's measured performance and
warns about gaps that need more speed than the run-up can deliver, or climbs the
bike cannot make.

## Testing

The game ships with three harnesses; they run the same physics and rules as the
browser build.

```
node tools/sim.ts              # autopilot drives every track: finish, crashes, fuel
node tools/sim.ts gully        # verbose trace of one track
node tools/sim.ts --climb      # what slopes can the bike climb from a stop?
node tools/sim.ts --pitch      # wheelies, stoppies, airborne rotation per bike
node tools/sim.ts --gaps       # drive at every gap in every track, report failures
node tools/sim.ts --fuzz       # 90 s of random input per seed: NaNs, blowups, sinking
node tools/audit.ts            # level geometry audit
node tools/e2e.mjs             # real browser end-to-end: 22 gameplay checks
node tools/tour.mjs            # screenshot tour of every track
node tools/perf.mjs            # level build / physics step / frame timings
```

`tools/e2e.mjs` needs a dev server (`npm run dev`) and a Chromium binary; it
drives the real game with synthetic key events and asserts the rules (crash →
prompt → checkpoint respawn, fuel depletion → failure, pickups, finish, pause,
progress saving, repeated restarts, console cleanliness).

## Notes on the simulation

- The motorcycle is a chassis (frame + rider + head, three fixtures on one body)
  with two wheels on `WheelJoint`s: prismatic suspension along a spring axis plus
  a revolute axle with a motor. Engine, brakes and weight transfer are all motor
  torque and chassis torque — no fake forces.
- Ground is a `ChainShape` per island: two-sided, smooth over corners, and it
  cannot be tunneled through at these speeds. Because a chain is two-sided, a
  hard enough hit can squeeze a wheel under the surface, so the game checks the
  analytic terrain height and turns "buried" into a crash + checkpoint respawn
  rather than leaving you stuck.
- Spinning rotors are sensors that kill on contact: they are timing gates, not
  bulldozers that can pin the bike.
- Crates break when hit above 3.2 m/s; below that they get shoved around.

## Note

This folder is one of several versions of the same game idea, each made with a different AI coding model:
[bike-game](https://github.com/mehditalebidev/bike-game), [bikegame-deepseek](https://github.com/mehditalebidev/bikegame-deepseek), [bikegame-glm](https://github.com/mehditalebidev/bikegame-glm) and [bikegame-kimi-k3](https://github.com/mehditalebidev/bikegame-kimi-k3).

## Contributing

Contributions are welcome.

1. Fork the repository and make a branch for your change.
2. Make your change. Run `npm run typecheck` and make sure that it passes.
3. Do not commit secrets, `.env` files or personal data.
4. Open a pull request. Describe what you changed and why.

For a large change, open an issue first so that we can discuss it.

## License

MIT. See [LICENSE](LICENSE).
