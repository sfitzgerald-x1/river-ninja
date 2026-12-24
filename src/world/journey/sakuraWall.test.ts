// THE KING'S WALL HAS NO SLIT (the first version had one: at the corner by the water gate its two arms did not meet above the gate's masonry,
// 0.75 m wide, 4 m over the ground outside). Along its whole line, corners included, stone stands from the ground to its lowest top.
// Seeds 1–3; the long form (`JOURNEY_LONG=1`) 1–12; or SEEDS=1,2,…
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../ascent/journey';
import { SAKURA_GROUND_ON } from '../sakuraGround';
import { longForm } from './mode';
import { KING_WALL as W, SAKURA_MAZE_ON } from './sakuraMaze';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.SEEDS ? env.SEEDS.split(',').map(Number) : longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const build = (seed: number): Level => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = true;
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
};

describe("the King's wall", () => {
  it.each(SEEDS)('seed %i: closed from the hillside to the cliff, to its full height', (seed) => {
    const level = build(seed), physics = new PhysicsWorld(level);
    const stone = [...level.solids.filter((s) => s.tag === 'king-wall' || s.tag?.startsWith('sakura-toll') || s.tag?.startsWith('sakura-water')).map((s) => s.box), ...level.barredGates!.flatMap((g) => g.bar)];
    const line = [[W.runs[0].run[0], -178.75], [24.75, -178.75], [24.75, -169.5], [37.5, -169.5], [37.5, -158], [32, -158], [32, -104], [28, -104], [28, -84], [24, -84], [24, -58]], open: string[] = [];
    /** how high it has to stand here: the top of the run this place lies on (where two meet, the lower); over the two gates, the piece above them */
    const own = (x: number, z: number) => {
      const at = W.runs.filter(({ run: [a, b, c, d] }) => x >= Math.min(a, c) - 0.01 && x <= Math.max(a, c) + 0.01 && z >= Math.min(b, d) - 0.01 && z <= Math.max(b, d) + 0.01);
      return at.length ? Math.min(...at.map((r) => r.top)) : W.overGate;
    };
    let points = 0;
    const asked = new Set<number>();
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]], n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 20);
      for (let k = 0; k <= n; k++) {
        const x = a[0] + ((b[0] - a[0]) * k) / n, z = a[1] + ((b[1] - a[1]) * k) / n, g = physics.terrainHeight(x, z);
        const here = stone.filter((q) => x >= q.min.x - 0.01 && x <= q.max.x + 0.01 && z >= q.min.z - 0.01 && z <= q.max.z + 0.01);
        points++;
        const top = own(x, z);
        asked.add(top);
        for (let y = g + 0.3; y < top - 0.05; y += 0.25) if (!here.some((q) => y >= q.min.y && y <= q.max.y)) { open.push(`(${x.toFixed(2)}, ${z.toFixed(2)}) at y ${y.toFixed(1)}`); break; }
      }
    }
    console.log(`WALL seed ${seed}: ${points} places, open ${open.length}: ${open.slice(0, 4).join('; ')} … ${open.slice(-2).join('; ')}`);
    expect(open).toEqual([]);
    // (each height the data names was asked for: a run built too low cannot hide behind the lowest)
    expect([...asked].sort((a, b) => a - b)).toEqual([...new Set([...W.runs.map((r) => r.top), W.overGate])].sort((a, b) => a - b));
  }, 300_000);
});
