// THE PALACE'S ARCHERS (the Lead's ruling): the Arrow Walk's two (3012, 3013) shoot at a player in the lane. The real archer code on the
// built level, seed 1.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { arena } from '../../../mechanics/archer/testkit';
import { ARCHER } from '../../../mechanics/shared/tuning';
import { buildJourney } from '../../ascent/journey';
import { palaceLift } from './graph';

const T = { timeout: 1_800_000 };

let L: Level, ph: PhysicsWorld;
beforeAll(() => { L = buildJourney(1); ph = new PhysicsWorld(L); }, T.timeout);

describe("the palace's archers (seed 1)", () => {
  /** `from`: a height as the palace is built, before the valley's lift */
  const at = (id: number, x: number, z: number, from: number) => {
    const w = arena([structuredClone(L.spawns.enemies.find((e) => e.id === id)!)], { x, y: ph.groundHeight(x, z, from + palaceLift(L)).y, z }, { level: L });
    return { w, draws: () => w.events('enemyTelegraph', (p) => p.enemyId === id && p.kind === 'shoot') };
  };

  it('3012 and 3013 draw on a player in the Arrow Walk, with the full warning: at least 16 and 12 of 20 places down its length', T, () => {
    const lane = [-36, -30, -26, -22, -18, -14, -10, -6, -2, 2, 6, 10, 14, 18, 22, 26, 30, 33, 36, 38];
    for (const [id, least] of [[3012, 16], [3013, 12]]) {
      let drew = 0;
      for (const x of lane) {
        const s = at(id, x, 825.8, 68.6);
        s.w.alertAll();
        s.w.run(10, undefined, () => s.draws().length > 0);
        if (!s.draws().length) continue;
        drew++;
        expect(s.draws()[0].p.duration).toBe(ARCHER.drawTelegraph);
      }
      console.log(`PALACE ARCHERS: ${id} draws at ${drew} of ${lane.length} places in the lane`);
      expect.soft(drew, `${id}`).toBeGreaterThanOrEqual(least); // (soft: both are judged, neither hides behind the other)
    }
  });
});

// (3014 and his ring, W4, were replaced by the Garden of the Four Seasons: its archers are in `gardenGroups.test.ts`, its walls in `templeCourt.test.ts`)
