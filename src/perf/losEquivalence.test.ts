// lineOfSight (the cell-walk, src/core/physics.ts) must equal `raycast(a, b) === null` (the whole-box query it replaced
// for sight lines; raycast keeps that path) on every line. Random + grazing + corner + grid-line + degenerate lines over
// the journey (seeds 1–3), the ascent, the valley and the greybox test range, with and without dynamic solids.
// Heavy (builds five levels): opt in with RN_LOS_EQUIV=1. N lines per level round: RN_LOS_N (default 12 000).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import type { Vec3 } from '../core/math';
import { makeTestLevel } from '../core/testLevel';
import { buildAscent, buildJourney, buildRiverValley } from '../world';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const RUN = env.RN_LOS_EQUIV === '1';
const N = Number(env.RN_LOS_N ?? 12_000);

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

interface Tally {
  lines: number;
  blocked: number;
  byKind: Record<string, number>;
}

/** N lines of every kind over `level` through `ph`; returns the tally and the first mismatches (expect none). */
function check(level: Level, ph: PhysicsWorld, seed: number, n: number): { tally: Tally; bad: string[] } {
  const r = rng(seed);
  const solids = level.solids.length ? level.solids : [];
  const t = level.terrain;
  const W = { x0: t.originX, z0: t.originZ, x1: t.originX + (t.cols - 1) * t.cellSize, z1: t.originZ + (t.rows - 1) * t.cellSize };
  const ground = (x: number, z: number) => ph.terrain.height(x, z);
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const tally: Tally = { lines: 0, blocked: 0, byKind: {} };
  const bad: string[] = [];
  const a: Vec3 = { x: 0, y: 0, z: 0 };
  const b: Vec3 = { x: 0, y: 0, z: 0 };
  const set = (p: Vec3, x: number, y: number, z: number) => ((p.x = x), (p.y = y), (p.z = z));
  const kinds = ['near', 'near', 'near', 'face', 'edge', 'corner', 'top', 'gridline', 'long', 'terrain', 'eye', 'degenerate'] as const;
  for (let i = 0; i < n; i++) {
    const kind = pick(kinds);
    const s: Solid | undefined = solids.length ? pick(solids) : undefined;
    const bx = s?.box;
    switch (kind) {
      case 'near': {
        if (!bx) continue;
        const c = { x: (bx.min.x + bx.max.x) / 2, z: (bx.min.z + bx.max.z) / 2 };
        set(a, c.x + (r() - 0.5) * 14, bx.min.y - 1 + r() * (bx.max.y - bx.min.y + 2), c.z + (r() - 0.5) * 14);
        set(b, c.x + (r() - 0.5) * 14, bx.min.y - 1 + r() * (bx.max.y - bx.min.y + 2), c.z + (r() - 0.5) * 14);
        break;
      }
      case 'face': {
        // along a face plane exactly (x = min.x / max.x or z = min.z / max.z), spanning past the box
        if (!bx) continue;
        const y = bx.min.y + r() * (bx.max.y - bx.min.y);
        if (r() < 0.5) {
          const x = r() < 0.5 ? bx.min.x : bx.max.x;
          set(a, x, y, bx.min.z - 1 - r() * 5);
          set(b, x, y + (r() - 0.5), bx.max.z + 1 + r() * 5);
        } else {
          const z = r() < 0.5 ? bx.min.z : bx.max.z;
          set(a, bx.min.x - 1 - r() * 5, y, z);
          set(b, bx.max.x + 1 + r() * 5, y + (r() - 0.5), z);
        }
        break;
      }
      case 'edge': {
        // grazing a vertical edge: through (min.x | max.x, *, min.z | max.z) from outside
        if (!bx) continue;
        const ex = r() < 0.5 ? bx.min.x : bx.max.x;
        const ez = r() < 0.5 ? bx.min.z : bx.max.z;
        const y = bx.min.y + r() * (bx.max.y - bx.min.y);
        const ang = r() * Math.PI * 2;
        const L = 2 + r() * 20;
        set(a, ex - Math.sin(ang) * L, y, ez - Math.cos(ang) * L);
        set(b, ex + Math.sin(ang) * L, y, ez + Math.cos(ang) * L);
        break;
      }
      case 'corner': {
        // exactly through a box corner (min/max on all three axes)
        if (!bx) continue;
        const cx = r() < 0.5 ? bx.min.x : bx.max.x;
        const cy = r() < 0.5 ? bx.min.y : bx.max.y;
        const cz = r() < 0.5 ? bx.min.z : bx.max.z;
        const d = { x: (r() - 0.5) * 2, y: (r() - 0.5) * 2, z: (r() - 0.5) * 2 };
        const L = 1 + r() * 15;
        set(a, cx - d.x * L, cy - d.y * L, cz - d.z * L);
        set(b, r() < 0.5 ? cx : cx + d.x * L, r() < 0.5 ? cy : cy + d.y * L, r() < 0.5 ? cz : cz + d.z * L);
        break;
      }
      case 'top': {
        // skimming a top face exactly (y = max.y), and one ulp-ish above / below
        if (!bx) continue;
        const y = bx.max.y + pick([0, 1e-9, -1e-9, 1e-6, -1e-6]);
        set(a, bx.min.x - r() * 6, y, bx.min.z - 1 + r() * (bx.max.z - bx.min.z + 2));
        set(b, bx.max.x + r() * 6, y, bx.min.z - 1 + r() * (bx.max.z - bx.min.z + 2));
        break;
      }
      case 'gridline': {
        // on the 4 m physics grid lines exactly (and on a solid's face where they coincide)
        const k = 4 * Math.round((W.x0 + r() * (W.x1 - W.x0)) / 4);
        const m = 4 * Math.round((W.z0 + r() * (W.z1 - W.z0)) / 4);
        const y = ground(k, m) + 0.2 + r() * 4;
        if (r() < 0.5) {
          set(a, k, y, m - r() * 40);
          set(b, k, y + (r() - 0.5) * 2, m + r() * 40);
        } else {
          set(a, k - r() * 40, y, m);
          set(b, k + r() * 40, y + (r() - 0.5) * 2, m);
        }
        break;
      }
      case 'long': {
        const x = W.x0 + r() * (W.x1 - W.x0);
        const z = W.z0 + r() * (W.z1 - W.z0);
        const ang = r() * Math.PI * 2;
        const L = 80 + r() * 200;
        set(a, x, ground(x, z) + 0.5 + r() * 20, z);
        const x2 = x + Math.sin(ang) * L;
        const z2 = z + Math.cos(ang) * L;
        set(b, x2, ground(x2, z2) + 0.5 + r() * 20, z2);
        break;
      }
      case 'terrain': {
        const x = W.x0 + r() * (W.x1 - W.x0);
        const z = W.z0 + r() * (W.z1 - W.z0);
        const x2 = x + (r() - 0.5) * 60;
        const z2 = z + (r() - 0.5) * 60;
        set(a, x, ground(x, z) + r() * 2, z);
        set(b, x2, ground(x2, z2) + r() * 2, z2);
        break;
      }
      case 'eye': {
        // enemy-to-player sight lines: spawn eye height to another spawn's chest
        const sp = level.spawns.enemies;
        if (sp.length < 2) continue;
        const p = pick(sp).pos;
        const q = pick(sp).pos;
        set(a, p.x, p.y + 1.6, p.z);
        set(b, q.x + (r() - 0.5) * 30, q.y + 1.0, q.z + (r() - 0.5) * 30);
        break;
      }
      case 'degenerate': {
        const x = W.x0 + r() * (W.x1 - W.x0);
        const z = W.z0 + r() * (W.z1 - W.z0);
        const y = ground(x, z) + r() * 3;
        const v = pick(['zero', 'vertical', 'tiny', 'axisX', 'axisZ'] as const);
        set(a, x, y, z);
        if (v === 'zero') set(b, x, y, z);
        else if (v === 'vertical') set(b, x, y + 10 * (r() - 0.5), z);
        else if (v === 'tiny') set(b, x + 1e-9, y, z - 1e-9);
        else if (v === 'axisX') set(b, x + (r() - 0.5) * 50, y, z);
        else set(b, x, y, z + (r() - 0.5) * 50);
        break;
      }
    }
    const want = ph.raycast(a, b) === null;
    const got = ph.lineOfSight(a, b);
    tally.lines++;
    tally.byKind[kind] = (tally.byKind[kind] ?? 0) + 1;
    if (!want) tally.blocked++;
    if (got !== want && bad.length < 10) bad.push(`${kind}: (${a.x}, ${a.y}, ${a.z}) → (${b.x}, ${b.y}, ${b.z}) lineOfSight ${got}, raycast ${want ? 'miss' : 'hit'}`);
  }
  return { tally, bad };
}

