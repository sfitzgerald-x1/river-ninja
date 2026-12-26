# River Ninja 川忍

![The ink ninja crouched by a rock on the bamboo road, watching the bandit camp under the great sakura](docs/readme/hero.jpg)

A third-person 3D ink-wash parkour ninja game for the browser (Three.js). Play as a black ink ninja with a flowing red
scarf, racing through a misty 3D river valley: run, jump, wall-run and climb; fight squads of red ninjas with a
shadow-swipe sword, a circular charge spin and shurikens; dodge (no blocking); sneak up for assassinations; scale forts
to face slow, armoured, hard-hitting shogun bosses. (The first 2D prototype is kept at git tag `prototype-2d`.)

## Run it

```
npm install
npm run dev          # http://127.0.0.1:5173/
```

- `http://127.0.0.1:5173/` — gallery of every test build
- `http://127.0.0.1:5173/game.html` — the integrated game
- `http://127.0.0.1:5173/pages/<component>.html` — one proof of concept per component:
  `movement`, `combat`, `enemies`, `boss`, `world`, `world-art`, `characters`, `vfx`

Static build: `npm run build && npm run preview` → `http://127.0.0.1:4173/`.

## Development

See [AGENTS.md](AGENTS.md) for architecture, the interface contract, file ownership and validation.

### Tests

- `npm run check` runs TypeScript, all Vitest tests, and the production build.
- `npm test` runs all tests. To run a few files, pass their paths, for example
  `npm test -- src/core/loop.test.ts`.
- **CI** runs the same three Vitest shards and the typecheck/build with asset size limits on PRs,
  pushes to `main`, and hourly on `main` (including overnight). The `ready` label does not gate CI.
  PR jobs check the event head merged into the same pinned `main` commit.
- **Tests on demand** still runs specific files on a pushed commit. Use the Actions workflow when
  you want a targeted run instead of the full check.

Character animation: Quaternius Universal Animation Library 1+2 (CC0) — see `public/models/LICENSE-UAL.txt`.
