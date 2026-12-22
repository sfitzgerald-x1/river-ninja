// THE REACH-TABLE PINS' RE-PIN MODE (the lead: "commit the small script or test mode that produces them so the next re-pin is one
// command"). Skipped unless REACH_REPIN=1. Builds every level of the pin table — both layouts, seeds 1–3 — each in its OWN FRESH
// MODULE STATE (`vi.resetModules` + dynamic imports, nothing built before it), and prints `reachTable.test`'s two tables:
//   - the closure with the parent's body heights (`CLOSURE_OPTS.crouch = false`, Phase off): what must equal PARENT;
//   - the closure with the crouched body (the default, Phase off): CROUCH_PINS.
//     REACH_REPIN=1 npx vitest run src/world/ascent/reachPins.repin.test.ts --maxWorkers=1
// PARENT itself is the PARENT's closure (main ce2f6b65, before the reach table) on the parent's fresh builds: on a ce2f6b65
// checkout with `reachPins.testkit.ts` copied in, one level per process (`buildAscent(seed)` / `buildJourney(seed)` →
// `reachedPins`). Order no longer matters on this tree (the terrain coder's pool fix): a fresh build equals an in-order one.
import { it, vi } from 'vitest';

const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

it.runIf(env.REACH_REPIN === '1')('re-pin: the reach table\'s reached sets from fresh builds', { timeout: 3_600_000 }, async () => {
  type Pins = Record<number, Record<number, string>>;
  const off: { today: Pins; journey: Pins } = { today: {}, journey: {} };
  const on: { today: Pins; journey: Pins } = { today: {}, journey: {} };
  for (const layout of ['today', 'journey'] as const)
    for (const seed of [1, 2, 3]) {
      vi.resetModules();
      const { buildAscent } = await import('./build');
      const { buildJourney } = await import('./journey');
      const { CLOSURE_OPTS } = await import('./closure');
      const { reachedPins } = await import('./reachPins.testkit');
      const L = layout === 'today' ? buildAscent(seed) : buildJourney(seed);
      CLOSURE_OPTS.phase = 'never';
      CLOSURE_OPTS.crouch = false;
      off[layout][seed] = reachedPins(L);
      CLOSURE_OPTS.crouch = true;
      on[layout][seed] = reachedPins(L);
    }
  console.log('REPIN parent-body ' + JSON.stringify(off));
  console.log('REPIN crouch ' + JSON.stringify(on));
});
