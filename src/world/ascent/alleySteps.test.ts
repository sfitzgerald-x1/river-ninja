// THE SHRINE ALLEY's MOUTH STEPS, SEEN (Sol's #455 review): no standing place on or at the edges of either step that BOTH
// archers (124 on the west wall's south end, 125 at its main post on the east wall's north end) leave alone. The real archers
// (the archer coder's harness: the player stands still, both are alerted, 12 s), every standing point on each step's top
// (0.3 m grid, 0.15 m from its edges; a point where no body fits — under or against a wall — is no standing point).
// THE ONE NAMED EXCEPTION: the strip of the WEST step against its wall's south end, directly under archer 124 — that archer's
// own foot, below its down-cone, the rest the player earns at the foot of its way up (the lead's archer rule 1); on main the
// wall post and the stair head beside it were unseen by both as well. It is pinned by place: within 1.6 m south of the west
// wall's end and within 1 m (x) of archer 124. NOT A REFUGE (the lead's ruling, measured with the archer harness: the three
// bandits and both archers alerted, a real player standing still 30 s, both layouts, seed 1): on the strip (−40.75, 16.60,
// −92.6), 2.6 m over the alley floor, the first hit comes at 9.4 s and 5 land in 30 s, all the floor squad's thrown
// shurikens (no blade reaches up, no bandit gets onto the step, no archer draws); on main's blind foot, the alley floor under
// 124 (−39.1, 14.0, −91.0), the first comes at 0.87 s and 17 land in 30 s (13 slashes, 4 shurikens). Slower pressure, never
// none: the foot of the way up, from which the next move is the climb. Sol's repro spot (x −34.45, z −90.7, y 16.60: the east step's old outer
// part, beside the wall's outside) is no standing place at all now.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { arena } from '../../mechanics/archer/testkit';
import { longForm } from '../journey/mode';
import { buildAscent } from './build';
import { buildJourney } from './journey';
import { ASCENT } from './layout';

const T = { timeout: 3_600_000 };
const SEEDS = longForm() ? [1, 2, 3] : [1];

function unshot(L: Level) {
  const ph = new PhysicsWorld(L);
  const sp = L.spawns.enemies.filter((e) => e.id === 124 || e.id === 125);
  const steps = L.solids.filter((q) => q.tag === 'alley-step');
  const out: { x: number; z: number; step: number; west: boolean }[] = [];
  let n = 0;
  for (const st of steps) {
    const B = st.box;
    const west = (B.min.x + B.max.x) / 2 < -38;
    for (let x = B.min.x + 0.15; x <= B.max.x - 0.15 + 1e-9; x += 0.3)
      for (let z = B.min.z + 0.15; z <= B.max.z - 0.15 + 1e-9; z += 0.3) {
        const g = ph.groundHeight(x, z, B.max.y + 0.5);
        if (!g || g.solid !== st) continue;
        if (L.solids.some((q) => q !== st && x > q.box.min.x - 0.36 && x < q.box.max.x + 0.36 && z > q.box.min.z - 0.36 && z < q.box.max.z + 0.36 && q.box.min.y < B.max.y + 1.7 && q.box.max.y > B.max.y + 0.05)) continue;
        n++;
        const a = arena(sp, { x, y: B.max.y, z }, { level: L, player: 'stub' });
        a.run(0.1);
        a.alertAll();
        let fired = false;
        a.run(12, undefined, () => (fired = a.releases().length > 0));
        if (!fired) out.push({ x, z, step: st.id, west });
      }
  }
  return { n, out, steps, a124: sp.find((e) => e.id === 124)! };
}

describe("the shrine alley's mouth steps: every standing point draws a shot from 124 or 125 (but 124's own foot)", () => {
  for (const lay of ['today', 'journey'] as const)
    for (const seed of SEEDS)
      it(`${lay}, seed ${seed}`, T, () => {
        const L = lay === 'today' ? buildAscent(seed) : buildJourney(seed);
        const lane = (lay === 'today' ? ASCENT : null)?.closeQuarters.find((c) => c.name === 'the shrine alley')?.lane;
        const z0 = lane?.z0 ?? -92; // (the walls' south ends; the same on both layouts)
        const { n, out, steps, a124 } = unshot(L);
        expect(steps).toHaveLength(2);
        // nothing of either step stands beyond its wall's outer face (Sol's fix)
        const ph = new PhysicsWorld(L);
        expect(ph.groundHeight(-34.45, -90.7, 17.1).y).toBeLessThan(15); // (Sol's spot: the terrain, ≈ 14.2, as on main)
        const named = (p: { x: number; z: number; west: boolean }) => p.west && p.z > z0 - 1.6 && p.z < z0 && Math.abs(p.x - a124.pos.x) < 1;
        console.log(`ALLEY STEPS ${lay} ${seed}: ${n} standing points; unshot ${out.length}: ${out.map((p) => `(${p.x.toFixed(2)}, ${p.z.toFixed(2)})${named(p) ? " [124's foot]" : ''}`).join(' ')}`);
        expect(n).toBeGreaterThan(0);
        expect(out.filter((p) => !p.west)).toEqual([]); // the east step: every point shot
        expect(out.filter((p) => !named(p))).toEqual([]); // the west step: only 124's own foot
      });
});
