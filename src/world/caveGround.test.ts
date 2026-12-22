// THE CAVE'S FLOOR BEHIND THE WATCHTOWER (caveGround.ts; seeds 1–3, the long form 1–12): off, the level as it was; on, only its nine
// vertices, all at one height, no water there, and no id moves.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { CAVE_GROUND as C, CAVE_GROUND_LAST as LAST, CAVE_GROUND_ON } from './caveGround';
import { longForm } from './journey/mode';
import { SAKURA_MAZE_ON } from './journey/sakuraMaze';
import { SAKURA_GROUND_ON } from './sakuraGround';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const build = (seed: number, cave: boolean): Level => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on];
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = [true, true, cave];
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on, CAVE_GROUND_ON.on] = was; }
};
const finds = (lv: Level) => (lv as Level & { finds?: { id: number }[] }).finds ?? [];
/** everything that is the cave's own */
const own = (lv: Level) => [...lv.solids.filter((q) => q.tag?.startsWith('cave-')), ...lv.decor.filter((q) => q.tag === 'cave-candle'), ...(lv.paths ?? []).filter((q) => q.id === 'sakura-cave-way'), ...finds(lv).filter((q) => q.id === 9301)];

describe('the floor of the cave behind the watchtower', () => {
  it.each(SEEDS)('seed %i: nine vertices at one height, and nothing else', (seed) => {
    const off = build(seed, false);
    expect(LAST.cells, 'off: nothing dug').toBe(0);
    expect(own(off), 'off: nothing of the cave stands').toEqual([]);
    const on = build(seed, true), { cells, cleared, kept } = LAST, t = on.terrain, a = new PhysicsWorld(off), b = new PhysicsWorld(on);
    // (roof 4, sides 4, boulders 2, the find's stone; the candle, the trail, the find)
    expect(own(on)).toHaveLength(14);

    const moved: string[] = [], was: string[] = [];
    for (let i = 0; i < t.heights.length; i++) {
      if (Math.abs(t.heights[i] - off.terrain.heights[i]) < 1e-9) continue;
      const x = t.originX + (i % t.cols) * t.cellSize, z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
      moved.push(`${x},${z}`);
      was.push(`(${x}, ${z}) ${off.terrain.heights[i].toFixed(2)}`);
      expect(Math.abs(t.heights[i] - C.y), `(${x}, ${z}) at ${t.heights[i].toFixed(3)}`).toBeLessThan(0.01);
    }
    expect(moved.sort()).toEqual(C.x.flatMap((x) => C.z.map((z) => `${x},${z}`)).sort());
    // (its cells reach one vertex past them on every side)
    for (let x = C.x[0] - 2; x <= C.x[2] + 2; x += 0.5) for (let z = C.z[0] - 2; z <= C.z[2] + 2; z += 0.5) for (const w of [a, b]) expect(w.waterAt(x, z), `water at (${x}, ${z})`).toBeNull();

    // NO ID MOVES: up to the maze's own first piece every solid that stands in both is the same one (after it come the maze's, which grows round
    // the cave), and every enemy and pickup keeps his number and place
    const first = off.solids.find((q) => q.tag === 'sakura-water-wall')!.id, had = new Map(off.solids.map((q) => [q.id, q]));
    expect(on.solids.find((q) => q.tag === 'sakura-water-wall')!.id, 'the maze is numbered from the same id').toBe(first);
    const early = on.solids.filter((q) => q.id < first && q.id !== kept);
    expect(early.filter((q) => { const p = had.get(q.id); return !p || p.tag !== q.tag || p.material !== q.material || JSON.stringify(p.box) !== JSON.stringify(q.box); }).map((q) => `${q.id} ${q.tag ?? q.material}`)).toEqual([]);
    const posts = (lv: Level) => [...lv.spawns.enemies, ...(lv.pickups ?? [])].map((q) => `${q.id} ${JSON.stringify(q.pos)}`);
    expect(posts(on)).toEqual(posts(off));
    const h = (x: number) => b.terrainHeight(x, -70).toFixed(2);
    console.log(`THE CAVE'S FLOOR seed ${seed}: ${cells} vertices, before ${was.join(' ')}; along z -70 now: x 68 ${h(68)}, 70 ${h(70)}, 72 ${h(72)}, 73 ${h(73)}, 74 ${h(74)}, 76 ${h(76)} | taken away: ${cleared?.solids.map((q) => `${q.id} ${q.tag}`).join(', ') || 'none'}; decor ${cleared?.decor ?? 0}; kept ${kept}; structures on it ${cleared?.structures.join(', ') || 'none'}`);
    expect(cleared?.structures ?? []).toEqual([]);
  }, 400_000);
});