/** A few moving solids near random static ones (gate leaves, wards): castInto checks dynamic solids after statics. */
function dynamicsNear(level: Level, seed: number): Solid[] {
  const r = rng(seed);
  const out: Solid[] = [];
  for (let i = 0; i < 12 && level.solids.length; i++) {
    const s = level.solids[Math.floor(r() * level.solids.length)].box;
    const x = s.min.x + r() * (s.max.x - s.min.x);
    const z = s.min.z + r() * (s.max.z - s.min.z);
    out.push({ id: 990_000 + i, material: 'wood', tag: 'dyn-test', box: { min: { x: x - 1, y: s.min.y, z: z - 0.2 }, max: { x: x + 1, y: s.max.y + 1, z: z + 0.2 } } });
  }
  return out;
}

const LEVELS: [string, () => Level][] = [
  ['journey seed 1', () => buildJourney(1)],
  ['journey seed 2', () => buildJourney(2)],
  ['journey seed 3', () => buildJourney(3)],
  ["today's layout (ascent seed 1)", () => buildAscent(1)],
  ['valley', () => buildRiverValley()],
  ['greybox test range', () => makeTestLevel()],
];

describe.runIf(RUN)('lineOfSight cell walk ≡ raycast === null', () => {
  it.each(LEVELS)('%s', (name, make) => {
    const level = make();
    const ph = new PhysicsWorld(level);
    const cyl = level.solids.filter((s) => s.shape === 'cylinder').length;
    const r1 = check(level, ph, 1234, N);
    ph.setDynamicSolids(dynamicsNear(level, 99));
    const r2 = check(level, ph, 5678, Math.round(N / 3));
    const lines = r1.tally.lines + r2.tally.lines;
    const blocked = r1.tally.blocked + r2.tally.blocked;
    console.log(`[los] ${name}: ${level.solids.length} solids (${cyl} cylinders), ${lines} lines (${blocked} blocked) incl. ${r2.tally.lines} with dynamic solids; kinds ${JSON.stringify(r1.tally.byKind)}; mismatches ${r1.bad.length + r2.bad.length}`);
    expect([...r1.bad, ...r2.bad]).toEqual([]);
  }, 600_000);
});
