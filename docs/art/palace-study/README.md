# Palace room studies

These are visual proposals for review, not game changes. The page creates Journey seed 1, places the character models at their garrison positions, and renders the same frame twice per camera. Only the study mesh changes visibility. The engine and level are untouched; this page is not a game entry point.

## Drill yard

[Before and after](yard.png) · 89 → 90, 107 → 108 and 100 → 101 draw calls.

The seven posts alternate between bundled straw and archery targets. Three racks carry practice spears. Silk standards and churned snow lead to the sparring circle on the existing dais. No new cover or platforms. The study mesh has 27,500 triangles. On Journey seed 1 it leaves the solids array unchanged and misses the five yard spawn volumes (groups 501 and 502, 1.1 m either side of each spawn, from 0.14 to 3.1 m above the feet).

## Ruined audience hall

[Before and after](hall.png) · 259 → 260, 72 → 73 and 91 → 92 draw calls. The 10,740-triangle study leaves the Journey solids unchanged and clears all three group 508 spawn volumes using the same margins as the yard.

The south roof spans x = −41 to −29 and z = 833 to 851. Dry cedar boards and a worn runner fill its footprint; the stair landing and treads under it are also dry. Torn paintings and split beams rest against the walls. The exposed approach to the burning barricade keeps the snow, with soot on the last few metres and char on the steps.

## Reproduce

With dependencies installed, run `bash docs/art/palace-study/run.sh yard` or `bash docs/art/palace-study/run.sh hall` from the project root (on a shared host, use the browser slot wrapper). This uses port 5197 and `scripts/shot.mjs` with Playwright’s headless shell. The full sheet and a smaller preview go into `shots/`.

The footer gives `renderer.info.render.calls` before and after each toggle, including the ink post pass, with the counters reset immediately before each render. Each room uses a single texture atlas and a merged, alpha-tested mesh; these are per-view draw deltas, not frame-time measurements.
