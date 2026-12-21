// THE SKELETON'S PROOF (step S, the lead 10:27): the layout-driven assembly builds today's ascent IDENTICALLY — a hash of
// every solid, zone, decor, spawn, checkpoint, section, fort and path on five seeds, pinned from the level before the
// split (7a4e5de: 9dbd90d + the fort rulings), as CONTENT — re-pinned since: `checkpoints` (the Fort shrine's zones,
// 6e3edc7 + the lead's bridge-deck ruling) `terrain` (the terrain coder's b7241ca, leg 3's rims crowned, raise only), and `enemies` / `forts` / `zones` / `sections`
// (the fort as benched: the courtyard ±14.4, three henchmen, the post archers off — the quiet starts re-searched),
// and `solids` / `forts` (A3's entrance gatehouse and wards, the journey coder's 41f34cf): ids and build order ignored, numbers to 1 µm. Code may move between modules and take the layout as a parameter; the
// built level may not change. A deliberate change re-pins here with the reason in the commit.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildAscent } from './build';

/** A value's canonical form: numbers rounded to 1 µm (−0 → 0), object keys sorted, `id` keys dropped (ids are build
 *  order, not geometry: a module may reorder what it builds). */
function canon(v: unknown): unknown {
  if (typeof v === 'number') return Math.round(v * 1e6) / 1e6 + 0;
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) if (k !== 'id') o[k] = canon((v as Record<string, unknown>)[k]);
    return o;
  }
  return v;
}
/** A list as a multiset: its items' canonical JSON, sorted. */
const bag = (xs: readonly unknown[]): string => xs.map((x) => JSON.stringify(canon(x))).sort().join('\n');

/** Two FNV-1a 32-bit passes (different offsets) over each part's canonical form: a 64-bit fingerprint, hex. Ids and
 *  build order are ignored; every position, size, tag, group, material, spawn field and height is compared to 1 µm. */
export function levelHash(l: Level): Record<string, string> {
  // REFERENCES resolve to what they point at (the lead's condition 2): a fort's boss is his spawn's content; a route
  // move's solid / zone is that record's content; a post archer's `fortId`, every `groupId`, the gate leaves and
  // `activateZones` are values carried in the records themselves and compared as they are.
  const solidOf = new Map(l.solids.map((x) => [x.id, x] as const));
  const zoneOf = new Map(l.zones.map((x) => [x.id, x] as const));
  const enemyOf = new Map(l.spawns.enemies.map((x) => [x.id, x] as const));
  const routes = (l.routes ?? []).map((r) => ({
    ...r,
    moves: r.moves.map((m) => ({ ...m, solidId: 'solidId' in m && m.solidId !== undefined ? canon(solidOf.get(m.solidId) ?? `missing solid ${m.solidId}`) : undefined, zoneId: 'zoneId' in m && m.zoneId !== undefined ? canon(zoneOf.get(m.zoneId) ?? `missing zone ${m.zoneId}`) : undefined })),
  }));
  const parts: Record<string, string> = {
    solids: bag(l.solids),
    zones: bag(l.zones),
    // (a decor's DEFAULT seed is `id × 7919`: build order, like the id, so dropped; an explicit seed is compared)
    decor: bag(l.decor.map((d) => (d.seed === d.id * 7919 ? { ...d, seed: undefined } : d))),
    enemies: bag(l.spawns.enemies),
    player: JSON.stringify(canon([l.spawns.player, l.spawns.playerYaw])),
    // ORDERED (the lead's condition 1): the checkpoints (shrines among them) and the sections in their order, ids kept
    checkpoints: JSON.stringify(canon(l.checkpoints.map((c, i) => ({ ...c, order: i, cid: c.id })))),
    sections: JSON.stringify(canon(l.sections ?? [])),
    forts: bag((l.forts ?? []).map((f) => ({ ...f, bossSpawnId: undefined, boss: enemyOf.get(f.bossSpawnId) ?? `missing spawn ${f.bossSpawnId}` }))),
    // each path's points stay in order (arrays inside a record are never sorted); the list of paths is a set
    paths: bag(l.paths ?? []),
    routes: bag(routes),
    rivers: bag(l.rivers),
    terrain: JSON.stringify(canon(Array.from(l.terrain.heights as ArrayLike<number>))),
  };
  const out: Record<string, string> = {};
  for (const [k, s] of Object.entries(parts)) {
    let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193) >>> 0;
      b = Math.imul(b ^ c, 0x01000193) >>> 0;
    }
    out[k] = a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
  }
  return out;
}

// (`solids`, `decor`, `enemies` re-pinned on purpose, the user's "move the archers to be reachable" (the shrine alley, the
// lead's ruling): the alley mouth's two wall-end posts become STEPS — their boxes, tag `alley-step` and material changed,
// ids kept (`alleyMouthSteps`, after every scatter); the mouth's two stone lanterns stand on the steps' tops and the 2–4
// grass tufts inside the steps' footprints go (ids unused); the alley's seven signposts (`alleySignposts`, the level's last
// decor). The enemies are main's (V2: archer 125 at main's post) — nothing else. Re-pinned again: each step's south end at
// z −93.8 (`ALLEY_STEP.south` 1.8, was 2.0), off the gate stairs' cut shoulder's steep band — the stair-wedge rule on seeds 7, 13, 100;
// and again (Sol's #455 review): each step stops 5 cm inside its wall's outer face (`ALLEY_STEP.out` −0.05, was 1.8 past it:
// a perch beside the wall's outside, hidden from both archers), its lantern centred on it; the grass it clears follows its footprint;
// and again (#455's final read, the real roster): each step stands 1.0 m over the alley floor (`ALLEY_STEP.top`, was 2.6), inside
// the real bandits' blades — no point of either is a rest; its lantern stands on its lower top; and 0.9 m wider INWARD over the
// treads' outer edge (`ALLEY_STEP.inward`): a landing a hop north cannot miss, its far side closed by the wall's own south end)
// (`decor` re-pinned on purpose, the user's request: the Fort shrine's stone lantern moved off the toll road's bend to its
// outer side — ONE decor record, its id kept; `SHRINE_MARKER_AT` in shrines.ts)
const PINNED: Record<number, Record<string, string>> = {
  1: {"solids": "3e24bf35bafc2b40", "zones": "83b6d381fb8887cc", "decor": "2b3664953f22d2cc", "enemies": "2d0c87a5a64f748e", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "af0221792952ebaa"},
  2: {"solids": "5e76a6c8b96240c5", "zones": "8e01def8c6364aa1", "decor": "47127b65d9ab5668", "enemies": "6b712f1c0e004757", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "065064e261d780fb"},
  3: {"solids": "f78f1b57d8662158", "zones": "81980d3f727c19f8", "decor": "e8f3b6e0f6b6a5e5", "enemies": "97d04c6038fd3901", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "54b567c6c0d14963"},
  7: {"solids": "205fd719adb42d68", "zones": "6ca16124cfe86025", "decor": "aeed417059f1a569", "enemies": "7fbe049870875ef9", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "53379cea16650591"},
  42: {"solids": "cbbbf89b1de6d642", "zones": "fdafbb18bd097583", "decor": "425b894f32a3d14a", "enemies": "ce212e43c62b1b24", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "aa34350581b4abfc"},
};

describe('the ascent: the layout-driven assembly builds today\'s level identically', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}`, () => {
      const h = levelHash(buildAscent(seed));
      if (!PINNED[seed]) {
        console.log(`PIN ${seed}: ${JSON.stringify(h)}`);
        return;
      }
      expect(h).toEqual(PINNED[seed]);
    }, 300_000);
});
