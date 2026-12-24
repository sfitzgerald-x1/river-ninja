// @ts-nocheck
// PROOF ONLY, never to be merged. See zzBridgePairs.ts.
import { expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { BENCH_OF, fortBenchLevel } from './fortBench';
import { pairs, side } from './zzBridgePairs';
BENCH_OF.build = () => buildJourney(1);
it('the two levels: the same built twice, and what differs within 40 m of his court', () => {
  const lv = (on) => side(on, () => fortBenchLevel()), text = (l) => JSON.stringify([l.solids, l.zones, l.spawns, l.terrain.originX, l.terrain.originZ]);
  const a = lv(false), b = lv(true); const again = side(false, () => { BENCH_OF.key = 'today again'; return fortBenchLevel(); });
  expect(text(again)).toBe(text(a));
  const near = (s) => s.box.max.x > -40 && s.box.min.x < 40 && s.box.max.z > -40 && s.box.min.z < 40, map = (l) => new Map(l.solids.filter(near).map((s) => [s.id, JSON.stringify(s)])), A = map(a), Z = map(b);
  const ids = [...new Set([...A.keys(), ...Z.keys()])].filter((id) => A.get(id) !== Z.get(id));
  for (const id of ids) console.log(`[pair] PIECE ${id}: today ${A.get(id) ?? '-'} | new ${Z.get(id) ?? '-'}`);
  expect(JSON.stringify([a.spawns, a.zones])).toBe(JSON.stringify([b.spawns, b.zones]));
  expect(ids.length).toBeGreaterThan(0);
}, 0);
it('half B of the 160 on the journey\'s fort, his seal shut, without and with the new bridges', () => { const r = pairs('journey', 'fort', [['decent', 120, 61], ['skilled', 40, 21]], true); expect(r.over.filter((q) => q.includes('errors')), 'fights that broke off (the bars are for both halves together, from the lines)').toEqual([]); }, 0);
