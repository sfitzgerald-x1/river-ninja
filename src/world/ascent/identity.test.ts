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

const PINNED: Record<number, Record<string, string>> = {
  1: {"solids": "9c652ce84f43a2cf", "zones": "83b6d381fb8887cc", "decor": "ee40e3eeae737f53", "enemies": "2d0c87a5a64f748e", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "20a4658b608f7340", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "0b12d61e727996bf"},
  2: {"solids": "32409f1add8d5185", "zones": "8e01def8c6364aa1", "decor": "084156055e709546", "enemies": "6b712f1c0e004757", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "20a4658b608f7340", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "7f7655054bbdd5c2"},
  3: {"solids": "80440871523b5532", "zones": "81980d3f727c19f8", "decor": "b0d7c5bdb951dd06", "enemies": "97d04c6038fd3901", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "20a4658b608f7340", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "41c27bfda11f2f3e"},
  7: {"solids": "00f2fd0af0e97963", "zones": "6ca16124cfe86025", "decor": "76331956241fffa3", "enemies": "7fbe049870875ef9", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "20a4658b608f7340", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "7c76f3c1d064de28"},
  42: {"solids": "3c8d5d054533ab08", "zones": "fdafbb18bd097583", "decor": "efaebf36081408fb", "enemies": "ce212e43c62b1b24", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "20a4658b608f7340", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "388e1a12e96d0df9"},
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
