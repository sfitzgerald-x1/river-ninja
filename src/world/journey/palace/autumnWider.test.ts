// AUTUMN, WIDER, on the finished level (`autumnWider.ts`), seed 1: one flat court over the old hall and lane, closed round about, autumn's gate tower in the yard's rampart, and the real player all over it.
import { describe, expect, it } from 'vitest';
import { box3 } from '../../../core/math';
import { FIXED_DT } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { indoorPlanner } from '../../../mechanics/enemies/indoorWay';
import { createPlayer } from '../../../mechanics/player';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { slideTopProblems } from '../../slideTop';
import { AUTUMN_WIDER as A } from './autumnWider';
import { yardGround } from './drillYardBattle';
import { doorPlaces, doorTag } from './gardenDoorsData';
import { GARDEN_PLAN } from './gardenPlan';
import { palaceLift } from './graph';
import { gardenDescents } from './templeCourt';
import { AUTUMN_WIDER_ON } from './yardTunnel';

const T = { timeout: 600_000 };
const L = buildJourney(1), ph = new PhysicsWorld(L), up = palaceLift(L);
/** is nothing solid in the 10 cm round (x, y, z)? (y as built) */
const open = (x: number, y: number, z: number) => ph.isFree(box3(x - 0.05, y + up - 0.05, z - 0.05, x + 0.05, y + up + 0.05, z + 0.05));
/** the highest top at (x, z), as built */
const topAt = (x: number, z: number) => ph.groundHeight(x, z, 100 + up).y - up;

