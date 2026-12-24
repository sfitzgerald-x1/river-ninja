// THE WOODS ROUND THE EMPRESS's CASTLE AND THE REACH TABLE (as campWoods.reach.test.ts): every place he can reach round fort 2 with the woods
// is one he could reach without them. What is lost is the footing a trunk stands on, nothing is cut off behind, nothing is gained.
import { describe, expect, it } from 'vitest';
import { CLOSURE_OPTS } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { reachedPins } from '../ascent/reachPins.testkit';
import { EMPRESS_WOODS_ON, EMPRESS_WOODS_TAG } from './empressWoods';
import { lateOwn, within } from './latePieces.testkit';
import { TRUNK_TAKES, woodReach } from './woodReach.testkit';

describe("the woods round the Empress's castle only take places away, each at a trunk", () => {
  it.each([1, 2, 3])('seed %i', { timeout: 900_000 }, (seed) => {
    const was = { ...CLOSURE_OPTS };
    try {
      EMPRESS_WOODS_ON.on = false;
      const off = buildJourney(seed);
      EMPRESS_WOODS_ON.on = true;
      const on = buildJourney(seed);
      const ids = lateOwn(on, (q) => q.decor.some((d) => d.tag === EMPRESS_WOODS_TAG) && !q.checks.den, 'empress woods').solids;
      const trunks = on.solids.filter((q) => within(q, ids));
      expect(trunks.length).toBeGreaterThan(30);
      expect(trunks.every((t) => t.tag === 'trunk')).toBe(true);
      CLOSURE_OPTS.phase = 'never';
      const both = [false, true].map((crouch) => {
        CLOSURE_OPTS.crouch = crouch;
        const w = woodReach(off, on, 2, trunks);
        const few = w.lost.reduce((p, q) => (q.beside < p.beside ? q : p));
        console.log(`EMPRESS WOODS REACH seed ${seed} ${crouch ? 'crouched' : 'standing'}: ${w.off} -> ${w.on} places, ${w.lost.length} lost (farthest from a trunk ${Math.max(...w.lost.map((p) => p.trunk)).toFixed(2)} m; cut off ${w.lost.filter((p) => !p.blocked).length}; the loneliest keeps ${few.beside} of its ${few.before} neighbours), ${w.gained.length} gained | pins ${JSON.stringify(reachedPins(on))}`);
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
      EMPRESS_WOODS_ON.on = true;
    }
  });
});
