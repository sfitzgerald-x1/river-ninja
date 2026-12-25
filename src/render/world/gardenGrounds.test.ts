// THE EDGE OF A GROUP's FIGHT IS THE LINE HE CAN SEE: where the season changes under his feet (the Mechanics Lead, garden-battle.md, 0). The boxes in the plan are typed; this holds them
// against the drawn field.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { doorPlaces } from '../../world/journey/palace/gardenDoors';
import { groupStage } from '../../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P, type Rect } from '../../world/journey/palace/gardenPlan';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { gardenSeasons, gardenWeight, insideGarden, type GardenSeasons } from './gardenSeasons';

const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
let field: GardenSeasons;
let grounds: NonNullable<ReturnType<typeof groupStage>>['grounds'];
beforeAll(() => {
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
  try {
    const level = buildJourney(1);
    field = gardenSeasons(level)!;
    grounds = groupStage(level)!.grounds;
  } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = shipped; }
}, 600_000);
afterAll(() => { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = shipped; });

/** the field's channels: summer, autumn, spring, winter; and whose group each is */
const GROUP = [2, 3, 1, 4] as const;
const STRIP = 4;
const on = (r: readonly Rect[], x: number, z: number, more = 0) => r.some((q) => x >= q.x0 - more && x <= q.x1 + more && z >= q.z0 - more && z <= q.z1 + more);
const season = (x: number, z: number) => { const w = GROUP.map((_, c) => gardenWeight(field, x, z, c as 0 | 1 | 2 | 3)); return GROUP[w.indexOf(Math.max(...w))]; };

// (summer's reaches over the river's arm to its far bank, z 866.5: a fight over the small bridge stays one season's, the Mechanics Lead 20f47c47, 25 Dec)
it('each quarter lies on its own ground, and nobody else’s quarter does beyond the strip round the middle', () => {
  const own: Record<number, [number, number]> = { 1: [0, 0], 2: [0, 0], 3: [0, 0], 4: [0, 0] }, strange: string[] = [];
  for (let x = P.bounds.x0 + 2.5; x < P.bounds.x1 - 2; x++)
    for (let z = P.bounds.z0 + 2.5; z < P.bounds.z1 - 2; z++) {
      if (!insideGarden(x, z, 2)) continue;
      const s = season(x, z);
      own[s][0]++;
      if (on(P.grounds[s], x, z)) own[s][1]++;
      const middle = x > 15 - STRIP && x < 47 + STRIP && z > 853 - STRIP && z < 885 + STRIP;
      for (const g of [1, 2, 3, 4] as const) if (g !== s && !middle && on(P.grounds[g], x, z) && gardenWeight(field, x, z, GROUP.indexOf(g) as 0 | 1 | 2 | 3) < 0.02 && !(g === 3 && x > 19 && x < 25 && z < 850) && !(g === 2 && x > 47 && z <= 866.5)) strange.push(`${g} at ${x},${z}`);
    }
  for (const g of [1, 2, 3, 4]) expect(own[g][1] / own[g][0], `group ${g}`).toBeGreaterThan(0.98);
  expect(strange).toEqual([]);
});

it('the mark lies on every ground, and so do each group’s door and its ways down the walls', () => {
  for (const g of [1, 2, 3, 4] as const) for (const [x, z] of [[P.mark.x0, P.mark.z0], [P.mark.x1, P.mark.z0], [P.mark.x0, P.mark.z1], [P.mark.x1, P.mark.z1]]) expect(on(P.grounds[g], x, z), `${g}: ${x},${z}`).toBe(true);
  // Flush doors put the rooms outside the garden perimeter. Test the actual
  // fight bounds, including those rooms, at both ends and at the threshold.
  for (const { group, room: q } of doorPlaces()) for (const x of [q.x0, q.x1]) for (const z of [q.z0, q.z1]) {
    expect(grounds[group].some(({ min, max }) => x >= min.x && x <= max.x && z >= min.z && z <= max.z), `door ${group}: ${x},${z}`).toBe(true);
  }
  for (const { name, group, at: [x, z], into } of P.descents) expect(on(P.grounds[group], x + (into === '+x' ? 0.5 : 0), z + (into === '+z' ? 0.5 : into === '-z' ? -0.5 : 0)), name).toBe(true);
});
