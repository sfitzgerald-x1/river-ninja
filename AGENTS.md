# River Ninja — rules for every agent working in this repo

A fast **third-person 3D** parkour action game in the browser, drawn in a Chinese ink-wash (sumi-e) style.
TypeScript + Vite + **Three.js**. The player explores an open 3D river valley.
(The earlier 2D side-scroller prototype is preserved at git tag `prototype-2d`; port ideas/code from it freely.)

Reference art (local paths on this machine; view them):
- World style: `/Users/scott/.local/share/river-pilot-instances/river-pilot-demo-4536e27e/data/attachments/95341e5efa30e13716186976783ffa4531d81fdeefd84b53b89fa6f4d0fc87d4.png`
- Player (black ink ninja, flowing red scarf): `/Users/scott/.local/share/river-pilot-instances/river-pilot-demo-4536e27e/data/attachments/2cd7ff8fdf455dacd8d7d439c812decc963a697dd80d2dd2fb7807163d984b04.png`
- Enemy ninja (red, black scarf, groups): `/Users/scott/.local/share/river-pilot-instances/river-pilot-demo-4536e27e/data/attachments/db4cdc3dda135b886bbea7a2120fa48a67c33fc1d374b2205c8e9058003fc089.png`
- Shogun boss (gold armour, crescent kabuto, black scarf, katana): `/Users/scott/.local/share/river-pilot-instances/river-pilot-demo-4536e27e/data/attachments/18d8a325739dd5c57a02d5dba70f3824e06a3d764a41cc36b030788fff3a868f.png`

## User requirements that apply to everyone

- 3D world to explore; third-person chase camera with mouse-look; stylized 3D ink-shaded characters with outlines and a cloth scarf.
- **Controls: the right hand is on the mouse (look/aim), so every action must be reachable with the LEFT hand on WASD +
  nearby keys (Space, Shift, Ctrl/C, Q, E, R, F, X, Tab) or by a context mouse click.** Never require a right-hand key.
  Bindings live in `src/core/input.ts`; the action list and rule are in `contract.ts`.
- Very fast parkour (run, jump, wall-run, climb chained together); short sword shadow-swipe + circular charge attack;
  shurikens; dodge-based combat with NO blocking; small health bar; stealth assassinations; red ninja squads; slow,
  hard-hitting, damage-resistant shogun bosses inside scalable forts.
