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

Character animation: Quaternius Universal Animation Library 1+2 (CC0) — see `public/models/LICENSE-UAL.txt`.
