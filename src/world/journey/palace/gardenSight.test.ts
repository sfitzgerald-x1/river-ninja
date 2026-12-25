// THE GARDEN's FIRST LOOK (the Captain, 24 Dec: "Nothing may stand in the line from the top of the steps to the seal"): there the Shogun sits, and the player sees him before he goes down.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { buildJourney } from '../../ascent/journey';
import { TEMPLE_COURT_GROUND_ON } from '../../palaceGround';
import { GARDEN_PLAN as P } from './gardenPlan';
import { palaceLift } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';
import { TEMPLE_COURT_ON } from './templeCourt';

describe('from the top of the steps to the seal', () => {
  let L: Level, F = 0;
  beforeAll(() => {
    const was = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = [true, true, true];
    try { L = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = was; }
    F = P.floor + palaceLift(L);
  }, 600_000);

  /** what stands between the landing and the man on the seal, 2.5 m tall as he sits upright with his crest, 1.6 m wide */
  const between = (level: Level): string[] => {
    const ph = new PhysicsWorld(level), T = P.terrace, up = T.top - P.floor, [sx, sz] = P.seal.at, bad = new Set<string>();
    for (let x = T.down.x0 + 2; x <= T.down.x1 - 2; x++) for (const z of [T.floor.z0 + 1, T.view[1], T.floor.z1]) for (const eye of [1.6, 2.6, 3.4]) for (const dx of [-0.8, 0, 0.8]) for (const y of [0.4, 1.2, 1.9]) {
      const hit = ph.raycast({ x, y: F + up + eye, z }, { x: sx + dx, y: F + y, z: sz });
      if (hit) bad.add(`${hit.solid?.tag ?? hit.solid?.material ?? 'ground'} at (${hit.point.x.toFixed(1)}, ${hit.point.z.toFixed(1)})`);
    }
    return [...bad];
  };

  it('no stone, no trunk and no lantern', () => {
    expect(between(L)).toEqual([]);
    // THE CONTROL: a cover rock halfway
    const rock: Solid = { id: 9_999_999, material: 'rock', box: box3(30, F, 857, 32, F + 2.3, 859) };
    expect(between({ ...L, solids: [...L.solids, rock] }).length).toBeGreaterThan(0);
  }, 600_000);

  it('no crown: every tree keeps its own width from the line', () => {
    const [ax, az] = P.terrace.view, [bx, bz] = P.seal.at, dx = bx - ax, dz = bz - az;
    const near = (trees: readonly (readonly [number, number, ...unknown[]])[]) => trees.filter(([x, z]) => {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - ax - t * dx, z - az - t * dz) < 5;
    }).map(([x, z]) => `(${x}, ${z})`);
    expect(near(Object.values(P.trees).flat())).toEqual([]);
    expect(near([[31.5, 855]])).toHaveLength(1);
  });

  it('nobody else’s stone right behind his helmet: seen from the landing the nearest rock beyond him stands 3 degrees beside him or more', () => {
    const [ax, az] = P.terrace.view, to = (x: number, z: number) => Math.atan2(x - ax, z - az), him = to(...P.seal.at);
    const behind = (rocks: readonly (readonly [number, number])[]) => rocks.filter(([x, z]) => z > P.seal.at[1] && (Math.abs(to(x, z) - him) - Math.atan2(1.6, Math.hypot(x - ax, z - az))) * (180 / Math.PI) < 3);
    expect(behind(P.rocks)).toEqual([]);
    expect(behind([[31, 881]]), 'the control: where it stood').toHaveLength(1);
  });

  it('over the wall the temple stands free: from the landing no wall of the forecourt hides its front', () => {
    const hidden = (level: Level) => {
      const ph = new PhysicsWorld(level), T = P.terrace, up = T.top - P.floor, seen: number[] = [];
      // (his hall's front right under its eaves, z 935, from its west end to its east end: what lies lower the garden's own wall has always hidden)
      for (const x of [-16, -8, 0, 8, 16]) for (const y of [17.6, 18.1, 18.6]) {
        const hit = ph.raycast({ x: T.view[0], y: F + up + 2.6, z: T.view[1] }, { x, y: F + y, z: 934.5 });
        if (hit && hit.point.z < 930) seen.push(x);
      }
      return seen.length;
    };
    expect(hidden(L)).toBe(0);
    // THE CONTROL: the low walls east of the stair as high as the hall, as they stood for an hour
    const high = L.solids.map((s) => (s.tag === 'temple-wall' && s.box.min.x > 8 && s.box.max.z < 908 ? { ...s, box: box3(s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, F + 18.6, s.box.max.z) } : s));
    expect(hidden({ ...L, solids: high })).toBeGreaterThan(hidden(L));
  }, 600_000);
});
