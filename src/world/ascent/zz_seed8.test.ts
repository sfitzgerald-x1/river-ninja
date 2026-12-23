// PROBE ONLY, owed to the Summer maze: do all three seals hold on seed 8? The whole-map order check in the state and with the powers he has at each stage
// (corrected jump limits; over a slide-off top he carries what he has flown). Prints the whole way where one does not hold.
import { expect, it } from 'vitest';
import { CLOSURE_OPTS } from './closure';
import { ascentOrder } from './validate';
import { buildJourney } from './journey';
for (const seed of [100, 8]) for (const slideTops of ['touch', 'stand'] as const) it(`the three seals on seed ${seed}, slide-off tops ${slideTops}`, { timeout: 3_600_000 }, () => {
  const was = CLOSURE_OPTS.slideTops;
  CLOSURE_OPTS.slideTops = slideTops;
  let o: ReturnType<typeof ascentOrder>;
  try { o = ascentOrder(buildJourney(seed)); } finally { CLOSURE_OPTS.slideTops = was; }
  for (const s of o.stages) {
    console.log(`SEED${seed} ${slideTops} ${s.from} → seal ${s.past} (${s.state}; ${s.kit.join(' and ') || 'no power'}): ${s.surfaces} places, ${s.reached ? 'REACHED PAST IT' : 'HOLDS'}, ${s.seconds.toFixed(0)} s`);
    if (s.reached) console.log(`SEED${seed} ${slideTops}   the way, over the line at stop ${s.crosses}: ${s.route.map((p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})${p.on ? ` ${p.on}` : ''}`).join(' → ')}`);
  }
  for (const p of o.problems) console.log(`SEED${seed} ${slideTops} problem: ${p.slice(0, 400)}`);
  expect(o.stages.map((s) => s.past)).toEqual([1, 2, 3]);
  for (const s of o.stages) expect(s.surfaces).toBeGreaterThan(1000);
});
