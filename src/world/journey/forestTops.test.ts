// NO HIGH TOP IN THE HUNT (the lead's level rule, 2026-12-21: a white assassin reaches feet up to 2.0 m above the ground it
// arrives on; a player on a higher top inside the bounds is a standoff). Inside the hunt's bounds, on the 12 seeds:
//  - every SOLID inside or overlapping the bounds: its top is ANSWERED — some walkable ground (within the walk slope) within
//    1.5 m of its footprint lies no more than 2.0 m below it (a hunter arrives there and strikes) — or its top is NOT
//    STANDABLE: narrower than a body (0.6 m), covered (another solid on it within 1.8 m), or ≥ 6.8 m sheer over the highest
//    such ground (out of the real player's reach: the stand fixture, `rn/movement-maze-fixtures`);
//  - every walkable TERRAIN cell of the floor (1 m): some other walkable cell within 1.5 m lies no more than 2.0 m below it,
//    or it stands ≥ 6.8 m sheer over every walkable cell within 3 m.
// THE RULE IN THE LEAD's WORDS (ruled 2026-12-21): "some ground a hunter can arrive on within 1.5 m lies no more than 2.0 m
// below the top" — the hunter arrives beside him and reaches up, or arrives on the top itself when it has room. So the run
// gap's face tops, flush with its rim, are legal; a player on the channel's floor is answered in the channel.
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../ascent/journey';
import { highTops } from './forestTops.testkit';

const T = { timeout: 1_800_000 };

describe('the hunt: no standable place more than 2.0 m above ground a hunter arrives on (the lead\'s rule), the 12 seeds', () => {
  for (let seed = 1; seed <= 12; seed++)
    it(`seed ${seed}`, T, () => {
      const L = buildJourney(seed);
      const r = highTops(L);
      const by = (v: string) => r.solids.filter((q) => q.verdict === v).length;
      const tags = new Map<string, { n: number; max: number }>();
      for (const q of r.solids) {
        const k = `${q.s.tag ?? q.s.material}: ${q.verdict}`;
        const t = tags.get(k) ?? { n: 0, max: -Infinity };
        tags.set(k, { n: t.n + 1, max: Math.max(t.max, q.over) });
      }
      console.log(
        `TOPS seed ${seed}: ${r.solids.length} solids in the bounds — answered ${by('answered')}, narrow ${by('not standable (narrow)')}, covered ${by('not standable (covered)')}, sheer ${by('not standable (sheer)')}, HIGH ${by('HIGH')}; ${r.cells} walkable cells; ` +
          `[${[...tags].map(([k, v]) => `${k} ×${v.n} (≤ ${v.max.toFixed(2)} m)`).join('; ')}]${r.bad.length ? '\n  ' + r.bad.slice(0, 12).join('\n  ') : ''}`,
      );
      expect(r.bad).toEqual([]);
    });
});
