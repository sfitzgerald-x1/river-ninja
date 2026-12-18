# Mountain pass · placement kit

Open `pages/world-art.html?kit=temple`. Use G / V to step through the composition studies, Q for the summit, T to see colliders, X for controls and R to reset. Other direct stops: `bandit`, `pond`, `island`, `crossing`, `empress`, `ronin`, `trail`, `torii`, `stairs`, `shrine`, `summit`, `hall`. This is a **fixture**, not the gameplay route. Nothing in World imports the renderer. Placement is ordinary `Level` data; see `src/poc/world-art/ascent.ts` for examples.

## Architecture

Recommended dimensions are **width × height × depth in metres**. A solid's full box is the playable mass, not an anchor at the centre of the arena. Halls face both ways on the long sides. Swap X and Z to rotate a quarter turn. Site halls at the back of an arena, not across the route. Use the same tag regardless of orientation.

| Solid tag | Material | Placement |
| --- | --- | --- |
| `temple-hall` | **roof** | Open interior: one **ceiling** slab 36 × 0.52 × 24; put its underside 8.6 m above the floor. Leave ~19 m of skyline above it for a second storey, two swept rooflines and a bronze finial. |
| `temple-hall` | wood | Closed backdrop version only; 27 × 8.6 × 14, decorated on four sides. |
| `temple-screen`, `temple-floor` | wood | Individual wall and floor slabs. Leave the doorway physically open. |
| `temple-pillar` | wood | Use `shape: 'cylinder'` with matching X/Z for a round post; default is square. |
| `temple-beam` | wood | 0.4–0.6 wide timbers in either axis with an amber top at 4–5 m above the fight floor. |
| `crimson-pillar` | stone or wood | Standable lantern column 2.5–4.5 tall; square by default, `shape: 'cylinder'` for round. No non-colliding finial above the top. |
| `shrine` / `ronin-shrine` | wood | 7 × 4 × 5 for a side shrine, 12 × 5.4 × 7 for the spectral shrine. |
| `crimson-pavilion` | wood | 23 × 6.9 × 11 at the far end of an open terrace. |
| `temple-step` | stone | One box per tread. Rise 0.18, run 0.5; follow the terrain grade, never a single staircase box. |
| `temple-wall` | stone | Narrow continuous tile-capped boundary. Interrupt it at the gates. |
| `palisade` | wood | Cut-log section, about 0.5 thick × 3 high. Use separate sections flanking an entry. |
| `grave` | stone | One stele, 0.8 × 1.5 × 0.58. Stagger the rows well outside the fight floor. |

Eaves, finials, lanterns and the porch are visual dressing **above head height**, not a playable roof. Leave room for overhang on all sides (up to ~3 m). Do not mark these background hall masses as parkour landings; use separate playable `roof` solids where a landing is needed. Reserve the courtyard for the duel. The example has 24 × 27 m free inside its walls.

## Fort seals and shrine bells

`Fort.gate` is the reversible entrance. Supply each **exit** barrier separately in `Fort.seal` (4–6 m across, 0.6 m thick; 4.5 m tall under a lintel, 8 m across an open stair). Do not add a second static solid. Both visible faces have a plum crest, straw binding and white paper streamers. Each seal disappears on `setSealOpen(fortId)` in the same step that removes its collider. The paper fragments disperse over 0.85 s. Disengaging only opens the entrance.

Place a `stoneLantern` tagged `shrine-bell` at `Fort.shrine`, the **floor** point. Use scale 1, yaw toward the fight, on level ground with 3 m clearance. This marker has no collision. The empty frame gains its bronze bell and a warm light on `bossDefeated`. Emit `abilityUnlocked` at the same `Fort.shrine` position (not the player): VFX owns the ceremony, and the bell stays while its light goes out. Pass `sim.events` to `world.init` to receive both events.

In `pages/world-art.html?kit=binding`, use **Tab** to engage/disengage, **F** to defeat the boss, **B** to ring the available bell, and reload to reseal. `?kit=seal` and `?kit=bell` give closer views; **G/V** change views without resetting the fight. **T** shows the dynamic colliders.

## Field dressing

`Decor.pos` is the foot, yaw 0 looks along +Z. For **every** torii and temple gate, emit the paired wood cylinders at build time. The renderer never inserts solids into the level. The pure data helper `portalPosts` in `src/render/world/portal.ts` imports only core types:

```ts
// d is the Decor returned by the builder, after scale/yaw have been set.
for (const { box, material, tag, shape } of portalPosts(d, b.hf)) {
  b.solid(box, material, { tag, shape });
}
```

The helper scales the local offsets below, rotates by yaw, adds `pos` and extends each foot to the downhill terrain. `temple-gate-post`: diameter 0.85, height 4.90. `torii-post` (or `ronin-post` for blue): diameter 0.46, height 4.76. Keep a gate on a landing at least `1.425 × scale` past the last tread. The renderer draws the cylinders themselves, then adds only the lintel and ornaments. Older decor-only maps retain visual posts, **not** collision.

- `pagoda` tagged `temple-gate`: double-roof portal. At scale 1, centre posts are X ±3.45, Z ±1; keep the central 4 m absolutely clear. Span including eaves 12 m. `torii`: foot centres X ±2.09; string successive gates at 3–6 m intervals. Scale both width and clearance for mounted/large characters.
- `stoneLantern`: place in pairs beside steps or bridges. Tag lanterns, `torii` and `mist` with `ronin` for blue. Place low mist in shallow overlapping banks, not one slab at the camera.
- `campfire` tagged `brazier`: place the hearth lip at 0.885 × scale above the actual floor for short indoor smoke and a bronze stand.
- `house` tagged `bandit-tent`, `campfire` and `banner` for the camp. `banner` tagged `dragon` for vermilion standards with gold scales.
- `grass` tagged `fern` or `shrub` (`bush` also works) for understory. Keep these, pines, maples and fractured `rock` solids away from the path paint and fight circle. `rock` decor stays ankle high; use solids for mass.

## Mirror pool

Author a horizontal `River` (`flow: 0`, equal `surfaceY`, at least two distinct points). The same centreline, caps and widths drive physics and the mirror surface. Raise the heightfield for a real dry island, with banks emerging **inside** the water boundary. Supply `bridge` deck and `beam` rail solids or individual `rock` stepping stones. Add one `blossom` at scale ~2.3 with a matching vertical cylindrical `trunk`. The ordinary tree and near-ground petal systems handle the rest.

The low-resolution reflection reuses the meshes of the nearby banks, buildings and forest (including actual branch transforms and foliage alpha). It intentionally excludes moving actors, particles and fine grass. Camera motion refreshes it; on a fixed view only the surface shader advances. Nonzero-flow and sloping rivers keep the existing river and cascade shaders.
