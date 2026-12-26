// THE GUARD BOXES on the built journey: a box may never look like an invisible wall. Every guard's post lies inside his box with
// room for his body, and wherever the box, not a wall, would stop him on ground he can walk to, that opening is a doorway or a
// gap of at most 4 m (the Mechanics Lead's condition). Applies to every `guardBox` on the level, whoever adds it.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn } from '../../../core/contract';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { buildJourney } from '../../ascent/journey';
import { GUARD_BOXES } from './garrison';
import { HALL_FIRST } from './hallIsFirst';
import { asBuilt } from './lift.testkit';
import { TEMPLE_COURT_ON } from './templeCourt';

const T = { timeout: 1_800_000 };
const CELL = 0.25, STEP = 0.5, MAX_GAP = 4;

/** The stretches of `e`'s box edge, on the floor he can walk to from his post, where only the box stops him. */
function openings(ph: PhysicsWorld, e: EnemySpawn): { side: string; at: number; from: number; to: number }[] {
  const b = e.guardBox!, r = e.class === 'heavy' ? 0.5 : 0.35;
  const free = (x: number, y: number, z: number) => ph.isFree(box3(x - r, y + STEP, z - r, x + r, y + 1.7, z + r)) && ph.terrainHeight(x, z) < y + STEP;
  const seen = new Map<string, [number, number, number]>();
  const key = (i: number, j: number, y: number) => `${i},${j},${Math.round(y * 2)}`;
  const queue: [number, number, number][] = [[0, 0, e.pos.y]];
  seen.set(key(0, 0, e.pos.y), [0, 0, e.pos.y]);
  const px = (i: number) => e.pos.x + i * CELL, pz = (j: number) => e.pos.z + j * CELL;
  const inside = (x: number, z: number) => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z;
  const edge = new Map<string, Set<number>>();
  while (queue.length) {
    const [i, j, y] = queue.shift()!;
    for (const [di, dj, side] of [[1, 0, '+x'], [-1, 0, '-x'], [0, 1, '+z'], [0, -1, '-z']] as const) {
      const x = px(i + di), z = pz(j + dj);
      if (!inside(x, z)) {
        // only the box stops him here if his body could go on a body's width further
        const ok = [1, 2, 3, 4].every((k) => free(px(i + di * k), y, pz(j + dj * k)));
        if (ok) { const s = edge.get(side) ?? new Set<number>(); s.add(di ? j : i); edge.set(side, s); }
        continue;
      }
      const g = ph.groundHeight(x, z, y + STEP).y;
      if (Math.abs(g - y) > STEP || !free(x, g, z)) continue;
      const k = key(i + di, j + dj, g);
      if (!seen.has(k)) { seen.set(k, [i + di, j + dj, g]); queue.push([i + di, j + dj, g]); }
    }
  }
  const out: { side: string; at: number; from: number; to: number }[] = [];
  for (const [side, set] of edge) {
    const ks = [...set].sort((a, c) => a - c), along = side.endsWith('x') ? pz : px;
    let a = ks[0], last = ks[0];
    const flush = () => out.push({ side, at: side === '+x' ? b.max.x : side === '-x' ? b.min.x : side === '+z' ? b.max.z : b.min.z, from: +(along(a) - r).toFixed(2), to: +(along(last) + r).toFixed(2) });
    for (const k of ks.slice(1)) { if (k > last + 1) { flush(); a = k; } last = k; }
    flush();
  }
  return out;
}

describe('guard boxes', () => {
  it('hold their posts with room for the body, and stop a guard only in openings of at most 4 m', T, () => {
    const L = asBuilt(() => buildJourney(1)), ph = new PhysicsWorld(L);
    const boxed = L.spawns.enemies.filter((e) => e.guardBox && (e.groupId ?? 0) >= 500);
    expect(boxed.map((e) => e.id).sort()).toEqual(TEMPLE_COURT_ON.on ? [3021] : [3021, 3031, 3032, 3047]); // (the Garden of the Four Seasons stands where 3031, 3032 and 3047 were)
    // // (reds only: a boxed heavy could be burned from the doorway for nothing)
    expect(boxed.every((e) => (e.class ?? 'blade') === 'blade')).toBe(true);
    const [hx0, hz0, hx1, hz1] = HALL_FIRST.hall; // (3021 keeps to the audience hall's floor: hallFirst.test.ts)
    for (const e of boxed) {
      const b = e.guardBox!, r = e.class === 'heavy' ? 0.5 : 0.35;
      expect(b, `${e.id}`).toEqual(e.groupId === HALL_FIRST.red.group ? box3(hx0, 60, hz0, hx1, 90, hz1) : GUARD_BOXES[e.groupId!]);
      expect(e.pos.x - r >= b.min.x && e.pos.x + r <= b.max.x && e.pos.z - r >= b.min.z && e.pos.z + r <= b.max.z, `${e.id} at (${e.pos.x}, ${e.pos.z})`).toBe(true);
      const gaps = openings(ph, e);
      console.log(`GUARD ${e.id} ${e.class}: ${gaps.map((g) => `${g.side} ${g.at}: ${g.from}…${g.to}`).join(' | ')}`);
      expect(gaps.filter((g) => g.to - g.from > MAX_GAP), `${e.id}`).toEqual([]);
    }
  });
});
