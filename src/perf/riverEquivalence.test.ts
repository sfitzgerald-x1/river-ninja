// riverSampleInto (src/core/physics.ts) skips Math.hypot for segments clearly farther than the best so far; its result
// must be IDENTICAL to main's (every field, and null), including equidistant-segment ties. The reference below is
// main's function (c5394bf3), verbatim but for its name.
import { describe, expect, it } from 'vitest';
import type { Level, River } from '../core/contract';
import { riverSampleInto } from '../core/physics';
import { makeTestLevel } from '../core/testLevel';
import { buildAscent, buildJourney, buildRiverValley } from '../world';

function referenceRiverSampleInto<T extends { dist: number; halfWidth: number; surfaceY: number; along: number }>(r: River, x: number, z: number, out: T): T | null {
  let found = false;
  let bDist = 0;
  let bHalf = 0;
  let bSurf = 0;
  let bAlong = 0;
  let acc = 0;
  for (let i = 0; i < r.points.length - 1; i++) {
    const a = r.points[i];
    const b = r.points[i + 1];
    const ex = b.x - a.x;
    const ez = b.y - a.y;
    const l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.y) * ez) / l2));
    const px = a.x + ex * t;
    const pz = a.y + ez * t;
    const dist = Math.hypot(x - px, z - pz);
    if (!found || dist < bDist) {
      found = true;
      bDist = dist;
      bHalf = (r.widths[i] + (r.widths[i + 1] - r.widths[i]) * t) / 2;
      bSurf = r.surfaceY[i] + (r.surfaceY[i + 1] - r.surfaceY[i]) * t;
      bAlong = acc + Math.sqrt(l2) * t;
    }
    acc += Math.sqrt(l2);
  }
  if (!found) return null;
  out.dist = bDist;
  out.halfWidth = bHalf;
  out.surfaceY = bSurf;
  out.along = bAlong;
  return out;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const same = (r: River, x: number, z: number): string | null => {
  const a = referenceRiverSampleInto(r, x, z, { dist: 0, halfWidth: 0, surfaceY: 0, along: 0 });
  const b = riverSampleInto(r, x, z, { dist: 0, halfWidth: 0, surfaceY: 0, along: 0 });
  const ja = a && [a.dist, a.halfWidth, a.surfaceY, a.along];
  const jb = b && [b.dist, b.halfWidth, b.surfaceY, b.along];
  if (ja === null && jb === null) return null;
  if (ja && jb && ja.every((v, i) => Object.is(v, jb[i]))) return null;
  return `(${x}, ${z}): main ${JSON.stringify(ja)} vs new ${JSON.stringify(jb)}`;
};

/** Points near / on / between the river's segments, at its vertices (equidistant ties), mirrored, far, huge, odd. */
function probe(rivers: readonly River[], seed: number, n: number): { checks: number; bad: string[] } {
  const r = rng(seed);
  const bad: string[] = [];
  let checks = 0;
  const test = (rv: River, x: number, z: number) => {
    checks++;
    const e = same(rv, x, z);
    if (e && bad.length < 10) bad.push(e);
  };
  for (let i = 0; i < n; i++) {
    const rv = rivers[Math.floor(r() * rivers.length)];
    const k = Math.floor(r() * (rv.points.length - 1));
    const a = rv.points[k];
    const b = rv.points[Math.min(k + 1, rv.points.length - 1)];
    const u = r();
    const cx = a.x + (b.x - a.x) * u;
    const cz = a.y + (b.y - a.y) * u;
    const kind = Math.floor(r() * 7);
    if (kind === 0) test(rv, cx + (r() - 0.5) * 60, cz + (r() - 0.5) * 60); // near
    else if (kind === 1) test(rv, cx, cz); // on the centreline
    else if (kind === 2) {
      // at a vertex and on its bisector (two segments equidistant), and a hair either side
      const h = (r() - 0.5) * 20;
      const eps = [0, 1e-12, -1e-12, 1e-9][Math.floor(r() * 4)];
      test(rv, a.x + h * 0.7071 + eps, a.y + h * 0.7071);
      test(rv, a.x, a.y);
    } else if (kind === 3) test(rv, cx + (r() - 0.5) * 2000, cz + (r() - 0.5) * 2000); // far
    else if (kind === 4) test(rv, cx + (r() - 0.5) * 1e-6, cz + (r() - 0.5) * 1e-6); // tiny offsets (squares near 0)
    else if (kind === 5) {
      // mirrored across a segment's midpoint perpendicular: equal distances to both ends
      const mx = (a.x + b.x) / 2;
      const mz = (a.y + b.y) / 2;
      const d = (r() - 0.5) * 40;
      test(rv, mx - (b.y - a.y) * d, mz + (b.x - a.x) * d);
    } else {
      const big = [1e150, 1e160, 1e-160, 0, -0, Infinity, NaN][Math.floor(r() * 7)];
      test(rv, big, cz);
      test(rv, cx, big);
    }
  }
  return { checks, bad };
}

/** A river with duplicated points, zero-length segments and exactly symmetric zigzags (worst ties). */
function adversarial(): River[] {
  const zig: River = { id: 900, points: [], widths: [], surfaceY: [] } as unknown as River;
  for (let i = 0; i <= 40; i++) {
    zig.points.push({ x: i * 4, y: i % 2 ? 3 : -3 });
    (zig.widths as number[]).push(6);
    (zig.surfaceY as number[]).push(i * 0.1);
  }
  const dup: River = { id: 901, points: [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], widths: [4, 5, 6, 7, 8], surfaceY: [1, 1, 2, 2, 3] } as unknown as River;
  const one: River = { id: 902, points: [{ x: 5, y: 5 }], widths: [3], surfaceY: [1] } as unknown as River;
  return [zig, dup, one];
}

const LEVELS: [string, () => Level][] = [
  ['journey seed 1', () => buildJourney(1)],
  ['journey seed 2', () => buildJourney(2)],
  ['journey seed 3', () => buildJourney(3)],
  ['ascent seed 1', () => buildAscent(1)],
  ['valley', () => buildRiverValley()],
  ['greybox test range', () => makeTestLevel()],
];

describe('riverSampleInto ≡ main (hypot skipped for clearly farther segments)', () => {
  it('adversarial rivers: duplicated points, zero-length segments, symmetric zigzags, a single point', () => {
    const { checks, bad } = probe(adversarial(), 7, 20_000);
    console.log(`[river] adversarial: ${checks} checks, mismatches ${bad.length}`);
    expect(bad).toEqual([]);
  });
  it.each(LEVELS)('%s', (name, make) => {
    const lv = make();
    if (!lv.rivers.length) return;
    const { checks, bad } = probe(lv.rivers, 4430 + name.length, 30_000);
    console.log(`[river] ${name}: ${lv.rivers.length} rivers, ${checks} checks, mismatches ${bad.length}`);
    expect(bad).toEqual([]);
  }, 300_000);
});
