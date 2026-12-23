// The level rule for resume shrines on small worlds: far sides near a shrine, and activation zones that reach to one; and its one
// exception on the real journey, the Fort shrine by the sakura maze's toll gate.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { box3, type Box3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { terrainFromFn } from '../core/terrain';
import { makeTestLevel } from '../core/testLevel';
import { createPlayer } from '../mechanics/player';
import { driveRoute } from '../poc/world/routeDriver';
import { buildJourney } from '../world/ascent/journey';
import { SAKURA_MAZE, SAKURA_MAZE_ON } from '../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../world/sakuraGround';
import { shrineInReach } from './resume';
import { BARRIER_CLEAR, farPatches, farPatchProblem, shrineBarrierProblems, shrineZoneProblems } from './shrineBarriers';

const stone = (id: number, box: Box3, tag = 'wall'): Solid => ({ id, box, material: 'stone', tag });
/** Flat ground 80 m wide with one shrine at the origin. */
const world = (solids: Solid[] = [], zones?: Box3[], gate?: Box3): Level =>
  ({
    terrain: terrainFromFn(-40, -40, 1, 81, 81, () => 0),
    solids, zones: [], rivers: [], decor: [], bounds: box3(-40, -10, -40, 40, 60, 40),
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    checkpoints: [{ id: 1, pos: { x: 0, y: 0, z: 0 }, shrine: true, name: 'Test shrine', ...(zones ? { activateZones: zones } : {}) }],
    forts: gate ? [{ id: 1, gate }] : [],
  }) as unknown as Level;
/** a wall across the whole ground, from x0 to x1 */
const across = (x0: number, x1: number, tag?: string) => stone(1, box3(x0, -1, -40, x1, 5, 40), tag);

