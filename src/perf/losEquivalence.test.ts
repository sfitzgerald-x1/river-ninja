// lineOfSight (the cell-walk, src/core/physics.ts) must equal `raycast(a, b) === null` (the whole-box query it replaced
// for sight lines; raycast keeps that path) on every line. Random + grazing + corner + grid-line + degenerate lines over
// the journey (seeds 1–3), the ascent, the valley and the greybox test range, with and without dynamic solids.
// Heavy (builds five levels): opt in with RN_LOS_EQUIV=1. N lines per level round: RN_LOS_N (default 12 000).
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import type { Vec3 } from '../core/math';
import { box3 } from '../core/math';
import { terrainFromFn } from '../core/terrain';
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

/** Flat terrain at y = 0 with the given solids (the numerical-edge cases need nothing else). */
function flatWith(solids: Solid[]): Level {
  return { ...makeTestLevel(), terrain: terrainFromFn(-60, -60, 4, 31, 31, () => 0), solids, zones: [], rivers: [] };
}

// Always on (cheap): rounding in the cylinder side test can report a hit while the line passes just OUTSIDE the
// cylinder, by up to ~6e-8 × the distance from the start to the axis. The cell walk must still visit that cylinder.
describe('lineOfSight ≡ raycast === null: numerical edges', () => {
  it("#443 review repro: a 0.2 mm cylinder grazed by a 136 km line (raycast hits at x ≈ −0.0015)", () => {
    const cyl: Solid = { id: 1, material: 'wood', shape: 'cylinder', box: box3(0, 0.5, 1.9999, 0.0002, 1.5, 2.0001) };
    const ph = new PhysicsWorld(flatWith([cyl]));
    const a = { x: -0.01, y: 1, z: -89215 };
    const b = { x: 0.003, y: 1, z: 47134 };
    const hit = ph.raycast(a, b);
    expect(hit?.solid).toBe(cyl);
    expect(ph.lineOfSight(a, b)).toBe(false);
  });

  it('#443 re-review repro: a short line 2^44 m from the origin (raycast hits at t = 0.25)', () => {
    const x = 2 ** 44 + 4;
    const u = 1 / 256;
    const cyl: Solid = { id: 1, material: 'wood', shape: 'cylinder', box: box3(x, 0.5, 125, x + 1 + u, 1.5, 127) };
    const ph = new PhysicsWorld(flatWith([cyl]));
    const a = { x: x - u, y: 1, z: 118 };
    const b = { x: x + u, y: 1, z: 150 };
    const hit = ph.raycast(a, b);
    expect(hit?.solid).toBe(cyl);
    expect(hit?.t).toBeCloseTo(0.25);
    expect(ph.lineOfSight(a, b)).toBe(false);
  });

  it('short lines grazing small solids far from the origin (2^18 … 2^50 m), both sides of the fast-path bound', () => {
    const r = rng(4431);
    let lines = 0;
    const bad: string[] = [];
    for (let w = 0; w < 40; w++) {
      const off = 2 ** (18 + r() * 32) * (r() < 0.5 ? -1 : 1);
      const ox = r() < 0.5 ? off : 0;
      const oz = ox ? (r() - 0.5) * 100 : off;
      const solids: Solid[] = [];
      for (let k = 0; k < 4; k++) {
        const size = 1e-3 + r() * 2;
        const x = ox + (r() - 0.5) * 20;
        const z = oz + (r() - 0.5) * 20;
        solids.push({ id: k + 1, material: 'wood', shape: r() < 0.6 ? 'cylinder' : undefined, box: box3(x, 0.5, z, x + size, 1.5, z + size + r()) } as Solid);
      }
      const ph = new PhysicsWorld(flatWith(solids));
      for (let i = 0; i < 25; i++) {
        const s = solids[Math.floor(r() * solids.length)].box;
        const cx = (s.min.x + s.max.x) / 2;
        const cz = (s.min.z + s.max.z) / 2;
        const ang = r() * Math.PI * 2;
        const L = 1 + r() * 40;
        const side = (r() - 0.5) * (s.max.x - s.min.x + 0.02);
        const px = cx + Math.cos(ang) * side;
        const pz = cz - Math.sin(ang) * side;
        const a = { x: px - Math.sin(ang) * L * 0.5, y: 1, z: pz - Math.cos(ang) * L * 0.5 };
        const b = { x: px + Math.sin(ang) * L * 0.5, y: 1, z: pz + Math.cos(ang) * L * 0.5 };
        const want = ph.raycast(a, b) === null;
        lines++;
        if (ph.lineOfSight(a, b) !== want && bad.length < 5) bad.push(`(${a.x}, ${a.z}) → (${b.x}, ${b.z}): lineOfSight ${!want}, raycast ${want ? 'miss' : 'hit'}`);
      }
    }
    console.log(`[los] far from the origin: ${lines} lines, mismatches ${bad.length}`);
    expect(bad).toEqual([]);
  });

  // a long miss marches every 4 m terrain crossing (≈ 25k per 100 km), so the always-on set stays small; RN_LOS_EQUIV=1
  // runs the large one
  // (a miss marches every 4 m terrain crossing: ~0.1–1 s per line at 100 km; the opt-in set is sized to finish in ~1 min)
  const WORLDS = RUN ? 4 : 6;
  const LINES = RUN ? 25 : 50;
  const MAX_LOG = RUN ? 5 : 4; // lines up to 10^MAX_LOG m
  it(`tiny cylinders and boxes grazed by long lines, inside and beyond the cell walk range (${WORLDS * LINES} lines up to ${Math.round(10 ** MAX_LOG / 1000)} km)`, () => {
    const r = rng(4430);
    let lines = 0;
    let blocked = 0;
    const bad: string[] = [];
    for (let w = 0; w < WORLDS; w++) {
      // a few tiny solids (0.05–5 mm) near the origin, cylinders and boxes, on and off the 4 m grid lines
      const solids: Solid[] = [];
      for (let k = 0; k < 6; k++) {
        const size = 5e-5 + r() * 5e-3;
        const x = (r() < 0.3 ? 0 : (r() - 0.5) * 16) + (r() - 0.5) * 1e-3;
        const z = (r() < 0.3 ? 4 * Math.round((r() - 0.5) * 4) : (r() - 0.5) * 16) + (r() - 0.5) * 1e-3;
        solids.push({ id: k + 1, material: 'wood', shape: r() < 0.7 ? 'cylinder' : undefined, box: box3(x, 0.5, z, x + size, 1.5, z + size) } as Solid);
      }
      const ph = new PhysicsWorld(flatWith(solids));
      for (let i = 0; i < LINES; i++) {
        const s = solids[Math.floor(r() * solids.length)].box;
        const cx = (s.min.x + s.max.x) / 2;
        const cz = (s.min.z + s.max.z) / 2;
        // a line through (or just beside) the solid, from far away: lengths 10 m … 300 km
        const L = Math.pow(10, 1 + r() * (MAX_LOG - 1));
        const ang = r() * Math.PI * 2;
        const off = (r() - 0.5) * 1e-2;
        const u = 0.05 + r() * 0.9; // where along the line the solid sits
        const px = cx + Math.cos(ang) * off;
        const pz = cz - Math.sin(ang) * off;
        const a = { x: px - Math.sin(ang) * L * u, y: 1, z: pz - Math.cos(ang) * L * u };
        const b = { x: px + Math.sin(ang) * L * (1 - u), y: 1 + (r() - 0.5) * 1e-3, z: pz + Math.cos(ang) * L * (1 - u) };
        const want = ph.raycast(a, b) === null;
        lines++;
        if (!want) blocked++;
        if (ph.lineOfSight(a, b) !== want && bad.length < 5) bad.push(`(${a.x}, ${a.y}, ${a.z}) → (${b.x}, ${b.y}, ${b.z}) L ${L.toFixed(0)}: lineOfSight ${!want}, raycast ${want ? 'miss' : 'hit'}`);
      }
    }
    console.log(`[los] numerical edges: ${lines} lines (${blocked} blocked), mismatches ${bad.length}`);
    expect(bad).toEqual([]);
  }, 1_800_000);
});
