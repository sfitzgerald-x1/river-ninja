# Steering movement + camera experiment (branch `rn/steer`, standalone)

**Stage 1.5 (the default on `pages/steer.html`).** The user said: *"I actually prefer this movement style from wasd from
the base game, but not being able to turn and look is challenging … We should keep this movement and keep the mouse for
looking."* So the page keeps the steering movement and the mouse orbits the camera (`ChaseCamera` mode `'hybrid'`).
- Looking never steers.
- When the mouse is idle for 0.7 s and you are moving, the camera eases back behind you.
- Z, or an S pivot, snaps it behind.
- While locked on, the mouse nudges the framing.

Stage 1 (no mouse camera) is still on the page via `?chase`.

User: *"try a system where the mouse doesnt control the camera so it just chases you on wasd, this would also mean that
turning on a/d is a bit more of a steering, rather than a hard 90 degree turn."* This branch is not merged into the main
game unless the user decides it should be. Nothing under `src/core`, `src/mechanics`, `src/render`, `src/ui`, `src/game` or
`src/world` is changed: the real motor, combat and enemies are driven through adapters.

- `steering.ts`: `SteeringController` turns WASD (or a stick) into the motor's camera-relative input. It keeps its own
  heading, and A/D rotate it at a turn rate that depends on speed (4.4 rad/s at walk speed, 2.0 rad/s at a sprint).
  S is a quick 180° pivot. On walls the stick is read relative to the wall, and lock-on circle-strafes.
- `chaseCamera.ts`: `ChaseCamera`, an auto-follow camera with no mouse input.
  - Yaw follows the heading with a velocity target, softly saturated, and bounded acceleration.
  - Pitch follows the terrain ahead. If the view of the player is blocked, the camera tilts to look over the obstacle.
  - The focus spring uses velocity feed-forward.
  - A fat probe pulls the camera in on walls. It ignores thin trunks.
  - Side whiskers steer the camera away from walls.
  - There are framings for wall-runs, climbs and lock-on (with a dead zone). Hold Z or Alt to look around; the view springs back.
- `session.ts`: `SteerSession` builds the Sim, the real player and combat kit (with `steerCombat` wrapping the facing
  hints), the enemies, the steering controller and the camera. It is pure, so it runs in both the page and the tests.
- `bot.ts`, `metrics.ts`, `steer.test.ts`: a scripted keyboard bot and headless metrics. Run
  `STEER_VALLEY=1 npx vitest run src/steer` and the test prints `STEER_METRICS {json}`.
- POC page: `pages/steer.html` (`src/poc/steer/main.ts`). URL options: `?valley`, `?bot=<scenario>`, `?debug`.
  `src/poc/steer/capture.mjs` records headless screenshots and webm video of a bot run.

## Stage 2: ported into the game (game.html)

User: *"Movement yes, but the locked over the shoulder camera is really difficult to use … You should attack in the
direction you are looking/clicking"*. The game keeps its own camera, and only the movement changes:

- `src/game/main.ts`: `const steer = new SteerDriver(spawnYaw)`. The player is built with
  `createPlayer(sim, level, (c) => steer.wrapCombat(c))`, and each fixed step runs `si = steer.map(input.sample(dt), player, dt)`.
- `src/game/registry.ts`: `createPlayer` takes an optional `wrapCombat`.
- Camera fields stay truthful. Combat gets the real `cameraYaw` and the raw stick; combat owns "attack where you look"
  (rn/combat 3557a67). The motor gets the steered heading as a camera-relative `move`.
- The HUD's controls text lives in `src/ui/controls.ts` (VFX & HUD owner). It still says "W A S D · Move relative to the
  camera"; the requested text is "W run · A/D steer · S turn around · mouse look".
- The comparison builds are on `pages/steer.html`: `?hybrid` (stage 1.5) and `?chase` (stage 1).
