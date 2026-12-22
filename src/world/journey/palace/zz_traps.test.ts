// @ts-nocheck
import { it } from 'vitest';
import { buildJourney } from '../../ascent/journey';
import { trapPlaces, trapSweep, walkEdges } from '../../trapSweep.testkit';
import { fortGraph } from './graph';
it('palace', { timeout: 7_200_000 }, () => {
  const L = buildJourney(1), g = fortGraph(L), t0 = Date.now(), { places, edges } = walkEdges(L, { x0: -70, z0: 744, x1: 116, z1: 966 });
  const spaceOf = (p) => g.spaces.filter((s) => (s.parts ?? [s.box]).some((b) => p.x > b.min.x - 1.5 && p.x < b.max.x + 1.5 && p.z > b.min.z - 1.5 && p.z < b.max.z + 1.5 && p.y > b.min.y - 4 && p.y < b.max.y + 0.5)).map((s) => s.id).join('/') || 'no space';
  console.log(`ZT palace, seed 1: ${places.length} places, ${edges.length} edges (${((Date.now() - t0) / 1000).toFixed(0)} s to list them)`);
  const t1 = Date.now(), r = trapSweep(L, edges, (n) => { if (n && n % 5000 === 0) console.log(`ZT ${n} edges, ${((Date.now() - t1) / 1000).toFixed(0)} s`); });
  const at = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
  const P = trapPlaces(r.traps);
  console.log(`ZT ${r.tries} edges walked in ${((Date.now() - t1) / 1000).toFixed(0)} s: ${r.traps.length} held, at ${P.length} places`);
  for (const q of P) console.log(`ZT ${q.n} × x ${q.x.map((v) => v.toFixed(1)).join('…')}, z ${q.z.map((v) => v.toFixed(1)).join('…')}, y ${q.y.map((v) => v.toFixed(1)).join('…')} [walked from ${spaceOf(q.first.from)}, held in ${spaceOf(q.at)}] ${q.first.how}, ${q.first.mode}; e.g. from ${at(q.first.from)} towards ${q.first.dir * 45}° to ${at(q.first.at)}; beside ${L.solids.filter((s) => s.box.min.x < q.at.x + 0.6 && s.box.max.x > q.at.x - 0.6 && s.box.min.z < q.at.z + 0.6 && s.box.max.z > q.at.z - 0.6 && s.box.max.y > q.at.y - 0.3 && s.box.min.y < q.at.y + 1.8).slice(0, 4).map((s) => `#${s.id} ${s.tag}`).join(', ') || 'ground only'}`);
});
