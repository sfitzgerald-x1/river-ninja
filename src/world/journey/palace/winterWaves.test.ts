// Winter's crowd on the real level: who comes, at whose fall, and out of places that can be stood on.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Battle, Level } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { gardenProblems } from '../../../mechanics/enemies/battle';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { doorTag } from './gardenDoors';
import { classOfGroups, groupStage, placeGardenGroups, type GardenGroups } from './gardenGroups';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';
import { winterCrowd, type WinterCrowd } from './winterWaves';

const T = 600_000, BLADES = [3080, 3115], WRAITH = 3118;
let L: Level, S: GardenGroups, B: Battle, N: WinterCrowd, ph: PhysicsWorld;
beforeAll(() => {
  const was = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
  try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = was; }
  B = placeGardenGroups(L);
  S = groupStage(L)!;
  N = winterCrowd(L)!;
  // (without winter's leaves: they are out of the way before anybody comes through)
  ph = new PhysicsWorld({ ...L, solids: L.solids.filter((s) => s.tag !== doorTag(4)) });
}, T);
const act = () => B.acts![3];
const tally = (ids: readonly number[]) => ids.reduce<Record<string, number>>((n, id) => { const c = classOfGroups(id) ?? 'nobody'; return { ...n, [c]: (n[c] ?? 0) + 1 }; }, {});
const idsWhen = (want: object) => act().later!.filter((l) => JSON.stringify(l.when) === JSON.stringify(want)).flatMap((l) => l.ids);
const BOTH = { kind: 'allFallen', ids: BLADES }, FIRST = { kind: 'fallenCount', ids: BLADES, count: 1 }, LIFE = { kind: 'healthAt', id: WRAITH, fraction: 0.7 };

describe("winter's crowd", () => {
  it('is there on the garden’s level, each once in the whole battle, each with his class', () => {
    expect(winterCrowd(L)).not.toBeNull();
    expect(winterCrowd({ ...L, solids: [] }), 'the control: no garden').toBeNull();
    const mine = [act().keeper!, ...act().company!, ...act().later!.flatMap((l) => l.ids)];
    expect(new Set(mine).size).toBe(mine.length);
    expect(tally(mine)).toEqual({ wanderer: 2, blade: 12, phantom: 10, wisp: 5 });
    const others = B.acts!.slice(0, 3).flatMap((a) => [a.keeper!, ...a.company!, ...(a.later ?? []).flatMap((l) => l.ids), ...(a.refill?.ids ?? [])]);
    expect(mine.filter((id) => others.includes(id))).toEqual([]);
    expect(L.spawns.enemies.filter((e) => mine.includes(e.id)).map((e) => e.id), 'nobody else has one of these').toEqual([3080]);
  });

  it('the entrance is the two blades’ alone', () => {
    expect(S.entrances[4].map((c) => c.id)).toEqual(BLADES);
    expect([act().keeper, act().company, S.arrivals[4], B.waves![3].ids, act().second, act().refill]).toEqual([3080, [3115], [], [], undefined, undefined]);
  });

  it('the first half: six reds out of the door (two threes, 2 s apart), three down the walls as three of them are down, two whites one after the other, and one restore', () => {
    const [door, door2, white, next, wall] = act().later!;
    expect([door.ids, door.from, door2.ids, door2.from, door2.after, white.ids]).toEqual([[3300, 3301, 3302], ['winter-door'], [3319, 3320, 3321], ['winter-door'], 2, [3103]]);
    for (const l of [door, door2, white]) expect(l.when, 'at once').toMatchObject({ kind: 'engagedOn', id: 3080, anywaySec: 0 });
    expect([next.ids, next.when]).toEqual([[3104], { kind: 'allFallen', ids: [3103] }]);
    expect([wall.ids, wall.from, wall.when]).toEqual([[3303, 3304, 3305], undefined, { kind: 'fallenCount', ids: [3300, 3301, 3302, 3319, 3320, 3321], count: 3 }]);
    expect(S.descents[4].map((d) => d.name)).toEqual(['W1', 'W2']);
    expect(tally(idsWhen(FIRST))).toEqual({ blade: 3, phantom: 1 });
  });

  it('the second half: 3 s after both blades the wraith, five whites and three wisps, three up at a time; two whites and a wisp as it has lost a life', () => {
    const lake = act().later!.filter((l) => JSON.stringify(l.when) === JSON.stringify(BOTH));
    expect(lake.map((l) => l.after)).toEqual(lake.map(() => 3));
    expect([lake[0].ids, lake[0].from], 'the wraith first, by its own rise').toEqual([[WRAITH], undefined]);
    expect(tally(idsWhen(BOTH))).toEqual({ wisp: 4, phantom: 5 });
    expect(tally(idsWhen(LIFE))).toEqual({ phantom: 2, wisp: 1 });
    expect(act().swell!.caps).toEqual([3, 3, 3]);
    expect([...act().swell!.ids!].sort()).toEqual([...idsWhen(BOTH), ...idsWhen(LIFE)].filter((id) => id !== WRAITH).sort());
  });

  it('ends when all are down, the wraith among those who must be; at most sixteen up; and the far lane is the wraith’s alone', () => {
    expect([act().ends, act().mains, act().press, act().caster]).toEqual(['all', [...BLADES, WRAITH], 3, undefined]);
    expect(act().maxAlive).toBeLessThanOrEqual(16);
    const mine = [act().keeper!, ...act().company!, ...act().later!.flatMap((l) => l.ids)];
    expect(mine.filter((id) => B.lanes!.far.includes(id))).toEqual([WRAITH]);
    expect(gardenProblems(B)).toEqual([]);
  });

  it('every hiding place lies on winter’s ground, on firm floor and in nothing, all the way out; each is known and holds its group', () => {
    const bad: string[] = [], on = (p: Vec3) => S.grounds[4].some((g) => p.x >= g.min.x && p.x <= g.max.x && p.z >= g.min.z && p.z <= g.max.z);
    for (const h of N.hides) {
      for (const p of [h.at, h.exit]) if (!on(p)) bad.push(`${h.id}: off the ground at (${p.x}, ${p.z})`);
      for (const side of h.sign === 'door' ? [-1.6, 0, 1.6] : [0]) for (let k = 0; k <= 12; k++) {
        const x = h.at.x + ((h.exit.x - h.at.x) * k) / 12, z = h.at.z + ((h.exit.z - h.at.z) * k) / 12 + side, y = h.at.y + ((h.exit.y - h.at.y) * k) / 12, g = ph.groundHeight(x, z, y + 0.6).y;
        if (Math.abs(g - y) > (k % 12 ? 0.35 : 0.12)) bad.push(`${h.id}: the floor is ${(g - y).toFixed(2)} off at (${x.toFixed(1)}, ${z.toFixed(1)})`);
        if (!ph.isFree(box3(x - 0.35, g + 0.45, z - 0.35, x + 0.35, g + 1.75, z + 0.35))) bad.push(`${h.id}: in a solid at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
    }
    expect(bad).toEqual([]);
    expect(new Set(B.hides!.map((h) => h.id)).size).toBe(B.hides!.length);
    for (const id of N.hides.map((h) => h.id)) expect([B.hides, S.hides].map((list) => list!.filter((h) => h.id === id).length), id).toEqual([1, 1]);
    for (const l of act().later!) for (const id of l.from ?? []) expect(N.hides.find((h) => h.id === id)!.maxAtOnce, id).toBeGreaterThanOrEqual(l.ids.length);
  });
});
