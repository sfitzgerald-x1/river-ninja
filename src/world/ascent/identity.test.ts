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
  1: {"solids": "0b2ed23d0c5cdaf8", "zones": "83b6d381fb8887cc", "decor": "4129021ed0d45f2b", "enemies": "eb360917057c05c0", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "964cbace395f8f9b", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "0e635110efe0bb35"},
  2: {"solids": "2d69cfed38602ef0", "zones": "8e01def8c6364aa1", "decor": "62b4ec7d81a2f176", "enemies": "ff8e06ee450d2e39", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "964cbace395f8f9b", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "c087ccabadc85634"},
  3: {"solids": "e79130bef65d5ff7", "zones": "81980d3f727c19f8", "decor": "1bf0122d6baa254e", "enemies": "f33ce58266db1837", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "964cbace395f8f9b", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "128bae93a7ce1a94"},
  7: {"solids": "cbbdcf496073b0de", "zones": "6ca16124cfe86025", "decor": "b55f886a332df3b9", "enemies": "1c786a0a5bec59ff", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "964cbace395f8f9b", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "0fb4e52f37eb50d2"},
  42: {"solids": "4707f2a41699d66f", "zones": "fdafbb18bd097583", "decor": "e60ec55e4164c96b", "enemies": "9f4ee039c785106a", "player": "b5f4c9175492c6f4", "checkpoints": "11b024e886774123", "sections": "389a05a7d3638a6a", "forts": "964cbace395f8f9b", "paths": "344cfc7a2f6713f9", "routes": "811c9dc55ad1e806", "rivers": "0eb8274b284b76c4", "terrain": "463030583d9b56f7"},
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