describe('no shrine within 5 m of the far side of a barrier', () => {
  it('a thin wall whose far side is a sliver inside the 5 m: the patch is measured whole, its nearest place to 5 cm', () => {
    const p = farPatches(world([across(4.43, 4.45)])); // (Sol: he fits beyond it from 4.80 on)
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kind: 'wall', by: 'wall', counts: null });
    expect(p[0].dist).toBeGreaterThan(4.79);
    expect(p[0].dist).toBeLessThan(4.86);
    expect(p[0].area).toBeGreaterThan(100);
    // between the grid's cells too: only the last 5 cm are inside the radius; then none
    expect(farPatches(world([across(4.55, 4.57)]))).toHaveLength(1);
    expect(farPatches(world([across(4.7, 4.72)]))).toEqual([]);
  });

  it('the foot of a terrace is one, though a long staircase near by leads up to it (the palace\u2019s Forecourt shrine)', () => {
    // the shrine on a terrace 4.8 m up; its foot 2 m away; the stair starts 9 m off and comes up at the terrace's far corner
    const steps = Array.from({ length: 12 }, (_, i) => stone(10 + i, box3(1.6 + i * 0.6, -1, 10, 2.2 + i * 0.6, 4.8 - 0.4 * i, 12), 'stair'));
    const L = world([stone(1, box3(-12, -1, -12, 1.6, 4.8, 12), 'terrace'), ...steps]);
    L.checkpoints[0].pos.y = 4.8;
    const p = farPatches(L);
    expect(p).toHaveLength(1);
    expect(p[0].dy).toBeCloseTo(-4.8, 1);
    expect(p[0].dist).toBeLessThan(2.1);
    // the same stair right beside the shrine is a local way
    const near = steps.map((q) => ({ ...q, box: { min: { ...q.box.min, z: -2 }, max: { ...q.box.max, z: 2 } } }));
    const M = world([stone(1, box3(-12, -1, -12, 1.6, 4.8, 12), 'terrace'), ...near]);
    M.checkpoints[0].pos.y = 4.8;
    expect(farPatches(M)).toEqual([]);
  });

  it('a cliff: its foot under the shrine is the far side; its top over the shrine is not (he drops to it)', () => {
    // a bank 6 m high and 2 m wide (72°) across the whole ground, from x 3 to 5
    const cliff = (rise: number): Level => ({ ...world(), terrain: terrainFromFn(-40, -40, 0.5, 161, 161, (x) => rise * Math.max(0, Math.min(1, (x - 3) / 2))) }) as Level;
    // (the shrine 1.4 m nearer to the edge's foot or top than 5 m)
    const at = (L: Level): Level => ({ ...L, checkpoints: [{ ...L.checkpoints[0], pos: { x: 0.8, y: 0, z: 0 } }] });
    expect(farPatches(at(cliff(-6))).map((p) => [p.kind, Math.round(p.dy)])).toEqual([['cliff', -6]]);
    expect(farPatches(at(cliff(6)))).toEqual([]);
    // a high ledge set back 1.6 m behind a wall's top he can't stand on: he drops over it (the palace, west of the Forecourt)
    const ledge = [stone(1, box3(4.6, -1, -40, 40, 11, 40), 'court-wall'), { ...stone(2, box3(3.4, -1, -40, 4.6, 3, 40), 'temple-wall'), slideTop: true }];
    expect(farPatches(world(ledge))).toEqual([]);
  });

  it('a wide steep bank (3.5 m across, too wide to fall over): he slides down it from the top, and never climbs it', () => {
    const bank = (rise: number): Level => ({ ...world(), terrain: terrainFromFn(-40, -40, 0.5, 161, 161, (x) => rise * Math.max(0, Math.min(1, (x - 1.5) / 3.5))) }) as Level;
    const at = (L: Level): Level => ({ ...L, checkpoints: [{ ...L.checkpoints[0], pos: { x: 0.8, y: 0, z: 0 } }] });
    expect(farPatches(at(bank(6)))).toEqual([]);
    expect(farPatches(at(bank(-6))).map((p) => [p.kind, Math.round(p.dy)])).toEqual([['cliff', -6]]);
  });

  it('a doorway is a way only if his whole body fits through it, upright or crouched', () => {
    // a wall 2 cm thick at x 3 with one doorway, `wide` across and `high` up to its lintel
    const door = (wide: number, high = 5): Solid[] => [
      stone(1, box3(3, -1, -40, 3.02, 5, -wide / 2)), stone(2, box3(3, -1, wide / 2, 3.02, 5, 40)),
      ...(high < 5 ? [stone(3, box3(3, high, -wide / 2, 3.02, 5, wide / 2), 'lintel')] : []),
    ];
    expect(farPatches(world(door(0.4))).map((p) => p.kind)).toEqual(['wall']); // (a look goes through it, he doesn't)
    expect(farPatches(world(door(0.9)))).toEqual([]);
    expect(farPatches(world(door(0.9, 1.2)))).toEqual([]); // crouched
    expect(farPatches(world(door(0.9, 0.9)))).toHaveLength(1);
  });

  it('a slot in the floor he can see through but not fall through: reported from under the shrine and from over it', () => {
    // a deck 1.95 m up over the whole ground, with a slot 40 cm wide, 0.5 m to the side of the line between the two
    const H = 1.95, slab = (id: number, x0: number, x1: number, z0: number, z1: number) => stone(id, box3(x0, H - 0.2, z0, x1, H, z1), 'deck');
    const deck = [slab(1, -40, 40, -40, 0.3), slab(2, -40, 40, 0.7, 40), slab(3, -40, -2, 0.3, 0.7), slab(4, 5, 40, 0.3, 0.7)];
    for (const [shrineY, heY] of [[H, 0], [0, H]]) {
      const L = world(deck);
      L.checkpoints[0].pos.y = shrineY;
      const sees = shrineInReach({ x: 3, y: heY, z: 0 }, L.checkpoints[0], new PhysicsWorld(L));
      expect(sees, 'the look through the slot').toBe(true);
      const p = farPatches(L);
      expect(p.map((q) => [q.kind, Math.round((q.dy - (heY - shrineY)) * 10)])).toEqual([['floor', 0]]);
      expect(p[0].counts).not.toBeNull();
    }
  });

  it('open ground, a post, a boulder\u2019s top and a wall with a way round it are no barrier', () => {
    expect(shrineBarrierProblems(world())).toEqual([]);
    expect(shrineBarrierProblems(world([stone(1, box3(3.2, -1, -0.4, 4, 3, 0.4))]))).toEqual([]);
    expect(shrineBarrierProblems(world([stone(1, box3(3, -1, -6, 3.4, 5, 6))]))).toEqual([]);
  });

  it('a shut gate in a wall is one', () => {
    const wall = [stone(1, box3(3, -1, -40, 3.4, 5, -2)), stone(2, box3(3, -1, 2, 3.4, 5, 40))];
    expect(farPatches(world(wall))).toEqual([]);
    expect(farPatches(world(wall, undefined, box3(3, -1, -2, 3.4, 5, 2))).map((p) => p.kind)).toEqual(['gate']);
  });
});

