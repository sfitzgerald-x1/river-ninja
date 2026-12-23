// Every static slide-off piece (`slideTop`: trunks, roofs, rails, copings) is filed in squares: a footing check asks only the
// pieces beside it. The answer must be the one the whole list gives, and the work must not grow with the level.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { CAP_PROBE_DROP, CAP_PROBES, onCapAt, type CapProbe } from './kinematics';
import { MOVE } from './tuning';

let seed = 11;
const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const at: [number, number, number][] = Array.from({ length: 800 }, () => [rnd() * 120 - 60, rnd() * 120 - 60, 0.15 + rnd() * 0.5]);
/** The same trees under any tag (every flagged static piece is filed, whatever its tag). */
const wood = (tag: string): Solid[] =>
  at.map(([x, z, r], i) => ({ id: 100 + i, box: box3(x - r, -0.5, z - r, x + r, 3, z + r), material: 'wood', tag, shape: 'cylinder', slideTop: true }) as Solid);
const world = (solids: Solid[]): PhysicsWorld =>
  new PhysicsWorld({ terrain: terrainFromFn(-80, -80, 4, 41, 41, () => 0), solids, zones: [], rivers: [], bounds: box3(-80, -20, -80, 80, 60, 80) } as unknown as Level);
/** The same physics with its flagged pieces handed over as DYNAMIC ones: those are never filed, so every check walks them all. */
const whole = (ph: PhysicsWorld): CapProbe => {
  const list = ph.level.solids;
  return { level: { solids: [] }, dynamicSolids: () => list, dynamicVersion: () => 0, moveAndCollide: ph.moveAndCollide.bind(ph) } as CapProbe;
};

describe('flagged trunks in squares', () => {
  it('answers and probes exactly as the whole list does', () => {
    const near = world(wood('trunk')), all = whole(world(wood('post')));
    let yes = 0;
    const same = (x: number, y: number, z: number, r: number): void => {
      const n0 = CAP_PROBES.n, a = onCapAt(near, x, y, z, r, 1.7), n1 = CAP_PROBES.n, b = onCapAt(all, x, y, z, r, 1.7), n2 = CAP_PROBES.n;
      if (a !== b || n1 - n0 !== n2 - n1) throw new Error(`(${x}, ${y}, ${z}) r ${r}: ${a} with ${n1 - n0} probes, the whole list ${b} with ${n2 - n1}`);
      if (a) yes++;
    };
    for (let i = 0; i < 6000; i++) same(rnd() * 130 - 65, rnd() * 4, rnd() * 130 - 65, [0.35, 0.9, 1.9, 1.98, 1.9801, 2.5][i % 6]);
    // (1.98 is a half-width of exactly 2 m with the 2 cm margin: the last one looked up; 1.9801 is the first that reads them all)
    expect(1.98 + 0.02).toBe(2);
    // the footprint's own edges against each trunk's, and the squares' seams beside it
    for (const [x, z, r] of at.slice(0, 200)) for (const f of [0.35, 0.9, 1.98, 1.9801]) for (const e of [-1e-9, 0, 1e-9]) {
      const d = r + f + 0.02 + e;
      same(x - d, 3, z, f); same(x + d, 3, z, f); same(x, 3, z - d, f); same(x + d, 3, z + d, f);
      same(Math.round(x / 4) * 4 + e, 3, z, f); same(x, 3, Math.round(z / 4) * 4 + e, f);
    }
    expect(yes).toBeGreaterThan(500);
  });
  it('a non-finite place asks the whole list, as before', () => {
    const near = world(wood('trunk')), all = whole(world(wood('post')));
    for (const v of [NaN, Infinity, -Infinity]) for (const [x, z] of [[v, 0], [0, v], [v, v]]) {
      const n0 = CAP_PROBES.n; const a = onCapAt(near, x, 3, z, 0.35, 1.7); const n1 = CAP_PROBES.n; const b = onCapAt(all, x, 3, z, 0.35, 1.7);
      expect([a, n1 - n0]).toEqual([b, CAP_PROBES.n - n1]);
    }
  });
  it('a check far from every trunk but a few reads only those few', () => {
    let reads = 0;
    const solids = wood('trunk').map((s) => { const box = s.box; return Object.defineProperty({ ...s }, 'box', { get: () => (reads++, box), enumerable: true }) as Solid; });
    const ph = world(solids);
    onCapAt(ph, 0, 30, 0, 0.35, 1.7); // (files them)
    reads = 0;
    for (let i = 0; i < 1000; i++) onCapAt(ph, rnd() * 120 - 60, 30, rnd() * 120 - 60, 0.35, 1.7); // (30 m up: no probe, the look-up alone)
    expect(reads / 1000).toBeLessThan(20); // (the whole list: 800)
  });
});

