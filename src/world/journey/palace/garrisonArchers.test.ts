// THE PALACE'S ARCHERS (the Lead's ruling): the Arrow Walk's two (3012, 3013) shoot at a player in the lane; the garden's one (3014)
// is held by the no-draw rule over his own court's whole ground, and answers a hit as any archer does. The real archer code on the
// built level, seed 1.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { arena } from '../../../mechanics/archer/testkit';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { ARCHER } from '../../../mechanics/shared/tuning';
import { buildJourney } from '../../ascent/journey';
import { placeGarrison } from './garrison';
import { fortGraph, palaceLift } from './graph';

const T = { timeout: 1_800_000 };

describe("the palace's archers (seed 1)", () => {
  let L: Level, ph: PhysicsWorld;
  beforeAll(() => { L = buildJourney(1); placeGarrison(L); ph = new PhysicsWorld(L); }, T.timeout);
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

  it("3014 never draws first: every place on the garden's floor and the drawbridge is in his no-draw ground, and alerted he holds his fire; a hit is answered", T, () => {
    const g = fortGraph(L), K5 = g.spaces.find((s) => s.id === 'K5')!.box, bridge = g.links.find((l) => l.a === 'K5' && (l.b === 'HALL' || l.b === 'STAIRHALL'))!.at;
    const s = at(3014, 0, 862, 68.6), a = s.w.archers[0], c = s.w.ctx(), open: string[] = [];
    let cells = 0;
    for (const b of [K5, bridge]) for (let x = b.min.x; x <= b.max.x; x += 1) for (let z = b.min.z; z <= b.max.z; z += 1) {
      cells++;
      if (!a.inNoDrawZone(c, { x, y: ph.groundHeight(x, z, 71 + palaceLift(L)).y, z })) open.push(`(${x}, ${z})`);
    }
    expect(cells).toBeGreaterThan(3000);
    expect(open).toEqual([]);
    for (const [x, z] of [[-20, 862], [-10, 857], [0, 857], [10, 862], [-7, 866], [-26, 856]]) {
      const q = at(3014, x, z, 69.6);
      q.w.alertAll();
      q.w.run(6);
      expect(q.draws().length, `at (${x}, ${z})`).toBe(0);
    }
    // (his answer to a hit, as today)
    const h = at(3014, 0, 857, 68.6);
    h.w.alertAll();
    h.w.run(1);
    expect(h.draws().length).toBe(0);
    const v = h.w.archers[0];
    deliverHit(h.w.ctx(), v, makeHit(h.w.player, v, { kind: 'shuriken', damage: 1, knockback: 0, poiseDamage: 0 }));
    h.w.run(5, undefined, () => h.draws().length > 0);
    expect(h.draws().length, 'answers a hit').toBeGreaterThan(0);
  });
});
