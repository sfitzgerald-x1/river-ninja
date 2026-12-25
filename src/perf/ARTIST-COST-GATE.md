# Graphics Cost Gate (half-page guide for every visible change)

Every visible change (new look, slope woods, garden, seasonal art, VFX, characters) must report **five numbers** before merging to `main`:

1. **Frame cost (ms):** median ΔGPU and Δrenderer CPU (`world / scene / shadow / post`) over **3 alternating A/B/A/B pairs** (`old, new, new, old, old, new`) against `main`.
2. **Triangles:** main-pass **world** triangles (excluding characters & VFX) and **total** main-pass triangles at the affected views.
3. **Draw calls:** main-pass **world** draw calls at the affected views.
4. **Programs at start (and in play):** total WebGL programs at boot, and **0** new shader programs or textures allocated during play.
5. **Download size (KiB):** delta in `dist/` non-video runtime assets (gzipped), plus `public/look/**` counted separately (`≤ 1,950 KiB` while opt-in; counted in the main total once default).

## One command

```bash
# Clockless download-size gate (runs in CI, zero timing flake):
npm run build && node src/perf/costGate.mjs --dist dist --skip-browser

# Full artist cost card against a local preview server (the shipped build leaves pages/perf.html out: build with
# RN_POC_PAGES=1 for this; the size numbers then include the test pages, so take those from the plain build above):
PERF_BASE=http://127.0.0.1:<your-port>/ node src/perf/costGate.mjs --dist dist --views start,cherry,kfort,mden

# Alternating A/B/A/B x 3 pairs for AAA look / post effects:
PERF_BASE=http://127.0.0.1:<your-port>/ node src/perf/aaa.mjs --tier high --rounds 3
```

## Limits (desktop & phone)

| Budget | Desktop (1080p, 60 fps) | Phone (DPR 3, 30 fps) |
|---|---|---|
| Steady frame time | **≤ 11.1 ms** (≥ 1/3 headroom) | **≤ 33.3 ms** steady |
| Steady GPU time | **≤ 5.5 ms** (AAA look delta ≤ **+3.5 ms**) | **≤ 16 ms** |
| Single hitch (whole path) | **0 frames > 34 ms** | **0 frames > 50 ms** |
| Main-pass world draws | **≤ 420** (garden slice ≤ 340) | **≤ 280** |
| Main-pass world / total tris | **≤ 5.0 M** / **≤ 6.0 M** | **≤ 2.5 M** / **≤ 3.2 M** |
| Runtime compiles / textures | **0 created during play** | **0 created during play** |
| Non-video download (gz) | **≤ 13.5 MB** (`level-journey-1.json` ≤ 1,130 KiB gz, JS ≤ 2,010 KiB gz, GLB ≤ 1,975 KiB gz; `public/look/**` ≤ 1,950 KiB) | same |

**Rule:** any increase to the limits in `src/perf/costGate.mjs` requires explicit approval from the Captain (with measured before/after figures).