// ---------------------------------------------------------------- every flagged piece, against a plain walk
/** A world that only lists its solids. (Core's own grid walks 4 m squares too and would hang on the far pieces and spots
 *  below; only the broad phase's answer, probe or no probe, is compared here.) */
interface Listed extends CapProbe { level: { solids: Solid[] }; dynamicSolids(): Solid[]; dynamicVersion(): number }
const listed = (solids: Solid[], dyn: Solid[] = []): Listed => ({ level: { solids }, dynamicSolids: () => dyn, dynamicVersion: () => 0, moveAndCollide: () => ({}) });
let ids = 5000;
const piece = (tag: string | undefined, x0: number, z0: number, x1: number, z1: number, top = 3): Solid =>
  ({ id: ids++, box: box3(x0, top - 1, z0, x1, top, z1), material: 'wood', slideTop: true, ...(tag === undefined ? {} : { tag }) }) as Solid;
/** The broad phase's answer: did the check go on to probe? */
const near = (ph: CapProbe, x: number, y: number, z: number, r: number): boolean => {
  const n = CAP_PROBES.n;
  onCapAt(ph, x, y, z, r, 1.7);
  return CAP_PROBES.n > n;
};
/** The same question asked of every flagged solid, one after the other. */
const plain = (solids: readonly Solid[], x: number, y: number, z: number, r: number): boolean => {
  const start = y + MOVE.stepHeight + 0.01, m = r + 0.02;
  const lo = start - CAP_PROBE_DROP - 0.02, hi = start + Math.max(0.5, 1.7 - MOVE.stepHeight - 0.01);
  for (const s of solids) {
    const b = s.box;
    if (s.slideTop !== true || x + m < b.min.x || x - m > b.max.x || z + m < b.min.z || z - m > b.max.z || b.max.y < lo || b.max.y > hi) continue;
    return true;
  }
  return false;
};
/** Asks both and fails where they differ; returns the answer. */
const agree = (ph: Listed, x: number, y: number, z: number, r: number): boolean => {
  const a = near(ph, x, y, z, r), b = plain(ph.level.solids, x, y, z, r);
  if (a !== b) throw new Error(`(${x}, ${y}, ${z}) r ${r}: ${a}, the plain walk ${b}`);
  return a;
};
const shift = (s: Solid, dx: number): void => { s.box.min.x += dx; s.box.max.x += dx; };

