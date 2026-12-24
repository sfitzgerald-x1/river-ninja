// The garden's one water: a single outline without corners, clear of the seal, the berserker's lane, the tower and the paths' stairs.
import { describe, expect, it } from 'vitest';
import { GARDEN_PLAN as P } from './gardenPlan';
import { waterCalm, waterEdge, WATER_BOX as W } from './gardenWaters';

describe("the garden's one water", () => {
  const step = 0.25, wet: boolean[][] = [];
  for (let z = W.z0; z <= W.z1; z += step) { const row: boolean[] = []; for (let x = W.x0; x <= W.x1; x += step) row.push(waterEdge(x, z) < 0); wet.push(row); }

  it('is one piece, with no island in it', () => {
    const pieces = (want: boolean) => {
      const seen = wet.map((r) => r.map(() => false)), sizes: number[] = [];
      for (let i = 0; i < wet.length; i++) for (let j = 0; j < wet[0].length; j++) {
        if (seen[i][j] || wet[i][j] !== want) continue;
        const todo = [[i, j]];
        let n = 0;
        seen[i][j] = true;
        while (todo.length) {
          const [a, b] = todo.pop()!;
          n++;
          for (const [c, d] of [[a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]]) if (c >= 0 && d >= 0 && c < wet.length && d < wet[0].length && !seen[c][d] && wet[c][d] === want) { seen[c][d] = true; todo.push([c, d]); }
        }
        sizes.push(n);
      }
      return sizes;
    };
    expect(pieces(true).length).toBe(1);
    // (land: the stream and the arm cut the box into its parts, none of them small)
    expect(Math.min(...pieces(false)) * step * step).toBeGreaterThan(20);
  });

  it('has a bank without corners: along it the direction never turns faster than on a curve of 0.5 m', () => {
    const turn = (edge: (x: number, z: number) => number) => {
      const e = 0.01, dir = (x: number, z: number) => Math.atan2(edge(x, z + e) - edge(x, z - e), edge(x + e, z) - edge(x - e, z));
      let most = 0;
      // (not at the very ends, under the south wall and behind the cascade)
      for (let x = 43; x < 107; x += 0.2) for (let z = 836; z < 867; z += 0.2) {
        if (Math.abs(edge(x, z)) > 0.1) continue;
        const a = dir(x, z), s = 0.15, d = Math.abs(dir(x - Math.sin(a) * s, z + Math.cos(a) * s) - dir(x + Math.sin(a) * s, z - Math.cos(a) * s));
        most = Math.max(most, Math.min(d, 2 * Math.PI - d) / (2 * s));
      }
      return most;
    };
    expect(turn(waterEdge)).toBeLessThan(2);
    // THE CONTROL: the pieces simply laid over one another, as they were
    const B = P.stream.basin, laid = (x: number, z: number) => Math.min(waterEdge(x, z), Math.hypot((x - B.x - 3) / B.rx, (z - B.z) / B.rz) * 2.8 - 2.8);
    expect(turn(laid)).toBeGreaterThan(2);
  });

  it('is calm in the koi basin and the end pool and flows between them, without a jump', () => {
    const { basin } = P.stream, { pool } = P.border;
    expect([waterCalm(basin.x, basin.z), waterCalm(pool.x, pool.z)]).toEqual([1, 1]);
    expect(waterCalm(95, 862)).toBe(0);
    let most = 0;
    for (let x = W.x0; x < W.x1; x += 0.5) for (let z = W.z0; z < W.z1; z += 0.5) if (waterEdge(x, z) < 0) most = Math.max(most, Math.abs(waterCalm(x + 0.1, z) - waterCalm(x, z)), Math.abs(waterCalm(x, z + 0.1) - waterCalm(x, z)));
    expect(most).toBeLessThan(0.12);
  });

  it('keeps clear of the seal, the ground lane and the tower', () => {
    const { seal, tower: T } = P, least = (pts: [number, number][]) => Math.min(...pts.map(([x, z]) => waterEdge(x, z)));
    expect(least(Array.from({ length: 72 }, (_, k): [number, number] => [seal.at[0] + seal.r * Math.cos((k * Math.PI) / 36), seal.at[1] + seal.r * Math.sin((k * Math.PI) / 36)]))).toBeGreaterThan(1.5);
    const lane: [number, number][] = [];
    for (let k = 0; k <= 200; k++) lane.push([107 - (69 * k) / 200, 880 - (12 * k) / 200 - 2.5]);
    expect(least(lane)).toBeGreaterThan(0.3);
    // (the tower's round trunk and its first flight, the only stone on the ground: under the hanging second flight the bank may run)
    const [cx, cz] = T.at;
    expect(least(Array.from({ length: 72 }, (_, k): [number, number] => [cx + T.core * Math.cos((k * Math.PI) / 36), cz + T.core * Math.sin((k * Math.PI) / 36)]))).toBeGreaterThan(2);
    const flight: [number, number][] = [];
    for (let u = -T.core; u <= T.ring; u += 0.25) flight.push([cx + u, cz + T.ring], [cx + u, cz + T.core]);
    expect(least(flight)).toBeGreaterThan(1);
    expect(waterEdge(P.stream.basin.x, P.stream.basin.z), 'the control').toBeLessThan(-2);
  });
});