- **Walls and fences can be run along** (the user, 2026-12-23: "all fences like this should allow it, and in general most structures
  should be runnable"). Whatever looks like a wall or a fence and is tall enough takes a wall run, from its first post to its last.
  An exception needs a named reason: it would let him round a boss, past a shut gate or out of the map.
- **Everything built makes sense where it stands** (the user, about the temple court and the autumn village): no building without a
  purpose, no camp fire against a wall, tent or shrub, no path as steep and tilted as the hill it crosses.

## The contract

`src/core/contract.ts` is the shared interface between all components — read it first. Units are meters/seconds,
**+Y up**, yaw 0 faces +Z (use `forwardFromYaw` / `rightFromYaw` / `yawOf` / `moveDirWorld`), `pos` = feet. It defines
`Level` (terrain heightfield + box solids + zones + rivers + decor + forts), `InputState` (camera-relative move + camera
yaw/pitch/aim), `Actor`, `SimContext`, `CharacterView` / `ProjectileView` / `HudView`, `GameEvents`, and the Three.js
renderer interfaces (`WorldRenderer`, `PostProcessor`, `CharacterRenderer`, `VfxSystem`, `Hud`).

- `src/core/**` is owned by the captain. **Do not edit it.** Need a change? Send the captain (River Ninja Captain thread)
  the exact diff and the reason; it lands on `main` and everyone is told.
- Mechanics never import three, render or ui. Render/ui never import mechanics — they read view data + events only.
- Core helpers: `math.ts` (Vec3/Box3/yaw helpers/Rng), `terrain.ts` (`Heightfield`, `terrainFromFn`), `physics.ts`
  (`PhysicsWorld`: `moveAndCollide` with step-up/snap-down/wall contacts, `groundHeight`, `raycast`, `lineOfSight`,
  `waterAt`, zones), `input.ts` (`Input` with pointer-lock mouse look, `scriptedInput` for tests), `camera.ts`
  (`ThirdPersonCamera` with collision pull-in, `FlyCamera`), `three.ts` (`createStage`: WebGL canvas + 2D overlay +
  scene + camera + projector), `loop.ts` (fixed 60 Hz), `sim.ts` (`Sim` harness), `testLevel.ts` (3D greybox range with
  every traversal feature, enemy groups and a fort), `greybox.ts` (`GreyboxWorld`, `GreyboxCharacters` for POCs),
  `canvas.ts` (`pocOverlay`), `palette.ts`.

## Ownership (one writer per path)

| Owner | Paths |
|---|---|
| Captain | `src/core/**`, `src/game/**`, `index.html`, `game.html`, `src/style.css`, `package.json`, `tsconfig.json`, `vite.config.ts`, `scripts/**`, `AGENTS.md`, `README.md` |
| Mechanics lead (Fable) | `docs/mechanics/**`, `src/mechanics/shared/**` |
| Movement & parkour (Opus) | `src/mechanics/player/**`, `pages/movement.html`, `src/poc/movement/**` |
| Combat & weapons (Opus) | `src/mechanics/combat/**`, `pages/combat.html`, `src/poc/combat/**` |
| Enemy AI & stealth (Opus) | `src/mechanics/enemies/**`, `pages/enemies.html`, `src/poc/enemies/**` |
| Shogun boss & fort (Opus) | `src/mechanics/boss/**`, `pages/boss.html`, `src/poc/boss/**` |
| Phantom ninja class (Opus, boss coder) | `src/mechanics/phantom/**`, `pages/phantom.html`, `src/poc/phantom/**` |
| Heavy samurai class (Opus, boss coder) | `src/mechanics/heavy/**`, `pages/heavy.html`, `src/poc/heavy/**` |
| Archer ninja class (Opus) | `src/mechanics/archer/**`, `pages/archer.html`, `src/poc/archer/**` |
| Bandit grunt + The Bandit King boss (Opus, bandit coder) | `src/mechanics/bandit/**`, `pages/bandit.html`, `src/poc/bandit/**` |
| The Dragon Empress boss (Opus, archer coder) | `src/mechanics/empress/**`, `pages/empress.html`, `src/poc/empress/**` |
| The Hollow Ronin boss (Opus, boss coder) | `src/mechanics/ronin/**`, `pages/ronin.html`, `src/poc/ronin/**` |
| Wisp ghost ninjas (Opus, enemies coder) | `src/mechanics/wisp/**`, `pages/wisp.html`, `src/poc/wisp/**` (ghost ninjas that rise in the Hollow Ronin's fight; the look is Characters') |
| World structures (Opus) | `src/world/**` EXCEPT the terrain files below (assembly `riverValley.ts`, structures, forts, roofs, route, forest, validate, builder, metrics, testkit, index + tests), `pages/world.html`, `src/poc/world/**` |
| World terrain (Opus) | `src/world/terrain.ts`, `src/world/noise.ts`, `src/world/water.ts`, `src/world/landforms.ts` (+ their tests), `pages/terrain.html`, `src/poc/terrain/**` — plugs into the assembly only via the `landforms` hook; changes heights only outside the exported `SITES` keep-outs |
| World art / art direction (Astra) | `src/render/world/**`, `public/nature/**` + `scripts/build-nature.mjs` (CC0 tree models, see below), `src/render/ink/**` (shared ink shaders/materials/post), `docs/art/**`, `pages/world-art.html`, `src/poc/world-art/**` |
| Characters & scarf (Astra) | `src/render/characters/**`, `public/models/**` (built by captain's `scripts/build-models.mjs`; ask to change the clip list), `pages/characters.html`, `src/poc/characters/**` |
| VFX & HUD (Astra) | `src/render/vfx/**`, `src/ui/**`, `pages/vfx.html`, `src/poc/vfx/**` |
| Mobile touch controls (Astra) | `src/ui/touch/**`, `pages/touch.html`, `src/poc/touch/**` |
| Performance & stutter (Opus) | `src/perf/**`, `pages/perf.html`, `src/poc/perf/**` (profiling harness, budgets, perf CI guards; fixes in other paths go to their owner as exact diffs + numbers) |

Edit only your paths. You may *import* anything already on `main`. Unit tests live next to code as `*.test.ts`.
- **Adding a level switch or a late ground edit:** don't edit `src/world/palaceOff.test.ts` or `src/world/lateHooks.test.ts`. Add one file
  `src/world/later/<SWITCH_NAME>.ts` (`export default { name: '<SWITCH_NAME>', sw: <SWITCH_NAME> } satisfies LaterEntry`) and, if it edits late ground,
  one file `src/world/lateHooks/<name>.ts` (`export default { name, on: <SWITCH>, points: N, by: M } satisfies LateHookEntry`); both tests collect them.

## Proof-of-concept pages

Each component ships a playable/viewable POC at `pages/<name>.html` → `src/poc/<name>/main.ts` (a placeholder is there
now — replace it). Use `createStage()` and call `pocOverlay(title, lines)` so the page lists its controls. Mechanics POCs
use `GreyboxWorld` / `GreyboxCharacters` (or the real renderers once merged).

## Validation (every delivery)

Browsers: screenshots/tests run ONLY in Playwright's headless shell (`scripts/shot.mjs`, or `chromium.launch({ headless: true })`).
Never launch a headed browser, never `channel: 'chrome'` (the user's own Chrome app), never drive the OS mouse/keyboard —
the user is using this machine. Install once if missing: `npx playwright install chromium-headless-shell`.

```
npm install
npm run check                 # tsc --noEmit && vitest run && vite build — must pass
npx vite --host 127.0.0.1 --port <your port> &     # your assigned port (never touch 5173: the user's live server)
SHOT_BASE=http://127.0.0.1:<port>/ node scripts/shot.mjs pages/<name>.html shots/<name>.png --wait 2000 [--keys "KeyW:800,Space:150"]
```
Look at the screenshot (view_image) and confirm it shows what you claim. `shot.mjs` exits non-zero on page errors
(headless Chromium renders WebGL with SwiftShader — slow but correct). Start the dev server and run shot.mjs in the
SAME shell command (background processes die when a command ends). Ports: captain 5173, movement 5174, combat 5175,
enemies 5176, boss 5177, world 5178, world-art 5179, characters 5180, vfx 5181, terrain 5182, touch 5183, archer + empress 5184, bandit 5185, perf 5189 (ronin uses the boss port 5177).

## Git

- Work only in your own worktree on your own branch (`rn/<component>`), based on `main`.
- Commit with the `commit` tool; push only your own branch (`git push -u origin rn/<component>`).
- Never push to `main`, never force-push, never rebase `main`. To pick up new `main`, `git merge origin/main`.
- The captain merges validated, reviewed branches into `main`.

## Report shape (to whoever assigned you the work)

Branch + head SHA, what the POC shows and its controls, `npm run check` result (paste the tail), absolute screenshot
path(s), contract changes you need (exact diff), known gaps, next steps.

## Character models and animation (user direction: use a proper open-source rigged model)

`public/models/` holds Quaternius' **Universal Animation Library 1 + 2** (CC0 1.0), trimmed by
`node scripts/build-models.mjs`: `ual-body.glb` (skinned mannequin + skeleton + locomotion/climb/hit clips),
`ual-moves.glb` (parkour + sword combos + throw clips, same skeleton — three.js binds tracks by bone name),
`clips.json` (every kept clip's duration in seconds — mechanics tune attack windows to these), `LICENSE-UAL.txt`.
Load in the browser with `GLTFLoader` from `three/examples/jsm/loaders/GLTFLoader.js` at `/models/<file>`.
Bones: `root, pelvis, spine_01..03, neck_01, Head, clavicle_l/r, upperarm_l/r, lowerarm_l/r, hand_l/r, thigh_l/r, calf_l/r, foot_l/r, ball_l/r` (+ fingers).

## Tree models (user: "the trees are like rectangular planks, they should be more realistic")

Source: Quaternius **Stylized Nature MegaKit** (CC0 1.0), raw glTF downloaded to `../river-ninja-assets/nature/`
(Pine_1–5, GiantPine_1–3, CherryBlossom_1–5, TwistedTree_1–3, CommonTree_1–3 + bark/leaf textures, `License_Source.txt`).
Upstream: https://raw.githubusercontent.com/tilakpatell/tilakverse-assets/HEAD/quaternius/stylized-nature-megakit/glTF/
World art owns turning these into an optimized runtime set in `public/nature/` via `scripts/build-nature.mjs`
(GLB, quantized/meshopt, textures ≤ 512 px, credit file) and rendering them in the ink style.

