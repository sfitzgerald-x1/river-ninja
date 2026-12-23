// PROBE ONLY, owed to the Summer maze: do all three seals hold on seed 8? The whole-map order check in the state and with the powers he has at each stage
// (corrected jump limits; over a slide-off top he carries what he has flown). Prints the whole way where one does not hold.
import { expect, it } from 'vitest';
import { ascentOrder } from './validate';
import { buildJourney } from './journey';
it('the three seals on seed 8', { timeout: 3_600_000 }, () => {
  const o = ascentOrder(buildJourney(8));
  for (const s of o.stages) {
    console.log(`SEED8 ${s.from} → seal ${s.past} (${s.state}; ${s.kit.join(' and ') || 'no power'}): ${s.surfaces} places, ${s.reached ? 'REACHED PAST IT' : 'HOLDS'}, ${s.seconds.toFixed(0)} s`);
    if (s.reached) console.log(`SEED8   the way, over the line at stop ${s.crosses}: ${s.route.map((p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})${p.on ? ` ${p.on}` : ''}`).join(' → ')}`);
  }
  for (const p of o.problems) console.log(`SEED8 problem: ${p.slice(0, 400)}`);
  expect(o.stages.map((s) => s.past)).toEqual([1, 2, 3]);
  for (const s of o.stages) expect(s.surfaces).toBeGreaterThan(1000);
});
