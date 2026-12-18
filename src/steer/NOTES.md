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

## Porting into the main game (once the user confirms the feel)

Main keeps every module it has. The port changes the wiring in `src/game/main.ts` (captain) only:

1. **Input mapping.** Each fixed step: `raw = input.sample(dt)`, then `i = steer.update(raw, subject, dt)`, where
   `subject` is the player's motor `{ mode, pos, vel, yaw, wallNormal, sprinting }` plus the lock target's feet. Then set
   `i.cameraPitch / cameraPos / aimDir` from the camera and step the sim with `i`.
   - If `steer.sincePivot === 0`, call `cam.snapBehind()`.
   - Build the player with `combat: steerCombat(kit.combat, () => steer.hint)`. It only adds `faceYaw` when combat sets
     no facing of its own: turning on the spot, and facing the target while circle-strafing.
   - The lock target id is `player.currentDirective().targetId`. A FREE directive carries none, so keep the last one,
     as `SteerSession.lockActor` does.
2. **Camera.** Replace `ThirdPersonCamera` with `new ChaseCamera('hybrid')`.
   - Each frame: `cam.look(input.takeLook(dt))`, then `cam.update(subject(interpolated feet), dt, sim.physics)`.
   - Delete main's `followYaw`; the recentre is built in.
   - `ChaseCamera` implements `CameraRig` (`position / target / fov / shake`) and `CameraSource` (`yaw / pitch /
     position / forward()`), so `stage.applyCamera(cam)` and `input.camera = cam` work as they are.
   - Bind snap-behind to a free left-hand key (the POC uses Z).
3. **Contract / docs.** `InputState.move` stays camera-relative for the motor: the steering layer supplies the
   heading as `cameraYaw`. Nothing in `src/core` or `src/mechanics` has to change. Only the controls text
   (`contract.ts` comments, the HUD's key lessons) would move from "camera-relative WASD" to "W runs, A/D steer".
