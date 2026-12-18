# River Ninja — rules for every agent working in this repo

A fast 2D side-view parkour action game in the browser, drawn in a Chinese ink-wash (sumi-e) style.
TypeScript + Vite + Canvas 2D. No game engine, no runtime dependencies.

Reference art (local paths on this machine; view them):
- World style: `/Users/scott/.local/share/river-pilot-instances/river-pilot-demo-4536e27e/data/attachments/95341e5efa30e13716186976783ffa4531d81fdeefd84b53b89fa6f4d0fc87d4.png`
- Player (black ink ninja, flowing red scarf): `/Users/scott/.local/share/river-pilot-instances/river-pilot-demo-4536e27e/data/attachments/2cd7ff8fdf455dacd8d7d439c812decc963a697dd80d2dd2fb7807163d984b04.png`
- Enemy ninja (red, black scarf, groups): `/Users/scott/.local/share/river-pilot-instances/river-pilot-demo-4536e27e/data/attachments/db4cdc3dda135b886bbea7a2120fa48a67c33fc1d374b2205c8e9058003fc089.png`
- Shogun boss (gold armour, crescent kabuto, black scarf, katana): `/Users/scott/.local/share/river-pilot-instances/river-pilot-demo-4536e27e/data/attachments/18d8a325739dd5c57a02d5dba70f3824e06a3d764a41cc36b030788fff3a868f.png`

## The contract

`src/core/contract.ts` is the shared interface between all components — read it first. It defines
units/axes, `Level` data, `InputState`, the `Actor` interface, `SimContext`, `CharacterView` /
`ProjectileView` / `HudView` (mechanics → visuals), `GameEvents` (mechanics → VFX/UI), and the
renderer interfaces (`WorldRenderer`, `CharacterRenderer`, `VfxSystem`, `Hud`).

- `src/core/**` is owned by the captain. **Do not edit it.** If you need a change, send the captain
  (River Ninja Captain thread) the exact diff and the reason; it lands on `main` and everyone is told.
- Mechanics never import render/ui. Render/ui never import mechanics — they read view data + events only.
- Helpers available in core: `math.ts` (Vec2/AABB/Rng/damp…), `physics.ts` (AABB `PhysicsWorld`:
  `moveAndCollide`, `raycast`, `lineOfSight`, zones), `input.ts` (`Input`, `scriptedInput` for tests),
  `loop.ts` (fixed 60 Hz `Loop`), `camera.ts`, `canvas.ts` (`createCanvas`, `pocOverlay`), `sim.ts`
  (`Sim` harness: actors + projectiles + physics + events → `SimContext`), `testLevel.ts` (greybox range
  with every traversal feature), `debugDraw.ts` (greybox drawing for mechanics POCs), `palette.ts`.

## Ownership (one writer per path)

| Owner | Paths |
|---|---|
| Captain | `src/core/**`, `src/game/**`, `index.html`, `game.html`, `src/style.css`, `package.json`, `tsconfig.json`, `vite.config.ts`, `scripts/**`, `AGENTS.md`, `README.md` |
| Mechanics lead (Fable) | `docs/mechanics/**`, `src/mechanics/shared/**` (mechanics-internal interfaces, e.g. player motor ↔ combat) |
| Movement & parkour (Opus) | `src/mechanics/player/**`, `pages/movement.html`, `src/poc/movement/**` |
| Combat & weapons (Opus) | `src/mechanics/combat/**`, `pages/combat.html`, `src/poc/combat/**` |
| Enemy AI & stealth (Opus) | `src/mechanics/enemies/**`, `pages/enemies.html`, `src/poc/enemies/**` |
| Shogun boss & fort (Opus) | `src/mechanics/boss/**`, `pages/boss.html`, `src/poc/boss/**` |
| World construction (Opus) | `src/world/**`, `pages/world.html`, `src/poc/world/**` |
| World art / art direction (Astra) | `src/render/world/**`, `src/render/ink/**` (shared brush/paper primitives), `docs/art/**`, `pages/world-art.html`, `src/poc/world-art/**` |
| Characters & scarf (Astra) | `src/render/characters/**`, `pages/characters.html`, `src/poc/characters/**` |
| VFX & HUD (Astra) | `src/render/vfx/**`, `src/ui/**`, `pages/vfx.html`, `src/poc/vfx/**` |

Edit only your paths. You may *import* anything already on `main`. Need a dependency or a shared
file changed? Ask its owner (or the captain). Unit tests live next to code as `*.test.ts`.

## Proof-of-concept pages

Each component ships a playable/viewable POC at `pages/<name>.html` → `src/poc/<name>/main.ts`.
Call `pocOverlay(title, lines)` so the page lists its controls. A POC must run standalone on `main`'s
code plus your own; mechanics POCs may use `debugDraw.ts` greybox art (or real renderers once merged).

## Validation (every delivery)

```
npm install
npm run check                 # tsc --noEmit && vitest run && vite build — must pass
npx vite --host 127.0.0.1 --port <your port> &     # your assigned port
SHOT_BASE=http://127.0.0.1:<port>/ node scripts/shot.mjs pages/<name>.html shots/<name>.png --wait 1500 [--keys "KeyD:800,Space:150"]
```
(Note: the captain keeps a persistent dev server for the user on 5173 — never kill port 5173.)
Look at the screenshot (view_image) and confirm it shows what you claim. `shot.mjs` exits non-zero on
page errors. Kill your dev server when done. Ports: captain 5173, movement 5174, combat 5175,
enemies 5176, boss 5177, world 5178, world-art 5179, characters 5180, vfx 5181.

## Git

- Work only in your own worktree on your own branch (`rn/<component>`), based on `main`.
- Commit with the `commit` tool; push only your own branch (`git push -u origin rn/<component>`).
- Never push to `main`, never force-push, never rebase `main`. To pick up new `main`, `git merge main`.
- The captain merges validated, reviewed branches into `main`.

## Report shape (to whoever assigned you the work)

Branch + head SHA, what the POC shows and its controls, `npm run check` result (paste the tail),
screenshot path, contract changes you need (exact diff), known gaps, next steps.
