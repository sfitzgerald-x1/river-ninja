# Palace room studies

These are visual proposals for review, not game changes. The page creates Journey seed 1, places the character models at their garrison positions, and renders the same frame twice per camera. Only the study mesh changes visibility. The engine and level are untouched; this page is not a game entry point.

## Drill yard

[Before and after](yard.png) · 89 → 90, 107 → 108 and 100 → 101 draw calls.

The seven posts alternate between bundled straw and archery targets. Three racks carry practice spears. Silk standards and churned snow lead to the sparring circle on the existing dais. No new cover or platforms. The study mesh has 27,500 triangles. On Journey seed 1 it leaves the solids array unchanged and misses the five yard spawn volumes (groups 501 and 502, 1.1 m either side of each spawn, from 0.14 to 3.1 m above the feet).

## Reproduce

With dependencies installed, run `bash docs/art/palace-study/run.sh yard` from the project root (on a shared host, use the browser slot wrapper). This uses port 5197 and `scripts/shot.mjs` with Playwright’s headless shell. The full sheet and a smaller preview go into `shots/`.

The footer gives `renderer.info.render.calls` before and after each toggle, including the ink post pass, with the counters reset immediately before each render. Each room uses a single texture atlas and a merged, alpha-tested mesh; these are per-view draw deltas, not frame-time measurements.
