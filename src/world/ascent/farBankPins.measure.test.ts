// MEASURE ONLY (FBP=1): the journey's reach pins, seeds 1-3, standing and crouched, Phase off (as reachTable.test.ts builds them).
import { it } from 'vitest';
import { CLOSURE_OPTS } from './closure';
import { buildJourney } from './journey';
import { reachedPins } from './reachPins.testkit';
const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
it.runIf(ENV.FBP === '1')('pins', () => {
  const was = { ...CLOSURE_OPTS };
  CLOSURE_OPTS.phase = 'never';
  try {
    for (const seed of [1, 2, 3]) for (const crouch of [false, true]) { CLOSURE_OPTS.crouch = crouch; console.log(`PIN seed ${seed} ${crouch ? 'crouched' : 'standing'} ${JSON.stringify(reachedPins(buildJourney(seed)))}`); }
  } finally { Object.assign(CLOSURE_OPTS, was); }
}, 1_800_000);
it.runIf(ENV.FBCOUNT === '1')('counts', () => {
  for (const seed of [1, 2, 3]) { const L = buildJourney(seed); const by = (tag: string) => L.decor.filter((d) => d.tag === tag).length; console.log(`COUNT seed ${seed}: scenery ${L.decor.length}, solids ${L.solids.length}, trunks ${L.solids.filter((s) => s.tag === 'trunk').length}, zones ${L.zones.length} (far bank ${L.zones.filter((z) => z.tag === 'far-bank').length}, camp ${L.zones.filter((z) => z.tag === 'camp woods').length}), canes ${L.decor.filter((d) => d.kind === 'bamboo').length}, gates-wood trees ${by('gates-wood')}`); }
}, 1_800_000);