describe('activation zones lie on the shrine\u2019s side of every barrier', () => {
  const zone = box3(12, -1, -2, 16, 3, 2);
  it('on open ground, and behind a wall with a way round, a far zone is fine', () => {
    expect(shrineZoneProblems(world([], [zone]))).toEqual([]);
    expect(shrineZoneProblems(world([stone(1, box3(8, -1, -5, 8.4, 5, 5))], [zone]))).toEqual([]);
  });
  it('wholly behind a wall, behind a shut gate, or a sliver of it past a wall: each is reported', () => {
    expect(shrineZoneProblems(world([across(8, 8.4)], [zone]))).toEqual([expect.stringMatching(/activation zone 0 arms it from the far side of a wall/)]);
    const wall = [stone(1, box3(8, -1, -40, 8.4, 5, -2)), stone(2, box3(8, -1, 2, 8.4, 5, 40))];
    expect(shrineZoneProblems(world(wall, [zone], box3(8, -1, -2, 8.4, 5, 2)))).toEqual([expect.stringMatching(/far side of a gate/)]);
    // he fits beyond the wall from x 15.77 on: 23 cm of the zone, and then none of it
    expect(shrineZoneProblems(world([across(15.4, 15.42)], [zone]))).toHaveLength(1);
    expect(shrineZoneProblems(world([across(15.7, 15.72)], [zone]))).toEqual([]);
  });
  it('however small the place: the foot of a pit 1.2 m square in the zone, too deep to hop out of', () => {
    const deck = (id: number, x0: number, x1: number, z0: number, z1: number) => stone(id, box3(x0, -1, z0, x1, 3, z1), 'deck');
    const pit = (depth: number) => {
      const L = world([deck(1, -40, 13, -40, 40), deck(2, 14.2, 40, -40, 40), deck(3, 13, 14.2, -40, -0.6), deck(4, 13, 14.2, 0.6, 40), stone(5, box3(13, -1, -0.6, 14.2, 3 - depth, 0.6), 'pit')], [box3(12, -0.5, -2, 16, 6, 2)]);
      L.checkpoints[0].pos.y = 3;
      return L;
    };
    expect(shrineZoneProblems(pit(2.9))).toEqual([expect.stringMatching(/activation zone 0 arms it from the far side/)]);
    expect(shrineZoneProblems(pit(1))).toEqual([]);
  });
  it('a place narrower than the samples are apart, in a closed cell: reported; open at one end: fine', () => {
    // Two walls 74 cm apart (x 13.68 to 14.42): the centre of the body (0.7 m wide) has 4 cm there, x 14.03 to 14.07. The samples
    // stand at x 14.0 and 14.1, the grid at 14.0 and 14.25: none falls in. The walls run from z -0.6 to 0.6, with a lid at each end.
    const cell = (closed: boolean) => [
      stone(1, box3(13.6, -1, -0.6, 13.68, 5, 0.6)), stone(2, box3(14.42, -1, -0.6, 14.5, 5, 0.6)), stone(3, box3(13.6, -1, 0.6, 14.5, 5, 0.68)),
      ...(closed ? [stone(4, box3(13.6, -1, -0.68, 14.5, 5, -0.6))] : []),
    ];
    expect(shrineZoneProblems(world(cell(true), [zone]))).toEqual([expect.stringMatching(/activation zone 0 arms it from the far side of a wall \(wall\), at \(14\.[01], 0\.0, /)]);
    // (without the near lid he walks out at z -0.95, where his back is clear of the walls, and round them)
    expect(shrineZoneProblems(world(cell(false), [zone]))).toEqual([]);
  });
  it('a place narrower than that both ways, 4 cm by 4 cm: only the crossing of two solids\u2019 lines falls in it', () => {
    // The cell above, short as well: inside 74 cm by 74 cm, his centre x 14.03 to 14.07 and z 0.03 to 0.07. No sample's x or z falls in.
    const cell = (closed: boolean) => [
      stone(1, box3(13.6, -1, -0.32, 13.68, 5, 0.42)), stone(2, box3(14.42, -1, -0.32, 14.5, 5, 0.42)), stone(3, box3(13.6, -1, 0.42, 14.5, 5, 0.5)),
      ...(closed ? [stone(4, box3(13.6, -1, -0.4, 14.5, 5, -0.32))] : []),
    ];
    expect(shrineZoneProblems(world(cell(true), [zone]))).toEqual([expect.stringMatching(/activation zone 0 arms it from the far side of a wall/)]);
    expect(shrineZoneProblems(world(cell(false), [zone]))).toEqual([]);
  });
  it('a winding corridor inside the zone whose way out is over 15 m longer than the straight line: reported; opened, fine', () => {
    // Six lanes along z side by side, their middles at x 12.4, 13.2 … 16.4. Walls 2 cm thick, lanes 78 cm wide: his centre has 8 cm,
    // about a multiple of 10 cm, so the samples see every lane. Inside, z runs from -2.39 to 2.39: his centre from -2.04 to 2.04.
    // The walls between the lanes stop 78 cm short of an end, the north and the south by turns, and he turns there at z 2 or -2.
    // Lane 1 is open to the south. From there to the south end of lane 6: 6 lanes of 4 m and 5 turns of 0.8 m = 28 m, and
    // 12.6 m from (12.4, -2) to the shrine = 40.6 m. Straight, from (16.4, -2): 16.5 m. That is 24 m longer (at most 15).
    const between = Array.from({ length: 5 }, (_, i) => { const x = 12.79 + 0.8 * i; return stone(10 + i, i % 2 ? box3(x, -1, -1.61, x + 0.02, 5, 2.39) : box3(x, -1, -2.39, x + 0.02, 5, 1.61)); });
    const shell = [stone(1, box3(11.99, -1, -2.39, 12.01, 5, 2.41)), stone(2, box3(16.79, -1, -2.39, 16.81, 5, 2.41)), stone(3, box3(12.01, -1, 2.39, 16.79, 5, 2.41))];
    const south = stone(4, box3(12.79, -1, -2.41, 16.81, 5, -2.39)), wide = box3(12, -1, -2.5, 17, 3, 2.5);
    expect(shrineZoneProblems(world([...shell, ...between, south], [wide]))).toEqual([expect.stringMatching(/activation zone 0 arms it from where the way to it is too long \(\d+\.\d m, 1[5-9]\.\d m more than the straight line; at most 15\), at \(/)]);
    // without the south wall every lane opens to the south: 4.5 m down his own lane, then straight
    expect(shrineZoneProblems(world([...shell, ...between], [wide]))).toEqual([]);
  });
  // A CORRIDOR ONLY THE SECOND PASS SEES: the whole ground between the zone (x 12 to 16) and the shrine is blocked from x 6 to 12.5 by two
  // blocks 5 m high, out to z ±40 (the ground looked at ends at ±12), with one straight corridor between them, 6.5 m long, 6 m of it
  // beyond the zone's edge. Its walls stand at z -0.22 and 0.52, 74 cm apart: his centre (he is 70 cm wide) has 4 cm, z 0.13 to 0.17. The
  // grid's points stand at z 0 and 0.25, so none is in the corridor, and none of its links spans it (1 m at most; 2.5 m down a fall, and
  // there is none: the blocks' tops are out of his reach). So the grid's flood ends at the west mouth, over 5 m from the zone, no place of
  // the zone has a first link onto it, and whatever is found is the second pass's.
  const corridor = (z0 = -0.22, z1 = 0.52) => [stone(1, box3(6, -1, -40, 12.5, 5, z0)), stone(2, box3(6, -1, z1, 12.5, 5, 40))];
  it('a corridor 74 cm wide from the zone to the shrine, the only way, between the grid\u2019s points: fine, and the REAL player walks it', () => {
    const L = world(corridor(), [zone]);
    expect(shrineZoneProblems(L)).toEqual([]);
    // (`world` has all that the simulation and the player read of a level: its other lists are optional)
    const sim = new Sim(L), p = createPlayer({ spawn: { x: 14, y: 0, z: 0.15 }, yaw: -Math.PI / 2 });
    sim.add(p);
    for (let i = 0; i < 10; i++) sim.step(emptyInput(), FIXED_DT);
    // straight along its middle, out at the west mouth (all of him is past it at x 5.65), and to the shrine
    const drive = driveRoute(sim, p, [{ x: 14, z: 0.15 }, { x: 4, z: 0.15 }, { x: 0, z: 0 }], { legTimeout: 6, arrive: 0.4 });
    expect(drive.failure).toBeNull();
    expect(Math.hypot(p.pos.x, p.pos.z)).toBeLessThan(0.5);
    expect(Math.abs(p.pos.y)).toBeLessThan(0.1);
  });
  it('the same corridor with a wall across its middle, or 68 cm wide: reported', () => {
    // (the grid's flood misses the open corridor just as it misses these two: it is the second pass that tells them apart)
    const far = [expect.stringMatching(/activation zone 0 arms it from the far side of a wall \(wall\)/)];
    expect(shrineZoneProblems(world([...corridor(), stone(3, box3(9, -1, -0.22, 9.4, 5, 0.52))], [zone]))).toEqual(far);
    // walls at z -0.19 and 0.49, about the same middle: he is 2 cm too wide
    expect(shrineZoneProblems(world(corridor(-0.19, 0.49), [zone]))).toEqual(far);
  });
  it('a corridor 74 cm wide that winds, most of it outside the zone, over 15 m longer than the straight line: reported as too long', () => {
    // Six lanes along z, 74 cm wide, with walls 2 cm thick between them: their middles at x 8.10, 8.86 … 11.90 (0.76 apart), his centre
    // within 2 cm of them: x 8.08 to 8.12, 8.84 to 8.88, 9.60 to 9.64, 10.36 to 10.40, 11.12 to 11.16, 11.88 to 11.92. Inside, z runs from
    // -2.49 to 2.49, and the walls stop 74 cm short of an end, at z 1.75 or -1.75, by turns: he turns at z 2.10 to 2.14 or -2.14 to -2.10.
    // No multiple of 0.25 is in any of these, so no point of the grid is in there, and by the grid alone the zone has NO way at all: that it
    // is reported as too long, not as a far side, is the second pass's. Blocks close the ground north and south of the lanes.
    // The zone begins at x 11.5: only the last lane is in it. That lane opens to the east at its south end, the first one to the west.
    // From that lane's middle, (11.9, 0), its turn to the next one is at the north end: 2.1 m to it, five turns of 0.76 m and the other
    // five lanes of 4.24 m, down to the first one's mouth: 2.1 + 3.8 + 21.2 = 27.1 m, and 8.4 m from
    // (8.1, -2.12) to the shrine = 35.5 m. Straight: 11.9 m. That is about 23.6 m longer (at most 15), less a little at the corners.
    const lanes = Array.from({ length: 5 }, (_, i) => { const x = 8.47 + 0.76 * i; return stone(10 + i, i % 2 ? box3(x, -1, -1.75, x + 0.02, 5, 2.49) : box3(x, -1, -2.49, x + 0.02, 5, 1.75)); });
    const shell = [stone(1, box3(7.71, -1, 2.49, 12.29, 5, 40)), stone(2, box3(7.71, -1, -40, 12.29, 5, -2.49)), stone(3, box3(7.71, -1, -1.75, 7.73, 5, 2.49)), stone(4, box3(12.27, -1, -1.75, 12.29, 5, 2.49))];
    expect(shrineZoneProblems(world([...shell, ...lanes], [box3(11.5, -1, -2, 16, 3, 2)]))).toEqual([expect.stringMatching(/activation zone 0 arms it from where the way to it is too long \(3\d\.\d m, 2\d\.\d m more than the straight line; at most 15\), at \(11\.9, /)]);
  });
  it('the second zone is checked as well as the first; a zone nobody can stand in is reported', () => {
    expect(shrineZoneProblems(world([across(8, 8.4)], [box3(-3, -1, -1, -1, 3, 1), zone]))).toEqual([expect.stringMatching(/activation zone 1 arms/)]);
    expect(shrineZoneProblems(world([], [box3(12, 5, -2, 16, 8, 2)]))).toEqual([expect.stringMatching(/zone 0 holds no place to stand/)]);
  });
  it('the level rule reports them', () => {
    expect(shrineBarrierProblems(world([across(8, 8.4)], [zone]))).toHaveLength(1);
  });
});

describe('the one exception: the Fort shrine by the sakura maze\u2019s toll gate', () => {
  const SEEDS = [1, 2, 3], T = { timeout: 600_000 }, [X, Z] = SAKURA_MAZE.shrines.fort;
  const built = new Map<string, Level>();
  const journey = (seed: number, maze: boolean): Level => {
    const key = `${seed} ${maze}`, had = built.get(key);
    if (had) return had;
    const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
    SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = maze;
    try {
      const level = buildJourney(seed);
      built.set(key, level);
      return level;
    } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
  };
  const fortOf = (level: Level) => level.checkpoints.find((c) => c.shrine && c.name === 'Fort shrine')!;
  /** the level with this one shrine only, `dx`, `dz` from its place (on the ground there), under this name */
  const only = (level: Level, dx = 0, dz = 0, name = 'Fort shrine'): Level => {
    const s = fortOf(level), x = s.pos.x + dx, z = s.pos.z + dz;
    return { ...level, checkpoints: [{ ...s, name, pos: { x, y: new PhysicsWorld(level).terrainHeight(x, z) + 0.02, z } }] };
  };
  const WHOLE = /the far side of a (gate|wall) .*\(≥ 5\)$/;

  it.each(SEEDS)('seed %i, the maze on: the level passes, though the far side of the gate is nearer than 5 m', (seed) => {
    const level = journey(seed, true), s = fortOf(level), near = farPatches(level).filter((p) => p.shrineId === s.id);
    console.log(`BARRIERS seed ${seed}, by the toll gate: ${near.map((p) => `${p.kind} (${p.by}) ${p.dist.toFixed(3)} m off, ${p.dy.toFixed(1)} m up, at (${p.at.x.toFixed(2)}, ${p.at.z.toFixed(2)})`).join('; ') || 'nothing within 5 m'}`);
    expect([s.pos.x, s.pos.z]).toEqual([X, Z]);
    // (without the exception it would fail; and the exception lets by the gate and its wall, nothing else)
    expect(near.length).toBeGreaterThan(0);
    expect(near.filter((p) => p.kind !== 'gate' && p.kind !== 'wall').map((p) => farPatchProblem(p))).toEqual([]);
    expect(near.filter((p) => p.counts).map((p) => farPatchProblem(p)), 'saves through the bars').toEqual([]);
    expect(shrineBarrierProblems(level)).toEqual([]);
  }, T.timeout);

  it.each([[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]])('moved by (%f, %f) m it is held to the 5 m again', (dx, dz) => {
    const level = journey(1, true);
    expect(shrineBarrierProblems(only(level))).toEqual([]);
    expect(shrineBarrierProblems(only(level, dx, dz))).toContainEqual(expect.stringMatching(WHOLE));
  }, T.timeout);

  it('the gate\u2019s bar and wall 0.3 m nearer to it: under 4.05 m, so it fails', T, () => {
    const level = only(journey(1, true)), west = (b: Box3): Box3 => ({ min: { ...b.min, x: b.min.x - 0.3 }, max: { ...b.max, x: b.max.x - 0.3 } });
    const moved: Level = {
      ...level,
      solids: level.solids.map((q) => (q.tag === 'sakura-toll-wall' || q.tag === 'king-wall' ? { ...q, box: west(q.box) } : q)),
      barredGates: level.barredGates!.map((g) => (g.id === SAKURA_MAZE.gateId ? { ...g, bar: g.bar.map(west) } : g)),
    };
    expect(shrineBarrierProblems(moved)).toContainEqual(expect.stringMatching(/the far side of a (gate|wall) .*\(≥ 4\.05\)$/));
  });

  it('another shrine on the very same spot fails', T, () => {
    expect(shrineBarrierProblems(only(journey(1, true), 0, 0, 'Pond shrine'))).toContainEqual(expect.stringMatching(WHOLE));
  });

  it.each(SEEDS)('seed %i, the maze off: nothing changes, and today\u2019s Fort shrine keeps the whole rule', (seed) => {
    const level = journey(seed, false), { x, y, z } = fortOf(level).pos;
    expect(Math.hypot(x - X, z - Z)).toBeGreaterThan(1);
    expect(shrineBarrierProblems(level)).toEqual([...farPatches(level).map((p) => farPatchProblem(p)), ...shrineZoneProblems(level)]);
    // (a wall whose far side is some 4.5 m off: by the toll gate it would be let by, here it is not)
    const alone = only(level), walled: Level = { ...alone, solids: [...alone.solids, stone(990_001, box3(x + 4, y - 6, z - 25, x + 4.1, y + 6, z + 25), 'planted')] };
    const p = farPatches(walled).find((q) => q.by === 'planted')!;
    expect(p.dist).toBeGreaterThan(4.05);
    expect(p.dist).toBeLessThan(BARRIER_CLEAR);
    expect(shrineBarrierProblems(walled)).toContainEqual(expect.stringMatching(/\(planted\).*\(≥ 5\)$/));
  }, T.timeout);
});

// THE REVIEWER'S POSITIVE CONTROL for the 74 cm corridor (#570), as he wrote it: before the solids' lines were followed all the way to the
// shrine, 22 of the zone's 55 standing places were reported, though the real player walks out of it to the shrine in 61 ticks.
describe('a walkable corridor 74 cm wide, two bare walls that go on well past the zone', () => {
  function corridor(): Level {
    const level = makeTestLevel();
    level.terrain = terrainFromFn(-24, -24, 1, 65, 65, () => 0);
    level.forts = [];
    level.barredGates = [];
    level.zones = [];
    level.rivers = [];
    level.solids = [
      { id: 1, box: box3(2, -1, -0.40, 10, 5, -0.32), material: 'stone', tag: 'wall' },
      { id: 2, box: box3(2, -1, 0.42, 10, 5, 0.50), material: 'stone', tag: 'wall' },
    ];
    // Clear width 0.74 m. The 0.70 m body can center at z=0.05.
    // The walls continue to x=2, well beyond the zone's south/west end at x=8.
    level.checkpoints = [{ id: 1, name: 'Control', pos: { x: 0, y: 0, z: 0 }, shrine: true, activateZones: [box3(8, -1, -0.2, 9, 3, 1)] }];
    return level;
  }
  it('the real player walks it from the zone to the shrine', () => {
    const sim = new Sim(corridor()), yaw = -Math.PI / 2, player = createPlayer({ spawn: { x: 8.25, y: 0, z: 0.05 }, yaw });
    sim.add(player);
    for (let tick = 0; tick < 180 && player.pos.x > 0.25; tick++) sim.step(scriptedInput(['forward'], [], [], yaw), FIXED_DT);
    expect(Math.hypot(player.pos.x, player.pos.z)).toBeLessThan(0.25);
    expect(player.view().grounded).toBe(true);
  });
  it('the level check accepts the zone', () => {
    expect(shrineZoneProblems(corridor())).toEqual([]);
  });
});