describe('the wider autumn', () => {
  it('has one flat floor from the west wall to the tunnel', () => {
    expect(AUTUMN_WIDER_ON.on).toBe(true);
    const bad: string[] = [];
    for (let x = -56; x <= 28; x++) for (let z = 824; z <= 852; z++) if (Math.abs(ph.terrainHeight(x, z) - up - 68) > 1e-3) bad.push(`(${x}, ${z}): ${(ph.terrainHeight(x, z) - up).toFixed(3)}`);
    // (and right up to the walls' faces)
    for (let x = -56.9; x <= 28; x += 0.7) if (Math.abs(ph.terrainHeight(x, A.z0 + 0.05) - up - 68) > 0.02) bad.push(`(${x.toFixed(1)}, south edge): ${(ph.terrainHeight(x, A.z0 + 0.05) - up).toFixed(3)}`);
    expect(bad).toEqual([]);
  });

  it('nothing is left of the hall, and no return zone lies on the court', () => {
    const inside = L.solids.filter(({ box: { min, max } }) => max.x > -56.9 && min.x < -27.9 && max.z > 823.6 && min.z < 852.9);
    // (the garden's own trees and lanterns in the corner by the old hall may stand there)
    expect(inside.filter((s) => !/^garden-/.test(s.tag ?? '')).map((s) => `${s.id} ${s.tag}`)).toEqual([]);
    expect(L.drawn?.some((d) => d.tag === 'palace-hall-roof') ?? false).toBe(false);
    const over = L.zones.filter((q) => q.kind === 'deepWater' && q.box.max.x > -57 && q.box.min.x < 28 && q.box.max.z > 823.5 && q.box.min.z < 852.9);
    expect(over.map((q) => `${q.id} ${q.tag}`)).toEqual([]);
  });

  it('is closed by the new west wall and the yard’s raised north wall, whose tops shed him', () => {
    for (let z = 823.6; z < 853; z += 0.4) expect(topAt(-57.5, z), `west wall, z ${z.toFixed(1)}`).toBeCloseTo(A.west.top, 3);
    for (let x = -57.9; x < A.x1 - 0.1; x += 0.4) expect(topAt(x, 822.75), `north wall, x ${x.toFixed(1)}`).toBeCloseTo(A.northTop, 3);
    for (const [x, z] of [[-57.5, 840], [-57.5, 822.75], [-20, 822.75], [15.5, 822.75], [24, 822.75], [-35, 820], [15.5, 820]]) {
      const top = topAt(x, z) + up, on = L.solids.filter(({ box: { min, max } }) => x > min.x && x < max.x && z > min.z && z < max.z && Math.abs(max.y - top) < 1e-3);
      expect(on.length, `(${x}, ${z})`).toBeGreaterThan(0);
      expect(on.every((s) => s.slideTop), `(${x}, ${z}) sheds him`).toBe(true);
    }
  });

  it('no slide-off top is too wide or stood on, and the level keeps its budget', () => {
    expect(slideTopProblems(L)).toEqual([]);
    expect(L.solids.length).toBeLessThanOrEqual(8100);
  });

  it('autumn’s gate tower cuts W2 in two: closed stone up to 84, and no ground of the yard’s battle', () => {
    const Q = A.gate, xs = [12.1, 13, 15.5, 18, 18.9], bad: string[] = [];
    for (const x of xs) {
      for (const z of [818.6, 819.5, 820.5, 821.5, 822.5, 823.4]) {
        for (let y = Q.head + 0.1; y < A.northTop - 0.05; y += 0.4) if (open(x, y, z)) bad.push(`(${x}, ${y.toFixed(1)}, ${z}) is open`);
        expect(topAt(x, z), `top at (${x}, ${z})`).toBeCloseTo(A.northTop, 3);
      }
      // (toward the yard from its floor up)
      for (let y = 68.1; y < Q.head; y += 0.4) if (open(x, y, 818.8)) bad.push(`its back at (${x}, ${y.toFixed(1)}) is open`);
    }
    expect(bad).toEqual([]);
    expect(L.solids.filter(({ tag, box: { min, max } }) => (tag === 'walk-deck' || tag === 'merlon') && max.x > Q.x0 + 0.01 && min.x < Q.x1 - 0.01 && max.z > 818.6 && min.z < 823.5).map((s) => s.id)).toEqual([]);
    expect(yardGround().filter(({ min, max }) => max.x > Q.x0 && min.x < Q.x1 && max.z > Q.z0 && min.z < 823.5)).toEqual([]);
    // (the rampart itself goes on either side)
    for (const x of [8, 22, 40]) expect(topAt(x, 820.5), `W2 at x ${x}`).toBeCloseTo(70.5, 2);
  });

  it('its gate is flush with the wall, with two shut leaves and room behind them, and both ways down lie on that wall', () => {
    const D = doorPlaces().find((d) => d.group === 3)!, leaves = L.solids.filter((s) => s.tag === doorTag(3));
    expect([D.face, D.leaf, D.room.x0, D.room.x1, D.room.z0]).toEqual([A.z0, 822.2, 12.5, 18.5, A.gate.back]);
    expect(leaves.length).toBe(2);
    for (const s of leaves) expect(s.box.max.z).toBeCloseTo(D.leaf, 3);
    const I = D.inside;
    expect(ph.isFree(box3(I.x0 + 0.05, 68.05 + up, I.z0 + 0.05, I.x1 - 0.05, A.gate.head + up - 0.05, I.z1 - 0.05)), 'the room').toBe(true);
    expect(ph.isFree(box3(D.room.x0 + 0.05, 68.05 + up, D.leaf + 0.05, D.room.x1 - 0.05, A.gate.head + up - 0.05, A.z0 + 4)), 'the passage and the ground before it').toBe(true);
    for (const d of gardenDescents(L).filter((q) => q.group === 3)) {
      expect(d.top.y - up, `${d.name}, top`).toBeCloseTo(A.northTop, 3);
      expect(d.foot.y - up, `${d.name}, foot`).toBeCloseTo(68, 2);
    }
    expect(GARDEN_PLAN.pagoda[1], 'the pagoda stands against the south wall').toBe(834.5);
  });

  it('a red finds his way from the lawn into the pagoda\'s upper room, onto its balcony and down again, also to somebody in the far west', T, () => {
    // GUARDS AUTUMN_PAGODA_X: off the planner's grid the stairs are no way (two reds stood in the upper room for a whole season, and the next tides never came)
    const [x, z] = GARDEN_PLAN.pagoda, inside = new PhysicsWorld({ ...L, solids: L.solids.filter((s) => !/pagoda-(door|shutter)/.test(s.tag ?? '')) });
    const on = (px: number, pz: number, y: number) => ({ x: px, y: inside.groundHeight(px, pz, y + up).y, z: pz }), room = on(x - 4, z + 0.3, 73.5), lawn = on(x + 14, z + 9, 69), west = on(-52, 838, 69);
    expect(room.y - up, 'the upper room').toBeGreaterThan(72);
    const balcony = [[0, 6.4], [7.6, 6.4], [7.6, 0], [-7.6, 0], [0, -6.4]].map(([a, b]) => on(x + a, z + b, 73.5));
    expect(balcony.every((q) => Math.abs(q.y - room.y) < 0.1), 'the balcony lies level with the room').toBe(true);
    for (const [name, from, to] of [['down to the lawn', room, lawn], ['down to the far west', room, west], ['up', lawn, room], ['up from the far west', west, room], ...balcony.flatMap((q, i) => [[`balcony ${i + 1}, down`, q, lawn], [`balcony ${i + 1}, up`, lawn, q]] as const)] as const) {
      const planner = indoorPlanner(inside);
      let way: ReturnType<typeof planner.path> = 'unknown';
      for (let n = 0; way === 'unknown' && n < 6000; n++) way = planner.path(from, to, 1 + n * FIXED_DT);
      expect.soft(Array.isArray(way), `${name}: ${Array.isArray(way) ? 'a way' : way}`).toBe(true);
    }
  });

  it('the real player walks from the maples through the old lane and hall to the west wall and back', T, () => {
    // (south between the maples first, then along the old lane)
    const way = [[20, 845], [22, 838], [20, 829], [-20, 829], [-30, 827.3], [-52, 827.3], [-54, 836], [-52, 827.3], [-30, 827.3], [10, 825]].map(([x, z]) => ({ x, z }));
    const sim = new Sim(structuredClone(L)), p = createPlayer({ spawn: { x: 20, y: 68 + up + 0.02, z: 845 }, yaw: Math.PI });
    sim.add(p);
    let low = Infinity, high = -Infinity;
    const r = driveRoute(sim, p, way, { arrive: 0.8, legTimeout: 60, onStep: () => { low = Math.min(low, p.pos.y - up); high = Math.max(high, p.pos.y - up); } });
    expect(r.failure).toBeNull();
    expect(r.legs).toBe(way.length - 1);
    expect(Math.hypot(p.pos.x - 10, p.pos.z - 825)).toBeLessThan(1);
    expect([low > 67.9, high < 68.2], `on the floor all the way (${low.toFixed(2)} to ${high.toFixed(2)})`).toEqual([true, true]);
  });
});
