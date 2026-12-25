// THE OLDER PLANTING INSIDE THE SUMMER WOOD (summerWoodLight.ts): it changes what is drawn there and nothing a body can touch.
import { afterEach, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { farWoodAt, woodAt } from './summerWood';
import { SUMMER_WOOD_LIGHT } from './summerWoodLight';

afterEach(() => { SUMMER_WOOD_LIGHT.on = true; });
const make = (seed: number, on: boolean): Level => {
  SUMMER_WOOD_LIGHT.on = on;
  return buildJourney(seed);
};

it.each([1, 8])('seed %i: old maples only change their tag, old plants go only under new ones, all else is the same', (seed) => {
  const [was, now] = [make(seed, false), make(seed, true)];
  // every record but the decor, the solids first: ids, boxes, tags and order
  const { decor: before, ...rest } = was;
  const { decor: after, ...same } = now;
  expect(JSON.stringify(same.solids) === JSON.stringify(rest.solids), 'solids').toBe(true);
  expect(JSON.stringify(same.zones) === JSON.stringify(rest.zones), 'zones').toBe(true);
  expect(JSON.stringify(same) === JSON.stringify(rest), 'everything but the decor').toBe(true);

  const left = new Map(after.map((d) => [d.id, d]));
  const gone = before.filter((d) => !left.has(d.id));
  const changed = before.filter((d) => left.has(d.id) && JSON.stringify(d) !== JSON.stringify(left.get(d.id)));
  console.log(`SUMMER WOOD LIGHT seed ${seed}: ${changed.length} old maples with the light crown, ${gone.length} old plants gone, of ${before.length} decor`);
  expect(after.map((d) => d.id), 'nothing added, nothing out of its order').toEqual(before.filter((d) => left.has(d.id)).map((d) => d.id));
  expect(changed.length).toBeGreaterThan(0);
  expect(gone.length).toBeGreaterThan(0);

  const inWood = (d: Level['decor'][number]) => woodAt(d.pos.x, d.pos.z) || farWoodAt(d.pos.x, d.pos.z);
  expect([...changed, ...gone].filter((d) => !inWood(d)).map((d) => d.id), 'outside the wood').toEqual([]);
  for (const d of changed) {
    expect([d.kind, d.tag]).toEqual(['maple', 'summer']);
    expect(left.get(d.id)).toEqual({ ...d, tag: 'summer summer-wood' });
  }
  expect(gone.filter((d) => d.kind !== 'grass' || !['fern', 'shrub', undefined].includes(d.tag)).map((d) => `${d.id} ${d.kind} ${d.tag}`)).toEqual([]);
  // no bare ground: something low still grows within reach of every place that lost a plant
  const low = after.filter((d) => d.kind === 'grass' && inWood(d)).map((d) => d.pos);
  expect(gone.filter(({ pos: p }) => !low.some((q) => Math.hypot(q.x - p.x, q.z - p.z) <= SUMMER_WOOD_LIGHT.under)).map((d) => d.id), 'bare places').toEqual([]);
}, 600_000);
