// THE WOODS BEHIND THE BANDIT CAMP AND THE REACH TABLE (the Captain, on #502): every place he can reach round fort 1 with the woods
// is one he could reach without them. What is lost is the footing a trunk stands on, nothing is cut off behind, nothing is gained.
import { describe, expect, it } from 'vitest';
import { CLOSURE_OPTS } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { reachedPins } from '../ascent/reachPins.testkit';
import { CAMPFIRE_GROUND_ON } from '../campfireGround';
import { CAMPFIRE_ON } from './campfire';
import { CAMP_WOODS_ON } from './campWoods';
import { lateOwn, within } from './latePieces.testkit';
import { TRUNK_TAKES, woodReach } from './woodReach.testkit';

describe('the woods behind the bandit camp only take places away, each at a trunk', () => {
  it.each([1, 2, 3])('seed %i', { timeout: 900_000 }, (seed) => {
    // (judged without the campfire's clearing, which plants a wood of its own in this one's place)
    const was = { ...CLOSURE_OPTS }, fire = [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on];
    try {
      CAMPFIRE_ON.on = CAMPFIRE_GROUND_ON.on = false;
      CAMP_WOODS_ON.on = false;
      const off = buildJourney(seed);
      CAMP_WOODS_ON.on = true;
      const on = buildJourney(seed);
      const ids = lateOwn(on, (q) => q.decor.some((d) => d.tag === 'camp-woods'), 'camp woods').solids;
      const trunks = on.solids.filter((q) => within(q, ids));
      expect(trunks.length).toBeGreaterThan(30);
      expect(trunks.every((t) => t.tag === 'trunk')).toBe(true);
      CLOSURE_OPTS.phase = 'never';
      const both = [false, true].map((crouch) => {
        CLOSURE_OPTS.crouch = crouch;
        const w = woodReach(off, on, 1, trunks);
        const few = w.lost.reduce((p, q) => (q.beside < p.beside ? q : p));
        console.log(`CAMP WOODS REACH seed ${seed} ${crouch ? 'crouched' : 'standing'}: ${w.off} -> ${w.on} places, ${w.lost.length} lost (farthest from a trunk ${Math.max(...w.lost.map((p) => p.trunk)).toFixed(2)} m; cut off ${w.lost.filter((p) => !p.blocked).length}; the loneliest keeps ${few.beside} of its ${few.before} neighbours), ${w.gained.length} gained | pins ${JSON.stringify(reachedPins(on))}`);
        return w;
      });
      for (const w of both) {
        expect(w.gained).toEqual([]);
        expect(w.lost.length).toBeGreaterThan(0);
        for (const p of w.lost) {
          expect(p.blocked, `(${p.x}, ${p.y.toFixed(1)}, ${p.z}) still stands but is not reached`).toBe(true);
          expect(p.trunk, `(${p.x}, ${p.z}) to the nearest trunk's side`).toBeLessThan(TRUNK_TAKES);
        }
      }
    } finally {
      Object.assign(CLOSURE_OPTS, was);
      CAMP_WOODS_ON.on = true;
      [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on] = fire;
    }
  });
});
