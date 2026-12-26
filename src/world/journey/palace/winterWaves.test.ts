// Winter's crowd on the real level: who comes, at whose fall, and out of places that can be stood on.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Battle, Level } from '../../../core/contract';
import { box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { gardenProblems } from '../../../mechanics/enemies/battle';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { doorTag } from './gardenDoors';
import { classOfGroups, groupStage, placeGardenGroups, seasonOfGroups, type GardenGroups } from './gardenGroups';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';
import { WINTER_CLASS, winterCrowd, type WinterCrowd } from './winterWaves';

const T = 600_000, BLADES = [3080, 3115], WRAITH = 3118, GHOSTS = [3313, 3314, 3315, 3318], ARCHERS = [3349, 3350, 3351];
const TIDES = [[3300, 3301, 3302, 3103], [3319, 3320, 3321, 3349], [3303, 3304, 3305, 3104], [3306, 3307, 3308, 3350], [3343, 3344, 3345, 3309], [3346, 3347, 3348, 3351]];
const FROM = ['winter-door', 'winter-wall-1', 'winter-wall-2', 'winter-door', 'winter-wall-1', 'winter-wall-3'];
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
/** everybody of winter's */
const everybody = () => [act().keeper!, ...act().company!, ...act().tides!.of.flat(), ...act().later!.flatMap((l) => l.ids)];
const tally = (ids: readonly number[]) => ids.reduce<Record<string, number>>((n, id) => { const c = classOfGroups(id) ?? 'nobody'; return { ...n, [c]: (n[c] ?? 0) + 1 }; }, {});
const idsWhen = (want: object) => act().later!.filter((l) => JSON.stringify(l.when) === JSON.stringify(want)).flatMap((l) => l.ids);
const BOTH = { kind: 'allFallen', ids: BLADES }, LIFE = { kind: 'healthAt', id: WRAITH, fraction: 0.7 };

describe("winter's crowd", () => {
  it('is there on the garden’s level, each once in the whole battle, each with his class', () => {
    expect(winterCrowd(L)).not.toBeNull();
    expect(winterCrowd({ ...L, solids: [] }), 'the control: no garden').toBeNull();
    const mine = everybody();
    expect(new Set(mine).size).toBe(mine.length);
    expect(tally(mine)).toEqual({ wanderer: 2, blade: 18, phantom: 5, archer: 3, wisp: 5 });
    const others = B.acts!.slice(0, 3).flatMap((a) => [a.keeper!, ...a.company!, ...(a.later ?? []).flatMap((l) => l.ids), ...(a.refill?.ids ?? []), ...(a.tides?.of.flat() ?? [])]);
    expect(mine.filter((id) => others.includes(id))).toEqual([]);
    expect(mine.filter((id) => seasonOfGroups(id) !== 'winter'), 'all in winter’s colours').toEqual([]);
    expect(L.spawns.enemies.filter((e) => mine.includes(e.id)).map((e) => e.id), 'nobody else has one of these').toEqual([3080]);
  });

  it('the entrance is the two blades’ alone', () => {
    expect(S.entrances[4].map((c) => c.id)).toEqual(BLADES);
    expect([act().keeper, act().company, S.arrivals[4], B.waves![3].ids, act().second, act().refill]).toEqual([3080, [3115], [], [], undefined, undefined]);
  });

  it('six tides of four, four on the sand and two on the lake: three reds and a white or an archer in turn, each from another place than the one before', () => {
    const t = act().tides!;
    expect(t).toEqual(N.tides);
    expect([t.of, t.from, t.lastManSec]).toEqual([TIDES, FROM, 3]);
    expect(t.half, 'the lake’s two once both blades are down').toEqual({ from: 4, allFallen: BLADES });
    expect(t.half, 'the fifth tide’s own sign is the breath').not.toHaveProperty('after');
    expect(t.of.map((ids) => ids.map(classOfGroups))).toEqual(TIDES.map((_, i) => ['blade', 'blade', 'blade', i % 2 ? 'archer' : 'phantom']));
    t.from.forEach((id, i) => i && expect(id, `tide ${i + 1}`).not.toBe(t.from[i - 1]));
    expect(S.descents[4].map((d) => d.name)).toEqual(['W1', 'W2', 'W3']);
  });

  it('by `later` only the wraith and the ghosts: three 3 s after both blades, one as it has lost a life; three ghosts up at a time', () => {
    const later = act().later!, lake = later.filter((l) => JSON.stringify(l.when) === JSON.stringify(BOTH)), shore = [1, 2, 3, 4].map((k) => `winter-shore-${k}`);
    expect(later.flatMap((l) => l.ids)).toEqual([WRAITH, 3116, 3117, ...GHOSTS]);
    expect(lake.map((l) => l.after)).toEqual([3, 3, 3, 3, 3, 3]);
    expect([lake[0].ids, lake[0].from], 'the wraith first, by its own rise').toEqual([[WRAITH], undefined]);
    expect([idsWhen(BOTH), idsWhen(LIFE)]).toEqual([[WRAITH, 3116, 3117, ...GHOSTS.slice(0, 3)], GHOSTS.slice(3)]);
    for (const l of later.slice(1, 3)) expect(l.from, `${l.ids}`).toEqual(['winter-ice', 'winter-ice-east']);
    for (const l of later.slice(3)) expect(l.from, `${l.ids}`).toEqual(shore);
    expect(act().swell).toEqual({ of: WRAITH, at: [2 / 3, 1 / 3], caps: [3, 3, 3], ids: [3116, 3117, ...GHOSTS] });
    expect(act(), 'one white in a tide needs no number of its own').not.toHaveProperty('whitesUp');
    expect(N).not.toHaveProperty('whitesUp');
  });

  it('ends when all are down, the wraith among those who must be; at most sixteen up; the far lane is the wraith’s and the three archers’, who break off at the end', () => {
    expect([act().ends, act().mains, act().press, act().caster]).toEqual(['all', [...BLADES, WRAITH], 3, undefined]);
    expect(act().maxAlive).toBeLessThanOrEqual(16);
    const mine = everybody();
    expect(mine.filter((id) => B.lanes!.far.includes(id)).sort()).toEqual([WRAITH, ...ARCHERS]);
    expect([[...WINTER_CLASS.archer], act().leaves, ARCHERS.map(classOfGroups)]).toEqual([ARCHERS, ARCHERS, ['archer', 'archer', 'archer']]);
    expect(gardenProblems(B)).toEqual([]);
  });

  it('every hiding place lies on winter’s ground, on firm floor and in nothing, all the way out; each is known and holds its group', () => {
    const bad: string[] = [], on = (p: Vec3) => S.grounds[4].some((g) => p.x >= g.min.x && p.x <= g.max.x && p.z >= g.min.z && p.z <= g.max.z);
    for (const h of N.hides) {
      for (const p of [h.at, h.exit]) if (!on(p)) bad.push(`${h.id}: off the ground at (${p.x}, ${p.z})`);
      // (a tide comes out four abreast, as the game sets it down)
      const dx = h.exit.x - h.at.x, dz = h.exit.z - h.at.z, d = Math.hypot(dx, dz);
      const sides = h.maxAtOnce === 4 ? [-1.95, -0.65, 0.65, 1.95] : [0];
      for (const side of sides) for (let k = 0; k <= 12; k++) {
        const x = h.at.x + (dx * k) / 12 + (dz / d) * side, z = h.at.z + (dz * k) / 12 - (dx / d) * side, y = h.at.y + ((h.exit.y - h.at.y) * k) / 12, g = ph.groundHeight(x, z, y + 0.6).y;
        if (Math.abs(g - y) > (k % 12 ? 0.35 : 0.12)) bad.push(`${h.id}: the floor is ${(g - y).toFixed(2)} off at (${x.toFixed(1)}, ${z.toFixed(1)})`);
        if (!ph.isFree(box3(x - 0.35, g + 0.45, z - 0.35, x + 0.35, g + 1.75, z + 0.35))) bad.push(`${h.id}: in a solid at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
    }
    expect(bad).toEqual([]);
    expect(new Set(B.hides!.map((h) => h.id)).size).toBe(B.hides!.length);
    for (const id of N.hides.map((h) => h.id)) expect([B.hides, S.hides].map((list) => list!.filter((h) => h.id === id).length), id).toEqual([1, 1]);
    expect(N.hides.map((h) => [h.id, h.maxAtOnce, h.sign])).toEqual([['winter-door', 4, 'door'], ['winter-ice', 1, 'ice'], ['winter-ice-east', 1, 'ice'], ...[1, 2, 3, 4].map((k) => [`winter-shore-${k}`, 1, 'ice'])]);
    for (const [i, id] of act().tides!.from.entries()) expect(B.hides!.find((h) => h.id === id)!.maxAtOnce, id).toBeGreaterThanOrEqual(TIDES[i].length);
    for (const l of act().later!) for (const id of l.from ?? []) expect(N.hides.find((h) => h.id === id)!.maxAtOnce, id).toBeGreaterThanOrEqual(l.ids.length);
  });
});
