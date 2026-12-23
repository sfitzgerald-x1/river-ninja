// THE SKELETON'S PROOF (step S, the lead 10:27): the layout-driven assembly builds today's ascent IDENTICALLY — a hash of
// every solid, zone, decor, spawn, checkpoint, section, fort and path on five seeds, pinned from the level before the
// split (7a4e5de: 9dbd90d + the fort rulings), as CONTENT — re-pinned since: `checkpoints` (the Fort shrine's zones,
// 6e3edc7 + the lead's bridge-deck ruling) `terrain` (the terrain coder's b7241ca, leg 3's rims crowned, raise only), and `enemies` / `forts` / `zones` / `sections`
// (the fort as benched: the courtyard ±14.4, three henchmen, the post archers off — the quiet starts re-searched),
// and `solids` / `forts` (A3's entrance gatehouse and wards, the journey coder's 41f34cf): ids and build order ignored, numbers to 1 µm. Code may move between modules and take the layout as a parameter; the
// built level may not change. A deliberate change re-pins here with the reason in the commit.
// `enemies` re-pinned, 2026-12-22 (#549; the captain): the stair-foot watch, group 13, belongs to the King's fort (`fortId` 1 on 119 and 120), so that
// it falls with him: he returns beside it. With that field taken off those two, all five old values come out; the last row keeps seed 1's.
// `solids` re-pinned, 2026-12-23 (the captain): the two rails of the first bridge, `beam` in group 1320, reach down to the deck's underside, so that nobody gets in
// under them from the stream bed. With those two boxes as they were all five old values come out (proof run c11429f1).
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildAscent, KING_GATE_NEW } from './build';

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
    // (since the pins the King's fort says that its archers keep the old bow, `shortBows` (arena1.ts, with the 40 m bows): one field without a switch,
    //  left out here as in palaceOff.test. The exception goes when the field does: when the King's archers get their 40 m)
    forts: bag((l.forts ?? []).map((f) => ({ ...f, shortBows: undefined, bossSpawnId: undefined, boss: enemyOf.get(f.bossSpawnId) ?? `missing spawn ${f.bossSpawnId}` }))),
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

// (`decor` re-pinned on purpose, the user's request: the Fort shrine's stone lantern moved off the toll road's bend to its
// outer side — ONE decor record, its id kept; `SHRINE_MARKER_AT` in shrines.ts)
const PINNED: Record<number, Record<string, string>> = {
  1: {"solids": "b8954eb3a76e2e2e", "zones": "83b6d381fb8887cc", "decor": "ec68664ce2e9c41d", "enemies": "dc2e08c1ca564f1e", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "af0221792952ebaa"},
  2: {"solids": "59f94d3a8da09e53", "zones": "8e01def8c6364aa1", "decor": "ee40b395fa944074", "enemies": "91028178655add87", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "065064e261d780fb"},
  3: {"solids": "264bdf35fc4ad19e", "zones": "81980d3f727c19f8", "decor": "c128c062aa60806b", "enemies": "aae9c11ced270b71", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "54b567c6c0d14963"},
  7: {"solids": "4be7bcbf3e6e521a", "zones": "6ca16124cfe86025", "decor": "8b3a2ab2bbd4c8fb", "enemies": "67e0ca143f2546c9", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "53379cea16650591"},
  42: {"solids": "b71d3299146e9f90", "zones": "fdafbb18bd097583", "decor": "8ce8937d457a2e04", "enemies": "5a48a2e7df9f0404", "player": "b5f4c9175492c6f4", "checkpoints": "f573391bc8a567e6", "sections": "389a05a7d3638a6a", "forts": "1cbb7115a9ad8df2", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "57bd0a06985295f7", "terrain": "aa34350581b4abfc"},
};

describe('the ascent: the layout-driven assembly builds today\'s level identically', () => {
  for (const seed of [1, 2, 3, 7, 42])
    it(`seed ${seed}`, () => {
      KING_GATE_NEW.on = true;
      console.log(`GATE identity seed ${seed}, the new gate: ${JSON.stringify(levelHash(buildAscent(seed)))}`);
      KING_GATE_NEW.on = false; // (the OLD values have to come out)
      const h = levelHash(buildAscent(seed));
      if (!PINNED[seed]) {
        console.log(`PIN ${seed}: ${JSON.stringify(h)}`);
        return;
      }
      expect(h).toEqual(PINNED[seed]);
    }, 300_000);

  it("seed 1: the stair-foot watch's tie to the King's fort is all that set `enemies` apart from the pin before it", () => {
    KING_GATE_NEW.on = false;
    const l = buildAscent(1);
    const enemies = l.spawns.enemies.map((e) => {
      if (e.groupId !== 13) return e;
      const { fortId, ...rest } = e;
      expect(fortId).toBe(1);
      return rest;
    });
    expect(enemies.filter((e) => e.groupId === 13).length).toBe(2);
    expect(levelHash({ ...l, spawns: { ...l.spawns, enemies } })).toEqual({ ...PINNED[1], enemies: '2d0c87a5a64f748e' });
  }, 300_000);
});
