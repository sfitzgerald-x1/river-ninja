// THE MAPLE HALL on the finished level (`mapleHallData.ts`), seed 1: whole, inside the walls, and nobody can be shut in it or safe in it.
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../../core/contract';
import { scriptedInput } from '../../../core/input';
import { yawOf } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { indoorPlanner } from '../../../mechanics/enemies/indoorWay';
import { createPlayer } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { capExitProblems, slideTopProblems } from '../../slideTop';
import { AUTUMN_WIDER } from './autumnWider';
import { GARDEN_PLAN } from './gardenPlan';
import { palaceLift } from './graph';
import { MAPLE_HALL as H } from './mapleHallData';

const T = { timeout: 600_000 };
const built = buildJourney(1), up = palaceLift(built), floor = GARDEN_PLAN.floor;
/** (as it stands once its wave has come: the two screens slid aside) */
const L = { ...built, solids: built.solids.filter((s) => s.tag !== H.screens.tag) }, ph = new PhysicsWorld(L);
const on = (x: number, z: number, y: number) => ({ x, y: ph.groundHeight(x, z, y + up).y, z });
const mid = (H.z0 + H.z1) / 2, S = H.stair;

describe('the maple hall', () => {
  it('stands whole inside the court, its roof sheds him, and every post and wall stands clear of the maples', T, () => {
    const own = built.solids.filter((s) => s.tag?.startsWith('garden-hall-'));
    expect(own.filter((s) => s.tag === H.screens.tag).length, 'the screens that slide').toBe(2);
    for (const { box: { min, max }, tag } of own) expect([min.x > AUTUMN_WIDER.x0 + 8, max.x < H.x1 + 1, min.z > AUTUMN_WIDER.z0 + 4, max.z < H.z1 + 1], tag).toEqual([true, true, true, true]);
    expect(slideTopProblems(built)).toEqual([]);
    expect(capExitProblems(built, new PhysicsWorld(built)).filter((q) => q.includes('garden-hall'))).toEqual([]);
    for (let x = H.x0 - 0.5; x < H.x1 + 0.6; x += 0.35) for (let z = H.z0 - 0.5; z < H.z1 + 0.6; z += 0.7) expect(ph.groundHeight(x, z, 100 + up).solid?.slideTop, `the roof at (${x.toFixed(2)}, ${z.toFixed(2)})`).toBe(true);
    console.log(`[mapleHall] ${own.length} solids of its own, ${built.solids.length} in the level (8100 at most)`);
    const trunks = built.solids.filter((s) => s.tag === 'garden-tree-autumn').map(({ box: { min, max } }) => [(min.x + max.x) / 2, (min.z + max.z) / 2]);
    expect(trunks.filter(([x, z]) => Math.hypot(Math.max(H.x0 - x, 0, x - H.x1), Math.max(H.z0 - z, 0, z - H.z1)) < 1.5)).toEqual([]);
  });

  it('a red finds his way between the lawn, the ground behind it, its room and its gallery, both ways', T, () => {
    // GUARDS mapleHallData.ts: passages and the stair wide and gentle enough for the planner's 1.5 m grid (`AUTUMN_PAGODA_X`: two reds stood upstairs for a whole season)
    const at = { lawn: on(5, 849, floor + 1), terrace: on(H.front + 1, mid, floor + 1), room: on((S.x1 + S.divider + H.front - H.screens.thick) / 2, H.z1 - 1.5, floor + 1), 'gallery, north': on(H.x1 - 0.9, H.z1 - 1.5, floor + H.deck + 1), 'gallery, south': on(H.x1 - 0.9, H.z0 + 1.5, floor + H.deck + 1), 'over the stair': on(-46.5, H.z1 - 2, floor + H.deck + 1), behind: on(H.x0 - 4, mid, floor + 1) };
    expect(Object.values(at).map((q) => +(q.y - up - floor).toFixed(1))).toEqual([0, 0.1, 0.1, H.deck, H.deck, H.deck, 0]);
    for (const [name, place] of Object.entries(at)) if (name !== 'lawn') for (const [from, to, how] of [[at.lawn, place, 'in'], [place, at.lawn, 'out'], [at.behind, place, 'from behind'], [place, at.behind, 'to behind']] as const) {
      if (from === to) continue;
      const planner = indoorPlanner(ph);
      let way: ReturnType<typeof planner.path> = 'unknown';
      for (let n = 0; way === 'unknown' && n < 6000; n++) way = planner.path(from, to, 1 + n * FIXED_DT);
      expect.soft(Array.isArray(way), `${name}, ${how}: ${Array.isArray(way) ? 'a way' : way}`).toBe(true);
    }
  });

  it('the real player gets up by the stair and by the terrace’s edge, and down again', T, () => {
    const start = (x: number, z: number, y = floor) => { const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x, y: y + up + 0.02, z }, yaw: -Math.PI / 2 }); sim.add(p); return { sim, p }; };
    // (through the screens, round the divider's end, up the stair, along the gallery, and the same way back)
    const inside = [[-36, mid], [-43.6, mid], [-43.6, 830.7], [-46.5, 830.7], [-46.5, 840.4], [-41.2, 840.4], [-41.2, 831], [-41.2, 840.4], [-46.5, 840.4], [-46.5, 830.7], [-43.6, 830.7], [-43.6, mid], [-36, mid]].map(([x, z]) => ({ x, z }));
    const a = start(-36, mid);
    let high = -Infinity;
    const r = driveRoute(a.sim, a.p, inside, { arrive: 0.7, legTimeout: 30, onStep: () => { high = Math.max(high, a.p.pos.y - up); } });
    expect(r.failure).toBeNull();
    expect(high).toBeGreaterThan(floor + H.deck - 0.05);
    // (straight at the edge between the rails: a leap, a second one, a catch, and up)
    const b = start(-36, mid), west = yawOf({ x: -1, y: 0, z: 0 });
    let there = false;
    for (let k = 0; k < 360 && !there; k++) {
      const t = k * FIXED_DT, tap = Math.abs(b.p.pos.x - (H.x1 + 1.6)) < 0.25 || (t > 0.8 && k % 24 === 0);
      b.sim.step(scriptedInput(['forward', 'jump'], tap ? ['jump'] : [], [], west), FIXED_DT);
      there = b.p.pos.y - up > floor + H.deck - 0.05 && b.p.pos.x < H.x1;
    }
    expect(there, `he ended at (${b.p.pos.x.toFixed(1)}, ${(b.p.pos.y - up).toFixed(1)}, ${b.p.pos.z.toFixed(1)})`).toBe(true);
  });
});
