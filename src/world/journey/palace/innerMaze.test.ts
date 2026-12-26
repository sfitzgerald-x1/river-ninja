// THE FORTRESS's INDOOR MAZE, STAGE 1 (`innerMaze.ts`), on the finished level of seed 1, built once: its share of the solids, its copings, its shrine
// beside the untouched sanmon shrine, and the real player on foot from before the open gate through every room to gate 1, and up to the beams.
import { beforeAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { createPlayer } from '../../../mechanics/player';
import { buildJourney } from '../../ascent/journey';
import { BODY } from '../../metrics';
import { slideTopProblems } from '../../slideTop';
import { palaceLift } from './graph';
import { INNER_MAZE as M, type MazeRect } from './innerMaze';

const T = 600_000;
let L: Level, ph: PhysicsWorld, up: number, floor: number;
beforeAll(() => {
  L = buildJourney(1);
  ph = new PhysicsWorld(L);
  up = palaceLift(L);
  floor = M.floor + up;
}, T);

const body = (x: number, y: number, z: number, r: number = BODY.player.radius) => box3(x - r, y + 0.02, z - r, x + r, y + BODY.player.height, z + r);
const within = (r: MazeRect, p: { x: number; z: number }) => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1;

/** the real player on foot, forward only, from the first point to each next one; the places he was at, and where he stopped short */
function walk(way: readonly (readonly [number, number])[], y: number): { at: { x: number; y: number; z: number }[]; stopped: string | null } {
  const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] } }), p = createPlayer({ spawn: { x: way[0][0], y: y + 0.02, z: way[0][1] }, yaw: 0 });
  sim.add(p);
  const at: { x: number; y: number; z: number }[] = [];
  for (const [x, z] of way.slice(1)) {
    let n = 0;
    for (; n < 900 && Math.hypot(x - p.pos.x, z - p.pos.z) > 0.4; n++) {
      const i = emptyInput();
      i.cameraYaw = yawOf({ x: x - p.pos.x, y: 0, z: z - p.pos.z });
      // (the last metre slowly: he runs 9 m/s and would circle the point)
      i.move = { x: 0, y: Math.hypot(x - p.pos.x, z - p.pos.z) < 1.5 ? 0.4 : 1 };
      i.down.forward = true;
      sim.step(i, FIXED_DT);
      at.push({ ...p.pos });
    }
    if (n === 900) return { at, stopped: `on the way to (${x}, ${z}) at (${p.pos.x.toFixed(2)}, ${(p.pos.y - up).toFixed(2)}, ${p.pos.z.toFixed(2)})` };
  }
  return { at, stopped: null };
}

describe("the fortress's indoor maze, stage 1", () => {
  it('stays in its share of solids', () => {
    const mine = L.solids.filter((s) => s.tag?.startsWith('maze-')).length;
    console.log(`INNER MAZE: ${mine} solids of its own, ${L.solids.length} on the map`);
    expect(mine).toBeGreaterThan(80);
    expect(mine).toBeLessThanOrEqual(220);
    expect(L.solids.length).toBeLessThanOrEqual(8100);
  });

  it('its copings pass the slide-off rules', () => {
    expect(L.solids.filter((s) => s.tag === 'maze-roof' && s.slideTop).length).toBe(4);
    expect(slideTopProblems(L)).toEqual([]);
  });

  it('its shrine stands free on the floor, and the sanmon shrine where it was', () => {
    const inner = L.checkpoints.filter((c) => c.id === M.shrine.id), sanmon = L.checkpoints.filter((c) => c.id === 22);
    expect(inner).toHaveLength(1);
    expect(inner[0]).toMatchObject({ shrine: true, name: 'Inner Keep shrine', pos: { x: -5.5, y: floor, z: 762.5 } });
    const { x, y, z } = inner[0].pos;
    expect(ph.groundHeight(x, z, y + 0.5).y).toBeCloseTo(y, 3);
    expect(ph.isFree(body(x, y, z))).toBe(true);
    expect(sanmon).toHaveLength(1);
    expect(sanmon[0]).toMatchObject({ shrine: true, name: 'Sanmon shrine', pos: { x: 30, y: 68 + up, z: 797 } });
    // (he comes to them in this order: `previousShrinePos` reads the list's)
    expect(L.checkpoints.indexOf(inner[0])).toBeLessThan(L.checkpoints.indexOf(sanmon[0]));
  });

  it('every room is level, and nobody is posted in a wall', () => {
    const off: string[] = [];
    for (const r of Object.values(M.rooms)) for (let x = r.x0 + 0.1; x < r.x1; x += 0.5) for (let z = r.z0 + 0.1; z < r.z1; z += 0.5) {
      const flight = (within(M.doors.entry, { x, z: 752.5 }) && z < 755) || (within(M.doors.exit, { x, z: 787.5 }) && z > 784);
      const y = ph.groundHeight(x, z, floor + 0.05).y;
      if (!flight && Math.abs(y - floor) > 1e-3) off.push(`${r.name} (${x.toFixed(1)}, ${z.toFixed(1)}): ${(y - up).toFixed(2)}`);
    }
    expect(off).toEqual([]);
    const { outer: O } = M, posted = L.spawns.enemies.filter((e) => within(O, e.pos));
    expect(posted.length).toBe(6);
    expect(posted.filter((e) => !ph.isFree(body(e.pos.x, e.pos.y, e.pos.z, 0.5)) || Math.abs(ph.groundHeight(e.pos.x, e.pos.z, e.pos.y + 0.5).y - e.pos.y) > 0.01).map((e) => e.id)).toEqual([]);
  });

  it('the real player walks in at the open gate and through every room to gate 1', () => {
    // (from the middle of the gate's opening, x 24 … 28: (29, 750) lies inside the gatehouse's east post)
    const { at, stopped } = walk([[26, 746], ...M.way, [28, 789]], 63 + up);
    expect(stopped).toBeNull();
    const R = M.rooms, order: MazeRect[] = [R.entry, R.guard, R.stores, R.gallery, R.beams, R.shrine, R.armoury, R.knights, R.exit];
    const first = order.map((r) => at.findIndex((p) => within(r, p)));
    expect(first.every((n) => n >= 0)).toBe(true);
    expect(first).toEqual([...first].sort((a, b) => a - b));
    const end = at[at.length - 1];
    expect(end.z).toBeGreaterThan(788.5);
    expect(Math.abs(end.y - 68 - up)).toBeLessThan(0.25);
  }, T);

  it('the real player walks up the side stair to the first beam, and from it to the gallery', () => {
    const S = M.sideStair, low = (S.z0 + S.mid) / 2, high = (S.mid + S.z1) / 2, beam = (M.beam.zs[0][0] + M.beam.zs[0][1]) / 2;
    const { at, stopped } = walk([[6, low], [-1.25, low], [-1.25, high], [3.5, high], [3.6, beam], [12, beam], [20.7, beam], [20.7, 770]], floor);
    expect(stopped).toBeNull();
    expect(at.some((p) => p.z > 758 && Math.abs(p.y - M.beam.top - up) < 0.02)).toBe(true);
    expect(at[at.length - 1].y).toBeCloseTo(M.loft.top + up, 1);
  }, T);
});
