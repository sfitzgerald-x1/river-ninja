// THE SHRINE ALLEY's MOUTH STEPS ARE NO REST (the lead's bar on #455, after Sol's final read): with the alley's REAL roster —
// bandits 121–123 and archers 124–125 made from the level's own spawns by the GAME's factories (`alleyRoster.testkit`: the
// archer harness made blade ninjas of the bandits, and their numbers said a strip under 124 was pressed when the real
// bandits never touched it) — the group alerted, the real Player standing still OR crouched at EVERY standable point of both
// steps is damaged within 6 s. The steps stand 1.0 m over the alley floor (`ALLEY_STEP.top`), inside a real bandit's blade
// (measured: a player's feet up to 1.4 m over its floor are slashed, from 1.6 m never), so the floor squad reaches him on
// every point of them, and the archers on the east one too. Each step reaches 0.9 m in over the treads' outer edge
// (`ALLEY_STEP.inward`): from the stairs a player hops NORTH onto it and the wall's own south end stops him on it. Nothing of either step stands beyond its wall's outer face (Sol's
// spot x −34.45, z −90.7 is the terrain, ≈ 14.2, as on main).
import { describe, expect, it } from 'vitest';
import { CROUCH_HEIGHT, type Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { longForm } from '../journey/mode';
import { exposure } from './alleyRoster.testkit';
import { buildAscent } from './build';
import { buildJourney } from './journey';
import { structureProblems } from './validate';

const T = { timeout: 6 * 3_600_000 };
const SEEDS = longForm() ? [1, 2, 3, 4] : [1];
const GRID = longForm() ? 0.1 : 0.3;
const BAR = 6; // s

describe("the shrine alley's mouth steps: every standable point is damaged within 6 s, standing or crouched (the real roster)", () => {
  for (const lay of ['today', 'journey'] as const)
    for (const seed of SEEDS)
      it(`${lay}, seed ${seed}`, T, () => {
        const L: Level = lay === 'today' ? buildAscent(seed) : buildJourney(seed);
        const ph = new PhysicsWorld(L);
        const steps = L.solids.filter((q) => q.tag === 'alley-step');
        expect(steps).toHaveLength(2);
        expect(ph.groundHeight(-34.45, -90.7, 17.1).y).toBeLessThan(15); // (Sol's spot: no step out there)
        const rests: string[] = [];
        let n = 0, slowest = 0;
        for (const st of steps) {
          const B = st.box;
          for (const crouch of [false, true]) {
            const h = crouch ? CROUCH_HEIGHT : 1.7;
            for (let x = B.min.x + 0.05; x <= B.max.x - 0.05 + 1e-9; x += GRID)
              for (let z = B.min.z + 0.05; z <= B.max.z - 0.05 + 1e-9; z += GRID) {
                const g = ph.groundHeight(x, z, B.max.y + 0.5);
                if (!g || g.solid !== st) continue;
                if (!ph.isFree(box3(x - 0.36, B.max.y + 0.05, z - 0.36, x + 0.36, B.max.y + h, z + 0.36))) continue; // (no body fits)
                n++;
                const e = exposure(L, { x, y: B.max.y, z }, { crouch, seconds: BAR, stopAtFirst: true });
                if (e.first === null) rests.push(`#${st.id} (${x.toFixed(2)}, ${z.toFixed(2)})${crouch ? ' crouched' : ''}`);
                else slowest = Math.max(slowest, e.first);
              }
          }
        }
        console.log(`ALLEY STEPS ${lay} ${seed}: ${n} standing / crouched points; slowest first damage ${slowest.toFixed(2)} s; rests ${rests.length}${rests.length ? ': ' + rests.slice(0, 8).join(' ') : ''}`);
        expect(n).toBeGreaterThan(0);
        expect(rests).toEqual([]);
      });
});

// THE FREE-END RULE's EXCEPTION IS THE ALLEY STEP's OWN (the lead's condition): a wall's end resting on an `alley-step` at any
// height is terminated; the SAME BOX under another tag is not — the rule still reports both walls' free ends
describe("the free-end rule: only the alley's own step pieces terminate the walls' ends at a low height", () => {
  for (const lay of ['today', 'journey'] as const)
    it(lay, T, () => {
      const L: Level = lay === 'today' ? buildAscent(1) : buildJourney(1);
      const ends = (lv: Level) => structureProblems(lv, new PhysicsWorld(lv)).problems.filter((p) => p.includes('a free end'));
      const base = ends(L);
      expect(base).toEqual([]);
      const lv: Level = structuredClone(L);
      for (const q of lv.solids) if (q.tag === 'alley-step') q.tag = 'platform';
      const without = ends(lv);
      console.log(`FREE END ${lay}: with the steps' kind ${base.length}; the same boxes as 'platform' ${without.length}: ${without.join(' | ')}`);
      expect(without).toHaveLength(2);
    });
});