describe('every flagged static piece in squares', () => {
  it('5,000 random spots over 300 random pieces of mixed tags answer as a plain walk does', () => {
    let q = 4711;
    const roll = (): number => (q = (q * 16807) % 2147483647) / 2147483647;
    const tags = ['trunk', 'roof', 'bridge-rail', 'coping', undefined];
    const solids = Array.from({ length: 300 }, (_, i) => {
      const x = roll() * 400 - 200, z = roll() * 400 - 200;
      return piece(tags[i % tags.length], x, z, x + 0.2 + roll() * 59.8, z + 0.2 + roll() * 59.8, roll() * 10);
    });
    const ph = listed(solids);
    let yes = 0;
    for (let i = 0; i < 5000; i++) if (agree(ph, roll() * 500 - 220, roll() * 12 - 1, roll() * 500 - 220, [0.35, 0.9, 1.98, 1.9801, 2.5][i % 5])) yes++;
    expect(yes).toBeGreaterThan(300);
    expect(yes).toBeLessThan(4700);
  });
  it("a piece across several squares, one smaller than a square, ones exactly on a square's line: every edge and line, and 1e-9 to either side", () => {
    const solids = [piece('roof', -9.3, -6.1, 10.7, 7.9), piece('coping', 29.1, 17.2, 29.5, 17.6), piece('roof', 40, -24, 44, -20), piece('bridge-rail', -32, 28, -32, 36)];
    const ph = listed(solids);
    let yes = 0, no = 0;
    for (const { box: b } of solids) for (const r of [0.35, 0.9, 1.98, 1.9801]) {
      const m = r + 0.02;
      const spots = (lo: number, hi: number): number[] =>
        [lo - m, lo, (lo + hi) / 2, hi, hi + m, Math.round(lo / 4) * 4, Math.round(hi / 4) * 4].flatMap((v) => [v - 1e-9, v, v + 1e-9]);
      for (const x of spots(b.min.x, b.max.x)) for (const z of spots(b.min.z, b.max.z)) {
        if (agree(ph, x, 3, z, r)) yes++;
        else no++;
      }
    }
    expect(yes).toBeGreaterThan(500);
    expect(no).toBeGreaterThan(500);
  });
  it('footprints of radius 0.35 and 0.9, of exactly the reach the pieces are filed for, and wider', () => {
    const ph = listed([piece('roof', 20, 20, 24, 24)]);
    for (const r of [0.35, 0.9, 1.98, 1.9801, 5, 40]) for (let d = 0; d <= 50; d += 0.25) {
      agree(ph, 20 - d, 3, 22, r); agree(ph, 24 + d, 3, 22, r); agree(ph, 20 - d, 3, 24 + d, r);
    }
    // (1.98 + 0.02 is exactly the 2 m a piece is filed past its edges)
    expect([near(ph, 18, 3, 22, 1.98), near(ph, 18 - 1e-9, 3, 22, 1.98), near(ph, 18 - 1e-9, 3, 22, 1.9801)]).toEqual([true, false, true]);
    expect([near(ph, -15, 3, 22, 0.9), near(ph, -15, 3, 22, 40)]).toEqual([false, true]);
  });
  it('pieces and spots at 2^56 and 1e300, NaN and infinite ones: answered, never hanging', () => {
    const far = 2 ** 56, edge = 4e6; // (4e6 m: about the last squares that are filed)
    const solids = [
      piece('roof', -2, -2, 2, 2),
      piece('roof', far, far, far + 64, far + 64), piece('roof', -far - 64, 0, -far, 4),
      piece('roof', 1e300, 1e300, 1e300, 1e300), piece('roof', -1e300, -1e300, 1e300, 1e300), piece('roof', 0, -1e300, 4, 1e300),
      piece('roof', edge - 8, 0, edge - 4, 4), piece('roof', edge + 8, 0, edge + 12, 4), piece('roof', -edge - 1, 0, -edge + 1, 4),
      piece('roof', NaN, 0, 4, 4), piece('roof', 0, 0, 4, NaN), piece('roof', -Infinity, 0, Infinity, 4), piece('roof', Infinity, 0, Infinity, 4),
    ];
    const spots = [0, 1, edge - 6, edge, edge + 10, -edge, far, -far, 1e300, -1e300, NaN, Infinity, -Infinity];
    let yes = 0;
    // (each alone, so that none hides another's answer; then all together)
    for (const list of [...solids.map((s) => [s]), solids]) {
      const ph = listed(list);
      for (const x of spots) for (const z of spots) for (const r of [0.35, 0.9, 5]) if (agree(ph, x, 3, z, r)) yes++;
    }
    expect(yes).toBeGreaterThan(100);
    expect(near(listed([solids[1]]), far, 3, far, 0.35)).toBe(true);
    expect(near(listed([solids[6]]), edge - 6, 3, 2, 0.35)).toBe(true);
  });
  it('a piece over more than 4,096 squares is not filed: its box is read live, wherever it goes', () => {
    const plate = piece('roof', 0, 0, 400, 400), ph = listed([plate, piece('coping', -50, 0, -49, 1)]);
    expect([near(ph, 200, 3, 200, 0.35), near(ph, 900, 3, 200, 0.35)]).toEqual([true, false]);
    shift(plate, 600);
    expect([near(ph, 200, 3, 200, 0.35), near(ph, 900, 3, 200, 0.35)]).toEqual([false, true]);
  });
  it('a static piece pushed after the first question is found', () => {
    const ph = listed([piece('roof', 40, 40, 44, 44)]);
    expect(near(ph, 0, 3, 0, 0.35)).toBe(false);
    ph.level.solids.push(piece('roof', -1, -1, 1, 1));
    expect(near(ph, 0, 3, 0, 0.35)).toBe(true);
    // the same through core's own door, from a level with no flagged piece at all
    const real = world([]);
    expect(onCapAt(real, 0, 3, 0, 0.35, 1.7)).toBe(false);
    real.addSolid(piece('roof', -1, -1, 1, 1));
    expect(onCapAt(real, 0, 3, 0, 0.35, 1.7)).toBe(true);
  });
  it('the array replaced by another of the same length: the new pieces are found, the old ones forgotten', () => {
    const ph = listed([piece('roof', -1, -1, 1, 1)]);
    expect([near(ph, 0, 3, 0, 0.35), near(ph, 40, 3, 0, 0.35)]).toEqual([true, false]);
    ph.level.solids = [piece('roof', 39, -1, 41, 1)];
    expect([near(ph, 0, 3, 0, 0.35), near(ph, 40, 3, 0, 0.35)]).toEqual([false, true]);
  });
  it('a copy of the level has its own squares', () => {
    const a = listed([piece('roof', -1, -1, 1, 1)]);
    expect(near(a, 0, 3, 0, 0.35)).toBe(true);
    const b = listed(structuredClone(a.level.solids));
    shift(b.level.solids[0], 40); // (before its first question: it is filed where it now is)
    expect([near(b, 0, 3, 0, 0.35), near(b, 40, 3, 0, 0.35)]).toEqual([false, true]);
    expect([near(a, 0, 3, 0, 0.35), near(a, 40, 3, 0, 0.35)]).toEqual([true, false]);
  });
  it('two worlds on two levels asked in turns keep their own answers', () => {
    const a = listed([piece('roof', -1, -1, 1, 1)]), b = listed([piece('roof', 39, -1, 41, 1)]);
    for (let i = 0; i < 5; i++)
      expect([near(a, 0, 3, 0, 0.35), near(b, 0, 3, 0, 0.35), near(a, 40, 3, 0, 0.35), near(b, 40, 3, 0, 0.35)]).toEqual([true, false, false, true]);
  });
  it('a dynamic flagged piece whose box is edited in place is followed on the same step', () => {
    const leaf = piece('gate', -1, -1, 1, 1), ph = listed([piece('roof', 80, 80, 84, 84)], [leaf]);
    for (let x = 0; x < 50; x += 10) {
      expect([near(ph, x, 3, 0, 0.35), near(ph, x + 10, 3, 0, 0.35)]).toEqual([true, false]);
      shift(leaf, 10);
      expect([near(ph, x, 3, 0, 0.35), near(ph, x + 10, 3, 0, 0.35)]).toEqual([false, true]);
    }
  });
  it('a filed piece cannot be moved: an error on the spot, in the game too; until the first question a level may still be edited', () => {
    const roof = piece('roof', 0, 0, 4, 4), trunk = piece('trunk', 20, 20, 21, 21), post = { ...piece('post', 9, 9, 10, 10), slideTop: false } as Solid;
    const ph = listed([trunk, roof, post]);
    shift(roof, 40);
    expect([near(ph, 2, 3, 2, 0.35), near(ph, 42, 3, 2, 0.35)]).toEqual([false, true]);
    for (const s of [roof, trunk]) {
      expect(() => shift(s, 0.5)).toThrow(TypeError);
      expect(() => { s.box.max.y += 10; }).toThrow(TypeError);
      expect(() => { s.box.max = { x: 9, y: 9, z: 9 }; }).toThrow(TypeError);
      expect(() => { s.box = box3(0, 0, 0, 1, 1, 1); }).toThrow(TypeError);
    }
    expect([near(ph, 2, 3, 2, 0.35), near(ph, 42, 3, 2, 0.35)]).toEqual([false, true]);
    shift(post, 1); // (what is not flagged is not held)
    ph.level.solids = [trunk, { ...roof, box: box3(0, 2, 0, 4, 3, 4) }, post]; // (the way to move one)
    expect([near(ph, 2, 3, 2, 0.35), near(ph, 42, 3, 2, 0.35)]).toEqual([true, false]);
  });
  it('a check among 800 pieces that are no trunks reads only the few beside it', () => {
    let reads = 0;
    const solids = wood('roof').map((s) => { const box = s.box; return Object.defineProperty({ ...s }, 'box', { get: () => (reads++, box), enumerable: true }) as Solid; });
    const ph = listed(solids);
    near(ph, 0, 30, 0, 0.35); // (files them)
    reads = 0;
    for (let i = 0; i < 1000; i++) near(ph, (i * 7.3) % 120 - 60, 30, (i * 3.1) % 120 - 60, 0.35);
    expect(reads / 1000).toBeLessThan(20); // (the whole list: 800)
  });
});
