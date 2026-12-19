// THE SHOGUN'S HALL IS SEALED (ARENA-LOCK): with its doors shut (`Fort.gate`) and every seal shut, the reach closure from
// its floor reaches nothing outside the hall's box — 8.6 m walls, a ceiling slab, the doorway under its lintel. Two
// model rules make it so (the survey's false ways out): a top is never landed on from BELOW it (the beams → the roof),
// and an overhead underside caps a jump's rise. Mutation: the doors left open — the court is reached.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildAscent } from './build';
import { reachClosure } from './closure';
import { ASCENT } from './layout';

function outsideHall(l: Level, shut: boolean): number {
  const B = ASCENT.bounds;
  const f = l.forts[3];
  const c = f.courtyard;
  const starts: { x: number; z: number; y: number }[] = [];
  for (let x = c.min.x + 1; x < c.max.x; x += 3)
    for (let z = c.min.z + 1; z < c.max.z; z += 3)
      if (!l.solids.some((q) => x > q.box.min.x - 0.5 && x < q.box.max.x + 0.5 && z > q.box.min.z - 0.5 && z < q.box.max.z + 0.5 && q.box.min.y < c.min.y + 2)) starts.push({ x, z, y: c.min.y + 0.5 });
  const cl = reachClosure(l, { x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1 }, starts, [...l.forts.flatMap((q) => q.seal ?? []), ...(shut && f.gate ? [f.gate] : [])]);
  const bd = f.bounds;
  return cl.nodes.filter((n, i) => cl.reached[i] && (n.x < bd.min.x - 0.5 || n.x > bd.max.x + 0.5 || n.z < bd.min.z - 0.5 || n.z > bd.max.z + 0.5)).length;
}

describe("the Shogun's hall, doors shut", () => {
  for (const seed of [1, 2])
    it(`seed ${seed}: the closure from its floor reaches nothing outside the hall`, { timeout: 300_000 }, () => {
      expect(outsideHall(buildAscent(seed), true)).toBe(0);
    });
  it('the rule bites: with the doors open the court outside is reached', { timeout: 300_000 }, () => {
    expect(outsideHall(buildAscent(1), false)).toBeGreaterThan(100);
  });
});
