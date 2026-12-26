// THE FAR BANK ADDS ITS OWN PIECES AND CHANGES NOTHING ELSE: the finished journey with its switch on and off, every field of the level, no
// rounding, seeds 1-3 (Sol on #513). Its own: trunks, plants, slow ground, the trail with its dead ends, seven ninjas.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { AUTUMN_PATCHES_ON } from './autumnPatches';
import { FAR_BANK_ON } from './farBank';
import { GATES_FORK_ON } from './gatesFork';
import { AUTUMN_PATH_MAPLES_ON } from './autumnPathMaples';
import { LANTERN_BODIES_ON } from './lanternBodies';
import { RONIN_WAY_WOODS_ON } from './roninWayWoods';
import { GATE_TOPS_ON } from './gateTops';
import { lateOwn, within, without } from './latePieces.testkit';
import { WAYSTATION_VILLAGE_ON } from './waystationVillageOn';
import { WATCH_V2_ON } from './watchV2On';
import { WATCH_CRAGS_ON } from '../watchCrags';

const T = { timeout: 1_800_000 };
const NINJAS = [2108, 2110, 2111, 2112, 2113, 2114, 2115];
/** what is built on the far bank or after it, off in both levels: the fork vanishes with the far bank, and would be taken for its own;
 *  the waystation village clears what the far bank planted on its ground; Watch v2 woods avoid far-bank trunks when placing their own;
 *  the lanterns' bodies take their lanterns' numbers, which differ without the far bank */
const LATER = [GATES_FORK_ON, GATE_TOPS_ON, AUTUMN_PATCHES_ON, AUTUMN_PATH_MAPLES_ON, WAYSTATION_VILLAGE_ON, WATCH_V2_ON, WATCH_CRAGS_ON, RONIN_WAY_WOODS_ON, LANTERN_BODIES_ON];
const make = (seed: number, on: boolean): Level => {
  const all = [FAR_BANK_ON, ...LATER];
  const was = all.map((s) => s.on);
  FAR_BANK_ON.on = on;
  for (const s of LATER) s.on = false;
  try {
    return buildJourney(seed);
  } finally {
    all.forEach((s, i) => { s.on = was[i]; });
  }
};

describe('the far bank: its own pieces, nothing else', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: with its own pieces taken out, every field is the level without it`, T, () => {
      const off = make(seed, false), on = make(seed, true);
      const own = lateOwn(on, (s) => s.checks.farBank !== undefined, 'far-bank');
      const mine = {
        path: (id: string) => /^far-bank-(trail|end-\d+)$/.test(id),
        ninja: (id: number) => NINJAS.includes(id),
      };
      /** `l` without what the far bank adds, piece by piece; the ids after its own moved back */
      const bare = (l: Level): Level => ({
        ...l,
        solids: without(l.solids, own.solids),
        decor: without(l.decor, own.decor),
        zones: without(l.zones, own.zones),
        paths: l.paths?.filter((p) => !mine.path(p.id)),
        spawns: { ...l.spawns, enemies: l.spawns.enemies.filter((e) => !mine.ninja(e.id)) },
      });
      const left = (l: Level) => inShort(levelDiff(off, bare(l)));
      const count = (['solids', 'decor', 'zones'] as const).map((k) => `${(on[k] as { id: number }[]).filter((q) => within(q, own[k])).length} ${k}`);
      console.log(`FAR BANK ONLY seed ${seed}: its own ${count.join(', ')}; in all ${inShort(levelDiff(off, on)).map((q) => q.slice(0, 60)).join(' | ')}; besides them ${left(on).join(' | ') || 'no difference'}`);
      expect(left(on)).toEqual([]);

      // what it adds is what it says
      const solids = on.solids.filter((q) => within(q, own.solids));
      expect(solids.filter((q) => q.tag !== 'trunk' || q.leg !== 3).map((q) => q.id), 'a solid of its own that is no trunk').toEqual([]);
      expect(on.zones.filter((q) => within(q, own.zones) && (q.kind !== 'thicket' || q.tag !== 'far-bank')).map((q) => q.id), 'a zone of its own that is no slow ground').toEqual([]);
      expect([...new Set(on.decor.filter((q) => within(q, own.decor)).map((q) => q.kind))].filter((k) => !['maple', 'pine', 'grass', 'reeds'].includes(k)), 'something else than plants').toEqual([]);
      expect(on.spawns.enemies.filter((e) => !off.spawns.enemies.some((q) => q.id === e.id)).map((e) => e.id).sort()).toEqual(NINJAS);
      expect((on.paths ?? []).filter((p) => mine.path(p.id)).map((p) => p.id).sort()).toEqual(['far-bank-end-1', 'far-bank-end-2', 'far-bank-end-3', 'far-bank-trail']);

      // THE COMPARISON SEES one thing of the old level gone, moved or changed, and a field nobody knows
      const spoil = (f: (l: Level) => void) => {
        const l = structuredClone(on);
        f(l);
        return left(l).join(' | ');
      };
      const old = <Q extends { id: number }>(list: readonly Q[], r: readonly [number, number]) => list.findIndex((q) => q.id < r[0]);
      expect(spoil(() => {})).toBe('');
      expect(spoil((l) => void (l.decor[old(l.decor, own.decor)].pos.x += 1e-9))).toMatch(/^decor \+0 -0 ~1 #\S+: pos$/);
      expect(spoil((l) => void (l.solids[old(l.solids, own.solids)].slideTop = !l.solids[old(l.solids, own.solids)].slideTop))).toMatch(/^solids \+0 -0 ~1 #\S+: slideTop$/);
      expect(spoil((l) => void l.zones.splice(old(l.zones, own.zones), 1))).toBe('zones +0 -1 ~0');
      expect(spoil((l) => void (l.spawns.enemies[0].yaw = 9))).toMatch(/^spawns\.enemies \+0 -0 ~1 #\S+: yaw$/);
      // (main's level has path ids that stand twice, the bridges' and the village road's: any difference in the paths names them too)
      expect(spoil((l) => void l.paths!.shift())).toMatch(/^paths \+0 -1 [^|]*$/);
      expect(spoil((l) => void (l.terrain.heights[1234] += 1e-3))).toBe('terrain.heights +0 -0 ~0 (the value)');
      expect(spoil((l) => void ((l as unknown as Record<string, unknown>).new = 1))).toBe('new +0 -0 ~0 (the value)');
    });
});
