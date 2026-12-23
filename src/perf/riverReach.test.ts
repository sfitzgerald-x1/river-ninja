// waterAt (core/physics.ts) leaves out a river none of whose segments can reach the place. Here on the built levels: every answer must be
// that of working every river out. (Random rivers, and rivers edited in place: core/waterEdit.test.ts)
import { expect, it } from 'vitest';
import { PhysicsWorld, riverSample } from '../core/physics';
import { buildJourney } from '../world';

it("the journey's own rivers, seeds 1 to 3: beside every point of theirs, on the edge and to either side of it", () => {
  for (const seed of [1, 2, 3]) {
    const level = buildJourney(seed);
    const w = new PhysicsWorld(level);
    let wet = 0;
    for (const r of level.rivers)
      r.points.forEach((p, i) => {
        for (let k = 0; k < 8; k++)
          for (const far of [0, 0.5, 1 - 1e-9, 1, 1 + 1e-9, 1.2, 3]) {
            const d = (r.widths[i] / 2) * far;
            const x = p.x + Math.cos((k * Math.PI) / 4) * d, z = p.y + Math.sin((k * Math.PI) / 4) * d;
            let want: ReturnType<PhysicsWorld['waterAt']> = null;
            for (const river of level.rivers) {
              const s = riverSample(river, x, z);
              const depth = s && s.dist <= s.halfWidth ? s.surfaceY - w.terrainHeight(x, z) : 0;
              if (s && depth > 0) { want = { surfaceY: s.surfaceY, depth, river }; break; }
            }
            const got = w.waterAt(x, z);
            if (want) wet++;
            if (got?.river !== want?.river || got?.surfaceY !== want?.surfaceY || got?.depth !== want?.depth) expect.fail(`seed ${seed}, ${x}, ${z}`);
          }
      });
    expect(wet).toBeGreaterThan(1000);
  }
}, 120_000);
