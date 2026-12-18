# River Ninja 川忍

An ink-wash parkour ninja game for the browser. Play as a black ink-stroke ninja with a flowing red
scarf, racing through a misty river valley: run, jump, wall-run and climb; fight squads of red
ninjas with a shadow-swipe sword, a circular charge spin and shurikens; dodge (no blocking); sneak up
for assassinations; scale forts to face slow, armoured, hard-hitting shogun bosses.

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

## Controls

| Action | Keyboard / mouse | Gamepad |
|---|---|---|
| Move / climb | A D W S or arrows | left stick / d-pad |
| Jump (wall-jump, ledge-jump) | Space | A |
| Dodge (i-frames, air dash) | Shift (or L) | B / RB |
| Sword: tap = shadow swipe, hold & release = charge spin | J or left click | X / RT |
| Shuriken | K or right click (aims at mouse) | Y |
| Sneak | C or Ctrl (hold) | LB / LT |
| Pause | Esc / P | Start |

## Development

See [AGENTS.md](AGENTS.md) for architecture, the interface contract, file ownership and validation.
