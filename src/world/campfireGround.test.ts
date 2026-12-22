// THE LEVEL RING OF THE CAMPFIRE's CLEARING (campfireGround.ts): off, the level as it was; on, only its own cells, no water in them, the
// shelf's foot untouched; the ring level; and what was taken away with the old ground.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { CAMPFIRE_GROUND as S, CAMPFIRE_GROUND_LAST as LAST, CAMPFIRE_GROUND_ON } from './campfireGround';
import { CAMPFIRE_ON } from './journey/campfire';
import { lateRanges } from './journey/lateOrder';
import { longForm } from './journey/mode';

const SEEDS = longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [1, 2, 3];
const build = (seed: number, on: boolean): Level => {
  const was = [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on];
  [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on] = [on, on];
  try { return buildJourney(seed); } finally { [CAMPFIRE_ON.on, CAMPFIRE_GROUND_ON.on] = was; }
};

describe('the level ring of the campfire', () => {
  it('goes on and off with the clearing', () => expect(CAMPFIRE_GROUND_ON.on).toBe(CAMPFIRE_ON.on));
  it.each(SEEDS)('seed %i: a level ring with its run-out, and nothing else', (seed) => {
    const off = build(seed, false), on = build(seed, true), t = on.terrain, a = new PhysicsWorld(off), b = new PhysicsWorld(on);
    let [cells, up, down, tilt] = [0, 0, 0, 0];
    // (the lookup does find the stream, far east of the ring)
    expect(Array.from({ length: 40 }, (_, k) => a.waterAt(10 + k * 0.6, -150)).some((q) => q !== null)).toBe(true);
    expect(t.heights.length).toBe(off.terrain.heights.length);
    for (let i = 0; i < t.heights.length; i++) {
      const x = t.originX + (i % t.cols) * t.cellSize, z = t.originZ + Math.floor(i / t.cols) * t.cellSize, from = Math.hypot(x - S.at[0], z - S.at[1]);
      if (from <= S.r) expect(Math.abs(t.heights[i] - S.y), `(${x}, ${z}) in the ring`).toBeLessThanOrEqual(0.05 + 1e-9);
      const d = t.heights[i] - off.terrain.heights[i];
      if (Math.abs(d) < 1e-9) continue;
      expect(from, `(${x}, ${z}) from the centre`).toBeLessThanOrEqual(S.out);
      expect(z, `(${x}, ${z}) south of the shelf's foot`).toBeLessThanOrEqual(-122);
      if (from > S.r) expect(off.terrain.heights[i], `(${x}, ${z}) was high ground`).toBeLessThanOrEqual(S.high);
      expect(a.waterAt(x, z), `water at (${x}, ${z}) before`).toBeNull();
      expect(b.waterAt(x, z), `water at (${x}, ${z}) after`).toBeNull();
      cells++; up = Math.max(up, d); down = Math.min(down, d);
    }
    // (the ground he walks on, between the vertices: level wherever all four round him lie in the ring; past that the run-out's first cells tilt it)
    const inner = S.r - t.cellSize * Math.SQRT2;
    for (let x = S.at[0] - S.r; x <= S.at[0] + S.r; x += 0.5) for (let z = S.at[1] - S.r; z <= S.at[1] + S.r; z += 0.5) {
      const from = Math.hypot(x - S.at[0], z - S.at[1]), d = Math.abs(b.terrainHeight(x, z) - S.y);
      if (from <= S.r) tilt = Math.max(tilt, d);
      if (from <= inner) expect(d, `the ground at (${x}, ${z})`).toBeLessThanOrEqual(0.05 + 1e-9);
    }
    console.log(`CAMPFIRE GROUND seed ${seed}: ${cells} vertices, +${up.toFixed(2)} / ${down.toFixed(2)} m | level to ${inner.toFixed(1)} m, off by at most ${tilt.toFixed(2)} m out to ${S.r} | taken away: ${LAST.cleared?.solids.map((q) => `${q.id} ${q.tag}`).join(', ') || 'none'}; plants ${LAST.cleared?.decor ?? 0}; logs ${LAST.logs.join(', ') || 'none'}; kept ${LAST.kept}; structures on it ${LAST.cleared?.structures.join(', ') || 'none'}`);
    expect(cells, 'the edit ran').toBeGreaterThan(0);
    expect(LAST.cells).toBe(cells);
    expect(LAST.cleared?.structures ?? []).toEqual([]);
    // (the round rocks in the user's own picture stand as they stood)
    const rocks = (lv: Level) => lv.solids.filter((q) => q.tag === 'rock' && q.shape === 'cylinder' && S.keep.some(([x, z]) => Math.hypot((q.box.min.x + q.box.max.x) / 2 - x, (q.box.min.z + q.box.max.z) / 2 - z) < 0.5)).map((q) => ({ id: q.id, box: q.box }));
    if (seed === 1) expect(rocks(off).map((q) => q.id)).toEqual([35, 36]);
    expect(rocks(on)).toEqual(rocks(off));
    // (no id moves: the first late structure is numbered from the same solid with and without it)
    expect(lateRanges(on)[0]).toEqual(lateRanges(off)[0]);
  }, 600_000);
});
