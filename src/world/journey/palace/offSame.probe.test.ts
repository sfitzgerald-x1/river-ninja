// PROBE, never merged: the level built with the hall's switch off is main's own (src/mainCopy = main's src), piece by piece; with it on it is not.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../../core/contract';
import { buildJourney } from '../../ascent/journey';
import { buildJourney as mainJourney } from '../../../mainCopy/world/ascent/journey';
import { fortGraph as mainGraph } from '../../../mainCopy/world/journey/palace/graph';
import { fortGraph } from './graph';
import { HALL_FIRST_ON } from './hallIsFirst';

const text = (v: unknown): string => JSON.stringify(v, (_, q) => (ArrayBuffer.isView(q) ? Array.from(q as unknown as ArrayLike<number>) : q)) ?? 'undefined';
/** every key of the level that differs; for a list with ids, the first pieces by name */
function differ(a: Level, b: Level): string[] {
  const out: string[] = [], A = a as unknown as Record<string, unknown>, B = b as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
    if (text(A[k]) === text(B[k])) continue;
    const x = A[k], y = B[k];
    if (Array.isArray(x) && Array.isArray(y)) {
      const n = Array.from({ length: Math.max(x.length, y.length) }, (_, i) => i).filter((i) => text(x[i]) !== text(y[i]));
      out.push(`${k}: ${x.length} / ${y.length}, ${n.length} places differ, first ${text(x[n[0]]).slice(0, 160)} / ${text(y[n[0]]).slice(0, 160)}`);
    } else out.push(k);
  }
  return out;
}
describe('the hall switched off is main', () => {
  it.each([1, 2, 3])('seed %i: the level and its plan of ways', { timeout: 1_200_000 }, (seed) => {
    expect(HALL_FIRST_ON.on).toBe(false);
    const mine = buildJourney(seed), main = mainJourney(seed);
    expect(mine).not.toBe(main);
    expect([main.solids.length > 3000, (main.barredGates ?? []).length > 10, main.terrain.heights.length > 1000]).toEqual([true, true, true]);
    const d = differ(mine, main), g = [text(fortGraph(mine)) === text(mainGraph(main)), mainGraph(main).links.length];
    console.log(`HALL OFF seed ${seed}: ${Object.keys(main).length} keys, ${main.solids.length} solids, ${text(main).length} characters; differ: ${d.join(' | ') || 'none'}; graph the same ${g[0]}, ${g[1]} links`);
    expect(d).toEqual([]);
    expect(g[0]).toBe(true);
    expect(g[1]).toBeGreaterThan(15);
  });
  it('the control: switched on, it is another level, and the comparison says where', { timeout: 1_200_000 }, () => {
    HALL_FIRST_ON.on = true;
    try {
      const mine = buildJourney(1), main = mainJourney(1), d = differ(mine, main);
      console.log(`HALL OFF control: ${d.map((s) => s.slice(0, 90)).join(' | ')}`);
      expect(d.map((s) => s.split(':')[0])).toEqual(expect.arrayContaining(['solids', 'barredGates', 'spawns']));
      expect(text(fortGraph(mine)) === text(mainGraph(main))).toBe(false);
    } finally { HALL_FIRST_ON.on = false; }
  });
});
