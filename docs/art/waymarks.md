# Waymarks · the mountain courier's line

A rice-white brush circle on a vermilion banner marks the runnable wall. The same red and gold return on the offering flask. Between them the colour breaks into cloth scraps; at the landing only the worn rice-white lip remains. These are physical details at world scale, not HUD marks. Keep traffic on the main path able to see the first banner and the next jump together.

Use `Decor.kind = 'routeMarker'`. The three placements below are agreed with World. No solids, terrain contact paint, gameplay tags or extra routes are inferred from decor. Angles use the game's yaw (+Z at 0, +X at π/2).

| tag | pos | yaw | scale |
| --- | --- | --- | --- |
| `banner` | Bottom centre on the wall face | Outward face normal | Unit cloth and crossbar occupy about 0.85 × 2.4 m; multiply uniformly. |
| `flags` | Midpoint **between the two ties**, at their elevation, before sag | Along the string | **Span in metres**, not uniform scale. Allow ~7% of span for sag and ~0.35 m for the cloth below it. Anchor beside, not in, the jump line. |
| `chalk` | Midpoint of the landing lip, at the top corner | Outward edge normal | About 2.2 m of wear at scale 1, wrapping onto both top and face. |

`Level.pickups` alone places a small, open-sided offering shrine. Set `pos` on the landing at the player's feet. Keep about 0.9 × 0.65 m clear for the stone and roof. Use a distinct pickup ID for each stop. Only `GameEvents.pickup` with the matching ID empties the shrine. No local proximity guess: walking past at full health leaves the ink intact.

## Placement study

Open `pages/world-art.html?kit=route`. **V** steps from the path to the wall, jump and cache; **G** steps back. **K** simulates a successful pickup with the same event the game sends. Reload to restore it. **T** overlays collision and **X** hides the guide. This is a free-camera art study with sample route data, not a traversal validation or a playable challenge.
