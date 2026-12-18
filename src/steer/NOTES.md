# Steering camera experiment (branch `rn/steer`, standalone)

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
