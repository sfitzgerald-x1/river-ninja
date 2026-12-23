# Leg 3 — the Dragon Empress's court to the Hollow Ronin's sunken shrine (journey layout) — AS BUILT

Built 2026-12-19 on `rn/terrain`: d1db3ac (layout, waystation, river), 4eff9fa (switchback bands + slabs, one 9 m
fall), eef0f96 (the slot gorge), 47bfc0e (lesson slot dip, waystation shrine), b7241ca (rims crowned), d23a611 (the
Empress's annex whole; the gates road's first stretch east), d12bec84 (no rocks on the slot's ways). Journey
coordinates (legs shifted `{3: dz +216, dy +6}, {4: dz +156}`), m, +Y up. The numbers live in code — this file is the
map to them: `LEG3_ROAD`, `LEG3_STOPS`, `LEG3_RIVER`, `LEG3_STREAM` (relief.draft.ts), `SWITCHBACKS`, `LEG3_SLOT`,
`CROWN`, `slotFaces()`, `slotBowl()` (relief.ts).

## Road (south → north)
| Path | Points (x, y, z) |
|---|---|
| thousand-gates (2.6 m) | (−11, 30, 246) her door → (−5, 30.6, 252) → (−2, 32, 261) → (5, 35, 274) → (22, 38, 286) → (26, 40, 297) → (27, 41.5, 304) → (27, 41.5, 318) → (28, 41.7, 328) |
| stream-bridge (3 m) | (28, 41.7, 328) → (31, 42, 336) → (35, 42, 344) → (40, 42.4, 352) |
| waystation-road | (40, 42.4, 352) → (46, 43.5, 364) → (49, 43.5, 372) → (54, 43.5, 382) → (58, 43.5, 392) |
| switchback-1 | (58, 43.5, 392) → (60, 44, 400) → (36, 44.2, 401) → (14, 44.4, 402) |
| hairpin-1 (west) | (14, 44.4, 402) → (7, 45.2, 404.5) → (5, 46, 408) → (8, 46.8, 411.5) → (14, 47.6, 413) |
| switchback-2 | (14, 47.6, 413) → (36, 47.8, 414) → (60, 48, 415) |
| hairpin-2 (east) | (60, 48, 415) → (67, 48.8, 417.5) → (69, 49.6, 421) → (66, 50.4, 424.5) → (60, 51, 426) |
| switchback-3 | (60, 51, 426) → (36, 51, 427) → (18, 51, 427.2) |
| ravine (entry deck) | (18, 51, 427.2) → (14, 51, 427.2) → (14, 51, 434) |
| far-deck | (14, 51.5, 472) → (14, 51.5, 474) → (20, 51.5, 476) |
| terrace-stairs | (20, 51.5, 476) → (30, 54.5, 477) |
| shrine-stairs | (41, 54.5, 484) → (41, 52, 489) A3's court |

## Pads
gate clearing x 20…34, z 304…318 @ 41.5 (fight, 14 m) · crossing (35, 344) @ 42 · waystation shrine x 41.5…45.5,
z 359…363 @ 43 · waystation x 34…62, z 366…392 @ 43.5 (fight) · switchback landing x 32…40, z 410…418 @ 47.8 (fight) ·
entry deck x 12…16, z 428…434 @ 51 · far deck x 12…18, z 472…482 @ 51.5 (RESUME SHRINE x 12…18, z 476…482) · terrace
x 30…62, z 472…484 @ 54.5. A2's annex x −37…−15, z 246…258 @ 30 (flat); A2's seal (−4.7, 30.75, 252.9).

## Switchbacks
Bands 3–4 m between stretches (no walk from one stretch to the next but by its hairpin: asserted, < 60 m walking);
two runnable slabs on the bands (the offered shortcut); river shelf y 50.5, z 403…445; one 9 m fall at z 402.

## The slot gorge (required; `slot` line)
x 14, 3.2 m between faces; entry deck @ 51 (z 428…434); pit dry @ 46 (z 434…448) ramping to 43.5 (z 448…454 on, to
the far deck's face at 470); far deck @ 51.5 (lip z 470); faces: east z 428…471, west z 442…471, tops 63, 1.2 m
thick; way back: bay x 4…12, z 436…442 @ 46, ramp x 4…10 up south to z 426. Rim: block x 18…76, z 433…470 @ 63;
river wall x 65.5…77, z 470…538 @ 65.5; west spur (x −24…10 and on west to the crest at 80) 8.5 m over both flanks.
Lesson slot dip x 22…30, z 432…436 @ 49 (its faces z 430.5…431.7 and 434.9…436.1, tops 54.9), ramp x 30…34.

## Lines
A2 margin 9.04 / 9.04 / 9.01 (seeds 1–3); A3 8.25; slot: no crossing, no air or lip pair. Journey seal sweep 0
crossed (long jumps), whole-map closure clean.
