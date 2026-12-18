# River Ninja 川忍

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

## Controls

Right hand on the mouse (look / aim); everything else is under the left hand.

| Action | Keyboard + mouse | Gamepad |
|---|---|---|
| Look / aim | mouse (click the view to capture; Esc releases) | right stick |
| Move (camera-relative) | W A S D | left stick |
| Jump (wall-jump, ledge-jump) | Space | A |
| Dodge (tap) / sprint (hold) | Shift | B, L3 |
| Sword: tap = shadow swipe, hold & release = charge spin | left click | X / RT |
| Shuriken (auto-aims at the nearest enemy in range) | E | Y |
| Heavy stroke (reserved; lands with the combat-variety pass) | right click | RB |
| Assassinate (from behind, unseen; never on heavies / bosses) | left click when prompted | X / RT when prompted |
| Berserk (from the Bandit King): invincible 5 s, 30 s cooldown | X | — |
| Fire (from the Dragon Empress): ranged AoE blast, 3 charges | R | — |
| Phase (from the Hollow Ronin): push a direction to teleport (½ charge); still = invisible 5 s (full charge) | F | — |
| Sneak | C or Ctrl (hold) | LB / LT |
| Lock-on | Q or middle click | R3 |
| Pause | Tab or P | Start |
| Camera distance | mouse wheel | — |

## Development

See [AGENTS.md](AGENTS.md) for architecture, the interface contract, file ownership and validation.

Character animation: Quaternius Universal Animation Library 1+2 (CC0) — see `public/models/LICENSE-UAL.txt`.
