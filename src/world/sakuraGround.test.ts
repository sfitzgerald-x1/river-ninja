// THE GULLY UNDER THE SAKURA MAZE'S TRAIL, FILLED (sakuraGround.ts; SEEDS=1,2,…): off, the level as it was; on, only its own boxes, only
// raised, no water in it; the trail runs level over it; nothing taken away but what stood on the filled ground.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { SAKURA_MAZE_ON, sakuraTrail } from './journey/sakuraMaze';
import { SAKURA_GROUND as S, SAKURA_GROUND_LAST as LAST, SAKURA_GROUND_ON } from './sakuraGround';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const SEEDS = env.SEEDS ? env.SEEDS.split(',').map(Number) : [1];
const build = (seed: number, ground: boolean): Level => {
  const was = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
  [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = [true, ground];
  try { return buildJourney(seed); } finally { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = was; }
};

describe('the gully under the sakura maze', () => {
  it('goes on and off with the maze', () => expect(SAKURA_GROUND_ON.on).toBe(SAKURA_MAZE_ON.on));
  it.each(SEEDS)('seed %i: filled level with its surroundings, and nothing else', (seed) => {
    const off = build(seed, false), on = build(seed, true), t = on.terrain, a = new PhysicsWorld(off), b = new PhysicsWorld(on), R = S.boxes[0], pit = S.boxes[1];
    let [cells, most, volume] = [0, 0, 0];
    // (the lookup does find the stream, west of the boxes)
    expect(Array.from({ length: 40 }, (_, k) => a.waterAt(10 + k * 0.6, -150)).some((q) => q !== null)).toBe(true);
    for (let i = 0; i < t.heights.length; i++) {
      const d = t.heights[i] - off.terrain.heights[i];
      if (Math.abs(d) < 1e-9) continue;
      const x = t.originX + (i % t.cols) * t.cellSize, z = t.originZ + Math.floor(i / t.cols) * t.cellSize;
      expect(d, `(${x}, ${z}) is only ever raised`).toBeGreaterThan(0);
      expect(S.boxes.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1), `(${x}, ${z}) inside a box`).toBe(true);
      expect(a.waterAt(x, z), `water at (${x}, ${z})`).toBeNull();
      cells++; most = Math.max(most, d); volume += d * t.cellSize ** 2;
    }
    const steep = (w: PhysicsWorld) => {
      let worst = 0;
      const line = sakuraTrail();
      for (let i = 1; i < line.length; i++) for (let k = 0; k < 8; k++) {
        const x = line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * k) / 8, z = line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * k) / 8;
        if (x < R.x0 || x > 52 || z < R.z0 - 2 || z > R.z1 + 4) continue;
        worst = Math.max(worst, (Math.atan(Math.hypot(w.terrainHeight(x + 0.5, z) - w.terrainHeight(x - 0.5, z), w.terrainHeight(x, z + 0.5) - w.terrainHeight(x, z - 0.5))) * 180) / Math.PI);
      }
      return worst;
    };
    /** hollows beside the trail: under both sides, across z, within 4 m (the rect's fixed edge itself is the old ground) */
    const wedges = (w: PhysicsWorld) => {
      const out: string[] = [];
      for (let x = R.x0 + 2; x <= 52; x += 1) for (let z = R.z0; z <= R.z1; z += 1) {
        if (Math.min(...sakuraTrail().map((q) => Math.hypot(q[0] - x, q[1] - z))) > 6) continue;
        const h = (dz: number) => w.terrainHeight(x, z + dz), d = Math.min(Math.max(h(2), h(4)), Math.max(h(-2), h(-4))) - h(0);
        if (d > 0.35) out.push(`(${x}, ${z}) ${d.toFixed(2)}`);
      }
      return out;
    };
    /** the deepest hollow left in the pit's box, under both sides, across z, within 4 m */
    const deepest = (w: PhysicsWorld) => {
      let d = 0;
      for (let x = pit.x0 + 2; x < pit.x1; x += 2) for (let z = pit.z0 + 2; z < pit.z1; z += 2) { const h = (dz: number) => w.terrainHeight(x, z + dz); d = Math.max(d, Math.min(Math.max(h(2), h(4)), Math.max(h(-2), h(-4))) - h(0)); }
      return d;
    };
    const has = (lv: Level) => new Set(lv.solids.map((q) => q.id)), gone = off.solids.filter((q) => !has(on).has(q.id));
    const [s0, s1, w0, w1] = [steep(a), steep(b), wedges(a), wedges(b)];
    console.log(`GULLY seed ${seed}: ${cells} vertices, up to +${most.toFixed(2)} m, ${volume.toFixed(0)} m³ | trail ${s0.toFixed(0)}° → ${s1.toFixed(0)}° | wedge points ${w0.length} → ${w1.length} ${w1.slice(0, 4).join(' ')} | the pit ${deepest(a).toFixed(1)} → ${deepest(b).toFixed(1)} m | taken away: ${LAST.cleared?.solids.map((q) => `${q.id} ${q.tag}`).join(', ') || 'none'}; logs ${LAST.logs.join(', ') || 'none'}; kept ${LAST.kept}; structures on it ${LAST.cleared?.structures.join(', ') || 'none'}; solids ${off.solids.length} → ${on.solids.length}, gone by id ${gone.length}`);
    expect(LAST.cleared?.structures ?? []).toEqual([]);
    expect(s1).toBeLessThanOrEqual(13.5);
    expect(w1).toEqual([]);
    expect(deepest(b)).toBeLessThan(1);
    if (!cells) expect(JSON.stringify(on.solids)).toBe(JSON.stringify(off.solids));
  }, 400_000);
});
